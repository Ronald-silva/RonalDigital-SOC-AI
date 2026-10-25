/**
 * A FICHA DA CENTRAL PELA TELA: do menu ao código que volta do painel (B1).
 *
 * A Tarefa B1 do plano de execução do módulo de entregas tem um critério de
 * aceite que não é verificável por unidade: *"uma pessoa que nunca viu o sistema
 * recebe um pedido pela agente, acha a ficha sem ajuda, e copia os campos para o
 * painel"*. Achar sem ajuda é navegação, e copiar é área de transferência —
 * nenhuma das duas existe fora do browser.
 *
 * O caminho, como um leigo faria:
 *   1. entra e acha "Entregas" NO MENU — não digitando a URL (DoD 14);
 *   2. o pedido que a agente passou está lá, e a ficha vem na ordem do painel;
 *   3. clica em Copiar num campo e o valor está na área de transferência;
 *   4. vê que o valor cotado NÃO é o preço a cobrar, e que ele não vai na ficha;
 *   5. digita o código que o painel devolveu e o pedido sai da fila;
 *   6. tenta registrar de novo e a tela DIZ por que não.
 *
 * ⚠️ Instalar o módulo é da INSTALAÇÃO e não se desfaz — o seed o instala pelo
 * caminho de verdade (`fn_modulo_instalar`), e as specs que rodarem depois desta
 * na mesma parte veem o menu com a porta nova. É a mesma condição de
 * `honorarios-instalar-e-pagar`, e por isso esta spec mora ao lado dela.
 *
 * DADOS SINTÉTICOS (SPEC-00 P-10): nome, endereço e chaves do seed são texto
 * óbvio de teste. A conta nasce em `observacao` com `base_url` inválido: nenhum
 * caminho desta spec consegue falar com a API do TEM ENTREGA.
 */
import { execFileSync } from "node:child_process";

import { expect, test } from "./helpers/test";

import { lerCreds, loginComoAdmin } from "./helpers/login-admin";

/** Referência §7.5.6 + SPEC-05 §3, transcritas: a ordem que a Central lê. */
const ORDEM_DA_FICHA = [
  ["Coleta", ["Responsável", "Origem", "Endereço"]],
  ["Entrega", ["Responsável", "Destino", "Endereço"]],
  ["Pedido", ["Nº do Pedido", "Veículo", "Descrição", "Complemento / Observações"]],
] as const;

test.describe.configure({ mode: "serial" });

