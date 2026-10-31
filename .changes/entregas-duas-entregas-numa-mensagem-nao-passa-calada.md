---
impacto: capacidade_nova
secao: corrigido
titulo: Pedir duas entregas na mesma conversa deixa de sobrescrever a primeira em silêncio
---

Quando o cliente pede **duas entregas de uma vez** pelo WhatsApp, o assistente monta só uma. A conversa guarda um pedido por vez, e a segunda entrega entrava por cima da primeira — que desaparecia sem nada avisar, nem ao cliente nem a quem está na Central.

O caso pior era quando a segunda entrega saía do mesmo endereço de coleta e o cliente não o repetia: o pedido virava uma mistura — o endereço de coleta da primeira, o endereço de entrega e o destinatário da segunda — e seguia para a cotação e para o resumo parecendo perfeitamente normal. Um pedido que ninguém fez.

Agora, quando uma mensagem troca de uma vez dois ou mais dados **que já estavam preenchidos**, o assistente é avisado disso junto com o pedido, e recebe a orientação de confirmar com o cliente qual entrega vale, terminar essa até o fim e só então começar a próxima. Corrigir **um** dado — "na verdade é na Beira Mar" — continua sendo tratado como correção normal e não dispara aviso nenhum.

**O que isto ainda não faz:** duas entregas na mesma conversa continuam não sendo possíveis. A mudança torna a perda visível, não a evita — atender duas de uma vez é uma mudança maior, e está registrada para ser feita com cuidado.

Quem já usa o módulo não precisa fazer nada — a mudança vale na próxima conversa.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — a correção vive inteira nas ferramentas do módulo opcional de entregas; com o módulo desinstalado nada disto é alcançável e a operação comum segue intacta. Nenhuma linha do núcleo foi tocada.
