# C1 · situação 5 — "pede duas entregas na mesma mensagem"

- **Data:** 2026-10-31
- **Onde:** stack local, conta `Jura Express (conta de teste)`, chamadas diretas às tools contra o Postgres real
- **Veredito:** **não funciona, e o conserto completo é de DESENHO — não foi feito.** O que foi consertado aqui é o *silêncio*, que a mescla de 25/10 causou

---

## 1. O defeito, medido

Saída bruta em [`tool-direto-antes.txt`](tool-direto-antes.txt).

A conversa monta **um pedido por vez** — é o índice parcial da SPEC-02 §2 — e
`rascunhar` **não tem como dizer "este é um pedido NOVO"**. Então a segunda
entrega entra por cima da primeira.

### Caso A — as duas entregas completas

```
1ª  {coleta: Rua Equador 67 Montese,      entrega: Av Beira Mar 1000,      quem: Aline}   -> SOC-0016
2ª  {coleta: Rua Pereira Filgueiras 200,  entrega: Rua Barao Studart 500,  quem: Carlos}  -> SOC-0016
```

**O mesmo `ref_code` nas duas respostas.** Sobra UM pedido, com os dados do
segundo. A primeira entrega sumiu, e nada na resposta disse ao modelo que ela
existiu.

### Caso B — a segunda só diz o que muda (o pior)

```
1ª  {coleta: Rua Equador 67, entrega: Av Beira Mar 1000, quem: Aline}
2ª  {entrega: Rua Barao Studart 500, quem: Carlos}        ← a coleta é "a mesma", não repetida
```

Resultado: **coleta do pedido 1, entrega e destinatário do pedido 2** — um
pedido que ninguém fez —, com `falta: []` e `pronto_para_cotar: true`. Ele
seguiria para cotação, resumo e SIM parecendo perfeitamente válido.

---

## 2. ⭐ A parte que é MINHA, e ela foi medida nos dois sentidos

**O defeito de fundo é anterior à mescla de 25/10**: nos dois casos o pedido 1
sempre sumiu calado. Mas o caso B mudou de natureza, e para pior:

| Caso B | `falta` | O que a agente faria |
| --- | --- | --- |
| **Antes da mescla** | `["endereco_coleta"]` | perguntaria a coleta — perda **barulhenta** |
| **Depois da mescla** | `[]` | nada — **Frankenstein silencioso**, pronto para cotar |

Medido sabotando a mescla e repetindo o mesmo roteiro. A mescla está certa para
o que ela resolve (o cliente corrigir um campo, provado pela tela em 25/10) —
mas ela calou um sinal que existia, e isso é meu para consertar.

---

## 3. O que foi consertado: o silêncio, não o desenho

`camposTrocados` (`lib/entregas/tools/montagem.ts`): os campos **já preenchidos**
que a chamada troca por um valor **diferente**. Completar campo vazio não conta —
isso é a construção progressiva normal, e acontece em todo pedido.

No handler, quando o pedido **já estava completo** e a chamada troca **dois ou
mais** campos de uma vez, a resposta leva a instrução junto com o dado:

```
campos_trocados: ["endereco_coleta","endereco_entrega","responsavel_entrega"]
mensagem: "ATENÇÃO: este pedido já estava completo e você acabou de trocar 3
  campos de uma vez. Se o cliente pediu OUTRA entrega, saiba que esta conversa
  monta UM PEDIDO POR VEZ e o anterior foi sobrescrito. Confirme com ele qual
  entrega vale agora, termine essa até o fim, e só então comece a próxima."
```

Um campo trocado é correção legítima e **não** dispara o alarme — senão a
situação 1 da C1, provada pela tela, passaria a gritar a cada ajuste.

Depois, em [`tool-direto-depois.txt`](tool-direto-depois.txt): o caso A acusa 3
campos, o caso B acusa 2, e os dois trazem a instrução.

**A instrução viaja com o dado porque o prompt sozinho já perdeu três vezes
nesta branch** — o preço vazado (23/10), a promessa de aviso (25/10) e o reenvio
de campos que o modelo nunca fez (25/10).

---

## 4. ⚠️ O que NÃO foi consertado, e é o principal

**Duas entregas na mesma conversa continuam impossíveis.** O conserto acima
torna a perda *visível*; não a evita. O cliente que pedir duas entregas vai
receber uma, e depende do modelo ler o aviso e conduzir uma de cada vez.

Resolver de verdade é decisão de desenho, com pelo menos três saídas, e nenhuma
é barata:

1. **A tool ganha como dizer "é um pedido novo"** — mais superfície para o
   modelo errar nos dois sentidos (marcar numa correção perde dado; não marcar
   mantém o de hoje).
2. **O servidor detecta** — heurístico e frágil; é o que o aviso faz hoje, e
   ele acerta "parece" e não "é".
3. **Vários pedidos por conversa** — mexe no índice parcial da SPEC-02 §2 e em
   tudo que hoje assume "o pedido desta conversa": `cotar`, `pedir_confirmacao`,
   `confirmar` e a fila da Central não recebem número de pedido.

A (3) é a honesta e é grande. Fica registrada no plano como tarefa própria, com
brainstorming antes — não se decide isso no meio de outra medição.

---

## 4b. Os gates

| Gate | Resultado |
| --- | --- |
| `pnpm typecheck` | **exit 0**, zero erros |
| `pnpm lint` | **exit 0**, 0 erros, 539 avisos — **o mesmo número das rodadas anteriores**, nenhum nos arquivos tocados |
| `pnpm vitest run --maxWorkers=2` | `Test Files 5 failed \| 2205 passed`, `Tests 10 failed \| 23304 passed`, **sem linha `Errors`**, exit 1 |

Os 10 vermelhos são os MESMOS 5 arquivos das rodadas de 25/10, nenhum tocado
aqui — 9 são o `.env.local` vazando e 1 é o vermelho da `main` do produto. O
controle está em
[`../c1-corrigir-sem-perder/controle-sem-env-local.txt`](../c1-corrigir-sem-perder/controle-sem-env-local.txt).
Rodapé e `grep FAIL` fecham em 10.

Esta mudança acrescenta **9** casos, medidos isolando os dois arquivos (61 → 70).

---

## 5. Os testes e a sabotagem

9 casos novos: 6 na função pura, 3 no handler.

| Sabotagem | Previsto | Medido |
| --- | --- | --- |
| tirar o sinal do handler | 2 (o 3º afirma o negativo e passa) | **2 failed \| 45 passed** |
| a função devolve `[]` sempre | 6 | **1 failed \| 22 passed** ❌ |
| a função devolve TUDO sempre | 6 | **6 failed \| 17 passed** |

⚠️ **A segunda previsão estava errada, e a razão vale mais que o acerto.** Um
esboço que devolve `[]` satisfaz **por construção** os 5 casos que afirmam
`toEqual([])` — eles são de mão única. Só o caso positivo os pega. Sabotando na
direção oposta (acusar sempre), os 6 caem.

**A lição:** teste que afirma ausência só se prova sabotando para presença. Uma
sabotagem só, na direção que ocorre primeiro, mede metade da cerca.
