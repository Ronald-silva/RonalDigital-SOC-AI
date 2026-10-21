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

/** Um veículo e o preço dele, como a API devolve (medido — referência §7.4). */
export interface ItemDeCotacao {
  /** O texto cru da API: `moto`, `passeio`, `utilitatio`. */
  readonly tipo: string;
  /** O código da SPEC (`M`/`U`), ou `null` para tipo fora do piloto. */
  readonly veiculo: "M" | "U" | null;
  readonly valorCentavos: number;
  readonly retorno: number;
}

export interface CotacaoOk {
  /** Sempre > 0: `km = 0` é recusado antes de chegar aqui. Ver `lerConsultarValores`. */
  readonly km: number;
  readonly itens: readonly ItemDeCotacao[];
}

/**
 * `"1.00"` → `100`, sem passar por float.
 *
 * `parseFloat(x) * 100` erra: `"0.07" * 100` dá `7.000000000000001`. Dinheiro
 * não tolera isso, e a doutrina do repositório guarda valor em centavos
 * inteiros justamente para não depender de arredondamento.
 *
 * Só o ponto foi observado como separador; a vírgula é aceita por robustez, e
 * qualquer outra forma é recusada em vez de adivinhada.
 */
export function valorEmCentavos(bruto: unknown): number | null {
  const texto = typeof bruto === "number" ? String(bruto) : bruto;
  if (typeof texto !== "string") return null;
  const casado = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(texto.trim());
  if (!casado) return null;
  return Number(casado[1]) * 100 + Number((casado[2] ?? "").padEnd(2, "0"));
}

/**
 * O tipo da API vira o código de veículo da SPEC.
 *
 * **`utilitatio` está escrito errado na API** (medido em 21/10/2026, versão
 * 2.1.39). Aceitamos as duas grafias: se a Unionsystem corrigir o erro, um
 * código que só conhecesse a grafia errada pararia de reconhecer o utilitário —
 * e pararia em silêncio, escolhendo outro veículo ou nenhum.
 *
 * `passeio` existe na resposta e não é do piloto (SPEC-00 §1): vira `null`, e
 * fica visível na cotação em vez de ser descartado sem registro.
 */
export function veiculoDoTipo(tipo: string): "M" | "U" | null {
  const limpo = tipo.trim().toLowerCase();
  if (limpo === "moto") return "M";
  if (limpo === "utilitario" || limpo === "utilitatio") return "U";
  return null;
}

/**
 * A cotação (medido — referência §7.4).
 *
 * ─── A trava do `km` é o ponto deste arquivo ────────────────────────────────
 *
 * **Endereço que não existe NÃO dá erro nesta API.** Medido em 21/10/2026: dois
 * endereços inventados devolveram `HTTP 200`, `msg: ["OK"]`, o mesmo preço — e
 * `km: "0"`. Nada na resposta diz "não encontrei"; o único sinal é a distância
 * zerada.
 *
 * Sem esta trava, o agente cotaria um endereço inexistente, o cliente diria SIM,
 * e a entrega seria criada para lugar nenhum — com motoboy deslocado e cobrança
 * emitida. Por isso `km <= 0` é recusa, e não um aviso.
 *
 * `cod` aqui vale `1` e **não é código de entrega** — no `solicitar` ele é o
 * número da entrega criada. Ler `cod` genericamente nas duas gravaria "1" como
 * número de entrega, então esta função o ignora por completo.
 */
export function lerConsultarValores(corpoBruto: string): Veredito<CotacaoOk> {
  const envelope = lerEnvelope(corpoBruto);
  if (!envelope) return { tipo: "nao_entendido", motivo: "corpo não é objeto JSON" };

  const mensagem = primeiraMensagem(envelope);
  if (mensagem === null) return { tipo: "nao_entendido", motivo: "sem msg legível" };
  if (!dizOk(envelope)) return { tipo: "erro_declarado", mensagem };

  const dados = envelope.dados;
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
    return { tipo: "nao_entendido", motivo: "msg OK sem dados" };
  }
  const bloco = dados as Record<string, unknown>;

  const km = Number(bloco.km);
  if (!Number.isFinite(km)) return { tipo: "nao_entendido", motivo: "km ilegível" };
  if (km <= 0) {
    return {
      tipo: "nao_entendido",
      motivo: "km zero — a API não localizou o endereço, e responde OK assim mesmo",
    };
  }

  if (!Array.isArray(bloco.itens) || bloco.itens.length === 0) {
    return { tipo: "nao_entendido", motivo: "cotação sem itens" };
  }

  const itens: ItemDeCotacao[] = [];
  for (const cru of bloco.itens) {
    if (!cru || typeof cru !== "object") {
      return { tipo: "nao_entendido", motivo: "item de cotação não é objeto" };
    }
    const item = cru as Record<string, unknown>;
    const tipo = typeof item.tipo === "string" ? item.tipo : null;
    const valorCentavos = valorEmCentavos(item.valor);
    if (tipo === null || valorCentavos === null) {
      return { tipo: "nao_entendido", motivo: "item sem tipo ou com valor ilegível" };
    }
    itens.push({
      tipo,
      veiculo: veiculoDoTipo(tipo),
      valorCentavos,
      retorno: Number(item.retorno) || 0,
    });
  }

  return { tipo: "ok", dados: { km, itens } };
}

/** O item do veículo pedido, ou `null` se a cotação não o trouxe. */
export function itemDoVeiculo(cotacao: CotacaoOk, veiculo: "M" | "U"): ItemDeCotacao | null {
  return cotacao.itens.find((i) => i.veiculo === veiculo) ?? null;
}
