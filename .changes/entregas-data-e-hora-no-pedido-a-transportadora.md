---
impacto: capacidade_nova
secao: corrigido
titulo: O pedido enviado à transportadora passa a levar data e hora, sem as quais nenhuma entrega era criada
---

Nenhuma entrega chegava a ser criada no sistema da transportadora. O pedido saía sem **data e hora da entrega**, que são campos obrigatórios — e a transportadora respondia "OK" com a recusa escrita dentro da resposta, não no código de status.

Medido na primeira criação real: a resposta veio como sucesso, com `data_entrega: campo nao informado!` e `hora_entrega: campo nao informado!` no corpo. Nenhuma entrega nasceu, nenhum motoboy foi acionado e nada foi cobrado.

O sistema tratou isso corretamente — não confiou no "OK", marcou o pedido como *em conferência* em vez de recusado (porque não dava para saber se a entrega tinha nascido), mandou para a Central e **não tentou de novo**, já que uma segunda tentativa poderia criar a entrega em duplicata. Foi a primeira vez que essa proteção foi exercitada numa situação real.

Agora o pedido leva data e hora do momento em que o cliente confirma, no **fuso da organização**. O fuso importa: uma instalação cujo servidor roda em UTC enviaria a entrega três horas adiantada e, perto da meia-noite, no dia seguinte. Há ainda alguns minutos de folga, para a transportadora não recusar um horário que acabou de passar enquanto o pedido viajava.

Quem já usa o módulo não precisa fazer nada — a mudança vale no próximo pedido.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — a correção vive inteira nas ferramentas do módulo opcional de entregas; com o módulo desinstalado nada disto é alcançável e a operação comum segue intacta. Nenhuma linha do núcleo foi tocada.
