/**
 * O léxico do SIM (SPEC-01 §5; SPEC-04 §5.4; invariante I-1).
 *
 * ─── Por que o CÓDIGO decide isto, e não o modelo ───────────────────────────
 *
 * Esta é a fronteira entre "o cliente quis" e "a entrega existe e será cobrada".
 * Entregá-la ao modelo faria "acho que sim" virar entrega criada, e a diferença
 * entre as duas leituras é dinheiro do cliente da Jura e um motoboy na rua.
 *
 * Por isso a função é pura, determinística e lê a mensagem **crua**: o que a
 * tool recebe é o texto do cliente, não a interpretação do modelo sobre ele.
 *
 * ─── Três respostas, não duas ───────────────────────────────────────────────
 *
 * `sim` cria. `nao` é correção ou recusa. **`ambiguo` não cria e pede um SIM
 * claro** — e existir separado é o ponto: colapsar o ambíguo em "não" perderia
 * a chance de pedir confirmação, e em "sim" criaria entrega por um talvez.
 *
 * SPEC-00 P-09: este léxico faz parte da confirmação, então muda por spec e ADR,
 * nunca por aprendizado.
 */

export type LeituraDoSim = "sim" | "nao" | "ambiguo";

/** Minúsculas, sem acento, sem pontuação, espaços colapsados. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s\u{1F300}-\u{1FAFF}\u{2700}-\u{27BF}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** SPEC-01 §5. Mensagem INTEIRA igual a uma destas. */
const SIM_EXATO = new Set([
  "sim",
  "s",
  "confirmo",
  "confirmado",
  "pode",
  "pode ir",
  "pode mandar",
  "manda",
  "ok",
  "isso",
  "isso mesmo",
  "positivo",
]);

const JOINHA = /^(\u{1F44D}|\u{1F44C})(\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?$/u;

/**
 * Negação ou mudança. Vence sobre o SIM: "sim, mas muda o endereço" NÃO cria.
 * É por isso que a checagem de negação vem antes da de igualdade exata.
 */
const NEGA = [
  "nao",
  "n",
  "espera",
  "esper",
  "calma",
  "cancela",
  "cancelar",
  "muda",
  "mudar",
  "troca",
  "trocar",
  "errado",
  "erro",
  "corrige",
  "corrigir",
  "para",
  "pera",
];

/** "acho que sim", "talvez": quer dizer que o cliente não decidiu. */
const AMBIGUO = ["acho", "talvez", "quase", "acredito", "provavelmente", "pode ser", "deve"];

function temPalavra(texto: string, palavras: readonly string[]): boolean {
  const termos = texto.split(" ");
  return palavras.some((p) => (p.includes(" ") ? texto.includes(p) : termos.includes(p)));
}

/**
 * Lê a última mensagem do cliente depois do resumo.
 *
 * Só a ÚLTIMA conta (I-1): quem chama passa uma mensagem, não a conversa.
 */
export function lerSim(mensagemCrua: string): LeituraDoSim {
  const texto = normalizar(mensagemCrua);
  if (texto === "") return "nao";

  // Joinha é SIM só sozinho — num texto maior ele é ênfase, não confirmação.
  if (JOINHA.test(mensagemCrua.trim())) return "sim";

  // Negação primeiro: "sim, mas espera" é recusa, não confirmação.
  if (temPalavra(texto, NEGA)) return "nao";
  if (temPalavra(texto, AMBIGUO)) return "ambiguo";
  if (SIM_EXATO.has(texto)) return "sim";

  // Qualquer outro conteúdo — endereço, pergunta, pedido novo — não é SIM.
  // Não é "ambiguo": é o cliente falando de outra coisa, e a agente trata como
  // correção ou dúvida (SPEC-01 §5).
  return "nao";
}
