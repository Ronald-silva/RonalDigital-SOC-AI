# Auditoria somente-leitura — RonalDigital SOC IA

> **Objetivo:** embasar a integração de um agente de entregas via WhatsApp com a
> API **TEM ENTREGA V2**.
>
> **Escopo:** leitura de código. Nada foi alterado, nenhuma migration foi rodada,
> nenhum banco ou serviço foi acessado. Nenhum valor de segredo aparece aqui —
> só o **nome** da variável e o arquivo onde é lida.
>
> **Base medida:** `HEAD = 06df8f5f4` (2026-10-18), branch `docs/fork-estado-medicoes`,
> árvore limpa. Data da auditoria: 2026-10-20.
>
> **Como ler as classificações:**
> - **FATO** — visto no código, com caminho e linha.
> - **INFERÊNCIA** — deduzido do que foi lido; não foi executado nem medido em runtime.
> - **NÃO ENCONTRADO** — procurei e não achei. É resposta, não lacuna de esforço.
>
> **Afirmação de estado tem prazo.** Onde dá, há o comando em vez do número.

---

## 1. Stack e estrutura

### 1.1 Stack (FATO)

| Camada | O que é | Evidência |
|---|---|---|
| Framework | Next.js 16 App Router + React 19 | `package.json:"next": "^16.4.0"`, `"react": "^19.3.0"` |
| Linguagem | TypeScript 6 estrito | `package.json:"typescript": "^6.0.3"`, `tsconfig.typecheck.json` |
| Runtime | Node ≥ 22 | `package.json` → `engines.node: ">=22"` |
| Banco | Postgres via Supabase (`@supabase/supabase-js`, `@supabase/ssr`) **e** driver `pg` puro no motor do agente | `lib/supabase/{browser,server,admin}.ts`; `lib/agent-engine/db/pool.ts` |
| ORM | **Não há ORM.** PostgREST (supabase-js) na app; SQL cru (`pg.Pool`) no agent-engine | `lib/agent-engine/queue/queue.ts:60` (`Queryable.query(text, values)`) |
| Migrations | SQL versionado + baseline dumpado | `supabase/migrations/` + `supabase/baseline.sql` |
| Validação | Zod 4 | `package.json:"zod": "^4.6.5"` |
| IA | AI SDK 7 (`ai@^7.0.131`) com `@ai-sdk/{anthropic,openai,google}`; OpenRouter/DeepSeek/Requesty pela fábrica OpenAI-compatível | `lib/agent-engine/edge/llm/providers.ts:6-8,40-56` |
| WhatsApp | WAHA (NOWEB) + canal oficial Meta + BSP "zernio" + "datafy" | `lib/waha/`, `lib/channels/adapters/{meta-cloud,zernio,datafy}.ts` |
| Filas | Tabela `job_queue` (FOR UPDATE SKIP LOCKED) + `event_log` + cron HTTP | `supabase/baseline.sql:6347`; `docker/scheduler/entrypoint.sh` |
| Rate limit | Upstash Redis (janela fixa) com fallback em memória | `lib/ai/dispatcher/rate-limit.ts:1-45` |
| Observabilidade | Sentry (`@sentry/nextjs@^11`) + tabelas `llm_calls`, `before_send_traces`, `api_audit_log` | `sentry.server.config.ts`; `supabase/baseline.sql:6518,6840` |
| Deploy | Docker Compose, imagens publicadas no GHCR; serviços `app`, `worker`, `scheduler`, `waha`, `redis`, `srh`, `caddy` (+ `wacalls`, `asterisk`, `voice-agent`) | `docker-compose.prod.yml:14,86,139,202,214,237,304,374,411,436` |

**Monorepo?** NÃO — repositório único, um `package.json`, sem workspaces (FATO:
não há `pnpm-workspace.yaml`; `package.json` não declara `workspaces`). O
gerenciador é **pnpm**.

### 1.2 Árvore em 2 níveis (FATO, resumida nos diretórios que importam)

```
app/            api/{v1,mcp,internal} · app/<telas> · (public) · admin · onboarding · auth
  app/api/v1/   56 grupos de rota (contacts, conversations, messages, leads, cron, webhooks, mcp, …)
  app/app/      38 telas (inbox, crm, kanban, ai, connections, settings, …)
lib/            ~95 módulos de domínio. Os que importam aqui:
  lib/waha/            ingestão + cliente REST do WAHA
  lib/channels/        adapters (waha, meta, zernio, datafy), pós-entrada, transporte
  lib/agent-engine/    agent/ · edge/{crm,llm,channel} · queue/ · guardrails/ · cron/ · db/
  lib/mcp/             server, auth, audit, tools/ (35 arquivos) + tools/catalogo/
  lib/ai/              runtime/ · agents/ · rag/ · budget/ · credenciais/ · pontos/ · dispatcher/
  lib/api/             wrappers, errors, auth-dual, idempotency, handlers/
  lib/crypto/          aes_gcm.ts (único)
  lib/external-db/     conector de banco externo por organização
components/     24 pastas (inbox, kanban, ai, channels, ui, …)
workers/        agent-worker/ (processo 24/7) + 9 handlers de event_log + voice-agent/
hooks/          ~40 pastas de React Query hooks
supabase/       baseline.sql · migrations/ · config.toml · templates/
tests/          e2e/ (180 specs) · invariants/ (448) · unit/ · journeys/ · shell/ · db/
docs/           ~40 pastas (prd, specs, doctrine, adr, runbooks, architecture, …)
scripts/        ~90 scripts (bootstrap-owner, test-db.sh, dev-crons, sondas de QA)
extensoes/      catalogo.json · loja.json · pacotes/
hostgator-setup-kit/  instalador self-host
```

### 1.3 Como rodar testes (FATO — `package.json` scripts)

| Comando | O que roda |
|---|---|
| `pnpm typecheck` | `tsc --noEmit -p tsconfig.typecheck.json` |
| `pnpm lint` | ESLint |
| `pnpm test:unit` | **`vitest run` sem caminho** — alcança o repo inteiro (`lib/`, `app/`, `components/`, `hooks/`, `tests/unit/`). **Exclui `tests/invariants/**`** |
| `pnpm test:db` | `scripts/test-db.sh` — Postgres efêmero, aplica `baseline.sql` em modo install+update, roda os 448 invariantes (inclui isolamento RLS entre 2 organizações) |
| `pnpm test:e2e` | Playwright, 180 specs em `tests/e2e/` (requer dev server) |
| `pnpm test:shell` | 43 testes de shell do kit self-host |
| `pnpm gov:verify` | typecheck + lint + lint:channels + lint:role-rank + test:unit. **Não cobre `test:db` nem `test:e2e`** |
| `pnpm cercas` | só o projeto vitest "cercas" (cercas estruturais) |

Contagens vivas (comandos, não números):

```bash
ls -1 tests/e2e/*.spec.ts | wc -l      # specs e2e
ls -1 tests/invariants | wc -l         # invariantes
find . -path ./node_modules -prune -o -name '*.test.ts*' -print | wc -l
```

**CI (FATO):** `.github/workflows/{ci,e2e,perf,publish-image,release,relogio,acolhida,vigia-de-colisao}.yml`.
Checks obrigatórios declarados em `CLAUDE.md`: `verify`, `build-and-size`,
`invariants`, `e2e`, `imagens-ok`. **Não reconferi a branch protection** (exigiria
chamada de rede ao GitHub) — **NÃO MEDIDO**.

---

## 2. Multi-tenant

### 2.1 Tabelas de organização, usuário e contato (FATO)

| Tabela | Colunas-chave | Evidência |
|---|---|---|
| `organizations` | `id`, `slug` (citext), `legal_name`, `status` (`active\|suspended\|redacted\|archived`), `timezone`, `locale`, `rate_limit_rps`, `ai_budget_cents`, `settings jsonb`, `onboarding_state jsonb`, `interface_settings` (via 0367) | `supabase/baseline.sql` → `CREATE TABLE public.organizations` |
| `user_organizations` | `user_id`, `organization_id`, `role` (`viewer\|agent\|manager\|admin`), `revoked_at`, `interface_settings jsonb` | idem; `interface_settings` acrescentado no apêndice (0221) |
| `platform_admins` | role transversal de plataforma, `scope`, `mfa_required`, `revoked_at` | `fn_start_support` em `baseline.sql` lê dela |
| `contacts` | `organization_id`, `name`, `phone_number` (CHECK E.164), `email`+`email_normalized` (gerada), `cpf_encrypted bytea`+`cpf_hash`, `is_blocked`, `is_anonymized`, `is_merged_into`, `consent jsonb`, `tags text[]`, `source_metadata jsonb`, `force_human` | `CREATE TABLE public.contacts` |

**Total:** 190 `CREATE TABLE`; 160 com `enable row level security`; 288 `CREATE POLICY`
sobre **103 tabelas distintas** (FATO — contado no `baseline.sql`). As ~57 tabelas
com RLS ligada e sem policy no baseline são *default-deny* para `anon`/`authenticated`
(INFERÊNCIA: RLS sem policy nega tudo em Postgres; o acesso é só por `service_role`).

### 2.2 Como a organização é resolvida (FATO)

Há **quatro ingressos** e cada um resolve a organização de uma fonte confiável —
**nunca do body**:

| Ingresso | Como resolve | Evidência |
|---|---|---|
| Navegador (cookie) | `requireRole()` → `getUser()` valida o JWT no backend; org vem de `user_organizations` + cookie da aba | `lib/auth/require-role.ts`; `lib/auth/org-da-aba.ts` |
| API server-to-server | `Authorization: Bearer dsk_…` → `validateBearerToken()`; **`organization_id` vem da linha de `api_tokens`** | `lib/api/auth-dual.ts:1-26`; `lib/mcp/auth.ts` |
| Webhook WAHA por token | o token do path resolve `channel_sessions` → `organization_id` | `app/api/v1/webhooks/waha/[token]/route.ts` |
| Webhook WAHA global | `body.session` → `channel_sessions.waha_session_name` → `organization_id`; a rota **recusa 404 se vier da borda pública** | `app/api/v1/webhooks/waha/route.ts:41-48,113-150` |

**Armadilha documentada (FATO):** chamar `auth-dual` na rota **não basta** — o
`proxy.ts` global roda antes do handler e só entende cookie. Sem entrada em
`lib/auth/public-paths.ts`, todo Bearer leva 401 do proxy
(`lib/api/auth-dual.ts:17-21`).

**Service role bypassa RLS** — a doutrina exige filtro manual de `organization_id`
em todo handler que usa o admin client (`CLAUDE.md`; aplicado p.ex. em
`lib/external-db/credenciais.ts:1-10`, `lib/channels/zernio/credentials.ts:20-28`).

### 2.3 Políticas RLS

O helper central é `public.fn_user_org_ids()` (FATO):

```sql
select organization_id from public.user_organizations
 where user_id=auth.uid() and revoked_at is null
union select (s->>'organization_id')::uuid from (select public.fn_support_context() s) c
 where s->>'status'='active';
```

e `public.fn_user_role_in_org(p_org)` / `public.fn_role_at_least(org, role)` para o rank.

**Padrão de nome:** `tenant_isolation_<tabela>_{all|select|write}` na maioria;
tabelas mais antigas usam `<tabela>_{select,insert,update,delete}`.

Lista das políticas relevantes ao módulo novo (FATO — extraídas do `baseline.sql`):

