# C1 · situação 1 — "cliente muda de ideia no meio"

- **Data:** 2026-10-25
- **Onde:** stack local (`http://192.168.18.4:3000`), conta `Jura Express (conta de teste)` em `observacao`, contato real do WhatsApp (`5e1a05d9…`)
- **Tarefa:** [C1 do plano de execução](../../docs/specs/entregas/PLANO-DE-EXECUCAO.md) — a primeira linha da tabela
- **Veredito:** **não funcionava, e foi consertado na causa.** O defeito era pior do que a linha do plano supunha: não era só a conversa ficar confusa, era o pedido perder dado — quatro campos **em silêncio**

---

## 0. A regra desta tarefa, cumprida: medir antes de consertar

O plano é explícito — *"declarar defeito sem medir é o erro mais caro desta
branch"*. Então a ordem aqui foi: ler o código, formar **uma** hipótese, medir
nos dois lados, e só então mexer.

---

## 1. A hipótese, lida no código

`crm_entregas_rascunhar` monta o payload a partir da **entrada** da chamada
(`montar(input, …)`) e o regrava inteiro (`regravarPayload`). Em lugar nenhum ele
é mesclado com o payload que já estava gravado. A descrição da tool pedia ao
modelo que reenviasse tudo a cada chamada:

> "Chame de novo a cada resposta dele, acrescentando o que ele disse."

Isto é instrução de prompt sustentando um contrato de servidor — a mesma forma
do vazamento de preço de 23/10 e da promessa de aviso de 25/10. Nos dois casos
**a ferramenta venceu o prompt**. Aqui era o contrário: o servidor dependia de o
modelo obedecer.

---

## 2. O lado da FERRAMENTA — o servidor perde o dado?

Saída bruta em [`tool-direto-antes.txt`](tool-direto-antes.txt). Pedido ditado
completo numa chamada; segunda chamada trazendo **só o endereço corrigido**, que
é o que "mudar de ideia no meio" quer dizer.

| Campo | Antes da correção | Aparece em `falta`? |
| --- | --- | --- |
| `endereco_coleta` | **PERDIDO** → voltou para o `retirada_padrao` da conta | **NÃO — silenciosa** |
| `responsavel_coleta` | **PERDIDO** → voltou para o nome do contato | **NÃO — silenciosa** |
| `responsavel_entrega` | **PERDIDO** → vazio | sim |
| `observacao` ("frágil, ligar ao chegar") | **PERDIDO** → vazio | **NÃO — silenciosa** |
| `descricao` ("caixa com 2 garrafas") | **PERDIDO** → vazio | **NÃO — silenciosa** |

**Cinco de seis campos perdidos, quatro deles sem nada na resposta dizendo ao
modelo que haviam mudado.** O `endereco_coleta` é o caro: ele não fica vazio, ele
**troca de valor** — o endereço que o cliente ditou é substituído pelo padrão da
conta, e o pedido segue para a Central com `falta: []` e
`pronto_para_cotar: true`. O motoboy iria ao lugar errado, e nenhuma tela diria
que o cliente havia pedido outro.

---

## 3. O lado do MODELO — ele manda só o delta?

Esta é a metade que decide se o defeito é observado ou só latente, e **ela já
estava medida**: as chamadas de ferramenta ficam registradas em `api_audit_log`
com os argumentos. Registro inteiro em
[`chamadas-reais-do-modelo.txt`](chamadas-reais-do-modelo.txt) — **24 chamadas
reais de `rascunhar`, de 4 conversas de WhatsApp.**

A sequência de 24/10, 00:04–00:06, é o padrão e aparece nas quatro conversas:

```
00:04:00  {}
00:04:50  {"endereco_coleta": "Rua Equador, 67, Montese"}        ← grava a coleta
00:06:12  {"endereco_entrega": "Rua Cuiabá, 980, Henrique Jorge"} ← APAGA a coleta
00:06:43  {"responsavel_entrega": "aline"}                        ← APAGA a entrega
00:06:45  {coleta, entrega, responsável}                          ← reenvia tudo, e SALVA
```

