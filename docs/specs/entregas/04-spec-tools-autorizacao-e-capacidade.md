# SPEC-04 — Tools, autorização e capacidade (Jura Express)

Oct 21, 2026 · @Jose Ronald da Silva

Define as ferramentas que a agente chama, quem pode chamá-las e por qual conta.
É a spec do Estágio 3: o agente passa a saber pedir, cotar e confirmar.
Subordinada à SPEC-00.

## 1. Escopo

**Cobre:** as cinco tools, o contrato de entrada e saída de cada uma, a
autorização contato → conta (F1, I-4), a capacidade por organização (P-08), o
formato de `limits` e os testes do Estágio 3.

**Não cobre:** a conversa e os textos (SPEC-01), tabelas e transições (SPEC-02),
HTTP (SPEC-03), handoff e ficha (SPEC-05), canais (SPEC-06).

**O que esta spec FECHA de outras:** a entrada do módulo em
`CATALOGO_DE_MODULOS`, pendência aberta na SPEC-02 §6 — feita em 21/10/2026, com
o módulo instalado e as tabelas nascidas na instalação local.

## 2. A regra que organiza esta spec

> **O modelo propõe, o código decide** (P-02).

A tool não é um atalho para o banco: ela é uma porta estreita, e cada campo que
ela **não** aceita é uma decisão que o modelo não pode tomar. Nenhuma tool recebe
`organization_id`, `account_id`, `clienteid`, credencial, URL, preço ou estado.
Tudo isso é resolvido no servidor, a partir do contato do turno.

O modelo escolhe o quê (o endereço que o cliente disse). O código escolhe por
quem se cobra, quanto custa e o que vira entrega.

## 3. Autorização: do contato à conta (F1, I-4)

`lib/entregas/autorizacao.ts`, uma função:

```
resolverContaDoContato(db, organizationId, contactId) → ContaDoContato | null
```

- Busca em `delivery_account_contacts` por `(organization_id, contact_id)` com
  `revoked_at is null`, e traz a conta ligada se ela estiver `active`.
- `null` quer dizer **não autorizado**, e não "erro": é o caminho de M8 na
  SPEC-01 §4 — a agente avisa que o número não está cadastrado e transfere.
- A organização entra no WHERE à mão: o service role ignora a RLS.

**O contato vem do turno, nunca do modelo.** `McpContext` já carrega o contato
que a conversa atende \[Aud\], e é dele que a autorização parte. Uma tool que
aceitasse `contact_id` permitiria ao modelo pedir pela conta de outro cliente —
que é exatamente o que I-4 proíbe.

| Situação | Resultado |
| --- | --- |
| Contato sem linha em `delivery_account_contacts` | `null` → M8 + handoff `nao_autorizado` |
| Vínculo com `revoked_at` preenchido | `null` → mesmo caminho |
| Conta `active = false` | `null` → mesmo caminho |
| Contato de OUTRA organização | `null` — o filtro de organização não o alcança |

## 4. Capacidade (P-08)

A capacidade chama-se `entregas` e segue o padrão do `honorarios` \[Aud\]:
declarada em `lib/mcp/tools/catalogo/entregas.ts` com `modulo: "entregas"`, o que
a faz **sumir da tela, do agente publicado e do cliente MCP externo** quando o
módulo não está instalado na instalação — ninguém liga o que não existe.

**Nasce desligada.** Nenhuma organização ganha a capacidade por instalar o
módulo: instalar é ato da instalação, ligar é ato da organização (ADR-0002, D3).

**Pacote:** `atender`, nunca `vender`. Mesmo racional do `honorarios`: `vender`
já consome quase toda a folga do teto de 25 capacidades, e capacidade nova ligada
por ele reduz a vaga de todo outro pacote num agente recém-nascido.

Tool chamada com o módulo não instalado **lança**, com a mensagem apontando a
causa — nunca devolve vazio em silêncio, que o modelo leria como "não há
entregas".

## 5. As cinco tools

Todas: `requiresScope: "mcp:write"` exceto a de consulta; `requiresRole: "agent"`.

### 5.1 `crm_entregas_rascunhar` (F3)

**Todos os campos são opcionais**, inclusive o endereço de entrega.

| Entrada | Tipo | Nota |
| --- | --- | --- |
| `endereco_entrega` | texto, opcional | Rua, número, bairro; cidade e estado assumidos Fortaleza/CE |
| `responsavel_entrega` | texto, opcional | Quem recebe |
| `endereco_coleta` | texto, opcional | Falta → `retirada_padrao` da conta |
| `responsavel_coleta` | texto, opcional | Falta → nome do contato, depois o padrão da conta |
| `observacao` | texto, opcional | |
| `descricao` | texto, opcional | |

