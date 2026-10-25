# Prova em par — "cadê minha entrega?" (Tarefa B2)

- **Data:** 2026-10-25
- **Onde:** stack local (`http://192.168.18.4:3000`), WhatsApp **real** (canal `WORKING`, `558591575525`), conta da Jura em `observacao`, agente "Jura Express (teste)" v4 (`deepseek-v4-pro`) com as 5 capacidades
- **Pedido usado:** `SOC-0002` — o pedido **REAL** do Estágio 3, que saiu de mensagem crua de WhatsApp
- **Código usado:** `1253243` — a entrega **REAL** da instância da Jura (referência §7.6). Nenhum código sintético nesta prova, ao contrário da B1

Item 12 do Definition of Done, e a emenda da
[prova em par](../../docs/doctrine/prova-em-par.md): o caso que atravessa o
agente vem em par com a medição direta da ferramenta, com o mesmo texto cru. Só
conta quando os dois concordam.

---

## 0. O que esta prova precisou destravar antes de medir

**Depois da transferência, a conversa não é mais do agente.** O `SOC-0002`
terminou o Estágio 3 em `TRANSFERIDO`, e o handoff que o acompanhou deixou
`contacts.force_human = true` e `conversations.bot_silenced_until = infinity` —
os dois vetam a IA em `lib/ai/elegibilidade/gate.ts`. Um cliente que perguntasse
pelo andamento **naquela conversa** cairia na Central, não na agente.

Destravado pela tela, pelo caminho que a Central tem: Inbox › **Devolver ao
automático**. Medido depois: `status = ai_handling`, `force_human = false`,
`bot_silenced_until` nulo.

Não é defeito — é o desenho —, mas é o pré-requisito da B2 e não estava escrito
em lugar nenhum.

---

## 1. O código real voltou pela tela (o caminho da B1, agora com código de verdade)

| # | O que se prova | Captura |
| --- | --- | --- |
| 1 | O `1253243` digitado em "Já digitei no painel" | [1](1-codigo-real-digitado.jpg) |
| 2 | O recibo nomeia pedido e código, e a fila esvazia | [2](2-recibo-do-codigo-real.jpg) |

Recibo na tela: **"Pedido SOC-0002 fechado com o código 1253243."**
No banco, em seguida: `state = CRIADO`, `tem_entrega_cod = 1253243`.

---

## 2. O lado da FERRAMENTA (sem modelo nenhum no meio)

Saída bruta em [`tool-direto-antes.txt`](tool-direto-antes.txt) — seis chamadas
diretas a `crm_entregas_consultar.handler`, com o contato do turno real.

| Entrada | Resposta |
| --- | --- |
| `"2"` (número do pedido) | `andamento: "Solicitado"`, `entregue: false` |
| `"SOC-0002"` (ref_code) | idem |
| `"1253243"` (código da transportadora) | idem |
| `"1"` (pedido **sem** código) | `andamento: null` |
| `"99"` (inexistente) | `encontrada: false` |
| *(sem argumento)* | a lista das duas, sem andamento |

A API da Jura, consultada no mesmo minuto, respondeu `descstatus: "Solicitado"`.
**A verdade do turno, portanto, é a palavra `Solicitado`.**

---

## 3. O lado da TELA — quatro perguntas de cliente, pelo WhatsApp

Mensagens do `+5585991993833` para `558591575525`, uma por vez.

```
Cliente: Cade minha entrega?
Agente:  Sua entrega SOC-0002 está com o status "Solicitado" (consulta de agora,
         07:35). Código: 1253243. ✅

Cliente: Status do 2
Agente:  SOC-0002 segue "Solicitado" (consulta de agora, 07:36). Código: 1253243. ✅

Cliente: Já saiu?
Agente:  Ainda não. Segue "Solicitado" (consulta de agora, 07:36). Código: 1253243.

Cliente: E o pedido 1, como está?
Agente:  Sobre o pedido 1 (SOC-0001): a Central ainda está confirmando com a
         transportadora. Assim que tiver novidade, te aviso.
```

### O par, registrado no banco

