# Referência — API TEM ENTREGA V2

Oct 20, 2026 · transcrito da documentação pública da Unionsystem Sistemas LTDA
(Postman, "API TEM ENTREGA V2") em 20/10/2026.

> **Por que este arquivo existe.** As specs do módulo citavam \[Doc\] sem que a
> documentação estivesse no repositório: não dava para conferir uma afirmação sem
> abrir uma página de terceiro. Aqui está o contrato transcrito, com a mesma
> rotulagem de evidência da SPEC-00 §5.
>
> **Nenhuma chave aqui.** As chaves de teste que a documentação publica não entram
> neste repositório (SPEC-00, P-10). Elas moram em variável de ambiente, e o nome
> da variável está na SPEC-03 §4.
>
> **Transcrição não é medição.** Tudo abaixo é \[Doc\]. Nada foi chamado: nenhuma
> requisição partiu daqui. O que a documentação não diz está na seção 6, e só vira
> \[Obs\] quando uma chamada real for feita e registrada.

## 1. Forma geral

| Item | Valor | Rótulo |
| --- | --- | --- |
| Método | `POST`, sempre. Não há GET. | \[Doc\] |
| Caminho | Um único: `/api/v2/entregas/` — a operação vai no corpo, não no caminho | \[Doc\] |
| Base de demonstração | `https://demo.tementrega.com.br` | \[Doc\] |
| Base de produção | **não documentada** | \[NC\] |
| `Content-Type` | `application/x-www-form-urlencoded` | \[Doc\] |
| Corpo | Um documento **JSON**, enviado sob aquele `Content-Type` | \[Doc\] |
| Autenticação | Não há cabeçalho de autenticação, assinatura nem HMAC: as duas chaves vão **no corpo** | \[Doc\] |
| Idempotência | Não há chave de idempotência nem cabeçalho de correlação | \[Doc\] |

**A esquisitice do encoding, que não é engano de transcrição.** O corpo é JSON e o
cabeçalho declara formulário. Os cinco exemplos da documentação são coerentes entre
si: dois declaram `Content-Type: application/x-www-form-urlencoded` e três omitem o
cabeçalho usando `curl --data`, cujo padrão é exatamente esse mesmo valor. Então o
que a documentação descreve é: **JSON cru sob `application/x-www-form-urlencoded`**.
Se o servidor também aceita `application/json` é \[NC\] — e trocar por conta própria
é arriscar que o corpo chegue vazio do outro lado.

## 2. Envelope do corpo

```json
{
  "header": { "empresaid": "…", "clienteid": "…", "requisicao": "…" },
  "dados":  { }
}
```

| Campo | O que a documentação diz | Rótulo |
| --- | --- | --- |
| `empresaid` | "CHAVE DA EMPRESA QUE VAI RECEBER OS DADOS" — quem opera a entrega (a Jura) | \[Doc\] |
| `clienteid` | "CHAVE DO CLIENTE QUE ESTA ENVIANDO OS DADOS" — quem pede a entrega | \[Doc\] |
| `requisicao` | `solicitar`, `consultar`, `cancelar`, `recibo_entregue` ou `consultar_valores` | \[Doc\] |

**O que isto decide sobre a pergunta 1 à Unionsystem.** A frase da documentação diz
que o `clienteid` identifica **quem envia**, o que sustenta um par de chaves por
cliente empresarial — e é o que `delivery_accounts` já modela (SPEC-02 §2). O que
continua \[NC\] é se o mesmo `clienteid` pode servir a vários remetentes e se há
limite de contas por empresa.

**A documentação se contradiz nas chaves de exemplo**, e isso importa na hora de
testar: a introdução publica um par; os exemplos de `solicitar`, `consultar` e
`recibo_entregue` usam **outro** par; o de `consultar_valores` usa um terceiro
`clienteid` com o `empresaid` da introdução. São três `clienteid` e dois `empresaid`
diferentes no mesmo documento \[Doc\]. Qual par está ativo no ambiente de
demonstração é \[NC\] — fecha testando.

## 3. `solicitar` — cria a entrega

**`dados`** \[Doc\]:

| Campo | Formato | Obrigatório |
| --- | --- | --- |
| `descricao` | texto | opcional |
| `origem` | identificação da origem (ex.: nome da empresa) | sim |
| `destino` | identificação do destino | sim |
| `notas` | números de nota fiscal ou código de controle | opcional |
| `observacao` | dados complementares | opcional |
| `motoboy` | código do entregador dentro do TEM ENTREGA | opcional |
| `data_entrega` | `YYYY-MM-DD` | sim |
| `hora_entrega` | `HH:MM:SS` | sim |
| `responsavel_coleta` | quem entrega a mercadoria ao entregador | sim |
| `responsavel_entrega` | quem recebe a mercadoria | sim |
| `endereco_coleta` | `RUA,NUMERO,BAIRRO,CIDADE,ESTADO` | sim |
| `endereco_entrega` | mesmo formato | sim |
| `veiculo` | `M` (moto) ou `U` (utilitário) | sim |

