// ============================================================================
// MÓDULO DE GESTÃO DE TRABALHOS (trabalhos.js)
// - Lê a árvore real do GitHub via API (?caminho=www/Trabalhos)
// - Carrega datas-ficheiros.json (quando disponível) e guarda/reutiliza
//   a data de última modificação de cada ficheiro no localStorage
// - Exibe cartões de pasta (📁) com o nome de cada Curso (ordenados alfabeticamente)
// - Ao clicar no curso, abre a vista compacta com menu suspenso à frente do
//   nome do curso para filtrar Unidades Curriculares (Nenhum / Todas / UC)
// - Formata "Data de Envio" como "<ano_letivo> - dd/mmm" (sem hora)
// ============================================================================

let arvoreCompleta = null;              // Guarda o objeto { path, type, children } devolvido pela API
let mapaDatasFicheiros = {};            // Mapa opcional carregado de datas-ficheiros.json
const CAMINHO_RAIZ_TRABALHO = "www/Trabalhos";
const CHAVE_CACHE_TRABALHO = "Trabalhos_Raiz";
const CHAVE_CACHE_DATAS_FICHEIROS = `trabalhos_datas_ficheiros_${CHAVE_CACHE_TRABALHO}`;
let origemDadosAtual = "api";           // "api" | "cache"
let cursoAbertoRaw = null;              // null (vista de pastas dos cursos) | nome bruto do curso aberto
let filtroUnidadeCurricular = "TODAS";   // "NENHUM" | "TODAS" | chave da unidade curricular

const API_TRABALHOS_URL = "https://api-cienciasexactas.vercel.app/api/trabalhos";
const RAW_GITHUB_BASE = "https://raw.githubusercontent.com/cienciasexactas/cienciasexactas.github.io/main/";

const TTL_TRABALHOS_MS = 3 * 60 * 1000; // 3 minutos de validade do cache da árvore
const TIMEOUT_TRABALHOS_MS = 8000;     // 8 segundos de timeout para o fetch

const NOMES_CURSOS = {
  "biologia-enfermagem": "Licenciatura em Biologia / Enfermagem",
  "matematica": "Licenciatura em Matemática",
  "economia-gestao": "Licenciatura em Economia / Gestão",
  "agronomia": "Licenciatura em Agronomia",
  "turismo": "Licenciatura em Turismo",
  "contabilidade": "Licenciatura em Contabilidade",
  "ensino-basico": "Licenciatura em Ensino Básico / Infância"
};

const PREFIXOS_MODELO = ["Modelo_", "Template_", "Enunciado_", "Ficha_", "Lista_", "Base_", "Dados_"];

