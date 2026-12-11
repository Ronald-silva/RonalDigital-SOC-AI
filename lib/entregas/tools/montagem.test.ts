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
  camposTrocados,
  mesclarPedido,
  montar,
  partesDoEndereco,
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

describe("⭐ o que o cliente já disse não se perde quando ele corrige um campo", () => {
  // Medido em 25/10/2026, no registro de 24 chamadas REAIS de `rascunhar`
  // (`api_audit_log`, 4 conversas de WhatsApp): o modelo manda **só o campo que
  // acabou de aprender** — `{"responsavel_entrega":"aline"}`, sozinho. Com o
  // payload regravado inteiro a partir da entrada, cada chamada dessas apagava
  // o que a anterior havia gravado.
  const GRAVADO = {
    endereco_coleta: "Av. Santos Dumont, 3131, Aldeota",
    endereco_entrega: "Av. Beira Mar, 1000, Meireles",
    responsavel_coleta: "Dona Lucia",
    responsavel_entrega: "Maria",
    observacao: "frágil, ligar ao chegar",
    descricao: "caixa com 2 garrafas",
  };

  it("⭐ campo que a chamada não trouxe fica como estava", () => {
    const pedido = mesclarPedido(GRAVADO, {
      endereco_entrega: "Rua Dragão do Mar, 50, Praia de Iracema",
    });
    expect(pedido.endereco_entrega).toBe("Rua Dragão do Mar, 50, Praia de Iracema");
    expect(pedido.responsavel_entrega).toBe("Maria");
    expect(pedido.endereco_coleta).toBe("Av. Santos Dumont, 3131, Aldeota");
    expect(pedido.responsavel_coleta).toBe("Dona Lucia");
    // Estes dois são os GRAVES: não estão em OBRIGATORIOS, então a perda deles
    // nunca apareceria em `falta` — o modelo não teria como saber.
    expect(pedido.observacao).toBe("frágil, ligar ao chegar");
    expect(pedido.descricao).toBe("caixa com 2 garrafas");
  });

  it("o campo que a chamada trouxe vence o que estava gravado", () => {
    const pedido = mesclarPedido(GRAVADO, { responsavel_entrega: "João" });
    expect(pedido.responsavel_entrega).toBe("João");
  });

  it("⭐ campo em branco é 'não disse agora', não 'apague'", () => {
    // Nas 24 chamadas reais medidas, NENHUMA trouxe campo vazio — o modelo
    // manda o que aprendeu, nunca um vazio deliberado. Então branco tratado
    // como apagamento só serviria para um modelo desleixado destruir dado.
    const pedido = mesclarPedido(GRAVADO, { observacao: "", descricao: "   " });
    expect(pedido.observacao).toBe("frágil, ligar ao chegar");
    expect(pedido.descricao).toBe("caixa com 2 garrafas");
  });

  it("sem nada gravado, a mescla é a própria entrada", () => {
    expect(mesclarPedido(null, { responsavel_entrega: "Maria" })).toEqual({
      responsavel_entrega: "Maria",
    });
  });

  it("⭐ a mescla cobre TODO campo da entrada da tool — campo novo não escapa", () => {
    // Uma entrada nova no `rascunharShape` que esta função não copiasse seria
    // perdida em silêncio a cada correção, e nenhum caso acima pegaria.
    const tudo = Object.fromEntries(Object.keys(GRAVADO).map((k) => [k, `v-${k}`]));
    expect(mesclarPedido(tudo, {})).toEqual(tudo);
  });
});

describe("⭐ trocar campo JÁ PREENCHIDO é visível — o cliente pode ter pedido OUTRA entrega", () => {
  // Medido em 31/10/2026: o cliente pede duas entregas, a tool recebe a segunda,
  // e o primeiro pedido some. É um pedido em montagem por conversa (SPEC-02 §2)
  // e `rascunhar` não tem como dizer "este é novo".
  //
  // A perda é anterior à mescla. Mas ANTES dela o caso ficava barulhento —
  // `falta: ["endereco_coleta"]` —, e DEPOIS virou silêncio: coleta do pedido 1,
  // entrega do pedido 2, `falta: []`, pronto para cotar. Medido nos dois
  // sentidos. Restaurar o sinal é consertar o que a mescla calou.
  const GRAVADO = {
    endereco_coleta: "Rua Equador, 67, Montese",
    endereco_entrega: "Av. Beira Mar, 1000, Meireles",
    responsavel_entrega: "Aline",
  };

  it("⭐ campo preenchido trocado por outro valor aparece em `camposTrocados`", () => {
    expect(
      camposTrocados(GRAVADO, {
        endereco_entrega: "Rua Barao de Studart, 500, Aldeota",
        responsavel_entrega: "Carlos",
      }),
    ).toEqual(["responsavel_entrega", "endereco_entrega"].sort());
  });

  it("completar campo VAZIO não é troca — é a construção progressiva normal", () => {
    expect(camposTrocados({ endereco_coleta: "Rua Equador, 67, Montese" }, {
      endereco_entrega: "Av. Beira Mar, 1000, Meireles",
    })).toEqual([]);
  });

  it("repetir o MESMO valor não é troca", () => {
    expect(camposTrocados(GRAVADO, { responsavel_entrega: "Aline" })).toEqual([]);
  });

  it("espaço e caixa não inventam troca", () => {
    expect(camposTrocados(GRAVADO, { responsavel_entrega: "  Aline  " })).toEqual([]);
  });

  it("campo ausente na entrada não é troca", () => {
    expect(camposTrocados(GRAVADO, {})).toEqual([]);
  });

  it("branco não apaga, então também não é troca", () => {
    expect(camposTrocados(GRAVADO, { responsavel_entrega: "" })).toEqual([]);
  });
});

