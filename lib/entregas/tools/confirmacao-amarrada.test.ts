/**
 * As cinco condições de I-1 — T-47 e T-48 (SPEC-04 §7).
 *
 * ⭐ **Cada condição tem o seu caso falhando sozinha.** É o que a SPEC-00 pede:
 * "teste por condição: cada uma falhando recusa". Um teste que só exercitasse o
 * caminho feliz e um caminho ruim deixaria quatro condições sem prova — e
 * qualquer uma delas, solta, cria entrega que o cliente não autorizou.
 */
import { describe, expect, it } from "vitest";

import {
  conferirConfirmacao,
  resumoContemCodigoEValor,
  type EntradaDoVeredito,
  type MensagemDaConversa,
} from "./confirmacao-amarrada";

const AGORA = new Date("2026-10-21T12:00:00Z");
const DAQUI_A_5_MIN = "2026-10-21T12:05:00Z";
const HA_1_MIN = "2026-10-21T11:59:00Z";

const RESUMO: MensagemDaConversa = {
  direction: "outbound",
  body:
    "Pedido 7 · moto, imediata\nRetirada: Rua A, 100, Aldeota · Ana\n" +
    "Entrega: Rua B, 200, Meireles · João\nValor: R$ 12,50 (cotado às 11:58). Gera cobrança.\n" +
    "Responda SIM para chamar o motoboy.",
  em: HA_1_MIN,
};

const SIM: MensagemDaConversa = { direction: "inbound", body: "sim", em: "2026-10-21T11:59:30Z" };

/** O caminho feliz, do qual cada caso abaixo tira UMA condição. */
function entrada(ajuste: Partial<EntradaDoVeredito> = {}): EntradaDoVeredito {
  return {
    estado: {
      state: "AGUARDANDO_CONFIRMACAO",
      confirmExpiresAt: DAQUI_A_5_MIN,
      payloadHashGravado: "hash-do-resumo",
      payloadHashRecalculado: "hash-do-resumo",
    },
    seq: 7,
    valorCentavos: 1250,
    mensagens: [RESUMO, SIM],
    agora: AGORA,
    // O padrão dos casos antigos: conta que DIVULGA preço, para seguirem
    // medindo a condição 4 com valor. O caso do preço retido é o novo, abaixo.
    exigeValorNoResumo: true,
    ...ajuste,
  };
}

describe("⭐ I-1: as cinco condições, cada uma falhando sozinha", () => {
  it("controle positivo: com as cinco valendo, confirma", () => {
    // Sem este verde, todas as recusas abaixo seriam verde por vazio.
    expect(conferirConfirmacao(entrada())).toEqual({ ok: true });
  });

  it("1. estado errado recusa", () => {
    for (const state of ["RASCUNHO", "COTADO", "CONFIRMADO", "ENVIANDO", "CRIADO", "TRANSFERIDO"]) {
      const r = conferirConfirmacao(entrada({ estado: { ...entrada().estado, state } }));
      expect(r, state).toEqual({ ok: false, motivo: "estado_errado" });
    }
  });

  it("2. token vencido recusa — e o SIM atrasado não cria nada", () => {
    expect(
      conferirConfirmacao(
        entrada({ estado: { ...entrada().estado, confirmExpiresAt: "2026-10-21T11:59:59Z" } }),
      ),
    ).toEqual({ ok: false, motivo: "token_expirado" });

    expect(
      conferirConfirmacao(entrada({ estado: { ...entrada().estado, confirmExpiresAt: null } })),
    ).toEqual({ ok: false, motivo: "token_expirado" });
  });

  it("⭐ 3. pedido mudou depois do resumo recusa — o cliente autorizou o que leu", () => {
    expect(
      conferirConfirmacao(
        entrada({
          estado: { ...entrada().estado, payloadHashRecalculado: "outro-hash" },
        }),
      ),
    ).toEqual({ ok: false, motivo: "pedido_mudou" });
  });

  it("⭐ 4. o resumo NÃO saiu: o banco dizer que pediu confirmação não basta", () => {
    // O caso real: envio falhou, canal fora do ar, mensagem engolida. Sem esta
    // condição, um "sim" dito sobre outra coisa criaria entrega com um valor
    // que o cliente nunca viu.
    expect(conferirConfirmacao(entrada({ mensagens: [SIM] }))).toEqual({
      ok: false,
      motivo: "resumo_nao_saiu",
    });
  });

  it("⭐ 4b. saiu mensagem, mas SEM o valor ou SEM o código: não é o resumo", () => {
    const semValor = { ...RESUMO, body: "Pedido 7 · moto. Responda SIM." };
    const semCodigo = { ...RESUMO, body: "Valor: R$ 12,50. Responda SIM." };
    const valorErrado = { ...RESUMO, body: "Pedido 7 · Valor: R$ 99,90. Responda SIM." };

    for (const m of [semValor, semCodigo, valorErrado]) {
      expect(conferirConfirmacao(entrada({ mensagens: [m, SIM] })), m.body).toEqual({
        ok: false,
        motivo: "resumo_nao_saiu",
      });
    }
  });

  it("5. sem resposta do cliente depois do resumo recusa", () => {
    expect(conferirConfirmacao(entrada({ mensagens: [RESUMO] }))).toEqual({
      ok: false,
      motivo: "sem_resposta_do_cliente",
    });
  });

  it("⭐ 5b. resposta ANTES do resumo não conta — a ordem é o que vale", () => {
    const simAntes = { ...SIM, em: "2026-10-21T11:58:00Z" };
    expect(conferirConfirmacao(entrada({ mensagens: [simAntes, RESUMO] }))).toEqual({
      ok: false,
      motivo: "sem_resposta_do_cliente",
    });
  });

  it("⭐ T-48: 'acho que sim' não cria, e tem motivo PRÓPRIO", () => {
    // Distinto de `nao_e_sim` porque leva a outra conversa: a agente pede um
    // SIM claro em vez de tratar como correção.
    expect(
      conferirConfirmacao(entrada({ mensagens: [RESUMO, { ...SIM, body: "acho que sim" }] })),
    ).toEqual({ ok: false, motivo: "sim_ambiguo" });
  });

  it("⭐ negação depois do resumo recusa, mesmo contendo 'sim'", () => {
    for (const texto of ["não", "sim, mas muda o endereço", "espera", "quanto fica de utilitário?"]) {
      const r = conferirConfirmacao(entrada({ mensagens: [RESUMO, { ...SIM, body: texto }] }));
      expect(r.ok, texto).toBe(false);
    }
  });

  it("⭐ só a ÚLTIMA resposta conta: corrigir e depois dizer sim não revive o resumo antigo", () => {
    const correcao = { direction: "inbound" as const, body: "muda pra Rua C", em: "2026-10-21T11:59:20Z" };
    const simDepois = { ...SIM, em: "2026-10-21T11:59:40Z" };

    // A última é "sim" — e aqui ela confirma, porque o hash ainda bate. É a
    // condição 3 que derruba este caso na vida real: corrigir regrava o payload.
    expect(conferirConfirmacao(entrada({ mensagens: [RESUMO, correcao, simDepois] }))).toEqual({
      ok: true,
    });
    // Com o pedido já regravado, a mesma conversa recusa.
    expect(
      conferirConfirmacao(
        entrada({
          mensagens: [RESUMO, correcao, simDepois],
          estado: { ...entrada().estado, payloadHashRecalculado: "hash-depois-da-correcao" },
        }),
      ),
    ).toEqual({ ok: false, motivo: "pedido_mudou" });
  });
});

