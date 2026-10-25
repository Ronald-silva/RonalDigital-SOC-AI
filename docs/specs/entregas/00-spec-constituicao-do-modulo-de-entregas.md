# SPEC-00 — Constituição do módulo de entregas (Jura Express)

Oct 20, 2026 · @Jose Ronald da Silva

Princípios, invariantes e limites que nenhuma outra spec, código ou aprendizado pode alterar. Em conflito entre specs, a SPEC-00 prevalece.

## 1. Propósito e escopo do piloto

Um cliente empresarial autorizado conversa pelo WhatsApp, pede uma cotação, confirma uma entrega e recebe o código gerado pelo TEM ENTREGA, sem acessar a plataforma. O perfil do piloto é decisão de projeto \[Proj\]: a API não expressa Serviço, Retorno nem agendamento \[Doc\], e o painel só calcula o valor de múltiplas paradas ao salvar \[Obs\].

| Dentro do piloto | Fora do piloto (vai à Central) |
| --- | --- |
| Entrega de moto, 1 coleta, 1 destino, sem retorno, imediata | Múltiplas coletas ou destinos e roteirização |
| Operações da API: `consultar_valores`, `solicitar`, `consultar` | `cancelar` e `recibo_entregue` |
| Várias entregas em sequência na mesma conversa, uma em montagem por vez | Retorno, agendamento, utilitário |
| Texto e áudio | Saldo, estorno, cobrança, desconto |
| Pino de localização, só para pedir o endereço escrito | Prazo, posição do motoboy, foto de entrega |
| Transferência para a Central com ficha pronta | Alerta proativo de entrega parada (fica em "Depois") |

## 2. Princípios inegociáveis

Dez princípios. Violar qualquer um é defeito, não escolha de implementação.

| ID | Princípio | Como se garante |
| --- | --- | --- |
| P-01 | O TEM ENTREGA é a fonte oficial de preço, saldo, débito, status e entrega. O SOC IA não calcula frete, não guarda saldo e não despacha. | Nenhuma tabela de preço, carteira ou motoboy no schema |
| P-02 | O modelo propõe, o código decide. O LLM nunca chama a API, nunca vê credencial e nunca escolhe o `clienteid`. | Credencial resolvida dentro do handler pela organização; nenhuma tool tem campo de credencial |
| P-03 | Nunca inventar preço, saldo, prazo, disponibilidade ou status. Só se afirma o que a API devolveu, com a hora da consulta. | Valor e status vêm só do resultado da tool; sem status, a tool diz a SITUAÇÃO do pedido por estado — e nenhuma delas promete retorno, aviso ou prazo (`lib/entregas/tools/situacao-sem-codigo.ts`) |
| P-04 | Cobrança só depois de confirmação explícita, validada em código. | Invariante I-1 |
| P-05 | Cada solicitação cria no máximo uma entrega. `solicitar` nunca é reenviado automaticamente. | Invariantes I-2 e I-3 |
| P-06 | Autorização por empresa e contato. A consulta só aceita códigos registrados para aquela conta. | Tabela contato ↔ conta; invariante I-4 |
| P-07 | Isolamento por organização (RLS) e trilha de auditoria de toda chamada externa. | Policies no padrão `tenant_isolation_*`; registro append-only de cada chamada |
| P-08 | Falhar fechado. Na dúvida, transfere para a Central. A capacidade nasce desligada e a conta nasce em observação. | `capacidade: 'entregas'` desligada; `mode='observacao'` por padrão |
| P-09 | Aprendizado nunca altera P-01 a P-08. Lição muda só textos, padrões por conta e prioridades, com aprovação humana. | Regras em código; versão do agente só por publicação revisada |
| P-10 | Dados pessoais mínimos. Nenhuma credencial, nome ou endereço em log, documento, fixture ou lição. | Redação em log e fixtures; revisão no gate de cada estágio |

## 3. Invariantes testáveis

Cada invariante vira teste antes da implementação que a satisfaz. Nenhum estágio fecha com uma delas sem teste.

| ID | Invariante | Como é provada |
| --- | --- | --- |
| I-1 | **Confirmação amarrada.** `confirmar` só executa se: a solicitação está em `AGUARDANDO_CONFIRMACAO`; o token não expirou (10 min); o `payload_hash` recalculado é igual ao do resumo; existe mensagem enviada após o pedido de confirmação com o código do pedido e o valor; e existe mensagem recebida depois dela, afirmativa. | Teste por condição: cada uma falhando recusa. Correção após o resumo derruba o token. SIM expirado volta a `COTADO` com nova cotação |
| I-2 | **Envio único.** A transição `CONFIRMADO` → `ENVIANDO` é atômica e só uma transição concorrente vence. | `pnpm test:db` com duas transições simultâneas; cenário "SIM duplicado" |
| I-3 | **Sem retry cego.** Timeout ou resposta ambígua em `solicitar` vira `INCERTO`. Nenhum código reenvia. | Teste de contrato: o timeout do fake nunca gera segunda chamada; cenário "resposta incerta" com handoff urgente |
| I-4 | **Só vê o que é seu.** Consulta e qualquer operação por código só valem para códigos registrados na conta do contato. | Cenário "consulta de código alheio"; isolamento RLS entre 2 organizações |
| I-5 | **Só diz o que a API provou.** Preço é a última cotação válida. Status é o último `consultar`, com a hora. O texto do modelo não cria valor nem status. | Cenários: o resumo mostra exatamente o valor cotado; status fora do mapa vira mensagem de Central |

