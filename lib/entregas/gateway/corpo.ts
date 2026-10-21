/**
 * O corpo que sai para o TEM ENTREGA (SPEC-03 §5).
 *
 * Módulo PURO: monta e serializa, não conhece rede, banco nem `fetch`.
 *
 * ─── Duas coisas medidas, não supostas (referência §7.1) ────────────────────
 *
 * 1. O servidor lê o CORPO CRU e faz `json_decode`. Medido em 20/10/2026:
 *    `application/json` e `application/x-www-form-urlencoded` devolvem resposta
 *    idêntica — o cabeçalho não é consultado. Mandamos o que a documentação
 *    declara, mas quem manda é o corpo.
 * 2. Corpo em CAMPO DE FORMULÁRIO é recusado (`JSON_ERROR_SYNTAX`). `json=…`,
 *    `data=…` e campos planos foram testados, os três falharam. É o erro que
 *    qualquer cliente HTTP comete sozinho ao "ajudar" serializando formulário,
 *    e é por isso que a serialização mora aqui e não no transporte.
 */
import { createHash } from "node:crypto";

/** As três do piloto. `cancelar` e `recibo_entregue` existem na API e NÃO entram (SPEC-00 §1). */
export const OPERACOES = ["consultar_valores", "solicitar", "consultar"] as const;
export type OperacaoDeEntrega = (typeof OPERACOES)[number];

/**
 * O par de chaves da conta. Só o transporte a vê, resolvida de
 * `delivery_accounts` — nunca entra em assinatura pública do módulo (P-02).
 */
export interface CredencialDaConta {
  readonly empresaId: string;
  readonly clienteId: string;
}

export type DadosDaOperacao = Readonly<Record<string, string>>;

/** O `Content-Type` que a documentação declara. Medido: o servidor ignora. Mandamos assim mesmo. */
export const CONTENT_TYPE = "application/x-www-form-urlencoded";

/**
 * `{"header":{empresaid,clienteid,requisicao},"dados":{…}}`, serializado.
 *
 * Devolve TEXTO, não objeto: é o texto que vai ao `fetch`, e é o que impede
 * alguém de passar o objeto a um serializador de formulário no meio do caminho.
 */
export function montarCorpo(
  operacao: OperacaoDeEntrega,
  dados: DadosDaOperacao,
  credencial: CredencialDaConta,
): string {
  return JSON.stringify({
    header: {
      empresaid: credencial.empresaId,
      clienteid: credencial.clienteId,
      requisicao: operacao,
    },
    dados,
  });
}

/**
 * O que vai para `delivery_api_calls.request_hash` — o corpo **sem o `header`**.
 *
 * O envelope de credencial fica de fora de propósito: um hash que incluísse as
 * chaves seria um oráculo sobre elas (duas chamadas com o mesmo `dados` dizem se
 * a credencial mudou). Sem o header, o hash responde só o que ele existe para
 * responder: se o pedido é o mesmo pedido.
 */
export function hashDoCorpo(operacao: OperacaoDeEntrega, dados: DadosDaOperacao): string {
  const chaves = Object.keys(dados).sort();
  const ordenado: Record<string, string> = {};
  for (const chave of chaves) ordenado[chave] = dados[chave]!;
  return createHash("sha256")
    .update(JSON.stringify({ requisicao: operacao, dados: ordenado }), "utf8")
    .digest("hex");
}

/** O caminho é um só: a operação vai no corpo, nunca na URL (referência §1). */
export function urlDaApi(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/api/v2/entregas/`;
}
