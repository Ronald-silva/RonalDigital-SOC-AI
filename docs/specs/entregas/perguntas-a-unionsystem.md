# Perguntas à Jura e à Unionsystem — módulo de entregas

Criado em 2026-10-20 · **reescrito em 2026-10-24**, quando três das quatro perguntas
originais já tinham sido respondidas por medição.

> **Estado:** as perguntas 1, 2 e 3 foram enviadas ao Sr. Raimundo por WhatsApp em
> **24/10/2026, 13:42**. Ele respondeu em **25/10/2026, 11:36–11:37**, e **só uma das
> três foi respondida**. As 4 a 7 seguem sem enviar.

---

## ⚠️ A resposta de 25/10 — o que ela fecha e o que NÃO fecha

**Medir uma resposta é o mesmo trabalho que medir um sistema:** ler o que foi dito, não
o que se esperava ouvir. Transcrição literal, pelo WhatsApp:

> **Raimundo** (citando o bloco inteiro das três perguntas): *"Pode fazer por ela. 👍🏼"*
> **Raimundo:** *"Ele é lançado no sistema e o robô tenta achar o motoboy mais próximo"*

### ✅ Pergunta 2 — RESPONDIDA, e é a resposta perigosa

*"Ele é lançado no sistema e o robô tenta achar o motoboy mais próximo"* quer dizer
**não é isolada**: criar entrega por essa conta dispara busca de motoboy de verdade.

Esta seção já trazia a regra escrita para este caso — *"se for 'aciona de verdade':
precisamos de conta de homologação antes de qualquer teste"* —, e o atenuante também já
estava medido: o painel tem botão **Cancelar Entrega**, então um engano é desfeito por
uma pessoa, ainda que o motoboy possa já ter se movido.

### ❌ Pergunta 1 — NÃO respondida, e é a que trava o preço

Ele não disse se a tabela é real ou de teste. **O R$ 1,00 para qualquer distância segue
sem explicação**, e portanto a [ADR-0007](../../adr/0007-a-cotacao-e-a-cobranca-divergem.md)
continua de pé: a agente **não** diz valor, e `preco_divulgavel` **não** vira.

Nada no que ele escreveu autoriza destravar isso — e tratar "pode fazer por ela" como se
autorizasse seria exatamente o erro que esta casa chama de medir contra a régua errada.

### ❌ Pergunta 3 — NÃO respondida

Não disse se existe conta de homologação com a Unionsystem.

### O que "Pode fazer por ela. 👍🏼" é, e o que não é

É uma resposta **citando o bloco inteiro**, então não endereça pergunta nenhuma em
particular. A leitura natural é *"pode testar com essa conta"* — autorização do dono da
conta, que é dele para dar.

**Mas não se trata uma frase ambígua como autorização para um ato que põe um motoboy na
rua.** Decisão do dono do projeto em 25/10: pedir confirmação explícita, nomeando o ato,
antes do primeiro `solicitar` real.

### O caminho que isto abre

O [ADR-0007](../../adr/0007-a-cotacao-e-a-cobranca-divergem.md) já descreve a medição que
destravaria o preço: **cotar uma rota, criar aquela entrega, e ler a fatura — nessa
ordem**. Uma única entrega real, numa rota que o dono do projeto controle, faria isso
**e** exercitaria o `solicitar` pela primeira vez **e** fecharia a terceira trava
(`estadoAposSolicitar`, que a [ADR-0006](../../adr/0006-o-que-a-documentacao-da-api-fechou-e-abriu.md)
deixou aberta). É o que a tarefa A1 queria do ambiente de demonstração e não conseguiu.

---

## O que JÁ foi respondido, e não se pergunta mais

A versão de 20/10 tinha quatro perguntas e dizia que a primeira bloqueava as outras. Isso
venceu: o dono do projeto obteve as chaves no painel da Jura, e com elas a sondagem
respondeu o resto sozinha.

| Pergunta de 20/10 | Como fechou |
| --- | --- |
| Chaves válidas | O painel da Jura expõe "Chaves para integração" — `empresaid` e `clienteid`. Funcionam |
| Formato de retorno de `consultar_valores` | **Medido** em 21/10 (referência §7.4): `km` e `itens`, um item por veículo |
| Lista de códigos de `status` | **Não é mais necessária.** A API devolve `descstatus` por extenso ao lado da letra (referência §7.6.1) |

**A lição:** três das quatro perguntas se respondiam com uma chave válida e meia hora de
sondagem. Perguntar a terceiro é o caminho mais lento — só vale para o que a medição não
alcança.

---

## O que REALMENTE falta — para a Jura (Sr. Raimundo)

### 1. ⚠️ A conta que me deram tem tabela de preço real ou é de teste?

