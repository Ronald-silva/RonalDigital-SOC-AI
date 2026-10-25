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
| `lib/entregas/gateway/respostas.ts` | O veredito fail-closed por operação, e `estadoAposSolicitar`, onde `REJEITADO` é inalcançável de propósito |
| `lib/entregas/gateway/redacao.ts` | A redação de §8, aplicada à resposta antes de qualquer gravação. Módulo próprio porque o transporte e o registro o usam, e porque a regra nasceu de uma medição (referência §7.2), não de um palpite |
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

- **O corpo é JSON cru**, e isso agora é \[Obs\], não \[Doc\] (referência §7.1). O
  servidor lê o **corpo cru** e faz `json_decode`: medido, `application/json` e
  `application/x-www-form-urlencoded` dão resposta **idêntica**, e o cabeçalho não é
  consultado. Mandamos `application/x-www-form-urlencoded` por ser o que a
  documentação declara, mas o que importa é o corpo.
- **O corpo nunca vai em campo de formulário.** Medido: `json=…`, `data=…` e campos
  planos (`empresaid=…&clienteid=…`) são recusados com `JSON_ERROR_SYNTAX`. É um
  erro fácil de cometer com qualquer cliente HTTP que serialize formulário por
  padrão — e a cerca T-20 existe por isso.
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

**E HTTP 200 não quer dizer nada aqui — isto é \[Obs\], não suposição.** Na sondagem
de 20/10/2026, **todas** as respostas vieram com HTTP 200, inclusive as de erro
(referência §7.1). O envelope é o mesmo nos dois casos: `{"msg":[…]}`. Quem decide é
`msg`, nunca o código HTTP. Um Gateway que tratasse `response.ok` como sucesso
daria "entrega criada" para `{"msg":["Chave da empresa invalida!"]}`.

**O envelope do erro está medido; o significado de cada erro, não.** Sabemos que
erro chega como `msg` com texto diferente de `"OK"`. Não sabemos se um erro de
**negócio** no `solicitar` (saldo, endereço recusado) usa o mesmo envelope, e nem
se ele ocorre antes ou depois de a entrega ser criada. Por isso a regra de
`REJEITADO` abaixo continua fechada.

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
no exemplo. O que a agente repassa é o `descstatus`, que a API escreve por extenso
(referência §7.6.1); sem ele, ela diz que a transportadora não informou o andamento
agora e oferece consultar de novo — **não** que alguém vai confirmar depois, porque
ninguém vai (SPEC-04 §5.5). Traduzir "C" por palpite seria inventar status, que é o
que P-03 proíbe por nome.

O que o `consultar` entrega hoje, com segurança: que a entrega **existe** com aquele
código, e os campos que voltam literais (`data_recibo` e `hora_recibo` preenchidos
são fato observável). **Nunca** compare `endereco_*` enviado com o devolvido: os
formatos diferem por construção (referência §4).

### `consultar_valores`

**Tem esquema desde 21/10/2026** (referência §7.4). Esta seção dizia o contrário
— "não há esquema, `cotar` não grava `quote`, o cliente vai à Central" —, e isso
valeu até a sondagem contra a instância da Jura medir o retorno. A ADR-0006
previu esta virada e disse o que ela destravaria; aconteceu.

A cotação é válida quando o corpo é JSON, `msg` contém `"OK"`, **`km > 0`** e há
ao menos um item com `tipo` e `valor` legíveis. O valor vira centavos sem passar
por float. `itens` traz um por veículo — é por isso que a operação não recebe
`veiculo`: ela devolve todos, e o código escolhe.

**A trava do `km` é a regra mais importante desta spec inteira**, e nasceu de uma
medição: **endereço que não existe não dá erro**. Dois endereços inventados
devolveram `HTTP 200`, `msg: ["OK"]` e o mesmo preço, com `km: "0"`. Nada na
resposta diz "não encontrei". Sem a trava, a agente cotaria um endereço
inexistente, o cliente diria SIM, e a entrega seria criada para lugar nenhum —
motoboy deslocado e cobrança emitida. Por isso `km <= 0` é **recusa**.

Dois detalhes que a API impõe e o código absorve: `"utilitatio"` está escrito
errado lá (aceitamos as duas grafias, para não parar de reconhecer o utilitário
em silêncio se corrigirem), e o `cod` da cotação vale `1` e **não é código de
entrega** — no `solicitar` ele é o número da entrega criada.

**O que ainda impede mostrar o valor ao cliente não é mais o formato, é o
preço.** A conta em uso devolve R$ 1,00 para qualquer distância e qualquer
veículo; a leitura provável é que seja conta de teste (referência §7.4). Isso é
**gate de produção**, não de implementação: o código está pronto e correto nos
dois mundos, e quem decide é a confirmação de que a conta tem preço real.

