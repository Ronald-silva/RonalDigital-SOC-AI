/**
 * SPEC-04 — a transição pelo caminho do AGENTE, contra Postgres. `pnpm test:db`.
 *
 * ─── Por que este arquivo não é cópia do de concorrência ────────────────────
 *
 * `entregas-concorrencia.test.ts` prova I-2 no caminho SQL, que é o do motor.
 * As tools do agente não têm esse caminho: elas recebem só o cliente PostgREST,
 * que não expressa `revision = revision + 1` (migration 9002).
 *
 * Um invariante provado num caminho e não no outro é um invariante que vale
 * onde ninguém passa. O SIM duplicado chega pelas tools, então é aqui que a
 * prova precisa existir.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { TransicaoInvalidaError, transicionarPorRpc } from "@/lib/entregas/estados";
import type { ChamadaDeRpc } from "@/lib/entregas/estados";

import { sql } from "./gov-helpers";
import {
  CONTA_A,
  ORG_A,
  ORG_B,
  contatoDe,
  conversaDe,
  inserirSolicitacao,
  psqlAsync,
  semear,
} from "./entregas-helpers";

/**
 * Fala com o Postgres do teste como o PostgREST falaria: chamando a FUNÇÃO,
 * nunca montando o UPDATE. Cada chamada abre a sua própria sessão `psql`, que
 * é o que torna a concorrência real em vez de simulada.
 */
function clienteRpc(): ChamadaDeRpc {
  return {
    async rpc(nome, argumentos) {
      const args = [
        `'${argumentos.p_id as string}'::uuid`,
        `'${argumentos.p_organization_id as string}'::uuid`,
        `'${argumentos.p_de as string}'`,
        `'${argumentos.p_para as string}'`,
        `${argumentos.p_revisao as number}`,
      ].join(", ");
      const saida = await psqlAsync(
        `select coalesce(json_agg(t), '[]') from public.${nome}(${args}) t;`,
      );
      try {
        return { data: JSON.parse(saida.trim() || "[]"), error: null };
      } catch {
        return { data: null, error: { message: saida.trim() } };
      }
    },
  };
}

const estadoDe = (id: string) =>
  sql(`select state || '|' || revision::text from public.delivery_requests where id = '${id}';`).trim();

beforeAll(() => {
  semear();
});

describe("transição por RPC — o caminho das tools (SPEC-04)", () => {
  it("controle positivo: a transição válida acontece e incrementa a revisão", async () => {
    const id = "e17e0000-cccc-4000-8000-000000000001";
    sql(
      inserirSolicitacao({
        id,
        seq: 801,
        conversa: conversaDe(20),
        contato: contatoDe(20),
        estado: "CONFIRMADO",
      }),
    );

    const linha = await transicionarPorRpc(clienteRpc(), id, "CONFIRMADO", "ENVIANDO", 0, ORG_A);

    expect(linha).toMatchObject({ state: "ENVIANDO", revision: 1 });
    expect(estadoDe(id)).toBe("ENVIANDO|1");
  });

  it("⭐ I-2: seis SIM simultâneos pela RPC — exatamente UMA entrega sai", async () => {
    const id = "e17e0000-cccc-4000-8000-000000000002";
    sql(
      inserirSolicitacao({
        id,
        seq: 802,
        conversa: conversaDe(21),
        contato: contatoDe(21),
        estado: "CONFIRMADO",
      }),
    );

    // Seis sessões independentes, todas partindo da MESMA revisão.
    const tentativas = await Promise.all(
      Array.from({ length: 6 }, () =>
        transicionarPorRpc(clienteRpc(), id, "CONFIRMADO", "ENVIANDO", 0, ORG_A),
      ),
    );

    const venceram = tentativas.filter((t) => t !== null);
    expect(venceram, "mais de uma vencedora = entrega duplicada").toHaveLength(1);
    expect(estadoDe(id)).toBe("ENVIANDO|1");
  });

  it("⭐ perder a corrida devolve null, e null NÃO é erro", async () => {
    const id = "e17e0000-cccc-4000-8000-000000000003";
    sql(
      inserirSolicitacao({
        id,
        seq: 803,
        conversa: conversaDe(22),
        contato: contatoDe(22),
        estado: "CONFIRMADO",
      }),
    );

    const primeira = await transicionarPorRpc(clienteRpc(), id, "CONFIRMADO", "ENVIANDO", 0, ORG_A);
    // O segundo SIM, com a revisão que ele viu antes: desfecho esperado.
    const segunda = await transicionarPorRpc(clienteRpc(), id, "CONFIRMADO", "ENVIANDO", 0, ORG_A);

    expect(primeira).not.toBeNull();
    expect(segunda).toBeNull();
  });

  it("⭐ a organização entra na RPC: outra organização não move a linha", async () => {
    const id = "e17e0000-cccc-4000-8000-000000000004";
    sql(
      inserirSolicitacao({
        id,
        seq: 804,
        conversa: conversaDe(23),
        contato: contatoDe(23),
        estado: "CONFIRMADO",
      }),
    );

    expect(
      await transicionarPorRpc(clienteRpc(), id, "CONFIRMADO", "ENVIANDO", 0, ORG_B),
    ).toBeNull();
    expect(estadoDe(id), "a linha de A ficou intacta").toBe("CONFIRMADO|0");
  });

  it("⭐ a tabela de transições continua em TypeScript: ENVIANDO → CONFIRMADO nem chega ao banco", async () => {
    const id = "e17e0000-cccc-4000-8000-000000000005";
    sql(
      inserirSolicitacao({
        id,
        seq: 805,
        conversa: conversaDe(24),
        contato: contatoDe(24),
        estado: "ENVIANDO",
      }),
    );

    // A RPC não conhece a tabela de transições de propósito (migration 9002):
    // quem recusa o retry cego é `estados.ts`, ANTES de qualquer ida ao banco.
    await expect(
      transicionarPorRpc(clienteRpc(), id, "ENVIANDO", "CONFIRMADO", 0, ORG_A),
    ).rejects.toBeInstanceOf(TransicaoInvalidaError);

    expect(estadoDe(id)).toBe("ENVIANDO|0");
  });

  it("a conta usada no semeio continua sendo a de A", () => {
    expect(sql(`select count(*) from public.delivery_accounts where id = '${CONTA_A}';`).trim()).toBe(
      "1",
    );
  });
});
