# SPEC-03 — Gateway e HTTP (Jura Express)

Oct 20, 2026 · @Jose Ronald da Silva

Define a única porta por onde o módulo fala com o TEM ENTREGA: o corpo que sai, o
tempo que espera, o que faz com cada desfecho e como recusa o que não entendeu. É a
spec do Estágio 2: HTTP de verdade, ainda sem tool e sem WhatsApp. Subordinada à
SPEC-00.

O contrato da API, transcrito e rotulado, está em
[`referencia-api-tem-entrega-v2.md`](referencia-api-tem-entrega-v2.md). Esta spec
não repete o contrato: ela decide o que fazer com ele, **principalmente onde ele é
omisso**.

## 1. Escopo

**Cobre:** o transporte, a resolução de credencial, o corpo canônico, tempo e
desistência, a política de reenvio por operação, a validação fail-closed da
resposta, o registro em `delivery_api_calls` e os testes do Estágio 2.

**Não cobre:** tabelas e transições (SPEC-02), tools, autorização e capacidade
(SPEC-04), handoff e ficha (SPEC-05), canais (SPEC-06).

**Três operações, e só três.** `consultar_valores`, `solicitar` e `consultar`.
`cancelar` e `recibo_entregue` existem na API e **não** são implementadas: a
SPEC-00 §1 as põe fora do piloto, e código que não existe não é chamado por engano.

## 2. A regra que organiza esta spec inteira

> **Onde a documentação é omissa, o Gateway recusa — nunca adivinha.**

A referência §6 lista doze itens \[NC\]. Cada um deles vira, aqui, um caminho de
recusa explícito, e não um palpite. É a forma de cumprir P-03 ("nunca inventar") e
I-5 ("só diz o que a API provou") num contrato que não documenta nem o formato do
erro nem o retorno da cotação.

O custo disso é assumido e já estava previsto na SPEC-00 §5: **o piloto começa sem
preço ao cliente**. Não é regressão — é a única leitura honesta de uma cotação cujo
retorno ninguém documentou.

## 3. Onde mora

| Arquivo | Papel |
| --- | --- |
| `lib/entregas/gateway/transporte.ts` | A única função que faz `fetch`. Ninguém mais no módulo chama a rede |
| `lib/entregas/gateway/corpo.ts` | Monta o envelope e serializa; o lugar onde a esquisitice do encoding vive |
| `lib/entregas/gateway/respostas.ts` | Os esquemas Zod por operação e o veredito fail-closed |
| `lib/entregas/gateway/registro.ts` | As duas linhas de `delivery_api_calls`, `requested` e `finished` |
| `lib/entregas/credenciais.ts` | Resolve o par de chaves da conta, decifrando com `fn_encrypt_oauth` |

A fronteira é dura: fora de `gateway/`, nada importa `fetch`, e nada recebe
credencial por parâmetro. Uma cerca de teste vigia as duas coisas (T-26).

## 4. Credencial: resolvida dentro, nunca recebida

P-02 em código. `chamar()` recebe `{ organizationId, accountId, operacao, dados }` e
**nada mais**. As chaves saem de `delivery_accounts` pelo par
`(organization_id, account_id)`, decifradas no servidor; o `base_url` sai da mesma
linha. Não há parâmetro de credencial, de URL nem de `clienteid` em nenhuma
assinatura pública do módulo — é o que torna impossível o modelo escolher a conta
pela qual se cobra.

**Chaves de demonstração ficam em env, não no repositório** (P-10):
`TEM_ENTREGA_DEMO_EMPRESA_ID` e `TEM_ENTREGA_DEMO_CLIENTE_ID`, lidas só por teste e
por script de sondagem. Elas nunca entram em `.env.example` com valor, nunca
aparecem em fixture e nunca são impressas.

Como a documentação publica **três `clienteid` e dois `empresaid` diferentes**
(referência §2), o par que funciona no ambiente de demonstração é \[NC\]: a sondagem
do Estágio 2 descobre qual, e o resultado vira uma linha de \[Obs\] na referência.

## 5. O corpo que sai

```
POST {base_url}/api/v2/entregas/
Content-Type: application/x-www-form-urlencoded

{"header":{"empresaid":"…","clienteid":"…","requisicao":"…"},"dados":{…}}
```

- **O corpo é JSON cru sob `Content-Type` de formulário**, exatamente como a
  documentação descreve (referência §1). Não "consertamos" para
  `application/json`: se o servidor espera formulário e recebe JSON declarado como
  JSON, o corpo pode chegar vazio do outro lado, e o modo de falha é silencioso.
  Saber se ele aceita os dois é \[NC\], e fecha por sondagem — **com registro**,
  nunca por dedução.
- **Nada de corpo que o campo não declare.** `dados` leva só os campos da operação
  (referência §3 a §5). Campo vazio não vai como `null`: vai como string vazia ou
  não vai, no molde dos exemplos.
