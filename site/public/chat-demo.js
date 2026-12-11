// Chatbot de DEMONSTRACAO LOCAL: usado enquanto o watsonx Assistant nao esta configurado no .env.
// Faz a mesma conversa da acao "Abrir conta" (docs/GUIA-CHATBOT.md): os tipos de conta vem do Cloudant,
// cada resposta e validada no servidor e a confirmacao segue para documento (COS) -> fila (MQ) -> Db2.
(function () {
    const config = (window.BANCO_NUVENS_CONFIG || {}).assistant || {};
    if (config.integrationID && config.region && config.serviceInstanceID) return; // o watsonx Assistant assume
    const site = window.BancoNuvens;
    if (!site) return;

    // ---------- interface ----------
    const lancador = document.createElement("button");
    lancador.className = "chatdemo-lancador";
    lancador.type = "button";
    lancador.setAttribute("aria-label", "Abrir o assistente virtual");
    lancador.textContent = "💬";

    const painel = document.createElement("section");
    painel.className = "chatdemo";
    painel.hidden = true;
    painel.setAttribute("role", "dialog");
    painel.setAttribute("aria-label", "Assistente virtual do Banco das Nuvens");
    painel.innerHTML = `
        <header class="chatdemo-topo">
            <div>
                <strong>Assistente Banco das Nuvens</strong>
                <span class="chatdemo-selo">Modo demonstração local</span>
            </div>
            <button type="button" data-acao="reiniciar" title="Recomeçar a conversa" aria-label="Recomeçar">↺</button>
            <button type="button" data-acao="fechar" title="Fechar" aria-label="Fechar">×</button>
        </header>
        <p class="chatdemo-aviso">Simulação local do chatbot: o watsonx Assistant não está conectado.
            Os tipos de conta vêm do Cloudant e os dados seguem para COS, MQ e Db2.</p>
        <div class="chatdemo-mensagens" role="log" aria-live="polite"></div>
        <form class="chatdemo-entrada" autocomplete="off">
            <input name="texto" placeholder="Digite sua resposta..." aria-label="Sua resposta" maxlength="255" disabled>
            <button type="submit" disabled>Enviar</button>
        </form>`;

    document.body.append(lancador, painel);
    const mensagens = painel.querySelector(".chatdemo-mensagens");
    const form = painel.querySelector(".chatdemo-entrada");
    const campoTexto = form.texto;
    const botaoEnviar = form.querySelector("button");

    // ---------- conversa ----------
    const primeiroNome = (nome) => String(nome || "").split(" ")[0];
    const moeda = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const fmtTel = (v) => (v.length === 11 ? v.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3")
        : v.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3"));
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

    const PASSOS = [
        {
            campo: "nome",
            pergunta: () => "Que bom ter você no Banco das Nuvens! ☁️ Para abrir sua conta, qual é o seu nome completo?",
            erros: { invalido: "Preciso do seu nome e sobrenome, sem números. Pode digitar de novo?" },
        },
        {
            campo: "cpf",
            pergunta: (d) => `Prazer, ${primeiroNome(d.nome)}! Qual é o seu CPF?`,
            erros: {
                invalido: "Esse CPF não é válido. Confira os números e digite de novo.",
                cadastrado: "Já existe uma conta para esse CPF. Se quiser, informe outro CPF.",
            },
        },
        {
            campo: "telefone",
            pergunta: () => "Qual é o seu telefone com DDD?",
            erros: { invalido: "Informe o telefone com DDD, por exemplo: (11) 91234-5678." },
        },
        {
            campo: "endereco",
            pergunta: () => "Qual é o seu endereço completo?",
            erros: { invalido: "Informe o endereço completo (rua, número e cidade)." },
        },
        {
            campo: "tipoContaId",
            pergunta: () => "Estes são os nossos tipos de conta. Qual você deseja? Clique em uma opção ou digite o número.",
            opcoes: true,
            erros: {
                invalido: "Não encontrei esse tipo de conta. Escolha uma das opções acima.",
                inexistente: "Não encontrei esse tipo de conta. Escolha uma das opções acima.",
            },
        },
    ];

    let estado = null; // { passo, dados, tipoConta, concluida }

    function bolha(autor, texto) {
        const el = document.createElement("div");
        el.className = `chatdemo-msg chatdemo-${autor}`;
        el.textContent = texto;
        mensagens.append(el);
        mensagens.scrollTop = mensagens.scrollHeight;
        return el;
    }

    async function falar(texto) {
        const digitando = bolha("bot", "digitando…");
        digitando.classList.add("chatdemo-digitando");
        await esperar(350);
        digitando.remove();
        return bolha("bot", texto);
    }

    function botoes(lista) {
        const grupo = document.createElement("div");
        grupo.className = "chatdemo-opcoes";
        lista.forEach(({ rotulo, acao, primario }) => {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = rotulo;
            if (primario) b.classList.add("chatdemo-primario");
            b.addEventListener("click", () => acao(b, grupo));
            grupo.append(b);
        });
        mensagens.append(grupo);
        mensagens.scrollTop = mensagens.scrollHeight;
        return grupo;
    }

    const desativar = (grupo) => grupo.querySelectorAll("button").forEach((b) => { b.disabled = true; });

    function liberarEntrada(ativa) {
        campoTexto.disabled = !ativa;
        botaoEnviar.disabled = !ativa;
        if (ativa) campoTexto.focus();
    }

    async function perguntar() {
        const passo = PASSOS[estado.passo];
        await falar(passo.pergunta(estado.dados));
        if (passo.opcoes) await mostrarTiposConta();
        liberarEntrada(true);
    }

    async function mostrarTiposConta() {
        let tipos;
        try {
            tipos = await site.carregarTiposConta(); // GET /api/tipos-conta -> Cloudant
        } catch {
            await falar("Não consegui consultar os tipos de conta agora. Digite o número do tipo desejado ou tente mais tarde.");
            return;
        }
        estado.tipos = tipos;
        estado.grupoTipos = botoes(tipos.map((t) => ({
            rotulo: `${t.id} - ${t.descricao} (${moeda(t.valor_mensal)}/mês)`,
            acao: () => responder(t.id, `${t.id} - ${t.descricao}`),
        })));
    }

    // aceita o numero do tipo ou parte do nome ("premium", "universitaria"...)
    function idDoTipo(texto) {
        const normalizar = (v) => String(v).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
        const t = normalizar(texto);
        const tipo = (estado.tipos || []).find((x) => normalizar(x.id) === t)
            || (estado.tipos || []).find((x) => t.length >= 3 && normalizar(x.descricao).includes(t));
        return tipo ? tipo.id : String(texto).trim();
    }

    async function validar(campo, valor) {
        const resp = await fetch("/api/chat/validar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ campo, valor }),
        });
        const corpo = await resp.json();
        if (!resp.ok && !corpo.motivo) throw new Error(corpo.erro || "Falha na validação");
        return corpo;
    }

    async function responder(valor, exibir) {
        if (!estado || estado.concluida || estado.ocupado) return;
        const passo = PASSOS[estado.passo];
        if (!passo || !String(valor).trim()) return;

        estado.ocupado = true;
        liberarEntrada(false);
        bolha("cliente", exibir ?? valor);

        try {
            const enviado = passo.campo === "tipoContaId" ? idDoTipo(valor) : valor;
            const r = await validar(passo.campo, enviado);
            if (!r.ok) {
                await falar(passo.erros[r.motivo] || passo.erros.invalido);
                liberarEntrada(true);
                return;
            }
            estado.dados[passo.campo] = r.valor;
            if (r.tipoConta) estado.tipoConta = r.tipoConta;
            if (passo.campo === "tipoContaId" && estado.grupoTipos) desativar(estado.grupoTipos);

            estado.passo += 1;
            if (estado.passo < PASSOS.length) await perguntar();
            else await resumir();
        } catch {
            await falar("Tive um problema para validar sua resposta agora. Pode enviar de novo?");
            liberarEntrada(true);
        } finally {
            estado.ocupado = false;
        }
    }

    async function resumir() {
        const d = estado.dados;
        const tipo = estado.tipoConta;
        await falar([
            "Confira seus dados:",
            `Nome: ${d.nome}`,
            `CPF: ${d.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")}`,
            `Telefone: ${fmtTel(d.telefone)}`,
            `Endereço: ${d.endereco}`,
            `Tipo de conta: ${tipo ? `${tipo.descricao} (${moeda(tipo.valor_mensal)}/mês)` : d.tipoContaId}`,
            "",
            "Se estiver tudo certo, clique no botão para enviar a foto do seu documento.",
        ].join("\n"));
        // mesmo papel do botao custom_event "confirmar_abertura" do watsonx Assistant
        botoes([
            { rotulo: "Confirmar e enviar documento", primario: true, acao: () => site.irParaDocumento({ ...estado.dados }) },
            { rotulo: "Corrigir dados", acao: (b, grupo) => { desativar(grupo); iniciar(); } },
        ]);
    }

    function iniciar() {
        mensagens.innerHTML = "";
        estado = { passo: 0, dados: {}, tipoConta: null, concluida: false, ocupado: false };
        liberarEntrada(false);
        perguntar();
    }

    // chamado pelo abertura.js quando o documento e os dados foram enviados (COS + MQ)
    site.aoConcluir = async (resultado) => {
        if (!estado) return;
        estado.concluida = true;
        mensagens.querySelectorAll(".chatdemo-opcoes button").forEach((b) => { b.disabled = true; });
        liberarEntrada(false);
        await falar(`Pronto, ${primeiroNome(estado.dados.nome)}! Recebemos seu documento. ` +
            `Sua ${resultado.tipoConta.descricao} será aberta em instantes.\nProtocolo: ${resultado.protocolo}`);
    };

    // ---------- eventos ----------
    function abrir({ novaConversa = false } = {}) {
        painel.hidden = false;
        lancador.hidden = true;
        if (!estado || (novaConversa && (estado.concluida || estado.passo === 0))) iniciar();
        else liberarEntrada(!estado.concluida && !estado.ocupado && estado.passo < PASSOS.length);
    }

    function fechar() {
        painel.hidden = true;
        lancador.hidden = false;
    }

    lancador.addEventListener("click", () => abrir());
    painel.querySelector('[data-acao="fechar"]').addEventListener("click", fechar);
    painel.querySelector('[data-acao="reiniciar"]').addEventListener("click", iniciar);
    form.addEventListener("submit", (e) => {
        e.preventDefault();
        const texto = campoTexto.value;
        campoTexto.value = "";
        responder(texto);
    });

    window.ChatDemo = { abrir, fechar, reiniciar: iniciar };
})();
