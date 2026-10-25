# SPEC-02 — Núcleo de entregas (Jura Express)

Oct 20, 2026 · @Jose Ronald da Silva

Define as tabelas, os estados e as transições que sustentam as invariantes da SPEC-00. É a spec do Estágio 1: sem HTTP, sem tools, sem WhatsApp. Subordinada à SPEC-00.

## 1. Escopo

**Cobre:** quatro tabelas, estados e transições, payload canônico e hash, invariantes de banco e os testes do Estágio 1.

**Não cobre:** Gateway e HTTP (SPEC-03), tools, autorização e capacidade (SPEC-04), handoff e ficha (SPEC-05), canais (SPEC-06).

**Não toca** `demandas`, `ServiceBoundary`, `McpContext` nem `agent_inbox_items` \[Aud\]. O módulo mantém o próprio estado por solicitação, sem depender da "demanda corrente" única da conversa.

| Necessidade | Molde existente \[Aud\] |
| --- | --- |
| Isolamento por organização | Policies `tenant_isolation_*` com `fn_user_org_ids` |
| Credencial cifrada | `fn_encrypt_oauth`, padrão do canal zernio |
| Tabela só do service role | `map_provider_credentials` (RLS ligada, sem policy, grants revogados) |
| Registro append-only | Migration 0258 do `api_audit_log` |
| Envio único com reconciliação | `send_ledger` |
| Mesma organização entre tabelas | Trigger `trg_company_people_same_org` |

## 2. Tabelas

Todas levam `organization_id NOT NULL`. As tabelas **não** entram no `baseline.sql` para todos: nascem por `public.fn_entregas_provisionar()`, quando o módulo é instalado (ADR-0002 D2; emenda pela [ADR-0005](../../adr/0005-tabelas-do-modulo-de-entregas.md)). A migration e o apêndice do `baseline.sql` levam a **função**, idêntica nos dois.

### `delivery_accounts`: a conta do cliente na Jura

- **Colunas:** `id`, `organization_id`, `label`, `empresa_key_encrypted` e `cliente_key_encrypted` (bytea, via `fn_encrypt_oauth`), `base_url`, `mode` (`observacao` por padrão, ou `real`), `limits` (jsonb: retirada padrão, responsável padrão, valor máximo em centavos, horário da Central, veículos permitidos), `next_seq` (int), `active`, `created_at`, `updated_at`.
- **Regras:** RLS ligada, sem policy, grants revogados: só o service role lê e escreve. Único `(organization_id, label)`.

### `delivery_account_contacts`: quem pode pedir por essa conta

- **Colunas:** `id`, `organization_id`, `account_id`, `contact_id`, `revoked_at`, `created_at`.
- **Regras:** único `(account_id, contact_id)`. Trigger exige que conta e contato sejam da mesma organização. SELECT para membros da organização; escrita só pelo service role.

### `delivery_requests`: a solicitação, uma linha por entrega pedida

- **Colunas:** `id`, `organization_id`, `account_id`, `conversation_id`, `contact_id`, `seq` (número do pedido na conta), `ref_code` (`SOC-` mais `seq` com 4 dígitos), `state`, `payload` (jsonb), `payload_hash`, `quote` (jsonb: valor em centavos, km, hora da cotação, resposta bruta redigida), `confirm_requested_at`, `confirm_expires_at`, `tem_entrega_cod`, `revision` (int, começa em 0), `created_at`, `updated_at`.
- **Índices:** (a) único parcial por `conversation_id` quando `state` é `RASCUNHO`, `COTADO` ou `AGUARDANDO_CONFIRMACAO`, o que garante uma entrega em montagem por conversa; (b) único `(account_id, seq)`; (c) único `(account_id, ref_code)`; (d) único parcial `(account_id, tem_entrega_cod)` quando não nulo.
- **Regras:** CHECK de `state` nos 10 valores da seção 3. SELECT para membros; escrita só pelo service role.

### `delivery_api_calls`: registro de cada chamada ao TEM ENTREGA

- **Colunas:** `id`, `organization_id`, `request_id` (nulo em cotação), `attempt_id` (uuid), `operation` (`consultar_valores`, `solicitar` ou `consultar`), `phase` (`requested` ou `finished`), `outcome` (`ok`, `erro` ou `timeout`; nulo em `requested`), `http_status`, `duration_ms`, `request_hash`, `response_redacted` (jsonb), `created_at`.
- **Regras:** único `(attempt_id, phase)`. Append-only: UPDATE, DELETE e TRUNCATE revogados de `anon`, `authenticated` e `service_role` (molde da migration 0258). SELECT para membros.

