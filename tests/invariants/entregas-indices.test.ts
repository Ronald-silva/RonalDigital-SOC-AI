/**
 * SPEC-02 §5 — T-04, T-05 e T-09, mais o espelho do vocabulário de estados.
 * Roda só via `pnpm test:db`.
 *
 * Os índices são provados pelo EFEITO (a segunda linha é recusada, e pelo índice
 * certo — o nome vem na mensagem do Postgres), nunca pela leitura do texto da
 * migration. E cada recusa tem o seu controle positivo logo ao lado.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { ESTADOS } from "@/lib/entregas/estados";

import { sql } from "./gov-helpers";
import {
  CONTA_A,
  CONTA_A2,
  ORG_A,
  contatoDe,
  conversaDe,
  inserirSolicitacao,
  semear,
  tentar,
} from "./entregas-helpers";

beforeAll(() => {
  semear();
});

const IDX_MONTAGEM = "delivery_requests_uma_em_montagem_por_conversa_uidx";
const IDX_SEQ = "delivery_requests_account_seq_uidx";
const IDX_REF = "delivery_requests_account_ref_code_uidx";
const IDX_COD = "delivery_requests_account_cod_uidx";
const IDX_FASE = "delivery_api_calls_attempt_phase_uidx";

describe("T-04 — uma solicitação em montagem por conversa (índice a)", () => {
  const C = (n: number) => ({ conversa: conversaDe(n), contato: contatoDe(n) });

  it("a segunda em montagem na MESMA conversa é recusada, nos três estados de montagem", () => {
    expect(tentar(inserirSolicitacao({ seq: 1, ...C(1) }))).toBeNull();

    for (const estado of ["RASCUNHO", "COTADO", "AGUARDANDO_CONFIRMACAO"]) {
      // O que já está na conversa muda de estado e a nova tenta entrar em qualquer um dos três.
      sql(
        `update public.delivery_requests set state = '${estado}' where seq = 1 and account_id = '${CONTA_A}';`,
      );
      for (const novo of ["RASCUNHO", "COTADO", "AGUARDANDO_CONFIRMACAO"]) {
        const e = tentar(inserirSolicitacao({ seq: 2, ...C(1), estado: novo }));
        expect(e, `${estado} + ${novo} deveria ser recusado`).toMatch(new RegExp(IDX_MONTAGEM));
      }
    }
  });

  it("depois de um estado terminal, uma nova é aceita", () => {
    for (const terminal of ["CRIADO", "REJEITADO", "ABANDONADO", "TRANSFERIDO"]) {
      sql(
        `update public.delivery_requests set state = '${terminal}' where seq = 1 and account_id = '${CONTA_A}';`,
      );
      const seq = 10 + ["CRIADO", "REJEITADO", "ABANDONADO", "TRANSFERIDO"].indexOf(terminal);
      expect(tentar(inserirSolicitacao({ seq, ...C(1) })), terminal).toBeNull();
      // Libera a vaga para o próximo estado terminal do laço.
      sql(
        `update public.delivery_requests set state = 'ABANDONADO' where seq = ${seq} and account_id = '${CONTA_A}';`,
      );
    }
  });

  it("estados fora da montagem (CONFIRMADO, ENVIANDO, INCERTO) convivem com uma nova em montagem", () => {
    expect(tentar(inserirSolicitacao({ seq: 20, ...C(2), estado: "CONFIRMADO" }))).toBeNull();
    expect(tentar(inserirSolicitacao({ seq: 21, ...C(2), estado: "ENVIANDO" }))).toBeNull();
    expect(tentar(inserirSolicitacao({ seq: 22, ...C(2), estado: "INCERTO" }))).toBeNull();
    // ...e a conversa ainda aceita UMA em montagem, não duas.
    expect(tentar(inserirSolicitacao({ seq: 23, ...C(2), estado: "RASCUNHO" }))).toBeNull();
    expect(tentar(inserirSolicitacao({ seq: 24, ...C(2), estado: "RASCUNHO" }))).toMatch(
      new RegExp(IDX_MONTAGEM),
    );
  });

  it("outra conversa não é afetada, nem da mesma conta", () => {
    expect(tentar(inserirSolicitacao({ seq: 30, ...C(3) }))).toBeNull();
    expect(tentar(inserirSolicitacao({ seq: 31, ...C(4) }))).toBeNull();
  });

  it("o índice é parcial e único (catálogo)", () => {
    const def = sql(
      `select indexdef from pg_indexes where schemaname = 'public' and indexname = '${IDX_MONTAGEM}';`,
    );
    expect(def).toMatch(/UNIQUE INDEX/);
    expect(def).toMatch(/\(conversation_id\)/);
    expect(def).toMatch(/RASCUNHO/);
    expect(def).toMatch(/COTADO/);
    expect(def).toMatch(/AGUARDANDO_CONFIRMACAO/);
    expect(def).not.toMatch(/CRIADO|ENVIANDO|INCERTO/);
  });
});

describe("T-05 — índices únicos de seq, ref_code e tem_entrega_cod (b, c, d)", () => {
  it("(b) (account_id, seq): o mesmo seq na mesma conta é recusado", () => {
    expect(
      tentar(
        inserirSolicitacao({
          conta: CONTA_A2,
          seq: 1,
          conversa: conversaDe(5),
          contato: contatoDe(5),
        }),
      ),
    ).toBeNull();
    const e = tentar(
      inserirSolicitacao({
        conta: CONTA_A2,
        seq: 1,
        refCode: "SOC-7001",
        conversa: conversaDe(6),
        contato: contatoDe(6),
      }),
    );
    expect(e).toMatch(new RegExp(IDX_SEQ));
  });

  it("(b) o mesmo seq em OUTRA conta é permitido (o número é da conta)", () => {
    // O seq 1 já existe na CONTA_A (T-04) e foi aceito na CONTA_A2 acima: o número é da conta.
    expect(
      sql(`select count(distinct account_id) from public.delivery_requests where seq = 1;`),
    ).toBe("2");
  });

  it("(c) (account_id, ref_code): o mesmo código com seq diferente é recusado", () => {
    const e = tentar(
      inserirSolicitacao({
        conta: CONTA_A2,
        seq: 2,
        refCode: "SOC-0001",
        conversa: conversaDe(6),
        contato: contatoDe(6),
      }),
    );
    expect(e).toMatch(new RegExp(IDX_REF));
  });

  it("ref_code tem o formato SOC- mais quatro ou mais dígitos", () => {
    for (const ruim of ["SOC-12", "soc-0001", "SOC-ABCD", "0001", "SOC-"]) {
      expect(
        tentar(
          inserirSolicitacao({
            conta: CONTA_A2,
            seq: 50,
            refCode: ruim,
            conversa: conversaDe(6),
            contato: contatoDe(6),
          }),
        ),
        ruim,
      ).toMatch(/check/i);
    }
    // Acima de 9999 o número passa de quatro dígitos e não trunca.
    expect(
      tentar(
        inserirSolicitacao({
          conta: CONTA_A2,
          seq: 12345,
          conversa: conversaDe(6),
          contato: contatoDe(6),
        }),
      ),
    ).toBeNull();
    expect(
      sql(
        `select ref_code from public.delivery_requests where account_id = '${CONTA_A2}' and seq = 12345;`,
      ),
    ).toBe("SOC-12345");
  });

  it("(d) (account_id, tem_entrega_cod): o mesmo código criado na mesma conta é recusado", () => {
    expect(
      tentar(
        inserirSolicitacao({
          seq: 40,
          conversa: conversaDe(8),
          contato: contatoDe(8),
          estado: "CRIADO",
          cod: "COD-1",
        }),
      ),
    ).toBeNull();
    const e = tentar(
      inserirSolicitacao({
        seq: 41,
        conversa: conversaDe(8),
        contato: contatoDe(8),
        estado: "CRIADO",
        cod: "COD-1",
      }),
    );
    expect(e).toMatch(new RegExp(IDX_COD));
  });

  it("(d) é parcial: vários nulos convivem, e o mesmo código em outra conta passa", () => {
    expect(
      tentar(
        inserirSolicitacao({
          seq: 42,
          conversa: conversaDe(8),
          contato: contatoDe(8),
          estado: "ABANDONADO",
        }),
      ),
    ).toBeNull();
    expect(
      tentar(
        inserirSolicitacao({
          seq: 43,
          conversa: conversaDe(8),
          contato: contatoDe(8),
          estado: "ABANDONADO",
        }),
      ),
    ).toBeNull();
    expect(
      tentar(
        inserirSolicitacao({
          conta: CONTA_A2,
          seq: 60,
          conversa: conversaDe(8),
          contato: contatoDe(8),
          estado: "CRIADO",
          cod: "COD-1",
        }),
      ),
    ).toBeNull();
  });

  it("o catálogo confirma que os quatro são índices ÚNICOS, com as colunas certas", () => {
    const def = (n: string) =>
      sql(`select indexdef from pg_indexes where schemaname = 'public' and indexname = '${n}';`);
    expect(def(IDX_SEQ)).toMatch(/UNIQUE INDEX.*\(account_id, seq\)/);
    expect(def(IDX_REF)).toMatch(/UNIQUE INDEX.*\(account_id, ref_code\)/);
    expect(def(IDX_COD)).toMatch(/UNIQUE INDEX.*\(account_id, tem_entrega_cod\)/);
    expect(def(IDX_COD)).toMatch(/WHERE.*tem_entrega_cod IS NOT NULL/);
  });
});

describe("T-09 — (attempt_id, phase) é único em delivery_api_calls", () => {
  const ATTEMPT = "e17e0000-aaaa-4000-8000-000000000001";
  const chamada = (
    fase: "requested" | "finished",
    extra = "",
    attempt = ATTEMPT,
    op = "solicitar",
  ) =>
    `insert into public.delivery_api_calls (organization_id, attempt_id, operation, phase ${extra ? ", outcome" : ""})
     values ('${ORG_A}', '${attempt}', '${op}', '${fase}' ${extra ? `, ${extra}` : ""});`;

  it("a segunda fase 'requested' do mesmo attempt é recusada; as duas fases distintas convivem", () => {
    expect(tentar(chamada("requested"))).toBeNull();
    expect(tentar(chamada("requested"))).toMatch(new RegExp(IDX_FASE));
    expect(tentar(chamada("finished", "'ok'"))).toBeNull();
    expect(tentar(chamada("finished", "'timeout'"))).toMatch(new RegExp(IDX_FASE));
  });

  it("outro attempt não é afetado", () => {
    expect(tentar(chamada("requested", "", "e17e0000-aaaa-4000-8000-000000000002"))).toBeNull();
  });

  it("outcome é nulo em 'requested' e obrigatório em 'finished'", () => {
    const novo = "e17e0000-aaaa-4000-8000-000000000003";
    expect(tentar(chamada("requested", "'ok'", novo))).toMatch(/check/i);
    expect(tentar(chamada("finished", "null", novo))).toMatch(/check/i);
    expect(tentar(chamada("finished", "'erro'", novo))).toBeNull();
  });

  it("operation e outcome só aceitam o vocabulário da SPEC", () => {
    const novo = "e17e0000-aaaa-4000-8000-000000000004";
    expect(tentar(chamada("requested", "", novo, "cancelar"))).toMatch(/check/i);
    expect(tentar(chamada("finished", "'talvez'", novo))).toMatch(/check/i);
    const ops = ["consultar_valores", "solicitar", "consultar"];
    for (const op of ops) {
      const attempt = `e17e0000-aaaa-4000-8000-0000000001${(ops.indexOf(op) + 1).toString(16).padStart(2, "0")}`;
      expect(tentar(chamada("requested", "", attempt, op)), op).toBeNull();
    }
  });

  it("request_id é nulo em cotação (não há solicitação ainda)", () => {
    expect(
      sql(
        `select count(*) from public.delivery_api_calls where request_id is null and organization_id = '${ORG_A}';`,
      ),
    ).not.toBe("0");
  });
});

describe("vocabulário — os dez estados do banco são os do TypeScript (par exigido pela doutrina)", () => {
  it("o CHECK de delivery_requests.state aceita exatamente ESTADOS", () => {
    const def = sql(`select pg_get_constraintdef(c.oid) from pg_constraint c
                      where c.conrelid = 'public.delivery_requests'::regclass and c.contype = 'c'
                        and pg_get_constraintdef(c.oid) ~ 'RASCUNHO';`);
    expect(def, "não achei o CHECK de state").not.toBe("");
    const noBanco = [...def.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]!).sort();
    expect([...new Set(noBanco)]).toEqual([...ESTADOS].sort());
  });

  it("um estado fora do vocabulário é recusado", () => {
    expect(
      tentar(
        inserirSolicitacao({
          conta: CONTA_A2,
          seq: 70,
          estado: "EM_ROTA",
          conversa: conversaDe(6),
          contato: contatoDe(6),
        }),
      ),
    ).toMatch(/check/i);
  });
});
