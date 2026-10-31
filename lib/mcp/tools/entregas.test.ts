/**
 * As tools de entregas — T-42, T-45, T-51 e T-54 (SPEC-04 §7).
 *
 * ─── O que este arquivo prova de verdade, e o que não ───────────────────────
 *
 * Os casos de ASSINATURA (T-42) são análise estática do `inputSchema`: fortes,
 * porque o que eles medem é o próprio contrato da tool, não um substituto dele.
 *
 * Os casos de HANDLER usam um banco de mentira. Pela lição paga em
 * `lib/entregas/autorizacao.test.ts`, o fake aqui **não implementa nenhuma
 * regra sob teste**: ele devolve linhas, e quem decide segue sendo o código. O
 * isolamento por organização e por conta é provado contra Postgres em
 * `tests/invariants/entregas-autorizacao.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const consultas: Array<{ texto: string; valores: unknown[] }> = [];
let linhasPorConsulta: (texto: string, valores?: unknown[]) => Array<Record<string, unknown>> = () => [];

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

import { payloadHash } from "@/lib/entregas/estados";
import { TOOLS_ENTREGAS } from "./catalogo/entregas";
import { crmEntregasConsultar, crmEntregasCotar, crmEntregasRascunhar } from "./entregas";
import type { McpContext } from "../types";

const ORG = "11111111-1111-4111-8111-111111111111";
const CONTATO = "33333333-3333-4333-8333-333333333333";
const CONTA = "44444444-4444-4444-8444-444444444444";

const ctx = (contato: string | undefined = CONTATO) =>
  ({ organizationId: ORG, contatoDoTurno: contato, supabase: {} }) as unknown as McpContext;

/** Linhas de um banco que NÃO decide nada: só devolve o que foi semeado. */
function bancoComConta(
  opcoes: {
    emMontagem?: Record<string, unknown> | null;
    entrega?: Record<string, unknown> | null;
    /** O que `entregasDaConta` devolve — o `consultar` SEM argumento. */
    lista?: Record<string, unknown>[];
    handoffPendente?: boolean;
  } = {},
) {
  linhasPorConsulta = (texto, valores = []) => {
    // ⚠️ O INSERT vem PRIMEIRO de propósito: o CTE de `criarRascunho` contém
    // `from public.conversations` dentro de um `exists`, então um fake que
    // casasse por substring na ordem ingênua devolveria a linha de conversa
    // para o INSERT — e o `ref_code` sairia `undefined`. Custou um vermelho.
    if (texto.includes("insert into public.delivery_requests")) {
      return [{ id: "req-novo", seq: 7, ref_code: "SOC-0007", state: "RASCUNHO", revision: 0 }];
    }
    // O UPDATE de `transicionar`. Devolve a linha movida, como o Postgres
    // devolveria — a atomicidade de verdade é medida em `tests/invariants/`.
    if (texto.includes("set state =")) {
      return [{ id: "req-1", state: String(valores[0]), revision: Number(valores[4]) + 1 }];
    }
    // O UPDATE de `regravarPayload` (`set payload =`), distinto do de
    // `transicionar` (`set state =`). Devolve a linha já com a revisão nova,
    // como o Postgres devolveria.
    if (texto.includes("set payload =")) {
      const base = opcoes.emMontagem ?? EM_MONTAGEM;
      return [{ ...base, revision: Number(base.revision) + 1, quote: null, confirm_expires_at: null }];
    }
    if (texto.includes("delivery_account_contacts")) {
      return [{ account_id: CONTA, label: "Farmácia", base_url: "https://x.test", mode: "observacao", limits: { retirada_padrao: "RUA A, 100, ALDEOTA" } }];
    }
    if (texto.includes("from public.conversations")) return [{ id: "conv-1" }];
    if (texto.includes("from public.contacts")) return [{ nome: "Ana" }];
    if (texto.includes("state in") && texto.includes("limit 1")) {
      return opcoes.emMontagem ? [opcoes.emMontagem] : [];
    }
    if (texto.includes("agent_inbox_items")) return opcoes.handoffPendente ? [{ "?column?": 1 }] : [];
    if (texto.includes("ref_code = $3")) return opcoes.entrega ? [opcoes.entrega] : [];
    if (texto.includes("order by created_at desc")) return opcoes.lista ?? [];
    return [];
  };
}

const EM_MONTAGEM = {
  id: "req-1",
  seq: 7,
  ref_code: "SOC-0007",
  state: "RASCUNHO",
  revision: 0,
  payload: {
    endereco_coleta: "RUA A, 100, ALDEOTA",
    endereco_entrega: "RUA B, 200, MEIRELES",
    responsavel_coleta: "Ana",
    responsavel_entrega: "João",
  },
  payload_hash: "h",
  quote: null,
  confirm_expires_at: null,
};

beforeEach(() => {
  consultas.length = 0;
  chamarFake.mockReset();
  linhasPorConsulta = () => [];
});

