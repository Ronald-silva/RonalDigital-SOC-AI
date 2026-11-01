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

### Quatro armadilhas de MEDIÇÃO nesta máquina (pagas em 24/10 e 25/10, uma a uma)

Nenhuma é do produto; todas custam tempo e levam a conclusão errada.

1. **`pgrep -c vitest` devolve `0` com a suíte rodando.** O processo se chama
   `node`, não `vitest`. Duas vezes eu dei a suíte por morta e lancei outra em
   cima — e aí as duas competiram de verdade. Use `pgrep -af vitest`.
2. **A suíte completa não cabe com os dois Supabase locais de pé.** São ~15 GB
   na máquina e ~12 em uso; com os workers padrão o vitest morre **sem rodapé**,
   e log sem rodapé lê igual a "passou". Rode `pnpm vitest run --maxWorkers=2`
   (o conjunto é o mesmo, só a paralelização muda) e confira sempre as três
   linhas do rodapé — `Test Files`, `Tests` e `Errors` — contra o exit code.
3. **A suíte completa fecha com 11 vermelhos, e DEZ não são seus.** Mas eles
   têm DUAS causas diferentes, e tratá-los como um bloco só é o erro:

   **(a) Nove casos são o `.env.local` vazando para dentro do teste.** O
   `tests/setup/vitest.setup.ts` carrega `.env`/`.env.local` no `process.env`
   antes de importar qualquer código — e há testes que dependem da AUSÊNCIA de
   uma variável. O `roteador-grava-o-roteiro` chega a dizê-lo no `describe`:
   *"caminho HTTP (instalação sem `SUPABASE_DB_URL`)"*. Com a variável presente,
   a rota toma o caminho do Postgres, os mocks de HTTP não são usados, e o teste
   mede outra coisa.

   | Arquivo | Casos | Variável |
   | --- | --- | --- |
   | `lib/ai/dispatcher/rate-limit.test.ts` | 5 | `UPSTASH_REDIS_REST_*` |
   | `tests/unit/roteador-grava-o-roteiro.test.ts` | 2 | `SUPABASE_DB_URL` |
   | `tests/unit/janela-24h-recusa-quem-envia-por-token.test.ts` | 1 | `.env.local` (não isolada) |
   | `tests/unit/permissao-lida-no-primeiro-render.test.tsx` | 1 | `.env.local` (não isolada) |

   **(b) Um caso é vermelho de verdade, e vem da `main` do PRODUTO** —
   `tests/unit/conversao-pelo-canal.test.ts > com a conexão direta ligada, a
   etapa segue por ela`. Falha **sem** `.env.local` e falha num worktree
   limpo de `upstream/main`. Não é do fork, não é do ambiente, e não se
   conserta aqui: é relato para o upstream.

   **A medição decisiva, e ela é de 30 segundos** — tirar o `.env.local` do
   caminho separa (a) de (b) de uma vez:

   ```bash
   mv .env.local .env.local.aside
   pnpm vitest run <os arquivos>     # os de (a) ficam VERDES
   mv .env.local.aside .env.local    # e confira com `diff` contra um backup
   ```

   ⚠️ **Esta entrada já nasceu errada uma vez.** A primeira versão dela
   atribuía os quatro últimos ao `SUPABASE_DB_URL` "idem" — sem medir. Três
   estavam errados: `janela-24h` e `permissao-lida` não citam essa variável, e
   `conversao-pelo-canal` não é do ambiente nenhum. **Rode o controle antes de
   atribuir causa**, que é a mesma regra que esta branch aplica a defeito de
   produto.

4. **`pnpm test:db` falha no fim por FALTA DE REDE, não por teste.** O último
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

### B2 · O cliente pergunta "onde está minha entrega?" e a agente responde ✅

> **FEITA em 25/10.** O que segue abaixo é o registro de como foi medida — a
> receita continua valendo para quem precisar refazer. O veredito está no fim da
> seção, e a prova em `evidence/b2-andamento-da-entrega/`.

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

#### ✅ O veredito (25/10/2026)