- **O hash do corpo vai para o registro, o corpo não.** `request_hash` guarda o
  sha256 do corpo **já sem o `header`** — o envelope de credencial nunca é hasheado
  junto, para que o hash não seja um oráculo sobre as chaves.

## 6. Tempo, desistência e reenvio

| Operação | Timeout | Reenvio automático | Por quê |
| --- | --- | --- | --- |
| `consultar_valores` | 15 s | Até 2 tentativas, espera de 1 s | Leitura pura: repetir não cria nada |
| `consultar` | 15 s | Até 2 tentativas, espera de 1 s | Leitura pura |
| `solicitar` | 15 s | **Nunca. Uma tentativa, e só** | I-3: a API não tem idempotência (referência §1); reenviar é arriscar duas entregas |

O timeout de 15 s é \[Proj\], escolhido contra o limite de 2 min da SPEC-02 §3 para
`requested` sem `finished` virar `INCERTO`: 15 s cabe com folga, e um cron que vê
uma linha pendurada há 2 min sabe que o Gateway já desistiu há muito. O tempo real
de resposta da API é \[NC\] — a sondagem mede, e se a mediana chegar perto de 15 s
este número muda por ADR, não por palpite.

**Cada tentativa é um `attempt_id` próprio**, com as suas duas linhas no registro.
Duas tentativas de `consultar` nunca compartilham `attempt_id`: é o que o índice
único `(attempt_id, phase)` da SPEC-02 §2 cobra.

**A ordem é inegociável, e é a mesma do `send_ledger`:** a linha `requested` é
gravada **antes** do `fetch`, e commitada. Se o processo morrer no meio da chamada,
existe a marca de que a chamada partiu — e é essa marca que permite dizer "não sei
se criou" em vez de "não criou".

## 7. O veredito: fail-closed, operação por operação

Nenhuma resposta vira fato por ter devolvido HTTP 200. Cada uma passa por um Zod, e
o que não casa **não é interpretado**.

### `solicitar`

Vira `CRIADO` **só** quando as quatro condições valem juntas:

1. A requisição terminou sem timeout e sem erro de rede.
2. O corpo é JSON válido.
3. `msg` é um array que contém `"OK"`.
4. `cod` está presente e não é vazio, aceito como número ou texto e **normalizado
   para texto** antes de gravar em `tem_entrega_cod` (a referência §3 mostra `cod`
   sem aspas na saída e com aspas na entrada do `consultar`).

**Qualquer outra coisa vira `INCERTO`, não `REJEITADO`.** Isto é deliberado e é o
ponto mais importante da spec: como o **formato do erro é \[NC\]** (referência §6),
o Gateway **não consegue distinguir** "a API recusou" de "a API aceitou e eu não
entendi a resposta". Chamar de `REJEITADO` o que pode ter criado uma entrega é
exatamente o erro que I-3 existe para impedir.

`REJEITADO` fica reservado para quando a API documentar o erro, ou quando a sondagem
provar um formato de recusa — e aí a transição entra por ADR, com o caso medido.

### `consultar`

Vira leitura válida quando o corpo é JSON, `msg` contém `"OK"` e `dados.codigo`
**bate com o código consultado**. Código diferente do pedido é descartado e tratado
como falha de leitura: é barato de checar e fecha a porta para resposta trocada.

**O `status` não é traduzido.** Enquanto a lista de valores e o significado forem
\[NC\] (referência §4), nenhum valor vira frase ao cliente — nem o `"C"` que aparece
no exemplo. A agente diz que a Central confirma o andamento (P-03, I-5). Traduzir
"C" por palpite seria inventar status, que é o que P-03 proíbe por nome.

O que o `consultar` entrega hoje, com segurança: que a entrega **existe** com aquele
código, e os campos que voltam literais (`data_recibo` e `hora_recibo` preenchidos
são fato observável). **Nunca** compare `endereco_*` enviado com o devolvido: os
formatos diferem por construção (referência §4).

### `consultar_valores`

**Não há esquema para validar, porque não há retorno documentado** (referência §5).
Até isso fechar, o Gateway:

- Faz a chamada e **registra a resposta bruta redigida** em `response_redacted` —
  é assim que o formato vira \[Obs\] com prova, em vez de boato.
- **Não devolve valor nenhum** para a camada de cima. `cotar` não grava `quote` e a
  solicitação não vai para `COTADO`.
- O caminho do cliente é o que a SPEC-00 §5 já previa: sem preço pela agente,
  transferência para a Central.

Quando a primeira resposta real for registrada, o campo do valor, a unidade e o
separador decimal viram esquema Zod, com um ADR curto e os testes de contrato — e
`COTADO` passa a existir de verdade. **Nenhuma linha de código adivinha esse formato
antes disso.**

## 8. Redação e registro (P-10)

- `response_redacted` guarda o corpo da resposta **sem cabeçalhos** e com os campos
  de pessoa (`responsavel_coleta`, `responsavel_entrega`, `endereco_coleta`,
  `endereco_entrega`) substituídos por marca de tamanho, nunca pelo texto.
