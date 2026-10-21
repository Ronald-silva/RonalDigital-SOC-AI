/**
 * O módulo de entregas segue a ADR-0002: o schema mora numa função provisionadora
 * fixa (D2), sem parâmetro e só do service_role (D4), e termina nas rotinas de
 * proteção (D5). O molde cobre forma e efeito; as quatro tabelas têm proteção
 * PRÓPRIA — `delivery_accounts` é server-only (RLS sem policy) e as outras três
 * leem por `tenant_isolation_<tabela>_select` — então o molde confere RLS ligada
 * e `anon` sem privilégio, não a policy ampla `_all`.
 *
 * O comportamento (isolamento, índices, concorrência) é dos outros três arquivos
 * `entregas-*.test.ts`.
 */
import { moldeDeProvisionadora } from "./molde-de-provisionadora";

const TABELAS = [
  "delivery_accounts",
  "delivery_account_contacts",
  "delivery_requests",
  "delivery_api_calls",
];

moldeDeProvisionadora({ modulo: "entregas", tabelas: TABELAS, protecaoPropria: TABELAS });
