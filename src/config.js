// Le as configuracoes do arquivo .env (veja .env.example)
require("dotenv").config({ quiet: true });

const env = (nome, padrao) => {
    const valor = process.env[nome];
    return valor === undefined || valor === "" ? padrao : valor;
};

module.exports = {
    site: {
        porta: Number(env("SITE_PORTA", 3000)),
    },
    painel: {
        porta: Number(env("PAINEL_PORTA", 3001)),
    },
    // watsonx Assistant (Web chat) - dados do "Embed" do Assistant
    assistant: {
        integrationID: env("WA_INTEGRATION_ID", ""),
        region: env("WA_REGION", ""),
        serviceInstanceID: env("WA_SERVICE_INSTANCE_ID", ""),
    },
    cloudant: {
        url: env("CLOUDANT_URL"),
        apikey: env("CLOUDANT_APIKEY"),
        // usuario/senha: apenas para testes locais com CouchDB
        usuario: env("CLOUDANT_USUARIO"),
        senha: env("CLOUDANT_SENHA"),
        banco: env("CLOUDANT_BANCO", "tipos_conta"),
    },
    mq: {
        restUrl: env("MQ_REST_URL"),
        qmgr: env("MQ_QMGR"),
        fila: env("MQ_QUEUE_NAME"),
        filaErro: env("MQ_QUEUE_ERRO"),
        usuario: env("MQ_USER"),
        senha: env("MQ_PASSWORD"),
        // apenas para testes locais com certificado autoassinado
        ignorarCertificado: env("MQ_IGNORAR_CERTIFICADO", "false") === "true",
    },
    cos: {
        endpoint: env("IBM_COS_ENDPOINT"),
        regiao: env("IBM_COS_REGION", "us-south"),
        apikey: env("IBM_COS_API_KEY"),
        instanceId: env("IBM_COS_INSTANCE_ID"),
        // chaves HMAC: apenas para testes locais com emulador S3
        accessKeyId: env("IBM_COS_ACCESS_KEY_ID"),
        secretAccessKey: env("IBM_COS_SECRET_ACCESS_KEY"),
        bucket: env("IBM_COS_BUCKET"),
    },
    db2: {
        // string de conexao completa (DATABASE=...;HOSTNAME=...;...)
        conexao: env("DB2_CONN_STRING"),
        tabela: env("DB2_TABELA", "CLIENTES"),
    },
    consumidor: {
        esperaMs: Number(env("CONSUMIDOR_ESPERA_MS", 5000)),
        maxTentativas: Number(env("CONSUMIDOR_MAX_TENTATIVAS", 3)),
    },
};
