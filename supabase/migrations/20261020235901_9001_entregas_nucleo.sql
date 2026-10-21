-- manifest: **O núcleo de entregas da Jura Express — Estágio 1 (SPEC-02): `public.fn_entregas_provisionar()` cria as quatro tabelas do módulo (`delivery_accounts`, `delivery_account_contacts`, `delivery_requests`, `delivery_api_calls`) só onde o módulo é instalado (ADR-0002 D2/D3), e a seção de LGPD de `delivery_requests` é declarada em `modulo_secoes_lgpd` só quando o módulo é provisionado (`fn_entregas_declarar_secoes_lgpd`).** Sem HTTP, sem tool, sem canal: nada o chama ainda e ele não está em `CATALOGO_DE_MODULOS`, então nenhuma instalação ganha tabela. Contas (chaves cifradas por `fn_encrypt_oauth`) só do service role; contatos, solicitações e chamadas lidos por membro da organização (`tenant_isolation_<tabela>_select`); chamadas à API append-only (UPDATE/DELETE/TRUNCATE revogados dos quatro papéis, molde da 0258); trigger de mesma organização entre conta e contato (molde `fn_company_people_same_org`); `state` com CHECK nos 10 valores; índices únicos de montagem por conversa, `(conta, seq)`, `(conta, ref_code)` e `(conta, tem_entrega_cod)`. A anonimização do contato zera `payload` e `payload_hash`.