⚠️ **Esta spec dizia que `endereco_entrega` e `responsavel_entrega` eram
obrigatórios, e isso contradizia a SPEC-01 F3** — que desenha construção
progressiva: extrai o que o cliente disse, grava, pergunta só o que falta.

Medido em 23/10/2026, na prova de tela: com os dois obrigatórios, um pedido vago
("a coleta será na minha casa e a entrega para um cliente") deixava a tool
**inalcançável**. A agente perguntou os endereços e **nada foi gravado** — o
pedido existia só na conversa, que é exatamente a fragilidade que a Regra Zero do
prompt (SPEC-01 §5) existe para combater: estado em conversa é estado que o
modelo inventa.

O rascunho precisa nascer no banco na PRIMEIRA mensagem, mesmo vazio, para que
`falta` tenha o que responder. Em conflito entre as duas specs, vale a SPEC-01:
ela desenha a conversa, e o contrato da tool serve a ela.

**Saída:** `ref_code`, `seq`, o payload montado e **o que ainda falta**. Campo
faltando não é erro: é a lista que a agente usa para fazer **uma** pergunta
fechada (M4).

**Chamada que não traz novidade não regrava nada.** Com o `payload_hash` igual
ao gravado, `rascunhar` retorna `nada_mudou: true` sem tocar no banco — não
derruba a cotação, não limpa o token e não reverte o estado. Sem essa guarda,
uma chamada sem novidade custava uma cotação perdida, uma chamada a mais à
transportadora e o mesmo resumo enviado duas vezes ao cliente.

I-1 não é afrouxado: as cinco condições comparam o hash GRAVADO com o
RECALCULADO, e payload idêntico quer dizer que o resumo que o cliente leu
continua descrevendo este pedido — que é o que a condição 3 exige.

Cria ou atualiza o rascunho da conversa. Uma em montagem por vez — o índice
parcial do banco recusa a segunda (SPEC-02). Rascunhar sobre um `COTADO` derruba
a cotação e volta a `RASCUNHO` (SPEC-02 §3).

**`veiculo` não é campo de entrada.** O piloto é moto, fixo em código. Deixá-lo
na tool permitiria ao modelo pedir utilitário, que é fora do perfil (SPEC-00 §1).

#### ⭐ A entrada é o DELTA, e o pedido mora no banco

**Campo que a chamada não trouxer fica como está.** O pedido é o payload gravado
com a entrada por cima (`mesclarPedido`, em `lib/entregas/tools/montagem.ts`).
Para trocar um campo, manda-se o valor novo; campo em branco é "o cliente não
disse isto agora", nunca "apague".

⚠️ **Até 25/10/2026 era o contrário, e isso perdia dado do cliente.** A tool
montava o payload a partir da ENTRADA sozinha e o regravava inteiro, confiando
numa frase da própria descrição — *"chame de novo acrescentando o que ele
disse"* — para o modelo reenviar tudo a cada chamada.

O modelo não faz isso. Medido nas **24 chamadas reais** registradas em
`api_audit_log` (4 conversas de WhatsApp): ele manda **só o campo que acabou de
aprender**, um por vez. Cada chamada dessas apagava a anterior.

Os quatro campos de `OBRIGATORIOS` se recuperavam por acidente, porque `falta`
reclamava até o modelo reenviar tudo — ao custo de uma ida e volta e de perguntar
ao cliente o que ele já havia respondido. `observacao`, `descricao` e todo campo
que o padrão da conta completa **não aparecem em `falta`**: a perda deles era
silenciosa, e o `endereco_coleta` não ficava vazio — ele voltava para o
`retirada_padrao` da conta, com `falta: []` e `pronto_para_cotar: true`. O pedido
seguia para a Central afirmando um endereço de coleta que o cliente não pediu.

É a Regra Zero (SPEC-01 §5) aplicada ao servidor: o rascunho mora no banco
justamente porque estado em conversa é estado que o modelo inventa — e exigir o
reenvio devolvia a ele a guarda do estado. Medição e sabotagem em
`evidence/c1-corrigir-sem-perder/`.

### 5.2 `crm_entregas_cotar` (F4)

**Entrada: nenhuma.** A cotação usa os endereços do rascunho da conversa. Aceitar
endereço aqui permitiria cotar um e criar outro.

**Saída:** valor em centavos do veículo do piloto, `km`, hora da cotação. Ou a
recusa, com motivo.

