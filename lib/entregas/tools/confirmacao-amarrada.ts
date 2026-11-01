/**
 * As cinco condições de I-1, validadas em código (SPEC-00, SPEC-04 §5.4).
 *
 * ─── A fronteira que este arquivo guarda ────────────────────────────────────
 *
 * Deste lado, um cliente escreveu alguma coisa. Do outro, existe uma entrega
 * criada, um motoboy a caminho e uma cobrança emitida. Nada disso tem volta no
 * piloto — ele não implementa `cancelar` (SPEC-00 §1).
 *
 * Por isso as cinco condições são conferidas **todas**, em código, e nenhuma
 * delas é delegada ao modelo. O modelo entrega a mensagem crua; quem lê é
 * `lerSim`, e quem confere o resto é esta função.
 *
 * ─── Por que ler a conversa, e não só o estado ──────────────────────────────
 *
 * As condições 4 e 5 existem para o caso em que o banco diz
 * `AGUARDANDO_CONFIRMACAO` mas o resumo **nunca chegou ao cliente** — envio que
 * falhou, canal fora do ar, mensagem engolida. Sem elas, um "sim" dito sobre
 * outra coisa qualquer viraria uma entrega que o cliente não pediu, com o valor
 * que ele nunca viu.
 */
import { lerSim, type LeituraDoSim } from "../confirmacao";
import type { ConsultaDeEntregas } from "../estados";

export type MotivoDaRecusa =
  | "estado_errado"
  | "token_expirado"
  | "pedido_mudou"
  | "resumo_nao_saiu"
  | "endereco_nao_confere"
  | "sem_resposta_do_cliente"
  | "nao_e_sim"
  | "sim_ambiguo";

export type VereditoDaConfirmacao =
  | { readonly ok: true }
  | { readonly ok: false; readonly motivo: MotivoDaRecusa };

export interface EstadoDaConfirmacao {
  readonly state: string;
  readonly confirmExpiresAt: string | null;
  readonly payloadHashGravado: string;
  readonly payloadHashRecalculado: string;
}

/**
 * A mensagem enviada depois do pedido de confirmação **precisa conter o código
 * do pedido e o valor** — são os dois campos que o resumo M1 carrega, e são a
 * prova de que o cliente viu o que está autorizando.
 *
 * Procura o código em qualquer forma que o resumo use (`7`, `SOC-0007`) e o
 * valor pelos dígitos, não pela formatação: `R$ 12,50` e `12.50` são o mesmo
 * valor, e exigir uma grafia faria a prova depender de como o texto foi montado.
 */
/** O código do pedido, em qualquer das formas que o resumo usa (`7`, `SOC-0007`). */
export function resumoContemCodigo(texto: string, seq: number): boolean {
  return (
    new RegExp(`\\b${seq}\\b`).test(texto) ||
    texto.toUpperCase().includes(`SOC-${String(seq).padStart(4, "0")}`)
  );
}

export function resumoContemCodigoEValor(
  texto: string,
  seq: number,
  valorCentavos: number,
): boolean {
  const semPontuacao = texto.replace(/[.\s]/g, "");
  const temCodigo = resumoContemCodigo(texto, seq);

  const reais = Math.floor(valorCentavos / 100);
  const centavos = String(valorCentavos % 100).padStart(2, "0");
  const temValor =
    semPontuacao.includes(`${reais},${centavos}`) ||
    semPontuacao.includes(`${reais}.${centavos}`) ||
    semPontuacao.includes(`${reais}${centavos}`);

  return temCodigo && temValor;
}

