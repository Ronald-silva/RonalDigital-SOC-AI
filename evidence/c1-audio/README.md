# C1 · situação 2 — "manda áudio em vez de texto"

- **Data:** 2026-10-31, 21:04–21:10 UTC
- **Onde:** WhatsApp real, cliente `+5585991993833` → agente `558591575525`, agente `Jura Express (teste)` v4 (`deepseek-v4-pro`)
- **Veredito:** ✅ **funciona** — o pedido inteiro foi montado **só por voz**, do zero ao resumo confirmado

Transcrição completa, com as ferramentas e as chamadas à transportadora, em
[`conversa-por-voz.txt`](conversa-por-voz.txt).

---

## 1. O que estava quebrado, e o que era

Medido em 25/10: **13 de 13 áudios desta instalação falharam**, com o motivo
gravado pelo próprio worker — *"o modelo de conversa da organização não declara
a capacidade audio, e não há chave OpenAI para o serviço de transcrição"*.

**Não era bug.** A escada de `lib/messaging/media/escada-de-transcricao.ts` tem
quatro degraus, e a instalação não alcançava nenhum dos três primeiros.

## 2. O conserto: configuração, não código

**A OpenRouter serve, e evita trocar o cérebro da agente.** Ela tem endpoint de
transcrição compatível com o padrão OpenAI, então entra no **degrau 1** — o
serviço da instalação —, que vem antes de tudo. O `deepseek` continua sendo o
modelo de conversa.

```bash
TRANSCRIPTION_API_KEY=<chave da OpenRouter>
TRANSCRIPTION_BASE_URL=https://openrouter.ai/api/v1
TRANSCRIPTION_MODEL=openai/whisper-large-v3
TRANSCRIPTION_LANGUAGES=pt
```

⚠️ **Sem comentário na mesma linha.** `TRANSCRIPTION_LANGUAGES=pt  # algo` pode
entrar no valor conforme quem lê o arquivo.

### O que custou uma medição a mais

A primeira tentativa deu **HTTP 402**, e o código só guarda o número
(`transcription_${status}`). A mensagem, capturada por chamada direta, era
inequívoca:

```
"This request's maximum cost exceeds your available credits. Add credits."
reason: weight_exceeds_budget   limit_source: openrouter_credits
```

**Faltava crédito na conta** — e `GET /api/v1/key` mostrava `limit: 10`, que é
**teto da chave, não saldo**. Confundir os dois custaria a sessão inteira.

Com crédito, a mesma chamada transcreveu em 3,2 s.

---

## 3. ⭐ A prova: um pedido inteiro ditado

**Cinco áudios, cinco entendidos.** Nenhum texto digitado além do "Preciso de
uma entrega" e do "Sim".

| # | O que foi falado | O que o Whisper escreveu | A agente gravou |
| --- | --- | --- | --- |
| 1 | rua e número da coleta | "A rua da retirada é rua Equador 145." | `endereco_coleta: "Rua Equador, 145"` |
| 2 | rua e número da entrega | "Rua Minas Gerais 240." | `endereco_entrega: "Rua Minas Gerais 240"` |
| 3 | quem recebe | "Quem vai receber lá é a Michele." | `responsavel_entrega: "Michele"` |
| 4 | bairro da entrega | "O bairro é pan-americano." | `…, 240, Pan-americano` |
| 5 | bairro da coleta | "Montesi." | `…, 145, Montesi` |

### Três coisas que a conversa provou, e não eram óbvias

1. **Ela voltou sozinha ao bairro que tinha pulado.** Depois do primeiro áudio o
   endereço de coleta estava incompleto (sem bairro) e ela foi perguntar o
   endereço de ENTREGA. Parecia esquecimento — não era: fechou a entrega
   inteira e voltou ao bairro da coleta (21:08:39).
2. **Erro de grafia em nome de bairro não quebrou a cotação.** O Whisper
   escreveu **"Montesi"** (o bairro é **Montese**), e a transportadora achou o
   endereço assim mesmo: `km = 2.3155`, não zero. Zero seria "endereço não
   localizado" e a agente pediria de novo (SPEC-03 §7).
3. **Número ditado por extenso não apareceu como problema** — o cliente falou os
   números de forma direta, e o Whisper os escreveu como dígitos.

### O fecho

```
21:09:47  agente:  Pedido SOC-0022 montado! ✅
                   Coleta: Rua Equador, 145, Montesi (Ronald)
                   Entrega: Rua Minas Gerais, 240, Pan-americano (Michele)
                   Veículo: moto · Confirma o envio?
21:10:17  cliente: Sim
21:10:44  agente:  Combinado! A Central vai criar sua entrega e te avisar com o código.
```

Pedido a **`TRANSFERIDO`**, e **`solicitar` segue com ZERO chamadas em toda a
história da instalação** — a trava de `mode = observacao` segurou. Nenhum
motoboy foi disparado.

Duas chamadas à transportadora no período, as duas `consultar_valores`,
`ok`/`200`. Nenhum valor em reais foi dito ao cliente (ADR-0007).

---

## 4. O que esta prova NÃO cobre

- **Áudio ruim não foi testado.** Rua barulhenta, fala rápida, áudio cortado.
  Os cinco foram gravados em ambiente calmo.
- **Nome de bairro errado passou NESTE caso.** "Montesi" funcionou; não se sabe
  qual erro a transportadora deixa de tolerar. O caminho de falha
  (`km = 0` → pedir o endereço de novo) continua sem medição pela ponta.
- **Um só modelo de transcrição** (`openai/whisper-large-v3`) e um só de
  conversa (`deepseek-v4-pro`).
- **Custo por áudio não foi medido** — a conta da OpenRouter mostra o gasto, e
  cinco áudios curtos não movem o ponteiro o bastante para estimar.
- **A criação real da entrega continua travada** (D1): o ciclo provado termina
  na Central, que é onde ele termina em produção hoje.
