const test = require("node:test");
const assert = require("node:assert");
const { cpfValido, validarCliente } = require("../src/validacao");

test("CPF: digitos verificadores", () => {
    assert.equal(cpfValido("529.982.247-25"), true);
    assert.equal(cpfValido("52998224725"), true);
    assert.equal(cpfValido("529.982.247-24"), false);
    assert.equal(cpfValido("111.111.111-11"), false);
    assert.equal(cpfValido("123"), false);
});

test("validarCliente normaliza e aponta erros", () => {
    const ok = validarCliente({ nome: "  Ana   Souza ", cpf: "529.982.247-25", telefone: "(11) 91234-5678",
        endereco: "Rua das Nuvens, 100", tipoContaId: "2" });
    assert.deepEqual(ok.erros, []);
    assert.deepEqual(ok.dados, { nome: "Ana Souza", cpf: "52998224725", telefone: "11912345678",
        endereco: "Rua das Nuvens, 100", tipoContaId: "2" });

    const ruim = validarCliente({ nome: "Ana", cpf: "1", telefone: "9", endereco: "", tipoContaId: "x y" });
    assert.equal(ruim.erros.length, 5);

    // aceita o nome de variavel usado no chatbot (tipo_conta_id)
    assert.equal(validarCliente({ tipo_conta_id: "3" }).dados.tipoContaId, "3");
});