describe("⭐ T-42: a assinatura é a barreira (SPEC-04 §2, invariante I-4)", () => {
  const todas = [crmEntregasRascunhar, crmEntregasCotar, crmEntregasConsultar];

  it("⭐ nenhuma tool aceita organização, conta, contato ou credencial", () => {
    // Uma tool que aceitasse `contact_id` deixaria o modelo pedir entrega pela
    // conta de outro cliente da transportadora — e cobrar outra empresa.
    const proibidos = [
      "organization_id",
      "organizationId",
      "account_id",
      "accountId",
      "contact_id",
      "contactId",
      "empresaid",
      "clienteid",
      "empresa_key",
      "cliente_key",
      "base_url",
      "valor",
      "valor_centavos",
      "state",
      "estado",
    ];
    for (const tool of todas) {
      for (const campo of Object.keys(tool.inputSchema)) {
        expect(proibidos, `${tool.name} aceita "${campo}"`).not.toContain(campo);
      }
    }
  });

  it("cotar não aceita endereço: cotar um e criar outro seria possível", () => {
    expect(Object.keys(crmEntregasCotar.inputSchema)).toEqual([]);
  });

  it("rascunhar não aceita veículo — o piloto é moto, fixo em código", () => {
    expect(Object.keys(crmEntregasRascunhar.inputSchema)).not.toContain("veiculo");
  });

  it("⭐ quem ESCREVE exige `ai_operator`; só a leitura basta com `agent`", () => {
    // Piso cobrado por `tests/unit/capacidade-alcancavel-pelo-agente.test.ts`
    // para toda escrita sem rota HTTP equivalente de atendente — e
    // `/api/v1/entregas/` não existe. `ai_operator` vive só no token efêmero do
    // agente e nunca em `user_organizations`: nenhuma PESSOA o ganha por isto.
    expect(crmEntregasRascunhar.requiresRole).toBe("ai_operator");
    expect(crmEntregasCotar.requiresRole).toBe("ai_operator");
    expect(crmEntregasConsultar.requiresRole).toBe("agent");

    expect(crmEntregasConsultar.requiresScope).toBe("mcp:read");
    expect(crmEntregasRascunhar.requiresScope).toBe("mcp:write");
    expect(crmEntregasCotar.requiresScope).toBe("mcp:write");
  });
});

describe("⭐ a capacidade some com o módulo desligado (SPEC-04 §4)", () => {
  it("toda entrada do catálogo declara modulo: entregas", () => {
    expect(TOOLS_ENTREGAS).toHaveLength(5);
    for (const t of TOOLS_ENTREGAS) expect(t.modulo, t.name).toBe("entregas");
  });

  it("nenhuma entra no pacote `vender` — a folga do teto é de quem vende", () => {
    for (const t of TOOLS_ENTREGAS) expect(t.pacotes).toEqual(["atender"]);
  });

  it("⭐ só `confirmar` é anunciada como crítica — é a única irreversível", () => {
    // O risco é o que quem administra lê antes de ligar a capacidade. Nivelar
    // tudo por cima faria `critico` perder significado; nivelar por baixo
    // esconderia a única que põe motoboy na rua e emite cobrança, num piloto
    // que não implementa cancelamento.
    const risco = Object.fromEntries(TOOLS_ENTREGAS.map((t) => [t.name, t.risco]));
    expect(risco).toEqual({
      crm_entregas_rascunhar: "atencao",
      crm_entregas_cotar: "atencao",
      crm_entregas_pedir_confirmacao: "atencao",
      crm_entregas_confirmar: "critico",
      crm_entregas_consultar: "seguro",
    });
  });
});

describe("⭐ contato não cadastrado NÃO vira um handoff por mensagem", () => {
  /** O banco diz: existe contato, mas ele não está ligado a conta nenhuma. */
  function naoCadastrado(comHandoffPendente: boolean) {
    linhasPorConsulta = (texto) => {
      if (texto.includes("delivery_account_contacts")) return []; // não autorizado
      if (texto.includes("from public.conversations")) return [{ id: "conv-1" }];
      if (texto.includes("agent_inbox_items")) return comHandoffPendente ? [{ um: 1 }] : [];
      return [];
    };
  }

  it("⭐ PRIMEIRA vez: manda transferir", async () => {
    naoCadastrado(false);
    const r = (await crmEntregasRascunhar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.motivo).toBe("nao_autorizado");
    expect(r.ja_avisado).toBe(false);
    expect(String(r.mensagem)).toContain("transfira");
  });

  it("⭐ COM handoff pendente: manda NÃO transferir de novo", async () => {
    // Medido em 23/10: sem esta distinção, cada mensagem de um contato não
    // cadastrado virava um handoff novo — dois handoffs e três itens na Central
    // em dez minutos, pelo mesmo motivo. O laço é infinito por construção:
    // contato não cadastrado nunca se cadastra conversando.
    naoCadastrado(true);
    const r = (await crmEntregasRascunhar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.motivo).toBe("nao_autorizado");
    expect(r.ja_avisado).toBe(true);
    expect(String(r.mensagem)).toContain("NÃO transfira de novo");
    expect(String(r.mensagem)).toContain("JÁ FOI avisada");
  });

  it("as três tools respeitam a mesma regra", async () => {
    naoCadastrado(true);
    for (const tool of [crmEntregasRascunhar, crmEntregasCotar, crmEntregasConsultar]) {
      const r = (await tool.handler({} as never, ctx())) as Record<string, unknown>;
      expect(r.ja_avisado, tool.name).toBe(true);
    }
  });

  it("sem conversa aberta, não há handoff a consultar — e não trava", async () => {
    linhasPorConsulta = (texto) => {
      if (texto.includes("delivery_account_contacts")) return [];
      return []; // nem conversa, nem handoff
    };
    const r = (await crmEntregasRascunhar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.motivo).toBe("nao_autorizado");
    expect(r.ja_avisado).toBe(false);
  });
});

