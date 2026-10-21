/**
 * Autorização, limites e léxico do SIM — T-48 e T-53 (SPEC-04 §7).
 *
 * As três peças de que toda tool depende, testadas antes das tools existirem:
 * quem pode pedir, sob que limites, e o que conta como confirmação (I-1).
 *
 * ─── ⚠️ O QUE ESTE ARQUIVO NÃO PROVA, e custou uma sabotagem para descobrir ──
 *
 * As condições de segurança da autorização — `revoked_at is null` e `a.active` —
 * vivem no SQL, e aqui o banco é de mentira. MEDIDO em 21/10/2026: removendo as
 * DUAS do SQL de produção, **os 16 casos deste arquivo seguiram verdes**, porque
 * o fake aplicava as condições por conta própria. Ele provava o fake.
 *
 * Quem prova I-4 é `tests/invariants/entregas-autorizacao.test.ts`, contra
 * Postgres de verdade: a mesma sabotagem derruba 2 casos lá. Os casos de
 * autorização que sobraram aqui cobrem só o que é TypeScript — o mapeamento da
 * linha e a recusa de entrada vazia sem ir ao banco.
 *
 * A lição que generaliza: teste cujo fake implementa a regra sob teste mede o
 * fake. Quando a regra mora em SQL, o teste mora em `pnpm test:db`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { resolverContaDoContato } from "./autorizacao";
import { lerSim, normalizar } from "./confirmacao";
import type { ConsultaDeEntregas } from "./estados";
import { centralAberta, lerLimites, tetoEmCentavos, veiculosPermitidos } from "./limites";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const CONTATO = "33333333-3333-4333-8333-333333333333";

/**
 * Banco de mentira que aplica, em TypeScript, as mesmas três condições do SQL:
 * vínculo não revogado, conta ativa e organização do WHERE. O isolamento real
 * entre organizações é exercitado contra Postgres em `tests/invariants/`.
 */
function bancoCom(linhas: ReadonlyArray<Record<string, unknown>>): {
  db: ConsultaDeEntregas;
  parametros: unknown[][];
} {
  const parametros: unknown[][] = [];
  return {
    parametros,
    db: {
      async query(_texto, valores = []) {
        parametros.push(valores);
        const [org, contato] = valores as [string, string];
        const achadas = linhas.filter(
          (l) =>
            l.organization_id === org &&
            l.contact_id === contato &&
            l.revoked_at === null &&
            l.active === true,
        );
        return { rows: achadas.slice(0, 1) };
      },
    },
  };
}

const VINCULO_BOM = {
  organization_id: ORG_A,
  contact_id: CONTATO,
  revoked_at: null,
  active: true,
  account_id: "44444444-4444-4444-8444-444444444444",
  label: "Farmácia Central",
  base_url: "https://entregas.exemplo.app.br",
  mode: "observacao",
  limits: { retirada_padrao: "RUA A,100,ALDEOTA,FORTALEZA,CEARA" },
};

describe("autorização: do contato à conta (F1, I-4)", () => {
  it("contato cadastrado resolve a conta dele", async () => {
    const { db } = bancoCom([VINCULO_BOM]);
    const conta = await resolverContaDoContato(db, ORG_A, CONTATO);

    expect(conta).toMatchObject({
      accountId: VINCULO_BOM.account_id,
      label: "Farmácia Central",
      mode: "observacao",
    });
  });

  it("consulta sem linha devolve null, e null não é erro (é o caminho de M8)", async () => {
    const { db } = bancoCom([]);
    await expect(resolverContaDoContato(db, ORG_A, CONTATO)).resolves.toBeNull();
  });

  it("⭐ o SQL ainda carrega as três condições que o fake NÃO prova", async () => {
    // Guarda barata contra remoção acidental. Não substitui o invariante: a
    // prova de que elas FUNCIONAM é `tests/invariants/entregas-autorizacao.test.ts`,
    // onde a mesma remoção derruba 2 casos. Aqui só se confere que o texto não
    // sumiu — e o cabeçalho deste arquivo explica por que isso é o teto do que
    // um banco de mentira consegue afirmar.
    const fonte = readFileSync(join(process.cwd(), "lib", "entregas", "autorizacao.ts"), "utf8");
    for (const condicao of ["v.revoked_at is null", "a.active", "v.organization_id = $1"]) {
      expect(fonte, `o SQL precisa manter: ${condicao}`).toContain(condicao);
    }
  });

  it("⭐ a organização entra na consulta — o service role ignora a RLS", async () => {
    const { db, parametros } = bancoCom([VINCULO_BOM]);
    await resolverContaDoContato(db, ORG_A, CONTATO);

    expect(parametros[0]?.[0], "organization_id tem de ser o 1º parâmetro").toBe(ORG_A);
  });

  it("entrada vazia não vira consulta ao banco", async () => {
    const { db, parametros } = bancoCom([VINCULO_BOM]);
    expect(await resolverContaDoContato(db, "", CONTATO)).toBeNull();
    expect(await resolverContaDoContato(db, ORG_A, "")).toBeNull();
    expect(parametros).toHaveLength(0);
  });
});

