/**
 * As consultas que as tools precisam (SPEC-04).
 *
 * SQL cru, pelo pool — mesmo caminho de `lib/mcp/tools/escalacao.ts`, que já
 * importa `getRequestPool`. `SUPABASE_DB_URL` é `required()` em `lib/env.ts`,
 * então toda instalação o tem.
 *
 * **`organization_id` em TODO WHERE.** O pool fala como dono do banco e ignora
 * a RLS: aqui a organização é filtro explícito, vindo do contexto do turno e
 * nunca de argumento de tool.
 */
import type { ConsultaDeEntregas, EstadoDeEntrega } from "../estados";
import { ESTADOS_EM_MONTAGEM } from "../estados";

const EM_MONTAGEM = ESTADOS_EM_MONTAGEM.map((e) => `'${e}'`).join(",");

/**
 * A conversa VIVA deste contato.
 *
 * O `McpContext` entrega o CONTATO do turno, não a conversa \[Aud\], e o
 * módulo guarda o rascunho por conversa (índice parcial da SPEC-02). A mais
 * recente viva é a que o cliente está usando agora; sem nenhuma, não há onde
 * montar — e isso é um caminho de recusa, não um erro.
 *
 * ─── ⚠️ `status = 'open'` NÃO servia, e isso quebrava SEMPRE ────────────────
 *
 * A primeira versão filtrava só `'open'`. Medido em 23/10/2026, pela prova de
 * tela: a conversa em que o agente atende tem status **`ai_handling`** — é o
 * estado que o próprio turno do agente produz. A tool devolvia
 * `sem_conversa_aberta` em 100% das conversas reais, e nenhum teste pegou
 * porque todos os bancos de mentira devolviam a linha sem olhar o status.
 *
 * O conjunto abaixo é o idioma do produto, não invenção: o mesmo
 * `["open","pending","claimed","ai_handling"]` de `lib/routing/eligibility.ts`
 * (`OPEN_LOAD_STATUSES`), `lib/escalacao/retomada.ts`, `devolucao-automatica.ts`
 * e `lib/leads/radar-de-risco.ts`. Ficam de fora `resolved`, `closed` e
 * `archived` — conversa encerrada não recebe pedido novo.
 */
const STATUS_VIVOS = ["open", "pending", "claimed", "ai_handling"] as const;

const SQL_CONVERSA = `select id::text as id
  from public.conversations
 where organization_id = $1 and contact_id = $2
   and status = any($3::text[])
 order by updated_at desc nulls last, created_at desc
 limit 1`;

export async function conversaAbertaDoContato(
  db: ConsultaDeEntregas,
  organizationId: string,
  contactId: string,
): Promise<string | null> {
  const { rows } = await db.query(SQL_CONVERSA, [organizationId, contactId, [...STATUS_VIVOS]]);
  return rows[0] ? String(rows[0].id) : null;
}

const SQL_NOME = `select coalesce(nullif(trim(display_name), ''), nullif(trim(name), '')) as nome
  from public.contacts where organization_id = $1 and id = $2`;

export async function nomeDoContato(
  db: ConsultaDeEntregas,
  organizationId: string,
  contactId: string,
): Promise<string | null> {
  const { rows } = await db.query(SQL_NOME, [organizationId, contactId]);
  const nome = rows[0]?.nome;
  return typeof nome === "string" && nome.trim() !== "" ? nome.trim() : null;
}

/**
 * Já existe uma passagem para humano pendente nesta conversa?
 *
 * ─── Por que esta pergunta existe ───────────────────────────────────────────
 *
 * MEDIDO em 23/10/2026, na prova de tela: um contato NÃO CADASTRADO mandou
 * mensagem, a tool respondeu "avise e transfira", o modelo transferiu — e
 * repetiu a cada mensagem seguinte. Dois handoffs e três itens na Central em
 * dez minutos, para o mesmo contato e o mesmo motivo.
 *
 * O laço fecha porque ninguém assume, o atendimento volta ao automático, e a
 * próxima mensagem recomeça tudo. E ele é infinito por construção: **um contato
 * não cadastrado nunca se cadastra conversando**.
 *
 * O custo não é só ruído: o cliente recebe "alguém vai te ajudar" repetidas
 * vezes e ninguém vem.
 *
 * `open` e `ack` contam como pendente — `ack` quer dizer que alguém VIU, não
 * que resolveu. Só `resolved` libera uma transferência nova.
 */
const SQL_HANDOFF_PENDENTE = `select 1
  from public.agent_inbox_items
 where organization_id = $1
   and kind = 'handoff'
   and ref_kind = 'conversation'
   and ref_id = $2::uuid
   and status in ('open', 'ack')
 limit 1`;

