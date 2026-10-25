# ADR-0008 — A Central tem tela, e `TRANSFERIDO` deixa de ser terminal

- **Status:** aceito em 2026-10-24 pelo dono do projeto (a Tarefa B1 do [plano de execução](../specs/entregas/PLANO-DE-EXECUCAO.md) é a direção dele). Decide a existência da tela da Central e o 18º par da tabela de transições.
- **Data:** 2026-10-24
- **Contexto medido em:** a prova de tela do `SOC-0002` (`evidence/entregas-estagio-3/`), a ordem dos campos do painel em [referência §7.5.6](../specs/entregas/referencia-api-tem-entrega-v2.md), e a leitura das duas specs que se contradizem (abaixo)
- **Specs que mudam:** [SPEC-02](../specs/entregas/02-spec-nucleo-de-entregas.md) §3 (ganha um par) e [SPEC-05](../specs/entregas/05-spec-central-e-handoff.md) §1 (deixa de dizer que nada de interface se constrói)
- **Lei que se aplica:** SPEC-00 §4 ("nunca criar painel de despacho"), P-03 ("nunca inventar"), P-05/I-2 ("cada solicitação cria no máximo uma entrega"), I-3 ("sem retry cego"), I-4 ("só vê o que é seu") e §5 ("spec só muda por ADR curto")

---

## As duas decisões, e por que elas são uma só

### 1. A Central ganha tela

**O que a SPEC-05 §1 dizia:** *"Não se constrói nada de interface. […] A Central
usa o inbox do SOC IA para conversar e o painel do TEM ENTREGA para criar,
cancelar e conferir entregas. Não existe painel de despacho novo."*

**O que foi medido.** O `SOC-0002` provou o ciclo inteiro: mensagem crua →
pedido montado → `TRANSFERIDO`. E mostrou o que sobra para a pessoa: ela abre a
conversa do WhatsApp e vai catando endereço, responsável e número de pedido
dentro do texto, com o painel aberto do lado, em outra ordem de campos. Cada
campo fora de ordem é uma ida e volta do olho, e é onde nasce erro de digitação
— num formulário cujo erro despacha um motoboy para o endereço errado.

Com isso, a economia que o módulo entrega hoje é pequena, e o argumento de venda
é fraco: "o assistente conversa" em vez de "sua Central para de digitar".

**Decisão \[Proj\]: existe uma tela, e ela não despacha nada.** `/app/entregas`
lista os pedidos que esperam, mostra a ficha na ordem medida do painel, com um
botão de copiar por campo, e recebe de volta o código que o painel devolveu.

**Por que isso NÃO é o "painel de despacho" que a SPEC-00 §4 proíbe.** Despachar
é escolher motoboy, calcular frete, roteirizar e acionar a entrega. A tela não
faz nenhuma dessas quatro coisas, e não pode: ela não chama a API do TEM ENTREGA
em caminho nenhum, não tem tabela de preço, não conhece motoboy e não decide
rota. O que ela faz é **transcrever**, na ordem certa, o que a conversa já
produziu — e registrar um fato que a pessoa trouxe de volta. Quem cria a entrega
continua sendo a pessoa, no painel da Jura. A frase da SPEC-00 §4 segue inteira;
a da SPEC-05 §1 não, e é ela que esta ADR altera.

### 2. `TRANSFERIDO → CRIADO` entra na tabela

**As duas specs se contradiziam, e ninguém havia notado.** A SPEC-05 §4 decide o
comando da Central assim: *"O código valida: a conversa tem a solicitação `{n}`;
**ela está em `TRANSFERIDO` ou `INCERTO`** […] Validado, grava `tem_entrega_cod`,
leva a solicitação a `CRIADO`"*. A tabela da SPEC-02 §3, no mesmo repositório,
lista só o gêmeo `INCERTO → CRIADO | Central | Código informado por pessoa` — e
declara `TRANSFERIDO` **terminal**. O código seguia a SPEC-02: `TRANSICOES`
trazia `TRANSFERIDO: []`.

**O custo de manter o terminal.** O código do painel é o único caminho de volta
que o módulo tem (I-4: a consulta só vale para código registrado na conta). Sem
ele:

- a entrega EXISTE e o registro afirma, para sempre, que ela foi apenas
  "transferida" — nunca criada. Quem for medir o ranking de motivos para decidir
  o que automatizar em seguida (SPEC-07) lê um módulo que nunca criou nada;
