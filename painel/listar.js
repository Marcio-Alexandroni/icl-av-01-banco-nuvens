// Versao de terminal do painel: lista clientes (Db2) e arquivos (COS)
const db2 = require("../src/db2");
const { carregar } = require("./dados");

const data = (d) => new Date(d).toLocaleString("pt-BR");

async function main() {
    const { clientes, arquivos, bucket } = await carregar();

    console.log(`\nCLIENTES CADASTRADOS NO DB2 (${clientes.length})`);
    console.table(clientes.map((c) => ({
        Nome: c.nome,
        CPF: c.cpf,
        Telefone: c.telefone,
        Endereco: c.endereco,
        "Tipo de conta": c.tipoConta,
        "Cadastrado em": data(c.cadastradoEm),
        Documento: c.documento,
    })));

    console.log(`\nARQUIVOS NO COS - bucket ${bucket} (${arquivos.length})`);
    console.table(arquivos.map((a) => ({
        Arquivo: a.chave,
        "Tamanho (KB)": (a.tamanho / 1024).toFixed(1),
        Enviado: data(a.modificado),
    })));
    await db2.fechar();
}

main().catch((erro) => {
    console.error("Erro:", erro.message);
    process.exit(1);
});