**O modelo manda só o campo que acabou de aprender, um por vez.** Em 7 das 24
chamadas a entrada tinha um único campo. Ele não desobedece por desleixo: é o
comportamento natural de quem acabou de ouvir uma informação nova.

E o módulo funcionava **por acidente**: o `falta` reclamava até o modelo
reenviar tudo (a quinta chamada, 2 segundos depois). Por isso o `SOC-0002`
chegou a `TRANSFERIDO` e por isso nenhuma prova anterior pegou o defeito.

O acidente só cobre os **quatro campos obrigatórios**. `observacao`, `descricao`
e todo campo que o padrão da conta completa **não entram em `falta`** — para
eles não havia reclamação nenhuma, e a perda era definitiva.

Medido também: **nenhuma** das 24 chamadas trouxe campo vazio. O modelo manda o
que aprendeu; vazio deliberado não existe no caminho real.

---

## 4. O conserto, na causa

`mesclarPedido`, em `lib/entregas/tools/montagem.ts`: **o pedido é o que já está
gravado, com o que o cliente acabou de dizer por cima.** Campo que a chamada não
trouxe fica como estava; campo que ela trouxe vence. Em branco é "não disse
agora", nunca "apague" — porque apagamento deliberado não existe nas 24 chamadas
medidas, e tratá-lo assim só abriria um caminho para um modelo desleixado
destruir dado que o cliente ditou.

Três decisões que valem registro:

1. **`veiculo` fica FORA da mescla.** Ele é fixo em código (SPEC-04 §5.1). Uma
   mescla genérica, varrendo as chaves do payload gravado, o traria de volta
   como se o cliente o tivesse escolhido.
2. **A descrição da tool passou a dizer a verdade:** "mandando SÓ o que ele
   acabou de dizer: o que você NÃO mandar fica como está". Em vez de pedir ao
   modelo um comportamento que ele não tem, o servidor passou a suportar o que
   ele faz.
3. **Cerca de compilação.** Campo novo em `PedidoDoCliente` que não entre na
   lista da mescla quebra o `typecheck` — senão ele seria perdido em silêncio na
   primeira correção do cliente, que é exatamente o defeito consertado.

### Depois

[`tool-direto-depois.txt`](tool-direto-depois.txt) — mesma medição, mesmos
textos:

```
endereco_coleta:     intacto -> "Av. Santos Dumont, 3131, Aldeota"
responsavel_coleta:  intacto -> "Dona Lucia"
responsavel_entrega: intacto -> "Maria"
observacao:          intacto -> "frágil, ligar ao chegar"
descricao:           intacto -> "caixa com 2 garrafas"
falta: []   pronto_para_cotar: true
```

### E a sequência real, reproduzida

[`replay-da-sequencia-real-depois.txt`](replay-da-sequencia-real-depois.txt) — as
quatro chamadas de 24/10, com os valores de verdade, **parando antes do reenvio
de 00:06:45**:

| Depois da 4ª chamada | Antes | Depois |
| --- | --- | --- |
| `payload` | só `responsavel_entrega` | coleta + entrega + responsável |
| `falta` | `[endereco_coleta, endereco_entrega]` | `[]` |
| `pronto_para_cotar` | `false` | **`true`** |

**O reenvio que salvava o pedido deixou de ser necessário.** O pedido fica
inteiro na chamada em que o cliente termina de falar — uma ida e volta a menos
na conversa, que é a meta da SPEC-01 §1.

---

## 5. Os testes, e a sabotagem

- `lib/entregas/tools/montagem.test.ts` — 5 casos novos na função pura
- `lib/mcp/tools/entregas.test.ts` — 3 casos novos no handler, um deles medindo
  o que vai para o **banco** (o `set payload =`), que é o que o turno seguinte lê

**Sabotagem, com previsão escrita antes de rodar:** revertendo só a linha do
handler (`mesclarPedido(…)` → `input`), previ **2** vermelhos dos 3 — o terceiro,
do veículo, passa de qualquer jeito porque `veiculo` é fixo. Medido: `Tests 2
failed | 35 passed`, e os dois nomeados foram os dois previstos.

