---
impacto: capacidade_nova
secao: corrigido
titulo: O assistente passa a entender o endereço como as pessoas escrevem, em vez de exigir vírgulas
---

O assistente só reconhecia um endereço completo quando ele vinha com **vírgulas** separando rua, número e bairro. Quem escrevesse do jeito mais comum no Brasil — `Rua Silveira Filho, 371 - Jóquei Clube` — via o assistente pedir de novo o bairro que acabara de informar.

Medido em sete endereços reais de uma operação: **três eram recusados e dois eram aceitos com os campos trocados** — o bairro ia parar no campo do número, ou o complemento ("casa 3") ocupava o lugar do bairro no pedido enviado à transportadora.

Numa conversa real o cliente respondeu *"esse é o endereço correto"*, e o assistente chegou a perguntar se o endereço "tem número" — de um endereço que tinha 371. Ele não sabia **o que** faltava, só que o endereço não servia.

Agora o endereço é lido, não contado: o sistema encontra o número, entende que o que vem antes é a rua e o que vem depois é o bairro, e aceita vírgula, travessão ou nada separando. Complementos como "casa 3" ou "apto 302" são reconhecidos como complemento e viajam junto do número, sem ocupar o lugar do bairro.

Os sete endereços da medição passaram a funcionar, com cada parte no campo certo — inclusive `Av. Beira Mar 1000 Meireles`, sem nenhuma vírgula. Endereço sem número ou sem bairro continua sendo recusado antes de gastar uma consulta de preço, que é o que faz o assistente perguntar em vez de cotar uma rota que não existe.

Quem já usa o módulo não precisa fazer nada — a mudança vale no próximo pedido.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — a correção vive inteira nas ferramentas do módulo opcional de entregas; com o módulo desinstalado nada disto é alcançável e a operação comum segue intacta. Nenhuma linha do núcleo foi tocada.
