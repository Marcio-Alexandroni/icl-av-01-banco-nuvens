// Testes de ponta a ponta com os servicos do docker-compose.yml (MQ, Db2, CouchDB/Cloudant, S3/COS)
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env.local"), override: true, quiet: true });
// recursos exclusivos dos testes (nao mexe nos dados usados no site/painel)
Object.assign(process.env, {
    CLOUDANT_BANCO: "tipos_conta_teste",
    MQ_QUEUE_NAME: "DEV.QUEUE.3",
    MQ_QUEUE_ERRO: "DEV.QUEUE.2",
    IBM_COS_BUCKET: "banco-nuvens-testes",
    DB2_TABELA: "CLIENTES_TESTE",
});

const test = require("node:test");
const assert = require("node:assert");

const { criarApp: criarSite } = require("../site/server");
const { criarApp: criarPainel } = require("../painel/server");
const { processarMensagem } = require("../consumidor/consumidor");
const mq = require("../src/mq");
const db2 = require("../src/db2");
const cos = require("../src/cos");
const ibmdb = require("ibm_db");
const cloudant = require("../src/cloudant");
const config = require("../src/config");
const { S3Client, DeleteObjectCommand } = require("ibm-cos-sdk-v2");

// gera um CPF valido aleatorio
function gerarCpf() {
    const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
    const dv = (b) => { const r = (b.reduce((s, d, i) => s + d * (b.length + 1 - i), 0) * 10) % 11; return r === 10 ? 0 : r; };
    n.push(dv(n)); n.push(dv(n));
    return n.join("");
}

const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

let site, painel, urlSite, urlPainel;

async function esvaziarFila(fila) {
    while (await mq.receber(500, fila)) { /* descarta */ }
}

function formulario(dados, arquivo = { conteudo: PNG, tipo: "image/png", nome: "rg.png" }) {
    const form = new FormData();
    Object.entries(dados).forEach(([k, v]) => form.append(k, v));
    if (arquivo) form.append("documento", new Blob([arquivo.conteudo], { type: arquivo.tipo }), arquivo.nome);
    return form;
}

function dadosValidos() {
    return { nome: "Ana Paula Souza", cpf: gerarCpf(), telefone: "(11) 91234-5678",
        endereco: "Rua das Nuvens, 100 - São Paulo/SP", tipoContaId: "2" };
}

const abrirConta = (form) => fetch(`${urlSite}/api/contas`, { method: "POST", body: form });

async function recriarTabela() {
    const conn = await ibmdb.open(config.db2.conexao);
    try {
        await conn.query("DROP TABLE CLIENTES_TESTE");
    } catch { /* ainda nao existia */ }
    await conn.close();
    await db2.criarTabela();
}

async function esvaziarBucket() {
    await cos.garantirBucket();
    const s3 = new S3Client({ endpoint: config.cos.endpoint, region: config.cos.regiao, forcePathStyle: true,
        credentials: { accessKeyId: config.cos.accessKeyId, secretAccessKey: config.cos.secretAccessKey } });
    for (const a of await cos.listarArquivos()) {
        await s3.send(new DeleteObjectCommand({ Bucket: config.cos.bucket, Key: a.chave }));
    }
}

test.before(async () => {
    await cloudant.cadastrarTiposConta(require("../setup/tipos-conta.json"));
    await recriarTabela();
    await esvaziarBucket();
    await esvaziarFila(config.mq.fila);
    await esvaziarFila(config.mq.filaErro);
    await new Promise((r) => { site = criarSite().listen(0, r); });
    await new Promise((r) => { painel = criarPainel().listen(0, r); });
    urlSite = `http://localhost:${site.address().port}`;
    urlPainel = `http://localhost:${painel.address().port}`;
});

test.after(async () => {
    site.close();
    painel.close();
    await db2.fechar();
});

test("tipos de conta vem do Cloudant", async () => {
    const resp = await fetch(`${urlSite}/api/tipos-conta`);
    assert.equal(resp.status, 200);
    const tipos = await resp.json();
    assert.deepEqual(tipos.map((t) => t.id), ["1", "2", "3", "4"]);
    assert.equal(tipos[1].descricao, "Conta Universitária");
    assert.equal(tipos[1].valor_mensal, 4.9);
});