describe("sem contato do turno, ninguém pede entrega", () => {
  it("⭐ fora de uma conversa a resposta é a de número não cadastrado", async () => {
    // Identificar o cliente "pelo argumento" é o que I-4 proíbe: sem conversa,
    // não há cliente identificado.
    for (const tool of [crmEntregasRascunhar, crmEntregasCotar, crmEntregasConsultar]) {
      const r = (await tool.handler({} as never, ctx(undefined))) as { permitido?: boolean; motivo?: string };
      expect(r.permitido, tool.name).toBe(false);
      expect(r.motivo).toBe("nao_autorizado");
    }
  });

  it("contato sem vínculo recebe a MESMA resposta de quem não tem conversa", async () => {
    linhasPorConsulta = () => []; // nenhuma linha de vínculo
    const r = (await crmEntregasConsultar.handler({} as never, ctx())) as { motivo?: string };
    expect(r.motivo).toBe("nao_autorizado");
  });
});

describe("⭐ a correção de um campo não apaga o resto (medido em 25/10/2026)", () => {
  // As 24 chamadas REAIS de `rascunhar` registradas em `api_audit_log`, de 4
  // conversas de WhatsApp, mostram o modelo mandando **só o campo que acabou de
  // aprender** — `{"responsavel_entrega":"aline"}`, sozinho. O payload era
  // regravado inteiro a partir da entrada, então cada chamada dessas apagava a
  // anterior.
  const COM_TUDO = {
    ...EM_MONTAGEM,
    payload: {
      // DIFERENTE do `retirada_padrao` do fake de propósito: se a coleta se
      // perder, ela volta para o padrão da conta — e é esse o caminho que não
      // aparece em `falta` nenhum.
      endereco_coleta: "Av. Santos Dumont, 3131, Aldeota",
      endereco_entrega: "RUA B, 200, MEIRELES",
      responsavel_coleta: "Dona Lucia",
      responsavel_entrega: "João",
      observacao: "frágil, ligar ao chegar",
      descricao: "caixa com 2 garrafas",
    },
  };

  it("⭐ mandando só o endereço novo, todo o resto continua no pedido", async () => {
    bancoComConta({ emMontagem: COM_TUDO });
    const r = (await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua Dragão do Mar, 50, Praia de Iracema" } as never,
      ctx(),
    )) as { payload?: Record<string, string>; falta?: string[]; pronto_para_cotar?: boolean };

    expect(r.payload?.endereco_entrega).toBe("Rua Dragão do Mar, 50, Praia de Iracema");
    expect(r.payload?.responsavel_entrega).toBe("João");
    expect(r.payload?.endereco_coleta).toBe("Av. Santos Dumont, 3131, Aldeota");
    expect(r.payload?.responsavel_coleta).toBe("Dona Lucia");
    // Os dois que a perda deixava SILENCIOSA: não estão em OBRIGATORIOS, então
    // `falta` nunca os citaria e o modelo não teria como saber que sumiram.
    expect(r.payload?.observacao).toBe("frágil, ligar ao chegar");
    expect(r.payload?.descricao).toBe("caixa com 2 garrafas");
    expect(r.falta).toEqual([]);
    expect(r.pronto_para_cotar).toBe(true);
  });

  it("⭐ o que vai para o BANCO é o pedido inteiro, não só o campo corrigido", async () => {
    // A resposta ao modelo e o UPDATE saem do mesmo objeto, mas é o UPDATE que
    // o próximo turno vai ler: ele é a afirmação que importa.
    bancoComConta({ emMontagem: COM_TUDO });
    await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua Dragão do Mar, 50, Praia de Iracema" } as never,
      ctx(),
    );
    const regravada = consultas.find((c) => c.texto.includes("set payload ="));
    expect(regravada, "nenhum UPDATE de payload foi emitido").toBeTruthy();
    const gravado = JSON.parse(String(regravada!.valores[0])) as Record<string, string>;
    expect(gravado.observacao).toBe("frágil, ligar ao chegar");
    expect(gravado.responsavel_entrega).toBe("João");
    expect(gravado.endereco_coleta).toBe("Av. Santos Dumont, 3131, Aldeota");
    expect(gravado.endereco_entrega).toBe("Rua Dragão do Mar, 50, Praia de Iracema");
  });

  it("o veículo continua fixo em código, e a mescla não o traz do payload", async () => {
    // O payload gravado TEM `veiculo`; se a mescla varresse as chaves dele, o
    // campo voltaria como se o cliente o tivesse escolhido (SPEC-04 §5.1).
    bancoComConta({ emMontagem: { ...COM_TUDO, payload: { ...COM_TUDO.payload, veiculo: "C" } } });
    const r = (await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua Dragão do Mar, 50, Praia de Iracema" } as never,
      ctx(),
    )) as { payload?: Record<string, string>; veiculo?: string };
    expect(r.payload?.veiculo).toBe("M");
    expect(r.veiculo).toBe("M");
  });
});