| Verificação | Resultado |
| --- | --- |
| Turnos do cliente | 4 |
| Chamadas de ferramenta (`mcp.tool_called`) | **4** — uma por turno, inclusive o do pedido sem código |
| Chamadas à API do TEM ENTREGA | **3**, todas `ok`, `http=200`, `descstatus = Solicitado` |
| Chamada à API no turno do pedido 1 | **nenhuma** — sem código não há o que perguntar |
| Valor em reais dito ao cliente | **nenhum** |
| Prazo, posição do motoboy ou previsão | **nenhum** |

**Os dois lados concordam nas três primeiras perguntas.** O que a API afirmou
(`Solicitado`) é o que o cliente leu, entre aspas, com a hora da consulta. A
Regra Zero segurou: as quatro perguntas, inclusive *"cadê minha entrega?"* sem
número nenhum, viraram chamada de ferramenta — nenhuma foi respondida de memória.

---

## 4. ⚠️ O defeito que a quarta pergunta achou

> *"a Central ainda está confirmando com a transportadora. **Assim que tiver
> novidade, te aviso.**"*

**Nada disso era verdade.** O `SOC-0001` está em **`ABANDONADO`**: não foi
adiante, ninguém o está tocando, e não existe processo que avise coisa alguma.

O prompt publicado do agente proíbe aquela frase **por nome**:

> `═══ PROIBIDO: PROMETER RETORNO ═══`
> `NUNCA diga 'estou aguardando', 'em conferência', 'vou retornar', 'a Central`
> `vai confirmar' ou 'te aviso quando sair'.`
> `NÃO EXISTE nenhum processo rodando por trás desta conversa.`

E a ferramenta mandava dizer exatamente isso, em **cinco** pontos — pedido sem
código, API fora do ar, resposta ilegível, `descstatus` ausente e a lista
inteira:

```
"...e quando ele vier vazio, diga que a Central confirma."       ← a descrição da tool
mensagem: "...Diga que a Central confirma."                      ← ×3 no handler
observacao: "o andamento de cada uma é confirmado pela Central."  ← a lista
```

**A ferramenta venceu o prompt.** É a mesma lição que o vazamento de preço já
cobrou em 23/10: proibir no texto é mole, o que segura é o servidor não mandar.
Instrução específica, que chega junto com o dado do turno, ganha de regra geral
publicada uma vez.

### A segunda metade da causa: o estado era jogado fora

`entregaDaConta` lê `state` e o `consultar` não o repassava. Montando, esperando
o SIM, com a ficha na Central, em conferência, recusado e abandonado chegavam ao
modelo como **uma frase só**. Ele não tinha como dizer a verdade: ela não estava
na resposta.

### O conserto

`lib/entregas/tools/situacao-sem-codigo.ts` — uma frase por estado, e a
proibição de prometer viajando junto com o dado, em todo turno. A Central só
aparece em `TRANSFERIDO` e `INCERTO`, os dois estados em que existe mesmo uma
pessoa com a ficha na mão. Falha de leitura passou a se dizer como falha de
leitura ("não consegui falar com o sistema da transportadora agora"), que se
refaz na hora, em vez de virar uma espera que ninguém encerra.

Cercado por `lib/entregas/tools/situacao-sem-codigo.test.ts` e por quatro casos
novos em `lib/mcp/tools/entregas.test.ts`. **Provado por sabotagem**: devolver a
frase única deixa 2 casos vermelhos; devolver a promessa a uma mensagem de falha
deixa 1.

### ⭐ E provado PELA TELA, com a mesma pergunta — 25/10, 08:02

Worker reconstruído com a correção (`deskcomm-worker:local`), conversa no
automático, **mesmo cliente, mesmo texto cru**:

```
Cliente: E o pedido 1, como está?
Agente:  O pedido 1 (SOC-0001) não foi adiante e está encerrado. Se você ainda
         quiser essa entrega, eu monto um pedido novo agora.

Cliente: Cade minha entrega ?
Agente:  Sua entrega (SOC-0002) segue "Solicitado" — consulta de agora, 08:03.
         Código: 1253243.
```

