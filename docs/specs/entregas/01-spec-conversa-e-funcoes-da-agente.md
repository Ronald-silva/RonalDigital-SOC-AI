# SPEC-01 — Conversa e funções da agente (Jura Express)

Oct 20, 2026 · @Jose Ronald da Silva

Define o que a agente faz, pergunta e diz para pedir, cotar, confirmar e acompanhar entregas pelo WhatsApp com o mínimo de mensagens. Subordinada à SPEC-00.

## 1. Objetivo e experiência

A agente é a atendente de WhatsApp da Jura para clientes empresariais autorizados. Ela recebe o pedido por conversa, mostra o valor oficial, pede um SIM e devolve o código da entrega. Tudo fora desse caminho vai para a Central.

**Meta:** melhor caso de 2 mensagens do cliente (pedido e SIM); no máximo 3 por pedido. A agente só pergunta o que é indispensável. O resto vem do texto do cliente, do cadastro do contato ou do padrão da conta. O resumo com o valor faz três trabalhos de uma vez: confirma o endereço, mostra o preço oficial e pede a autorização.

**Conversa de referência**

**Cliente:** Moto da loja pra Rua B, 200, Meireles. Quem recebe é o João

**Agente:** Pedido 7 · moto, imediata. Retirada: Rua A, 100, Aldeota · Ana. Entrega: Rua B, 200, Meireles, Fortaleza · João. Valor: R$ XX,XX (cotado agora). Gera cobrança. Responda SIM para chamar o motoboy.

**Cliente:** sim

**Agente:** Solicitado. Código 1253243. Para acompanhar, pergunte "status do 7".

## 2. Funções da agente

Nove funções. F3 a F7 usam as tools do módulo (SPEC-04); F8 e F9 usam o handoff nativo do SOC IA \[Aud\].

| ID | Função | Regra | Quem garante | Limite |
| --- | --- | --- | --- | --- |
| F1 | Reconhecer o cliente | Identifica empresa e conta pelo número do contato. Número desconhecido ou revogado não faz pedido: transfere | Código: tabela contato ↔ conta |  |
| F2 | Entender o pedido | Lê texto e áudio. Rajada de mensagens vira um só pedido. Pino de localização: pede o endereço escrito | Transcrição e debounce do SOC IA \[Aud\] | O pino não vira endereço |
| F3 | Montar o pedido | Extrai retirada, destino, responsáveis e observação, preenche o resto com o padrão da conta e pergunta só o que falta. Várias entregas em sequência, uma em montagem por vez | Código: rascunho em `delivery_requests`; tool `rascunhar` | Várias paradas vão à Central |
| F4 | Cotar | Pede o valor ao TEM ENTREGA com os endereços do rascunho e informa só o que voltou | API `consultar_valores`; tool `cotar` | Sem cotação, não mostra preço |
| F5 | Pedir confirmação | Envia o resumo com valor e aviso de cobrança e espera o SIM | Código valida I-1; tool `pedir_confirmacao` | Resumo e SIM nunca no mesmo turno |
| F6 | Criar a entrega | Chama `solicitar` uma única vez e devolve o código. Na conta em observação não chama a API: transfere com a ficha | Código: I-2 e I-3; tool `confirmar`; `mode` da conta | Nunca reenvia |
| F7 | Consultar andamento | Responde o status das entregas da conta, com a hora da consulta | API `consultar`; I-4 e I-5; tool `consultar` | Só estados comprovados |
| F8 | Transferir para a Central | Passa com motivo, prioridade, resumo de 2 linhas e ficha, e avisa o cliente | Handoff nativo do SOC IA \[Aud\] |  |
| F9 | Tratar resposta incerta | Se a criação falhar sem resposta clara, avisa que vai confirmar e transfere como urgente. Não tenta de novo | Código: estado `INCERTO` (I-3) | A Central confere pelo `ref_code` |

## 3. Dados do pedido e padrões por conta

&#91;Doc\] A API marca como opcionais só `descricao`, `notas`, `observacao` e `motoboy`, e não declara os demais como obrigatórios. Até o teste C3 medir os obrigatórios reais, o módulo trata como obrigatórios os campos usados nos exemplos. Endereço completo é rua, número, bairro, cidade e estado \[Doc\].