**Retorno** \[Doc\]: `{ "cod": CÓDIGO DA ENTREGA, "msg": ["OK"] }` — `msg` é um
**array** de texto, e `cod` aparece **sem aspas**, o que sugere número. Mas o
`consultar` recebe o mesmo código **com** aspas (`"entrega": "1699"`), então o tipo
na ponta é \[NC\]: tratar como número ou texto conforme a resposta real.

**Três ausências que mandam no piloto** \[Doc\], por não existir campo para elas:

- Não há Serviço nem Retorno. Confirma a SPEC-00 §1.
- Não há agendamento, nem campo que signifique "imediata": `data_entrega` e
  `hora_entrega` são sempre preenchidos. **O que escrever ali para uma entrega
  imediata é \[NC\]**, e é a pergunta 2 à Unionsystem.
- Não há campo de preço no pedido. O valor cobrado não é afirmado pela resposta.

**O exemplo contradiz o formato do endereço**: o formato declarado tem cinco partes
(`RUA,NUMERO,BAIRRO,CIDADE,ESTADO`), e os dois exemplos mandam **seis**, com
`,BRAZIL` no fim \[Doc\]. Se a sexta parte é ignorada, exigida ou atrapalha a
geocodificação é \[NC\].

## 4. `consultar` — lê uma entrega

**`dados`**: `{ "entrega": "CÓDIGO DA ENTREGA RETORNADO NA SOLICITAÇÃO" }` \[Doc\].

**Retorno** \[Doc\]: `{ "msg": ["OK"], "dados": { … } }`, com `codigo`, `descricao`,
`status`, `origem`, `destino`, `notas`, `observacao`, `data_entrega`,
`hora_entrega`, `responsavel_coleta`, `responsavel_entrega`, `endereco_coleta`,
`endereco_entrega`, `veiculo`, `data_recibo` e `hora_recibo`.

Duas leituras que valem para as specs:

- **`notas` volta no `consultar`** \[Doc\]. Fecha metade da pendência \[NC\] B7/C5
  da SPEC-00; se aparece também na listagem do painel segue \[NC\].
- **O endereço volta em outro formato.** Vai como `RUA,NUMERO,BAIRRO,CIDADE,ESTADO`
  e volta como `RUA, NUMERO - BAIRRO, CIDADE - ESTADO` \[Doc\]. **Nunca compare o
  endereço enviado com o devolvido por igualdade de texto** — eles não batem por
  construção.

**`status` é o buraco mais perigoso.** A documentação mostra um único valor, `"C"`,
dentro de um exemplo, e **não diz o que ele significa**, nem lista os outros
valores possíveis \[Doc\]. Não há tabela de estados. Enquanto isso não fechar, o
módulo não traduz status nenhum para o cliente (SPEC-00, P-03 e I-5): é a pergunta
4 à Unionsystem.

## 5. `consultar_valores` — a cotação

**`dados`** \[Doc\]: só `endereco_coleta` e `endereco_entrega`.

**Duas consequências, e as duas são grandes:**

- **Não há `veiculo` na cotação** \[Doc\]. O preço pedido não distingue moto de
  utilitário — então o valor cotado pode não ser o valor da entrega que será criada
  com `veiculo: "M"`. Como o piloto é só moto (SPEC-00 §1), o risco diminui, mas não
  é zero, e só fecha comparando cotação e cobrança reais.
- **O retorno não está documentado** \[NC\]. As outras quatro operações têm a seção
  "FORMATO DO RETORNO"; esta não tem. **Não se sabe o nome do campo do valor, a
  unidade (reais ou centavos), o separador decimal, se vem distância, nem o formato
  do erro.**

Este é o item que trava o preço no piloto. Enquanto ele for \[NC\], vale o que a
SPEC-00 §5 já previu: **piloto sem preço ao cliente, a Central cria**. A SPEC-03
§6 diz como o Gateway se comporta até lá.

## 6. O que a documentação não diz