/**
 * Os endereços do resumo são os do PEDIDO?
 *
 * ─── O caso que obrigou esta condição a existir (01/11/2026, com motoboy) ──
 *
 * O pedido guardava `"Dom carloro Távora, 981 casa 3, Itaoca"` — a digitação do
 * cliente — e o resumo que ele leu dizia `"Dom Carlos Távora"`. A agente
 * "corrigiu" o nome da rua **no texto da tela** e mandou o original à
 * transportadora. O cliente confirmou um endereço que nunca foi enviado, e a
 * entrega saiu.
 *
 * A condição 4 exigia só o CÓDIGO do pedido no resumo. Código igual, endereço
 * diferente: passava. **E é justamente o endereço que decide para onde o
 * motoboy vai** — o código não leva ninguém a lugar nenhum.
 *
 * ─── Por que comparar por TOKEN e não o texto inteiro ──────────────────────
 *
 * Exigir o texto literal reprovaria resumo CERTO: a agente escreve "Rua A, 100
 * - Aldeota" onde o pedido tem "Rua A, 100, Aldeota", muda caixa, tira acento,
 * põe emoji. Reprovar isso custaria a entrega de quem acertou.
 *
 * Então: normaliza (minúscula, sem acento, pontuação vira espaço) e exige que
 * cada pedaço SIGNIFICATIVO do endereço gravado apareça no resumo.
 *
 *  - **número** — fronteira de palavra. Sem isso, o `3` de "casa 3" valeria
 *    pelo `3` de "371", e trocar a casa passaria batido.
 *  - **palavra de 4 letras ou mais** — como substring. "carloro" não está em
 *    "carlos", e é esse o caso que esta condição existe para pegar.
 *  - **palavra curta** (`rua`, `av`, `dom`) — ignorada. Exigi-la reprovaria
 *    "Avenida" contra "Av.", que é o mesmo endereço escrito de outro jeito.
 *
 * Endereço vazio não exige nada: o pedido pode usar a retirada padrão da conta.
 */
function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function resumoContemOsEnderecos(
  texto: string,
  enderecos: { readonly coleta: string; readonly entrega: string },
): boolean {
  const resumo = normalizar(texto);
  const cabe = (endereco: string): boolean =>
    normalizar(endereco)
      .split(" ")
      .filter((t) => t !== "")
      .every((token) => {
        if (/^\d+$/.test(token)) return new RegExp(`(^| )${token}( |$)`).test(resumo);
        if (token.length >= 4) return resumo.includes(token);
        return true;
      });
  return cabe(enderecos.coleta) && cabe(enderecos.entrega);
}

export interface MensagemDaConversa {
  readonly direction: "inbound" | "outbound";
  readonly body: string;
  readonly em: string;
}

/**
 * As mensagens da conversa depois do pedido de confirmação, em ordem.
 *
 * `sent_at` quando existe, `created_at` quando não: uma mensagem de saída que
 * ainda não saiu não tem `sent_at`, e usá-lo sozinho a esconderia — o que
 * transformaria "o resumo não saiu" em "não há mensagem", dois diagnósticos
 * diferentes.
 */
const SQL_DEPOIS_DO_PEDIDO = `select direction, coalesce(body, '') as body,
       coalesce(sent_at, created_at) as em
  from public.messages
 where organization_id = $1 and conversation_id = $2
   and coalesce(sent_at, created_at) >= $3::timestamptz
 order by coalesce(sent_at, created_at) asc`;

export async function mensagensDepoisDoPedido(
  db: ConsultaDeEntregas,
  organizationId: string,
  conversationId: string,
  desde: string,
): Promise<MensagemDaConversa[]> {
  const { rows } = await db.query(SQL_DEPOIS_DO_PEDIDO, [organizationId, conversationId, desde]);
  return rows.map((l) => ({
    direction: l.direction === "inbound" ? "inbound" : "outbound",
    body: String(l.body ?? ""),
    em: String(l.em),
  }));
}

