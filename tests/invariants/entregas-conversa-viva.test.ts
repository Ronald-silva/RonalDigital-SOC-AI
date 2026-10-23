/**
 * SPEC-04 — a conversa que o agente atende é alcançável. `pnpm test:db`.
 *
 * ─── Por que este arquivo existe ────────────────────────────────────────────
 *
 * MEDIDO em 23/10/2026, pela prova de tela: `conversaAbertaDoContato` filtrava
 * `status = 'open'`, e a conversa em que o agente atende tem status
 * **`ai_handling`** — o estado que o próprio turno do agente produz. A tool
 * devolvia `sem_conversa_aberta` em 100% das conversas reais.
 *
 * **Os 260 casos de unidade estavam verdes.** Todos usavam banco de mentira
 * que devolvia a linha sem olhar o status — o fake implementava a regra sob
 * teste, que é a mesma lição já paga em `lib/entregas/autorizacao.test.ts`.
 *
 * Aqui quem responde é o Postgres, com o CHECK real da coluna.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { conversaAbertaDoContato } from "@/lib/entregas/tools/dados";

import { sql } from "./gov-helpers";
import { ORG_A, contatoDe, conversaDe, semear } from "./entregas-helpers";

const db = {
  async query(texto: string, valores: unknown[] = []) {
    let q = texto;
    valores.forEach((v, i) => {
      const lit = Array.isArray(v)
        ? `array[${v.map((x) => `'${String(x)}'`).join(",")}]`
        : v === null || v === undefined
          ? "null"
          : `'${String(v)}'`;
      q = q.replaceAll(`$${i + 1}`, lit);
    });
    const saida = sql(`select coalesce(json_agg(t), '[]') from (${q.replace(/;\s*$/, "")}) t;`).trim();
    return { rows: JSON.parse(saida || "[]") as Array<Record<string, unknown>> };
  },
};

/** Os sete valores do CHECK de `conversations.status`, em 23/10/2026. */
const VIVOS = ["open", "pending", "claimed", "ai_handling"] as const;
const ENCERRADOS = ["resolved", "closed", "archived"] as const;

beforeAll(() => {
  semear();
});

describe("a conversa do turno do agente é alcançável (SPEC-04)", () => {
  it.each(VIVOS)("⭐ status '%s' é alcançado", async (status) => {
    const contato = contatoDe(12);
    sql(`update public.conversations set status = '${status}'
          where id = '${conversaDe(12)}' and organization_id = '${ORG_A}';`);

    const achada = await conversaAbertaDoContato(db, ORG_A, contato);
    expect(achada, `status '${status}' tem de ser alcançado`).toBe(conversaDe(12));
  });

  it.each(ENCERRADOS)("status '%s' NÃO é alcançado — conversa encerrada não recebe pedido", async (status) => {
    const contato = contatoDe(12);
    sql(`update public.conversations set status = '${status}'
          where id = '${conversaDe(12)}' and organization_id = '${ORG_A}';`);

    expect(await conversaAbertaDoContato(db, ORG_A, contato)).toBeNull();
  });

  it("⭐ o conjunto cobre TODOS os valores do CHECK — nenhum fica sem decisão", () => {
    // `(status = ANY` com o parêntese: sem ele, `rag_review_status = ANY` da
    // MESMA tabela também casa, e o teste media dois CHECKs somados.
    const check = sql(
      `select pg_get_constraintdef(oid) from pg_constraint
        where conrelid='public.conversations'::regclass
          and pg_get_constraintdef(oid) like '%((status = ANY%';`,
    );
    const noBanco = [...check.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]).sort();
    const nossos = [...VIVOS, ...ENCERRADOS].sort();

    // Se o produto acrescentar um status novo, este caso fica VERMELHO e alguém
    // decide se ele é vivo ou encerrado — em vez de a tool o ignorar em silêncio.
    expect(noBanco).toEqual(nossos);
  });

  it("outra organização não alcança a conversa", async () => {
    sql(`update public.conversations set status = 'ai_handling'
          where id = '${conversaDe(12)}' and organization_id = '${ORG_A}';`);
    expect(
      await conversaAbertaDoContato(db, "00000000-0000-4000-8000-000000000000", contatoDe(12)),
    ).toBeNull();
  });
});