-- 9001 — Núcleo de entregas (Jura Express), Estágio 1.
--
-- ── Por que 9001 e não 0655 ─────────────────────────────────────────────────────
-- NÃO "conserte" este número para a sequência. Este clone é um FORK, e migration
-- própria de fork vive na faixa reservada 9000+, que o upstream nunca alcança.
-- Medido em 2026-10-20: a 0655 escolhida antes JÁ EXISTE no upstream
-- (`20261019000002_0655_avisos_de_tarefa_na_central.sql`), e este fork estava 1341
-- commits atrás dele — no dia em que o upstream for trazido, dois arquivos
-- reivindicariam a 0655 e `tests/unit/manifest-x-migrations.test.ts` reprovaria por
-- número repetido. 0706 (acima do teto de hoje, 0705) só adiaria a colisão até o
-- upstream criar a 0706. Os gates só reprovam número e timestamp REPETIDOS: não
-- exigem sequência, então a faixa alta passa. Para conferir em vez de acreditar:
--   git ls-tree -r --name-only upstream/main -- supabase/migrations | grep -E '_9[0-9]{3}_'
--
-- Spec: docs/specs/entregas/02-spec-nucleo-de-entregas.md (SPEC-02). Subordinada à
-- SPEC-00 (docs/specs/entregas/00-spec-constituicao-do-modulo-de-entregas.md).
-- Divergência registrada com a SPEC-02 §2: ela diz que "a migration só cria tabelas
-- novas e é espelhada no apêndice do baseline". A ADR-0002 (D2) e a doutrina de
-- extensões (não-negociável 9) mandam o contrário para módulo opcional com dados
-- próprios: o que entra pela tripla é a FUNÇÃO, e as tabelas nascem quando o módulo
-- é instalado. Vale a ADR — ver docs/adr/0005-tabelas-do-modulo-de-entregas.md.
--
-- ── D2: a migration cria a FUNÇÃO, nunca a tabela ───────────────────────────────
-- `public.fn_entregas_provisionar()` — sem parâmetro, `security definer`, corpo com
-- `create table if not exists`. Criar a função aqui não cria tabela nenhuma.
--
-- ── Quem chama, hoje: ninguém ───────────────────────────────────────────────────
-- Estágio 1 não tem gatilho de instalação: o módulo não está em
-- `lib/modulos/catalogo.ts`, e `fn_modulo_instalar` recusa slug fora do catálogo.
-- As tabelas só nascem quando um teste chama a função. O catálogo entra com a SPEC-04.
--
-- ── Credenciais (SPEC-00 P-02) ──────────────────────────────────────────────────
-- `delivery_accounts` guarda as duas chaves do TEM ENTREGA cifradas
-- (`fn_encrypt_oauth`) e é SERVER-ONLY: RLS ligada, SEM policy, `anon` e
-- `authenticated` sem nenhum grant — o molde de `map_provider_credentials`. Nenhuma
-- tool do agente tem campo de credencial; quem as lê é o Gateway, pelo service role.
--
-- ── Número do pedido ────────────────────────────────────────────────────────────
-- `seq` sai de `UPDATE delivery_accounts SET next_seq = next_seq + 1 … RETURNING`
-- na mesma instrução que insere o rascunho (`lib/entregas/rascunho.ts`). O banco
-- só garante a unicidade `(account_id, seq)` e `(account_id, ref_code)`: o
-- acoplamento `ref_code = 'SOC-' + seq` mora em `criarRascunho`, não num CHECK.
--
-- ── delivery_api_calls é append-only ────────────────────────────────────────────
-- Todo privilégio de `anon`, `authenticated`, `service_role` e PUBLIC é revogado e
-- só SELECT (membros) e INSERT (service role) voltam. É o mesmo efeito da 0258
-- sobre `api_audit_log` — e pelo mesmo motivo: o default ACL de TABELAS do
-- Supabase concede tudo aos três papéis, e `revoke … from public` não o remove.
-- O dono (`postgres`) pode tudo, como em qualquer tabela: a garantia é sobre os
-- papéis que o PostgREST assume.
--
-- ── Chaves estrangeiras (a SPEC não diz; decisão registrada na ADR-0005) ────────
--   organization_id → organizations ........ on delete cascade (doutrina)
--   account_id → delivery_accounts ......... NO ACTION: apagar a conta com solicitação
--       é recusado; e apagar a organização continua funcionando, porque o NO ACTION
--       é conferido no fim da instrução, quando o cascade já levou as solicitações.
--       Desativar uma conta é `active = false`, não apagar.
--   contact_id → contacts (solicitação) .... NO ACTION: o contato se anonimiza, não se apaga.
--   conversation_id → conversations ........ on delete set null: a conversa pode sumir
--       sem levar o registro do pedido. Por isso a coluna é nula; o índice parcial
--       de montagem trata o nulo como "sem conversa".
--   request_id → delivery_requests (chamada) on delete set null: a trilha sobrevive.
--
-- ── LGPD ────────────────────────────────────────────────────────────────────────
-- `delivery_requests.payload` tem nome e endereço de terceiros (SPEC-02 §4). A seção
-- declarada por `fn_entregas_declarar_secoes_lgpd()` faz a anonimização do contato zerar `payload` e `payload_hash`
-- (o hash de um endereço é um dicionário pequeno: não fica). `quote` e
-- `response_redacted` não levam pessoa (SPEC-02 §4, P-10). `delivery_account_contacts`
-- só guarda o vínculo contato↔conta, sem texto da pessoa. O PRAZO de retenção do
-- payload continua [NC] na SPEC-02 §6 e NÃO é decidido aqui.

-- ── Trigger de mesma organização (molde: fn_company_people_same_org) ─────────────
-- Mora no TOPO, e não dentro do corpo da provisionadora, por duas razões medidas:
--   1. `tests/unit/adr-0002-funcao-provisionadora.test.ts` recorta cada provisionadora até a
--      PRÓXIMA `create or replace function`; uma função aninhada truncava o bloco antes do
--      `revoke`/`grant` e o gate da D4 não via a trava de execução;
--   2. ela compila sem as tabelas (plpgsql resolve nome em tempo de execução, D7), então pode
--      existir antes de o módulo ser instalado — como `fn_honorarios_parcela_pagar`.
-- `security invoker` e `search_path` fixo. Quem a dispara é o trigger criado pela provisionadora.
create or replace function public.fn_delivery_account_contacts_same_org()
returns trigger
language plpgsql
security invoker
set search_path = public
as $t$
declare
  v_conta_org uuid;
  v_contato_org uuid;
begin
  select organization_id into v_conta_org
    from public.delivery_accounts where id = new.account_id;
  select organization_id into v_contato_org
    from public.contacts where id = new.contact_id;

  if v_conta_org is null then
    raise exception 'delivery_account_contacts: account_id inexistente';
  end if;
  if v_contato_org is null then
    raise exception 'delivery_account_contacts: contact_id inexistente';
  end if;
  if new.organization_id is distinct from v_conta_org
     or new.organization_id is distinct from v_contato_org then
    raise exception 'delivery_account_contacts: organization_id deve coincidir com conta e contato';
  end if;
  return new;
