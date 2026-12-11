// Envio e consumo de mensagens no IBM MQ via REST API (mesmo modelo usado em aula)
const https = require("https");
const axios = require("axios");
const config = require("../src/config").mq;

function endpoint(fila) {
    if (!config.restUrl || !config.qmgr || !fila) {
        throw new Error("MQ_REST_URL, MQ_QMGR e MQ_QUEUE_NAME devem estar configurados no .env");
    }
    return `${config.restUrl}/messaging/qmgr/${config.qmgr}/queue/${fila}/message`;
}

function opcoesBase() {
    return {
        auth: { username: config.usuario, password: config.senha },
        headers: { "ibm-mq-rest-csrf-token": "value" }, // token CSRF obrigatorio
        // so ignora o certificado em testes locais (MQ_IGNORAR_CERTIFICADO=true)
        httpsAgent: config.ignorarCertificado ? new https.Agent({ rejectUnauthorized: false }) : undefined,
        responseType: "text",
        transformResponse: (d) => d, // a mensagem e tratada como texto puro
    };
}

/** Coloca um objeto (JSON) na fila. Retorna o Message ID. */
async function enviar(objeto, fila = config.fila) {
    const base = opcoesBase();
    const resposta = await axios.post(endpoint(fila), JSON.stringify(objeto), {
        ...base,
        headers: { ...base.headers, "Content-Type": "text/plain;charset=utf-8" },
    });
    return resposta.headers["ibm-mq-md-messageid"];
}

/**
 * Retira (consome) a proxima mensagem da fila, esperando ate "esperaMs".
 * Retorna { texto, messageId } ou null se a fila estiver vazia.
 */
async function receber(esperaMs = 5000, fila = config.fila) {
    const resposta = await axios.delete(`${endpoint(fila)}?wait=${esperaMs}`, {
        ...opcoesBase(),
        timeout: esperaMs + 10000,
        validateStatus: (s) => s === 200 || s === 204 || s === 404,
    });
    if (resposta.status !== 200) return null; // 204/404 = nenhuma mensagem
    return { texto: resposta.data, messageId: resposta.headers["ibm-mq-md-messageid"] };
}

module.exports = { enviar, receber };
