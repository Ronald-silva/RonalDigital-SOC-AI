# ADR-0007 — A cotação e a cobrança divergem: o preço sai da conversa até isso fechar

- **Status:** aceito em 2026-10-21. Decide o que a agente faz com preço enquanto a divergência não for explicada.
- **Data:** 2026-10-21
- **Contexto medido em:** três chamadas de `consultar_valores` à instância da Jura (20/10), mais duas de controle em 24/10, e dezoito telas do painel do cliente (21/10), registradas em [`referencia-api-tem-entrega-v2.md`](../specs/entregas/referencia-api-tem-entrega-v2.md) §7.4 e §7.5
- **Specs que mudam:** [SPEC-00](../specs/entregas/00-spec-constituicao-do-modulo-de-entregas.md) §5, [SPEC-01](../specs/entregas/01-spec-conversa-e-funcoes-da-agente.md) §4 e §6
- **Lei que se aplica:** SPEC-00 P-01 (o TEM ENTREGA é a fonte oficial de preço), P-03 (nunca inventar preço) e I-5 (só diz o que a API provou)

---

> ## ⭐ EMENDA DE 01/11/2026 — a premissa deste ADR estava ERRADA, e a medição é definitiva
>
> **Não há divergência entre cotar e cobrar.** A conta cedida tem **tabela de
> R$ 1,00 fixo**, e a cotação é fiel a ela. O R$ 9,99 da tabela abaixo é de
> **outro cliente** da transportadora.
>
> Medido chamando `consultar` nas DUAS entregas, lado a lado, na mesma conta:
>
> | | nossa (`1255098`) | a do painel (`1253243`) |
> | --- | --- | --- |
> | `cliente` | **22** | **23** |
> | `origem` | JURA EXPRESS (CONTA DE TESTE) | RAY STORE |
> | `km` | 2,681 | 3,800 |
> | `valor` | **1.000** | **9.990** |
>
> **O `cliente` é diferente.** A comparação que fundou este ADR punha lado a lado
> o preço de dois clientes distintos — exatamente o tipo de erro que a ressalva
> de 24/10 já suspeitava ("as duas linhas NÃO são da mesma rota"), e que só se
> fechou quando houve uma entrega NOSSA criada para comparar.
>
> **O que isto muda:** a razão para a agente não dizer preço deixa de ser
> "a cotação mente". Ela passa a ser **"a conta está numa tabela de teste"** —
> que é decisão comercial da Jura, não defeito do módulo. Posta a conta numa
> tabela real, a cotação é o preço, e `preco_divulgavel` pode virar.
>
> **O que isto NÃO muda:** `preco_divulgavel` segue `false`. Virar é decisão do
> dono do produto, por ADR novo, depois de a Jura confirmar a tabela comercial —
> e não por esta emenda.
>
> Medição em [`evidence/d1-primeira-criacao-real/`](../../evidence/d1-primeira-criacao-real/).
>
> ⚠️ Segue valendo que `consultar_valores` devolve o MESMO valor para endereço
> inexistente (`km: 0`), e a recusa por km zero continua necessária: numa tabela
> fixa, preço igual não distingue rota válida de rota que não existe.

---

## O que as specs diziam

A SPEC-01 é construída em volta do valor: o resumo M1 mostra o preço, o SIM é
sobre o preço, e I-1 exige que a mensagem de confirmação contenha o valor. O
único item aberto era de **formato** — ninguém sabia como a cotação respondia.
A ADR-0006 tratou disso, e a medição de 20/10 fechou o formato.

A SPEC-00 §5 listava, em outra linha, "cotação igual ao valor do painel" como
\[NC\] a fechar pelo teste B1.

## O que a medição mostra

| Fonte | Valor |
| --- | --- |
| `consultar_valores`, a API que a agente usaria | **R$ 1,00** |
| Entrega real no painel (código `1253243`) | **R$ 9,99** |

E o R$ 1,00 não varia: 2,14 km, 16,58 km e endereço inexistente devolvem o
mesmo, nos três veículos.

### ⚠️ As duas linhas da tabela NÃO são da mesma rota — e a tentativa de fechar isso falhou

Esta ressalva foi acrescentada em **24/10/2026**, porque o dono do projeto
perguntou se a comparação era legítima. Era uma boa pergunta, e a tabela acima,
como estava escrita, dava a entender mais do que havia sido medido.

**O que foi medido, exatamente:**

- `consultar_valores` devolve R$ 1,00 em **três rotas diferentes**, incluindo uma
  com endereços inventados (`km: 0`).
- A entrega `1253243`, no painel, foi cobrada **R$ 9,99**, numa **quarta** rota.

