# Contexto mestre — RonalDigital SOC-AI (fork do DeskcommCRM)

> Documento de contexto para conversas sobre **usabilidade, melhorias e ideias novas**.
> Criado em 2026-10-09; **revisto em 2026-10-24**, quando a maior parte dos números dele já
> tinha envelhecido.

---

## 0. Como ler este documento (leia antes de aconselhar)

**(a) Este documento prefere COMANDO a número.** A revisão de 24/10 trocou quase todo
número fixo pelo comando que o produz. O motivo está medido: entre 09/10 e 24/10 passaram
**15 dias**, e a versão do produto saltou de 1.69.0 para 1.80.0, as migrations de 469 para
490, as tabelas de 198 para 203. Um número corrigido envelhece de novo; um *"rode isto"*
não envelhece nunca. É a mesma regra que o `CLAUDE.md` do projeto impõe ao próprio código.

**(b) A documentação deste repositório apodrece rápido, e o projeto sabe disso.** Ele
mantém uma auditoria que achou **227 afirmações de estado desatualizadas em 393 medidas**
(`docs/audits/2026-08-14-afirmacoes-de-estado.md`). O `docs/current-state.md` é um retrato
datado de 2026-07-29 e avisa no cabeçalho que não é mantido. **Não o cite como estado
atual.**

**(c) Quem pergunta não é o dono do produto.** Está na §2, e muda qualquer conselho.

**(d) Separe medido de não medido.** Onde não houve medição, está escrito **NÃO MEDIDO**.
Trate isso como desconhecido, nunca como ausente.

---

## 1. O que é o produto

**DeskcommCRM** é um CRM de vendas open source (**MIT**) com agentes de IA nativos, tendo o
**WhatsApp como canal primário** (via WAHA). Multi-nicho: e-commerce, clínicas,
imobiliárias, infoprodutos, serviços. Agentes com RAG por organização atendem, qualificam e
movem o funil junto com humanos. Multi-tenant com RLS desde o primeiro dia, LGPD nativa,
CRM exposto via MCP.

**Distribuição:** self-host. O cliente roda numa VPS própria com Docker. Não é SaaS. Há
white-label completo — nome, cor e logo trocáveis pela tela, sem rebuild.

**Stack:** Next.js 16 (App Router) + React 19 + TypeScript 6 + Tailwind 4 + shadcn/ui ·
Supabase (Postgres + Auth + Realtime + Storage) · WAHA (engine NOWEB) · `event_log` +
workers para filas · Upstash Redis para rate limit · Vercel AI Gateway.

---

## 2. A posição de quem pergunta — Ronald

**Ronald não é o mantenedor do DeskcommCRM.** Ele mantém um **fork**:

```
origin   = github.com/Ronald-silva/RonalDigital-SOC-AI   ← o fork, dele
upstream = github.com/melgarafael/DeskcommCRM            ← o produto, de Rafael Melgaço
```

**A distância em relação ao produto é o fato mais consequente sobre o estado do fork, e é a
primeira coisa a medir em qualquer conversa:**

```bash
git fetch upstream
git rev-list --count HEAD..upstream/main   # o quanto falta trazer
git rev-list --count upstream/main..HEAD   # o que é só nosso
```

Em 24/10/2026 isso devolvia **2.792 atrás** e **35 próprios**. Em 09/10 eram 1.946 atrás e
2 próprios — a distância **cresce sozinha**, porque o produto é mantido todo dia.

**Por que isso decide conselho:** trabalho iniciado contra um fork atrasado nasce contra
código que já não existe. Na sessão de 09/10 isso foi medido literalmente — os dois únicos
commits próprios de então duplicavam subsistemas inteiros que o upstream já tinha pronto e
provado em tela.

---

## 3. Status do produto — meça, não cite

```bash
head -20 CHANGELOG.md                              # versão
ls supabase/migrations/*.sql | wc -l               # migrations
ls tests/e2e/*.spec.ts | wc -l                     # specs E2E
find app lib components workers -name '*.ts*' | wc -l
grep -c 'href:' lib/navigation/catalogo.ts         # destinos de navegação
```

Ordem de grandeza em 24/10, só para calibrar expectativa — **não para citar**: versão 1.80,
~490 migrations, ~180 specs E2E, ~3.300 arquivos TS, **71 destinos de navegação**, ~200
tabelas.

