/**
 * SPEC-02 §5 — T-01, T-02, T-03, T-08 e T-13. Roda só via `pnpm test:db`.
 *
 * Cada pergunta tem o controle positivo que impede o verde por vazio: ninguém
 * "não enxerga" uma linha que nunca existiu.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { GOV_AGENT_A, GOV_VIEWER, sql } from "./gov-helpers";
import {
  CONTA_A,
  CONTA_B,
  CONTATO_B,
  CONVERSA_B,
  ORG_A,
  ORG_B,
  SEGREDO_CLIENTE,
  SEGREDO_EMPRESA,
  USER_B,
  comoPapel,
  contarComo,
  contatoDe,
  conversaDe,
  inserirSolicitacao,
  semear,
  tentar,
} from "./entregas-helpers";

const PAPEIS = ["anon", "authenticated", "service_role"] as const;

beforeAll(() => {
  semear();
  sql(`
    ${inserirSolicitacao({ seq: 1, conversa: conversaDe(1), contato: contatoDe(1) })}
    ${inserirSolicitacao({ seq: 1, org: ORG_B, conta: CONTA_B, conversa: CONVERSA_B, contato: CONTATO_B })}
    insert into public.delivery_account_contacts (organization_id, account_id, contact_id)
      values ('${ORG_A}', '${CONTA_A}', '${contatoDe(1)}'), ('${ORG_B}', '${CONTA_B}', '${CONTATO_B}');
    insert into public.delivery_api_calls (organization_id, attempt_id, operation, phase)
      values ('${ORG_A}', gen_random_uuid(), 'consultar_valores', 'requested'),
             ('${ORG_B}', gen_random_uuid(), 'consultar_valores', 'requested');
  `);
});

describe("T-01 — isolamento entre duas organizações no SELECT", () => {
  const LEITURAS = [
    "delivery_account_contacts",
    "delivery_requests",
    "delivery_api_calls",
  ] as const;

  it.each(LEITURAS)("%s: cada membro lê só a linha da própria organização", (tabela) => {
    // Controle positivo: as duas linhas existem de verdade.
    expect(contarComo("postgres", null, `select count(*) from public.${tabela};`)).toBe(2);
    expect(contarComo("authenticated", GOV_AGENT_A, `select count(*) from public.${tabela};`)).toBe(
      1,
    );
    expect(contarComo("authenticated", USER_B, `select count(*) from public.${tabela};`)).toBe(1);
  });

  it.each(LEITURAS)(
    "%s: o membro de A não alcança a linha de B, nem pedindo pelo id da organização",
    (tabela) => {
      expect(
        contarComo(
          "authenticated",
          GOV_AGENT_A,
          `select count(*) from public.${tabela} where organization_id = '${ORG_B}';`,
        ),
      ).toBe(0);
      expect(
        contarComo(
          "authenticated",
          USER_B,
          `select count(*) from public.${tabela} where organization_id = '${ORG_A}';`,
        ),
      ).toBe(0);
    },
  );

  it.each(LEITURAS)(
    "%s: um papel só de leitura (viewer) também lê — 'membros', sem exigir papel",
    (tabela) => {
      expect(
        contarComo("authenticated", GOV_VIEWER, `select count(*) from public.${tabela};`),
      ).toBe(1);
    },
  );

  it.each(LEITURAS)("%s: usuário sem vínculo nenhum lê zero", (tabela) => {
    expect(
      contarComo(
        "authenticated",
        "e17e0000-9999-4000-8000-000000000999",
        `select count(*) from public.${tabela};`,
      ),
    ).toBe(0);
  });

  it.each(LEITURAS)("%s: authenticated NÃO escreve (escrita só pelo service role)", (tabela) => {
    const colunas: Record<string, string> = {
      delivery_account_contacts: `insert into public.${tabela} (organization_id, account_id, contact_id) values ('${ORG_A}', '${CONTA_A}', '${contatoDe(2)}')`,
      delivery_requests: `update public.${tabela} set state = 'ABANDONADO' where organization_id = '${ORG_A}'`,
      delivery_api_calls: `insert into public.${tabela} (organization_id, attempt_id, operation, phase) values ('${ORG_A}', gen_random_uuid(), 'solicitar', 'requested')`,
    };
    expect(comoPapel("authenticated", GOV_AGENT_A, colunas[tabela]!)).toMatch(/permission denied/i);
    expect(comoPapel("anon", null, `select count(*) from public.${tabela}`)).toMatch(
      /permission denied/i,
    );
  });
});

describe("T-02 — delivery_accounts é inacessível ao papel authenticated", () => {
  it("controle positivo: as três contas existem e o service_role as lê", () => {
    expect(contarComo("postgres", null, "select count(*) from public.delivery_accounts;")).toBe(3);
    expect(contarComo("service_role", null, "select count(*) from public.delivery_accounts;")).toBe(
      3,
    );
  });

  it.each(["anon", "authenticated"] as const)("%s: leitura e escrita recusadas", (papel) => {
    const como = papel === "authenticated" ? GOV_AGENT_A : null;
    expect(comoPapel(papel, como, "select count(*) from public.delivery_accounts")).toMatch(
      /permission denied/i,
    );
    expect(
      comoPapel(papel, como, "select empresa_key_encrypted from public.delivery_accounts"),
    ).toMatch(/permission denied/i);
    expect(
      comoPapel(
        papel,
        como,
        `insert into public.delivery_accounts (organization_id, label, empresa_key_encrypted, cliente_key_encrypted, base_url)
         values ('${ORG_A}', 'x', '\\x00', '\\x00', 'https://x.invalid.test')`,
      ),
    ).toMatch(/permission denied/i);
    expect(comoPapel(papel, como, "update public.delivery_accounts set active = false")).toMatch(
      /permission denied/i,
    );
    expect(comoPapel(papel, como, "delete from public.delivery_accounts")).toMatch(
      /permission denied/i,
    );
  });

  it("RLS ligada e SEM policy: nem a RLS abriria a porta (defesa em profundidade)", () => {
    expect(
      sql(
        `select relrowsecurity::text from pg_class where oid = 'public.delivery_accounts'::regclass;`,
      ),
    ).toBe("true");
    expect(
      sql(`select count(*) from pg_policy where polrelid = 'public.delivery_accounts'::regclass;`),
    ).toBe("0");
  });

  it("(organization_id, label) é único", () => {
    const e = tentar(`insert into public.delivery_accounts
      (organization_id, label, empresa_key_encrypted, cliente_key_encrypted, base_url)
      values ('${ORG_A}', 'conta-a', '\\x00', '\\x00', 'https://x.invalid.test');`);
    expect(e).toMatch(/duplicate key|unique/i);
    // O mesmo rótulo em OUTRA organização é permitido.
    expect(
      tentar(`insert into public.delivery_accounts
        (organization_id, label, empresa_key_encrypted, cliente_key_encrypted, base_url)
        values ('${ORG_B}', 'conta-a', '\\x00', '\\x00', 'https://x.invalid.test');`),
    ).toBeNull();
  });

  it("a conta nasce em observação, com next_seq 0 e ativa", () => {
    const linha = sql(`select mode || '|' || next_seq::text || '|' || active::text
                          from public.delivery_accounts where id = '${CONTA_A}';`);
    expect(linha).toBe("observacao|0|true");
    expect(
      tentar(`update public.delivery_accounts set mode = 'qualquer' where id = '${CONTA_A}';`),
    ).toMatch(/check/i);
  });
});

describe("T-03 — contato de outra organização é rejeitado em delivery_account_contacts", () => {
  it("controle positivo: contato da própria organização entra", () => {
    expect(
      tentar(`insert into public.delivery_account_contacts (organization_id, account_id, contact_id)
              values ('${ORG_A}', '${CONTA_A}', '${contatoDe(3)}');`),
    ).toBeNull();
  });

  it("contato de B numa conta de A é recusado pelo trigger", () => {
    expect(
      tentar(`insert into public.delivery_account_contacts (organization_id, account_id, contact_id)
              values ('${ORG_A}', '${CONTA_A}', '${CONTATO_B}');`),
    ).toMatch(/organization_id deve coincidir/);
  });

  it("contato de A numa conta de B é recusado", () => {
    expect(
      tentar(`insert into public.delivery_account_contacts (organization_id, account_id, contact_id)
              values ('${ORG_B}', '${CONTA_B}', '${contatoDe(4)}');`),
    ).toMatch(/organization_id deve coincidir/);
  });

  it("a organization_id da linha também tem de coincidir com a da conta e a do contato", () => {
    expect(
      tentar(`insert into public.delivery_account_contacts (organization_id, account_id, contact_id)
              values ('${ORG_B}', '${CONTA_A}', '${contatoDe(5)}');`),
    ).toMatch(/organization_id deve coincidir/);
  });

  it("o UPDATE não contorna: trocar o contato por um de outra organização é recusado", () => {
    expect(
      tentar(`update public.delivery_account_contacts set contact_id = '${CONTATO_B}'
              where account_id = '${CONTA_A}' and contact_id = '${contatoDe(3)}';`),
    ).toMatch(/organization_id deve coincidir/);
  });

  it("(account_id, contact_id) é único", () => {
    expect(
      tentar(`insert into public.delivery_account_contacts (organization_id, account_id, contact_id)
              values ('${ORG_A}', '${CONTA_A}', '${contatoDe(3)}');`),
    ).toMatch(/duplicate key|unique/i);
  });

  it("revogar é marcar revoked_at, e a linha continua (histórico)", () => {
    sql(`update public.delivery_account_contacts set revoked_at = now()
          where account_id = '${CONTA_A}' and contact_id = '${contatoDe(3)}';`);
    expect(
      sql(`select (revoked_at is not null)::text from public.delivery_account_contacts
            where account_id = '${CONTA_A}' and contact_id = '${contatoDe(3)}';`),
    ).toBe("true");
  });
});

describe("T-08 — delivery_api_calls é append-only", () => {
  it("controle positivo: o service_role INSERE e lê", () => {
    expect(
      comoPapel(
        "service_role",
        null,
        `insert into public.delivery_api_calls (organization_id, attempt_id, operation, phase)
         values ('${ORG_A}', gen_random_uuid(), 'solicitar', 'requested')`,
      ),
    ).toBeNull();
    expect(
      contarComo("service_role", null, "select count(*) from public.delivery_api_calls;"),
    ).toBeGreaterThan(0);
  });

  it.each(PAPEIS)("%s: UPDATE, DELETE e TRUNCATE recusados", (papel) => {
    expect(
      comoPapel(papel, null, "update public.delivery_api_calls set http_status = 200"),
    ).toMatch(/permission denied/i);
    expect(comoPapel(papel, null, "delete from public.delivery_api_calls")).toMatch(
      /permission denied/i,
    );
    expect(comoPapel(papel, null, "truncate public.delivery_api_calls")).toMatch(
      /permission denied/i,
    );
  });

  it("o catálogo confirma: nenhum dos três papéis (nem PUBLIC) tem U/D/T; o dono não é afetado", () => {
    for (const papel of PAPEIS) {
      for (const priv of ["UPDATE", "DELETE", "TRUNCATE"]) {
        expect(
          sql(
            `select has_table_privilege('${papel}', 'public.delivery_api_calls', '${priv}')::text;`,
          ),
          `${papel} tem ${priv}`,
        ).toBe("false");
      }
    }
    expect(
      sql(`select count(*) from pg_class c,
                  aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
            where c.oid = 'public.delivery_api_calls'::regclass
              and a.grantee = 0 and a.privilege_type in ('UPDATE','DELETE','TRUNCATE');`),
    ).toBe("0");
    expect(
      sql(
        `select has_table_privilege('service_role', 'public.delivery_api_calls', 'INSERT')::text;`,
      ),
    ).toBe("true");
  });

  it("a regra vale para a tabela inteira, e não para uma lista fixa que esqueça outra (as outras três continuam graváveis)", () => {
    // Sem este controle, "revogar tudo de todas as tabelas" passaria nos casos acima.
    expect(
      sql(
        `select has_table_privilege('service_role', 'public.delivery_requests', 'UPDATE')::text;`,
      ),
    ).toBe("true");
    expect(
      sql(
        `select has_table_privilege('service_role', 'public.delivery_accounts', 'UPDATE')::text;`,
      ),
    ).toBe("true");
  });
});

describe("T-13 — as chaves guardam bytes cifrados, não o texto original", () => {
  it("as duas colunas são bytea", () => {
    expect(
      sql(`select string_agg(column_name || ':' || data_type, ',' order by column_name)
             from information_schema.columns
            where table_schema = 'public' and table_name = 'delivery_accounts'
              and column_name in ('empresa_key_encrypted', 'cliente_key_encrypted');`),
    ).toBe("cliente_key_encrypted:bytea,empresa_key_encrypted:bytea");
  });

  it("o texto original não está legível na coluna", () => {
    for (const [coluna, segredo] of [
      ["empresa_key_encrypted", SEGREDO_EMPRESA],
      ["cliente_key_encrypted", SEGREDO_CLIENTE],
    ] as const) {
      const cru = sql(
        `select encode(${coluna}, 'escape') from public.delivery_accounts where id = '${CONTA_A}';`,
      );
      expect(cru.includes(segredo), `${coluna} tem o segredo em claro`).toBe(false);
      // E o hexadecimal dos bytes também não contém o texto em hex.
      const hex = sql(
        `select encode(${coluna}, 'hex') from public.delivery_accounts where id = '${CONTA_A}';`,
      );
      expect(hex.includes(Buffer.from(segredo).toString("hex"))).toBe(false);
    }
  });

  it("controle positivo: é cifra de verdade — o roundtrip por fn_decrypt_oauth devolve o original", () => {
    // Sem isto, gravar lixo qualquer também passaria "não está em claro".
    expect(
      sql(
        `select public.fn_decrypt_oauth(empresa_key_encrypted) from public.delivery_accounts where id = '${CONTA_A}';`,
      ),
    ).toBe(SEGREDO_EMPRESA);
    expect(
      sql(
        `select public.fn_decrypt_oauth(cliente_key_encrypted) from public.delivery_accounts where id = '${CONTA_A}';`,
      ),
    ).toBe(SEGREDO_CLIENTE);
  });

  it("duas cifras do mesmo texto diferem (sal): a coluna não é um hash determinístico nem o texto", () => {
    const a = sql(
      `select encode(empresa_key_encrypted, 'hex') from public.delivery_accounts where id = '${CONTA_A}';`,
    );
    const b = sql(`select encode(public.fn_encrypt_oauth('${SEGREDO_EMPRESA}'), 'hex');`);
    expect(a).not.toBe(b);
  });
});

describe("LGPD — anonimizar o contato redige o payload da solicitação (modulo_secoes_lgpd, ADR-0002 D8)", () => {
  it("a seção de delivery_requests está declarada", () => {
    expect(
      sql(`select modulo || '|' || tabela || '|' || ligacao
             from public.modulo_secoes_lgpd where modulo = 'entregas' and tabela = 'delivery_requests';`),
    ).toBe("entregas|delivery_requests|organization_id = $1 and contact_id = $2");
  });

  it("anonimizar o contato 1 zera payload e payload_hash dele — e só dele", () => {
    sql(`
      ${inserirSolicitacao({ seq: 2, conversa: conversaDe(2), contato: contatoDe(2) })}
    `);
    expect(
      sql(
        `select count(*) from public.delivery_requests where payload is not null and organization_id = '${ORG_A}';`,
      ),
    ).toBe("2");
    sql(
      `update public.contacts set is_anonymized = true, anonymized_at = now() where id = '${contatoDe(1)}';`,
    );
    expect(
      sql(`select (payload is null)::text || '|' || (payload_hash is null)::text
             from public.delivery_requests where contact_id = '${contatoDe(1)}';`),
    ).toBe("true|true");
    expect(
      sql(`select (payload is null)::text || '|' || (payload_hash is null)::text
             from public.delivery_requests where contact_id = '${contatoDe(2)}';`),
    ).toBe("false|false");
    // O resto da linha sobrevive: o código do pedido e o estado são do negócio, não da pessoa.
    expect(
      sql(
        `select ref_code || '|' || state from public.delivery_requests where contact_id = '${contatoDe(1)}';`,
      ),
    ).toBe("SOC-0001|RASCUNHO");
  });
});
