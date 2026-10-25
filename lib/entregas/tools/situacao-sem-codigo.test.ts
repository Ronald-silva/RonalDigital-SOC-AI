/**
 * A cerca do achado da B2: pedido sem código não vira "a Central te avisa".
 *
 * O caso que paga esta suíte inteira está em
 * `evidence/b2-andamento-da-entrega/` — o `SOC-0001`, **abandonado**, foi
 * narrado ao cliente como estando em confirmação, com promessa de aviso.
 */
import { describe, expect, it } from "vitest";

import { ESTADOS, type EstadoDeEntrega } from "../estados";
import { situacaoSemCodigo } from "./situacao-sem-codigo";

/** As frases que o prompt do agente proíbe por nome — e que a tool dizia. */
const PROMESSAS_PROIBIDAS = [
  "te aviso",
  "vou retornar",
  "assim que",
  "aguarde",
  "em breve",
  "vai confirmar",
  "confirma com você",
];

describe("situação de pedido sem código da transportadora", () => {
  it("⭐ todo estado tem a sua frase, e nenhuma se repete", () => {
    const frases = ESTADOS.map((e) => situacaoSemCodigo(e).situacao);

    expect(frases).toHaveLength(ESTADOS.length);
    expect(new Set(frases).size, "dois estados com a mesma frase é o defeito original").toBe(
      ESTADOS.length,
    );
    for (const f of frases) expect(f.trim().length).toBeGreaterThan(10);
  });

  it("⭐ NENHUM estado promete retorno, aviso ou prazo", () => {
    for (const estado of ESTADOS) {
      const { situacao, mensagem } = situacaoSemCodigo(estado);
      const tudo = `${situacao} ${mensagem}`.toLowerCase();
      for (const proibida of PROMESSAS_PROIBIDAS) {
        expect(tudo, `${estado} prometeu "${proibida}"`).not.toContain(proibida);
      }
      expect(mensagem, `${estado} precisa carregar a proibição de promessa`).toContain(
        "NÃO prometa retorno",
      );
    }
  });

  it("⭐ pedido encerrado NÃO é narrado como em andamento", () => {
    for (const estado of ["ABANDONADO", "REJEITADO"] as const satisfies readonly EstadoDeEntrega[]) {
      const { situacao, mensagem } = situacaoSemCodigo(estado);
      // O engano medido: "a Central ainda está confirmando" sobre um abandonado.
      expect(situacao.toLowerCase()).not.toContain("central");
      expect(mensagem, "quem foi encerrado só volta como pedido novo").toContain("NOVO");
    }
  });

  it("a Central só aparece onde há gente de verdade com a ficha", () => {
    const comCentral = ESTADOS.filter((e) =>
      situacaoSemCodigo(e).situacao.toLowerCase().includes("central"),
    );

    expect(comCentral.sort()).toEqual(["INCERTO", "TRANSFERIDO"]);
  });

  it("os estados de montagem mandam o agente retomar, não esperar", () => {
    for (const estado of ["RASCUNHO", "COTADO", "AGUARDANDO_CONFIRMACAO"] as const) {
      const { mensagem } = situacaoSemCodigo(estado);
      expect(mensagem).toMatch(/Retome a montagem|peça o SIM/);
    }
  });
});
