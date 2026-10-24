/**
 * Testes do Gateway (SPEC-03 §9) — T-20, T-23, T-24, T-27 a T-31, T-33 a T-35.
 *
 * Os casos de resposta usam os corpos MEDIDOS na sondagem de 20/10/2026
 * (referência §7), não corpos inventados: o erro de credencial e o eco do corpo
 * malformado são transcrições do que o `demo.tementrega.com.br` respondeu.
 *
 * Os testes que precisam de rede de verdade (timeout, uma só requisição em
 * `solicitar`, duas linhas no registro) ficam no transporte, com servidor HTTP
 * subido no teste — mock de `fetch` não exercita encoding nem timeout.
 */
import { describe, expect, it } from "vitest";

import { CONTENT_TYPE, hashDoCorpo, montarCorpo, urlDaApi } from "./corpo";
import { redigirCredencial, redigirParaLog, redigirResposta } from "./redacao";
import {
  estadoAposSolicitar,
  itemDoVeiculo,
  lerConsultar,
  lerConsultarValores,
  lerSolicitar,
  andamentoNarravel,
  valorEmCentavos,
} from "./respostas";

const CREDENCIAL = {
  empresaId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1",
  clienteId: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2",
} as const;

/** Transcrito da sondagem (referência §7.3). */
const ERRO_DE_CHAVE = '{"msg":["Chave da empresa invalida!"]}';

describe("corpo que sai (SPEC-03 §5)", () => {
  it("T-20: envelope tem exatamente header e dados, e o header leva as duas chaves", () => {
    const texto = montarCorpo("consultar", { entrega: "1699" }, CREDENCIAL);
    const corpo = JSON.parse(texto);

    expect(Object.keys(corpo).sort()).toEqual(["dados", "header"]);
    expect(corpo.header).toEqual({
      empresaid: CREDENCIAL.empresaId,
      clienteid: CREDENCIAL.clienteId,
      requisicao: "consultar",
    });
    expect(corpo.dados).toEqual({ entrega: "1699" });
  });

  it("T-20: o corpo é TEXTO JSON, e não um objeto que alguém possa serializar como formulário", () => {
    const saida = montarCorpo("consultar_valores", { endereco_coleta: "RUA A,1,B,C,D" }, CREDENCIAL);

    expect(typeof saida).toBe("string");
    expect(saida.startsWith("{")).toBe(true);
    // A forma que a sondagem provou ser RECUSADA pela API (JSON_ERROR_SYNTAX).
    expect(saida).not.toContain("json=");
    expect(saida).not.toContain("empresaid=");
  });

  it("o Content-Type é o que a documentação declara (medido: o servidor ignora)", () => {
    expect(CONTENT_TYPE).toBe("application/x-www-form-urlencoded");
  });

  it("a operação vai no corpo; o caminho é sempre o mesmo, com ou sem barra na base", () => {
    expect(urlDaApi("https://demo.tementrega.com.br")).toBe(
      "https://demo.tementrega.com.br/api/v2/entregas/",
    );
    expect(urlDaApi("https://demo.tementrega.com.br///")).toBe(
      "https://demo.tementrega.com.br/api/v2/entregas/",
    );
  });

  it("T-30: o hash ignora a credencial e enxerga os dados", () => {
    const outra = { empresaId: "zzzz", clienteId: "yyyy" } as const;
    const dados = { entrega: "1699" };

    // A credencial não entra no hash: montar com outra conta dá o mesmo hash.
    expect(hashDoCorpo("consultar", dados)).toBe(hashDoCorpo("consultar", dados));
    expect(montarCorpo("consultar", dados, CREDENCIAL)).not.toBe(
      montarCorpo("consultar", dados, outra),
    );

    // Um campo diferente muda o hash.
    expect(hashDoCorpo("consultar", { entrega: "1700" })).not.toBe(hashDoCorpo("consultar", dados));
    // A operação faz parte da identidade do pedido.
    expect(hashDoCorpo("consultar_valores", dados)).not.toBe(hashDoCorpo("consultar", dados));
  });

  it("T-30: a ordem em que os campos foram escritos não muda o hash", () => {
    const a = hashDoCorpo("solicitar", { origem: "A", destino: "B" });
    const b = hashDoCorpo("solicitar", { destino: "B", origem: "A" });
    expect(a).toBe(b);
  });
});

