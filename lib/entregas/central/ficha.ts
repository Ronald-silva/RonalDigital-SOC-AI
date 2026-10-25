/**
 * A FICHA do pedido, na ordem dos campos do painel do TEM ENTREGA (B1).
 *
 * Módulo PURO: sem banco, sem rede, sem React. Entra o que a solicitação tem,
 * sai a lista de blocos que a tela desenha e o texto que o botão copia.
 *
 * ─── Por que a ORDEM é o produto, e não detalhe de layout ───────────────────
 *
 * Hoje a agente monta o pedido e passa à Central, que lê a conversa do WhatsApp
 * e vai catando endereço. Cada campo fora de ordem é uma ida e volta no olho de
 * quem digita — e é onde nasce erro de digitação. A ordem abaixo é a MEDIDA no
 * painel (referência §7.5.6), não a da SPEC-01 §6:
 *
 *     Coleta:   RESPONSÁVEL / ORIGEM  / ENDEREÇO
 *     Entrega:  RESPONSÁVEL / DESTINO / ENDEREÇO
 *
 * A SPEC-01 §6 punha o endereço primeiro. Quem copia lê de cima para baixo, no
 * painel aberto do lado — vale a ordem do painel.
 *
 * ─── Origem e Destino são os valores que `solicitar` MANDARIA ───────────────
 *
 * `origem` é o rótulo da conta e `destino` é o responsável da entrega, que é
 * exatamente o que `lib/mcp/tools/entregas-confirmacao.ts` envia à API no
 * `solicitar`. Espelhar isso é deliberado: a Central digita no painel o mesmo
 * que a API receberia se a criação fosse automática — e no dia em que ela for
 * (Tarefa A1/D1), a entrega criada pela máquina não difere da digitada à mão.
 * Quando `destino` repete o responsável da entrega, é porque é isso que o
 * módulo tem: o painel mede ORIGEM/DESTINO como campo próprio \[Obs\], e o que
 * cada um significa lá continua \[NC\]. Repetir o que existe é honesto;
 * inventar um nome de lugar não.
 *
 * ─── Campo sem valor SAI da ficha (SPEC-05 §3, P-03, AC-05-02) ──────────────
 *
 * Nunca aparece vazio nem com placeholder. Ficha com campo vazio convida quem
 * digita a preencher de cabeça, e aí a entrega sai para um endereço que o
 * cliente não disse.
 *
 * ─── O endereço vai como o cliente escreveu ─────────────────────────────────
 *
 * E não na forma de máquina do `enderecoParaApi` (`RUA X,10,CENTRO,FORTALEZA,
 * CEARA`): quem digita no campo de endereço do painel precisa do texto legível.
 * A conversão para a forma da API é do gateway, na hora de chamar.
 *
 * ─── Os rótulos NÃO passam por `t()`, e é de propósito ──────────────────────
 *
 * Eles são os nomes dos campos do painel do TEM ENTREGA, que é um sistema
 * brasileiro e só existe em português. Traduzir "Nº do Pedido" para quem usa a
 * interface em espanhol faria o rótulo da tela deixar de casar com o rótulo do
 * painel ao lado — e casar é a única função desta ficha. Quem copia compara
 * palavra por palavra; tradução aqui atrapalha em vez de ajudar. A tela traduz
 * tudo o que é dela (títulos, botões, avisos); isto é nome de campo de terceiro.
 *
 * Dados pessoais (P-10): este módulo RECEBE nome e endereço, porque é o que a
 * Central precisa ver. Nada aqui registra, loga ou deriva hash disso.
 */
import type { PayloadDeEntrega } from "../estados";

export interface PedidoParaFicha {
  readonly seq: number;
  readonly refCode: string;
  /** `delivery_accounts.label` — a empresa cliente. Vira a ORIGEM da coleta. */
  readonly cliente: string;
  /** Quem escreveu no WhatsApp. Não é campo do painel: é contexto do cabeçalho. */
  readonly contato: string | null;
  readonly payload: PayloadDeEntrega;
  readonly veiculo: string;
}

export interface CampoDaFicha {
  readonly rotulo: string;
  readonly valor: string;
}

export interface BlocoDaFicha {
  readonly titulo: string;
  readonly campos: readonly CampoDaFicha[];
}