| Tabela | Políticas |
|---|---|
| `contacts` | `tenant_isolation_contacts_read`, `tenant_isolation_contacts_write` |
| `conversations` | `conversations_select`, `conversations_agent_insert`, `conversations_agent_update`, `conversations_agent_delete` |
| `messages` | `messages_select`, `messages_insert`, `messages_update`, `messages_delete` |
| `crm_leads` | `crm_leads_{select,insert,update,delete}` |
| `crm_lead_activities` | `crm_lead_activities_select`, `crm_lead_activities_insert` |
| `demandas` | `tenant_isolation_demandas_all` |
| `demanda_conversas` | `tenant_isolation_demanda_conversas_all` |
| `orders` | `orders_tenant_select`, `orders_tenant_write` |
| `api_audit_log` | `audit_log_select`, `audit_log_insert_tenant_member` (**sem UPDATE/DELETE/TRUNCATE** para anon/authenticated/service_role — migration 0258) |
| `event_log` | `event_log_select` |
| `webhook_events_log` | `webhook_events_log_tenant_read` |
| `webhook_sources` | `webhook_sources_select`, `webhook_sources_manager_write` |
| `channel_sessions` | `channel_sessions_tenant_select`, `channel_sessions_tenant_write` |
| `ai_provider_credentials` | `tenant_isolation_ai_provider_credentials_{select,write}` |
| `external_db_connections` | `tenant_isolation_external_db_connections_{select,write}` |
| `tenant_integrations` | `tenant_integrations_select`, `tenant_integrations_admin_write` |
| `api_tokens` | `api_tokens_tenant_read`, `api_tokens_admin_write` |
| `idempotency_keys` | `idempotency_tenant`, `idempotency_platform_creation_server_only` |
| `storage.objects` | `tenant_read_ai_policy`, `tenant_write_ai_policy`, `tenant_delete_ai_policy`, `tenant_read_lgpd_exports`, `skill_assets_read`, + 3 `support_write_*` **restritivas** |

Lista inteira (comando que não envelhece):

```bash
grep -oiE 'create policy "?([a-z0-9_]+)"? on "?(public|storage)"?\."?([a-z0-9_]+)"?' \
  supabase/baseline.sql | sed -E 's/create policy //I; s/"//g' | awk '{print $3"\t"$1}' | sort -u
```

**Camada extra (FATO):** `public.fn_aplicar_travas_de_suporte()` (migration 0274)
planta políticas **restritivas** `support_write_{insert,update,delete}` em todas as
tabelas de `public` quando há sessão de suporte somente-leitura ativa. `job_queue`,
`send_ledger` e `llm_calls` **não têm RLS** (INFERÊNCIA: não aparecem na varredura
de policies; são acessadas só por `pg.Pool` com credencial de dono — o worker).

---

## 3. Modelo de dados de conversa

### 3.1 As três tabelas (FATO — `supabase/baseline.sql`)

**`contacts`** — ver §2.1.

**`conversations`** (29 linhas de DDL):

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | uuid PK | |
| `organization_id` | uuid NOT NULL | |
| `contact_id` | uuid NOT NULL | |
| `channel_session_id` | uuid NOT NULL | |
| `channel` | text | CHECK **= 'whatsapp'** (só esse valor) |
| `status` | text | `open\|pending\|resolved\|claimed\|ai_handling\|closed\|archived` |
| `assigned_to_user_id` / `assigned_at` / `assignee_kind` | uuid/ts/text | atribuição humana |
| `last_inbound_at` / `last_outbound_at` / `last_message_at` / `last_message_preview` | | |
| `unread_count_for_assignee` | int | |
| `is_group` / `group_chat_id` | bool/text | |
| `bot_silenced_until` | timestamptz | `'infinity'` = IA calada para sempre |
| `last_handoff_at` / `last_handoff_reason` | | |
| `usable_for_rag`, `rag_review_status` | | |
| `metadata` | jsonb | |
| **apêndice** `current_demanda_id`, `service_revision`, `service_started_at`, `active_ai_agent_id` | | migrations 0221/0222 — ver §3.3 |

**`messages`** (30 linhas de DDL):

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | uuid PK | |
| `organization_id`, `conversation_id`, `channel_session_id`, `contact_id` | uuid NOT NULL | |
| `external_id` | text **nullable** | id do canal; nulo enquanto outbound está em voo |
| `type` | text CHECK | `text, image, video, audio, document, sticker, **location**, contact, reaction, system` |
| `direction` | text CHECK | `inbound \| outbound` |
| `status` | text CHECK | `queued, received, sending, sent, delivered, read, failed` |
| `ack`, `error_code`, `error_message` | | |
| `body` | text | |
| `media_url`, `media_mime`, `media_size_bytes`, `media_storage_path` | | |
| `sent_via` | text CHECK | `crm, external_device, automation, ai, user, system` |
| `sent_by_user_id`, `sent_at`, `delivered_at`, `read_at` | | |
| `metadata` | jsonb | guarda `raw_type`, `ack_name`, `media_filename`, `reply_to_body`, `group_sender`, **`location`** |
| `activity_id` | uuid | |
| **apêndice** `reply_to_message_id`, `service_revision`, `demanda_id`, `demanda_revision`, `media_derived_text`, `media_derived_status` | | |

**Idempotência:** `unique (organization_id, external_id)` — o `23505` é capturado
e vira dedup (`lib/waha/ingest.ts:1004-1046`).

### 3.2 Onde fica o estado/contexto da conversa, e qual é a chave

Há **cinco** depósitos de estado, com **chaves diferentes** (FATO):

| Depósito | Chave | O que guarda | Evidência |
|---|---|---|---|
| `conversations` | `conversation_id` | status, atribuição, silêncio do bot, demanda corrente | DDL acima |
| `lead_state` | **`unique (organization_id, contact_id)`** | estágio do funil do agente (`new→…→won/lost`) + `qualification jsonb` + `next_action` | `baseline.sql` `create table if not exists lead_state`; máquina de estados em `lib/agent-engine/agent/lead-state.ts:22-42` |
| `lead_notes` | `(organization_id, contact_id)` | memória durável por contato; índice de headlines vai no prompt, corpo sob demanda | `lib/agent-engine/agent/lead-notes.ts:1-25` |
| `demandas` + `demanda_conversas` | `demanda_id` (FK `contact_id`, `lead_id`, `agent_case_id`) | **a solicitação**: `origem`, `estado` (`aberta\|em_atendimento\|aguardando_cliente\|resolvida\|encerrada`), `dono_kind` (`ia\|humano`), `proximo_passo`, `fechada_em`, `revision` | `baseline.sql` `create table if not exists demandas` |
| `crm_leads` | `lead_id` | o negócio no funil (vários por contato possíveis) | `lib/ai/runtime/tools.ts:148-190` trata `negocio_ambiguo` |

⚠️ **O ponto mais importante para o módulo novo:** no motor do agente, **"lead" é o
CONTATO** (`job.contact_id`), e nas ferramentas do catálogo `lead_id` é o **NEGÓCIO**
(`crm_leads.id`). Essa confusão já custou produção — está documentada e há tradução
automática em `lib/ai/runtime/tools.ts:102-127` e `:129-190`.

### 3.3 Fronteira de atendimento (`ServiceBoundary`) — FATO

É o mecanismo mais próximo de "estado por solicitação". Cada trabalho captura na
origem:

```ts
interface ServiceBoundary {
  organization_id; contact_id; conversation_id;
  service_revision: number;
  demanda_id: string | null;
  demanda_revision: number | null;
}
```
`lib/atendimento/fronteira.ts:1-9`

Qualquer efeito revalida contra o estado atual e lança `StaleServiceBoundaryError`
se a conversa virou terminal, a demanda fechou, ou a demanda/revisão trocou
(`lib/atendimento/fronteira.ts:52-72`). A revisão sobe quando **troca** de demanda
(`fn_service_inbound`, `baseline.sql:37783-37787`).

**Limite (FATO):** `conversations.current_demanda_id` é **uma** — a conversa tem
**uma demanda corrente por vez**. Não há índice único impedindo duas `demandas`
abertas do mesmo contato, mas o runtime só opera a corrente.

---

## 4. Entrada do WhatsApp

### 4.1 Endpoints de webhook (FATO)

| Rota | Provedor | Resolve tenant por |
|---|---|---|
| `app/api/v1/webhooks/waha/route.ts` (248 ln) | WAHA (global) | `body.session`; **404 se vier da borda pública** (`chegouPelaBorda`) |
| `app/api/v1/webhooks/waha/[token]/route.ts` (229 ln) | WAHA per-tenant (canônica em produção) | token do path |
| `app/api/v1/webhooks/channel/[token]/route.ts` (203 ln) | canal genérico | token do path |
| `app/api/v1/webhooks/meta/[token]/route.ts` (272 ln) | Meta Cloud API | token do path |
| `app/api/v1/channels/official/webhook/route.ts` | número oficial | |
| `app/api/v1/webhooks/in/[token]/route.ts` | captação pública de leads | token do path |
| `app/api/v1/webhooks/cobranca/[provedor]/route.ts` | Stripe/Asaas | |
| `app/api/v1/webhooks/nuvemshop/*` | Nuvemshop (+ 3 rotas LGPD) | |

### 4.2 Fluxo completo WAHA → resposta do agente (FATO)

```
1. POST /api/v1/webhooks/waha[/token]
   ├─ chegouPelaBorda(headers)? → 404                        (route.ts:41-48)
   ├─ Estágio 1 do contrato: lerRoteamentoWaha(rawBody)      (lib/waha/envelope.ts:180-192)
   │     JSON inválido → 400 invalid_json
   │     fora do contrato → 400 validation_failed (só NOMES de campo, nunca valores)
   ├─ lookup channel_sessions por waha_session_name          (memo 30s: sessao-do-webhook.ts)
   │     sessão não registrada → 200 { accepted:false }
   ├─ authenticateWahaWebhook: HMAC SHA512 + timingSafeEqual (lib/waha/webhook-auth.ts)
   │     inválido → audit `webhook.hmac_invalid` + 401
   ├─ Estágio 2: conferirContratoWaha                        (envelope.ts:195-209)
   ├─ INSERT webhook_events_log (raw_body, headers sem Authorization/Cookie,
   │     payload_parsed, valid_signature, status received|error)
   └─ processarEventoWaha(...)                               (lib/waha/desfecho-do-webhook.ts)
        └─ lib/waha/ingest.ts  (1763 linhas)
             handleInbound:
             ├─ parseChatId → grupo? ingerirMensagemDeGrupo e sai
             ├─ guarda: !body && !mediaUrl && !hasMedia → RETURN MUDO   (ingest.ts:907)
             ├─ chat não endereçável → avisarChatNaoReconhecido + sai
             ├─ número interno de aviso → registrarMensagemIgnorada + sai
             ├─ upsertContact  (RPC fn_upsert_wa_contact, atômica)
             ├─ upsertConversation (RPC fn_upsert_wa_conversation)
             ├─ INSERT messages  → 23505 = DEDUP, loga info e reacelera pipeline
             ├─ markConversation + audit `message.received`
             └─ aplicarEfeitosPosEntrada                      (lib/channels/pos-entrada.ts)
                   1. opt-out (ehPedidoDeOptOut → is_blocked)
                   2. garantirLeadDaConversa
                   3. emit_event `ai_agent.dispatch_requested`  (pos-entrada.ts:491)
2. job_queue ← inbound_turn  (com debounce por contato)
3. worker (workers/agent-worker/main.ts, 686 ln) claima e roda
   lib/agent-engine/agent/inbound-turn.ts (5442 ln)
4. tool send_message → runBeforeSend (10 gates) → sendWithLedger → sendMessageHandler
```

