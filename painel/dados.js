// Junta os dados dos clientes (Db2), tipos de conta (Cloudant) e arquivos (COS)
const db2 = require("../src/db2");
const cos = require("../src/cos");
const cloudant = require("../src/cloudant");

async function carregar() {
    const [clientes, arquivos, tipos] = await Promise.all([
        db2.listarClientes(),
        cos.listarArquivos(),
        cloudant.listarTiposConta().catch(() => []), // descricao e opcional
    ]);
    const tipoPorId = Object.fromEntries(tipos.map((t) => [t.id, t]));
    const chaves = new Set(arquivos.map((a) => a.chave));
    return {
        clientes: clientes.map((c) => ({
            ...c,
            tipoConta: tipoPorId[c.tipoContaId]?.descricao ?? c.tipoContaId,
            documentoNoCos: chaves.has(c.documento),
        })),
        arquivos,
        bucket: cos.bucket(),
    };
}

module.exports = { carregar };
