"use client";
/**
 * A fila da Central e a ficha do pedido (B1).
 *
 * Duas colunas: a fila à esquerda, a ficha do pedido escolhido à direita. Em
 * tela estreita viram uma coluna só, e a ficha aparece abaixo da fila.
 *
 * ─── O que esta tela NUNCA faz ──────────────────────────────────────────────
 *
 * Não cria entrega. Quem cria é a pessoa, no painel do TEM ENTREGA, com estes
 * campos copiados. E o valor cotado aparece FORA de tudo o que se copia, com a
 * hora e dizendo que não é o preço a cobrar (ADR-0007): a API cota R$ 1,00 para
 * qualquer trajeto, e a entrega real do painel custou R$ 9,99.
 *
 * Módulo opcional (ADR-0002): sem `entregas` instalado a rota devolve 409
 * `module_not_installed`, e a tela mostra a frase que a rota mandou — quem
 * resolve é o administrador da instalação, não quem está aqui.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { copyToClipboard } from "@/lib/clipboard";
import {
  contextoDoPedido,
  fichaDoPedido,
  fichaEmTexto,
  type PedidoParaFicha,
} from "@/lib/entregas/central/ficha";
import type { PayloadDeEntrega } from "@/lib/entregas/estados";
import { formatCents } from "@/lib/money";

type Pedido = {
  id: string;
  seq: number;
  ref_code: string;
  state: "TRANSFERIDO" | "INCERTO";
  cliente: string;
  contato: string | null;
  conversation_id: string | null;
  payload: PayloadDeEntrega;
  veiculo: string;
  valor_cotado_centavos: number | null;
  cotado_em: string | null;
  resumo_enviado_em: string | null;
  criado_em: string;
};

function paraFicha(p: Pedido): PedidoParaFicha {
  return {
    seq: p.seq,
    refCode: p.ref_code,
    cliente: p.cliente,
    contato: p.contato,
    payload: p.payload,
    veiculo: p.veiculo,
  };
}

/**
 * Um campo, com o botão que copia só ele.
 *
 * O `bloco` entra no `data-testid` porque "Responsável" e "Endereço" aparecem
 * nos DOIS blocos de endereço: sem ele, a prova de tela não consegue apontar
 * para o endereço da entrega sem pegar o da coleta junto.
 */
function CampoCopiavel({
  bloco,
  rotulo,
  valor,
}: {
  bloco: string;
  rotulo: string;
  valor: string;
}) {
  const t = useT();
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (!copiado) return;
    const id = setTimeout(() => setCopiado(false), 1500);
    return () => clearTimeout(id);
  }, [copiado]);

  return (
    <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2 last:border-b-0">
      <div className="min-w-0">
        <p className="text-xs text-text-muted">{rotulo}</p>
        <p className="break-words text-sm" data-testid={`campo-${bloco}-${rotulo}`}>
          {valor}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="shrink-0"
        aria-label={`${t("Copiar")} ${rotulo}`}
        data-testid={`copiar-${bloco}-${rotulo}`}
        onClick={() => void copyToClipboard(valor).then((deu) => setCopiado(deu))}
      >
        {copiado ? t("Copiado") : t("Copiar")}
      </Button>
    </div>
  );
}

