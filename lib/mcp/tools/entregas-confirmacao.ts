/**
 * As duas tools que COBRAM — `pedir_confirmacao` e `confirmar` (SPEC-04 §5.3 e §5.4).
 *
 * ─── Arquivo separado de propósito ──────────────────────────────────────────
 *
 * As outras três do módulo montam, cotam e consultam: desfazer qualquer uma
 * custa um UPDATE. Estas duas atravessam a fronteira em que existe entrega
 * criada, motoboy a caminho e cobrança emitida — e o piloto **não implementa
 * `cancelar`** (SPEC-00 §1), então nada disso tem volta.
 *
 * ─── Os três invariantes que moram aqui ─────────────────────────────────────
 *
 * - **I-1**, as cinco condições da confirmação, em `conferirConfirmacao`. O
 *   modelo entrega a mensagem CRUA; quem decide se aquilo foi um SIM é o código.
 * - **I-2**, envio único: `CONFIRMADO → ENVIANDO` é um UPDATE atômico, e só uma
 *   transição concorrente vence. Dois SIM criam uma entrega.
 * - **I-3**, sem retry cego: `solicitar` é chamado UMA vez. Timeout ou resposta
 *   que não se entende vira `INCERTO` e vai à Central — nunca uma segunda
 *   chamada, nunca `REJEITADO` (ADR-0006).
 */
import { z } from "zod";

import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { resolverContaDoContato } from "@/lib/entregas/autorizacao";
import { payloadHash, transicionar } from "@/lib/entregas/estados";
import type { EstadoDeEntrega } from "@/lib/entregas/estados";
import { momentoDaEntrega } from "@/lib/entregas/gateway/momento-da-entrega";
import { estadoAposSolicitar, lerSolicitar } from "@/lib/entregas/gateway/respostas";
import { fusoDaOrganizacao } from "@/lib/agent-engine/agent/fuso-da-org";
import { chamar } from "@/lib/entregas/gateway/transporte";
import { lerLimites, precoDivulgavel, tetoEmCentavos } from "@/lib/entregas/limites";
import { reais, valorParaOCliente } from "@/lib/entregas/tools/dinheiro";
import {
  conferirConfirmacao,
  mensagensDepoisDoPedido,
} from "@/lib/entregas/tools/confirmacao-amarrada";
import {
  conversaAbertaDoContato,
  handoffPendenteDaConversa,
  gravarCodigoDaEntrega,
  marcarPedidoDeConfirmacao,
  solicitacaoEmMontagem,
} from "@/lib/entregas/tools/dados";
import { VEICULO_DO_PILOTO, enderecoParaApi } from "@/lib/entregas/tools/montagem";

import type { McpContext, McpToolDefinition } from "../types";

/** SPEC-02 §3: o token do resumo vale 10 minutos. */
export const MINUTOS_DO_TOKEN = 10;

const MODULO_NAO_INSTALADO =
  "módulo de entregas não está instalado nesta instalação (peça ao administrador para instalar " +
  "em Configurações da instalação › Módulos) — esta capacidade não deveria estar ligada em " +
  "nenhum agente enquanto isso";

async function comModulo<T>(rotulo: string, acao: () => Promise<T>): Promise<T> {
  try {
    return await acao();
  } catch (erro) {
    if ((erro as { code?: string } | null)?.code === "42P01") {
      throw new Error(`${rotulo}: ${MODULO_NAO_INSTALADO}`);
    }
    throw erro;
  }
}

/**
 * A recusa de número não cadastrado, em DUAS versões.
 *
 * ⚠️ A primeira dizia "transfira" SEMPRE, e isso produziu um laço medido em
 * 23/10/2026: contato não cadastrado manda mensagem, a tool manda transferir, o
 * modelo transfere, ninguém assume, o atendimento volta ao automático — e a
 * próxima mensagem recomeça. Dois handoffs e três itens na Central em dez
 * minutos, pelo mesmo motivo.
 *
 * O laço é infinito por construção: **um contato não cadastrado nunca se
 * cadastra conversando**. E o cliente recebe "alguém vai te ajudar" de novo e
 * de novo, sem ninguém vir.
 */
