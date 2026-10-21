/**
 * O veredito sobre a resposta da API (SPEC-03 §7, ADR-0006).
 *
 * Módulo PURO: recebe texto, devolve veredito. Não grava, não decide estado.
 *
 * ─── A regra que organiza tudo aqui ─────────────────────────────────────────
 *
 * **HTTP 200 não quer dizer nada**, e isto é medido (referência §7.1): na
 * sondagem de 20/10/2026 TODAS as respostas vieram 200, inclusive
 * `{"msg":["Chave da empresa invalida!"]}`. Sucesso e erro usam o MESMO
 * envelope. Quem decide é `msg`.
 *
 * Um Gateway que tratasse `response.ok` como sucesso diria "entrega criada"
 * para uma recusa de credencial. É por isso que o status HTTP nem entra nas
 * funções deste arquivo: ele não é insumo do veredito.
 */

/** O que uma resposta pode ser. Três, e não duas — a terceira é o ponto. */
export type Veredito<T> =
  /** A API afirmou o que esperávamos, na forma que esperávamos. */
  | { readonly tipo: "ok"; readonly dados: T }
  /** A API respondeu no envelope conhecido, dizendo outra coisa que não "OK". */
  | { readonly tipo: "erro_declarado"; readonly mensagem: string }
  /** Não foi possível entender. NUNCA tratar como recusa — ver `estadoAposSolicitar`. */
  | { readonly tipo: "nao_entendido"; readonly motivo: string };

/** O envelope comum: `{"msg":[...]}`, com ou sem `dados`/`cod`. */
interface Envelope {
  msg?: unknown;
  dados?: unknown;
  cod?: unknown;
}

function lerEnvelope(corpoBruto: string): Envelope | null {
  try {
    const valor: unknown = JSON.parse(corpoBruto);
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return null;
    return valor as Envelope;
  } catch {
    return null;
  }
}

/** `msg` é array de texto (referência §3). Primeira posição é o veredito. */
function primeiraMensagem(envelope: Envelope): string | null {
  const { msg } = envelope;
  if (!Array.isArray(msg) || msg.length === 0) return null;
  const primeira = msg[0];
  return typeof primeira === "string" ? primeira : null;
}

function dizOk(envelope: Envelope): boolean {
  return primeiraMensagem(envelope)?.trim().toUpperCase() === "OK";
}

/* ── solicitar ─────────────────────────────────────────────────────────────── */

export interface SolicitarOk {
  /** Normalizado para TEXTO: a doc mostra `cod` sem aspas na saída e com aspas na entrada do `consultar`. */
  readonly cod: string;
}

/**
 * Vira `ok` só com as quatro condições juntas (SPEC-03 §7): corpo é JSON, `msg`
 * contém "OK", `cod` presente e não vazio, normalizado para texto.
 */
export function lerSolicitar(corpoBruto: string): Veredito<SolicitarOk> {
  const envelope = lerEnvelope(corpoBruto);
  if (!envelope) return { tipo: "nao_entendido", motivo: "corpo não é objeto JSON" };

  const mensagem = primeiraMensagem(envelope);
  if (mensagem === null) return { tipo: "nao_entendido", motivo: "sem msg legível" };
  if (!dizOk(envelope)) return { tipo: "erro_declarado", mensagem };

  const cod = envelope.cod;
  if (typeof cod !== "string" && typeof cod !== "number") {
    return { tipo: "nao_entendido", motivo: "msg OK sem cod" };
  }
  const texto = String(cod).trim();
  if (texto === "") return { tipo: "nao_entendido", motivo: "cod vazio" };
  return { tipo: "ok", dados: { cod: texto } };
}

/**
 * O mapeamento de estado depois de um `solicitar` — e a razão de ele existir
 * como função nomeada em vez de um `if` espalhado.
 *
 * **`REJEITADO` não é alcançável, de propósito** (ADR-0006). Sabemos o envelope
 * do erro, mas NÃO sabemos se um erro de negócio ocorre antes ou depois de a
 * entrega ser criada — a documentação não descreve caminho de falha nenhum, e a
 * sondagem só alcançou o erro de credencial, que é anterior a tudo.
 *
 * Chamar de `REJEITADO` o que pode ter criado uma entrega é exatamente o erro
 * que I-3 existe para impedir: alguém veria "rejeitado", pediria de novo, e
 * haveria duas entregas. `INCERTO` custa uma conferência humana; o outro custa
 * uma entrega duplicada e a confiança do cliente.
 *
 * Volta a existir quando um formato de recusa for provado — por ADR, com o caso
 * medido, nunca por dedução.
 */