- Endereços incompletos → recusa antes de chamar a API.
- **Janela de confirmação ABERTA → recusa `resumo_ja_enviado`, sem chamar a
  API.** Enquanto o cliente não responde, a cotação fica CONGELADA: o resumo que
  ele leu afirma um valor, e é esse que o SIM autoriza. Recotar por baixo dele
  trocaria a cotação sem o cliente saber, e I-1 (condição 4) passaria a recusar
  com `resumo_nao_saiu` — que manda "envie o resumo antes" — enquanto
  `pedir_confirmacao` responde "não reenvie, espere o cliente". Dois conselhos
  opostos, que é um laço. Vencida a janela, volta a ser cotável.
- `km = 0` → **endereço não localizado** (SPEC-03 §7), M4 pedindo o endereço de
  novo, nunca um preço.
- Falha da API → M12 + handoff `cotacao_indisponivel`.
- Valor acima de `valor_maximo_centavos` → grava a cotação, **não** pede
  confirmação, M10 + handoff `valor_acima_do_teto`.

### 5.3 `crm_entregas_pedir_confirmacao` (F5)

**Entrada: nenhuma.** Monta o resumo M1 a partir do que está gravado.

Exige `COTADO`, cotação válida e dentro do teto.

#### ⭐ E `AGUARDANDO_CONFIRMACAO` tem caminho próprio

⚠️ **Até 25/10/2026 não tinha, e isso era uma armadilha com laço medido.** A
guarda era `if (state !== "COTADO") → "o pedido ainda não foi cotado"`. Num
pedido em `AGUARDANDO_CONFIRMACAO` essa frase é **falsa** — a cotação está lá —
e ela manda o modelo ao `cotar`, que só transiciona a partir de `RASCUNHO`.
Laço fechado, e cada volta queima uma chamada REAL à transportadora.

**Observado duas vezes em conversas reais** (`api_audit_log`, 23/10
22:10:24–22:10:30 e 22:30:53–22:31:00). As duas saídas foram o modelo chamar
`rascunhar`, cuja reversão de estado era a única porta — aberta por acaso, não
por desenho.

Hoje:

| Estado | Resposta |
| --- | --- |
| `RASCUNHO` | `sem_cotacao` — ali a frase é verdadeira |
| `COTADO` | abre a janela (o caminho normal) |
| `AGUARDANDO_CONFIRMACAO`, janela **aberta** | `resumo_ja_enviado`: espere a resposta e chame `confirmar`. Sem transição, sem chamada à API — reabrir reiniciaria os 10 minutos de I-1 sobre algo que o cliente já leu |
| `AGUARDANDO_CONFIRMACAO`, janela **vencida** | volta a `COTADO` e reabre — a transição que a SPEC-02 §3 já previa |

Medição, controle e sabotagem em `evidence/c1b-aguardando-confirmacao/`. Grava `confirm_requested_at` e
`confirm_expires_at` (10 min) e o `payload_hash` do momento.

**Saída:** o texto do resumo, com código do pedido e valor — os dois campos que
I-1 confere depois.

### 5.4 `crm_entregas_confirmar` (F6)

| Entrada | Tipo | Nota |
| --- | --- | --- |
| `mensagem_do_cliente` | texto | A última mensagem, **crua** |

**O código decide se aquilo é um SIM**, pelo léxico da SPEC-01 §5 — não o modelo.
Entregar essa decisão ao modelo faria "acho que sim" virar entrega criada.

As cinco condições de I-1, validadas em código, **todas**:

1. Estado é `AGUARDANDO_CONFIRMACAO`.
2. O token não expirou (10 min).
3. O `payload_hash` recalculado é igual ao do resumo.
4. Existe mensagem enviada após o pedido de confirmação, com código e valor.
5. Existe mensagem recebida depois dela, e ela é um SIM pelo léxico.

**Conta em `observacao`:** não chama a API. Vai a `TRANSFERIDO` com a ficha,
motivo `criar_no_painel`, e M3. É o padrão de toda conta nova (P-08).

**Conta em `real`:** `CONFIRMADO` → `ENVIANDO` (atômico, I-2) → `solicitar`, uma
vez (I-3) → `CRIADO` com o código, ou `INCERTO` com M9 e handoff urgente.

### 5.5 `crm_entregas_consultar` (F7)

| Entrada | Tipo | Nota |
| --- | --- | --- |
| `pedido` | texto, opcional | O número do pedido (`7`) ou o código do TEM ENTREGA |

Sem `pedido`, lista as mais recentes da conta (até 5 \[Hip\]).