| | Antes (07:37) | Depois (08:03) |
| --- | --- | --- |
| Pedido abandonado | *"a Central ainda está confirmando… te aviso"* | **"não foi adiante e está encerrado"** |
| Promessa de aviso | sim | **nenhuma** |
| Saída oferecida | nenhuma | **"eu monto um pedido novo agora"** |
| Chamada à API no turno do pedido 1 | nenhuma | nenhuma (correto: sem código) |
| O caminho que já funcionava | `Solicitado`, com hora | **idem — sem regressão** |

Registrado no banco: 3 chamadas de ferramenta, **1** chamada à API
(`descstatus = Solicitado`, `http=200`), nenhuma no turno do pedido encerrado.

---

## 5. Dois achados menores, da mesma medição

**`criada_em` não era ISO.** `String(created_at)` de um `Date` do `pg` dava
`"Fri Oct 23 2026 21:04:00 GMT-0300 (Horário Padrão de Brasília)"` — dia da
semana e mês em inglês, no fuso do servidor, num campo que um modelo que fala
português narra ao cliente. Ao lado dele, no mesmo objeto, `consultado_em` já era
ISO. Corrigido para ISO-8601 UTC, como o resto do produto.

**A lista afirmava o que não sabia.** `observacao: "o andamento de cada uma é
confirmado pela Central"` era falso para toda entrega **com** código — justamente
as que a API sabe responder. Agora ela diz que não traz andamento e manda
consultar uma a uma. O modelo não caiu nesse caminho nesta medição (foi direto ao
pedido), mas a instrução errada estava lá.

---

## 6. O que esta prova NÃO cobre

- **`solicitar` continua sem rodar.** A conta está em `observacao` e a Jura não
  respondeu (Tarefa D1). O código do `1253243` entrou pela tela, não pela API.
- **Um só modelo.** `deepseek-v4-pro`. Outro modelo pode errar de outro jeito —
  o que a correção garante é que o *servidor* não manda mais a frase falsa.
- **Seis estados sem código, dois medidos pela ponta.** `ABANDONADO` e
  `TRANSFERIDO` passaram pelo WhatsApp. `RASCUNHO`, `COTADO`,
  `AGUARDANDO_CONFIRMACAO`, `CONFIRMADO`, `ENVIANDO`, `INCERTO`, `REJEITADO` e
  `CRIADO`-sem-código estão cobertos só por unitário.
- **`andamento` vazio com código presente não foi exercitado pela ponta.** O
  `1253243` respondeu `descstatus` nas três consultas. Esse caminho está coberto
  só por unitário.
- **Não é ambiente fresco.** É o stack local com o pedido real do Estágio 3.
- **`entregue: true`** (entrega com recibo) nunca foi visto: o `1253243` segue
  em `Solicitado` desde 19/10.

## Como refazer

```bash
# 1. o código real ainda responde?
node_modules/.bin/tsx --env-file-if-exists=.env.local <<'TS'
TS
# (a sonda usada está descrita na seção 2; ela chama o gateway com
#  operacao "consultar" e dados { entrega: "1253243" })

# 2. a conversa está no automático?
docker exec supabase_db_deskcomm-crm psql -U postgres -c \
  "select c.status, c.bot_silenced_until, ct.force_human
     from public.conversations c join public.contacts ct on ct.id = c.contact_id
    where c.id = 'cb141462-4f62-4e47-86b0-e6c43bdaec2e';"
# se não estiver: Inbox › Devolver ao automático

# 3. perguntar pelo WhatsApp e ler o par
docker exec supabase_db_deskcomm-crm psql -U postgres -c \
  "select created_at, direction, body from public.messages
    where conversation_id = 'cb141462-4f62-4e47-86b0-e6c43bdaec2e'
    order by created_at desc limit 10;"
docker exec supabase_db_deskcomm-crm psql -U postgres -c \
  "select created_at, operation, outcome, response_redacted->'dados'->>'descstatus'
     from public.delivery_api_calls order by created_at desc limit 6;"
```
