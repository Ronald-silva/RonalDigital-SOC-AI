/**
 * Apoio dos invariantes do módulo de entregas (SPEC-02, Estágio 1).
 *
 * Não é `*.test.ts` de propósito: o include de `vitest.db.config.ts` só pega os
 * arquivos de teste, e este é a infraestrutura que eles dividem (mesmo desenho de
 * `molde-de-provisionadora.ts`).
 *
 * DADOS SINTÉTICOS (SPEC-00 P-10): nenhum nome, endereço ou credencial real. As
 * "chaves" abaixo são texto óbvio de teste e só existem para provar que a coluna
 * guarda bytes cifrados (T-13).
 */
import { spawn } from "node:child_process";

import { GOV_ORG, GOV_SESSION, seedGov, sql } from "./gov-helpers";

export const ORG_A = GOV_ORG;
export const ORG_B = "e17e0000-0000-4000-8000-00000000000b";
export const USER_B = "e17e0000-1111-4000-8000-00000000000b";
export const SESSAO_B = "e17e0000-2222-4000-8000-00000000000b";
// Os ids de B ficam FORA da faixa de `contatoDe`/`conversaDe` (hex 01..ff pelo número): 0x0b colidia.
export const CONTATO_B = "e17e0000-3333-4000-8000-0000000000f0";
export const CONVERSA_B = "e17e0000-4444-4000-8000-0000000000f0";
export const CONTA_A = "e17e0000-5555-4000-8000-00000000000a";
export const CONTA_A2 = "e17e0000-5555-4000-8000-0000000000a2";
export const CONTA_B = "e17e0000-5555-4000-8000-00000000000b";

export const SEGREDO_EMPRESA = "chave-empresa-sintetica-nao-e-segredo-t13";
export const SEGREDO_CLIENTE = "chave-cliente-sintetica-nao-e-segredo-t13";

const hex2 = (n: number) => n.toString(16).padStart(2, "0");
/** Contatos 1..24 da organização A (todos do próprio teste, nenhum do seedGov). Cada caso usa a sua faixa, para uma conversa em montagem de um não travar o outro. */
export const contatoDe = (n: number) => `e17e0000-3333-4000-8000-0000000000${hex2(n)}`;
/** Conversas 1..24 da organização A, uma por contato. */
export const conversaDe = (n: number) => `e17e0000-4444-4000-8000-0000000000${hex2(n)}`;

const TABELAS = [
  "delivery_accounts",
  "delivery_account_contacts",
  "delivery_requests",
  "delivery_api_calls",
] as const;
export const TABELAS_DO_MODULO = TABELAS;

/** Instala o módulo neste banco (cada arquivo recebe um clone novo do molde). */
export function provisionar(): void {
  sql(`
    insert into private.app_secrets (name, value)
    values ('nuvemshop_oauth_key', 'chave-sintetica-do-invariante-com-32-mais-chars')
    on conflict (name) do nothing;
    select public.fn_entregas_provisionar();
  `);
}

/** Duas organizações, contatos, conversas e uma conta por organização (A também tem uma segunda). */
export function semear(): void {
  provisionar();
  seedGov();

  const contatosA = Array.from({ length: 24 }, (_, i) => i + 1)
    .map(
      (n) => `insert into public.contacts (id, organization_id, display_name)
              values ('${contatoDe(n)}', '${ORG_A}', 'Contato sintetico ${n}') on conflict do nothing;
              insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
              values ('${conversaDe(n)}', '${ORG_A}', '${contatoDe(n)}', '${GOV_SESSION}', 'open') on conflict do nothing;`,
    )
    .join("\n");

  sql(`
    insert into auth.users (id, email) values ('${USER_B}', 'entregas-b@invariant.test') on conflict (id) do nothing;
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG_B}', 'entregas-inv-b', 'Entregas B', 'Entregas B') on conflict (id) do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${USER_B}', '${ORG_B}', 'agent', now()) on conflict do nothing;
    do $e$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${SESSAO_B}', '${ORG_B}', 'entregas-inv-b', '\\x00'::bytea);
    exception when unique_violation then null; end $e$;
    insert into public.contacts (id, organization_id, display_name)
      values ('${CONTATO_B}', '${ORG_B}', 'Contato sintetico B') on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${CONVERSA_B}', '${ORG_B}', '${CONTATO_B}', '${SESSAO_B}', 'open') on conflict do nothing;
    ${contatosA}
    insert into public.delivery_accounts
      (id, organization_id, label, empresa_key_encrypted, cliente_key_encrypted, base_url)
    values
      ('${CONTA_A}',  '${ORG_A}', 'conta-a',  public.fn_encrypt_oauth('${SEGREDO_EMPRESA}'), public.fn_encrypt_oauth('${SEGREDO_CLIENTE}'), 'https://api.invalid.test'),
      ('${CONTA_A2}', '${ORG_A}', 'conta-a2', public.fn_encrypt_oauth('${SEGREDO_EMPRESA}'), public.fn_encrypt_oauth('${SEGREDO_CLIENTE}'), 'https://api.invalid.test'),
      ('${CONTA_B}',  '${ORG_B}', 'conta-b',  public.fn_encrypt_oauth('${SEGREDO_EMPRESA}'), public.fn_encrypt_oauth('${SEGREDO_CLIENTE}'), 'https://api.invalid.test')
    on conflict do nothing;
  `);
}

