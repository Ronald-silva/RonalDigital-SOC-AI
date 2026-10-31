/**
 * Capacidades de ENTREGAS — módulo opcional de transportadora (ADR-0005).
 *
 * As tabelas só existem depois que o administrador instala `entregas` em
 * `/admin/modulos`. Tool chamada sem o módulo instalado LANÇA, apontando a
 * causa — nunca devolve vazio em silêncio, que o modelo leria como "não há
 * entregas para este cliente".
 *
 * ─── A regra que organiza este arquivo (SPEC-04 §2) ─────────────────────────
 *
 * **O modelo propõe, o código decide.** Nenhuma tool aqui aceita
 * `organization_id`, `account_id`, `contact_id`, credencial, URL, preço ou
 * estado. A conta sai do CONTATO DO TURNO, que o `McpContext` carrega como
 * contexto de confiança e o modelo não alcança \[Aud\].
 *
 * Uma tool que aceitasse `contact_id` deixaria o modelo pedir entrega pela
 * conta de outro cliente da transportadora — e cobrar outra empresa — bastando
 * escrever outro id. É o invariante I-4, em forma de assinatura de função.
 *
 * Este arquivo traz as três que NÃO criam entrega. `pedir_confirmacao` e
 * `confirmar` ficam separadas de propósito: elas levam à cobrança.
 */
import { z } from "zod";

import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { resolverContaDoContato } from "@/lib/entregas/autorizacao";
import { chamar } from "@/lib/entregas/gateway/transporte";
import {
  andamentoNarravel,
  itemDoVeiculo,
  lerConsultar,
  lerConsultarValores,
} from "@/lib/entregas/gateway/respostas";
import { canonicalizarPayload, payloadHash, transicionar } from "@/lib/entregas/estados";
import type { EstadoDeEntrega } from "@/lib/entregas/estados";
import { lerLimites, tetoEmCentavos } from "@/lib/entregas/limites";
import { valorParaOCliente } from "@/lib/entregas/tools/dinheiro";
import { situacaoSemCodigo } from "@/lib/entregas/tools/situacao-sem-codigo";
import { criarRascunho } from "@/lib/entregas/rascunho";
import {
  conversaAbertaDoContato,
  handoffPendenteDaConversa,
  entregaDaConta,
  entregasDaConta,
  gravarCotacao,
  nomeDoContato,
  regravarPayload,
  solicitacaoEmMontagem,
} from "@/lib/entregas/tools/dados";
import {
  VEICULO_DO_PILOTO,
  camposTrocados,
  enderecoParaApi,
  mesclarPedido,
  montar,
  type PedidoDoCliente,
} from "@/lib/entregas/tools/montagem";

import type { McpContext, McpToolDefinition } from "../types";

const MODULO_NAO_INSTALADO =
  "módulo de entregas não está instalado nesta instalação (peça ao administrador para instalar " +
  "em Configurações da instalação › Módulos) — esta capacidade não deveria estar ligada em " +
  "nenhum agente enquanto isso";

function ehTabelaInexistente(erro: unknown): boolean {
  return (erro as { code?: string } | null)?.code === "42P01";
}

/** Toda falha de banco passa por aqui: tabela ausente vira causa, não "erro genérico". */
async function comModulo<T>(rotulo: string, acao: () => Promise<T>): Promise<T> {
  try {
    return await acao();
  } catch (erro) {
    if (ehTabelaInexistente(erro)) throw new Error(`${rotulo}: ${MODULO_NAO_INSTALADO}`);
    throw erro;
  }
}

/** O limite de "minhas entregas" (SPEC-01 §7) \[Hip: até 5\]. */
const LIMITE_DA_LISTA = 5;

/**
 * O que toda tool do módulo faz antes de qualquer coisa: achar de quem é a
 * conversa e por qual conta ela pode pedir.
 *
 * Sem contato do turno — rota HTTP, MCP externo, agente sem conversa — a
 * resposta é a mesma de número não cadastrado. Deliberado: fora de uma conversa
 * não há cliente identificado, e identificar "pelo argumento" é o que I-4 proíbe.
 */
