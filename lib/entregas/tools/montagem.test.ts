/**
 * Montagem do pedido — T-43 (SPEC-04 §7) e SPEC-01 §3.
 *
 * O que decide quantas mensagens a conversa gasta: cada campo que o padrão da
 * conta preenche é uma pergunta que a agente não faz.
 */
import { describe, expect, it } from "vitest";

import { lerLimites } from "../limites";
import {
  OBRIGATORIOS,
  enderecoParaApi,
  enderecoServeParaCotar,
  montar,
} from "./montagem";

const SEM_LIMITES = lerLimites({}).limites;
const COM_PADRAO = lerLimites({
  retirada_padrao: "RUA A, 100, ALDEOTA",
  responsavel_coleta_padrao: "Balcão",
}).limites;

const PEDIDO_COMPLETO = {
  endereco_entrega: "Rua B, 200, Meireles",
  responsavel_entrega: "João",
  endereco_coleta: "Rua A, 100, Aldeota",
  responsavel_coleta: "Ana",
};

describe("montagem do pedido (SPEC-01 §3)", () => {
  it("pedido completo não deixa nada faltando, e o veículo é fixo", () => {
    const { payload, faltando } = montar(PEDIDO_COMPLETO, SEM_LIMITES);

    expect(faltando).toEqual([]);
    expect(payload.veiculo).toBe("M");
    expect(payload.responsavel_entrega).toBe("João");
  });

  it("⭐ T-43: o que falta é DEVOLVIDO, não vira erro — é a pergunta fechada (M4)", () => {
    const { faltando } = montar({ endereco_entrega: "Rua B, 200, Meireles" }, SEM_LIMITES);

    // Sem retirada padrão e sem nome do contato, faltam três.
    expect(faltando).toContain("responsavel_entrega");
    expect(faltando).toContain("endereco_coleta");
    expect(faltando).toContain("responsavel_coleta");
    expect(faltando).not.toContain("endereco_entrega");
  });

  it("⭐ o padrão da conta cala duas perguntas", () => {
    const semPadrao = montar(
      { endereco_entrega: "Rua B, 200, Meireles", responsavel_entrega: "João" },
      SEM_LIMITES,
    );
    const comPadrao = montar(
      { endereco_entrega: "Rua B, 200, Meireles", responsavel_entrega: "João" },
      COM_PADRAO,
    );

    expect(semPadrao.faltando).toHaveLength(2);
    expect(comPadrao.faltando).toEqual([]);
    // O payload guarda o texto ORIGINAL da conta; só o que vai à API é normalizado.
    expect(comPadrao.payload.endereco_coleta).toBe("RUA A, 100, ALDEOTA");
  });

  it("⭐ o nome de quem escreve preenche o responsável da coleta — campo que NUNCA se pergunta", () => {
    const { payload, faltando } = montar(
      { endereco_entrega: "Rua B, 200, Meireles", responsavel_entrega: "João" },
      lerLimites({ retirada_padrao: "RUA A, 100, ALDEOTA" }).limites,
      "Ana Souza",
    );

    expect(payload.responsavel_coleta).toBe("Ana Souza");
    expect(faltando).toEqual([]);
  });

  it("a ordem de precedência é: o que o cliente disse, o contato, o padrão", () => {
    const limites = lerLimites({ responsavel_coleta_padrao: "Balcão" }).limites;

    expect(montar({ responsavel_coleta: "Carlos" }, limites, "Ana").payload.responsavel_coleta).toBe(
      "Carlos",
    );
    expect(montar({}, limites, "Ana").payload.responsavel_coleta).toBe("Ana");
    expect(montar({}, limites, null).payload.responsavel_coleta).toBe("Balcão");
  });
});

describe("⭐ endereço incompleto é tratado ANTES de gastar uma cotação", () => {
  it("endereço sem bairro ou sem número não serve para cotar", () => {
    expect(enderecoServeParaCotar("Rua B, 200, Meireles")).toBe(true);
    expect(enderecoServeParaCotar("Rua B, 200")).toBe(false); // sem bairro
    expect(enderecoServeParaCotar("Rua B, Meireles, Fortaleza")).toBe(false); // sem número
    expect(enderecoServeParaCotar("Meireles")).toBe(false);
    expect(enderecoServeParaCotar("")).toBe(false);
  });

  it("⭐ endereço incompleto entra em `faltando`, e não vira cotação de km zero", () => {
    // A API responde OK com km 0 para endereço que não existe (referência §7.4).
    // Esta é a única checagem que acontece antes de gastar a chamada.
    const { faltando } = montar(
      { ...PEDIDO_COMPLETO, endereco_entrega: "Rua B, 200" },
      SEM_LIMITES,
    );
    expect(faltando).toEqual(["endereco_entrega"]);
  });

  it("todo campo obrigatório é conhecido pela lista", () => {
    expect([...OBRIGATORIOS]).toEqual([
      "endereco_coleta",
      "endereco_entrega",
      "responsavel_coleta",
      "responsavel_entrega",
    ]);
  });
});

describe("endereço no formato da API (referência §3)", () => {
  it("acrescenta cidade e estado quando o cliente não os escreveu", () => {
    expect(enderecoParaApi("Rua B, 200, Meireles")).toBe("RUA B,200,MEIRELES,FORTALEZA,CEARA");
  });

  it("⭐ NÃO repete a cidade quando ela já está no texto", () => {
    expect(enderecoParaApi("Rua B, 200, Meireles, Fortaleza")).toBe(
      "RUA B,200,MEIRELES,FORTALEZA,CEARA",
    );
    expect(enderecoParaApi("Rua B, 200, Meireles, Fortaleza, Ceará")).toBe(
      "RUA B,200,MEIRELES,FORTALEZA,CEARA",
    );
  });

  it("tira acento e caixa, como os exemplos da documentação", () => {
    expect(enderecoParaApi("Avenida Dom Luís, 500, Aldeota")).toBe(
      "AVENIDA DOM LUIS,500,ALDEOTA,FORTALEZA,CEARA",
    );
  });

  it("⭐ outra cidade é respeitada — o pedido não vai para Fortaleza por engano", () => {
    // A primeira versão procurava o texto "FORTALEZA" e, não achando, o
    // acrescentava: `Caucaia` virava `CAUCAIA,FORTALEZA`, duas cidades, e a
    // entrega iria para a errada. Hoje quem decide é a POSIÇÃO.
    expect(enderecoParaApi("Rua X, 10, Centro, Caucaia")).toBe("RUA X,10,CENTRO,CAUCAIA,CEARA");
    expect(enderecoParaApi("Rua X, 10, Centro, Maracanaú, Ceará")).toBe(
      "RUA X,10,CENTRO,MARACANAU,CEARA",
    );
  });
});
