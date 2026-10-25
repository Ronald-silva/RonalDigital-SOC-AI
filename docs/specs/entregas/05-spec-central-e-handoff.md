# SPEC-05 — Central e handoff (Jura Express)

Oct 20, 2026 · @Jose Ronald da Silva

Define como a agente entrega um caso à Central da Jura e como o caso volta. Subordinada à SPEC-00.

## 1. Escopo e princípio

A Central não conversa para descobrir o que o cliente quer. Ela recebe o caso pronto, com a ação que precisa tomar, e resolve em um passo. A agente prepara; a Central decide só o que não pode ser automatizado com segurança.

**Cobre:** motivos de handoff e prioridade, o que acompanha cada transferência, a ficha para o painel, a devolução à agente, o horário de atendimento e o que a Central precisa ter pronto antes do Estágio 5.

**Não cobre:** as tools (SPEC-04), o núcleo (SPEC-02) e os critérios de promoção de autonomia (SPEC-07).

**Uma tela, e ela não despacha nada** ([ADR-0008](../../adr/0008-a-central-tem-tela-e-o-codigo-volta-por-ela.md), 24/10/2026). Esta seção dizia *"não se constrói nada de interface"*, e isso valeu até a prova de tela do `SOC-0002` mostrar o trabalho que sobra para a pessoa: ler a conversa do WhatsApp e ir catando endereço, responsável e número de pedido, com o painel aberto do lado e em outra ordem de campos. Hoje existe `/app/entregas` — a fila dos pedidos que esperam, a ficha na ordem medida do painel (referência §7.5.6) com um botão de copiar por campo, e a volta do código que o painel devolveu.

O que **não** mudou: a tela não chama a API em caminho nenhum, não tem tabela de preço, não conhece motoboy e não escolhe rota. Ela transcreve o que a conversa já produziu e registra um fato que a pessoa trouxe. Quem cria a entrega continua sendo a pessoa, no painel do TEM ENTREGA. O "painel de despacho novo" que a SPEC-00 §4 proíbe segue proibido.

O resto do handoff continua sendo o do SOC IA, que já tem silêncio durável da IA, roteamento com rodízio, fila com posição, inbox com cartão de passagem, casos humanos e devolução automática por prazo \[Aud\]. A Central conversa no inbox e cancela e confere no painel do TEM ENTREGA.

## 2. Motivos de handoff

Dez motivos. O código fecha a lista: motivo fora dela é defeito. **Urgente** significa que a Central vê o caso no topo da fila e que há risco de cobrança ou de cliente esperando sem resposta.

| Motivo | Prioridade | O que a Central faz | Estado da solicitação |
| --- | --- | --- | --- |
| `resposta_incerta` | **Urgente** | Procura no painel pelo `ref_code` ou pelos endereços. Se a entrega existe, informa o código; se não, cria ou descarta | `INCERTO` |
| `reclamacao_atraso` | **Urgente** | Liga para o motoboy ou para o cliente. A agente já informou o último status consultado, se havia | Inalterado |
| `criar_no_painel` | Normal | Cria a entrega no painel com a ficha e informa o código na conversa | `TRANSFERIDO` |
| `fora_do_perfil` | Normal | Atende o pedido (várias paradas, retorno, agendamento, utilitário) | `TRANSFERIDO` |
| `cancelamento` | Normal | Cancela no painel e confirma ao cliente | Inalterado |
| `valor_acima_do_teto` | Normal | Aprova e manda a agente seguir, ou recusa | `TRANSFERIDO` |
| `cotacao_indisponivel` | Normal | Cota no painel e segue com o cliente | `TRANSFERIDO` |
| `nao_autorizado` | Normal | Decide se cadastra o número na conta do cliente | Sem solicitação |
| `pedido_de_humano` | Normal | Atende | Inalterado |
| `fora_de_escopo` | Normal | Responde sobre saldo, cobrança, desconto, prazo, foto ou posição do motoboy | Inalterado |

Cada handoff grava o motivo. O ranking de motivos é a medida do que automatizar em seguida (SPEC-07).

## 3. O que acompanha a transferência

Três coisas, sempre escritas pela agente e nunca pelo cliente.

**1. Motivo e prioridade**, da tabela do §2.

**2. Resumo de duas linhas:** o que o cliente quer e o que já foi feito. Uma linha cada, sem repetir a ficha.

