/**
 * SPEC-04 §3 — T-40 e T-41, contra Postgres de verdade. Roda só via `pnpm test:db`.
 *
 * ─── Por que este arquivo existe, e por que ele não é redundante ────────────
 *
 * `lib/entregas/autorizacao.test.ts` exercita o invólucro TypeScript com um
 * banco de mentira — e MEDIDO em 21/10/2026: removendo `revoked_at is null` E
 * `a.active` do SQL, **os 16 casos daquele arquivo seguiram verdes**. O fake
 * aplicava as condições por conta própria, então ele provava o fake, não a
 * consulta.
 *
 * Aqui o SQL é o de produção, importado do módulo, e quem decide é o Postgres.
 * Sabotar a consulta tem de ficar vermelho AQUI — é o único lugar onde I-4 é
 * medido de fato.
 *
 * Cada pergunta tem controle positivo: ninguém "não enxerga" o que nunca existiu.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { resolverContaDoContato } from "@/lib/entregas/autorizacao";

import { sql } from "./gov-helpers";
import {
  CONTA_A,
  CONTA_B,
  CONTATO_B,
  ORG_A,
  ORG_B,
  contatoDe,
  semear,
} from "./entregas-helpers";

/** O contato autorizado da organização A. */
const CONTATO_OK = contatoDe(1);
/** Autorizado e depois REVOGADO, na mesma organização. */
const CONTATO_REVOGADO = contatoDe(2);
/** Ligado a uma conta que foi desativada. */
const CONTATO_DE_CONTA_INATIVA = contatoDe(3);
/** Existe como contato, sem vínculo nenhum. */
const CONTATO_SEM_VINCULO = contatoDe(4);

const CONTA_INATIVA = "e17e0000-5555-4000-8000-0000000000c3";

/**
 * O `db` que o módulo espera, falando com o Postgres do teste através do mesmo
 * `sql()` dos outros invariantes. Devolve as linhas como JSON para não depender
 * de driver nesta suíte.
 */
const db = {
  async query(texto: string, valores: unknown[] = []) {
    let preenchido = texto;
    valores.forEach((valor, i) => {
      const literal = valor === null || valor === undefined ? "null" : `'${String(valor)}'`;
      preenchido = preenchido.replaceAll(`$${i + 1}`, literal);
    });
    const saida = sql(
      `select coalesce(json_agg(t), '[]') from (${preenchido.replace(/;\s*$/, "")}) t;`,
    ).trim();
    return { rows: JSON.parse(saida || "[]") as Array<Record<string, unknown>> };
  },
};

beforeAll(() => {
  semear();
  sql(`
    insert into public.contacts (id, organization_id, name)
      values ('${CONTATO_REVOGADO}', '${ORG_A}', 'revogado'),
             ('${CONTATO_DE_CONTA_INATIVA}', '${ORG_A}', 'conta inativa'),
             ('${CONTATO_SEM_VINCULO}', '${ORG_A}', 'sem vinculo')
      on conflict (id) do nothing;

    insert into public.delivery_accounts
      (id, organization_id, label, empresa_key_encrypted, cliente_key_encrypted, base_url, active)
      values ('${CONTA_INATIVA}', '${ORG_A}', 'conta desativada',
              public.fn_encrypt_oauth('x'), public.fn_encrypt_oauth('y'),
              'https://exemplo.invalid', false)
      on conflict (id) do nothing;

    insert into public.delivery_account_contacts (organization_id, account_id, contact_id, revoked_at)
      values ('${ORG_A}', '${CONTA_A}', '${CONTATO_OK}', null),
             ('${ORG_A}', '${CONTA_A}', '${CONTATO_REVOGADO}', now()),
             ('${ORG_A}', '${CONTA_INATIVA}', '${CONTATO_DE_CONTA_INATIVA}', null),
             ('${ORG_B}', '${CONTA_B}', '${CONTATO_B}', null)
      on conflict (account_id, contact_id) do nothing;
  `);
});

describe("autorização contra Postgres (SPEC-04 §3)", () => {
  it("controle positivo: o contato autorizado RESOLVE a conta", async () => {
    const conta = await resolverContaDoContato(db, ORG_A, CONTATO_OK);
    expect(conta, "sem este verde, todos os nulos abaixo são verde por vazio").not.toBeNull();
    expect(conta?.accountId).toBe(CONTA_A);
  });

  it("⭐ T-40: vínculo REVOGADO não resolve", async () => {
    expect(await resolverContaDoContato(db, ORG_A, CONTATO_REVOGADO)).toBeNull();
  });

  it("⭐ T-40: conta INATIVA não resolve", async () => {
    expect(await resolverContaDoContato(db, ORG_A, CONTATO_DE_CONTA_INATIVA)).toBeNull();
  });

  it("T-40: contato sem vínculo nenhum não resolve", async () => {
    expect(await resolverContaDoContato(db, ORG_A, CONTATO_SEM_VINCULO)).toBeNull();
  });

  it("⭐ T-41: o contato da organização B não alcança a conta dela por A, nem o contrário", async () => {
    // Controle: pela organização certa, B resolve.
    expect(await resolverContaDoContato(db, ORG_B, CONTATO_B)).not.toBeNull();
    // E pela errada, não.
    expect(await resolverContaDoContato(db, ORG_A, CONTATO_B)).toBeNull();
    expect(await resolverContaDoContato(db, ORG_B, CONTATO_OK)).toBeNull();
  });

  it("a conta resolvida traz o modo e o endereço da instância, que variam por conta", async () => {
    const conta = await resolverContaDoContato(db, ORG_A, CONTATO_OK);
    expect(conta?.mode).toBe("observacao"); // toda conta nasce em observação (P-08)
    expect(conta?.baseUrl).toMatch(/^https?:\/\//);
  });
});
