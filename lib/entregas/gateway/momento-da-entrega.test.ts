/**
 * `data_entrega` e `hora_entrega` do `solicitar` — os dois campos que faltavam.
 *
 * Medido em 01/11/2026, no PRIMEIRO `solicitar` real da história da instalação:
 * a API respondeu `HTTP 200` com
 * `{"msg":["data_entrega: campo nao informado!","hora_entrega: campo nao informado!"]}`
 * e a entrega NÃO foi criada. O módulo se comportou como desenhado — virou
 * `INCERTO`, foi à Central e não tentou de novo (I-3) —, mas nenhuma entrega
 * jamais sairia sem estes dois campos.
 */
import { describe, expect, it } from "vitest";

import { MINUTOS_DE_FOLGA, momentoDaEntrega } from "./momento-da-entrega";

const FORTALEZA = "America/Fortaleza"; // UTC-3, sem horário de verão desde 2019

describe("⭐ o momento da entrega sai no FUSO da organização, nunca em UTC", () => {
  it("⭐ a hora é a de parede do fuso pedido, não a do servidor", () => {
    // 02:30 UTC = 23:30 do dia ANTERIOR em Fortaleza. Mandar UTC agendaria a
    // entrega três horas à frente — e, pior, no dia errado.
    expect(momentoDaEntrega(new Date("2026-11-01T02:30:00Z"), FORTALEZA)).toEqual({
      data_entrega: "2026-10-31",
      hora_entrega: "23:32:00",
    });
  });

  it("em UTC devolve a hora UTC — o controle do caso acima", () => {
    expect(momentoDaEntrega(new Date("2026-11-01T02:30:00Z"), "UTC")).toEqual({
      data_entrega: "2026-11-01",
      hora_entrega: "02:32:00",
    });
  });

  it("⭐ a folga vira o dia quando atravessa a meia-noite", () => {
    // 23:58:30 local + 2 min = 00:00:30 do dia seguinte. Somar minuto sem
    // virar o dia mandaria `2026-10-31 00:00:30` — doze horas no passado.
    expect(momentoDaEntrega(new Date("2026-11-01T02:58:30Z"), FORTALEZA)).toEqual({
      data_entrega: "2026-11-01",
      hora_entrega: "00:00:30",
    });
  });

  it("mês, dia e hora de um dígito vêm com zero à esquerda", () => {
    // `YYYY-MM-DD` e `HH:MM:SS` são o formato que a referência §3 declara;
    // `2026-1-5` não é esse formato.
    expect(momentoDaEntrega(new Date("2026-01-05T12:03:07Z"), FORTALEZA)).toEqual({
      data_entrega: "2026-01-05",
      hora_entrega: "09:05:07",
    });
  });

  it("⭐ a folga existe e é para a frente", () => {
    // Sem folga, a API pode recusar um horário que já passou enquanto a
    // requisição viajava. A folga é pequena de propósito: ela não pode virar
    // agendamento, porque o campo PODE ser o de agendamento do painel.
    const base = new Date("2026-11-01T12:00:00Z");
    const { hora_entrega } = momentoDaEntrega(base, "UTC");
    const [h, m] = hora_entrega.split(":").map(Number);
    expect(h! * 60 + m!).toBe(12 * 60 + MINUTOS_DE_FOLGA);
    expect(MINUTOS_DE_FOLGA).toBeGreaterThan(0);
    // Mais que uns poucos minutos deixaria de ser folga e viraria atraso
    // deliberado na entrega de quem pediu "agora".
    expect(MINUTOS_DE_FOLGA).toBeLessThanOrEqual(5);
  });

  it("fuso inutilizável não derruba o pedido — cai no horário do servidor", () => {
    // A coluna `organizations.timezone` não é validada por escritor nenhum, e
    // `fusoDaOrganizacao` já degrada para o padrão. Esta é a segunda rede: se
    // ainda assim chegar lixo aqui, perder a entrega seria pior que errar a
    // hora.
    const r = momentoDaEntrega(new Date("2026-11-01T12:00:00Z"), "Não/Existe");
    expect(r.data_entrega).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.hora_entrega).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });
});