**As quatro perguntas viraram chamada de ferramenta** — inclusive *"cadê minha
entrega?"*, sem número nenhum. Nenhuma foi respondida de memória: a Regra Zero
segurou. A API da Jura disse `Solicitado` para o `1253243`, e foi essa palavra,
entre aspas e com a hora, que o cliente leu. Sem valor, sem prazo, sem posição de
motoboy.

**A quarta pergunta achou um defeito, e ele era de CÓDIGO** — o aviso acima
("provavelmente NÃO é código") errou neste caso, e vale registrar por quê.
Perguntado pelo `SOC-0001`, que está **`ABANDONADO`**, o agente respondeu *"a
Central ainda está confirmando… assim que tiver novidade, te aviso"*. O prompt
publicado proíbe essa frase **por nome**; a tool mandava dizê-la, em cinco
pontos. **A tool venceu o prompt** — mesma lição do vazamento de preço de 23/10:
instrução específica, que chega junto com o dado do turno, ganha de regra geral
publicada uma vez. E a tool jogava fora o `state`, então seis situações
diferentes chegavam ao modelo como uma frase só.

Consertado na causa (`lib/entregas/tools/situacao-sem-codigo.ts`: uma frase por
estado, a proibição de prometer viajando junto com o dado, e a Central citada só
em `TRANSFERIDO` e `INCERTO`), com sabotagem nos dois sentidos e **o conserto
provado pela tela**, com a mesma pergunta: *"não foi adiante e está encerrado. Se
você ainda quiser essa entrega, eu monto um pedido novo agora."*

#### Três coisas que a B2 deixou escritas para quem vier

1. **Depois da transferência, a conversa não é mais do agente.** O handoff deixa
   `force_human` e `bot_silenced_until = infinity`, e os dois vetam a IA. O
   cliente que perguntar pelo andamento **naquela** conversa cai na Central. A
   B2 só rodou depois de Inbox › **Devolver ao automático**. Não é defeito, é o
   desenho — mas não estava escrito em lugar nenhum, e é o pré-requisito.
2. **Oito dos dez estados sem código só têm prova de unitário.** Pela ponta
   passaram `ABANDONADO` e `TRANSFERIDO`.
3. **`entregue: true` nunca foi visto.** O `1253243` segue em `Solicitado` desde
   19/10; o caminho da entrega com recibo não tem medição.

---

## ETAPA C — A conversa aguentar cliente real

### C1 · Os caminhos que o SOC-0002 não exercitou

O `SOC-0002` provou **o caminho que dá certo**: o cliente respondeu tudo direito,
na ordem. Falta medir o que a agente faz quando:

| Situação | Hoje |
| --- | --- |
| cliente muda de ideia no meio ("não, é na Beira Mar") | ✅ **FEITA 25/10 — não funcionava, consertada na causa, provada pela tela com WhatsApp real.** Ver abaixo; evidência em `evidence/c1-corrigir-sem-perder/` |
| manda áudio em vez de texto | ✅ **FEITA 31/10 — funciona.** Pedido inteiro montado **só por voz** (5 áudios, 5 entendidos), do zero ao resumo confirmado. Era lacuna de CONFIGURAÇÃO, não bug: a transcrição entrou pelo degrau 1 com a chave da OpenRouter, sem trocar o modelo de conversa. Evidência em `evidence/c1-audio/` |
| dá endereço errado e corrige depois | não medido — mas é o **mesmo mecanismo** da primeira linha, e o conserto dela deve cobri-lo. *Deve* não é *medido*: continua aberta |
| abandona na metade e volta duas horas depois | 🟡 **metade medida em 31/10:** **nada expira rascunho** — nenhum cron ou worker abandona rascunho parado (`git grep -ln delivery_requests -- app/api/v1/cron workers` devolve vazio). Ele fica em `RASCUNHO` para sempre e **bloqueia pedido novo naquela conversa**, que então se mistura nele (ver C1-c). Falta medir o MODELO: ele retoma, ou recomeça? |
| pede duas entregas na mesma mensagem | 🟡 **medida 31/10 — NÃO funciona.** O pedido 1 some; o silêncio foi consertado, o **desenho não** (ver C1-c). Evidência em `evidence/c1-duas-entregas/` |
| responde "sim" a uma confirmação antiga | **coberto** — a confirmação é amarrada ao resumo exato (invariante I-1) |

