/**
 * B1 — a fila da Central e o código que volta do painel.
 *
 * `db` falso: o que se prova aqui é a FORMA da instrução (organização em todo
 * WHERE e em todo JOIN, estado de origem, código escrito uma vez) e a tradução
 * de cada recusa. O comportamento contra Postgres de verdade é dos invariantes.
 *
 * Dados sintéticos apenas (P-10).
 */
import { describe, expect, it, vi } from "vitest";

import { TRANSICOES } from "../estados";
import {
  ESTADOS_QUE_A_CENTRAL_FECHA,
  filaDaCentral,
  registrarCodigoDoPainel,
} from "./fila";

const ORG = "22222222-2222-4222-8222-222222222222";
const OUTRA_ORG = "33333333-3333-4333-8333-333333333333";
const ID = "11111111-1111-4111-8111-111111111111";

function dbFalso(...respostas: Array<Array<Record<string, unknown>>>) {
  let i = 0;
  const query = vi.fn(async () => {
    const rows = respostas[i] ?? [];
    i += 1;
    return { rows, rowCount: rows.length };
  });
  return { query };
}

const LINHA = {
  id: ID,
  seq: 2,
  ref_code: "SOC-0002",
  state: "TRANSFERIDO",
  payload: {
    veiculo: "M",
    endereco_coleta: "Rua das Flores, 100, Centro",
    endereco_entrega: "Avenida do Teste, 200, Bairro Exemplo",
    responsavel_coleta: "Fulano de Teste",
    responsavel_entrega: "Beltrano de Teste",
    observacao: "",
    descricao: "Caixa pequena",
  },
  quote: { valor_centavos: 100, km: "3.800", veiculo: "M", cotado_em: "2026-10-24T12:00:00.000Z" },
  confirm_requested_at: "2026-10-24T12:01:00.000Z",
  created_at: "2026-10-24T11:59:00.000Z",
  conversation_id: "44444444-4444-4444-8444-444444444444",
  cliente: "Empresa de Teste",
  contato: "Fulano de Teste",
};

describe("de onde a Central pode fechar um pedido", () => {
  it("é derivado da tabela de transições, e não uma segunda lista", () => {
    for (const de of ESTADOS_QUE_A_CENTRAL_FECHA) {
      expect(TRANSICOES[de], `${de} → CRIADO precisa estar na tabela`).toContain("CRIADO");
    }
  });

  it("hoje são INCERTO e TRANSFERIDO — e nunca um estado em montagem", () => {
    expect([...ESTADOS_QUE_A_CENTRAL_FECHA].sort()).toEqual(["INCERTO", "TRANSFERIDO"]);
    for (const emMontagem of ["RASCUNHO", "COTADO", "AGUARDANDO_CONFIRMACAO"] as const) {
      expect(ESTADOS_QUE_A_CENTRAL_FECHA).not.toContain(emMontagem);
    }
  });
});

describe("a fila", () => {
  it("filtra pela organização e só pelos estados que a Central fecha", async () => {
    const db = dbFalso([LINHA]);
    await filaDaCentral(db, ORG, 50);
    const [texto, valores] = db.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(texto).toMatch(/where\s+r\.organization_id\s*=\s*\$1/i);
    expect(valores[0]).toBe(ORG);
    expect(valores[1]).toEqual([...ESTADOS_QUE_A_CENTRAL_FECHA]);
    expect(valores[2]).toBe(50);
  });

  it("⚠️ junta conta e contato COM a organização — id sozinho vazaria rótulo de outra", async () => {
    const db = dbFalso([LINHA]);
    await filaDaCentral(db, ORG, 50);
    const [texto] = db.query.mock.calls[0] as unknown as [string];
    const joins = texto.match(/join\s+public\.\w+\s+\w+\s+on[^]*?(?=\n\s*(?:join|where))/gi) ?? [];
    expect(joins.length).toBe(2);
    for (const join of joins) {
      expect(join, join).toMatch(/organization_id\s*=\s*r\.organization_id/i);
    }
  });

  it("põe o INCERTO na frente (é o urgente da SPEC-05 §2) e depois o mais antigo", async () => {
    const db = dbFalso([LINHA]);
    await filaDaCentral(db, ORG, 50);
    const [texto] = db.query.mock.calls[0] as unknown as [string];
    expect(texto).toMatch(/order\s+by\s*\(r\.state\s*=\s*'INCERTO'\)\s*desc\s*,\s*r\.created_at\s+asc/i);
  });

  it("devolve o pedido pronto para a ficha, com o valor cotado em centavos", async () => {
    const [pedido] = await filaDaCentral(dbFalso([LINHA]), ORG, 50);
    expect(pedido).toMatchObject({
      id: ID,
      seq: 2,
      refCode: "SOC-0002",
      state: "TRANSFERIDO",
      cliente: "Empresa de Teste",
      contato: "Fulano de Teste",
      veiculo: "M",
      valorCotadoCentavos: 100,
      cotadoEm: "2026-10-24T12:00:00.000Z",
      resumoEnviadoEm: "2026-10-24T12:01:00.000Z",
    });
  });

  it("pedido sem cotação não inventa valor", async () => {
    const [pedido] = await filaDaCentral(dbFalso([{ ...LINHA, quote: null }]), ORG, 50);
    expect(pedido?.valorCotadoCentavos).toBeNull();
    expect(pedido?.cotadoEm).toBeNull();
  });

  it("fila vazia é lista vazia, não erro", async () => {
    expect(await filaDaCentral(dbFalso([]), ORG, 50)).toEqual([]);
  });
});