/** O painel chama o veículo por nome; o piloto só tem moto (`M`). */
export function nomeDoVeiculo(codigo: string): string {
  return codigo.trim().toUpperCase() === "M" ? "Moto" : codigo.trim();
}

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim().replace(/\s+/g, " ") : "";
}

/** Campo sem valor não entra — é o AC-05-02 em código, e não em revisão de PR. */
function comValor(campos: ReadonlyArray<{ rotulo: string; valor: string }>): CampoDaFicha[] {
  return campos.filter((c) => c.valor !== "");
}

/**
 * Os blocos da ficha, na ordem do painel. Bloco que ficou sem nenhum campo
 * também sai: um título sozinho na tela é ruído que parece defeito.
 */
export function fichaDoPedido(p: PedidoParaFicha): BlocoDaFicha[] {
  const payload = p.payload as Record<string, unknown>;

  const blocos: BlocoDaFicha[] = [
    {
      titulo: "Coleta",
      campos: comValor([
        { rotulo: "Responsável", valor: texto(payload.responsavel_coleta) },
        { rotulo: "Origem", valor: texto(p.cliente) },
        { rotulo: "Endereço", valor: texto(payload.endereco_coleta) },
      ]),
    },
    {
      titulo: "Entrega",
      campos: comValor([
        { rotulo: "Responsável", valor: texto(payload.responsavel_entrega) },
        { rotulo: "Destino", valor: texto(payload.responsavel_entrega) },
        { rotulo: "Endereço", valor: texto(payload.endereco_entrega) },
      ]),
    },
    {
      titulo: "Pedido",
      campos: comValor([
        // `notas` é o nome do campo na API; no painel ele se chama "Nº do Pedido".
        { rotulo: "Nº do Pedido", valor: texto(p.refCode) },
        { rotulo: "Veículo", valor: nomeDoVeiculo(p.veiculo) },
        { rotulo: "Descrição", valor: texto(payload.descricao) },
        { rotulo: "Complemento / Observações", valor: texto(payload.observacao) },
      ]),
    },
  ];

  return blocos.filter((b) => b.campos.length > 0);
}

/**
 * A ficha inteira em texto, para o botão "Copiar a ficha".
 *
 * Um campo por linha, `Rótulo: valor`, bloco separado por linha em branco. É o
 * formato que cola legível em qualquer lugar — e-mail, bloco de notas, o campo
 * de observação do próprio painel.
 */
export function fichaEmTexto(blocos: readonly BlocoDaFicha[]): string {
  return blocos
    .map((b) => [b.titulo, ...b.campos.map((c) => `${c.rotulo}: ${c.valor}`)].join("\n"))
    .join("\n\n");
}

/**
 * O CONTEXTO do pedido — quem pediu. Fica FORA dos blocos de propósito: nada
 * daqui se digita no painel, e nada daqui pode ir para a área de transferência
 * junto com os campos.
 *
 * O valor cotado NÃO mora aqui nem nos blocos. Ele é a linha mais perigosa da
 * tela — **não** é o preço a cobrar (ADR-0007: a API cota R$ 1,00 para qualquer
 * trajeto e a entrega real do painel custou R$ 9,99), e o painel calcula o dele
 * ao salvar. Entre campos copiáveis, alguém acabaria colando preço de cotação
 * num pedido real. Quem o desenha é a tela, rotulado pelo que é e com a hora
 * (I-5), fora de tudo que se copia.
 *
 * A hora em que o CLIENTE confirmou também não está aqui, e isso é falta
 * medida, não esquecimento: a SPEC-05 §3 pede essa linha e `delivery_requests`
 * não guarda esse carimbo — tem `confirm_requested_at` (quando o resumo saiu),
 * não o instante do SIM. Aproximar por `updated_at` seria inventar um fato num
 * documento de operação (P-03). Quem precisa do SIM exato abre a conversa, que
 * a tela linka.
 */
export interface LinhaDeContexto {
  readonly rotulo: string;
  readonly valor: string;
}

export function contextoDoPedido(p: PedidoParaFicha): LinhaDeContexto[] {
  const linhas: LinhaDeContexto[] = [{ rotulo: "Cliente", valor: texto(p.cliente) }];
  const contato = texto(p.contato);
  if (contato !== "") linhas.push({ rotulo: "Contato", valor: contato });
  return linhas.filter((l) => l.valor !== "");
}
