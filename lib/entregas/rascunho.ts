/**
 * Criar o rascunho de uma solicitação (SPEC-02 §2, "Número do pedido").
 *
 * Só o necessário para T-04 e T-10: incrementar o `next_seq` da conta e inserir
 * o rascunho. A autorização do contato e a recusa por perfil (SPEC-04) e o
 * transporte (SPEC-03) NÃO moram aqui.
 *
 * ─── Por que UMA instrução ──────────────────────────────────────────────────
 *
 * O `UPDATE delivery_accounts SET next_seq = next_seq + 1 … RETURNING` e o
 * `INSERT` são a mesma instrução SQL (um CTE), logo a mesma transação — sem
 * depender de quem chama abrir e fechar uma. Duas consequências, as duas
 * medidas em `tests/invariants/entregas-concorrencia.test.ts`:
 *
 *   - o UPDATE trava a linha da conta, então dois rascunhos simultâneos esperam
 *     um pelo outro e recebem `seq` diferentes: o número nunca se repete;
 *   - se o INSERT cai (por exemplo, já há uma entrega em montagem naquela
 *     conversa), o incremento volta junto: não nasce lacuna por esse caminho.
 *     Lacuna ainda pode existir se a transação do chamador abortar depois.
 *
 * A conta, a conversa e o contato são conferidos contra a MESMA organização no
 * `where` do UPDATE: o service role ignora a RLS, então a organização é filtro
 * explícito, vinda do chamador (de fonte confiável), nunca do corpo.
 */
import {
  canonicalizarPayload,
  payloadHash,
  type ConsultaDeEntregas,
  type PayloadDeEntrega,
} from "./estados";

export class RascunhoInvalidoError extends Error {
  readonly code = "rascunho_invalido";
  constructor() {
    super("rascunho_invalido: conta, conversa ou contato não pertencem a esta organização");
    this.name = "RascunhoInvalidoError";
  }
}

export interface EntradaDoRascunho {
  organizationId: string;
  accountId: string;
  conversationId: string;
  contactId: string;
  payload: PayloadDeEntrega;
}

export interface RascunhoCriado {
  id: string;
  seq: number;
  ref_code: string;
  state: "RASCUNHO";
  revision: number;
}

/**
 * `ref_code` é `SOC-` mais o seq com 4 dígitos. Acima de 9999 o número passa de
 * quatro dígitos e NÃO trunca (`lpad` truncaria: `lpad('12345', 4, '0')` = `1234`).
 */
const SQL_RASCUNHO = `with n as (
  update public.delivery_accounts
     set next_seq = next_seq + 1
   where id = $1::uuid and organization_id = $2::uuid
     and exists (select 1 from public.conversations where id = $3::uuid and organization_id = $2::uuid)
     and exists (select 1 from public.contacts where id = $4::uuid and organization_id = $2::uuid)
  returning id, organization_id, next_seq as seq
)
insert into public.delivery_requests
  (organization_id, account_id, conversation_id, contact_id, seq, ref_code, state, payload, payload_hash)
select n.organization_id, n.id, $3::uuid, $4::uuid, n.seq,
       'SOC-' || case when n.seq < 10000 then lpad(n.seq::text, 4, '0') else n.seq::text end,
       'RASCUNHO', $5::jsonb, $6::text
  from n
returning id, seq, ref_code, state, revision`;

export async function criarRascunho(
  db: ConsultaDeEntregas,
  entrada: EntradaDoRascunho,
): Promise<RascunhoCriado> {
  const payload = canonicalizarPayload(entrada.payload);
  const { rows } = await db.query(SQL_RASCUNHO, [
    entrada.accountId,
    entrada.organizationId,
    entrada.conversationId,
    entrada.contactId,
    JSON.stringify(payload),
    payloadHash(payload),
  ]);
  const linha = rows[0];
  if (!linha) throw new RascunhoInvalidoError();
  return {
    id: String(linha.id),
    seq: Number(linha.seq),
    ref_code: String(linha.ref_code),
    state: "RASCUNHO",
    revision: Number(linha.revision),
  };
}
