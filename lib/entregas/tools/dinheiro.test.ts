/**
 * Dinheiro na fronteira do modelo (ADR-0007) — a lição de 23/10/2026.
 */
import { describe, expect, it } from "vitest";

import { lerLimites } from "../limites";
import { reais, valorParaOCliente } from "./dinheiro";

describe("⭐ formatação: o modelo nunca recebe centavos crus", () => {
  it("formata sem passar por float", () => {
    // O caso REAL: a cotação gravou 100 e a agente disse "R$ 10,00".
    expect(reais(100)).toBe("R$ 1,00");
    expect(reais(999)).toBe("R$ 9,99");
    expect(reais(1250)).toBe("R$ 12,50");
    expect(reais(7)).toBe("R$ 0,07");
    expect(reais(0)).toBe("R$ 0,00");
    expect(reais(100000)).toBe("R$ 1000,00");
  });
});

describe("⭐ o valor não sai do servidor quando a conta não o divulga", () => {
  it("ausente é NÃO — falha fechada", () => {
    const { texto, divulgavel } = valorParaOCliente(999, lerLimites({}).limites);
    expect(divulgavel).toBe(false);
    expect(texto, "o número não pode sair: não há prompt que contorne o que não foi enviado").toBeNull();
  });

  it("explicitamente ligado, sai FORMATADO", () => {
    const limites = lerLimites({ preco_divulgavel: true }).limites;
    expect(valorParaOCliente(999, limites)).toEqual({ texto: "R$ 9,99", divulgavel: true });
  });

  it("explicitamente desligado também é não", () => {
    const limites = lerLimites({ preco_divulgavel: false }).limites;
    expect(valorParaOCliente(999, limites).texto).toBeNull();
  });
});
