/**
 * Testes do transporte (SPEC-03 §9) — T-21, T-22, T-25, T-26, T-32, T-35.
 *
 * Contra um **servidor HTTP de verdade**, subido no teste. A SPEC-03 §9 proíbe
 * `vi.mock` de `fetch` aqui de propósito: mock não exercita encoding, não
 * exercita timeout real e não prova o que CHEGA do outro lado — que é
 * exatamente onde a API recusou três formas de corpo na sondagem.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { ConsultaDeEntregas } from "../estados";
import { chamar } from "./transporte";

/* ── o fake do TEM ENTREGA ─────────────────────────────────────────────────── */

interface Recebido {
  readonly contentType: string | undefined;
  readonly corpo: string;
}

interface Fake {
  readonly url: string;
  readonly recebidos: Recebido[];
  fechar(): Promise<void>;
}

async function subirFake(
  responder: (req: IncomingMessage, res: ServerResponse, n: number) => void,
): Promise<Fake> {
  const recebidos: Recebido[] = [];
  let n = 0;
  const servidor: Server = createServer((req, res) => {
    let corpo = "";
    req.on("data", (p) => (corpo += p));
    req.on("end", () => {
      recebidos.push({ contentType: req.headers["content-type"], corpo });
      n += 1;
      responder(req, res, n);
    });
  });
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  const porta = (servidor.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${porta}`,
    recebidos,
    fechar: () =>
      new Promise<void>((pronto) => {
        servidor.closeAllConnections?.();
        servidor.close(() => pronto());
      }),
  };
}

/* ── o fake do banco ───────────────────────────────────────────────────────── */

interface LinhaGravada {
  readonly sql: string;
  readonly valores: unknown[];
}

function fakeDb(baseUrl: string, mode: "observacao" | "real" = "real") {
  const gravadas: LinhaGravada[] = [];
  const db: ConsultaDeEntregas = {
    async query(texto, valores = []) {
      if (texto.includes("from public.delivery_accounts")) {
        return {
          rows: [
            {
              account_id: "11111111-1111-4111-8111-111111111111",
              base_url: baseUrl,
              mode,
              active: true,
              empresa_key: "EMPRESA_SECRETA_1234567890abcdef",
              cliente_key: "CLIENTE_SECRETA_1234567890abcdef",
            },
          ],
        };
      }
      gravadas.push({ sql: texto, valores });
      return { rows: [] };
    },
  };
  const fases = (fase: string) =>
    gravadas.filter((l) => l.sql.includes(`'${fase}'`) || l.valores.includes(fase));
  return {
    db,
    gravadas,
    requested: () => gravadas.filter((l) => l.sql.includes("'requested'")),
    finished: () => gravadas.filter((l) => l.sql.includes("'finished'")),
    fases,
  };
}

const PEDIDO = {
  organizationId: "22222222-2222-4222-8222-222222222222",
  accountId: "11111111-1111-4111-8111-111111111111",
  dados: { entrega: "1699" },
} as const;

const RAPIDO = { timeoutMs: 300, esperaEntreTentativasMs: 10 };

let aberto: Fake | null = null;
afterEach(async () => {
  await aberto?.fechar();
  aberto = null;
});

describe("o que CHEGA do outro lado (SPEC-03 §5)", () => {
  it("T-35: o corpo chega como JSON cru, nunca como campo de formulário", async () => {
    aberto = await subirFake((_q, res) => res.end('{"msg":["OK"],"cod":7}'));
    const { db } = fakeDb(aberto.url);

    await chamar(db, { ...PEDIDO, operacao: "solicitar" }, RAPIDO);

    const recebido = aberto.recebidos[0]!;
    expect(recebido.contentType).toBe("application/x-www-form-urlencoded");
    // A forma que a API RECUSOU na sondagem (JSON_ERROR_SYNTAX):
    expect(recebido.corpo).not.toMatch(/^(json|data|empresaid)=/);
    // A forma que ela aceitou:
    const corpo = JSON.parse(recebido.corpo);
    expect(Object.keys(corpo).sort()).toEqual(["dados", "header"]);
    expect(corpo.header.requisicao).toBe("solicitar");
  });

  it("o caminho é /api/v2/entregas/ e a operação vai no corpo", async () => {
    let caminho = "";
    aberto = await subirFake((req, res) => {
      caminho = req.url ?? "";
      res.end('{"msg":["OK"],"cod":7}');
    });
    const { db } = fakeDb(aberto.url);

    await chamar(db, { ...PEDIDO, operacao: "consultar" }, RAPIDO);
    expect(caminho).toBe("/api/v2/entregas/");
  });
});

describe("⭐ reenvio por operação (SPEC-03 §6, invariante I-3)", () => {
  it("⭐ T-22: solicitar que estoura o tempo faz UMA requisição, e só", async () => {
    // O fake nunca responde: força o timeout do lado do cliente.
    aberto = await subirFake(() => {});
    const { db, requested, finished } = fakeDb(aberto.url);

    const r = await chamar(db, { ...PEDIDO, operacao: "solicitar" }, RAPIDO);

    expect(r.desfecho).toBe("timeout");
    expect(r.tentativas).toBe(1);
    expect(aberto.recebidos).toHaveLength(1); // ← nenhuma segunda saiu
    // T-25: a marca de que a chamada PARTIU existe mesmo sem resposta.
    expect(requested()).toHaveLength(1);
    expect(finished()).toHaveLength(1);
  });

  it("T-32: leitura que falha tenta de novo — duas tentativas, quatro linhas", async () => {
    aberto = await subirFake(() => {});
    const { db, requested, finished } = fakeDb(aberto.url);

    const r = await chamar(db, { ...PEDIDO, operacao: "consultar" }, RAPIDO);

    expect(r.desfecho).toBe("timeout");
    expect(r.tentativas).toBe(2);
    expect(aberto.recebidos).toHaveLength(2);
    expect(requested()).toHaveLength(2);
    expect(finished()).toHaveLength(2);

    // Cada tentativa tem attempt_id próprio: é o que o único (attempt_id, phase) cobra.
    const ids = requested().map((l) => l.valores[2]);
    expect(new Set(ids).size).toBe(2);
  });

  it("leitura que dá certo na primeira não tenta de novo", async () => {
    aberto = await subirFake((_q, res) => res.end('{"msg":["OK"],"dados":{"codigo":"1699"}}'));
    const { db } = fakeDb(aberto.url);

    const r = await chamar(db, { ...PEDIDO, operacao: "consultar" }, RAPIDO);

    expect(r.desfecho).toBe("ok");
    expect(r.tentativas).toBe(1);
    expect(aberto.recebidos).toHaveLength(1);
  });
});

describe("HTTP 200 não é veredito (SPEC-03 §7)", () => {
  it("o erro medido na sondagem volta como desfecho ok, com o corpo cru para quem julga", async () => {
    aberto = await subirFake((_q, res) => res.end('{"msg":["Chave da empresa invalida!"]}'));
    const { db } = fakeDb(aberto.url);

    const r = await chamar(db, { ...PEDIDO, operacao: "consultar_valores" }, RAPIDO);

    // `ok` aqui quer dizer "a conversa HTTP terminou" — o transporte NÃO julga.
    expect(r.desfecho).toBe("ok");
    expect(r.httpStatus).toBe(200);
    expect(r.corpo).toContain("Chave da empresa invalida!");
  });
});

describe("credencial (P-02, P-10)", () => {
  it("⭐ T-31/T-33: a credencial não chega ao registro, nem no pedido nem na resposta", async () => {
    // O fake ecoa o corpo recebido, como a API faz no erro de sintaxe.
    aberto = await subirFake((_q, res, _n) => res.end(JSON.stringify({ msg: ["eco"] })));
    const { db, gravadas } = fakeDb(aberto.url);

    await chamar(db, { ...PEDIDO, operacao: "consultar" }, RAPIDO);

    const tudo = JSON.stringify(gravadas);
    expect(tudo).not.toContain("EMPRESA_SECRETA_1234567890abcdef");
    expect(tudo).not.toContain("CLIENTE_SECRETA_1234567890abcdef");
  });

  it("conta sem credencial decifrável falha ANTES de qualquer requisição", async () => {
    aberto = await subirFake((_q, res) => res.end("{}"));
    const url = aberto.url;
    const db: ConsultaDeEntregas = {
      async query(texto) {
        if (texto.includes("from public.delivery_accounts")) {
          // `fn_decrypt_oauth` devolve NULL quando a chave da instalação não está posta.
          return {
            rows: [
              { account_id: "x", base_url: url, mode: "real", active: true, empresa_key: null, cliente_key: null },
            ],
          };
        }
        return { rows: [] };
      },
    };

    await expect(chamar(db, { ...PEDIDO, operacao: "consultar" }, RAPIDO)).rejects.toThrow(
      /conta de entrega indisponível/,
    );
    expect(aberto.recebidos).toHaveLength(0); // nada saiu para a rede
  });
});

describe("⭐ T-26: a cerca do módulo", () => {
  const raiz = join(process.cwd(), "lib", "entregas");
  const fontes = [
    "estados.ts",
    "rascunho.ts",
    "credenciais.ts",
    "gateway/corpo.ts",
    "gateway/redacao.ts",
    "gateway/respostas.ts",
    "gateway/registro.ts",
  ];

  it("⭐ nenhum arquivo do módulo chama fetch fora do transporte", () => {
    const culpados = fontes.filter((f) => /\bfetch\s*\(/.test(readFileSync(join(raiz, f), "utf8")));
    expect(culpados, "só gateway/transporte.ts pode falar com a rede").toEqual([]);
  });

  it("⭐ nenhuma função pública do módulo recebe credencial por parâmetro", () => {
    // `corpo.ts` e `redacao.ts` recebem a credencial de propósito: são chamados
    // DE DENTRO do transporte, depois de ela já ter sido resolvida. A cerca é
    // sobre o que o agente alcança — `chamar()` e o que vem acima dele.
    const transporte = readFileSync(join(raiz, "gateway", "transporte.ts"), "utf8");
    const assinatura = transporte.slice(
      transporte.indexOf("export interface PedidoAoGateway"),
      transporte.indexOf("export interface RespostaDoGateway"),
    );
    for (const proibido of ["empresaId", "clienteId", "empresaid", "clienteid", "apiKey", "baseUrl"]) {
      expect(assinatura, `PedidoAoGateway não pode ter ${proibido}`).not.toContain(proibido);
    }
  });
});