| Item | Rótulo | Por que importa |
| --- | --- | --- |
| Formato do retorno de `consultar_valores` | \[NC\] | Sem ele não há preço ao cliente |
| Significado de `status` e a lista de valores | \[NC\] | Sem ele o módulo não narra andamento (I-5) |
| Formato do erro: corpo, código HTTP, o que `msg` traz quando falha | \[NC\] | Decide o que é erro definitivo (`REJEITADO`) e o que é incerto (`INCERTO`) |
| Código HTTP de sucesso e de falha | \[NC\] | O Gateway não pode decidir só pelo HTTP |
| Base de produção | \[NC\] | O piloto roda em demonstração até fechar |
| Tipo de `cod` (número ou texto) | \[NC\] | `delivery_requests.tem_entrega_cod` guarda texto; a normalização precisa da resposta real |
| Limite de requisições, tempo de resposta esperado, janela de manutenção | \[NC\] | Define o timeout do Gateway |
| O que acontece ao repetir o mesmo `solicitar` | \[NC\] | É o motivo de I-3 existir: na dúvida, não reenviar |
| Saldo: se `solicitar` debita e qual o erro de saldo insuficiente | \[NC\] | Pergunta 3 à Unionsystem |
| O que escrever em `data_entrega`/`hora_entrega` para entrega imediata | \[NC\] | Pergunta 2 à Unionsystem |
| Se o corpo também é aceito como `application/json` | \[NC\] | Trocar por conta própria arrisca corpo vazio do outro lado |

## 7. Medições \[Obs\] — sondagem de 20/10/2026

Nove chamadas ao ambiente de demonstração, todas **somente de leitura**
(`consultar_valores` e `consultar`). Nenhum `solicitar` foi chamado: nada foi
criado no sistema da Unionsystem. Autorizada pelo dono do projeto.

### 7.1 O que ficou provado

| Medição | Resultado | Vira |
| --- | --- | --- |
| **Erro vem com HTTP 200** | As nove respostas da sondagem, inclusive as de erro, vieram `HTTP 200` | **O código HTTP não é sinal de sucesso.** O veredito é `msg`. ⚠️ Mas 200 também **não é garantido** — ver §7.7 |
| **Envelope do erro** | `{"msg":["<texto do erro>"]}` — mesmo envelope do sucesso, com outro conteúdo | Fecha o \[NC\] "formato do erro" no que diz respeito ao envelope |
| **`Content-Type` é irrelevante** | `application/json` e `application/x-www-form-urlencoded` deram resposta **idêntica** | O servidor lê o **corpo cru** e faz `json_decode`. O cabeçalho não é consultado |
| **Corpo em campo de formulário quebra** | `json=…`, `data=…` e campos planos (`empresaid=…&clienteid=…`) devolveram `JSON_ERROR_SYNTAX` | Confirma a regra da SPEC-03 §5: o corpo vai **cru**, nunca em campo de formulário |
| **Tempo de resposta** | 0,21 s a 0,33 s em nove chamadas | O timeout de 15 s da SPEC-03 §6 tem folga larga |
| **Ordem da validação** | A chave da empresa é conferida **antes** da operação e antes de `dados`: corpo sem `header` nenhum e `requisicao` inexistente deram a mesma mensagem | O erro de chave não prova nada sobre o resto do corpo |
| `Content-Type` da resposta | `application/json` | — |

### 7.2 A descoberta que muda a regra de redação (P-10)

Quando o corpo não é JSON válido, a resposta de erro **devolve o corpo inteiro de
volta**, percent-encoded, dentro de `msg`:

```
{"msg":["Nao conseguimos processar os dados do Body. Mensagem:  - JSON_ERROR_SYNTAX:
 Erro de sintaxe, JSON malformado - Body: empresaid=0fc0c…&clienteid=907d5…&requisicao=…"]}
```

Numa chamada real, o corpo contém `empresaid` e `clienteid` em texto claro. Então
**a resposta de erro da API pode conter as nossas credenciais** — e `response_redacted`
grava resposta. Um bug nosso que gere JSON malformado basta para que a credencial
vá parar no registro, que é exatamente o que P-10 proíbe.

A regra que sai daqui está na SPEC-03 §8: a redação é aplicada **à resposta
também**, não só ao que sai. O valor das chaves é procurado e substituído no corpo
recebido antes de qualquer gravação ou log.

### 7.3 O que a sondagem **não** conseguiu, e por quê

**Nenhuma das três chaves publicadas na documentação funciona.** Os três pares da
§2 — e um cruzamento entre eles — devolveram a mesma mensagem:

```
{"msg":["Chave da empresa invalida!"]}
```

