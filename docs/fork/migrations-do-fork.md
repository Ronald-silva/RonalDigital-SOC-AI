# Migrations próprias deste fork: a faixa 9000+

> Decisão de 2026-10-20, do dono do projeto. Vale para **toda** migration escrita
> neste fork, não só para a do módulo de entregas.

## A regra

**Migration própria deste fork nasce na faixa `9000+`.** A próxima livre sai do
comando abaixo, nunca de memória nem da sequência do produto:

```bash
git fetch upstream
# o maior NNNN da faixa do fork, em tudo que existe aqui e no produto:
{ git ls-tree -r --name-only upstream/main -- supabase/migrations;
  git ls-tree -r --name-only origin/main   -- supabase/migrations;
  ls supabase/migrations; } \
  | sed 's#.*/##' | sed -nE 's#^[0-9]{14}_(9[0-9]{3})_.*#\1#p' | sort -n | tail -1
```

Sem saída, a faixa está vazia e a primeira é a `9001` — que é a do núcleo de
entregas (`supabase/migrations/20261020235901_9001_entregas_nucleo.sql`).

## São DUAS identidades, e as duas colidem

O `NNNN` não é a única identidade da migration. **O timestamp é a identidade que o
Supabase usa**, e dois iguais quebram `db push` e `db reset`. A faixa 9000+ resolve
o `NNNN` e não encosta no timestamp.

Medido no mesmo dia: com o `NNNN` já consertado para `9001`, o timestamp
`20261020120000` ainda colidia com `20261020120000_0691_banco_externo_db_type_e_aviso.sql`
do upstream — e quem pegou foi o hook de pre-commit, não eu. Os timestamps do
upstream caem em horas redondas (`120000`, `130000`) e numa fileira de segundos
(`000001`…`000006`); por isso a 9001 ficou em `235901`, que é hora real e fora
desses dois padrões.

Antes de fechar o nome, meça os timestamps ocupados na mesma população do hook
(todas as refs locais e remotas, mais o disco):

```bash
{ for r in $(git for-each-ref --format='%(refname)' refs/heads refs/remotes); do
    git ls-tree -r --name-only "$r" -- supabase/migrations 2>/dev/null; done; ls supabase/migrations; } \
  | sed 's#.*/##' | sed -nE 's#^([0-9]{14})_.*#\1#p' | sort -u | tail -20
```

O hook de pre-commit reprova timestamp repetido sozinho, então a garantia não
depende de ninguém lembrar deste parágrafo. Ele existe para você não descobrir a
colisão só na hora do commit, como aconteceu aqui.

## Por que não a sequência do produto

A doutrina do upstream (`CLAUDE.md`, "Migrations & Banco") manda pegar o próximo
`NNNN` sequencial. Ela foi escrita para quem contribui **de volta** ao produto,
onde "quem mescla primeiro fica com o número". Num fork que acompanha o upstream,
a mesma regra produz colisão garantida, e isto foi medido, não suposto:

| Medição (2026-10-20) | Resultado |
|---|---|
| Número escolhido primeiro para o módulo de entregas | `0655` |
| `0655` no `upstream/main` | **já existe** — `20261019000002_0655_avisos_de_tarefa_na_central.sql` |
| Atraso deste fork em relação ao `upstream/main` | 1341 commits |
| Maior `NNNN` no `upstream/main` | 0705 |
| Migrations próprias que o fork tinha antes desta | **nenhuma** |

No dia em que o upstream for trazido para dentro, dois arquivos reivindicariam a
`0655` e `tests/unit/manifest-x-migrations.test.ts` reprovaria por número
repetido — um gate do próprio fork, vermelho por um número escolhido meses antes.

**`0706` não resolve, só adia:** é o próximo acima do teto de hoje, e o upstream
vai criar a `0706` dele. A faixa alta é a única escolha que não tem data de
validade.

## Por que os gates aceitam

`tests/unit/manifest-x-migrations.test.ts` reprova `NNNN` **repetido** e
timestamp **repetido**. Ele não exige sequência, não exige contiguidade e não tem
teto. Para conferir em vez de acreditar nesta linha:

```bash
grep -nE "duplicad|repetid|sequenc" tests/unit/manifest-x-migrations.test.ts
```

O `pnpm checar:colisao-de-migration` mede contra `origin/main` — que **neste
clone é a main do fork**, não a do produto. Ele é necessário e não é suficiente:
a pergunta do número também passa pelo `upstream/main`, com o comando do topo
deste arquivo.

## O que continua valendo igual

Nada aqui afrouxa o resto da doutrina de migrations do produto: a **tripla**
(arquivo em `supabase/migrations/` + apêndice idempotente no `supabase/baseline.sql`
+ linha `-- manifest:` no cabeçalho) é exigida pelo hook de pre-commit e pelos
gates, e vale para a faixa 9000+ como para qualquer outra.
