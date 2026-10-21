/**
 * A credencial do TEM ENTREGA por conta (SPEC-00 P-02, SPEC-03 §4).
 *
 * ─── O que este arquivo garante, por construção ─────────────────────────────
 *
 * A chave é **resolvida aqui dentro**, a partir de `(organization_id, account_id)`,
 * e nunca entra em assinatura pública do módulo. Não existe parâmetro de chave,
 * de URL nem de `clienteid` em nenhuma função que o agente possa alcançar — é o
 * que torna impossível o modelo escolher a conta pela qual se cobra.
 *
 * `delivery_accounts` é SERVER-ONLY: RLS ligada, sem policy, grants revogados.
 * Provado na instalação local em 21/10/2026 — `anon` e `authenticated` recebem
 * `permission denied` ao tentar ler a tabela. Só o service role chega aqui, e
 * `fn_decrypt_oauth` também só tem EXECUTE para `postgres` e `service_role`.
 *
 * `organization_id` entra no WHERE À MÃO: o service role ignora a RLS, e a
 * doutrina do repositório manda filtrar a organização manualmente em todo
 * caminho que o usa.
 */
import type { CredencialDaConta } from "./gateway/corpo";
import type { ConsultaDeEntregas } from "./estados";

export class ContaDeEntregaIndisponivelError extends Error {
  readonly code = "conta_de_entrega_indisponivel";
  constructor(readonly motivo: "nao_encontrada" | "inativa" | "sem_credencial") {
    super(`conta de entrega indisponível: ${motivo}`);
    this.name = "ContaDeEntregaIndisponivelError";
  }
}

/** O que o transporte precisa saber da conta. A chave NÃO sai daqui para o agente. */
export interface ContaResolvida {
  readonly accountId: string;
  readonly baseUrl: string;
  /** `observacao` não chama a API para criar nada (P-08). */
  readonly mode: "observacao" | "real";
  readonly credencial: CredencialDaConta;
}

/**
 * Decifra no banco, não no Node: a chave de cifra é um GUC do Postgres, e trazer
 * o texto claro para a aplicação só para re-decifrar aumentaria a superfície sem
 * ganho. O `select` devolve o texto já decifrado, e ele vive em memória só pelo
 * tempo da chamada HTTP.
 */
const SQL_CONTA = `select
    a.id::text                                   as account_id,
    a.base_url,
    a.mode,
    a.active,
    public.fn_decrypt_oauth(a.empresa_key_encrypted) as empresa_key,
    public.fn_decrypt_oauth(a.cliente_key_encrypted) as cliente_key
  from public.delivery_accounts a
 where a.id = $1 and a.organization_id = $2`;

export async function resolverConta(
  db: ConsultaDeEntregas,
  accountId: string,
  organizationId: string,
): Promise<ContaResolvida> {
  const { rows } = await db.query(SQL_CONTA, [accountId, organizationId]);
  const linha = rows[0];
  if (!linha) throw new ContaDeEntregaIndisponivelError("nao_encontrada");
  if (linha.active === false) throw new ContaDeEntregaIndisponivelError("inativa");

  const empresaId = typeof linha.empresa_key === "string" ? linha.empresa_key : "";
  const clienteId = typeof linha.cliente_key === "string" ? linha.cliente_key : "";
  // Decifra que falha devolve NULL (a chave da instalação pode não estar
  // configurada). Seguir com string vazia produziria "Chave da empresa
  // invalida!" vindo da API — um erro remoto para um defeito local, e o
  // diagnóstico sairia caro. Falha fechado, aqui.
  if (!empresaId || !clienteId) throw new ContaDeEntregaIndisponivelError("sem_credencial");

  return {
    accountId: String(linha.account_id),
    baseUrl: String(linha.base_url),
    mode: linha.mode === "real" ? "real" : "observacao",
    credencial: { empresaId, clienteId },
  };
}
