/**
 * Um pedido esperando na fila da Central (Tarefa B1), para a prova pela tela.
 *
 * O que o seed monta, no estado em que a agente o deixa quando a conta está em
 * observação (SPEC-02 §3: `AGUARDANDO_CONFIRMACAO → TRANSFERIDO`):
 *
 *   módulo `entregas` instalado na instalação (ADR-0002: as tabelas só existem
 *   onde ele foi instalado) → uma `delivery_accounts` da organização do admin
 *   → um contato autorizado nela → uma conversa → uma solicitação em
 *   `TRANSFERIDO`, com payload completo e cotação gravada.
 *
 * ⚠️ **O módulo é instalado por `fn_modulo_instalar`, não por
 * `fn_entregas_provisionar()` direto.** Chamar a provisionadora cria as tabelas
 * e deixa `modulos_instalados` vazio: as tabelas existiriam, a rota funcionaria,
 * e a PORTA no menu não apareceria — `moduloLigado` lê `modulos_instalados`. O
 * sintoma seria "a tela existe e não se chega nela", que é exatamente o que o
 * DoD 14 existe para impedir, e levaria horas para ser entendido.
 *
 * DADOS SINTÉTICOS (SPEC-00 P-10): nenhum nome, endereço ou chave real. As
 * "chaves" do TEM ENTREGA abaixo são texto óbvio de teste; a conta nasce em
 * `observacao` e com `base_url` inválido de propósito, para que nenhum caminho
 * deste seed consiga falar com a API de verdade.
 *
 * Idempotente: pode rodar quantas vezes quiser.
 *
 * Run: npx tsx scripts/seed-e2e-entregas.ts
 */
import { randomUUID } from "node:crypto";

import { Pool } from "pg";

import { anunciarDestino, credenciaisSupabaseDeTeste } from "./lib/env-de-teste";

const credenciais = credenciaisSupabaseDeTeste();
anunciarDestino("seed-e2e-entregas", credenciais);

const ROTULO_DA_CONTA = "Loja Sintetica E2E";
const CONTATO = "Contato Sintetico E2E";
const TELEFONE = "+5585900000001";

