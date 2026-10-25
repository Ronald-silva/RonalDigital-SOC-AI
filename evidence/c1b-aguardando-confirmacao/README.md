# C1-b — `AGUARDANDO_CONFIRMACAO` era uma armadilha

- **Data:** 2026-10-25
- **Onde:** stack local, conta `Jura Express (conta de teste)`, chamadas diretas às tools contra o Postgres real
- **Veredito:** a C1-b, **como estava escrita no plano, era uma regressão** — e a medição que a desmontou achou um defeito maior, observado duas vezes em conversas reais

---

## 0. A tarefa que eu ia fazer, e por que ela estava errada

A C1-b dizia: *"`rascunhar({})` sobre um pedido `COTADO` derruba a cotação sem
o payload mudar — a guarda óbvia é não regravar quando o hash não muda."*

A guarda óbvia estava certa. **A ordem de fazê-la é que era fatal**, e isso só
apareceu porque a Fase 1 começou medindo o estado inteiro em vez de ir direto ao
conserto.

---

## 1. O que a medição achou: um laço, não um desperdício

Pedido em `AGUARDANDO_CONFIRMACAO`, cliente ainda sem responder, o modelo tenta
reemitir o resumo. Saída bruta em
[`depois-tudo-aplicado.txt`](depois-tudo-aplicado.txt) (o mesmo roteiro, depois
do conserto). **Antes:**

```
pedir_confirmacao → RECUSOU motivo=sem_cotacao
                    "o pedido ainda não foi cotado — chame `crm_entregas_cotar` antes."
                    estado: {"state":"AGUARDANDO_CONFIRMACAO","tem_cotacao":true}   ← A FRASE É FALSA
cotar             → ok   (gasta uma chamada REAL à transportadora; estado não muda)
pedir_confirmacao → a MESMA recusa falsa
cotar             → ok   (mais uma chamada real)
...
```

`pedir_confirmacao` exige `COTADO` estritamente; `cotar` só transiciona a partir
de `RASCUNHO`. Então o conselho que a recusa dá **não pode funcionar**, e cada
volta queima uma cotação de verdade.

### O laço aconteceu, duas vezes, em conversas reais

De `api_audit_log` (os argumentos crus das chamadas do modelo):

```
23/10 22:10:24  pedir_confirmacao   ← recusa falsa
23/10 22:10:26  cotar               ← chamada real queimada
23/10 22:10:28  pedir_confirmacao   ← a mesma recusa
23/10 22:10:30  rascunhar           ← ESCAPOU, e só por isto
23/10 22:10:33  cotar
23/10 22:10:34  pedir_confirmacao   ← finalmente passou

23/10 22:30:53  cotar
23/10 22:30:54  pedir_confirmacao   ← recusa falsa
23/10 22:30:57  cotar               ← outra chamada queimada
23/10 22:30:58  pedir_confirmacao   ← a mesma recusa
23/10 22:31:00  rascunhar           ← escapou de novo
```

**A saída das duas vezes foi o `rascunhar` — exatamente a reversão que a C1-b
queria tirar.** Ela não era desperdício: era a única porta, aberta por acaso.

---

## 2. ⭐ O controle: a C1-b sozinha PRENDE o pedido

Medição em
[`controle-c1b-sozinha-prende.txt`](controle-c1b-sozinha-prende.txt) — guarda da
C1-b aplicada, conserto do laço **revertido**:

```
rascunhar({})     → ok, e o estado NÃO volta: AGUARDANDO_CONFIRMACAO
cotar             → RECUSOU  resumo_ja_enviado
pedir_confirmacao → RECUSOU  sem_cotacao  ("o pedido ainda não foi cotado")
```

**As três portas fechadas.** Sem a reversão e sem o conserto do laço, o pedido
não anda mais: é a regressão que eu teria entregado se tivesse feito a C1-b
isolada, como o plano a descrevia.

É o argumento inteiro a favor de ter deixado a C1-b aberta em vez de
"já que estou aqui".

---

## 3. O conserto, em três partes que dependem uma da outra

A ordem não é estilo: cada uma só é segura depois da anterior.

### 3.1 `pedir_confirmacao` para de afirmar o falso

A guarda era `if (pedido.state !== "COTADO") → "não foi cotado"`. Agora
`AGUARDANDO_CONFIRMACAO` tem tratamento próprio:

- **janela ABERTA** → recusa `resumo_ja_enviado`, com a verdade: *"o resumo JÁ
  foi enviado… espere a resposta do cliente e chame `crm_entregas_confirmar`"*.
  Nenhuma transição, nenhuma chamada à transportadora. Reabrir reiniciaria os 10
  minutos de I-1 sobre algo que o cliente já leu.
- **janela VENCIDA** → volta a `COTADO` e reabre. É a transição que a SPEC-02 §3
  já previa ("token vencido"), e é o que devolve caminho ao pedido.
- **`RASCUNHO`** → segue com `sem_cotacao`, porque ali a frase é verdadeira.

### 3.2 `cotar` congela a cotação com a janela aberta

