/**
 * Estados, transições e payload canônico do módulo de entregas (SPEC-02 §3 e §4).
 *
 * Módulo PURO, sem import de runtime do produto: a tabela de transições, a
 * canonicalização, o hash e o UPDATE atômico. Quem fala com o Postgres é o `db`
 * que o chamador entrega — um `pg.Pool` com privilégio de service role (a escrita
 * nestas tabelas é só dele) ou o adaptador dos invariantes.
 *
 * ─── Três regras que moram aqui ─────────────────────────────────────────────
 *
 * 1. Transição fora da tabela LANÇA erro tipado, antes de tocar o banco (I-2, I-3).
 *    `ENVIANDO` nunca volta a `CONFIRMADO`: é isso que impede o retry cego.
 * 2. Toda transição é `UPDATE … WHERE id AND organization_id AND state = de AND
 *    revision = esperada`, e só quem atualiza uma linha vence (I-2). Perder a
 *    corrida devolve `null`: é o desfecho esperado de um SIM duplicado, não erro.
 * 3. A organização entra no WHERE mesmo a SPEC não a listando na assinatura: o
 *    service role ignora a RLS, e o CLAUDE.md manda filtrar `organization_id`
 *    manualmente em todo caminho que o usa.
 *
 * Dados pessoais (SPEC-00 P-10): nada aqui registra o conteúdo do payload.
 */
import { createHash } from "node:crypto";

export const ESTADOS = [
  "RASCUNHO",
  "COTADO",
  "AGUARDANDO_CONFIRMACAO",
  "CONFIRMADO",
  "ENVIANDO",
  "CRIADO",
  "REJEITADO",
  "INCERTO",
  "ABANDONADO",
  "TRANSFERIDO",
] as const;

export type EstadoDeEntrega = (typeof ESTADOS)[number];

/** Sem saída. `INCERTO` não está aqui: ele só sai por ação humana, mas sai. */
export const ESTADOS_TERMINAIS = [
  "CRIADO",
  "REJEITADO",
  "ABANDONADO",
  "TRANSFERIDO",
] as const satisfies readonly EstadoDeEntrega[];

/** Os estados em que há UMA entrega em montagem por conversa (índice parcial do banco). */
export const ESTADOS_EM_MONTAGEM = [
  "RASCUNHO",
  "COTADO",
  "AGUARDANDO_CONFIRMACAO",
] as const satisfies readonly EstadoDeEntrega[];

/**
 * SPEC-02 §3, por estado de origem. 17 pares. A entrada `(novo) → RASCUNHO` não
 * está aqui: criar é `criarRascunho`, que não parte de um estado.
 */
export const TRANSICOES: Readonly<Record<EstadoDeEntrega, readonly EstadoDeEntrega[]>> = {
  RASCUNHO: ["COTADO", "ABANDONADO", "TRANSFERIDO"],
  COTADO: ["RASCUNHO", "AGUARDANDO_CONFIRMACAO", "ABANDONADO", "TRANSFERIDO"],
  AGUARDANDO_CONFIRMACAO: ["COTADO", "CONFIRMADO", "ABANDONADO", "TRANSFERIDO"],
  CONFIRMADO: ["ENVIANDO"],
  ENVIANDO: ["CRIADO", "REJEITADO", "INCERTO"],
  INCERTO: ["CRIADO", "ABANDONADO"],
  CRIADO: [],
  REJEITADO: [],
  ABANDONADO: [],
  TRANSFERIDO: [],
};

export function transicaoPermitida(de: EstadoDeEntrega, para: EstadoDeEntrega): boolean {
  return TRANSICOES[de]?.includes(para) ?? false;
}

export class TransicaoInvalidaError extends Error {
  readonly code = "transicao_invalida";
  constructor(
    readonly de: string,
    readonly para: string,
  ) {
    super(`transição fora da tabela: ${de} → ${para}`);
    this.name = "TransicaoInvalidaError";
  }
}

/** O mínimo que o módulo pede do banco — satisfeito por `pg.Pool` e `pg.PoolClient`. */
export interface ConsultaDeEntregas {
  query(
    texto: string,
    valores?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>>; rowCount?: number | null }>;
}

export interface LinhaTransicionada {
  id: string;
  state: EstadoDeEntrega;
  revision: number;
}

/**
 * O UPDATE de toda transição. `state` e `revision` na MESMA cláusula WHERE do
 * `set` é o que torna a transição atômica: dois chamadores simultâneos esperam
 * o lock da linha, e o segundo reavalia o WHERE já com o estado e a revisão do
 * primeiro — não casa mais, e volta zero linhas.
 */
const SQL_TRANSICAO = `update public.delivery_requests
   set state = $1, revision = revision + 1
 where id = $2 and organization_id = $3 and state = $4 and revision = $5
returning id, state, revision`;

/**
 * Move a solicitação de `de` para `para`, se — e só se — ela ainda estiver em
 * `de` na revisão `revisaoEsperada`.
 *
 * - par fora da tabela → lança `TransicaoInvalidaError` (nada vai ao banco);
 * - estado ou revisão não bateram (perdeu a corrida, replay, SIM duplicado) → `null`;
 * - venceu → a linha, com a revisão já incrementada.
 */
