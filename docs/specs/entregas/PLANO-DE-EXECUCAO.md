# Plano de execução — módulo de entregas (Jura Express)

> **Para quem é este arquivo:** a sessão de IA que vai retomar o trabalho, e o
> dono do projeto conferindo progresso. Não é documento de venda nem spec —
> as specs são os `00..05` desta pasta. Aqui só mora **o que falta, em que
> ordem, e como provar que ficou pronto**.

- **Criado em:** 2026-10-24
- **Branch de trabalho:** `feat/entregas-estagio-1`
- **Estado do módulo hoje:** funciona do WhatsApp até a Central; **não cria entrega** e **não diz preço** — as duas travas são deliberadas e estão explicadas abaixo

---

## Como retomar numa sessão nova (faça nesta ordem)

```bash
# 1. onde estamos
cd ~/projetos/RONALDIGITAL-SOC-AI && git status && git log --oneline -5

# 2. a branch está atrasada? (doutrina de higiene de branches, CLAUDE.md)
git fetch origin && git log --oneline HEAD..origin/main | wc -l

# 3. o que o módulo tem hoje — meça, não confie nesta lista
ls lib/entregas/ lib/entregas/*/ && git grep -l "entregas" -- lib/mcp/tools

# 4. a API da Jura está no ar?
curl -s --max-time 20 -X POST https://entregas.juraexpress.app.br/api/v2/entregas/ \
  --data '{"header":{"empresaid":"x","clienteid":"x","requisicao":"consultar_valores"},"dados":{}}'
# esperado: {"msg":["Chave da empresa invalida!"]} — a recusa PROVA que a API está viva
```

### Três armadilhas de MEDIÇÃO nesta máquina (pagas em 24/10, uma a uma)

Nenhuma é do produto; todas custam tempo e levam a conclusão errada.

1. **`pgrep -c vitest` devolve `0` com a suíte rodando.** O processo se chama
   `node`, não `vitest`. Duas vezes eu dei a suíte por morta e lancei outra em
   cima — e aí as duas competiram de verdade. Use `pgrep -af vitest`.
2. **A suíte completa não cabe com os dois Supabase locais de pé.** São ~15 GB
   na máquina e ~12 em uso; com os workers padrão o vitest morre **sem rodapé**,
   e log sem rodapé lê igual a "passou". Rode `pnpm vitest run --maxWorkers=2`
   (o conjunto é o mesmo, só a paralelização muda) e confira sempre as três
   linhas do rodapé — `Test Files`, `Tests` e `Errors` — contra o exit code.
3. **`pnpm test:db` falha no fim por FALTA DE REDE, não por teste.** O último
   passo busca a última release publicada; sem rede ele aborta com
   `FATAL: não consegui saber qual é a última release`, depois de os
   invariantes já terem passado. Contorno:
   `CONFERENCIA_KIT_RELEASE=v1.89.0 pnpm test:db …` (ou a tag mais alta de
   `git tag --list 'v*' --sort=-v:refname | head -1`).

**Para entrar no app local sem a senha do dono** (ela nasce aleatória no
instalador): gere um link de acesso único e abra-o — não cria conta e não troca
senha nenhuma.

```bash
export $(grep -E "^(NEXT_PUBLIC_SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY)=" .env.local | xargs)
curl -s -X POST "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/admin/generate_link"   -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"   -H "Content-Type: application/json" -d '{"type":"magiclink","email":"admin@admin.com"}'   | python3 -c "import sys,json; print('http://192.168.18.4:3000/auth/confirm?token_hash='+json.load(sys.stdin)['hashed_token']+'&type=magiclink')"
```

O link para numa tela com o botão **Continuar** (proteção anti-Safe-Links): quem
gasta o token é o POST do botão, não o GET — automação precisa clicar.

E **`navigator.clipboard` não existe** em `http://IP` (não é contexto seguro):
para medir cópia, cole num campo da própria tela com `Control+V` e leia o valor.
É o caminho de reserva que `lib/clipboard.ts` tem, e é o que o self-host usa.

---

Depois leia, nesta ordem: este arquivo → [`00-spec`](00-spec-constituicao-do-modulo-de-entregas.md) §5
(o que está aberto) → a tarefa que for pegar.

