---
impacto: capacidade_nova
secao: corrigido
titulo: O resumo que o cliente confirma não pode mais mostrar um endereço diferente do que vai para a transportadora
---

O assistente podia mostrar ao cliente um endereço e enviar outro à transportadora. Medido numa entrega real, com motoboy na rua: o cliente digitou o nome da rua com um erro, o assistente **"corrigiu" o nome apenas no texto do resumo** e mandou o original. O cliente respondeu "sim" a um endereço que nunca foi enviado, e a entrega nasceu para o que estava gravado.

A conferência que protege esse momento só exigia que o resumo trouxesse o **número do pedido**. Número igual e endereço diferente passava — e é o endereço, não o número, que decide para onde o motoboy vai.

Agora o resumo também precisa mostrar os **dois endereços do pedido**. Se o assistente escrever um endereço diferente do que está gravado, o "sim" do cliente não cria nada: ele é avisado de que o resumo não confere e orientado a copiar o endereço exato e reenviar.

A conferência é tolerante com o que não muda o endereço e dura com o que muda. Maiúscula, acento, vírgula no lugar de travessão, emoji e texto a mais passam; "Avenida" onde o pedido diz "Av." passa. Já um nome de rua trocado, um número de casa diferente ou um resumo sem o bairro são recusados.

**O que isto não faz:** não confere se o endereço existe. Um erro de digitação que o próprio cliente cometeu e confirmou continua valendo — para pegar isso seria preciso consultar uma base de endereços, que o sistema não usa.

Quem já usa o módulo não precisa fazer nada — a mudança vale no próximo pedido.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — a correção vive inteira nas ferramentas do módulo opcional de entregas; com o módulo desinstalado nada disto é alcançável e a operação comum segue intacta. Nenhuma linha do núcleo foi tocada.