### C1 · situação 1 — o que ela achou (25/10)

**O defeito era maior do que a linha da tabela supunha.** Não era a conversa
ficar confusa: era o pedido **perder dado**, e quatro campos perdiam em silêncio.

`rascunhar` montava o payload a partir da ENTRADA e o regravava inteiro,
confiando numa frase da própria descrição para o modelo reenviar tudo a cada
chamada. **As 24 chamadas reais registradas em `api_audit_log`** (4 conversas de
WhatsApp) mostram que ele manda **só o campo que acabou de aprender** — então
cada chamada apagava a anterior.

O módulo funcionava **por acidente**: `falta` reclamava até o modelo reenviar
tudo. O acidente cobria só os quatro campos obrigatórios. `observacao`,
`descricao` e todo campo que o padrão da conta completa não entram em `falta` —
e o `endereco_coleta` não ficava vazio, ele **voltava para o `retirada_padrao`
da conta**, com `falta: []` e `pronto_para_cotar: true`. O motoboy iria ao
endereço errado e nenhuma tela diria que o cliente pediu outro.

Consertado em `mesclarPedido` (`lib/entregas/tools/montagem.ts`): o pedido é o
que já está gravado com o que o cliente acabou de dizer por cima. Com isso o
reenvio deixou de ser necessário — o pedido fica inteiro na chamada em que o
cliente termina de falar, uma ida e volta a menos.

**⭐ Provada pela tela, com WhatsApp real (12:10–12:14 UTC).** O modelo mandou
só o delta em **6 de 6** chamadas, e nada se perdeu. No turno decisivo o cliente
escreveu *"Na verdade mudei de ideia, a entrega é na Av. Beira Mar, 1000,
Meireles"*, a tool recebeu só `{"endereco_entrega": …}`, e o resumo que o cliente
leu trouxe **a coleta da Rua Equador e a Aline intactas**. Sob o código antigo
aquela chamada as teria zerado, e o `pedir_confirmacao` não teria passado.
Transcrição e chamadas em `evidence/c1-corrigir-sem-perder/tela-conversa-real.txt`.

**E o caso mais destrutivo passou na ponta:** `{"observacao": "Encomenda frágil…"}`
sozinha, sobre um pedido JÁ COMPLETO. Sob o código antigo aquela chamada teria
apagado os CINCO outros campos. O cliente leu o resumo inteiro, com o ⚠️ frágil.

**O ciclo fechou na Central** (Playwright, `innerText`, nunca a olho): a ficha
do `SOC-0009` em `/app/entregas` traz coleta, entrega, responsável e a
observação, o endereço antigo não aparece, e o valor está rotulado como cotação.
Captura em `evidence/c1-corrigir-sem-perder/tela-central-ficha-completa.png`.

E o **"sim"** do cliente levou a `TRANSFERIDO` com **zero chamadas de
`solicitar`** à API — a trava de `mode = 'observacao'` segurou como desenhada,
e nenhum motoboy foi disparado.

**O que a tela NÃO cobriu:** `descricao` (mesmo tratamento no código e nos
testes que a `observacao`, mas não passou pela ponta) e, claro, a criação da
entrega na transportadora, que segue travada na D1.

**⭐ A lição que sobrevive, e é a terceira vez que esta branch a paga:
instrução na descrição da tool não é contrato.** O vazamento de preço (23/10) e
a promessa de aviso (25/10) foram *a ferramenta vencendo o prompt*. Este é o
espelho: **o servidor dependendo de o modelo obedecer**. Quando o certo depende
de o modelo lembrar de reenviar, ele não reenvia. Antes de confiar numa frase de
descrição, meça o que o modelo manda — está tudo em `api_audit_log`:

```bash
psql "$SUPABASE_DB_URL" -At -c "select to_char(created_at,'DD/MM HH24:MI'),
  (metadata->'args')::text from api_audit_log where action='mcp.tool_called'
  and metadata->>'tool_name'='crm_entregas_rascunhar' order by created_at;"
```

**Como trabalhar isto:** uma situação por sessão, e **medir antes de consertar**.
Algumas podem já estar certas; declarar defeito sem medir é o erro mais caro
desta branch.

**Pronto quando:** cada linha da tabela tem um caso de teste e um veredito
escrito — "funciona", ou "não funciona e foi consertado assim".

---

### C1-b · `AGUARDANDO_CONFIRMACAO` era uma armadilha ✅

> **FEITA em 25/10.** E ela virou o contrário do que esta seção dizia: a C1-b,
> **como estava escrita**, era uma regressão. Evidência em
> `evidence/c1b-aguardando-confirmacao/`.

**O que esta seção afirmava:** que `rascunhar({})` sobre um pedido `COTADO`
derruba a cotação à toa, e que a guarda óbvia é não regravar quando o hash não
muda. A guarda estava certa. **A ordem de aplicá-la é que era fatal.**

**O que a medição achou.** `pedir_confirmacao` recusava um pedido em
`AGUARDANDO_CONFIRMACAO` com `sem_cotacao` — *"o pedido ainda não foi cotado"* —
**com a cotação preenchida**. A frase é falsa, e manda o modelo ao `cotar`, que
só transiciona a partir de `RASCUNHO`. Laço fechado, e cada volta queima uma
chamada REAL à transportadora.

**Aconteceu duas vezes em conversas reais** (`api_audit_log`, 23/10
22:10:24–22:10:30 e 22:30:53–22:31:00). As duas saídas foram o modelo chamar
`rascunhar` — **exatamente a reversão que a C1-b queria tirar.** Ela não era
desperdício: era a única porta, aberta por acaso.

**O controle que fecha o argumento:** com a guarda da C1-b aplicada e o conserto
do laço revertido, as três portas fecham e o pedido não anda mais
(`controle-c1b-sozinha-prende.txt`). É a regressão que teria sido entregue.

**O conserto, em três partes que dependem uma da outra:**

1. `pedir_confirmacao` para de afirmar o falso — janela aberta vira
   `resumo_ja_enviado` ("espere o cliente e chame `confirmar`"), janela vencida
   volta a `COTADO` e reabre (a transição que a SPEC-02 §3 já previa), e
   `RASCUNHO` segue com `sem_cotacao`, onde a frase é verdadeira
2. `cotar` congela a cotação com a janela aberta — senão o resumo que o cliente
   leu passa a afirmar um valor que não é mais o do pedido, e I-1 recusa com
   `resumo_nao_saiu`: o mesmo laço com outra roupa
3. **só então** a C1-b: hash igual quer dizer não regravar e não reverter

**⭐ A lição, e ela é sobre método, não sobre código.** A C1-b foi deixada
aberta na sessão anterior com a justificativa de que "a guarda mexe no token de
confirmação e pede medição própria". A medição própria não confirmou o receio —
achou outro, maior, e mostrou que a correção na ordem errada teria piorado o
produto. **Fase 1 completa antes do conserto não é cerimônia:** aqui ela foi a
diferença entre consertar e quebrar.

---

> ⚠️ **Antes de qualquer demonstração, limpe o rascunho em montagem.** Nada o
> expira, e um rascunho de uma sessão antiga faz o pedido novo do cliente se
> MISTURAR nele, em silêncio (a razão está na C1-c logo abaixo):
>
> ```sql
> update delivery_requests set state='ABANDONADO'
>  where state in ('RASCUNHO','COTADO','AGUARDANDO_CONFIRMACAO');
> ```

### C1 · áudio — a receita que destravou (31/10)

**Era configuração, não bug.** 13 de 13 áudios falhavam porque a instalação não
alcançava nenhum dos três primeiros degraus de
`lib/messaging/media/escada-de-transcricao.ts`.

**A OpenRouter resolve pelo degrau 1 e NÃO troca o modelo de conversa** (o
`deepseek` continua pensando; a chave só ouve):