end;
$t$;

revoke execute on function public.fn_delivery_account_contacts_same_org() from public, anon, authenticated;

-- ── LGPD (ADR-0002 D8): a seção de `delivery_requests` ───────────────────────────
-- Declarada por uma função À PARTE, chamada pela provisionadora, e não por um INSERT solto
-- na migration nem dentro do corpo dela:
--   · o molde da D4 não deixa o corpo da provisionadora escrever em tabela que já existe sem o
--     módulo, e `modulo_secoes_lgpd` é do núcleo (mesmo desenho de `fn_financeiro_declarar_secoes_lgpd`);
--   · um INSERT solto faria o registro nascer com UMA linha num banco sem o módulo, e o invariante
--     `adr-0002-d8-secoes-de-modulo-na-cascata` exige que ele nasça VAZIO: a seção só existe onde
--     a tabela existe. Sem o módulo instalado, `fn_lgpd_redigir_secoes_de_modulo` nem a lê.
-- `do update`: reaplicar o kit sobre uma linha antiga a faz convergir.
create or replace function public.fn_entregas_declarar_secoes_lgpd()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $d$
begin
  if to_regclass('public.delivery_requests') is null then
    return;
  end if;

  insert into public.modulo_secoes_lgpd (modulo, tabela, ligacao, colunas, colunas_rotulo)
  values (
    'entregas',
    'delivery_requests',
    'organization_id = $1 and contact_id = $2',
    array['payload', 'payload_hash'],
    '{}'::text[]
  )
  on conflict (modulo, tabela) do update
    set ligacao = excluded.ligacao,
        colunas = excluded.colunas,
        colunas_rotulo = excluded.colunas_rotulo;
end;
$d$;

revoke execute on function public.fn_entregas_declarar_secoes_lgpd() from public, anon, authenticated;
grant execute on function public.fn_entregas_declarar_secoes_lgpd() to service_role;

