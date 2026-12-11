# Banco das Nuvens — Abertura de conta com chatbot na IBM Cloud

**TI7A – Infraestrutura Cloud · Avaliação 01**

Jornada completa de abertura de conta no banco fictício **Banco das Nuvens**:

- o cliente conversa com um **chatbot** (watsonx Assistant), que busca os **tipos de conta no Cloudant**;
- a imagem do documento de identidade vai para o **Cloud Object Storage (COS)**;
- os dados do cliente vão para uma fila do **IBM MQ**;
- um processo **Node.js** consome a fila e grava os clientes no **Db2**;
- um **painel** exibe os clientes cadastrados e lista os arquivos do COS.

![Site do Banco das Nuvens](docs/img/01-site.png)

## Arquitetura

```mermaid
flowchart LR
    Site[Site Banco<br/>site/] <--> Chatbot[Chatbot<br/>watsonx Assistant]
    Chatbot <-->|extensões OpenAPI| Cloudant[(Cloudant<br/>tipos_conta)]
    Chatbot -->|botão confirmar_abertura| App
    subgraph App[App Node.js local]
        S[site/server.js]
        C[consumidor/consumidor.js]
        P[painel/]
    end
    S -->|dados do cliente| MQ[[IBM MQ<br/>fila]]
    S -->|imagem do documento| COS[(COS<br/>bucket)]
    MQ --> C -->|INSERT| DB2[(Db2<br/>CLIENTES)]
    P --> DB2
    P --> COS
```

| Etapa | Onde acontece |
|---|---|
| 1. Cliente clica em **Abra sua conta** e conversa com o chatbot | `site/public/abertura.js` + watsonx Assistant (ou `site/public/chat-demo.js`, modo demonstração local) |
| 2. Chatbot pergunta nome completo, CPF, telefone, endereço e **id do tipo de conta**. Os tipos são lidos **dinamicamente do Cloudant** | `chatbot/*.json`, [`docs/GUIA-CHATBOT.md`](docs/GUIA-CHATBOT.md) |
| 3. Cliente confirma; o site pede a imagem do documento | `site/public/abertura.js` |
| 4. Documento → **COS** (`documentos/<cpf>/<protocolo>.png`) | `site/server.js`, `src/cos.js` |
| 5. Dados do cliente → **fila MQ** (JSON) | `site/server.js`, `src/mq.js` |
| 6. Consumidor lê a fila e grava no **Db2** | `consumidor/consumidor.js`, `src/db2.js` |
| 7. **Painel** exibe os clientes (Db2) e lista os arquivos (COS) | `painel/` (web) e `npm run listar` (terminal) |

## Estrutura

```
├── site/                 site do banco (template da aula) + API de abertura de conta
│   ├── server.js         POST /api/contas → COS + MQ · GET /api/tipos-conta (Cloudant) · POST /api/chat/validar
│   └── public/           index.html, abertura.js (chatbot + envio do documento), chat-demo.js (chatbot local), CSS
├── consumidor/           lê a fila MQ e grava no Db2
├── painel/               programa de avaliação: clientes (Db2) + arquivos (COS)
│   ├── server.js         painel web em http://localhost:3001
│   └── listar.js         mesma listagem no terminal (npm run listar)
├── src/                  integrações: cloudant.js, mq.js, cos.js, db2.js, validacao.js, config.js
├── setup/                cria tipos de conta (Cloudant), tabela (Db2) e bucket (COS)
├── chatbot/              extensões OpenAPI e botão (JSON) para o watsonx Assistant
├── docs/                 guia do chatbot e prints
├── test/                 testes automatizados (node --test)
├── docker-compose.yml    emuladores para testar sem a IBM Cloud
├── .env.example          modelo de configuração para a IBM Cloud
└── .env.local            configuração para os emuladores locais
```

## Como executar na IBM Cloud

### 1. Criar os serviços

Pelo catálogo da IBM Cloud ou com o `ibmcloud` CLI, como visto em aula:

