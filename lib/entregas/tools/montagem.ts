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
 * Palavras que denunciam COMPLEMENTO, não bairro.
 *
 * Sem esta lista, `"981, casa 3 - Itaoca"` e `"10, Centro, Caucaia"` são
 * indistinguíveis: os dois têm duas partes depois do número. A primeira tem
 * complemento e bairro; a segunda, bairro e cidade. Decidir pela POSIÇÃO
 * sozinha erra um dos dois, e errar põe "CASA 3" no campo do bairro.
 */
const PISTAS_DE_COMPLEMENTO = [
  "casa", "apto", "apartamento", "ap", "bloco", "bl", "quadra", "qd", "lote",
  "lt", "sala", "loja", "fundos", "andar", "conjunto", "cj", "galpao", "galpão",
  "box", "sobrado", "anexo", "ap.", "apt",
];

function ehComplemento(parte: string): boolean {
  const p = parte.toLowerCase().trim();
  if (p === "") return false;
  if (PISTAS_DE_COMPLEMENTO.some((h) => new RegExp(`(^| )${h}( |$|\\.|\\d)`).test(p))) return true;
  // Pedaço com dígito depois do número já é complemento: bairro de Fortaleza
  // não tem número no nome.
  return /\d/.test(p);
}

export interface PartesDoEndereco {
  readonly rua: string;
  readonly numero: string;
  readonly complemento: string;
  readonly bairro: string;
  readonly cidade: string;
  readonly estado: string;
}

/**
 * LÊ o endereço, em vez de contar vírgulas.
 *
 * ─── Por que isto substituiu a contagem (medido em 01/11/2026) ─────────────
 *
 * A versão anterior exigia três pedaços separados por VÍRGULA. Medido em sete
 * endereços reais desta operação: **três falhavam e dois passavam com os
 * campos trocados.**
 *
 *     "Silveira Filho, 371 - Jóquei Clube"      -> falhava (bairro por travessão)
 *     "Av. Beira Mar 1000 Meireles"             -> falhava (sem vírgula nenhuma)
 *     "Rua Raimundo Resende, 55 - Dionísio…"    -> falhava
 *     "Dom Carloto Távora, 981, casa 3 - Itaoca" -> bairro virava "CASA 3 - ITAOCA"
 *
 * O primeiro aconteceu numa conversa real: o cliente deu o bairro com
 * travessão, a agente perguntou o bairro de novo, ele respondeu "esse é o
 * endereço correto", e ela chegou a perguntar se o endereço "tem número" — um
 * endereço que tinha 371. Ela não sabia O QUE faltava, porque a checagem só
 * dizia "o endereço não serve".
 *
 * ─── Como lê ───────────────────────────────────────────────────────────────
 *
 * Vírgula e travessão separam igual; depois procura-se O NÚMERO. O que vem
 * antes é a rua, o que vem depois é bairro, cidade e estado — pulando os
 * pedaços que são COMPLEMENTO (ver `PISTAS_DE_COMPLEMENTO`). Sem número ou sem
 * bairro, devolve `null`: é o que vira pergunta fechada ao cliente, em vez de
 * uma cotação de km zero.
 */
export function partesDoEndereco(texto: string): PartesDoEndereco | null {
  const bruto = (texto ?? "").trim();
  if (bruto === "") return null;

  // Vírgula e travessão valem o mesmo. O travessão só separa quando tem espaço
  // de um lado: "Rua Tenente-Coronel" é um nome, não duas partes.
  let partes = bruto
    .split(/\s*,\s*|\s+-\s+|\s+–\s+/)
    .map((p) => p.trim())
    .filter((p) => p !== "");

  // O número pode vir GRUDADO na rua, com ou sem separadores depois:
  // "Av. Beira Mar 1000 Meireles" e "Dom Carloto Távora 981 casa 3 - Itaoca".
  // Quando nenhum pedaço COMEÇA por número, quebra-se o primeiro em volta do
  // número que ele carrega.
  if (!partes.some((p) => /^\d+[A-Za-z]?\b/.test(p))) {
    const m = /^(.*?\S)\s+(\d+[A-Za-z]?)(?:\s+(\S.*))?$/.exec(partes[0]!);
    if (m) {
      partes = [m[1]!, m[2]!, ...(m[3] ? [m[3]] : []), ...partes.slice(1)];
    }
  }

  const iNumero = partes.findIndex((p) => /^\d+[A-Za-z]?\b/.test(p));
  if (iNumero <= 0) return null; // sem número, ou número sem rua antes

  // O pedaço do número pode trazer o complemento grudado: "981 casa 3".
  const mNum = /^(\d+[A-Za-z]?)\s*(.*)$/.exec(partes[iNumero]!)!;
  const numero = mNum[1]!;
  const grudado = (mNum[2] ?? "").trim();

  const depois = partes.slice(iNumero + 1);
  const complementos = grudado === "" ? [] : [grudado];
  const resto: string[] = [];
  for (const p of depois) {
    if (resto.length === 0 && ehComplemento(p)) complementos.push(p);
    else resto.push(p);
  }
  if (resto.length === 0) return null; // sem bairro

  return {
    rua: partes.slice(0, iNumero).join(" ").trim(),
    numero,
    complemento: complementos.join(" ").trim(),
    bairro: resto[0]!,
    cidade: resto[1] ?? "",
    estado: resto[2] ?? "",
  };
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
  return partesDoEndereco(texto) !== null;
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
  const semAcento = (t: string) =>
    t
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toUpperCase()
      .trim();

  const p = partesDoEndereco(texto);
  // Sem leitura possível, manda o texto normalizado e deixa a API decidir: a
  // cotação já é barrada antes por `enderecoServeParaCotar`, e engolir o
  // endereço aqui seria pior que mandá-lo cru.
  if (!p) return semAcento(texto).replace(/\s*,\s*/g, ",");

  // O complemento viaja junto do NÚMERO. É onde ele já ia quando o endereço
  // vinha todo por vírgulas ("981 CASA 3"), e a transportadora geocodificou
  // certo — medido em 01/11/2026. A API não tem campo próprio para ele.
  const numero = [p.numero, p.complemento].filter((x) => x !== "").join(" ");
  return [
    semAcento(p.rua),
    semAcento(numero),
    semAcento(p.bairro),
    semAcento(p.cidade) || CIDADE_PADRAO,
    semAcento(p.estado) || ESTADO_PADRAO,
  ].join(",");
}