describe("veredito de solicitar (SPEC-03 §7, ADR-0006)", () => {
  it("resposta boa vira ok, com cod normalizado para texto", () => {
    expect(lerSolicitar('{"cod":1699,"msg":["OK"]}')).toEqual({
      tipo: "ok",
      dados: { cod: "1699" },
    });
    expect(lerSolicitar('{"cod":"1699","msg":["OK"]}')).toEqual({
      tipo: "ok",
      dados: { cod: "1699" },
    });
  });

  it("T-34: HTTP 200 com erro declarado NÃO é sucesso — é o corpo medido na sondagem", () => {
    const veredito = lerSolicitar(ERRO_DE_CHAVE);
    expect(veredito.tipo).toBe("erro_declarado");
    expect(veredito).toMatchObject({ mensagem: "Chave da empresa invalida!" });
  });

  it("T-23: msg OK sem cod não vira CRIADO", () => {
    expect(lerSolicitar('{"msg":["OK"]}').tipo).toBe("nao_entendido");
    expect(lerSolicitar('{"msg":["OK"],"cod":""}').tipo).toBe("nao_entendido");
    expect(lerSolicitar('{"msg":["OK"],"cod":null}').tipo).toBe("nao_entendido");
  });

  it("T-24: corpo ilegível, corpo não-objeto e forma desconhecida — os três são nao_entendido", () => {
    expect(lerSolicitar("<html>502 Bad Gateway</html>").tipo).toBe("nao_entendido");
    expect(lerSolicitar("[1,2,3]").tipo).toBe("nao_entendido");
    expect(lerSolicitar('{"resultado":"sucesso"}').tipo).toBe("nao_entendido");
    expect(lerSolicitar("").tipo).toBe("nao_entendido");
  });

  it("⭐ T-23/T-24: NENHUM desfecho que não seja ok vira REJEITADO — I-3 em código", () => {
    const naoOk = [
      ERRO_DE_CHAVE,
      '{"msg":["OK"]}',
      "<html>502</html>",
      "",
      '{"msg":["Saldo insuficiente"]}',
    ];
    for (const corpo of naoOk) {
      expect(estadoAposSolicitar(lerSolicitar(corpo)), corpo).toBe("INCERTO");
    }
    expect(estadoAposSolicitar(lerSolicitar('{"cod":7,"msg":["OK"]}'))).toBe("CRIADO");
  });
});

