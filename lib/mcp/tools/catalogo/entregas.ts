/**
 * Capacidades de ENTREGAS — módulo opcional de transportadora (ADR-0005).
 *
 * `modulo: "entregas"`: com o módulo não instalado em `/admin/modulos`, estas
 * entradas somem da tela de capacidades, do agente publicado e do cliente MCP
 * externo — ninguém liga o que não existe. Ver `deModuloDesligado` em
 * `./index.ts`.
 *
 * **Pacote `atender`, nunca `vender`** — mesmo racional do `honorarios`:
 * `vender` já consome quase toda a folga do teto de 25 capacidades, e toda
 * capacidade ligada por ele reduz a vaga de outro pacote num agente
 * recém-nascido. Pedir entrega é atendimento de quem já é cliente.
 */
import { declararTools } from "./tipos";

export const TOOLS_ENTREGAS = declararTools([
  {
    name: "crm_entregas_rascunhar",
    category: "write",
    rotulo: "Montar o pedido de entrega",
    explicacao:
      "Guarda o endereço, quem recebe e as observações do pedido que o cliente fez pela conversa, e diz o que ainda falta perguntar.",
    oQueToca: "Pedido de entrega em montagem",
    // Escreve, então não pode anunciar "só consulta" (cerca
    // `catalogo-tools-leigo-friendly`). `atencao` e não `critico`: o rascunho é
    // reversível e não cobra nada — quem cobra é a confirmação.
    risco: "atencao",
    pacotes: ["atender"],
    modulo: "entregas",
  },
  {
    name: "crm_entregas_cotar",
    category: "write",
    rotulo: "Consultar o valor da entrega",
    explicacao:
      "Pergunta o valor oficial ao sistema da transportadora, para o assistente informar o preço sem estimar. Não cria entrega nem gera cobrança.",
    oQueToca: "Cotação no sistema da transportadora",
    // Grava a cotação no pedido, então é escrita. `atencao` e não `critico`:
    // consultar valor não cria entrega nem gera cobrança.
    risco: "atencao",
    pacotes: ["atender"],
    modulo: "entregas",
  },
  {
    name: "crm_entregas_pedir_confirmacao",
    category: "write",
    rotulo: "Pedir o SIM do cliente",
    explicacao:
      "Abre a janela de 10 minutos para o cliente confirmar o pedido com o valor na frente, antes de qualquer cobrança.",
    oQueToca: "Pedido de entrega aguardando confirmação",
    // Ainda não cria entrega nem cobra — mas arma o gatilho que cobra.
    risco: "atencao",
    pacotes: ["atender"],
    modulo: "entregas",
  },
  {
    name: "crm_entregas_confirmar",
    category: "write",
    rotulo: "Criar a entrega depois do SIM",
    explicacao:
      "Confere a confirmação do cliente e pede a entrega ao sistema da transportadora. Gera cobrança e coloca um motoboy na rua — e o piloto não cancela entrega.",
    oQueToca: "Entrega criada no sistema da transportadora",
    // `critico`: atravessa a fronteira do irreversível.
    risco: "critico",
    pacotes: ["atender"],
    modulo: "entregas",
  },
  {
    name: "crm_entregas_consultar",
    category: "read",
    rotulo: "Ver as entregas do cliente",
    explicacao:
      "Lista as entregas da conta do cliente e acha uma pelo número ou pelo código, para responder 'status do 7' sem inventar andamento.",
    oQueToca: "Entregas da conta do cliente",
    risco: "seguro",
    pacotes: ["atender"],
    modulo: "entregas",
  },
]);
