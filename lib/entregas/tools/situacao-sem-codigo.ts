/**
 * O que é VERDADE sobre um pedido que ainda não tem código da transportadora.
 *
 * ─── Por que este arquivo existe (medição de 25/10/2026, tarefa B2) ─────────
 *
 * O `crm_entregas_consultar` respondia a MESMA frase para qualquer pedido sem
 * código — *"este pedido ainda não foi criado no sistema da transportadora"* —
 * e mandava o modelo dizer *"a Central confirma"*. Duas coisas estavam erradas,
 * e as duas são de código, não de prompt:
 *
 * **1. O estado era jogado fora.** `entregaDaConta` lê `state` e o `consultar`
 * não o repassava. Montando, com a Central, incerto, recusado e abandonado são
 * cinco verdades diferentes, e o modelo recebia as cinco como uma só. Medido
 * pela tela: perguntado pelo `SOC-0001`, que está **`ABANDONADO`**, o agente
 * respondeu *"a Central ainda está confirmando com a transportadora. Assim que
 * tiver novidade, te aviso."* — sobre um pedido que não foi adiante e que
 * ninguém está tocando.
 *
 * **2. A tool DITAVA uma promessa que o produto não cumpre.** O prompt do
 * agente proíbe por nome: *"NUNCA diga ... 'a Central vai confirmar' ou 'te
 * aviso quando sair'. NÃO EXISTE nenhum processo rodando por trás desta
 * conversa."* A tool dizia o contrário, e **a tool venceu** — é a mesma lição
 * que o vazamento de preço já cobrou em 23/10: proibir no prompt é mole, o que
 * segura é o servidor não mandar.
 *
 * Por isso aqui não há nenhuma frase pronta para o cliente: há o que é VERDADE
 * e o que NÃO pode ser prometido. Nenhum estado autoriza prometer aviso, porque
 * nenhum worker avisa ninguém — quem reabre a conversa é sempre o cliente ou a
 * Central, pela tela.
 */
import type { EstadoDeEntrega } from "../estados";

export interface SituacaoSemCodigo {
  /** O que é verdade sobre este pedido, para o modelo narrar — nunca uma promessa. */
  readonly situacao: string;
  /** O que fazer em seguida. Vazio quando não há passo. */
  readonly mensagem: string;
}

/**
 * O aviso que acompanha TODO estado sem código. Repetido de propósito: é a
 * frase que o modelo mais tende a inventar, e ela tem de estar no campo que
 * ele lê a cada turno, não só no prompt publicado uma vez.
 */
const SEM_PROMESSA =
  "NÃO prometa retorno, aviso, prazo nem previsão: ninguém avisa o cliente sozinho.";

const POR_ESTADO: Readonly<Record<EstadoDeEntrega, string>> = {
  // Montagem: o pedido existe só aqui dentro, e quem o destrava é o cliente.
  RASCUNHO: "este pedido ainda está sendo montado e falta dado para fechar",
  COTADO: "este pedido já foi cotado e ainda espera o SIM do cliente",
  AGUARDANDO_CONFIRMACAO: "este pedido está esperando o SIM do cliente para ser criado",

  // Em voo: a criação está acontecendo agora, nesta conversa.
  CONFIRMADO: "este pedido acabou de ser confirmado e está sendo criado agora",
  ENVIANDO: "este pedido está sendo criado na transportadora neste momento",

  // Na mão de gente. É a ÚNICA família em que a Central aparece — e mesmo aqui
  // sem promessa de aviso: a ficha está numa fila que alguém digita, e o
  // cliente só sabe do código se perguntar de novo.
  TRANSFERIDO: "a ficha deste pedido está com a Central, que o digita no painel da transportadora",
  INCERTO: "a Central está conferindo no painel se este pedido chegou a ser criado",

  // Fim de linha. O engano de 25/10 morava aqui: nada disto é "em andamento".
  ABANDONADO: "este pedido não foi adiante e está encerrado",
  REJEITADO: "a transportadora recusou este pedido",

  // Só alcançável por incoerência (CRIADO sem código). Não inventa etapa.
  CRIADO: "este pedido consta como criado, mas o código da transportadora não está registrado aqui",
};

const PROXIMO_PASSO: Partial<Record<EstadoDeEntrega, string>> = {
  RASCUNHO: "Retome a montagem perguntando o que falta.",
  COTADO: "Repita o resumo e peça o SIM.",
  AGUARDANDO_CONFIRMACAO: "Repita o resumo e peça o SIM.",
  ABANDONADO: "Se o cliente ainda quer a entrega, monte um pedido NOVO.",
  REJEITADO: "Se o cliente ainda quer a entrega, monte um pedido NOVO.",
  CRIADO: "Transfira para a Central conferir o código no painel.",
};

/** O que o modelo recebe sobre um pedido sem código da transportadora. */
export function situacaoSemCodigo(estado: EstadoDeEntrega): SituacaoSemCodigo {
  const passo = PROXIMO_PASSO[estado];
  return {
    situacao: POR_ESTADO[estado],
    mensagem: `Diga a situação como está em \`situacao\`${passo ? ` ${passo}` : ""} ${SEM_PROMESSA}`,
  };
}
