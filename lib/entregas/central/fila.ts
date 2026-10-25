/**
 * A FILA DA CENTRAL — os pedidos que esperam alguém digitar no TEM ENTREGA (B1).
 *
 * SQL cru, pelo pool, como `lib/entregas/tools/dados.ts`. Mesma disciplina:
 *
 * **`organization_id` em TODO WHERE, e também em TODO JOIN.** O pool fala como
 * dono do banco e ignora a RLS. Juntar `delivery_accounts` e `contacts` só pelo
 * id abriria a porta que o `organization_id` do pedido fechou: um `account_id`
 * de outra organização traria o rótulo dela para a tela.
 *
 * Dados pessoais (P-10): a consulta DEVOLVE nome e endereço, porque é o que a
 * Central precisa ver — nada aqui registra, loga ou guarda isso.
 */
import type { ConsultaDeEntregas, EstadoDeEntrega, PayloadDeEntrega } from "../estados";
import { transicaoPermitida } from "../estados";

/**
 * De onde a Central pode fechar um pedido com o código do painel.
 *
 * ⚠️ **Derivado da tabela de transições, nunca escrito à mão.** O UPDATE de
 * `registrarCodigoDoPainel` muda `state` numa instrução só (é o que o torna
 * atômico), e por isso ele não passa por `transicionar()` — que é o único lugar
 * que conhece a SPEC-02 §3. Para que o código não vire uma segunda verdade
 * sobre os estados, a lista de origens é FILTRADA pela própria tabela: se um dia
 * `TRANSFERIDO → CRIADO` sair de lá, esta lista encolhe no mesmo commit e a
 * rota recusa sozinha, sem ninguém lembrar deste arquivo.
 */
export const ESTADOS_QUE_A_CENTRAL_FECHA = (
  ["INCERTO", "TRANSFERIDO"] as const satisfies readonly EstadoDeEntrega[]
).filter((de) => transicaoPermitida(de, "CRIADO"));

const ESTADOS_DA_FILA = ESTADOS_QUE_A_CENTRAL_FECHA;

export interface PedidoNaFila {
  readonly id: string;
  readonly seq: number;
  readonly refCode: string;
  readonly state: EstadoDeEntrega;
  readonly cliente: string;
  readonly contato: string | null;
  readonly conversationId: string | null;
  readonly payload: PayloadDeEntrega;
  readonly veiculo: string;
  readonly valorCotadoCentavos: number | null;
  readonly cotadoEm: string | null;
  readonly resumoEnviadoEm: string | null;
  readonly criadoEm: string;
}

/**
 * ⚠️ `INCERTO` PRIMEIRO, e isso não é gosto de ordenação.
 *
 * `INCERTO` quer dizer que o módulo chamou `solicitar` e NÃO sabe se a entrega
 * nasceu (I-3): a Central tem de procurar no painel antes de criar, ou cria a
 * segunda. A SPEC-05 §2 chama esse motivo de **urgente** por isso. Depois dele,
 * o mais antigo primeiro: a fila é de trabalho, e cliente esperando não muda de
 * lugar porque outro pedido chegou.
 */
const SQL_FILA = `select r.id::text as id, r.seq, r.ref_code, r.state, r.payload, r.quote,
       r.confirm_requested_at, r.created_at, r.conversation_id::text as conversation_id,
       a.label as cliente,
       coalesce(nullif(trim(c.display_name), ''), nullif(trim(c.name), '')) as contato
  from public.delivery_requests r
  join public.delivery_accounts a
    on a.id = r.account_id and a.organization_id = r.organization_id
  join public.contacts c
    on c.id = r.contact_id and c.organization_id = r.organization_id
 where r.organization_id = $1
   and r.state = any($2::text[])
 order by (r.state = 'INCERTO') desc, r.created_at asc
 limit $3`;

function centavos(quote: Record<string, unknown> | null): number | null {
  const bruto = quote?.valor_centavos;
  return typeof bruto === "number" && Number.isFinite(bruto) ? bruto : null;
}