**O que foi medido:** `consultar_valores` devolve **R$ 1,00** para qualquer trajeto —
2,14 km, 16,58 km e endereço inexistente dão o mesmo valor, nos três veículos. Mas uma
entrega real no painel dessa mesma conta custou **R$ 9,99**.

**Sendo exato sobre o que a medição alcança:** as duas rotas não são a mesma. Tentei cotar
a rota exata da entrega cobrada, e é justamente a que devolve HTTP 500 (aviso C abaixo).
O que está integralmente medido, e já basta para travar o preço na conversa, é que **o
valor cotado não muda com a distância** — inclusive para um endereço que não existe.

**Por que trava o piloto:** enquanto cotação e cobrança divergirem, a agente **não pode
dizer valor** — dizer seria mentir para o cliente, o que o princípio P-03 proíbe
([ADR-0007](../../adr/0007-a-cotacao-e-a-cobranca-divergem.md)).

**O que o piloto perde sem isso:** o cliente recebe o pedido montado e confirmado, mas
alguém da Central precisa ligar para dizer quanto custa. A agente faz a triagem e a
digitação; não fecha a venda sozinha.

### 2. Se eu criar uma entrega de teste por essa conta, sai motoboy de verdade?

**Por que importa:** a conta é de **produção** (`entregas.juraexpress.app.br`) e tem saldo
real. Hoje o módulo está travado em modo `observacao` justamente por não saber a resposta —
o SIM do cliente gera ficha para a Central e **não** chama a API de criação.

**Se a resposta for "é isolada":** destravo e provo o ciclo inteiro, inclusive a criação.
**Se for "aciona de verdade":** precisamos de conta de homologação antes de qualquer teste.

**Nota:** o painel tem botão **Cancelar Entrega**, então uma criação por engano é
desfeita por uma pessoa. O risco é menor que o inicialmente suposto, mas segue sendo
dinheiro e motoboy.

### 3. Vocês conseguem uma conta de homologação com a Unionsystem?

Se existir, resolve as duas perguntas acima de uma vez e permite testar tudo sem risco.

### ✅ 4. Cada cliente de vocês tem endereço de retirada fixo? — RESPONDIDA em 01/11/2026

**Sim, na modalidade "delivery".** Sr. Raimundo, por áudio:

> *"o módulo aí não é padrão, é **delivery** — ou seja, só sai do endereço que
> está cadastrado no sistema. (…) no cadastro do cliente tem modalidade padrão,
> que ele tem que colocar endereço da retirada e endereço da entrega. Quando é
> modelo delivery, ele só preenche o endereço da entrega. E nesse cadastro aí
> que eu te passei está o delivery."*

**Aplicado:** `retirada_padrao` na conta, e a conversa caiu de 4 mensagens do
cliente para 2 — a meta da SPEC-01 §1, atingida pela primeira vez numa conversa
real. Medição em `evidence/retirada-padrao/`.

⚠️ **E a leitura óbvia da resposta dele é FALSA pela API**, o que só se soube
medindo: a API **exige** `endereco_coleta` (sem ele ou vazio, recusa com cinco
mensagens) **e usa o que enviamos** — trocar a coleta muda o km (2,68 → 10,29).
O que ele descreveu é como uma PESSOA preenche o painel. Então o endereço fixo
tem de ser guardado do NOSSO lado, e isso não é duplicação evitável: a API não
tem operação que leia o cadastro do cliente.

### 4-bis (original, mantido para contexto) — Cada cliente de vocês tem endereço de retirada fixo?

**Por que importa:** se tiver, eu cadastro como padrão da conta e a agente **para de
perguntar** — economiza uma mensagem em todo pedido. A SPEC-01 mira em duas mensagens do
cliente; hoje são quatro quando não há retirada padrão.

### 5. Qual o horário de atendimento da Central?

Fora dele a agente avisa e registra o pedido, em vez de prometer resposta imediata.

### 6. Quantos clientes entram no piloto?

Um só ou vários muda como as credenciais são organizadas: cada cliente empresarial tem o
próprio `clienteid` dentro da conta da Jura.

### 7. Quando a Central cria uma entrega a pedido de um cliente, como ela devolve o código?

Preciso do mesmo caminho para a agente conseguir consultar depois (invariante I-4). É a
pendência aberta da SPEC-05.

---

## Para a Unionsystem — via Jura, porque a conta é deles

### 8. ⚠️ Por que `consultar_valores` devolve R$ 1,00 e a entrega foi cobrada R$ 9,99?

O valor cobrado sai do mesmo cálculo da cotação? É a pergunta 1 vista do lado de quem
desenvolveu o sistema.

### 9. ⚠️ Que `Serviço` a criação por API assume?

**É a minha principal suspeita para a pergunta 8.** O painel tem o campo **Serviço**, com
padrão `ENTREGA PROGRAMADA`, e **a API não tem esse campo**. Se a cotação cai num serviço
diferente do que o painel usa, a diferença de preço se explica — e pode ser configuração,
não defeito.