**Qualidade da base:** `pnpm install` e `pnpm typecheck` verdes. O `typecheck` **estoura o
heap padrão do Node** e sai com código 134 (sinal, não erro de tipo); passa com
`NODE_OPTIONS=--max-old-space-size=6144`. O `baseline.sql` reaplica em banco existente com
`ON_ERROR_STOP=1` sem erro — a idempotência que a doutrina promete é real.

**A suíte completa (`pnpm test:unit`) foi rodada em 24/10:** ~23.200 casos verdes, com
**10 falhas ambientais** em 5 arquivos — todas causadas pelo `.env.local` da máquina ter
variáveis que os testes esperam ausentes (`UPSTASH_*`, `VAPID_*`, `SUPABASE_DB_URL`,
WAHA). Sem o `.env.local`, 9 das 10 desaparecem. **Não são defeitos do produto**, e quem
for medir deve descontá-las.

**O que está entregue:** fundação multi-tenant com RLS · RBAC de 4 papéis + super-admin ·
audit log append-only com expurgo · inbox WhatsApp em tempo real · conexões WAHA
multi-número · anti-banimento · detecção de opt-out em português e espanhol · kanban com
vocabulário por nicho · agentes com RAG (pgvector) · follow-ups · roteadores · handoff
IA→humano · teto de orçamento de IA por organização · LGPD completa · white-label · MCP
server · webhooks e automações · agenda com Google · Meta Ads · módulos financeiro,
honorários e **entregas** (§5).

---

## 4. O ambiente local

```bash
docker ps --filter name=ronaldigital --format '{{.Names}}\t{{.Status}}'
curl -s localhost:3000/api/v1/health
docker exec supabase_db_deskcomm-crm psql -U postgres -d postgres -Atc \
  "select (select count(*) from organizations)||' orgs · '||
          (select count(*) from contacts)||' contatos · '||
          (select count(*) from messages)||' mensagens'"
docker exec supabase_db_deskcomm-crm psql -U postgres -d postgres -Atc \
  "select status, count(*) from channel_sessions group by status"
```

Roda na máquina do Ronald, sem VPS e sem serviço pago: `app`, `worker`, `scheduler`,
`waha`, `redis`, `srh` + Supabase local completo.

⚠️ **O WhatsApp está CONECTADO desde 2026-10.** O documento de 09/10 dizia "nenhuma sessão
conectada ainda" e isso não vale mais: há uma sessão `WORKING`, com conversas reais, e a
agente **Sara** publicada atendendo. Qualquer teste nesse número encosta em operação de
verdade — veja a §7.

**O WAHA local é a edição Core, gratuita.** Plus custa US$30/mês e é opcional (decisão D5).

**As duas únicas coisas externas necessárias:** uma chave de provedor de IA (entra pela
tela, por organização) e um celular para o QR.

---

## 5. O módulo de ENTREGAS — a frente de trabalho desde 20/10/2026

Não existia quando este documento foi escrito. É hoje o trabalho principal.

> ⭐ **O que falta, em que ordem, e como provar:**
> [`docs/specs/entregas/PLANO-DE-EXECUCAO.md`](docs/specs/entregas/PLANO-DE-EXECUCAO.md).
> Uma sessão que vá **trabalhar** no módulo começa por lá, não por esta seção —
> aqui está o estado, lá está a fila. O plano traz as três travas que não se
> desfazem sem ADR novo, e uma sessão nova tende a "completar" exatamente elas.



**O que é:** um agente de WhatsApp para a **Jura Express**, transportadora de motoboy em
Fortaleza, que opera no sistema **TEM ENTREGA** (da Unionsystem). Clientes empresariais da
Jura pedem entregas pela conversa, **sem abrir o sistema**. A Jura tem instância própria:
`entregas.juraexpress.app.br`.

**Onde está:** `lib/entregas/`, `lib/mcp/tools/entregas*.ts`, specs em
`docs/specs/entregas/`, decisões em `docs/adr/0005`, `0006` e `0007`, evidência em
`evidence/entregas-estagio-3/prova-em-par.md`.

**Estado — provado pela tela, com conversa real de WhatsApp:**

| Etapa | Estado |
| --- | --- |
| Schema, módulo instalado por `/admin/modulos` | ✅ |
| Gateway HTTP contra a API real da Jura | ✅ |
| As 5 tools, registradas no catálogo de capacidades | ✅ |
| Ciclo completo: montar → cotar → resumo → SIM | ✅ pedido `SOC-0002` |
| Criação real de entrega no sistema da Jura | ⬜ depende da Jura |

**Os dois portões que NÃO são de código:**