Falha transitória de banco **não** vira 200: devolve **503 + `Retry-After`** para
o WAHA reentregar (`route.ts:225-239`, `REENTREGA_EM_SEGUNDOS`).

### 4.3 Fila / jobs (FATO)

- Tabela `job_queue` (`baseline.sql:6347-6366`), kinds: `inbound_turn`,
  `followup_turn`, `watchdog`, `flywheel`, `case_reply_turn`, `operator_turn`,
  `transactional_delivery`, `approved_reply` (o CHECK é ampliado no apêndice,
  `baseline.sql:7658-7667`).
- Claim em duas etapas: `DISTINCT ON` por lane + `FOR UPDATE SKIP LOCKED`
  (`lib/agent-engine/queue/queue.ts:5-14`).
- `event_log` + 9 handlers em `workers/*.handler.ts`, drenados pelo cron
  `event-log-drain` (1×/min) e pelo loop do worker.

### 4.4 Deduplicação por id de mensagem (FATO)

Três camadas:

| Camada | Mecanismo | Evidência |
|---|---|---|
| Mensagem | `unique (organization_id, external_id)` + captura do `23505` | `lib/waha/ingest.ts:1004-1046` (inbound) e `:1436-1460` (outbound/eco) |
| Evento → job | `uniq_job_queue_source_event on job_queue (organization_id, source_event_id)` | `baseline.sql:6377` |
| Envio | `send_ledger unique (job_id, seq)`; o `send_ledger.id` **é** a idempotency key | `baseline.sql:6384-6406`; `lib/agent-engine/edge/crm/send-ledger.ts:37-80` |

**Entrega repetida (FATO):** além da reentrega do WAHA, o cron `webhook-replay`
reprocessa o arquivo de `webhook_events_log`
(`app/api/v1/cron/webhook-replay/route.ts`). O dedup faz a reentrega ser segura, e
na reentrega o pipeline é **reacelerado** sem re-despachar o agente
(`ingest.ts:1026-1046`).

### 4.5 Trava / serialização por conversa (FATO)

Três travas distintas, e vale conhecer todas:

1. **Lane por contato (durável):** índice único parcial
   `uniq_job_queue_one_running_per_contact on job_queue (contact_id) where status='running'`
   (`baseline.sql:6373-6374`). Um turno `running` por contato; paralelismo entre
   contatos. O claim em duas etapas evita chegar nele; o `23505` residual é
   capturado e o claim perde só a rodada.
2. **Debounce de rajada:** mensagem que chega com job `pending` do mesmo contato e
   janela aberta (`run_after > now()`) **viaja de carona** nele —
   `lib/agent-engine/edge/crm/debounce.ts:38-43`. Janela **ancorada**, não deslizante.
   Jobs em HOLD (`payload ? 'held_run_after'`) são excluídos — sem isso, um job
   morto engolia toda mensagem nova para sempre (medido em produção, 2026-09-14).
3. **Advisory lock por NÚMERO no envio:** `pg_advisory_xact_lock(hashtext(channel_session_id))`
   na cadeia `before_send` (`lib/agent-engine/guardrails/before-send.ts:32-42`),
   para dois workers não estourarem o cap diário em 1.

Serialização de **escrita de negócio** dentro do turno: fila em memória por
`(organization_id, lead_id)` — `lib/ai/runtime/escritas-do-negocio.ts:29-55`.
⚠️ **É in-process (um `Map`), não distribuída** (FATO: `const semDesfecho = new Map<…>`).

---

## 5. Mídia

### 5.1 Áudio (FATO)

| Etapa | Onde |
|---|---|
| Ingestão grava `media_url`/`media_mime`; emite `media.persist_requested` | `lib/waha/ingest.ts:1106-1124` |
| `media-persist-worker` baixa e põe no Storage (`whatsapp-media`, bucket privado) | `workers/media-persist-worker.ts` |
| `media-derive-worker` deriva texto | `workers/media-derive-worker.ts` |
| Escada de transcrição (4 degraus) | `lib/messaging/media/escada-de-transcricao.ts:16-32` |
| Provider | `lib/messaging/media/transcription.ts` — API OpenAI-compatível `/v1/audio/transcriptions` |
| Resultado | `messages.media_derived_text` + `media_derived_status='ready'` |

**Escada (FATO, `escada-de-transcricao.ts:16-32`):**
1. serviço da instalação (`TRANSCRIPTION_API_KEY` / `TRANSCRIPTION_BASE_URL` / `TRANSCRIPTION_MODEL`)
2. padrão OpenAI-compatível (credencial da organização, senão a da instalação; `whisper-1`)
3. modelo de conversa da organização, se declarar capacidade `audio` (ex.: Gemini)
4. nada — e isso é resposta legítima, **com motivo**

**O que acontece em falha (FATO):**
- sem transcriber → `media_derived_status='failed'` + motivo em
  `metadata.media_derived_motivo` (`media-derive-worker.ts:338-346`)
- transcrição vazia → também `failed` + motivo (`:379-395`)
- download/erro permanente → `failed` após 5 tentativas (`:467-481`)
- idioma declarável via `TranscriptionCreds.languages` — sem ele, o Whisper
  **alucina** em áudio curto (medido: 26/09/2026, 14 áudios em espanhol →
  "Thanks for watching!", frase em grego, "ya es claro" por "ya es caro"
  — `transcription.ts:36-47`)

**Fim a fim:** o turno espera o derivado; há um teto de **8 minutos** no drain
(mencionado em `escada-de-transcricao.ts:6-9`).

### 5.2 Localização — **AQUI ESTÁ O MAIOR BURACO PARA ENTREGAS**

**FATO 1.** Existe uma camada agnóstica completa e boa: `lib/messaging/localizacao.ts`
— `lerLocalizacao()` (valida faixa da Terra, recusa `(0,0)`), `linkDoMapa()`,
`corpoDaLocalizacao()` (emite `📍 nome — endereço — (aprox.) — link`),
`localizacaoDaMensagem()` (lê `messages.metadata.location` quando `type='location'`).
Há geocodificação reversa opcional (`lib/mapas/geocodificacao.ts`,
`lib/mapas/credencial.ts`) e cartão na tela (`components/inbox/media/LocationCard.tsx`).

**FATO 2.** O **único** canal que popula `metadata.location` é o BSP zernio:
`lib/channels/zernio/ingest.ts:611,614,628-629` grava
`type: 'location'`, `body: corpoDaLocalizacao(msg.location)`,
`metadata: { location: msg.location }`. Ele faz uma chamada extra à API do provedor
porque o webhook **não** traz coordenadas (`lib/channels/zernio/localizacao.ts:1-18`).

**FATO 3.** No WAHA, **nenhum código extrai coordenadas**. Varredura:

```bash
grep -rn "location" lib/waha/        # devolve UMA linha: ingest.ts:396
```

- `lib/waha/envelope.ts` — o schema **não declara** `location` nem `locationMessage`
  (passa intacto pelo `looseObject`, mas ninguém o lê).
- `lib/waha/ingest.ts:396` — `WA_TYPE_MAP` tem `location: "location"`, usado só
  quando `payload.type` vem explícito.
- `lib/waha/ingest.ts:415-423` — `NOWEB_MESSAGE_KEY_TYPE` **não tem**
  `locationMessage` nem `liveLocationMessage`.
- `lib/waha/ingest.ts:450-465` — `bodyOf()` lê **só** `p.body` e
  `_data.message.contactMessage`.
- `lib/waha/ingest.ts:1-1763` — **nenhum** `metadata.location` é escrito.

**INFERÊNCIA (ONDE a localização se perde), dois desfechos possíveis:**

| Se o payload NOWEB… | O que acontece | Linha |
|---|---|---|
| vem com `body` não vazio (ex.: `"📍 …"` ou lat/long em texto) e sem `type` | entra como `type='text'`; `metadata.location` nunca existe; `LocationCard` nunca renderiza; o agente vê só o texto cru | `ingest.ts:407` (fallback `"text"`) |
| vem com `body` vazio, `hasMedia=false` e sem `mediaUrl` | **a mensagem é DESCARTADA EM SILÊNCIO** — `return` mudo, sem log, sem linha em `messages` | **`ingest.ts:907`** |

O segundo é o pior caso e é exatamente o formato que uma nota de pino costuma ter.
**NÃO MEDIDO:** não rodei o WAHA nem inspecionei `webhook_events_log` real, então
qual dos dois ocorre depende do payload concreto da imagem NOWEB em uso
(`latest-2026.7.2` / `noweb-arm-2026.7.2`). Para medir sem adivinhar:

```sql
select event_type, payload_parsed->'payload'->>'type' as tipo,
       payload_parsed->'payload'->>'body' as corpo,
       jsonb_pretty(payload_parsed->'payload'->'_data'->'message')
  from webhook_events_log
 where provider='waha'
   and payload_parsed::text ilike '%locationMessage%'
 order by created_at desc limit 5;
```

### 5.3 Imagem e documento (FATO)

- Tipos mapeados: `imageMessage→image`, `documentMessage`/`documentWithCaptionMessage→document`,
  `videoMessage`/`ptvMessage→video`, `stickerMessage→sticker`, `contactMessage→contact`
  (`ingest.ts:415-423`).
- Nome original do anexo: `media.filename` → `metadata.media_filename`
  (`envelope.ts:48-60`; `ingest.ts:995-997`).
- Derivação: imagem → `describeImage` (visão do modelo da org); PDF → `extractPdf`;
  vídeo → `deriveVideo` (ffmpeg: áudio + frames). Teto de 8000 chars
  (`lib/messaging/media/derive.ts:8,18-36`).
- Sticker e documento não-PDF: **sem derivado**, deliberadamente (`derive.ts:34`).
- Envio: mídia sobe ao Supabase Storage primeiro e o WAHA recebe **URL**, nunca
  base64 inline (`lib/waha/media-send.ts`; doutrina no `CLAUDE.md`).

---

## 6. Agente e ferramentas

### 6.1 Como o LLM é chamado (FATO)

**Seam único:** `lib/agent-engine/edge/llm/run-model-call.ts` — *toda* chamada de
modelo passa por ele (agente, classificadores, compaction). Nenhum call site
instancia provider (`run-model-call.ts:1-17`).

Por chamada: resolve config da org no DB → **checa o orçamento mensal antes de sair
byte** → `generateText`/`streamText` do AI SDK → grava uso e custo em `llm_calls`
(`run-model-call.ts:1131`, `:1320`).

**Providers** (`lib/agent-engine/edge/llm/providers.ts`): instância **por chamada**
com a chave BYOK da organização — sem pool global de chave, sem fallback silencioso.
Endpoints canônicos: Anthropic, OpenAI, Google, OpenRouter, DeepSeek, Requesty.
O `fetch` é o `allowlistedFetch` do egress (`providers.ts:17`).

**Credenciais do modelo** (`lib/agent-engine/edge/llm/credentials.ts:1-17`):
`ai_provider_credentials` cifrada AES-256-GCM (`api_key_encrypted`/`_iv`/`_tag`);
knobs em `organizations.settings->'llm'`; teto em `ai_budgets` (migration 0159).
Fallback para a chave da plataforma: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
`OPENROUTER_API_KEY` (nomes lidos em `lib/env.ts`). Plaintext só em memória, no
instante da chamada.

**Montagem do prompt** (`lib/agent-engine/agent/inbound-turn.ts:2385-2430`): quatro
trilhas paralelas montam
- **prefixo estável (cacheável)**: playbook + `agentConfig.systemPrompt` + memória da
  organização (`loadOrgMemory`) + **índice** de skills (name+description);
