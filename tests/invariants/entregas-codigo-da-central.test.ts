/**
 * B1 — a fila da Central e o código que volta do painel, contra Postgres.
 *
 * Os unitários de `lib/entregas/central/fila.test.ts` provam a FORMA da
 * instrução com um `db` falso. Três coisas eles não podem provar, e são as três
 * que importam aqui:
 *
 *  1. o `23505` de `codigo_em_uso` vem do ÍNDICE DE VERDADE
 *     (`delivery_requests_account_cod_uidx`), e esse índice é POR CONTA — o
 *     mesmo código em duas contas é legítimo, e um `select` de conferência
 *     escrito à mão teria recusado;
 *  2. o UPDATE é atômico de fato: N sessões simultâneas com o mesmo código no
 *     mesmo pedido, e exatamente uma vence (P-05/I-2 pelo lado da Central);
 *  3. a organização no WHERE barra de verdade — pedido de outra organização
 *     responde "não encontrado" e a linha dela não é tocada (I-4).
 *
 * Dados sintéticos apenas (SPEC-00 P-10).
 */
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { filaDaCentral, registrarCodigoDoPainel } from "@/lib/entregas/central/fila";

import { sql } from "./gov-helpers";
import {
  CONTA_A,
  CONTA_A2,
  CONTA_B,
  CONTATO_B,
  CONVERSA_B,
  ORG_A,
  ORG_B,
  contatoDe,
  conversaDe,
  inserirSolicitacao,
  semear,
} from "./entregas-helpers";

if (!process.env.TEST_DB_PORT) throw new Error("TEST_DB_PORT ausente — execute pnpm test:db");

/**
 * Pool de verdade, e não o `dbDeTeste()` dos outros arquivos: as duas consultas
 * desta entrega passam um `text[]` por parâmetro, e aquele adaptador interpola
 * valores como literal — um array JS viraria `jsonb` e o `::text[]` falharia.
 */
