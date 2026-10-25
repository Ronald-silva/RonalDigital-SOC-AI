---
impacto: capacidade_nova
secao: adicionado
titulo: A Central recebe o pedido com a ficha pronta, na ordem do painel, e devolve o código da entrega
---

Quem usa o módulo de entregas tinha de ler a conversa de WhatsApp inteira para digitar o pedido no painel da transportadora: endereço, responsável e número de pedido vinham no meio do texto, e em outra ordem de campos. Agora existe **Atendimento › Entregas**: a fila dos pedidos que esperam, e cada um com a ficha pronta na ordem exata dos campos do painel, com botão de copiar em cada campo e um para a ficha inteira. Campo que o pedido não tem não aparece — nunca vazio, nunca inventado.

Depois de digitar no painel, a pessoa cola o código que ele devolveu em "Já digitei no painel", e a tela confirma qual pedido foi fechado com qual código. É esse código que faz o assistente poder responder quando o cliente perguntar pela entrega; sem ele o assistente diz, com razão, que o pedido ainda não foi criado. O código se grava uma vez só: tentar registrar outro no mesmo pedido, ou o mesmo código em dois pedidos da mesma conta, é recusado com o motivo na tela, em vez de sobrescrever.

O valor cotado aparece para quem atende, com a hora e dizendo o que é: **cotação, não o preço a cobrar** — quem calcula o valor da entrega é o painel, ao salvar. Ele fica fora de tudo o que os botões copiam, justamente para não acabar colado num pedido real. A tela não cria entrega em lugar nenhum: ela transcreve o que a conversa produziu e registra o que a pessoa trouxe de volta.

A porta aparece em **CRM › Ver tudo em CRM**, só onde o módulo de entregas está instalado, e para quem atende (`agent` ou acima) — a ficha mostra nome, endereço e telefone de cliente de terceiro.

**Quem personalizou o menu da empresa precisa marcar a área.** Numa instalação que escolheu as áreas visíveis uma a uma (Configurações › Organização › Menu lateral), a escolha gravada vence, e uma área que não existia no dia em que ela foi feita não entra sozinha: marque "Entregas" ali e aplique. Quem nunca personalizou o menu não precisa fazer nada.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — tela e rotas do módulo opcional de entregas (logística); com o módulo desinstalado a operação comum segue inteira, sem porta, sem rota alcançável e sem tabela. O que tocou o núcleo foi o mínimo para a porta existir: uma linha no catálogo de navegação, um ícone no mapa canônico e uma ação no catálogo de auditoria.