export interface SolicitacaoSql {
  readonly id?: string;
  readonly org?: string;
  readonly conta?: string;
  readonly conversa?: string;
  readonly contato?: string;
  readonly seq: number;
  readonly estado?: string;
  readonly refCode?: string;
  readonly cod?: string | null;
}

/** Um INSERT direto (papel postgres) — o que a lib faz por `criarRascunho`, sem a lib. */
export function inserirSolicitacao(o: SolicitacaoSql): string {
  const ref = o.refCode ?? `SOC-${String(o.seq).padStart(4, "0")}`;
  const cod = o.cod === undefined || o.cod === null ? "null" : `'${o.cod}'`;
  const id = o.id ? `'${o.id}'` : "gen_random_uuid()";
  return `insert into public.delivery_requests
    (id, organization_id, account_id, conversation_id, contact_id, seq, ref_code, state, payload, payload_hash, tem_entrega_cod)
    values (${id}, '${o.org ?? ORG_A}', '${o.conta ?? CONTA_A}', '${o.conversa ?? conversaDe(1)}',
            '${o.contato ?? contatoDe(1)}', ${o.seq}, '${ref}', '${o.estado ?? "RASCUNHO"}',
            '{"veiculo":"moto"}'::jsonb, 'hash-sintetico-${o.seq}', ${cod});`;
}

/** Roda e devolve a mensagem de erro (stderr), ou `null` se passou. */
export function tentar(script: string): string | null {
  try {
    sql(script);
    return null;
  } catch (e) {
    return String((e as { stderr?: string }).stderr ?? e);
  }
}

/** Como `papel` (com o JWT de `userId`, se houver). Devolve o erro ou `null`. */
export function comoPapel(
  papel: "anon" | "authenticated" | "service_role",
  userId: string | null,
  statement: string,
): string | null {
  const jwt = userId
    ? `select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);`
    : "";
  return tentar(`set role ${papel}; ${jwt} ${statement}`);
}

/** O número que um SELECT count(*) devolve, no papel dado. */
export function contarComo(
  papel: "anon" | "authenticated" | "service_role" | "postgres",
  userId: string | null,
  consulta: string,
): number {
  const jwt = userId
    ? `select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);`
    : "";
  const out = sql(`${papel === "postgres" ? "" : `set role ${papel};`} ${jwt} ${consulta}`);
  const ultima = out.split("\n").at(-1) ?? "";
  if (!/^\d+$/.test(ultima)) throw new Error(`saída inesperada do psql: ${out}`);
  return Number(ultima);
}

/* ── lado assíncrono: concorrência de verdade e o adaptador Queryable ─────────── */

const container = process.env.TEST_DB_CONTAINER;

/** psql num processo próprio — duas chamadas simultâneas são duas SESSÕES de verdade. */
export function psqlAsync(script: string, csv = false): Promise<string> {
  if (!container) throw new Error("TEST_DB_CONTAINER não definido — rode por `pnpm test:db`");
  return new Promise((resolve, reject) => {
    const args = [
      "exec",
      "-i",
      container,
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      csv ? "--csv" : "-tA",
      "-f",
      "-",
    ];
    const p = spawn("docker", args);
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) =>
      code === 0
        ? resolve(out)
        : reject(Object.assign(new Error(err || `psql saiu com ${code}`), { stderr: err })),
    );
    p.stdin.end(script);
  });
}

function literal(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("número não finito no parâmetro");
    return String(v);
  }
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** CSV RFC 4180: cabeçalho + linhas, campos entre aspas com vírgula, quebra de linha e aspas duplicadas. */
export function lerCsv(texto: string): Array<Record<string, string>> {
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") {
      linha.push(campo);
      campo = "";
    } else if (c === "\n") {
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = "";
    } else if (c !== "\r") campo += c;
  }
  if (campo !== "" || linha.length > 0) {
    linha.push(campo);
    linhas.push(linha);
  }
  const [cab, ...resto] = linhas;
  if (!cab) return [];
  return resto.map((r) => Object.fromEntries(cab.map((nome, i) => [nome, r[i] ?? ""])));
}

/** O que `lib/entregas` pede do banco: um `query(text, values)` com os `$n` do driver `pg`. */
export function dbDeTeste() {
  return {
    async query(texto: string, valores: unknown[] = []) {
      const final = texto.replace(/\$(\d+)/g, (_, n: string) => literal(valores[Number(n) - 1]));
      const rows = lerCsv(await psqlAsync(final, true));
      return { rows, rowCount: rows.length };
    },
  };
}
