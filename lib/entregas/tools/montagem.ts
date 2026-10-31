/**
 * O que falta num pedido, e como o padrão da conta o completa (SPEC-01 §3).
 *
 * Módulo PURO: sem banco, sem rede. É aqui que mora a diferença entre "a agente
 * pergunta" e "a agente já sabe" — e cada campo que o padrão da conta preenche é
 * uma pergunta a menos numa conversa cuja meta é 2 mensagens (SPEC-01 §1).
 */
import type { PayloadDeEntrega } from "../estados";
import type { LimitesDaConta } from "../limites";

/** Cidade e estado assumidos quando o texto não disser outro (SPEC-01 §3). */
export const CIDADE_PADRAO = "FORTALEZA";
export const ESTADO_PADRAO = "CEARA";

/** O piloto é moto, fixo em código — não é campo de tool (SPEC-04 §5.1). */
export const VEICULO_DO_PILOTO = "M";

export interface PedidoDoCliente {
  readonly endereco_entrega?: string;
  readonly responsavel_entrega?: string;
  readonly endereco_coleta?: string;
  readonly responsavel_coleta?: string;
  readonly observacao?: string;
  readonly descricao?: string;
}

function vazio(valor: unknown): boolean {
  return typeof valor !== "string" || valor.trim() === "";
}

/**
 * Os campos do pedido que são do CLIENTE — os que `mesclarPedido` carrega de
 * uma chamada para a outra.
 *
 * `veiculo` fica DE FORA de propósito: ele é fixo em código (SPEC-04 §5.1) e
 * não é campo de tool. Uma mescla genérica, varrendo as chaves do payload
 * gravado, o traria de volta como se o cliente o tivesse escolhido.
 */
const CAMPOS_DO_CLIENTE = [
  "endereco_entrega",
  "responsavel_entrega",
  "endereco_coleta",
  "responsavel_coleta",
  "observacao",
  "descricao",
] as const satisfies readonly (keyof PedidoDoCliente)[];

export type CampoDoCliente = (typeof CAMPOS_DO_CLIENTE)[number];

/**
 * Cerca de compilação: campo novo em `PedidoDoCliente` que não entre na lista
 * acima quebra o `typecheck` aqui, em vez de ser perdido em silêncio na
 * primeira correção do cliente — que é exatamente o defeito que a mescla
 * conserta.
 */
type CampoForaDaMescla = Exclude<keyof PedidoDoCliente, (typeof CAMPOS_DO_CLIENTE)[number]>;
const _TODO_CAMPO_ESTA_NA_MESCLA: CampoForaDaMescla extends never ? true : never = true;
void _TODO_CAMPO_ESTA_NA_MESCLA;

/**
 * O que o cliente já tinha dito, com o que ele acabou de dizer por cima.
 *
 * ─── Por que isto existe (medido, não suposto) ──────────────────────────────
 *
 * `rascunhar` monta o payload a partir da ENTRADA e o regrava inteiro. A
 * descrição da tool pede ao modelo que reenvie tudo a cada chamada — e o
 * modelo não faz isso. Medido em 25/10/2026 nas 24 chamadas REAIS registradas
 * em `api_audit_log` (4 conversas de WhatsApp): ele manda **só o campo que
 * acabou de aprender**, uma de cada vez — `{"responsavel_entrega":"aline"}`,
 * sozinho. Cada chamada dessas apagava o que a anterior havia gravado.
 *
 * Os quatro campos obrigatórios se recuperavam por acidente, porque `falta`
 * reclamava até o modelo reenviar tudo. `observacao`, `descricao` e todo campo
 * que o padrão da conta completa **não aparecem em `falta`**: a perda deles era
 * silenciosa. Medido na ponta — um "frágil, ligar ao chegar" sumia, e um
 * endereço de coleta próprio voltava para o `retirada_padrao` da conta sem que
 * nada na resposta dissesse ao modelo que havia mudado.
 *
 * Isto é a Regra Zero do prompt (SPEC-01 §5) aplicada ao servidor: o rascunho
 * mora no banco justamente porque estado em conversa é estado que o modelo
 * inventa. Exigir que ele reenvie tudo devolvia a ele a guarda do estado.
 *
 * ─── Em branco é "não disse agora", nunca "apague" ──────────────────────────
 *
 * Nas 24 chamadas medidas, NENHUMA trouxe campo vazio: o modelo manda o que
 * aprendeu. Então tratar branco como apagamento não serviria a nenhum caminho
 * real, e abriria um em que um modelo desleixado destrói dado que o cliente
 * ditou. Para trocar um campo, manda-se o valor novo.
 */
export function mesclarPedido(
  gravado: Readonly<Record<string, unknown>> | null | undefined,
  dito: PedidoDoCliente,
): PedidoDoCliente {
  const pedido: Record<string, string> = {};
  for (const campo of CAMPOS_DO_CLIENTE) {
    const novo = dito[campo];
    const velho = gravado?.[campo];
    if (!vazio(novo)) pedido[campo] = novo as string;
    else if (!vazio(velho)) pedido[campo] = velho as string;
  }
  return pedido;
}

/**
 * Os campos JÁ PREENCHIDOS que esta chamada troca por outro valor.
 *
 * ─── Por que isto existe (medido em 31/10/2026) ─────────────────────────────
 *
 * O cliente pede DUAS entregas na mesma mensagem. A tool recebe a segunda, e o
 * primeiro pedido some: é um pedido em montagem por conversa (SPEC-02 §2), e
 * `rascunhar` não tem como dizer "este é um pedido NOVO".
 *
 * A perda é anterior à mescla, e nos dois casos o pedido 1 sumia calado. Mas
 * ANTES da mescla o caso em que a segunda entrega repete a coleta ficava
 * BARULHENTO — o campo não reenviado zerava e `falta` reclamava. DEPOIS dela
 * virou silêncio: coleta do pedido 1, entrega e destinatário do pedido 2,
 * `falta: []`, pronto para cotar. Um pedido que ninguém fez.
 *
 * Medido nos dois sentidos, sabotando a mescla. Restaurar o sinal é consertar o
 * que a mescla calou — não é a solução do problema de fundo, que é a conversa
 * só caber um pedido por vez e pede decisão de desenho.
 *
 * Completar campo VAZIO não é troca: isso é a construção progressiva normal, e
 * acontece em todo pedido. Só conta substituir valor por valor DIFERENTE.
 */