**Antes de escrever código**, leia as três travas da seção seguinte. Elas são o
resultado de erros já pagos nesta branch, e desfazer qualquer uma delas sem ADR
novo é regressão.

---

## As três travas que NÃO se desfazem sem ADR

Estão aqui porque uma sessão nova, vendo o módulo "incompleto", tende a
"completar" exatamente estas três coisas — e cada uma delas foi uma decisão.

| Trava | Onde mora | Por que existe |
| --- | --- | --- |
| **A agente não diz preço ao cliente** | `lib/entregas/tools/dinheiro.ts` — o valor não sai do servidor sem `preco_divulgavel` | A cotação devolve R$ 1,00 para qualquer distância, inclusive endereço inexistente. [ADR-0007](../../adr/0007-a-cotacao-e-a-cobranca-divergem.md). **Já vazou uma vez** por estar só no prompt; hoje é contrato |
| **`solicitar` nunca é chamado** | a conta está em `observacao` | Ninguém sabe se a conta de produção da Jura dispara motoboy de verdade. A **Tarefa A1** existe para resolver isso sem perguntar |
| **`REJEITADO` é inalcançável** | `estadoAposSolicitar`, em `lib/entregas/gateway/respostas.ts` | Não se sabe se um erro de negócio ocorre antes ou depois de a entrega ser criada. Chamar de "rejeitado" o que pode ter criado gera entrega em dobro. [ADR-0006](../../adr/0006-o-que-a-documentacao-da-api-fechou-e-abriu.md) |

---

## O que já está pronto e provado

Não refazer. A prova de tela está em `evidence/entregas-estagio-3/`.

- **Banco:** 4 tabelas, nascendo por função provisionadora (migration `9001`, mais apêndice no baseline)
- **Cinco ferramentas da agente:** `rascunhar`, `cotar`, `consultar`, `pedir_confirmacao`, `confirmar`
- **Gateway HTTP** com nova tentativa só em leitura, redação de credencial no registro, e veredito que não confia em `HTTP 200`
- **Autorização:** o telefone do contato resolve a conta do cliente empresarial; contato não cadastrado não vira handoff por mensagem
- **O ciclo inteiro, provado pela tela com WhatsApp real:** pedido `SOC-0002` saiu de mensagem crua e chegou a `TRANSFERIDO`, sem vazar preço, recusando o `"sm"` digitado errado

---

## ETAPA A — Destravar (nenhuma depende da Jura)

### A1 · Provar a criação de entrega no ambiente de DEMONSTRAÇÃO ⭐

**Por que é a primeira:** destrava a maior pendência do módulo sem depender de
resposta de ninguém. Hoje `solicitar` nunca roda porque a conta da Jura é de
produção. A Unionsystem publica um ambiente de teste, e ele está no ar (medido
em 24/10: `demo.tementrega.com.br` responde, e a API dele também).

**Depende de:** chaves de demonstração **válidas**, que ainda não temos.

> ⚠️ **As chaves publicadas na documentação estão mortas — medido em 24/10/2026.**
> A coleção Postman pública traz três pares diferentes. Os três, mais a
> combinação cruzada, devolvem `{"msg":["Chave da empresa invalida!"]}` contra
> `demo.tementrega.com.br/api/v2/entregas/`. Não é forma do corpo nem endereço: a
> instância responde, e a da Jura cota normalmente no mesmo minuto. Detalhe e
> comando para refazer em [referência §8.1](referencia-api-tem-entrega-v2.md).
>
> **Não repita esse teste achando que vai dar outro resultado.** Os dois caminhos
> que restam, nesta ordem:
>
> 1. O dono entra em `demo.tementrega.com.br` (`demo`/`demo`/`demo`, segundo a
>    documentação), abre "Chaves para integração" e pega as chaves **do painel**,
>    que são outras. A sessão de IA **não faz esse login** — é sistema de
>    terceiro, e a senha é do dono.
> 2. Se o painel também não abrir, isto vira a pergunta 3 à Unionsystem (conta de
>    homologação), e a A1 passa a depender da Jura como a D1. Nesse caso, **não
>    fique parado**: siga pela A2 e B1.

**Passos:**

