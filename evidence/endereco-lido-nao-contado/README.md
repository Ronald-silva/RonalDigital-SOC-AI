# O endereço é LIDO, não contado por vírgulas

- **Data:** 2026-11-01
- **De onde veio:** o dono do projeto, depois de ver a agente pedir um bairro que o cliente já tinha dado — *"é preciso aplicar máscaras apropriadas para formatar os dados dos endereços"*
- **Resultado:** 7 de 7 endereços reais passam, cada parte no campo certo. Antes eram 3 falhas e 2 com campos trocados

Saída bruta em [`medicao.txt`](medicao.txt).

---

## 1. O defeito, medido nos sete endereços desta operação

`enderecoServeParaCotar` exigia **três pedaços separados por vírgula**.
`enderecoParaApi` montava `RUA,NUMERO,BAIRRO,CIDADE,ESTADO` cortando pelo mesmo
critério.

| Endereço | Checagem | Campo "número" | Campo "bairro" |
| --- | --- | --- | --- |
| `Silveira Filho, 371, Jóquei Clube` | passa | `371` | `JOQUEI CLUBE` |
| `Silveira filho, 371 - jóquei clube` | **falha** | — | — |
| `Dom Carloto Távora, 981 casa 3, Itaoca` | passa | `981 CASA 3` | `ITAOCA` |
| `Dom Carloto Távora, 981, casa 3 - Itaoca` | passa | `981` | **`CASA 3 - ITAOCA`** |
| `Rua Padre Valdevino, 1899, Aldeota` | passa | `1899` | `ALDEOTA` |
| `Av. Beira Mar 1000 Meireles` | **falha** | — | — |
| `Rua Raimundo Resende, 55 - Dionísio Torres` | **falha** | — | — |

**Três falhas e dois com o campo errado.** E `Rua X, 371 - Bairro` é como se
escreve endereço no Brasil.

### O que isso causou numa conversa real (01/11, 13:14)

```
cliente: Silveira filho, 371 - jóquei clube
agente:  …esse endereço tem número? Se tiver só rua…
cliente: Não tem complemento. Esse é o endereço correto.
agente:  …esse endereço tem número?
```

Um endereço que tinha **371**. A agente não sabia **o que** faltava — `falta`
nomeia o CAMPO (`endereco_entrega`), nunca o que falta dentro dele —, então ela
chutava, e o chute ficava absurdo. O cliente teve de escrever o mesmo endereço
três vezes.

E ela "resolveu" sozinha acrescentando `, Fortaleza - CE` no fim, só para
alcançar três vírgulas — **sujando o endereço que vai à transportadora** para
passar numa checagem nossa.

---

## 2. O conserto: `partesDoEndereco`

Vírgula, travessão e espaço separam igual. Depois procura-se **o número**: o que
vem antes é a rua, o que vem depois é bairro, cidade e estado.

**O complemento é reconhecido**, por lista de pistas (`casa`, `apto`, `bloco`,
`quadra`, `sala`, …) ou por conter dígito. Sem isso, `"981, casa 3 - Itaoca"` e
`"10, Centro, Caucaia"` são indistinguíveis — os dois têm duas partes depois do
número — e decidir pela posição erra um deles.

O complemento viaja **junto do número** (`981 CASA 3`), que é onde ele já ia
quando o endereço vinha todo por vírgulas e a transportadora geocodificou
certo. A API não tem campo próprio para ele.

### Depois: 7 de 7

```
passa  "Silveira filho, 371 - jóquei clube"        -> numero="371"       bairro="JOQUEI CLUBE"
passa  "Av. Beira Mar 1000 Meireles"               -> numero="1000"      bairro="MEIRELES"
passa  "Rua Raimundo Resende, 55 - Dionísio Torres"-> numero="55"        bairro="DIONISIO TORRES"
passa  "Dom Carloto Távora, 981, casa 3 - Itaoca"  -> numero="981 CASA 3" bairro="ITAOCA"
```

Os que já funcionavam saem idênticos — sem regressão.

---

## 3. ⭐ Provado pela ponta, em duas conversas

### Endereço incompleto vira a pergunta CERTA (16:50)

```
cliente: Preciso de um pedido para a rua Silva Paulet 1345
agente:  Qual o bairro da Rua Silva Paulet, 1345? E quem recebe a entrega lá?
```

**"Qual o bairro"** — não mais "esse endereço tem número?". A agente agora sabe
o que falta porque o endereço foi lido.

### Endereço sem vírgula nenhuma, numa mensagem só (17:04)

```
cliente: Preciso de uma entrega na RUA JOSE VILAR 2002 ALDEOTA para a Lúcia
agente:  Pedido SOC-0028
         • Retirada: Rua Raimundo Resende, 55, Dionísio Torres (com Ronald)
         • Entrega: Rua José Vilar, 2002, Aldeota (recebe Lúcia)
         Confirma esse pedido com um SIM?
```

**Uma mensagem do cliente, zero perguntas, resumo em 28 segundos.** O endereço
sem pontuação virou rua, número e bairro; a coleta entrou do padrão da conta.

Confirmado, a entrega foi criada de verdade: código **`1255146`**, 1,01 km, no
mesmo minuto.

---

## 4. A sabotagem, e o erro de previsão que ela expôs

| Sabotagem | Previsto | Medido |
| --- | --- | --- |
| voltar a contar vírgulas | ≥ 3 | **1** ❌ |
| complemento vira bairro | 2 | **2** ✅ |

⚠️ **A primeira previsão errou por causa do MEU teste, não do código.** Os três
endereços que voltariam a falhar estão dentro de **um único `it()`**, num laço —
e a suíte conta **um** vermelho. Prever em "coisas quebradas no mundo" em vez de
"casos de teste" dá a conta errada.

**É a terceira previsão errada nesta branch, e as três pelo mesmo motivo
diferente.** O hábito que fica: **prever em casos de teste**, e desconfiar de
laço dentro de `it()` — ele sub-reporta o estrago.

### Os gates

| Gate | Resultado |
| --- | --- |
| `pnpm typecheck` | **exit 0** |
| `pnpm lint` | **exit 0**, 0 erros, 539 avisos (o número de sempre), nenhum nos arquivos tocados |
| `pnpm vitest run --maxWorkers=2` | `Tests 10 failed \| 23333 passed`, sem linha `Errors` — os 10 são os mesmos 5 arquivos pré-existentes |

---

## 5. O que isto NÃO resolve

- **Não valida se o endereço existe.** `Dom carloro Távora` continua passando —
  é a rua que o cliente digitou. Quem pegou isso foi a geocodificação da
  transportadora, não nós.
- **Bairro com dígito no nome seria lido como complemento.** Não há nenhum assim
  em Fortaleza, mas a heurística é heurística.
- **O `falta` continua nomeando o CAMPO, não o que falta dentro dele.** A agente
  acertou a pergunta porque o endereço foi lido, não porque a resposta da
  ferramenta ficou mais específica. Se o leitor errar, ela volta a chutar.
