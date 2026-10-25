/**
 * GET /api/v1/entregas/pedidos — a fila da Central (B1).
 *
 * Os pedidos que a agente montou e passou à Central, com a ficha pronta na
 * ordem do painel do TEM ENTREGA. Leitura pura.
 *
 * ⚠️ **Pelo POOL, não pelo client de sessão.** `delivery_accounts` é
 * SERVER-ONLY (RLS ligada, sem policy, sem grant para `authenticated`), e sem o
 * rótulo da conta a ficha não tem o campo Origem. Então a consulta fala como
 * dono do banco — e por isso `organization_id` é filtro explícito em todo WHERE
 * e em todo JOIN (`lib/entregas/central/fila.ts`), resolvido da sessão e nunca
 * de parâmetro.
 *
 * Módulo opcional (ADR-0002): sem `entregas` instalado as tabelas não existem e
 * o Postgres devolve 42P01 — traduzido em 409 com a frase de quem resolve, nunca
 * um 500 cru.
 */
import { randomUUID } from "node:crypto";

import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { filaDaCentral } from "@/lib/entregas/central/fila";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";

/** A fila de trabalho de um dia; acima disso a tela vira relatório, não fila. */
const LIMITE = 100;

/**
 * ⚠️ A frase vai LITERAL dentro de `t()` em cada rota, e não por esta constante.
 *
 * `t(CONSTANTE)` passa pelo dicionário em runtime: a chave não aparece em
 * nenhuma varredura, não entra em nenhum dicionário, e a frase sai em português
 * para quem escolheu espanhol — e silenciosamente.
 * `tests/unit/i18n-espanhol-cobre-a-tela.test.ts` reprova exatamente isso.
 */
export function moduloNaoInstalado(erro: unknown): boolean {
  return (erro as { code?: string } | null)?.code === "42P01";
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  // `agent` e não `viewer`: a tela existe para quem ATENDE: ela mostra nome,
  // endereço e telefone de cliente de terceiro — é o mesmo degrau do Inbox.
  const authz = await requireRole("agent", { requestId, resource: "delivery_requests" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  let pool;
  try {
    pool = getRequestPool();
  } catch {
    return fail("service_unavailable", t("Banco indisponível."), 503, { requestId });
  }

  try {
    const fila = await filaDaCentral(pool, authz.org.orgId, LIMITE);
    return ok(
      fila.map((p) => ({
        id: p.id,
        seq: p.seq,
        ref_code: p.refCode,
        state: p.state,
        cliente: p.cliente,
        contato: p.contato,
        conversation_id: p.conversationId,
        payload: p.payload,
        veiculo: p.veiculo,
        valor_cotado_centavos: p.valorCotadoCentavos,
        cotado_em: p.cotadoEm,
        resumo_enviado_em: p.resumoEnviadoEm,
        criado_em: p.criadoEm,
      })),
      { requestId },
    );
  } catch (erro) {
    if (moduloNaoInstalado(erro)) {
      return fail(
        "module_not_installed",
        t(
          "O módulo de entregas não está instalado nesta instalação. Peça ao administrador para " +
          "instalar em Configurações da instalação › Módulos.",
        ),
        409,
        { requestId },
      );
    }
    return fail("internal_error", (erro as Error).message, 500, { requestId });
  }
}