1. Cadastrar a conta de demonstração como uma `delivery_accounts` separada, com
   `base_url` apontando para o ambiente de demonstração
2. Cotar uma rota conhecida lá e comparar o formato com o da Jura — **não presuma
   que é igual**; a representação de `retorno` já variou entre duas medições da
   mesma instância (referência §7.7.2)
3. Chamar `solicitar` de verdade e ler o código devolvido
4. Chamar `consultar` com aquele código e conferir que bate
5. Provar pela tela, do WhatsApp até o pedido em `CRIADO`

**Pronto quando:** um pedido sai de mensagem crua e chega a entrega criada no
ambiente de demonstração, com evidência visual, e `estadoAposSolicitar` foi
exercitado no caminho de sucesso real — não em teste com corpo transcrito.

**O que isto NÃO autoriza:** chamar `solicitar` na conta de produção da Jura.
Essa trava sai por resposta do Sr. Raimundo (Tarefa D1), não por esta tarefa.

---

### A2 · Consertar o falso opt-out que tira a agente do automático

**O sintoma que o dono viu:** "fica a todo momento saindo do automático". Uma
conversa de entrega que morre no meio é pedido perdido.

**O defeito, já diagnosticado e NÃO corrigido** (o dono pediu para não mexer no
dia do diagnóstico): `readStopFlags`, em
`lib/agent-engine/guardrails/before-send.ts`, junta três condições diferentes num
único booleano:

```ts
select (is_blocked or force_human or is_personal) as stopped
```

Então um atendimento transferido a humano (`force_human`) e um contato pessoal
(`is_personal`) chegam à Inbox com a frase de `contato_bloqueado`:
*"O contato pediu para não receber mensagens (opt-out)"* — que é **falso** nos
dois casos. Quem lê a tela conclui que o cliente pediu descadastro, e trata um
cliente ativo como quem saiu.

**Plano de correção:**

1. Separar o booleano em três motivos distintos: `contato_bloqueado`,
   `atendimento_humano`, `contato_pessoal`
2. Dar a cada um a sua frase em `lib/inbox/retention-copy.ts` — hoje os três
   caem na mesma
3. Reclassificar o motivo do handoff: `force_human` é **proteção**, não
   **conformidade**
4. Teste que reprove a volta do booleano único

**Pronto quando:** a Inbox mostra o motivo verdadeiro nos três casos, provado
pela tela, e um teste reprova a fusão dos três.

**Cuidado:** isto mexe em guarda de envio do **núcleo**, não do módulo de
entregas. Não afrouxar nenhuma das três condições — o que muda é **o que a tela
diz**, não quem é barrado. Rodar `pnpm test:db` antes de abrir PR.

---

## ETAPA B — A tela da Central (é onde o valor aparece para a Jura)

### B1 · A ficha do pedido na ordem exata do TEM ENTREGA

**Por que importa comercialmente:** hoje a agente monta o pedido e passa à
Central. Se a pessoa da Central tiver que ler a conversa do WhatsApp e ir catando
endereço, a economia é pequena e o argumento de venda é fraco. A ficha pronta,
na ordem dos campos do painel, com botão de copiar, é o que transforma o módulo
em "sua Central para de digitar".

**Não depende de nada.** Funciona com preço travado e sem criação automática.

**Insumo que já existe:** a ordem dos campos da ficha do painel está medida na
[referência §7.5.6](referencia-api-tem-entrega-v2.md).

**Passos:**

1. Tela que lista os pedidos em `TRANSFERIDO`, por organização
2. Cada pedido abre a ficha com os campos **na ordem do painel**, copiáveis
3. Botão para marcar "digitei no TEM ENTREGA", com o código da entrega — é por
   aqui que o código volta para o nosso lado, e é o que destrava o cliente
   perguntar "onde está minha entrega?" (ver B2)
4. Porta na navegação — `lib/navigation/catalogo.ts` (DoD 14: tela sem porta
   reprova no CI)

**Pronto quando:** uma pessoa que nunca viu o sistema recebe um pedido pela
agente, acha a ficha sem ajuda, e copia os campos para o painel. Provado pela
tela em ambiente fresco (DoD 12).

---

### B1 — o que ela deixou pronto (24/10)

