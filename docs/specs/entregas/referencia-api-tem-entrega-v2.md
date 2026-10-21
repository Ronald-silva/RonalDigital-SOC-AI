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
| **Erro vem com HTTP 200** | Todas as nove respostas, inclusive as de erro, vieram `HTTP 200` | **O código HTTP não é o sinal de sucesso.** O veredito é `msg` |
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
| `retorno` | Número, `0` nas três medições | A **cotação** expressa retorno, embora o `solicitar` não tenha campo para ele |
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

## 8. Ambiente de demonstração

`https://demo.tementrega.com.br` — painel com empresa, usuário e senha `demo`,
segundo a documentação \[Doc\]. É onde se confere se uma entrega criada pela API
aparece, e é o único ambiente que o piloto toca enquanto a base de produção for
\[NC\].

As chaves de teste publicadas ficam **fora do repositório**, em variável de
ambiente (SPEC-03 §4). Elas são de terceiro e de demonstração: não são segredo
nosso, e ainda assim não viram arquivo aqui.
