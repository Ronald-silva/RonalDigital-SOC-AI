/**
 * As duas tools que cobram — T-47, T-49, T-50 e o caminho de I-3 (SPEC-04 §7).
 *
 * O fake aqui **não decide nada**: ele devolve linhas e registra chamadas. As
 * regras — as cinco condições, a transição atômica, a recusa de reenvio — moram
 * no código sob teste. A atomicidade de verdade, sob concorrência, é medida
 * contra Postgres em `tests/invariants/entregas-concorrencia.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

let linhasPorConsulta: (texto: string, valores: unknown[]) => Array<Record<string, unknown>> = () => [];
const consultas: Array<{ texto: string; valores: unknown[] }> = [];

vi.mock("@/lib/agent-engine/db/request-pool", () => ({
  getRequestPool: () => ({
    async query(texto: string, valores: unknown[] = []) {
      consultas.push({ texto, valores });
      return { rows: linhasPorConsulta(texto, valores) };
    },
  }),
}));

const chamarFake = vi.fn();
vi.mock("@/lib/entregas/gateway/transporte", () => ({
  chamar: (...args: unknown[]) => chamarFake(...args),
  TIMEOUT_MS: 15000,
}));

import { crmEntregasConfirmar, crmEntregasPedirConfirmacao } from "./entregas-confirmacao";
import type { McpContext } from "../types";

const ORG = "11111111-1111-4111-8111-111111111111";
const CONTATO = "33333333-3333-4333-8333-333333333333";
const CONTA = "44444444-4444-4444-8444-444444444444";

const ctx = () =>
  ({ organizationId: ORG, contatoDoTurno: CONTATO, supabase: {} }) as unknown as McpContext;

const PAYLOAD = {
  veiculo: "M",
  endereco_coleta: "RUA A, 100, ALDEOTA",
  endereco_entrega: "RUA B, 200, MEIRELES",
  responsavel_coleta: "Ana",
  responsavel_entrega: "João",
  observacao: "",
  descricao: "",
};

/** O hash tem de bater com o que `payloadHash` calcula — senão cai em `pedido_mudou`. */
import { payloadHash } from "@/lib/entregas/estados";
const HASH = payloadHash(PAYLOAD as never);

const DAQUI_A_5_MIN = () => new Date(Date.now() + 5 * 60_000).toISOString();

const RESUMO_ENVIADO = {
  direction: "outbound",
  // ⚠️ Os ENDEREÇOS entraram aqui em 01/11/2026, quando a condição 4b de I-1
  // passou a exigi-los. O fixture antigo era irreal: resumo de verdade sempre
  // diz para onde a entrega vai — e foi a falta dessa exigência que deixou um
  // motoboy sair para a rua errada, com o código do pedido certo no texto.
  body:
    "Pedido 7 · moto\nRetirada: RUA A, 100, ALDEOTA\nEntrega: RUA B, 200, MEIRELES\n" +
    "Valor: R$ 12,50 (cotado agora). Responda SIM.",
  em: new Date(Date.now() - 60_000).toISOString(),
};

interface Cenario {
  mode?: "observacao" | "real";
  state?: string;
  confirmExpira?: string | null;
  hash?: string;
  mensagens?: Array<Record<string, unknown>>;
  transicaoVence?: boolean;
  fuso?: string;
}

function cenario(c: Cenario = {}) {
  const vence = c.transicaoVence ?? true;
  linhasPorConsulta = (texto, valores) => {
    if (texto.includes("delivery_account_contacts")) {
      return [{ account_id: CONTA, label: "Farmácia", base_url: "https://x.test", mode: c.mode ?? "real", limits: {} }];
    }
    if (texto.includes("timezone from organizations")) {
      return [{ timezone: c.fuso ?? "America/Fortaleza" }];
    }
    if (texto.includes("from public.conversations")) return [{ id: "conv-1" }];
    if (texto.includes("state in") && texto.includes("limit 1")) {
      return [{
        id: "req-1",
        seq: 7,
        ref_code: "SOC-0007",
        state: c.state ?? "AGUARDANDO_CONFIRMACAO",
        revision: 3,
        payload: PAYLOAD,
        payload_hash: c.hash ?? HASH,
        quote: { valor_centavos: 1250, km: 2.1, cotado_em: "2026-10-21T11:58:00Z" },
        confirm_expires_at: c.confirmExpira === undefined ? DAQUI_A_5_MIN() : c.confirmExpira,
      }];
    }
    if (texto.includes("from public.messages")) return c.mensagens ?? [RESUMO_ENVIADO];
    if (texto.includes("update public.delivery_requests") && texto.includes("set state =")) {
      return vence ? [{ id: "req-1", state: valores[0], revision: 4 }] : [];
    }
    if (texto.includes("set tem_entrega_cod")) return [{ tem_entrega_cod: valores[0] }];
    if (texto.includes("confirm_requested_at = now()")) {
      return [{ confirm_requested_at: new Date().toISOString(), confirm_expires_at: DAQUI_A_5_MIN() }];
    }
    return [];
  };
}

