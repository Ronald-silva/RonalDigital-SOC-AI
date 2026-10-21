# ADR-0007 — A cotação e a cobrança divergem: o preço sai da conversa até isso fechar

- **Status:** aceito em 2026-10-21. Decide o que a agente faz com preço enquanto a divergência não for explicada.
- **Data:** 2026-10-21
- **Contexto medido em:** três chamadas de `consultar_valores` à instância da Jura (20/10) e dezoito telas do painel do cliente (21/10), registradas em [`referencia-api-tem-entrega-v2.md`](../specs/entregas/referencia-api-tem-entrega-v2.md) §7.4 e §7.5
- **Specs que mudam:** [SPEC-00](../specs/entregas/00-spec-constituicao-do-modulo-de-entregas.md) §5, [SPEC-01](../specs/entregas/01-spec-conversa-e-funcoes-da-agente.md) §4 e §6
- **Lei que se aplica:** SPEC-00 P-01 (o TEM ENTREGA é a fonte oficial de preço), P-03 (nunca inventar preço) e I-5 (só diz o que a API provou)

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
