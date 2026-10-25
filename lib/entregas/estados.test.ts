/**
 * SPEC-02 §5 — T-11 e T-12 (unitários). O Estágio 1 do módulo de entregas.
 *
 * A tabela de transições é TRANSCRITA da SPEC-02 §3 aqui, à mão e por extenso, e
 * não importada do módulo: um teste que lê a tabela do código para conferir o
 * código só prova que o código concorda consigo mesmo.
 *
 * Dados sintéticos apenas (P-10): nenhum nome ou endereço de pessoa real.
 */
import { describe, expect, it, vi } from "vitest";

import {
  ESTADOS,
  TransicaoInvalidaError,
  canonicalizarPayload,
  payloadHash,
  transicionar,
  type EstadoDeEntrega,
  type PayloadDeEntrega,
} from "./estados";

/** SPEC-02 §3, uma linha por par (de → para). 19 linhas, 18 pares distintos. */
const PERMITIDAS: ReadonlyArray<readonly [EstadoDeEntrega, EstadoDeEntrega]> = [
  ["RASCUNHO", "COTADO"],
  ["COTADO", "RASCUNHO"],
  ["COTADO", "AGUARDANDO_CONFIRMACAO"],
  ["AGUARDANDO_CONFIRMACAO", "COTADO"],
  ["AGUARDANDO_CONFIRMACAO", "CONFIRMADO"],
  ["AGUARDANDO_CONFIRMACAO", "TRANSFERIDO"],
  ["CONFIRMADO", "ENVIANDO"],
  ["ENVIANDO", "CRIADO"],
  ["ENVIANDO", "REJEITADO"],
  ["ENVIANDO", "INCERTO"],
  ["INCERTO", "CRIADO"],
  ["INCERTO", "ABANDONADO"],
  // ADR-0008: a Central informa o código que digitou no painel. A SPEC-05 §4 já
  // exigia este par ("TRANSFERIDO ou INCERTO" → CRIADO) e a tabela da SPEC-02 §3
  // listava só o gêmeo acima.
  ["TRANSFERIDO", "CRIADO"],
  ["RASCUNHO", "ABANDONADO"],
  ["COTADO", "ABANDONADO"],
  ["AGUARDANDO_CONFIRMACAO", "ABANDONADO"],
  ["RASCUNHO", "TRANSFERIDO"],
  ["COTADO", "TRANSFERIDO"],
  ["AGUARDANDO_CONFIRMACAO", "TRANSFERIDO"],
];

const CHAVE = (de: string, para: string) => `${de}>${para}`;
/** `AGUARDANDO_CONFIRMACAO > TRANSFERIDO` aparece duas vezes na SPEC (por linha e por grupo): é um par só. */
const SET_PERMITIDAS = new Set(PERMITIDAS.map(([d, p]) => CHAVE(d, p)));

const ID = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";

function dbFalso(
  linhas: Array<Record<string, unknown>> = [{ id: ID, state: "COTADO", revision: 1 }],
) {
  const query = vi.fn(async () => ({ rows: linhas, rowCount: linhas.length }));
  return { query };
}

const BASE: PayloadDeEntrega = {
  veiculo: "moto",
  endereco_coleta: "Rua das Flores, 100 - Centro",
  endereco_entrega: "Avenida do Teste, 200 - Bairro Exemplo",
  responsavel_coleta: "Fulano de Teste",
  responsavel_entrega: "Beltrano de Teste",
  observacao: "Portaria 2",
  descricao: "Caixa pequena",
};