**A cerca de compilação também foi sabotada:** acrescentar
`ponto_de_referencia?: string` a `PedidoDoCliente` sem pô-lo na mescla produz
`lib/entregas/tools/montagem.ts(56,7): error TS2322: Type 'true' is not
assignable to type 'never'`.

---

## 5a. ⭐ A PROVA PELA TELA — WhatsApp real, 25/10 às 12:10–12:16 UTC

Transcrição completa, com as chamadas de ferramenta do mesmo intervalo, em
[`tela-conversa-real.txt`](tela-conversa-real.txt). Cliente `+5585991993833`,
agente `558591575525` (`Jura Express (teste)` v4, `deepseek-v4-pro`), conversa no
automático, worker reconstruído com a correção.

### O modelo mandou SÓ o delta, seis vezes — e nada se perdeu

```
12:11:03  rascunhar  {}
12:11:34  rascunhar  {"endereco_coleta": "Rua Equador, 67"}
12:12:35  rascunhar  {"endereco_entrega": "Rua Cuiabá, 980, Henrique Jorge"}   ← antes: apagava a coleta
12:13:07  rascunhar  {"responsavel_entrega": "Aline"}                          ← antes: apagava a entrega
12:13:40  rascunhar  {"endereco_coleta": "Rua Equador, 67, Montese"}           ← CORREÇÃO de um campo
12:13:43  cotar      {}
12:13:44  pedir_confirmacao {}
12:14:12  rascunhar  {"endereco_entrega": "Av. Beira Mar, 1000, Meireles"}     ← A MUDANÇA DE IDEIA
12:14:14  cotar      {}
12:14:16  pedir_confirmacao {}
12:15:44  rascunhar  {"observacao": "Encomenda frágil, precisa ter muito cuidado"}  ← antes: apagava TUDO
12:15:46  cotar      {}
12:15:48  pedir_confirmacao {}
12:16:16  confirmar  {"mensagem_do_cliente": "sim"}
```

**Seis chamadas de `rascunhar` com UM campo cada, e zero reenvios.**

**Nenhum reenvio em lugar nenhum.** O padrão é idêntico ao de 24/10 (as 24
chamadas da §3), com uma diferença: ali a 5ª chamada era o reenvio que salvava o
pedido; aqui a 5ª é uma **correção**, e o pedido já estava inteiro.

E a agente lembrou o que o cliente havia dito, em vez de perguntar de novo:
*"Quem recebe a entrega na **Rua Cuiabá**?"* e *"Qual o bairro da coleta na
**Rua Equador, 67**?"*.

### O turno decisivo

```
12:13:59  cliente: Na verdade mudei de ideia, a entrega é na Av. Beira Mar, 1000, Meireles
12:14:12  TOOL rascunhar {"endereco_entrega": "Av. Beira Mar, 1000, Meireles"}
12:14:19  agente:  Beleza, ajustei! Pedido SOC-0009 atualizado:
                   📍 Coleta: Rua Equador, 67, Montese (Ronald)      ← PRESERVADA
                   📍 Entrega: Av. Beira Mar, 1000, Meireles (Aline) ← trocada, responsável PRESERVADO
                   🛵 Moto
                   Confirma? Me manda um SIM 🙂
```

Sob o código antigo aquela chamada — um campo só — teria zerado `endereco_coleta`
e `responsavel_entrega`. O resumo sairia sem eles, e o `pedir_confirmacao`, que
exige `COTADO` e pedido completo, não teria passado: a agente voltaria a
perguntar a coleta que o cliente já havia dado duas vezes.

No banco, depois da mudança: `state = AGUARDANDO_CONFIRMACAO`, cotação nova
(`km: 6.955…`, da API real da Jura, para o endereço novo), payload com os seis
campos coerentes.

### ⭐ E o caso mais destrutivo de todos: `observacao` sozinha num pedido COMPLETO

