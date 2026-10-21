/**
 * Do contato à conta (SPEC-04 §3; SPEC-01 F1; invariantes P-06 e I-4).
 *
 * ─── Por que isto é uma função, e não um `join` espalhado pelas tools ───────
 *
 * I-4 diz que um contato só alcança o que é da conta dele. Essa regra só vale
 * se existir **um** lugar que a aplica: repetida em cinco tools, ela vira cinco
 * oportunidades de esquecer o `revoked_at`.
 *
 * ─── O contato vem do TURNO, nunca do modelo ────────────────────────────────
 *
 * Nenhuma tool do módulo aceita `contact_id`. O contato é o que o `McpContext`
 * já carrega como contexto de confiança da conversa \[Aud\]. Uma tool que o
 * aceitasse permitiria ao modelo pedir entrega pela conta de outro cliente da
 * Jura — e cobrar outra empresa — bastando escrever outro id.
 *
 * `organization_id` entra no WHERE à mão: o service role ignora a RLS, e a
 * doutrina do repositório manda filtrar a organização em todo caminho que o usa.
 */
import type { ConsultaDeEntregas } from "./estados";

export interface ContaDoContato {
  readonly accountId: string;
  readonly label: string;
  readonly baseUrl: string;
  readonly mode: "observacao" | "real";
  /** Bruto; quem valida é `lib/entregas/limites.ts` (SPEC-04 §6). */
  readonly limits: unknown;
}

/**
 * Uma consulta só, com as três condições juntas. Separá-las em "achou a conta"
 * e "ela está boa" convidaria a tratar `active = false` como erro de sistema —
 * e ele é o mesmo caminho de M8: o número não pede entrega hoje.
 */
const SQL_CONTA_DO_CONTATO = `select
    a.id::text as account_id,
    a.label,
    a.base_url,
    a.mode,
    a.limits
  from public.delivery_account_contacts v
  join public.delivery_accounts a
    on a.id = v.account_id
   and a.organization_id = v.organization_id
 where v.organization_id = $1
   and v.contact_id = $2
   and v.revoked_at is null
   and a.active
 limit 1`;

/**
 * A conta pela qual este contato pode pedir, ou `null`.
 *
 * **`null` não é erro.** É o caminho de M8 (SPEC-01 §4): a agente avisa que o
 * número não está cadastrado e transfere com motivo `nao_autorizado`. Lançar
 * aqui faria um número novo — o caso mais comum de todos — parecer defeito, e
 * encheria o Sentry com a operação normal de um cliente que ainda não foi
 * cadastrado pela Central.
 */
export async function resolverContaDoContato(
  db: ConsultaDeEntregas,
  organizationId: string,
  contactId: string,
): Promise<ContaDoContato | null> {
  if (!organizationId || !contactId) return null;

  const { rows } = await db.query(SQL_CONTA_DO_CONTATO, [organizationId, contactId]);
  const linha = rows[0];
  if (!linha) return null;

  return {
    accountId: String(linha.account_id),
    label: String(linha.label ?? ""),
    baseUrl: String(linha.base_url ?? ""),
    mode: linha.mode === "real" ? "real" : "observacao",
    limits: linha.limits ?? {},
  };
}