describe("veredito de consultar — resposta REAL da Jura (21/10/2026)", () => {
  /**
   * Transcrição literal do `consultar` do código 1253243, cuja situação no
   * painel é "Solicitado". É a primeira resposta de sucesso que o módulo viu.
   */
  const REAL =
    '{"msg":["OK"],"dados":{"codigo":"1253243","descricao":"ENTREGA DELIVERY","status":"A",' +
    '"descstatus":"Solicitado","origem":"ORIGEM","destino":"DESTINO","notas":"001",' +
    '"observacao":null,"data_cadastro":"2026-10-19","hora_cadastro":"17:24:29","cliente":"23",' +
    '"responsavel_coleta":"R","responsavel_entrega":"R","endereco_coleta":"RUA X, 1 - B , C - CE, BRAZIL",' +
    '"endereco_entrega":"RUA Y, 2, B, C, CEARA, BRAZIL","veiculo":"M","data_recibo":null,' +
    '"hora_recibo":null,"valor":"9.990","km":"3.800","motoboy":null,"nomemotoboy":null,' +
    '"lat_coleta":"-3.74","long_coleta":"-38.49","lat_entrega":"-3.72","long_entrega":"-38.48"}}';

  it("⭐ o valor de TRÊS casas é lido — o parser antigo o recusava", () => {
    const v = lerConsultar(REAL, "1253243");
    expect(v.tipo).toBe("ok");
    if (v.tipo !== "ok") return;
    // R$ 9,99 — o mesmo que o painel mostra para esta entrega.
    expect(v.dados.valorCentavos).toBe(999);
    expect(v.dados.km).toBeCloseTo(3.8, 3);
  });

  it("⭐ a API diz o status POR EXTENSO, e é isso que a agente repassa", () => {
    const v = lerConsultar(REAL, "1253243");
    if (v.tipo !== "ok") throw new Error("esperava ok");

    expect(v.dados.statusCru).toBe("A");
    expect(v.dados.statusPorExtenso).toBe("Solicitado");
    expect(andamentoNarravel(v.dados)).toBe("Solicitado");
  });

  it("⭐ sem `descstatus`, não há o que narrar — a letra sozinha não vira frase", () => {
    const semDesc = REAL.replace('"descstatus":"Solicitado",', "");
    const v = lerConsultar(semDesc, "1253243");
    if (v.tipo !== "ok") throw new Error("esperava ok");

    expect(v.dados.statusCru).toBe("A");
    expect(andamentoNarravel(v.dados)).toBeNull();
  });

  it("T-27: código devolvido diferente do consultado é descartado", () => {
    expect(lerConsultar(REAL, "9999999").tipo).toBe("nao_entendido");
  });

  it("T-34: o erro medido na sondagem não vira leitura válida", () => {
    expect(lerConsultar(ERRO_DE_CHAVE, "1699").tipo).toBe("erro_declarado");
  });

  it("recibo só é verdadeiro com data E hora", () => {
    const comRecibo = REAL.replace('"data_recibo":null,"hora_recibo":null', '"data_recibo":"2026-10-20","hora_recibo":"13:00:00"');
    expect(lerConsultar(comRecibo, "1253243")).toMatchObject({ dados: { temRecibo: true } });
    expect(lerConsultar(REAL, "1253243")).toMatchObject({ dados: { temRecibo: false } });
  });

  it("o nome do entregador vem quando atribuído; posição e prazo a API não dá", () => {
    expect(lerConsultar(REAL, "1253243")).toMatchObject({ dados: { nomeDoMotoboy: null } });
    const comMotoboy = REAL.replace('"nomemotoboy":null', '"nomemotoboy":"Carlos"');
    expect(lerConsultar(comMotoboy, "1253243")).toMatchObject({ dados: { nomeDoMotoboy: "Carlos" } });
    // A resposta inteira não traz previsão nem posição — nada a prometer.
    expect(REAL).not.toContain("previsao");
  });
});

