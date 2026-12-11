// Validacao e normalizacao dos dados do cliente

const somenteDigitos = (v) => String(v ?? "").replace(/\D/g, "");

/** Valida os digitos verificadores do CPF. */
function cpfValido(valor) {
    const cpf = somenteDigitos(valor);
    if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
    const dv = (base) => {
        let soma = 0;
        for (let i = 0; i < base.length; i++) soma += Number(base[i]) * (base.length + 1 - i);
        const resto = (soma * 10) % 11;
        return resto === 10 ? 0 : resto;
    };
    return dv(cpf.slice(0, 9)) === Number(cpf[9]) && dv(cpf.slice(0, 10)) === Number(cpf[10]);
}

const texto = (v) => String(v ?? "").trim().replace(/\s+/g, " ");

// Regras de cada campo: devolvem o valor normalizado e a mensagem de erro (ou null)
const REGRAS = {
    nome(v) {
        const nome = texto(v);
        const ok = nome.split(" ").length >= 2 && nome.length <= 150 && !/\d/.test(nome);
        return { valor: nome, erro: ok ? null : "Nome completo invalido (informe nome e sobrenome, sem numeros, ate 150 caracteres)" };
    },
    cpf(v) {
        const cpf = somenteDigitos(v);
        return { valor: cpf, erro: cpfValido(cpf) ? null : "CPF invalido" };
    },
    telefone(v) {
        const telefone = somenteDigitos(v);
        return { valor: telefone, erro: /^\d{10,11}$/.test(telefone) ? null : "Telefone invalido (informe DDD + numero)" };
    },
    endereco(v) {
        const endereco = texto(v);
        const ok = endereco.length >= 5 && endereco.length <= 255;
        return { valor: endereco, erro: ok ? null : "Endereco invalido (5 a 255 caracteres)" };
    },
    tipoContaId(v) {
        const id = String(v ?? "").trim();
        return { valor: id, erro: /^[A-Za-z0-9_-]{1,20}$/.test(id) ? null : "Tipo de conta invalido" };
    },
};

const CAMPOS = Object.keys(REGRAS);

/** Valida um unico campo (usado pelo chatbot a cada resposta). */
function validarCampo(campo, valor) {
    if (!REGRAS[campo]) return { valor: null, erro: "Campo desconhecido" };
    return REGRAS[campo](valor);
}

/**
 * Valida os dados enviados pelo chatbot/site.
 * Retorna { dados, erros } com os dados normalizados (CPF e telefone so com digitos).
 */
function validarCliente(entrada = {}) {
    const dados = {};
    const erros = [];
    for (const campo of CAMPOS) {
        const valor = campo === "tipoContaId" ? entrada.tipoContaId ?? entrada.tipo_conta_id : entrada[campo];
        const r = REGRAS[campo](valor);
        dados[campo] = r.valor;
        if (r.erro) erros.push(r.erro);
    }
    return { dados, erros };
}

const TIPOS_DOCUMENTO = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

module.exports = { validarCliente, validarCampo, CAMPOS, cpfValido, somenteDigitos, TIPOS_DOCUMENTO };
