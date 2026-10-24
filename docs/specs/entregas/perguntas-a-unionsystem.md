# Perguntas à Jura e à Unionsystem — módulo de entregas

Criado em 2026-10-20 · **reescrito em 2026-10-24**, quando três das quatro perguntas
originais já tinham sido respondidas por medição.

> **Estado:** não enviadas.
>
> Quando forem, registrar a data aqui. Quando as respostas vierem, elas viram \[Doc\] na
> [referência](referencia-api-tem-entrega-v2.md) e fecham linhas da SPEC-00 §5.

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

### 4. Cada cliente de vocês tem endereço de retirada fixo?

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