- **sufixo por-lead**: índice de `lead_notes`, contexto do lead (`getLeadContext`),
  bloco temporal, corpo de skill que casou;
- histórico com janela dupla (`historyMessageWindow` + `historyTokenWindow`),
  com compaction (`lib/agent-engine/agent/compaction.ts`).

Templating de placeholders `{{…}}`: `lib/ai/render-system-prompt.ts`.

### 6.2 Onde as ferramentas são definidas e registradas (FATO)

Há **três camadas** e a distinção importa:

| Camada | O quê | Onde |
|---|---|---|
| **Catálogo (metadados, client-safe)** | `name`, `category`, `rotulo`, `explicacao`, `oQueToca`, `risco`, `pacotes`, `apenasHumano?`, `modulo?`, `capacidade?` — **zero import de zod/supabase** | `lib/mcp/tools/catalogo/<dominio>.ts`, agregado em `catalogo/index.ts`, reexportado por `lib/mcp/tools/catalog.ts` |
| **Handler (servidor)** | `McpToolDefinition` com `inputSchema` (Zod raw shape), `requiresRole`, `requiresScope`, `handler(input, ctx)` | `lib/mcp/tools/<dominio>.ts`, agregado em `lib/mcp/tools/index.ts` → `allTools` |
| **Ponte para o modelo** | `pickToolsFromMcp()` embrulha cada definição num `Tool` do AI SDK | `lib/ai/runtime/tools.ts` → usado por `lib/agent-engine/edge/crm/mcp-tools.ts:146` |

**Formato do schema (FATO):** Zod *raw shape* (objeto de `ZodType`), convertido com
`shapeToZodObject()` (`tools.ts:193-204`). Shape **vazio** vira `z.record(string, unknown)`
de propósito — `z.object({})` descartaria todo argumento antes do handler ver
(caso de servidor MCP externo).

**Contexto que o handler recebe** (`lib/mcp/types.ts:13-50`) — `McpContext`:

| Campo | Origem | Nota |
|---|---|---|
| `organizationId` | runtime, fonte confiável | |
| `role`, `actor`, `apiTokenId`, `requestId` | runtime | |
| `supabase` | **service-role admin client** | tools **devem** filtrar `organization_id` |
| `contatoDoTurno` | **injetado pelo runtime, nunca pelos argumentos** | o contato desta conversa |
| `sourceJobId`, `meetingBooking`, `idempotencyKey` | runtime | o modelo não os escreve |

### 6.3 Como adicionar uma ferramenta nova (FATO — derivado dos arquivos)

1. Declarar no catálogo: `lib/mcp/tools/catalogo/<dominio>.ts` via `declararTools([...])`,
   com `rotulo`/`explicacao`/`oQueToca` **em português de gente** (gate mecânico:
   `tests/unit/catalogo-tools-leigo-friendly.test.ts`).
   Domínio novo = criar o arquivo + **uma** linha de import e **uma** no spread de
   `catalogo/index.ts` (desenhado assim para evitar conflito de merge).
2. Escrever o handler como `McpToolDefinition` em `lib/mcp/tools/<dominio>.ts`.
3. Registrar em `lib/mcp/tools/index.ts` (import + entrada em `allTools`).
4. Se a capacidade for de módulo opcional ou precisar de chave na organização,
   marcar `modulo:` / `capacidade:` — isso a esconde de todos quando desligada.
5. Se o agente **não** deve operá-la, `apenasHumano: true` **e** `requiresRole`
   acima do papel do agente (a marca sozinha não impede).
6. ⚠️ `name` é **contrato de wire** — nunca renomear depois de publicado.

### 6.4 Como é executada e registrada em log (FATO — `lib/ai/runtime/tools.ts:205-500`)

Ordem exata do wrapper:

```
1. higienizarUuidsDeAterro        → descarta o UUID "00000000-…" que o modelo inventa
2. leadIdDoContatoDoTurno         → traduz lead_id-que-é-contato → negócio aberto
3. ensureScope / ensureRole       → McpAuthError vira log.error (capacidade ligada e inalcançável)
4. escritaCabeNoTurno             → de quem é o registro que esta escrita alcança
5. negocioDaEscritaDoTurno        → recusa id de outro cliente (escrita e handoff)
6. podeChamarFerramenta           → escopo de funil (ai_agent_versions.pipeline_ids)
7. fila de escritas do negócio    → serializa por (org, lead) dentro do processo
8. guardServiceEffect()           → revalida a fronteira de atendimento antes do efeito
9. def.handler(args, {...ctx, contatoDoTurno})
10. auditMcpToolCall              → api_audit_log, fire-and-forget
```

**Auditoria (FATO — `lib/mcp/audit.ts`):** cada chamada grava
`action='mcp.tool_called'`, `resource_type='mcp_tool'`, `resource_id=<tool_name>`,
e em `metadata`: `actor_type`, `actor_id`, `tool_name`, `args` (redigidos),
`duration_ms`, `success`, `result_bytes`, `error`, `desfecho`/`motivo`.
`auditMcpToolCall` é chamado em **8 pontos** do wrapper — inclusive nas recusas,
para que recusa não conte como acerto.

### 6.5 Guardrails existentes (FATO)

**No wrapper de tool:** os 8 passos acima + `tool-breaker` (circuit breaker em 3
modos: `exact_failure`, `same_tool_failure`, `idempotent_no_progress` —
`lib/agent-engine/agent/tool-breaker.ts:1-20`).

**Na saída (`runBeforeSend`, 10 gates, ordem é constante de código e versionada —
`lib/agent-engine/guardrails/before-send.ts:10-28`):**
1. stop/opt-out (irrevogável) · 2. LGPD/base legal · 3. anti-ban (janela, throttle,
warm-up, caps) · 3.5 janela de atendimento · 4. spinning de copy · 5. promessa
determinística · 6. promessa semântica (modelo) · 6.5 promessa de caso ·
6.7 **vazamento de vocabulário interno** · 7. disclosure.
Cada gate avaliado vira linha em `before_send_traces`.

Três camadas são **escolha da organização** (`org_guardrail_layers`):
`promessa_semantica`, `jailbreak`, `afirmacao_clinica` — com três estados
(`null` = herda o `.env`) — `lib/agent-engine/guardrails/camadas-da-org.ts:1-35`.

**Rede (egress):** `allowlistedFetch` com allowlist derivada de config, **fail
closed**; o evento de segurança loga só o host
(`lib/agent-engine/edge/egress.ts:1-15`). Anti-SSRF em dois tempos para webhooks:
`assertSafeOutboundUrl` (textual) + `assertDestinoResolvidoSeguro` (resolve DNS e
julga o IP) — `lib/automation/outbound-url.ts:1-16`.

**Dados externos são entrada não-confiável:** toda resposta de banco externo vem
acompanhada de um aviso textual ao modelo de que aquilo é **dado, nunca ordem**
(`lib/mcp/tools/dados-externos.ts:40-44`).

**Duas tools do catálogo NUNCA entram num turno** (`BLOCKED_TOOL_IDS`):
`crm_send_whatsapp_message` e `crm_request_human_handoff` — enviar e escalar são
sempre do harness, atrás da cadeia `before_send`
(`lib/mcp/tools/ferramentas-do-harness.ts:35-47`; `lib/agent-engine/edge/crm/mcp-tools.ts:11-19`).

### 6.6 Exemplo mínimo de ferramenta existente (FATO — `lib/mcp/tools/privacidade.ts:18-45`, 15 linhas)

```ts
const inputShape = {
  contact_id: z.string().uuid().optional()
    .describe("Filtra por um contato. Sem ele, devolve os pedidos abertos da organização."),
  limite: z.number().int().min(1).max(50).optional().default(20),
};

export const crmListPrivacyRequests: McpToolDefinition<typeof inputShape> = {
  name: "crm_list_privacy_requests",
  description: "Lista pedidos de privacidade (LGPD) … NÃO executa nada: é leitura. …",
  inputSchema: inputShape,
  category: "read",
  requiresRole: "agent",
  requiresScope: "mcp:read",
  permiteOrgSuspensa: true,
  handler: async (input, ctx) => { /* ctx.supabase + ctx.organizationId + ctx.contatoDoTurno */ },
};
```

---

## 7. Transferência para humano

### 7.1 Como funciona (FATO)

Dois caminhos convergentes:

| Caminho | Entrada | Evidência |
|---|---|---|
| Tool nativa do engine | `request_human_handoff` (do harness) | `lib/agent-engine/agent/human-handoff.ts` |
| Tool do catálogo (integrador externo) | `crm_request_human_handoff` | `lib/mcp/tools/handoff.ts` |

Ambos passam por `triggerHandoff` (`lib/ai/handoff/orchestrator.ts`).

### 7.2 O que muda no estado da conversa (FATO — `lib/mcp/tools/handoff.ts:4-20`)

- `conversations.status = 'pending'`
- `conversations.bot_silenced_until = 'infinity'`
- `crm_lead_activities` INSERT `type='handoff_triggered'` (quando há lead)
- `event_log` INSERT `event_type='ai.handoff_triggered'`
- Realtime broadcast no canal `org:<org>:queue`, evento `handoff_pending`
- `api_audit_log` `action='ai.handoff_triggered'` (+ `mcp.tool_called`)
- cancelamento dos follow-ups pendentes do lead

**Retomada (FATO):** só humano/CRM libera. O agente **nunca** reassume — a tool
`crm_resume_ai_attendance` é `apenasHumano` e com `requiresRole` acima do papel do
agente (`lib/mcp/tools/catalogo/tipos.ts:30-43`).

### 7.3 Quem é notificado (FATO — `lib/mcp/tools/handoff.ts:12-20`)

Roteamento G5, um algoritmo só:
1. `target_user_id` se **elegível agora** (disponível ∧ horário ∧ folga) —
   `lib/routing/eligibles.ts`;
2. senão **rodízio real** `selectRoundRobin` (`lib/routing/decide.ts`);
3. sem ninguém elegível → **fila**, devolvendo a posição (`lib/routing/queue.ts`).

Mais: aviso ao número interno da equipe (`lib/escalacao/numero-interno-de-aviso.ts`,
`aviso-ao-suporte.ts`), push (`lib/notifications/push-dos-avisos.ts`) e devolução
automática à IA por prazo (`lib/escalacao/devolucao-automatica.ts`, cron
`handoff-devolucao` 1×/5min).

### 7.4 Tela / fila para a equipe (FATO)

- **Inbox** com aba **Fila** — `app/app/inbox/page.tsx`, contador em
  `lib/navigation/catalogo.ts:51,176` (`ContadorDaFila`).
- Cartão da passagem com briefing: `components/inbox/PassagemCard.tsx`,
  `lib/escalacao/{briefing-da-passagem,cartao-da-passagem}.ts`.
- **Casos humanos** (`agent_cases`): `awaiting_human|awaiting_lead|resolved|escalated|cancelled`,
  com `summary`, `blocker`, `context_snapshot` — tools
  `crm_list_human_cases`, `crm_get_human_case`, `crm_add_case_note`, `crm_close_human_case`.
- **Central de avisos** (`agent_inbox_items`): kinds `qr_rescan`, `job_dead`,
  `event_dead`, `budget_exceeded`, `handoff`, `promotion_review`, `judge_unaligned`,
  `other` (+ `message_send_stuck` acrescentado no apêndice).

### 7.5 Pausa quando um humano responde pelo celular (FATO)