describe("⭐ cotar não mexe na cotação com a janela de confirmação ABERTA", () => {
  // O resumo que o cliente leu afirma um valor. Recotar por baixo dele troca a
  // cotação que o SIM vai autorizar — e I-1 (condição 4) passa a recusar com
  // `resumo_nao_saiu`, que manda "envie o resumo antes", enquanto
  // `pedir_confirmacao` responde "não reenvie, espere o cliente". Dois
  // conselhos opostos: o laço de 23/10 com outra roupa.
  //
  // Enquanto a janela está aberta o pedido NÃO pode mudar (toda correção passa
  // por `rascunhar`, que derruba cotação e token e volta o estado). Então a
  // cotação fica congelada junto com ele.
  const ABERTA = () => new Date(Date.now() + 5 * 60_000).toISOString();

  it("⭐ recusa, manda esperar o cliente, e NÃO chama a transportadora", async () => {
    bancoComConta({
      emMontagem: {
        ...EM_MONTAGEM,
        state: "AGUARDANDO_CONFIRMACAO",
        confirm_expires_at: ABERTA(),
        quote: { valor_centavos: 1250, km: 2.1, cotado_em: "2026-10-25T12:00:00Z" },
      },
    });

    const r = (await crmEntregasCotar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.permitido).toBe(false);
    expect(r.motivo).toBe("resumo_ja_enviado");
    expect(String(r.mensagem)).toMatch(/confirmar/);
    expect(chamarFake, "nenhuma chamada à transportadora").not.toHaveBeenCalled();
    expect(consultas.filter((c) => c.texto.includes("set quote ="))).toHaveLength(0);
  });

  it("janela VENCIDA volta a ser cotável — vencido não prende", async () => {
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: JSON.stringify({ dados: { km: 2.1, valores: [{ veiculo: "M", valor: "12,50" }] } }),
      httpStatus: 200,
    });
    bancoComConta({
      emMontagem: {
        ...EM_MONTAGEM,
        state: "AGUARDANDO_CONFIRMACAO",
        confirm_expires_at: new Date(Date.now() - 60_000).toISOString(),
        quote: { valor_centavos: 1250 },
      },
    });

    const r = (await crmEntregasCotar.handler({} as never, ctx())) as Record<string, unknown>;
    expect(r.motivo).not.toBe("resumo_ja_enviado");
  });

  it("COTADO segue recotável — recotar ali é legítimo", async () => {
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: JSON.stringify({ dados: { km: 2.1, valores: [{ veiculo: "M", valor: "12,50" }] } }),
      httpStatus: 200,
    });
    bancoComConta({ emMontagem: { ...EM_MONTAGEM, state: "COTADO", quote: { valor_centavos: 1250 } } });

    const r = (await crmEntregasCotar.handler({} as never, ctx())) as Record<string, unknown>;
    expect(r.motivo).not.toBe("resumo_ja_enviado");
  });
});

