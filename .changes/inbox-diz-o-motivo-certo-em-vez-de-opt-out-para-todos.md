---
impacto: nada_mudou
secao: corrigido
titulo: A Inbox para de dizer que o contato pediu descadastro quando ele só foi passado para um atendente
---

Quando o assistente não respondia, a Inbox mostrava sempre a mesma frase: *"O contato pediu para não receber mensagens (opt-out)"*, com o aviso em vermelho de conformidade. Ela estava certa para quem pediu mesmo para sair — e errada nos outros dois casos em que o assistente se cala, que o motor juntava no mesmo sinal: o atendimento que foi **passado para uma pessoa da equipe**, e o contato marcado como **pessoal**. Nos dois, a tela afirmava um descadastro que não houve, e afirmava justamente sobre o cliente que acabara de ser atendido por alguém — quem lia o histórico concluía que ele tinha saído. Agora cada situação tem a sua frase e o seu tom: o descadastro continua em vermelho de conformidade, enquanto "o atendimento está com uma pessoa da equipe" e "este contato é pessoal" aparecem em aviso neutro, porque não são infração nem erro. **O que é barrado não mudou:** as três situações seguem impedindo o envio exatamente como antes, e um teste reprova quem afrouxar qualquer uma delas ao mexer no texto. Nada precisa ser feito ao atualizar.