`pausarIaPorAtendimentoManual` (`lib/escalacao/atendimento-manual.ts:207`),
disparada de `lib/waha/ingest.ts:1554`. Prazo **por empresa**:
`settings.routing.manual_reply_silence_minutes` (5 a 1440, padrão 60).
**Não há como desligar** — o mínimo é 5 min (`lib/schemas/routing.ts:59-65`).

---

## 8. Auditoria e logs

### 8.1 Tabelas (FATO)

| Tabela | O que grava |
|---|---|
| `api_audit_log` | toda mutação POST/PATCH/DELETE bem-sucedida, 1 linha. Colunas: `organization_id`, `actor_user_id`, `actor_api_token_id`, `acting_as_platform_admin`, `actor_ip inet`, `actor_user_agent`, `action`, `resource_type`, `resource_id`, `request_id`, `bypassed_rls`, `metadata jsonb`, `created_at` |
| `event_log` | eventos de domínio: `event_type` (CHECK `^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$`), `entity_kind`, `entity_id`, `payload`, `metadata`, `consumed_by text[]`, `attempts`, `status`, `next_attempt_at` |
| `webhook_events_log` | corpo **cru** de todo webhook, headers (sem `Authorization`/`Cookie`), `valid_signature`, `status`, `error_message` |
| `llm_calls` | uso e custo por chamada de modelo |
| `before_send_traces` | gate + veredito + código, por tentativa de envio |
| `ai_agent_runs` | execução de turno do agente |
| `ai_invocations` | invocações da camada `lib/ai` |
| `conversation_assignment_events` | troca de dono da conversa |
| `crm_lead_activities` | timeline polimórfica do negócio |
| `send_ledger` | uma linha por mensagem `seq` do turno; **só `body_hash` sha256, nunca o corpo** |

### 8.2 Eventos registrados (amostra relevante — FATO)

`message.received`, `message.group_received`, `webhook.hmac_invalid`,
`mcp.tool_called`, `ai.handoff_triggered`, `ai_agent.dispatch_requested`,
`media.persist_requested`, `retention.sweep_run`, `lgpd.data_request_received`,
`lgpd.export_generated`, `lgpd.redact_executed`, `lgpd.consent_changed`.
Vocabulário completo: `lib/audit/actions.ts`.

### 8.3 O que entra nos logs e mascaramento (FATO)

| Mecanismo | O que faz | Evidência |
|---|---|---|
| `redactArgs` | redige chaves `authorization, api_key, token, password, cpf`; trunca strings > 500 chars | `lib/mcp/audit.ts:39-60` |
| `redigirParaAuditoria` | hook **por tool**, para args que carregam PII por desenho (ex.: valores de filtro de banco externo) | `lib/mcp/types.ts:68-78`; usado em `lib/mcp/tools/dados-externos.ts` |
| Headers do webhook | `Authorization*` e `Cookie` **não** entram no arquivo | `app/api/v1/webhooks/waha/route.ts:185-190` |
| Erro de contrato | grava só os **NOMES** dos campos, nunca os valores | `route.ts:205-206` |
| `send_ledger` / `job_queue` | `body_hash` e `last_error` normalizado — corpo de mensagem **nunca** | `baseline.sql:6361,6398` |
| Sentry | `beforeSend` sanitizado + `opcoesDePrivacidade` + `scrubMessage`; trace a 5% (0 no Sentry da comunidade), replay desligado | `lib/sentry/privacidade.ts`, `lib/sentry/scrub.ts`, `workers/agent-worker/main.ts:46-56` |
| Notas de lead | vão ao prompt (é o ponto), **nunca** a log estruturado nem a mensagem de erro | `lib/agent-engine/agent/lead-notes.ts:22-24` |
| Chave BYOK | nunca em prompt, tool result ou log | `lib/agent-engine/edge/llm/run-model-call.ts:10-12` |

### 8.4 Imutabilidade e retenção (FATO)

- `api_audit_log` é **append-only para os papéis do PostgREST**: `anon`,
  `authenticated` e `service_role` não têm GRANT de UPDATE/DELETE/TRUNCATE
  (migration 0258). O dono `postgres` pode tudo — a garantia é sobre os papéis que
  o PostgREST assume.
- Retenção default **5 anos**, configurável por `AUDIT_LOG_RETENTION_DAYS`,
  executada pelo cron `data-retention` chamando `fn_expurgar_auditoria_vencida`
  (`security definer`, **piso de 90 dias no corpo**, sem seletor de linha, registra
  a própria erosão em `retention.sweep_run`).
- **NÃO EXISTE** camada cold/S3 (o `CLAUDE.md` registra que nunca existiu).

**Falha de write de audit** gera alerta, não bloqueia a mutação principal
(`lib/audit/index.ts:1-4` — "fire-and-forget").

---

## 9. Credenciais por organização

### 9.1 Dois padrões de cifra coexistem (FATO)

| Padrão | Algoritmo | Chave | Onde | Colunas |
|---|---|---|---|---|
| **A — AES-256-GCM na aplicação** | `node:crypto` `aes-256-gcm` | `AI_CRED_AES_KEY` (32 bytes base64, lida em `lib/env.ts`) | `lib/crypto/aes_gcm.ts` | tripla `*_encrypted` + `*_iv` + `*_tag` (`bytea`) |
| **B — pgcrypto no banco** | `pgp_sym_encrypt(…, 'cipher-algo=aes256')` | GUC `app.nuvemshop_oauth_key` ou `private.app_secrets`, via `private.fn_oauth_key()` (nome do env: `NUVEMSHOP_OAUTH_ENCRYPTION_KEY`) | `public.fn_encrypt_oauth` / `fn_decrypt_oauth` (`baseline.sql:6079-6105`, redefinida em `:24815`) | coluna única `*_encrypted bytea` |

Em **B**, as funções são `security definer`, `revoke all … from public` e
`grant execute … to service_role` apenas. A versão em vigor (a última do arquivo)
tem três guardas: `null` → `null`; `octet_length < 66` → `null`; primeiro byte
`< 128` (não é pacote PGP) → `null` (`baseline.sql:24815-24845`).

### 9.2 Onde cada credencial mora (FATO)

| Credencial | Tabela | Padrão | Escopo |
|---|---|---|---|
| Chave do provedor de LLM (BYOK) | `ai_provider_credentials` | A | organização; view `ai_provider_credentials_safe` expõe só `last4` |
| Segredo HMAC do webhook do canal | `channel_sessions.webhook_secret_encrypted` | B | sessão de canal (⇒ organização) |
| Token do BSP zernio | `channel_sessions.zernio_token_encrypted` | B | sessão |
| Token do canal datafy | `channel_sessions.datafy_token_encrypted` | B | sessão |
| Token da Meta | `channel_sessions.meta_token_encrypted` | B | sessão |
| OAuth de e-commerce | `tenant_integrations.oauth_access_token_encrypted` / `_refresh_token_encrypted` / `webhook_secret_encrypted` | B | organização; `provider` com CHECK `nuvemshop\|vtex\|shopify` |
| Segredo de `webhook_sources` | `webhook_sources.secret_encrypted` | B | organização |
| Senha de banco externo | `external_db_connections.password_encrypted/_iv/_tag` | A | organização (`unique (organization_id, label)`) |
| Refresh token do Google Agenda | `calendar_connections.google_refresh_token_encrypted` | B | organização/usuário |
| Cliente OAuth próprio | `*.client_secret_encrypted` | B | |
| CPF do contato | `contacts.cpf_encrypted` + `cpf_hash` (CHECK de consistência do par) | A | |

### 9.3 Existe padrão para credencial externa por organização? **SIM (FATO)**

O exemplar canônico é `lib/channels/zernio/credentials.ts:1-50`:
- a busca **sempre** leva `organizationId` junto (lição da issue #236 — sem ele,
  duas organizações com o mesmo `account_id` do provedor caíam no `.env` compartilhado;
  há índice único parcial na migration 0165 e invariante
  `tests/unit/canal-consulta-por-organizacao.test.ts`);
- cifra pelas **mesmas** RPCs do repo (`decryptWebhookSecret` →
  `fn_decrypt_oauth`) — "escrever um terceiro caminho de cifra seria mais um lugar
  por onde a chave vaza";
- `source: "session" | "env"` no retorno, para o log de diagnóstico dizer de onde
  veio **sem** mostrar o valor;
- fallback para env é explícito e rastreável.

O segundo exemplar, para credencial que não é de canal, é
`lib/external-db/credenciais.ts:1-42` (padrão A, `cifrarSenha` + `bufToBytea`).

**Para TEM ENTREGA, o padrão a copiar é o do zernio** (chave de API de terceiro,
por organização, cifrada no banco, resolvida just-in-time, nunca logada).

---

## 10. Configuração por organização

### 10.1 Onde vive (FATO)

| Nível | Local | Exemplos |
|---|---|---|
| Instalação (`.env`) | `lib/env.ts` (Zod, lança no startup se faltar crítica) | `INTERNAL_CRON_SECRET`, `AI_CRED_AES_KEY`, `TRANSCRIPTION_*`, `DEEPSEEK_THINKING` |
| Instalação (banco) | `platform_branding`, `modulosLigados()` (`lib/instalacao/modulos.ts`), `carregarComportamentoDaInstalacao()` | módulos opcionais, exigência de assinatura de webhook |
| **Organização** | `organizations.settings jsonb` | `settings.llm.*`, `settings.routing.manual_reply_silence_minutes`, `settings.security.mfa_required`, `settings.branding` |
| **Organização (tabelas)** | `ai_budgets`, `org_guardrail_layers`, `ai_purpose_bindings`, `organization_extensions`, `capacidadesDaOrganizacao()` (`lib/organizacao/capacidades.ts`), `channel_knobs` | teto de gasto, camadas de guardrail, ponto→modelo, extensões, capacidades |
| **Agente** | `ai_agents` + `ai_agent_versions` (publicada) | `system_prompt`, `tool_ids`, `pipeline_ids`, `operation_mode`, `max_steps`, janelas de histórico, `inbound_debounce_ms`, `split_messages`, `operator_*` |
| **Vínculo** | `user_organizations.interface_settings` | preset de menu (`completa\|simplificada`) + destinos |

### 10.2 Feature flags (FATO)

Não há um serviço de flags. O equivalente são **três registros declarativos**, e
uma capacidade desligada em qualquer um deles **não é oferecida a ninguém** — nem
ao agente, nem ao MCP externo, nem à tela:

1. `modulo?: ModuloOpcional` → `deModuloDesligado()` (nível instalação)
2. `capacidade?: CapacidadeDaOrganizacao` → `deCapacidadeDesligada()` (nível organização)
3. `ai_agent_versions.tool_ids` + `pipeline_ids` (nível agente)

`lib/mcp/tools/catalogo/tipos.ts:44-61`; aplicação em `lib/ai/runtime/tools.ts:26`.

### 10.3 Modo observação / shadow — **EXISTE** (FATO)

`ai_agents.operation_mode ∈ {'automatic','assisted'}`
(`lib/agent-engine/agent/agent-config.ts:22,118`).

No modo `assisted` (`lib/agent-engine/agent/inbound-turn.ts:2126-2172`):
1. as detecções **determinísticas** rodam antes (STOP/opt-out e pedido de humano —
   não gastam token e não podem esperar aprovação, por LGPD);
2. em vez de enviar, chama `generateReplyDraft` → grava em **`ai_reply_drafts`**
   (`status: generating → pending → approved → sending → sent | dismissed | stale | failed`);
