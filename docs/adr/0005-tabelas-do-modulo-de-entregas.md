# ADR-0005 — Núcleo de entregas (Jura Express): as tabelas nascem por provisionadora, não pelo baseline

- **Status:** aceito em 2026-10-20 pelo autor da spec (opção C da execução do Estágio 1). Os itens da seção "Decisões que a SPEC não cobria" foram tomadas na implementação e **aguardam revisão** antes do Estágio 2.
- **Data:** 2026-10-20
- **Contexto medido em:** branch `feat/entregas-estagio-1`, sobre `origin/main` (maior migration `0654`)
- **Spec que muda:** [`docs/specs/entregas/02-spec-nucleo-de-entregas.md`](../specs/entregas/02-spec-nucleo-de-entregas.md), §2 (primeira frase) e §6
- **Lei que se aplica:** [ADR-0002](0002-tabelas-de-modulo-num-banco-so.md) D2–D5 e [`docs/doctrine/extensoes.md`](../doctrine/extensoes.md), não-negociável 9

---

## O que a SPEC dizia

SPEC-02 §2: _"A migration só cria tabelas novas e é espelhada no apêndice do `baseline.sql`."_

Lida ao pé da letra, isso põe `delivery_accounts`, `delivery_account_contacts`, `delivery_requests` e `delivery_api_calls` no `baseline.sql`, e portanto em **toda** instalação, tenha ou não contratado o módulo.

## O que o repositório mostra

| Fato                                                                                                                                                                                                                                          | Onde                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Módulo oficial com dados próprios **não** põe tabela no baseline para todos; o que entra pela tripla é a função provisionadora                                                                                                                | `docs/doctrine/extensoes.md:111-113`; ADR-0002 D2 |
| Os dois módulos já entregues seguem isso: `fn_honorarios_provisionar()` (0480) e `fn_financeiro_provisionar()` (0619)                                                                                                                         | `supabase/baseline.sql`                           |
| Nenhum gate reprova a tabela posta direto no baseline: `tests/unit/adr-0002-funcao-provisionadora.test.ts:43-44` está fixado nas migrations 0480 e 0485 e confere a _forma_ das provisionadoras que existem, não que todo módulo novo use uma | leitura do arquivo                                |
| A SPEC-00 P-08 diz que a capacidade nasce desligada: é o caso que a ADR-0002 governa                                                                                                                                                          | SPEC-00 §2                                        |

Pôr as tabelas direto no baseline teria passado no CI e violado a doutrina em silêncio.

## Opções

- **A — seguir a ADR e abrir o catálogo agora.** Provisionadora, mais entrada em `lib/modulos/catalogo.ts`. Exige tocar arquivo fora de `supabase/`, `lib/entregas/`, `tests/`, `docs/specs/entregas/` e `.changes/`.
- **B — seguir a SPEC literalmente.** Quatro tabelas no baseline. Viola doutrina aceita; a dívida é paga no Estágio 4, ao instalar o módulo de verdade.
- **C — provisionadora sem entrada no catálogo.** A função entra na tripla; as tabelas só nascem quando um teste a chama. O gatilho de instalação (`CATALOGO_DE_MODULOS`) entra com a SPEC-04.

## Decisão

**C.** `public.fn_entregas_provisionar()` (migration 9001 + apêndice idêntico no baseline, antes da VARREDURA anon). Quem a chama hoje: ninguém. `fn_modulo_instalar` recusa o slug `entregas` enquanto ele não estiver no catálogo, então **nenhuma instalação ganha tabela** com esta versão.

## Consequências medidas

