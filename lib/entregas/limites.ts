/**
 * `delivery_accounts.limits`, validado (SPEC-04 §6).
 *
 * `limits` é jsonb, e a doutrina do repositório proíbe jsonb lido por caminho
 * direto sem esquema central — é o anti-pattern 6 do CLAUDE.md. Este arquivo é
 * esse centro: nenhuma tool lê `limits.algo` à mão.
 *
 * ─── Campo desconhecido NÃO derruba a conta ─────────────────────────────────
 *
 * O esquema ignora o que não conhece, de propósito. Este produto é self-host e
 * um clone pode ter uma chave a mais — por versão mais nova, por configuração
 * manual, por engano. Derrubar a conta por isso transformaria configuração extra
 * em indisponibilidade: o cliente da Jura manda mensagem e não é atendido porque
 * alguém escreveu uma chave sobrando num jsonb.
 *
 * O que NÃO é tolerado é chave conhecida com valor errado — `valor_maximo_centavos`
 * como texto, por exemplo. Ali o silêncio seria pior: um teto que não existe é um
 * teto que não protege, e ninguém veria.
 */
import { z } from "zod";

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export const limitesDaContaSchema = z
  .object({
    retirada_padrao: z.string().trim().min(1).optional(),
    responsavel_coleta_padrao: z.string().trim().min(1).optional(),
    /** Ausente quer dizer SEM teto, e não teto zero. Zero seria "nada passa". */
    valor_maximo_centavos: z.number().int().positive().optional(),
    horario_da_central: z
      .object({ inicio: z.string().regex(HORA), fim: z.string().regex(HORA) })
      .optional(),
    veiculos_permitidos: z.array(z.enum(["M", "U"])).min(1).optional(),
    /**
     * A agente pode dizer o valor ao cliente?
     *
     * **Ausente = NÃO**, e isso é falha fechada deliberada (ADR-0007): enquanto
     * a cotação divergir da cobrança, dizer preço é mentir para o cliente. Só
     * quem ligar explicitamente, depois de provar que os dois batem, libera.
     */
    preco_divulgavel: z.boolean().optional(),
  })
  // `passthrough` é o que deixa a chave desconhecida passar sem derrubar.
  .passthrough();

export type LimitesDaConta = z.infer<typeof limitesDaContaSchema>;

/** O piloto é moto (SPEC-00 §1): é o padrão quando a conta não disser outra coisa. */
export const VEICULOS_PADRAO = ["M"] as const;

export interface LimitesLidos {
  readonly limites: LimitesDaConta;
  /** `null` quando o jsonb não casa com o esquema — a conta não opera assim. */
  readonly erro: string | null;
}

export function lerLimites(bruto: unknown): LimitesLidos {
  const resultado = limitesDaContaSchema.safeParse(bruto ?? {});
  if (!resultado.success) {
    const primeiro = resultado.error.issues[0];
    return {
      limites: {},
      erro: primeiro ? `${primeiro.path.join(".") || "limits"}: ${primeiro.message}` : "limits inválido",
    };
  }
  return { limites: resultado.data, erro: null };
}

/** Ausente = sem teto. Devolve `null` nesse caso, nunca `0`. */
export function tetoEmCentavos(limites: LimitesDaConta): number | null {
  return limites.valor_maximo_centavos ?? null;
}

/**
 * Ausente é NÃO. Ver `valorParaOCliente` em `lib/entregas/tools/dinheiro.ts`:
 * com `false`, o valor **não sai do servidor** — não é questão de o modelo se
 * comportar, é de ele não receber o que não pode dizer.
 */
export function precoDivulgavel(limites: LimitesDaConta): boolean {
  return limites.preco_divulgavel === true;
}

export function veiculosPermitidos(limites: LimitesDaConta): readonly ("M" | "U")[] {
  return limites.veiculos_permitidos ?? VEICULOS_PADRAO;
}

/**
 * A Central está aberta neste instante?
 *
 * Sem `horario_da_central`, está sempre — a conta que não configurou horário não
 * deve ter o cliente barrado por um padrão que ninguém escolheu.
 *
 * Janela que cruza a meia-noite (`22:00`–`02:00`) é tratada: a comparação de
 * texto `inicio <= agora <= fim` falharia nela, e falharia em silêncio, dizendo
 * "fechado" a noite inteira.
 */
export function centralAberta(limites: LimitesDaConta, agoraHHMM: string): boolean {
  const janela = limites.horario_da_central;
  if (!janela) return true;
  const { inicio, fim } = janela;
  if (inicio === fim) return true;
  return inicio < fim
    ? agoraHHMM >= inicio && agoraHHMM <= fim
    : agoraHHMM >= inicio || agoraHHMM <= fim;
}