## 8. Redação e registro (P-10)

- `response_redacted` guarda o corpo da resposta **sem cabeçalhos** e com os campos
  de pessoa (`responsavel_coleta`, `responsavel_entrega`, `endereco_coleta`,
  `endereco_entrega`) substituídos por marca de tamanho, nunca pelo texto.
- **A redação é aplicada à RESPOSTA, não só ao que sai — e isto saiu de uma
  medição, não de zelo.** Quando o corpo não é JSON válido, a API **devolve o corpo
  inteiro de volta** dentro de `msg`, percent-encoded (referência §7.2). Numa chamada
  real esse corpo contém `empresaid` e `clienteid` em texto claro: **a resposta de
  erro da API carrega as nossas credenciais**, e `response_redacted` grava resposta.
  Então, antes de qualquer gravação ou log, o valor das duas chaves é procurado no
  corpo recebido — inclusive percent-encoded — e substituído. Um bug nosso que gere
  JSON malformado basta para disparar esse caminho, então ele não é hipotético.
  Vigiado por T-33.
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
| T-33 | Resposta que ecoa o corpo com as credenciais não grava credencial em `response_redacted`, nem em texto claro nem percent-encoded | **P-10**, §8 |
| T-34 | Resposta `{"msg":["Chave da empresa invalida!"]}` com **HTTP 200** não vira sucesso em nenhuma das três operações | §7 |
| T-35 | O fake que responde corpo em campo de formulário (`json=…`) prova que o Gateway nunca serializa assim | §5 |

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

**Primeira rodada feita em 20/10/2026** (referência §7): nove chamadas de leitura,
nenhum `solicitar`. Ela fechou quatro itens e esbarrou num bloqueio.

| O que a sondagem fecha | Estado |
| --- | --- |
| Se `application/json` também é aceito | **Fechado \[Obs\]**: o cabeçalho é ignorado, o corpo cru é que vale (§5) |
| Código HTTP de sucesso e de erro | **Fechado \[Obs\]**: quem decide é `msg`, nunca o código (§7). 200 em erro E 500 com corpo vazio, os dois medidos |
| Envelope do erro | **Fechado \[Obs\]**: `{"msg":["<texto>"]}`, o mesmo do sucesso |
| Tempo real de resposta | **Fechado \[Obs\]**: 0,21 s a 0,33 s; o timeout de 15 s tem folga (§6) |
| Qual par de chaves de teste está ativo | **Bloqueado**: os três pares publicados devolvem `Chave da empresa invalida!` |
| Formato do retorno de `consultar_valores` | **Bloqueado pelo item acima** — e é o que decide o piloto |
| Valores reais de `status` | Bloqueado pelo mesmo |
| Tipo de `cod` na resposta real | Bloqueado pelo mesmo |

**O bloqueio é de chave, não de contrato.** A sondagem provou que o endereço
responde, que o corpo é interpretado e que a validação roda; o que falta é uma
`empresaid` válida. Sem ela, nenhuma sondagem futura avança um milímetro — pedir a
chave à Unionsystem é o caminho crítico do Estágio 2.

## 11. Pendências desta spec

| Item | Fecha por |
| --- | --- |
| **\[NC\] Uma `empresaid` válida para o ambiente de demonstração** | **Unionsystem. É o caminho crítico: os três pares publicados estão recusados, e sem chave nenhum outro item desta tabela avança** |
| \[NC\] Retorno de `consultar_valores` — sem ele não há preço | Sondagem, assim que houver chave válida |
| \[NC\] Se o erro de NEGÓCIO usa o mesmo envelope do erro de chave, e se ocorre antes ou depois de criar a entrega | Sondagem; enquanto não fechar, `REJEITADO` não é alcançável e a transição entra por ADR |
| \[NC\] Significado e lista de `status` | Pergunta 4 à Unionsystem, ou sondagem com chave válida |
| \[NC\] O que escrever em `data_entrega`/`hora_entrega` para entrega imediata | Pergunta 2 à Unionsystem |
| \[NC\] Se `solicitar` debita saldo e qual o erro de saldo insuficiente | Pergunta 3 à Unionsystem |
| \[NC\] Base de produção | Unionsystem; o piloto roda em demonstração até lá |
| \[NC\] Tipo de `cod` na resposta real | Sondagem com chave válida |
| \[NC\] Limite de requisições da API | Unionsystem; hoje o módulo não paraleliza chamadas |

**Fechados pela sondagem de 20/10/2026 \[Obs\]**, e por isso fora da tabela: o
encoding (corpo cru, cabeçalho ignorado), o código HTTP (irrelevante para o
veredito: 200 em erro e 500 com corpo vazio, os dois medidos), o envelope do erro, e o tempo de resposta — que confirmou o timeout de 15 s
como folgado, então ele deixa de ser \[Proj\] a revisar.