describe("registrar o código do painel", () => {
  it("escreve numa instrução só: código, estado e revisão juntos", async () => {
    const db = dbFalso([{ seq: 2, ref_code: "SOC-0002" }]);
    const r = await registrarCodigoDoPainel(db, ID, ORG, " 1253243 ");
    expect(r).toEqual({ ok: true, seq: 2, refCode: "SOC-0002", cod: "1253243" });
    expect(db.query).toHaveBeenCalledTimes(1);

    const [texto, valores] = db.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(texto).toMatch(/set\s+tem_entrega_cod\s*=\s*\$1/i);
    expect(texto).toMatch(/state\s*=\s*'CRIADO'/i);
    expect(texto).toMatch(/revision\s*=\s*revision\s*\+\s*1/i);
    expect(texto).toMatch(/and\s+organization_id\s*=\s*\$3/i);
    expect(texto).toMatch(/and\s+tem_entrega_cod\s+is\s+null/i);
    expect(valores).toEqual(["1253243", ID, ORG, [...ESTADOS_QUE_A_CENTRAL_FECHA]]);
  });

  it("a organização entra no WHERE: pedido de outra organização não é encontrado", async () => {
    // Zero linha no UPDATE e zero na leitura de motivo = a linha não é desta
    // organização (ou não existe). As duas respondem igual, de propósito.
    const db = dbFalso([], []);
    expect(await registrarCodigoDoPainel(db, ID, OUTRA_ORG, "1253243")).toEqual({
      ok: false,
      motivo: "nao_encontrado",
    });
  });

  it("pedido que já tem código recusa como `ja_registrado` — nunca sobrescreve", async () => {
    const db = dbFalso([], [{ state: "CRIADO", tem_entrega_cod: "9999999" }]);
    expect(await registrarCodigoDoPainel(db, ID, ORG, "1253243")).toEqual({
      ok: false,
      motivo: "ja_registrado",
    });
  });

  it("pedido em montagem recusa como `estado_errado`", async () => {
    const db = dbFalso([], [{ state: "AGUARDANDO_CONFIRMACAO", tem_entrega_cod: null }]);
    expect(await registrarCodigoDoPainel(db, ID, ORG, "1253243")).toEqual({
      ok: false,
      motivo: "estado_errado",
    });
  });

  it("código já usado em outro pedido da conta vira `codigo_em_uso` pelo 23505 do banco", async () => {
    const query = vi.fn(async () => {
      throw Object.assign(new Error("duplicate key"), { code: "23505" });
    });
    expect(await registrarCodigoDoPainel({ query }, ID, ORG, "1253243")).toEqual({
      ok: false,
      motivo: "codigo_em_uso",
    });
  });

  it("erro de banco que não é colisão SOBE — não vira recusa silenciosa", async () => {
    const query = vi.fn(async () => {
      throw Object.assign(new Error("relation does not exist"), { code: "42P01" });
    });
    await expect(registrarCodigoDoPainel({ query }, ID, ORG, "1253243")).rejects.toThrow(
      /relation does not exist/,
    );
  });
});
