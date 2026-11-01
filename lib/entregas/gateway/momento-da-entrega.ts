/**
 * `data_entrega` e `hora_entrega` do `solicitar` (referência §3).
 *
 * ─── Por que isto existe, e por que só agora ────────────────────────────────
 *
 * A referência marca os dois campos como **obrigatórios**, mas o que escrever
 * neles para uma entrega IMEDIATA era \[NC\] — virou a pergunta 10 à
 * Unionsystem e nunca foi respondida. Por isso o `solicitar` nascia sem eles.
 *
 * Em 01/11/2026 o PRIMEIRO `solicitar` real da história desta instalação deu a
 * resposta que a pergunta não obteve. A API devolveu `HTTP 200` com:
 *
 *     {"msg":["data_entrega: campo nao informado!","hora_entrega: campo nao informado!"]}
 *
 * A entrega não foi criada. O módulo se comportou como desenhado — `INCERTO`,
 * Central, sem segunda chamada (I-3) —, mas **nenhuma entrega sairia jamais**.
 *
 * ─── A ambiguidade que resta, e por que "agora" é a saída segura ────────────
 *
 * O painel tem DOIS pares de data/hora: "Solicitado" (o instante do pedido, não
 * editável) e "Agendamento" (só com a caixa marcada). **A API tem um só, e qual
 * dos dois ele é continua \[NC\]** (referência §7.5.4). Se for o de agendamento,
 * mandar data e hora AGENDA a entrega em vez de pedir para agora.
 *
 * Mandar **o instante de agora** é correto nas duas leituras: se o campo for o
 * "Solicitado", é exatamente o valor certo; se for o "Agendamento", agendar para
 * agora é pedir para agora. É a única escolha que não depende de resolver a
 * ambiguidade primeiro.
 *
 * A folga de poucos minutos existe porque a requisição leva tempo para chegar, e
 * um horário no passado pode ser recusado. Ela é PEQUENA de propósito: grande
 * demais, viraria atraso deliberado para quem pediu agora — justamente sob a
 * leitura de "agendamento", que é a perigosa.
 *
 * ─── O fuso é da ORGANIZAÇÃO, nunca do servidor ────────────────────────────
 *
 * A VPS roda em UTC e a transportadora é de Fortaleza (UTC-3). Formatar no
 * relógio do servidor mandaria a entrega três horas à frente — e, perto da
 * meia-noite, no dia errado. Quem resolve o fuso é
 * `fusoDaOrganizacao` (que nunca lança); quem o aplica é `partesNoFuso`, a
 * conversão que o produto escreve uma vez só.
 *
 * ─── E esta função NÃO LANÇA, por um motivo de máquina de estados ──────────
 *
 * `organizations.timezone` não é validado por escritor nenhum (sem `refine` no
 * Zod, sem CHECK na coluna), e `Intl` lança em fuso que não existe.
 * `fusoDaOrganizacao` já degrada, então o lixo não deveria chegar aqui — mas se
 * chegasse, o throw aconteceria **depois** de o pedido já ter ido a `ENVIANDO`
 * e **antes** da chamada à API: o pedido ficaria "enviando" para sempre, sem
 * nunca ter sido enviado. É o pior estado possível desta máquina.
 *
 * Então aqui se degrada para `FUSO_PADRAO`, seguindo a mesma decisão que
 * `fuso-da-org.ts` já tomou para o produto: errar a hora é melhor que derrubar
 * o atendimento por causa de um acento num campo de configuração.
 */
import { partesNoFuso } from "@/lib/agenda/fuso";
import { FUSO_PADRAO, fusoValido } from "@/lib/tempo/fusos";

/** Minutos à frente do instante da chamada. Ver o cabeçalho: pequeno de propósito. */
export const MINUTOS_DE_FOLGA = 2;

export interface MomentoDaEntrega {
  /** `YYYY-MM-DD`, na hora de parede da organização. */
  readonly data_entrega: string;
  /** `HH:MM:SS`, na hora de parede da organização. */
  readonly hora_entrega: string;
}

const dois = (n: number): string => String(n).padStart(2, "0");

export function momentoDaEntrega(agora: Date, fuso: string): MomentoDaEntrega {
  // A folga é somada ao INSTANTE, antes de virar hora de parede: somar depois
  // exigiria tratar a virada do dia à mão, que é onde esse tipo de código erra.
  const quando = new Date(agora.getTime() + MINUTOS_DE_FOLGA * 60_000);
  const p = partesNoFuso(quando, fusoValido(fuso) ? fuso : FUSO_PADRAO);
  return {
    data_entrega: `${p.ano}-${dois(p.mes)}-${dois(p.dia)}`,
    hora_entrega: `${dois(p.hora)}:${dois(p.minuto)}:${dois(p.segundo)}`,
  };
}