const RESPOSTA_BOA = {
  desfecho: "ok" as const,
  corpo: '{"cod":1253243,"msg":["OK"]}',
  httpStatus: 200,
  duracaoMs: 300,
  tentativas: 1,
};

beforeEach(() => {
  consultas.length = 0;
  chamarFake.mockReset();
  linhasPorConsulta = () => [];
});

describe("⭐ T-47: cada condição de I-1 recusa a criação", () => {
  const casos: Array<[string, Cenario, string]> = [
    ["estado errado", { state: "COTADO" }, "estado_errado"],
    ["token vencido", { confirmExpira: new Date(Date.now() - 1000).toISOString() }, "token_expirado"],
    ["sem token", { confirmExpira: null }, "token_expirado"],
    ["pedido mudou depois do resumo", { hash: "outro-hash" }, "pedido_mudou"],
    ["o resumo nunca saiu", { mensagens: [] }, "resumo_nao_saiu"],
  ];

  it.each(casos)("%s → recusa e NÃO chama a API", async (_nome, c, motivo) => {
    cenario(c);
    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.criada).toBe(false);
    expect(r.motivo).toBe(motivo);
    expect(chamarFake, "nenhuma chamada externa pode sair numa recusa").not.toHaveBeenCalled();
  });

  it("⭐ T-48: 'acho que sim' não cria, e tem motivo próprio", async () => {
    cenario();
    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "acho que sim" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.motivo).toBe("sim_ambiguo");
    expect(chamarFake).not.toHaveBeenCalled();
  });

  it("⭐ 'sim, mas muda o endereço' não cria", async () => {
    cenario();
    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim, mas muda o endereço" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.criada).toBe(false);
    expect(chamarFake).not.toHaveBeenCalled();
  });
});