test("jornada completa: site -> COS + MQ -> consumidor -> Db2 -> painel", async () => {
    const dados = dadosValidos();
    const resp = await abrirConta(formulario(dados));
    const corpo = await resp.json();
    assert.equal(resp.status, 201, JSON.stringify(corpo));
    assert.match(corpo.protocolo, /^[0-9a-f-]{36}$/);
    assert.equal(corpo.tipoConta.descricao, "Conta Universitária");
    assert.equal(corpo.documento, `documentos/${dados.cpf}/${corpo.protocolo}.png`);

    // documento no COS
    const arquivos = await cos.listarArquivos();
    assert.ok(arquivos.some((a) => a.chave === corpo.documento && a.tamanho === PNG.length));

    // mensagem na fila MQ
    const msg = await mq.receber(2000);
    assert.ok(msg, "mensagem deveria estar na fila");
    const conteudo = JSON.parse(msg.texto);
    assert.equal(conteudo.protocolo, corpo.protocolo);
    assert.equal(conteudo.cpf, dados.cpf);
    assert.equal(conteudo.telefone, "11912345678");
    assert.equal(conteudo.endereco, "Rua das Nuvens, 100 - São Paulo/SP");

    // consumidor grava no Db2
    assert.equal(await processarMensagem(msg), "inserido");
    const cliente = (await db2.listarClientes()).find((c) => c.protocolo === corpo.protocolo);
    assert.ok(cliente, "cliente deveria estar no Db2");
    assert.equal(cliente.nome, "Ana Paula Souza");
    assert.equal(cliente.cpf, dados.cpf);
    assert.equal(cliente.documento, corpo.documento);
    // datas em UTC (ISO 8601) e coerentes com o momento do cadastro
    assert.match(cliente.cadastradoEm, /Z$/);
    assert.ok(Math.abs(new Date(cliente.cadastradoEm) - Date.now()) < 60000, cliente.cadastradoEm);
    assert.ok(new Date(cliente.solicitadoEm) <= new Date(cliente.cadastradoEm));

    // painel mostra o cliente (com a descricao do tipo de conta) e o arquivo
    const painelDados = await (await fetch(`${urlPainel}/api/dados`)).json();
    const noPainel = painelDados.clientes.find((c) => c.protocolo === corpo.protocolo);
    assert.equal(noPainel.tipoConta, "Conta Universitária");
    assert.equal(noPainel.documentoNoCos, true);
    assert.ok(painelDados.arquivos.some((a) => a.chave === corpo.documento));

    const img = await fetch(`${urlPainel}/api/arquivo?chave=${encodeURIComponent(corpo.documento)}`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);

    // o mesmo CPF nao pode abrir outra conta
    const repetido = await abrirConta(formulario({ ...dados }));
    assert.equal(repetido.status, 409);
});

test("validacoes do site (nada vai para COS/MQ)", async () => {
    const antes = (await cos.listarArquivos()).length;
    const casos = [
        [{ ...dadosValidos(), cpf: "123.456.789-00" }, undefined, "CPF invalido"],
        [{ ...dadosValidos(), tipoContaId: "99" }, undefined, "Tipo de conta inexistente"],
        [dadosValidos(), null, "Envie a imagem do documento de identidade"],
        [dadosValidos(), { conteudo: Buffer.from("texto"), tipo: "text/plain", nome: "a.txt" }, "Documento deve ser"],
        [dadosValidos(), { conteudo: Buffer.alloc(5 * 1024 * 1024 + 1), tipo: "image/png", nome: "g.png" }, "maior que 5 MB"],
    ];
    for (const [dados, arquivo, esperado] of casos) {
        const resp = await abrirConta(formulario(dados, arquivo));
        const corpo = await resp.json();
        assert.equal(resp.status, 400, esperado);
        assert.ok(corpo.erros.some((e) => e.includes(esperado)), `${esperado}: ${corpo.erros}`);
    }
    assert.equal((await cos.listarArquivos()).length, antes);
    assert.equal(await mq.receber(500), null);
});

