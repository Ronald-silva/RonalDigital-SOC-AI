import { describe, expect, it } from "vitest";
import { retentionCopy, type RetentionContext } from "./retention-copy";

const ctx: RetentionContext = {
  window_start_hour: 8,
  window_end_hour: 21,
  allow_sunday: false,
  timezone: "America/Sao_Paulo",
};

describe("retentionCopy — tradução leiga dos vetos before_send", () => {
  it("classifica pacing/spinning como proteção e interpola a janela", () => {
    const r = retentionCopy("outside_window", ctx);
    expect(r.kind).toBe("protection");
    expect(r.description).toContain("8h–21h");
    expect(r.description).toContain("sem domingo");
    expect(retentionCopy("mass_identical", ctx).kind).toBe("protection");
  });

  it("classifica stop/LGPD como conformidade", () => {
    expect(retentionCopy("contato_bloqueado", ctx).kind).toBe("compliance");
    expect(retentionCopy("lgpd_anonymized", ctx).kind).toBe("compliance");
    expect(retentionCopy("lgpd_missing_legal_basis", ctx).kind).toBe("compliance");
  });

  it("classifica promise/disclosure como qualidade", () => {
    expect(retentionCopy("promise_out_of_table", ctx).kind).toBe("quality");
    expect(retentionCopy("promise_semantic", ctx).kind).toBe("quality");
    expect(retentionCopy("disclosure_required", ctx).kind).toBe("quality");
  });

  it("⭐ os três motivos de parada dizem COISAS DIFERENTES — o defeito de 24/10", () => {
    // Até 24/10/2026 o engine colapsava `is_blocked`, `force_human` e
    // `is_personal` num booleano só, e os três chegavam aqui como
    // `contato_bloqueado`. A Inbox então dizia "o contato pediu para não receber
    // mensagens" sobre um cliente que tinha acabado de ser atendido por uma
    // PESSOA — o oposto do que aconteceu. Num piloto de entregas, é pedido
    // perdido: quem lê a tela trata cliente ativo como quem saiu.
    const bloqueado = retentionCopy("contato_bloqueado", ctx);
    const humano = retentionCopy("atendimento_humano", ctx);
    const pessoal = retentionCopy("contato_pessoal", ctx);

    const descricoes = [bloqueado, humano, pessoal].map((c) => c.description);
    expect(new Set(descricoes).size, "as três descrições têm de ser distintas").toBe(3);
    expect(new Set([bloqueado, humano, pessoal].map((c) => c.title)).size).toBe(2);

    // A frase de opt-out é do opt-out, e de mais ninguém.
    expect(bloqueado.description).toContain("opt-out");
    expect(humano.description).not.toContain("opt-out");
    expect(pessoal.description).not.toContain("opt-out");

    // E o tom: só o bloqueio é conformidade. Atendimento humano não é infração
    // de nada — é alguém cuidando do cliente.
    expect(bloqueado.kind).toBe("compliance");
    expect(humano.kind).toBe("decisao");
    expect(pessoal.kind).toBe("decisao");
  });

  it("código desconhecido ou null cai no fallback de proteção sem quebrar", () => {
    expect(retentionCopy(null, ctx).kind).toBe("protection");
    const unknown = retentionCopy("gate_novo_do_engine", ctx);
    expect(unknown.kind).toBe("protection");
    expect(unknown.description).toContain("gate_novo_do_engine");
  });

  it("respeita allow_sunday=true na copy da janela", () => {
    const r = retentionCopy("outside_window", { ...ctx, allow_sunday: true });
    expect(r.description).not.toContain("sem domingo");
  });
});