**3. Ficha**, quando existe solicitação. Os campos seguem a ordem do formulário Nova Entrega \[Obs\], para a Central copiar sem reinterpretar:

```text
Pedido {n} · Cliente: {empresa} · Contato: {nome}
Moto · sem retorno · imediata
Retirada: {endereço} · responsável: {nome}
Entrega: {endereço} · responsável: {nome}
Nº do pedido: {ref_code} · Observação: {texto}
Valor cotado: R$ {valor} às {hora} · Cliente confirmou às {hora}
```

Regras da ficha:

- Só entra o que está na solicitação. Campo sem valor sai da ficha, em vez de aparecer vazio ou inventado (P-03).
- A linha do valor só aparece se houve cotação, e sempre com a hora.
- A linha de confirmação só aparece se o cliente confirmou, e com a hora da mensagem dele.
- Em `resposta_incerta`, a ficha leva também a hora da tentativa e o `attempt_id`, para a Central achar a entrega no painel.
- A ficha vai na conversa, onde a Central já está. Nome e endereço aparecem para quem atende, mas nunca entram em log, fixture ou lição (P-10).

## 4. Devolução e o código criado pela Central

**Devolução.** A Central responde na própria conversa. A IA fica calada até alguém liberar, e a devolução automática por prazo já existe \[Aud\]. A agente nunca reassume sozinha.

**O código.** Quando a Central cria a entrega no painel (motivos `criar_no_painel` e `resposta_incerta`), o código precisa entrar em `delivery_requests.tem_entrega_cod`. Sem isso a agente não consegue consultar depois, por I-4. Esta era a pendência aberta da SPEC-01 §6.

**Decisão \[Proj\]: a Central informa o código na conversa, em formato fixo, e o código registra.** Desde a ADR-0008 há um segundo caminho para o mesmo fato, e os dois convivem: o botão "Já digitei no painel" de `/app/entregas`, que faz as mesmas validações e grava a mesma coluna. O **implementado hoje é a tela**; o comando abaixo segue especificado e sem código.

- A Central escreve uma mensagem começando por `#codigo {n} {cod}`, onde `{n}` é o número do pedido e `{cod}` o código do TEM ENTREGA. Exemplo: `#codigo 7 1253243`.
- O código valida: a conversa tem a solicitação `{n}`; ela está em `TRANSFERIDO` ou `INCERTO`; `{cod}` não está em uso em outra solicitação da conta; quem escreveu é pessoa da equipe, não o cliente.
- Validado, grava `tem_entrega_cod`, leva a solicitação a `CRIADO` e confirma à Central em uma linha. A partir daí a agente consulta o status normalmente.
- Recusado, responde o motivo à Central e não grava nada.
- A mensagem é um comando da equipe e não é enviada ao cliente.

Pela TELA (implementado, B1): a pessoa escolhe o pedido na fila, confere a ficha e registra o código no campo "Já digitei no painel". As validações são as mesmas e moram num lugar só (`registrarCodigoDoPainel`, em `lib/entregas/central/fila.ts`): a organização entra no WHERE, o estado tem de ser um dos que a tabela de transições permite sair para `CRIADO`, e `tem_entrega_cod is null` garante que o código se escreve uma vez. Código já usado em outro pedido da conta recusa pelo índice único do banco, não por leitura prévia que outra sessão venceria. Quem registrou, quando e com que código fica em `api_audit_log` (`entregas.codigo_registrado`), com `ref_code` e `tem_entrega_cod` e sem nome nem endereço (P-10).

Por que assim: evita tela nova e mantém a Central num lugar só. Alternativa descartada \[Proj\]: a agente perguntar o código, o que gastaria mensagem e dependeria de o cliente não responder antes.

**Entrega que não foi criada:** a Central escreve `#descartar {n}` e a solicitação vai a `ABANDONADO`. Em `INCERTO`, essa é a outra saída.

**\[Hip\]** O formato dos dois comandos é ponto de partida e pode mudar por ADR depois da primeira janela de observação, se a Central errar a digitação com frequência.

## 5. Horário e janela de 24 h

**Horário da Central** é configuração da conta (`limits.horario_da_central`). Fora dele, a agente envia M11, o pedido fica registrado e o handoff entra na fila normalmente. A Central atende quando abre.

**Janela de 24 h.** Nos canais oficiais, mensagem livre só sai dentro da janela, que reabre a cada mensagem do cliente, e template não reabre \[Aud\]. Consequências para a Central:

- Caso urgente precisa de resposta no mesmo dia, ou a conversa fecha e a Central só volta por template.
- Um template aprovado de retomada precisa existir antes do Estágio 5, para casos que passem de 24 h. Quem o cria depende do canal: no Zernio, pela API do parceiro; no Meta Cloud direto, no painel da Meta, porque o SOC IA só espelha \[Aud\].
- `fora_de_escopo` e `cancelamento` recebidos perto do fim da janela são os candidatos mais prováveis a estourar o prazo.

**Intervalo entre mensagens:** 6 s nos canais oficiais \[Aud\]. A Central escreve normalmente; a regra pesa sobre a agente, que responde em mensagem única.

## 6. Pré-requisitos e critérios de aceite

**Antes do Estágio 5, a Jura precisa ter:**

- Pessoas da Central com acesso ao inbox do SOC IA, no papel de atendente. \[NC\] Quantas pessoas, a confirmar com o Sr. Raimundo.
- Horário de atendimento definido e configurado na conta.
- Template de retomada aprovado, para casos que passem de 24 h.
- Combinado de quem acompanha entregas paradas em Solicitado sem motoboy \[Obs\].
- Forma de pagamento cadastrada na Meta, porque sem ela as mensagens de serviço param depois da franquia.

| ID | Critério | Prova |
| --- | --- | --- |
| AC-05-01 | Todo handoff chega à Central com motivo, prioridade, resumo de 2 linhas e, havendo solicitação, ficha | Cenários do Estágio 3 |
| AC-05-02 | Ficha sem campo inventado: campo sem valor não aparece | `lib/entregas/central/ficha.test.ts` ("AC-05-02 — campo sem valor SAI da ficha") |
| AC-05-03 | `resposta_incerta` chega como urgente, com hora da tentativa e `attempt_id` | Cenário de timeout |
| AC-05-04 | Código válido grava `tem_entrega_cod` e leva a `CRIADO` | **Pela tela: `lib/entregas/central/fila.test.ts`.** Pelo comando: sem código ainda |
| AC-05-05 | Recusa código já usado na conta, pedido inexistente e estado errado, cada um com seu motivo | **Pela tela: `lib/entregas/central/fila.test.ts`.** "Remetente que é o cliente" não se aplica à tela, que exige sessão de `agent`+ da organização |
| AC-05-06 | `#descartar {n}` leva a `ABANDONADO` | Teste do comando |
| AC-05-07 | Nenhum comando da Central é enviado ao cliente | Teste de envio |
| AC-05-08 | Depois de `#codigo`, a agente consulta o status daquela entrega normalmente | Cenário de consulta |
| AC-05-09 | Fora do horário: M11 ao cliente e handoff na fila | Cenário de horário |

## 7. Pendências desta spec

| Item | Fecha por |
| --- | --- |
| \[NC\] Quantas pessoas da Central e qual o horário de atendimento | Sr. Raimundo |
| \[NC\] Quem acompanha entregas paradas sem motoboy, e em quanto tempo | Sr. Raimundo |
| \[NC\] Quem cria o template de retomada e com que texto | Depende do canal escolhido |
| \[Hip\] Formato dos comandos `#codigo` e `#descartar` | Primeira janela de observação, por ADR. A tela de entregas cobre o caso do `#codigo` sem depender do formato |
| \[NC\] A hora em que o CLIENTE confirmou não é guardada | A ficha do §3 pede essa linha e `delivery_requests` só tem `confirm_requested_at` (quando o resumo saiu). Aproximar por `updated_at` seria inventar fato (P-03), então a tela mostra o resumo e linka a conversa. Fecha por coluna nova, se alguém provar que a linha é necessária |
| \[NC\] O que `ORIGEM` e `DESTINO` significam no painel | \[Obs\] mostra os dois campos (referência §7.5.6) e não o que cada um espera. A ficha espelha o que `solicitar` manda hoje: `origem` = rótulo da conta, `destino` = responsável da entrega — e por isso `Destino` pode repetir `Responsável` no bloco de entrega. Fecha por observação no painel ou pela Unionsystem |
| \[Hip\] Como o código distingue uma mensagem da equipe de uma do cliente na mesma conversa | SPEC-04, ao implementar o comando |
| \[NC\] Se a Central prefere informar o código pelo inbox ou por outro caminho | Validar com a Central no início do Estágio 5 |