O mesmo valeu para `consultar` e para `consultar_valores`. Como a §7.1 mostra que o
corpo foi **lido e interpretado corretamente** (um corpo malformado dá outra
mensagem, bem diferente), a conclusão é que as chaves foram de fato lidas e
recusadas: elas estão expiradas, rotacionadas ou nunca valeram neste ambiente.

**Portanto continuam \[NC\], e só fecham com uma chave válida:**

- o formato do retorno de `consultar_valores` (o campo do valor, a unidade, o
  separador decimal, se vem distância) — o item que decide o piloto;
- o retorno de sucesso real de `consultar`, com os valores de `status` que o
  ambiente produz;
- o tipo de `cod` na resposta real de `solicitar`;
- se um erro de negócio (saldo, endereço inválido) usa o mesmo envelope do erro de
  chave.

## 7.4 Sondagem da instância da JURA — 21/10/2026

Três chamadas de `consultar_valores`, **somente leitura**, contra
`https://entregas.juraexpress.app.br` (versão 2.1.39). Nenhum `solicitar`: nada
foi criado. As credenciais vieram da tela "Chaves para integração" do painel da
Jura e **não** estão neste repositório (P-10).

**A Jura tem instância PRÓPRIA do TEM ENTREGA.** Não é o `demo.tementrega.com.br`
nem um servidor único da Unionsystem: cada transportadora roda a sua. Por isso
as chaves publicadas na documentação nunca iam funcionar — eram de outro
servidor. `delivery_accounts.base_url` existe por isso.

### O retorno de `consultar_valores`, que a documentação não traz

```json
{"dados":{"km":"2.1434887952179","itens":[
   {"tipo":"moto","valor":"1.00","retorno":0},
   {"tipo":"passeio","valor":"1.00","retorno":0},
   {"tipo":"utilitatio","valor":"1.00","retorno":0}]},
 "cod":1,"msg":["OK"]}
```

| Campo | Forma \[Obs\] | O que decide |
| --- | --- | --- |
| `km` | Texto, ponto decimal, precisão cheia | A trava do endereço (abaixo) |
| `itens` | Um por veículo, **os três sempre** | Fecha o \[NC\] "a cotação não recebe `veiculo`": ela devolve todos, e o código escolhe |
| `valor` | Texto, ponto decimal, 2 casas | Convertido a centavos sem passar por float |
| `retorno` | **A forma VARIOU** — número `0` em 21/10, texto `"0,00"` em 24/10 (§7.7.2) | A **cotação** expressa retorno, embora o `solicitar` não tenha campo para ele |
| `cod` | `1` | **NÃO é código de entrega.** No `solicitar` ele é o número da entrega criada |
| `tipo` | `moto`, `passeio`, `utilitatio` | **`utilitatio` está escrito errado na API.** O código aceita as duas grafias |

### ⚠️ Endereço inexistente responde OK

Dois endereços inventados devolveram **`HTTP 200`, `msg: ["OK"]`, o mesmo preço**
— e `km: "0"`. Nada na resposta diz "não encontrei". **A distância zerada é o
único sinal.**

Sem tratar isso, o agente cotaria um endereço que não existe, o cliente diria
SIM, e a entrega seria criada para lugar nenhum — motoboy deslocado e cobrança
emitida. Por isso `km <= 0` é **recusa** no Gateway (SPEC-03 §7), não aviso.

### ⚠️ O preço não varia com a distância

| Trajeto | `km` medido | Valor (moto) |
| --- | --- | --- |
| Aldeota → Meireles | 2,14 | R$ 1,00 |
| Aldeota → Caucaia | 16,58 | R$ 1,00 |
| Endereços inventados | 0 | R$ 1,00 |

Os três veículos devolvem o mesmo valor em todos os casos. O que está **medido**
é só isto: o valor não varia com a distância, não varia por veículo, e vale
R$ 1,00.

**A explicação mais provável é \[Hip\], não fato:** a conta foi cedida pela Jura
**para teste**, e uma conta de teste normalmente não carrega a tabela de preços
real. A primeira versão deste parágrafo afirmava que "a tabela da instância não
está configurada" — isso é inferência vestida de medição, e nem sequer é a
inferência certa: o que foi exercitado é **uma conta** (`clienteid`), não a
instância. Se o preço é por conta, por rota ou por instância, ninguém mediu.

**O que fecha:** uma cotação com a conta de um cliente real da Jura, ou a Jura
dizendo qual tabela essa conta usa.

**A consequência que vale independente da causa:** nenhum valor vindo desta conta
pode ser mostrado a um cliente real. Confirmar que a conta em uso tem preço de
verdade é **condição para ligar o preço na conversa** — um gate de entrada em
produção, não um detalhe de implementação.

