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
  /** A letra crua (`"A"`, `"C"`…). Guardada para auditoria, nunca mostrada. */
  readonly statusCru: string | null;
  /**
   * ⭐ **O status POR EXTENSO, dito pela própria API** (`descstatus`).
   *
   * Medido em 21/10/2026: a resposta real traz `"status":"A"` E
   * `"descstatus":"Solicitado"`. A documentação não menciona este campo, e por
   * isso o módulo nasceu sem poder narrar andamento nenhum.
   *
   * Repassar este texto **não é inventar**: é exatamente o que I-5 autoriza —
   * dizer o que a API provou. O que continua proibido é traduzir a LETRA por
   * conta própria, que é adivinhação.
   */
  readonly statusPorExtenso: string | null;
  /** O valor REAL da entrega, em centavos. É o que a Jura cobra. */
  readonly valorCentavos: number | null;
  readonly km: number | null;
  readonly temRecibo: boolean;
  /** Nome do entregador quando já atribuído. Posição e prazo a API não dá. */
  readonly nomeDoMotoboy: string | null;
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
  const texto = (valor: unknown) =>
    typeof valor === "string" && valor.trim() !== "" ? valor.trim() : null;
  const kmBruto = Number(linha.km);

  return {
    tipo: "ok",
    dados: {
      codigo: String(codigo).trim(),
      statusCru: texto(linha.status),
      statusPorExtenso: texto(linha.descstatus),
      valorCentavos: valorEmCentavos(linha.valor),
      km: Number.isFinite(kmBruto) && kmBruto > 0 ? kmBruto : null,
      temRecibo: Boolean(linha.data_recibo) && Boolean(linha.hora_recibo),
      nomeDoMotoboy: texto(linha.nomemotoboy),
    },
  };
}

/**
 * O que a agente pode dizer ao cliente sobre o andamento.
 *
 * ─── Esta regra VIROU, e a volta está escrita porque ela importa ────────────
 *
 * Até 21/10/2026 a resposta era **sempre `null`**: a documentação só mostrava
 * `"status":"C"`, sem dizer o que a letra significava, e traduzi-la por
 * conta própria é o que P-03 proíbe. A ADR-0006 registrou isso.
 *
 * A medição contra a instância da Jura mostrou que a API devolve **também**
 * `descstatus`, o nome por extenso. Repassar o que a API escreveu não é
 * inventar — é o que I-5 pede. O que segue proibido é traduzir a LETRA sozinha.
 *
 * Por isso a função recebe a RESPOSTA, não a letra: quem só tem a letra não
 * tem o que dizer, e o tipo garante isso.
 */
export function andamentoNarravel(dados: ConsultarOk): string | null {
  return dados.statusPorExtenso;
}

/* ── consultar_valores ─────────────────────────────────────────────────────── */

/** Um veículo e o preço dele, como a API devolve (medido — referência §7.4). */
export interface ItemDeCotacao {
  /** O texto cru da API: `moto`, `passeio`, `utilitatio`. */
  readonly tipo: string;
  /** O código da SPEC (`M`/`U`), ou `null` para tipo fora do piloto. */
  readonly veiculo: "M" | "U" | null;
  readonly valorCentavos: number;
  /**
   * O retorno (a volta), em CENTAVOS.
   *
   * ─── Por que não é `Number(item.retorno)` ──────────────────────────────────
   *
   * **A API mudou a representação deste campo entre duas medições do MESMO
   * endpoint** (referência §7.4): em 21/10/2026 veio o número `0`; em
   * 24/10/2026, o texto `"0,00"` — com VÍRGULA. `Number("0,00")` é `NaN`, e o
   * `|| 0` que estava aqui o mascarava: o zero saía certo por acidente e
   * qualquer valor real (`"5,00"`) sairia **zero em silêncio**.
   *
   * É o mesmo defeito do `"9.990"` de três casas, na mesma família de campos:
   * confiar na forma que a API devolveu na última vez que se olhou. Por isso
   * passa por `valorEmCentavos`, que aceita ponto e vírgula.
   */
  readonly retornoCentavos: number;
}

export interface CotacaoOk {
  /** Sempre > 0: `km = 0` é recusado antes de chegar aqui. Ver `lerConsultarValores`. */
  readonly km: number;
  readonly itens: readonly ItemDeCotacao[];
}

/**
 * `"1.00"` → `100`; `"9.990"` → `999`. Sem passar por float.
 *
 * ─── Por que TRÊS casas, e não duas ─────────────────────────────────────────
 *
 * A primeira versão aceitava até duas casas, porque `consultar_valores` devolve
 * `"1.00"`. **Medido em 21/10/2026: o `consultar` devolve `"9.990"` — três
 * casas** —, e aquele regex o RECUSAVA. Em produção, todo valor real de entrega
 * teria chegado como ilegível, e o pedido iria para a Central sem motivo
 * aparente. Dois endpoints da mesma API, duas precisões.
 *
 * ─── Por que o ponto é decimal, e isto não é suposição ──────────────────────
 *
 * `"9.990"` poderia ser nove mil novecentos e noventa, se o ponto fosse
 * separador de milhar. Não é: o painel mostra **R$ 9,99** para a MESMA entrega
 * (referência §7.5.1), e o `km` da mesma resposta vem `"3.800"` — 3,8 km, não
 * 3.800 km, numa corrida dentro de Fortaleza. As duas leituras se confirmam.
 *
 * `parseFloat(x) * 100` continua fora: `"0.07" * 100` dá `7.000000000000001`.
 * A terceira casa é sub-centavo e é arredondada, não descartada.
 */
export function valorEmCentavos(bruto: unknown): number | null {
  const texto = typeof bruto === "number" ? String(bruto) : bruto;
  if (typeof texto !== "string") return null;
  const casado = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(texto.trim());
  if (!casado) return null;
  const milesimos = Number(casado[1]) * 1000 + Number((casado[2] ?? "").padEnd(3, "0"));
  return Math.round(milesimos / 10);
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
      retornoCentavos: valorEmCentavos(item.retorno) ?? 0,
    });
  }

  return { tipo: "ok", dados: { km, itens } };
}

/** O item do veículo pedido, ou `null` se a cotação não o trouxe. */
export function itemDoVeiculo(cotacao: CotacaoOk, veiculo: "M" | "U"): ItemDeCotacao | null {
  return cotacao.itens.find((i) => i.veiculo === veiculo) ?? null;
}