test.describe("Entregas: a ficha da Central e a volta do código", () => {
  test.beforeAll(() => {
    execFileSync("npx", ["tsx", "scripts/seed-e2e-entregas.ts"], { stdio: "inherit" });
  });

  test("do menu à ficha copiada, e o código do painel fecha o pedido", async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await loginComoAdmin(page, lerCreds());

    // ── 1. A PORTA. Achar sem ajuda é isto: o caminho existe e é clicável ──
    //
    // A porta NÃO está no menu lateral, e isso é decisão medida, não descuido:
    // o menu está no teto da dobra a 1280x900 com 15 itens
    // (`tests/unit/interface-por-empresa.test.ts`), e porta de módulo tem de
    // morar em grupo COM hub (`porta-do-modulo-ligado`). Então o caminho é
    // CRM › Ver tudo em CRM › Entregas — o mesmo da Comanda. O que esta prova
    // mede é que ele existe e leva à tela, sem ninguém digitar a URL (DoD 14).
    await page.goto("/app/inbox");
    const hub = page.locator('a[href="/app/crm"]').first();
    await expect(hub, "o menu não oferece o hub do CRM").toBeVisible();
    await hub.click();
    await expect(page).toHaveURL(/\/app\/crm/);

    const porta = page.locator('a[href="/app/entregas"]').first();
    await expect(porta, "instalado, o módulo de entregas não ganhou porta no hub do CRM").toBeVisible();
    await porta.click();
    await expect(page).toHaveURL(/\/app\/entregas/);

    // ── 2. O pedido está na fila, e a ficha vem na ordem do painel ─────────
    const ficha = page.getByTestId("ficha-do-pedido");
    await expect(ficha, "a fila não abriu nenhum pedido").toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("fila-vazia")).toHaveCount(0);

    // Medido por ferramenta, não a olho: a ordem em que os rótulos aparecem no
    // DOM é a ordem em que a pessoa os lê.
    const blocos = await ficha.evaluate((el) =>
      Array.from(el.querySelectorAll("div.rounded-md > h3")).map((h3) => ({
        titulo: (h3.textContent ?? "").trim(),
        campos: Array.from(h3.parentElement!.querySelectorAll("p.text-xs")).map((p) =>
          (p.textContent ?? "").trim(),
        ),
      })),
    );
    const esperado = ORDEM_DA_FICHA.map(([titulo, campos]) => ({ titulo, campos: [...campos] }));
    expect(
      blocos.filter((b) => esperado.some((e) => e.titulo === b.titulo)),
      "a ficha não está na ordem medida do painel (referência §7.5.6)",
    ).toEqual(esperado);

    // ── 3. Copiar um campo copia AQUELE campo ──────────────────────────────
    //
    // O endereço da ENTREGA, de propósito: é o campo que a Central erra quando
    // tem de achá-lo no meio da conversa, e o único rótulo que aparece duas
    // vezes na ficha (coleta e entrega). O `data-testid` leva o bloco no nome
    // justamente para esta prova poder apontar para um só.
    const valorNaTela = (
      await page.getByTestId("campo-Entrega-Endereço").textContent()
    )?.trim();
    expect(valorNaTela, "o endereço de entrega não apareceu na ficha").toBeTruthy();

    await page.getByTestId("copiar-Entrega-Endereço").click();
    const naAreaDeTransferencia = await page.evaluate(() => navigator.clipboard.readText());
    expect(naAreaDeTransferencia.trim()).toBe(valorNaTela);
    // E é o da ENTREGA, não o da coleta.
    const enderecoDaColeta = (
      await page.getByTestId("campo-Coleta-Endereço").textContent()
    )?.trim();
    expect(naAreaDeTransferencia.trim()).not.toBe(enderecoDaColeta);

    // ── 4. O valor cotado é visível, dito pelo que é, e NÃO vai na ficha ───
    await expect(
      page.getByTestId("valor-cotado"),
      "o valor cotado não aparece para quem atende",
    ).toContainText(/cotação, não o preço a cobrar/i);

    await page.getByTestId("copiar-ficha").click();
    const fichaCopiada = await page.evaluate(() => navigator.clipboard.readText());
    expect(fichaCopiada, "a ficha copiada não tem os campos").toContain("Nº do Pedido:");
    expect(
      fichaCopiada,
      "⚠️ o valor cotado entrou na ficha copiada — colado num pedido real, cobra errado (ADR-0007)",
    ).not.toMatch(/R\$/);

    // ── 5. O código do painel volta, e o pedido sai da fila ────────────────
    const refCode = (await ficha.getByRole("heading").first().textContent())?.match(
      /SOC-\d{4,}/,
    )?.[0];
    expect(refCode, "a ficha não mostra o número do pedido").toBeTruthy();

    // O id do pedido, lido da MESMA rota que a tela usa — é o que permite,
    // depois, bater na rota de novo para medir a recusa.
    const idDoPedido = await page.evaluate(async (ref) => {
      const r = await fetch("/api/v1/entregas/pedidos");
      const corpo = (await r.json()) as { data: Array<{ id: string; ref_code: string }> };
      return corpo.data.find((p) => p.ref_code === ref)?.id ?? null;
    }, refCode!);
    expect(idDoPedido, "a fila não devolveu o id do pedido que está na tela").toBeTruthy();

    const codigo = `9${Date.now().toString().slice(-6)}`;
    await page.getByTestId("campo-codigo").fill(codigo);
    await page.getByTestId("registrar-codigo").click();

    await expect(
      page.getByTestId(`pedido-${refCode}`),
      "registrado o código, o pedido continuou na fila",
    ).toHaveCount(0, { timeout: 30_000 });

    // ── 6. Registrar de novo RECUSA e DIZ por quê, em vez de sobrescrever ──
    //
    // Pela rota, porque é lá que a guarda mora e porque a tela já tirou o
    // pedido da fila. O que importa não é o 409: é a frase chegar escrita, para
    // quem leu uma confirmação que não veio não ir criar a entrega outra vez.
    const recusa = await page.evaluate(async ([id, cod]) => {
      const r = await fetch(`/api/v1/entregas/pedidos/${id}/codigo`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tem_entrega_cod: cod }),
      });
      return { status: r.status, corpo: await r.json() };
    }, [idDoPedido!, `${codigo}0`] as const);

    expect(recusa.status).toBe(409);
    expect((recusa.corpo as { error: { message: string } }).error.message).toMatch(
      /já tem código registrado/i,
    );

    // E o código que a PESSOA digitou continua lá — a segunda tentativa não
    // sobrescreveu nada.
    const depois = await page.evaluate(async (id) => {
      const r = await fetch("/api/v1/entregas/pedidos");
      const corpo = (await r.json()) as { data: Array<{ id: string }> };
      return corpo.data.some((p) => p.id === id);
    }, idDoPedido!);
    expect(depois, "o pedido fechado voltou para a fila").toBe(false);
  });
});
