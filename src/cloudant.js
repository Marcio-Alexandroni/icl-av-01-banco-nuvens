// Tipos de conta armazenados no IBM Cloudant
const { CloudantV1 } = require("@ibm-cloud/cloudant");
const { IamAuthenticator, BasicAuthenticator } = require("ibm-cloud-sdk-core");
const config = require("../src/config").cloudant;

let cliente;

function conectar() {
    if (cliente) return cliente;
    if (!config.url) throw new Error("CLOUDANT_URL nao configurada no .env");

    // Na IBM Cloud usa a API key (IAM). Usuario/senha so existe para testes locais (CouchDB).
    const authenticator = config.apikey
        ? new IamAuthenticator({ apikey: config.apikey })
        : new BasicAuthenticator({ username: config.usuario, password: config.senha });

    cliente = CloudantV1.newInstance({ authenticator, serviceUrl: config.url });
    return cliente;
}

/** Tipos de conta cadastrados, ordenados pelo id. */
async function listarTiposConta() {
    const resposta = await conectar().postAllDocs({ db: config.banco, includeDocs: true });
    return resposta.result.rows
        .map((r) => r.doc)
        .filter((d) => d && !d._id.startsWith("_design"))
        .map((d) => ({ id: d._id, descricao: d.descricao, valor_mensal: d.valor_mensal }))
        .sort((a, b) => a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
}

/** Retorna o tipo de conta ou null se nao existir. */
async function buscarTipoConta(id) {
    try {
        const d = (await conectar().getDocument({ db: config.banco, docId: String(id) })).result;
        return { id: d._id, descricao: d.descricao, valor_mensal: d.valor_mensal };
    } catch (erro) {
        if (erro.status === 404) return null;
        throw erro;
    }
}

/** Cria o banco (se necessario) e grava/atualiza os tipos de conta informados. */
async function cadastrarTiposConta(tipos) {
    const c = conectar();
    try {
        await c.putDatabase({ db: config.banco });
    } catch (erro) {
        if (erro.status !== 412) throw erro; // 412 = banco ja existe
    }

    // busca as revisoes atuais para permitir atualizar documentos existentes
    const existentes = await c.postAllDocs({ db: config.banco, keys: tipos.map((t) => t.id) });
    const revisoes = {};
    for (const r of existentes.result.rows) {
        if (r.value && !r.value.deleted) revisoes[r.id] = r.value.rev;
    }

    const docs = tipos.map((t) => ({
        _id: t.id,
        ...(revisoes[t.id] ? { _rev: revisoes[t.id] } : {}),
        descricao: t.descricao,
        valor_mensal: t.valor_mensal,
    }));
    const resultado = await c.postBulkDocs({ db: config.banco, bulkDocs: { docs } });
    const erros = resultado.result.filter((r) => r.error);
    if (erros.length) throw new Error("Falha ao gravar tipos de conta: " + JSON.stringify(erros));
}

module.exports = { listarTiposConta, buscarTipoConta, cadastrarTiposConta };