export interface EntradaDoVeredito {
  readonly estado: EstadoDaConfirmacao;
  readonly seq: number;
  readonly valorCentavos: number;
  readonly mensagens: readonly MensagemDaConversa[];
  readonly agora: Date;
  /**
   * O resumo precisa conter o VALOR, além do código?
   *
   * Só quando a conta divulga preço (ADR-0007). Com o preço retido, o cliente
   * autoriza o PEDIDO — endereços e quem recebe —, e exigir no resumo um número
   * que ela está proibida de dizer tornaria I-1 inalcançável: a confirmação
   * nunca passaria, e nenhuma entrega sairia.
   *
   * A prova de que o cliente viu o que autoriza continua de pé pelo código do
   * pedido, que o resumo carrega.
   */
  readonly exigeValorNoResumo: boolean;
  /**
   * Os endereços GRAVADOS no pedido. O resumo tem de mostrá-los — ver
   * `resumoContemOsEnderecos` e o caso de 01/11/2026 no cabeçalho dela.
   */
  readonly enderecos: { readonly coleta: string; readonly entrega: string };
}

/**
 * As cinco condições, na ordem em que falham mais barato.
 *
 * A ordem importa para o DIAGNÓSTICO, não para a segurança: todas precisam
 * valer. Mas recusar por estado antes de varrer a conversa dá ao agente o
 * motivo mais útil primeiro — "o pedido mudou" leva a um resumo novo, enquanto
 * "não é sim" leva a pedir um SIM claro.
 */
export function conferirConfirmacao(entrada: EntradaDoVeredito): VereditoDaConfirmacao {
  const { estado, mensagens, agora } = entrada;

  // 1. O estado.
  if (estado.state !== "AGUARDANDO_CONFIRMACAO") return { ok: false, motivo: "estado_errado" };

  // 2. O token de 10 minutos.
  if (!estado.confirmExpiresAt) return { ok: false, motivo: "token_expirado" };
  if (new Date(estado.confirmExpiresAt).getTime() <= agora.getTime()) {
    return { ok: false, motivo: "token_expirado" };
  }

  // 3. O pedido não mudou depois do resumo. Correção derruba o SIM: o cliente
  //    autorizou o que leu, não o que o pedido virou depois.
  if (estado.payloadHashGravado !== estado.payloadHashRecalculado) {
    return { ok: false, motivo: "pedido_mudou" };
  }

  // 4. O resumo SAIU, com código e valor. É a prova de que o cliente viu o que
  //    está autorizando — o banco dizer que pediu confirmação não basta.
  const indiceDoResumo = mensagens.findIndex(
    (m) =>
      m.direction === "outbound" &&
      (entrada.exigeValorNoResumo
        ? resumoContemCodigoEValor(m.body, entrada.seq, entrada.valorCentavos)
        : resumoContemCodigo(m.body, entrada.seq)),
  );
  if (indiceDoResumo === -1) return { ok: false, motivo: "resumo_nao_saiu" };

  // 4b. E o resumo mostrou OS ENDEREÇOS DO PEDIDO. O código prova que o cliente
  //     viu ALGUMA coisa sobre este pedido; o endereço é o que prova que ele viu
  //     PARA ONDE a entrega vai. Medido em 01/11/2026: resumo com o código certo
  //     e a rua trocada, confirmado pelo cliente, entrega criada para a outra.
  if (!resumoContemOsEnderecos(mensagens[indiceDoResumo]!.body, entrada.enderecos)) {
    return { ok: false, motivo: "endereco_nao_confere" };
  }

  // 5. E veio resposta DEPOIS dele. Só a ÚLTIMA conta: quem corrige e depois
  //    diz "sim" está confirmando a correção, não o resumo antigo.
  const depois = mensagens.slice(indiceDoResumo + 1).filter((m) => m.direction === "inbound");
  const ultima = depois.at(-1);
  if (!ultima) return { ok: false, motivo: "sem_resposta_do_cliente" };

  const leitura: LeituraDoSim = lerSim(ultima.body);
  if (leitura === "ambiguo") return { ok: false, motivo: "sim_ambiguo" };
  if (leitura !== "sim") return { ok: false, motivo: "nao_e_sim" };

  return { ok: true };
}
