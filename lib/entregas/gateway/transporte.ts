/**
 * A única porta que fala com o TEM ENTREGA (SPEC-03 §3, §4 e §6).
 *
 * Nenhum outro arquivo do módulo chama `fetch`. Quem precisa da API chama
 * `chamar()`, e `chamar()` não aceita credencial, URL nem `clienteid` — a conta
 * é resolvida aqui dentro por `(organizationId, accountId)` (P-02).
 *
 * ─── A regra de reenvio, por operação ───────────────────────────────────────
 *
 * | operação            | reenvio                               |
 * | ------------------- | ------------------------------------- |
 * | `consultar_valores` | até 2 tentativas (leitura pura)       |
 * | `consultar`         | até 2 tentativas (leitura pura)       |
 * | `solicitar`         | **NUNCA. Uma tentativa, e só.**       |
 *
 * `solicitar` não é reenviado nem em timeout, e isto é o invariante I-3: a API
 * não tem chave de idempotência (medido — referência §1), então um reenvio é
 * uma aposta de que a primeira não chegou. Quando a aposta erra, o cliente
 * recebe duas entregas e duas cobranças. Timeout vira `INCERTO`, que custa uma
 * conferência humana — muito mais barato.
 */
import { randomUUID } from "node:crypto";

import type { ConsultaDeEntregas } from "../estados";
import { resolverConta } from "../credenciais";
import { CONTENT_TYPE, hashDoCorpo, montarCorpo, urlDaApi } from "./corpo";
import type { DadosDaOperacao, OperacaoDeEntrega } from "./corpo";
import { redigirParaLog, redigirResposta } from "./redacao";
import { registrarChegada, registrarPartida } from "./registro";
import type { DesfechoDaChamada } from "./registro";

/** \[Proj\] 15 s. A sondagem de 20/10/2026 mediu 0,21 s a 0,33 s — folga larga. */
export const TIMEOUT_MS = 15_000;

/** Quantas tentativas cada operação admite. `solicitar` = 1 é I-3. */
const TENTATIVAS: Readonly<Record<OperacaoDeEntrega, number>> = {
  consultar_valores: 2,
  consultar: 2,
  solicitar: 1,
};

const ESPERA_ENTRE_TENTATIVAS_MS = 1_000;

export interface PedidoAoGateway {
  readonly organizationId: string;
  readonly accountId: string;
  readonly operacao: OperacaoDeEntrega;
  readonly dados: DadosDaOperacao;
  /** Nulo em cotação: ela acontece antes de existir solicitação. */
  readonly requestId?: string | null;
}

/**
 * Ajustes de tempo. Existem para o teste conseguir exercitar timeout e espera
 * sem esperar 15 s de relógio — um teste que leva 15 s não é rodado.
 *
 * **Não é knob de produção:** quem chama em produção omite, e vale o \[Proj\] da
 * SPEC-03 §6. Mudar o tempo do produto é mudar a spec, por ADR, com a mediana
 * medida ao lado.
 */
export interface AjustesDeTempo {
  readonly timeoutMs?: number;
  readonly esperaEntreTentativasMs?: number;
}

export interface RespostaDoGateway {
  readonly desfecho: DesfechoDaChamada;
  /** O corpo CRU, para o veredito de `respostas.ts`. Vazio em timeout/erro de rede. */
  readonly corpo: string;
  readonly httpStatus: number | null;
  readonly duracaoMs: number;
  readonly tentativas: number;
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Uma tentativa: grava `requested`, chama, grava `finished`. Sempre as duas
 * linhas, inclusive quando a chamada estoura o tempo.
 */
async function umaTentativa(
  db: ConsultaDeEntregas,
  pedido: PedidoAoGateway,
  url: string,
  corpo: string,
  requestHash: string,
  credencial: { empresaId: string; clienteId: string },
  timeoutMs: number,
): Promise<RespostaDoGateway> {
  const chamada = {
    attemptId: randomUUID(),
    organizationId: pedido.organizationId,
    requestId: pedido.requestId ?? null,
    operacao: pedido.operacao,
  };

  // ANTES do fetch, e commitada. Ver o cabeçalho de registro.ts.
  await registrarPartida(db, chamada, requestHash);

  const comecou = Date.now();
  const abortar = new AbortController();
  const alarme = setTimeout(() => abortar.abort(), timeoutMs);

  let desfecho: DesfechoDaChamada = "erro";
  let texto = "";
  let httpStatus: number | null = null;

  try {
    const resposta = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": CONTENT_TYPE },
      body: corpo,
      signal: abortar.signal,
      redirect: "error",
    });
    httpStatus = resposta.status;
    texto = await resposta.text();
    // `ok` aqui quer dizer "a conversa HTTP terminou", NUNCA "a API concordou":
    // erro vem com HTTP 200 (medido, referência §7.1). Quem decide é respostas.ts.
    desfecho = "ok";
  } catch (erro) {
    const abortou = erro instanceof Error && erro.name === "AbortError";
    desfecho = abortou ? "timeout" : "erro";
    // A mensagem passa pelo mesmo filtro da resposta: biblioteca de HTTP ecoa
    // o que recebeu, e o que recebeu pode conter a credencial (referência §7.2).
    texto = abortou ? "" : redigirParaLog(erro instanceof Error ? erro.message : String(erro), credencial);
  } finally {
    clearTimeout(alarme);
  }

  const duracaoMs = Date.now() - comecou;
  const redigida = desfecho === "ok" ? redigirResposta(texto, credencial) : { corpo: texto };
  await registrarChegada(db, chamada, desfecho, httpStatus, duracaoMs, redigida.corpo);

  return { desfecho, corpo: desfecho === "ok" ? texto : "", httpStatus, duracaoMs, tentativas: 1 };
}

/**
 * Chama a API. A credencial é resolvida dentro; o chamador nunca a vê.
 *
 * Não interpreta a resposta: devolve o corpo cru para `respostas.ts` dar o
 * veredito. Separar as duas coisas é o que permite testar o veredito sem rede e
 * o transporte sem adivinhar significado.
 */
export async function chamar(
  db: ConsultaDeEntregas,
  pedido: PedidoAoGateway,
  ajustes: AjustesDeTempo = {},
): Promise<RespostaDoGateway> {
  const timeoutMs = ajustes.timeoutMs ?? TIMEOUT_MS;
  const esperaMs = ajustes.esperaEntreTentativasMs ?? ESPERA_ENTRE_TENTATIVAS_MS;
  const conta = await resolverConta(db, pedido.accountId, pedido.organizationId);
  const url = urlDaApi(conta.baseUrl);
  const corpo = montarCorpo(pedido.operacao, pedido.dados, conta.credencial);
  const requestHash = hashDoCorpo(pedido.operacao, pedido.dados);

  const limite = TENTATIVAS[pedido.operacao];
  let ultima: RespostaDoGateway | null = null;

  for (let n = 1; n <= limite; n += 1) {
    const atual = await umaTentativa(db, pedido, url, corpo, requestHash, conta.credencial, timeoutMs);
    ultima = { ...atual, tentativas: n };
    if (atual.desfecho === "ok") return ultima;
    if (n < limite) await dormir(esperaMs);
  }

  // Só chega aqui quem esgotou as tentativas sem conversa HTTP completa.
  return ultima!;
}
