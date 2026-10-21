/**
 * SPEC-02 §5 — T-06, T-07 e T-10. Roda só via `pnpm test:db`.
 *
 * Concorrência de verdade: cada chamada abre a SUA sessão (`docker exec psql` num
 * processo próprio), e não duas chamadas na mesma conexão. É o que faz "só uma
 * vence" ser medido pelo Postgres e não suposto.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { TransicaoInvalidaError, transicionar } from "@/lib/entregas/estados";
import { criarRascunho } from "@/lib/entregas/rascunho";

import { sql } from "./gov-helpers";
import {
  CONTA_A,
  CONTA_A2,
  CONVERSA_B,
  ORG_A,
  ORG_B,
  contatoDe,
  conversaDe,
  dbDeTeste,
  inserirSolicitacao,
  psqlAsync,
  semear,
} from "./entregas-helpers";

const db = dbDeTeste();

beforeAll(() => {
  semear();
});

const estadoDe = (id: string) =>
  sql(`select state || '|' || revision::text from public.delivery_requests where id = '${id}';`);

describe("T-06 — duas transições concorrentes a partir do mesmo estado: só uma vence (I-2)", () => {
  it("seis sessões tentam CONFIRMADO → ENVIANDO ao mesmo tempo: exatamente uma recebe a linha", async () => {
    const id = "e17e0000-bbbb-4000-8000-000000000001";
    sql(
      inserirSolicitacao({
        id,
        seq: 1,
        conversa: conversaDe(1),
        contato: contatoDe(1),
        estado: "CONFIRMADO",
      }),
    );

    const r = await Promise.all(
      Array.from({ length: 6 }, () => transicionar(db, id, "CONFIRMADO", "ENVIANDO", 0, ORG_A)),
    );
    const vencedoras = r.filter((x) => x !== null);
    expect(vencedoras).toHaveLength(1);
    expect(vencedoras[0]).toEqual({ id, state: "ENVIANDO", revision: 1 });
    // O banco concorda: um único salto de revisão, e o estado final é o do vencedor.
    expect(estadoDe(id)).toBe("ENVIANDO|1");
  }, 60_000);

  it("sobreposição FORÇADA: quem chega com a linha travada espera, reavalia e perde", async () => {
    const id = "e17e0000-bbbb-4000-8000-000000000002";
    sql(
      inserirSolicitacao({
        id,
        seq: 2,
        conversa: conversaDe(2),
        contato: contatoDe(2),
        estado: "CONFIRMADO",
      }),
    );

    // A: segura a transação 3 s DEPOIS do UPDATE — o lock da linha fica retido.
    const a = psqlAsync(`
      begin;
      update public.delivery_requests
         set state = 'ENVIANDO', revision = revision + 1
       where id = '${id}' and state = 'CONFIRMADO' and revision = 0
       returning id;
      select pg_sleep(3);
      commit;
    `);
    await new Promise((r) => setTimeout(r, 1500));

    // B: a MESMA transição, pela lib, enquanto A segura a linha.
    const inicio = Date.now();
    const b = await transicionar(db, id, "CONFIRMADO", "ENVIANDO", 0, ORG_A);
    const espera = Date.now() - inicio;
    const saidaA = await a;

    expect(saidaA, "A não chegou a atualizar a linha antes de B").toContain(id);
    expect(b, "B venceu uma corrida que já estava perdida").toBeNull();
    // Prova de que B ESPEROU o lock em vez de passar por cima: ficou preso até A comitar.
    expect(espera, `B respondeu em ${espera} ms: não esperou o lock`).toBeGreaterThan(900);
    expect(estadoDe(id)).toBe("ENVIANDO|1");
  }, 60_000);

  it("revisão velha perde: a mesma transição com revisão desatualizada devolve null e não mexe na linha", async () => {
    const id = "e17e0000-bbbb-4000-8000-000000000003";
    sql(
      inserirSolicitacao({
        id,
        seq: 3,
        conversa: conversaDe(3),
        contato: contatoDe(3),
        estado: "COTADO",
      }),
    );
    expect(await transicionar(db, id, "COTADO", "AGUARDANDO_CONFIRMACAO", 5, ORG_A)).toBeNull();
    expect(estadoDe(id)).toBe("COTADO|0");
    expect(await transicionar(db, id, "COTADO", "AGUARDANDO_CONFIRMACAO", 0, ORG_A)).toEqual({
      id,
      state: "AGUARDANDO_CONFIRMACAO",
      revision: 1,
    });
    // A mesma revisão 0 de novo (replay) já não vale.
    expect(await transicionar(db, id, "COTADO", "AGUARDANDO_CONFIRMACAO", 0, ORG_A)).toBeNull();
  }, 60_000);

  it("a organização entra no WHERE: com a organização errada a linha não é alcançada (service role não bypassa o tenant)", async () => {
    const id = "e17e0000-bbbb-4000-8000-000000000004";
    sql(
      inserirSolicitacao({
        id,
        seq: 4,
        conversa: conversaDe(4),
        contato: contatoDe(4),
        estado: "RASCUNHO",
      }),
    );
    expect(await transicionar(db, id, "RASCUNHO", "COTADO", 0, ORG_B)).toBeNull();
    expect(estadoDe(id)).toBe("RASCUNHO|0");
  }, 60_000);

  it("cada transição sobe a revisão em exatamente 1 e carimba updated_at", async () => {
    const id = "e17e0000-bbbb-4000-8000-000000000005";
    sql(
      inserirSolicitacao({
        id,
        seq: 5,
        conversa: conversaDe(5),
        contato: contatoDe(5),
        estado: "RASCUNHO",
      }),
    );
    const antes = sql(`select updated_at::text from public.delivery_requests where id = '${id}';`);
    await new Promise((r) => setTimeout(r, 20));
    await transicionar(db, id, "RASCUNHO", "COTADO", 0, ORG_A);
    await transicionar(db, id, "COTADO", "RASCUNHO", 1, ORG_A);
    expect(estadoDe(id)).toBe("RASCUNHO|2");
    expect(
      sql(
        `select (updated_at > '${antes}'::timestamptz)::text from public.delivery_requests where id = '${id}';`,
      ),
    ).toBe("true");
  }, 60_000);
});

describe("T-07 — transição fora da tabela lança erro tipado; ENVIANDO nunca volta a CONFIRMADO (I-3)", () => {
  it("ENVIANDO → CONFIRMADO lança TransicaoInvalidaError e a linha não muda", async () => {
    const id = "e17e0000-cccc-4000-8000-000000000001";
    sql(
      inserirSolicitacao({
        id,
        seq: 6,
        conversa: conversaDe(6),
        contato: contatoDe(6),
        estado: "ENVIANDO",
      }),
    );
    await expect(transicionar(db, id, "ENVIANDO", "CONFIRMADO", 0, ORG_A)).rejects.toBeInstanceOf(
      TransicaoInvalidaError,
    );
    expect(estadoDe(id)).toBe("ENVIANDO|0");
  }, 60_000);

  it("'SIM duplicado': repetir CONFIRMADO → ENVIANDO sobre uma linha que já está ENVIANDO não envia de novo", async () => {
    const id = "e17e0000-cccc-4000-8000-000000000002";
    sql(
      inserirSolicitacao({
        id,
        seq: 7,
        conversa: conversaDe(7),
        contato: contatoDe(7),
        estado: "CONFIRMADO",
      }),
    );
    expect(await transicionar(db, id, "CONFIRMADO", "ENVIANDO", 0, ORG_A)).not.toBeNull();
    // O segundo SIM chega com a revisão que o primeiro viu: o par é válido na tabela, mas o estado já saiu de CONFIRMADO.
    expect(await transicionar(db, id, "CONFIRMADO", "ENVIANDO", 0, ORG_A)).toBeNull();
    expect(await transicionar(db, id, "CONFIRMADO", "ENVIANDO", 1, ORG_A)).toBeNull();
    expect(estadoDe(id)).toBe("ENVIANDO|1");
  }, 60_000);

  it("INCERTO só sai por ação explícita e nunca volta a ENVIANDO nem a CONFIRMADO", async () => {
    const id = "e17e0000-cccc-4000-8000-000000000003";
    sql(
      inserirSolicitacao({
        id,
        seq: 8,
        conversa: conversaDe(8),
        contato: contatoDe(8),
        estado: "INCERTO",
      }),
    );
    for (const para of ["ENVIANDO", "CONFIRMADO", "RASCUNHO", "COTADO"] as const) {
      await expect(transicionar(db, id, "INCERTO", para, 0, ORG_A), para).rejects.toBeInstanceOf(
        TransicaoInvalidaError,
      );
    }
    expect(await transicionar(db, id, "INCERTO", "ABANDONADO", 0, ORG_A)).toEqual({
      id,
      state: "ABANDONADO",
      revision: 1,
    });
  }, 60_000);
});

describe("T-10 — dois rascunhos simultâneos na mesma conta recebem seq diferentes", () => {
  it("cinco rascunhos ao mesmo tempo, em cinco conversas: seq 1..5, ref_code distintos, next_seq = 5", async () => {
    const entrada = (n: number) => ({
      organizationId: ORG_A,
      accountId: CONTA_A2,
      conversationId: conversaDe(n + 10),
      contactId: contatoDe(n + 10),
      payload: { veiculo: "moto", endereco_coleta: `Rua de Teste ${n}` },
    });
    const r = await Promise.all([1, 2, 3, 4, 5].map((n) => criarRascunho(db, entrada(n))));

    const seqs = r.map((x) => x.seq).sort((a, b) => a - b);
    expect(seqs).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(r.map((x) => x.ref_code)).size).toBe(5);
    expect(r.map((x) => x.ref_code).sort()).toEqual([
      "SOC-0001",
      "SOC-0002",
      "SOC-0003",
      "SOC-0004",
      "SOC-0005",
    ]);
    expect(r.every((x) => x.state === "RASCUNHO" && x.revision === 0)).toBe(true);
    expect(
      sql(`select next_seq::text from public.delivery_accounts where id = '${CONTA_A2}';`),
    ).toBe("5");
  }, 90_000);

  it("o rascunho guarda o payload canônico e o hash dele", async () => {
    const linha =
      sql(`select payload->>'endereco_coleta' || '|' || (length(payload_hash) = 64)::text
                         from public.delivery_requests where account_id = '${CONTA_A2}' and seq = 1;`);
    expect(linha).toMatch(/^Rua de Teste \d\|true$/);
  });

  it("T-04 pela lib: segundo rascunho na MESMA conversa é recusado, e o seq NÃO vaza (mesma transação)", async () => {
    const antes = sql(
      `select next_seq::text from public.delivery_accounts where id = '${CONTA_A2}';`,
    );
    await expect(
      criarRascunho(db, {
        organizationId: ORG_A,
        accountId: CONTA_A2,
        conversationId: conversaDe(11),
        contactId: contatoDe(11),
        payload: {},
      }),
    ).rejects.toThrow(/delivery_requests_uma_em_montagem_por_conversa_uidx|duplicate key/);
    // O UPDATE do next_seq e o INSERT são UMA instrução: se o INSERT cai, o contador volta.
    expect(
      sql(`select next_seq::text from public.delivery_accounts where id = '${CONTA_A2}';`),
    ).toBe(antes);
  }, 60_000);

  it("conta de outra organização não é alcançada: nada é criado e o contador não anda", async () => {
    const antes = sql(
      `select next_seq::text from public.delivery_accounts where id = '${CONTA_A}';`,
    );
    await expect(
      criarRascunho(db, {
        organizationId: ORG_B,
        accountId: CONTA_A,
        conversationId: conversaDe(16),
        contactId: contatoDe(16),
        payload: {},
      }),
    ).rejects.toThrow(/rascunho_invalido|RascunhoInvalido/i);
    expect(
      sql(`select next_seq::text from public.delivery_accounts where id = '${CONTA_A}';`),
    ).toBe(antes);
  }, 60_000);

  it("conversa ou contato de outra organização não entram: o rascunho não nasce", async () => {
    const antes = sql(
      `select next_seq::text from public.delivery_accounts where id = '${CONTA_A}';`,
    );
    await expect(
      criarRascunho(db, {
        organizationId: ORG_A,
        accountId: CONTA_A,
        conversationId: CONVERSA_B,
        contactId: contatoDe(16),
        payload: {},
      }),
    ).rejects.toThrow(/rascunho_invalido|RascunhoInvalido/i);
    expect(
      sql(`select next_seq::text from public.delivery_accounts where id = '${CONTA_A}';`),
    ).toBe(antes);
  }, 60_000);

  it("ref_code passa de quatro dígitos sem truncar (seq 10000 → SOC-10000)", async () => {
    sql(`update public.delivery_accounts set next_seq = 9999 where id = '${CONTA_A}';`);
    const r = await criarRascunho(db, {
      organizationId: ORG_A,
      accountId: CONTA_A,
      conversationId: conversaDe(17),
      contactId: contatoDe(17),
      payload: {},
    });
    expect(r.seq).toBe(10000);
    expect(r.ref_code).toBe("SOC-10000");
  }, 60_000);
});
