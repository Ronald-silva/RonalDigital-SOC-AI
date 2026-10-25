---
impacto: capacidade_nova
secao: corrigido
titulo: O pedido de entrega que espera o SIM do cliente deixa de travar o assistente num laço
---

Depois de enviar o resumo e pedir o SIM, um pedido de entrega ficava num estado que o assistente não sabia sair. Se ele tentasse reenviar o resumo — porque o cliente demorou, perguntou outra coisa ou não respondeu —, o sistema recusava dizendo **"o pedido ainda não foi cotado"** e mandava cotar de novo. A frase era falsa: o pedido estava cotado. E cotar não resolvia nada, porque não mudava o estado. O assistente voltava a tentar, recebia a mesma recusa, e cada volta gastava uma **consulta de preço de verdade** no sistema da transportadora.

Medido em duas conversas reais: o assistente só escapou porque, por conta própria, voltou a montar o pedido do zero — o que apagava a cotação e fazia o cliente receber o mesmo resumo outra vez.

Agora cada situação recebe a resposta verdadeira:

- **o resumo já foi enviado e a janela ainda vale** — o assistente é avisado disso e orientado a esperar a resposta do cliente, sem reenviar o resumo e sem consultar preço de novo;
- **passaram os 10 minutos sem resposta** — a janela se fecha sozinha e o pedido volta a poder receber um resumo novo, em vez de ficar parado;
- **o pedido ainda não foi cotado mesmo** — a mensagem continua a mesma, porque ali ela é verdadeira.

Duas consequências para quem opera: o preço que o cliente viu no resumo passa a valer até ele responder (nada é recotado por baixo do resumo), e repetir uma informação que já estava no pedido deixa de apagar a cotação e de fazer o cliente receber o resumo duas vezes.

Quem já usa o módulo não precisa fazer nada — a mudança vale na próxima conversa.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — a correção vive inteira nas ferramentas do módulo opcional de entregas; com o módulo desinstalado nada disto é alcançável e a operação comum segue intacta. Nenhuma linha do núcleo foi tocada.