describe("⭐ preço retido: o resumo prova pelo CÓDIGO (ADR-0007)", () => {
  it("sem valor no resumo, a confirmação passa quando a conta não divulga preço", () => {
    // Medido em 23/10: exigir no resumo um número que a agente está proibida de
    // dizer tornaria I-1 inalcançável — nenhuma entrega sairia nunca.
    const semValor = { ...RESUMO, body: "Pedido 7 · moto. Responda SIM para confirmar." };

    expect(
      conferirConfirmacao(entrada({ mensagens: [semValor, SIM], exigeValorNoResumo: false })),
    ).toEqual({ ok: true });
  });

  it("⭐ mas o CÓDIGO continua obrigatório — sem ele não há prova do que foi autorizado", () => {
    const semCodigo = { ...RESUMO, body: "Sua entrega está montada. Responda SIM." };

    expect(
      conferirConfirmacao(entrada({ mensagens: [semCodigo, SIM], exigeValorNoResumo: false })),
    ).toEqual({ ok: false, motivo: "resumo_nao_saiu" });
  });

  it("com a conta DIVULGANDO preço, o valor volta a ser exigido", () => {
    const semValor = { ...RESUMO, body: "Pedido 7 · moto. Responda SIM para confirmar." };

    expect(
      conferirConfirmacao(entrada({ mensagens: [semValor, SIM], exigeValorNoResumo: true })),
    ).toEqual({ ok: false, motivo: "resumo_nao_saiu" });
  });
});

describe("o resumo carrega código e valor (I-1, condição 4)", () => {
  it("aceita as grafias que o resumo usa", () => {
    expect(resumoContemCodigoEValor("Pedido 7 · Valor: R$ 12,50", 7, 1250)).toBe(true);
    expect(resumoContemCodigoEValor("Pedido SOC-0007 · Valor: R$ 12.50", 7, 1250)).toBe(true);
    expect(resumoContemCodigoEValor("Pedido 7 · Valor: R$ 1.250,00", 7, 125000)).toBe(true);
  });

  it("⭐ não confunde o número do pedido com outro número do texto", () => {
    // "200" do endereço não é o pedido 7; "100" também não.
    expect(resumoContemCodigoEValor("Entrega: Rua B, 200 · Valor: R$ 12,50", 7, 1250)).toBe(false);
  });

  it("valor de centavos redondos sai com as duas casas", () => {
    expect(resumoContemCodigoEValor("Pedido 7 · Valor: R$ 10,00", 7, 1000)).toBe(true);
    expect(resumoContemCodigoEValor("Pedido 7 · Valor: R$ 10", 7, 1000)).toBe(false);
  });
});
