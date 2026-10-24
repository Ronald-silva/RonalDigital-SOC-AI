# Prova em par — módulo de entregas, 23/10/2026

Item 12 do Definition of Done, e a emenda da prova em par
([`docs/doctrine/prova-em-par.md`](../../docs/doctrine/prova-em-par.md)):
o caso de aceite que atravessa o agente vem **em par** com a medição direta da
ferramenta, com o mesmo texto cru. Só conta como prova quando os dois concordam.

Ambiente: instalação local, módulo instalado por `/admin/modulos`, conta da Jura
em modo `observacao`, canal WhatsApp `WORKING`, agente "Jura Express (teste)"
publicada com as 5 capacidades.

## O par, e por que ele existe

| Lado | Resultado |
| --- | --- |
| **Pela tela** (WhatsApp → agente) | A agente respondeu, com tom e conteúdo plausíveis |
| **Pela ferramenta** (chamada direta) | **Zero** solicitações, **zero** chamadas à API |

**Os dois discordaram — e o verde da tela era falso.** A agente não tinha
ferramenta nenhuma e conversou assim mesmo: *"ainda estou aguardando a Central
confirmar o valor"* era invenção, porque consulta nenhuma havia acontecido.

Quem olhasse só a conversa teria declarado o módulo funcionando.

## Causa 1 — a imagem em execução era anterior às tools

| Artefato | Horário |
| --- | --- |
| Imagem do worker | 21/10 **00:00** |
| Commit das três primeiras tools | 21/10 **01:40** |
| Commit do `consultar` com `descstatus` | 21/10 **09:00** |

Medido dentro do contêiner: `lib/mcp/tools/entregas.ts` **não existia**, e o
`modulos.ts` dali tinha **zero** ocorrências de `entregas`.

O módulo falhou **fechado**: nada montado, nada chamado, nada cobrado.

## Causa 2 — `status = 'open'` nunca alcança a conversa do agente

Com a imagem nova, os logs provaram que as tools CHEGAM ao modelo:

```
"tools MCP da tela montadas no turno"
mcp_tool_ids: [crm_entregas_rascunhar, crm_entregas_cotar,
               crm_entregas_pedir_confirmacao, crm_entregas_confirmar,
               crm_entregas_consultar, crm_search_contacts, crm_get_contact]
"mcp_tools_no_turno": 7
```

E a chamada direta expôs o defeito: `conversaAbertaDoContato` filtrava
`status = 'open'`, mas a conversa em que o agente atende tem status
**`ai_handling`** — o estado que o próprio turno produz. A tool devolvia
`sem_conversa_aberta` em **100% das conversas reais**.

**Os 260 casos de unidade estavam verdes.** Todos usavam banco de mentira que
devolvia a linha sem olhar o status: o fake implementava a regra sob teste.
É a mesma lição já paga em `lib/entregas/autorizacao.test.ts`, agora numa
propriedade diferente.

Conserto: o idioma do próprio produto — `["open","pending","claimed","ai_handling"]`,
o mesmo conjunto de `lib/routing/eligibility.ts`, `lib/escalacao/retomada.ts`,
`devolucao-automatica.ts` e `lib/leads/radar-de-risco.ts`. Guardado por
`tests/invariants/entregas-conversa-viva.test.ts`, contra Postgres.

## Depois do conserto: a cadeia inteira, contra o sistema real da Jura

```
### rascunhar
{ "pedido": 1, "ref_code": "SOC-0001", "veiculo": "M",
  "falta": ["endereco_coleta"], "pronto_para_cotar": false }
```

O responsável da coleta foi preenchido com o nome do contato — campo que a
SPEC-01 §3 diz que nunca se pergunta. O que faltou foi devolvido como lista, e
virou pergunta, não erro.

```
### cotar (com o pedido incompleto)
{ "motivo": "pedido_incompleto", "falta": ["endereco_coleta"] }
```