## 4. O que o módulo nunca faz

- Criar ERP, carteira digital, controle de créditos, cálculo de frete, roteirizador, gestão de motoboys ou painel de despacho.
- Acessar diretamente o banco de dados do TEM ENTREGA. A fronteira é a API oficial.
- Inventar ou estimar preço, saldo, prazo, disponibilidade ou status.
- Reenviar `solicitar` por conta própria, inclusive em timeout.
- Criar entrega sem confirmação validada em código (I-1).
- Prometer prazo, posição do motoboy, foto ou rastreamento ao vivo, que a API não fornece.
- Cancelar entrega ou chamar `recibo_entregue` no piloto.
- Transformar um pedido de várias paradas em várias entregas convencionais.
- Transformar coordenada de pino em endereço de entrega. O endereço sempre vem escrito do cliente.
- Expor credencial, nome ou endereço de cliente em log, documento, fixture ou lição.
- Deixar aprendizado alterar valor, confirmação, duplicidade, autorização, credenciais ou limites.
- Alterar o núcleo compartilhado do SOC IA fora do escopo declarado do estágio.

## 5. Evidência e mudança de spec

Toda afirmação de spec leva um rótulo: \[Doc\] documentação da API, \[Obs\] observado no painel, \[Aud\] auditoria do SOC IA, \[Proj\] decisão do projeto, \[Hip\] hipótese a testar, \[NC\] não comprovado. Nenhuma spec trata \[NC\] ou \[Hip\] como fato.

Uma spec só muda por ADR curto (o que dizia, o que o teste mostrou, opções, decisão), junto com o teste que a prova. Em conflito entre specs, a SPEC-00 prevalece.

**Itens \[NC\] abertos que afetam o piloto**

Revisto em 20/10/2026 pela [ADR-0006](../../adr/0006-o-que-a-documentacao-da-api-fechou-e-abriu.md), quando a documentação da API entrou no repositório ([referência](referencia-api-tem-entrega-v2.md)). Ela fechou três itens e abriu dois maiores.

| Item | Fecha por | Se não fechar |
| --- | --- | --- |
| **⚠️ A cotação DIVERGE da cobrança** — a API devolve R$ 1,00 para qualquer trajeto; uma entrega real no painel custou R$ 9,99 | Comparar, para a MESMA entrega, o cotado e o cobrado ([ADR-0007](../../adr/0007-a-cotacao-e-a-cobranca-divergem.md)) | **A agente não diz preço.** Monta o pedido, registra a cotação e passa à Central |
| ~~Retorno de `consultar_valores` — não documentado~~ | **Fechado \[Obs\] em 21/10/2026** — medido contra a instância da Jura; o formato está na [referência](referencia-api-tem-entrega-v2.md) §7.4 | — |
| **Que `Serviço` a criação por API assume** — o painel tem o campo (padrão `ENTREGA PROGRAMADA`) e a API não | Unionsystem | Pode ser a causa da divergência de preço acima |
| **Formato do erro da API — não documentado** | Sondagem registrada | `REJEITADO` não é alcançável: toda falha de `solicitar` vira `INCERTO` e vai à Central (ADR-0006) |
| Códigos de `status` e o que significa o `"C"` do exemplo | Unionsystem (pergunta 4); a documentação mostra um valor e não o explica | Nenhum status vira frase ao cliente, inclusive `"C"` |
| O que escrever em `data_entrega`/`hora_entrega` para entrega imediata | Unionsystem (pergunta 2); a API não tem campo de agendamento nem de "imediata" | O valor cobrado pode divergir da cotação |
| Débito no `solicitar` e erro de saldo insuficiente | Unionsystem (pergunta 3) | A agente não comenta saldo |
| Base de produção da API | Unionsystem | O piloto roda contra o ambiente de demonstração |
| Se o mesmo `clienteid` serve a vários remetentes | Unionsystem (pergunta 1) | Um par de chaves por cliente, como `delivery_accounts` já modela |
| `notas` na listagem do painel | Painel \[Obs\] | Reconciliação manual pela Central. **No `consultar` já está fechado \[Doc\]**: volta no `dados` |
| Conteúdo do payload de localização no canal do piloto | Arquivo cru do webhook (\`webhook\_events\_log\`) \[Aud\] | O pino só é tratado no Estágio 4 |

**Fechados pela documentação \[Doc\]**, e por isso fora da tabela: o encoding HTTP (JSON cru sob `application/x-www-form-urlencoded`), `notas` no `consultar`, e que a API não expressa Serviço nem Retorno — o que a §1 já afirmava e agora tem fonte conferível aqui dentro.