async function contexto(ctx: McpContext, rotulo: string) {
  if (!ctx.contatoDoTurno) {
    return { ok: false as const, motivo: "sem_contato_do_turno" };
  }
  const db = getRequestPool();
  const conta = await comModulo(rotulo, () =>
    resolverContaDoContato(db, ctx.organizationId, ctx.contatoDoTurno!),
  );
  if (!conta) {
    // Antes de mandar transferir, pergunta se JÁ transferiu. Sem isso, cada
    // mensagem de um contato não cadastrado vira um handoff novo — medido.
    const conversa = await conversaAbertaDoContato(db, ctx.organizationId, ctx.contatoDoTurno);
    const jaAvisado =
      conversa === null
        ? false
        : await comModulo(rotulo, () =>
            handoffPendenteDaConversa(db, ctx.organizationId, conversa),
          );
    return { ok: false as const, motivo: "nao_autorizado", jaAvisado };
  }
  return { ok: true as const, db, conta, contactId: ctx.contatoDoTurno };
}

/** A recusa que o modelo lê. Mesma forma nos dois motivos, de propósito. */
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
        "vai verificar o cadastro e transfira — não monte pedido nem prometa prazo.",
  } as const;
}

/* ── rascunhar ─────────────────────────────────────────────────────────────── */

/**
 * ⚠️ **TUDO é opcional, inclusive o endereço de entrega** — e isso é o contrato,
 * não descuido.
 *
 * A SPEC-01 F3 desenha construção PROGRESSIVA: a agente extrai o que o cliente
 * já disse, grava, e pergunta só o que falta. Medido em 23/10/2026, pela prova
 * de tela: com `endereco_entrega` e `responsavel_entrega` obrigatórios, um
 * pedido vago ("coleta na minha casa, entrega para um cliente") deixava a tool
 * INALCANÇÁVEL — nada era gravado, e o pedido existia só na conversa.
 *
 * Isso é a fragilidade que a Regra Zero do prompt existe para combater: estado
 * em conversa é estado que o modelo inventa. O rascunho tem de nascer no banco
 * na primeira mensagem, mesmo vazio, para que `falta` tenha o que responder.
 */
const rascunharShape = {
  endereco_entrega: z
    .string()
    .optional()
    .describe("Endereço de ENTREGA como o cliente escreveu: rua, número e bairro. Vazio se ele ainda não disse."),
  responsavel_entrega: z
    .string()
    .optional()
    .describe("Nome de quem RECEBE a mercadoria. Vazio se ele ainda não disse."),
  endereco_coleta: z
    .string()
    .optional()
    .describe("Endereço de RETIRADA. Deixe vazio para usar o padrão da conta do cliente."),
  responsavel_coleta: z
    .string()
    .optional()
    .describe("Quem ENTREGA ao motoboy. Vazio usa o nome do contato, depois o padrão da conta."),
  observacao: z.string().optional().describe("Ex.: frágil, ligar ao chegar."),
  descricao: z.string().optional().describe("O que está sendo enviado, se o cliente disser."),
};