export async function transicionar(
  db: ConsultaDeEntregas,
  id: string,
  de: EstadoDeEntrega,
  para: EstadoDeEntrega,
  revisaoEsperada: number,
  organizationId: string,
): Promise<LinhaTransicionada | null> {
  if (!transicaoPermitida(de, para)) throw new TransicaoInvalidaError(de, para);
  const { rows } = await db.query(SQL_TRANSICAO, [para, id, organizationId, de, revisaoEsperada]);
  const linha = rows[0];
  if (!linha) return null;
  return {
    id: String(linha.id),
    state: linha.state as EstadoDeEntrega,
    revision: Number(linha.revision),
  };
}

/**
 * O mínimo de um cliente PostgREST: chamar uma função do banco.
 *
 * As tools do agente recebem só o cliente PostgREST — não há pool de Postgres
 * no contexto delas (SPEC-04). Este é o contrato que elas satisfazem.
 */
export interface ChamadaDeRpc {
  rpc(
    nome: string,
    argumentos: Record<string, unknown>,
  ): Promise<{ data: unknown; error: { message?: string } | null }>;
}

/**
 * A MESMA transição de `transicionar`, pelo caminho que o agente tem.
 *
 * ─── Por que existem dois caminhos, e por que não é duplicação ──────────────
 *
 * `revision = revision + 1` é aritmética sobre a própria coluna, e o cliente
 * PostgREST não a expressa. Sem a RPC, o agente teria de ler a revisão, somar
 * em TypeScript e escrever de volta: duas idas ao banco com uma janela entre
 * elas — exatamente a corrida que I-2 proíbe, e que o SIM duplicado produz.
 *
 * A REGRA não é duplicada: `transicaoPermitida` é conferida aqui também, e a
 * `fn_entregas_transicionar` do banco **não** conhece a tabela de transições.
 * O que a RPC guarda é só a atomicidade; o que é válido continua morando neste
 * arquivo, em um lugar só.
 *
 * Mesmos desfechos do caminho SQL: par inválido lança, perder a corrida devolve
 * `null`, vencer devolve a linha com a revisão já incrementada.
 */
export async function transicionarPorRpc(
  cliente: ChamadaDeRpc,
  id: string,
  de: EstadoDeEntrega,
  para: EstadoDeEntrega,
  revisaoEsperada: number,
  organizationId: string,
): Promise<LinhaTransicionada | null> {
  if (!transicaoPermitida(de, para)) throw new TransicaoInvalidaError(de, para);

  const { data, error } = await cliente.rpc("fn_entregas_transicionar", {
    p_id: id,
    p_organization_id: organizationId,
    p_de: de,
    p_para: para,
    p_revisao: revisaoEsperada,
  });
  if (error) throw new Error(`entregas_transicao_falhou: ${error.message ?? "sem mensagem"}`);

  // A RPC devolve LISTA (`returns table`): zero linha é quem perdeu a corrida,
  // e é desfecho esperado — segundo SIM, replay, concorrência.
  const linha = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  if (!linha) return null;

  return {
    id: String(linha.id),
    state: linha.state as EstadoDeEntrega,
    revision: Number(linha.revision),
  };
}

/* ── payload canônico e hash (SPEC-02 §4) ─────────────────────────────────── */

/** Em ordem alfabética: é a ordem das chaves do JSON canônico. */
export const CAMPOS_DO_PAYLOAD = [
  "descricao",
  "endereco_coleta",
  "endereco_entrega",
  "observacao",
  "responsavel_coleta",
  "responsavel_entrega",
  "veiculo",
] as const;

export type CampoDoPayload = (typeof CAMPOS_DO_PAYLOAD)[number];
export type PayloadDeEntrega = Partial<Record<CampoDoPayload, string | null>>;
export type PayloadCanonico = Record<CampoDoPayload, string>;

function normalizarTexto(campo: string, valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  // Recusar é melhor que "" em silêncio: um número no lugar de um endereço viraria
  // o mesmo hash de um endereço vazio e a duplicata semântica deixaria de enxergar.
  if (typeof valor !== "string") throw new TypeError(`payload.${campo} precisa ser texto`);
  return valor.trim().replace(/\s+/g, " ");
}

/**
 * Chaves em ordem alfabética, campo vazio é string vazia (nunca `null`), espaços
 * das pontas removidos e internos colapsados. Mantém o texto ORIGINAL (caixa e
 * acento): é o que vai à API. Só o hash dobra caixa e acento. Campo que não é do
 * payload (seq, ref_code, horários, quote, ids) fica de fora.
 */
export function canonicalizarPayload(payload: PayloadDeEntrega): PayloadCanonico {
  const bruto = payload as Record<string, unknown>;
  const saida = {} as PayloadCanonico;
  for (const campo of CAMPOS_DO_PAYLOAD) saida[campo] = normalizarTexto(campo, bruto[campo]);
  return saida;
}

/** Minúsculas e sem acento — só para o hash. */
function dobrar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** sha256 em hexadecimal do JSON canônico, com o texto dobrado. */
export function payloadHash(payload: PayloadDeEntrega): string {
  const canonico = canonicalizarPayload(payload);
  const dobrado = {} as PayloadCanonico;
  for (const campo of CAMPOS_DO_PAYLOAD) dobrado[campo] = dobrar(canonico[campo]);
  return createHash("sha256").update(JSON.stringify(dobrado), "utf8").digest("hex");
}