describe("⭐ o endereço é LIDO, não contado por vírgulas (medido em 01/11/2026)", () => {
  // Três de sete endereços reais falhavam, e dois passavam com os campos
  // trocados. A causa era contar vírgulas em vez de entender o texto: quem
  // escreve "Rua X, 371 - Bairro" — que é como se escreve endereço no Brasil —
  // via a agente perguntar o bairro que ele já tinha dado. Aconteceu em
  // conversa real, e o cliente respondeu "esse é o endereço correto".
  const parse = (t: string) => partesDoEndereco(t);

  it("⭐ vírgula, travessão e nada separando dão o MESMO resultado", () => {
    const esperado = { rua: "Silveira Filho", numero: "371", bairro: "Jóquei Clube" };
    expect(parse("Silveira Filho, 371, Jóquei Clube")).toMatchObject(esperado);
    expect(parse("Silveira Filho, 371 - Jóquei Clube")).toMatchObject(esperado);
    expect(parse("Silveira Filho 371 Jóquei Clube")).toMatchObject(esperado);
  });

  it("⭐ complemento não rouba o lugar do bairro", () => {
    // O caso real: "981, casa 3 - Itaoca" punha "CASA 3 - ITAOCA" no bairro.
    for (const t of [
      "Dom Carloto Távora, 981 casa 3, Itaoca",
      "Dom Carloto Távora, 981, casa 3 - Itaoca",
      "Dom Carloto Távora 981 casa 3 - Itaoca",
    ]) {
      expect(parse(t), t).toMatchObject({
        rua: "Dom Carloto Távora",
        numero: "981",
        complemento: "casa 3",
        bairro: "Itaoca",
      });
    }
  });

  it("cidade e estado continuam sendo respeitados quando vêm escritos", () => {
    expect(parse("Rua X, 10, Centro, Caucaia")).toMatchObject({
      bairro: "Centro",
      cidade: "Caucaia",
    });
    expect(parse("Rua X, 10, Centro, Maracanaú, Ceará")).toMatchObject({
      bairro: "Centro",
      cidade: "Maracanaú",
      estado: "Ceará",
    });
  });

  it("sem número ou sem bairro não dá endereço — é o que vira pergunta", () => {
    expect(parse("Rua B, 200")).toBeNull(); // sem bairro
    expect(parse("Rua B, Meireles, Fortaleza")).toBeNull(); // sem número
    expect(parse("Meireles")).toBeNull();
    expect(parse("")).toBeNull();
  });
});

describe("⭐ e os endereços reais que FALHAVAM passam a servir", () => {
  it("os três que a medição de 01/11 reprovou", () => {
    for (const t of [
      "Silveira filho, 371 - jóquei clube",
      "Av. Beira Mar 1000 Meireles",
      "Rua Raimundo Resende, 55 - Dionísio Torres",
    ]) {
      expect(enderecoServeParaCotar(t), t).toBe(true);
    }
  });

  it("⭐ e o que vai para a API fica com os campos no lugar certo", () => {
    expect(enderecoParaApi("Silveira filho, 371 - jóquei clube")).toBe(
      "SILVEIRA FILHO,371,JOQUEI CLUBE,FORTALEZA,CEARA",
    );
    expect(enderecoParaApi("Rua Raimundo Resende, 55 - Dionísio Torres")).toBe(
      "RUA RAIMUNDO RESENDE,55,DIONISIO TORRES,FORTALEZA,CEARA",
    );
    // O complemento viaja junto do número, que é onde ele já ia quando o
    // endereço vinha com vírgulas — e a transportadora geocodificou certo.
    expect(enderecoParaApi("Dom Carloto Távora, 981, casa 3 - Itaoca")).toBe(
      "DOM CARLOTO TAVORA,981 CASA 3,ITAOCA,FORTALEZA,CEARA",
    );
  });

  it("os que JÁ funcionavam continuam iguais — sem regressão", () => {
    expect(enderecoParaApi("Rua B, 200, Meireles")).toBe("RUA B,200,MEIRELES,FORTALEZA,CEARA");
    expect(enderecoParaApi("Rua X, 10, Centro, Caucaia")).toBe("RUA X,10,CENTRO,CAUCAIA,CEARA");
    expect(enderecoParaApi("Dom Carloto Távora, 981 casa 3, Itaoca")).toBe(
      "DOM CARLOTO TAVORA,981 CASA 3,ITAOCA,FORTALEZA,CEARA",
    );
  });
});