export const crmEntregasRascunhar: McpToolDefinition<typeof rascunharShape> = {
  name: "crm_entregas_rascunhar",
  description:
    "Monta ou atualiza o pedido de entrega desta conversa com o que o cliente já disse. CHAME " +
    "LOGO na primeira mensagem em que ele pedir uma entrega, mesmo que não tenha dito nenhum " +
    "endereço — todos os campos são opcionais. A resposta traz `falta`, e aí você faz UMA " +
    "pergunta fechada sobre o primeiro item. Chame de novo a cada resposta dele mandando SÓ o que " +
    "ele acabou de dizer: o que você NÃO mandar fica como está, e para trocar um campo basta " +
    "mandar o valor novo. Não invente endereço, responsável nem veículo — o veículo é sempre moto. " +
    "Com `pronto_para_cotar: true`, chame `crm_entregas_cotar`.",
  inputSchema: rascunharShape,
  category: "write",
  // `ai_operator`, não `agent`: a cerca de `capacidade-alcancavel-pelo-agente`
  // exige o piso para toda escrita que não tenha rota HTTP equivalente de
  // atendente — e `/api/v1/entregas/` não existe. O papel vive só no token
  // efêmero do agente e nunca em `user_organizations`, então nenhuma PESSOA o
  // ganha por isto; o que muda é o agente alcançar, deliberadamente.
  requiresRole: "ai_operator",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    const base = await contexto(ctx, "entregas_rascunhar_falhou");
    if (!base.ok) return naoAutorizado(base.jaAvisado === true);
    const { db, conta, contactId } = base;

    const conversationId = await conversaAbertaDoContato(db, ctx.organizationId, contactId);
    if (!conversationId) {
      return { permitido: false, motivo: "sem_conversa_aberta", mensagem: "não há conversa aberta com este contato." };
    }

    const { limites, erro } = lerLimites(conta.limits);
    if (erro) {
      return {
        permitido: false,
        motivo: "conta_mal_configurada",
        mensagem: `a conta do cliente está com configuração inválida (${erro}). Transfira para a Central.`,
      };
    }

    const nome = await nomeDoContato(db, ctx.organizationId, contactId);

    const emMontagem = await comModulo("entregas_rascunhar_falhou", () =>
      solicitacaoEmMontagem(db, ctx.organizationId, conversationId),
    );

    // ⚠️ O PEDIDO É O QUE JÁ ESTÁ GRAVADO, com o que o cliente acabou de dizer
    // por cima — e esta linha é a correção de um defeito medido (ver
    // `mesclarPedido`). Montar a partir da ENTRADA sozinha apagava todo campo
    // que a chamada não repetisse, e as 24 chamadas reais registradas mostram
    // que o modelo manda só o campo que acabou de aprender.
    const pedido = mesclarPedido(emMontagem?.payload, input as PedidoDoCliente);
    const { payload, faltando } = montar(pedido, limites, nome);

    // ⚠️ CAMPO JÁ PREENCHIDO QUE MUDA DE VALOR — e o caso que isto denuncia é
    // "o cliente pediu OUTRA entrega", medido em 31/10/2026.
    //
    // A conversa monta um pedido por vez (SPEC-02 §2) e esta tool não tem como
    // dizer "este é NOVO": a segunda entrega entra por cima da primeira, que
    // some sem aviso. A perda é anterior à mescla — mas antes dela o caso em
    // que a segunda repete a coleta ficava BARULHENTO (o campo não reenviado
    // zerava e `falta` reclamava), e depois virou silêncio: um pedido com a
    // coleta de um e a entrega do outro, `falta: []`, pronto para cotar.
    //
    // Isto NÃO resolve o problema de fundo, que é de desenho. Resolve o
    // silêncio, que é o que a mescla causou.
    const trocados = camposTrocados(emMontagem?.payload, input as PedidoDoCliente);
    const jaEstavaCompleto =
      emMontagem !== null &&
      montar(mesclarPedido(emMontagem.payload, {}), limites, nome).faltando.length === 0;
    // Uma correção troca UM campo e é legítima (a situação 1 da C1, provada
    // pela tela). Vários de uma vez, num pedido que já estava inteiro, é o
    // desenho de um pedido diferente.
    const pareceOutraEntrega = jaEstavaCompleto && trocados.length >= 2;
    const canonico = canonicalizarPayload(payload);
    const hash = payloadHash(payload);

    // ⚠️ NADA MUDOU: não regravar, e não reverter nada.
    //
    // `regravarPayload` limpa `quote`, `confirm_requested_at` e
    // `confirm_expires_at` — sempre, mesmo gravando um payload IDÊNTICO. Com o
    // modelo chamando `rascunhar` a cada resposta do cliente (medido: 6 de 6
    // chamadas numa conversa real), uma chamada que não traz novidade custava
    // uma cotação perdida, uma chamada a mais à transportadora e um resumo
    // repetido — sem nada ter mudado.
    //
    // ⚠️ Esta guarda só é segura porque AGUARDANDO_CONFIRMACAO deixou de ser
    // armadilha. Até `pedir_confirmacao` parar de recusar com `sem_cotacao`
    // (falso) e mandar cotar, esta reversão era a ÚNICA saída do laço medido em
    // 23/10 — e tirá-la o teria tornado permanente. A ordem importava.
    //
    // I-1 não é afrouxado: as cinco condições comparam o hash GRAVADO com o
    // RECALCULADO. Payload idêntico quer dizer que o resumo que o cliente leu
    // continua descrevendo este pedido, que é exatamente o que a condição 3
    // exige. O que muda é só não destruir uma autorização válida à toa.
    if (emMontagem && emMontagem.payloadHash === hash) {
      const janelaAberta =
        emMontagem.state === "AGUARDANDO_CONFIRMACAO" &&
        emMontagem.confirmExpiresAt !== null &&
        new Date(emMontagem.confirmExpiresAt).getTime() > Date.now();
      return {
        pedido: emMontagem.seq,
        ref_code: emMontagem.refCode,
        veiculo: VEICULO_DO_PILOTO,
        payload: canonico,
        falta: faltando,
        pronto_para_cotar: faltando.length === 0,
        cotacao_derrubada: false,
        nada_mudou: true,
        ...(janelaAberta
          ? {
              proximo_passo: "esperar_resposta_do_cliente",
              expira_em: emMontagem.confirmExpiresAt,
              mensagem:
                "nada mudou neste pedido, e o resumo já foi enviado ao cliente. NÃO reenvie o " +
                "resumo e NÃO cote de novo: espere a resposta dele e chame " +
                "`crm_entregas_confirmar` com a mensagem exatamente como ele escreveu.",
            }
          : {}),
      };
    }

    // Já havia um em montagem: o cliente corrigiu algo. Regravar derruba a
    // cotação e o token de confirmação (SPEC-02 §3) — um SIM antigo não vale
    // para um pedido que mudou (I-1).
    const linha = emMontagem
      ? await regravarPayload(db, emMontagem.id, ctx.organizationId, emMontagem.revision, canonico, hash)
      : await comModulo("entregas_rascunhar_falhou", () =>
          criarRascunho(db, {
            organizationId: ctx.organizationId,
            accountId: conta.accountId,
            conversationId,
            contactId,
            payload,
          }).then((r) => ({ ...r, payload: canonico, payloadHash: hash, quote: null, confirmExpiresAt: null, refCode: r.ref_code })),
        );

    if (!linha) {
      return { permitido: false, motivo: "mudou_enquanto_montava", mensagem: "o pedido mudou enquanto eu montava; refaça o resumo." };
    }

    // ⚠️ CORREÇÃO DEPOIS DO RESUMO VOLTA O ESTADO — SPEC-02 §3.
    //
    // `regravarPayload` limpa `quote` e o token, mas não mexe em `state`. Sem a
    // volta, o pedido ficava em `AGUARDANDO_CONFIRMACAO` COM TOKEN NULO —
    // estado incoerente, medido na prova de tela de 23/10: ele diz "esperando
    // confirmação" sem janela aberta.
    //
    // Falhava fechado (o `conferirConfirmacao` recusa por token vencido), mas
    // incoerência de máquina de estados não se tolera por falhar bem: o próximo
    // a ler aquela linha não tem como saber o que ela significa.
    //
    // A volta é em DOIS PASSOS, porque a tabela da SPEC-02 §3 não tem o atalho:
    // de `AGUARDANDO_CONFIRMACAO` só se sai para COTADO (correção ou token
    // vencido), e de `COTADO` para `RASCUNHO` (campo do payload mudou). Pular
    // direto lançaria `TransicaoInvalidaError` — a tabela é a lei, e inventar
    // um par que ela não tem seria criar uma segunda verdade sobre os estados.
    //
    // A revisão usada é a NOVA — `regravarPayload` já incrementou.
    if (emMontagem && emMontagem.state !== "RASCUNHO") {
      let atual: { state: EstadoDeEntrega; revision: number } = {
        state: emMontagem.state,
        revision: linha.revision,
      };
      for (const destino of ["COTADO", "RASCUNHO"] as const) {
        if (atual.state === destino) continue;
        const movida = await transicionar(
          db,
          linha.id,
          atual.state,
          destino,
          atual.revision,
          ctx.organizationId,
        );
        if (!movida) break;
        atual = { state: movida.state, revision: movida.revision };
      }
    }

    return {
      pedido: linha.seq,
      ref_code: linha.refCode,
      veiculo: VEICULO_DO_PILOTO,
      payload: canonico,
      falta: faltando,
      pronto_para_cotar: faltando.length === 0,
      cotacao_derrubada: Boolean(emMontagem?.quote),
      ...(trocados.length > 0 ? { campos_trocados: trocados } : {}),
      // A instrução viaja JUNTO com o dado. Nesta branch o prompt sozinho já
      // perdeu três vezes: o preço vazado, a promessa de aviso, e o reenvio de
      // campos que o modelo nunca fez.
      ...(pareceOutraEntrega
        ? {
            mensagem:
              "ATENÇÃO: este pedido já estava completo e você acabou de trocar " +
              `${trocados.length} campos de uma vez. Se o cliente pediu OUTRA entrega, saiba que ` +
              "esta conversa monta UM PEDIDO POR VEZ e o anterior foi sobrescrito. Confirme com " +
              "ele qual entrega vale agora, termine essa até o fim, e só então comece a próxima.",
          }
        : {}),
    };
  },
};

