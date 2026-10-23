# Prova em par — módulo de entregas, 23/10/2026

Item 12 do Definition of Done, e a emenda da prova em par
([`docs/doctrine/prova-em-par.md`](../../docs/doctrine/prova-em-par.md)):
o caso de aceite que atravessa o agente vem **em par** com a medição direta da
ferramenta, com o mesmo texto cru. Só conta como prova quando os dois concordam.

Ambiente: instalação local, módulo instalado por `/admin/modulos`, conta da Jura
em modo `observacao`, canal WhatsApp `WORKING`, agente "Jura Express (teste)"
publicada com as 5 capacidades.

## O par, e por que ele existe

| Lado | Resultado |
| --- | --- |
| **Pela tela** (WhatsApp → agente) | A agente respondeu, com tom e conteúdo plausíveis |
| **Pela ferramenta** (chamada direta) | **Zero** solicitações, **zero** chamadas à API |

**Os dois discordaram — e o verde da tela era falso.** A agente não tinha
ferramenta nenhuma e conversou assim mesmo: *"ainda estou aguardando a Central
confirmar o valor"* era invenção, porque consulta nenhuma havia acontecido.

Quem olhasse só a conversa teria declarado o módulo funcionando.

## Causa 1 — a imagem em execução era anterior às tools

| Artefato | Horário |
| --- | --- |
| Imagem do worker | 21/10 **00:00** |
| Commit das três primeiras tools | 21/10 **01:40** |
| Commit do `consultar` com `descstatus` | 21/10 **09:00** |

Medido dentro do contêiner: `lib/mcp/tools/entregas.ts` **não existia**, e o
`modulos.ts` dali tinha **zero** ocorrências de `entregas`.

O módulo falhou **fechado**: nada montado, nada chamado, nada cobrado.

## Causa 2 — `status = 'open'` nunca alcança a conversa do agente

Com a imagem nova, os logs provaram que as tools CHEGAM ao modelo:

```
"tools MCP da tela montadas no turno"
mcp_tool_ids: [crm_entregas_rascunhar, crm_entregas_cotar,
               crm_entregas_pedir_confirmacao, crm_entregas_confirmar,
               crm_entregas_consultar, crm_search_contacts, crm_get_contact]
"mcp_tools_no_turno": 7
```

E a chamada direta expôs o defeito: `conversaAbertaDoContato` filtrava
`status = 'open'`, mas a conversa em que o agente atende tem status
**`ai_handling`** — o estado que o próprio turno produz. A tool devolvia
`sem_conversa_aberta` em **100% das conversas reais**.

**Os 260 casos de unidade estavam verdes.** Todos usavam banco de mentira que
devolvia a linha sem olhar o status: o fake implementava a regra sob teste.
É a mesma lição já paga em `lib/entregas/autorizacao.test.ts`, agora numa
propriedade diferente.

Conserto: o idioma do próprio produto — `["open","pending","claimed","ai_handling"]`,
o mesmo conjunto de `lib/routing/eligibility.ts`, `lib/escalacao/retomada.ts`,
`devolucao-automatica.ts` e `lib/leads/radar-de-risco.ts`. Guardado por
`tests/invariants/entregas-conversa-viva.test.ts`, contra Postgres.

## Depois do conserto: a cadeia inteira, contra o sistema real da Jura

```
### rascunhar
{ "pedido": 1, "ref_code": "SOC-0001", "veiculo": "M",
  "falta": ["endereco_coleta"], "pronto_para_cotar": false }
```

O responsável da coleta foi preenchido com o nome do contato — campo que a
SPEC-01 §3 diz que nunca se pergunta. O que faltou foi devolvido como lista, e
virou pergunta, não erro.

```
### cotar (com o pedido incompleto)
{ "motivo": "pedido_incompleto", "falta": ["endereco_coleta"] }
```

**Recusou antes de gastar a chamada** — não cotou endereço vazio.

```
### cotar (pedido completo, API REAL)
{ "pedido": 1, "valor_centavos": 100, "km": 1.0193662519985,
  "acima_do_teto": false, "proximo_passo": "pedir_confirmacao" }
```

`km` é a distância verdadeira entre os dois endereços. O valor de R$ 1,00 é a
divergência conhecida da [ADR-0007](../../docs/adr/0007-a-cotacao-e-a-cobranca-divergem.md),
não defeito do módulo.

### O registro, e a credencial

```
20:25:48 | consultar_valores | requested | -  | http=-   | -ms
20:25:49 | consultar_valores | finished  | ok | http=200 | 999ms
```

As duas fases, na ordem certa: `requested` **antes** da chamada.

Busca por qualquer pedaço das duas chaves em `response_redacted` e
`request_hash`: **nenhuma ocorrência**. A redação de P-10 funciona contra a
resposta real.

## O que esta prova NÃO cobre

- **`confirmar` não foi exercitado pela ponta**: a conta está em `observacao`, e
  nesse modo ele não chama `solicitar` por projeto (P-08). Criar entrega de
  verdade gasta saldo real e põe motoboy na rua — depende de combinar com a Jura.
- **A conversa pela tela ainda não refez o caminho completo** depois do conserto:
  o histórico dela carrega as invenções de quando a agente não tinha ferramenta,
  e o modelo segue a própria história. Uma conversa nova é o próximo passo.