Sem isto eu trocaria um laço por outro. O resumo que o cliente leu afirma um
valor; recotar por baixo dele troca a cotação que o SIM vai autorizar, e I-1
(condição 4) passa a recusar com `resumo_nao_saiu` — que manda *"envie o resumo
antes"* — enquanto `pedir_confirmacao` responde *"não reenvie, espere o
cliente"*. Dois conselhos opostos: o laço de 23/10 com outra roupa.

Enquanto a janela vale, o pedido não pode mudar (toda correção passa por
`rascunhar`, que derruba cotação e token). Então não há o que recotar, e recusar
não tranca nada: vencida a janela, volta a ser cotável.

### 3.3 E então a C1-b, que agora é segura

`rascunhar` com `payloadHash` igual ao gravado retorna sem regravar e sem
reverter. Medição em
[`../c1-corrigir-sem-perder/achado-lateral-chamada-sem-novidade-DEPOIS.txt`](../c1-corrigir-sem-perder/achado-lateral-chamada-sem-novidade-DEPOIS.txt):

| | Antes | Depois |
| --- | --- | --- |
| `payload_hash` | idêntico | idêntico |
| cotação | **derrubada** | **sobrevive** |
| estado | `COTADO → RASCUNHO` | `COTADO → COTADO` |
| `cotacao_derrubada` | `true` | `false` |

**I-1 não é afrouxado.** As cinco condições comparam o hash GRAVADO com o
RECALCULADO; payload idêntico quer dizer que o resumo que o cliente leu continua
descrevendo este pedido, que é o que a condição 3 exige. O que muda é só não
destruir uma autorização válida à toa.

### O resultado: as três ferramentas dizem a MESMA coisa verdadeira

```
rascunhar({})     → nada_mudou, proximo_passo: esperar_resposta_do_cliente
cotar             → resumo_ja_enviado — "espere a resposta dele e chame confirmar"
pedir_confirmacao → resumo_ja_enviado — "espere a resposta do cliente e chame confirmar"
```

O pedido não está preso: está esperando o cliente, que é o estado real do mundo.

---

## 4. Os testes e a sabotagem

7 casos novos, em dois arquivos. **Previsão escrita antes de rodar, e medida:**

| Sabotagem | Previsto | Medido |
| --- | --- | --- |
| reverter a guarda de `pedir_confirmacao` | 3 (o do `RASCUNHO` fica verde) | **3 failed \| 20 passed** |
| reverter a guarda de `cotar` | 1 (os outros 2 asseveram o negativo) | **1 failed \| 43 passed** |
| reverter a guarda da C1-b | 3 (o da mudança real fica verde) | **3 failed \| 41 passed** |

E a sabotagem que importa mais não é de teste, é de comportamento: a §2, que
mostra o pedido preso quando só a C1-b é aplicada.

---

## 4b. Os gates

| Gate | Resultado |
| --- | --- |
| `pnpm typecheck` | **exit 0**, limpo |
| `pnpm lint` | **0 erros**, 539 avisos — **o mesmo número de antes**, nenhum nos arquivos tocados |
| `pnpm vitest run --maxWorkers=2` | `Test Files 5 failed \| 2205 passed`, `Tests 10 failed \| 23294 passed`, **sem linha `Errors`**, exit 1 |

Os 10 vermelhos são os MESMOS 5 arquivos da rodada anterior, nenhum deles
tocado aqui: 9 são o `.env.local` vazando e 1 é o vermelho da `main` do produto
(`conversao-pelo-canal`). O controle está em
[`../c1-corrigir-sem-perder/controle-sem-env-local.txt`](../c1-corrigir-sem-perder/controle-sem-env-local.txt).
Rodapé e `grep FAIL` fecham em 10.

**Uma diferença medida e NÃO explicada:** o total de casos passando subiu 14
entre as duas rodadas (23280 → 23294), e esta mudança acrescenta **11** —
medidos isolando os dois arquivos (56 → 67 casos). Os outros 3 não vêm dos
fragmentos de `.changes/` (medido: a contagem daqueles testes não varia com o
fragmento novo). Não achei a origem e não invento uma: ela não altera o
veredito, porque o que decide é a contagem de FALHAS, e essa é idêntica —
mesmos 5 arquivos, mesmos 10 casos.

---

## 5. O que esta prova NÃO cobre

- **Sem prova de tela.** O laço foi observado em conversa real (o registro da
  §1), mas o conserto foi medido por chamada direta às tools, não por um turno
  novo de WhatsApp. Para a tela pegá-lo seria preciso um cliente que demore mais
  de 10 minutos para responder, ou que responda algo que faça o modelo reemitir
  o resumo.
- **A janela vencida não foi exercitada na ponta.** O caminho
  `AGUARDANDO_CONFIRMACAO → COTADO` por token vencido está provado por unitário
  e pela chamada direta, não por uma conversa de 10 minutos.
- **`confirmar` não foi alterado.** A mensagem dele para `token_expirado`
  continua mandando "cote de novo e envie um resumo novo" — o que agora
  funciona, porque `pedir_confirmacao` reabre a janela vencida. Mas a frase
  segue mandando cotar primeiro, o que é uma chamada à transportadora que o
  caminho não exige. Não mexi: é texto, não trava, e mudá-lo pede sua própria
  medição.