```bash
TRANSCRIPTION_API_KEY=<chave da OpenRouter>
TRANSCRIPTION_BASE_URL=https://openrouter.ai/api/v1
TRANSCRIPTION_MODEL=openai/whisper-large-v3
TRANSCRIPTION_LANGUAGES=pt
```

⚠️ Sem comentário na mesma linha — ele pode entrar no valor.

**A armadilha que custou uma medição:** a primeira chamada deu `402`, e o código
só guarda o número (`transcription_${status}`). A mensagem real era *"Add
credits"* — e `GET /api/v1/key` mostrava `limit: 10`, que é **teto da chave, não
saldo**. Para capturar a mensagem em vez do número, chame o endpoint direto.

**Para refazer sem depender de conversa:** baixe um `.ogg` do bucket
`whatsapp-media` pela REST do Storage e rode
`decidirTranscricao({conversa: null, chaveOpenai: async () => null})` seguido de
`decisao.transcriber.transcribe(bytes, "audio/ogg")`.

---

### C1-c · duas entregas por conversa — DESENHO, não medido ⬜

**Medido em 31/10 (`evidence/c1-duas-entregas/`):** a conversa monta **um pedido
por vez** (índice parcial da SPEC-02 §2) e `rascunhar` não tem como dizer "este
é NOVO". A segunda entrega entra por cima da primeira, que some.

**O que já foi consertado:** só o **silêncio**. Quando a chamada troca dois ou
mais campos JÁ preenchidos num pedido completo, a resposta traz `campos_trocados`
e a instrução de conduzir uma entrega por vez. Um campo trocado é correção
legítima e não dispara nada.

⚠️ **E a metade silenciosa era MINHA.** O pedido 1 sempre sumiu calado, mas o
caso em que a segunda entrega repete a coleta sem reenviá-la era BARULHENTO
antes da mescla de 25/10 (`falta: ["endereco_coleta"]`) e virou silêncio depois
dela (`falta: []`, com a coleta de um e a entrega do outro). Medido sabotando a
mescla. A mescla segue certa para o que resolve; ela calou um sinal, e o sinal
voltou.

**O que FALTA, e é o principal:** atender duas entregas numa conversa. Três
saídas, nenhuma barata:

1. a tool ganha como dizer "é pedido novo" — mais superfície para o modelo
   errar nos dois sentidos;
2. o servidor detecta — heurístico; é o que o aviso faz hoje, e ele acerta
   "parece", não "é";
3. **vários pedidos por conversa** — mexe no índice parcial da SPEC-02 §2 e em
   tudo que assume "o pedido desta conversa": `cotar`, `pedir_confirmacao` e
   `confirmar` não recebem número de pedido.

A (3) é a honesta e é grande. **Sessão própria, com brainstorming antes** — não
se decide isso no meio de outra medição.

---

### ⭐ A retirada padrão — a meta da SPEC-01 §1, atingida (01/11)

A conta da Jura está na modalidade **delivery**: a retirada é sempre o endereço
cadastrado da loja. Cadastrada como `retirada_padrao`, a conversa caiu de **4
mensagens do cliente para 2** e de **3 perguntas para 1** — medido em conversa
real de WhatsApp, `evidence/retirada-padrao/`.

**Zero código: uma chave no `limits` da conta.** Com vírgulas, nunca com
travessão — `"Rua X, 55 - Bairro"` tem duas partes e deixaria a coleta em
`falta`, e o cadastro não teria efeito nenhum.

⚠️ **Duas coisas que só se souberam medindo, e que contrariam a leitura óbvia:**

1. a API **exige** `endereco_coleta` — sem ele ou vazio, recusa com cinco
   mensagens;
2. e **usa o que enviamos**, não o cadastrado: trocar a coleta muda o km
   (2,68 → 10,29). O "só preenche a entrega" do Sr. Raimundo descreve o
   FORMULÁRIO do painel, não a API.