```bash
ibmcloud login --apikey SUA_API_KEY
ibmcloud target -g Default
```
```bash
ibmcloud resource service-instance-create banco-cos cloud-object-storage lite global
```
```bash
ibmcloud resource service-instance-create banco-db2 dashdb-for-transactions free us-south
```

O **Cloudant**, o **IBM MQ** e o **watsonx Assistant** são criados pelo catálogo (https://cloud.ibm.com/catalog).

### 2. Preencher o `.env`

```bash
cp .env.example .env
```

Onde encontrar cada valor:

| Serviço | Variáveis | Onde encontrar |
|---|---|---|
| Cloudant | `CLOUDANT_URL`, `CLOUDANT_APIKEY` | *Service credentials* → `url` e `apikey` |
| MQ | `MQ_REST_URL`, `MQ_QMGR`, `MQ_QUEUE_NAME`, `MQ_USER`, `MQ_PASSWORD` | Console do gerenciador de filas → *Application credentials* e endpoint REST (igual ao exemplo `mq-pedidos` da aula) |
| COS | `IBM_COS_API_KEY`, `IBM_COS_INSTANCE_ID`, `IBM_COS_ENDPOINT`, `IBM_COS_BUCKET` | *Service credentials* → `apikey` e `resource_instance_id`; *Endpoints* (ex.: `https://s3.us-south.cloud-object-storage.appdomain.cloud`) |
| Db2 | `DB2_CONN_STRING` | `ibmcloud resource service-key credencial-db2` → `hostname`, `port`, `username`, `password` (porta SSL, com `SECURITY=SSL`) |
| Assistant | `WA_INTEGRATION_ID`, `WA_REGION`, `WA_SERVICE_INSTANCE_ID` | *Environments → Live → Web chat → Embed* |

### 3. Instalar e preparar os recursos

```bash
npm install
```
```bash
npm run setup
```

O `setup` cria o banco `tipos_conta` no Cloudant com 4 tipos de conta, a tabela `CLIENTES` no Db2 e o bucket no COS. Ele pode ser executado mais de uma vez sem problema.

### 4. Configurar o chatbot

Siga o passo a passo em **[docs/GUIA-CHATBOT.md](docs/GUIA-CHATBOT.md)**: extensões do Cloudant, variáveis, ação "Abrir conta" e botão de confirmação.

### 5. Executar (um terminal para cada)

```bash
npm start
```
```bash
npm run consumidor
```
```bash
npm run painel
```

| Programa | Endereço / função |
|---|---|
| Site | http://localhost:3000 |
| Consumidor | fica aguardando mensagens na fila e grava no Db2 |
| Painel | http://localhost:3001 (ou `npm run listar` para ver no terminal) |

## Testar sem a IBM Cloud (emuladores locais)

O `docker-compose.yml` sobe as imagens oficiais da IBM para o **MQ** e o **Db2**, o **CouchDB** no lugar do Cloudant (o Cloudant é baseado no CouchDB e usa a mesma API) e o **S3Mock** no lugar do COS (mesma API S3):

```bash
docker compose up -d
```
```bash
cp .env.local .env
```
```bash
npm run setup
```
```bash
npm test
```

O Db2 leva alguns minutos para inicializar na primeira vez.

Os testes (`test/`) cobrem:

- a jornada completa: site → COS + MQ → consumidor → Db2 → painel;
- as validações (CPF inválido, tipo de conta inexistente, documento ausente, arquivo que não é imagem, arquivo acima de 5 MB);
- CPF duplicado;
- o tratamento de falhas do consumidor;
- a proteção do painel.

Eles usam recursos próprios (`CLIENTES_TESTE`, `DEV.QUEUE.3`, `banco-nuvens-testes`, `tipos_conta_teste`) e não alteram os dados do site.

## Regras e decisões

**Validação no servidor**
- **Nome:** nome e sobrenome.
- **CPF:** dígitos verificadores conferidos.
- **Telefone:** DDD + número (10 ou 11 dígitos).
- **Endereço:** de 5 a 255 caracteres.
- **Tipo de conta:** precisa existir no Cloudant.
- **Documento:** JPG, PNG, WEBP ou PDF de até 5 MB.

**CPF já cadastrado**
- O site recusa com **409** antes de enfileirar.
- O Db2 também tem a restrição `UNIQUE (CPF)`, como garantia extra.

**Protocolo**
- Cada solicitação recebe um **protocolo** (UUID).
- O mesmo protocolo é usado na mensagem do MQ, no nome do arquivo no COS e na chave primária do Db2. Assim o painel liga cada cliente ao seu documento.

**Leitura do MQ**
- A leitura pela API REST é destrutiva: a mensagem sai da fila ao ser lida.
- Se o Db2 falhar, o consumidor **devolve a mensagem à fila**, até 3 tentativas.
- Depois disso, ou se a mensagem for inválida, ela vai para a fila de erro (`MQ_QUEUE_ERRO`), quando essa fila estiver configurada.

**Datas:** são gravadas em UTC e exibidas no horário local.

**Segurança**
- O `.env` com as chaves fica fora do Git.
- O painel, que mostra dados pessoais, só aceita acesso da própria máquina (`127.0.0.1`).
- O chatbot deve usar uma credencial do Cloudant **somente leitura** (*Reader*).

**Sem o watsonx Assistant configurado:** se as variáveis `WA_*` ficarem vazias, o site usa um **chatbot de demonstração local** (`site/public/chat-demo.js`). Ele aparece com o selo **"Modo demonstração local"** e um aviso de que o watsonx Assistant não está conectado.
- Faz a mesma conversa da ação "Abrir conta" do [guia do chatbot](docs/GUIA-CHATBOT.md): nome, CPF, telefone, endereço e tipo de conta.
- Os tipos de conta vêm do **Cloudant**, e cada resposta é validada no servidor (`POST /api/chat/validar`) com as mesmas regras da abertura de conta. O CPF também é conferido no Db2, para avisar logo se já existe conta.
- O botão **Confirmar e enviar documento** tem o mesmo papel do botão `confirmar_abertura` do watsonx: a partir dele, o caminho COS → MQ → consumidor → Db2 é o mesmo.
- Quando as variáveis `WA_*` forem preenchidas, o watsonx Assistant assume e o chat local deixa de aparecer, sem mudar nada no código.

Se nenhum chatbot carregar, o botão **Abra sua conta** abre um formulário com os mesmos campos (plano B).

## Prints (execução local)

| Chatbot (modo demonstração local) | Protocolo no chat |
|---|---|
| ![Chatbot](docs/img/06-chatbot-demo.png) | ![Protocolo](docs/img/07-chatbot-demo-protocolo.png) |

| Dados do cliente | Documento de identidade |
|---|---|
| ![Formulário](docs/img/02-formulario.png) | ![Documento](docs/img/03-documento.png) |

| Solicitação recebida | Painel: clientes (Db2) e arquivos (COS) |
|---|---|
| ![Sucesso](docs/img/04-sucesso.png) | ![Painel](docs/img/05-painel.png) |

`docs/img/documento-exemplo-ficticio.png` é uma imagem de documento **fictícia**, usada nos testes.

## Roteiro para a apresentação

1. Mostrar a arquitetura (diagrama acima) e os serviços criados na IBM Cloud.
2. Mostrar no Cloudant o banco `tipos_conta`. Se quiser provar que a leitura é dinâmica, altere um valor e mostre o chatbot exibindo o valor novo.
3. Abrir o site → **Abra sua conta** → conversar com o chatbot → escolher o tipo de conta → confirmar. Sem o watsonx Assistant, use o chatbot de demonstração local e avise que é uma simulação local; o resto da arquitetura é o mesmo.
4. Enviar a imagem do documento → mostrar o protocolo.
5. Mostrar o terminal do **consumidor** gravando no Db2.
6. Abrir o **painel**: o cliente aparece com o tipo de conta e o link para o documento no COS.
