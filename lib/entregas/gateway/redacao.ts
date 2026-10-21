/**
 * Redação do que é gravado e registrado (SPEC-00 P-10, SPEC-03 §8).
 *
 * ─── Por que isto existe, e não é zelo preventivo ───────────────────────────
 *
 * Na sondagem de 20/10/2026 (referência §7.2), a API respondeu a um corpo
 * malformado DEVOLVENDO O CORPO INTEIRO dentro de `msg`:
 *
 *   {"msg":["Nao conseguimos processar os dados do Body. Mensagem: …
 *            - Body: empresaid=0fc0c…&clienteid=907d5…&requisicao=…"]}
 *
 * Numa chamada real esse corpo traz as duas chaves em texto claro. Como
 * `delivery_api_calls.response_redacted` grava resposta, **a resposta de erro
 * da API bastaria para a credencial ir parar no registro** — e basta um bug
 * nosso que gere JSON inválido para chegar lá.
 *
 * Por isso a redação vale para a RESPOSTA, não só para o que sai. A ordem
 * importa: a credencial sai PRIMEIRO, antes de qualquer tentativa de parse, para
 * que um corpo que não é JSON também seja limpo.
 */
import type { CredencialDaConta } from "./corpo";

/** O que substitui uma credencial encontrada. Não revela tamanho nem prefixo. */
const MARCA_DE_CREDENCIAL = "[CREDENCIAL_REDIGIDA]";

/** Campos de pessoa que a API ecoa no `consultar` (referência §4). */
export const CAMPOS_DE_PESSOA = [
  "responsavel_coleta",
  "responsavel_entrega",
  "endereco_coleta",
  "endereco_entrega",
] as const;

function escaparParaRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Tira as duas chaves de um texto qualquer.
 *
 * Cobre a forma crua e a percent-encoded. Para uma chave hexadecimal as duas
 * coincidem (hex não é escapado por `encodeURIComponent`), e é por isso que a
 * substituição crua já pegava o eco medido — mas uma chave futura com outro
 * alfabeto não teria essa sorte, e o custo de cobrir as duas é uma linha.
 */
export function redigirCredencial(texto: string, credencial: CredencialDaConta): string {
  let saida = texto;
  for (const chave of [credencial.empresaId, credencial.clienteId]) {
    if (!chave) continue;
    for (const forma of new Set([chave, encodeURIComponent(chave)])) {
      saida = saida.replace(new RegExp(escaparParaRegex(forma), "g"), MARCA_DE_CREDENCIAL);
    }
  }
  return saida;
}

/** `"João da Silva"` → `"[12 caracteres]"`. Guarda o tamanho, perde a pessoa. */
function marcarTamanho(valor: unknown): string {
  return `[${String(valor ?? "").length} caracteres]`;
}

function mascararPessoas(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(mascararPessoas);
  if (valor && typeof valor === "object") {
    const saida: Record<string, unknown> = {};
    for (const [chave, item] of Object.entries(valor as Record<string, unknown>)) {
      saida[chave] = (CAMPOS_DE_PESSOA as readonly string[]).includes(chave)
        ? marcarTamanho(item)
        : mascararPessoas(item);
    }
    return saida;
  }
  return valor;
}

export interface RespostaRedigida {
  /** O corpo já limpo: objeto quando era JSON, texto quando não era. */
  readonly corpo: unknown;
  /** `false` quando o corpo não era JSON — o caso em que a API ecoa o pedido. */
  readonly eraJson: boolean;
}

/**
 * O que vai para `delivery_api_calls.response_redacted`.
 *
 * Nunca recebe cabeçalhos: quem chama passa só o corpo. A credencial é tirada
 * ANTES do parse, então corpo ilegível também sai limpo.
 */
export function redigirResposta(
  corpoBruto: string,
  credencial: CredencialDaConta,
): RespostaRedigida {
  const limpo = redigirCredencial(corpoBruto, credencial);
  try {
    return { corpo: mascararPessoas(JSON.parse(limpo)), eraJson: true };
  } catch {
    // Texto, não JSON. Já sem credencial; cortado para não gravar página de erro inteira.
    return { corpo: limpo.slice(0, 2000), eraJson: false };
  }
}

/**
 * Para log e mensagem de erro. Biblioteca de HTTP costuma ecoar a URL inteira, e
 * a URL não leva credencial aqui (ela vai no corpo) — mas a mensagem pode ecoar
 * o corpo, então passa pelo mesmo filtro.
 */
export function redigirParaLog(mensagem: string, credencial: CredencialDaConta): string {
  return redigirCredencial(mensagem, credencial).slice(0, 500);
}
