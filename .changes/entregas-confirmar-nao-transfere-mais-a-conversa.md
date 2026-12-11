---
impacto: capacidade_nova
secao: corrigido
titulo: Confirmar uma entrega deixa de transferir a conversa e de responder "ninguém está disponível"
---

Em contas no modo de observação — aquelas em que a Central digita o pedido no painel da transportadora —, confirmar uma entrega transferia a conversa para um atendente humano. Duas coisas davam errado por causa disso.

A primeira: o cliente que acabara de confirmar o pedido recebia **"Claro! Já estou chamando alguém da equipe para falar com você. No momento ninguém está disponível, mas seu pedido ficou registrado."** — um aviso de transferência, como se ele tivesse pedido um atendente. Ele não pediu: ele confirmou uma entrega, e nada na resposta falava do pedido dele.

A segunda: a transferência deixava o assistente **mudo naquela conversa**. Toda vez que o cliente voltasse a escrever, alguém precisava reativar o atendimento automático na tela antes que o assistente pudesse responder de novo.

As duas eram desnecessárias: o pedido **já chega à Central pela tela de Entregas** no momento em que é confirmado, com a ficha pronta para digitar. A conversa não precisava ir junto.

Agora o cliente ouve algo sobre o pedido dele — *"Pedido SOC-0027 registrado! A Central vai criá-lo no sistema agora."* — com o número, sem promessa de aviso e sem prazo. E o assistente continua atendendo normalmente na mesma conversa.

Quem já usa o módulo não precisa fazer nada — a mudança vale na próxima confirmação.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — a correção vive inteira nas ferramentas do módulo opcional de entregas; com o módulo desinstalado nada disto é alcançável e a operação comum segue intacta. Nenhuma linha do núcleo foi tocada.
