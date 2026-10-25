/**
 * B1 — a ficha na ordem do painel, e o campo vazio que NÃO aparece.
 *
 * A ordem é TRANSCRITA da referência §7.5.6 aqui, à mão, e não importada do
 * módulo: um teste que lê a ordem do código para conferir o código só prova que
 * o código concorda consigo mesmo — a mesma disciplina de `estados.test.ts`.
 *
 * Dados sintéticos apenas (P-10): nenhum nome ou endereço de pessoa real.
 */
import { describe, expect, it } from "vitest";

import { contextoDoPedido, fichaDoPedido, fichaEmTexto, nomeDoVeiculo } from "./ficha";
import type { PedidoParaFicha } from "./ficha";

/** Referência §7.5.6, transcrita: bloco → rótulos, de cima para baixo. */
const ORDEM_DO_PAINEL: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["Coleta", ["Responsável", "Origem", "Endereço"]],
  ["Entrega", ["Responsável", "Destino", "Endereço"]],
  ["Pedido", ["Nº do Pedido", "Veículo", "Descrição", "Complemento / Observações"]],
];

const COMPLETO: PedidoParaFicha = {
  seq: 2,
  refCode: "SOC-0002",
  cliente: "Empresa de Teste",
  contato: "Fulano de Teste",
  veiculo: "M",
  payload: {
    veiculo: "M",
    endereco_coleta: "Rua das Flores, 100, Centro",
    endereco_entrega: "Avenida do Teste, 200, Bairro Exemplo",
    responsavel_coleta: "Fulano de Teste",
    responsavel_entrega: "Beltrano de Teste",
    observacao: "Portaria 2",
    descricao: "Caixa pequena",
  },
};

describe("a ficha segue a ordem medida no painel", () => {
  it("controle: a transcrição tem os 3 blocos e 10 rótulos", () => {
    // Sem este caso, um bloco a menos na transcrição acima deixaria o teste
    // seguinte verde provando outra ordem.
    expect(ORDEM_DO_PAINEL).toHaveLength(3);
    expect(ORDEM_DO_PAINEL.flatMap(([, r]) => r)).toHaveLength(10);
  });

  it("com todos os campos preenchidos, bloco e rótulo saem na ordem do painel", () => {
    const blocos = fichaDoPedido(COMPLETO);
    expect(blocos.map((b) => [b.titulo, b.campos.map((c) => c.rotulo)])).toEqual(
      ORDEM_DO_PAINEL.map(([t, r]) => [t, [...r]]),
    );
  });

  it("o endereço vai como o cliente escreveu, não na forma de máquina da API", () => {
    const coleta = fichaDoPedido(COMPLETO)[0]!.campos.find((c) => c.rotulo === "Endereço");
    expect(coleta?.valor).toBe("Rua das Flores, 100, Centro");
    // A forma da API seria "RUA DAS FLORES,100,CENTRO,FORTALEZA,CEARA".
    expect(coleta?.valor).not.toMatch(/CEARA/);
  });

  it("a Origem é o cliente da conta e o Destino é o responsável da entrega", () => {
    const [coleta, entrega] = fichaDoPedido(COMPLETO);
    expect(coleta?.campos.find((c) => c.rotulo === "Origem")?.valor).toBe("Empresa de Teste");
    expect(entrega?.campos.find((c) => c.rotulo === "Destino")?.valor).toBe("Beltrano de Teste");
  });

  it("o veículo aparece pelo nome, como o painel o chama", () => {
    expect(nomeDoVeiculo("M")).toBe("Moto");
    expect(fichaDoPedido(COMPLETO)[2]?.campos.find((c) => c.rotulo === "Veículo")?.valor).toBe(
      "Moto",
    );
  });
});

describe("AC-05-02 — campo sem valor SAI da ficha", () => {
  it("pedido sem descrição e sem observação não mostra os dois rótulos", () => {
    const blocos = fichaDoPedido({
      ...COMPLETO,
      payload: { ...COMPLETO.payload, descricao: "", observacao: "   " },
    });
    const rotulos = blocos.flatMap((b) => b.campos.map((c) => c.rotulo));
    expect(rotulos).not.toContain("Descrição");
    expect(rotulos).not.toContain("Complemento / Observações");
    // E o que TEM valor continua inteiro, na mesma ordem.
    expect(rotulos).toEqual(["Responsável", "Origem", "Endereço", "Responsável", "Destino", "Endereço", "Nº do Pedido", "Veículo"]);
  });

  it("nenhum campo nasce vazio, com placeholder ou com traço", () => {
    const blocos = fichaDoPedido({
      ...COMPLETO,
      payload: { endereco_entrega: "Avenida do Teste, 200, Bairro Exemplo" },
    });
    for (const campo of blocos.flatMap((b) => b.campos)) {
      expect(campo.valor.trim(), campo.rotulo).not.toBe("");
      expect(campo.valor, campo.rotulo).not.toMatch(/^[—–-]$/);
    }
  });

  it("bloco que ficou sem campo nenhum não aparece como título solto", () => {
    // Sem nenhum dado da coleta e sem rótulo de cliente, o bloco Coleta some.
    const blocos = fichaDoPedido({
      ...COMPLETO,
      cliente: "",
      payload: { endereco_entrega: "Avenida do Teste, 200, Bairro Exemplo" },
    });
    expect(blocos.map((b) => b.titulo)).not.toContain("Coleta");
  });
});

describe("o texto que o botão copia", () => {
  it("é uma linha por campo, com o rótulo, e bloco separado por linha em branco", () => {
    expect(fichaEmTexto(fichaDoPedido(COMPLETO))).toBe(
      [
        "Coleta",
        "Responsável: Fulano de Teste",
        "Origem: Empresa de Teste",
        "Endereço: Rua das Flores, 100, Centro",
        "",
        "Entrega",
        "Responsável: Beltrano de Teste",
        "Destino: Beltrano de Teste",
        "Endereço: Avenida do Teste, 200, Bairro Exemplo",
        "",
        "Pedido",
        "Nº do Pedido: SOC-0002",
        "Veículo: Moto",
        "Descrição: Caixa pequena",
        "Complemento / Observações: Portaria 2",
      ].join("\n"),
    );
  });

  it("NUNCA leva valor cotado — o painel calcula o dele, e cotado não é cobrado (ADR-0007)", () => {
    const texto = fichaEmTexto(fichaDoPedido(COMPLETO));
    expect(texto).not.toMatch(/R\$/);
    expect(texto.toLowerCase()).not.toContain("valor");
    expect(texto.toLowerCase()).not.toContain("cotad");
  });
});

describe("o contexto, que não se digita no painel", () => {
  it("traz cliente e contato, nessa ordem", () => {
    expect(contextoDoPedido(COMPLETO)).toEqual([
      { rotulo: "Cliente", valor: "Empresa de Teste" },
      { rotulo: "Contato", valor: "Fulano de Teste" },
    ]);
  });

  it("contato sem nome não vira linha vazia", () => {
    expect(contextoDoPedido({ ...COMPLETO, contato: null })).toEqual([
      { rotulo: "Cliente", valor: "Empresa de Teste" },
    ]);
  });
});
