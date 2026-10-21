# ADR-0006 — A documentação da API TEM ENTREGA V2 chegou: o que ela fecha, o que ela abre e por que o piloto começa sem preço

- **Status:** aceito em 2026-10-20 pelo dono do projeto (a documentação foi entregue por ele). Decide o comportamento do Gateway (SPEC-03) diante dos itens que a documentação não cobre.
- **Data:** 2026-10-20
- **Contexto medido em:** documentação pública da Unionsystem Sistemas LTDA ("API TEM ENTREGA V2", Postman), transcrita em [`docs/specs/entregas/referencia-api-tem-entrega-v2.md`](../specs/entregas/referencia-api-tem-entrega-v2.md)
- **Specs que mudam:** [SPEC-00](../specs/entregas/00-spec-constituicao-do-modulo-de-entregas.md) §5 (tabela de \[NC\] abertos) e, por criação, [SPEC-03](../specs/entregas/03-spec-gateway-e-http.md)
- **Lei que se aplica:** SPEC-00 P-03 ("nunca inventar"), I-3 ("sem retry cego"), I-5 ("só diz o que a API provou") e §5 ("nenhuma spec trata \[NC\] ou \[Hip\] como fato")

---

## O que as specs diziam

A SPEC-00 §5 listava oito itens \[NC\] e dizia por quem cada um fecharia. Quatro
deles diziam "fecha por teste B1/B2/B7/C1/C5/C9" — testes de sondagem que
pressupunham a documentação em mãos. A documentação não estava no repositório:
toda afirmação \[Doc\] das specs apontava para uma página de terceiro que ninguém
conseguia conferir sem sair daqui.

## O que a documentação mostra

### Fecha três itens, por \[Doc\]

| Item \[NC\] da SPEC-00 §5 | O que a documentação diz | Fica |
| --- | --- | --- |
| Encoding HTTP | JSON cru sob `Content-Type: application/x-www-form-urlencoded`, coerente nos cinco exemplos | **Fechado \[Doc\]**; se `application/json` também serve, segue \[NC\] |
| `notas` no `consultar` | Volta no `dados` do `consultar` | **Metade fechada**: na listagem do painel, segue \[NC\] |
| O que `clienteid` representa | "CHAVE DO CLIENTE QUE ESTA ENVIANDO OS DADOS" | **Sustenta um par por cliente**, que é o que `delivery_accounts` já modela |

### Abre um buraco maior do que os que fechou

A operação `consultar_valores` **não tem formato de retorno documentado**. As
outras quatro operações têm a seção "FORMATO DO RETORNO"; esta não tem. Não se sabe
o nome do campo do valor, a unidade, o separador decimal, nem se há distância.

Some-se a isso que `consultar_valores` **não aceita `veiculo`**: a cotação não
distingue moto de utilitário.

### E deixa o erro sem forma

A documentação não descreve **nenhum** caminho de falha: não há formato de erro, não
há código HTTP de sucesso ou de falha, e `msg` só aparece como `["OK"]`. Também não
há chave de idempotência, assinatura nem correlação.

### `status` aparece uma vez e não é explicado

O exemplo do `consultar` traz `"status": "C"`. A documentação não diz o que "C"
significa nem quais são os outros valores.

## Opções

**(A) Interpretar o que falta por analogia.** Supor que o valor da cotação volta em
`valor`, que erro é HTTP ≠ 200, que "C" é "concluída". É o caminho rápido, e é
proibido por P-03 — e cada palpite viraria frase dita a um cliente real.

**(B) Parar o módulo até a Unionsystem responder.** Honesto e caro: trava o Estágio
2 inteiro por uma resposta de terceiro sem prazo, inclusive as partes que a
documentação cobre bem (`solicitar` e `consultar`).

**(C) Construir tudo que está documentado e recusar explicitamente o que não está.**
O Gateway existe, `solicitar` e `consultar` funcionam, e cada \[NC\] vira um caminho
de recusa nomeado em vez de um palpite.

## Decisão: (C)

Com três consequências que ficam escritas para não serem "consertadas" depois por
quem não leu este ADR:

1. **`REJEITADO` não é alcançável no Estágio 2.** Como o formato do erro é \[NC\], o
   Gateway não consegue distinguir "a API recusou" de "a API aceitou e eu não
   entendi a resposta". Toda resposta de `solicitar` que não traga `cod` com
   `msg: ["OK"]` vira **`INCERTO`**, que leva à Central. Chamar de `REJEITADO` o que
   pode ter criado uma entrega é precisamente o erro que I-3 existe para impedir.
   `REJEITADO` volta a existir quando um formato de recusa for provado — por ADR.
2. **O piloto começa sem preço ao cliente.** Sem retorno documentado, `cotar` não
   grava `quote` e a solicitação não chega a `COTADO`: quem quer preço vai à
   Central. Isto **não é regressão** — é exatamente o que a SPEC-00 §5 já previa na
   linha "Cotação igual ao valor do painel → Piloto sem preço ao cliente".

   **E tem uma consequência que precisa ser dita por inteiro:** a SPEC-01 é
   construída em volta do valor. O resumo M1 traz o valor, F4 cota, F5 pede o SIM
   sobre o valor, e I-1 exige que a mensagem de confirmação contenha o valor. Com a
   cotação indisponível, o caminho que a SPEC-01 percorre é sempre o M12
   ("Não consegui consultar o valor agora") com o motivo `cotacao_indisponivel` —
   ou seja, **todo pedido vai para a Central, e a agente não fecha nenhuma entrega
   sozinha**. O caminho de recusa já existia na SPEC-01 §6; o que muda é que ele
   deixa de ser a exceção e vira o único caminho.

   Por isso o retorno de `consultar_valores` **não é mais um \[NC\] entre outros: é
   o item que decide se o piloto tem valor para a Jura**. Ele passa ao topo da
   tabela da SPEC-00 §5 e é o primeiro alvo da sondagem (SPEC-03 §10).
3. **Nenhum valor de `status` vira frase ao cliente, inclusive `"C"`.** A agente diz
   que a Central confirma o andamento. Traduzir "C" por palpite é inventar status,
   que P-03 proíbe por nome.

## Como isto deixa de ser verdade

Por **sondagem registrada**, não por leitura (SPEC-03 §10): chamadas ao ambiente de
demonstração, começando pelas que só leem, com a resposta bruta redigida gravada em
`delivery_api_calls.response_redacted` e promovida a \[Obs\] na referência. A
primeira resposta real de `consultar_valores` vira esquema Zod, e aí `COTADO` passa
a existir de verdade.

`solicitar` contra o ambiente de demonstração **só com autorização explícita do dono
do projeto, uma vez**: cria entrega no sistema da Unionsystem, e o piloto não
implementa `cancelar` (SPEC-00 §1), então uma entrega criada por engano fica lá.

## O que este ADR não decide

Não decide as quatro perguntas à Unionsystem (`clienteid` único, Serviço e Retorno,
débito no `solicitar`, códigos de `status`). Elas continuam abertas, e a
documentação não as responde — só estreita a primeira.