function naoAutorizado(jaTemHandoffPendente: boolean) {
  return {
    permitido: false,
    motivo: "nao_autorizado",
    ja_avisado: jaTemHandoffPendente,
    mensagem: jaTemHandoffPendente
      ? "este número não está cadastrado, e a equipe JÁ FOI avisada sobre este cadastro. Diga " +
        "que estão providenciando e NÃO transfira de novo — transferir outra vez só repete o " +
        "aviso para a mesma pessoa."
      : "este número não está cadastrado para pedir entregas nesta conta. Avise que a Central " +
        "vai verificar o cadastro e transfira — não crie nada.",
  } as const;
}

/** O pedido em montagem desta conversa, com a conta de quem fala. */
async function pedidoDaConversa(ctx: McpContext, rotulo: string) {
  if (!ctx.contatoDoTurno) return { ok: false as const, resposta: naoAutorizado(false) };
  const db = getRequestPool();
  const conta = await comModulo(rotulo, () =>
    resolverContaDoContato(db, ctx.organizationId, ctx.contatoDoTurno!),
  );
  if (!conta) {
    const conversa = await conversaAbertaDoContato(db, ctx.organizationId, ctx.contatoDoTurno);
    const jaAvisado =
      conversa === null
        ? false
        : await comModulo(rotulo, () => handoffPendenteDaConversa(db, ctx.organizationId, conversa));
    return { ok: false as const, resposta: naoAutorizado(jaAvisado) };
  }

  const conversationId = await conversaAbertaDoContato(db, ctx.organizationId, ctx.contatoDoTurno);
  const pedido = conversationId
    ? await comModulo(rotulo, () => solicitacaoEmMontagem(db, ctx.organizationId, conversationId))
    : null;
  if (!conversationId || !pedido) {
    return {
      ok: false as const,
      resposta: {
        permitido: false,
        motivo: "sem_pedido",
        mensagem: "não há pedido montado nesta conversa.",
      },
    };
  }
  return { ok: true as const, db, conta, pedido, conversationId };
}

/* ── pedir_confirmacao ─────────────────────────────────────────────────────── */

const pedirShape = {};

