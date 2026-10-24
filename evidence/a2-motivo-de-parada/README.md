# Prova pela tela — os três motivos de parada na Inbox (Tarefa A2)

- **Data:** 2026-10-24
- **Commit do código:** `69b06e993`
- **Onde:** Inbox local, imagem `deskcomm-app:local` reconstruída com a correção
- **Conversa:** a mesma nas três capturas; o que muda é só o `vetoed_code`

## O que foi provado

| Captura | `vetoed_code` | Título na tela | Tom |
| --- | --- | --- | --- |
| [1](1-atendimento-humano.png) | `atendimento_humano` | O assistente não responde aqui | neutro |
| [2](2-contato-pessoal.png) | `contato_pessoal` | O assistente não responde aqui | neutro |
| [3](3-contato-bloqueado.png) | `contato_bloqueado` | Resposta bloqueada por conformidade | vermelho |

As três frases são distintas, e **só a terceira fala em opt-out** — que é o
defeito que a tarefa veio consertar: antes, as três diziam a frase da terceira.

## ⚠️ O que esta prova NÃO cobre, e por quê

As capturas foram feitas **inserindo o `vetoed_code` na tabela
`before_send_traces`**, não deixando o motor produzi-lo num turno real. Então
elas provam a metade da tela: dado o código, a Inbox diz a frase certa, com o
tom certo.

A outra metade — o motor emitir o código certo para cada condição — está provada
por teste, em `lib/agent-engine/guardrails/motivo-de-parada.test.ts`, com
sabotagem nos dois sentidos (colapsar os motivos: 3 vermelhos; afrouxar a
guarda: 4, com a cerca disparando).

**A prova de ponta a ponta que falta** é um turno real com `force_human = true`
chegando à tela sem passar pelo banco à mão. Ela não foi feita, e quem retomar a
tarefa não deve supor que foi.

## Um achado que a prova rendeu, e que o teste verde escondia

A primeira tentativa mostrou *"Resposta segurada pela proteção do número"* — a
frase ANTIGA, de código desconhecido. O contêiner rodava a imagem construída
horas antes, e `atendimento_humano` caía no ramo padrão.

O teste unitário estava verde o tempo todo. Sozinho, ele não mostraria que o que
o usuário vê depende de um rebuild da imagem — que é exatamente a razão de a
doutrina do projeto exigir prova pela tela.