| Campo da API | Obrigatório | De onde vem | Quando pergunta |
| --- | --- | --- | --- |
| `endereco_entrega` | Sim | Texto ou áudio do cliente | Só a parte que falta, em pergunta fechada: "Rua B, 200: é no Meireles?" |
| `responsavel_entrega` | Sim | Texto do cliente | "Quem recebe?" |
| `endereco_coleta` | Sim | Padrão da conta, ou o endereço que o cliente citar | Só se a conta não tiver retirada padrão |
| `responsavel_coleta` | Sim | Nome do contato que escreve, ou padrão da conta | Nunca. Aparece no resumo para correção |
| `veiculo` | Sim | Fixo `M` (moto) no piloto | Nunca |
| `origem` e `destino` | \[Hip\] Sim | Nome da conta (origem); nome do recebedor ou do estabelecimento citado (destino). Validar em C3 | Nunca |
| `data_entrega` e `hora_entrega` | \[NC\] | Valor para entrega imediata a definir (pergunta 2 à Unionsystem) | Nunca |
| `notas` | Não | `ref_code` do SOC IA (ex.: SOC-0007), usado para reconciliar \[Hip\] | Nunca |
| `observacao` | Não | Texto do cliente (ex.: frágil, ligar ao chegar) | Nunca |
| `descricao` | Não | Vazio, ou o que o cliente disser da mercadoria | Nunca |
| `motoboy` | Não | Não usado no piloto | Nunca |

Cidade e estado assumidos: Fortaleza/CE, a menos que o texto diga outro. Se faltar número ou bairro, a agente pergunta antes de cotar.

**Padrões por conta** (configuração em `delivery_accounts`, sem tabela nova)

| Padrão | Para quê |
| --- | --- |
| `retirada_padrao` | Preenche `endereco_coleta` |
| `responsavel_coleta_padrao` | Preenche `responsavel_coleta` quando o contato não serve |
| `valor_maximo_centavos` | Acima dele, a agente cota, informa e transfere para aprovação |
| `horario_da_central` | Fora dele, a agente registra o pedido e avisa o cliente (§6) |
| `veiculos_permitidos` | Piloto: só moto |
| `mode` | `observacao` (padrão) ou `real` |

## 4. Mensagens-modelo

Tom: curto, direto, sem saudação repetida e sem menu. O **resumo (M1)** tem estrutura fixa: o código confere que ele contém o código do pedido e o valor (I-1) e a Central copia os campos para o painel. As demais mensagens podem variar de palavras, mas não de fatos.

**M1. Resumo e pedido de confirmação**

```text
Pedido {n} · moto, imediata
Retirada: {endereço de coleta} · {responsável da coleta}
Entrega: {endereço de entrega} · {responsável da entrega}
Observação: {texto, se houver}
Valor: R$ {valor} (cotado às {hora}). Gera cobrança.
Responda SIM para chamar o motoboy.
```

| ID | Quando | Texto |
| --- | --- | --- |
| M2 | Entrega criada (conta em `real`) | "Solicitado. Código {cod}. Para acompanhar, pergunte 'status do {n}'." |
| M3 | SIM em conta `observacao` | "Anotado. A Central vai criar a entrega e te avisa com o código." |
| M4 | Dado faltando | Uma pergunta fechada: "{rua, número}: é no {bairro}?", "Quem recebe?" ou "Qual o endereço de retirada?" |
| M5 | Correção após o resumo | "Atualizei {campo}. Novo valor: R$ {valor}." seguido do M1 completo |
| M6 | SIM depois de 10 min | "Já passaram mais de 10 minutos, então consultei o valor de novo." seguido do M1 completo |
| M7 | Pedido fora do perfil | "Esse pedido ({motivo curto}) é atendido pela Central. Já passei os detalhes e eles respondem em seguida." |
| M8 | Número não autorizado | "Este número ainda não está cadastrado para pedir entregas. Avisei a Central para verificar." |
| M9 | Resposta incerta ao criar | "Não consegui confirmar se a entrega foi criada. Não vou tentar de novo para não duplicar. A Central está verificando e responde em seguida." |
| M10 | Valor acima do teto da conta | "O valor desta entrega (R$ {valor}) precisa de aprovação da Central. Já enviei o pedido." |
| M11 | Fora do horário da Central | "A Central atende {horário}. Registrei seu pedido e ele será tratado assim que abrir." |
| M12 | Cotação indisponível | "Não consegui consultar o valor agora. Vou pedir para a Central te ajudar." |
| M13 | Cancelamento, reclamação ou atraso | "Entendi. Vou passar para a Central resolver isso com você." |

## 5. Perguntas, correções e confirmação

**Regras de pergunta**

1. Uma pergunta por mensagem, fechada e com a proposta do que provavelmente é.
2. Nunca pergunta o que já tem: do texto, do contato ou do padrão da conta.
3. Sem saudação repetida e sem menu. Cada resposta é uma única mensagem, porque os canais oficiais impõem intervalo mínimo de 6 s entre mensagens \[Aud\]; o agente de entregas roda com a divisão de mensagens desligada.
4. Rajada de mensagens ou áudios seguidos vira um só pedido \[Aud\].
5. Áudio segue o mesmo fluxo. O resumo em texto protege contra erro de transcrição.
6. Pino de localização: "Recebi sua localização. Me mande o endereço escrito (rua, número e bairro) para eu cotar." O pino nunca vira endereço.