- Credencial não aparece em lugar nenhum: nem em `request_hash` (§5), nem em log,
  nem em mensagem de erro, nem em breadcrumb do Sentry.
- Erro de rede e timeout são registrados como `outcome` `timeout`/`erro` com
  `duration_ms` — e a mensagem do erro é saneada antes de qualquer log, porque
  biblioteca de HTTP costuma ecoar a URL inteira.

## 9. Testes do Estágio 2

Contra um **fake** do TEM ENTREGA, servidor HTTP de verdade subido no teste — não
`vi.mock` de `fetch`. Mock de `fetch` não exercita encoding, timeout real nem corpo
malformado, que é justamente onde esta spec decide.

| ID | Teste | Prova |
| --- | --- | --- |
| T-20 | O corpo que chega ao fake é JSON cru com `Content-Type` de formulário, e o envelope tem exatamente `header` e `dados` | §5 |
| T-21 | A credencial não aparece na assinatura pública: `chamar()` recusa, por tipo, receber chave, URL ou `clienteid` | P-02 |
| T-22 | `solicitar` com timeout do fake gera **uma única** requisição; nenhuma segunda sai | **I-3** |
| T-23 | `solicitar` com 200 e corpo sem `cod` vira `INCERTO`, nunca `CRIADO` nem `REJEITADO` | §7 |
| T-24 | `solicitar` com HTTP 500, com corpo ilegível, e com JSON válido de forma desconhecida: os três viram `INCERTO` | §7 |
| T-25 | A linha `requested` existe no registro mesmo quando a chamada estoura o tempo | §6 |
| T-26 | Cerca: nenhum arquivo do módulo fora de `gateway/` contém `fetch`, e nenhuma função pública do módulo recebe credencial | §3, P-02 |
| T-27 | `consultar` cujo `dados.codigo` difere do consultado é descartado | §7 |
| T-28 | Nenhum valor de `status` vira frase ao cliente — inclusive `"C"` | **I-5**, P-03 |
| T-29 | `consultar_valores` com qualquer corpo registra a resposta e **não** produz `quote` nem leva a `COTADO` | §7 |
| T-30 | `request_hash` não muda quando só a credencial muda, e muda quando um campo de `dados` muda | §5 |
| T-31 | `response_redacted` não contém nome nem endereço do payload enviado | P-10 |
| T-32 | Duas tentativas de `consultar` têm `attempt_id` diferentes e quatro linhas no registro | §6 |

## 10. A sondagem do ambiente de demonstração

Os \[NC\] desta spec não fecham por leitura: fecham por uma chamada registrada. A
sondagem é um script próprio (`scripts/sondar-tem-entrega.ts`), **fora do caminho do
produto**, e obedece a três regras:

1. **Começa pelo que só lê.** `consultar_valores` primeiro, depois `consultar` de um
   código conhecido. Nenhum `solicitar` na primeira rodada.
2. **`solicitar` só com autorização explícita do dono do projeto, uma vez**, porque
   cria entrega no sistema da Unionsystem — e o combinado da SPEC-00 §1 é que o
   piloto não cancela: uma entrega criada por engano fica lá.
3. **Toda resposta vira linha de \[Obs\] na referência**, com data e corpo redigido.
   O que a sondagem não alcançar continua \[NC\], escrito como \[NC\].

| O que a sondagem fecha | Vira |
| --- | --- |
| Formato do retorno de `consultar_valores` | O esquema Zod de §7 e o preço no piloto |
| Qual par de chaves de teste está ativo | Uma linha de \[Obs\] na referência §2 |
| Código HTTP e corpo de sucesso e de erro | A distinção entre `REJEITADO` e `INCERTO` |
| Se `application/json` também é aceito | §5 |
| Tempo real de resposta | O timeout de §6 |

## 11. Pendências desta spec

| Item | Fecha por |
| --- | --- |
| \[NC\] Retorno de `consultar_valores` — sem ele não há preço | Sondagem, ou pergunta à Unionsystem |
| \[NC\] Formato do erro: enquanto for desconhecido, `REJEITADO` não é alcançável | Sondagem; a transição entra por ADR |
| \[NC\] Significado e lista de `status` | Pergunta 4 à Unionsystem |
| \[NC\] O que escrever em `data_entrega`/`hora_entrega` para entrega imediata | Pergunta 2 à Unionsystem |
| \[NC\] Se `solicitar` debita saldo e qual o erro de saldo insuficiente | Pergunta 3 à Unionsystem |
| \[NC\] Base de produção | Unionsystem; o piloto roda em demonstração até lá |
| \[NC\] Tipo de `cod` na resposta real | Sondagem |
| \[Proj\] Timeout de 15 s e 2 tentativas nas leituras | Revisar com a mediana medida na sondagem |
| \[NC\] Limite de requisições da API | Unionsystem; hoje o módulo não paraleliza chamadas |