export function estadoAposSolicitar(veredito: Veredito<SolicitarOk>): "CRIADO" | "INCERTO" {
  return veredito.tipo === "ok" ? "CRIADO" : "INCERTO";
}

/* ── consultar ─────────────────────────────────────────────────────────────── */

export interface ConsultarOk {
  readonly codigo: string;
  /**
   * O valor CRU, como veio. Guardado para auditoria e NUNCA traduzido ao
   * cliente: a documentação mostra um único valor (`"C"`) sem dizer o que é, e
   * inventar significado é o que P-03 proíbe por nome (I-5).
   */
  readonly statusCru: string | null;
  readonly temRecibo: boolean;
}

/**
 * Leitura válida quando: corpo é JSON, `msg` contém "OK" e `dados.codigo` BATE
 * com o código consultado. Código diferente do pedido é descartado — é barato
 * de conferir e fecha a porta para resposta trocada.
 */
export function lerConsultar(corpoBruto: string, codigoPedido: string): Veredito<ConsultarOk> {
  const envelope = lerEnvelope(corpoBruto);
  if (!envelope) return { tipo: "nao_entendido", motivo: "corpo não é objeto JSON" };

  const mensagem = primeiraMensagem(envelope);
  if (mensagem === null) return { tipo: "nao_entendido", motivo: "sem msg legível" };
  if (!dizOk(envelope)) return { tipo: "erro_declarado", mensagem };

  const dados = envelope.dados;
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
    return { tipo: "nao_entendido", motivo: "msg OK sem dados" };
  }
  const linha = dados as Record<string, unknown>;
  const codigo = linha.codigo;
  if (typeof codigo !== "string" && typeof codigo !== "number") {
    return { tipo: "nao_entendido", motivo: "dados sem codigo" };
  }
  if (String(codigo).trim() !== codigoPedido.trim()) {
    return { tipo: "nao_entendido", motivo: "codigo devolvido difere do consultado" };
  }
  const status = linha.status;
  return {
    tipo: "ok",
    dados: {
      codigo: String(codigo).trim(),
      statusCru: typeof status === "string" ? status : null,
      temRecibo: Boolean(linha.data_recibo) && Boolean(linha.hora_recibo),
    },
  };
}

/**
 * **Nenhum valor de `status` vira frase ao cliente** — nem o `"C"` do exemplo.
 *
 * Existe como função para ter um lugar único onde a regra é cobrada por teste
 * (T-28) e um lugar único para mudar quando a Unionsystem mandar a tabela.
 */
export function statusEhNarravel(_statusCru: string | null): false {
  return false;
}

/* ── consultar_valores ─────────────────────────────────────────────────────── */

/**
 * Não há esquema, porque não há retorno documentado (referência §5) e a sondagem
 * esbarrou na credencial antes de ver um sucesso.
 *
 * A função existe assim mesmo, e devolve sempre "sem esquema", por dois motivos:
 * o corpo bruto ainda precisa ser REGISTRADO (é assim que o formato vira [Obs]
 * com prova em vez de boato), e o lugar de ligar o esquema quando ele existir
 * precisa ser óbvio e único.
 *
 * Enquanto for assim, `cotar` não grava `quote` e a solicitação não chega a
 * `COTADO`: o cliente vai à Central (ADR-0006).
 */
export function lerConsultarValores(corpoBruto: string): Veredito<never> {
  const envelope = lerEnvelope(corpoBruto);
  if (envelope && !dizOk(envelope)) {
    const mensagem = primeiraMensagem(envelope);
    if (mensagem !== null) return { tipo: "erro_declarado", mensagem };
  }
  return {
    tipo: "nao_entendido",
    motivo: "retorno de consultar_valores não documentado — sem esquema para validar",
  };
}