/* ── cotar ─────────────────────────────────────────────────────────────────── */

const cotarShape = {};

export const crmEntregasCotar: McpToolDefinition<typeof cotarShape> = {
  name: "crm_entregas_cotar",
  description:
    "Pergunta o valor oficial da entrega desta conversa ao sistema da transportadora. Não " +
    "recebe endereço: usa o que já está no pedido montado. NUNCA diga um valor que não tenha " +
    "vindo daqui, e nunca estime. Se a resposta disser que o endereço não foi localizado, peça " +
    "o endereço completo de novo em vez de cotar outra coisa.",
  inputSchema: cotarShape,
  category: "write",
  // Mesmo piso de `rascunhar`, e pela mesma cerca.
  requiresRole: "ai_operator",
  requiresScope: "mcp:write",
  handler: async (_input, ctx) => {
    const base = await contexto(ctx, "entregas_cotar_falhou");
    if (!base.ok) return naoAutorizado(base.jaAvisado === true);
    const { db, conta, contactId } = base;

    const conversationId = await conversaAbertaDoContato(db, ctx.organizationId, contactId);
    const emMontagem = conversationId
      ? await comModulo("entregas_cotar_falhou", () =>
          solicitacaoEmMontagem(db, ctx.organizationId, conversationId),
        )
      : null;
    if (!emMontagem) {
      return { permitido: false, motivo: "sem_pedido", mensagem: "não há pedido montado nesta conversa — use `crm_entregas_rascunhar` antes." };
    }

    // ⚠️ COM A JANELA DE CONFIRMAÇÃO ABERTA, a cotação fica CONGELADA.
    //
    // O resumo que o cliente leu afirma um valor, e é esse que o SIM autoriza.
    // Recotar por baixo dele troca a cotação sem o cliente saber — e I-1
    // (condição 4, `resumoContemCodigoEValor`) passa a recusar com
    // `resumo_nao_saiu`, que manda "envie o resumo antes", enquanto
    // `pedir_confirmacao` responde "não reenvie, espere o cliente". Dois
    // conselhos opostos: o laço de 23/10 com outra roupa.
    //
    // Enquanto a janela vale, o pedido não pode mudar — toda correção passa por
    // `rascunhar`, que derruba cotação e token e volta o estado. Então não há
    // o que recotar, e recusar aqui não tranca nada: vencida a janela, volta a
    // ser cotável.
    const janelaAberta =
      emMontagem.state === "AGUARDANDO_CONFIRMACAO" &&
      emMontagem.confirmExpiresAt !== null &&
      new Date(emMontagem.confirmExpiresAt).getTime() > Date.now();
    if (janelaAberta) {
      return {
        permitido: false,
        motivo: "resumo_ja_enviado",
        expira_em: emMontagem.confirmExpiresAt,
        mensagem:
          "o resumo deste pedido já foi enviado com um valor, e ele vale até o cliente " +
          "responder. NÃO cote de novo: espere a resposta dele e chame `crm_entregas_confirmar` " +
          "com a mensagem exatamente como ele escreveu.",
      };
    }

    const { limites } = lerLimites(conta.limits);
    const coleta = String(emMontagem.payload.endereco_coleta ?? "");
    const entrega = String(emMontagem.payload.endereco_entrega ?? "");
    const { faltando } = montar(
      { endereco_coleta: coleta, endereco_entrega: entrega, responsavel_coleta: String(emMontagem.payload.responsavel_coleta ?? ""), responsavel_entrega: String(emMontagem.payload.responsavel_entrega ?? "") },
      limites,
    );
    if (faltando.length > 0) {
      return { permitido: false, motivo: "pedido_incompleto", falta: faltando, mensagem: "ainda falta dado para cotar — pergunte um por vez." };
    }

    const resposta = await chamar(db, {
      organizationId: ctx.organizationId,
      accountId: conta.accountId,
      operacao: "consultar_valores",
      dados: {
        endereco_coleta: enderecoParaApi(coleta),
        endereco_entrega: enderecoParaApi(entrega),
      },
      requestId: emMontagem.id,
    });

    if (resposta.desfecho !== "ok") {
      return { permitido: false, motivo: "cotacao_indisponivel", mensagem: "não consegui consultar o valor agora. Avise o cliente e transfira para a Central." };
    }

    const veredito = lerConsultarValores(resposta.corpo);
    if (veredito.tipo !== "ok") {
      // `km` zero chega aqui: a API responde OK para endereço que não existe
      // (referência §7.4), e o Gateway recusa. Vira pergunta, nunca preço.
      const enderecoNaoLocalizado = veredito.tipo === "nao_entendido" && veredito.motivo.includes("km zero");
      return {
        permitido: false,
        motivo: enderecoNaoLocalizado ? "endereco_nao_localizado" : "cotacao_indisponivel",
        mensagem: enderecoNaoLocalizado
          ? "o sistema não localizou esse endereço. Peça rua, número e bairro de novo — não cote sem isso."
          : "não consegui consultar o valor agora. Avise o cliente e transfira para a Central.",
      };
    }

    const item = itemDoVeiculo(veredito.dados, VEICULO_DO_PILOTO);
    if (!item) {
      return { permitido: false, motivo: "veiculo_sem_preco", mensagem: "a cotação não trouxe preço de moto. Transfira para a Central." };
    }

    const cotadoEm = new Date().toISOString();
    await gravarCotacao(db, emMontagem.id, ctx.organizationId, {
      valor_centavos: item.valorCentavos,
      km: veredito.dados.km,
      veiculo: VEICULO_DO_PILOTO,
      cotado_em: cotadoEm,
    });

    // ⚠️ A transição é parte do `cotar`, e a falta dela travava a cadeia INTEIRA.
    //
    // Medido em 23/10/2026, pela prova de tela: a cotação era gravada e o estado
    // ficava em `RASCUNHO`. Como `pedir_confirmacao` exige `COTADO`, ele recusava
    // SEMPRE — a conversa nunca chegava ao resumo nem ao SIM, e a agente ficava
    // repetindo que ia "passar para a Central".
    //
    // Recotar sobre um `COTADO` é legítimo (o cliente insiste, o token venceu):
    // o par já está em COTADO e não há transição a fazer. Perder a corrida
    // devolve `null`, e isso NÃO é erro — a cotação já foi gravada acima.
    if (emMontagem.state === "RASCUNHO") {
      await transicionar(
        db,
        emMontagem.id,
        "RASCUNHO",
        "COTADO",
        emMontagem.revision,
        ctx.organizationId,
      );
    }

    const teto = tetoEmCentavos(limites);
    const acimaDoTeto = teto !== null && item.valorCentavos > teto;

    // ⚠️ O VALOR SÓ SAI DAQUI SE A CONTA O DIVULGA — e sai FORMATADO.
    //
    // Medido em 23/10/2026: com `valor_centavos: 100` na resposta e proibição
    // explícita no prompt, a agente disse "Valor: R$ 10,00" ao cliente. Duas
    // falhas numa frase: vazou o que não podia, e errou a unidade por DEZ.
    //
    // Instrução de prompt é mole. O que não pode ser dito não é enviado, e o
    // que é enviado vai em texto pronto — nunca centavos crus, que o modelo
    // divide errado.
    const valor = valorParaOCliente(item.valorCentavos, limites);

    return {
      pedido: emMontagem.seq,
      ...(valor.texto === null ? {} : { valor: valor.texto }),
      valor_divulgavel_ao_cliente: valor.divulgavel,
      km: veredito.dados.km,
      cotado_em: cotadoEm,
      acima_do_teto: acimaDoTeto,
      // Acima do teto NÃO se pede confirmação: informa e transfere (SPEC-01 M10).
      proximo_passo: acimaDoTeto ? "transferir_para_aprovacao" : "pedir_confirmacao",
    };
  },
};

