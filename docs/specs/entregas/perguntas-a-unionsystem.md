# Perguntas à Unionsystem (API TEM ENTREGA V2)

Oct 20, 2026 · atualizado após a sondagem do ambiente de demonstração

> **Por que este arquivo existe.** A SPEC-00 §5 e a SPEC-03 §11 citam "pergunta 1 a
> 4 à Unionsystem" sem que o texto delas estivesse em lugar nenhum. Aqui está o que
> perguntar, por que cada item importa e o que acontece se não for respondido.
>
> **Estado:** não enviadas. Quando forem, registrar a data aqui; quando vierem as
> respostas, elas viram \[Doc\] na referência e fecham linhas da SPEC-00 §5.

## O caminho crítico

A pergunta 1 bloqueia as outras três. Sem uma chave válida não há sondagem, e sem
sondagem o retorno de `consultar_valores` não fecha — que é o item que decide se o
piloto tem valor (ADR-0006).

| # | Pergunta | Se não for respondida |
| --- | --- | --- |
| 1 | Chaves válidas de homologação | **Nada avança.** Nenhuma chamada passa da validação |
| 2 | Retorno de `consultar_valores` | Piloto sem preço: todo pedido vai à Central |
| 3 | Códigos de `status` | A agente não narra andamento, só confirma que a entrega existe |
| 4 | Entrega imediata e saldo | A agente não comenta saldo e pode cobrar diferente do cotado |

## A mensagem, pronta para enviar

---

**Assunto: Integração API TEM ENTREGA V2 — chaves de homologação e 3 dúvidas do contrato**

Olá,

Somos a equipe técnica da Jura Express e estamos desenvolvendo uma integração com a
API TEM ENTREGA V2, seguindo a documentação pública de vocês no Postman. A
integração vai permitir que clientes empresariais da Jura solicitem entregas por
WhatsApp.

Já implementamos a base e testamos contra o ambiente `demo.tementrega.com.br`.
Chegamos em quatro pontos que não conseguimos resolver pela documentação:

**1. Chaves de homologação válidas**

As chaves publicadas na documentação não estão sendo aceitas. Testamos os três
pares que aparecem no documento (o da introdução, o dos exemplos de
`solicitar`/`consultar` e o do exemplo de `consultar_valores`), em
`consultar_valores` e em `consultar`, e todos retornam:

```
HTTP 200 · {"msg":["Chave da empresa invalida!"]}
```

Um corpo malformado retorna mensagem diferente (`JSON_ERROR_SYNTAX`), então
entendemos que o corpo está sendo lido corretamente e a recusa é mesmo das chaves.

**Poderiam nos enviar um `empresaid` e um `clienteid` válidos para homologação?**

**2. Formato de retorno do `consultar_valores`**

É a única operação sem a seção "FORMATO DO RETORNO" na documentação. Precisamos
saber:

- o nome do campo que traz o valor;
- a unidade (reais ou centavos) e o separador decimal;
- se o retorno traz distância ou prazo;
- como é o retorno quando não há cobertura para o trajeto.

Notamos também que `consultar_valores` não recebe o campo `veiculo`. **O valor
cotado vale para qualquer veículo, ou corresponde a um tipo específico?** Precisamos
garantir que o valor que informamos ao cliente é o mesmo que será cobrado numa
entrega criada com `veiculo: "M"`.

**3. Códigos de `status` no `consultar`**

O exemplo da documentação mostra `"status": "C"`, sem explicar o significado.
**Poderiam nos passar a lista completa dos valores possíveis e o que cada um
significa?** Enquanto não tivermos isso, nosso sistema não exibe o andamento ao
cliente — preferimos não traduzir um código por suposição.

**4. Entrega imediata e saldo**

- A API não tem campo de agendamento nem indicação de "imediata", mas `data_entrega`
  e `hora_entrega` são obrigatórios. **O que devemos enviar nesses campos quando a
  entrega é para agora?**
- **O `solicitar` debita saldo no momento da criação?** Se sim, qual é a mensagem de
  retorno quando o saldo é insuficiente?

**Mais duas, menores:**

- Existe limite de requisições por minuto que devamos respeitar?
- Qual é a URL base de **produção**? A documentação só traz a de demonstração.

Obrigado pela atenção. Qualquer dúvida sobre o nosso lado da integração, estamos à
disposição.

Atenciosamente,
Jura Express — equipe técnica

---

## Uma observação técnica que NÃO vai na mensagem

Na sondagem notamos que, quando o corpo não é JSON válido, a resposta de erro
**devolve o corpo inteiro** dentro de `msg`. Numa chamada real isso significa a
resposta ecoando `empresaid` e `clienteid` em texto claro, e um cliente que registre
respostas de erro passa a guardar credencial sem saber.

Já nos protegemos disso do nosso lado (SPEC-03 §8, teste T-33). Vale comunicar à
Unionsystem como cortesia de segurança — mas **em mensagem separada**, não
misturada a um pedido de chave: pedido e alerta de segurança na mesma mensagem
costumam travar o pedido.
