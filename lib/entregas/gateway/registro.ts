/**
 * As duas linhas de `delivery_api_calls` por tentativa (SPEC-03 §6).
 *
 * ─── A ordem é o ponto, e é a mesma do `send_ledger` ────────────────────────
 *
 * `requested` é gravada **antes** do `fetch`, e commitada. Se o processo morrer
 * no meio da chamada, fica a marca de que a chamada PARTIU — e é essa marca que
 * permite dizer "não sei se criou" em vez de "não criou".
 *
 * A diferença entre as duas frases é uma entrega duplicada: quem assume que não
 * criou, pede de novo. É o invariante I-3 escrito como ordem de escrita.
 *
 * `(attempt_id, phase)` é único no banco, então uma segunda `requested` do mesmo
 * attempt é recusada pelo próprio Postgres — não por disciplina de quem chama.
 */
import type { ConsultaDeEntregas } from "../estados";
import type { OperacaoDeEntrega } from "./corpo";

export type DesfechoDaChamada = "ok" | "erro" | "timeout";

export interface ChamadaRegistrada {
  readonly attemptId: string;
  readonly organizationId: string;
  /** Nulo em cotação: ela acontece antes de existir solicitação. */
  readonly requestId: string | null;
  readonly operacao: OperacaoDeEntrega;
}

const SQL_REQUESTED = `insert into public.delivery_api_calls
    (organization_id, request_id, attempt_id, operation, phase, request_hash)
  values ($1, $2, $3, $4, 'requested', $5)`;

const SQL_FINISHED = `insert into public.delivery_api_calls
    (organization_id, request_id, attempt_id, operation, phase, outcome, http_status, duration_ms, response_redacted)
  values ($1, $2, $3, $4, 'finished', $5, $6, $7, $8)`;

/** Antes do `fetch`. Nunca depois, nunca junto. */
export async function registrarPartida(
  db: ConsultaDeEntregas,
  chamada: ChamadaRegistrada,
  requestHash: string,
): Promise<void> {
  await db.query(SQL_REQUESTED, [
    chamada.organizationId,
    chamada.requestId,
    chamada.attemptId,
    chamada.operacao,
    requestHash,
  ]);
}

/**
 * Depois do `fetch`, com o que voltou. `respostaRedigida` já passou por
 * `redigirResposta` — este módulo não redige nada, ele grava o que recebe, e
 * gravar credencial aqui seria gravar para sempre (a tabela é append-only).
 */
export async function registrarChegada(
  db: ConsultaDeEntregas,
  chamada: ChamadaRegistrada,
  desfecho: DesfechoDaChamada,
  httpStatus: number | null,
  duracaoMs: number,
  respostaRedigida: unknown,
): Promise<void> {
  await db.query(SQL_FINISHED, [
    chamada.organizationId,
    chamada.requestId,
    chamada.attemptId,
    chamada.operacao,
    desfecho,
    httpStatus,
    Math.max(0, Math.round(duracaoMs)),
    respostaRedigida === undefined ? null : JSON.stringify(respostaRedigida),
  ]);
}