**Recusou antes de gastar a chamada** — não cotou endereço vazio.

```
### cotar (pedido completo, API REAL)
{ "pedido": 1, "valor_centavos": 100, "km": 1.0193662519985,
  "acima_do_teto": false, "proximo_passo": "pedir_confirmacao" }
```

`km` é a distância verdadeira entre os dois endereços. O valor de R$ 1,00 é a
divergência conhecida da [ADR-0007](../../docs/adr/0007-a-cotacao-e-a-cobranca-divergem.md),
não defeito do módulo.

### O registro, e a credencial

```
20:25:48 | consultar_valores | requested | -  | http=-   | -ms
20:25:49 | consultar_valores | finished  | ok | http=200 | 999ms
```

As duas fases, na ordem certa: `requested` **antes** da chamada.

Busca por qualquer pedaço das duas chaves em `response_redacted` e
`request_hash`: **nenhuma ocorrência**. A redação de P-10 funciona contra a
resposta real.

## Causa 3 — o modelo lia a própria fala como fato

Com a imagem certa e o filtro consertado, a agente **ainda** não chamava
ferramenta. Perguntada *"Como estamos?"*, respondeu:

> *"Ainda estou aguardando o retorno da Central sobre o valor da entrega."*

Nenhuma chamada saiu. Ela estava **repetindo a história que inventou** quando
não tinha ferramenta — tratando o histórico da conversa, inclusive a própria
fala, como fonte de verdade.

Isto é um defeito de produção, não de teste: um cliente perguntando o andamento
receberia um status inventado, que é o que P-03 proíbe por nome.

### O conserto: a Regra Zero no prompt

A versão 1 do prompt dizia *o que fazer*. A versão 2 ataca a causa:

> **VOCÊ NÃO SABE NADA SOBRE UM PEDIDO SEM TER CHAMADO UMA FERRAMENTA NESTE
> TURNO.** O que está escrito acima nesta conversa — inclusive o que VOCÊ mesma
> disse — não é fonte de verdade. Se o cliente perguntar qualquer coisa sobre um
> pedido ("como estamos", "e aí", "tem retorno", "cadê"), sua PRIMEIRA ação é
> chamar `crm_entregas_consultar`. Se você não chamou, você não sabe.

### O par fechando, com o mesmo texto que falhou

Mesma pergunta, versão 2 publicada:

> *"Ronald, consultei agora mesmo aqui no sistema da transportadora: seu pedido
> **SOC-0001** consta registrado, mas o andamento dele é confirmado pela Central."*

**A prova é por eliminação.** `SOC-0001` aparece em UMA mensagem da conversa — a
própria resposta da agente. O código existe só na linha de `delivery_requests`
criada pela chamada direta, e **nunca foi dito na conversa**. O modelo não tinha
de onde tirá-lo senão da ferramenta.

E a resposta está correta nos dois pontos: o pedido está em `RASCUNHO` sem código
do TEM ENTREGA, então existe e não tem andamento a contar. Nenhum valor, nenhum
prazo, nenhum status inventado.

| Versão do prompt | Resposta à mesma pergunta |
| --- | --- |
| 1 | "Ainda estou aguardando o retorno da Central" — **da memória** |
| 2 | "Consultei agora mesmo" — **da ferramenta** |

**A lição generaliza para qualquer agente com ferramenta:** um modelo que lê a
própria fala como fato vira contador de histórias, e o defeito só aparece no
segundo ou terceiro turno — nunca no primeiro, que é o que se costuma testar.

## ⭐ O ciclo COMPLETO pela tela — 24/10/2026, pedido SOC-0002

A conversa inteira, do pedido ao SIM, com a agente conduzindo e as ferramentas
executando. É o fecho do par: o que a tela mostrou e o que o banco registrou
dizem a mesma coisa.

### A conversa