function paraPedido(l: Record<string, unknown>): PedidoNaFila {
  const payload = (l.payload ?? {}) as Record<string, unknown>;
  const quote = (l.quote ?? null) as Record<string, unknown> | null;
  return {
    id: String(l.id),
    seq: Number(l.seq),
    refCode: String(l.ref_code),
    state: l.state as EstadoDeEntrega,
    cliente: String(l.cliente ?? ""),
    contato: l.contato ? String(l.contato) : null,
    conversationId: l.conversation_id ? String(l.conversation_id) : null,
    payload: payload as PayloadDeEntrega,
    veiculo: typeof payload.veiculo === "string" ? payload.veiculo : "",
    valorCotadoCentavos: centavos(quote),
    cotadoEm: quote?.cotado_em ? String(quote.cotado_em) : null,
    resumoEnviadoEm: l.confirm_requested_at ? String(l.confirm_requested_at) : null,
    criadoEm: String(l.created_at),
  };
}

export async function filaDaCentral(
  db: ConsultaDeEntregas,
  organizationId: string,
  limite: number,
): Promise<PedidoNaFila[]> {
  const { rows } = await db.query(SQL_FILA, [organizationId, [...ESTADOS_DA_FILA], limite]);
  return rows.map(paraPedido);
}

export type RecusaDoRegistro =
  | "nao_encontrado"
  | "estado_errado"
  | "ja_registrado"
  | "codigo_em_uso";

export type ResultadoDoRegistro =
  | { readonly ok: true; readonly seq: number; readonly refCode: string; readonly cod: string }
  | { readonly ok: false; readonly motivo: RecusaDoRegistro };

/**
 * O código do painel volta para o nosso lado — numa instrução, ou nenhuma.
 *
 * ─── Por que UM UPDATE, e não "grava o código, depois transiciona" ──────────
 *
 * Em dois passos existe um meio: o código gravado com o estado velho (a tela
 * mente dizendo que o pedido espera), ou o estado em `CRIADO` sem código (a
 * agente responderia "ainda não foi criado" por I-4, para uma entrega que
 * existe). E não há transação a abrir aqui: o `pg.Pool` não garante a mesma
 * conexão entre dois `query`, então `begin`/`commit` sobre o pool é falsa
 * segurança. Uma instrução é atômica por construção.
 *
 * ─── O WHERE é a guarda inteira (SPEC-05 §4, AC-05-05) ──────────────────────
 *
 * - `organization_id` — o pool ignora a RLS;
 * - `state = any(...)` — só de onde a tabela de transições permite sair;
 * - `tem_entrega_cod is null` — o código se escreve UMA vez. Segunda escrita
 *   significaria duas criações para a mesma solicitação, que é o que I-2 existe
 *   para impedir;
 * - `revision = revision + 1` — quem lê depois sabe que mudou.
 *
 * E `codigo_em_uso` não é conferido por um SELECT antes (que outra sessão
 * venceria entre a leitura e a escrita): quem recusa é o índice único
 * `(account_id, tem_entrega_cod)` do banco, lido aqui pelo `23505`.
 */
const SQL_REGISTRAR = `update public.delivery_requests
   set tem_entrega_cod = $1, state = 'CRIADO', revision = revision + 1, updated_at = now()
 where id = $2 and organization_id = $3
   and state = any($4::text[])
   and tem_entrega_cod is null
returning seq, ref_code`;

const SQL_ESTADO_ATUAL = `select state, tem_entrega_cod
  from public.delivery_requests
 where id = $1 and organization_id = $2`;

export async function registrarCodigoDoPainel(
  db: ConsultaDeEntregas,
  id: string,
  organizationId: string,
  cod: string,
): Promise<ResultadoDoRegistro> {
  const codigo = cod.trim();
  try {
    const { rows } = await db.query(SQL_REGISTRAR, [
      codigo,
      id,
      organizationId,
      [...ESTADOS_QUE_A_CENTRAL_FECHA],
    ]);
    const linha = rows[0];
    if (linha) {
      return { ok: true, seq: Number(linha.seq), refCode: String(linha.ref_code), cod: codigo };
    }
  } catch (erro) {
    if ((erro as { code?: string } | null)?.code === "23505") {
      return { ok: false, motivo: "codigo_em_uso" };
    }
    throw erro;
  }

  // Zero linha: o WHERE não casou. A segunda consulta existe só para DIZER o
  // motivo a quem está na tela — "não deu" sem motivo manda a pessoa tentar de
  // novo, e numa fila de entregas tentar de novo é digitar a segunda.
  const { rows } = await db.query(SQL_ESTADO_ATUAL, [id, organizationId]);
  const atual = rows[0];
  if (!atual) return { ok: false, motivo: "nao_encontrado" };
  if (atual.tem_entrega_cod) return { ok: false, motivo: "ja_registrado" };
  return { ok: false, motivo: "estado_errado" };
}