create or replace function public.fn_entregas_provisionar()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $f$
begin
  -- ═══ delivery_accounts: a conta do cliente na Jura ═══════════════════════════
  create table if not exists public.delivery_accounts (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    label text not null,
    empresa_key_encrypted bytea not null,
    cliente_key_encrypted bytea not null,
    base_url text not null,
    mode text not null default 'observacao' check (mode in ('observacao', 'real')),
    -- Retirada padrão, responsável padrão, valor máximo (centavos), horário da
    -- Central, veículos permitidos. Formato validado na SPEC-04, com Zod.
    limits jsonb not null default '{}'::jsonb,
    next_seq integer not null default 0 check (next_seq >= 0),
    active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint delivery_accounts_org_label_uk unique (organization_id, label)
  );

  -- ═══ delivery_account_contacts: quem pode pedir por essa conta ════════════════
  create table if not exists public.delivery_account_contacts (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    account_id uuid not null references public.delivery_accounts(id) on delete cascade,
    contact_id uuid not null references public.contacts(id) on delete cascade,
    revoked_at timestamptz,
    created_at timestamptz not null default now(),
    constraint delivery_account_contacts_account_contact_uk unique (account_id, contact_id)
  );

  -- A função do trigger de mesma organização mora FORA do corpo (acima da provisionadora).

  -- ═══ delivery_requests: uma linha por entrega pedida ══════════════════════════
  create table if not exists public.delivery_requests (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    account_id uuid not null references public.delivery_accounts(id),
    conversation_id uuid references public.conversations(id) on delete set null,
    contact_id uuid not null references public.contacts(id),
    -- Número do pedido NA CONTA; `ref_code` é 'SOC-' + seq com 4 dígitos (mais, acima de 9999).
    seq integer not null check (seq > 0),
    ref_code text not null check (ref_code ~ '^SOC-[0-9]{4,}$'),
    -- `text` + CHECK, não enum (doutrina). Vocabulário espelhado em
    -- `lib/entregas/estados.ts` (`ESTADOS`) e conferido em entregas-indices.test.ts.
    state text not null default 'RASCUNHO' check (state in (
      'RASCUNHO', 'COTADO', 'AGUARDANDO_CONFIRMACAO', 'CONFIRMADO', 'ENVIANDO',
      'CRIADO', 'REJEITADO', 'INCERTO', 'ABANDONADO', 'TRANSFERIDO'
    )),
    -- Nulos só DEPOIS da anonimização do contato (seção de LGPD declarada abaixo).
    payload jsonb,
    payload_hash text,
    -- Valor em centavos, km, hora da cotação, resposta bruta REDIGIDA (P-10).
    quote jsonb,
    confirm_requested_at timestamptz,
    confirm_expires_at timestamptz,
    -- O código que o TEM ENTREGA devolveu. Tipo [NC] na SPEC; texto até a Unionsystem dizer.
    tem_entrega_cod text,
    revision integer not null default 0 check (revision >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  -- (a) Uma entrega em montagem por conversa.
  create unique index if not exists delivery_requests_uma_em_montagem_por_conversa_uidx
    on public.delivery_requests (conversation_id)
    where state in ('RASCUNHO', 'COTADO', 'AGUARDANDO_CONFIRMACAO');
  -- (b) e (c) O número e o código são da conta.
  create unique index if not exists delivery_requests_account_seq_uidx
    on public.delivery_requests (account_id, seq);
  create unique index if not exists delivery_requests_account_ref_code_uidx
    on public.delivery_requests (account_id, ref_code);
  -- (d) O mesmo código do TEM ENTREGA não pode estar em duas solicitações da conta.
  create unique index if not exists delivery_requests_account_cod_uidx
    on public.delivery_requests (account_id, tem_entrega_cod)
    where tem_entrega_cod is not null;

  create index if not exists delivery_requests_org_created_idx
    on public.delivery_requests (organization_id, created_at desc);
  create index if not exists delivery_requests_contact_idx
    on public.delivery_requests (organization_id, contact_id);
  create index if not exists delivery_account_contacts_contact_idx
    on public.delivery_account_contacts (organization_id, contact_id);

  -- ═══ delivery_api_calls: cada chamada ao TEM ENTREGA ══════════════════════════
  create table if not exists public.delivery_api_calls (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    -- Nulo em cotação: ainda não há solicitação.
    request_id uuid references public.delivery_requests(id) on delete set null,
    attempt_id uuid not null,
    operation text not null check (operation in ('consultar_valores', 'solicitar', 'consultar')),
    phase text not null check (phase in ('requested', 'finished')),
    -- Nulo em 'requested'; obrigatório em 'finished'.
    outcome text check (outcome in ('ok', 'erro', 'timeout')),
    http_status integer,
    duration_ms integer,
    -- Hash do corpo enviado, SEM credenciais.
    request_hash text,
    response_redacted jsonb,
    created_at timestamptz not null default now(),
    constraint delivery_api_calls_outcome_conforme_a_fase check (
      (phase = 'requested' and outcome is null)
      or (phase = 'finished' and outcome is not null)
    )
  );

  create unique index if not exists delivery_api_calls_attempt_phase_uidx
    on public.delivery_api_calls (attempt_id, phase);
  create index if not exists delivery_api_calls_org_request_idx
    on public.delivery_api_calls (organization_id, request_id);

  -- ═══ updated_at ══════════════════════════════════════════════════════════════
  drop trigger if exists trg_delivery_accounts_set_updated_at on public.delivery_accounts;
  create trigger trg_delivery_accounts_set_updated_at
    before update on public.delivery_accounts
    for each row execute function public.fn_set_updated_at();

  drop trigger if exists trg_delivery_requests_set_updated_at on public.delivery_requests;
  create trigger trg_delivery_requests_set_updated_at
    before update on public.delivery_requests
    for each row execute function public.fn_set_updated_at();

  drop trigger if exists trg_delivery_account_contacts_same_org on public.delivery_account_contacts;
  create trigger trg_delivery_account_contacts_same_org
    before insert or update on public.delivery_account_contacts
    for each row execute function public.fn_delivery_account_contacts_same_org();

  -- ═══ RLS e grants ════════════════════════════════════════════════════════════
  -- Cada `create policy` deste corpo ocupa DUAS linhas de propósito (#1906): o update.sh
  -- das releases antigas (v1.39.0 a v1.63.0) lê o baseline linha a linha, sem saber o que é
  -- corpo de função, e cobraria `nome|tabela` de uma tabela que só existe onde o módulo foi
  -- instalado — parando a atualização com o CRM fora do ar. Quem guarda isto é
  -- tests/unit/adr-0002-funcao-provisionadora.test.ts. O `drop policy if exists … on public.…`
  -- de uma linha só continua valendo: a conferência antiga só cobra o que TERMINA criado.
  -- O `alter default privileges … grant all on tables to anon` do baseline faz
  -- toda tabela nova nascer exposta: cada uma revoga por conta própria.

  -- delivery_accounts: SERVER-ONLY. RLS ligada, sem policy, sem grant de papel de app.
  alter table public.delivery_accounts enable row level security;
  revoke all on public.delivery_accounts from anon, authenticated;
  grant select, insert, update, delete on public.delivery_accounts to service_role;

  -- Leitura por membro da organização; escrita só do service role.
  alter table public.delivery_account_contacts enable row level security;
  drop policy if exists tenant_isolation_delivery_account_contacts_select on public.delivery_account_contacts;
  create policy tenant_isolation_delivery_account_contacts_select
    on public.delivery_account_contacts
    for select using (organization_id in (select public.fn_user_org_ids()));
  revoke all on public.delivery_account_contacts from anon, authenticated;
  grant select on public.delivery_account_contacts to authenticated;
  grant all on public.delivery_account_contacts to service_role;

  alter table public.delivery_requests enable row level security;
  drop policy if exists tenant_isolation_delivery_requests_select on public.delivery_requests;
  create policy tenant_isolation_delivery_requests_select
    on public.delivery_requests
    for select using (organization_id in (select public.fn_user_org_ids()));
  revoke all on public.delivery_requests from anon, authenticated;
  grant select on public.delivery_requests to authenticated;
  grant all on public.delivery_requests to service_role;

  -- delivery_api_calls: APPEND-ONLY. Revoga tudo dos QUATRO (inclusive PUBLIC) e
  -- devolve só SELECT (membros) e INSERT (service role).
  alter table public.delivery_api_calls enable row level security;
  drop policy if exists tenant_isolation_delivery_api_calls_select on public.delivery_api_calls;
  create policy tenant_isolation_delivery_api_calls_select
    on public.delivery_api_calls
    for select using (organization_id in (select public.fn_user_org_ids()));
  revoke all on public.delivery_api_calls from public, anon, authenticated, service_role;
  grant select on public.delivery_api_calls to authenticated;
  grant select, insert on public.delivery_api_calls to service_role;

  comment on table public.delivery_accounts is
    'Conta do cliente na Jura (módulo de entregas). Chaves do TEM ENTREGA cifradas por fn_encrypt_oauth. Server-only: RLS ligada sem policy, grants revogados de anon/authenticated. A chave nunca volta ao browser.';
  comment on table public.delivery_account_contacts is
    'Quem pode pedir entrega por uma conta. Trigger exige a mesma organização entre vínculo, conta e contato.';
  comment on table public.delivery_requests is
    'Uma linha por entrega pedida. state é a máquina da SPEC-02 §3; toda transição é um UPDATE atômico por (id, state, revision). payload tem nome e endereço de terceiros: zerado quando o contato é anonimizado (modulo_secoes_lgpd).';
  comment on table public.delivery_api_calls is
    'Uma linha por fase de cada chamada ao TEM ENTREGA. Append-only: UPDATE, DELETE e TRUNCATE revogados de anon, authenticated e service_role (molde da 0258).';

  -- A seção de LGPD de `delivery_requests` nasce junto com a tabela.
  perform public.fn_entregas_declarar_secoes_lgpd();

  -- Todas têm RLS ligada por nós; esta rotina só aplica as travas de suporte (D5).
  perform public.fn_proteger_modulo_provisionado();
end;
$f$;

-- D4: as DUAS origens de EXECUTE (CLAUDE.md, migrations item 9).
revoke execute on function public.fn_entregas_provisionar() from public, anon, authenticated;
grant execute on function public.fn_entregas_provisionar() to service_role;