### 10. `data_entrega` e `hora_entrega` do `solicitar` são "Solicitado" ou "Agendamento"?

**O painel tem DOIS pares de data/hora**: "Data/Hora Solicitado" (preenchido com o instante
do pedido, não editável) e "Data/Hora Agendamento" (só com a caixa "Gostaria de Agendar?"
marcada). **A API tem um só.**

**E o que enviar para uma entrega imediata?** Se o campo da API for o de agendamento,
mandar data e hora **agenda** a entrega em vez de pedir para agora — que é o oposto do que
o piloto quer.

### 11. O `solicitar` debita saldo na hora? Qual a mensagem de saldo insuficiente?

Sem isso, a agente não comenta saldo, e um pedido que falha por falta de crédito chega à
Central sem a causa.

### 12. Qual é o formato de erro de NEGÓCIO?

Endereço recusado, saldo, cliente inativo. E — isto é o que mais importa — **esse erro
acontece antes ou depois de a entrega ser criada?**

**Por que importa:** hoje, por não saber, toda falha de `solicitar` é tratada como "não sei
se criou" e vai para conferência humana. Saber a resposta permite distinguir recusa de
incerteza, e reduz trabalho manual da Central.

### 13. Existe limite de requisições por minuto?

### 14. O `cod` devolvido pelo `solicitar` é número ou texto?

A documentação mostra sem aspas na saída e com aspas na entrada do `consultar`.

---

## Três coisas para AVISAR, não perguntar

Mande em **mensagem separada** dos pedidos acima: pedido e alerta de segurança juntos
costumam travar o pedido.

### A. Endereço inexistente não dá erro

Testado com duas ruas inventadas: a API respondeu **`HTTP 200`, `msg: ["OK"]`**, com o mesmo
preço e **`km: "0"`**. Nada na resposta diz "não encontrei".

Um integrador que confiasse na resposta criaria entrega para lugar nenhum. Nós nos
protegemos tratando `km = 0` como recusa, mas pode haver outros integradores.

### B. A resposta de erro devolve as credenciais

Quando o corpo não é JSON válido, a resposta de erro **devolve o corpo inteiro** dentro de
`msg` — e numa chamada real esse corpo traz `empresaid` e `clienteid` em texto claro.

Um integrador que registre respostas de erro passa a **guardar credencial sem saber**. Nós
já tiramos as chaves de tudo que gravamos (SPEC-03 §8), mas o comportamento está no lado
de vocês.

### C. Um par de endereços devolve HTTP 500 com corpo vazio, de forma reproduzível

`consultar_valores` para **RUA RAIMUNDO RESENDE, 55** (coleta) → **AVENIDA BEIRA MAR,
4000** (entrega), em Fortaleza/CE, responde **`HTTP 500` com corpo vazio** — nenhum JSON,
nenhum `msg`. São os endereços de uma entrega real que a plataforma de vocês **executou e
cobrou**, lidos de volta pelo próprio `consultar`.

**Três medições, que descartam as explicações fáceis:**

| O que foi testado | Resultado |
| --- | --- |
| Aquele par, como o `consultar` devolveu | `HTTP 500`, corpo vazio |
| Aquele par, com o sufixo `BRAZIL` acrescentado | `HTTP 500`, corpo vazio |
| Outro par (Aldeota → Meireles), no mesmo minuto | `HTTP 200`, normal |

Então **não é instabilidade** (a API respondia no mesmo instante) e **não é o formato do
endereço** (o sufixo não mudou nada). É aquele par.

**Por que avisamos:** um 500 sem corpo não diz a um integrador o que fazer. Nós tratamos
como "não sei" e mandamos para conferência humana, que é o seguro — mas um integrador que
tratasse 500 como "endereço recusado" diria ao cliente que o endereço é inválido quando
ele é um endereço que vocês já atenderam.

---

## O que fica travado enquanto não houver resposta

| Pergunta | O que ela destrava |
| --- | --- |
| **1 / 8 / 9** (o preço) | A agente dizer valor ao cliente — e o piloto fechar venda sozinho. Tentamos cotar a rota da entrega cobrada para comparar lado a lado: ela é exatamente a que devolve 500 (aviso C) |
| **2 / 3** (a conta) | Provar a criação de entrega de ponta a ponta |
| **4** (retirada padrão) | Uma mensagem a menos em todo pedido |
| **10** (data/hora) | Garantir que o pedido é imediato e não agendado |
| **12** (erro de negócio) | Distinguir recusa de incerteza — menos trabalho manual |

**Nada disso bloqueia o que já está pronto:** identificar o cliente, montar o pedido,
cotar para registro, confirmar e passar à Central com a ficha. Isso funciona hoje e já
economiza digitação e triagem.