/** O campo onde o código do painel volta para o nosso lado. */
function RegistrarCodigo({ pedido }: { pedido: Pedido }) {
  const t = useT();
  const qc = useQueryClient();
  const [codigo, setCodigo] = useState("");

  const registrar = useMutation({
    mutationFn: (cod: string) =>
      apiClient.post(`/api/v1/entregas/pedidos/${pedido.id}/codigo`, { tem_entrega_cod: cod }),
    onSuccess: (_resposta, cod) => {
      // ⚠️ O RECIBO É OBRIGATÓRIO, e a prova de tela é que mostrou por quê.
      //
      // Sem ele, registrar o código fazia o pedido sair da fila e a tela ficar
      // VAZIA — "Nenhum pedido esperando" e mais nada. Quem acabou de digitar
      // não tinha como saber se o que foi gravado é o que ele leu no painel, e
      // num passo cujo ponto inteiro é "o código voltou" isso é o pior lugar
      // para não haver confirmação: quem digitou errado vai ao painel criar a
      // entrega de novo.
      //
      // Chave com marcador, e não texto montado: `t()` sobre string concatenada
      // é chave que nenhum dicionário tem, e a frase sairia em português para
      // quem escolheu espanhol (`i18n-espanhol-cobre-a-tela`).
      toast.success(
        t("Pedido {pedido} fechado com o código {codigo}.")
          .replace("{pedido}", pedido.ref_code)
          .replace("{codigo}", cod),
      );
      setCodigo("");
      void qc.invalidateQueries({ queryKey: ["entregas", "fila"] });
    },
    onError: showApiError,
  });

  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const cod = codigo.trim();
        if (cod !== "") registrar.mutate(cod);
      }}
    >
      <label className="text-sm font-medium" htmlFor={`codigo-${pedido.id}`}>
        {t("Já digitei no painel")}
      </label>
      <p className="text-xs text-text-muted">
        {t(
          "Cole aqui o código que o painel da transportadora devolveu. É ele que deixa o assistente responder quando o cliente perguntar pela entrega.",
        )}
      </p>
      <div className="flex gap-2">
        <Input
          id={`codigo-${pedido.id}`}
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          placeholder={t("Código da entrega")}
          data-testid="campo-codigo"
          autoComplete="off"
        />
        <Button type="submit" disabled={codigo.trim() === "" || registrar.isPending} data-testid="registrar-codigo">
          {registrar.isPending ? t("Registrando…") : t("Registrar")}
        </Button>
      </div>
    </form>
  );
}

function Ficha({ pedido }: { pedido: Pedido }) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const [copiouTudo, setCopiouTudo] = useState(false);

  const blocos = fichaDoPedido(paraFicha(pedido));
  const contexto = contextoDoPedido(paraFicha(pedido));

  const hora = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(tagDoIdioma, { dateStyle: "short", timeStyle: "short" }) : null;

  return (
    <section className="flex min-w-0 flex-col gap-3" data-testid="ficha-do-pedido">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            {t("Pedido")} {pedido.ref_code}
          </h2>
          <p className="text-sm text-text-muted">
            {contexto.map((l) => `${l.rotulo}: ${l.valor}`).join(" · ")}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="copiar-ficha"
          onClick={() =>
            void copyToClipboard(fichaEmTexto(blocos)).then((deu) => setCopiouTudo(deu))
          }
        >
          {copiouTudo ? t("Ficha copiada") : t("Copiar a ficha")}
        </Button>
      </header>

      {pedido.state === "INCERTO" ? (
        <p className="rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-fg" role="status">
          {t(
            "Procure este pedido no painel ANTES de criar: o envio automático não terminou e a entrega pode já existir. Criar de novo cobraria duas vezes.",
          )}
        </p>
      ) : null}

      {blocos.map((bloco) => (
        <div key={bloco.titulo} className="rounded-md border border-border p-3">
          <h3 className="mb-1 text-sm font-semibold">{bloco.titulo}</h3>
          {bloco.campos.map((campo) => (
            <CampoCopiavel
              key={campo.rotulo}
              bloco={bloco.titulo}
              rotulo={campo.rotulo}
              valor={campo.valor}
            />
          ))}
        </div>
      ))}

      <div className="rounded-md border border-border p-3 text-sm">
        <h3 className="mb-1 text-sm font-semibold">{t("O que o assistente já fez")}</h3>
        <ul className="flex flex-col gap-1 text-text-muted">
          {pedido.valor_cotado_centavos != null ? (
            <li data-testid="valor-cotado">
              {t("Cotou")} {formatCents(pedido.valor_cotado_centavos, "BRL")}
              {pedido.cotado_em ? ` ${t("às")} ${hora(pedido.cotado_em)}` : ""} —{" "}
              <strong>{t("este valor é a cotação, não o preço a cobrar")}</strong>.{" "}
              {t("Quem calcula o valor da entrega é o painel, ao salvar.")}
            </li>
          ) : (
            <li>{t("Não houve cotação neste pedido.")}</li>
          )}
          {pedido.resumo_enviado_em ? (
            <li>
              {t("Enviou o resumo ao cliente às")} {hora(pedido.resumo_enviado_em)}.{" "}
              {t("A hora do SIM dele está na conversa.")}
            </li>
          ) : null}
        </ul>
        {pedido.conversation_id ? (
          <a
            className="mt-2 inline-block text-sm underline"
            // `id`, e NÃO `conversation`: é o parâmetro que a Inbox lê
            // (`app/app/inbox/page.tsx` e `InboxLayout`), e é o que as outras
            // sete portas do produto usam. Com `conversation` a Inbox abre e
            // não seleciona nada — link morto que parece funcionar.
            href={`/app/inbox?id=${pedido.conversation_id}`}
            data-testid="abrir-conversa"
          >
            {t("Abrir a conversa")}
          </a>
        ) : null}
      </div>

      <RegistrarCodigo pedido={pedido} />
    </section>
  );
}