- o cliente pergunta "onde está minha entrega?" e a agente responde "este pedido
  ainda não foi criado no sistema da transportadora", que é falso.

**Decisão \[Proj\]: o par entra.** `TRANSFERIDO: ["CRIADO"]`, e `TRANSFERIDO`
sai de `ESTADOS_TERMINAIS`. Venceu a SPEC-05 porque é a spec que descreve o
mecanismo, e porque sem ela o módulo não tem caminho de volta nenhum.

**Por que isso não fere I-2 nem I-3.** Os dois invariantes protegem contra uma
**segunda criação**. Esta transição não cria nada: nenhum caminho dela chama
`solicitar`, e o código vem de fora, digitado por quem o leu no painel. É o
mesmo desenho de `INCERTO → CRIADO`, que existe desde o primeiro dia pela mesma
razão. A escrita é uma instrução só, com `tem_entrega_cod is null` no WHERE: o
código se escreve UMA vez, e a segunda tentativa recusa em vez de sobrescrever.
E `TRANSFERIDO` ganhou **uma** saída, não um caminho de volta: um pedido que foi
à Central não volta a `RASCUNHO`, a `COTADO` nem a `ENVIANDO`
(`tests/unit/../estados.test.ts`, caso "TRANSFERIDO só sai por CRIADO").

## Opções consideradas

| Opção | Por que não |
| --- | --- |
| **Manter `TRANSFERIDO` terminal e só gravar o código** | Funcionaria para a consulta (`crm_entregas_consultar` só precisa de `tem_entrega_cod`), e por isso é tentadora. Mas deixa o registro mentindo: entrega que existe fica "transferida" para sempre, e nenhuma medição de autonomia (SPEC-07) consegue separar "a Central resolveu" de "ninguém resolveu" |
| **Criar um estado novo, `CRIADO_PELA_CENTRAL`** | Um 11º estado para distinguir quem digitou. O `state` não é o lugar dessa pergunta — quem a responde é o audit (`entregas.codigo_registrado`, que tem ator, hora e os dois números). Estado novo multiplicaria a tabela de transições por um dado que já existe em outro lugar |
| **Não ter tela: a Central informa o código por comando na conversa (`#codigo {n} {cod}`, SPEC-05 §4)** | É o desenho original e **não foi descartado** — segue válido e pode conviver. O que ele não resolve é o trabalho de fora: o comando devolve o código, mas a pessoa continua catando endereço na conversa para digitar no painel. A ficha ordenada é o que B1 entrega; o comando é um atalho para quem já está no inbox |
| **Esperar a criação automática (A1/D1) e não construir tela** | A A1 travou (chaves de demonstração mortas) e a D1 depende de resposta de terceiro. A tela não depende de nenhuma das duas, funciona com preço travado, e é o que mostra valor ao cliente agora |

## O que esta ADR NÃO autoriza

- **Não autoriza dizer preço.** O valor cotado aparece na tela para a Central —
  que é gente e pode vê-lo —, rotulado como cotação, com a hora, e **fora** de
  tudo o que o botão copia: colar cotação num pedido real cobraria o valor
  errado (ADR-0007). A trava de `preco_divulgavel` para o cliente segue intacta.
- **Não autoriza chamar `solicitar`.** A tela não tem esse botão e a rota não tem
  esse caminho. Isso sai pela D1, por resposta do Sr. Raimundo.
- **Não autoriza alcançar `REJEITADO`.** Continua inalcançável (ADR-0006).
- **Não autoriza cancelar nem descartar pela tela.** `#descartar {n}` (SPEC-05
  §4, `INCERTO → ABANDONADO`) segue sem tela; quem a quiser abre tarefa própria.

## Como se prova

| O que | Onde |
| --- | --- |
| A ficha sai na ordem medida do painel, e campo sem valor não aparece (AC-05-02) | `lib/entregas/central/ficha.test.ts` |
| A ficha NUNCA leva valor cotado para a área de transferência | `lib/entregas/central/ficha.test.ts` |
| `TRANSFERIDO` tem exatamente uma saída, e é `CRIADO` | `lib/entregas/estados.test.ts` |
| A lista de onde a Central fecha é DERIVADA da tabela, não escrita à mão | `lib/entregas/central/fila.test.ts` |
| O código se escreve uma vez; estado errado, código em uso e pedido de outra organização recusam com motivo (AC-05-05) | `lib/entregas/central/fila.test.ts` |
| A organização entra em todo WHERE e em todo JOIN | `lib/entregas/central/fila.test.ts` |
