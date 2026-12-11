// Prepara os recursos: tipos de conta no Cloudant, tabela no Db2 e bucket no COS
const cloudant = require("../src/cloudant");
const db2 = require("../src/db2");
const cos = require("../src/cos");
const tiposConta = require("./tipos-conta.json");

async function etapa(nome, fn) {
    process.stdout.write(`- ${nome}... `);
    try {
        console.log(await fn());
        return true;
    } catch (erro) {
        console.log(`ERRO: ${erro.message}`);
        return false;
    }
}

async function main() {
    console.log("Configurando recursos do Banco das Nuvens\n");
    const ok = [
        await etapa("Cloudant: tipos de conta", async () => {
            await cloudant.cadastrarTiposConta(tiposConta);
            const tipos = await cloudant.listarTiposConta();
            return `${tipos.length} tipos cadastrados (${tipos.map((t) => t.id).join(", ")})`;
        }),
        await etapa(`Db2: tabela ${db2.tabela}`, async () => ((await db2.criarTabela()) ? "criada" : "ja existia")),
        await etapa(`COS: bucket ${cos.bucket()}`, async () => ((await cos.garantirBucket()) ? "criado" : "ja existia")),
    ];
    await db2.fechar();
    if (ok.includes(false)) {
        console.log("\nAlgumas etapas falharam: confira o arquivo .env");
        process.exit(1);
    }
    console.log("\nTudo pronto!");
}

main();
