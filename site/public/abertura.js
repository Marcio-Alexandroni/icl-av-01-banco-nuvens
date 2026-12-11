// Jornada de abertura de conta: chatbot (watsonx Assistant) -> documento (COS) -> fila (MQ)
(function () {
    const config = (window.BANCO_NUVENS_CONFIG || {}).assistant || {};
    const chatbotConfigurado = Boolean(config.integrationID && config.region && config.serviceInstanceID);

    const modal = document.getElementById("modal-conta");
    const etapas = {
        dados: document.getElementById("etapa-dados"),
        documento: document.getElementById("etapa-documento"),
        sucesso: document.getElementById("etapa-sucesso"),
    };

    let chat = null;      // instancia do web chat
    let dadosCliente = null;
    let tiposConta = [];

    // ---------- utilitarios ----------
    const digitos = (v) => String(v ?? "").replace(/\D/g, "");
    const fmtCpf = (v) => digitos(v).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    const fmtTel = (v) => {
        const d = digitos(v);
        return d.length === 11 ? d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3")
            : d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3");
    };
    const moeda = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    function mostrarErros(etapa, erros) {
        etapa.querySelector(".erros").textContent = (erros || []).join("\n");
    }

    function abrirModal(etapa) {
        Object.entries(etapas).forEach(([nome, el]) => { el.hidden = nome !== etapa; });
        Object.values(etapas).forEach((el) => { const e = el.querySelector(".erros"); if (e) e.textContent = ""; });
        modal.hidden = false;
        const foco = etapas[etapa].querySelector("input, select, button");
        if (foco) foco.focus();
    }

    function fecharModal() {
        modal.hidden = true;
    }

    async function carregarTiposConta() {
        if (tiposConta.length) return tiposConta;
        const resp = await fetch("/api/tipos-conta");
        if (!resp.ok) throw new Error("Nao foi possivel carregar os tipos de conta");
        tiposConta = await resp.json();
        return tiposConta;
    }

    // ---------- etapa 2: resumo + documento ----------
    async function irParaDocumento(dados) {
        dadosCliente = dados;
        let tipo = null;
        try {
            tipo = (await carregarTiposConta()).find((t) => t.id === String(dados.tipoContaId));
        } catch { /* o servidor valida de novo */ }

        document.getElementById("resumo").innerHTML = `
            <dt>Nome</dt><dd>${esc(dados.nome)}</dd>
            <dt>CPF</dt><dd>${esc(fmtCpf(dados.cpf))}</dd>
            <dt>Telefone</dt><dd>${esc(fmtTel(dados.telefone))}</dd>
            <dt>Endereço</dt><dd>${esc(dados.endereco)}</dd>
            <dt>Conta</dt><dd>${esc(tipo ? `${tipo.descricao} (${moeda(tipo.valor_mensal)}/mês)` : dados.tipoContaId)}</dd>`;
        etapas.documento.reset();
        document.getElementById("previa").hidden = true;
        abrirModal("documento");
    }

    etapas.documento.documento.addEventListener("change", (e) => {
        const arquivo = e.target.files[0];
        const previa = document.getElementById("previa");
        if (arquivo && arquivo.type.startsWith("image/")) {
            previa.src = URL.createObjectURL(arquivo);
            previa.hidden = false;
        } else {
            previa.hidden = true;
        }
    });

    etapas.documento.addEventListener("submit", async (e) => {
        e.preventDefault();
        const arquivo = etapas.documento.documento.files[0];
        if (!arquivo) return mostrarErros(etapas.documento, ["Selecione a imagem do documento"]);

        const form = new FormData();
        Object.entries(dadosCliente).forEach(([k, v]) => form.append(k, v));
        form.append("documento", arquivo);

        const botao = etapas.documento.querySelector("button[type=submit]");
        botao.disabled = true;
        botao.textContent = "Enviando...";
        try {
            const resp = await fetch("/api/contas", { method: "POST", body: form });
            const resultado = await resp.json();
            if (!resp.ok) return mostrarErros(etapas.documento, resultado.erros);

            document.getElementById("sucesso-tipo").textContent = resultado.tipoConta.descricao;
            document.getElementById("sucesso-protocolo").textContent = resultado.protocolo;
            abrirModal("sucesso");
            avisarChatbot(resultado);
        } catch {
            mostrarErros(etapas.documento, ["Falha de comunicacao. Tente novamente."]);
        } finally {
            botao.disabled = false;
            botao.textContent = "Abrir minha conta";
        }
    });

    // ---------- etapa 1: formulario alternativo (sem chatbot) ----------
    async function abrirFormulario() {
        etapas.dados.reset();
        abrirModal("dados");
        const select = etapas.dados.tipoContaId;
        try {
            const tipos = await carregarTiposConta();
            select.innerHTML = '<option value="">Selecione...</option>' + tipos.map((t) =>
                `<option value="${esc(t.id)}">${esc(t.id)} - ${esc(t.descricao)} (${moeda(t.valor_mensal)}/mês)</option>`).join("");
        } catch (erro) {
            select.innerHTML = '<option value="">Indisponível</option>';
            mostrarErros(etapas.dados, [erro.message]);
        }
    }

    etapas.dados.addEventListener("submit", (e) => {
        e.preventDefault();
        const f = etapas.dados;
        const dados = {
            nome: f.nome.value.trim(),
            cpf: digitos(f.cpf.value),
            telefone: digitos(f.telefone.value),
            endereco: f.endereco.value.trim(),
            tipoContaId: f.tipoContaId.value,
        };
        const erros = [];
        if (dados.nome.split(/\s+/).length < 2) erros.push("Informe nome e sobrenome");
        if (dados.cpf.length !== 11) erros.push("CPF deve ter 11 dígitos");
        if (dados.telefone.length < 10) erros.push("Telefone deve ter DDD + número");
        if (dados.endereco.length < 5) erros.push("Informe o endereço");
        if (!dados.tipoContaId) erros.push("Escolha o tipo de conta");
        if (erros.length) return mostrarErros(f, erros);
        irParaDocumento(dados);
    });

    // ---------- chatbot (watsonx Assistant web chat) ----------
    function dadosDoChatbot(event) {
        // variaveis de sessao do Assistant + valores enviados no botao (user_defined)
        const vars = event.fullMessage?.context?.skills?.["actions skill"]?.skill_variables || {};
        const botao = event.messageItem?.user_defined || {};
        const valor = (nome) => {
            const v = botao[nome];
            return v !== undefined && !String(v).startsWith("$") ? v : vars[nome];
        };
        return {
            nome: valor("nome"),
            cpf: digitos(valor("cpf")),
            telefone: digitos(valor("telefone")),
            endereco: valor("endereco"),
            tipoContaId: String(valor("tipo_conta_id") ?? ""),
        };
    }

    function avisarChatbot(resultado) {
        if (typeof api.aoConcluir === "function") api.aoConcluir(resultado);
        if (!chat) return;
        try {
            // mensagem exibida no chat (nao e enviada ao Assistant)
            chat.messaging.addMessage({
                output: { generic: [{ response_type: "text",
                    text: `Pronto! Recebemos seu documento. Protocolo: ${resultado.protocolo}` }] },
            });
        } catch (erro) {
            console.warn("Nao foi possivel exibir a mensagem no chat:", erro);
        }
    }

    function abrirChatbot() {
        try {
            if (typeof chat.changeView === "function") chat.changeView("mainWindow");
            else if (typeof chat.openWindow === "function") chat.openWindow();
            chat.send({ input: { message_type: "text", text: "Quero abrir uma conta" } });
        } catch (erro) {
            console.warn("Falha ao abrir o chatbot, usando formulario:", erro);
            abrirFormulario();
        }
    }

    function carregarChatbot() {
        window.watsonAssistantChatOptions = {
            integrationID: config.integrationID,
            region: config.region,
            serviceInstanceID: config.serviceInstanceID,
            themeConfig: { carbonTheme: "white", corners: "round" },
            headerConfig: { showRestartButton: true },
            onLoad: async (instance) => {
                chat = instance;
                instance.on({
                    type: "messageItemCustom",
                    handler: (event) => {
                        if (event.customEventType === "buttonItemClicked" &&
                            event.messageItem?.custom_event_name === "confirmar_abertura") {
                            irParaDocumento(dadosDoChatbot(event));
                        }
                    },
                });
                await instance.render();
            },
        };
        const s = document.createElement("script");
        s.src = "https://web-chat.global.assistant.watson.appdomain.cloud/versions/" +
            (window.watsonAssistantChatOptions.clientVersion || "latest") + "/WatsonAssistantChatEntry.js";
        document.head.appendChild(s);
    }

    // ---------- integracao com o chatbot de demonstracao local (chat-demo.js) ----------
    const api = window.BancoNuvens = { irParaDocumento, carregarTiposConta, aoConcluir: null };

    // ---------- eventos da pagina ----------
    document.querySelectorAll("[data-abrir-conta]").forEach((b) =>
        b.addEventListener("click", () => {
            if (chat) abrirChatbot();                                   // watsonx Assistant
            else if (window.ChatDemo) window.ChatDemo.abrir({ novaConversa: true }); // demonstracao local
            else abrirFormulario();                                     // plano B
        }));
    modal.addEventListener("click", (e) => {
        if (e.target === modal || e.target.hasAttribute("data-fechar")) fecharModal();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.hidden) fecharModal(); });

    if (chatbotConfigurado) carregarChatbot();
})();