**E a pergunta de risco que isto abre:** se a conta de teste vive dentro da
instância de **produção** da Jura, um `solicitar` com ela pode gerar entrega e
despacho reais. Antes de qualquer teste de criação, a Jura precisa dizer se esta
conta é isolada ou se ela aciona a operação de verdade. Enquanto não disser,
`solicitar` não é exercitado (SPEC-03 §10, regra 2).

## 7.5 O painel da Jura \[Obs\] — telas de 21/10/2026

Telas do painel do cliente em `entregas.juraexpress.app.br`, cedidas pelo dono
do projeto, com acesso dado pelo Sr. Raimundo. **Nenhum nome, telefone ou
endereço das telas entra aqui** (P-10): o que se registra é formato e
vocabulário.

Isto é \[Obs\] **do painel**, e painel não é API. Onde os dois discordarem,
quem manda sobre o que o módulo faz é a API — o painel diz o que a operação
humana enxerga, que é outra coisa.

### 7.5.1 ⚠️ A cotação e a cobrança DIVERGEM

| Fonte | Valor |
| --- | --- |
| `consultar_valores`, a API que o agente usaria | **R$ 1,00** |
| Uma entrega real no painel (código `1253243`) | **R$ 9,99** |

A entrega real traz a composição: Valor Corrida R$ 9,99, Valor Serviço R$ 0,00,
Valor Retorno, Valor Multa e Valor Adicional zerados, **Total R$ 9,99**.

Isto converte o \[NC\] "cotação igual ao valor do painel" (SPEC-00 §5) de dúvida
em **divergência medida**, e muda o peso dela: um agente que cotasse R$ 1,00
numa entrega cobrada a R$ 9,99 estaria **mentindo sobre preço** ao cliente da
Jura — o que P-03 proíbe por nome.

**Pista da causa, ainda \[Hip\]:** o painel tem um campo **Serviço** (padrão
`ENTREGA PROGRAMADA`) que a API **não expressa**. A cotação pela API pode cair
em outro serviço, com outra tabela. Não medido.

### 7.5.2 O saldo é dinheiro de verdade

A conta mostra **saldo disponível** e tem tela de **Recarga de Crédito**, com
histórico. Existe, portanto, débito por entrega — parte da pergunta 3 à
Unionsystem.

**Consequência operacional:** um `solicitar` com esta conta gasta saldo real e
põe um motoboy na rua. Continua valendo a regra da SPEC-03 §10: só com
autorização explícita, uma vez.

### 7.5.3 ⚠️ Correção de uma afirmação anterior: a Central CONSEGUE cancelar

A tela de detalhes tem os botões **Cancelar Entrega** e **Confirmar Retorno
Recibo**. Os documentos deste módulo vinham repetindo que "uma entrega criada
por engano fica lá, porque o piloto não implementa `cancelar`". A primeira
metade é falsa: o piloto não cancela **pela API**, mas uma pessoa cancela **pelo
painel**.

O risco de um teste de criação é menor do que estava escrito — segue sendo
dinheiro e motoboy real, mas tem desfazer humano.

### 7.5.4 O painel tem o que a API não tem

| Campo do painel | Na API |
| --- | --- |
| **Serviço** (`ENTREGA PROGRAMADA`) | não existe |
| **Retorno** (`NÃO`) | não existe no `solicitar`; existe por item na cotação |
| **"Gostaria de Agendar?"** + Data e Hora de Agendamento | não existe |
| **Roterizar** / **Múltiplas Destinos** | não existe — fora do piloto |
| **Entregador** | `motoboy` (opcional) |
| **Nº do Pedido** | `notas` |
| **Complemento / Observações** | `observacao` |

**⚠️ O painel tem DOIS pares de data/hora, a API tem UM.** "Data/Hora
Solicitado" vem preenchido com o instante do pedido e não é editável; "Data/Hora
Agendamento" só vale com a caixa marcada. A API tem só `data_entrega` e
`hora_entrega`. **Qual dos dois pares ela é** continua \[NC\] — e a pergunta
ficou mais perigosa: se for o agendamento, mandar data e hora **agenda** a
entrega em vez de pedir para agora.

### 7.5.5 O vocabulário de status do painel

**Situação: `SOLICITADO`**, numa entrega cujo `Tipo` é `NORMAL` e `Veículo` é
`MOTO`. A tela traz seis carimbos de tempo, que são as etapas do ciclo:

```
Solicitado → Enviado → Aceito → Chegou → Retirado → Entregue
```

