/**
 * Por que o assistente não escreve para este contato — em TRÊS motivos, não um.
 *
 * ─── O defeito que partiu este módulo em três ──────────────────────────────
 *
 * Até 24/10/2026 a leitura era uma linha só, dentro do `before-send.ts`:
 *
 *     select (is_blocked or force_human or is_personal) as stopped
 *
 * Um booleano, que virava sempre o código `contato_bloqueado`, que a Inbox
 * traduzia como *"O contato pediu para não receber mensagens (opt-out)"*.
 *
 * Para `is_blocked` a frase é verdadeira. Para as outras duas é **falsa**, e de
 * um jeito que custa cliente:
 *
 * - `force_human` quer dizer que o atendimento foi passado a uma PESSOA. É o
 *   oposto de descadastro — é alguém cuidando do cliente. Quem lê a Inbox
 *   conclui que o cliente saiu.
 * - `is_personal` quer dizer que o contato é pessoal e o assistente nunca
 *   escreve para ele. Decisão de cadastro, não pedido do contato.
 *
 * ─── O que este módulo NÃO faz ─────────────────────────────────────────────
 *
 * Não afrouxa guarda nenhuma. As três condições continuam barrando o envio,
 * exatamente como antes; o que elas ganharam foi NOME. Quem confundir as duas
 * coisas e "simplificar" uma condição fora daqui faz o assistente escrever para
 * quem não devia receber — que é pior que a frase errada. A cerca está em
 * `motivo-de-parada.test.ts`, último caso.
 */

/** As três razões pelas quais o turno para antes de enviar. */
export type MotivoDeParada = "contato_bloqueado" | "atendimento_humano" | "contato_pessoal";

/** A linha de `contacts` que decide. Campos ausentes contam como `false`. */
export interface BandeirasDoContato {
  readonly is_blocked?: boolean | null;
  readonly force_human?: boolean | null;
  readonly is_personal?: boolean | null;
}

export interface OpcoesDeParada {
  /**
   * O ramo do comando de encontro humano (spec 21, etapa 11): a pessoa JÁ está
   * no comando da conversa, então `force_human` deixa de ser motivo de parada.
   * Bloqueio e contato pessoal seguem valendo — é a ÚNICA diferença entre os
   * dois ramos, e ela estava escrita como duas consultas SQL quase iguais.
   */
  readonly comandoDeEncontro?: boolean;
}

/**
 * A ordem da precedência é deliberada: **do mais definitivo ao mais passageiro.**
 *
 * `contato_bloqueado` primeiro porque é irreversível e é decisão DO CLIENTE;
 * esconder isso atrás de "passou para um atendente" seria mostrar o fato menos
 * grave. `contato_pessoal` depois, porque é cadastro e não muda sozinho.
 * `atendimento_humano` por último: é o único temporário — some quando a pessoa
 * devolve a conversa ao assistente.
 */
export function motivoDeParada(
  contato: BandeirasDoContato | null | undefined,
  opcoes: OpcoesDeParada = {},
): MotivoDeParada | null {
  if (!contato) return null;
  if (contato.is_blocked === true) return "contato_bloqueado";
  if (contato.is_personal === true) return "contato_pessoal";
  if (contato.force_human === true && opcoes.comandoDeEncontro !== true) {
    return "atendimento_humano";
  }
  return null;
}
