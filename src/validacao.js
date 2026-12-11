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

/**
 * Valida os dados enviados pelo chatbot/site.
 * Retorna { dados, erros } com os dados normalizados (CPF e telefone so com digitos).
 */
function validarCliente(entrada = {}) {
    const erros = [];
    const nome = String(entrada.nome ?? "").trim().replace(/\s+/g, " ");
    const cpf = somenteDigitos(entrada.cpf);
    const telefone = somenteDigitos(entrada.telefone);
    const endereco = String(entrada.endereco ?? "").trim().replace(/\s+/g, " ");
    const tipoContaId = String(entrada.tipoContaId ?? entrada.tipo_conta_id ?? "").trim();

    if (nome.split(" ").length < 2 || nome.length > 150 || /\d/.test(nome)) {
        erros.push("Nome completo invalido (informe nome e sobrenome, sem numeros, ate 150 caracteres)");
    }
    if (!cpfValido(cpf)) erros.push("CPF invalido");
    if (!/^\d{10,11}$/.test(telefone)) erros.push("Telefone invalido (informe DDD + numero)");
    if (endereco.length < 5 || endereco.length > 255) erros.push("Endereco invalido (5 a 255 caracteres)");
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(tipoContaId)) erros.push("Tipo de conta invalido");

    return { dados: { nome, cpf, telefone, endereco, tipoContaId }, erros };
}

const TIPOS_DOCUMENTO = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

module.exports = { validarCliente, cpfValido, somenteDigitos, TIPOS_DOCUMENTO };