describe("⭐ C1-b: chamada sem novidade não derruba a cotação", () => {
  // Medido em 25/10/2026: `rascunhar({})` sobre um pedido COTADO regravava o
  // payload IDÊNTICO (mesmo `payload_hash`), e o UPDATE limpa `quote` e o token
  // e volta o estado. Uma cotação perdida, uma chamada à transportadora a mais,
  // e um resumo repetido ao cliente — tudo sem nada ter mudado.
  //
  // ⚠️ Esta guarda só é segura depois que AGUARDANDO_CONFIRMACAO deixou de ser
  // armadilha: até então, a reversão era a ÚNICA saída do laço de 23/10, e
  // tirá-la o teria tornado permanente. A ordem importava.
  // O hash tem de ser o REAL do payload que `montar` produz a partir do que
  // está gravado — com `veiculo` e os campos vazios. O `"h"` do fake genérico
  // nunca bateria, e a guarda não seria exercitada.
  const PAYLOAD_GRAVADO = {
    veiculo: "M",
    endereco_coleta: "RUA A, 100, ALDEOTA",
    endereco_entrega: "RUA B, 200, MEIRELES",
    responsavel_coleta: "Ana",
    responsavel_entrega: "João",
    observacao: "",
    descricao: "",
  };
  const COTADO = {
    ...EM_MONTAGEM,
    state: "COTADO",
    payload: PAYLOAD_GRAVADO,
    payload_hash: payloadHash(PAYLOAD_GRAVADO as never),
    quote: { valor_centavos: 1250, km: 2.1, cotado_em: "2026-10-25T12:00:00Z" },
  };

  it("⭐ reenviar os MESMOS campos não regrava, não derruba cotação, não reverte", async () => {
    bancoComConta({ emMontagem: COTADO });
    const r = (await crmEntregasRascunhar.handler(
      {
        endereco_coleta: "RUA A, 100, ALDEOTA",
        endereco_entrega: "RUA B, 200, MEIRELES",
        responsavel_coleta: "Ana",
        responsavel_entrega: "João",
      } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.cotacao_derrubada).toBe(false);
    expect(consultas.filter((c) => c.texto.includes("set payload ="))).toHaveLength(0);
    expect(consultas.filter((c) => c.texto.includes("set state ="))).toHaveLength(0);
  });

  it("⭐ `rascunhar({})` também não derruba nada — o payload fica igual", async () => {
    bancoComConta({ emMontagem: COTADO });
    const r = (await crmEntregasRascunhar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.cotacao_derrubada).toBe(false);
    expect(consultas.filter((c) => c.texto.includes("set payload ="))).toHaveLength(0);
    expect(consultas.filter((c) => c.texto.includes("set state ="))).toHaveLength(0);
  });

  it("⭐ com a janela ABERTA e nada mudando, manda esperar — não reemitir o resumo", async () => {
    bancoComConta({
      emMontagem: {
        ...COTADO,
        state: "AGUARDANDO_CONFIRMACAO",
        confirm_expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
      },
    });
    const r = (await crmEntregasRascunhar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.proximo_passo).toBe("esperar_resposta_do_cliente");
    expect(consultas.filter((c) => c.texto.includes("set state ="))).toHaveLength(0);
  });

  it("mudar UM campo continua derrubando a cotação e revertendo (SPEC-02 §3, I-1)", async () => {
    // A cerca do outro lado: a guarda não pode valer quando algo MUDOU.
    bancoComConta({ emMontagem: COTADO });
    const r = (await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua Nova, 1, Centro" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.cotacao_derrubada).toBe(true);
    expect(consultas.filter((c) => c.texto.includes("set payload ="))).toHaveLength(1);
    expect(consultas.filter((c) => c.texto.includes("set state ="))).not.toHaveLength(0);
  });
});

describe("⭐ duas entregas na mesma mensagem: o pedido 1 some, e isso NÃO pode ser calado", () => {
  // Medido em 31/10/2026 contra o banco real. A conversa monta um pedido por
  // vez (SPEC-02 §2), e `rascunhar` não tem como dizer "este é NOVO": a segunda
  // entrega entra por cima da primeira, que desaparece sem aviso.
  //
  // O caso pior é o da segunda que repete a coleta sem a reenviar: antes da
  // mescla isso zerava a coleta e `falta` reclamava; depois dela o pedido vira
  // um Frankenstein com `falta: []` — coleta de um, entrega e destinatário do
  // outro. Restaurar o sinal é consertar o que a mescla calou.
  const PRONTO = {
    veiculo: "M",
    endereco_coleta: "Rua Equador, 67, Montese",
    endereco_entrega: "Av. Beira Mar, 1000, Meireles",
    responsavel_coleta: "Ana",
    responsavel_entrega: "Aline",
    observacao: "",
    descricao: "",
  };
  const EM_MONTAGEM_PRONTO = {
    ...EM_MONTAGEM,
    payload: PRONTO,
    payload_hash: payloadHash(PRONTO as never),
  };

  it("⭐ a segunda entrega sobre um pedido COMPLETO é denunciada, com o que fazer", async () => {
    bancoComConta({ emMontagem: EM_MONTAGEM_PRONTO });
    const r = (await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua Barao de Studart, 500, Aldeota", responsavel_entrega: "Carlos" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.campos_trocados).toEqual(["endereco_entrega", "responsavel_entrega"]);
    // A instrução viaja JUNTO com o dado — prompt sozinho já perdeu três vezes
    // nesta branch (preço, promessa de aviso, reenvio de campos).
    expect(String(r.mensagem)).toMatch(/outra entrega|um pedido por vez/i);
    expect(String(r.mensagem)).toMatch(/sobrescrev|anterior/i);
  });

  it("⭐ corrigir UM campo é troca, mas não vira alarme de pedido novo", async () => {
    // A cerca do outro lado: a correção legítima (a situação 1 da C1, provada
    // pela tela em 25/10) não pode passar a gritar "outra entrega" a cada ajuste.
    bancoComConta({ emMontagem: EM_MONTAGEM_PRONTO });
    const r = (await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua Barao de Studart, 500, Aldeota" } as never,
      ctx(),
    )) as Record<string, unknown>;

    expect(r.campos_trocados).toEqual(["endereco_entrega"]);
    expect(r.mensagem, "uma correção não é pedido novo").toBeUndefined();
  });

  it("completar um pedido INCOMPLETO não denuncia nada", async () => {
    bancoComConta({ emMontagem: EM_MONTAGEM });
    const r = (await crmEntregasRascunhar.handler(
      { observacao: "frágil" } as never,
      ctx(),
    )) as Record<string, unknown>;
    expect(r.campos_trocados).toBeUndefined();
    expect(r.mensagem).toBeUndefined();
  });
});

describe("rascunhar (SPEC-04 §5.1)", () => {
  it("⭐ T-43: o que falta volta como lista, e não como erro", async () => {
    bancoComConta();
    const r = (await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua B, 200", responsavel_entrega: "João" } as never,
      ctx(),
    )) as { falta?: string[]; pronto_para_cotar?: boolean };

    // "Rua B, 200" não tem bairro: entra em `falta` em vez de virar cotação de
    // km zero (a API responde OK para endereço inexistente).
    expect(r.falta).toContain("endereco_entrega");
    expect(r.pronto_para_cotar).toBe(false);
  });

  it("⭐ pedido VAGO grava o rascunho mesmo assim — a tool é alcançável sem endereço", async () => {
    // Medido na prova de tela de 23/10: com `endereco_entrega` obrigatório, um
    // pedido vago ("coleta na minha casa, entrega para um cliente") deixava a
    // tool inalcançável. Nada era gravado, e o pedido existia só na conversa —
    // a fragilidade que a Regra Zero do prompt existe para combater.
    bancoComConta();

    // ⚠️ Passa pelo ZOD de verdade. Chamar `handler()` direto pula a validação,
    // e a primeira versão deste caso ficava VERDE com o campo obrigatório de
    // volta — medido na sabotagem. Um teste que não atravessa o contrato da
    // tool não prova o contrato da tool.
    const entrada = z.object(crmEntregasRascunhar.inputSchema).parse({});

    const r = (await crmEntregasRascunhar.handler(entrada as never, ctx())) as Record<string, unknown>;

    expect(r.permitido, "chamar sem nenhum campo não pode ser recusado").not.toBe(false);
    expect(r.ref_code).toBe("SOC-0007");
    expect(r.falta).toContain("endereco_entrega");
    expect(r.falta).toContain("responsavel_entrega");
    expect(r.pronto_para_cotar).toBe(false);
  });

  it("⭐ nenhum campo do rascunho é obrigatório — a construção é progressiva (SPEC-01 F3)", () => {
    for (const [campo, def] of Object.entries(crmEntregasRascunhar.inputSchema)) {
      expect(def.isOptional(), `${campo} não pode ser obrigatório`).toBe(true);
    }
  });

  it("o padrão da conta e o nome do contato calam duas perguntas", async () => {
    bancoComConta();
    const r = (await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua B, 200, Meireles", responsavel_entrega: "João" } as never,
      ctx(),
    )) as { falta?: string[] };

    expect(r.falta).toEqual([]);
  });
});