Feita. Não refazer. O que existe hoje:

- `/app/entregas` — fila dos pedidos em `TRANSFERIDO` e `INCERTO`, por organização,
  com o `INCERTO` na frente (é o urgente da SPEC-05 §2)
- a ficha na ordem medida do painel (§7.5.6), com botão de copiar por campo e um
  para a ficha inteira; campo sem valor não aparece (AC-05-02)
- "Já digitei no painel": o código volta, o pedido vai a `CRIADO` e sai da fila
- porta em Atendimento › Entregas, só onde o módulo está instalado
- o valor cotado aparece rotulado como cotação, com a hora, e **fora** de tudo o
  que os botões copiam (ADR-0007)

**O que a B1 NÃO fez, e não deve ser suposto:** o comando `#codigo {n} {cod}` por
mensagem (SPEC-05 §4) continua sem código — quem o quiser abre tarefa própria; e
`#descartar {n}` (`INCERTO → ABANDONADO`) também.

**⚠️ Dois achados da prova de tela, e o primeiro vale para a venda.**

1. **Menu personalizado esconde a porta.** Numa organização com lista explícita
   de áreas (`organizations.interface_settings.destinos` — o perfil enxuto que um
   script aplicou aqui), a lista vence **até módulo ligado**
   (`destinosDaInterface`, em `lib/navigation/interface.ts`). O gate de
   navegação fica verde (a porta está no catálogo) e a tela não aparece no hub.
   Conserto por tela: Configurações › Organização › Menu lateral › Personalizar
   áreas visíveis › marcar Entregas. **Medido antes e depois**, em
   `evidence/b1-ficha-da-central/README.md`.

   A regra que isenta o preset do produto (`SIMPLIFICADA`) não isenta lista
   escrita por script, e o argumento do próprio comentário vale para as duas
   ("quem escolheu num dia em que a porta não existia não decidiu nada sobre
   ela"). Mudar isso é do **núcleo**, não deste módulo: fica aqui registrado
   para quem quiser pegar, com ADR.

2. **Registrar o código não deixava recibo** — a fila esvaziava e a tela ficava
   muda. Consertado na própria B1: a tela confirma qual pedido fechou com qual
   código. Nenhum teste teria achado isso; a tela achou.

---

### B2 · O cliente pergunta "onde está minha entrega?" e a agente responde ⭐

> **Destravada em 24/10 pela B1, e NÃO tem mais bloqueio nenhum.** Leia os três
> blocos abaixo antes de escrever código: a maior parte da B2 **já existe**, e o
> risco desta tarefa é construir de novo o que está pronto.

#### O que JÁ está pronto (medido, não suposto — não reconstrua)

| Peça | Onde | Estado |
| --- | --- | --- |
| A tool que o modelo chama | `crm_entregas_consultar`, em `lib/mcp/tools/entregas.ts` | pronta |
| Achar a entrega pelo número, pelo `ref_code` ou pelo código | `entregaDaConta`, em `lib/entregas/tools/dados.ts` | pronta, e a CONTA entra no WHERE (I-4) |
| Repassar o status sem traduzir letra | `andamentoNarravel` devolve o `descstatus` cru da API (referência §7.6.1) | pronta |
| O código da entrega voltar para o nosso lado | botão "Já digitei no painel", em `/app/entregas` | pronto |
| Recusar sem inventar | sem código, a tool responde "este pedido ainda não foi criado no sistema da transportadora" | pronta |

**⭐ O fato que destrava tudo, e que custa uma hora para redescobrir:
`mode = 'observacao'` NÃO bloqueia `consultar`.** O `mode` só é conferido pela
tool `confirmar`, antes de `solicitar` (`lib/mcp/tools/entregas-confirmacao.ts`);
o transporte não o lê. Então a conta da Jura, que está em observação, **consulta
a API de verdade hoje**. Conferir em vez de acreditar nesta linha:

```bash
grep -n "mode" lib/entregas/gateway/transporte.ts   # vazio = o transporte não lê o modo
psql "$SUPABASE_DB_URL" -c "select label, mode from public.delivery_accounts;"
```

#### O que FALTA, e é só isto

**Medir a conversa.** Nenhum turno real de cliente perguntando pelo andamento
foi exercitado — nem na prova do Estágio 3 (que parou em `TRANSFERIDO`) nem na
da B1 (que parou no código registrado). O que não se sabe:

1. o modelo CHAMA a tool quando o cliente escreve "cadê minha entrega?",
   "status do 2", "já saiu?" — ou ele responde de cabeça;
2. ele repassa o `andamento` **literal**, ou reescreve ("deve chegar logo", que
   é promessa de prazo e P-03 proíbe);
3. o que ele diz quando `andamento` vem `null` (a tool manda dizer "a Central
   confirma") — e quando o pedido não tem código ainda;
4. se ele promete prazo, posição do motoboy ou previsão de chegada, que a API
   não devolve e a descrição da tool proíbe por extenso.

#### Como medir (a receita, sem improviso)

**O único código REAL conhecido é `1253243`** — a entrega medida em 21/10 na
instância da Jura (referência §7.6), cuja situação no painel era `SOLICITADO`.
Qualquer outro código é sintético e a API responderá "não achei", o que mede
outra coisa.

1. Gravar `1253243` num pedido da conta da Jura — **pela tela**, no botão "Já
   digitei no painel", que é o caminho que o cliente terá. (Pela prova da B1 o
   `SOC-0002` está em `TRANSFERIDO` e sem código, pronto para isto.)
2. Perguntar pelo WhatsApp, com o número já cadastrado na conta, nas quatro
   formas do item acima.
3. Ler a resposta e comparar com o que a API devolveu — o registro está em
   `delivery_api_calls` (`response_redacted`), append-only.
4. **Prova em par** (DoD 12, `docs/doctrine/prova-em-par.md`): a tela pelo agente
   **e** a tool chamada direto com o mesmo texto cru. Só conta quando as duas
   concordam.

**Cuidado que a B1 pagou:** o que o teste verde garante é o SERVIDOR; o que o
cliente recebe depende do modelo. Os quatro itens acima são sobre o modelo, e
nenhum deles se prova por unitário.

**Pronto quando:** cliente pergunta pelo WhatsApp e recebe o andamento que a API
afirmou, com a hora da consulta, sem a agente traduzir letra de status nem
prometer prazo. Evidência em `evidence/b2-andamento-da-entrega/`.

**Se a resposta sair errada, o conserto provavelmente NÃO é código:** é a
descrição da tool ou o prompt do agente. Medir antes de mexer — declarar defeito
sem medir é o erro mais caro desta branch.

---

## ETAPA C — A conversa aguentar cliente real

### C1 · Os caminhos que o SOC-0002 não exercitou

O `SOC-0002` provou **o caminho que dá certo**: o cliente respondeu tudo direito,
na ordem. Falta medir o que a agente faz quando:

| Situação | Hoje |
| --- | --- |
| cliente muda de ideia no meio ("não, é na Beira Mar") | não medido |
| manda áudio em vez de texto | não medido |
| dá endereço errado e corrige depois | não medido |
| abandona na metade e volta duas horas depois | não medido |
| pede duas entregas na mesma mensagem | não medido |
| responde "sim" a uma confirmação antiga | **coberto** — a confirmação é amarrada ao resumo exato (invariante I-1) |

**Como trabalhar isto:** uma situação por sessão, e **medir antes de consertar**.
Algumas podem já estar certas; declarar defeito sem medir é o erro mais caro
desta branch.

**Pronto quando:** cada linha da tabela tem um caso de teste e um veredito
escrito — "funciona", ou "não funciona e foi consertado assim".

---

## ETAPA D — Travada na Jura (não pegar antes da resposta)

### D1 · Destravar o preço e a criação em produção

**Bloqueada em:** três perguntas ao Sr. Raimundo, prontas em
[`perguntas-a-unionsystem.md`](perguntas-a-unionsystem.md).

1. A conta cedida tem tabela de preço real ou é de teste?
2. Criar entrega de teste por essa conta dispara motoboy de verdade?
3. Existe conta de homologação com a Unionsystem?

**Quando a resposta vier:**

- Se a conta for isolada → destravar `solicitar` em produção
- Se o preço for de teste → a cotação ainda **não** autoriza falar valor. O que
  autoriza é a medição descrita no [ADR-0007](../../adr/0007-a-cotacao-e-a-cobranca-divergem.md):
  cotar uma rota, pedir à Central que crie aquela entrega, e ler a fatura. Nessa
  ordem, não na inversa
- Virar o `preco_divulgavel` da conta **só depois** dessa medição, por ADR novo

**Enquanto não vier:** a Etapa A1 dá a maior parte do destravamento sem isso.

---

## ETAPA E — Dívida que não bloqueia venda, mas cresce

### E1 · Aproximar o fork do upstream

O fork está atrás da `main` do produto. **O número envelhece; o comando não:**

```bash
git fetch origin && git log --oneline HEAD..origin/main | wc -l
```

Quanto mais tempo passa, mais caro fica. Não é urgente para o piloto e **não se
faz no meio de uma tarefa de entrega** — é sessão própria, com a doutrina de
higiene de branches do `CLAUDE.md` na mão (nunca `reset --hard`; traz a `main`
para dentro por merge).

---

## Ordem recomendada e por quê

> **Atualizado em 24/10:** a A1 foi medida e travou (chaves publicadas mortas,
> login de demonstração recusa, e a instância de demonstração roda uma major
> atrás da produção). A ordem real hoje começa na **A2**.

```
A1  🔒 travada — virou pergunta à Unionsystem, junto com a D1
A2  ✅ feita em 24/10
B1  ✅ feita em 24/10 — a tela da Central, a ficha ordenada e a volta do código
B2  ⭐ a próxima — pequena, e o código já volta pela tela da B1
C1     a mais longa; uma situação por sessão
D1     quando o Sr. Raimundo responder
E1     sessão própria, quando houver folga
```

> **Atualizado em 24/10 (fim da B1):** a B1 abriu uma correção de doutrina que
> vale ler antes de pegar a B2 — a SPEC-02 §3 e a SPEC-05 §4 se contradiziam
> sobre `TRANSFERIDO → CRIADO` (uma dizia terminal, a outra exigia a transição),
> e a [ADR-0008](../../adr/0008-a-central-tem-tela-e-o-codigo-volta-por-ela.md)
> decidiu pela SPEC-05. Duas faltas medidas entraram como \[NC\] na SPEC-05 §7:
> a hora em que o cliente confirmou não é guardada em lugar nenhum, e o que
> `ORIGEM`/`DESTINO` significam no painel segue sem medição.

---

## Registro de progresso

Marque aqui ao concluir, com data e commit. **Uma sessão nova confia nesta
tabela, então não marque o que não foi provado pela tela.**

| Tarefa | Estado | Data | Commit / evidência |
| --- | --- | --- | --- |
| A1 criação no ambiente de demonstração | 🔒 travada | 24/10 | chaves publicadas mortas (§8.1); login `demo` recusa; e a demonstração roda **1.43** contra a **2.1.39** da Jura (§8.2) — virou pergunta à Unionsystem |
| A2 falso opt-out | ✅ feita | 24/10 | `69b06e993` + `c647383eb`; tela em `evidence/a2-motivo-de-parada/`. **Falta** o turno real ponta a ponta — o README diz o que a prova não cobre |
| B1 ficha da Central | ✅ feita | 24/10 | tela `/app/entregas`, rotas `GET/POST /api/v1/entregas/pedidos`, [ADR-0008](../../adr/0008-a-central-tem-tela-e-o-codigo-volta-por-ela.md); prova de tela com o `SOC-0002` REAL em `evidence/b1-ficha-da-central/` (20 medições). **O que NÃO cobre:** o `#codigo` por mensagem da SPEC-05 §4 segue sem código, `#descartar` também, e a prova não é em banco fresco — essa é a spec de e2e, na PARTE_5 do CI |
| B2 consulta de andamento | ⭐ a próxima | — | **destravada e sem bloqueio.** A maior parte já existe (tool, busca por conta, `descstatus` cru); falta MEDIR a conversa. Receita pronta na seção B2, com o único código real conhecido (`1253243`) |
| C1 caminhos da conversa | ⬜ aberta | — | — |
| D1 preço e criação em produção | 🔒 travada | — | aguarda Sr. Raimundo |
| E1 aproximar do upstream | ⬜ aberta | — | — |