Logo o endereço fixo mora do nosso lado por obrigação do contrato deles, e não
por duplicação evitável: não há operação que leia o cadastro do cliente (são
cinco — `solicitar`, `consultar`, `cancelar`, `recibo_entregue`,
`consultar_valores`).

**Aberto:** `responsavel_coleta` sai com o nome de QUEM MANDA a mensagem, e o
nome do contato vence o padrão da conta em `montar` — cadastrar padrão não
resolve. E não há tela para nada disto: foi SQL.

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
B2  ✅ feita em 25/10 — e ela achou um defeito que nenhum teste tinha
C1  ⏳ em curso — 1 de 5 situações medida e consertada (25/10); a mais longa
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
| B2 consulta de andamento | ✅ feita | 25/10 | prova em par com WhatsApp real e o código REAL `1253243` em `evidence/b2-andamento-da-entrega/` (6 turnos de cliente). O par fechou; a 4ª pergunta achou um defeito e ele foi consertado na causa (`lib/entregas/tools/situacao-sem-codigo.ts`), com o conserto provado pela tela. **O que NÃO cobre:** `solicitar` segue sem rodar (D1), um só modelo, e 8 dos 10 estados sem código só por unitário |
| C1 caminhos da conversa | ⏳ 3 de 5 | 25 e 31/10 | **situação 1 ("muda de ideia no meio")**: medida, defeito real, consertado na causa em `mesclarPedido` — o pedido perdia 5 de 6 campos a cada correção, 4 em silêncio. Medição nos dois lados (ferramenta + as 24 chamadas reais do modelo) em `evidence/c1-corrigir-sem-perder/`. Provada pela tela com WhatsApp real: **6 chamadas de `rascunhar` com um campo cada e zero reenvios**; a mudança de ideia e a `observacao` sozinha preservaram tudo, e a ficha chegou completa à Central (captura). O "sim" foi a `TRANSFERIDO` sem nenhum `solicitar`. **O que NÃO cobre:** `descricao` na ponta, a criação na transportadora (D1), e as outras 4 situações da C1 |
| C1-b `AGUARDANDO_CONFIRMACAO` era armadilha | ✅ feita | 25/10 | a medição inverteu a tarefa: a C1-b sozinha **prenderia** o pedido. O defeito real era `pedir_confirmacao` recusando com motivo FALSO e criando um laço que queima cotação — observado 2× em conversa real. Consertado em 3 partes dependentes, com o controle que prova a ordem, em `evidence/c1b-aguardando-confirmacao/`. **O que NÃO cobre:** sem prova de tela (precisaria de um cliente que demore >10 min), e `confirmar` não foi tocado |
| C1-c duas entregas por conversa | ⬜ aberta | 31/10 | medida: não funciona. O **silêncio** foi consertado (`camposTrocados`), o **desenho** não — atender duas entregas numa conversa mexe no índice parcial da SPEC-02 §2. Sessão própria, com brainstorming. Evidência em `evidence/c1-duas-entregas/` |
| D1 preço e criação em produção | 🟢 **criação PROVADA, preço respondido** | 01/11 | **CRIAÇÃO PROVADA** — `SOC-0024` / código `1255098`, uma chamada só, depois de acrescentar `data_entrega` e `hora_entrega` (que faltavam e impediam TODA criação). E o **preço está respondido**: a conta tem tabela de **R$ 1,00 fixo** e a cotação é fiel a ela — o R$ 9,99 era de **outro cliente** (`cliente` 22 vs 23). A premissa do ADR-0007 estava errada; emenda lá. `preco_divulgavel` segue `false` até a Jura pôr a conta numa tabela comercial. **A criação NÃO é isolada** — *"o robô tenta achar o motoboy mais próximo"*. As perguntas 1 (tabela de preço) e 3 (homologação) **não** foram respondidas, então a ADR-0007 segue de pé e a agente não diz valor. O "pode fazer por ela" é resposta ao bloco inteiro, e não se trata frase ambígua como autorização para pôr motoboy na rua: confirmação explícita pedida. Detalhe em `perguntas-a-unionsystem.md` |
| E1 aproximar do upstream | ⬜ aberta | — | — |
