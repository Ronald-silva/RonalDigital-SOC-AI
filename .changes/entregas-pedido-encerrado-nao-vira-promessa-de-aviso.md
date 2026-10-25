---
impacto: capacidade_nova
secao: corrigido
titulo: O assistente deixa de prometer um aviso que ninguém dá, e diz a verdade sobre pedido encerrado
---

Quando o cliente perguntava pela entrega no WhatsApp, o assistente podia responder que **"a Central ainda está confirmando com a transportadora"** e que **"assim que tiver novidade, te aviso"**. Medido numa conversa real: a frase saiu sobre um pedido que tinha sido **abandonado** — ninguém estava confirmando nada, e nenhum aviso ia chegar. O cliente desligava esperando um retorno que não existe, porque não há nada rodando por trás da conversa: quem volta a ela é o cliente ou a Central, nunca um processo automático.

A causa não era o texto do assistente, era o que o sistema mandava ele dizer. Para qualquer pedido sem o código da transportadora — ainda em montagem, esperando o SIM, com a ficha na Central, em conferência, recusado ou abandonado — ele recebia **uma única frase**, igual para os seis casos, e a instrução de dizer que a Central confirma.

Agora cada situação recebe a sua, e todas carregam a proibição de prometer retorno, aviso ou prazo:

- pedido **abandonado ou recusado** é dito como encerrado, com a oferta de montar um pedido novo — nunca como algo em andamento;
- pedido **em montagem** faz o assistente retomar a conversa de onde parou, em vez de anunciar uma espera;
- pedido **com a ficha na Central** ou **em conferência** são os dois únicos casos em que a Central é citada, porque são os dois em que existe mesmo uma pessoa com o pedido na mão.

Quando o sistema da transportadora não responde, o assistente passa a dizer exatamente isso e a oferecer consultar de novo, em vez de mandar o cliente aguardar uma confirmação que não foi pedida a ninguém. E a lista de entregas deixa de afirmar que "o andamento é confirmado pela Central": ela não traz andamento nenhum, e agora diz isso.

Quem já usa o módulo não precisa fazer nada — a mudança vale na próxima mensagem.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — a correção vive inteira nas ferramentas do módulo opcional de entregas; com o módulo desinstalado nada disto é alcançável e a operação comum segue intacta. Nenhuma linha do núcleo foi tocada.