export function FilaDeEntregas() {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const [escolhido, setEscolhido] = useState<string | null>(null);

  const fila = useQuery({
    queryKey: ["entregas", "fila"],
    queryFn: async () => (await apiClient.get<{ data: Pedido[] }>("/api/v1/entregas/pedidos")).data,
    retry: false,
  });

  const pedidos = fila.data ?? [];
  // O primeiro da fila já vem aberto: quem chega aqui tem UM trabalho, e é
  // digitar o próximo pedido. Uma tela que pede um clique antes de mostrar nada
  // transforma a fila em menu.
  const atual = pedidos.find((p) => p.id === escolhido) ?? pedidos[0] ?? null;

  const naoInstalado =
    fila.error instanceof ApiError && fila.error.code === "module_not_installed";

  if (naoInstalado) {
    return (
      <p className="rounded-md border border-border p-3 text-sm text-text-muted" role="status">
        {(fila.error as ApiError).message}
      </p>
    );
  }

  if (fila.isError) {
    return <p className="text-sm text-danger">{t("Não foi possível carregar a fila.")}</p>;
  }

  if (fila.isLoading) {
    return <p className="text-sm text-text-muted">{t("Carregando…")}</p>;
  }

  if (pedidos.length === 0) {
    return (
      <p className="rounded-md border border-border p-3 text-sm text-text-muted" data-testid="fila-vazia">
        {t("Nenhum pedido esperando. Quando o assistente passar um pedido, ele aparece aqui.")}
      </p>
    );
  }

  return (
    <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[18rem_1fr]">
      <nav className="flex flex-col gap-1" aria-label={t("Pedidos na fila")}>
        {pedidos.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setEscolhido(p.id)}
            data-testid={`pedido-${p.ref_code}`}
            aria-current={atual?.id === p.id}
            className={`rounded-md border border-border p-2 text-left text-sm ${
              atual?.id === p.id ? "bg-surface-elevated" : ""
            }`}
          >
            <span className="flex items-baseline justify-between gap-2">
              <strong>{p.ref_code}</strong>
              <span className="text-xs text-text-muted">
                {new Date(p.criado_em).toLocaleString(tagDoIdioma, { timeStyle: "short" })}
              </span>
            </span>
            <span className="block truncate text-text-muted">{p.cliente}</span>
            {p.state === "INCERTO" ? (
              <span className="text-xs font-medium text-warning-fg">{t("Confira no painel antes")}</span>
            ) : null}
          </button>
        ))}
      </nav>

      {atual ? <Ficha pedido={atual} /> : null}
    </div>
  );
}
