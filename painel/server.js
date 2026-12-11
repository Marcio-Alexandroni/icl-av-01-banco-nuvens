// Painel: exibe os clientes cadastrados no Db2 e os arquivos armazenados no COS
const path = require("path");
const express = require("express");
const config = require("../src/config");
const cos = require("../src/cos");
const { carregar } = require("./dados");

function criarApp() {
    const app = express();
    app.use(express.static(path.join(__dirname, "public")));

    app.get("/api/dados", async (req, res) => {
        try {
            res.json(await carregar());
        } catch (erro) {
            console.error("Erro ao carregar dados:", erro.message);
            res.status(502).json({ erro: erro.message });
        }
    });

    // Visualiza um documento armazenado no COS
    app.get("/api/arquivo", async (req, res) => {
        const chave = String(req.query.chave || "");
        if (!chave.startsWith("documentos/") || chave.includes("..")) {
            return res.status(400).json({ erro: "Chave invalida" });
        }
        try {
            const { corpo, tipo } = await cos.baixarArquivo(chave);
            res.type(tipo);
            corpo.pipe(res);
        } catch (erro) {
            const status = erro.$metadata?.httpStatusCode === 404 ? 404 : 502;
            res.status(status).json({ erro: status === 404 ? "Arquivo nao encontrado" : erro.message });
        }
    });

    return app;
}

if (require.main === module) {
    // so escuta na propria maquina: o painel exibe dados pessoais dos clientes
    criarApp().listen(config.painel.porta, "127.0.0.1", () => {
        console.log(`Painel disponivel em http://localhost:${config.painel.porta}`);
    });
}

module.exports = { criarApp };