describe("cotar (SPEC-04 §5.2)", () => {
  it("⭐ T-45: km zero NÃO vira preço — vira pedido de endereço", async () => {
    bancoComConta({ emMontagem: EM_MONTAGEM });
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      // O corpo MEDIDO para endereço inexistente (referência §7.4).
      corpo: '{"dados":{"km":"0","itens":[{"tipo":"moto","valor":"1.00","retorno":0}]},"cod":1,"msg":["OK"]}',
      httpStatus: 200,
      duracaoMs: 10,
      tentativas: 1,
    });

    const r = (await crmEntregasCotar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.motivo).toBe("endereco_nao_localizado");
    expect(r).not.toHaveProperty("valor_centavos");
  });

  it("⭐ cotação boa NÃO devolve o valor quando a conta não o divulga (ADR-0007)", async () => {
    bancoComConta({ emMontagem: EM_MONTAGEM });
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: '{"dados":{"km":"2.14","itens":[{"tipo":"moto","valor":"12.50","retorno":0}]},"cod":1,"msg":["OK"]}',
      httpStatus: 200,
      duracaoMs: 10,
      tentativas: 1,
    });

    const r = (await crmEntregasCotar.handler({} as never, ctx())) as Record<string, unknown>;

    // O número NÃO sai do servidor: não há prompt que contorne o que não foi
    // enviado. Medido em 23/10 — com centavos na resposta, a agente disse
    // "R$ 10,00" para R$ 1,00, violando a proibição e errando a unidade.
    expect(r).not.toHaveProperty("valor");
    expect(r).not.toHaveProperty("valor_centavos");
    expect(r.valor_divulgavel_ao_cliente).toBe(false);
    expect(r.proximo_passo).toBe("pedir_confirmacao");
  });

  it("⭐ correção depois do resumo VOLTA o estado para RASCUNHO (SPEC-02 §3)", async () => {
    // Medido na prova de tela de 23/10: `regravarPayload` limpava o token mas
    // não mexia no estado, e o pedido ficava em AGUARDANDO_CONFIRMACAO COM
    // TOKEN NULO — dizendo "esperando confirmação" sem janela aberta.
    bancoComConta({ emMontagem: { ...EM_MONTAGEM, state: "AGUARDANDO_CONFIRMACAO" } });

    await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua Nova, 9, Centro" } as never,
      ctx(),
    );

    const transicoes = consultas
      .filter((c) => c.texto.includes("set state ="))
      .map((c) => `${String(c.valores[3])} -> ${String(c.valores[0])}`);
    // Dois passos: a tabela da SPEC-02 §3 não tem o atalho direto.
    expect(transicoes).toEqual(["AGUARDANDO_CONFIRMACAO -> COTADO", "COTADO -> RASCUNHO"]);
  });

  it("corrigir um pedido que já estava em RASCUNHO não transiciona à toa", async () => {
    bancoComConta({ emMontagem: EM_MONTAGEM });

    await crmEntregasRascunhar.handler(
      { endereco_entrega: "Rua Nova, 9, Centro" } as never,
      ctx(),
    );

    expect(consultas.filter((c) => c.texto.includes("set state ="))).toHaveLength(0);
  });

  it("⭐ cotação boa LEVA O PEDIDO A COTADO — sem isso a cadeia trava inteira", async () => {
    // Medido na prova de tela de 23/10: o `cotar` gravava a cotação e deixava o
    // estado em RASCUNHO. Como `pedir_confirmacao` exige COTADO, ele recusava
    // SEMPRE — a conversa nunca chegava ao resumo nem ao SIM, e a agente ficava
    // repetindo que ia "passar para a Central".
    bancoComConta({ emMontagem: EM_MONTAGEM });
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: '{"dados":{"km":"2.14","itens":[{"tipo":"moto","valor":"12.50","retorno":0}]},"cod":1,"msg":["OK"]}',
      httpStatus: 200,
      duracaoMs: 10,
      tentativas: 1,
    });

    await crmEntregasCotar.handler({} as never, ctx());

    const transicoes = consultas
      .filter((c) => c.texto.includes("set state ="))
      .map((c) => `${String(c.valores[3])} -> ${String(c.valores[0])}`);
    expect(transicoes, "o cotar tem de mover RASCUNHO -> COTADO").toContain("RASCUNHO -> COTADO");
  });

  it("recotar sobre um pedido JÁ cotado não tenta transicionar de novo", async () => {
    bancoComConta({ emMontagem: { ...EM_MONTAGEM, state: "COTADO" } });
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: '{"dados":{"km":"2.14","itens":[{"tipo":"moto","valor":"12.50","retorno":0}]},"cod":1,"msg":["OK"]}',
      httpStatus: 200,
      duracaoMs: 10,
      tentativas: 1,
    });

    const r = (await crmEntregasCotar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.valor_divulgavel_ao_cliente, "a cotação nova é gravada mesmo assim").toBe(false);
    expect(consultas.filter((c) => c.texto.includes("set state ="))).toHaveLength(0);
  });

  it("⭐ T-46: acima do teto da conta NÃO pede confirmação", async () => {
    linhasPorConsulta = (texto) => {
      if (texto.includes("delivery_account_contacts")) {
        return [{ account_id: CONTA, label: "x", base_url: "https://x.test", mode: "real", limits: { valor_maximo_centavos: 1000 } }];
      }
      if (texto.includes("from public.conversations")) return [{ id: "conv-1" }];
      if (texto.includes("from public.contacts")) return [{ nome: "Ana" }];
      if (texto.includes("state in") && texto.includes("limit 1")) return [EM_MONTAGEM];
      return [];
    };
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: '{"dados":{"km":"2.14","itens":[{"tipo":"moto","valor":"12.50","retorno":0}]},"cod":1,"msg":["OK"]}',
      httpStatus: 200,
      duracaoMs: 10,
      tentativas: 1,
    });

    const r = (await crmEntregasCotar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.acima_do_teto).toBe(true);
    expect(r.proximo_passo).toBe("transferir_para_aprovacao");
  });

  it("falha da API não vira preço nenhum", async () => {
    bancoComConta({ emMontagem: EM_MONTAGEM });
    chamarFake.mockResolvedValue({ desfecho: "timeout", corpo: "", httpStatus: null, duracaoMs: 15000, tentativas: 2 });

    const r = (await crmEntregasCotar.handler({} as never, ctx())) as Record<string, unknown>;

    expect(r.motivo).toBe("cotacao_indisponivel");
    expect(r).not.toHaveProperty("valor_centavos");
  });
});

