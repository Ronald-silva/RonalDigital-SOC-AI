# Prova pela tela — a ficha da Central e a volta do código (Tarefa B1)

- **Data:** 2026-10-24
- **Onde:** stack local (`http://192.168.18.4:3000`), imagem `deskcomm-app:local` reconstruída com o código desta entrega
- **Pedido usado:** `SOC-0002` — o pedido **REAL** da prova do Estágio 3, que saiu de mensagem crua de WhatsApp pela agente. Não é fixture.
- **Medições brutas:** [`medicoes.json`](medicoes.json) (20 medições, todas por ferramenta — DOM e `getBoundingClientRect`, nunca a olho)

## O caminho inteiro, como um leigo o faz

| # | O que se prova | Captura | Medição |
| --- | --- | --- | --- |
| 1 | A porta existe e leva à tela, sem digitar URL (DoD 14) | [1](1-porta-no-hub-do-crm.png) | `02_porta_entregas_no_hub: true`, `04_url_da_tela: /app/entregas` |
| 2 | A ficha vem na ordem medida do painel (referência §7.5.6) | [2](2-ficha-na-ordem-do-painel.png) | `07_blocos_da_ficha` — Coleta(Responsável/Origem/Endereço), Entrega(Responsável/Destino/Endereço), Pedido(Nº do Pedido/Veículo) |
| 3 | Campo sem valor **não aparece** (AC-05-02) | [2](2-ficha-na-ordem-do-painel.png) | o `SOC-0002` real tem `descricao` e `observacao` vazias, e os dois rótulos **não** estão na ficha |
| 4 | Copiar um campo copia **aquele** campo | — | `08`: colado == tela; `09`: diferente do endereço da coleta |
| 5 | A ficha inteira copia os campos e **nunca** o valor | — | `10_ficha_inteira_colada`, `11_ficha_tem_valor_em_reais: false` |
| 6 | O valor cotado aparece **dito pelo que é** (ADR-0007) | [2](2-ficha-na-ordem-do-painel.png) | `12`: *"Cotou R$ 1,00 … — este valor é a cotação, não o preço a cobrar"* |
| 7 | O código volta, há recibo, e o pedido sai da fila | [3](3-codigo-digitado.png) · [4a](4a-recibo-do-codigo.png) · [4](4-depois-do-codigo.png) | `14b_recibo_na_tela: "Pedido SOC-0002 fechado com o código 9083232."`, `16_pedido_ainda_na_fila: 0`, `18_fila_pela_rota_depois: 0` |
| 8 | Cabe em 1280 e em celular, sem rolagem horizontal | [5](5-celular-390px.png) | `13` e `19`, os dois `ok: true` |

## Dois defeitos que a prova achou — e que teste verde não teria achado

**1. A tela existia e ninguém chegava nela.** Esta organização tem lista
explícita de áreas (`organizations.interface_settings.destinos`, o perfil enxuto
aplicado por script), e por regra do produto a lista explícita vence **até
módulo ligado** (`destinosDaInterface`, em `lib/navigation/interface.ts`). O
`navegacao-completude` passava — a porta está no catálogo — e no hub do CRM ela
não aparecia. Medido antes e depois: `A1_hub_antes_tem_entregas: false` →
marcar "Entregas" em **Configurações › Organização › Menu lateral ›
Personalizar áreas visíveis** → `A5_hub_depois_tem_entregas: true`.

> **Quem instalar isto numa VPS com menu personalizado precisa marcar a área.**
> O comentário do próprio `destinosDaInterface` isenta o preset do produto
> (`SIMPLIFICADA`) porque "quem escolheu o preset num dia em que a porta não
> existia não decidiu nada sobre ela" — e a mesma frase vale para uma lista
> escrita por **script**, que é o caso aqui. Mudar essa regra é do núcleo e
> ficou **fora** da B1; está registrado para quem quiser pegar.

**2. Registrar o código não deixava recibo.** O pedido saía da fila e a tela
ficava vazia — "Nenhum pedido esperando" e nada mais. Num passo cujo ponto
inteiro é *"o código voltou"*, quem digita errado não tinha como perceber, e
voltaria ao painel para criar a entrega de novo. A captura [4](4-depois-do-codigo.png)
é o estado final (fila vazia); o recibo está em [4a](4a-recibo-do-codigo.png).

## ⚠️ O que esta prova NÃO cobre

- **O código `9083232` é sintético.** Ele não existe no TEM ENTREGA. Depois da
  prova o `SOC-0002` foi devolvido a `TRANSFERIDO` com `tem_entrega_cod` nulo,
  de propósito: um código falso gravado faria a agente consultar uma entrega
  inexistente contra a API real da Jura.
- **Não é ambiente fresco.** É o stack local com o pedido real do Estágio 3 — o
  que é mais forte para a ficha (o pedido veio da agente, não de fixture) e mais
  fraco para a instalação fresca. A jornada em banco recém-aplicado do
  `baseline.sql` é a da spec `tests/e2e/entregas-ficha-da-central.spec.ts`, que o
  CI roda na PARTE_5.
- **O comando `#codigo {n} {cod}` por mensagem (SPEC-05 §4) não foi provado** —
  ele continua sem código. O que existe é a tela.
- **`Destino` repete `Responsável` no bloco de entrega** (visível na captura 2).
  É o que `solicitar` manda hoje à API; o que `ORIGEM`/`DESTINO` significam no
  painel segue \[NC\] (SPEC-05 §7).

## Como refazer

```bash
docker compose -f docker-compose.local.yml build app
docker compose -f docker-compose.local.yml --env-file .env.local up -d app
# entrar, ir a CRM › Ver tudo em CRM › Entregas
```

Se a porta não aparecer, é o defeito 1: marque a área em Configurações ›
Organização › Menu lateral.