describe("veredito de consultar_valores (medido na instância da Jura, 21/10/2026)", () => {
  /**
   * Os três corpos abaixo são TRANSCRIÇÕES de respostas reais da instância da
   * Jura (versão 2.1.39), não corpos inventados. É a diferença entre testar o
   * que a API faz e testar o que eu imagino que ela faça.
   */
  const TRAJETO_CURTO =
    '{"dados":{"km":"2.1434887952179","itens":[{"tipo":"moto","valor":"1.00","retorno":0},' +
    '{"tipo":"passeio","valor":"1.00","retorno":0},{"tipo":"utilitatio","valor":"1.00","retorno":0}]},"cod":1,"msg":["OK"]}';
  const TRAJETO_LONGO =
    '{"dados":{"km":"16.582105813979","itens":[{"tipo":"moto","valor":"1.00","retorno":0},' +
    '{"tipo":"passeio","valor":"1.00","retorno":0},{"tipo":"utilitatio","valor":"1.00","retorno":0}]},"cod":1,"msg":["OK"]}';
  /**
   * Medido em 24/10/2026, MESMA rota do `TRAJETO_CURTO`, mesma conta. O que
   * mudou foi a API: `retorno` veio texto com vírgula, não número.
   */
  const COTACAO_24_10 =
    '{"dados":{"km":"2.1434887952179","itens":[{"tipo":"moto","valor":"1.00","retorno":"0,00"},' +
    '{"tipo":"passeio","valor":"1.00","retorno":"0,00"},' +
    '{"tipo":"utilitatio","valor":"1.00","retorno":"0,00"}]},"cod":1,"msg":["OK"]}';
  /** Dois endereços INVENTADOS. A API respondeu OK, com km zero. */
  const ENDERECO_INEXISTENTE =
    '{"dados":{"km":"0","itens":[{"tipo":"moto","valor":"1.00","retorno":0},' +
    '{"tipo":"passeio","valor":"1.00","retorno":0},{"tipo":"utilitatio","valor":"1.00","retorno":0}]},"cod":1,"msg":["OK"]}';

  it("lê a cotação real: km, itens e valor em centavos", () => {
    const veredito = lerConsultarValores(TRAJETO_CURTO);
    expect(veredito.tipo).toBe("ok");
    if (veredito.tipo !== "ok") return;

    expect(veredito.dados.km).toBeCloseTo(2.1434887952179, 6);
    expect(veredito.dados.itens).toHaveLength(3);
    expect(itemDoVeiculo(veredito.dados, "M")).toMatchObject({
      tipo: "moto",
      veiculo: "M",
      valorCentavos: 100,
    });
  });

  it("⭐ endereço inexistente é RECUSADO, embora a API responda OK", () => {
    // A API diz HTTP 200 e msg OK para endereço inventado. O único sinal é km=0.
    // Sem esta recusa, o agente cotaria lugar nenhum e a entrega seria criada.
    const veredito = lerConsultarValores(ENDERECO_INEXISTENTE);
    expect(veredito.tipo).toBe("nao_entendido");
    expect(veredito).toMatchObject({ motivo: expect.stringContaining("km zero") });
  });

  it("⭐ a grafia errada da API (utilitatio) e a certa viram o mesmo veículo", () => {
    const comErro = lerConsultarValores(TRAJETO_CURTO);
    const corrigida = lerConsultarValores(TRAJETO_CURTO.replace("utilitatio", "utilitario"));

    for (const v of [comErro, corrigida]) {
      expect(v.tipo).toBe("ok");
      if (v.tipo !== "ok") continue;
      expect(itemDoVeiculo(v.dados, "U")?.veiculo).toBe("U");
    }
  });

  it("passeio não é do piloto: aparece na cotação com veiculo null, e não some", () => {
    const veredito = lerConsultarValores(TRAJETO_CURTO);
    if (veredito.tipo !== "ok") throw new Error("esperava ok");

    const passeio = veredito.dados.itens.find((i) => i.tipo === "passeio");
    expect(passeio).toBeDefined();
    expect(passeio?.veiculo).toBeNull();
    expect(itemDoVeiculo(veredito.dados, "M")).not.toBeNull();
  });

  it("⭐ o preço medido NÃO varia com a distância — registrado para não ser esquecido", () => {
    const curto = lerConsultarValores(TRAJETO_CURTO);
    const longo = lerConsultarValores(TRAJETO_LONGO);
    if (curto.tipo !== "ok" || longo.tipo !== "ok") throw new Error("esperava ok nos dois");

    // 2,14 km e 16,58 km devolvem o MESMO valor. O que está medido é só isso.
    // A leitura provável [Hip] é que a conta foi cedida para TESTE e não carrega
    // a tabela de preços real — o que foi exercitado é uma conta (`clienteid`),
    // não a instância, e ninguém mediu se o preço é por conta, rota ou instância.
    // O código lê o que a API manda e está certo nos dois mundos. Este caso
    // existe para a descoberta não se perder: no dia em que a conta passar a ter
    // preço de verdade ele fica VERMELHO, e quem o consertar lê este comentário
    // antes de mostrar valor a cliente real.
    expect(longo.dados.km).toBeGreaterThan(curto.dados.km * 5);
    expect(itemDoVeiculo(longo.dados, "M")?.valorCentavos).toBe(
      itemDoVeiculo(curto.dados, "M")?.valorCentavos,
    );
  });

  it("⭐ a API trocou a REPRESENTAÇÃO de `retorno` entre duas medições", () => {
    // 21/10/2026: `"retorno":0`        — número
    // 24/10/2026: `"retorno":"0,00"`   — texto, com VÍRGULA, no MESMO endpoint
    //
    // Os dois corpos abaixo são transcrições; a diferença não é estilo de
    // escrita minha, é a API mudando de forma sem avisar.
    const numero = lerConsultarValores(TRAJETO_CURTO);
    const textoComVirgula = lerConsultarValores(COTACAO_24_10);
    if (numero.tipo !== "ok" || textoComVirgula.tipo !== "ok") {
      throw new Error("esperava ok nos dois");
    }
    expect(itemDoVeiculo(numero.dados, "M")?.retornoCentavos).toBe(0);
    expect(itemDoVeiculo(textoComVirgula.dados, "M")?.retornoCentavos).toBe(0);

    // O ponto que o zero NÃO prova: `Number("0,00")` é NaN, e o `|| 0` de antes
    // o mascarava. Com retorno diferente de zero no formato de 24/10, a leitura
    // antiga daria ZERO EM SILÊNCIO — dinheiro perdido sem erro nenhum.
    const comRetornoReal = lerConsultarValores(
      COTACAO_24_10.replace('"retorno":"0,00"', '"retorno":"5,00"'),
    );
    if (comRetornoReal.tipo !== "ok") throw new Error("esperava ok");
    expect(itemDoVeiculo(comRetornoReal.dados, "M")?.retornoCentavos).toBe(500);
  });

  it("valor em centavos não passa por float", () => {
    expect(valorEmCentavos("9.990")).toBe(999); // o formato REAL do `consultar`
    expect(valorEmCentavos("3.800")).toBe(380);
    expect(valorEmCentavos("1.00")).toBe(100);
    expect(valorEmCentavos("0.07")).toBe(7); // parseFloat*100 daria 7.000000000000001
    expect(valorEmCentavos("15.5")).toBe(1550);
    expect(valorEmCentavos("23,90")).toBe(2390);
    expect(valorEmCentavos("12")).toBe(1200);
    for (const ruim of ["", "abc", "1.2.3", "R$ 5,00", null, undefined, {}]) {
      expect(valorEmCentavos(ruim), String(ruim)).toBeNull();
    }
  });

  it("corpo sem itens, com item ilegível ou sem dados é recusado", () => {
    for (const corpo of [
      '{"msg":["OK"],"dados":{"km":"2","itens":[]}}',
      '{"msg":["OK"],"dados":{"km":"2","itens":[{"tipo":"moto","valor":"abc"}]}}',
      '{"msg":["OK"],"dados":{"km":"2"}}',
      '{"msg":["OK"]}',
    ]) {
      expect(lerConsultarValores(corpo).tipo, corpo).toBe("nao_entendido");
    }
  });

  it("⭐ HTTP 500 com corpo VAZIO não vira preço — medido na API da Jura em 24/10", () => {
    // A referência §7.1 dizia "sempre 200", generalizando nove medições. O 500
    // com corpo vazio apareceu depois, num trajeto real. O Gateway já tratava:
    // corpo que não é JSON não casa com esquema nenhum.
    const v = lerConsultarValores("");
    expect(v.tipo).toBe("nao_entendido");
    expect(v).not.toHaveProperty("dados");
  });

  it("erro declarado continua sendo reconhecido como erro", () => {
    expect(lerConsultarValores(ERRO_DE_CHAVE)).toMatchObject({
      tipo: "erro_declarado",
      mensagem: "Chave da empresa invalida!",
    });
  });

  it("o cod da cotação NÃO é código de entrega e não vaza para a saída", () => {
    const veredito = lerConsultarValores(TRAJETO_CURTO);
    if (veredito.tipo !== "ok") throw new Error("esperava ok");
    expect(veredito.dados).not.toHaveProperty("cod");
    expect(JSON.stringify(veredito.dados)).not.toContain('"cod"');
  });
});

