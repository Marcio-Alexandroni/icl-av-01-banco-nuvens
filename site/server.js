// Site do Banco das Nuvens: frontend + chatbot + API que envia os dados para o MQ e o documento para o COS
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");

const config = require("../src/config");
const cloudant = require("../src/cloudant");
const mq = require("../src/mq");
const cos = require("../src/cos");
const db2 = require("../src/db2");
const { validarCliente, validarCampo, CAMPOS, TIPOS_DOCUMENTO } = require("../src/validacao");

const TAMANHO_MAXIMO = 5 * 1024 * 1024; // 5 MB

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: TAMANHO_MAXIMO, files: 1 },
});

function criarApp() {
    const app = express();
    app.use(express.json());
    app.use(express.static(path.join(__dirname, "public")));

    // Configuracao do web chat (lida do .env) para o frontend
    app.get("/config.js", (req, res) => {
        res.type("application/javascript").send(
            `window.BANCO_NUVENS_CONFIG = ${JSON.stringify({ assistant: config.assistant })};`);
    });

    // Tipos de conta (Cloudant) - usados pelo formulario alternativo ao chatbot
    app.get("/api/tipos-conta", async (req, res) => {
        try {
            res.json(await cloudant.listarTiposConta());
        } catch (erro) {
            console.error("Erro ao listar tipos de conta:", erro.message);
            res.status(502).json({ erro: "Nao foi possivel consultar os tipos de conta" });
        }
    });

    // Chatbot de demonstracao local: valida cada resposta com as mesmas regras da abertura de conta
    app.post("/api/chat/validar", async (req, res) => {
        const { campo, valor } = req.body || {};
        if (!CAMPOS.includes(campo)) return res.status(400).json({ ok: false, erro: "Campo desconhecido" });

        const r = validarCampo(campo, valor);
        if (r.erro) return res.json({ ok: false, motivo: "invalido", erro: r.erro });

        try {
            if (campo === "cpf" && await db2.cpfCadastrado(r.valor)) {
                return res.json({ ok: false, motivo: "cadastrado", erro: "Ja existe uma conta para este CPF" });
            }
            if (campo === "tipoContaId") {
                const tipo = await cloudant.buscarTipoConta(r.valor);
                if (!tipo) return res.json({ ok: false, motivo: "inexistente", erro: "Tipo de conta inexistente" });
                return res.json({ ok: true, valor: r.valor, tipoConta: tipo });
            }
        } catch (erro) {
            // Db2/Cloudant indisponivel: a abertura de conta valida de novo antes de enviar
            console.error(`Erro ao validar ${campo} no chatbot:`, erro.message);
            if (campo === "tipoContaId") {
                return res.status(502).json({ ok: false, erro: "Nao foi possivel consultar os tipos de conta" });
            }
        }
        res.json({ ok: true, valor: r.valor });
    });

    // Abertura de conta: dados do cliente + imagem do documento de identidade (multipart/form-data)
    app.post("/api/contas", (req, res) => {
        upload.single("documento")(req, res, async (erroUpload) => {
            if (erroUpload) {
                const msg = erroUpload.code === "LIMIT_FILE_SIZE"
                    ? "Documento maior que 5 MB" : "Falha no envio do documento";
                return res.status(400).json({ erros: [msg] });
            }
            try {
                await abrirConta(req, res);
            } catch (erro) {
                console.error("Erro na abertura de conta:", erro);
                res.status(502).json({ erros: ["Erro ao processar a solicitacao. Tente novamente."] });
            }
        });
    });

    return app;
}

async function abrirConta(req, res) {
    const { dados, erros } = validarCliente(req.body);

    const arquivo = req.file;
    const extensao = arquivo && TIPOS_DOCUMENTO[arquivo.mimetype];
    if (!arquivo) erros.push("Envie a imagem do documento de identidade");
    else if (!extensao) erros.push("Documento deve ser JPG, PNG, WEBP ou PDF");
    if (erros.length) return res.status(400).json({ erros });

    // o tipo de conta precisa existir no Cloudant
    const tipo = await cloudant.buscarTipoConta(dados.tipoContaId);
    if (!tipo) return res.status(400).json({ erros: ["Tipo de conta inexistente"] });

    // evita enfileirar um CPF que ja tem conta
    if (await db2.cpfCadastrado(dados.cpf)) {
        return res.status(409).json({ erros: ["Ja existe uma conta para este CPF"] });
    }

    const protocolo = crypto.randomUUID();
    const solicitadoEm = new Date().toISOString();

    // 1) documento de identidade -> COS
    const chave = `documentos/${dados.cpf}/${protocolo}.${extensao}`;
    await cos.enviarArquivo(chave, arquivo.buffer, arquivo.mimetype);

    // 2) dados do cliente -> fila MQ (o consumidor grava no Db2)
    const mensagem = { protocolo, ...dados, documento: chave, solicitadoEm };
    const messageId = await mq.enviar(mensagem);

    console.log(`Solicitacao ${protocolo} enviada ao MQ (message id ${messageId}), documento ${chave}`);
    res.status(201).json({
        protocolo,
        mensagem: "Solicitacao recebida! Sua conta sera aberta em instantes.",
        tipoConta: tipo,
        documento: chave,
    });
}

if (require.main === module) {
    criarApp().listen(config.site.porta, () => {
        console.log(`Banco das Nuvens disponivel em http://localhost:${config.site.porta}`);
    });
}

module.exports = { criarApp };
