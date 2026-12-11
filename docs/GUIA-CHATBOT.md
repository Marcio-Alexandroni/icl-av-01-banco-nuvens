# Guia do chatbot (watsonx Assistant)

O chatbot conduz a abertura de conta e lê os **tipos de conta direto do Cloudant**, por meio de duas extensões OpenAPI. No final, um botão aciona o site, que pede o documento, envia a imagem para o **COS** e os dados para o **MQ**.

```
Cliente ──► Chatbot ──(extensões)──► Cloudant (tipos_conta)
               │
               └─ botão "confirmar_abertura" ──► site (app Node local) ──► COS + MQ ──► consumidor ──► Db2
```

> O código do site já trata o evento do botão. Isso foi testado simulando o web chat com o mesmo formato de evento usado em aula.
> A configuração abaixo é feita na interface do watsonx Assistant e **não pôde ser testada fora da sua conta IBM Cloud**.

## 1. Pré-requisito: tipos de conta no Cloudant

Rode `npm run setup` com o `.env` preenchido. Ele cria o banco `tipos_conta` com estes tipos:

| id | descrição | valor mensal |
|---|---|---|
| 1 | Conta Digital Essencial | R$ 0,00 |
| 2 | Conta Universitária | R$ 4,90 |
| 3 | Conta Corrente Plus | R$ 19,90 |
| 4 | Conta Premium Nuvem | R$ 49,90 |

Para mudar os tipos, edite `setup/tipos-conta.json` e rode `npm run setup` de novo. O chatbot passa a mostrar os novos valores sem nenhuma alteração.

## 2. Extensões (Integrations → Extensions → Build custom extension)

| Extensão | Arquivo | Para que serve |
|---|---|---|
| **Cloudant Token** | `chatbot/openapi-cloudant-token.json` | Troca a API key do Cloudant por um token IAM. É a mesma extensão usada em aula (`cloudant-token.json` do professor) |
| **Tipos de Conta** | `chatbot/openapi-cloudant-tipos-conta.json` | `listarTiposConta` (todos) e `buscarTipoConta` (um id; responde 404 se não existir) |

Antes de importar `openapi-cloudant-tipos-conta.json`, troque `SEU-HOST-CLOUDANT` pelo host da sua instância Cloudant. Ele aparece em *Service credentials → url*.

Depois de criar as duas extensões, clique em **Add** em cada uma para incluí-las no assistente.

**Segurança:** para o chatbot, crie uma credencial do Cloudant com papel **Reader**. Ela só permite ler: se a chave vazar, ninguém consegue alterar os dados.

## 3. Variáveis de sessão (Actions → Variables → Created by you)

Crie estas variáveis. O site lê exatamente estes nomes:

| Variável | Tipo |
|---|---|
| `nome` | Free text |
| `cpf` | Free text |
| `telefone` | Free text |
| `endereco` | Free text |
| `tipo_conta_id` | Free text (ou Number) |
| `cloudant_apikey` | Free text — valor inicial: a API key **Reader** do Cloudant |

## 4. Ação "Abrir conta"

**Frases de exemplo** (o que o cliente diz para iniciar a ação):
- Quero abrir uma conta
- Abrir conta
- Como faço para ser cliente?
- Quero ser cliente do Banco das Nuvens

**Passos:**

| # | Assistant says | Customer response / ação | Set variable values |
|---|---|---|---|
| 1 | "Que bom ter você no Banco das Nuvens! ☁ Qual é o seu **nome completo**?" | Free text | `nome` = resposta do passo 1 |
| 2 | "Qual é o seu **CPF**?" | Regex `^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$` | `cpf` = resposta do passo 2 |
| 3 | "Qual é o seu **telefone com DDD**?" | Regex `^\(?\d{2}\)?\s?\d{4,5}-?\d{4}$` | `telefone` = resposta do passo 3 |
| 4 | "Qual é o seu **endereço** completo?" | Free text | `endereco` = resposta do passo 4 |
| 5 | (sem texto) | **And then → Use an extension**: *Cloudant Token* → `getCloudantToken`, body `apikey` = `cloudant_apikey` | — |
| 6 | (sem texto) | **Use an extension**: *Tipos de Conta* → `listarTiposConta`. Parâmetros: `include_docs` = `true`; `Authorization` = expressão abaixo (A) | — |
| 7 | "Temos estes tipos de conta: (B). Digite o **id** do tipo de conta desejado." | Free text | `tipo_conta_id` = resposta do passo 7 |
| 8 | (sem texto) | **Use an extension**: *Tipos de Conta* → `buscarTipoConta`. Parâmetros: `id` = `tipo_conta_id`; `Authorization` = (A) | — |
| 9 | *Condição*: passo 8 `status` = 404. Texto: "Não encontrei esse tipo de conta. Vamos tentar de novo." | **And then → Re-ask previous step(s)** → passo 7 | — |
| 10 | Resumo (C) + botão (D) | **And then → End the action** | — |

**(A) Authorization** (no editor de expressão, adaptando o número do passo do token):
```
"Bearer " + ${step_5_result_1.body.access_token}
```

**(B) Lista dinâmica dos tipos de conta** (expressão no texto do passo 7):
```
${step_6_result_1.body.rows}.joinToArray("%e.doc._id% - %e.doc.descricao% (R$ %e.doc.valor_mensal%/mês)").join("  |  ")
```
Os nomes `step_5_result_1` e `step_6_result_1` dependem da ordem dos seus passos. Selecione a variável pelo menu **Insert a variable**, e não digitando o nome.

Se a expressão `joinToArray` não for aceita na sua versão do Assistant, use **Options → Dynamic** no passo 7, com a lista `body.rows` do passo 6 e o texto `doc.descricao`. Nesse caso, grave `tipo_conta_id` com o `doc._id` da opção escolhida.

**(C) Resumo** (texto do passo 10):
```
Confira seus dados:
Nome: $nome · CPF: $cpf · Telefone: $telefone
Endereço: $endereco · Tipo de conta: ${step_8_result_1.body.descricao}
Se estiver tudo certo, clique no botão para enviar a foto do seu documento.
```

**(D) Botão:** no passo 10, abra o **Switch to JSON editor** e cole o conteúdo de `chatbot/botao-confirmar.json`. O ponto que importa é o `custom_event_name`: ele precisa ser `confirmar_abertura`.

## 5. Ligar o chatbot ao site

1. **Environments → Live → Web chat → Embed**: copie `integrationID`, `region` e `serviceInstanceID`.
2. Coloque esses valores no `.env`:
   ```
   WA_INTEGRATION_ID=...
   WA_REGION=https://integrations.us-south.assistant.watson.appdomain.cloud
   WA_SERVICE_INSTANCE_ID=...
   ```
3. Reinicie o site (`npm start`).

Com isso:
- o web chat aparece no site;
- os botões **"Abra sua conta"** abrem o chat e já disparam a ação;
- quando o cliente clica em **Confirmar e enviar documento**, o site lê as variáveis de sessão (`skill_variables`) e abre a janela de envio do documento;
- ao enviar, o site grava a imagem no COS e manda os dados para a fila MQ;
- o protocolo aparece no site e também como mensagem no chat.

Se as variáveis `WA_*` ficarem vazias, o site usa o **chatbot de demonstração local** (`site/public/chat-demo.js`), identificado no rodapé como "Chatbot local · watsonx Assistant indisponível". Ele faz a mesma conversa desta ação, com os tipos de conta do Cloudant e o mesmo botão de confirmação. Quando o watsonx Assistant for configurado, ele assume no lugar do chat local.

Se nenhum chatbot carregar, os botões abrem um **formulário equivalente** (plano B).
