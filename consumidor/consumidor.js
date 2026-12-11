// Consome as solicitacoes de abertura de conta da fila MQ e grava os clientes no Db2
const config = require("../src/config");
const mq = require("../src/mq");
const db2 = require("../src/db2");
const { validarCliente } = require("../src/validacao");

let executando = true;

/**
 * Processa uma mensagem. Retorna o resultado:
 * "inserido" | "duplicado" | "invalida" | "reenfileirada" | "erro".
 */
async function processarMensagem({ texto, messageId }) {
    let mensagem;
    try {
        mensagem = JSON.parse(texto);
    } catch {
        console.error(`✗ Mensagem ${messageId} nao e JSON valido - descartada:`, texto);
        await enviarParaFilaDeErro({ texto, motivo: "JSON invalido" });
        return "invalida";
    }

    const { dados, erros } = validarCliente(mensagem);
    if (erros.length || !mensagem.protocolo) {
        console.error(`✗ Mensagem ${messageId} com dados invalidos - descartada:`, erros);
        await enviarParaFilaDeErro({ mensagem, motivo: erros.join("; ") || "sem protocolo" });
        return "invalida";
    }

    const cliente = { ...dados, protocolo: mensagem.protocolo, documento: mensagem.documento,
        solicitadoEm: mensagem.solicitadoEm };
    try {
        const resultado = await db2.inserirCliente(cliente);
        if (resultado === "duplicado") {
            console.warn(`! Protocolo ${cliente.protocolo}: CPF ou protocolo ja cadastrado - ignorado`);
        } else {
            console.log(`✓ Cliente ${cliente.nome} (protocolo ${cliente.protocolo}) gravado no Db2`);
        }
        return resultado;
    } catch (erro) {
        // A leitura REST do MQ e destrutiva: em caso de falha no Db2 a mensagem volta para a fila
        const tentativas = (mensagem.tentativas || 0) + 1;
        console.error(`✗ Falha ao gravar protocolo ${cliente.protocolo} (tentativa ${tentativas}):`, erro.message);
        if (tentativas < config.consumidor.maxTentativas) {
            await mq.enviar({ ...mensagem, tentativas });
            return "reenfileirada";
        }
        await enviarParaFilaDeErro({ mensagem, motivo: erro.message });
        return "erro";
    }
}

async function enviarParaFilaDeErro(conteudo) {
    if (!config.mq.filaErro) return;
    try {
        await mq.enviar({ ...conteudo, em: new Date().toISOString() }, config.mq.filaErro);
    } catch (erro) {
        console.error("✗ Nao foi possivel enviar para a fila de erro:", erro.message);
    }
}

async function iniciar() {
    await db2.criarTabela();
    console.log(`Consumidor aguardando mensagens na fila ${config.mq.qmgr}/${config.mq.fila}...`);
    while (executando) {
        try {
            const msg = await mq.receber(config.consumidor.esperaMs);
            if (msg) await processarMensagem(msg);
        } catch (erro) {
            console.error("✗ Erro ao ler a fila:", erro.message);
            await new Promise((r) => setTimeout(r, 5000));
        }
    }
    await db2.fechar();
}

if (require.main === module) {
    const parar = () => {
        console.log("\nEncerrando consumidor...");
        executando = false;
    };
    process.on("SIGINT", parar);
    process.on("SIGTERM", parar);
    iniciar().catch((erro) => {
        console.error("Erro fatal:", erro);
        process.exit(1);
    });
}

module.exports = { processarMensagem };