export async function handoffPendenteDaConversa(
  db: ConsultaDeEntregas,
  organizationId: string,
  conversationId: string,
): Promise<boolean> {
  const { rows } = await db.query(SQL_HANDOFF_PENDENTE, [organizationId, conversationId]);
  return rows.length > 0;
}

export interface SolicitacaoEmMontagem {
  readonly id: string;
  readonly seq: number;
  readonly refCode: string;
  readonly state: EstadoDeEntrega;
  readonly revision: number;
  readonly payload: Record<string, unknown>;
  readonly payloadHash: string;
  readonly quote: Record<string, unknown> | null;
  readonly confirmExpiresAt: string | null;
}

/** Uma por conversa — o índice parcial do banco garante (SPEC-02 §2). */
const SQL_EM_MONTAGEM = `select id::text, seq, ref_code, state, revision, payload, payload_hash,
       quote, confirm_expires_at
  from public.delivery_requests
 where organization_id = $1 and conversation_id = $2 and state in (${EM_MONTAGEM})
 limit 1`;

function paraSolicitacao(linha: Record<string, unknown>): SolicitacaoEmMontagem {
  return {
    id: String(linha.id),
    seq: Number(linha.seq),
    refCode: String(linha.ref_code),
    state: linha.state as EstadoDeEntrega,
    revision: Number(linha.revision),
    payload: (linha.payload ?? {}) as Record<string, unknown>,
    payloadHash: String(linha.payload_hash ?? ""),
    quote: (linha.quote ?? null) as Record<string, unknown> | null,
    confirmExpiresAt: linha.confirm_expires_at ? String(linha.confirm_expires_at) : null,
  };
}

export async function solicitacaoEmMontagem(
  db: ConsultaDeEntregas,
  organizationId: string,
  conversationId: string,
): Promise<SolicitacaoEmMontagem | null> {
  const { rows } = await db.query(SQL_EM_MONTAGEM, [organizationId, conversationId]);
  return rows[0] ? paraSolicitacao(rows[0]) : null;
}

/**
 * Troca o payload de um rascunho que já existe.
 *
 * `revision` entra no WHERE pelo mesmo motivo da transição: duas mensagens do
 * cliente em rajada podem chegar juntas, e a segunda não pode escrever por cima
 * de um estado que ela não viu. Zero linha devolvida é "alguém mudou antes".
 */
const SQL_REGRAVAR = `update public.delivery_requests
   set payload = $1::jsonb, payload_hash = $2, quote = null,
       confirm_requested_at = null, confirm_expires_at = null,
       revision = revision + 1, updated_at = now()
 where id = $3 and organization_id = $4 and revision = $5
   and state in (${EM_MONTAGEM})
returning id::text, seq, ref_code, state, revision, payload, payload_hash, quote, confirm_expires_at`;

export async function regravarPayload(
  db: ConsultaDeEntregas,
  id: string,
  organizationId: string,
  revisaoEsperada: number,
  payloadCanonico: Record<string, string>,
  hash: string,
): Promise<SolicitacaoEmMontagem | null> {
  const { rows } = await db.query(SQL_REGRAVAR, [
    JSON.stringify(payloadCanonico),
    hash,
    id,
    organizationId,
    revisaoEsperada,
  ]);
  return rows[0] ? paraSolicitacao(rows[0]) : null;
}

/**
 * Grava a cotação. Não mexe em `state`: quem transiciona é `transicionar`, com
 * a tabela da SPEC-02 §3 — dois lugares mudando estado seria o começo de um
 * estado que ninguém consegue explicar.
 */
const SQL_GRAVAR_COTACAO = `update public.delivery_requests
   set quote = $1::jsonb, updated_at = now()
 where id = $2 and organization_id = $3`;

export async function gravarCotacao(
  db: ConsultaDeEntregas,
  id: string,
  organizationId: string,
  cotacao: Record<string, unknown>,
): Promise<void> {
  await db.query(SQL_GRAVAR_COTACAO, [JSON.stringify(cotacao), id, organizationId]);
}

/**
 * Marca o pedido de confirmação e abre a janela de 10 minutos.
 *
 * `revision` no WHERE pelo mesmo motivo de sempre: se o cliente corrigiu algo
 * entre a cotação e o resumo, esta escrita não pode passar por cima — ela
 * carimbaria como "confirmado" um pedido que mudou.
 */
const SQL_PEDIR_CONFIRMACAO = `update public.delivery_requests
   set confirm_requested_at = now(),
       confirm_expires_at = now() + ($1 || ' minutes')::interval,
       updated_at = now()
 where id = $2 and organization_id = $3 and revision = $4
   and state = 'AGUARDANDO_CONFIRMACAO'
returning confirm_requested_at, confirm_expires_at`;