**Só entregas da conta do contato** (I-4). Código de outra conta: recusa **sem
revelar que ele existe** — "não achei esse pedido na sua conta" responde o mesmo
para código inexistente e para código alheio.

**Status não é traduzido** enquanto a tabela código → texto estiver vazia
(SPEC-03 §7, I-5). A saída traz o status cru para o registro e, para o cliente, o
`descstatus` que a API escreveu (referência §7.6.1).

**Sem status não se promete nada.** Até 25/10/2026 a tool mandava o modelo dizer
*"a Central confirma"* em cinco pontos — pedido sem código, API fora do ar,
resposta ilegível, `descstatus` ausente e a lista inteira. O prompt do agente
proíbe essa frase POR NOME (*"NÃO EXISTE nenhum processo rodando por trás desta
conversa"*), e a tool venceu o prompt, como sempre vence: medido pela tela, um
pedido **`ABANDONADO`** foi narrado ao cliente como *"a Central ainda está
confirmando… assim que tiver novidade, te aviso"*.

Hoje cada estado tem a sua frase, e a Central só é citada em `TRANSFERIDO` e
`INCERTO` — os dois em que existe mesmo uma pessoa com a ficha na mão. Regra pura
e cercada em `lib/entregas/tools/situacao-sem-codigo.ts`; prova em
`evidence/b2-andamento-da-entrega/`.

## 6. `limits` da conta, com Zod

`delivery_accounts.limits` é jsonb e por isso precisa de esquema em código — a
doutrina do repositório proíbe `jsonb` lido por caminho direto sem esquema
central. Fecha a pendência \[NC\] da SPEC-02 §6.

| Chave | Tipo | Padrão | Para quê |
| --- | --- | --- | --- |
| `retirada_padrao` | texto | ausente | Preenche `endereco_coleta` |
| `responsavel_coleta_padrao` | texto | ausente | Preenche `responsavel_coleta` |
| `valor_maximo_centavos` | inteiro > 0 | ausente = sem teto | Acima dele, transfere |
| `horario_da_central` | `{ inicio, fim }` `HH:MM` | ausente = sempre | Fora dele, M11 |
| `veiculos_permitidos` | lista de `M`/`U` | `["M"]` | Piloto: só moto |

**Campo desconhecido não derruba a conta**: o esquema ignora o que não conhece.
Um clone com chave a mais continua operando — derrubar a conta por isso
transformaria configuração extra em indisponibilidade.

## 7. Testes do Estágio 3

| ID | Teste | Prova |
| --- | --- | --- |
| T-40 | Contato sem vínculo, vínculo revogado e conta inativa: os três dão `null` | F1 |
| T-41 | Contato da organização B não resolve a conta da organização A | **I-4** |
| T-42 | Nenhuma tool aceita `organization_id`, `account_id`, `contact_id` ou credencial | **P-02** |
| T-43 | `rascunhar` sem endereço completo devolve o que falta, e não erro | F3 |
| T-44 | Segunda montagem na mesma conversa é recusada | SPEC-02 |
| T-45 | `cotar` com `km = 0` não devolve preço e pede o endereço | SPEC-03 §7 |
| T-46 | `cotar` acima do teto não pede confirmação | §5.2 |
| T-47 | `confirmar` com cada uma das cinco condições de I-1 falhando: recusa | **I-1** |
| T-48 | "acho que sim" não é SIM; "sim" é | §5.4 |
| T-49 | Dois SIM seguidos criam **uma** entrega | **I-2** |
| T-50 | Conta em `observacao`: SIM não chama a API e gera ficha | **P-08** |
| T-51 | `consultar` de código de outra conta responde igual a código inexistente | **I-4** |
| T-52 | Nenhum status vira frase ao cliente | **I-5** |
| T-53 | `limits` com chave desconhecida não derruba a conta | §6 |
| T-54 | Tool com o módulo não instalado lança com a causa | §4 |

## 8. Pendências desta spec

| Item | Fecha por |
| --- | --- |
| \[NC\] Campos obrigatórios reais de `solicitar`, e `origem`/`destino` | Teste C3, com a conta da Jura |
| \[NC\] `data_entrega`/`hora_entrega` para entrega imediata | Unionsystem, pergunta 2 |
| \[Hip\] Léxico do SIM | Observação (Estágio 5), por ADR |
| \[Hip\] Limite de 5 em "minhas entregas" | Aprovação do dono do projeto |
| \[NC\] Se a conta de teste da Jura aciona despacho real | Jura, antes de qualquer `solicitar` |