**Número do pedido.** `seq` sai de `UPDATE delivery_accounts SET next_seq = next_seq + 1 … RETURNING`, na mesma transação que cria o rascunho. Pode haver lacuna se a transação falhar, mas o número nunca se repete. Acréscimo ao rascunho anterior do Estágio 1: `seq` e `next_seq`.

## 3. Estados e transições

Dez estados. **Terminais:** `CRIADO`, `REJEITADO` e `ABANDONADO`. `INCERTO` e `TRANSFERIDO` só saem por ação humana — e cada um por uma saída só ([ADR-0008](../../adr/0008-a-central-tem-tela-e-o-codigo-volta-por-ela.md): `TRANSFERIDO` era terminal aqui enquanto a SPEC-05 §4 já exigia `TRANSFERIDO → CRIADO`; as duas specs se contradiziam e venceu a que descreve o mecanismo). Qualquer transição fora da tabela lança erro tipado. Nunca existe volta de `ENVIANDO` para `CONFIRMADO`: é o que impede o retry cego (I-3).

Toda transição é `UPDATE … SET state = $para, revision = revision + 1 WHERE id = $id AND state = $de AND revision = $esperada`, e só quem atualiza uma linha vence (I-2).

| De | Para | Disparo | Guarda |
| --- | --- | --- | --- |
| (novo) | `RASCUNHO` | tool `rascunhar` | Contato autorizado na conta; nenhuma outra solicitação em montagem na conversa |
| `RASCUNHO` | `COTADO` | tool `cotar` | Endereços completos e resposta ok da API; grava `quote` |
| `COTADO` | `RASCUNHO` | `rascunhar` | Algum campo do payload mudou; `quote`, token e `confirm_*` são limpos |
| `COTADO` | `AGUARDANDO_CONFIRMACAO` | tool `pedir_confirmacao` | Valor dentro do teto da conta; grava `confirm_requested_at` e `confirm_expires_at` (10 min) |
| `AGUARDANDO_CONFIRMACAO` | `COTADO` | `confirmar` ou correção | Token vencido ou `payload_hash` mudou; exige nova cotação |
| `AGUARDANDO_CONFIRMACAO` | `CONFIRMADO` | tool `confirmar` | As cinco condições de I-1 e conta em `real` |
| `AGUARDANDO_CONFIRMACAO` | `TRANSFERIDO` | tool `confirmar` | As cinco condições de I-1 e conta em `observacao` |
| `CONFIRMADO` | `ENVIANDO` | Gateway | Transição atômica; registra a fase `requested` antes do HTTP |
| `ENVIANDO` | `CRIADO` | Gateway | Resposta ok com `cod`; grava `tem_entrega_cod` |
| `ENVIANDO` | `REJEITADO` | Gateway | Erro definitivo e explícito da API |
| `ENVIANDO` | `INCERTO` | Gateway ou cron | Timeout, erro de rede, resposta sem `cod`, ou `requested` sem `finished` por mais de 2 min \[Hip\] |
| `INCERTO` | `CRIADO` | Central | Código informado por pessoa (SPEC-05) |
| `TRANSFERIDO` | `CRIADO` | Central | Código informado por pessoa, pela tela de entregas ou pelo comando (SPEC-05 §4). Nada neste caminho chama `solicitar`: não é retentativa, e por isso não fere I-3 |
| `INCERTO` | `ABANDONADO` | Central | Confirmou no painel que a entrega não foi criada |
| `RASCUNHO`, `COTADO` ou `AGUARDANDO_CONFIRMACAO` | `ABANDONADO` | Cliente ou tempo | Cliente desiste, ou 24 h sem mensagem do cliente \[Hip\] |
| `RASCUNHO`, `COTADO` ou `AGUARDANDO_CONFIRMACAO` | `TRANSFERIDO` | Handoff | Fora do perfil, valor acima do teto, pedido de humano e demais motivos da SPEC-01 §6 |

## 4. Payload canônico, hash e duplicata

**Campos do payload:** `veiculo`, `endereco_coleta`, `endereco_entrega`, `responsavel_coleta`, `responsavel_entrega`, `observacao` e `descricao`. Ficam de fora `seq`, `ref_code`, horários, `quote` e ids.

**Canonicalização** (`canonicalizarPayload`):