export async function marcarPedidoDeConfirmacao(
  db: ConsultaDeEntregas,
  id: string,
  organizationId: string,
  revisaoEsperada: number,
  minutos: number,
): Promise<{ pedidoEm: string; expiraEm: string } | null> {
  const { rows } = await db.query(SQL_PEDIR_CONFIRMACAO, [
    String(minutos),
    id,
    organizationId,
    revisaoEsperada,
  ]);
  const l = rows[0];
  return l ? { pedidoEm: String(l.confirm_requested_at), expiraEm: String(l.confirm_expires_at) } : null;
}

/**
 * Grava o código devolvido pelo TEM ENTREGA.
 *
 * Só preenche quando ainda está vazio (`tem_entrega_cod is null`): o código é
 * escrito UMA vez, e uma segunda escrita significaria que duas criações
 * aconteceram para a mesma solicitação — o que I-2 existe para impedir. Zero
 * linha aqui é sinal, não ruído.
 */
const SQL_GRAVAR_COD = `update public.delivery_requests
   set tem_entrega_cod = $1, updated_at = now()
 where id = $2 and organization_id = $3 and tem_entrega_cod is null
returning tem_entrega_cod`;

export async function gravarCodigoDaEntrega(
  db: ConsultaDeEntregas,
  id: string,
  organizationId: string,
  cod: string,
): Promise<boolean> {
  const { rows } = await db.query(SQL_GRAVAR_COD, [cod, id, organizationId]);
  return rows.length > 0;
}

/**
 * ISO-8601 UTC, como o resto do produto (CLAUDE.md, §API REST).
 *
 * Era `String(created_at)`: o `pg` devolve `Date`, e `String()` de um `Date`
 * dá `"Fri Oct 23 2026 21:04:00 GMT-0300 (Horário Padrão de Brasília)"` — dia da
 * semana e mês em INGLÊS, com o fuso do servidor, num campo que vai para um
 * modelo que fala português e narra a data ao cliente. Ao lado dele, no mesmo
 * objeto, `consultado_em` já era ISO: dois carimbos, dois formatos.
 */
function emIso(valor: unknown): string {
  return valor instanceof Date ? valor.toISOString() : new Date(String(valor)).toISOString();
}

export interface EntregaDaConta {
  readonly seq: number;
  readonly refCode: string;
  readonly state: EstadoDeEntrega;
  readonly cod: string | null;
  readonly criadaEm: string;
}

/**
 * As entregas da CONTA, nunca do contato (I-4).
 *
 * Por conta, e não por contato, porque dois funcionários da mesma empresa
 * precisam enxergar o mesmo pedido — é a mesma razão pela qual a duplicata
 * semântica procura por conta (SPEC-02 §4).
 */
const SQL_ENTREGAS = `select seq, ref_code, state, tem_entrega_cod, created_at
  from public.delivery_requests
 where organization_id = $1 and account_id = $2
 order by created_at desc
 limit $3`;

export async function entregasDaConta(
  db: ConsultaDeEntregas,
  organizationId: string,
  accountId: string,
  limite: number,
): Promise<EntregaDaConta[]> {
  const { rows } = await db.query(SQL_ENTREGAS, [organizationId, accountId, limite]);
  return rows.map((l) => ({
    seq: Number(l.seq),
    refCode: String(l.ref_code),
    state: l.state as EstadoDeEntrega,
    cod: l.tem_entrega_cod ? String(l.tem_entrega_cod) : null,
    criadaEm: emIso(l.created_at),
  }));
}

/**
 * Uma entrega da conta, pelo número do pedido OU pelo código do TEM ENTREGA.
 *
 * **A conta entra no WHERE**, e é isso que faz código de outra conta responder
 * igual a código inexistente (I-4): a consulta não acha, e "não achei" é a
 * mesma frase nos dois casos — um código não vira oráculo de existência.
 */
const SQL_UMA_ENTREGA = `select seq, ref_code, state, tem_entrega_cod, created_at
  from public.delivery_requests
 where organization_id = $1 and account_id = $2
   and (ref_code = $3 or tem_entrega_cod = $3 or seq::text = $3)
 order by created_at desc
 limit 1`;

export async function entregaDaConta(
  db: ConsultaDeEntregas,
  organizationId: string,
  accountId: string,
  procurado: string,
): Promise<EntregaDaConta | null> {
  const { rows } = await db.query(SQL_UMA_ENTREGA, [organizationId, accountId, procurado.trim()]);
  const l = rows[0];
  if (!l) return null;
  return {
    seq: Number(l.seq),
    refCode: String(l.ref_code),
    state: l.state as EstadoDeEntrega,
    cod: l.tem_entrega_cod ? String(l.tem_entrega_cod) : null,
    criadaEm: emIso(l.created_at),
  };
}
