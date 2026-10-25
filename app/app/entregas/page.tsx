import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";

import { FilaDeEntregas } from "./_client";

export const dynamic = "force-dynamic";

/**
 * ENTREGAS — a fila da Central (B1).
 *
 * A agente conversa com o cliente pelo WhatsApp, monta o pedido e passa para
 * cá. Esta tela existe para que a pessoa da Central NÃO tenha de ler a conversa
 * e ir catando endereço: a ficha vem pronta, na ordem dos campos do painel do
 * TEM ENTREGA, cada campo com botão de copiar.
 *
 * E é por aqui que o código da entrega volta: quem digitou no painel registra o
 * código, o pedido vai a `CRIADO` e a agente passa a poder consultar o andamento
 * quando o cliente perguntar.
 *
 * `agent` para abrir, como o Inbox: a tela mostra nome, endereço e telefone de
 * cliente de terceiro. `viewer` não entra — e quem entra também escreve, porque
 * registrar o código é parte do mesmo ato de digitar no painel.
 */
export default async function Page() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  if (ROLE_RANK[org.role] < ROLE_RANK.agent) redirect("/app");

  const t = (texto: string) => traduzir(texto, user.idioma);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{t("Entregas")}</h1>
        <p className="text-sm text-text-muted">
          {t("Os pedidos que o assistente montou e esperam ser criados no painel da transportadora.")}
        </p>
      </div>
      <FilaDeEntregas />
    </div>
  );
}
