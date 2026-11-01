# O primeiro `solicitar` real — e a pergunta 10 respondida pela API

- **Data:** 2026-11-01, 13:11–13:17 UTC
- **Onde:** WhatsApp real, conta da Jura em `mode = real` (virado para este teste), teto de R$ 30,00
- **Autorização:** Sr. Raimundo deu o aval ao teste real; o dono do projeto combinou rota e horário
- **Resultado:** **a entrega NÃO foi criada, e isso é a descoberta mais importante do módulo**

Saída bruta em [`a-recusa-da-api.txt`](a-recusa-da-api.txt).

---

## 1. O que aconteceu

`solicitar` rodou pela **primeira vez na história desta instalação**. A API
respondeu `HTTP 200` — e recusou dentro do corpo:

```json
{"msg": ["data_entrega: campo nao informado!", "hora_entrega: campo nao informado!"]}
```

**Nenhuma entrega foi criada. Nenhum motoboy foi acionado. Nada foi cobrado.**

### O módulo se comportou como foi desenhado

- o Gateway **não confiou no `HTTP 200`** e leu o corpo (SPEC-03)
- sem `cod` na resposta, `estadoAposSolicitar` devolveu **`INCERTO`** — não
  `REJEITADO`, porque não se sabe se a entrega nasceu ([ADR-0006](../../docs/adr/0006-o-que-a-documentacao-da-api-fechou-e-abriu.md))
- **não houve segunda chamada** (I-3): tentar de novo poderia criar em dobro
- o pedido foi à Central e o cliente recebeu a mensagem de transferência

**A trava que mais importava funcionou na primeira vez que foi exercitada de
verdade.** Até aqui ela só tinha prova de unitário.

---

## 2. ⭐ A pergunta 10 estava aberta desde o começo, e a API a respondeu

A [referência §3](../../docs/specs/entregas/referencia-api-tem-entrega-v2.md)
marcava `data_entrega` e `hora_entrega` como **obrigatórios**. O que ficou
\[NC\] — e virou a **pergunta 10 à Unionsystem**, nunca respondida — era *o que
escrever neles para uma entrega imediata*. Por isso o código nascia sem eles.

**Seis meses de pergunta sem resposta foram respondidos por uma chamada.** Não
por uma resposta de terceiro: pela recusa da própria API.

### A ambiguidade que SOBRA, e por que "agora" é a saída

O painel tem **dois** pares de data/hora — "Solicitado" (o instante do pedido,
não editável) e "Agendamento" (só com a caixa marcada). **A API tem um só, e
qual dos dois ele é continua \[NC\]** (referência §7.5.4). Se for o de
agendamento, mandar data e hora **agenda** em vez de pedir para agora.

**Mandar o instante de agora é correto nas duas leituras:** se o campo for o
"Solicitado", é o valor certo; se for o "Agendamento", agendar para agora é
pedir para agora. É a única escolha que não depende de resolver a ambiguidade
primeiro — e o teste real voltará a medir, agora com a entrega criada.

---

## 3. O conserto

`lib/entregas/gateway/momento-da-entrega.ts`, módulo puro:

```
momentoDaEntrega(agora, fuso) -> { data_entrega: "YYYY-MM-DD", hora_entrega: "HH:MM:SS" }
```

Três decisões, cada uma com um modo de falha atrás:

1. **O fuso é o da ORGANIZAÇÃO, nunca o do servidor.** A VPS roda em UTC e a
   transportadora é de Fortaleza (UTC-3). Às 02:30 UTC já é dia 1º no servidor e
   ainda é dia 31 em Fortaleza: o relógio do servidor jogaria a entrega para o
   dia seguinte. Quem resolve é `fusoDaOrganizacao` (que nunca lança).
2. **Folga de 2 minutos**, somada ao INSTANTE antes de virar hora de parede —
   somar depois exigiria tratar a virada do dia à mão. Pequena de propósito:
   grande demais viraria atraso deliberado, justamente sob a leitura de
   "agendamento".
3. **Não lança**, e a razão é de máquina de estados: o corpo é montado **depois**
   de o pedido ir a `ENVIANDO` e **antes** da chamada à API. Um throw ali
   deixaria o pedido "enviando" para sempre, sem nunca ter enviado — o pior
   estado desta máquina. Degrada para `FUSO_PADRAO`, como `fuso-da-org.ts` já
   decidiu para o produto.

---

## 4. A sabotagem, e os dois erros de previsão que ela expôs

| Sabotagem | Previsto | Medido |
| --- | --- | --- |
| tirar os dois campos do corpo | 2 | **2** ✅ |
| tirar a degradação de fuso inválido | 2 (um por arquivo) | **1** ❌ |
| mandar `"UTC"` em vez do fuso da organização | **0, e seria buraco** | **0** ✅ (previsto) → depois do conserto: **1** |
| folga de 0 minutos | 2 | **5** ❌ |

### ⭐ A sabotagem que achou um buraco na própria cerca

Eu previ que trocar o fuso da organização por `"UTC"` não quebraria nada — e
não quebrou. **Os casos existentes conferiam só o FORMATO (`\d{4}-\d{2}-\d{2}`),
e formato não é valor.** O erro mais caro possível deste módulo — três horas, e
perto da meia-noite um dia inteiro — passava por todos eles.

Fechado com um caso que fixa o relógio em `2026-11-01T02:30:00Z` e exige
`data_entrega = "2026-10-31"`. Refeita a sabotagem: **1 vermelho**.

### E o outro erro de previsão

A degradação de fuso inválido deu 1 e não 2: o caso que eu escrevera no handler
passa **com ou sem** ela, porque `fusoDaOrganizacao` já filtra antes de
`momentoDaEntrega`. O caso não guardava o que o nome dizia — foi renomeado para
afirmar o que mede, e a rede de dentro ficou guardada só pelo unitário, que é
onde ela mora.

**A lição, que é a terceira desta branch sobre o mesmo tema:** sabotar numa
direção só mede metade da cerca, e um teste de FORMATO não guarda VALOR.

---

## 5. O que falta, e é um teste real de novo

O conserto está provado por unitário e por sabotagem. **Ele não foi provado
contra a API** — o próximo `solicitar` real dirá se os dois campos bastam, e
dessa vez, se bastarem, **sai motoboy**.

Também segue sem medição:

- **qual dos dois pares** de data/hora a API é (Solicitado ou Agendamento). Se
  for agendamento, a entrega sai agendada para "agora" — o efeito prático é o
  mesmo, mas o painel pode mostrá-la como agendada
- **o valor real cobrado** — é o que responde se o R$ 1,00 da cotação é de teste
  ([ADR-0007](../../docs/adr/0007-a-cotacao-e-a-cobranca-divergem.md)), e só a
  fatura responde
- **se `solicitar` debita saldo na hora** (pergunta 11, também nunca respondida)
