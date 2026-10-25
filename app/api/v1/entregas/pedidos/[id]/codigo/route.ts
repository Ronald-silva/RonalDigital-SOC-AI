/**
 * POST /api/v1/entregas/pedidos/:id/codigo — "digitei no TEM ENTREGA" (B1).
 *
 * É por aqui que o código da entrega volta para o nosso lado. Sem ele a agente
 * não tem o que consultar (I-4) e o cliente que pergunta "onde está minha
 * entrega?" não tem resposta — é esta rota que destrava a Tarefa B2.
 *
 * ─── O que esta rota NÃO faz ────────────────────────────────────────────────
 *
 * Não chama a API do TEM ENTREGA. Nada aqui cria entrega: quem criou foi a
 * pessoa, no painel, e esta rota só registra o fato e o código. É por isso que
 * `TRANSFERIDO → CRIADO` não é retentativa e não fere I-3 (ADR-0008).
 *
 * ⚠️ **Pelo POOL**: `delivery_requests` só aceita escrita do service role, e a
 * transição é o UPDATE atômico por estado e revisão de `lib/entregas/central/
 * fila.ts`. Como o pool ignora a RLS, `organization_id` vai no WHERE, resolvido
 * da SESSÃO e nunca do corpo.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import {
  registrarCodigoDoPainel,
  type RecusaDoRegistro,
} from "@/lib/entregas/central/fila";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { traduzir } from "@/lib/i18n/dicionario";

import { moduloNaoInstalado } from "../../route";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * O tipo do código do TEM ENTREGA continua \[NC\] na SPEC-02 (texto até a
 * Unionsystem dizer): o único exemplo medido é numérico (`"1253243"`), e exigir
 * dígitos aqui recusaria um código de outro formato no dia em que ele aparecer.
 * O que se recusa é espaço no meio, pontuação estranha e texto colado por
 * engano — nunca o formato do parceiro.
 */
const corpoSchema = z
  .object({
    tem_entrega_cod: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9._-]+$/, "O código tem letras, números, ponto, hífen ou sublinhado."),
  })
  .strict();

/** Cada recusa diz o que a pessoa faz em seguida — "não deu" manda digitar de novo. */
const RECUSAS: Record<RecusaDoRegistro, { status: number; code: string; mensagem: string }> = {
  nao_encontrado: {
    status: 404,
    code: "not_found",
    mensagem: "Este pedido não existe nesta organização.",
  },
  estado_errado: {
    status: 409,
    code: "invalid_state",
    mensagem:
      "Este pedido não está esperando o código: ele ainda está sendo montado na conversa. Recarregue a fila.",
  },
  ja_registrado: {
    status: 409,
    code: "invalid_state",
    mensagem:
      "Este pedido já tem código registrado. Confira na fila antes de criar outra entrega no painel.",
  },
  codigo_em_uso: {
    status: 409,
    code: "conflict",
    mensagem:
      "Este código já está registrado em outro pedido desta conta. Confira o número no painel.",
  },
};

export async function POST(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "delivery_requests" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return fail("validation_failed", t("Pedido inválido."), 422, { requestId });
  }

  const lido = corpoSchema.safeParse(await req.json().catch(() => ({})));
  if (!lido.success) {
    return fail("validation_failed", t(lido.error.issues[0]?.message ?? "Corpo inválido."), 422, {
      requestId,
    });
  }

  let pool;
  try {
    pool = getRequestPool();
  } catch {
    return fail("service_unavailable", t("Banco indisponível."), 503, { requestId });
  }

  let resultado;
  try {
    resultado = await registrarCodigoDoPainel(
      pool,
      id,
      authz.org.orgId,
      lido.data.tem_entrega_cod,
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

  if (!resultado.ok) {
    const recusa = RECUSAS[resultado.motivo];
    return fail(recusa.code, t(recusa.mensagem), recusa.status, { requestId });
  }

  // O código do TEM ENTREGA e o número do pedido entram no audit; nome e
  // endereço NÃO (P-10). Quem reconcilia precisa dos dois números, não da pessoa.
  await audit({
    action: "entregas.codigo_registrado",
    resourceType: "delivery_request",
    resourceId: id,
    requestId,
    metadata: { ref_code: resultado.refCode, tem_entrega_cod: resultado.cod },
  });

  return ok(
    { id, seq: resultado.seq, ref_code: resultado.refCode, tem_entrega_cod: resultado.cod, state: "CRIADO" },
    { requestId },
  );
}