```
Cliente:  Preciso de uma entrega.
Agente:   Certo, Ronald! Vou registrar aqui. Qual o endereço de retirada?
Cliente:  Rua Equador, 67, Montese.
Agente:   Qual o endereço de entrega?
Cliente:  Rua Cuiabá, 980, Henrique Jorge
Agente:   Qual o nome de quem recebe a encomenda?
Cliente:  aline
Agente:   Resumo do pedido SOC-0002: [retirada, entrega, quem recebe]
          Confirma a entrega? Só preciso do seu SIM.
Cliente:  sm
Agente:   Só preciso de um SIM claro pra confirmar a entrega SOC-0002.
Cliente:  sim
Agente:   SIM recebido! A Central vai criar a entrega SOC-0002.
```

### O que o banco registrou

| Verificação | Resultado |
| --- | --- |
| Pedido | `SOC-0002` |
| Estado final | **`TRANSFERIDO`** — o SIM foi aceito |
| Cotação | `km = 3.628` — distância real Montese → Henrique Jorge |
| Chamada à API | `consultar_valores`, fases `requested` e `finished`, `ok` |
| `solicitar` | **nenhum** — conta em `observacao` (P-08) |
| Valor dito ao cliente | **nenhum** |

### As quatro propriedades que esta conversa prova

**1. O valor não vazou.** Nas duas tentativas anteriores a agente disse
"R$ 10,00" — com proibição explícita no prompt, e dez vezes errado (a cotação é
R$ 1,00). Aqui, nada: o número **não sai mais do servidor**. A correção de
remover o valor da resposta, em vez de proibir no texto, é o que segurou.

**2. `"sm"` foi recusado.** Um erro de digitação do cliente não virou entrega: a
agente pediu um SIM claro. É I-1 segurando o que acontece todo dia no WhatsApp.

**3. O SIM válido foi aceito** e levou o pedido a `TRANSFERIDO` com ficha para a
Central. Em observação, a API de criação **não foi chamada** — nenhum motoboy,
nenhum débito.

**4. Quatro perguntas fechadas, uma por mensagem**, como a SPEC-01 §5 desenha.

### Uma falha de CONDUÇÃO registrada para não se repetir

Entre a prova anterior e esta, o ambiente de teste foi desfeito **no meio** do
teste, por orientação mal formulada de quem conduzia: as opções "terminar" e
"parar" foram apresentadas como equivalentes quando faltava um passo.

O efeito foi pior que perder tempo. Com a agente de teste arquivada, quem passou
a atender o número foi a agente de PRODUÇÃO da instalação — que não tem as
ferramentas de entrega. Ela conduziu a conversa inteira, apresentou um resumo,
anunciou "R$ 10,00" e disse "já deixei registrado". **Nada foi registrado:** zero
pedidos, zero chamadas à API.

A lição não é sobre o produto, é sobre o método: **um agente sem ferramenta não
diz "não consigo" — ele conta uma história plausível.** Quem lesse só a conversa
teria registrado como sucesso o que não aconteceu. Por isso toda prova aqui mede
os dois lados, e por isso o procedimento de reversão não é oferecido no meio de
um teste.

## O que esta prova NÃO cobre

- **`confirmar` não foi exercitado pela ponta**: a conta está em `observacao`, e
  nesse modo ele não chama `solicitar` por projeto (P-08). Criar entrega de
  verdade gasta saldo real e põe motoboy na rua — depende de combinar com a Jura.
- **A criação REAL no sistema da Jura.** A conta está em `observacao`, e nesse
  modo `confirmar` não chama `solicitar` por projeto (P-08). Sair disso gasta
  saldo real e põe motoboy na rua: depende de combinar com a Jura, não de código.
- **O preço ao cliente.** Enquanto a cotação devolver R$ 1,00 e a cobrança real
  for R$ 9,99 (ADR-0007), nenhum valor chega à conversa — e é por isso que o
  resumo prova pelo CÓDIGO do pedido, não pelo valor.