1. **O preço.** `consultar_valores` devolve **R$ 1,00** para qualquer distância — 2,14 km,
   16,58 km e **endereço que não existe** dão o mesmo valor. Um número que não responde à
   rota não é preço, e a agente **não diz valor**
   ([ADR-0007](docs/adr/0007-a-cotacao-e-a-cobranca-divergem.md)).
   **Sendo exato:** uma entrega real do painel custou R$ 9,99, mas em **outra rota** — a
   comparação lado a lado na mesma rota nunca foi feita, porque a rota com cobrança
   conhecida é justamente a que devolve HTTP 500 (referência §7.7.1). O R$ 9,99 é indício
   de ordem de grandeza; a prova que trava o preço é o valor não variar com a distância.
2. **A conta.** É de produção, com saldo real. `confirmar` fica em modo `observacao`, onde
   não chama a API de criação, até combinar com a Jura.

**As perguntas à Jura e à Unionsystem estão escritas** em
`docs/specs/entregas/perguntas-a-unionsystem.md`.

### 5.1 O que a prova de tela encontrou e nenhum teste pegou

Oito defeitos, com 277 testes verdes o tempo todo. O padrão vale para qualquer agente com
ferramenta:

1. A imagem Docker em execução era anterior às tools — e a agente **conversou sobre
   entregas sem ter ferramenta nenhuma**, inventando tudo.
2. `status = 'open'` nunca alcança a conversa do agente, que é `ai_handling`. A tool falhava
   em **100% das conversas reais**.
3. O modelo lia **a própria fala** como fato e repetia histórias que ele mesmo inventara.
4. `rascunhar` exigia campos que impediam a construção progressiva.
5. `cotar` não transicionava o estado — travava a cadeia inteira.
6. Correção depois do resumo deixava estado incoerente.
7. **A agente disse um preço que estava proibida de dizer, e dez vezes errado.**
8. Contato não cadastrado virava **um handoff por mensagem**, em laço infinito.

**A lição que generaliza, e é a mais cara:** instrução de prompt **não é proteção**. O
defeito 7 só foi resolvido quando o valor parou de ser **enviado** ao modelo — o que não
chega não vaza. E dinheiro que atravessa a fronteira do modelo vai **formatado em texto**,
nunca em centavos crus, porque o modelo erra a divisão.

**A segunda lição, sobre teste:** por três vezes o banco de mentira **implementava a regra
sob teste** e o verde não valia nada. Quando a regra mora em SQL, o teste mora em
`pnpm test:db`.

---

## 6. Material para discutir usabilidade

### 6.1 A superfície é enorme: 71 destinos de navegação

```bash
grep -c 'href:' lib/navigation/catalogo.ts
```

- **CRM** — Inbox, Radar, Agenda, Respostas rápidas, Funis, Campanhas, Contatos, Empresas,
  Pessoas, Tarefas, Chamadas, Produtos, Importações, Propostas, Comandas
- **IA** — Agentes, Follow-ups, Fluxos, Roteadores, Credenciais, Conhecimento, Memória,
  Skills, Casos, Alertas, Execuções, Uso e orçamento, Evolução
- **Análise** — Desempenho, Atividades, Audit Log, Meta Ads, Faturamento, Honorários
- **Configurações** — ~25 telas

**A tensão:** o produto se vende para uma clínica, uma imobiliária, um lava-rápido. 71
destinos é superfície de ERP. Existem mecanismos (vocabulário por funil, recursos
opcionais, perfil enxuto de menu, hub + ⌘K) — **a pergunta é se escondem o suficiente.**

⚠️ **E o perfil enxuto tem defeito medido:** ele grava uma lista explícita de destinos por
organização, e a tela de orçamento de IA ficou **fora da lista** — sumiu do menu, do hub e
do ⌘K, alcançável só digitando a URL. Ter tela e ser alcançável são coisas diferentes
(`docs/fork/perfil-enxuto.md`).

### 6.2 ✅ O modo "só observa" EXISTE — e isto corrige o documento anterior

A versão de 09/10 listava como a melhoria de maior valor do produto, e como **NÃO MEDIDO**,
a existência de um modo "só observa" na primeira conexão. O contexto era o incidente
registrado em `user-journey-map.md`: o mantenedor conectou o WhatsApp **pessoal** e o agente
respondeu **4 mensagens a 2 pessoas reais**.

**Medido em 24/10: o mecanismo existe e está ligado nesta instalação.** É o gate de
elegibilidade por canal (`lib/ai/elegibilidade/gate.ts`):