describe("T-12 — a tabela de transições da SPEC-02 §3", () => {
  it("o vocabulário tem exatamente os 10 estados da SPEC", () => {
    expect([...ESTADOS].sort()).toEqual(
      [
        "ABANDONADO",
        "AGUARDANDO_CONFIRMACAO",
        "COTADO",
        "CONFIRMADO",
        "CRIADO",
        "ENVIANDO",
        "INCERTO",
        "RASCUNHO",
        "REJEITADO",
        "TRANSFERIDO",
      ].sort(),
    );
    expect(ESTADOS).toHaveLength(10);
  });

  it("controle: a transcrição tem 18 pares distintos (19 linhas, 1 repetida por grupo)", () => {
    // Sem este caso, um par a mais ou a menos na transcrição acima deixaria o teste
    // abaixo verde provando outra tabela.
    expect(SET_PERMITIDAS.size).toBe(18);
  });

  it.each(PERMITIDAS)("passa: %s → %s", async (de, para) => {
    const db = dbFalso([{ id: ID, state: para, revision: 1 }]);
    const r = await transicionar(db, ID, de, para, 0, ORG);
    expect(r).not.toBeNull();
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  it("todo par FORA da tabela falha com erro tipado e nunca chega ao banco", async () => {
    let fora = 0;
    for (const de of ESTADOS) {
      for (const para of ESTADOS) {
        if (SET_PERMITIDAS.has(CHAVE(de, para))) continue;
        fora += 1;
        const db = dbFalso();
        await expect(
          transicionar(db, ID, de, para, 0, ORG),
          `${de} → ${para}`,
        ).rejects.toBeInstanceOf(TransicaoInvalidaError);
        expect(db.query, `${de} → ${para} tocou o banco`).not.toHaveBeenCalled();
      }
    }
    // 10×10 = 100 pares; 18 permitidos; 82 fora (inclui os 10 auto-pares).
    expect(fora).toBe(82);
  });

  it("o erro carrega de e para, e um código estável", async () => {
    const e = await transicionar(dbFalso(), ID, "CRIADO", "RASCUNHO", 0, ORG).catch(
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(TransicaoInvalidaError);
    const t = e as TransicaoInvalidaError;
    expect(t.de).toBe("CRIADO");
    expect(t.para).toBe("RASCUNHO");
    expect(t.code).toBe("transicao_invalida");
  });

  it("T-07 (lado TS): ENVIANDO nunca volta a CONFIRMADO — é o que impede o retry cego (I-3)", async () => {
    await expect(
      transicionar(dbFalso(), ID, "ENVIANDO", "CONFIRMADO", 0, ORG),
    ).rejects.toBeInstanceOf(TransicaoInvalidaError);
  });

  it("os terminais (CRIADO, REJEITADO, ABANDONADO) não têm saída", async () => {
    // `TRANSFERIDO` saiu desta lista pela ADR-0008 e ganhou um caso próprio
    // abaixo — ele tem UMA saída, e só por ação de pessoa.
    for (const terminal of ["CRIADO", "REJEITADO", "ABANDONADO"] as const) {
      for (const para of ESTADOS) {
        await expect(transicionar(dbFalso(), ID, terminal, para, 0, ORG)).rejects.toBeInstanceOf(
          TransicaoInvalidaError,
        );
      }
    }
  });

  it("INCERTO só sai por CRIADO ou ABANDONADO (ação humana)", async () => {
    const saidas = ESTADOS.filter((p) => SET_PERMITIDAS.has(CHAVE("INCERTO", p))).sort();
    expect(saidas).toEqual(["ABANDONADO", "CRIADO"]);
  });

  it("TRANSFERIDO só sai por CRIADO, e só por ação de pessoa (ADR-0008)", async () => {
    // A entrega criada à mão no painel tem de poder voltar a ser "criada" aqui,
    // senão o registro afirma para sempre que ela não existe. O que NÃO pode é
    // TRANSFERIDO virar caminho de volta à montagem ou ao envio: um pedido que
    // já foi para a Central não recomeça sozinho, e nenhuma saída daqui chama
    // `solicitar`.
    const saidas = ESTADOS.filter((p) => SET_PERMITIDAS.has(CHAVE("TRANSFERIDO", p)));
    expect(saidas).toEqual(["CRIADO"]);
    for (const para of ESTADOS.filter((p) => p !== "CRIADO")) {
      await expect(
        transicionar(dbFalso(), ID, "TRANSFERIDO", para, 0, ORG),
        `TRANSFERIDO → ${para}`,
      ).rejects.toBeInstanceOf(TransicaoInvalidaError);
    }
  });

  it("o UPDATE é atômico: casa id, organização, estado de origem e revisão, e sobe a revisão", async () => {
    const db = dbFalso([{ id: ID, state: "COTADO", revision: "1" }]);
    const r = await transicionar(db, ID, "RASCUNHO", "COTADO", 0, ORG);
    const [texto, valores] = db.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(texto).toMatch(/update\s+public\.delivery_requests/i);
    expect(texto).toMatch(/revision\s*=\s*revision\s*\+\s*1/i);
    expect(texto).toMatch(/where[\s\S]*\bid\s*=\s*\$/i);
    expect(texto).toMatch(/organization_id\s*=\s*\$/i);
    expect(texto).toMatch(/\bstate\s*=\s*\$/i);
    expect(texto).toMatch(/\brevision\s*=\s*\$/i);
    expect(texto).toMatch(/returning/i);
    expect(valores).toEqual(expect.arrayContaining([ID, ORG, "RASCUNHO", "COTADO", 0]));
    // O driver pode devolver inteiro como texto: a revisão volta normalizada.
    expect(r).toEqual({ id: ID, state: "COTADO", revision: 1 });
  });

  it("perder a corrida (nenhuma linha) devolve null — não é erro, é o desfecho esperado de I-2", async () => {
    const r = await transicionar(dbFalso([]), ID, "CONFIRMADO", "ENVIANDO", 3, ORG);
    expect(r).toBeNull();
  });
});

describe("T-11 — payload canônico e hash (SPEC-02 §4)", () => {
  it("canonicaliza: chaves em ordem alfabética, vazio é string vazia (nunca null), espaços colapsados", () => {
    const c = canonicalizarPayload({
      veiculo: "  moto ",
      endereco_coleta: "Rua   A,\t100\n  Centro",
      observacao: null,
      descricao: undefined,
    });
    expect(Object.keys(c)).toEqual([
      "descricao",
      "endereco_coleta",
      "endereco_entrega",
      "observacao",
      "responsavel_coleta",
      "responsavel_entrega",
      "veiculo",
    ]);
    expect(c.veiculo).toBe("moto");
    expect(c.endereco_coleta).toBe("Rua A, 100 Centro");
    expect(c.observacao).toBe("");
    expect(c.descricao).toBe("");
    expect(c.endereco_entrega).toBe("");
    // O texto enviado à API MANTÉM o original (caixa e acento): só o hash dobra.
    expect(
      canonicalizarPayload({ endereco_entrega: "  Avenida São João  " }).endereco_entrega,
    ).toBe("Avenida São João");
  });

  it("campos fora do payload (seq, ref_code, horários, quote, ids) não entram", () => {
    const c = canonicalizarPayload({
      ...BASE,
      seq: 9,
      ref_code: "SOC-0009",
      quote: { v: 1 },
      id: ID,
    } as never);
    expect(Object.keys(c)).toHaveLength(7);
    expect(c).not.toHaveProperty("seq");
    expect(c).not.toHaveProperty("ref_code");
    expect(c).not.toHaveProperty("quote");
    expect(c).not.toHaveProperty("id");
  });

  it("valor que não é texto é recusado, em vez de virar vazio em silêncio", () => {
    expect(() => canonicalizarPayload({ ...BASE, veiculo: 5 } as never)).toThrow(TypeError);
  });

  it("hash é sha256 em hexadecimal (64 caracteres)", () => {
    expect(payloadHash(BASE)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hash é estável: ordem das chaves, espaços, caixa e acento não mudam", () => {
    const h = payloadHash(BASE);
    const embaralhado: PayloadDeEntrega = {
      descricao: BASE.descricao,
      veiculo: BASE.veiculo,
      observacao: BASE.observacao,
      responsavel_entrega: BASE.responsavel_entrega,
      endereco_entrega: BASE.endereco_entrega,
      responsavel_coleta: BASE.responsavel_coleta,
      endereco_coleta: BASE.endereco_coleta,
    };
    expect(payloadHash(embaralhado)).toBe(h);
    expect(
      payloadHash({
        ...BASE,
        endereco_coleta: `  ${BASE.endereco_coleta!.replace(/ /g, "   ")}  `,
      }),
    ).toBe(h);
    expect(payloadHash({ ...BASE, endereco_coleta: BASE.endereco_coleta!.toUpperCase() })).toBe(h);
    expect(payloadHash({ ...BASE, observacao: "PORTARIA 2" })).toBe(h);
    // Acento: "Avenida São João" e "avenida sao joao" são a mesma entrega.
    const a = payloadHash({ ...BASE, endereco_entrega: "Avenida São João, 10" });
    const b = payloadHash({ ...BASE, endereco_entrega: "avenida sao joao, 10" });
    expect(a).toBe(b);
    // Vazio, ausente, null e só-espaços são o mesmo campo.
    const sem = { ...BASE } as Record<string, unknown>;
    delete sem.observacao;
    expect(payloadHash(sem as never)).toBe(payloadHash({ ...BASE, observacao: "" }));
    expect(payloadHash({ ...BASE, observacao: null } as never)).toBe(
      payloadHash({ ...BASE, observacao: "   " }),
    );
  });

  it.each([
    "veiculo",
    "endereco_coleta",
    "endereco_entrega",
    "responsavel_coleta",
    "responsavel_entrega",
    "observacao",
    "descricao",
  ] as const)("hash MUDA quando só %s muda", (campo) => {
    const h = payloadHash(BASE);
    expect(payloadHash({ ...BASE, [campo]: `${BASE[campo] ?? ""} outro` })).not.toBe(h);
  });

  it("controle: acento e caixa são dobrados, mas letra diferente continua diferente", () => {
    expect(payloadHash({ ...BASE, endereco_entrega: "Rua José" })).not.toBe(
      payloadHash({ ...BASE, endereco_entrega: "Rua Jose Maria" }),
    );
    // Dobrar não pode colar campos: "a" + "bc" ≠ "ab" + "c" (separação por chave no JSON).
    expect(payloadHash({ ...BASE, endereco_coleta: "a", endereco_entrega: "bc" })).not.toBe(
      payloadHash({ ...BASE, endereco_coleta: "ab", endereco_entrega: "c" }),
    );
  });
});