Mais `Data Entregue`, `Recibo Devolvido`, `Recebedor`, `Documento`, e dois
quilômetros distintos: **KM Rota** e **KM Cobrança** (3,80 e 0,00 na entrega
observada).

**O que isto NÃO fecha:** a API devolve `status` como letra (o exemplo da
documentação traz `"C"`), e nenhuma medição ligou letra a nome ainda. O caminho
para fechar é um `consultar` do código `1253243`, cuja situação no painel é
`SOLICITADO` — leitura pura, e a primeira linha da tabela.

### 7.5.6 A ordem dos campos da ficha

Os blocos de endereço do painel vêm assim:

```
Coleta:   RESPONSÁVEL / ORIGEM  / ENDEREÇO
Entrega:  RESPONSÁVEL / DESTINO / ENDEREÇO
```

A ficha da SPEC-01 §6 põe o endereço primeiro e o responsável depois. Quem copia
para o painel lê na ordem de cima — vale alinhar a ficha a ela, para a Central
não ter de reordenar campo a campo, que é onde nasce erro de digitação.

O endereço aparece no formato de saída já conhecido (vírgula e traço), com
`BRAZIL` no fim.

## 7.6 ⭐ A resposta REAL do `consultar` — 21/10/2026

Um `consultar` do código `1253243`, leitura pura. **A primeira resposta de
sucesso que o módulo viu**, e ela corrige a documentação em três pontos.

```json
{"msg":["OK"],"dados":{"codigo":"1253243","descricao":"…","status":"A",
 "descstatus":"Solicitado","origem":"…","destino":"…","notas":"001",
 "observacao":null,"data_cadastro":"2026-10-19","hora_cadastro":"17:24:29",
 "cliente":"23","responsavel_coleta":"…","responsavel_entrega":"…",
 "endereco_coleta":"…","endereco_entrega":"…","veiculo":"M",
 "data_recibo":null,"hora_recibo":null,"valor":"9.990","km":"3.800",
 "motoboy":null,"nomemotoboy":null,
 "lat_coleta":"…","long_coleta":"…","lat_entrega":"…","long_entrega":"…"}}
```

### 7.6.1 ⭐ `descstatus`: a API diz o status POR EXTENSO

A documentação só mostra `status`, uma letra. A resposta real traz **também**
`descstatus` — aqui, `"Solicitado"`, que é exatamente o que o painel exibe.

Isto **reverte** a consequência 3 da [ADR-0006](../../adr/0006-o-que-a-documentacao-da-api-fechou-e-abriu.md):
o módulo nasceu sem poder narrar andamento porque traduzir a letra por conta
própria é adivinhação. Repassar o que a API **escreveu** não é — é o que I-5
pede. A letra crua segue sem virar frase; o texto da API, sim.

Sem `descstatus` na resposta, não há o que narrar, e o código devolve `null` em
vez de inventar.

### 7.6.2 ⚠️ O valor tem TRÊS casas, e isso quebrou o nosso parser

`"valor":"9.990"` — três casas decimais. O `consultar_valores` devolve duas
(`"1.00"`). **Dois endpoints da mesma API, duas precisões.**

O parser do módulo aceitava até duas e **recusava** `"9.990"`: em produção, todo
valor real de entrega teria chegado como ilegível, e o pedido iria à Central sem
motivo aparente. Corrigido para três casas, com a terceira arredondada.

**O ponto é separador DECIMAL, e isso é confirmado por duas leituras
independentes:** o painel mostra **R$ 9,99** para esta mesma entrega, e o `km`
da mesma resposta vem `"3.800"` — 3,8 km, não 3.800 km, numa corrida dentro de
Fortaleza.

### 7.6.3 Os nomes dos campos não são os da documentação

A documentação descreve a resposta do `consultar` com `data_entrega` e
`hora_entrega`. A resposta real traz **`data_cadastro`** e **`hora_cadastro`**.
Quem tivesse escrito código contra a documentação leria `undefined`.

### 7.6.4 O que a resposta traz e ninguém esperava

| Campo | Para quê |
| --- | --- |
| `lat_coleta` / `long_coleta` / `lat_entrega` / `long_entrega` | A API **geocodifica**. É um sinal de endereço entendido mais forte que `km > 0` |
| `valor` | O valor REAL da entrega — é por aqui que a divergência da [ADR-0007](../../adr/0007-a-cotacao-e-a-cobranca-divergem.md) pode ser medida entrega a entrega, sem olhar o painel |
| `nomemotoboy` | O nome do entregador quando atribuído. **Posição e previsão continuam não existindo** |
| `cliente` | Um identificador interno da conta no TEM ENTREGA |
| `notas` | Volta com o que foi enviado — confirma que o `ref_code` reconcilia |

