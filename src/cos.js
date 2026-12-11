// Documentos de identidade no IBM Cloud Object Storage (COS)
const {
    S3Client, PutObjectCommand, ListObjectsV2Command, GetObjectCommand,
    HeadBucketCommand, CreateBucketCommand,
} = require("ibm-cos-sdk-v2");
const config = require("../src/config").cos;

let cliente;

function conectar() {
    if (cliente) return cliente;
    if (!config.endpoint || !config.bucket) {
        throw new Error("IBM_COS_ENDPOINT e IBM_COS_BUCKET devem estar configurados no .env");
    }
    const credentials = config.apikey
        ? { apiKey: config.apikey, serviceInstanceId: config.instanceId } // IBM Cloud (IAM)
        : { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }; // emulador local
    cliente = new S3Client({
        endpoint: config.endpoint,
        region: config.regiao,
        credentials,
        forcePathStyle: !config.apikey, // emulador local exige path-style
    });
    return cliente;
}

async function garantirBucket() {
    const c = conectar();
    try {
        await c.send(new HeadBucketCommand({ Bucket: config.bucket }));
        return false;
    } catch (erro) {
        if (erro.$metadata?.httpStatusCode !== 404 && erro.name !== "NotFound") throw erro;
    }
    await c.send(new CreateBucketCommand({ Bucket: config.bucket }));
    return true;
}

async function enviarArquivo(chave, conteudo, tipo) {
    await conectar().send(new PutObjectCommand({
        Bucket: config.bucket, Key: chave, Body: conteudo, ContentType: tipo,
    }));
    return chave;
}

async function listarArquivos() {
    const arquivos = [];
    let token;
    do {
        const r = await conectar().send(new ListObjectsV2Command({ Bucket: config.bucket, ContinuationToken: token }));
        for (const o of r.Contents || []) {
            arquivos.push({ chave: o.Key, tamanho: o.Size, modificado: o.LastModified });
        }
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return arquivos.sort((a, b) => new Date(b.modificado) - new Date(a.modificado));
}

/** Retorna { corpo (stream), tipo } do arquivo. */
async function baixarArquivo(chave) {
    const r = await conectar().send(new GetObjectCommand({ Bucket: config.bucket, Key: chave }));
    return { corpo: r.Body, tipo: r.ContentType || "application/octet-stream" };
}

module.exports = { garantirBucket, enviarArquivo, listarArquivos, baixarArquivo, bucket: () => config.bucket };