export const crmEntregasPedirConfirmacao: McpToolDefinition<typeof pedirShape> = {
  name: "crm_entregas_pedir_confirmacao",
  description:
    "Abre a janela de confirmação do pedido desta conversa e devolve os dados do resumo. " +
    "Envie o resumo ao cliente com o número do pedido e o valor, e espere o SIM — resumo e SIM " +
    "NUNCA no mesmo turno. Depois que o cliente responder, chame `crm_entregas_confirmar` com " +
    "a mensagem dele exatamente como ele escreveu.",
  inputSchema: pedirShape,
  category: "write",
  requiresRole: "ai_operator",
  requiresScope: "mcp:write",
  handler: async (_input, ctx) => {
    const base = await pedidoDaConversa(ctx, "entregas_pedir_confirmacao_falhou");
    if (!base.ok) return base.resposta;
    const { db, conta, pedido } = base;

    // ⚠️ AGUARDANDO_CONFIRMACAO ERA UMA ARMADILHA, e ela produziu um laço real.
    //
    // Esta guarda era `if (pedido.state !== "COTADO")` com a frase "o pedido
    // ainda não foi cotado" — que num pedido em AGUARDANDO_CONFIRMACAO é
    // FALSA: a cotação está lá. E ela manda o modelo ao `cotar`, que só
    // transiciona a partir de RASCUNHO. Então:
    //
    //   pedir_confirmacao → recusa falsa → cotar (queima uma chamada REAL à
    //   transportadora, sem mudar o estado) → pedir_confirmacao → ...
    //
    // Medido em 25/10/2026 contra o banco, e observado DUAS vezes em conversas
    // reais (`api_audit_log`, 23/10 22:10:24–22:10:30 e 22:30:53–22:31:00). As
    // duas saídas foram o modelo chamar `rascunhar`, que reverte o estado — um
    // escape por acaso, não por desenho.
    //
    // A correção não é afrouxar o estado exigido: é parar de afirmar o falso e
    // dar a cada caso o seu caminho.
    let estadoAtual: EstadoDeEntrega = pedido.state;
    let revisaoAtual = pedido.revision;

    if (estadoAtual === "AGUARDANDO_CONFIRMACAO") {
      const expira = pedido.confirmExpiresAt;
      const vencido = !expira || new Date(expira).getTime() <= Date.now();

      if (!vencido) {
        // A janela está ABERTA: o resumo já saiu e o cliente ainda não
        // respondeu. Reabrir reenviaria o mesmo resumo e reiniciaria os 10
        // minutos — o que I-1 conta como uma autorização nova para algo que o
        // cliente já leu. O caminho daqui é esperar e chamar `confirmar`.
        return {
          permitido: false,
          motivo: "resumo_ja_enviado",
          expira_em: expira,
          mensagem:
            "o resumo deste pedido JÁ foi enviado e a janela de confirmação está aberta. NÃO " +
            "reenvie o resumo e NÃO peça o valor de novo: espere a resposta do cliente e chame " +
            "`crm_entregas_confirmar` com a mensagem dele exatamente como ele escreveu.",
        };
      }

      // Vencida, a janela se fecha voltando a COTADO — é a transição que a
      // SPEC-02 §3 prevê ("token vencido"), e é o que devolve ao pedido um
      // caminho para a frente em vez de deixá-lo preso.
      const voltou = await transicionar(
        db,
        pedido.id,
        "AGUARDANDO_CONFIRMACAO",
        "COTADO",
        revisaoAtual,
        ctx.organizationId,
      );
      if (!voltou) {
        return {
          permitido: false,
          motivo: "pedido_mudou",
          mensagem: "o pedido mudou enquanto eu reabria a confirmação. Cote de novo.",
        };
      }
      estadoAtual = "COTADO";
      revisaoAtual = voltou.revision;
    }

    if (estadoAtual !== "COTADO") {
      return {
        permitido: false,
        motivo: "sem_cotacao",
        mensagem: "o pedido ainda não foi cotado — chame `crm_entregas_cotar` antes.",
      };
    }

    const valorCentavos = Number(pedido.quote?.valor_centavos);
    if (!Number.isFinite(valorCentavos) || valorCentavos <= 0) {
      return {
        permitido: false,
        motivo: "sem_cotacao",
        mensagem: "não há valor cotado para este pedido. Cote de novo antes de pedir confirmação.",
      };
    }

    // Acima do teto NÃO pede confirmação: informa e transfere (SPEC-01, M10).
    const { limites } = lerLimites(conta.limits);
    const teto = tetoEmCentavos(limites);
    if (teto !== null && valorCentavos > teto) {
      return {
        permitido: false,
        motivo: "valor_acima_do_teto",
        valor_centavos: valorCentavos,
        mensagem:
          "este valor precisa de aprovação da Central. Informe o cliente e transfira — não peça SIM.",
      };
    }

    const movida = await transicionar(
      db,
      pedido.id,
      "COTADO",
      "AGUARDANDO_CONFIRMACAO",
      // A revisão ATUAL, não a da leitura: a reabertura acima já a incrementou.
      revisaoAtual,
      ctx.organizationId,
    );
    if (!movida) {
      return {
        permitido: false,
        motivo: "pedido_mudou",
        mensagem: "o pedido mudou enquanto eu montava o resumo. Cote de novo.",
      };
    }

    const janela = await marcarPedidoDeConfirmacao(
      db,
      pedido.id,
      ctx.organizationId,
      movida.revision,
      MINUTOS_DO_TOKEN,
    );

    // O valor só sai daqui se a conta o divulga, e sai FORMATADO (ADR-0007 e a
    // medição de 23/10, em que centavos crus viraram "R$ 10,00" para R$ 1,00).
    const valor = valorParaOCliente(valorCentavos, limites);

    return {
      pedido: pedido.seq,
      ref_code: pedido.refCode,
      ...(valor.texto === null ? {} : { valor: valor.texto }),
      valor_divulgavel_ao_cliente: valor.divulgavel,
      km: pedido.quote?.km ?? null,
      cotado_em: pedido.quote?.cotado_em ?? null,
      expira_em: janela?.expiraEm ?? null,
      minutos_para_responder: MINUTOS_DO_TOKEN,
      payload: pedido.payload,
      // O resumo PRECISA conter estes dois — é o que I-1 confere depois.
      o_resumo_precisa_conter: valor.divulgavel
        ? ["o número do pedido", "o valor em reais"]
        : ["o número do pedido"],
      lembrete: "envie o resumo e espere a resposta. Não chame `confirmar` neste mesmo turno.",
    };
  },
};