**Regra Zero do prompt** \[Obs, 23/10/2026\]

O prompt da agente **precisa** conter, em voz alta, que a conversa não é fonte de
verdade sobre pedido:

> Você não sabe nada sobre um pedido sem ter chamado uma ferramenta neste turno.
> O que está escrito acima nesta conversa — inclusive o que você mesma disse —
> não é fonte de verdade. Se o cliente perguntar qualquer coisa sobre um pedido
> ("como estamos", "e aí", "tem retorno", "cadê"), a primeira ação é chamar
> `crm_entregas_consultar`. Se você não chamou, você não sabe.

**Não é zelo: é medição.** Na prova de tela de 23/10, com as tools disponíveis e
funcionando, a agente respondeu *"ainda estou aguardando o retorno da Central"*
**sem chamar nada** — repetindo uma frase que ela mesma tinha inventado num turno
anterior, quando ainda não tinha ferramenta. Com a Regra Zero no prompt, a mesma
pergunta passou a produzir uma consulta real
([evidência](../../../evidence/entregas-estagio-3/prova-em-par.md)).

Isto não acrescenta princípio: é P-03 ("nunca inventar") escrito como instrução
operacional, com os gatilhos que o cliente usa de verdade. O defeito que ela
evita só aparece do segundo turno em diante — nunca no primeiro, que é o que se
costuma testar.

**Correção e expiração**

- Qualquer mudança em endereço, responsável ou observação depois do resumo derruba o token, cota de novo e envia novo resumo (M5).
- SIM depois de 10 minutos: cota de novo e envia novo resumo (M6).

**Várias entregas**

- Uma em montagem por vez. Se a mensagem trouxer duas entregas, a agente avisa que vai uma por vez e começa pela primeira.
- Confirmada a entrega, a próxima começa do zero, com o número seguinte.
- O número do pedido é sequencial por conta e vira o `ref_code` (ex.: SOC-0007).

**Léxico do SIM** \[Hip, ponto de partida\]

- É SIM quando a mensagem inteira, normalizada (minúsculas, sem acento e sem pontuação), é uma destas: sim, s, confirmo, confirmado, pode, pode ir, pode mandar, manda, ok, isso, isso mesmo, positivo, ou o emoji de joinha.
- Mensagem com negação (não, espera, cancela, muda, errado) ou com outro conteúdo (endereço, pergunta) não é SIM. A agente trata como correção ou dúvida e não cria nada.
- Mensagem ambígua ("acho que sim", "talvez"): a agente pede "Para criar, preciso de um SIM claro" e repete o resumo.
- Só conta a última mensagem do cliente depois do resumo (I-1).
- O léxico faz parte da confirmação, então muda só por spec e ADR, nunca por aprendizado (SPEC-00, P-09).

## 6. Exceções e transferência para a Central

Toda transferência leva três coisas, escritas pela agente: **motivo codificado e prioridade**, **resumo de duas linhas** (o que o cliente quer e o que já foi feito) e, quando houver pedido, a **ficha**. Os códigos de motivo são proposta \[Hip\] e fecham na SPEC-05.

| Situação | O que a agente faz | Motivo | Prioridade |
| --- | --- | --- | --- |
| Pedido fora do perfil (várias paradas, retorno, agendamento, utilitário) | M7 e transfere com o pedido estruturado | `fora_do_perfil` | Normal |
| Cancelamento | Registra código e motivo, M13, transfere | `cancelamento` | Normal |
| Resposta incerta ao criar | M9, transfere, não reenvia | `resposta_incerta` | **Urgente** |
| Reclamação, atraso, "cadê o motoboy" | Informa só o status consultado, se houver, e transfere | `reclamacao_atraso` | **Urgente** |
| Número não autorizado | M8 e transfere | `nao_autorizado` | Normal |
| Valor acima do teto da conta | M10 e transfere para aprovação | `valor_acima_do_teto` | Normal |
| Cotação indisponível | M12 e transfere | `cotacao_indisponivel` | Normal |
| Cliente pede um humano | Transfere na hora \[Aud\] | `pedido_de_humano` | Normal |
| SIM recebido em conta `observacao` | M3 e transfere com a ficha | `criar_no_painel` | Normal |
| Saldo, cobrança, desconto, prazo, foto, posição do motoboy | Explica que a Central responde e transfere | `fora_de_escopo` | Normal |

**Ficha para o painel** (campos na ordem do formulário Nova Entrega, para a Central copiar sem reinterpretar)

```text
Pedido {n} · Cliente: {empresa} · Contato: {nome}
Moto · sem retorno · imediata
Retirada: {endereço} · responsável: {nome}
Entrega: {endereço} · responsável: {nome}
Nº do pedido: {ref_code} · Observação: {texto}
Valor cotado: R$ {valor} às {hora} · Cliente confirmou às {hora}
```

