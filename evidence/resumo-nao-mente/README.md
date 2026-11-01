# O resumo mostrava um endereço e enviava outro (I-1, condição 4b)

- **Data:** 2026-11-01
- **Achado:** na primeira entrega REAL criada pela agente, com motoboy na rua
- **Veredito:** defeito grave, consertado na causa

Saída bruta em
[`o-resumo-divergia-do-pedido.txt`](o-resumo-divergia-do-pedido.txt).

---

## 1. O que aconteceu

| | |
| --- | --- |
| Gravado no pedido, e **enviado à transportadora** | `Dom **carloro** Távora, 981 casa 3, Itaoca` |
| Mostrado ao cliente **no resumo** | `Dom **Carlos** Távora, 981 casa 3, Itaoca` |
| O nome **certo** da rua | `Dom **Carloto** Távora` |

O cliente digitou "carloro" (erro dele). A agente **"corrigiu" para "Carlos"
apenas no texto do resumo** e mandou o original à transportadora. O cliente
confirmou com "sim", e a entrega `1255098` nasceu para o endereço que ele nunca
leu.

**O resumo existe exatamente para impedir isso.** Ele é a prova de que o cliente
viu o que está autorizando. Um resumo que pode divergir do pedido torna a
confirmação sem valor.

---

## 2. Por que I-1 não pegou

A condição 4 exigia que o resumo contivesse o **número do pedido** (e o valor,
quando a conta divulga preço). Era tudo.

**Código igual, endereço diferente: passava.** E o código não leva ninguém a
endereço nenhum — quem decide para onde o motoboy vai é o endereço.

As outras quatro condições também não alcançavam: o estado estava certo, o token
válido, o payload não mudou depois do resumo (o hash batia, porque o que mudou
foi só o **texto na tela**), e a resposta do cliente foi um "sim" claro.

---

## 3. O conserto: a condição 4b

`resumoContemOsEnderecos`, em `lib/entregas/tools/confirmacao-amarrada.ts`. O
resumo encontrado pela condição 4 passa a ser conferido contra os endereços
**gravados no pedido**; divergindo, o veredito é `endereco_nao_confere` e o
"sim" não cria nada.

A mensagem que volta ao modelo diz o que fazer, junto com o dado: *"copie
exatamente o que veio em `payload` e mande o resumo de novo"*.

### Tolerante no que não importa, dura no que importa

A comparação normaliza (minúscula, sem acento, pontuação vira espaço) e exige
que cada pedaço **significativo** do endereço gravado apareça no resumo:

| No resumo | Resultado |
| --- | --- |
| maiúscula, acento, vírgula no lugar de travessão, emoji | **passa** |
| "Avenida" onde o pedido diz "Av." | **passa** |
| texto a mais ("📍 Retirada: … (Ana)") | **passa** |
| "Carlos" onde o pedido diz "carloro" | **recusa** |
| "casa 5" onde o pedido diz "casa 3" | **recusa** |
| resumo **sem o bairro** | **recusa** |

Três regras, cada uma por um modo de falha:

1. **número com fronteira de palavra.** Sem isso, o `3` de "casa 3" valeria pelo
   `3` de "371" — e trocar a casa passaria batido. Foi medido.
2. **palavra de 4 letras ou mais como substring.** "carloro" não está em
   "carlos", que é o caso que esta condição existe para pegar.
3. **palavra curta ignorada** (`rua`, `av`, `dom`). Exigi-la reprovaria
   "Avenida" contra "Av." — reprovar endereço CERTO custa a entrega de quem
   acertou.

Endereço vazio não exige nada: o pedido pode usar a retirada padrão da conta.

---

## 4. Dois fixtures tiveram de mudar, e isso é parte do achado

`RESUMO` (em `confirmacao-amarrada.test.ts`) e `RESUMO_ENVIADO` (em
`entregas-confirmacao.test.ts`) **não traziam endereço nenhum** — eram
`"Pedido 7 · moto. Valor: R$ 12,50. Responda SIM."`.

Resumo de verdade sempre diz para onde a entrega vai. **Os fixtures descreviam
um resumo que não existe**, e é por isso que nenhum teste jamais exerceu a
pergunta "o resumo mostra o endereço certo?". Foram corrigidos para resumos
realistas, com a razão escrita ao lado.

---

## 5. A sabotagem

| Sabotagem | Previsto | Medido |
| --- | --- | --- |
| tirar a condição 4b do veredito | 3 | **3** ✅ |
| a regra sempre APROVA | 5 | **5** ✅ |
| a regra sempre REPROVA (direção oposta) | ≥ 5, nos dois arquivos | **23** ✅ |

As duas direções foram sabotadas de propósito — a lição que esta branch já pagou
duas vezes: sabotar num sentido só mede metade da cerca.

### Os gates

| Gate | Resultado |
| --- | --- |
| `pnpm typecheck` | **exit 0** |
| `pnpm lint` | **exit 0**, 0 erros, 539 avisos (o mesmo número de sempre), nenhum nos arquivos tocados |
| `pnpm vitest run --maxWorkers=2` | `Tests 10 failed \| 23322 passed`, **sem linha `Errors`** — os 10 são os mesmos 5 arquivos pré-existentes |

---

## 6. O que isto NÃO resolve

- **Não valida o endereço contra a realidade.** "carloro" em vez de "Carloto"
  continua passando se o resumo mostrar "carloro" — o cliente aprovou o que
  digitou errado. Pegar isso exige base de endereços (CEP/geocodificação), que o
  produto não tem.
- **Não foi provado pela tela.** O conserto tem unitário e sabotagem; falta um
  turno real em que a agente tente reescrever um endereço e seja recusada.
- **Sobram as outras duas correções** que o mesmo teste real revelou: bairro
  separado por travessão não é reconhecido (a agente contorna sujando o endereço
  com "Fortaleza - CE"), e a agente promete corrigir pedido **já criado**, que
  ela não consegue.
