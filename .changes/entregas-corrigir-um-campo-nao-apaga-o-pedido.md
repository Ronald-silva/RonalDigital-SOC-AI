---
impacto: capacidade_nova
secao: corrigido
titulo: O assistente deixa de perder o que o cliente já disse quando ele corrige um campo do pedido de entrega
---

Montando um pedido de entrega pelo WhatsApp, o assistente guardava **apenas o último campo que o cliente tinha dito** — e apagava o resto. Quem dizia o endereço de coleta, depois o de entrega, depois o nome de quem recebe, via o pedido ficar só com o nome: os dois endereços sumiam do rascunho.

Medido em quatro conversas reais, nas 24 chamadas que ficaram registradas: o assistente manda ao sistema **só o campo que acabou de aprender**, um por vez. O sistema, do outro lado, tratava cada chamada como se fosse o pedido completo e regravava tudo a partir dela.

Os quatro campos que o pedido exige para cotar se recuperavam por acidente, porque o sistema reclamava do que faltava até o assistente mandar tudo de novo — ao custo de perguntas repetidas ao cliente. **Dois campos não se recuperavam nunca**, porque nada reclamava deles:

- a **observação** ("frágil, ligar ao chegar") e a **descrição** do que está sendo enviado sumiam em silêncio, e a Central recebia a ficha sem elas;
- um **endereço de coleta próprio**, diferente do endereço padrão da conta, voltava para o padrão sem nenhum aviso — o motoboy seria mandado para o lugar errado, e nada na tela diria que o cliente havia pedido outro.

Agora o pedido é o que já está gravado, com o que o cliente acabou de dizer por cima: o campo que a chamada não trouxe fica como estava. Para trocar um campo, o assistente manda o valor novo. O cliente que corrige o endereço no meio da conversa não é mais perguntado de novo sobre o que já tinha respondido, e o pedido chega inteiro à Central.

Quem já usa o módulo não precisa fazer nada — a mudança vale na próxima mensagem.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — a correção vive inteira nas ferramentas do módulo opcional de entregas; com o módulo desinstalado nada disto é alcançável e a operação comum segue intacta. Nenhuma linha do núcleo foi tocada.