describe("⭐ o `solicitar` leva data e hora da entrega — sem elas a API recusa", () => {
  // Medido em 01/11/2026, no PRIMEIRO `solicitar` real desta instalação: a API
  // devolveu `HTTP 200` com
  // {"msg":["data_entrega: campo nao informado!","hora_entrega: campo nao informado!"]}
  // e a entrega NÃO foi criada. Nenhuma sairia jamais sem os dois campos.
  const dadosDoSolicitar = () => {
    // `chamar(db, opcoes)` — as opções são o SEGUNDO argumento.
    const c = chamarFake.mock.calls.find(
      (x) => (x[1] as { operacao?: string } | undefined)?.operacao === "solicitar",
    );
    expect(c, "nenhum `solicitar` foi chamado").toBeTruthy();
    return (c![1] as { dados: Record<string, string> }).dados;
  };

  it("⭐ os dois campos vão no corpo, no formato que a referência §3 declara", async () => {
    cenario({ mode: "real" });
    chamarFake.mockResolvedValue(RESPOSTA_BOA);
    await crmEntregasConfirmar.handler({ mensagem_do_cliente: "sim" } as never, ctx());
    const dados = dadosDoSolicitar();
    expect(dados.data_entrega, "ausente era o defeito de 01/11").toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dados.hora_entrega, "ausente era o defeito de 01/11").toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });

  it("⭐ a data é a do FUSO DA ORGANIZAÇÃO, não a do relógio do servidor", async () => {
    // O erro que este caso existe para pegar: a VPS roda em UTC e a
    // transportadora é de Fortaleza (UTC-3). Às 02:30 UTC já é dia 1º no
    // servidor e ainda é dia 31 em Fortaleza — mandar o relógio do servidor
    // jogaria a entrega para o dia seguinte.
    //
    // ⚠️ Este caso nasceu de uma sabotagem que deu ZERO vermelhos: trocar o
    // fuso da organização por "UTC" no handler não quebrava nada, porque os
    // outros casos só conferiam o FORMATO. Formato não é valor.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-01T02:30:00Z"));
    try {
      cenario({ mode: "real", fuso: "America/Fortaleza" });
      chamarFake.mockResolvedValue(RESPOSTA_BOA);
      await crmEntregasConfirmar.handler({ mensagem_do_cliente: "sim" } as never, ctx());
      const dados = dadosDoSolicitar();
      expect(dados.data_entrega).toBe("2026-10-31");
      expect(dados.hora_entrega).toBe("23:32:00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("fuso ilegível no banco não impede a criação", async () => {
    // Prova de ponta: `organizations.timezone` não é validado por escritor
    // nenhum. Quem degrada aqui é `fusoDaOrganizacao`, ANTES de
    // `momentoDaEntrega` — a rede de dentro tem cerca própria no unitário de
    // `momento-da-entrega.test.ts` (medido: sabotar só a de dentro deixa este
    // caso verde, então ele não a guarda).
    cenario({ mode: "real", fuso: "Não/Existe" });
    chamarFake.mockResolvedValue(RESPOSTA_BOA);
    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim" } as never,
      ctx(),
    )) as Record<string, unknown>;
    expect(r.criada).toBe(true);
    expect(dadosDoSolicitar().data_entrega).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("⭐ caminho feliz, e UMA chamada só", () => {
  it("com as cinco condições, cria e devolve o código", async () => {
    cenario();
    chamarFake.mockResolvedValue(RESPOSTA_BOA);

    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.criada).toBe(true);
    expect(r.codigo).toBe("1253243");
    expect(chamarFake).toHaveBeenCalledTimes(1);
    expect(chamarFake.mock.calls[0]![1]).toMatchObject({ operacao: "solicitar" });
  });

  it("⭐ o `notas` que vai à API é o ref_code — é por ele que a Central reconcilia", async () => {
    cenario();
    chamarFake.mockResolvedValue(RESPOSTA_BOA);
    await crmEntregasConfirmar.handler({ mensagem_do_cliente: "sim" } as never, ctx());

    const dados = (chamarFake.mock.calls[0]![1] as { dados: Record<string, string> }).dados;
    expect(dados.notas).toBe("SOC-0007");
    expect(dados.veiculo).toBe("M");
    expect(dados.endereco_entrega).toContain("FORTALEZA");
  });
});

describe("⭐ T-49: dois SIM criam UMA entrega (I-2)", () => {
  it("quem perde a transição não chama a API e manda não tentar de novo", async () => {
    cenario({ transicaoVence: false });
    chamarFake.mockResolvedValue(RESPOSTA_BOA);

    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.criada).toBe(false);
    expect(r.motivo).toBe("ja_em_andamento");
    expect(chamarFake, "o segundo SIM não pode chamar a API").not.toHaveBeenCalled();
    expect(String(r.mensagem)).toContain("Não chame esta ferramenta de novo");
  });
});

describe("⭐ T-50: conta em observação não toca a API (P-08)", () => {
  it("o SIM gera ficha para a Central, e nenhuma entrega é criada", async () => {
    cenario({ mode: "observacao" });
    chamarFake.mockResolvedValue(RESPOSTA_BOA);

    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.criada).toBe(false);
    expect(r.motivo).toBe("conta_em_observacao");
    // A ficha vai para a CENTRAL, que é gente — e o valor vai FORMATADO, para
    // ninguém reconverter. O que não existe mais é o número cru.
    expect(r.ficha).toMatchObject({ pedido: 7, ref_code: "SOC-0007", valor_cotado: "R$ 12,50" });
    expect(chamarFake, "conta em observação NUNCA chama a API").not.toHaveBeenCalled();
  });

  it("⭐ NÃO manda transferir a conversa — a Central já recebeu pela tela", async () => {
    // Medido em 01/11/2026, em conversa real: a mensagem mandava "diga ao
    // cliente E transfira". O modelo fez só a segunda parte, e como ele não
    // falou nada no turno, o NÚCLEO mandou o aviso determinístico dele — com o
    // motivo `pediu_humano`, que é falso: o cliente confirmou uma entrega, não
    // pediu atendente. O cliente leu "Claro! Já estou chamando alguém da
    // equipe. No momento ninguém está disponível".
    //
    // A transferência da conversa era redundante: o pedido já entra na fila da
    // Central pela tela `/app/entregas` quando vai a TRANSFERIDO. E ela custava
    // caro — `force_human` deixa a agente MUDA naquela conversa até alguém
    // clicar em "Devolver ao automático".
    cenario({ mode: "observacao" });
    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim" } as never,
      ctx(),
    )) as Record<string, unknown>;

    const msg = String(r.mensagem);
    // ⚠️ Procurar a PALAVRA não serve, e isso custou duas tentativas: a
    // mensagem nova diz "NÃO transfira" e explica "transferir só deixaria você
    // mudo". Uma sonda que recusasse a palavra reprovaria o próprio conserto.
    // O que se mede é a ORDEM IMPERATIVA — que é o que a mensagem antiga dava
    // ("…e transfira com a ficha") e o que o modelo obedeceu.
    expect(msg, "a proibição tem de ser explícita").toMatch(/NÃO transfira/);
    expect(msg, "ordem de transferir é o que produzia a frase errada").not.toMatch(
      /(^|[^Ã]\s)e transfira|transfira com/i,
    );
    expect(msg, "o modelo tem de FALAR, e com o número do pedido").toMatch(/\b7\b/);
    // A doutrina de B2: a Central é citada onde existe mesmo alguém com o
    // pedido na mão, mas ninguém promete retorno.
    expect(msg).toMatch(/central/i);
    expect(msg, "prometer aviso é o defeito que a B2 consertou").toMatch(/não promet|nao promet/i);
  });

  it("o pedido continua indo para a fila da Central (TRANSFERIDO)", async () => {
    // A cerca do outro lado: tirar a transferência da CONVERSA não pode tirar o
    // pedido da fila — é lá que a Central o encontra.
    consultas.length = 0;
    cenario({ mode: "observacao" });
    await crmEntregasConfirmar.handler({ mensagem_do_cliente: "sim" } as never, ctx());
    const estados = consultas
      .filter((c) => c.texto.includes("set state ="))
      .map((c) => String(c.valores[0]));
    expect(estados).toContain("TRANSFERIDO");
  });
});