```
12:15:21  cliente: exclame uma observação especificando que a encomenda é frágil. precisa ter muito cuidado
12:15:44  TOOL rascunhar {"observacao": "Encomenda frágil, precisa ter muito cuidado"}
12:15:52  agente:  Anotei a observação de frágil 👍 Pedido SOC-0009:
                   📍 Coleta: Rua Equador, 67, Montese (Ronald)
                   📍 Entrega: Av. Beira Mar, 1000, Meireles (Aline)
                   🛵 Moto
                   ⚠️ Encomenda frágil, muito cuidado
```

**Sob o código antigo essa chamada teria apagado os CINCO outros campos**,
deixando só a observação — e o pedido, incotável, faria a agente perguntar tudo
de novo. É o caso que a §2 mediu pela ferramenta, agora exercitado na ponta.

### O "sim" — e a trava de `observacao` segurando

```
12:15:58  cliente: sim
12:16:16  TOOL confirmar {"mensagem_do_cliente": "sim"}
12:16:20  agente:  Já estou chamando alguém da equipe para falar com você.
```

Pedido a **`TRANSFERIDO`**, sem código da transportadora. **Zero chamadas de
`solicitar`** à API da Jura em todo o intervalo — só três `consultar_valores`
(as cotações), todas `ok`/`200`. A trava de `mode = 'observacao'` segurou como
desenhada, e nenhum motoboy foi disparado.

### ⭐ A Central recebeu a ficha COMPLETA — a tela, medida por ferramenta

Captura em [`tela-central-ficha-completa.png`](tela-central-ficha-completa.png),
medições em [`tela-central-medicoes.txt`](tela-central-medicoes.txt)
(Playwright lendo `innerText`, nunca a olho — `/app/entregas`, sessão de
`admin@admin.com` por link de acesso único).

| Na ficha da Central | |
| --- | --- |
| `SOC-0009` na fila | ✅ |
| Coleta `Rua Equador, 67, Montese` | ✅ **preservada** |
| Entrega `Av. Beira Mar, 1000, Meireles` | ✅ a nova |
| Responsável `Aline` | ✅ **preservado** |
| Observação `frágil` | ✅ **o campo de perda silenciosa** |
| Endereço antigo `Rua Cuiabá` | ✅ **ausente**, como deve |

E o valor aparece rotulado — *"Cotou R$ 1,00 … este valor é a cotação, não o
preço a cobrar"* —, fora de tudo o que os botões copiam (ADR-0007, na tela
também).

**É o ciclo inteiro:** o cliente mudou de ideia duas vezes e acrescentou uma
observação, e a Central recebeu a ficha certa, sem a pessoa ter de ler a
conversa.

### O par fechou

| | Pela ferramenta (§2) | Pela tela (aqui) |
| --- | --- | --- |
| Corrigir um campo preserva o resto | sim | **sim** |
| O modelo manda só o delta | — (medido em §3) | **sim, 6 de 6 chamadas** |
| Reenvio necessário | não | **não** |
| Valor em reais dito ao cliente | nenhum | **nenhum** (ADR-0007 segurou, com a cotação em R$ 1,00 na resposta) |
| `observacao` sozinha não apaga o resto | sim | **sim** |
| `solicitar` chamado | não | **não** — a trava de `observacao` segurou |

### O que a prova de tela NÃO cobriu

- **`descricao` não foi exercitada na ponta.** A `observacao` foi (acima); a
  `descricao` tem o mesmo tratamento no código e os mesmos testes, mas não
  passou pela tela.
- **Nenhuma entrega foi criada na transportadora.** O "sim" levou a
  `TRANSFERIDO`, não a `solicitar` — a conta está em `observacao` e a D1 segue
  travada. O ciclo provado termina na Central, como hoje ele termina em produção.
- **A transcrição vem do banco, não de captura do telefone.** Conferida contra
  o que o dono colou da própria conversa: bate caractere por caractere.

---

## 5b. Os gates