**Fora do horário da Central:** a agente envia M11, o pedido fica registrado e o handoff entra na fila normalmente. A Central responde na própria conversa, e a devolução automática à agente por prazo já existe \[Aud\].

**Pendência para a SPEC-05 \[NC\]:** quando a Central cria a entrega no painel, como o código entra em `delivery_requests` para a agente poder consultá-la depois (I-4).

## 7. Consulta de andamento

A agente consulta quando o cliente pergunta: "status do 7", "minhas entregas", "cadê a entrega" ou citando o código.

- Resolve o pedido pelo número ou pelo código do TEM ENTREGA e só aceita entregas registradas na conta do contato (I-4).
- "Minhas entregas" lista as mais recentes da conta, com código e status \[Hip: até 5\].
- Responde o status do último `consultar` com a hora: "Entrega 1253243 · SOLICITADO · consultado às 14:40" (I-5).
- Só traduz status comprovados, pela tabela de configuração código → texto. A tabela começa quase vazia e só ganha linha depois de B2 e C9. \[Obs\] O painel mostra SOLICITADO para a entrega #1253243, mas o código que a API devolve para esse estado ainda não foi medido.
- Status que não está na tabela: a agente diz que vai confirmar com a Central e transfere (motivo `fora_de_escopo`).
- Não diz "motoboy a caminho", horários de coleta, previsão de chegada nem posição. \[Obs\] O painel tem essas etapas, mas a API não as devolve \[Doc\].
- Sem webhook na API \[NC\], não há aviso proativo. O status só atualiza quando o cliente pergunta. O alerta de entrega parada fica em "Depois".
- Cliente reclamando de atraso: segue a regra de reclamação do §6.

## 8. Critérios de aceite e pendências

Cada critério vira um dos 15 a 20 cenários de conversa do Estágio 3, rodando contra o fake. Cada cenário aponta para um critério, e cada critério tem um cenário.

| ID | Critério | Prova |
| --- | --- | --- |
| AC-01 | Pedido completo em uma mensagem mais SIM gera exatamente 1 solicitação e devolve o código | F3 a F6 |
| AC-02 | Pedido sem bairro: a agente pergunta só o bairro, em uma pergunta fechada | F3 |
| AC-03 | Áudio com pedido completo produz o mesmo resumo que o texto equivalente | F2 |
| AC-04 | Pino de localização: pede o endereço escrito e não grava coordenada no rascunho | F2 |
| AC-05 | Correção após o resumo: novo valor e novo resumo; o SIM antigo não cria nada | I-1 |
| AC-06 | SIM depois de 10 minutos: nova cotação e novo resumo | I-1 |
| AC-07 | Dois SIM seguidos: uma única criação | I-2 |
| AC-08 | SIM ambíguo ("acho que sim"): não cria e pede SIM claro | I-1 |
| AC-09 | Timeout em `solicitar`: estado `INCERTO`, nenhuma segunda chamada, M9 e handoff urgente | I-3, F9 |
| AC-10 | Número não cadastrado: M8, nenhum rascunho, handoff | F1 |
| AC-11 | Consulta de código de outra conta: recusa sem revelar dados | I-4 |
| AC-12 | Status fora da tabela: não traduz e transfere | I-5 |
| AC-13 | Várias paradas, retorno ou agendamento: M7 e handoff com o pedido estruturado | §6 |
| AC-14 | Valor acima do teto: informa e transfere, sem pedir SIM | §6 |
| AC-15 | Conta em `observacao`: o SIM gera M3, nenhuma chamada a `solicitar`, handoff com ficha | F6 |
| AC-16 | API de cotação sem resposta: M12 e nenhum preço exibido | I-5 |
| AC-17 | Duas entregas na mesma mensagem: uma por vez | F3 |
| AC-18 | Pedido fora do horário da Central: M11 e pedido registrado | §6 |

**Pendências desta spec**

| Item | Fecha por |
| --- | --- |
| \[NC\] Campos obrigatórios reais de `solicitar` e derivação de `origem` e `destino` | Teste C3 |
| \[NC\] Valores de `data_entrega` e `hora_entrega` para entrega imediata | Unionsystem, pergunta 2 |
| \[NC\] Cotação igual ao valor cobrado | B1 e D1 |
| \[Hip\] Léxico do SIM | Dados da observação (Estágio 5), por ADR |
| \[Hip\] Códigos de motivo do handoff | SPEC-05 |
| \[NC\] Como o código criado pela Central entra em `delivery_requests` | SPEC-05 |
| \[Hip\] Limite de 5 itens em "minhas entregas" | Aprovação sua |