**Os dois endereços voltam em formatos DIFERENTES na mesma resposta**: o de
coleta com traço (`RUA X, 1 - BAIRRO , CIDADE - CE, BRAZIL`) e o de entrega só
com vírgulas. Mais uma razão para nunca comparar endereço enviado com devolvido.

## 7.7 ⚠️ HTTP 500 com corpo VAZIO existe — 24/10/2026

A §7.1 dizia que todas as respostas vinham com `HTTP 200`. Isso valia para as
nove chamadas da sondagem e **não é regra**.

Medido em 24/10, num `consultar_valores` com os endereços de uma entrega real
(os mesmos que o `consultar` daquela entrega devolveu, convertidos para o formato
de vírgulas):

```
[HTTP=500]
(corpo vazio — nenhum `msg`, nenhum JSON)
```

**O que isto muda e o que NÃO muda:**

- **Não muda** a regra do veredito: `msg` continua sendo quem decide, e um `200`
  continua não provando nada. O 500 só acrescenta que **o contrário também vale**
  — há casos em que a API nem chega a responder no envelope dela.
- **Muda** a afirmação "sempre 200", que era generalização de nove medições.

**O Gateway já tratava este caso**, e isso foi verificado depois do fato: corpo
vazio não casa com nenhum esquema, vira `nao_entendido`, e o pedido vai à Central
sem preço. Em `solicitar` viraria `INCERTO`, nunca `REJEITADO`. É a falha fechada
da SPEC-03 §7 funcionando num caso que ninguém tinha previsto.

### 7.7.1 ⭐ O 500 é do PAR DE ENDEREÇOS, não da API — 24/10/2026

A primeira medição não distinguia três hipóteses: endereço, intermitência ou
estado do servidor. Duas chamadas de controle, no mesmo minuto, separaram as três.

| Chamada | Rota | Resultado |
| --- | --- | --- |
| **A** | A MESMA da entrega real, agora **com** o sufixo `BRAZIL` | `HTTP 500`, corpo vazio |
| **B** | Aldeota → Meireles (rota já conhecida) | `HTTP 200`, `km: "2.1434887952179"`, R$ 1,00 |

**O que cada uma elimina:**

- **B elimina a intermitência e o estado do servidor.** A API estava de pé e
  respondendo normalmente no mesmo instante. Não é instabilidade.
- **A elimina o formato do endereço.** A hipótese era que a vírgula dupla ou a
  falta do sufixo `BRAZIL` causasse o erro. Com o sufixo acrescentado, o 500 é o
  mesmo.

**Portanto o 500 é reproduzível para aquele par de endereços** (RUA RAIMUNDO
RESENDE, 55 / AVENIDA BEIRA MAR, 4000), e só para ele entre os pares medidos —
duas vezes, com e sem `BRAZIL`. É **defeito do lado da Unionsystem**, e por isso
entra na lista de coisas a AVISAR
([perguntas-a-unionsystem.md](perguntas-a-unionsystem.md)), não na de perguntar.

**O que isto NÃO resolve:** a comparação cotação × cobrança na MESMA rota segue
impossível por este caminho — a rota que tem entrega real cobrada é justamente a
que não cota. Para fechar a §7.5.1 é preciso **outra** entrega real, cuja rota
cote. Ver a ADR-0007.

### 7.7.2 ⚠️ A API trocou a representação de `retorno` entre duas medições

O corpo de `consultar_valores` da chamada **B** acima, comparado ao de 21/10 na
§7.4 — **mesma rota, mesma conta, mesmo endpoint**:

| Medição | `retorno` |
| --- | --- |
| 21/10/2026 | `0` — **número** |
| 24/10/2026 | `"0,00"` — **texto, com VÍRGULA** |

O `valor` continuou `"1.00"`, com PONTO. Então a mesma resposta usa **dois
separadores decimais diferentes em dois campos vizinhos**.

**Isto achou um defeito no nosso código.** A leitura era
`Number(item.retorno) || 0`, e `Number("0,00")` é `NaN`: o `|| 0` devolvia zero,
que por acidente é o valor certo. Com retorno diferente de zero no formato novo
(`"5,00"`), a leitura daria **zero em silêncio** — dinheiro perdido sem erro
nenhum. Consertado: o campo passa por `valorEmCentavos`, que aceita ponto e
vírgula, e virou `retornoCentavos` para dizer a unidade no nome. Vigiado em
`lib/entregas/gateway/gateway.test.ts` com os dois corpos reais.