const pool = new Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT}/postgres`,
  max: 8,
});

const ID = (sufixo: string) => `e17e0000-cccc-4000-8000-0000000000${sufixo}`;

const linha = (id: string) =>
  sql(
    `select state || '|' || revision::text || '|' || coalesce(tem_entrega_cod, '-')
       from public.delivery_requests where id = '${id}';`,
  );

beforeAll(() => {
  semear();
});

afterAll(async () => {
  await pool.end();
});

describe("a fila só mostra o que é da organização, e põe o urgente na frente", () => {
  it("TRANSFERIDO e INCERTO entram; montagem e terminais ficam fora; outra organização não aparece", async () => {
    sql(
      [
        // Mais novo, mas INCERTO: tem de vir PRIMEIRO (urgente, SPEC-05 §2).
        inserirSolicitacao({ id: ID("11"), seq: 11, conversa: conversaDe(11), contato: contatoDe(11), estado: "INCERTO" }),
        inserirSolicitacao({ id: ID("12"), seq: 12, conversa: conversaDe(12), contato: contatoDe(12), estado: "TRANSFERIDO" }),
        // Fora da fila: ainda em montagem, já criado e abandonado.
        inserirSolicitacao({ id: ID("13"), seq: 13, conversa: conversaDe(13), contato: contatoDe(13), estado: "AGUARDANDO_CONFIRMACAO" }),
        inserirSolicitacao({ id: ID("14"), seq: 14, conversa: conversaDe(14), contato: contatoDe(14), estado: "CRIADO", cod: "9000014" }),
        inserirSolicitacao({ id: ID("15"), seq: 15, conversa: conversaDe(15), contato: contatoDe(15), estado: "ABANDONADO" }),
        // Da ORGANIZAÇÃO B, em TRANSFERIDO: nunca pode vazar para a fila de A.
        inserirSolicitacao({
          id: ID("16"), seq: 16, org: ORG_B, conta: CONTA_B, conversa: CONVERSA_B, contato: CONTATO_B, estado: "TRANSFERIDO",
        }),
        // O mais antigo de todos, para provar o "mais velho primeiro" entre os TRANSFERIDOS.
        `update public.delivery_requests set created_at = now() - interval '2 hours' where id = '${ID("12")}';`,
        inserirSolicitacao({ id: ID("17"), seq: 17, conversa: conversaDe(17), contato: contatoDe(17), estado: "TRANSFERIDO" }),
      ].join("\n"),
    );

    const fila = await filaDaCentral(pool, ORG_A, 100);
    const ids = fila.map((p) => p.id);

    expect(ids).toContain(ID("11"));
    expect(ids).toContain(ID("12"));
    expect(ids).not.toContain(ID("13"));
    expect(ids).not.toContain(ID("14"));
    expect(ids).not.toContain(ID("15"));
    expect(ids, "pedido da organização B na fila de A").not.toContain(ID("16"));

    // O INCERTO vem antes de qualquer TRANSFERIDO, inclusive do mais antigo.
    expect(ids.indexOf(ID("11"))).toBeLessThan(ids.indexOf(ID("12")));
    // E entre os TRANSFERIDOS, o mais antigo primeiro.
    expect(ids.indexOf(ID("12"))).toBeLessThan(ids.indexOf(ID("17")));

    // A ficha precisa do rótulo da conta e do nome de quem pediu: sem um dos
    // dois JOINs, estes dois campos viriam vazios e a ficha perderia a Origem.
    const um = fila.find((p) => p.id === ID("12"))!;
    expect(um.cliente).toBe("conta-a");
    expect(um.contato).toBe("Contato sintetico 12");

    // E a fila da B vê a dela, e só a dela.
    const filaB = await filaDaCentral(pool, ORG_B, 100);
    expect(filaB.map((p) => p.id)).toEqual([ID("16")]);
  }, 60_000);
});

describe("registrar o código do painel", () => {
  it("grava o código, leva a CRIADO e sobe a revisão — numa instrução", async () => {
    sql(inserirSolicitacao({ id: ID("21"), seq: 21, conversa: conversaDe(21), contato: contatoDe(21), estado: "TRANSFERIDO" }));

    const r = await registrarCodigoDoPainel(pool, ID("21"), ORG_A, "1253243");
    expect(r).toEqual({ ok: true, seq: 21, refCode: "SOC-0021", cod: "1253243" });
    expect(linha(ID("21"))).toBe("CRIADO|1|1253243");

    // E o pedido sai da fila — é o laço de retorno da tela.
    const fila = await filaDaCentral(pool, ORG_A, 100);
    expect(fila.map((p) => p.id)).not.toContain(ID("21"));
  }, 60_000);

  it("INCERTO também fecha por aqui (SPEC-05 §4)", async () => {
    sql(inserirSolicitacao({ id: ID("22"), seq: 22, conversa: conversaDe(22), contato: contatoDe(22), estado: "INCERTO" }));
    expect(await registrarCodigoDoPainel(pool, ID("22"), ORG_A, "1253244")).toMatchObject({ ok: true });
    expect(linha(ID("22"))).toBe("CRIADO|1|1253244");
  }, 60_000);

  it("⚠️ o mesmo código em OUTRA conta é legítimo: o índice único é por conta", async () => {
    sql(
      inserirSolicitacao({
        id: ID("23"), seq: 23, conta: CONTA_A2, conversa: conversaDe(23), contato: contatoDe(23), estado: "TRANSFERIDO",
      }),
    );
    // `1253243` já está em uso na CONTA_A (caso acima). Na CONTA_A2, passa.
    expect(await registrarCodigoDoPainel(pool, ID("23"), ORG_A, "1253243")).toMatchObject({ ok: true });
    expect(linha(ID("23"))).toBe("CRIADO|1|1253243");
  }, 60_000);

  it("o mesmo código em outro pedido da MESMA conta recusa, e nada é escrito", async () => {
    sql(inserirSolicitacao({ id: ID("24"), seq: 24, conversa: conversaDe(24), contato: contatoDe(24), estado: "TRANSFERIDO" }));
    expect(await registrarCodigoDoPainel(pool, ID("24"), ORG_A, "1253243")).toEqual({
      ok: false,
      motivo: "codigo_em_uso",
    });
    expect(linha(ID("24")), "a linha foi tocada numa recusa").toBe("TRANSFERIDO|0|-");
  }, 60_000);

  it("pedido que já tem código não é sobrescrito", async () => {
    expect(await registrarCodigoDoPainel(pool, ID("21"), ORG_A, "7777777")).toEqual({
      ok: false,
      motivo: "ja_registrado",
    });
    expect(linha(ID("21"))).toBe("CRIADO|1|1253243");
  }, 60_000);

  it("pedido em montagem recusa com estado_errado, e segue em montagem", async () => {
    expect(await registrarCodigoDoPainel(pool, ID("13"), ORG_A, "8888888")).toEqual({
      ok: false,
      motivo: "estado_errado",
    });
    expect(linha(ID("13"))).toBe("AGUARDANDO_CONFIRMACAO|0|-");
  }, 60_000);

  it("I-4 — pedido de outra organização responde 'não encontrado' e não é tocado", async () => {
    expect(await registrarCodigoDoPainel(pool, ID("16"), ORG_A, "6666666")).toEqual({
      ok: false,
      motivo: "nao_encontrado",
    });
    expect(linha(ID("16"))).toBe("TRANSFERIDO|0|-");
    // E não vira oráculo: id inexistente responde exatamente a mesma coisa.
    expect(
      await registrarCodigoDoPainel(pool, "e17e0000-dddd-4000-8000-00000000dead", ORG_A, "6666666"),
    ).toEqual({ ok: false, motivo: "nao_encontrado" });
  }, 60_000);

  it("seis registros simultâneos do mesmo código no mesmo pedido: exatamente um vence", async () => {
    sql(inserirSolicitacao({ id: ID("25"), seq: 25, conversa: conversaDe(2), contato: contatoDe(2), estado: "TRANSFERIDO" }));

    const r = await Promise.all(
      Array.from({ length: 6 }, () => registrarCodigoDoPainel(pool, ID("25"), ORG_A, "1253255")),
    );
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    // Os cinco perdedores dizem por quê, e nenhum deles é um erro cru.
    for (const perdedor of r.filter((x) => !x.ok)) {
      expect(["ja_registrado", "codigo_em_uso"]).toContain(
        (perdedor as { motivo: string }).motivo,
      );
    }
    // Um único salto de revisão: ninguém escreveu duas vezes.
    expect(linha(ID("25"))).toBe("CRIADO|1|1253255");
  }, 60_000);
});