test("consumidor: duplicado, mensagem invalida e falha no Db2", async () => {
    const dados = dadosValidos();
    const base = { protocolo: crypto.randomUUID(), ...dados, documento: "documentos/x.png",
        solicitadoEm: new Date().toISOString() };

    assert.equal(await processarMensagem({ texto: JSON.stringify(base), messageId: "1" }), "inserido");
    assert.equal(await processarMensagem({ texto: JSON.stringify({ ...base, protocolo: crypto.randomUUID() }),
        messageId: "2" }), "duplicado");

    // JSON invalido vai para a fila de erro
    assert.equal(await processarMensagem({ texto: "nao e json", messageId: "3" }), "invalida");
    const erro = await mq.receber(2000, config.mq.filaErro);
    assert.equal(JSON.parse(erro.texto).motivo, "JSON invalido");

    // falha no Db2: a mensagem volta para a fila com o contador de tentativas
    const original = db2.inserirCliente;
    db2.inserirCliente = async () => { throw new Error("Db2 indisponivel"); };
    try {
        const outra = { ...base, protocolo: crypto.randomUUID(), cpf: gerarCpf() };
        assert.equal(await processarMensagem({ texto: JSON.stringify(outra), messageId: "4" }), "reenfileirada");
        const devolvida = JSON.parse((await mq.receber(2000)).texto);
        assert.equal(devolvida.tentativas, 1);
        // na ultima tentativa vai para a fila de erro
        assert.equal(await processarMensagem({ texto: JSON.stringify({ ...devolvida, tentativas: 2 }), messageId: "5" }), "erro");
        assert.equal(JSON.parse((await mq.receber(2000, config.mq.filaErro)).texto).motivo, "Db2 indisponivel");
    } finally {
        db2.inserirCliente = original;
    }
});

test("chatbot de demonstracao: valida cada resposta no servidor", async () => {
    const validar = async (campo, valor) => {
        const resp = await fetch(`${urlSite}/api/chat/validar`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campo, valor }),
        });
        return { status: resp.status, ...(await resp.json()) };
    };

    assert.deepEqual(await validar("nome", "  Ana   Souza "), { status: 200, ok: true, valor: "Ana Souza" });
    assert.equal((await validar("nome", "Ana")).motivo, "invalido");
    assert.equal((await validar("cpf", "123.456.789-00")).motivo, "invalido");
    assert.equal((await validar("telefone", "(11) 91234-5678")).valor, "11912345678");
    assert.equal((await validar("endereco", "Rua")).motivo, "invalido");

    // CPF que ja tem conta no Db2
    const dados = dadosValidos();
    assert.equal((await validar("cpf", dados.cpf)).ok, true);
    await processarMensagem({ texto: JSON.stringify({ protocolo: crypto.randomUUID(), ...dados,
        documento: "documentos/x.png", solicitadoEm: new Date().toISOString() }), messageId: "chat" });
    assert.equal((await validar("cpf", dados.cpf)).motivo, "cadastrado");

    // tipo de conta consultado no Cloudant
    const tipo = await validar("tipoContaId", "3");
    assert.equal(tipo.ok, true);
    assert.equal(tipo.tipoConta.descricao, "Conta Corrente Plus");
    assert.equal((await validar("tipoContaId", "99")).motivo, "inexistente");

    assert.equal((await validar("senha", "x")).status, 400);
});

test("painel recusa chaves fora da pasta de documentos", async () => {
    assert.equal((await fetch(`${urlPainel}/api/arquivo?chave=../segredo`)).status, 400);
    assert.equal((await fetch(`${urlPainel}/api/arquivo?chave=documentos/nao-existe.png`)).status, 404);
});

test("config.js do web chat", async () => {
    const js = await (await fetch(`${urlSite}/config.js`)).text();
    assert.match(js, /window\.BANCO_NUVENS_CONFIG = \{"assistant":/);
});