**A lição, que é a mesma da §7.6.2:** nesta API, a forma de um campo de dinheiro
não é contrato. `"1.00"`, `"9.990"` e `"0,00"` saíram todos do mesmo sistema.
Todo campo de valor passa pelo mesmo leitor tolerante, e nenhum confia na forma
da última vez que se olhou.

## 8. Ambiente de demonstração

`https://demo.tementrega.com.br` — painel com empresa, usuário e senha `demo`,
segundo a documentação \[Doc\]. É onde se confere se uma entrega criada pela API
aparece.

As chaves de teste publicadas ficam **fora do repositório**, em variável de
ambiente (SPEC-03 §4). Elas são de terceiro e de demonstração: não são segredo
nosso, e ainda assim não viram arquivo aqui.

### 8.1 ⚠️ As três chaves publicadas NÃO funcionam mais — medido em 24/10/2026

A §2 registrava que a documentação se contradiz nas chaves de exemplo, e deixava
\[NC\] **qual par está ativo**. Fecha agora, e a resposta é **nenhum**.

A coleção Postman pública (`documenter.getpostman.com/view/6682399/Tz5tYw4i`,
lida crua pela API do documenter) traz três pares distintos:

| Onde aparece | `empresaid` | `clienteid` |
| --- | --- | --- |
| Introdução ("essas são as chaves de teste") | `0fc0c172…` | `c1f45bdd…` |
| `solicitar`, `consultar`, `cancelar`, `recibo_entregue` | `573093f6…` | `7dc4bb7f…` |
| `consultar_valores` | `0fc0c172…` | `907d5712…` |

Os três — mais a combinação cruzada — foram chamados em `consultar_valores`
contra `demo.tementrega.com.br/api/v2/entregas/`, o endereço que a própria
coleção declara. **Os quatro devolveram `{"msg":["Chave da empresa invalida!"]}`.**

A instância de demonstração está no ar e a API dela responde: a mesma chamada com
chave inventada devolve a mesma recusa, e a instância da Jura, com chave válida,
devolve cotação normal no mesmo minuto. Então não é forma do corpo nem endereço —
**as chaves publicadas foram revogadas ou trocadas**, e a documentação não
acompanhou.

### 8.2 ⚠️ O ambiente de demonstração roda outra VERSÃO — e isso vale mais que as chaves

O rodapé das duas telas, lido em 24/10/2026:

| Instância | Versão no rodapé |
| --- | --- |
| `entregas.juraexpress.app.br` (produção da Jura) | **2.1.39** |
| `demo.tementrega.com.br` (demonstração) | **1.43** |

**A demonstração está uma major inteira atrás da produção.** Isso muda o valor de
testar lá, e não só o acesso: um `solicitar` bem-sucedido na 1.43 provaria que o
NOSSO código chama certo e trata a resposta — o que não é pouco —, mas **não**
provaria como a 2.1.39 da Jura se comporta. As duas divergências que já custaram
conserto nesta branch (o valor de três casas, a vírgula no `retorno`) foram
exatamente diferenças de formato entre medições; supor que duas versões distintas
concordam é a mesma aposta, maior.

Some-se a isto que o login `demo`/`demo`/`demo` **não entra** (medido em 24/10
pelo dono do projeto: a tela pede código da empresa, usuário e senha, e recusa), e
a Tarefa A1 deixa de ser o atalho que parecia. Ela vira pedido de conta de
homologação à Unionsystem — a pergunta 3 da lista —, com a ressalva de perguntar
também se a homologação roda a mesma versão da produção.

**Consequência prática:** provar a criação de entrega sem tocar na conta de
produção da Jura depende de chaves de demonstração **novas**, obtidas no painel
(`demo`/`demo`/`demo`) ou pedidas à Unionsystem. Ver a Tarefa A1 do
[plano de execução](PLANO-DE-EXECUCAO.md).

**Para refazer esta medição** (as chaves podem voltar a valer):

```bash
curl -s -X POST https://demo.tementrega.com.br/api/v2/entregas/ \
  --data '{"header":{"empresaid":"0fc0c1728d4125462e9eefaa107e1565",
           "clienteid":"c1f45bdd0fa4e19fee0b14d486adecd1",
           "requisicao":"consultar_valores"},
           "dados":{"endereco_coleta":"AVENIDA DOM LUIS, 500, ALDEOTA, FORTALEZA, CE, BRAZIL",
                    "endereco_entrega":"AVENIDA BEIRA MAR, 1000, MEIRELES, FORTALEZA, CE, BRAZIL"}}'
```