**Nunca se cotou a rota da entrega 1253243.** A tentativa foi feita em 24/10,
duas vezes, com e sem o sufixo `BRAZIL`: aquele par de endereços devolve
`HTTP 500` com corpo vazio, enquanto outra rota responde 200 no mesmo minuto
(referência §7.7.1). A rota que tem cobrança real conhecida é justamente a que
não cota.

**Por que a decisão (C) continua de pé mesmo assim.** Ela não depende da
comparação lado a lado. Depende de uma afirmação mais simples e integralmente
medida: **o valor que a cotação devolve não responde à distância** — a mesma
resposta para 2,14 km, 16,58 km e um endereço que não existe. Um número que não
muda com a rota não é preço de entrega, e dizê-lo ao cliente é o que P-03
proíbe, independentemente de quanto a Jura cobra.

O R$ 9,99 serve de indício de ordem de grandeza — 10× o cotado — e não de prova
da divergência naquela rota. A prova dessa divergência específica **está em
aberto** \[NÃO MEDIDO\].

A entrega real traz composição (Corrida, Serviço, Retorno, Multa, Adicional), e
só a Corrida está preenchida. O painel também tem um campo **Serviço** — padrão
`ENTREGA PROGRAMADA` — que **a API não expressa**.

## O que isto significa

O \[NC\] deixou de ser dúvida: as duas fontes **discordam**, e a conversa que a
SPEC-01 desenha mostraria ao cliente um número que não é o que a Jura cobra.

Três leituras possíveis, nenhuma medida:

1. A conta cedida é de teste e tem tabela de teste (leitura do dono do projeto).
2. A cotação cai num **Serviço** diferente do que o painel usa, com outra tabela.
3. O endpoint de cotação não está configurado para esta conta, e devolve um piso.

Qualquer uma delas tem a mesma consequência prática hoje.

## Opções

**(A) Mostrar o valor cotado mesmo assim.** É o que a SPEC-01 desenha, e é o que
dá ao piloto o seu valor. Proibido por P-03 e I-5 enquanto o número estiver
medido como errado: a agente afirmaria preço que a fatura desmente, e quem
descobre é o cliente da Jura, depois.

**(B) Parar o módulo até a divergência ser explicada.** Caro e desnecessário:
montar o pedido, identificar o cliente, registrar e passar à Central continuam
corretos e úteis sem preço.

**(C) A agente não diz preço; o resto do caminho segue.** O pedido é montado,
cotado **para registro**, e a entrega é criada pela Central — que vê o valor
real no painel.

## Decisão: (C)

- **A agente não mostra valor ao cliente** enquanto a cotação não bater com a
  cobrança numa medição.
- `cotar` continua existindo e **grava** a cotação: é assim que a divergência
  fica registrada entrega a entrega, e é o que permite comparar com a fatura
  depois. O valor é dado interno, não frase ao cliente.
- O caminho é o que a SPEC-01 §6 já previa: motivo `cotacao_indisponivel` e
  transferência à Central, com o pedido montado e a ficha pronta. A agente
  economiza à Jura a digitação e a identificação do cliente, que é trabalho
  real, mesmo sem fechar sozinha.
- **Isto é gate de produção, não de implementação.** O código está pronto e
  correto nos dois mundos; o que falta é a medição que autoriza falar preço.

## Como isto deixa de ser verdade

Uma medição que compare, **para a mesma entrega**, o valor devolvido por
`consultar_valores` e o valor cobrado no painel. Basta uma entrega real criada
pela Central, com a cotação registrada antes.

**O caminho mais curto hoje**, dado que a entrega `1253243` não cota: pedir à
Jura **outra** entrega já cobrada, conferir que a rota dela cota (200, `km > 0`),
e comparar. Ou, na ordem inversa e mais limpa: cotar uma rota primeiro, pedir à
Central que crie aquela entrega, e ler a fatura. A segunda ordem é melhor porque
elimina a dúvida sobre o `Serviço` ter mudado entre as duas datas.

Fechando, a decisão se inverte por ADR novo, e a SPEC-01 volta a valer inteira —
inclusive I-1, cuja condição 4 já exige o valor na mensagem de confirmação.

Perguntas que encurtam o caminho, e que o dono do projeto leva à Jura:

1. A conta cedida tem tabela de preço real ou de teste?
2. Que **Serviço** a criação por API assume, já que o campo não existe no
   contrato? É o mesmo `ENTREGA PROGRAMADA` do painel?
3. O valor cobrado sai do mesmo cálculo que `consultar_valores` usa?

## O que este ADR não decide

Não decide o que a agente faz quando a cotação **passar** a bater: a redação das
mensagens com preço continua sendo a da SPEC-01 §4, e nada nela muda por aqui.
E não toca a decisão da ADR-0006 sobre `REJEITADO`, que segue inalcançável por
outro motivo.