/* ── confirmar ─────────────────────────────────────────────────────────────── */

const confirmarShape = {
  mensagem_do_cliente: z
    .string()
    .min(1)
    .describe(
      "A última mensagem do cliente, EXATAMENTE como ele escreveu. Não interprete, não resuma e " +
        "não traduza para 'sim' — quem decide se foi uma confirmação é o sistema.",
    ),
};

export const crmEntregasConfirmar: McpToolDefinition<typeof confirmarShape> = {
  name: "crm_entregas_confirmar",
  description:
    "Confere a confirmação do cliente e cria a entrega. Passe a mensagem dele crua. Se a " +
    "resposta disser que não foi confirmado, NÃO insista nem chame de novo: siga o motivo. Se " +
    "disser que ficou incerto, avise o cliente que a Central vai verificar e NUNCA tente criar " +
    "outra vez — duas tentativas viram duas entregas e duas cobranças.",
  inputSchema: confirmarShape,
  category: "write",
  requiresRole: "ai_operator",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    const base = await pedidoDaConversa(ctx, "entregas_confirmar_falhou");
    if (!base.ok) return base.resposta;
    const { db, conta, pedido, conversationId } = base;

    const valorCentavos = Number(pedido.quote?.valor_centavos ?? 0);

    // ── I-1: as cinco condições, em código ────────────────────────────────
    const mensagens = pedido.confirmExpiresAt
      ? await mensagensDepoisDoPedido(
          db,
          ctx.organizationId,
          conversationId,
          new Date(new Date(pedido.confirmExpiresAt).getTime() - MINUTOS_DO_TOKEN * 60_000).toISOString(),
        )
      : [];

    // A mensagem que a tool recebeu entra como a última de entrada: é o turno
    // corrente, que ainda pode não estar gravado quando o handler roda.
    const comATurno = [
      ...mensagens,
      { direction: "inbound" as const, body: input.mensagem_do_cliente, em: new Date().toISOString() },
    ];

    const veredito = conferirConfirmacao({
      estado: {
        state: pedido.state,
        confirmExpiresAt: pedido.confirmExpiresAt,
        payloadHashGravado: pedido.payloadHash,
        payloadHashRecalculado: payloadHash(pedido.payload as never),
      },
      seq: pedido.seq,
      valorCentavos,
      mensagens: comATurno,
      agora: new Date(),
      exigeValorNoResumo: precoDivulgavel(lerLimites(conta.limits).limites),
      // ⚠️ O resumo tem de mostrar OS ENDEREÇOS DO PEDIDO, e não os que o
      // modelo achou que eram. Medido em 01/11/2026, com motoboy na rua: o
      // pedido guardava "Dom carloro Távora", o resumo dizia "Dom Carlos
      // Távora", o cliente confirmou, e a entrega saiu para o gravado. O código
      // batia — e código não leva ninguém a endereço nenhum.
      enderecos: {
        coleta: String((pedido.payload as Record<string, unknown>).endereco_coleta ?? ""),
        entrega: String((pedido.payload as Record<string, unknown>).endereco_entrega ?? ""),
      },
    });

    if (!veredito.ok) {
      const comoAgir: Record<string, string> = {
        estado_errado: "este pedido não está esperando confirmação. Verifique em que ponto ele está.",
        token_expirado:
          "passaram mais de 10 minutos. Cote de novo e envie um resumo novo antes de pedir o SIM.",
        pedido_mudou: "o pedido mudou depois do resumo. Cote de novo e envie um resumo novo.",
        resumo_nao_saiu:
          "o resumo com o número do pedido e o valor não chegou ao cliente. Envie o resumo antes.",
        endereco_nao_confere:
          "o resumo que você enviou NÃO mostra os endereços que estão no pedido. Não corrija nem " +
          "reescreva endereço no texto: copie exatamente o que veio em `payload` e mande o resumo " +
          "de novo. O cliente só pode confirmar o que leu.",
        sem_resposta_do_cliente: "o cliente ainda não respondeu ao resumo. Espere a resposta dele.",
        nao_e_sim:
          "isto não é uma confirmação. Trate como correção ou dúvida e NÃO crie a entrega.",
        sim_ambiguo:
          "a resposta é ambígua. Peça um SIM claro e repita o resumo — não crie a entrega.",
      };
      return {
        criada: false,
        motivo: veredito.motivo,
        mensagem: comoAgir[veredito.motivo] ?? "não foi possível confirmar.",
      };
    }

    // ── Conta em observação: não chama a API (P-08) ───────────────────────
    if (conta.mode !== "real") {
      const movida = await transicionar(
        db,
        pedido.id,
        "AGUARDANDO_CONFIRMACAO",
        "TRANSFERIDO",
        pedido.revision,
        ctx.organizationId,
      );
      return {
        criada: false,
        motivo: "conta_em_observacao",
        transferida: Boolean(movida),
        // A ficha vai para a CENTRAL, que é gente e pode ver o valor — mas ela
        // chega pelo handoff, não pela boca da agente. Aqui o número sai
        // formatado para não ser reconvertido por ninguém.
        ficha: {
          pedido: pedido.seq,
          ref_code: pedido.refCode,
          cliente: conta.label,
          veiculo: VEICULO_DO_PILOTO,
          valor_cotado: valorCentavos > 0 ? reais(valorCentavos) : null,
          payload: pedido.payload,
        },
        // ⚠️ NÃO MANDE TRANSFERIR A CONVERSA. Medido em 01/11/2026, em conversa
        // real: esta mensagem dizia "diga ao cliente E transfira". O modelo fez
        // só a segunda parte, e como ele não falou nada no turno, o NÚCLEO
        // mandou o aviso determinístico dele (`inbound-turn.ts`, o caminho de
        // `seq === 0`) com o motivo `pediu_humano` — que é falso. O cliente
        // acabou de confirmar uma entrega e leu "Claro! Já estou chamando
        // alguém da equipe. No momento ninguém está disponível".
        //
        // A transferência era REDUNDANTE: o pedido já entra na fila da Central
        // pela tela `/app/entregas` quando vai a TRANSFERIDO (ADR-0008). E ela
        // custava caro: `force_human` deixa a agente MUDA naquela conversa até
        // alguém clicar em "Devolver ao automático" — o pré-requisito que a B2
        // descobriu do jeito difícil.
        //
        // Decisão do dono do produto em 01/11/2026: a ficha na tela basta.
        mensagem:
          `pronto. O pedido ${pedido.seq} entrou na fila da Central, na tela de Entregas, e é lá ` +
          "que alguém vai criá-lo no sistema da transportadora. NÃO transfira esta conversa: a " +
          "Central já recebeu o pedido pela tela, e transferir só deixaria você mudo aqui. " +
          `Agora FALE com o cliente, citando o número ${pedido.seq}: diga que o pedido está ` +
          "registrado e que a Central vai criá-lo no sistema. NÃO prometa que alguém vai avisá-lo " +
          "e NÃO dê prazo — se ele quiser saber do andamento depois, ele pergunta e você consulta.",
      };
    }

    // ── I-2: só uma transição vence ───────────────────────────────────────
    const enviando = await transicionar(
      db,
      pedido.id,
      "AGUARDANDO_CONFIRMACAO",
      "CONFIRMADO",
      pedido.revision,
      ctx.organizationId,
    );
    if (!enviando) {
      // Perdeu a corrida: outro SIM já está criando. NÃO é erro, e não se tenta
      // de novo — é exatamente o desfecho que I-2 produz no SIM duplicado.
      return {
        criada: false,
        motivo: "ja_em_andamento",
        mensagem: "este pedido já está sendo criado. Não chame esta ferramenta de novo.",
      };
    }
    const emEnvio = await transicionar(
      db,
      pedido.id,
      "CONFIRMADO",
      "ENVIANDO",
      enviando.revision,
      ctx.organizationId,
    );
    if (!emEnvio) {
      return {
        criada: false,
        motivo: "ja_em_andamento",
        mensagem: "este pedido já está sendo criado. Não chame esta ferramenta de novo.",
      };
    }

    // ── I-3: UMA chamada. O transporte já recusa reenviar `solicitar` ─────
    const p = pedido.payload as Record<string, string>;

    // ⚠️ `data_entrega` e `hora_entrega` SÃO OBRIGATÓRIOS, e a falta deles
    // impedia TODA criação. Medido em 01/11/2026, no primeiro `solicitar` real
    // desta instalação: `HTTP 200` com
    // {"msg":["data_entrega: campo nao informado!","hora_entrega: campo nao informado!"]}
    // e nenhuma entrega criada. A referência §3 já os marcava obrigatórios; o
    // que era \[NC\] (pergunta 10) é O QUE escrever para entrega imediata, e a
    // resposta está no cabeçalho de `momento-da-entrega.ts`: o instante de
    // agora, que serve às duas leituras do campo.
    //
    // O fuso é o da ORGANIZAÇÃO. A VPS roda em UTC e a transportadora é de
    // Fortaleza: mandar o relógio do servidor jogaria a entrega três horas à
    // frente, e perto da meia-noite no dia errado.
    const quando = momentoDaEntrega(
      new Date(),
      await fusoDaOrganizacao(db, ctx.organizationId),
    );

    const resposta = await chamar(db, {
      organizationId: ctx.organizationId,
      accountId: conta.accountId,
      operacao: "solicitar",
      requestId: pedido.id,
      dados: {
        origem: conta.label,
        destino: String(p.responsavel_entrega ?? ""),
        descricao: String(p.descricao ?? ""),
        observacao: String(p.observacao ?? ""),
        notas: pedido.refCode,
        responsavel_coleta: String(p.responsavel_coleta ?? ""),
        responsavel_entrega: String(p.responsavel_entrega ?? ""),
        endereco_coleta: enderecoParaApi(String(p.endereco_coleta ?? "")),
        endereco_entrega: enderecoParaApi(String(p.endereco_entrega ?? "")),
        veiculo: VEICULO_DO_PILOTO,
        data_entrega: quando.data_entrega,
        hora_entrega: quando.hora_entrega,
      },
    });

    const vereditoDaApi =
      resposta.desfecho === "ok"
        ? lerSolicitar(resposta.corpo)
        : ({ tipo: "nao_entendido", motivo: resposta.desfecho } as const);
    const destino = estadoAposSolicitar(vereditoDaApi);

    if (destino === "CRIADO" && vereditoDaApi.tipo === "ok") {
      const gravou = await gravarCodigoDaEntrega(
        db,
        pedido.id,
        ctx.organizationId,
        vereditoDaApi.dados.cod,
      );
      await transicionar(db, pedido.id, "ENVIANDO", "CRIADO", emEnvio.revision, ctx.organizationId);
      return {
        criada: true,
        pedido: pedido.seq,
        codigo: vereditoDaApi.dados.cod,
        codigo_gravado: gravou,
        mensagem: "entrega solicitada. Dê o código ao cliente e diga como acompanhar.",
      };
    }

    // Tudo o que não é um `cod` com `msg: ["OK"]` vira INCERTO — nunca
    // `REJEITADO` (ADR-0006): não dá para distinguir "a API recusou" de "a API
    // aceitou e eu não entendi", e chamar de recusa o que pode ter criado é o
    // erro que I-3 existe para impedir.
    await transicionar(db, pedido.id, "ENVIANDO", "INCERTO", emEnvio.revision, ctx.organizationId);
    return {
      criada: false,
      motivo: "resposta_incerta",
      urgente: true,
      ref_code: pedido.refCode,
      mensagem:
        "não deu para confirmar se a entrega foi criada. NÃO tente de novo — tentar outra vez " +
        "pode gerar duas entregas e duas cobranças. Avise o cliente que a Central está " +
        "verificando e transfira como urgente, com o número do pedido.",
    };
  },
};