1. **O `update.sh` antigo não pode ver as policies no texto.** O de v1.39.0–v1.63.0 lê o baseline linha a linha e cobra `nome|tabela` de toda `create policy X on public.Y` — de uma tabela que só existe onde o módulo foi instalado, o que pararia a atualização com o CRM fora do ar. Medido em `scripts/conferir-isolamento-do-kit.sh` (3 policies ausentes na primeira versão). Cada `create policy` do corpo ocupa **duas linhas** (#1906), como em honorários.
2. **A função de trigger de mesma organização mora no topo**, não aninhada no corpo: o gate da D4 recorta cada provisionadora até a próxima `create or replace function`, e uma função aninhada escondia o `revoke`/`grant` final. Ela compila sem as tabelas (D7).
3. **Os gates compartilhados provisionam todo módulo do catálogo** e passaram a enxergar este: a prova comportamental de módulo (`PROVA_DE_MODULO`) e a declaração de LGPD exigem entrada para as quatro tabelas. Ver "Invariantes congelados" abaixo.

## Decisões que a SPEC não cobria

| #   | Decisão                                                                                                                                                                                        | Por quê                                                                                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `delivery_requests.conversation_id` é **nulo**, `on delete set null`; `account_id` e `contact_id` são `NO ACTION`; `organization_id` é `cascade`; `delivery_api_calls.request_id` é `set null` | A conversa pode sumir sem levar o registro do pedido; o contato se anonimiza, não se apaga; apagar a organização continua funcionando porque o `NO ACTION` é conferido no fim da instrução                                                                              |
| 2   | `payload` e `payload_hash` são **nuláveis**, e `modulo_secoes_lgpd` declara que anonimizar o contato os zera                                                                                   | O gate `lgpd-modulo-nao-declarado` exige declaração para tabela com FK para `contacts`. O mecanismo grava `NULL`; coluna `not null` faria a anonimização falhar. O hash de um endereço é dicionário pequeno: não fica. **O prazo de retenção segue [NC] (SPEC-02 §6).** |
| 3   | `delivery_account_contacts` fica numa **allowlist** de LGPD com motivo escrito                                                                                                                 | Só guarda o vínculo contato↔conta, sem texto da pessoa; não há coluna para zerar                                                                                                                                                                                        |
| 4   | `ref_code` tem CHECK de **formato** (`^SOC-[0-9]{4,}$`), não de amarração com `seq`                                                                                                            | A SPEC lista `(account_id, ref_code)` como índice próprio (T-05 c); um CHECK ligando os dois o tornaria inalcançável. A amarração mora em `criarRascunho`. Acima de 9999 não trunca (`lpad` truncaria)                                                                  |
| 5   | `tem_entrega_cod` é `text`                                                                                                                                                                     | Tipo [NC] na SPEC; a Unionsystem não o disse                                                                                                                                                                                                                            |
| 6   | `delivery_api_calls.outcome` é nulo em `requested` e obrigatório em `finished` (CHECK)                                                                                                         | Decorre de "nulo em `requested`"                                                                                                                                                                                                                                        |
| 7   | `transicionar` recebe `organizationId` (último argumento) e devolve `null` ao perder a corrida                                                                                                 | O service role ignora a RLS e o CLAUDE.md manda filtrar `organization_id` em todo caminho que o usa; perder a corrida é o desfecho esperado de um SIM duplicado, não erro                                                                                               |
| 8   | `criarRascunho` é **uma instrução** (CTE com o `UPDATE next_seq … RETURNING` e o `INSERT`) e confere conta, conversa e contato contra a mesma organização                                      | Mesma transação sem depender de quem chama; o incremento volta se o INSERT cair                                                                                                                                                                                         |
| 9   | `criarRascunho` **não** confere a autorização do contato na conta                                                                                                                              | É guarda da tool (SPEC-04); aqui só o necessário para T-04 e T-10                                                                                                                                                                                                       |
| 10  | `state` não tem trigger de transição no banco                                                                                                                                                  | A SPEC pede a tabela em TypeScript. **Recomendação:** um UPDATE direto de service role pode pular a tabela; avaliar trigger na SPEC-03                                                                                                                                  |
| 11  | Não há trigger de mesma organização em `delivery_requests` nem em `delivery_api_calls`                                                                                                         | A SPEC só o pede em `delivery_account_contacts`. Escrita é só do service role; `criarRascunho` confere. **Lacuna registrada.**                                                                                                                                          |

## Invariantes congelados editados

`tests/invariants/**` é congelado (`loop/hooks/freeze-invariants.sh`): editar arquivo pré-existente exige `DESKCOMM_GOV_INVARIANTS_EDIT=1` e citar a edição no commit. Foram necessárias duas edições **aditivas** — nenhuma regra enfraquecida, só entradas novas:

1. `tests/invariants/adr-0002-d8-varreduras-com-os-modulos-instalados.test.ts` — `PROVA_DE_MODULO` ganha as quatro tabelas, apontando para `tests/invariants/entregas-isolamento.test.ts`; e a allowlist de LGPD ganha `entregas.delivery_account_contacts`.
2. `tests/invariants/lgpd-modulo-nao-declarado.test.ts` — a mesma entrada na `ALLOWLIST`.

## O que NÃO foi decidido aqui

Retenção e prazo do `payload`; formato de `limits`; como o código criado pela Central chega a `tem_entrega_cod`; entrada no catálogo de módulos. Seguem nas pendências da SPEC-02 §6.