/* ── consultar ─────────────────────────────────────────────────────────────── */

const consultarShape = {
  pedido: z
    .string()
    .optional()
    .describe(
      "O número do pedido (ex.: 7), o código SOC-0007 ou o código da transportadora. Vazio " +
        "lista as mais recentes da conta.",
    ),
};

export const crmEntregasConsultar: McpToolDefinition<typeof consultarShape> = {
  name: "crm_entregas_consultar",
  description:
    "Mostra as entregas da conta deste cliente e consulta o andamento no sistema da " +
    "transportadora. Use quando ele perguntar 'status do 7', 'minhas entregas', 'cadê minha " +
    "entrega' ou citar um código. Diga o andamento EXATAMENTE como vier em `andamento`, com a " +
    "hora da consulta. Quando `andamento` vier vazio, diga o que vier em `situacao` e nada " +
    "além disso. NUNCA prometa prazo, posição do motoboy, previsão de chegada NEM AVISO " +
    "FUTURO: a API não devolve as três primeiras, e não existe ninguém para dar a quarta — " +
    "quem volta a esta conversa é o cliente ou a Central, nunca um processo automático.",
  inputSchema: consultarShape,
  category: "read",
  requiresRole: "agent",
  requiresScope: "mcp:read",
  handler: async (input, ctx) => {
    const base = await contexto(ctx, "entregas_consultar_falhou");
    if (!base.ok) return naoAutorizado(base.jaAvisado === true);
    const { db, conta } = base;

    return comModulo("entregas_consultar_falhou", async () => {
      if (!input.pedido || input.pedido.trim() === "") {
        const lista = await entregasDaConta(db, ctx.organizationId, conta.accountId, LIMITE_DA_LISTA);
        return {
          entregas: lista.map((e) => ({ pedido: e.seq, ref_code: e.refCode, codigo: e.cod, criada_em: e.criadaEm })),
          // ⚠️ Esta linha dizia "o andamento de cada uma é confirmado pela
          // Central" — falso para toda entrega COM código, que é justamente a
          // que a API sabe responder. Quem lista não consultou nada ainda: o
          // andamento sai de uma segunda chamada, por pedido.
          observacao:
            "esta lista NÃO traz andamento. Para saber o de uma, chame esta ferramenta de novo " +
            "com o número do pedido. Não prometa aviso nem prazo.",
        };
      }

      const achada = await entregaDaConta(db, ctx.organizationId, conta.accountId, input.pedido);
      // Código de outra conta e código inexistente respondem IGUAL (I-4): um
      // código não vira oráculo de existência para quem não é dono dele.
      if (!achada) {
        return {
          encontrada: false,
          mensagem: "não achei esse pedido na conta deste cliente. Confirme o número com ele.",
        };
      }

      const base = {
        encontrada: true,
        pedido: achada.seq,
        ref_code: achada.refCode,
        codigo: achada.cod,
        criada_em: achada.criadaEm,
      };

      // Sem código do TEM ENTREGA não há o que perguntar à API — mas HÁ o que
      // dizer ao cliente, e isso depende do ESTADO (ver `situacao-sem-codigo`).
      // Esta linha devolvia uma frase só para os dez estados, e um pedido
      // ABANDONADO chegou ao cliente como "a Central está confirmando".
      if (!achada.cod) {
        return { ...base, andamento: null, ...situacaoSemCodigo(achada.state) };
      }

      const resposta = await chamar(db, {
        organizationId: ctx.organizationId,
        accountId: conta.accountId,
        operacao: "consultar",
        dados: { entrega: achada.cod },
      });
      // ⚠️ As duas frases abaixo mandavam "diga que a Central confirma", e
      // ninguém confirmava: a consulta falhou aqui dentro e nenhuma pessoa foi
      // avisada. O cliente desligava esperando um retorno que não existia.
      // Falha de leitura se diz como falha de leitura, e ela se refaz na hora.
      const NAO_CONSEGUI =
        "não consegui falar com o sistema da transportadora agora. Diga isso ao cliente e " +
        "ofereça consultar de novo em seguida — NÃO prometa retorno, aviso nem prazo.";
      if (resposta.desfecho !== "ok") {
        return { ...base, andamento: null, mensagem: NAO_CONSEGUI };
      }

      const veredito = lerConsultar(resposta.corpo, achada.cod);
      if (veredito.tipo !== "ok") {
        return { ...base, andamento: null, mensagem: NAO_CONSEGUI };
      }

      // `andamentoNarravel` devolve o que a API escreveu (`descstatus`), nunca
      // uma tradução nossa da letra. Sem ele, não há o que dizer (I-5).
      const andamento = andamentoNarravel(veredito.dados);
      return {
        ...base,
        andamento,
        consultado_em: new Date().toISOString(),
        entregue: veredito.dados.temRecibo,
        // O valor REAL cobrado fica no REGISTRO, não na resposta ao modelo
        // (ADR-0007 e a medição de 23/10: centavos crus viram preço errado dito
        // ao cliente). Quem precisa dele é a reconciliação, não a conversa.
        mensagem: andamento
          ? "diga o andamento com a hora da consulta. NÃO prometa prazo, posição do motoboy, " +
            "previsão de chegada nem aviso futuro — a API não devolve os três primeiros, e " +
            "ninguém avisa o cliente sozinho."
          : "a transportadora não informou o andamento desta entrega agora. Diga isso e ofereça " +
            "consultar de novo — não invente etapa e NÃO prometa retorno, aviso nem prazo.",
      };
    });
  },
};