describe("redação (SPEC-00 P-10, SPEC-03 §8)", () => {
  /**
   * O corpo MEDIDO em 20/10/2026: a API devolve o pedido inteiro no erro de
   * sintaxe. Aqui com as chaves de teste no lugar das reais.
   */
  const ecoComCredencial = JSON.stringify({
    msg: [
      "Nao conseguimos processar os dados do Body. Mensagem:  - JSON_ERROR_SYNTAX: " +
        `Erro de sintaxe, JSON malformado - Body: empresaid=${CREDENCIAL.empresaId}` +
        `&clienteid=${CREDENCIAL.clienteId}&requisicao=consultar_valores`,
    ],
  });

  it("⭐ T-33: a resposta que ecoa o pedido não grava credencial", () => {
    const { corpo, eraJson } = redigirResposta(ecoComCredencial, CREDENCIAL);
    const texto = JSON.stringify(corpo);

    expect(eraJson).toBe(true);
    expect(texto).not.toContain(CREDENCIAL.empresaId);
    expect(texto).not.toContain(CREDENCIAL.clienteId);
    expect(texto).toContain("[CREDENCIAL_REDIGIDA]");
    // E o resto da mensagem sobrevive: é o que permite diagnosticar.
    expect(texto).toContain("JSON_ERROR_SYNTAX");
  });

  it("T-33: corpo que NÃO é JSON também sai sem credencial", () => {
    const html = `<html>erro: empresaid=${CREDENCIAL.empresaId}</html>`;
    const { corpo, eraJson } = redigirResposta(html, CREDENCIAL);

    expect(eraJson).toBe(false);
    expect(String(corpo)).not.toContain(CREDENCIAL.empresaId);
  });

  it("T-33: a forma percent-encoded também é apagada", () => {
    const chave = "chave/com+simbolos=";
    const credencial = { empresaId: chave, clienteId: "x" } as const;
    const texto = `Body: ${encodeURIComponent(chave)}`;

    expect(redigirCredencial(texto, credencial)).not.toContain(encodeURIComponent(chave));
  });

  it("T-31: nome e endereço do payload não ficam no registro", () => {
    const consulta = JSON.stringify({
      msg: ["OK"],
      dados: {
        codigo: "1699",
        responsavel_coleta: "Ana Pereira",
        responsavel_entrega: "João da Silva",
        endereco_coleta: "RUA PARANAGUA, 155 - ZONA 7, MARINGA - PARANA",
        endereco_entrega: "RUA BOTA FOGO, 409 - VILA MARUMBY, MARINGA - PARANA",
      },
    });
    const texto = JSON.stringify(redigirResposta(consulta, CREDENCIAL).corpo);

    for (const pessoal of ["Ana Pereira", "João da Silva", "PARANAGUA", "BOTA FOGO"]) {
      expect(texto, pessoal).not.toContain(pessoal);
    }
    // O código da entrega NÃO é dado pessoal e precisa sobreviver: é o que reconcilia.
    expect(texto).toContain("1699");
    expect(texto).toContain("caracteres]");
  });

  it("log é limpo e curto", () => {
    const mensagem = `falhou com empresaid=${CREDENCIAL.empresaId} ${"x".repeat(900)}`;
    const saida = redigirParaLog(mensagem, CREDENCIAL);

    expect(saida).not.toContain(CREDENCIAL.empresaId);
    expect(saida.length).toBeLessThanOrEqual(500);
  });
});