describe("⭐ I-3: resposta que não se entende vira INCERTO, nunca segunda chamada", () => {
  const ruins: Array<[string, unknown]> = [
    ["timeout", { desfecho: "timeout", corpo: "", httpStatus: null, duracaoMs: 15000, tentativas: 1 }],
    ["msg OK sem cod", { desfecho: "ok", corpo: '{"msg":["OK"]}', httpStatus: 200, duracaoMs: 10, tentativas: 1 }],
    ["erro declarado", { desfecho: "ok", corpo: '{"msg":["Saldo insuficiente"]}', httpStatus: 200, duracaoMs: 10, tentativas: 1 }],
    ["corpo ilegível", { desfecho: "ok", corpo: "<html>502</html>", httpStatus: 200, duracaoMs: 10, tentativas: 1 }],
  ];

  it.each(ruins)("%s → incerto, uma chamada só, e NUNCA rejeitado", async (_nome, resposta) => {
    cenario();
    chamarFake.mockResolvedValue(resposta);

    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.criada).toBe(false);
    expect(r.motivo).toBe("resposta_incerta");
    expect(r.urgente).toBe(true);
    expect(chamarFake).toHaveBeenCalledTimes(1);
    // A transição pedida é INCERTO. `REJEITADO` não é alcançável (ADR-0006).
    const transicoes = consultas
      .filter((c) => c.texto.includes("set state ="))
      .map((c) => c.valores[0]);
    expect(transicoes).toContain("INCERTO");
    expect(transicoes).not.toContain("REJEITADO");
  });

  it("⭐ a mensagem proíbe o modelo de tentar de novo, em voz alta", async () => {
    cenario();
    chamarFake.mockResolvedValue(ruins[0]![1]);
    const r = (await crmEntregasConfirmar.handler(
      { mensagem_do_cliente: "sim" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(String(r.mensagem)).toContain("NÃO tente de novo");
    expect(String(r.mensagem)).toContain("duas cobranças");
  });
});

describe("⭐ AGUARDANDO_CONFIRMACAO não é armadilha — o laço medido em 23/10", () => {
  // Medido em 25/10/2026, direto contra o banco: num pedido em
  // AGUARDANDO_CONFIRMACAO o `pedir_confirmacao` recusava com `sem_cotacao` —
  // "o pedido ainda não foi cotado" — com `quote` PREENCHIDA. A frase é falsa,
  // e ela manda o modelo ao `cotar`, que só transiciona a partir de RASCUNHO.
  //
  //   pedir_confirmacao -> recusa falsa -> cotar (queima chamada REAL à
  //   transportadora) -> pedir_confirmacao -> a mesma recusa -> ...
  //
  // O laço aconteceu DUAS vezes em conversas reais (`api_audit_log`, 23/10
  // 22:10:24–22:10:30 e 22:30:53–22:31:00), e as duas saídas foram o modelo
  // chamar `rascunhar`, que reverte o estado por acaso.
  const VENCIDO = () => new Date(Date.now() - 60_000).toISOString();
  const transicoes = () =>
    consultas.filter((c) => c.texto.includes("set state =")).map((c) => String(c.valores[0]));

  it("⭐ com a janela ABERTA, a recusa diz a VERDADE e não manda cotar", async () => {
    cenario({ state: "AGUARDANDO_CONFIRMACAO" }); // token válido por 5 min
    const r = (await crmEntregasPedirConfirmacao.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.permitido).toBe(false);
    expect(r.motivo, "`sem_cotacao` é falso: a cotação existe").not.toBe("sem_cotacao");
    expect(String(r.mensagem)).not.toMatch(/cot(ar|e|ação)/i);
    // O caminho que SAI daqui é esperar o cliente e chamar `confirmar`.
    expect(String(r.mensagem)).toMatch(/confirmar/);
    expect(transicoes(), "nada a transicionar: a janela está aberta").toEqual([]);
  });

  it("⭐ com a janela VENCIDA, reabre em vez de prender (SPEC-02 §3)", async () => {
    cenario({ state: "AGUARDANDO_CONFIRMACAO", confirmExpira: VENCIDO() });
    const r = (await crmEntregasPedirConfirmacao.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.permitido, "token vencido tem saída: volta a COTADO e abre de novo").not.toBe(false);
    expect(r.pedido).toBe(7);
    expect(transicoes()).toEqual(["COTADO", "AGUARDANDO_CONFIRMACAO"]);
  });

  it("⭐ nenhuma recusa afirma 'não foi cotado' quando a cotação EXISTE", async () => {
    // A cerca geral: é a afirmação falsa que cria o laço, não o estado.
    for (const state of ["COTADO", "AGUARDANDO_CONFIRMACAO"]) {
      consultas.length = 0;
      cenario({ state });
      const r = (await crmEntregasPedirConfirmacao.handler({} as never, ctx())) as Record<string, unknown>;
      if (r.permitido === false) {
        expect(r.motivo, `${state} recusou com sem_cotacao tendo cotação`).not.toBe("sem_cotacao");
      }
    }
  });

  it("RASCUNHO continua com `sem_cotacao` — ali a frase é verdadeira", async () => {
    cenario({ state: "RASCUNHO" });
    const r = (await crmEntregasPedirConfirmacao.handler({} as never, ctx())) as Record<string, unknown>;
    expect(r.motivo).toBe("sem_cotacao");
    expect(String(r.mensagem)).toMatch(/cotar/);
  });
});

describe("pedir_confirmacao (SPEC-04 §5.3)", () => {
  it("exige COTADO: sem cotação não abre janela", async () => {
    cenario({ state: "RASCUNHO" });
    const r = (await crmEntregasPedirConfirmacao.handler({} as never, ctx())) as Record<string, unknown>;
    expect(r.motivo).toBe("sem_cotacao");
  });

  it("⭐ T-46: acima do teto NÃO abre janela de confirmação", async () => {
    linhasPorConsulta = (texto, valores) => {
      if (texto.includes("delivery_account_contacts")) {
        return [{ account_id: CONTA, label: "x", base_url: "https://x.test", mode: "real", limits: { valor_maximo_centavos: 1000 } }];
      }
      if (texto.includes("from public.conversations")) return [{ id: "conv-1" }];
      if (texto.includes("state in") && texto.includes("limit 1")) {
        return [{ id: "req-1", seq: 7, ref_code: "SOC-0007", state: "COTADO", revision: 3, payload: PAYLOAD, payload_hash: HASH, quote: { valor_centavos: 1250 }, confirm_expires_at: null }];
      }
      if (texto.includes("set state =")) return [{ id: "req-1", state: valores[0], revision: 4 }];
      return [];
    };

    const r = (await crmEntregasPedirConfirmacao.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.motivo).toBe("valor_acima_do_teto");
    // Nenhuma transição pode ter acontecido: o pedido fica em COTADO.
    expect(consultas.filter((c) => c.texto.includes("set state ="))).toHaveLength(0);
  });

  it("⭐ devolve o que o resumo PRECISA conter — os dois campos que I-1 confere", async () => {
    cenario({ state: "COTADO" });
    const r = (await crmEntregasPedirConfirmacao.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.pedido).toBe(7);
    // Com o preço retido (ADR-0007), o resumo prova pelo CÓDIGO — exigir um
    // valor que a agente não pode dizer tornaria I-1 inalcançável.
    expect(r).not.toHaveProperty("valor");
    expect(r.valor_divulgavel_ao_cliente).toBe(false);
    expect(r.o_resumo_precisa_conter).toEqual(["o número do pedido"]);
    expect(String(r.lembrete)).toContain("Não chame `confirmar` neste mesmo turno");
  });
});