describe("limites da conta (SPEC-04 §6)", () => {
  it("⭐ T-53: chave desconhecida NÃO derruba a conta", () => {
    const { limites, erro } = lerLimites({
      retirada_padrao: "RUA A,100,ALDEOTA,FORTALEZA,CEARA",
      chave_que_nao_existe: "qualquer coisa",
      outra: { aninhada: true },
    });

    expect(erro).toBeNull();
    expect(limites.retirada_padrao).toBe("RUA A,100,ALDEOTA,FORTALEZA,CEARA");
  });

  it("⭐ chave CONHECIDA com valor errado é recusada — teto que não protege é pior que erro", () => {
    expect(lerLimites({ valor_maximo_centavos: "5000" }).erro).toContain("valor_maximo_centavos");
    expect(lerLimites({ valor_maximo_centavos: 0 }).erro).not.toBeNull();
    expect(lerLimites({ valor_maximo_centavos: -1 }).erro).not.toBeNull();
    expect(lerLimites({ horario_da_central: { inicio: "25:00", fim: "18:00" } }).erro).not.toBeNull();
  });

  it("teto ausente é SEM teto, não teto zero", () => {
    expect(tetoEmCentavos(lerLimites({}).limites)).toBeNull();
    expect(tetoEmCentavos(lerLimites({ valor_maximo_centavos: 5000 }).limites)).toBe(5000);
  });

  it("o piloto é moto quando a conta não diz outra coisa", () => {
    expect(veiculosPermitidos(lerLimites({}).limites)).toEqual(["M"]);
    expect(veiculosPermitidos(lerLimites({ veiculos_permitidos: ["M", "U"] }).limites)).toEqual([
      "M",
      "U",
    ]);
  });

  it("⭐ janela que cruza a meia-noite não fecha a Central a noite inteira", () => {
    const noturna = lerLimites({ horario_da_central: { inicio: "22:00", fim: "02:00" } }).limites;

    expect(centralAberta(noturna, "23:30")).toBe(true);
    expect(centralAberta(noturna, "01:00")).toBe(true);
    expect(centralAberta(noturna, "12:00")).toBe(false);
  });

  it("janela comum, e sem janela a Central está sempre aberta", () => {
    const diurna = lerLimites({ horario_da_central: { inicio: "08:00", fim: "18:00" } }).limites;
    expect(centralAberta(diurna, "09:00")).toBe(true);
    expect(centralAberta(diurna, "19:00")).toBe(false);
    expect(centralAberta(lerLimites({}).limites, "03:00")).toBe(true);
  });
});

describe("⭐ léxico do SIM (I-1, SPEC-01 §5)", () => {
  it("as palavras do léxico, sozinhas, são SIM", () => {
    for (const texto of [
      "sim",
      "SIM",
      "s",
      "confirmo",
      "confirmado",
      "pode",
      "pode ir",
      "pode mandar",
      "manda",
      "ok",
      "OK!",
      "isso",
      "isso mesmo",
      "positivo",
      "👍",
    ]) {
      expect(lerSim(texto), texto).toBe("sim");
    }
  });

  it("⭐ T-48: 'acho que sim' e 'talvez' são AMBÍGUOS — não criam e não recusam", () => {
    for (const texto of ["acho que sim", "talvez", "acho que pode", "provavelmente sim"]) {
      expect(lerSim(texto), texto).toBe("ambiguo");
    }
  });

  it("⭐ negação vence o sim na mesma mensagem", () => {
    // Esta é a linha que separa "o cliente autorizou" de "o cliente pediu outra coisa".
    for (const texto of [
      "nao",
      "não",
      "sim, mas muda o endereço",
      "sim espera",
      "pode, mas cancela a outra",
      "ok, corrige o bairro",
    ]) {
      expect(lerSim(texto), texto).toBe("nao");
    }
  });

  it("mensagem com outro conteúdo não é SIM", () => {
    for (const texto of [
      "Rua B, 200, Meireles",
      "quanto custa?",
      "quem recebe é o João",
      "",
      "   ",
      "👍 mas antes me diz o valor",
    ]) {
      expect(lerSim(texto), texto).toBe("nao");
    }
  });

  it("a normalização tira acento, caixa e pontuação", () => {
    expect(normalizar("  SIM!!  ")).toBe("sim");
    expect(normalizar("Não")).toBe("nao");
    expect(normalizar("isso  mesmo.")).toBe("isso mesmo");
  });
});
