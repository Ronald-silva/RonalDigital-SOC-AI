/**
 * O que falta num pedido, e como o padrão da conta o completa (SPEC-01 §3).
 *
 * Módulo PURO: sem banco, sem rede. É aqui que mora a diferença entre "a agente
 * pergunta" e "a agente já sabe" — e cada campo que o padrão da conta preenche é
 * uma pergunta a menos numa conversa cuja meta é 2 mensagens (SPEC-01 §1).
 */
import type { PayloadDeEntrega } from "../estados";
import type { LimitesDaConta } from "../limites";

/** Cidade e estado assumidos quando o texto não disser outro (SPEC-01 §3). */
export const CIDADE_PADRAO = "FORTALEZA";
export const ESTADO_PADRAO = "CEARA";

/** O piloto é moto, fixo em código — não é campo de tool (SPEC-04 §5.1). */
export const VEICULO_DO_PILOTO = "M";

export interface PedidoDoCliente {
  readonly endereco_entrega?: string;
  readonly responsavel_entrega?: string;
  readonly endereco_coleta?: string;
  readonly responsavel_coleta?: string;
  readonly observacao?: string;
  readonly descricao?: string;
}

/** Os campos que a agente precisa ter para cotar. */
export const OBRIGATORIOS = [
  "endereco_coleta",
  "endereco_entrega",
  "responsavel_coleta",
  "responsavel_entrega",
] as const;

export type CampoObrigatorio = (typeof OBRIGATORIOS)[number];

export interface Montagem {
  readonly payload: PayloadDeEntrega;
  /** Vazio quer dizer pronto para cotar. */
  readonly faltando: readonly CampoObrigatorio[];
}

function vazio(valor: unknown): boolean {
  return typeof valor !== "string" || valor.trim() === "";
}

/**
 * Um endereço serve para cotar quando tem rua, número e bairro.
 *
 * A API aceita qualquer texto e **não reclama** de endereço inexistente — ela
 * responde `OK` com `km: 0` (referência §7.4). Então conferir aqui não é
 * preciosismo: é a única checagem que acontece ANTES de gastar uma chamada, e
 * ela transforma "cotei zero" numa pergunta fechada ao cliente (M4).
 *
 * Deliberadamente frouxa: exige 3 partes separadas por vírgula, com um número
 * entre elas. Exigir mais recusaria endereço válido escrito de outro jeito, e o
 * custo disso é alto — a agente perguntaria de novo algo que o cliente já disse.
 */
export function enderecoServeParaCotar(texto: string): boolean {
  const partes = texto
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "");
  if (partes.length < 3) return false;
  return partes.some((p) => /\d/.test(p));
}

/**
 * Completa o pedido com o padrão da conta e diz o que ainda falta.
 *
 * `responsavel_coleta` tem uma cadeia própria: o que o cliente disse, depois o
 * nome de quem escreve, depois o padrão da conta. A SPEC-01 §3 diz que ele
 * **nunca** é perguntado — aparece no resumo para correção —, e é por isso que
 * o nome do contato entra: sem ele, um campo que não se pergunta ficaria
 * faltando para sempre e travaria a cotação.
 */
export function montar(
  pedido: PedidoDoCliente,
  limites: LimitesDaConta,
  nomeDoContato?: string | null,
): Montagem {
  const coleta = [pedido.endereco_coleta, limites.retirada_padrao].find((v) => !vazio(v));
  const respColeta = [
    pedido.responsavel_coleta,
    nomeDoContato,
    limites.responsavel_coleta_padrao,
  ].find((v) => !vazio(v));

  const payload: PayloadDeEntrega = {
    veiculo: VEICULO_DO_PILOTO,
    endereco_coleta: coleta?.trim() ?? "",
    endereco_entrega: pedido.endereco_entrega?.trim() ?? "",
    responsavel_coleta: respColeta?.trim() ?? "",
    responsavel_entrega: pedido.responsavel_entrega?.trim() ?? "",
    observacao: pedido.observacao?.trim() ?? "",
    descricao: pedido.descricao?.trim() ?? "",
  };

  const faltando = OBRIGATORIOS.filter((campo) => {
    const valor = payload[campo];
    if (vazio(valor)) return true;
    // Endereço presente mas incompleto conta como faltando: é o que produz a
    // pergunta fechada em vez de uma cotação de km zero.
    if (campo.startsWith("endereco_")) return !enderecoServeParaCotar(String(valor));
    return false;
  });

  return { payload, faltando };
}

/**
 * O endereço como a API quer: `RUA,NUMERO,BAIRRO,CIDADE,ESTADO` (referência §3).
 *
 * ─── Completa por POSIÇÃO, nunca por nome ───────────────────────────────────
 *
 * A primeira versão procurava o texto "FORTALEZA" e o acrescentava quando não o
 * achava. O teste pegou o defeito: `Rua X, 10, Centro, Caucaia` virava
 * `…,CAUCAIA,FORTALEZA,CEARA` — duas cidades, e o pedido iria para a errada.
 *
 * A SPEC-01 §3 diz "Fortaleza/CE **a menos que o texto diga outro**", e o
 * formato já define onde a cidade mora: a quarta parte. Então quem decide é a
 * CONTAGEM, e não uma lista de nomes de cidade que nunca estaria completa.
 */
export function enderecoParaApi(texto: string): string {
  const semAcento = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toUpperCase()
      .trim();

  const partes = texto
    .split(",")
    .map(semAcento)
    .filter((p) => p !== "");

  // 3 = rua, número, bairro → faltam cidade e estado.
  // 4 = + cidade (qualquer uma) → falta só o estado.
  // 5+ = completo; nada se acrescenta.
  if (partes.length === 3) partes.push(CIDADE_PADRAO, ESTADO_PADRAO);
  else if (partes.length === 4) partes.push(ESTADO_PADRAO);

  return partes.join(",");
}
