// ==========================================
// CONFIGURAÇÃO DO FIREBASE (HOLOC PONTO)
// ==========================================
const firebaseConfig = {
    apiKey: "AIzaSyBVXgtWCflU3lcnOF0hPa_xVgzHxLRJq3I",
    authDomain: "holocponto.firebaseapp.com",
    databaseURL: "https://holocponto-default-rtdb.firebaseio.com",
    projectId: "holocponto",
    storageBucket: "holocponto.firebasestorage.app",
    messagingSenderId: "956673310647",
    appId: "1:956673310647:web:10153381174019f0a27232"
};

if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}

const db = firebase.database();
const auth = firebase.auth();

// Coordenadas oficiais do HOLOC / Fábrica Santa Amélia (UFMA - São Luís/MA)
const HOLOC_COORDS = {
    lat: -2.53184,
    lng: -44.30372
};

// Regras oficiais do HOLOC (Turnos de 3h = 180 min)
const MINUTOS_DIA_VALIDO = 180;
const LIMITE_TURNO_SEG = 12 * 3600 + 30 * 60; // 12:30 divide turno da manhã e da tarde
const METAS_VINCULO = {
    bolsista: { horasSemanais: 12, diasSemanais: 4, label: "Bolsista" },
    voluntario: { horasSemanais: 6, diasSemanais: 2, label: "Voluntário" }
};

// ==========================================
// ESTADO GLOBAL EM TEMPO REAL
// ==========================================
let estado = {
    funcionarios: {},     // { id: { nome, equipe, vinculo, arquivado } }
    registros: {},        // { id: { nome, equipe, data, entrada, saida, autoSaida } }
    periodos: {},         // { id: { nome, dataInicio, ativo } }
    categoriasItens: [],  // [ { id, nome } ]
    categorias: ["Equipe de Extensão", "Equipe de Pesquisa"],
    config: {
        senhaPonto: "holocufma",
        senhaAdmin: "",
        dicaSenha: "A MESMA SENHA DOS COMPUTADORES",
        minutosEsquecimento: 30,
        raioMetros: 800
    }
};

let diasExpandidosHistorico = {};
let pessoaFocoRendimento = null;
let saidaPendenteConfirmacao = null;
let timerAvisoEsquecimento = null;

// ==========================================
// INICIALIZAÇÃO E LISTENERS FIREBASE
// ==========================================
document.addEventListener("DOMContentLoaded", () => {
    const hojeISO = obterDataHojeISO();
    const mesAtualISO = hojeISO.slice(0, 7);

    const inputMesRend = document.getElementById("mesRendimentoAdmin");
    if (inputMesRend) inputMesRend.value = mesAtualISO;

    const inputAdminData = document.getElementById("adminData");
    if (inputAdminData) inputAdminData.value = hojeISO;

    const inputNovoPeriodoData = document.getElementById("dataNovoPeriodoAdmin");
    if (inputNovoPeriodoData) inputNovoPeriodoData.value = hojeISO;

    configurarListenersUI();
    iniciarListenersFirebase();
});

function configurarListenersUI() {
    const inputSenha = document.getElementById("senhaPonto");
    const avisoCaps = document.getElementById("avisoCapsLock");

    if (inputSenha && avisoCaps) {
        const checarCaps = (e) => {
            if (typeof e.getModifierState === "function") {
                const ativo = e.getModifierState("CapsLock");
                avisoCaps.style.display = ativo ? "inline-flex" : "none";
            }
        };
        inputSenha.addEventListener("keydown", checarCaps);
        inputSenha.addEventListener("keyup", checarCaps);
        inputSenha.addEventListener("blur", () => {
            avisoCaps.style.display = "none";
        });
    }

    document.addEventListener("click", (e) => {
        const wrapper = document.getElementById("seletorNomeWrapper");
        const painel = document.getElementById("painelDropdownNome");
        if (wrapper && painel && painel.classList.contains("aberto") && !wrapper.contains(e.target)) {
            fecharDropdownNome();
        }
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            fecharDropdownNome();
            fecharModalAdmin();
            fecharModalConfirmacaoSaida();
        }
    });

    auth.onAuthStateChanged((user) => {
        const emailEl = document.getElementById("emailAdminLogado");
        if (emailEl && user) {
            emailEl.textContent = user.email || "Administrador";
        }
    });
}

function normalizarColecaoFuncionarios(rawVal) {
    if (!rawVal) return {};
    const resultado = {};

    Object.entries(rawVal).forEach(([chave, item]) => {
        if (!item) return;

        if (typeof item === "string") {
            const nomeStr = item.replace(/\s+/g, " ").trim();
            if (nomeStr) {
                resultado[chave] = {
                    nome: nomeStr,
                    equipe: "Equipe de Extensão",
                    vinculo: "voluntario",
                    arquivado: false
                };
            }
            return;
        }

        if (typeof item === "object") {
            const nomeBruto =
                item.nome ||
                item.name ||
                item.integrante ||
                (isNaN(Number(chave)) && !chave.startsWith("-") ? chave : "");
            const nome = String(nomeBruto || "").replace(/\s+/g, " ").trim();
            if (!nome) return;

            const equipe = String(item.equipe || item.categoria || item.setor || item.grupo || "Equipe de Extensão").trim();
            const rawVinc = normalizarTexto(item.vinculo || item.tipo || item.cargo || item.funcao || "");
            const vinculo = item.bolsista === true || rawVinc.includes("bolsista") ? "bolsista" : "voluntario";

            const arquivado = Boolean(
                item.arquivado === true ||
                item.ativo === false ||
                normalizarTexto(item.status) === "arquivado" ||
                normalizarTexto(item.status) === "inativo"
            );

            resultado[chave] = {
                ...item,
                nome,
                equipe,
                vinculo,
                arquivado
            };
        }
    });

    return resultado;
}

function normalizarColecaoCategorias(rawVal) {
    const itens = [];

    if (Array.isArray(rawVal)) {
        rawVal.forEach((v, idx) => {
            if (typeof v === "string" && v.trim()) {
                itens.push({ id: String(idx), nome: v.trim(), isArray: true });
            } else if (v && typeof v === "object" && v.nome) {
                itens.push({ id: String(idx), nome: String(v.nome).trim(), isArray: true });
            }
        });
    } else if (rawVal && typeof rawVal === "object") {
        Object.entries(rawVal).forEach(([id, v]) => {
            if (typeof v === "string" && v.trim()) {
                itens.push({ id, nome: v.trim(), isArray: false });
            } else if (v && typeof v === "object" && v.nome) {
                itens.push({ id, nome: String(v.nome).trim(), isArray: false });
            }
        });
    }

    if (itens.length === 0) {
        return [
            { id: "extensao", nome: "Equipe de Extensão", isArray: false },
            { id: "pesquisa", nome: "Equipe de Pesquisa", isArray: false }
        ];
    }

    return itens;
}

function iniciarListenersFirebase() {
    db.ref("configuracoes").on("value", (snap) => {
        const val = snap.val() || {};
        estado.config = {
            senhaPonto: val.senhaPonto || val.senha || "holocufma",
            senhaAdmin: val.senhaAdmin || "",
            dicaSenha: val.dicaSenha ?? val.dica ?? "A MESMA SENHA DOS COMPUTADORES",
            minutosEsquecimento: Number(val.minutosEsquecimento ?? val.tempoEsquecimento ?? 30) || 30,
            raioMetros: Number(val.raioMetros ?? val.raio ?? 800) || 800
        };
        atualizarCamposConfigAdmin();
    });

    db.ref("categorias").on("value", (snap) => {
        estado.categoriasItens = normalizarColecaoCategorias(snap.val());
        estado.categorias = estado.categoriasItens.map((c) => c.nome);
        renderizarCategoriasAdmin();
        atualizarSelectsEquipes();
        atualizarInterfaceCompleta();
    });

    db.ref("funcionarios").on("value", (snap) => {
        estado.funcionarios = normalizarColecaoFuncionarios(snap.val());
        atualizarInterfaceCompleta();
    });

    db.ref("periodos").on("value", (snap) => {
        estado.periodos = snap.val() || {};
        atualizarSeletoresPeriodos();
        renderizarPeriodosAdmin();
        atualizarInterfaceCompleta();
    });

    db.ref("registros").on("value", (snap) => {
        estado.registros = snap.val() || {};
        atualizarInterfaceCompleta();
    });
}

function atualizarInterfaceCompleta() {
    renderizarDropdownNomes();
    atualizarQuadrosLateraisEPresenca();
    atualizarFiltroDiasHistorico();
    atualizarTabelaPrincipal();
    renderizarPessoasAdmin();
    atualizarTabelaAdmin();
    atualizarRendimentoIndividual();
}

// ==========================================
// UTILITÁRIOS DE DATA, HORA E FORMATAÇÃO
// ==========================================
function obterDataHojeISO() {
    const agora = new Date();
    const ano = agora.getFullYear();
    const mes = String(agora.getMonth() + 1).padStart(2, "0");
    const dia = String(agora.getDate()).padStart(2, "0");
    return `${ano}-${mes}-${dia}`;
}

function obterHoraAgoraStr() {
    const agora = new Date();
    return [
        String(agora.getHours()).padStart(2, "0"),
        String(agora.getMinutes()).padStart(2, "0"),
        String(agora.getSeconds()).padStart(2, "0")
    ].join(":");
}

function normalizarDataISO(dataValor) {
    if (dataValor === null || dataValor === undefined || dataValor === "") return "";

    if (typeof dataValor === "number" && !isNaN(dataValor)) {
        const ms = dataValor < 1e12 ? dataValor * 1000 : dataValor;
        const dt = new Date(ms);
        if (!isNaN(dt.getTime())) {
            const y = dt.getFullYear();
            const m = String(dt.getMonth() + 1).padStart(2, "0");
            const d = String(dt.getDate()).padStart(2, "0");
            return `${y}-${m}-${d}`;
        }
    }

    const limpa = String(dataValor).trim();

    // Formato ISO em qualquer posição: YYYY-MM-DD ou YYYY/M/D
    const matchISO = limpa.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (matchISO) {
        const ano = matchISO[1];
        const mes = matchISO[2].padStart(2, "0");
        const dia = matchISO[3].padStart(2, "0");
        return `${ano}-${mes}-${dia}`;
    }

    // Formato Brasileiro em qualquer posição (ex: "Terça-feira, 10/11/2026" ou "10/11/2026")
    const matchBR = limpa.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (matchBR) {
        const dia = matchBR[1].padStart(2, "0");
        const mes = matchBR[2].padStart(2, "0");
        const ano = matchBR[3];
        return `${ano}-${mes}-${dia}`;
    }

    return limpa;
}

function formatarDataBR(dataStr) {
    const iso = normalizarDataISO(dataStr);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return dataStr || "--/--/----";
    const [ano, mes, dia] = iso.split("-");
    return `${dia}/${mes}/${ano}`;
}

function formatarDataComDiaSemanaBR(dataStr) {
    const iso = normalizarDataISO(dataStr);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return dataStr || "--/--/----";
    const [ano, mes, dia] = iso.split("-").map(Number);
    const dt = new Date(ano, mes - 1, dia);
    const diasSemana = [
        "Domingo",
        "Segunda-feira",
        "Terça-feira",
        "Quarta-feira",
        "Quinta-feira",
        "Sexta-feira",
        "Sábado"
    ];
    return `${diasSemana[dt.getDay()]}, ${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`;
}

function horaParaSegundos(horaStr) {
    if (!horaStr) return null;
    const limpa = String(horaStr).trim().replace(/h/gi, ":");
    const partes = limpa.split(":").map(Number);
    if (partes.length < 2 || partes.some(isNaN)) return null;
    const h = partes[0] || 0;
    const m = partes[1] || 0;
    const s = partes[2] || 0;
    return h * 3600 + m * 60 + s;
}

