// Clientes cadastrados no IBM Db2
const ibmdb = require("ibm_db");
const config = require("../src/config").db2;

const TABELA = config.tabela.toUpperCase();
if (!/^[A-Z][A-Z0-9_]*$/.test(TABELA)) throw new Error("DB2_TABELA invalida");

let pool;

async function conexao() {
    if (!config.conexao) throw new Error("DB2_CONN_STRING nao configurada no .env");
    if (!pool) {
        pool = new ibmdb.Pool();
        pool.setMaxPoolSize(5);
    }
    return pool.open(config.conexao);
}

async function executar(fn) {
    const conn = await conexao();
    try {
        return await fn(conn);
    } finally {
        await conn.close();
    }
}

/** Cria a tabela de clientes se ainda nao existir. Retorna true se criou. */
async function criarTabela() {
    return executar(async (conn) => {
        const existe = await conn.query(
            "SELECT 1 FROM SYSCAT.TABLES WHERE TABSCHEMA = CURRENT SCHEMA AND TABNAME = ?", [TABELA]);
        if (existe.length) return false;
        await conn.query(`
            CREATE TABLE ${TABELA} (
                PROTOCOLO      VARCHAR(36)  NOT NULL PRIMARY KEY,
                NOME           VARCHAR(150) NOT NULL,
                CPF            CHAR(11)     NOT NULL,
                TELEFONE       VARCHAR(11)  NOT NULL,
                ENDERECO       VARCHAR(255) NOT NULL,
                TIPO_CONTA_ID  VARCHAR(20)  NOT NULL,
                DOCUMENTO_COS  VARCHAR(255),
                SOLICITADO_EM  TIMESTAMP    NOT NULL,   -- datas gravadas em UTC
                CADASTRADO_EM  TIMESTAMP    NOT NULL,
                CONSTRAINT UK_${TABELA}_CPF UNIQUE (CPF)
            )`);
        return true;
    });
}

/**
 * Insere o cliente. Retorna "inserido" ou "duplicado" (CPF ou protocolo ja cadastrado).
 */
async function inserirCliente(c) {
    return executar(async (conn) => {
        try {
            await conn.query(
                `INSERT INTO ${TABELA}
                   (PROTOCOLO, NOME, CPF, TELEFONE, ENDERECO, TIPO_CONTA_ID, DOCUMENTO_COS,
                    SOLICITADO_EM, CADASTRADO_EM)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [c.protocolo, c.nome, c.cpf, c.telefone, c.endereco, c.tipoContaId, c.documento,
                    paraTimestampDb2(c.solicitadoEm), paraTimestampDb2(new Date())]);
            return "inserido";
        } catch (erro) {
            if (String(erro.sqlcode) === "-803" || /SQL0803N/.test(erro.message)) return "duplicado";
            throw erro;
        }
    });
}

async function cpfCadastrado(cpf) {
    return executar(async (conn) =>
        (await conn.query(`SELECT 1 FROM ${TABELA} WHERE CPF = ?`, [cpf])).length > 0);
}

async function listarClientes() {
    return executar(async (conn) => {
        const linhas = await conn.query(
            `SELECT PROTOCOLO, NOME, CPF, TELEFONE, ENDERECO, TIPO_CONTA_ID, DOCUMENTO_COS,
                    SOLICITADO_EM, CADASTRADO_EM
               FROM ${TABELA} ORDER BY CADASTRADO_EM DESC`);
        return linhas.map((l) => ({
            protocolo: l.PROTOCOLO,
            nome: l.NOME,
            cpf: l.CPF.trim(),
            telefone: l.TELEFONE,
            endereco: l.ENDERECO,
            tipoContaId: l.TIPO_CONTA_ID,
            documento: l.DOCUMENTO_COS,
            solicitadoEm: deTimestampDb2(l.SOLICITADO_EM),
            cadastradoEm: deTimestampDb2(l.CADASTRADO_EM),
        }));
    });
}

async function fechar() {
    if (pool) await pool.close();
    pool = undefined;
}

// ISO 8601 -> formato aceito pelo Db2 (YYYY-MM-DD-HH.MM.SS.ffffff), em UTC
function paraTimestampDb2(iso) {
    const d = iso ? new Date(iso) : new Date();
    const p = (n, t = 2) => String(n).padStart(t, "0");
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-` +
        `${p(d.getUTCHours())}.${p(d.getUTCMinutes())}.${p(d.getUTCSeconds())}.${p(d.getUTCMilliseconds(), 3)}000`;
}

// "YYYY-MM-DD HH:MM:SS.ffffff" (UTC) -> ISO 8601
function deTimestampDb2(valor) {
    const m = String(valor).match(/^(\d{4}-\d{2}-\d{2})[ -](\d{2})[.:](\d{2})[.:](\d{2})(?:\.(\d{1,3}))?/);
    return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${(m[5] || "0").padEnd(3, "0")}Z` : valor;
}

module.exports = { criarTabela, inserirCliente, cpfCadastrado, listarClientes, fechar, tabela: TABELA };
