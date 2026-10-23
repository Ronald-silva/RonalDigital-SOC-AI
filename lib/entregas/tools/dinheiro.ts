/**
 * Dinheiro que atravessa a fronteira do modelo (ADR-0007).
 *
 * ─── Duas falhas MEDIDAS em 23/10/2026, na mesma mensagem ───────────────────
 *
 * A agente tinha proibição explícita de dizer valor, e disse. E o valor que ela
 * disse estava **dez vezes errado**: a cotação gravou `valor_centavos: 100`
 * (R$ 1,00) e ela escreveu "Valor: R$ 10,00".
 *
 * As duas falhas ensinam coisas diferentes, e as duas moram aqui:
 *
 * 1. **Instrução de prompt é mole.** O que não pode ser dito não deve ser
 *    enviado. Se o valor não sai do servidor, não há prompt para contornar.
 * 2. **Modelo não converte centavos.** Dar `100` a um modelo e esperar
 *    "R$ 1,00" é apostar numa divisão que ele erra. Dinheiro que vai ao modelo
 *    vai FORMATADO, em texto, ou não vai.
 */
import { precoDivulgavel, type LimitesDaConta } from "../limites";

/** `100` → `"R$ 1,00"`. Sem float: a divisão é inteira e o resto é o centavo. */
export function reais(centavos: number): string {
  const sinal = centavos < 0 ? "-" : "";
  const abs = Math.abs(Math.round(centavos));
  return `${sinal}R$ ${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

export interface ValorParaOCliente {
  /** Texto pronto, ou `null` quando a conta não divulga preço. */
  readonly texto: string | null;
  readonly divulgavel: boolean;
}

/**
 * O que a tool devolve ao modelo sobre o valor.
 *
 * Com `preco_divulgavel` ausente ou falso, devolve `null` — **o número não sai
 * do servidor**. O modelo não tem o que vazar nem o que converter errado.
 */
export function valorParaOCliente(
  centavos: number,
  limites: LimitesDaConta,
): ValorParaOCliente {
  const divulgavel = precoDivulgavel(limites);
  return { texto: divulgavel ? reais(centavos) : null, divulgavel };
}