- Chaves em ordem alfabética; campo vazio é string vazia, nunca `null`.
- Strings com espaços das pontas removidos e espaços internos colapsados.
- Para o hash, texto em minúsculas e sem acento. O payload enviado à API mantém o texto original.
- `payloadHash` é o sha256 em hexadecimal do JSON canônico.

**Uso do hash**

- **I-1:** o hash recalculado na confirmação precisa ser igual ao do resumo.
- **Duplicata semântica:** antes de `pedir_confirmacao`, a tool procura, na mesma conta, outra solicitação com o mesmo `payload_hash` em `CRIADO`, `ENVIANDO` ou `INCERTO` nos últimos 30 min \[Hip\]. Se houver, o resumo inclui: "Você já pediu uma entrega igual há N min (código X). Criar outra mesmo assim?", e o SIM do resumo cobre essa pergunta. A busca é por conta, não por contato, porque dois funcionários da mesma empresa podem pedir a mesma coisa. Não é índice único, porque repetir uma entrega é legítimo.
- **Auditoria:** `delivery_api_calls.request_hash` guarda o hash do corpo enviado, sem credenciais.

**Redação (P-10).** `quote` e `response_redacted` nunca guardam credenciais nem cabeçalhos. Nomes e endereços ficam só em `delivery_requests.payload`.

## 5. Testes do Estágio 1

Escritos antes da implementação. Os de banco rodam em `pnpm test:db` (Postgres efêmero); os unitários em `pnpm test:unit`.

| ID | Teste | Prova |
| --- | --- | --- |
| T-01 | Isolamento entre 2 organizações no SELECT de `delivery_account_contacts`, `delivery_requests` e `delivery_api_calls` | P-07 |
| T-02 | `delivery_accounts` inacessível ao papel `authenticated`, em leitura e escrita | P-02, P-07 |
| T-03 | Contato de outra organização é rejeitado em `delivery_account_contacts` | P-06 |
| T-04 | Segunda solicitação em montagem na mesma conversa é recusada; depois de um estado terminal, uma nova é aceita | Índice (a) |
| T-05 | Índices únicos de `(account_id, seq)`, `(account_id, ref_code)` e `(account_id, tem_entrega_cod)` | Índices (b), (c), (d) |
| T-06 | Duas transições concorrentes a partir do mesmo estado: só uma vence | I-2 |
| T-07 | Transição fora da tabela lança erro tipado; `ENVIANDO` nunca volta a `CONFIRMADO` | I-3 |
| T-08 | `delivery_api_calls` recusa UPDATE, DELETE e TRUNCATE para `anon`, `authenticated` e `service_role` | P-07 |
| T-09 | `(attempt_id, phase)` único: segunda fase `requested` do mesmo attempt é recusada | Registro de chamadas |
| T-10 | Dois rascunhos simultâneos na mesma conta recebem `seq` diferentes | Número do pedido |
| T-11 | Unitário: o hash é estável (ordem de chaves, espaços, caixa, acento) e muda quando qualquer campo muda | I-1 |
| T-12 | Unitário: cada linha da tabela da seção 3 passa e cada par fora dela falha | I-2, I-3 |
| T-13 | As colunas de chave guardam bytes cifrados, não o texto original | P-02 |

## 6. Pendências desta spec

| Item | Fecha por |
| --- | --- |
| \[Hip\] Limite de 2 min para `requested` sem `finished` virar `INCERTO` | Conferir contra o timeout de 15 s do Gateway (SPEC-03) |
| \[Hip\] Inatividade de 24 h leva a `ABANDONADO` | Alinhado à janela de 24 h do WhatsApp; validar na observação |
| \[Hip\] Janela de 30 min da duplicata semântica | Dados da observação (Estágio 5) |
| \[NC\] Retenção e anonimização de `payload`: nomes e endereços são dados pessoais (LGPD) | Rotina de retenção do SOC IA \[Aud\]; prazo a definir com o Sr. Raimundo |
| \[NC\] Como o código criado pela Central chega a `tem_entrega_cod` | SPEC-05 |
| ~~\[NC\] Formato validado de `limits`~~ | **Fechado** — [SPEC-04](04-spec-tools-autorizacao-e-capacidade.md) §6 |
| ~~\[NC\] Entrada do módulo em `CATALOGO_DE_MODULOS`~~ | **Fechado em 21/10/2026** — o módulo está no catálogo, foi instalado em `/admin/modulos` na instalação local e as quatro tabelas nasceram ali |
| \[Hip\] Um par de chaves por conta. Se a Unionsystem disser que o `clienteid` é único, as contas da mesma organização repetem o valor | Unionsystem, pergunta 1 |