/** O pedido: completo, para a ficha ter os dez campos. */
const PAYLOAD = {
  veiculo: "M",
  endereco_coleta: "Rua Sintetica do Teste, 100, Centro",
  endereco_entrega: "Avenida Sintetica de Destino, 200, Aldeota",
  responsavel_coleta: CONTATO,
  responsavel_entrega: "Destinatario Sintetico E2E",
  observacao: "Portaria 2, falar com a recepcao",
  descricao: "Caixa pequena de teste",
};

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: credenciais.dbUrl, max: 2 });
  try {
    // ── 1. O módulo, pelo caminho de verdade ───────────────────────────────
    const dono = await pool.query<{ user_id: string }>(
      `select user_id from public.platform_admins where revoked_at is null limit 1`,
    );
    const ator = dono.rows[0]?.user_id;
    if (!ator) {
      throw new Error(
        "nenhum platform_admin neste banco — rode antes: npx tsx scripts/seed-e2e-credentials.ts",
      );
    }
    const instalado = await pool.query<{ to_regclass: string | null }>(
      `select to_regclass('public.delivery_requests')`,
    );
    if (!instalado.rows[0]?.to_regclass) {
      await pool.query(`select public.fn_modulo_instalar($1, $2, 'entregas')`, [ator, randomUUID()]);
    }

    // ── 2. A organização do admin do E2E ───────────────────────────────────
    const org = await pool.query<{ id: string; slug: string }>(
      `select id, slug from public.organizations order by created_at asc limit 1`,
    );
    const orgId = org.rows[0]?.id;
    if (!orgId) throw new Error("nenhuma organização neste banco — rode o seed de credenciais");

    // ── 3. Conta, contato, vínculo e conversa ──────────────────────────────
    const conta = await pool.query<{ id: string }>(
      `insert into public.delivery_accounts
         (organization_id, label, empresa_key_encrypted, cliente_key_encrypted, base_url, mode, limits)
       values ($1, $2,
               public.fn_encrypt_oauth('chave-empresa-sintetica-e2e-nao-e-segredo'),
               public.fn_encrypt_oauth('chave-cliente-sintetica-e2e-nao-e-segredo'),
               'https://api.invalid.test', 'observacao',
               '{"retirada_padrao":"Rua Sintetica do Teste, 100, Centro"}'::jsonb)
       on conflict (organization_id, label) do update set updated_at = now()
       returning id`,
      [orgId, ROTULO_DA_CONTA],
    );
    const contaId = conta.rows[0]!.id;

    const contato = await pool.query<{ id: string }>(
      `with existente as (
         select id from public.contacts
          where organization_id = $1 and phone_e164 = $2 limit 1
       ), novo as (
         insert into public.contacts (organization_id, display_name, phone_e164)
         select $1, $3, $2 where not exists (select 1 from existente)
         returning id
       )
       select id from existente union all select id from novo`,
      [orgId, TELEFONE, CONTATO],
    );
    const contatoId = contato.rows[0]!.id;

    await pool.query(
      `insert into public.delivery_account_contacts (organization_id, account_id, contact_id)
       values ($1, $2, $3) on conflict (account_id, contact_id) do update set revoked_at = null`,
      [orgId, contaId, contatoId],
    );

    const sessao = await pool.query<{ id: string }>(
      `select id from public.channel_sessions where organization_id = $1 order by created_at asc limit 1`,
      [orgId],
    );
    const conversa = await pool.query<{ id: string }>(
      `with existente as (
         select id from public.conversations
          where organization_id = $1 and contact_id = $2 order by created_at desc limit 1
       ), nova as (
         insert into public.conversations (organization_id, contact_id, channel_session_id, status)
         select $1, $2, $3, 'open' where not exists (select 1 from existente)
         returning id
       )
       select id from existente union all select id from nova`,
      [orgId, contatoId, sessao.rows[0]?.id ?? null],
    );
    const conversaId = conversa.rows[0]!.id;

    // ── 4. O pedido em TRANSFERIDO, esperando a Central ────────────────────
    // `seq` sai do contador da conta, como `criarRascunho` faz; o `ref_code`
    // acompanha. Sem código do TEM ENTREGA: é exatamente o que a tela recebe.
    const existente = await pool.query<{ id: string; ref_code: string }>(
      `select id, ref_code from public.delivery_requests
        where organization_id = $1 and account_id = $2 and state = 'TRANSFERIDO'
        order by created_at desc limit 1`,
      [orgId, contaId],
    );
    let refCode = existente.rows[0]?.ref_code;
    if (!refCode) {
      const pedido = await pool.query<{ ref_code: string }>(
        `with s as (
           update public.delivery_accounts set next_seq = next_seq + 1
            where id = $2 returning next_seq
         )
         insert into public.delivery_requests
           (organization_id, account_id, conversation_id, contact_id, seq, ref_code, state,
            payload, payload_hash, quote, confirm_requested_at)
         select $1, $2, $3, $4, s.next_seq, 'SOC-' || lpad(s.next_seq::text, 4, '0'), 'TRANSFERIDO',
                $5::jsonb, 'hash-sintetico-e2e',
                jsonb_build_object('valor_centavos', 100, 'km', '3.800', 'veiculo', 'M',
                                   'cotado_em', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SSOF')),
                now()
           from s
         returning ref_code`,
        [orgId, contaId, conversaId, contatoId, JSON.stringify(PAYLOAD)],
      );
      refCode = pedido.rows[0]!.ref_code;
    }

    console.log(`[seed-e2e-entregas] pronto: ${refCode} em TRANSFERIDO (conta ${ROTULO_DA_CONTA})`);
  } finally {
    await pool.end();
  }
}

void main().catch((erro: unknown) => {
  console.error("[seed-e2e-entregas] falhou:", erro);
  process.exit(1);
});