- `ai_gate = 'open'` → a IA responde todo mundo.
- `ai_gate = 'allowlist'` → a IA **só** responde quem está autorizado.
- `ai_gate_mode = 'pre_go_live'` → período de teste: só os números de
  `ai_test_phone_numbers` recebem resposta.

Verificação:

```bash
docker exec supabase_db_deskcomm-crm psql -U postgres -d postgres -Atc \
  "select metadata->>'ai_gate', metadata->>'ai_gate_mode' from channel_sessions where status='WORKING'"
```

O que **NÃO foi medido**: se o wizard de primeira conexão **sugere ou obriga** esse modo, ou
se ele é um knob que só quem já sabe encontra. Essa é a pergunta de usabilidade que resta.

### 6.3 Itens abertos, verificados em 24/10

- **A tela de Conexões conta sessões, não conectados.** `ConnectionsClient.tsx` usa
  `list.length` para dizer "N números conectados", sem olhar `status === 'WORKING'`. Num
  produto cujo valor depende do WhatsApp estar de pé, o indicador principal mente no único
  momento em que importa. **Continua aberto.**
- **⚠️ A Inbox diz "o contato pediu opt-out" quando a causa foi outra.** Achado novo de
  24/10: `readStopFlags` (`lib/agent-engine/guardrails/before-send.ts`) colapsa
  **três** travas — `is_blocked`, `force_human` e `is_personal` — num código único
  `contato_bloqueado`, e `lib/inbox/retention-copy.ts` o traduz como *"O contato pediu para
  não receber mensagens (opt-out)"*.

  Medido num caso real: o contato **nunca pediu nada** — a trava foi `force_human`, ligada
  3 segundos antes por um handoff. A frase afirma um **fato jurídico falso sobre o
  cliente**, e quem lê conclui que ele pediu para não ser contatado.

  **Correção proposta, não implementada:** separar os códigos na origem
  (`contato_bloqueado`, `atendimento_humano`, `contato_pessoal`), cada um com texto próprio,
  e reclassificar o de handoff de `compliance` para `protection`. Nenhuma proteção muda —
  muda o que a tela conta.
- **`channel_session.status_changed` sem consumidor** — anti-pattern nº 3 da própria
  doutrina ("evento sem consumer"). Provavelmente ligado ao primeiro item.
- **`/health` reporta `version: "local"`** no modo local. Para quem opera N instalações,
  não há como saber a versão em execução pela interface.

### 6.4 Armadilhas do primeiro deploy

- **Sem `RESEND_API_KEY` os e-mails não saem.** Degrada bem (botão "Copiar link"), mas é o
  estado real de todo primeiro deploy.
- **Trocar a cor pela tela não reescreve os e-mails de acesso** — vivem no GoTrue, e quem
  empurra é `marca-emails.sh`, que lê o `.env`, não o banco.
- **Cron parado não dá erro** — a tela só fica velha.
- ⚠️ **Nada avisa quando a imagem em execução ficou atrás do código commitado.** Custou,
  nesta sessão, uma rodada inteira de teste contra imagem velha. Ver §5.1, defeito 1.

### 6.5 O que o produto deliberadamente NÃO faz (não sugira como bug)

- **Sem camada cold/S3 para audit log.** Foi afirmado por meses e nunca existiu.
- **Permissão por pipeline (`user_pipeline_access`) está fora de escopo.**
- **Reversão de anonimização LGPD é proibida por desenho** (403).
- **Filas via Inngest/Trigger foram recusadas** — é `event_log` + workers.
- **Trigger Postgres nunca faz HTTP** (regra letal nº 9).
- **"Extensão" e "módulo" são sistemas distintos**, e a diferença decide se uma ideia é
  implementável:
  - **Extensão** é pacote **declarativo**: hoje **não** traz código, tabela, tela, menu nem
    ferramenta de IA. "Faça uma extensão com uma tela nova" é pedir o que o contrato não
    permite.
  - **Módulo** (ADR-0002) é oficial e **pode ter dados**: as tabelas nascem por função
    provisionadora quando o módulo é instalado **na instância**. Financeiro, honorários e
    entregas são exemplos.
  - Ideia que precise de tabela ou tela própria é conversa de **módulo**, nunca de extensão.

---

## 7. ⚠️ Regras para testar no ambiente que está no ar

Aprendidas na marra em 23–24/10, e caras:

1. **Só um agente por número.** Pôr um agente de teste no canal **tira o de produção do
   ar**. Verifique sempre quem o motor escolhe:

   ```bash
   docker exec supabase_db_deskcomm-crm psql -U postgres -d postgres -Atc \
     "select a.name from ai_agents a join ai_agent_versions v on v.id=a.published_version_id
       where a.archived_at is null and v.status='published'
         and v.channel_session_id='<sessao>' order by a.priority desc limit 1"
   ```

