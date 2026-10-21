-- manifest: **A transição de estado do módulo de entregas vira RPC: `public.fn_entregas_transicionar(id, org, de, para, revisao)`, `security definer`, revogada de `public`/`anon`/`authenticated` e concedida só ao `service_role`.** O UPDATE atômico `set state = $para, revision = revision + 1 where state = $de and revision = $esperada` sustenta o invariante I-2 (duas confirmações simultâneas criam UMA entrega), e PostgREST não expressa `revision = revision + 1`, então o caminho das tools — que só tem o cliente PostgREST — não conseguia alcançá-lo. A função não decide nada: ela não conhece a tabela de transições válidas (isso segue em `lib/entregas/estados.ts`), não cria linha e não escolhe estado. Zero linha afetada continua sendo o desfecho de quem perde a corrida, e não erro.

-- 9002 — Entregas: a transição atômica alcançável por PostgREST.
--
-- ── Por que 9002, e não a sequência do produto ──────────────────────────────
-- Faixa reservada do fork (9000+). A regra, com as medições que a produziram,
-- está em docs/fork/migrations-do-fork.md. NÃO "conserte" para a sequência.
--
-- ── O problema que esta migration resolve ───────────────────────────────────
-- `lib/entregas/estados.ts` faz a transição com:
--
--   update public.delivery_requests
--      set state = $1, revision = revision + 1
--    where id = $2 and organization_id = $3 and state = $4 and revision = $5
--
-- `revision = revision + 1` é aritmética sobre a própria coluna, e o cliente
-- PostgREST não a expressa. As tools do agente (SPEC-04) recebem só esse
-- cliente — não há pool de Postgres no contexto delas. Sem esta RPC, o caminho
-- do agente teria de ler, somar em TypeScript e escrever de volta: duas idas ao
-- banco, com janela entre elas, que é exatamente a corrida que I-2 proíbe.
--
-- ── O que esta função NÃO faz, de propósito ─────────────────────────────────
-- Ela não conhece a tabela de transições válidas da SPEC-02 §3 — quem recusa
-- `ENVIANDO → CONFIRMADO` continua sendo `lib/entregas/estados.ts`, antes de
-- chegar aqui. Pôr a tabela nos dois lugares criaria duas verdades que
-- divergiriam na primeira mudança de spec. Aqui mora só a ATOMICIDADE.
--
-- Zero linha devolvida é desfecho esperado, não erro: é o que acontece com o
-- segundo SIM, com o replay e com quem perde a corrida.

create or replace function public.fn_entregas_transicionar(
  p_id uuid,
  p_organization_id uuid,
  p_de text,
  p_para text,
  p_revisao integer
)
returns table (id uuid, state text, revision integer)
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.delivery_requests
     set state = p_para,
         revision = revision + 1,
         updated_at = now()
   where delivery_requests.id = p_id
     and delivery_requests.organization_id = p_organization_id
     and delivery_requests.state = p_de
     and delivery_requests.revision = p_revisao
  returning delivery_requests.id, delivery_requests.state, delivery_requests.revision;
$$;

-- Função nova em `public` nasce EXPOSTA por duas origens distintas (CLAUDE.md,
-- doutrina de migrations, item 9): o `ALTER DEFAULT PRIVILEGES ... TO anon` do
-- baseline, que `revoke from public` não remove, e o GRANT a PUBLIC que o
-- Postgres dá a toda função ao criá-la, que `revoke from anon` não remove.
-- Tratar só uma deixa a função alcançável pela anon key, que vai para o browser.
revoke execute on function public.fn_entregas_transicionar(uuid, uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.fn_entregas_transicionar(uuid, uuid, text, text, integer)
  to service_role;
