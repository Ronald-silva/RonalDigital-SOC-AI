# A retirada padrão corta a conversa pela metade

- **Data:** 2026-11-01
- **O que mudou:** uma linha no `limits` da conta. **Zero código.**
- **Resultado:** de 4 mensagens do cliente para 2, e de 3 perguntas da agente para 1

Transcrição das duas conversas, lado a lado, em
[`antes-e-depois.txt`](antes-e-depois.txt).

---

## 1. De onde veio

Sr. Raimundo, por áudio, explicando por que estranhou a coleta no pedido:

> *"o módulo aí não é padrão, é **delivery** — ou seja, só sai do endereço que
> está cadastrado no sistema. (…) no cadastro do cliente tem modalidade padrão,
> que ele tem que colocar endereço da retirada e endereço da entrega. Quando é
> modelo delivery, ele só preenche o endereço da entrega. E nesse cadastro aí
> que eu te passei está o delivery."*

Isso responde a **pergunta 4** da lista à Jura — *"cada cliente de vocês tem
endereço de retirada fixo?"* — que estava aberta desde 20/10. A resposta é
**sim**, nessa modalidade.

---

## 2. ⭐ O que a medição corrigiu no entendimento

A leitura óbvia seria: "se a retirada é fixa no sistema deles, a gente não
precisa mandar — eles usam a cadastrada". **Medido, e é falso nos dois
sentidos.**

### A API EXIGE o endereço de coleta

```
sem o campo        -> "endereco_coleta: Endereco nao pode estar vazio!"
                      "endereco_coleta: Numero / Bairro / Cidade / UF nao pode estar vazio!"
com o campo vazio  -> a mesma recusa
```

### E usa O QUE A GENTE MANDA, não o cadastrado

Mesma entrega, trocando só a coleta:

| Coleta enviada | km devolvido |
| --- | --- |
| `DOM CARLOTO TAVORA, 981, ITAOCA` | **2,68** |
| `AVENIDA WASHINGTON SOARES, 1000, EDSON QUEIROZ` | **10,29** |

**A rota é calculada pelo que enviamos.** O que o Sr. Raimundo descreveu é como
uma PESSOA preenche o formulário do painel; pela API a coleta é obrigatória e é
ela que manda.

**Consequência:** guardar o endereço do nosso lado não é duplicação por
preguiça — a API **não expõe operação para ler o cadastro do cliente** (são
cinco: `solicitar`, `consultar`, `cancelar`, `recibo_entregue`,
`consultar_valores`) **e ainda obriga** a informá-lo. A doutrina DIRC só deixa
"Referenciar" quando dá para referenciar; aqui o contrato do terceiro fecha essa
porta.

---

## 3. A mudança

Uma chave no `limits` da conta:

```json
{ "retirada_padrao": "Rua Raimundo Resende, 55, Dionísio Torres" }
```

⚠️ **Com vírgulas, não com travessão.** `enderecoServeParaCotar` conta partes
separadas por vírgula; `"Rua Raimundo Resende, 55 - Dionísio Torres"` tem só
duas e deixaria a coleta em `falta` — a agente continuaria perguntando, e o
cadastro não teria efeito nenhum. É o mesmo defeito que a conversa de 13:14 já
tinha exposto pelo lado do cliente.

---

## 4. O antes e o depois, medidos

### Antes (13:33–13:36)

```
cliente: Solicitacao de uma corrida
agente:  Qual o endereço de RETIRADA?
cliente: Dom carloro Távora, 981 casa 3, Itaoca.
agente:  Agora o endereço de ENTREGA?
cliente: Silveira filho, 371, jóquei clube
agente:  Quem recebe?
cliente: Lúcia
agente:  [resumo]
```

### Depois (16:22–16:24)

```
cliente: Preciso de uma entrega na rua padre Valdevino, 1899, Aldeota.
agente:  Quem recebe essa entrega?
cliente: Raimundo.
agente:  Pedido SOC-0026
         📦 Retirada: Rua Raimundo Resende, 55, Dionísio Torres — com Ronald
         📍 Entrega: Rua Padre Valdevino, 1899, Aldeota — recebe Raimundo
         Posso confirmar?
```

| | Antes | Depois |
| --- | --- | --- |
| Mensagens do cliente até o resumo | 4 | **2** |
| Perguntas da agente | 3 | **1** |
| Tempo do pedido ao resumo | ~2 min | **66 s** |
| A retirada no resumo | o que o cliente digitou | **o endereço da loja, sozinho** |

A SPEC-01 §1 mira em **duas mensagens do cliente**. Esta é a primeira medição em
que a meta foi atingida numa conversa real.

E a agente lidou bem com o preço retido, sem inventar nem calar: *"O valor é
confirmado antes da coleta."*

---

## 5. O que isto NÃO resolve

- **`responsavel_coleta` sai como o nome de quem MANDA a mensagem** (aqui,
  "Ronald"). Numa loja onde várias pessoas pedem, cada pedido sai com um nome
  diferente no campo de quem entrega o pacote ao motoboy. `montar` tem a cadeia
  "o que o cliente disse → nome do contato → padrão da conta", e o nome do
  contato vence o padrão — então cadastrar um padrão **não** resolveria. É
  decisão de como a Jura trabalha, não medida ainda.
- **Não há tela para isto.** A retirada padrão foi gravada por SQL, porque o
  módulo não tem tela de conta de entregas. Num piloto de um cliente o
  mantenedor configura à mão; com vários, não escala.
- **Vale só para contas na modalidade "delivery".** Para uma conta "padrão"
  (coleta e entrega variáveis) o campo deve ficar vazio, e a agente volta a
  perguntar — que é o comportamento correto ali.
