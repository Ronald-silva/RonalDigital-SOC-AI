---
impacto: nada_mudou
secao: adicionado
titulo: Base de banco do módulo de entregas (Estágio 1), ainda sem tela, rota nem canal
---

O baseline passa a trazer `public.fn_entregas_provisionar()`, a função que cria as quatro tabelas do módulo de entregas (`delivery_accounts`, `delivery_account_contacts`, `delivery_requests`, `delivery_api_calls`) — mas **só onde o módulo for instalado** (ADR-0002). Nada chama a função ainda e o módulo não está no catálogo de módulos instaláveis, então nenhuma instalação ganha tabela, tela, rota ou menu com esta versão, e quem atualiza não precisa fazer nada.

O que já fica decidido no banco: as chaves da conta ficam cifradas e só o servidor as lê; o registro das chamadas externas é append-only (nem o service role apaga ou reescreve); contatos e solicitações de organizações diferentes não se enxergam; só pode haver uma entrega em montagem por conversa; e cada transição de estado é um UPDATE atômico por estado e revisão, de modo que duas confirmações simultâneas não geram duas entregas. Quando o contato é anonimizado, o conteúdo das solicitações dele (nomes e endereços) é apagado.

Contribuição do fork Ronald-silva/RonalDigital-SOC-AI. Destino declarado (CLAUDE.md, DoD 18): **extensão** — módulo oficial de nicho (logística), fora do núcleo; a operação comum segue inteira sem ele.