export function camposTrocados(
  gravado: Readonly<Record<string, unknown>> | null | undefined,
  dito: PedidoDoCliente,
): CampoDoCliente[] {
  const trocados: CampoDoCliente[] = [];
  for (const campo of CAMPOS_DO_CLIENTE) {
    const novo = dito[campo];
    const velho = gravado?.[campo];
    if (vazio(novo) || vazio(velho)) continue;
    if (String(novo).trim() !== String(velho).trim()) trocados.push(campo);
  }
  return trocados.sort();
}

/** Os campos que a agente precisa ter para cotar. */
export const OBRIGATORIOS = [
  "endereco_coleta",
  "endereco_entrega",
  "responsavel_coleta",
  "responsavel_entrega",
] as const;

export type CampoObrigatorio = (typeof OBRIGATORIOS)[number];

export interface Montagem {
  readonly payload: PayloadDeEntrega;
  /** Vazio quer dizer pronto para cotar. */
  readonly faltando: readonly CampoObrigatorio[];
}

/**
 * Um endereço serve para cotar quando tem rua, número e bairro.
 *
 * A API aceita qualquer texto e **não reclama** de endereço inexistente — ela
 * responde `OK` com `km: 0` (referência §7.4). Então conferir aqui não é
 * preciosismo: é a única checagem que acontece ANTES de gastar uma chamada, e
 * ela transforma "cotei zero" numa pergunta fechada ao cliente (M4).
 *
 * Deliberadamente frouxa: exige 3 partes separadas por vírgula, com um número
 * entre elas. Exigir mais recusaria endereço válido escrito de outro jeito, e o
 * custo disso é alto — a agente perguntaria de novo algo que o cliente já disse.
 */
export function enderecoServeParaCotar(texto: string): boolean {
  const partes = texto
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "");
  if (partes.length < 3) return false;
  return partes.some((p) => /\d/.test(p));
}

/**
 * Completa o pedido com o padrão da conta e diz o que ainda falta.
 *
 * `responsavel_coleta` tem uma cadeia própria: o que o cliente disse, depois o
 * nome de quem escreve, depois o padrão da conta. A SPEC-01 §3 diz que ele
 * **nunca** é perguntado — aparece no resumo para correção —, e é por isso que
 * o nome do contato entra: sem ele, um campo que não se pergunta ficaria
 * faltando para sempre e travaria a cotação.
 */
export function montar(
  pedido: PedidoDoCliente,
  limites: LimitesDaConta,
  nomeDoContato?: string | null,
): Montagem {
  const coleta = [pedido.endereco_coleta, limites.retirada_padrao].find((v) => !vazio(v));
  const respColeta = [
    pedido.responsavel_coleta,
    nomeDoContato,
    limites.responsavel_coleta_padrao,
  ].find((v) => !vazio(v));

  const payload: PayloadDeEntrega = {
    veiculo: VEICULO_DO_PILOTO,
    endereco_coleta: coleta?.trim() ?? "",
    endereco_entrega: pedido.endereco_entrega?.trim() ?? "",
    responsavel_coleta: respColeta?.trim() ?? "",
    responsavel_entrega: pedido.responsavel_entrega?.trim() ?? "",
    observacao: pedido.observacao?.trim() ?? "",
    descricao: pedido.descricao?.trim() ?? "",
  };

  const faltando = OBRIGATORIOS.filter((campo) => {
    const valor = payload[campo];
    if (vazio(valor)) return true;
    // Endereço presente mas incompleto conta como faltando: é o que produz a
    // pergunta fechada em vez de uma cotação de km zero.
    if (campo.startsWith("endereco_")) return !enderecoServeParaCotar(String(valor));
    return false;
  });

  return { payload, faltando };
}

/**
 * O endereço como a API quer: `RUA,NUMERO,BAIRRO,CIDADE,ESTADO` (referência §3).
 *
 * ─── Completa por POSIÇÃO, nunca por nome ───────────────────────────────────
 *
 * A primeira versão procurava o texto "FORTALEZA" e o acrescentava quando não o
 * achava. O teste pegou o defeito: `Rua X, 10, Centro, Caucaia` virava
 * `…,CAUCAIA,FORTALEZA,CEARA` — duas cidades, e o pedido iria para a errada.
 *
 * A SPEC-01 §3 diz "Fortaleza/CE **a menos que o texto diga outro**", e o
 * formato já define onde a cidade mora: a quarta parte. Então quem decide é a
 * CONTAGEM, e não uma lista de nomes de cidade que nunca estaria completa.
 */
export function enderecoParaApi(texto: string): string {
  const semAcento = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toUpperCase()
      .trim();

  const partes = texto
    .split(",")
    .map(semAcento)
    .filter((p) => p !== "");

  // 3 = rua, número, bairro → faltam cidade e estado.
  // 4 = + cidade (qualquer uma) → falta só o estado.
  // 5+ = completo; nada se acrescenta.
  if (partes.length === 3) partes.push(CIDADE_PADRAO, ESTADO_PADRAO);
  else if (partes.length === 4) partes.push(ESTADO_PADRAO);

  return partes.join(",");
}