async function fetchTrabalhosComTimeout(url, options = {}, timeoutMs = TIMEOUT_TRABALHOS_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function obterContainerTrabalhos() {
  return (
    document.getElementById("testes-e-exames") ||
    document.getElementById("lista-trabalhos-container") ||
    document.getElementById("trabalhos-lista") ||
    document.getElementById("lista-colaborativos-container") ||
    document.getElementById("lista-grupo-container")
  );
}

function normalizarChave(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatarNomeUnidadeOuPasta(nomeRaw) {
  return String(nomeRaw || "")
    .replace(/_/g, " ")
    .trim();
}

function formatarNomeCurso(nomePastaCurso) {
  const chave = normalizarChave(nomePastaCurso);
  if (NOMES_CURSOS[chave]) {
    return NOMES_CURSOS[chave];
  }
  return formatarNomeUnidadeOuPasta(nomePastaCurso);
}

function codificarCaminhoRaw(caminho) {
  return String(caminho || "")
    .split("/")
    .filter(Boolean)
    .map(seg => encodeURIComponent(seg))
    .join("/");
}

function escaparAtributoHtml(valor) {
  return String(valor || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatarTamanhoArquivo(bytes) {
  if (typeof formatarTamanho === "function") return formatarTamanho(bytes);
  const num = Number(bytes || 0);
  if (!num) return "0 Bytes";
  const k = 1024;
  const unidades = ["Bytes", "KB", "MB", "GB"];
  const idx = Math.floor(Math.log(num) / Math.log(k));
  return parseFloat((num / Math.pow(k, idx)).toFixed(2)) + " " + unidades[idx];
}

// ----------------------------------------------------------------------------
// CACHE LOCAL E MANIFESTO DE DATAS DE ÚLTIMA MODIFICAÇÃO POR FICHEIRO
// ----------------------------------------------------------------------------
function lerMapaDatasLocalStorage() {
  try {
    const raw = localStorage.getItem(CHAVE_CACHE_DATAS_FICHEIROS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function guardarMapaDatasLocalStorage(mapa) {
  try {
    localStorage.setItem(CHAVE_CACHE_DATAS_FICHEIROS, JSON.stringify(mapa));
  } catch (_) { }
}

async function carregarMapaDatasFicheiros(forcarAtualizacao = false) {
  try {
    const sufixo = forcarAtualizacao ? `?t=${Date.now()}` : "";
    const url = `${RAW_GITHUB_BASE}${codificarCaminhoRaw(CAMINHO_RAIZ_TRABALHO)}/datas-ficheiros.json${sufixo}`;
    const resp = await fetchTrabalhosComTimeout(url, { cache: forcarAtualizacao ? "no-store" : "default" }, TIMEOUT_TRABALHOS_MS);
    if (resp.ok) {
      const json = await resp.json().catch(() => null);
      if (json && typeof json === "object") {
        mapaDatasFicheiros = json;
        return;
      }
    }
  } catch (_) {
    // Se não existir datas-ficheiros.json, mantém o mapa atual / dados da API
  }
}

function obterChaveVersaoFicheiro(item) {
  const caminho = String(item?.path || item?.name || "");
  const versao = item?.sha || String(item?.size ?? "");
  return `${caminho}::${versao}`;
}

function normalizarDataIsoValida(dataCandidata) {
  if (!dataCandidata) return null;
  const d = new Date(dataCandidata);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function sincronizarDatasFicheirosNaArvore(arvore) {
  if (!arvore || !Array.isArray(arvore.children)) return arvore;

  const mapaCache = lerMapaDatasLocalStorage();
  let alterouMapa = false;

  function processarNo(no) {
    if (!no) return;
    if (no.type === "file") {
      const caminho = String(no.path || "");
      const chaveVersao = obterChaveVersaoFicheiro(no);
      const dataManifesto = caminho && mapaDatasFicheiros[caminho]
        ? normalizarDataIsoValida(mapaDatasFicheiros[caminho])
        : null;
      const dataApi = normalizarDataIsoValida(no.data);

      const dataResolvida = dataManifesto || (chaveVersao && mapaCache[chaveVersao]) || dataApi;

      if (dataResolvida) {
        no.data = dataResolvida;
        if (chaveVersao && mapaCache[chaveVersao] !== dataResolvida) {
          mapaCache[chaveVersao] = dataResolvida;
          alterouMapa = true;
        }
      }
    }

    if (Array.isArray(no.children)) {
      for (const filho of no.children) {
        processarNo(filho);
      }
    }
  }

  processarNo(arvore);

  if (alterouMapa) {
    guardarMapaDatasLocalStorage(mapaCache);
  }

  return arvore;
}

/**
 * Determina o ano letivo a partir da data da última modificação do ficheiro.
 * Ex.: Outubro 2025 a Julho 2026 -> "2025/2026".
 */
function obterPeriodoAnoLectivo(dataObj) {
  const ano = dataObj.getFullYear();
  const mes = dataObj.getMonth() + 1; // 1 = Jan .. 12 = Dez
  if (mes >= 8) {
    return `${ano}/${ano + 1}`;
  }
  return `${ano - 1}/${ano}`;
}

/**
 * Formata a data da última modificação no padrão:
 * "<ano_letivo> - dd/mmm" (sem hora).
 */
function formatarDataArquivo(dataStr) {
  if (!dataStr) return "N/A";
  const d = new Date(dataStr);
  if (Number.isNaN(d.getTime())) return "N/A";

  const mesesAbrev = [
    "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
    "Jul", "Ago", "Set", "Out", "Nov", "Dez"
  ];

  const dia = String(d.getDate()).padStart(2, "0");
  const mes = mesesAbrev[d.getMonth()];
  const periodo = obterPeriodoAnoLectivo(d);

  return `${periodo} - ${dia}/${mes}`;
}

function ordenarFicheirosTabela(lista) {
  if (typeof ordenarFicheiros === "function") return ordenarFicheiros([...lista]);
  return [...lista].sort((a, b) => {
    const aMod = PREFIXOS_MODELO.some(p => a.name && a.name.startsWith(p));
    const bMod = PREFIXOS_MODELO.some(p => b.name && b.name.startsWith(p));
    if (aMod && !bMod) return -1;
    if (!aMod && bMod) return 1;
    const tA = a.data ? new Date(a.data).getTime() : 0;
    const tB = b.data ? new Date(b.data).getTime() : 0;
    return tB - tA;
  });
}

function guardarCacheTrabalho(dados) {
  const payload = JSON.stringify({ timestamp: Date.now(), dados });
  try { localStorage.setItem(`trabalhos_cache_${CHAVE_CACHE_TRABALHO}`, payload); } catch (_) { }
  try { sessionStorage.setItem(`trabalhos_sess_${CHAVE_CACHE_TRABALHO}`, payload); } catch (_) { }
}

function lerCacheTrabalho(apenasValidos = false, ttlMs = TTL_TRABALHOS_MS) {
  for (const ler of [
    () => { try { return localStorage.getItem(`trabalhos_cache_${CHAVE_CACHE_TRABALHO}`); } catch (_) { return null; } },
    () => { try { return sessionStorage.getItem(`trabalhos_sess_${CHAVE_CACHE_TRABALHO}`); } catch (_) { return null; } }
  ]) {
    const raw = ler();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.dados) continue;
      if (apenasValidos) {
        const ts = Number(parsed.timestamp || 0);
        if (!ts || (Date.now() - ts) > ttlMs) continue;
      }
      return sincronizarDatasFicheirosNaArvore(parsed.dados);
    } catch (_) { }
  }
  return null;
}

function limparCacheTrabalho() {
  mapaDatasFicheiros = {};
  try { localStorage.removeItem(`trabalhos_cache_${CHAVE_CACHE_TRABALHO}`); } catch (_) { }
  try { sessionStorage.removeItem(`trabalhos_sess_${CHAVE_CACHE_TRABALHO}`); } catch (_) { }
  try { localStorage.removeItem(CHAVE_CACHE_DATAS_FICHEIROS); } catch (_) { }
}

function coletarFicheirosRecursivos(no) {
  const resultado = [];
  if (!no || !Array.isArray(no.children)) return resultado;

  for (const filho of no.children) {
    if (!filho.name || filho.name.startsWith(".")) continue;
    if (filho.type === "file") {
      resultado.push(filho);
    } else if (filho.type === "dir") {
      resultado.push(...coletarFicheirosRecursivos(filho));
    }
  }
  return resultado;
}

function extrairCursosOrdenados(arvore) {
  const cursosNos = Array.isArray(arvore?.children)
    ? arvore.children.filter(n => n.type === "dir" && n.name && !n.name.startsWith("."))
    : [];

  const mapaCursos = new Map();

  for (const noCurso of cursosNos) {
    const cursoNome = formatarNomeCurso(noCurso.name);
    const cursoChave = normalizarChave(noCurso.name);

    if (!mapaCursos.has(noCurso.name)) {
      mapaCursos.set(noCurso.name, {
        cursoRaw: noCurso.name,
        cursoChave,
        cursoNome,
        tabelas: []
      });
    }

    const entradaCurso = mapaCursos.get(noCurso.name);
    const anosNos = Array.isArray(noCurso.children)
      ? noCurso.children.filter(n => n.type === "dir" && n.name && !n.name.startsWith("."))
      : [];

    const ficheirosDiretosNoCurso = (noCurso.children || []).filter(
      item => item.type === "file" && item.name && !item.name.startsWith(".")
    );

    if (ficheirosDiretosNoCurso.length > 0) {
      const unidadeNome = formatarNomeUnidadeOuPasta(noCurso.name);
      entradaCurso.tabelas.push({
        unidadeChave: normalizarChave(unidadeNome),
        unidadeNome,
        ficheiros: ordenarFicheirosTabela(ficheirosDiretosNoCurso)
      });
    }

    for (const noAno of anosNos) {
      const subpastas = (noAno.children || []).filter(
        item => item.type === "dir" && item.name && !item.name.startsWith(".")
      );
      const ficheirosDiretos = (noAno.children || []).filter(
        item => item.type === "file" && item.name && !item.name.startsWith(".")
      );

      for (const noUc of subpastas) {
        const unidadeNome = formatarNomeUnidadeOuPasta(noUc.name);
        entradaCurso.tabelas.push({
          unidadeChave: normalizarChave(unidadeNome),
          unidadeNome,
          ficheiros: ordenarFicheirosTabela(coletarFicheirosRecursivos(noUc))
        });
      }

      if (ficheirosDiretos.length > 0) {
        const unidadeNome = formatarNomeUnidadeOuPasta(noAno.name);
        entradaCurso.tabelas.push({
          unidadeChave: normalizarChave(unidadeNome),
          unidadeNome,
          ficheiros: ordenarFicheirosTabela(ficheirosDiretos)
        });
      }
    }

    entradaCurso.tabelas.sort((a, b) =>
      a.unidadeNome.localeCompare(b.unidadeNome, "pt", { sensitivity: "base" })
    );
  }

  return Array.from(mapaCursos.values()).sort((a, b) =>
    a.cursoNome.localeCompare(b.cursoNome, "pt", { sensitivity: "base" })
  );
}

function renderizarTabelaUnidadeCurricularHtml(unidadeNome, ficheiros) {
  let html = `
    <div style="margin-top:4px; margin-bottom:12px;">
      <p style="font-size:1.12rem; margin:2px 0 25px 0; line-height:1.25;">
        <strong style="color:#333;">Unidade Curricular:</strong> <span style="color: red; font-weight:700;">${escaparAtributoHtml(unidadeNome)}</span>
      </p>
  `;

  if (!ficheiros || ficheiros.length === 0) {
    html += `<p style="color:#666; font-style:italic; margin:2px 0;">Nenhum ficheiro encontrado nesta Unidade Curricular.</p></div>`;
    return html;
  }

  html += `
    <div style="width:100%; overflow-x:auto; -webkit-overflow-scrolling:touch; margin-top:2px;">
      <table style="width:100%; min-width:500px; border-collapse:collapse; display:table !important;">
        <thead>
          <tr style="background-color:#f8f9fa; border-bottom:2px solid #dee2e6; text-align:left;">
            <th style="padding:7px 10px; width:60%; white-space:nowrap;">Nome / Referência</th>
            <th style="padding:7px 10px; width:20%; white-space:nowrap;">Data de Envio</th>
            <th style="padding:7px 10px; width:20%; white-space:nowrap;">Tamanho</th>
          </tr>
        </thead>
        <tbody>
  `;

  for (const item of ficheiros) {
    const isModelo = PREFIXOS_MODELO.some(p => item.name && item.name.startsWith(p));
    const urlItem = item.url || (RAW_GITHUB_BASE + codificarCaminhoRaw(item.path));
    const tituloAttr = escaparAtributoHtml(item.name || "Documento");
    const hrefAttr = escaparAtributoHtml(urlItem);

    const colNome = isModelo
      ? `<span style="background:#e2f0d9; color:#385723; padding:2px 6px; border-radius:4px; font-size:0.85em; font-weight:bold; margin-right:6px;">Modelo</span> <a href="${hrefAttr}" class="embed-link" data-title="${tituloAttr}" target="_blank" rel="noopener noreferrer" style="color:#0066cc; font-weight:bold; text-decoration:underline;">${escaparAtributoHtml(item.name)}</a>`
      : `<a href="${hrefAttr}" class="embed-link" data-title="${tituloAttr}" target="_blank" rel="noopener noreferrer" style="color:#0066cc; text-decoration:underline;">${escaparAtributoHtml(item.name)}</a>`;

    html += `
      <tr style="border-bottom:1px solid #e9ecef;">
        <td style="padding:7px 10px; word-break:break-word;">${colNome}</td>
        <td style="padding:7px 10px; color:#555; white-space:nowrap;">${isModelo ? "Ficheiro de Apoio" : formatarDataArquivo(item.data)}</td>
        <td style="padding:7px 10px; color:#555; white-space:nowrap;">${formatarTamanhoArquivo(item.size)}</td>
      </tr>
    `;
  }

  html += `</tbody></table></div></div>`;
  return html;
}

function renderizarSeletorUnidadesCurricularesHtml(tabelas) {
  const opcoes = [
    `<option value="NENHUM" ${filtroUnidadeCurricular === "NENHUM" ? "selected" : ""}>Nenhum</option>`,
    `<option value="TODAS" ${filtroUnidadeCurricular === "TODAS" ? "selected" : ""}>Todas</option>`
  ];

  for (const tabela of tabelas) {
    const valorOpcao = tabela.unidadeChave || tabela.unidadeNome;
    const valAttr = escaparAtributoHtml(valorOpcao);
    const selAttr = filtroUnidadeCurricular === valorOpcao ? "selected" : "";
    opcoes.push(
      `<option value="${valAttr}" ${selAttr}>${escaparAtributoHtml(tabela.unidadeNome)}</option>`
    );
  }

  return `
    <select id="seletor-unidade-curricular"
            onchange="selecionarUnidadeCurricular(this.value)"
            aria-label="Selecionar Unidade Curricular"
            style="min-width:210px; max-width:320px; padding:8px 14px; font-size:0.98rem; color:#111; background-color:#fff; border:2px solid #cbd5e1; border-radius:12px; outline:none; cursor:pointer; box-shadow:0 1px 2px rgba(0,0,0,0.04);">
      ${opcoes.join("")}
    </select>
  `;
}

function renderizarDetalheCursoHtml(curso) {
  const temTabelas = Array.isArray(curso.tabelas) && curso.tabelas.length > 0;
  let seletorHtml = "";

  if (temTabelas) {
    const chavesValidas = new Set([
      "NENHUM",
      "TODAS",
      ...curso.tabelas.map(t => t.unidadeChave || t.unidadeNome)
    ]);
    if (!chavesValidas.has(filtroUnidadeCurricular)) {
      filtroUnidadeCurricular = "TODAS";
    }
    seletorHtml = renderizarSeletorUnidadesCurricularesHtml(curso.tabelas);
  }

  let html = `
    <button type="button" onclick="voltarParaPastasCursos()"
            style="margin-top:0; margin-bottom:6px; padding:5px 10px; background:#6c757d; color:white; border:none; border-radius:4px; cursor:pointer; line-height:1.2;">
      ← Voltar às Pastas
    </button>
    <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; margin-top:2px; margin-bottom:8px; border-bottom:2px solid #d90429; padding-bottom:6px;">
      <h3 style="color:#0d3b66; font-size:1.3rem; margin:0; line-height:1.25;">
        Curso: ${escaparAtributoHtml(curso.cursoNome)}
      </h3>
      ${seletorHtml}
    </div>
  `;

  if (!temTabelas) {
    html += `<p style="color:#666; font-style:italic; margin-top:4px;">Nenhuma Unidade Curricular encontrada neste curso.</p>`;
    return html;
  }

  if (filtroUnidadeCurricular === "NENHUM") {
    html += `<p style="color:#666; font-style:italic; margin-top:6px;">Nenhuma Unidade Curricular selecionada.</p>`;
    return html;
  }

  const tabelasFiltradas = filtroUnidadeCurricular === "TODAS"
    ? curso.tabelas
    : curso.tabelas.filter(t => (t.unidadeChave || t.unidadeNome) === filtroUnidadeCurricular);

  for (const tabela of tabelasFiltradas) {
    html += renderizarTabelaUnidadeCurricularHtml(
      tabela.unidadeNome,
      tabela.ficheiros
    );
  }

  return html;
}

async function carregarArvoreTrabalhos(forcarAtualizacao = false) {
  const container = obterContainerTrabalhos();
  if (!container) return;

  await carregarMapaDatasFicheiros(forcarAtualizacao);

  if (!forcarAtualizacao) {
    const cacheValido = lerCacheTrabalho(true, TTL_TRABALHOS_MS);
    if (cacheValido) {
      arvoreCompleta = cacheValido;
      origemDadosAtual = "cache";
      renderizarExploradorTrabalhos();
      return;
    }
  }

  container.innerHTML = `<p style="color:#555; padding:8px 0;">A carregar cursos de <b>${escaparAtributoHtml(CAMINHO_RAIZ_TRABALHO)}</b> no GitHub...</p>`;

  try {
    const url = `${API_TRABALHOS_URL}?caminho=${encodeURIComponent(CAMINHO_RAIZ_TRABALHO)}${forcarAtualizacao ? "&t=" + Date.now() : ""}`;
    const resp = await fetchTrabalhosComTimeout(url, {}, TIMEOUT_TRABALHOS_MS);
    const dados = await resp.json().catch(() => ({}));

    if (!resp.ok) {
      throw new Error(dados.error || `Erro HTTP ${resp.status}`);
    }

    arvoreCompleta = sincronizarDatasFicheirosNaArvore(dados);
    origemDadosAtual = "api";
    guardarCacheTrabalho(arvoreCompleta);
    renderizarExploradorTrabalhos();
  } catch (erro) {
    const detalheErro = erro && erro.name === "AbortError"
      ? "Tempo limite excedido (timeout) ao contactar o servidor."
      : (erro.message || "Falha na ligação.");

    const cacheFallback = lerCacheTrabalho(false);
    if (cacheFallback) {
      arvoreCompleta = cacheFallback;
      origemDadosAtual = "cache";
      renderizarExploradorTrabalhos(`Fallback de cache: ${detalheErro}`);
      return;
    }

    arvoreCompleta = { path: CAMINHO_RAIZ_TRABALHO, type: "dir", children: [] };
    origemDadosAtual = "api";
    renderizarExploradorTrabalhos(detalheErro);
  }
}

function renderizarExploradorTrabalhos(avisoErro = "") {
  const container = obterContainerTrabalhos();
  if (!container) return;

  let html = "";

  if (origemDadosAtual === "cache") {
    html += `
      <div style="padding:5px 10px; margin-bottom:8px; background:#fffbeb; border:1px solid #fcd34d; color:#92400e; border-radius:6px; font-size:0.88rem;">
        💾 <b>Cache ativa:</b> A mostrar a estrutura guardada do GitHub.${avisoErro ? ` (${avisoErro})` : ""}
        <button type="button" onclick="forcarRecargaTrabalhos()" style="margin-left:8px; padding:2px 8px; cursor:pointer;">Atualizar</button>
      </div>
    `;
  } else if (avisoErro) {
    html += `
      <div style="padding:5px 10px; margin-bottom:8px; background:#fef2f2; border:1px solid #fca5a5; color:#991b1b; border-radius:6px; font-size:0.88rem;">
        ⚠️ ${avisoErro}
        <button type="button" onclick="forcarRecargaTrabalhos()" style="margin-left:8px; padding:2px 8px; cursor:pointer;">Tentar novamente</button>
      </div>
    `;
  }

  const cursos = extrairCursosOrdenados(arvoreCompleta);

  if (cursos.length === 0) {
    html += `<p style="color:#666; font-style:italic; margin-top:8px;">Nenhum curso encontrado em <strong>${escaparAtributoHtml(CAMINHO_RAIZ_TRABALHO)}</strong> no GitHub.</p>`;
    container.innerHTML = html;
    return;
  }

  if (cursoAbertoRaw) {
    const cursoEncontrado = cursos.find(c => c.cursoRaw === cursoAbertoRaw);
    if (cursoEncontrado) {
      html += renderizarDetalheCursoHtml(cursoEncontrado);
      container.innerHTML = html;
      return;
    }
    cursoAbertoRaw = null;
  }

  html += `
    <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:12px; margin-top:4px;">
  `;

  for (const curso of cursos) {
    html += `
      <div onclick="abrirPastaCurso('${escaparAtributoHtml(curso.cursoRaw)}')"
           onmouseover="this.style.background='#e2e6ea'"
           onmouseout="this.style.background='#f8f9fa'"
           style="background:#f8f9fa; border:1px solid #ced4da; padding:14px 12px; border-radius:8px; cursor:pointer; text-align:center; transition:background 0.2s; display:flex; flex-direction:column; align-items:center; justify-content:center;">
        <div style="font-size:2rem; margin-bottom:6px; line-height:1;">📁</div>
        <div style="color:#0d3b66; margin:0; font-size:1rem; font-weight:bold;">${escaparAtributoHtml(curso.cursoNome)}</div>
      </div>
    `;
  }

  html += `</div>`;
  container.innerHTML = html;
}

window.selecionarUnidadeCurricular = function (valor) {
  filtroUnidadeCurricular = valor || "TODAS";
  renderizarExploradorTrabalhos();
};

window.abrirPastaCurso = function (cursoRaw) {
  if (!cursoRaw) return;
  cursoAbertoRaw = cursoRaw;
  filtroUnidadeCurricular = "TODAS";
  renderizarExploradorTrabalhos();
};

window.voltarParaPastasCursos = function () {
  cursoAbertoRaw = null;
  filtroUnidadeCurricular = "TODAS";
  renderizarExploradorTrabalhos();
};

window.forcarRecargaTrabalhos = function () {
  limparCacheTrabalho();
  carregarArvoreTrabalhos(true);
};

window.inicializarTrabalhos = function () {
  cursoAbertoRaw = null;
  filtroUnidadeCurricular = "TODAS";
  carregarArvoreTrabalhos(false);
};

document.addEventListener("DOMContentLoaded", () => {
  if (obterContainerTrabalhos()) {
    carregarArvoreTrabalhos(false);
  }
});