describe("consultar (SPEC-04 §5.5)", () => {
  it("⭐ T-51: código que não é da conta responde IGUAL a código inexistente", async () => {
    // O banco de mentira devolve vazio nos dois casos porque a CONSULTA filtra
    // por conta — e é a consulta que está sob teste em `tests/invariants`.
    // Aqui o que se mede é a RESPOSTA: ela não pode distinguir os dois.
    bancoComConta({ entrega: null });

    const alheio = (await crmEntregasConsultar.handler({ pedido: "SOC-9999" } as never, ctx())) as Record<string, unknown>;
    const inexistente = (await crmEntregasConsultar.handler({ pedido: "SOC-0001" } as never, ctx())) as Record<string, unknown>;

    expect(alheio).toEqual(inexistente);
    expect(alheio.encontrada).toBe(false);
    expect(JSON.stringify(alheio)).not.toContain("outra conta");
  });

  it("⭐ T-52: o andamento é o que a API ESCREVEU, nunca tradução nossa da letra", async () => {
    bancoComConta({
      entrega: { seq: 7, ref_code: "SOC-0007", state: "CRIADO", tem_entrega_cod: "1253243", created_at: "2026-10-21T00:00:00Z" },
    });
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: '{"msg":["OK"],"dados":{"codigo":"1253243","status":"A","descstatus":"Solicitado","valor":"9.990","km":"3.800","data_recibo":null,"hora_recibo":null,"nomemotoboy":null}}',
      httpStatus: 200,
      duracaoMs: 300,
      tentativas: 1,
    });

    const r = (await crmEntregasConsultar.handler({ pedido: "7" } as never, ctx())) as Record<string, unknown>;

    expect(r.encontrada).toBe(true);
    expect(r.andamento).toBe("Solicitado");
    expect(r, "o valor cobrado fica no registro, não na resposta ao modelo").not.toHaveProperty(
      "valor_cobrado_centavos",
    );
    // A LETRA crua nunca sai para quem fala com o cliente.
    expect(JSON.stringify(r)).not.toContain('"A"');
    expect(String(r.mensagem)).toContain("NÃO prometa prazo");
  });

  it("⭐ sem `descstatus`, a tool NÃO inventa andamento", async () => {
    bancoComConta({
      entrega: { seq: 7, ref_code: "SOC-0007", state: "CRIADO", tem_entrega_cod: "1253243", created_at: "2026-10-21T00:00:00Z" },
    });
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: '{"msg":["OK"],"dados":{"codigo":"1253243","status":"Z","valor":"9.990","km":"1.000"}}',
      httpStatus: 200,
      duracaoMs: 300,
      tentativas: 1,
    });

    const r = (await crmEntregasConsultar.handler({ pedido: "7" } as never, ctx())) as Record<string, unknown>;

    expect(r.andamento).toBeNull();
    // A API respondeu e não disse a etapa — isso se diz como é, e se refaz.
    expect(String(r.mensagem)).toContain("não informou o andamento");
    expect(String(r.mensagem)).toContain("NÃO prometa retorno");
  });

  it("entrega sem código do TEM ENTREGA não consulta a API", async () => {
    bancoComConta({
      entrega: { seq: 7, ref_code: "SOC-0007", state: "TRANSFERIDO", tem_entrega_cod: null, created_at: "2026-10-21T00:00:00Z" },
    });

    const r = (await crmEntregasConsultar.handler({ pedido: "7" } as never, ctx())) as Record<string, unknown>;

    expect(r.andamento).toBeNull();
    expect(chamarFake).not.toHaveBeenCalled();
  });

  /* ── O achado da B2, medido pela tela em 25/10/2026 ───────────────────────
   *
   * Perguntado pelo `SOC-0001`, que está **ABANDONADO**, o agente respondeu ao
   * cliente: *"a Central ainda está confirmando com a transportadora. Assim que
   * tiver novidade, te aviso."* Nada daquilo era verdade — e a frase saiu da
   * TOOL, que mandava dizer "a Central confirma" para os dez estados e não
   * repassava nenhum deles. Conversa inteira em
   * `evidence/b2-andamento-da-entrega/`. */
  it("⭐ B2: pedido ABANDONADO não é narrado como em andamento na Central", async () => {
    bancoComConta({
      entrega: { seq: 1, ref_code: "SOC-0001", state: "ABANDONADO", tem_entrega_cod: null, created_at: "2026-10-23T20:25:19Z" },
    });

    const r = (await crmEntregasConsultar.handler({ pedido: "1" } as never, ctx())) as Record<string, unknown>;

    expect(chamarFake, "sem código não há o que perguntar à API").not.toHaveBeenCalled();
    expect(r.andamento).toBeNull();
    expect(String(r.situacao)).toContain("encerrado");
    expect(JSON.stringify(r).toLowerCase(), "a Central não está com pedido abandonado").not.toContain("central");
  });

  it("⭐ B2: estados diferentes sem código dão RESPOSTAS diferentes", async () => {
    const situacaoDe = async (state: string) => {
      bancoComConta({
        entrega: { seq: 1, ref_code: "SOC-0001", state, tem_entrega_cod: null, created_at: "2026-10-23T20:25:19Z" },
      });
      const r = (await crmEntregasConsultar.handler({ pedido: "1" } as never, ctx())) as Record<string, unknown>;
      return String(r.situacao);
    };

    const vistas = [
      await situacaoDe("ABANDONADO"),
      await situacaoDe("TRANSFERIDO"),
      await situacaoDe("INCERTO"),
      await situacaoDe("COTADO"),
    ];

    // Era UMA frase para todos — o defeito em forma de asserção.
    expect(new Set(vistas).size).toBe(4);
  });

  it("⭐ B2: NENHUMA resposta de `consultar` promete aviso futuro", async () => {
    const proibidas = /te aviso|vou retornar|assim que tiver|aguarde|em breve|vai confirmar/i;

    // (a) com andamento de verdade
    bancoComConta({
      entrega: { seq: 7, ref_code: "SOC-0007", state: "CRIADO", tem_entrega_cod: "1253243", created_at: "2026-10-21T00:00:00Z" },
    });
    chamarFake.mockResolvedValue({
      desfecho: "ok",
      corpo: '{"msg":["OK"],"dados":{"codigo":"1253243","status":"A","descstatus":"Solicitado"}}',
      httpStatus: 200, duracaoMs: 120, tentativas: 1,
    });
    const comAndamento = await crmEntregasConsultar.handler({ pedido: "7" } as never, ctx());

    // (b) a API fora do ar
    chamarFake.mockResolvedValue({ desfecho: "timeout", corpo: "", httpStatus: null, duracaoMs: 15000, tentativas: 2 });
    const semApi = (await crmEntregasConsultar.handler({ pedido: "7" } as never, ctx())) as Record<string, unknown>;

    // (c) a lista
    bancoComConta({ lista: [{ seq: 7, ref_code: "SOC-0007", state: "CRIADO", tem_entrega_cod: "1253243", created_at: "2026-10-21T00:00:00Z" }] });
    const lista = await crmEntregasConsultar.handler({} as never, ctx());

    for (const r of [comAndamento, semApi, lista]) {
      expect(JSON.stringify(r)).not.toMatch(proibidas);
    }
    // Falha de leitura NÃO é "a Central confirma": ninguém foi avisado.
    expect(String(semApi.mensagem)).toContain("não consegui falar com o sistema");
    expect(String(semApi.mensagem)).toContain("NÃO prometa retorno");
  });

  it("⭐ B2: `criada_em` é ISO-8601, não o `Date` em locale do servidor", async () => {
    bancoComConta({
      entrega: { seq: 7, ref_code: "SOC-0007", state: "TRANSFERIDO", tem_entrega_cod: null, created_at: new Date("2026-10-23T21:04:00Z") },
    });

    const r = (await crmEntregasConsultar.handler({ pedido: "7" } as never, ctx())) as Record<string, unknown>;

    expect(r.criada_em).toBe("2026-10-23T21:04:00.000Z");
    // O que saía antes: "Fri Oct 23 2026 … (Horário Padrão de Brasília)".
    expect(String(r.criada_em)).not.toMatch(/GMT|Oct|Fri/);
  });
});

describe("⭐ T-54: módulo não instalado LANÇA com a causa", () => {
  it("tabela inexistente não vira 'não há entregas'", async () => {
    linhasPorConsulta = () => {
      const erro = new Error('relation "public.delivery_account_contacts" does not exist') as Error & { code: string };
      erro.code = "42P01";
      throw erro;
    };

    // Vazio em silêncio seria lido pelo modelo como "este cliente não tem
    // entregas", e ele diria isso a alguém que tem.
    await expect(crmEntregasConsultar.handler({} as never, ctx())).rejects.toThrow(
      /módulo de entregas não está instalado/,
    );
  });
});