2. **Nunca desfaça o ambiente no meio de um teste.** Aconteceu: o agente de teste foi
   arquivado antes de terminar, o de produção voltou sozinho e conduziu a conversa
   **inventando tudo** — resumo, preço e "já deixei registrado". Nada tinha sido registrado.

3. **Confirme no banco, nunca pela conversa.** Um agente sem ferramenta **não diz "não
   consigo"** — ele conta uma história plausível. Quem lê só a tela registra como sucesso o
   que não aconteceu.

4. **Procedimento de reversão não mora em `/tmp`.** O script de desfazer foi perdido numa
   limpeza do sistema justo quando era necessário.

---

## 8. O que NÃO foi medido (trate como desconhecido)

- `pnpm test:db` (invariantes de RLS do produto inteiro), `test:e2e` e `build` nesta árvore.
  O `test:db` foi rodado **só** nos invariantes do módulo de entregas.
- Se o wizard de primeira conexão **sugere** o modo `pre_go_live`, ou se é knob escondido.
- Se o transbordo de layout a 390px persiste.
- Custo real de IA por atendimento em operação.
- Qualquer coisa sobre os PRs abertos do upstream além de título e status.
- **O que mudou nos 2.792 commits de distância** — vários itens da §6.3 podem já estar
  resolvidos lá.

---

## 9. Perguntas boas para começar a conversa

1. **Primeira conexão sem dano.** O modo `pre_go_live` existe (§6.2). A pergunta deixou de
   ser "existe?" e passou a ser: o wizard **conduz** o usuário novo até ele, ou o deixa
   descobrir sozinho depois de já ter respondido a contatos reais?
2. **71 destinos para uma clínica.** Os mecanismos atuais resolvem, ou falta um "perfil de
   nicho" de verdade — sabendo que o perfil enxuto atual já escondeu uma tela por engano?
3. **O indicador que mente.** Qual é o desenho mínimo de um indicador de saúde de canal em
   que o operador possa confiar?
4. **A tela que acusa o cliente.** Dizer "o contato pediu opt-out" quando ele não pediu é
   defeito de texto ou de modelagem? (§6.3)
5. **Versão invisível.** Para quem opera N instalações, como a interface deveria dizer qual
   versão roda e se há atualização?
6. **O pacote de nicho como produto.** Se o modelo é implantação + mensalidade, qual é o
   mínimo pré-configurado para a primeira hora do cliente ser boa?
7. **A distância do upstream.** 2.792 commits atrás e crescendo. Trazer é caro; não trazer
   é mais caro a cada dia. Qual é a cadência sustentável?

---

## 10. Como refazer qualquer medição deste documento

```bash
cd /home/ronald/projetos/RONALDIGITAL-SOC-AI

# distância do fork — meça SEMPRE primeiro
git fetch upstream
git rev-list --count HEAD..upstream/main
git rev-list --count upstream/main..HEAD

# números do produto
head -20 CHANGELOG.md
ls supabase/migrations/*.sql | wc -l
ls tests/e2e/*.spec.ts | wc -l
grep -c 'href:' lib/navigation/catalogo.ts

# checks obrigatórios do upstream (a lista muda; o comando não)
gh api repos/melgarafael/DeskcommCRM/branches/main/protection \
  --jq '.required_status_checks.contexts'

# saúde da instalação local
docker ps --filter name=ronaldigital --format '{{.Names}}\t{{.Status}}'
curl -s localhost:3000/api/v1/health

# a base (o typecheck PRECISA do heap ampliado)
pnpm install
NODE_OPTIONS=--max-old-space-size=6144 pnpm typecheck

# o módulo de entregas
docker exec supabase_db_deskcomm-crm psql -U postgres -d postgres -Atc \
  "select ref_code, state from delivery_requests order by created_at"
```

**Autoridades do repositório, em ordem de confiança:** `CLAUDE.md` (doutrina, autoridade
final sobre convenção) › `docs/doctrine/*.md` (packaging, extensões, versionamento, sistema
vivo) › `docs/index.md` (índice, com regra de precedência) › `ESTADO-DO-FORK.md` e
`docs/fork/` (o que é deste fork) › `docs/testing/user-journey-map.md` (parcialmente
datado) › `docs/current-state.md` (**retrato de 2026-07-29, não mantido — não use**).