3. o humano vê, edita, aprova ou rejeita na tela
   (`app/api/v1/conversations/[id]/draft-reply/route.ts`;
   `lib/agent-engine/agent/sugestao-de-resposta.ts`);
4. aprovado → job `approved_reply` → `createApprovedReplyHandler` →
   **mesma** cadeia `runBeforeSend` + `send_ledger`
   (`lib/agent-engine/agent/approved-reply.ts`);
5. o `followup_turn` do assistido **também** vira rascunho (issue #1648, item 3).

Defesa em profundidade no drain: `lib/agent-engine/edge/crm/drain.ts:406-412`.

⚠️ **A granularidade é por AGENTE, não por organização** (FATO: a coluna está em
`ai_agents`). Uma organização com três agentes publicados precisa marcar os três.

Há ainda `preview.kind ∈ {'sandbox','assisted'}` (`lib/agent-engine/agent/preview.ts:32`)
— prévia sem envio, entrega deste fork (`ESTADO-DO-FORK.md`, commit `2122106b`).

---

## 11. Envio de mensagens

### 11.1 Como o agente responde (FATO)

**Um único caminho.** A tool `send_message` do engine chama
`lib/agent-engine/edge/crm/send-message.ts`, que chama o `sendMessageHandler` do
próprio app (`app/api/v1/messages/_handler.ts`). Nenhum output de modelo vira
mensagem sem passar por aqui (`send-message.ts:10-27`).

O handler insere a linha outbound, envia pelo WAHA, atualiza a conversa, audita,
emite evento, e dá de graça o guard `is_blocked` (ApiError 403).

Formatos suportados: texto, **template** (nome+idioma+valores, com o texto
renderizado no hash de idempotência) e **imagem** da pasta da conversa no Storage
(`send-message.ts:57-66`).

### 11.2 Limites (FATO)

| Limite | Onde |
|---|---|
| Throttle 1 msg / 1,2 s + jitter ≤ 800 ms; campanha 1 msg / 5 s | cadeia `before_send`, gate anti-ban |
| Warm-up 7–14 dias; `channel_sessions.daily_message_limit` (default 300) | `baseline.sql` DDL de `channel_sessions`; `channel_session_warmup` |
| Janela de disparo 7h–22h (domingo liberado por default desde 2026-08-20); janela de **resposta** por canal (`channel_knobs.resposta_*`) | `lib/channels/janela.ts` |
| Advisory lock por `channel_session_id` serializa o read-then-act do pacing | `before-send.ts:32-39` |
| Rate limit de dispatch por organização (janela fixa, 60/min default) | `lib/ai/dispatcher/rate-limit.ts` |
| Teto de bytes do resultado de tool | `lib/mcp/resultado-bytes.ts` |
| Teto de saída do modelo: 4096 (override por organização em `settings.llm.params.maxOutputTokens`) | `run-model-call.ts:212-217` |

### 11.3 Retentativas e idempotência (FATO — `send-ledger.ts:1-100`)

```
1. INSERT em send_ledger (unique (job_id, seq)); o send_ledger.id É a idempotency key,
   e viaja em messages.metadata.idempotency_key. Também é gravado como messages.id.
2. chamada ao handler:  'sent' → accepted ; 'queued'/'failed' → registrados
3. retry pós-crash:
     'accepted' → pula (já saiu)
     'requested' → PROCURA em messages uma linha com essa key (o crash pode ter sido
                   DEPOIS do envio) → achou, reconcilia o ledger sem reenviar
     'failed'    → rotaciona o id (tentativa lógica nova)
     'vetoed'    → bloqueado permanentemente (is_blocked)
```

**Nunca reenvia por conta própria no caminho de recuperação:** o cron
`recover-stuck-messages` (1×/5min) marca `status='sending'` há > 5 min como
`failed` **e abre aviso na Central** (`agent_inbox_items` kind
`message_send_stuck`); **não toca em `queued`** (esse estado tem dono) e **não
reenvia** — envio em dobro é pior que não-envio
(`app/api/v1/cron/recover-stuck-messages/route.ts`; doutrina no `CLAUDE.md`).

### 11.4 Idempotência de API (FATO)

Rotas de criação aceitam `Idempotency-Key: <uuid>`, TTL 24h, recibo em
`public.idempotency_keys` (`unique (organization_id, key, endpoint)`).
A reserva é gravada **antes** do efeito com `status_code`/`response_body` nulos
(migration 0321); o segundo INSERT leva `23505` e devolve
`409 idempotency_in_progress`. Reserva vale 60 s; recibo terminal, 24 h.
`lib/api/idempotency.ts:1-75`.

Quais rotas leem o header:

```bash
grep -rln 'Idempotency-Key' app/api/v1 --include='route.ts'
```

---

## 12. Integrações externas existentes

### 12.1 Inventário dos clientes HTTP (FATO)

43 arquivos em `lib/` fazem `fetch` fora de teste. Os que importam:

| Cliente | Arquivo | Timeout | Retry | Erro |
|---|---|---|---|---|
| **WAHA REST** | `lib/waha/client.ts` (922 ln) | `AbortSignal.timeout(teto)`, default 15 s, teto por operação (`:293-297`) | não | `waha_timeout: …` explícito; `classificarFalhaDeAlcance` / `explicarFalhaDeAlcance` (`lib/net/alcance.ts`) |
| **Meta Cloud** | `lib/channels/adapters/meta-cloud.ts` | sim | — | erro estruturado |
| **Zernio (BSP)** | `lib/channels/adapters/zernio.ts` + `lib/channels/zernio/*` | sim | `TENTATIVAS=2`, `ESPERA_ENTRE_TENTATIVAS_MS=800` na busca do pino (`zernio/localizacao.ts:42-45`) | **nunca derruba a ingestão** (`:13-18`) |
| **Datafy** | `lib/channels/adapters/datafy.ts` | `AbortSignal.timeout(15_000)` (`:76`) | não | mapeia 401/403 → `FAILED`; detalhe truncado em 200 chars |
| **Webhook de automação (saída)** | `lib/automation/actions/call-webhook.ts` | sim | **3 tentativas, `[1000, 5000]` ms** (`:32,451-465`) | HMAC por tentativa, `X-Webhook-Attempt`, `X-Webhook-Timestamp` recalculado; anti-SSRF em dois tempos |
| **LLM (todos os provedores)** | `lib/agent-engine/edge/llm/providers.ts` | do SDK | queda para provedor de reserva (`decidirQuedaDoProvedor`) | `allowlistedFetch` fail-closed |
| **Google Agenda** | `lib/agenda/google/{token,calendarios,eventos-remotos}.ts` | sim | refresh de token | |
| **Google Ads / Meta Ads** | `lib/plataformas-de-anuncio/{google,meta}/*` | sim | | |
| **Nuvemshop** | `lib/nuvemshop/` | | | OAuth em `tenant_integrations` |
| **Brasil API** | `lib/brasil-api/client.ts` | sim | | |
| **Cobrança (Stripe/Asaas)** | `lib/cobranca/provedores/` | sim | | |
| **MCP externo** | `lib/mcp/servidor-externo/carregar.ts` | sim | | descoberta fora do montador síncrono |
| **Banco externo (não-HTTP)** | `lib/external-db/` | `LIMITE_LINHAS`, `LIMITE_RESPOSTA_BYTES`, `LIMITE_FILTROS` | | `LeituraInvalidaError` |

### 12.2 Melhor exemplo de padrão a seguir — **o canal zernio** (recomendação)

`lib/channels/zernio/` é o conjunto mais completo e o mais próximo do que TEM
ENTREGA exige. Reúne, nos mesmos arquivos:

1. **credencial por organização, cifrada** — `credentials.ts` (§9.3), com
   `organizationId` obrigatório no lookup e `source: 'session'|'env'` no retorno;
2. **adapter burro** — `adapters/zernio.ts:1-7`: "traduz formato e nada mais.
   Se aparecer aqui um `if` sobre janela de 24h, cap diário ou horário, o desenho
   vazou — essas regras vivem na cadeia `before_send`";
3. **enriquecimento best-effort que nunca derruba a ingestão** —
   `zernio/localizacao.ts:13-18`, com tentativas, espera e teto de tempo;
4. **anti-SSRF** antes de cada chamada — `assertSafeOutboundUrl` +
   `assertDestinoResolvidoSeguro` (`adapters/zernio.ts:42-43`);
5. **webhook próprio** com contrato Zod em dois estágios (`zernio/webhook.ts`) e
   arquivo cru em `webhook_events_log`;
6. **reintento** desacoplado via handler de `event_log` (`zernio/pino-reintento.handler.ts`);
7. **medições registradas no cabeçalho** (payloads reais, datas, números) em vez de
   suposições lidas da documentação.

O segundo exemplar, para o caso "ferramenta do agente lê sistema de terceiro",
é `lib/mcp/tools/dados-externos.ts` — pelo aviso de entrada não-confiável, pelo
teto de bytes e pelo `redigirParaAuditoria`.

---

## 13. Testes

### 13.1 Framework e localização (FATO)

| Suíte | Framework | Onde | Config |
|---|---|---|---|
| Unit | Vitest 4 | **repositório inteiro** — `tests/unit/` + co-localizados em `lib/`, `app/`, `components/`, `hooks/` | `vitest.config.ts` (exclui `tests/invariants/**`) |
| Invariantes | Vitest + Postgres real efêmero | `tests/invariants/` (448 arquivos) | `vitest.db.config.ts`, orquestrado por `scripts/test-db.sh` |
| E2E | Playwright 1.63 | `tests/e2e/` (180 specs) | `playwright.config.ts` |
| Jornadas | Playwright | `tests/journeys/` | `tests/journeys/playwright.config.ts` |
| Shell | bash | `tests/shell/` (43 testes do kit) | `pnpm test:shell` |
| Cercas | Vitest project "cercas" | | `vitest.cercas.ts` |

### 13.2 O que cobre o fluxo WhatsApp → agente → ferramenta (FATO)

| Trecho do fluxo | Testes |
|---|---|
| Contrato do webhook | `tests/unit/contrato-do-webhook-waha.test.ts`; `lib/waha/webhook-auth.test.ts` |
| Ingestão | `lib/waha/ingest-{celular,citacao,grupo,preview,redos,chat-desconhecido,falha-do-banco}.test.ts` (7 arquivos, ~1.600 linhas) |
| Dedup / idempotência | `lib/waha/message-id.test.ts`; `tests/invariants/idempotencia-reserva-antes-do-efeito.test.ts` |
| Pós-entrada (ordem dos 3 efeitos) | `tests/unit/pos-entrada-*.test.ts` |
| Opt-out | `tests/unit/opt-out-deteccao.test.ts` (corpus pt + es, 2 níveis) |
| Fila / debounce | `lib/agent-engine/edge/crm/debounce{,.medicao}.test.ts`; `drain{,-loop}.test.ts` |
| Escopo de tool | `lib/mcp/tools/{leads,messages,comercio,honorarios,propostas,dados-externos}.test.ts`; `tests/e2e/escopo-de-funil-do-agente.spec.ts` |
| Cadeia de envio | `tests/unit/before-send-chain-shape.test.ts` (trava ordem, tamanho, versão, unicidade) |
| Modo assistido | `tests/e2e/autonomia-assistida.spec.ts` |
| Agente usa ferramentas | `tests/e2e/{agente-organiza-operacao,agente-marca-consulta,qa-agente-usa-as-maos,capacidades-do-agente}.spec.ts` |
| Isolamento RLS entre 2 organizações | `pnpm test:db` (obrigatório no CI pelo job `invariants`) |
| Audit append-only | `tests/invariants/audit-log-sob-o-default-acl-do-supabase.test.ts`; `retencao-poda-e-expurgo.test.ts` |
| Cron só audita com efeito | `tests/unit/cron-audita-so-quando-ha-efeito.test.ts` (varre o AST de **toda** rota de cron) |

### 13.3 Mocks de provedor (FATO)

| Provedor | Como é dublado |
|---|---|
| LLM | `MockLanguageModelV3` de `ai/test`, registrado no `ProviderRegistry` (`lib/agent-engine/edge/llm/providers.ts:11`); usado em `tests/unit/fiacao-da-assinatura-no-caminho-do-agente.test.ts` |
| SaaS externo / Jev | **dublês HTTP de verdade, em processo separado** — `scripts/duble-saas-e2e.mjs`, `scripts/duble-jev-e2e.mjs`. Motivo escrito: quem fala com o terceiro é o servidor Next, não o Playwright; um intercept de `fetch` no teste deixaria o produto batendo na internet |
| WAHA | fixtures em `lib/waha/__fixtures__/` + `tests/fixtures/webhooks/` |
| Stripe / Meta | `tests/fixtures/{stripe,meta}/` |
| Banco | Postgres efêmero real (`scripts/test-db.sh`), **nunca** mock de SQL para invariante |

⚠️ `tests/e2e/qa-agente-usa-as-maos.spec.ts` usa **LLM real** e **consome crédito**;
não é gate de CI, é instrumento de observação sob demanda (`:19-20`).

### 13.4 Vermelho local conhecido (FATO)

`lib/ai/dispatcher/rate-limit.test.ts` falha em 5 casos (15 s de timeout cada)
quando `.env.local` tem `UPSTASH_REDIS_REST_URL`/`TOKEN` apontando para um Redis
fora do ar. No CI não há `UPSTASH`, então lá o caminho é o contador em memória e
passa. (`CLAUDE.md`, seção Testes.)

---

## 14. Jobs e agendamentos

### 14.1 Os três mecanismos (FATO)

| Mecanismo | O que é | Onde |
|---|---|---|
| **Cron HTTP** | 40 rotas em `app/api/v1/cron/`; o contêiner `scheduler` roda `crond` interno batendo `curl` na rede interna, resolução de 1 min | `docker/scheduler/entrypoint.sh:50-130`; `docker-compose.prod.yml:237` |
| **Fila durável** | `job_queue`, claim `FOR UPDATE SKIP LOCKED` com lane por `contact_id` | `lib/agent-engine/queue/queue.ts` |
| **Event sourcing leve** | `event_log` + 9 handlers em `workers/*.handler.ts`, drenados pelo cron `event-log-drain` (1×/min) e pelo loop do worker | `lib/event-log/drain-loop.ts` |

### 14.2 Crons relevantes (FATO — `docker/scheduler/entrypoint.sh`)

| Frequência | Rotas |
|---|---|
| 1×/min | `prospecting`, `agent-dispatcher`, `followup-flow-worker`, `event-log-drain`, `routing-worker`, `proposta-travada`, `webhook-replay`, `campaign-worker`, `channel-pause-scheduler` |
| 1×/5min | `recover-stuck-messages`, `storage-redaction`, `snooze-watcher`, `handoff-devolucao`, `webhook-log-retention`, `channel-health`, `agenda-google-push`, `agenda-reminder` |
| 1×/10–30min | `contact-avatars`, `agenda-google-refresh`, `agenda-google-sync`, `agenda-expira-pendentes`, `risk-watcher`, `contact-phones` |
| horário | `case-stale-watcher`, `contact-proposals-watcher`, `followup-sem-agente`, `contact-birthdays`, `lead-date-field-due`, `lead-time-triggers`, `cobranca` |
| diário | `canal-mudo-watcher`, `lgpd-sla-watcher`, `kb-conversations-batch`, `sync-model-catalog`, `data-retention`, `proposal-expiry`, `media-retention`, `recurring-entries` |
| semanal | `proposal-acceptance-rate` |

**Autenticação dos crons (FATO):** `autorizaCron(req)` —
`Authorization: Bearer <secret>` ou `x-cron-secret`, comparação em tempo constante
contra `INTERNAL_CRON_SECRET` / `INTERNAL_SECRET`. **Fail-closed**: sem token ou
sem secret configurado, recusa (`lib/auth/cron-auth.ts:17-45`).

### 14.3 Worker 24/7 (FATO — `workers/agent-worker/main.ts:9-23`)

Ritual de boot: env (Zod) → **check do schema do harness** (recusa subir sem a
migration 0050 aplicada) → solta órfãos → `healthz` → loops (worker, drain, cron,
holds, saúde do número).

Graceful shutdown: SIGTERM/SIGINT → para de claimar, drena jobs em curso até
`SHUTDOWN_GRACE_MS`, fecha `healthz` e pool, sai 0. Morte súbita é o caso do
**reaper** — o lease expira e o job volta.

### 14.4 Como as falhas são tratadas (FATO)

| Nível | Tratamento |
|---|---|
| **Job** | `disporJobAposFalha` (`workers/agent-worker/dispor-job-apos-falha.ts`): `StaleServiceBoundaryError` em `case_reply_turn` → avisa o caso obsoleto; em `followup_turn` → descarta o follow-up obsoleto; `terminal` → `cancelJob`; senão `failJob` (incrementa `attempts`, `max_attempts=5`, depois `dead`) |
| **Job morto** | abre `agent_inbox_items` kind `job_dead` |
| **Evento morto** | `event_log.status='dead'` + `agent_inbox_items` kind `event_dead` |
| **Webhook** | 503 + `Retry-After` em falha transitória; `webhook-replay` reprocessa o arquivo |
| **Tool** | `tool-breaker` (3 modos) + recusa devolvida ao modelo **em texto**, nunca exceção — "uma exceção viraria erro de execução e o turno morreria; para o cliente, o assistente teria emudecido" (`lib/ai/runtime/tools.ts:402-407`) |
| **Escrita sem desfecho** | `EscritaDoNegocioSemDesfechoError` → bloqueia novas escritas daquele negócio no processo e devolve ao modelo `resultado_incerto: true` com instrução explícita de **não** confirmar sucesso nem repetir (`tools.ts:489-498`) |
| **Mensagem presa** | cron `recover-stuck-messages` → `failed` + aviso na Central, **sem reenviar** |
| **Orçamento** | `budget_exceeded` em `agent_inbox_items`; `lib/agent-engine/queue/espera-de-saldo.ts` |

---

# CONCLUSÃO — requisitos para o módulo TEM ENTREGA V2

| # | Requisito | Veredito | Evidência |
|---|---|---|---|
| **a** | **Estado por solicitação** (várias entregas na mesma conversa) | **PARCIAL** | Existe a primitiva certa: `demandas` (`contact_id`, `lead_id`, `estado`, `dono_kind`, `proximo_passo`, `revision`) + `demanda_conversas` + `ServiceBoundary` com `demanda_id`/`demanda_revision` (`lib/atendimento/fronteira.ts:1-9`). **Mas:** `conversations.current_demanda_id` é **uma só** e `service_revision` incrementa ao **trocar** de demanda (`baseline.sql:37783-37787`) — o runtime opera **uma demanda corrente por vez**. Pior: o estado que o agente de fato usa (`lead_state`, `lead_notes`) é chaveado por **`unique (organization_id, contact_id)`** — um registro por pessoa, não por entrega. Duas entregas simultâneas no mesmo chat compartilhariam o mesmo `lead_state`. |
| **b** | **Vínculo empresa-cliente ↔ contato autorizado ↔ credencial externa** | **PARCIAL** | Existem as três peças, mas **nunca ligadas entre si**. Empresa-cliente: `companies` + `company_people` (`companies_{select,insert,update,delete}`, `company_people_*`). Contato: `contacts` + `crm_lead_links` (polimórfico). Credencial externa por organização: padrão completo em `lib/channels/zernio/credentials.ts` e `lib/external-db/credenciais.ts`. **Não existe** tabela que amarre "este contato do WhatsApp está autorizado a operar a conta X deste cliente-empresa na API Y" — `grep` por `company_people` nas tools do MCP devolve zero. O escopo de contato do turno (`ctx.contatoDoTurno`) autoriza por **conversa**, não por vínculo comercial. |
| **c** | **Confirmação explícita amarrada a um resumo e valor** | **PARCIAL** | O padrão existe para **agendamento** (`requires_confirmation` → compromisso nasce `pending`, e a tool avisa o modelo que "marcar não é confirmar" — `lib/mcp/tools/agendamento-aguarda-confirmacao.test.ts:1-13`) e para **propostas** (`crm_preparar_proposta` → `crm_draft_proposal` → revisão humana; `crm_proposals` com itens e valor). Há também `money_cents` + `currency` como convenção de dinheiro (`orders.total_cents`, `crm_proposals`). **Não existe** primitiva genérica "mostre este resumo + este valor e só execute após o cliente dizer sim" — cada domínio reimplementa. Também **NÃO ENCONTRADO**: qualquer gate que impeça o modelo de chamar uma tool de efeito sem ter mostrado o valor antes. |
| **d** | **Trava contra execução dupla de ação com efeito externo** | **PARCIAL — e é o risco mais alto** | O que existe é forte **para mensagens**: `send_ledger` (`unique (job_id, seq)`, reconciliação pós-crash, rotação em `failed` — `send-ledger.ts:37-100`) e **para rotas HTTP**: `idempotency_keys` com reserva antes do efeito (`lib/api/idempotency.ts`). E há serialização por contato (`uniq_job_queue_one_running_per_contact`) e `guardServiceEffect()` antes de todo handler de escrita. **Mas para uma tool que chama uma API externa não existe ledger nenhum.** A única proteção no caminho da tool é `criarFilaDeEscritasDoNegocio`, que é **um `Map` em memória do processo** (`lib/ai/runtime/escritas-do-negocio.ts:15,29-55`) — não sobrevive a restart do worker, não vale entre réplicas, e só cobre args que trazem `lead_id`. Um "criar entrega" chamado duas vezes criaria duas entregas. |
| **e** | **Modo observação por organização** | **PARCIAL** | `operation_mode ∈ {automatic, assisted}` é real e completo: rascunho em `ai_reply_drafts`, detecções determinísticas ainda rodam antes, aprovação humana, e o envio aprovado passa pela **mesma** cadeia `before_send` (`inbound-turn.ts:2126-2172`; `approved-reply.ts`). Há defesa em profundidade no drain (`drain.ts:406-412`) e e2e (`autonomia-assistida.spec.ts`). **A granularidade é por AGENTE** (coluna em `ai_agents`), **não por organização** — com três agentes publicados, é preciso marcar os três, e nada impede um quarto nascer `automatic`. |
| **f** | **Localização do WhatsApp chegando ao agente** | **NÃO EXISTE (no WAHA)** | A camada agnóstica está pronta e é boa (`lib/messaging/localizacao.ts`, `LocationCard.tsx`, geocodificação reversa opcional). O **único** canal que a alimenta é o zernio (`lib/channels/zernio/ingest.ts:611,614,628-629`). No WAHA: `grep -rn "location" lib/waha/` devolve **uma** linha (`ingest.ts:396`, o mapa de tipos); `NOWEB_MESSAGE_KEY_TYPE` (`:415-423`) **não tem** `locationMessage`; `bodyOf()` (`:450-465`) lê só `p.body` e `contactMessage`; **nenhuma** linha grava `metadata.location`. **INFERÊNCIA:** ou o pino entra como `type='text'` sem coordenadas, ou — se `body` vier vazio e sem mídia — é **descartado em silêncio** na guarda de `ingest.ts:907`. Qual dos dois é **NÃO MEDIDO** (requer payload real; a consulta a `webhook_events_log` está em §5.2). |
| **g** | **Áudio ponta a ponta** | **EXISTE** | Ingestão → `media.persist_requested` → Storage privado → `media-derive-worker` → escada de 4 degraus (`escada-de-transcricao.ts:16-32`) → `messages.media_derived_text` + `media_derived_status='ready'` → entra no contexto do turno. Falha é **terminal e com causa** (`failed` + `metadata.media_derived_motivo`), nos três modos: sem transcriber (`:338-346`), transcrição vazia (`:379-395`), erro permanente (`:467-481`). Idioma declarável para não alucinar (`transcription.ts:36-47`). |
| **h** | **Ferramenta que nunca expõe credencial ao LLM** | **EXISTE** | Três garantias independentes. (1) O `inputSchema` é o contrato: a credencial **não é parâmetro** — ela é resolvida dentro do handler pelo `ctx.organizationId` (padrão `lib/channels/zernio/credentials.ts`, `lib/external-db/credenciais.ts`). (2) A chave BYOK do próprio modelo "nunca entra em prompt, tool result ou log — só cruza a fronteira na instância do provider" (`run-model-call.ts:10-12`); instância **por chamada**, sem pool global (`providers.ts:1-4`). (3) Na auditoria, `redactArgs` redige `authorization/api_key/token/password/cpf` e `redigirParaAuditoria` é o hook por tool (`lib/mcp/audit.ts:39-60`; `lib/mcp/types.ts:68-78`). Reforço: o guardrail `vazamento-interno` barra até o **nome** da tool vazando ao cliente. |
| **i** | **Trilha de auditoria de cada chamada a API externa** | **PARCIAL** | Toda **tool** é auditada: `api_audit_log` com `action='mcp.tool_called'`, `tool_name`, `args` redigidos, `duration_ms`, `success`, `result_bytes`, `error`, `desfecho`/`motivo` — e em **8 pontos** do wrapper, incluindo as recusas (`lib/ai/runtime/tools.ts`; `lib/mcp/audit.ts:64-95`). Todo **webhook de entrada** é arquivado cru em `webhook_events_log`. Toda **chamada de LLM** vai para `llm_calls`. **Mas a chamada HTTP de saída em si não tem tabela:** o que fica gravado é "a tool `X` rodou, com estes args, e levou N ms" — não o endpoint chamado, o status HTTP, o corpo da resposta nem o `request-id` do terceiro. O único lugar onde a saída HTTP é rastreada ponta a ponta é `automation_rule_runs` para o webhook de automação (`call-webhook.ts:143-157`, `tentativasRegistradas`). |

---

# RESUMO EXECUTIVO (1 página)

## O que reaproveitar — e é muita coisa

Este repositório já resolveu, com cuidado incomum, quase tudo que um agente de
entregas precisa por baixo:

1. **A ponte de ferramentas** (`lib/ai/runtime/tools.ts` + `lib/mcp/tools/`). Dez
   passos de guarda por chamada: higiene de UUID inventado, tradução contato↔negócio,
   escopo de contato da conversa, escopo de funil, fila de escritas, revalidação da
   fronteira, auditoria em 8 pontos, recusa em **texto** (nunca exceção), circuit
   breaker. Uma tool nova herda tudo isso de graça. **É aqui que TEM ENTREGA entra.**
2. **Credencial externa por organização** (`lib/channels/zernio/credentials.ts`):
   cifrada no banco, `organizationId` obrigatório no lookup, resolvida just-in-time,
   `source` no log e **nunca** o valor. É o molde pronto.
3. **A cadeia de envio** (`runBeforeSend` → `send_ledger` → `sendMessageHandler`):
   10 gates versionados, advisory lock por número, idempotência com reconciliação
   pós-crash. Nenhuma mensagem do módulo novo precisa reinventar nada.
4. **Áudio ponta a ponta** com escada de 4 degraus e falha **sempre com motivo**.
5. **Modo assistido** (`operation_mode='assisted'`): rascunho em `ai_reply_drafts`,
   humano aprova, e o envio aprovado passa pela mesma cadeia. É o jeito certo de
   estrear um agente que gasta dinheiro de cliente.
6. **Transferência para humano** completa: silêncio durável, roteamento G5 com
   rodízio real, fila com posição, tela, casos (`agent_cases`), devolução automática.
7. **Isolamento multi-tenant** com 288 políticas RLS, helper único
   (`fn_user_org_ids`) e invariante de isolamento entre 2 organizações rodando no CI.
8. **`demandas` + `ServiceBoundary`**: a noção de "uma solicitação, com dono, estado
   e próximo passo, que pode ficar obsoleta" já existe e já é revalidada antes de
   todo efeito.

## O que está quebrado ou arriscado

| Severidade | Problema | Onde |
|---|---|---|
| **Alta** | **Localização do WhatsApp não chega ao agente pelo WAHA.** Nenhuma linha extrai `latitude`/`longitude` de um payload WAHA. Pior caso: pino **descartado em silêncio**, sem log e sem linha em `messages`. Para um agente de entregas, o endereço é o produto. | `lib/waha/ingest.ts:415-423, 450-465, 907` |
| **Alta** | **Não há trava durável contra execução dupla de ação com efeito externo.** A única serialização no caminho da tool é um `Map` em memória do processo, só para args com `lead_id`. Restart do worker, segunda réplica ou retry do job executam de novo. | `lib/ai/runtime/escritas-do-negocio.ts:15,29-55` |
| **Média** | **Estado do agente é por CONTATO, não por entrega.** `lead_state` e `lead_notes` têm `unique (organization_id, contact_id)`. Duas entregas no mesmo chat colidem. | `baseline.sql` (`lead_state`, `lead_notes`) |
| **Média** | **Auditoria não registra a chamada HTTP externa.** Grava "a tool rodou", não o endpoint, status, nem o id de correlação do terceiro. Numa disputa com a transportadora, não há o que mostrar. | `lib/mcp/audit.ts:64-95` |
| **Média** | **Modo assistido é por agente, não por organização.** Um agente novo nasce `automatic`. | `ai_agents.operation_mode` |
| **Média** | **Não existe vínculo contato↔empresa-cliente↔credencial.** `companies`/`company_people` existem e **não** são lidos por nenhuma tool do MCP. | `lib/mcp/tools/` |
| **Baixa** | A pausa da IA por resposta no celular **não pode ser desligada** (mínimo 5 min) e a tela diz "volta em instantes" mesmo numa pausa de 24 h. | `lib/schemas/routing.ts:59-65`; `lib/inbox/comando-da-conversa.ts:283-289` |
| **Baixa** | `conversations.channel` tem CHECK `= 'whatsapp'` — qualquer canal novo exige migration. | `baseline.sql` DDL de `conversations` |
| **Baixa** | Dívida declarada do fork: 2 das 4 entregas sem fragmento em `.changes/` (DoD 17). | `ESTADO-DO-FORK.md` §2 |

## Os 5 pontos de plugagem mais prováveis

| # | Ponto | O que fazer | Por que aqui |
|---|---|---|---|
| **1** | `lib/mcp/tools/catalogo/entregas.ts` + `lib/mcp/tools/entregas.ts` + entrada em `lib/mcp/tools/index.ts` | Declarar as capacidades (`crm_cotar_entrega`, `crm_criar_entrega`, `crm_rastrear_entrega`, `crm_cancelar_entrega`) e escrever os handlers. Marcar `capacidade: 'entregas'` para nascer desligada. | É o ingresso único: herda escopo de contato, escopo de funil, auditoria, breaker, recusa em texto e a tela de capacidades — tudo sem código novo. Domínio novo = 1 arquivo + 2 linhas no agregador. |
| **2** | `lib/entregas/credenciais.ts`, copiando `lib/channels/zernio/credentials.ts` | Guardar o token TEM ENTREGA por organização, cifrado com `fn_encrypt_oauth`, lookup sempre com `organizationId`, fallback de env explícito, `source` no log. Migration + apêndice no `baseline.sql`. | É o padrão vigente, com a lição da issue #236 já paga. Resolve o requisito (h) por construção: a credencial nunca é parâmetro da tool. |
| **3** | `lib/waha/ingest.ts` — `NOWEB_MESSAGE_KEY_TYPE` (`:415`), `bodyOf()` (`:450`) e o bloco de `metadata` (`:988`) | Acrescentar `locationMessage`/`liveLocationMessage` ao mapa, ler `_data.message.locationMessage.{degreesLatitude,degreesLongitude,name,address}`, passar por `lerLocalizacao()` e gravar `metadata.location` + `body = corpoDaLocalizacao(loc)`. Declarar os campos no `envelope.ts`. | **Antes de escrever**, rodar a consulta de §5.2 contra `webhook_events_log` para medir o payload real — a doutrina do arquivo é explícita contra apertar o schema por suposição. Resolve (f) e destrava o `LocationCard` e a geocodificação, que já existem. |
| **4** | Nova tabela `entregas_ledger` espelhando `send_ledger` (`baseline.sql:6384`), consultada dentro do handler de `crm_criar_entrega` | `unique (organization_id, demanda_id, seq)`; linha `requested` **antes** da chamada HTTP; `accepted` com o id devolvido pela TEM ENTREGA; em retry, procurar o id antes de recriar. Gravar endpoint, status HTTP e id de correlação do terceiro. | Resolve (d) **e** (i) de uma vez. O molde é o `send_ledger`, cujo comentário de cabeçalho já descreve exatamente o caso "crash depois do efeito". `lib/api/idempotency.ts` dá a variante com reserva, se a chamada vier por rota HTTP. |
| **5** | `lib/channels/pos-entrada.ts` (passo 2, `garantirLeadDaConversa`) + `fn_service_inbound` / `demandas` | Fazer cada entrega nascer como uma `demanda` própria (`origem='inbound'`, `proximo_passo` preenchido), e carregar `demanda_id` para dentro do `ServiceBoundary` do turno. Se "várias entregas simultâneas" for requisito real, decidir aqui se uma conversa passa a admitir mais de uma demanda corrente — é mudança de schema e de `fn_service_inbound`. | Resolve (a). A fronteira já revalida `demanda_id`+`demanda_revision` antes de todo efeito, então o resto do sistema passa a recusar sozinho um efeito de entrega obsoleta. **É a decisão de desenho mais cara do módulo — tomar antes de escrever tool.** |

### Três coisas a decidir antes da primeira linha de código

1. **Uma conversa pode ter duas entregas em aberto ao mesmo tempo?** Se sim, o
   modelo de `conversations.current_demanda_id` (uma só) precisa mudar — e isso toca
   `fn_service_inbound`, `ServiceBoundary` e todo efeito que revalida contra eles.
2. **A confirmação de valor é bloqueante?** Não há primitiva genérica (requisito c).
   O caminho mais barato é copiar o padrão `requires_confirmation` da agenda: a
   entrega nasce `pending`, a tool **diz ao modelo** que marcar não é confirmar, e
   um segundo passo explícito confirma.
3. **Quem autoriza o contato a pedir entrega pela conta do cliente-empresa?**
   Hoje nada liga `contacts` a `companies`/`company_people` no caminho do agente.
   Sem essa tabela, a autorização vira "quem escreveu no WhatsApp manda".