function segundosParaHora(totalSeg) {
    const seg = Math.max(0, Math.floor(totalSeg));
    const h = Math.floor(seg / 3600);
    const m = Math.floor((seg % 3600) / 60);
    const s = seg % 60;
    return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

function obterIntervaloSegundosRegistro(reg) {
    const ini = horaParaSegundos(reg.entrada);
    if (ini === null) return null;

    if (reg.saida) {
        const fim = horaParaSegundos(reg.saida);
        if (fim === null || fim <= ini) return null;
        return { ini, fim };
    }

    if (normalizarDataISO(reg.data) === obterDataHojeISO()) {
        const agoraSeg = horaParaSegundos(obterHoraAgoraStr());
        if (agoraSeg === null || agoraSeg <= ini) return null;
        return { ini, fim: agoraSeg };
    }

    return null;
}

function calcularSegundosRegistro(reg) {
    const intervalo = obterIntervaloSegundosRegistro(reg);
    if (!intervalo) return 0;
    return Math.max(0, intervalo.fim - intervalo.ini);
}

function formatarDuracaoCompacta(totalSegundos) {
    const totalMin = Math.floor(Math.max(0, totalSegundos) / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${h}h ${String(m).padStart(2, "0")}m`;
}

function normalizarTexto(str) {
    return String(str || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

function normalizarChaveNome(nome) {
    return normalizarTexto(nome).replace(/\s+/g, " ");
}

function escaparHTML(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function classificarEquipe(equipe) {
    const norm = normalizarTexto(equipe);
    if (norm.includes("extens")) return "extensao";
    if (norm.includes("pesquis")) return "pesquisa";
    return "outros";
}

function obterEquipeDaPessoaPorNome(nome) {
    const chave = normalizarChaveNome(nome);
    const pessoa = Object.values(estado.funcionarios || {}).find(
        (p) => normalizarChaveNome(p.nome) === chave
    );
    return pessoa?.equipe || "Equipe de Extensão";
}

// ==========================================
// NAVEGAÇÃO MÓDULO EVENTOS
// ==========================================
function abrirProjetoEventos(event) {
    if (event) event.preventDefault();
    window.open("https://eventos-holoc.vercel.app/", "_blank", "noopener,noreferrer");
}

// ==========================================
// PERÍODOS ACADÊMICOS (FILTRO PÚBLICO E ADMIN)
// ==========================================
function obterListaPeriodosOrdenada() {
    return Object.entries(estado.periodos || {})
        .map(([id, p]) => ({ id, ...p, dataInicio: normalizarDataISO(p.dataInicio) }))
        .sort((a, b) => (b.dataInicio || "").localeCompare(a.dataInicio || ""));
}

function atualizarSeletoresPeriodos() {
    const periodos = obterListaPeriodosOrdenada();
    const selPublico = document.getElementById("seletorPeriodoPublico");
    const selExcel = document.getElementById("selectPeriodoExcel");

    const valorAtualPub = selPublico ? selPublico.value : "todos";
    const valorAtualExcel = selExcel ? selExcel.value : "todos";

    const optionsHTML = ['<option value="todos">Todos os Registros</option>']
        .concat(
            periodos.map(
                (p) =>
                    `<option value="${escaparHTML(p.id)}">${escaparHTML(p.nome)} (a partir de ${formatarDataBR(p.dataInicio)})</option>`
            )
        )
        .join("");

    if (selPublico) {
        selPublico.innerHTML = optionsHTML;
        if ([...selPublico.options].some((o) => o.value === valorAtualPub)) {
            selPublico.value = valorAtualPub;
        }
    }

    if (selExcel) {
        selExcel.innerHTML = optionsHTML;
        if ([...selExcel.options].some((o) => o.value === valorAtualExcel)) {
            selExcel.value = valorAtualExcel;
        }
    }

    atualizarLabelPeriodoAtivo();
}

function aoMudarPeriodoPublico() {
    atualizarLabelPeriodoAtivo();
    atualizarQuadrosLateraisEPresenca();
    atualizarTabelaPrincipal();
}

function obterFiltroPeriodoSelecionado() {
    const sel = document.getElementById("seletorPeriodoPublico");
    const id = sel ? sel.value : "todos";
    if (!id || id === "todos") return null;

    const periodos = obterListaPeriodosOrdenada();
    const idx = periodos.findIndex((p) => p.id === id);
    if (idx === -1) return null;

    const atual = periodos[idx];
    const posterior = idx > 0 ? periodos[idx - 1] : null;
    return {
        id: atual.id,
        nome: atual.nome,
        dataInicio: atual.dataInicio,
        dataFimExclusiva: posterior ? posterior.dataInicio : null
    };
}

function registroPertenceAoPeriodo(reg, filtroPeriodo) {
    if (!filtroPeriodo) return true;
    const d = normalizarDataISO(reg.data);
    if (filtroPeriodo.dataInicio && d < filtroPeriodo.dataInicio) return false;
    if (filtroPeriodo.dataFimExclusiva && d >= filtroPeriodo.dataFimExclusiva) return false;
    return true;
}

function atualizarLabelPeriodoAtivo() {
    const filtro = obterFiltroPeriodoSelecionado();
    const labelPub = document.getElementById("labelPeriodoAtivoPublico");
    const rangeExt = document.getElementById("dataRangeExtensao");
    const rangePesq = document.getElementById("dataRangePesquisa");

    if (!filtro) {
        if (labelPub) labelPub.textContent = "Período: Geral (Todos os registros)";
        if (rangeExt) rangeExt.textContent = "Acumulado geral";
        if (rangePesq) rangePesq.textContent = "Acumulado geral";
    } else {
        const desc = `${filtro.nome} • Desde ${formatarDataBR(filtro.dataInicio)}`;
        if (labelPub) labelPub.textContent = `Período: ${desc}`;
        if (rangeExt) rangeExt.textContent = desc;
        if (rangePesq) rangePesq.textContent = desc;
    }
}

// ==========================================
// DROPDOWN CUSTOMIZADO DE NOMES
// ==========================================
function toggleDropdownNome() {
    const painel = document.getElementById("painelDropdownNome");
    if (!painel) return;
    if (painel.classList.contains("aberto")) {
        fecharDropdownNome();
    } else {
        abrirDropdownNome();
    }
}

function abrirDropdownNome() {
    const painel = document.getElementById("painelDropdownNome");
    const trigger = document.getElementById("triggerNomeFuncionario");
    const grid = document.getElementById("layoutPontoGrid");
    const busca = document.getElementById("filtroDropdownNome");

    if (painel) painel.classList.add("aberto");
    if (trigger) {
        trigger.classList.add("aberto");
        trigger.setAttribute("aria-expanded", "true");
    }
    if (grid) grid.classList.add("bandeja-aberta");

    if (busca) {
        busca.value = "";
        filtrarOpcoesDropdownNome();
        setTimeout(() => busca.focus(), 40);
    }
}

function fecharDropdownNome() {
    const painel = document.getElementById("painelDropdownNome");
    const trigger = document.getElementById("triggerNomeFuncionario");
    const grid = document.getElementById("layoutPontoGrid");

    if (painel) painel.classList.remove("aberto");
    if (trigger) {
        trigger.classList.remove("aberto");
        trigger.setAttribute("aria-expanded", "false");
    }
    if (grid) grid.classList.remove("bandeja-aberta");
}

function obterPessoasAtivasOrdenadas() {
    return Object.entries(estado.funcionarios || {})
        .map(([id, p]) => ({ id, ...p }))
        .filter((p) => !p.arquivado && p.nome)
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

function obterChavesPresentesHoje() {
    const hoje = obterDataHojeISO();
    const presentes = new Set();
    Object.values(estado.registros || {}).forEach((r) => {
        if (normalizarDataISO(r.data) === hoje && r.entrada && !r.saida && r.nome) {
            presentes.add(normalizarChaveNome(r.nome));
        }
    });
    return presentes;
}

function renderizarDropdownNomes() {
    const listaExt = document.getElementById("listaDropdownExtensao");
    const listaPesq = document.getElementById("listaDropdownPesquisa");
    const boxOutros = document.getElementById("boxDropdownOutros");
    const listaOutros = document.getElementById("listaDropdownOutros");

    if (!listaExt || !listaPesq) return;

    const termo = normalizarTexto(document.getElementById("filtroDropdownNome")?.value || "");
    const selecionadoAtual = normalizarChaveNome(document.getElementById("nomeFuncionario")?.value || "");
    const presentesHoje = obterChavesPresentesHoje();

    const pessoas = obterPessoasAtivasOrdenadas().filter(
        (p) => !termo || normalizarTexto(p.nome).includes(termo)
    );

    const ext = [];
    const pesq = [];
    const outros = [];

    pessoas.forEach((p) => {
        const tipo = classificarEquipe(p.equipe);
        if (tipo === "extensao") ext.push(p);
        else if (tipo === "pesquisa") pesq.push(p);
        else outros.push(p);
    });

    const montarBotoes = (arr) => {
        if (arr.length === 0) {
            return '<div class="vazio-coluna-dropdown">Nenhum integrante encontrado</div>';
        }
        return arr
            .map((p) => {
                const chave = normalizarChaveNome(p.nome);
                const isSel = chave === selecionadoAtual;
                const online = presentesHoje.has(chave);
                const bolsista = p.vinculo === "bolsista";
                return `
                    <button
                        type="button"
                        class="opcao-nome-btn ${isSel ? "selecionado" : ""}"
                        onclick="selecionarPessoaDropdown('${escaparHTML(p.nome).replace(/'/g, "\\'")}', '${escaparHTML(p.equipe || "")}')"
                    >
                        <span class="nome-wrap">
                            ${online ? '<span class="dot-online" title="Presente no HOLOC agora"></span>' : ""}
                            <span class="nome">${escaparHTML(p.nome)}</span>
                        </span>
                        ${bolsista ? '<span class="selo-bolsista-circle" title="Bolsista">★</span>' : ""}
                    </button>
                `;
            })
            .join("");
    };

    listaExt.innerHTML = montarBotoes(ext);
    listaPesq.innerHTML = montarBotoes(pesq);

    if (boxOutros && listaOutros) {
        if (outros.length > 0) {
            boxOutros.style.display = "block";
            listaOutros.innerHTML = montarBotoes(outros);
        } else {
            boxOutros.style.display = "none";
            listaOutros.innerHTML = "";
        }
    }
}

function filtrarOpcoesDropdownNome() {
    renderizarDropdownNomes();
}

function selecionarPessoaDropdown(nome, equipe) {
    const inputHidden = document.getElementById("nomeFuncionario");
    const textoEl = document.getElementById("textoNomeSelecionado");
    const tagEl = document.getElementById("tagEquipeSelecionada");

    if (inputHidden) inputHidden.value = nome;
    if (textoEl) {
        textoEl.textContent = nome;
        textoEl.classList.remove("placeholder");
    }

    if (tagEl) {
        const tipo = classificarEquipe(equipe);
        tagEl.textContent = equipe || "Integrante";
        tagEl.className = `seletor-nome-tag-equipe tag-${tipo}`;
        tagEl.style.display = "inline-block";
    }

    fecharDropdownNome();
    renderizarDropdownNomes();
    verificarEntradaEmAbertoAnterior(nome);
}

function verificarEntradaEmAbertoAnterior(nome) {
    const aviso = document.getElementById("avisoSaidaPendente");
    const texto = document.getElementById("textoSaidaPendente");
    if (!aviso || !texto) return;

    const hoje = obterDataHojeISO();
    const chaveAlvo = normalizarChaveNome(nome);
    const pendencia = Object.values(estado.registros || {}).find(
        (r) =>
            normalizarChaveNome(r.nome) === chaveAlvo &&
            r.entrada &&
            !r.saida &&
            normalizarDataISO(r.data) < hoje
    );

    if (pendencia) {
        texto.innerHTML = `Atenção: você possui uma entrada em aberto no dia <strong>${formatarDataBR(pendencia.data)}</strong> às <strong>${escaparHTML(pendencia.entrada)}</strong> sem saída registrada.`;
        aviso.style.display = "block";
    } else {
        aviso.style.display = "none";
    }
}

// ==========================================
// QUADROS LATERAIS E PRESENÇA EM TEMPO REAL
// ==========================================
function atualizarQuadrosLateraisEPresenca() {
    const presentesHoje = obterChavesPresentesHoje();
    const dotHeader = document.getElementById("dotPresencaHeader");
    const textoPresentes = document.getElementById("textoPresentesAgora");

    const qtdPresentes = presentesHoje.size;
    if (dotHeader) {
        dotHeader.classList.toggle("ativo", qtdPresentes > 0);
    }
    if (textoPresentes) {
        textoPresentes.textContent =
            qtdPresentes === 1 ? "1 no HOLOC agora" : `${qtdPresentes} no HOLOC agora`;
    }

    const filtroPeriodo = obterFiltroPeriodoSelecionado();
    const segundosPorChaveNome = {};

    Object.values(estado.registros || {}).forEach((r) => {
        if (!r.nome || !registroPertenceAoPeriodo(r, filtroPeriodo)) return;
        const chave = normalizarChaveNome(r.nome);
        segundosPorChaveNome[chave] = (segundosPorChaveNome[chave] || 0) + calcularSegundosRegistro(r);
    });

    const pessoas = obterPessoasAtivasOrdenadas();
    const grupos = {
        extensao: [],
        pesquisa: [],
        extras: {}
    };

    pessoas.forEach((p) => {
        const tipo = classificarEquipe(p.equipe);
        const chave = normalizarChaveNome(p.nome);
        const item = {
            ...p,
            segundos: segundosPorChaveNome[chave] || 0,
            online: presentesHoje.has(chave)
        };
        if (tipo === "extensao") {
            grupos.extensao.push(item);
        } else if (tipo === "pesquisa") {
            grupos.pesquisa.push(item);
        } else {
            const eq = p.equipe || "Outras Equipes";
            if (!grupos.extras[eq]) grupos.extras[eq] = [];
            grupos.extras[eq].push(item);
        }
    });

    const ordenarPorHoras = (a, b) => b.segundos - a.segundos || a.nome.localeCompare(b.nome, "pt-BR");
    grupos.extensao.sort(ordenarPorHoras);
    grupos.pesquisa.sort(ordenarPorHoras);

    const renderizarLista = (itens) => {
        if (itens.length === 0) {
            return '<li class="vazio">Nenhum integrante cadastrado</li>';
        }
        return itens
            .map(
                (item) => `
                <li class="${item.online ? "ativo-agora" : ""}">
                    <span class="nome-wrap">
                        ${item.online ? '<span class="dot-online" title="No HOLOC agora"></span>' : ""}
                        ${item.vinculo === "bolsista" ? '<span class="selo-bolsista-circle" title="Bolsista">★</span>' : ""}
                        <span class="nome" title="${escaparHTML(item.nome)}">${escaparHTML(item.nome)}</span>
                    </span>
                    <span class="badge-horas-lateral">${formatarDuracaoCompacta(item.segundos)}</span>
                </li>
            `
            )
            .join("");
    };

    const ulExt = document.getElementById("listaHorasExtensao");
    const ulPesq = document.getElementById("listaHorasPesquisa");
    const extrasContainer = document.getElementById("quadrosExtrasContainer");

    if (ulExt) ulExt.innerHTML = renderizarLista(grupos.extensao);
    if (ulPesq) ulPesq.innerHTML = renderizarLista(grupos.pesquisa);

    if (extrasContainer) {
        const nomesExtras = Object.keys(grupos.extras);
        if (nomesExtras.length === 0) {
            extrasContainer.innerHTML = "";
        } else {
            extrasContainer.innerHTML = nomesExtras
                .map((eq) => {
                    const listaOrdenada = grupos.extras[eq].sort(ordenarPorHoras);
                    return `
                        <aside class="quadro-lateral outros">
                            <div class="quadro-topo-fixo">
                                <span class="pill-equipe outros">${escaparHTML(eq.toUpperCase())}</span>
                            </div>
                            <div class="quadro-colapsavel">
                                <div class="data-range">${filtroPeriodo ? escaparHTML(filtroPeriodo.nome) : "Acumulado geral"}</div>
                                <ul class="lista-horas outros">
                                    ${renderizarLista(listaOrdenada)}
                                </ul>
                            </div>
                        </aside>
                    `;
                })
                .join("");
        }
    }
}

// ==========================================
// REGISTRO DE PONTO E GEOLOCALIZAÇÃO (GPS)
// ==========================================
function exibirFeedbackPonto(texto, tipo = "sucesso") {
    const box = document.getElementById("mensagemFeedback");
    if (!box) return;
    box.textContent = texto;
    box.className = `mensagem-feedback ${tipo}`;
    box.style.display = "block";
}

function calcularDistanciaMetros(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function verificarGeolocalizacaoHOLOC() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("Seu navegador não suporta geolocalização (GPS)."));
            return;
        }

        exibirFeedbackPonto("Verificando localização GPS no HOLOC...", "radar-gps");

        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const dist = Math.round(
                    calcularDistanciaMetros(
                        pos.coords.latitude,
                        pos.coords.longitude,
                        HOLOC_COORDS.lat,
                        HOLOC_COORDS.lng
                    )
                );
                const raioMax = Number(estado.config.raioMetros) || 800;
                if (dist <= raioMax) {
                    resolve(dist);
                } else {
                    reject(
                        new Error(
                            `Fora da área permitida do HOLOC (${dist}m de distância; máximo permitido: ${raioMax}m).`
                        )
                    );
                }
            },
            (err) => {
                if (err.code === 1) {
                    reject(new Error("Permissão de localização negada. Ative o GPS para bater o ponto."));
                } else {
                    reject(new Error("Não foi possível obter sua localização GPS no momento."));
                }
            },
            { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        );
    });
}

async function registrarPonto(tipo) {
    const nome = (document.getElementById("nomeFuncionario")?.value || "").replace(/\s+/g, " ").trim();
    const senhaDigitada = (document.getElementById("senhaPonto")?.value || "").trim();

    if (!nome) {
        exibirFeedbackPonto("Por favor, selecione o seu nome na lista antes de registrar.", "erro");
        return;
    }

    if (!senhaDigitada) {
        exibirFeedbackPonto("Digite a senha de segurança para confirmar o registro.", "erro");
        return;
    }

    if (senhaDigitada !== String(estado.config.senhaPonto || "").trim()) {
        exibirFeedbackPonto("Senha incorreta! Verifique o Caps Lock e tente novamente.", "erro");
        return;
    }

    const hoje = obterDataHojeISO();
    const chaveAlvo = normalizarChaveNome(nome);
    const registrosHojePessoa = Object.entries(estado.registros || {})
        .map(([id, r]) => ({ id, ...r }))
        .filter((r) => normalizarChaveNome(r.nome) === chaveAlvo && normalizarDataISO(r.data) === hoje);

    const registroAbertoHoje = registrosHojePessoa.find((r) => r.entrada && !r.saida);

    if (tipo === "Entrada") {
        if (registroAbertoHoje) {
            exibirFeedbackPonto(
                `Você já possui uma entrada em aberto hoje às ${registroAbertoHoje.entrada}. Registre a saída primeiro.`,
                "erro"
            );
            return;
        }

        try {
            await verificarGeolocalizacaoHOLOC();
            const horaAgora = obterHoraAgoraStr();
            await db.ref("registros").push({
                nome,
                equipe: obterEquipeDaPessoaPorNome(nome),
                data: formatarDataComDiaSemanaBR(hoje),
                entrada: horaAgora,
                saida: ""
            });

            document.getElementById("senhaPonto").value = "";
            exibirFeedbackPonto(`Entrada de ${nome} registrada com sucesso às ${horaAgora}!`, "sucesso");
        } catch (err) {
            exibirFeedbackPonto(err.message || "Erro ao registrar entrada.", "erro");
        }
        return;
    }

    if (tipo === "Saída") {
        if (!registroAbertoHoje) {
            const minCred = Number(estado.config.minutosEsquecimento) || 30;
            saidaPendenteConfirmacao = { nome, data: hoje, minutosCredito: minCred };

            const textoModal = document.getElementById("textoModalConfirmacaoSaida");
            if (textoModal) {
                textoModal.innerHTML = `Não encontramos uma entrada registrada hoje para <strong>${escaparHTML(nome)}</strong>.<br><br>Deseja registrar a saída mesmo assim? Pelas regras do HOLOC, será creditado <strong>${minCred} minutos</strong> de presença.`;
            }
            const modal = document.getElementById("modalConfirmacaoSaida");
            if (modal) modal.classList.add("aberto");
            return;
        }

        try {
            await verificarGeolocalizacaoHOLOC();
            const horaAgora = obterHoraAgoraStr();
            await db.ref(`registros/${registroAbertoHoje.id}`).update({
                saida: horaAgora
            });

            document.getElementById("senhaPonto").value = "";
            exibirFeedbackPonto(`Saída de ${nome} registrada com sucesso às ${horaAgora}!`, "sucesso");
        } catch (err) {
            exibirFeedbackPonto(err.message || "Erro ao registrar saída.", "erro");
        }
    }
}

function fecharModalConfirmacaoSaida() {
    const modal = document.getElementById("modalConfirmacaoSaida");
    if (modal) modal.classList.remove("aberto");
    saidaPendenteConfirmacao = null;
}

async function confirmarSaidaSemEntrada() {
    if (!saidaPendenteConfirmacao) return;
    const { nome, data, minutosCredito } = saidaPendenteConfirmacao;
    fecharModalConfirmacaoSaida();

    try {
        await verificarGeolocalizacaoHOLOC();
        const horaSaida = obterHoraAgoraStr();
        const segSaida = horaParaSegundos(horaSaida);
        const segEntradaRetro = Math.max(0, segSaida - minutosCredito * 60);
        const horaEntradaRetro = segundosParaHora(segEntradaRetro);

        await db.ref("registros").push({
            nome,
            equipe: obterEquipeDaPessoaPorNome(nome),
            data: formatarDataComDiaSemanaBR(data),
            entrada: horaEntradaRetro,
            saida: horaSaida,
            autoSaida: true
        });

        document.getElementById("senhaPonto").value = "";
        exibirFeedbackPonto(`Saída sem entrada registrada às ${horaSaida}.`, "sucesso");
        mostrarAvisoEsquecimentoGrande(nome, minutosCredito);
    } catch (err) {
        exibirFeedbackPonto(err.message || "Erro ao confirmar saída.", "erro");
    }
}

function mostrarAvisoEsquecimentoGrande(nome, minutosCredito) {
    const box = document.getElementById("avisoEsquecimentoGrande");
    const texto = document.getElementById("textoAvisoEsquecimento");
    const barra = document.getElementById("barraProgressoAviso");
    if (!box || !texto || !barra) return;

    texto.innerHTML = `<strong>Aviso de Esquecimento:</strong> ${escaparHTML(nome)} registrou saída sem entrada prévia. Foram creditados <strong>${minutosCredito} minutos</strong>. Lembre-se de sempre bater a entrada ao chegar!`;
    box.style.display = "block";

    barra.style.animation = "none";
    void barra.offsetWidth;
    barra.style.animation = "diminuirBarra5s 5s linear forwards";

    if (timerAvisoEsquecimento) clearTimeout(timerAvisoEsquecimento);
    timerAvisoEsquecimento = setTimeout(() => {
        box.style.display = "none";
    }, 5100);
}

// ==========================================
// HISTÓRICO PÚBLICO EXPANSÍVEL
// ==========================================
function toggleHistoricoPublico() {
    const btn = document.getElementById("btnToggleHistorico");
    const container = document.getElementById("containerHistoricoPublico");
    if (!btn || !container) return;

    const aberto = container.classList.toggle("aberto");
    btn.classList.toggle("aberto", aberto);
    btn.setAttribute("aria-expanded", String(aberto));
}

function atualizarFiltroDiasHistorico() {
    const sel = document.getElementById("filtroDataHistorico");
    if (!sel) return;

    const valorAtual = sel.value || "todos";
    const diasSet = new Set();
    Object.values(estado.registros || {}).forEach((r) => {
        const d = normalizarDataISO(r.data);
        if (d) diasSet.add(d);
    });

    const diasOrdenados = Array.from(diasSet).sort((a, b) => b.localeCompare(a));
    sel.innerHTML =
        '<option value="todos">Todos os Dias</option>' +
        diasOrdenados
            .map((d) => `<option value="${d}">${formatarDataBR(d)}</option>`)
            .join("");

    if ([...sel.options].some((o) => o.value === valorAtual)) {
        sel.value = valorAtual;
    }
}

function aoMudarDiaEspecificoHistorico() {
    const ini = document.getElementById("filtroDataInicio");
    const fim = document.getElementById("filtroDataFim");
    if (ini) ini.value = "";
    if (fim) fim.value = "";
    atualizarTabelaPrincipal();
}

function aoMudarIntervaloHistorico() {
    const selDia = document.getElementById("filtroDataHistorico");
    if (selDia) selDia.value = "todos";
    atualizarTabelaPrincipal();
}

function limparFiltrosHistorico() {
    const busca = document.getElementById("buscaNome");
    const selDia = document.getElementById("filtroDataHistorico");
    const ini = document.getElementById("filtroDataInicio");
    const fim = document.getElementById("filtroDataFim");

    if (busca) busca.value = "";
    if (selDia) selDia.value = "todos";
    if (ini) ini.value = "";
    if (fim) fim.value = "";
    atualizarTabelaPrincipal();
}

function alternarDiaHistorico(dataISO) {
    diasExpandidosHistorico[dataISO] = diasExpandidosHistorico[dataISO] === false;
    atualizarTabelaPrincipal();
}

function atualizarTabelaPrincipal() {
    const tbody = document.getElementById("tabelaPrincipal");
    const badgeQtd = document.getElementById("badgeQtdHistoricoPublico");
    const resumoEl = document.getElementById("resumoFiltroHistorico");
    if (!tbody) return;

    const filtroPeriodo = obterFiltroPeriodoSelecionado();
    const termoNome = normalizarTexto(document.getElementById("buscaNome")?.value || "");
    const diaEspecifico = document.getElementById("filtroDataHistorico")?.value || "todos";
    const dataIni = normalizarDataISO(document.getElementById("filtroDataInicio")?.value || "");
    const dataFim = normalizarDataISO(document.getElementById("filtroDataFim")?.value || "");

    const temFiltroAtivo = Boolean(termoNome || diaEspecifico !== "todos" || dataIni || dataFim);

    const filtrados = Object.values(estado.registros || {})
        .filter((r) => {
            if (!registroPertenceAoPeriodo(r, filtroPeriodo)) return false;
            const d = normalizarDataISO(r.data);
            if (termoNome && !normalizarTexto(r.nome).includes(termoNome)) return false;
            if (diaEspecifico !== "todos" && d !== diaEspecifico) return false;
            if (dataIni && d < dataIni) return false;
            if (dataFim && d > dataFim) return false;
            return true;
        })
        .sort((a, b) => {
            const cmpData = normalizarDataISO(b.data).localeCompare(normalizarDataISO(a.data));
            if (cmpData !== 0) return cmpData;
            const segA = horaParaSegundos(a.entrada) ?? -1;
            const segB = horaParaSegundos(b.entrada) ?? -1;
            return segB - segA;
        });

    if (badgeQtd) badgeQtd.textContent = String(filtrados.length);

    if (resumoEl) {
        if (temFiltroAtivo && filtrados.length > 0) {
            const totalSeg = filtrados.reduce((acc, r) => acc + calcularSegundosRegistro(r), 0);
            resumoEl.innerHTML = `
                <span><strong>${filtrados.length}</strong> registro(s) encontrado(s)</span>
                <span>Tempo acumulado no filtro: <strong>${formatarDuracaoCompacta(totalSeg)}</strong></span>
            `;
            resumoEl.style.display = "flex";
        } else {
            resumoEl.style.display = "none";
        }
    }

    if (filtrados.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="vazio">Nenhum registro encontrado para os filtros atuais.</td></tr>';
        return;
    }

    const porDia = {};
    filtrados.forEach((r) => {
        const d = normalizarDataISO(r.data);
        if (!porDia[d]) porDia[d] = [];
        porDia[d].push(r);
    });

    const dias = Object.keys(porDia).sort((a, b) => b.localeCompare(a));
    const mapaEquipes = {};
    Object.values(estado.funcionarios || {}).forEach((p) => {
        if (p.nome) mapaEquipes[normalizarChaveNome(p.nome)] = classificarEquipe(p.equipe);
    });

    let html = "";
    dias.forEach((dia, idx) => {
        if (diasExpandidosHistorico[dia] === undefined) {
            diasExpandidosHistorico[dia] = idx === 0 || temFiltroAtivo;
        }
        const aberto = diasExpandidosHistorico[dia];
        const listaDia = porDia[dia];

        html += `
            <tr class="tr-dia-header" onclick="alternarDiaHistorico('${dia}')">
                <td colspan="3">
                    <span class="toggle-icon ${aberto ? "" : "fechado"}">▼</span>
                    ${formatarDataComDiaSemanaBR(dia)} (${listaDia.length} ${listaDia.length === 1 ? "registro" : "registros"})
                </td>
            </tr>
        `;

        if (aberto) {
            listaDia.forEach((r) => {
                const eqClass = mapaEquipes[normalizarChaveNome(r.nome)] || classificarEquipe(r.equipe);
                const corCls = `cor-${eqClass}`;
                html += `
                    <tr>
                        <td style="text-align: left; padding-left: 16px;" class="${corCls}">
                            <strong>${escaparHTML((r.nome || "").trim())}</strong>
                            ${r.autoSaida ? '<span class="badge-auto">Saída s/ entrada</span>' : ""}
                        </td>
                        <td class="hora">${escaparHTML(r.entrada || "--:--")}</td>
                        <td class="hora">${r.saida ? escaparHTML(r.saida) : '<span class="cor-pesquisa">Em aberto</span>'}</td>
                    </tr>
                `;
            });
        }
    });

    tbody.innerHTML = html;
}

// ==========================================
// CONTROLE DO MODAL E PAINEL ADMINISTRATIVO
// ==========================================
function abrirModalAdmin() {
    if (auth.currentUser) {
        mostrarPainelAdmin();
        return;
    }
    const modal = document.getElementById("modalSenha");
    const erro = document.getElementById("erroLoginAdmin");
    const inputEmail = document.getElementById("inputEmailModal");
    const inputSenha = document.getElementById("inputSenhaModal");

    if (erro) erro.style.display = "none";
    if (inputSenha) inputSenha.value = "";
    if (modal) modal.classList.add("aberto");
    if (inputEmail) setTimeout(() => inputEmail.focus(), 50);
}

function fecharModalAdmin() {
    const modal = document.getElementById("modalSenha");
    if (modal) modal.classList.remove("aberto");
}

async function verificarSenhaAdmin() {
    const email = (document.getElementById("inputEmailModal")?.value || "").trim();
    const senha = (document.getElementById("inputSenhaModal")?.value || "").trim();
    const erro = document.getElementById("erroLoginAdmin");
    const btn = document.getElementById("btnEntrarAdmin");

    if (!email || !senha) {
        if (erro) {
            erro.textContent = "Informe o e-mail e a senha administrativa.";
            erro.style.display = "block";
        }
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.textContent = "Entrando...";
    }

    try {
        await auth.signInWithEmailAndPassword(email, senha);
        fecharModalAdmin();
        mostrarPainelAdmin();
    } catch (err) {
        if (erro) {
            erro.textContent = "Credenciais inválidas ou sem permissão de acesso.";
            erro.style.display = "block";
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = "Entrar";
        }
    }
}

function mostrarPainelAdmin() {
    const pub = document.getElementById("areaPublica");
    const admin = document.getElementById("painelAdmin");
    const flutuante = document.getElementById("btnFlutuanteIaHoloc");

    if (pub) pub.style.display = "none";
    if (admin) admin.style.display = "block";
    if (flutuante) flutuante.style.display = "none";

    atualizarRendimentoIndividual();
    atualizarMonitorArmazenamentoFirebase();
}

function fecharAdmin() {
    const pub = document.getElementById("areaPublica");
    const admin = document.getElementById("painelAdmin");
    const flutuante = document.getElementById("btnFlutuanteIaHoloc");

    if (admin) admin.style.display = "none";
    if (pub) pub.style.display = "block";
    if (flutuante) flutuante.style.display = "inline-flex";
}

async function sairContaAdmin() {
    try {
        await auth.signOut();
    } finally {
        fecharAdmin();
    }
}

function toggleSecaoAdmin(idSecao) {
    const sec = document.getElementById(idSecao);
    if (sec) sec.classList.toggle("fechada");
}

function alternarTodasSecoesAdmin(recolher) {
    document.querySelectorAll(".admin-secao").forEach((sec) => {
        sec.classList.toggle("fechada", Boolean(recolher));
    });
}

// ==========================================
// 1. RENDIMENTO INDIVIDUAL E METAS (VISÃO GERAL + FOCO)
// ==========================================
function gerarSemanasDoMes(ano, mes1a12) {
    const ultimoDia = new Date(ano, mes1a12, 0).getDate();
    const semanas = [];
    let diaInicio = 1;
    let idx = 1;

    while (diaInicio <= ultimoDia) {
        const dtInicio = new Date(ano, mes1a12 - 1, diaInicio);
        const diaSemana = dtInicio.getDay(); // 0=Dom, 1=Seg ... 6=Sáb
        const diasAteDomingo = diaSemana === 0 ? 0 : 7 - diaSemana;
        const diaFim = Math.min(ultimoDia, diaInicio + diasAteDomingo);

        const isoInicio = `${ano}-${String(mes1a12).padStart(2, "0")}-${String(diaInicio).padStart(2, "0")}`;
        const isoFim = `${ano}-${String(mes1a12).padStart(2, "0")}-${String(diaFim).padStart(2, "0")}`;

        semanas.push({
            numero: idx,
            label: `Sem ${idx}`,
            periodoLabel: `${String(diaInicio).padStart(2, "0")}/${String(mes1a12).padStart(2, "0")} a ${String(diaFim).padStart(2, "0")}/${String(mes1a12).padStart(2, "0")}`,
            isoInicio,
            isoFim
        });

        diaInicio = diaFim + 1;
        idx++;
    }

    return semanas;
}

function calcularMetricasPessoaNoMes(pessoa, mesYYYYMM) {
    const [anoStr, mesStr] = mesYYYYMM.split("-");
    const ano = Number(anoStr);
    const mes = Number(mesStr);

    const regra = METAS_VINCULO[pessoa.vinculo] || METAS_VINCULO.voluntario;
    const semanas = gerarSemanasDoMes(ano, mes);
    const chavePessoa = normalizarChaveNome(pessoa.nome);

    const regsMes = Object.values(estado.registros || {}).filter(
        (r) =>
            normalizarChaveNome(r.nome) === chavePessoa &&
            normalizarDataISO(r.data).startsWith(mesYYYYMM)
    );

    const segundosPorDia = {};
    const diasComManha = new Set();
    const diasComTarde = new Set();
    let segundosManha = 0;
    let segundosTarde = 0;

    regsMes.forEach((r) => {
        const d = normalizarDataISO(r.data);
        const intervalo = obterIntervaloSegundosRegistro(r);
        if (!intervalo) return;

        const segTotal = Math.max(0, intervalo.fim - intervalo.ini);
        segundosPorDia[d] = (segundosPorDia[d] || 0) + segTotal;

        const segM = Math.max(0, Math.min(intervalo.fim, LIMITE_TURNO_SEG) - intervalo.ini);
        const segT = Math.max(0, intervalo.fim - Math.max(intervalo.ini, LIMITE_TURNO_SEG));

        segundosManha += segM;
        segundosTarde += segT;

        if (segM >= 15 * 60) diasComManha.add(d);
        if (segT >= 15 * 60) diasComTarde.add(d);
    });

    const totalSegundosMes = Object.values(segundosPorDia).reduce((a, b) => a + b, 0);
    const diasPresenca = Object.keys(segundosPorDia).length;
    const diasValidos = Object.values(segundosPorDia).filter(
        (seg) => Math.floor(seg / 60) >= MINUTOS_DIA_VALIDO
    ).length;

    const limiarTurno = totalSegundosMes >= 3600 ? 1800 : 1;
    const atuaManha = segundosManha >= limiarTurno;
    const atuaTarde = segundosTarde >= limiarTurno;

    let perfilTurno = {
        tipo: "nenhum",
        label: "Sem turno",
        cor: "#94a3b8",
        bg: "rgba(148,163,184,0.12)",
        borda: "rgba(148,163,184,0.28)"
    };
    if (totalSegundosMes > 0) {
        if (atuaManha && atuaTarde) {
            perfilTurno = {
                tipo: "ambos",
                label: "Manhã e Tarde",
                cor: "#c084fc",
                bg: "rgba(192,132,252,0.14)",
                borda: "rgba(192,132,252,0.35)"
            };
        } else if (atuaManha) {
            perfilTurno = {
                tipo: "manha",
                label: "Manhã",
                cor: "#2dd4bf",
                bg: "rgba(20,184,166,0.14)",
                borda: "rgba(45,212,191,0.35)"
            };
        } else {
            perfilTurno = {
                tipo: "tarde",
                label: "Tarde",
                cor: "#818cf8",
                bg: "rgba(129,140,248,0.14)",
                borda: "rgba(129,140,248,0.35)"
            };
        }
    }

    const detalhesSemanas = semanas.map((sem) => {
        let segSem = 0;
        let diasValidosSem = 0;

        Object.entries(segundosPorDia).forEach(([diaISO, segDia]) => {
            if (diaISO >= sem.isoInicio && diaISO <= sem.isoFim) {
                segSem += segDia;
                if (Math.floor(segDia / 60) >= MINUTOS_DIA_VALIDO) {
                    diasValidosSem++;
                }
            }
        });

        const horasSem = segSem / 3600;
        const cumpriu = horasSem >= regra.horasSemanais || diasValidosSem >= regra.diasSemanais;

        return {
            ...sem,
            segundos: segSem,
            horas: horasSem,
            diasValidos: diasValidosSem,
            cumpriu
        };
    });

    const semanasCumpridas = detalhesSemanas.filter((s) => s.cumpriu).length;
    const metaHorasMes = regra.horasSemanais * semanas.length;
    const percentualMes =
        metaHorasMes > 0 ? Math.min(100, Math.round((totalSegundosMes / 3600 / metaHorasMes) * 100)) : 0;

    return {
        regra,
        totalSegundosMes,
        horasMes: totalSegundosMes / 3600,
        metaHorasMes,
        percentualMes,
        diasPresenca,
        diasValidos,
        segundosPorDia,
        segundosManha,
        segundosTarde,
        diasManhaCount: diasComManha.size,
        diasTardeCount: diasComTarde.size,
        perfilTurno,
        totalBatidas: regsMes.length,
        semanas: detalhesSemanas,
        semanasCumpridas,
        totalSemanas: semanas.length
    };
}

function abrirFocoRendimento(pessoaId) {
    pessoaFocoRendimento = pessoaId;
    atualizarRendimentoIndividual();
}

function voltarListaRendimento() {
    pessoaFocoRendimento = null;
    atualizarRendimentoIndividual();
}

function navegarMesFoco(deltaMeses) {
    const inputMes = document.getElementById("mesRendimentoAdmin");
    if (!inputMes || !inputMes.value) return;
    const [ano, mes] = inputMes.value.split("-").map(Number);
    const dt = new Date(ano, mes - 1 + deltaMeses, 1);
    inputMes.value = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
    atualizarRendimentoIndividual();
}

function atualizarRendimentoIndividual() {
    const container = document.getElementById("containerRendimentoIndividual");
    const resumoGeralEl = document.getElementById("resumoGeralRendimento");
    const barraFiltros = document.getElementById("barraFiltrosRendimento");
    const badgeMes = document.getElementById("badgeRendimentoAdmin");
    const badgeAtivos = document.getElementById("badgeRendimentoAtivosAdmin");

    if (!container) return;

    const mesYYYYMM = document.getElementById("mesRendimentoAdmin")?.value || obterDataHojeISO().slice(0, 7);
    const [anoStr, mesStr] = mesYYYYMM.split("-");
    if (badgeMes) badgeMes.textContent = `${mesStr}/${anoStr}`;

    const todasAtivas = obterPessoasAtivasOrdenadas();
    if (badgeAtivos) badgeAtivos.textContent = `${todasAtivas.length} ativos`;

    if (pessoaFocoRendimento && estado.funcionarios[pessoaFocoRendimento]) {
        if (barraFiltros) barraFiltros.style.display = "none";
        if (resumoGeralEl) resumoGeralEl.style.display = "none";
        renderizarPainelFocoIndividual(
            { id: pessoaFocoRendimento, ...estado.funcionarios[pessoaFocoRendimento] },
            mesYYYYMM,
            container
        );
        return;
    }

    pessoaFocoRendimento = null;
    if (barraFiltros) barraFiltros.style.display = "grid";
    if (resumoGeralEl) resumoGeralEl.style.display = "grid";

    const filtroEquipe = document.getElementById("filtroEquipeRendimento")?.value || "todas";
    const filtroVinculo = document.getElementById("filtroVinculoRendimento")?.value || "todos";
    const buscaNome = normalizarTexto(document.getElementById("buscaRendimentoAdmin")?.value || "");

    const filtradas = todasAtivas.filter((p) => {
        if (filtroEquipe !== "todas" && normalizarTexto(p.equipe) !== normalizarTexto(filtroEquipe)) return false;
        if (filtroVinculo !== "todos" && (p.vinculo || "voluntario") !== filtroVinculo) return false;
        if (buscaNome && !normalizarTexto(p.nome).includes(buscaNome)) return false;
        return true;
    });

    const analises = filtradas.map((p) => ({
        pessoa: p,
        metricas: calcularMetricasPessoaNoMes(p, mesYYYYMM)
    }));

    const totalSegundosTodos = analises.reduce((acc, a) => acc + a.metricas.totalSegundosMes, 0);
    const totalDiasValidosTodos = analises.reduce((acc, a) => acc + a.metricas.diasValidos, 0);
    const dentroDaMeta = analises.filter(
        (a) => a.metricas.semanasCumpridas >= Math.max(1, Math.floor(a.metricas.totalSemanas / 2))
    ).length;

    if (resumoGeralEl) {
        resumoGeralEl.innerHTML = `
            <div class="card-kpi-rendimento">
                <div class="kpi-titulo">Carga Horária Total (${mesStr}/${anoStr})</div>
                <div class="kpi-valor">${formatarDuracaoCompacta(totalSegundosTodos)}</div>
            </div>
            <div class="card-kpi-rendimento">
                <div class="kpi-titulo">Dias Válidos (≥ 3h/dia)</div>
                <div class="kpi-valor">${totalDiasValidosTodos} dias</div>
            </div>
            <div class="card-kpi-rendimento">
                <div class="kpi-titulo">Ritmo Semanal Consistente</div>
                <div class="kpi-valor">${dentroDaMeta} / ${analises.length}</div>
            </div>
        `;
    }

    if (analises.length === 0) {
        container.innerHTML = '<p class="vazio-coluna-dropdown">Nenhum integrante corresponde aos filtros selecionados.</p>';
        return;
    }

    const grupos = {};
    analises.forEach((item) => {
        const eq = item.pessoa.equipe || "Outras Equipes";
        if (!grupos[eq]) grupos[eq] = [];
        grupos[eq].push(item);
    });

    container.innerHTML = `<div class="grupos-rendimento-container">${Object.entries(grupos)
        .map(([equipe, lista]) => {
            const tipo = classificarEquipe(equipe);
            const cardsHTML = lista
                .map(({ pessoa, metricas }) => {
                    const clsStatus =
                        metricas.percentualMes >= 100
                            ? "ok"
                            : metricas.totalSegundosMes > 0
                              ? "andamento"
                              : "neutro";

                    const labelStatus =
                        metricas.percentualMes >= 100
                            ? "Meta atingida"
                            : `${metricas.semanasCumpridas}/${metricas.totalSemanas} sem. OK`;

                    const pt = metricas.perfilTurno;

                    return `
                        <article class="item-integrante-rendimento equipe-${tipo}" onclick="abrirFocoRendimento('${pessoa.id}')">
                            <div class="bloco-integrante-topo">
                                <div class="item-integrante-nome">${escaparHTML(pessoa.nome)}</div>
                                <span class="tag-vinculo-limpa ${pessoa.vinculo === "bolsista" ? "bolsista" : "voluntario"}">
                                    ${metricas.regra.label}
                                </span>
                            </div>

                            <div class="bloco-horas-linha">
                                <span class="bloco-horas-valor">${formatarDuracaoCompacta(metricas.totalSegundosMes)}</span>
                                <span class="bloco-horas-meta">Meta: ${metricas.metaHorasMes}h/mês</span>
                            </div>

                            <div class="bloco-barra-trilho">
                                <div class="bloco-barra-fill ${clsStatus}" style="width: ${metricas.percentualMes}%;"></div>
                            </div>

                            <div class="bloco-integrante-rodape">
                                <span style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                    <span>${metricas.diasValidos} dia(s)</span>
                                    <span style="font-size: 0.69rem; font-weight: 700; padding: 2px 8px; border-radius: 999px; color: ${pt.cor}; background: ${pt.bg}; border: 1px solid ${pt.borda};">
                                        ${pt.label}
                                    </span>
                                </span>
                                <span class="bloco-rodape-dir">
                                    <span class="status-limpo ${clsStatus}">
                                        <span class="ponto-status"></span>
                                        ${labelStatus}
                                    </span>
                                    <svg class="seta-card-detalhe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                                        <polyline points="9 18 15 12 9 6"></polyline>
                                    </svg>
                                </span>
                            </div>
                        </article>
                    `;
                })
                .join("");

            return `
                <div>
                    <div class="grupo-equipe-header">
                        <span class="cor-${tipo}">${escaparHTML(equipe)}</span>
                        <span class="grupo-equipe-qtd">${lista.length} ${lista.length === 1 ? "integrante" : "integrantes"}</span>
                    </div>
                    <div class="grid-blocos-rendimento">${cardsHTML}</div>
                </div>
            `;
        })
        .join("")}</div>`;
}

function renderizarPainelFocoIndividual(pessoa, mesYYYYMM, container) {
    const [anoStr, mesStr] = mesYYYYMM.split("-");
    const ano = Number(anoStr);
    const mes = Number(mesStr);
    const metricas = calcularMetricasPessoaNoMes(pessoa, mesYYYYMM);
    const pt = metricas.perfilTurno;

    const maxHorasGrafico = Math.max(
        metricas.regra.horasSemanais * 1.25,
        ...metricas.semanas.map((s) => s.horas)
    );
    const pctLinhaMeta = Math.min(95, Math.round((metricas.regra.horasSemanais / maxHorasGrafico) * 100));

    const barrasHTML = metricas.semanas
        .map((sem) => {
            const pctAltura = Math.min(100, Math.round((sem.horas / maxHorasGrafico) * 100));
            const corBarra = sem.cumpriu
                ? "linear-gradient(180deg, #2dd4bf, #14b8a6)"
                : "linear-gradient(180deg, #fbbf24, #d97706)";
            return `
                <div class="coluna-barra-item">
                    <span class="barra-valor-topo">${sem.horas.toFixed(1)}h</span>
                    <div class="barra-trilho">
                        <div class="barra-preenchimento" style="height: ${pctAltura}%; background: ${corBarra};"></div>
                    </div>
                </div>
            `;
        })
        .join("");

    const eixoXHTML = metricas.semanas
        .map((sem) => `<span class="${sem.cumpriu ? "" : "sem-destaque"}">${sem.label}</span>`)
        .join("");

    const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay();
    const totalDiasMes = new Date(ano, mes, 0).getDate();
    const hojeISO = obterDataHojeISO();

    let celulasCalHTML = "";
    for (let i = 0; i < primeiroDiaSemana; i++) {
        celulasCalHTML += "<div></div>";
    }
    for (let dia = 1; dia <= totalDiasMes; dia++) {
        const diaISO = `${anoStr}-${mesStr}-${String(dia).padStart(2, "0")}`;
        const segDia = metricas.segundosPorDia[diaISO] || 0;
        const minDia = Math.floor(segDia / 60);

        let cls = "";
        let title = `${formatarDataBR(diaISO)}: Sem registro`;
        if (minDia >= MINUTOS_DIA_VALIDO) {
            cls = "valido";
            title = `${formatarDataBR(diaISO)}: ${formatarDuracaoCompacta(segDia)} (Dia válido ≥ 3h)`;
        } else if (segDia > 0) {
            cls = "curto";
            title = `${formatarDataBR(diaISO)}: ${formatarDuracaoCompacta(segDia)} (Abaixo de 3h)`;
        }
        if (diaISO === hojeISO) cls += " hoje";

        celulasCalHTML += `<div class="celula-dia-cal ${cls.trim()}" title="${title}">${dia}</div>`;
    }

    const totalTurnosSeg = metricas.segundosManha + metricas.segundosTarde;
    const pctManha = totalTurnosSeg > 0 ? Math.round((metricas.segundosManha / totalTurnosSeg) * 100) : 50;
    const pctTarde = totalTurnosSeg > 0 ? 100 - pctManha : 50;

    const semanasMiniHTML = metricas.semanas
        .map(
            (sem) => `
            <div class="card-semana-mini ${sem.cumpriu ? "cumprida" : ""}">
                <div class="semana-mini-titulo">${sem.label} (${sem.periodoLabel})</div>
                <div class="semana-mini-sub">
                    ${formatarDuracaoCompacta(sem.segundos)} • ${sem.diasValidos} dia(s) válido(s) —
                    <strong>${sem.cumpriu ? "Meta cumprida" : "Pendente"}</strong>
                </div>
            </div>
        `
        )
        .join("");

    container.innerHTML = `
        <div class="foco-voltar-row animar-entrada-foco">
            <button type="button" class="btn-voltar-lista-rendimento" onclick="voltarListaRendimento()">
                <svg class="seta-voltar-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                    <line x1="19" y1="12" x2="5" y2="12"></line>
                    <polyline points="12 19 5 12 12 5"></polyline>
                </svg>
                <span>Voltar para Lista Geral</span>
            </button>
        </div>

        <div class="foco-header-bar animar-entrada-foco animar-delay-1">
            <div class="foco-pessoa-info">
                <span class="foco-pessoa-nome">${escaparHTML(pessoa.nome)}</span>
                <span class="foco-pill-meta">${escaparHTML(pessoa.equipe || "Equipe")}</span>
                <span class="foco-pill-meta">${metricas.regra.label} • Meta: ${metricas.regra.horasSemanais}h ou ${metricas.regra.diasSemanais} dias/sem</span>
                <span class="foco-pill-meta" style="color: ${pt.cor}; background: ${pt.bg}; border-color: ${pt.borda};">
                    Turno: ${pt.label}
                </span>
            </div>

            <div class="foco-seletor-mes">
                <button type="button" class="btn-nav-mes" onclick="navegarMesFoco(-1)" title="Mês anterior">◀</button>
                <span class="foco-mes-badge">${mesStr}/${anoStr}</span>
                <button type="button" class="btn-nav-mes" onclick="navegarMesFoco(1)" title="Próximo mês">▶</button>
            </div>
        </div>

        <div class="foco-kpis-grid animar-entrada-foco animar-delay-2">
            <div class="card-foco-kpi">
                <div class="foco-kpi-label">Horas Acumuladas no Mês</div>
                <div class="foco-kpi-principal teal">${formatarDuracaoCompacta(metricas.totalSegundosMes)}</div>
                <div class="foco-kpi-sub">${metricas.percentualMes}% da meta mensal (${metricas.metaHorasMes}h)</div>
            </div>
            <div class="card-foco-kpi">
                <div class="foco-kpi-label">Dias Válidos (Turno ≥ 3h)</div>
                <div class="foco-kpi-principal amber">${metricas.diasValidos} dia(s)</div>
                <div class="foco-kpi-sub">De ${metricas.diasPresenca} dia(s) com registro no mês</div>
            </div>
            <div class="card-foco-kpi">
                <div class="foco-kpi-label">Semanas com Meta Cumprida</div>
                <div class="foco-kpi-principal white">${metricas.semanasCumpridas} / ${metricas.totalSemanas}</div>
                <div class="foco-kpi-sub">Critério: ≥ ${metricas.regra.horasSemanais}h ou ≥ ${metricas.regra.diasSemanais} dias válidos</div>
            </div>
        </div>

        <div class="foco-graficos-grid animar-entrada-foco animar-delay-3">
            <div class="card-grafico-foco">
                <div class="grafico-titulo-row">
                    <span>Evolução Semanal de Horas</span>
                    <span class="grafico-titulo-meta">Meta semanal: ${metricas.regra.horasSemanais}h</span>
                </div>
                <div class="grafico-barras-area">
                    <div class="linha-meta-grafico" style="bottom: ${pctLinhaMeta}%;">
                        <span>Meta ${metricas.regra.horasSemanais}h</span>
                    </div>
                    ${barrasHTML}
                </div>
                <div class="grafico-eixo-x">${eixoXHTML}</div>
            </div>

            <div class="card-calendario-foco">
                <div class="grafico-titulo-row">
                    <span>Calendário de Frequência</span>
                    <span class="grafico-titulo-meta">${mesStr}/${anoStr}</span>
                </div>
                <div class="calendario-dias-semana" style="margin-bottom: 6px;">
                    <span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span>
                </div>
                <div class="calendario-grid-mes">${celulasCalHTML}</div>
                <div class="legenda-calendario-foco">
                    <span><i class="quadrado-legenda" style="background: rgba(20,184,166,0.4); border: 1px solid #2dd4bf;"></i> Dia válido (≥ 3h)</span>
                    <span><i class="quadrado-legenda" style="background: rgba(245,158,11,0.35); border: 1px solid #fbbf24;"></i> Parcial (&lt; 3h)</span>
                </div>
            </div>
        </div>

        <div class="foco-insights-grid animar-entrada-foco animar-delay-4">
            <div class="card-resumo-foco">
                <div class="grafico-titulo-row">
                    <span>Distribuição por Turno</span>
                    <span style="font-size: 0.74rem; font-weight: 700; padding: 3px 10px; border-radius: 999px; color: ${pt.cor}; background: ${pt.bg}; border: 1px solid ${pt.borda};">
                        ${pt.label}
                    </span>
                </div>
                <div class="linha-detalhe-foco">
                    <span>Manhã (09h–12h): <strong>${formatarDuracaoCompacta(metricas.segundosManha)} (${pctManha}%)</strong> • ${metricas.diasManhaCount} dia(s)</span>
                    <span>Tarde (13h–16h): <strong>${formatarDuracaoCompacta(metricas.segundosTarde)} (${pctTarde}%)</strong> • ${metricas.diasTardeCount} dia(s)</span>
                </div>
                <div class="barra-turno-split">
                    <div class="turno-manha-fill" style="width: ${pctManha}%;"></div>
                    <div class="turno-tarde-fill" style="width: ${pctTarde}%;"></div>
                </div>
                <div class="linha-batidas-rodape">
                    <span>Total de registros no mês</span>
                    <strong>${metricas.totalBatidas}</strong>
                </div>
            </div>

            <div class="card-resumo-foco">
                <div class="grafico-titulo-row">
                    <span>Detalhamento por Semana</span>
                </div>
                <div class="grid-semanas-detalhe">${semanasMiniHTML}</div>
            </div>
        </div>
    `;
}

// ==========================================
// 2. PERÍODOS ACADÊMICOS (CRUD ADMIN)
// ==========================================
async function iniciarNovoPeriodo() {
    const nome = (document.getElementById("nomeNovoPeriodoAdmin")?.value || "").trim();
    const dataInicio = normalizarDataISO(document.getElementById("dataNovoPeriodoAdmin")?.value || "");

    if (!nome || !dataInicio) {
        alert("Informe o nome do período (ex: 2026.2) e a data de início.");
        return;
    }

    await db.ref("periodos").push({
        nome,
        dataInicio,
        ativo: true
    });

    document.getElementById("nomeNovoPeriodoAdmin").value = "";
}

async function excluirPeriodoAdmin(id) {
    if (!confirm("Deseja remover este marco de período acadêmico?")) return;
    await db.ref(`periodos/${id}`).remove();
}

function renderizarPeriodosAdmin() {
    const listaEl = document.getElementById("listaPeriodosAdmin");
    const badgeEl = document.getElementById("badgePeriodoAtivoAdmin");
    const periodos = obterListaPeriodosOrdenada();

    if (badgeEl) {
        badgeEl.textContent = periodos.length > 0 ? `Atual: ${periodos[0].nome}` : "Geral (sem marcos)";
    }

    if (!listaEl) return;
    if (periodos.length === 0) {
        listaEl.innerHTML = '<div class="vazio-coluna-dropdown">Nenhum período acadêmico cadastrado.</div>';
        return;
    }

    listaEl.innerHTML = periodos
        .map(
            (p, idx) => `
            <div class="item-periodo-admin">
                <div>
                    <strong>${escaparHTML(p.nome)}</strong> • Início em ${formatarDataBR(p.dataInicio)}
                    ${idx === 0 ? '<span class="badge-periodo-atual">Período Mais Recente</span>' : ""}
                </div>
                <button type="button" class="btn-del" onclick="excluirPeriodoAdmin('${p.id}')">Remover</button>
            </div>
        `
        )
        .join("");
}

// ==========================================
// 3. EQUIPES E CATEGORIAS
// ==========================================
function ehCategoriaProtegida(nomeCat) {
    const norm = normalizarTexto(nomeCat);
    return norm === "extensao" || norm === "equipe de extensao" || norm === "pesquisa" || norm === "equipe de pesquisa";
}

async function adicionarNovaCategoria() {
    const input = document.getElementById("novaCategoriaNome");
    const nome = (input?.value || "").trim();
    if (!nome) return;

    if (estado.categorias.some((c) => normalizarTexto(c) === normalizarTexto(nome))) {
        alert("Esta equipe já está cadastrada.");
        return;
    }

    await db.ref("categorias").push({ nome });
    if (input) input.value = "";
}

async function removerCategoria(idCat, nomeCat) {
    if (ehCategoriaProtegida(nomeCat)) {
        alert("As equipes principais (Extensão e Pesquisa) não podem ser removidas.");
        return;
    }
    if (!confirm(`Remover a equipe "${nomeCat}"?`)) return;

    const item = estado.categoriasItens.find((c) => c.id === idCat);
    if (item && item.isArray) {
        const restantes = estado.categoriasItens.filter((c) => c.id !== idCat).map((c) => c.nome);
        await db.ref("categorias").set(restantes);
    } else {
        await db.ref(`categorias/${idCat}`).remove();
    }
}

function renderizarCategoriasAdmin() {
    const wrap = document.getElementById("listaCategoriasAdmin");
    const badge = document.getElementById("badgeQtdCategorias");
    if (badge) badge.textContent = `${estado.categoriasItens.length} categorias`;
    if (!wrap) return;

    wrap.innerHTML = estado.categoriasItens
        .map((cat) => {
            const protegida = ehCategoriaProtegida(cat.nome);
            return `
                <span class="tag-cat">
                    <span>${escaparHTML(cat.nome)}</span>
                    ${protegida ? "" : `<button type="button" onclick="removerCategoria('${escaparHTML(cat.id).replace(/'/g, "\\'")}', '${escaparHTML(cat.nome).replace(/'/g, "\\'")}')" title="Remover">✕</button>`}
                </span>
            `;
        })
        .join("");
}

function atualizarSelectsEquipes() {
    const selNovaPessoa = document.getElementById("novaEquipaPessoa");
    const selFiltroRend = document.getElementById("filtroEquipeRendimento");

    if (selNovaPessoa) {
        const atual = selNovaPessoa.value;
        selNovaPessoa.innerHTML = estado.categorias
            .map((c) => `<option value="${escaparHTML(c)}">${escaparHTML(c)}</option>`)
            .join("");
        if (estado.categorias.includes(atual)) selNovaPessoa.value = atual;
    }

    if (selFiltroRend) {
        const atual = selFiltroRend.value || "todas";
        selFiltroRend.innerHTML =
            '<option value="todas">Todas as Equipes</option>' +
            estado.categorias
                .map((c) => `<option value="${escaparHTML(c)}">${escaparHTML(c)}</option>`)
                .join("");
        if ([...selFiltroRend.options].some((o) => o.value === atual)) {
            selFiltroRend.value = atual;
        }
    }
}

// ==========================================
// 4 & 5. INTEGRANTES ATIVOS E ARQUIVADOS
// ==========================================
async function adicionarNovaPessoa() {
    const nome = (document.getElementById("novoNomePessoa")?.value || "").replace(/\s+/g, " ").trim();
    const equipe = document.getElementById("novaEquipaPessoa")?.value || estado.categorias[0] || "Equipe de Extensão";
    const vinculo = document.getElementById("novoVinculoPessoa")?.value || "voluntario";

    if (!nome) {
        alert("Digite o nome completo do integrante.");
        return;
    }

    await db.ref("funcionarios").push({
        nome,
        equipe,
        vinculo,
        bolsista: vinculo === "bolsista",
        arquivado: false
    });

    document.getElementById("novoNomePessoa").value = "";
}

async function atualizarCampoPessoa(id, campo, valor) {
    const limpo = campo === "nome" ? String(valor || "").replace(/\s+/g, " ").trim() : valor;
    await db.ref(`funcionarios/${id}/${campo}`).set(limpo);
    if (campo === "vinculo") {
        await db.ref(`funcionarios/${id}/bolsista`).set(limpo === "bolsista");
    }
}

async function alternarArquivoPessoa(id, arquivar) {
    await db.ref(`funcionarios/${id}/arquivado`).set(Boolean(arquivar));
}

async function excluirPessoaPermanente(id, nome) {
    if (!confirm(`Excluir permanentemente "${nome}" do cadastro? Os registros de ponto antigos serão mantidos.`)) return;
    await db.ref(`funcionarios/${id}`).remove();
}

function renderizarPessoasAdmin() {
    const tbodyAtivos = document.getElementById("tabelaGerirPessoas");
    const tbodyArq = document.getElementById("tabelaArquivadosAdmin");
    const badgeAtivos = document.getElementById("badgeQtdPessoas");
    const badgeArq = document.getElementById("badgeQtdArquivados");
    const selManual = document.getElementById("adminNomeFuncionario");

    const todas = Object.entries(estado.funcionarios || {})
        .map(([id, p]) => ({ id, ...p }))
        .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR"));

    const ativas = todas.filter((p) => !p.arquivado);
    const arquivadas = todas.filter((p) => p.arquivado);

    if (badgeAtivos) badgeAtivos.textContent = `${ativas.length} ativos`;
    if (badgeArq) badgeArq.textContent = `${arquivadas.length} arquivados`;

    if (selManual) {
        const atual = selManual.value;
        selManual.innerHTML = ativas
            .map((p) => `<option value="${escaparHTML(p.nome)}">${escaparHTML(p.nome)}</option>`)
            .join("");
        if ([...selManual.options].some((o) => o.value === atual)) {
            selManual.value = atual;
        }
    }

    if (tbodyAtivos) {
        if (ativas.length === 0) {
            tbodyAtivos.innerHTML = '<tr><td colspan="4" class="vazio">Nenhum integrante ativo.</td></tr>';
        } else {
            tbodyAtivos.innerHTML = ativas
                .map((p) => {
                    const opcoesEq = estado.categorias.some((c) => normalizarTexto(c) === normalizarTexto(p.equipe))
                        ? estado.categorias
                        : [...estado.categorias, p.equipe].filter(Boolean);

                    return `
                        <tr>
                            <td style="text-align: left;">
                                <input
                                    type="text"
                                    class="input-nome-inline"
                                    value="${escaparHTML(p.nome)}"
                                    onchange="atualizarCampoPessoa('${p.id}', 'nome', this.value.trim())"
                                >
                            </td>
                            <td>
                                <select onchange="atualizarCampoPessoa('${p.id}', 'equipe', this.value)">
                                    ${opcoesEq
                                        .map(
                                            (c) =>
                                                `<option value="${escaparHTML(c)}" ${normalizarTexto(p.equipe) === normalizarTexto(c) ? "selected" : ""}>${escaparHTML(c)}</option>`
                                        )
                                        .join("")}
                                </select>
                            </td>
                            <td>
                                <select onchange="atualizarCampoPessoa('${p.id}', 'vinculo', this.value)">
                                    <option value="voluntario" ${p.vinculo !== "bolsista" ? "selected" : ""}>Voluntário (6h/sem)</option>
                                    <option value="bolsista" ${p.vinculo === "bolsista" ? "selected" : ""}>Bolsista (12h/sem)</option>
                                </select>
                            </td>
                            <td>
                                <button type="button" class="btn-archive" onclick="alternarArquivoPessoa('${p.id}', true)">Arquivar</button>
                                <button type="button" class="btn-del" onclick="excluirPessoaPermanente('${p.id}', '${escaparHTML(p.nome).replace(/'/g, "\\'")}')">Excluir</button>
                            </td>
                        </tr>
                    `;
                })
                .join("");
        }
    }

    if (tbodyArq) {
        if (arquivadas.length === 0) {
            tbodyArq.innerHTML = '<tr><td colspan="4" class="vazio">Nenhum integrante arquivado.</td></tr>';
        } else {
            tbodyArq.innerHTML = arquivadas
                .map(
                    (p) => `
                    <tr>
                        <td style="text-align: left;">
                            <strong>${escaparHTML(p.nome)}</strong>
                            <span class="badge-arquivado">Arquivado</span>
                        </td>
                        <td>${escaparHTML(p.equipe || "-")}</td>
                        <td>${p.vinculo === "bolsista" ? "Bolsista" : "Voluntário"}</td>
                        <td>
                            <button type="button" class="btn-reativar" onclick="alternarArquivoPessoa('${p.id}', false)">Reativar</button>
                            <button type="button" class="btn-del" onclick="excluirPessoaPermanente('${p.id}', '${escaparHTML(p.nome).replace(/'/g, "\\'")}')">Excluir</button>
                        </td>
                    </tr>
                `
                )
                .join("");
        }
    }
}

// ==========================================
// 6. REGISTROS DE PONTO E EXPORTAÇÃO EXCEL
// ==========================================
async function adicionarRegistroManual() {
    const nome = (document.getElementById("adminNomeFuncionario")?.value || "").replace(/\s+/g, " ").trim();
    const dataISO = normalizarDataISO(document.getElementById("adminData")?.value || "");
    const entrada = (document.getElementById("adminEntrada")?.value || "").trim();
    const saida = (document.getElementById("adminSaida")?.value || "").trim();

    if (!nome || !dataISO || !entrada) {
        alert("Preencha integrante, data e horário de entrada.");
        return;
    }

    await db.ref("registros").push({
        nome,
        equipe: obterEquipeDaPessoaPorNome(nome),
        data: formatarDataComDiaSemanaBR(dataISO),
        entrada: entrada.length === 5 ? `${entrada}:00` : entrada,
        saida: saida ? (saida.length === 5 ? `${saida}:00` : saida) : ""
    });

    document.getElementById("adminEntrada").value = "";
    document.getElementById("adminSaida").value = "";
}

async function editarRegistroAdmin(id) {
    const reg = estado.registros[id];
    if (!reg) return;

    const novaEntrada = prompt(`Editar horário de ENTRADA de ${reg.nome} (${formatarDataBR(reg.data)}):`, reg.entrada || "");
    if (novaEntrada === null) return;

    const novaSaida = prompt(`Editar horário de SAÍDA de ${reg.nome} (deixe vazio se em aberto):`, reg.saida || "");
    if (novaSaida === null) return;

    await db.ref(`registros/${id}`).update({
        entrada: novaEntrada.trim(),
        saida: novaSaida.trim()
    });
}

async function excluirRegistroAdmin(id) {
    if (!confirm("Excluir este registro de ponto?")) return;
    await db.ref(`registros/${id}`).remove();
}

function atualizarTabelaAdmin() {
    const tbody = document.getElementById("tabelaAdmin");
    const badge = document.getElementById("badgeQtdRegistros");
    const termo = normalizarTexto(document.getElementById("buscaNomeAdmin")?.value || "");

    const todos = Object.entries(estado.registros || {})
        .map(([id, r]) => ({ id, ...r }))
        .sort((a, b) => {
            const cmp = normalizarDataISO(b.data).localeCompare(normalizarDataISO(a.data));
            if (cmp !== 0) return cmp;
            const segA = horaParaSegundos(a.entrada) ?? -1;
            const segB = horaParaSegundos(b.entrada) ?? -1;
            return segB - segA;
        });

    if (badge) badge.textContent = `${todos.length} registros`;
    if (!tbody) return;

    const filtrados = todos.filter((r) => !termo || normalizarTexto(r.nome).includes(termo));

    if (filtrados.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="vazio">Nenhum registro encontrado.</td></tr>';
        return;
    }

    tbody.innerHTML = filtrados
        .slice(0, 150)
        .map(
            (r) => `
            <tr>
                <td style="text-align: left; padding-left: 16px;"><strong>${escaparHTML((r.nome || "").trim())}</strong></td>
                <td>${formatarDataBR(r.data)}</td>
                <td class="hora">${escaparHTML(r.entrada || "--:--")}</td>
                <td class="hora">${r.saida ? escaparHTML(r.saida) : '<span class="cor-pesquisa">Em aberto</span>'}</td>
                <td>
                    <button type="button" class="btn-edit" onclick="editarRegistroAdmin('${r.id}')">Editar</button>
                    <button type="button" class="btn-del" onclick="excluirRegistroAdmin('${r.id}')">Excluir</button>
                </td>
            </tr>
        `
        )
        .join("");
}

async function exportarExcelFormatado() {
    if (typeof ExcelJS === "undefined" || typeof saveAs === "undefined") {
        alert("Bibliotecas de exportação Excel ainda carregando. Tente novamente em instantes.");
        return;
    }

    const sel = document.getElementById("selectPeriodoExcel");
    const periodoId = sel ? sel.value : "todos";
    let filtroPeriodo = null;

    if (periodoId !== "todos") {
        const periodos = obterListaPeriodosOrdenada();
        const idx = periodos.findIndex((p) => p.id === periodoId);
        if (idx !== -1) {
            filtroPeriodo = {
                nome: periodos[idx].nome,
                dataInicio: periodos[idx].dataInicio,
                dataFimExclusiva: idx > 0 ? periodos[idx - 1].dataInicio : null
            };
        }
    }

    const regs = Object.values(estado.registros || {})
        .filter((r) => registroPertenceAoPeriodo(r, filtroPeriodo))
        .sort((a, b) => {
            const cmp = normalizarDataISO(a.data).localeCompare(normalizarDataISO(b.data));
            if (cmp !== 0) return cmp;
            const segA = horaParaSegundos(a.entrada) ?? -1;
            const segB = horaParaSegundos(b.entrada) ?? -1;
            return segA - segB;
        });

    const wb = new ExcelJS.Workbook();
    wb.creator = "HOLOC UFMA";

    const wsResumo = wb.addWorksheet("Resumo por Integrante");
    wsResumo.columns = [
        { header: "Integrante", key: "nome", width: 34 },
        { header: "Equipe", key: "equipe", width: 22 },
        { header: "Vínculo", key: "vinculo", width: 16 },
        { header: "Total de Horas", key: "horas", width: 18 },
        { header: "Registros", key: "qtd", width: 14 }
    ];

    wsResumo.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    wsResumo.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D9488" } };

    const mapaPessoas = {};
    Object.values(estado.funcionarios || {}).forEach((p) => {
        if (p.nome) mapaPessoas[normalizarChaveNome(p.nome)] = p;
    });

    const agrupado = {};
    regs.forEach((r) => {
        const chave = normalizarChaveNome(r.nome);
        const p = mapaPessoas[chave];
        const nomeExibicao = p ? p.nome : (r.nome || "").trim();
        if (!agrupado[chave]) {
            agrupado[chave] = { nome: nomeExibicao, seg: 0, qtd: 0, pessoa: p || {}, equipeReg: r.equipe || "-" };
        }
        agrupado[chave].seg += calcularSegundosRegistro(r);
        agrupado[chave].qtd += 1;
    });

    Object.values(agrupado)
        .sort((a, b) => b.seg - a.seg)
        .forEach((info) => {
            wsResumo.addRow({
                nome: info.nome,
                equipe: info.pessoa.equipe || info.equipeReg || "-",
                vinculo: info.pessoa.vinculo === "bolsista" ? "Bolsista" : "Voluntário",
                horas: formatarDuracaoCompacta(info.seg),
                qtd: info.qtd
            });
        });

    const wsDet = wb.addWorksheet("Registros Detalhados");
    wsDet.columns = [
        { header: "Data", key: "data", width: 14 },
        { header: "Integrante", key: "nome", width: 34 },
        { header: "Equipe", key: "equipe", width: 22 },
        { header: "Entrada", key: "entrada", width: 14 },
        { header: "Saída", key: "saida", width: 14 },
        { header: "Duração", key: "duracao", width: 16 },
        { header: "Observação", key: "obs", width: 22 }
    ];

    wsDet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    wsDet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };

    regs.forEach((r) => {
        wsDet.addRow({
            data: formatarDataBR(r.data),
            nome: (r.nome || "").trim(),
            equipe: r.equipe || obterEquipeDaPessoaPorNome(r.nome),
            entrada: r.entrada || "",
            saida: r.saida || "Em aberto",
            duracao: formatarDuracaoCompacta(calcularSegundosRegistro(r)),
            obs: r.autoSaida ? "Saída sem entrada" : "Normal"
        });
    });

    const buffer = await wb.xlsx.writeBuffer();
    const sufixo = filtroPeriodo ? filtroPeriodo.nome.replace(/[^a-zA-Z0-9_-]/g, "_") : "Geral";
    saveAs(new Blob([buffer]), `HOLOC_Ponto_${sufixo}_${obterDataHojeISO()}.xlsx`);
}

async function limparHistorico() {
    const dadosBackup = JSON.stringify(estado.registros || {}, null, 2);
    const blob = new Blob([dadosBackup], { type: "application/json" });
    saveAs(blob, `Backup_HOLOC_Registros_${obterDataHojeISO()}.json`);

    if (!confirm("O backup JSON foi baixado. Deseja realmente ZERAR todos os registros de ponto do banco de dados?")) {
        return;
    }

    await db.ref("registros").remove();
    alert("Registros zerados com sucesso.");
}

// ==========================================
// 7. CONFIGURAÇÕES, GPS E STORAGE FIREBASE
// ==========================================
function atualizarCamposConfigAdmin() {
    const inputSenha = document.getElementById("novaSenhaPontoAdmin");
    const inputDica = document.getElementById("novaDicaSenhaAdmin");
    const selMin = document.getElementById("selectMinutosEsquecimento");
    const inputRaio = document.getElementById("inputRaioMetrosAdmin");
    const badgeRaio = document.getElementById("badgeRaioAdmin");
    const badgeTempo = document.getElementById("badgeTempoEsquecimentoAdmin");
    const campoPublicoSenha = document.getElementById("senhaPonto");

    if (inputSenha) inputSenha.value = estado.config.senhaPonto || "";
    if (inputDica) inputDica.value = estado.config.dicaSenha || "";
    if (selMin) selMin.value = String(estado.config.minutosEsquecimento || 30);
    if (inputRaio) inputRaio.value = String(estado.config.raioMetros || 800);
    if (badgeRaio) badgeRaio.textContent = `Raio: ${estado.config.raioMetros || 800}m`;
    if (badgeTempo) badgeTempo.textContent = `Esquecimento: ${estado.config.minutosEsquecimento || 30} min`;
    if (campoPublicoSenha && estado.config.dicaSenha) {
        campoPublicoSenha.placeholder = estado.config.dicaSenha;
    }
}

async function salvarNovasSenhas() {
    const senhaPonto = (document.getElementById("novaSenhaPontoAdmin")?.value || "").trim();
    const dicaSenha = (document.getElementById("novaDicaSenhaAdmin")?.value || "").trim();
    const minutosEsquecimento = Number(document.getElementById("selectMinutosEsquecimento")?.value || 30);
    const raioMetros = Number(document.getElementById("inputRaioMetrosAdmin")?.value || 800);

    if (!senhaPonto) {
        alert("A senha do ponto não pode ficar em branco.");
        return;
    }

    await db.ref("configuracoes").update({
        senhaPonto,
        dicaSenha,
        minutosEsquecimento,
        raioMetros
    });

    alert("Configurações atualizadas com sucesso!");
}

function testarLocalizacaoAdmin() {
    const resEl = document.getElementById("resultadoTesteGPS");
    if (!resEl) return;

    if (!navigator.geolocation) {
        resEl.className = "resultado-teste-gps fora";
        resEl.textContent = "Geolocalização não suportada neste navegador.";
        resEl.style.display = "block";
        return;
    }

    resEl.className = "resultado-teste-gps dentro";
    resEl.textContent = "Obtendo coordenadas GPS atuais...";
    resEl.style.display = "block";

    navigator.geolocation.getCurrentPosition(
        (pos) => {
            const dist = Math.round(
                calcularDistanciaMetros(
                    pos.coords.latitude,
                    pos.coords.longitude,
                    HOLOC_COORDS.lat,
                    HOLOC_COORDS.lng
                )
            );
            const raio = Number(estado.config.raioMetros) || 800;
            const dentro = dist <= raio;

            resEl.className = `resultado-teste-gps ${dentro ? "dentro" : "fora"}`;
            resEl.textContent = dentro
                ? `Dentro da área permitida! Distância até o HOLOC: ${dist}m (limite: ${raio}m).`
                : `Fora da área permitida! Distância até o HOLOC: ${dist}m (limite: ${raio}m).`;
        },
        () => {
            resEl.className = "resultado-teste-gps fora";
            resEl.textContent = "Não foi possível obter sua posição GPS.";
        },
        { enableHighAccuracy: true, timeout: 12000 }
    );
}

function formatarBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function lerTamanhoNoFirebase(caminho) {
    try {
        const snap = await db.ref(caminho).once("value");
        const val = snap.val();
        if (!val) return 0;
        return new TextEncoder().encode(JSON.stringify(val)).length;
    } catch (_) {
        return 0;
    }
}

async function atualizarMonitorArmazenamentoFirebase() {
    const resumoEl = document.getElementById("resumoStorageTotal");
    const segPonto = document.getElementById("segStoragePonto");
    const segIA = document.getElementById("segStorageIA");
    const segLivre = document.getElementById("segStorageLivre");
    const legPonto = document.getElementById("legendaStoragePonto");
    const legIA = document.getElementById("legendaStorageIA");
    const legLivre = document.getElementById("legendaStorageLivre");

    if (resumoEl) resumoEl.textContent = "Calculando...";

    try {
        const nosPonto = ["funcionarios", "categorias", "periodos", "configuracoes", "registros", "eventos"];
        const nosIA = ["ia_holoc", "ia_holoc_secreto"];

        const [tamanhosPonto, tamanhosIA] = await Promise.all([
            Promise.all(nosPonto.map(lerTamanhoNoFirebase)),
            Promise.all(nosIA.map(lerTamanhoNoFirebase))
        ]);

        const bytesPonto = tamanhosPonto.reduce((acc, b) => acc + b, 0);
        const bytesIA = tamanhosIA.reduce((acc, b) => acc + b, 0);

        const limiteSpark = 1024 * 1024 * 1024; // 1 GB
        const totalUsado = bytesPonto + bytesIA;
        const livre = Math.max(0, limiteSpark - totalUsado);

        const pctPonto = (bytesPonto / limiteSpark) * 100;
        const pctIA = (bytesIA / limiteSpark) * 100;
        const pctLivre = Math.max(0, 100 - pctPonto - pctIA);

        if (resumoEl) {
            resumoEl.textContent = `${formatarBytes(totalUsado)} / 1,00 GB (${(pctPonto + pctIA).toFixed(3)}%)`;
        }
        if (segPonto) segPonto.style.width = `${Math.max(pctPonto, bytesPonto > 0 ? 0.6 : 0)}%`;
        if (segIA) segIA.style.width = `${Math.max(pctIA, bytesIA > 0 ? 0.6 : 0)}%`;
        if (segLivre) segLivre.style.width = `${pctLivre}%`;

        if (legPonto) legPonto.textContent = `Sistema de Ponto: ${formatarBytes(bytesPonto)} (${pctPonto.toFixed(3)}%)`;
        if (legIA) legIA.textContent = `IA do HOLOC: ${formatarBytes(bytesIA)} (${pctIA.toFixed(3)}%)`;
        if (legLivre) legLivre.textContent = `Disponível: ${formatarBytes(livre)} (${pctLivre.toFixed(2)}%)`;
    } catch (err) {
        if (resumoEl) resumoEl.textContent = "Indisponível";
    }
}