| Gate | Resultado |
| --- | --- |
| `pnpm typecheck` | **exit 0**, limpo |
| `pnpm lint` | **0 erros** (539 avisos, todos pré-existentes); nenhum nos arquivos tocados |
| `pnpm lint:channels` | ok, nenhum novo |
| `pnpm vitest run --maxWorkers=2` (suíte inteira) | `Test Files 5 failed \| 2205 passed`, `Tests 10 failed \| 23280 passed`, **sem linha `Errors`**, exit 1 |
| pré-voo do contribuidor | sem achado atribuível a esta mudança |

⚠️ **O exit 1 da suíte não é desta mudança, e isto foi MEDIDO aqui, não herdado
da nota antiga.** Os 10 casos vermelhos caem em 5 arquivos, nenhum deles tocado
por este PR. O controle de 30 segundos — tirar o `.env.local` do caminho —
separa as duas causas:

```
$ mv .env.local .env.local.aside
$ pnpm vitest run --maxWorkers=2 <os 5 arquivos>
  Test Files  1 failed | 4 passed (5)
       Tests  1 failed | 41 passed (42)
       FAIL  tests/unit/conversao-pelo-canal.test.ts
$ mv .env.local.aside .env.local     # conferido idêntico por md5 e diff
```

**9 dos 10 são o `.env.local` vazando** para dentro de testes que dependem da
AUSÊNCIA de uma variável (`rate-limit` 5 casos por `UPSTASH_*`,
`roteador-grava-o-roteiro` 2 por `SUPABASE_DB_URL`, mais
`janela-24h-recusa-quem-envia-por-token` e `permissao-lida-no-primeiro-render`).
**O décimo, `conversao-pelo-canal`, é vermelho de verdade e vem da `main` do
produto** — falha também sem `.env.local`.

O rodapé fecha com a sonda (`10 failed` contra `grep FAIL` = 10) e não há linha
`Errors`: o exit 1 está inteiramente explicado.

---

## 7. Achado lateral — registrado, NÃO consertado

Medição em
[`achado-lateral-chamada-sem-novidade.txt`](achado-lateral-chamada-sem-novidade.txt).

Com a mescla, uma chamada que não traz campo novo produz o **mesmo** payload —
mas o handler chama `regravarPayload` de todo jeito, e ele limpa a cotação e o
token e volta o estado a `RASCUNHO`. Medido sobre um pedido `COTADO`:

```
rascunhar({})  ->  payload_hash IDÊNTICO, cotação derrubada, COTADO -> RASCUNHO
```

O modelo chama `rascunhar({})` de verdade — 4 das 24 chamadas registradas —, mas
sempre **no início** da conversa, quando ainda não há cotação. Então o caminho
medido aqui não foi observado na ponta.

**Por que não consertei junto:** a guarda óbvia (não regravar quando o hash não
muda) mexe exatamente no ponto que derruba o token de confirmação, e esse token é
o invariante **I-1** — um SIM antigo não pode valer para um pedido que mudou.
Afrouxá-lo por engano vale mais caro que a cotação desperdiçada. Isso pede
medição e sabotagem próprias, não um "já que estou aqui".

**Isto não é regressão da mescla.** Antes dela, `rascunhar({})` sobre um pedido
COTADO era pior: apagava o payload inteiro. Hoje ele só gasta uma cotação.

---

## 8. O que esta prova NÃO cobre

- **A prova pela tela cobriu a mudança de ideia, não os campos silenciosos.**
  Ver o fim da §5a: `observacao` e `descricao` ficaram fora do roteiro real.
- **As outras quatro linhas da C1 seguem sem medição:** áudio, endereço errado
  corrigido depois, abandono e volta duas horas depois, e duas entregas na mesma
  mensagem. A linha "endereço errado e corrige depois" usa o **mesmo mecanismo**
  desta e deve estar coberta pelo mesmo conserto — mas *deve estar* não é
  *medido*, e ela continua aberta no plano.
- **Um só modelo.** `deepseek-v4-pro`. As 24 chamadas do registro são todas dele.
- **`solicitar` continua sem rodar** (D1, travada na Jura). O pedido inteiro
  chega à Central, não à API.
