/**
 * O defeito que este arquivo existe para impedir (Tarefa A2 do plano de entregas).
 *
 * ─── O sintoma, visto pelo dono do produto ─────────────────────────────────
 *
 * "Fica a todo momento saindo do automático." Uma conversa de entrega transferida
 * a um atendente aparecia na Inbox com a frase:
 *
 *     "O contato pediu para não receber mensagens (opt-out)."
 *
 * **Que é falsa.** O contato não pediu nada: o atendimento foi passado a uma
 * pessoa, que é o oposto de descadastro — é alguém cuidando do cliente.
 *
 * ─── A causa ───────────────────────────────────────────────────────────────
 *
 * `readStopFlags` juntava TRÊS condições diferentes num único booleano:
 *
 *     select (is_blocked or force_human or is_personal) as stopped
 *
 * O booleano virava o código `contato_bloqueado`, e a tela o traduzia como
 * opt-out. Quem lê a Inbox conclui que o cliente saiu, e trata cliente ativo
 * como quem pediu para sair — num piloto de entregas, é pedido perdido.
 *
 * ─── O que NÃO mudou, e é importante ───────────────────────────────────────
 *
 * As três condições continuam BARRANDO o envio, exatamente como antes. O que
 * muda é **o que a tela diz**. Afrouxar qualquer uma delas seria regressão de
 * segurança, e o último caso deste arquivo cobra isso.
 */
import { describe, expect, it } from "vitest";
import { motivoDeParada, type MotivoDeParada } from "./motivo-de-parada";

const NADA = { is_blocked: false, force_human: false, is_personal: false };

describe("motivoDeParada — três condições, três motivos distintos", () => {
  it("⭐ cada condição sozinha devolve o SEU motivo, e não o do vizinho", () => {
    expect(motivoDeParada({ ...NADA, is_blocked: true })).toBe("contato_bloqueado");
    expect(motivoDeParada({ ...NADA, force_human: true })).toBe("atendimento_humano");
    expect(motivoDeParada({ ...NADA, is_personal: true })).toBe("contato_pessoal");
  });

  it("sem nenhuma condição, não há parada", () => {
    expect(motivoDeParada(NADA)).toBeNull();
  });

  it("linha ausente (contato sumiu) não para o envio por engano", () => {
    expect(motivoDeParada(null)).toBeNull();
    expect(motivoDeParada(undefined)).toBeNull();
  });

  it("⭐ com mais de uma condição vale a MAIS DEFINITIVA, nunca a mais recente", () => {
    // Precedência: opt-out (irreversível, do cliente) > pessoal (decisão de
    // cadastro) > atendimento humano (temporário, muda sozinho quando a pessoa
    // devolve a conversa). Mostrar "passou para um atendente" a quem pediu
    // descadastro seria esconder o fato mais grave.
    expect(motivoDeParada({ is_blocked: true, force_human: true, is_personal: true })).toBe(
      "contato_bloqueado",
    );
    expect(motivoDeParada({ ...NADA, is_personal: true, force_human: true })).toBe(
      "contato_pessoal",
    );
    expect(motivoDeParada({ ...NADA, is_blocked: true, force_human: true })).toBe(
      "contato_bloqueado",
    );
  });

  it("o comando de encontro humano IGNORA force_human — e só ele", () => {
    // Spec 21, etapa 11: no ramo de encontro humano a pessoa JÁ está no comando,
    // então `force_human` não é motivo de parada. Bloqueio e pessoal continuam
    // valendo, e esta é a única diferença entre os dois ramos.
    expect(motivoDeParada({ ...NADA, force_human: true }, { comandoDeEncontro: true })).toBeNull();
    expect(motivoDeParada({ ...NADA, is_blocked: true }, { comandoDeEncontro: true })).toBe(
      "contato_bloqueado",
    );
    expect(motivoDeParada({ ...NADA, is_personal: true }, { comandoDeEncontro: true })).toBe(
      "contato_pessoal",
    );
  });

  it("⭐ NENHUMA das três deixou de barrar — a correção é de texto, não de guarda", () => {
    // Esta é a cerca contra o conserto que afrouxa. Se um dia alguém "simplificar"
    // tirando uma condição, o envio passa a sair para quem não devia receber —
    // e isso é pior que a frase errada que este arquivo veio consertar.
    const todas: ReadonlyArray<keyof typeof NADA> = ["is_blocked", "force_human", "is_personal"];
    for (const condicao of todas) {
      const motivo: MotivoDeParada | null = motivoDeParada({ ...NADA, [condicao]: true });
      expect(motivo, `${condicao} precisa continuar barrando`).not.toBeNull();
    }
  });
});
