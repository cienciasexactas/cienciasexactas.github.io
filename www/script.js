// ============================================================================
// 1. UTILITÁRIOS & OTIMIZAÇÕES DE DESEMPENHO (COM CACHE TTL, TIMEOUT E FALLBACK)
// ============================================================================

const TTL_SCRIPT_LISTAR_MS = 3 * 60 * 1000; // 3 minutos de validade em cache para listagens
const TIMEOUT_SCRIPT_FETCH_MS = 8000;     // 8 segundos de timeout por pedido
const RAW_GITHUB_UPLOADS_BASE = 'https://raw.githubusercontent.com/cienciasexactas/cienciasexactas.github.io/main/';

function lerCacheScript(chave, ttlMs = TTL_SCRIPT_LISTAR_MS) {
  try {
    const raw = localStorage.getItem(chave) || sessionStorage.getItem(chave);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('dados' in parsed)) return null;
    const ts = Number(parsed.ts || 0);
    return {
      dados: parsed.dados,
      ts,
      valido: ts > 0 && (Date.now() - ts) <= ttlMs
    };
  } catch (e) {
    return null;
  }
}

function guardarCacheScript(chave, dados) {
  const envelope = JSON.stringify({ ts: Date.now(), dados });
  try { localStorage.setItem(chave, envelope); } catch (e) { }
  try { sessionStorage.setItem(chave, envelope); } catch (e) { }
}

function invalidarCacheListarScript() {
  try {
    const prefixo = 'script_listar_ttl_';
    [localStorage, sessionStorage].forEach(store => {
      const chaves = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && k.startsWith(prefixo)) chaves.push(k);
      }
      chaves.forEach(k => store.removeItem(k));
    });
  } catch (e) { }
}

async function fetchScriptComTimeout(url, options = {}, timeoutMs = TIMEOUT_SCRIPT_FETCH_MS) {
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

async function listarComCacheEFallback(cursoParam, forcarRede = false) {
  const chave = `script_listar_ttl_${encodeURIComponent(cursoParam)}`;
  const cached = lerCacheScript(chave, TTL_SCRIPT_LISTAR_MS);

  if (!forcarRede && cached && cached.valido && cached.dados) {
    return { dados: cached.dados, deCache: true, erro: null };
  }

  // Tenta primeiro o índice JSON estático quando não é forçada a rede
  if (!forcarRede) {
    try {
      const respIndice = await fetchScriptComTimeout('dados/indice-conteudos.json', {}, TIMEOUT_SCRIPT_FETCH_MS);
      if (respIndice.ok) {
        const indice = await respIndice.json();
        const dadosDoIndice = extrairDadosCursoDoIndice(indice, cursoParam);
        if (dadosDoIndice) {
          guardarCacheScript(chave, dadosDoIndice);
          return { dados: dadosDoIndice, deCache: false, erro: null };
        }
      }
    } catch (_) { }
  }

  const url = `https://backend-upload-sooty.vercel.app/api/listar?curso=${encodeURIComponent(cursoParam)}`;
  try {
    const resposta = await fetchScriptComTimeout(url, {}, TIMEOUT_SCRIPT_FETCH_MS);
    if (!resposta.ok) {
      throw new Error(`HTTP ${resposta.status}`);
    }
    const dados = await resposta.json();
    guardarCacheScript(chave, dados);
    return { dados, deCache: false, erro: null };
  } catch (erro) {
    if (cached && cached.dados) {
      return { dados: cached.dados, deCache: true, erro };
    }
    return { dados: null, deCache: false, erro };
  }
}

function exibirAvisoFallbackScript(container, mensagem = '') {
  if (!container) return;
  let aviso = container.querySelector('.aviso-fallback-script');
  if (!mensagem) {
    if (aviso) aviso.remove();
    return;
  }
  if (!aviso) {
    aviso = document.createElement('div');
    aviso.className = 'aviso-fallback-script';
    aviso.style.cssText = 'margin:10px 0;padding:8px 12px;border-radius:6px;background:#fff8e1;color:#664d03;border:1px solid #ffecb5;font-size:0.9rem;';
    container.prepend(aviso);
  }
  aviso.textContent = mensagem;
}

async function mapLimitScript(items, limite, fn) {
  const resultados = new Array(items.length);
  let indiceAtual = 0;

  async function worker() {
    while (indiceAtual < items.length) {
      const idx = indiceAtual++;
      resultados[idx] = await fn(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limite, items.length) }, worker);
  await Promise.all(workers);
  return resultados;
}

/**
 * Função de Debounce para limitar a frequência de execução de funções de alto custo (ex: resize).
 * @param {Function} func - Função a ser executada.
 * @param {number} wait - Tempo de espera em milissegundos.
 */
function debounce(func, wait = 150) {
  let timeout;
  return function (...args) {
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(this, args), wait);
  };
}

// Detetor prático de dispositivos móveis global
const isMobile = () => window.innerWidth <= 768;


// ============================================================================
// 2. AJUSTE RESPONSIVO E NUMERAÇÃO DE EQUAÇÕES MATEMÁTICAS (MATHJAX)
// ============================================================================

// Injeta estilos CSS para alinhamento e formato do rótulo da equação
const estiloMathJax = document.createElement('style');
estiloMathJax.innerHTML = `
  /* Container da equação com flexbox para colocar a fórmula no centro e o rótulo à direita */
  .equacao {
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    width: 100% !important;
    margin: 1em 0 !important;
    gap: 8px !important; /* <--- GARANTE ESPAÇO MÍNIMO EM TELAS PEQUENAS */
  }

  /* Garante centralização da fórmula matemática */
  .equacao mjx-container[display="true"] {
    display: inline-block !important;
    font-size: 100% !important;
    margin: 0 auto !important;
    text-align: center !important;
    /* Propriedades de rolagem e overflow: */
    overflow-x: auto !important;
    overflow-y: hidden !important;
    webkit-overflow-scrolling: touch;
  }

  mjx-container:not([display="true"]) {
    font-size: 100% !important;
    display: inline !important;
  }

  mjx-container[display="true"] > mjx-math {
    display: inline-block !important;
    transition: transform 0.2s ease;
  }

  /* Estilização do rótulo numérico à direita */
  .rotulo-equacao {
    font-weight: normal;
    color: #004085;
    margin-left: auto;
    white-space: nowrap;
    margin-left: 7px; /* <--- DÁ UMA DISTÂNCIA MÍNIMA SEGURA */
  }
`;
document.head.appendChild(estiloMathJax);

/**
 * Deteta e reduz equações em bloco que excedem a largura disponível do ecrã.
 */
function ajustarEquacoesLongas() {
  const equacoes = document.querySelectorAll('mjx-container[display="true"]');

  equacoes.forEach(eq => {
    const mathElem = eq.querySelector('mjx-math');
    if (!mathElem) return;

    // Reseta transformações anteriores para medição precisa
    mathElem.style.transform = 'none';
    mathElem.style.transformOrigin = 'center center';

    const larguraContainer = eq.clientWidth;
    const larguraEquacao = mathElem.scrollWidth;

    // Se a equação for mais larga que o container, escala até ao limite de 0.88 (-12%)
    if (larguraEquacao > larguraContainer && larguraContainer > 0) {
      const escalaNecessaria = larguraContainer / larguraEquacao;
      const escalaFinal = Math.max(escalaNecessaria, 1);

      mathElem.style.transform = `scale(${escalaFinal})`;
      eq.style.overflowX = 'auto';
      eq.style.overflowY = 'hidden';
    } else {
      eq.style.overflowX = 'visible';
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.texto-livreAuto').forEach(el => {
    const blocos = el.innerHTML.trim().split(/\n\s*\n/);

    // Se o bloco estiver vazio (extra Enters), insere &nbsp; para forçar a linha
    el.innerHTML = blocos.map(b => `<p>${b.trim() || '&nbsp;'}</p>`).join('');
  });
});

/**
 * AUTOMAÇÃO DE NUMERAÇÃO, LINKS E JANELA MODAL
 */

// Injeta o HTML do Modal automaticamente no corpo da página
function injetarModalSeNaoExistir() {
  if (document.getElementById('modal-referencia')) return;

  const modalHTML = `
    <div id="modal-referencia" class="modal-overlay" aria-hidden="true">
      <div class="modal-conteudo">
        <button class="modal-fechar" id="fechar-modal">&times;</button>
        <div id="modal-corpo"></div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', modalHTML);
}

// Numera elementos e preenche os links <a> automaticamente
function atualizarNumeracaoElinks(capituloForcado) {
  injetarModalSeNaoExistir();

  // 1. Procura em TODAS as seções da página, não apenas na ativa
  const seccoes = document.querySelectorAll('.conteudo-seccao');

  // Caso não use a classe .conteudo-seccao, usa o body como fallback
  const listaSeccoes = seccoes.length > 0 ? seccoes : [document.body];

  const tipos = [
    { seletor: '.rotulo-equacao', formatoLegenda: (c, i) => `(${c}.${i})`, formatoLink: (c, i) => `Equação (${c}.${i})` },
    { seletor: '.rotulo-tabela', formatoLegenda: (c, i) => `Tabela ${c}.${i}`, formatoLink: (c, i) => `Tabela ${c}.${i}` },
    { seletor: '.rotulo-grafico', formatoLegenda: (c, i) => `Gráfico ${c}.${i}`, formatoLink: (c, i) => `Gráfico ${c}.${i}` },
    { seletor: '.rotulo-figura', formatoLegenda: (c, i) => `Figura ${c}.${i}`, formatoLink: (c, i) => `Figura ${c}.${i}` },
    /* NOVOS ELEMENTOS ADICIONADOS AO ARRAY */
    { seletor: '.rotulo-exemplo', formatoLegenda: (c, i) => `Exemplo ${c}.${i}`, formatoLink: (c, i) => `Exemplo ${c}.${i}` },
    { seletor: '.rotulo-exercicio', formatoLegenda: (c, i) => `Exercício ${c}.${i}`, formatoLink: (c, i) => `Exercício ${c}.${i}` }
  ];

  listaSeccoes.forEach(seccao => {
    let numCapitulo = capituloForcado ||
      seccao.getAttribute('data-capitulo') ||
      seccao.getAttribute('data-seccao') ||
      (seccao.id ? (seccao.id.match(/\d+/) || ['1'])[0] : '1');

    tipos.forEach(({ seletor, formatoLegenda, formatoLink }) => {
      const rotulos = seccao.querySelectorAll(seletor);

      rotulos.forEach((el, index) => {
        const numIndice = index + 1;
        const textoLegenda = formatoLegenda(numCapitulo, numIndice);
        const textoLink = formatoLink(numCapitulo, numIndice);

        // Preenche a legenda da tabela/equação
        el.textContent = textoLegenda;

        // Procura o container com ID
        const elementoPai = el.closest('table, figure, .equacao, .bloco-exemplo, .bloco-exercicio,[id]');
        if (elementoPai && elementoPai.id) {
          const idTarget = elementoPai.id;

          // Atualiza TODOS os links do site inteiro que apontam para este ID
          const linksRef = document.querySelectorAll(`a[href="#${idTarget}"]`);
          linksRef.forEach(link => {
            link.classList.add('link-referencia');
            link.setAttribute('data-ref', idTarget);
            link.textContent = textoLink; // Injeta o texto "Tabela X.Y"
          });
        }
      });
    });
  });
}

// Configuração Global de Cliques
document.addEventListener('DOMContentLoaded', () => {
  atualizarNumeracaoElinks();

  // Usa delegação de eventos para capturar qualquer link apontando para ID
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;

    const href = link.getAttribute('href');
    if (!href || href === '#' || href.length <= 1) return;

    const idTarget = link.getAttribute('data-ref') || href.substring(1);
    const elementoOriginal = document.getElementById(idTarget);

    if (elementoOriginal) {
      e.preventDefault();

      const modal = document.getElementById('modal-referencia');
      const modalCorpo = document.getElementById('modal-corpo');

      if (modal && modalCorpo) {
        // Clona o elemento
        const clone = elementoOriginal.cloneNode(true);

        // Força a exibição do clone caso a tabela/figura esteja numa seção com display:none
        clone.style.display = 'block';
        clone.style.visibility = 'visible';
        clone.style.opacity = '1';

        modalCorpo.innerHTML = '';
        modalCorpo.appendChild(clone);

        modal.classList.add('ativo');

        // Re-processa equações MathJax dentro da janela sobreposta
        if (window.MathJax && MathJax.typesetPromise) {
          MathJax.typesetPromise([modalCorpo]);
        }
      }
    }
  });

  // Evento para fechar o Modal
  document.addEventListener('click', (e) => {
    const modal = document.getElementById('modal-referencia');
    if (!modal) return;

    if (e.target.id === 'fechar-modal' || e.target === modal) {
      modal.classList.remove('ativo');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      // Fecha o Modal de Referências internas (#)
      const modalRef = document.getElementById('modal-referencia');
      if (modalRef) modalRef.classList.remove('ativo');

      // Fecha o Modal de Documentos (PDF)
      const modalPdf = document.getElementById('pdf-preview-modal');
      if (modalPdf) {
        if (modalPdf._previewBlobUrl) {
          URL.revokeObjectURL(modalPdf._previewBlobUrl);
          modalPdf._previewBlobUrl = null;
        }
        modalPdf.style.display = 'none';
        const iframe = document.getElementById('pdf-modal-iframe') || document.getElementById('modal-iframe');
        if (iframe) iframe.src = '';
        const bodyContent = document.getElementById('pdf-modal-body-content');
        if (bodyContent) bodyContent.innerHTML = '';
      }
    }
  });

});


function atualizarNumeracaoEquacoes(capituloForcado) {
  const seccaoAtiva = document.querySelector('.conteudo-seccao.ativo') || document.body;

  let numCapitulo = capituloForcado;
  if (!numCapitulo) {
    numCapitulo = seccaoAtiva.getAttribute('data-capitulo') ||
      seccaoAtiva.getAttribute('data-seccao') ||
      (seccaoAtiva.id ? (seccaoAtiva.id.match(/\d+/) || ['1'])[0] : '1');
  }

  const rotulos = seccaoAtiva.querySelectorAll('.rotulo-equacao');
  rotulos.forEach((el, index) => {
    // Insere apenas o número entre parênteses, sem texto prévio
    el.textContent = `(${numCapitulo}.${index + 1})`;
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.texto-livreAuto').forEach(el => {
    const blocos = el.innerHTML.trim().split(/\n\s*\n/);
    el.innerHTML = blocos.map(b => `<p>${b.trim() || '&nbsp;'}</p>`).join('');
  });
});

// Configuração Global do MathJax v3
window.MathJax = {
  loader: {
    load: ['[tex]/boldsymbol']
  },
  tex: {
    packages: { '[+]': ['boldsymbol'] },
    inlineMath: [['$', '$'], ['\\(', '\\)']],
    displayMath: [['$$', '$$'], ['\\[', '\\]']],
    processEscapes: true
  },
  options: {
    skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code'],
    enableMenu: false
  },
  chtml: {
    displayAlign: 'center',
    matchFontHeight: false
  },
  startup: {
    pageReady: () => {
      return MathJax.startup.defaultPageReady().then(() => {
        ajustarEquacoesLongas();
        atualizarNumeracaoEquacoes();
        atualizarNumeracaoElinks(); // <--- Adicionado aqui
      });
    }
  }
};

/**
 * Re-processa o MathJax dinamicamente após troca de páginas SPA e atualiza a numeração.
 */
function atualizarMathJax(capitulo) {
  if (window.MathJax && window.MathJax.typesetPromise) {
    const seccaoAtiva = document.querySelector('.conteudo-seccao.ativo') || document.body;

    if (MathJax.typesetClear) {
      MathJax.typesetClear([seccaoAtiva]);
    }

    window.MathJax.typesetPromise([seccaoAtiva]).then(() => {
      ajustarEquacoesLongas();
      atualizarNumeracaoEquacoes(capitulo);
      atualizarNumeracaoElinks(); // <--- Adicionado aqui
    });
  }
}

window.addEventListener('resize', debounce(ajustarEquacoesLongas, 150));

// ============================================================================
// 3. SUBSCRISÇÃO DE NEWSLETTER (EMAILJS)
// ============================================================================

// Variável de controlo para evitar envios repetidos
let aEnviar = false;

function subscreverNewsletter(event) {
  event.preventDefault();

  // Garante a inicialização do EmailJS
  if (typeof emailjs !== 'undefined') {
    emailjs.init("_TNiwsLN9rOmsCDwX");
  } else {
    alert("Erro ao carregar o serviço de e-mail. Por favor, recarregue a página.");
    return;
  }

  if (aEnviar) return;

  const emailInput = document.getElementById('newsletter-email');
  // Seleção direta do botão de submissão (evita falhas com event.target)
  const submitBtn = document.querySelector('.newsletter-btn');
  const emailValue = emailInput ? emailInput.value.trim() : '';

  if (!emailValue) return;

  // Ativa o bloqueio e desativa o botão imediatamente
  aEnviar = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'A enviar...'; // Feedback visual opcional
  }

  const templateParams = {
    email: emailValue,
    user_email: emailValue,
    name: 'Assinante'
  };

  emailjs.send('service_s9featq', 'template_iaalz8i', templateParams)
    .then(function () {
      alert(`Obrigado por se inscrever! Enviamos uma confirmação para: ${emailValue}`);
      if (emailInput) emailInput.value = '';
    })
    .catch(function (error) {
      alert('Ocorreu um erro ao subscrever. Por favor, tente novamente.');
      console.error('Erro EmailJS detalhado:', error);
    })
    .finally(function () {
      // Libera o estado do envio e reativa o botão
      aEnviar = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Subscrever';
      }
    });
}

// ============================================================================
// 4. TRADUÇÃO DINÂMICA (GOOGLE TRANSLATE) & IDIOMAS
// ============================================================================
/**
 * Callback de inicialização do widget do Google Translate.
 */
function googleTranslateElementInit() {
  new google.translate.TranslateElement({
    pageLanguage: 'pt',
    autoDisplay: false
  }, 'google_translate_element');
}

const idiomasMaisFalados = [
  { code: "pt", name: "Português" },
  { code: "en", name: "English" },
  { code: "zh-CN", name: "中文 (Mandarim)" },
  { code: "hi", name: "Hindi" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "ar", name: "العربية" },
  { code: "bn", name: "Bengali" },
  { code: "ru", name: "Русский" },
  { code: "ur", name: "Urdu" },
  { code: "id", name: "Bahasa Indonesia" },
  { code: "de", name: "Deutsch" },
  { code: "ja", name: "日本語" },
  { code: "mr", name: "Marathi" },
  { code: "te", name: "Telugu" },
  { code: "tr", name: "Türkçe" },
  { code: "ta", name: "Tamil" },
  { code: "it", name: "Italiano" },
  { code: "vi", name: "Tiếng Việt" },
  { code: "tl", name: "Tagalog" }
];

function popularSelectoresIdioma() {
  // Captura APENAS os elementos <select> que estejam dentro das áreas de idioma
  const selectores = document.querySelectorAll('.lang-selector-desktop select, .lang-selector-mobile select');

  selectores.forEach(select => {
    if (!select) return;

    // Trava de segurança extra para nunca afetar o formulário de upload
    if (select.id === 'select-curso' || select.id === 'select-ano') return;

    select.options.length = 0; // Limpa apenas o seletor de idioma

    idiomasMaisFalados.forEach(idioma => {
      const option = new Option(idioma.name, idioma.code);
      if (idioma.code === 'pt') option.selected = true;
      select.add(option);
    });

    select.onchange = (e) => trocarIdioma(e.target.value);
  });
}

window.trocarIdioma = function (codigoIdioma) {
  // 1. Atualizar seletores na interface
  const selectores = document.querySelectorAll('select:not(.goog-te-combo)');
  selectores.forEach(select => select.value = codigoIdioma);

  // 2. Tratar regresso ao idioma nativo (Português)
  if (codigoIdioma === 'pt') {
    // Limpa o cookie de tradução do Google Translate
    document.cookie = "googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
    document.cookie = "googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; domain=" + window.location.hostname + "; path=/;";

    // Recarrega a página limpa se o Google Translate tiver adulterado o DOM
    const selectGoogle = document.querySelector('.goog-te-combo');
    if (selectGoogle && selectGoogle.value !== 'pt') {
      location.reload();
      return;
    }
  }

  // 3. Disparar evento para o Google Translate
  document.documentElement.lang = codigoIdioma;
  const selectGoogle = document.querySelector('.goog-te-combo');
  if (selectGoogle) {
    selectGoogle.value = codigoIdioma;
    selectGoogle.dispatchEvent(new Event('change'));
  } else {
    setTimeout(() => trocarIdioma(codigoIdioma), 300);
  }
};

// ============================================================================
// 5. MODAL DE VISUALIZAÇÃO DE DOCUMENTOS (PDF / PREVIEW) - ISOLADO
// ============================================================================
function extrairExtensaoDocumento(urlStr, tituloStr) {
  const deUrl = String(urlStr || '').split('?')[0].split('#')[0].split('.').pop().toLowerCase();
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt'].includes(deUrl)) {
    return deUrl;
  }
  const deTitulo = String(tituloStr || '').split('?')[0].split('#')[0].split('.').pop().toLowerCase();
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt'].includes(deTitulo)) {
    return deTitulo;
  }
  return deUrl;
}

function decodificarTotalmente(valor) {
  let atual = String(valor || '');
  for (let i = 0; i < 6; i++) {
    try {
      const decodificado = decodeURIComponent(atual);
      if (decodificado === atual) break;
      atual = decodificado;
    } catch (_) {
      break;
    }
  }
  return atual;
}

function normalizarSegmentoUrl(seg) {
  return encodeURIComponent(decodificarTotalmente(seg));
}

function codificarCaminhoDocumento(caminho) {
  return decodificarTotalmente(caminho)
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map(normalizarSegmentoUrl)
    .join('/');
}

function resolverUrlDocumento(docUrl) {
  const bruto = String(docUrl || '').trim();
  if (!bruto) return '';
  if (bruto.startsWith('http://') || bruto.startsWith('https://') || bruto.startsWith('blob:') || bruto.startsWith('data:')) {
    return bruto;
  }
  const baseHref = window.location.href.substring(0, window.location.href.lastIndexOf('/') + 1);
  return new URL(bruto, baseHref).href;
}

function obterUrlFallbackUploads(docUrl) {
  const bruto = decodificarTotalmente(String(docUrl || '').trim());
  const semOrigem = bruto.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
  const idxUploads = semOrigem.indexOf('uploads/');
  if (idxUploads !== -1) {
    const relUploads = semOrigem.slice(idxUploads);
    return RAW_GITHUB_UPLOADS_BASE + codificarCaminhoDocumento(relUploads);
  }
  return '';
}

function limparBlobPreviewModal(modalEl) {
  if (modalEl && modalEl._previewBlobUrl) {
    try { URL.revokeObjectURL(modalEl._previewBlobUrl); } catch (_) { }
    modalEl._previewBlobUrl = null;
  }
}

function renderizarFallbackModalDocumento(container, urlAlvo, mensagem) {
  container.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;color:#fff;text-align:center;padding:24px;font-family:system-ui,sans-serif;gap:14px;">
      <p style="margin:0;font-size:16px;max-width:520px;line-height:1.5;">${mensagem}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
        <a href="${urlAlvo}" target="_blank" rel="noopener noreferrer" style="background:#0066cc;color:#fff;padding:9px 16px;text-decoration:none;border-radius:5px;font-weight:600;font-size:14px;">Abrir numa nova aba</a>
      </div>
    </div>
  `;
}

/**
 * Abre o modal nativo de pré-visualização de documentos.
 * @param {string} docUrl URL do documento.
 * @param {string} titulo Título do documento.
 */
function abrirPreviewModal(docUrl, titulo) {
  // 1. Resolve a URL corretamente baseada no diretório atual (compatível com GitHub Pages e pasta uploads/)
  let urlReal = resolverUrlDocumento(docUrl);
  const urlFallbackUploads = obterUrlFallbackUploads(docUrl);

  let modal = document.getElementById('pdf-preview-modal');

  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'pdf-preview-modal';
    modal.innerHTML = `
          <div class="pdf-modal-overlay" style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0, 0, 0, 0.75); z-index: 999999; display: flex; align-items: center; justify-content: center;">
              <div class="pdf-modal-container" style="background: #ffffff; width: 90%; max-width: 1000px; height: 85vh; border-radius: 8px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
                  <div class="pdf-modal-header" style="padding: 12px 20px; background: #f8f9fa; border-bottom: 1px solid #e9ecef; display: flex; justify-content: space-between; align-items: center;">
                      <h3 id="pdf-modal-title" style="margin: 0; font-size: 18px; color: #333; font-family: system-ui, sans-serif;"></h3>
                      
                      <!-- Botão de Download Direto com Blob -->
                      <div style="display: flex; align-items: center; gap: 12px;">
                          <button id="pdf-modal-download-btn" style="background: #0066cc; color: #fff; padding: 6px 12px; border: none; border-radius: 4px; text-decoration: none; font-size: 14px; font-family: system-ui, sans-serif; display: flex; align-items: center; gap: 5px; cursor: pointer;" title="Descarregar Ficheiro">
                              ⬇️ Baixar
                          </button>
                          <button class="pdf-modal-close-btn" style="border: none; background: transparent; font-size: 28px; line-height: 1; color: #666; cursor: pointer; padding: 0 5px;">&times;</button>
                      </div>
                  </div>
                  <div class="pdf-modal-body" id="pdf-modal-body-content" style="flex: 1; width: 100%; height: calc(100% - 50px); background: #525659; position: relative;">
                  </div>
              </div>
          </div>
      `;
    document.body.appendChild(modal);

    modal.querySelector('.pdf-modal-close-btn').addEventListener('click', () => {
      limparBlobPreviewModal(modal);
      modal.style.display = 'none';
      document.getElementById('pdf-modal-body-content').innerHTML = '';
    });

    modal.querySelector('.pdf-modal-overlay').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        limparBlobPreviewModal(modal);
        modal.style.display = 'none';
        document.getElementById('pdf-modal-body-content').innerHTML = '';
      }
    });
  }

  limparBlobPreviewModal(modal);

  // Define o título do modal
  document.getElementById('pdf-modal-title').textContent = titulo;

  // 2. Configura o botão de download com suporte a Blob e extensão dinâmica correta
  const btnDownload = document.getElementById('pdf-modal-download-btn');
  if (btnDownload) {
    const novoBtn = btnDownload.cloneNode(true);
    btnDownload.parentNode.replaceChild(novoBtn, btnDownload);

    document.getElementById('pdf-modal-download-btn').onclick = async (e) => {
      e.preventDefault();
      const originalText = novoBtn.textContent;
      novoBtn.textContent = 'A baixar...';
      novoBtn.disabled = true;

      try {
        let response = await fetchScriptComTimeout(urlReal, {}, 12000);
        if (!response.ok && urlFallbackUploads) {
          response = await fetchScriptComTimeout(urlFallbackUploads, {}, 12000);
        }
        if (!response.ok) throw new Error('Falha na rede');
        const blob = await response.blob();
        const blobUrl = window.URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = blobUrl;

        // Extrai a extensão real do ficheiro e define o nome corretamente
        const extensaoReal = extrairExtensaoDocumento(urlReal, titulo);
        let nomeFicheiro = titulo
          ? (titulo.toLowerCase().endsWith('.' + extensaoReal) ? titulo : `${titulo}.${extensaoReal}`)
          : urlReal.split('/').pop().split('?')[0];

        a.download = nomeFicheiro;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(blobUrl);
      } catch (err) {
        console.warn('Erro no download direto, abrindo em nova aba:', err);
        window.open(urlFallbackUploads || urlReal, '_blank');
      } finally {
        novoBtn.textContent = originalText;
        novoBtn.disabled = false;
      }
    };
  }

  const container = document.getElementById('pdf-modal-body-content');
  const extensao = extrairExtensaoDocumento(urlReal, titulo);
  const eDocumentoOffice = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(extensao);

  modal.style.display = 'block';

  if (eDocumentoOffice) {
    if (window.location.protocol.startsWith('http')) {
      const urlParaOffice = urlFallbackUploads || urlReal;
      const officeViewerUrl = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(urlParaOffice)}`;
      container.innerHTML = `<iframe src="${officeViewerUrl}" style="width: 100%; height: 100%; border: none;"></iframe>`;
    } else {
      container.innerHTML = `
              <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; color:#fff; text-align:center; padding:20px; font-family:sans-serif;">
                  <p style="font-size:18px; margin-bottom:15px;">A pré-visualização de ficheiros Office (.${extensao}) necessita de um servidor web ou download direto.</p>
                  <a href="${urlReal}" target="_blank" style="background:#0066cc; color:#fff; padding:10px 20px; text-decoration:none; border-radius:5px; font-weight:bold;">Descarregar Ficheiro</a>
              </div>
          `;
    }
  } else if (extensao === 'txt') {
    container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#fff;font-family:sans-serif;">A carregar pré-visualização...</div>`;
    fetchScriptComTimeout(urlReal, {}, 12000)
      .then(r => {
        if (!r.ok && urlFallbackUploads) return fetchScriptComTimeout(urlFallbackUploads, {}, 12000);
        return r;
      })
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then(texto => {
        const pre = document.createElement('pre');
        pre.style.cssText = 'margin:0;padding:20px;width:100%;height:100%;overflow:auto;background:#ffffff;color:#222;font-family:Consolas,Monaco,monospace;font-size:14px;line-height:1.5;white-space:pre-wrap;word-break:break-word;box-sizing:border-box;';
        pre.textContent = texto;
        container.innerHTML = '';
        container.appendChild(pre);
      })
      .catch(() => {
        renderizarFallbackModalDocumento(
          container,
          urlFallbackUploads || urlReal,
          'Não foi possível pré-visualizar o ficheiro de texto no modal.'
        );
      });
  } else if (extensao === 'pdf') {
    container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#fff;font-family:sans-serif;">A carregar pré-visualização do PDF...</div>`;
    fetchScriptComTimeout(urlReal, {}, 12000)
      .then(r => {
        if (!r.ok && urlFallbackUploads) return fetchScriptComTimeout(urlFallbackUploads, {}, 12000);
        return r;
      })
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then(buf => {
        const blob = new Blob([buf], { type: 'application/pdf' });
        const blobUrl = URL.createObjectURL(blob);
        modal._previewBlobUrl = blobUrl;
        container.innerHTML = `<iframe id="pdf-modal-iframe" src="${blobUrl}" style="width: 100%; height: 100%; border: none; background: #fff;"></iframe>`;
      })
      .catch(() => {
        renderizarFallbackModalDocumento(
          container,
          urlFallbackUploads || urlReal,
          'Não foi possível carregar a pré-visualização do PDF. Utilize o botão Baixar no topo ou abra noutra aba.'
        );
      });
  } else {
    // Utiliza o visualizador nativo do browser para outros formatos suportados
    container.innerHTML = `<iframe id="pdf-modal-iframe" src="${urlReal}" style="width: 100%; height: 100%; border: none; background: #fff;"></iframe>`;
  }
}

// ============================================================================
// 6. CICLO DE VIDA E LÓGICA DE INTERFACE (DOMCONTENTLOADED)
// ============================================================================

document.addEventListener("DOMContentLoaded", function () {

  // --------------------------------------------------------------------------
  // 6.1. INICIALIZAÇÕES BÁSICAS
  // --------------------------------------------------------------------------
  popularSelectoresIdioma();

  const newsletterForm = document.getElementById('newsletter-form');
  if (newsletterForm) {
    newsletterForm.addEventListener('submit', subscreverNewsletter);
  }

  // --------------------------------------------------------------------------
  // 6.2. MENU HAMBÚRGUER (MOBILE)
  // --------------------------------------------------------------------------
  const hamburgerBtn = document.getElementById('hamburgerBtn');
  const navLinks = document.getElementById('navLinks');

  function fecharMenuMobileCompleto() {
    if (hamburgerBtn) hamburgerBtn.classList.remove('ativo');
    if (navLinks) navLinks.classList.remove('menu-aberto');

    document.querySelectorAll('.dropdown-content').forEach(sub => {
      sub.classList.remove('submenu-visivel');
      sub.style.display = 'none';
      setTimeout(() => sub.style.display = '', 200);
    });
  }

  if (hamburgerBtn && navLinks) {
    hamburgerBtn.addEventListener('click', () => {
      hamburgerBtn.classList.toggle('ativo');
      navLinks.classList.toggle('menu-aberto');
    });
  }

  // --------------------------------------------------------------------------
  // 6.3. GESTÃO DE MENU, DROPDOWNS E SUBMENUS
  // --------------------------------------------------------------------------

  // Seleciona todos os elementos de menu suspenso
  const dropdowns = document.querySelectorAll('.dropdown');

  /**
   * Remove a classe de visibilidade de todos os submenus dentro de um container.
   * @param {HTMLElement|Document} elemento - Elemento pai para buscar submenus.
   */
  function fecharSubmenusDescendentes(elemento) {
    if (!elemento) return;
    const submenus = elemento.querySelectorAll('.dropdown-content');
    submenus.forEach(content => {
      content.classList.remove('submenu-visivel');
    });
  }

  /**
   * Fecha todos os dropdowns abertos no documento.
   */
  function fecharTodosDropdowns() {
    fecharSubmenusDescendentes(document);
  }

  // Configura os eventos para cada dropdown
  dropdowns.forEach(dropdown => {

    // ------------------------------------------------------------------------
    // DESKTOP: Eventos de Passagem do Mouse (Hover / Mouseenter & Mouseleave)
    // ------------------------------------------------------------------------
    dropdown.addEventListener('mouseenter', function (e) {
      if (!isMobile()) {
        e.stopPropagation();

        // Limpa o foco ativo de cliques anteriores para evitar submenus "presos"
        if (document.activeElement && document.activeElement !== document.body) {
          document.activeElement.blur();
        }

        // Se for um menu de nível superior (raiz), fecha todos os outros menus abertos
        const ancestral = this.closest('.dropdown-content');
        if (!ancestral) {
          fecharTodosDropdowns();
        } else {
          // Se for um submenu interno, fecha apenas os submenus irmãos do mesmo nível
          const submenusIrmaos = ancestral.querySelectorAll('.dropdown-content');
          submenusIrmaos.forEach(sub => {
            if (!this.contains(sub)) {
              sub.classList.remove('submenu-visivel');
            }
          });
        }

        // Torna o submenu atual visível e ajusta a direção de abertura
        const submenuAtual = this.querySelector(':scope > .dropdown-content');
        if (submenuAtual) {
          submenuAtual.classList.add('submenu-visivel');

          // Reseta posições anteriores
          submenuAtual.classList.remove('abrir-esquerda', 'abrir-direita');

          // Cálculo dinâmico de espaço em tela (Evita transbordo nas margens)
          const rect = this.getBoundingClientRect();
          const larguraEstimadaSubmenu = 200;
          const espacoDisponivelDireita = window.innerWidth - rect.right;

          // Define se abre para a esquerda ou para a direita com base na margem
          if (espacoDisponivelDireita < larguraEstimadaSubmenu) {
            submenuAtual.classList.add('abrir-esquerda');
          } else {
            submenuAtual.classList.add('abrir-direita');
          }
        }
      }
    });

    // Desktop: Fecha submenus filhos quando o cursor sai do item pai
    dropdown.addEventListener('mouseleave', function () {
      if (!isMobile()) {
        fecharSubmenusDescendentes(this);
      }
    });

    // ------------------------------------------------------------------------
    // MOBILE & CLIQUE: Interação por Toque / Clique
    // ------------------------------------------------------------------------
    const linkPrincipal = dropdown.querySelector(':scope > a');
    if (linkPrincipal) {
      linkPrincipal.addEventListener('click', (e) => {
        const submenuAtual = dropdown.querySelector(':scope > .dropdown-content');

        if (submenuAtual && isMobile()) {
          e.preventDefault();
          e.stopPropagation();

          const estaAberto = submenuAtual.classList.contains('submenu-visivel');

          // Fecha os dropdowns irmãos do mesmo nível
          const pai = dropdown.parentElement;
          if (pai) {
            const irmaos = pai.querySelectorAll(':scope > .dropdown');
            irmaos.forEach(irmao => {
              if (irmao !== dropdown) {
                fecharSubmenusDescendentes(irmao);
              }
            });
          }

          // Alterna entre abrir o submenu ou navegar caso já esteja aberto
          if (!estaAberto) {
            submenuAtual.classList.add('submenu-visivel');
          } else {
            submenuAtual.classList.remove('submenu-visivel');

            const targetId = linkPrincipal.getAttribute("href");
            if (targetId && (targetId.startsWith("#") || targetId.startsWith("/"))) {
              navegarParaSecao(targetId);
              fecharMenuMobileCompleto();
            }
          }
        }
      });
    }
  });

  // --------------------------------------------------------------------------
  // NAVEGAÇÃO GERAL: Links Finais (Sem submenus)
  // --------------------------------------------------------------------------
  const todosLinks = document.querySelectorAll('.nav-links a');

  todosLinks.forEach(link => {
    link.addEventListener('click', () => {
      const temFilhos = link.parentElement.querySelector(':scope > .dropdown-content');

      // Se for um link direto (folha), fecha as estruturas de menu ativas
      if (!temFilhos) {
        if (isMobile()) {
          fecharMenuMobileCompleto();
        } else {
          fecharTodosDropdowns();
        }
      }
    });
  });

  // --------------------------------------------------------------------------
  // 6.4. ANIMAÇÕES (CARROSSEL E NOTÍCIAS)
  // --------------------------------------------------------------------------
  const carouselList = document.getElementById('carousel-list');
  if (carouselList) {
    let animando = false;

    setInterval(() => {
      if (animando) return;

      const primeiroItem = carouselList.firstElementChild;
      if (!primeiroItem) return;

      const larguraItem = primeiroItem.offsetWidth;
      animando = true;

      carouselList.style.transition = 'transform 0.8s ease-in-out';
      carouselList.style.transform = `translateX(-${larguraItem}px)`;

      setTimeout(() => {
        carouselList.style.transition = 'none';
        carouselList.appendChild(primeiroItem);
        carouselList.style.transform = 'translateX(0)';
        animando = false;
      }, 800);

    }, 4000);
  }

  const newsList = document.getElementById('news-list');
  if (newsList) {
    setInterval(() => {
      const emPrimeiro = newsList.firstElementChild;
      if (!emPrimeiro) return;

      emPrimeiro.classList.add('saindo');

      setTimeout(() => {
        emPrimeiro.classList.remove('saindo');
        newsList.appendChild(emPrimeiro);

        const novoSexto = newsList.children[5];
        if (novoSexto) {
          novoSexto.classList.add('entrando');
          setTimeout(() => novoSexto.classList.remove('entrando'), 600);
        }
      }, 600);
    }, 8000);
  }

  // ============================================================================
  // 6.5. NAVEGAÇÃO SPA (SINGLE PAGE APPLICATION)
  // ============================================================================

  // Seleção dos elementos principais da interface para gestão de navegação
  const links = document.querySelectorAll(".nav-links a, .dropdown-content a");
  const seccoes = document.querySelectorAll(".conteudo-seccao");
  const carousel = document.querySelector(".carousel-container");
  const navProfile = document.querySelector(".nav-profile");

  // Mapeamento de secções fixas que compõem a Página Inicial
  const seccaoNoticias = document.getElementById("noticias");
  const seccaoContacto = document.getElementById("contato");
  const seccaoNewsletter = document.getElementById("newsletter");

  /**
   * Exibe os elementos padrão da página inicial e oculta as secções de conteúdo individual.
   */
  function mostrarPaginaInicial() {
    // Esconde todas as secções dinâmicas
    seccoes.forEach(seccao => seccao.classList.remove("ativo"));

    // Exibe o carrossel e os blocos fixos da Home
    if (carousel) carousel.classList.remove("escondido");
    if (seccaoNoticias) seccaoNoticias.classList.add("ativo");
    if (seccaoContacto) seccaoContacto.classList.add("ativo");
    if (seccaoNewsletter) seccaoNewsletter.classList.add("ativo");

    // Reseta a URL para a raiz da aplicação
    history.pushState(null, null, "/");
  }

  /*
   Navega dinamicamente para uma secção específica e atualiza a numeração das equações.
  */
  function navegarParaSecao(targetId) {
    if (!targetId) return;

    const idLimpo = targetId.replace('#', '').replace('/', '');
    if (!idLimpo) return;

    if (carousel) carousel.classList.add("escondido");
    seccoes.forEach(seccao => seccao.classList.remove("ativo"));

    let seccaoAlvo = document.getElementById(idLimpo) || document.querySelector(`.conteudo-seccao[data-grupo="${idLimpo}"]`);

    if (seccaoAlvo) {
      seccaoAlvo.classList.add("ativo");
      seccaoAlvo.scrollIntoView({ behavior: 'smooth' });

      // 2. Extrai o número do atributo data-seccao ou data-capitulo do próprio contêiner alvo
      const numCapitulo = seccaoAlvo.getAttribute('data-capitulo') ||
        seccaoAlvo.getAttribute('data-seccao') ||
        (idLimpo.match(/\d+/) || ['1'])[0];

      // 3. Força a atualização do MathJax passando explicitamente o número extraído
      atualizarMathJax(numCapitulo);
      atualizarNumeracaoElinks(numCapitulo); // <--- Adicionado aqui
    }

    const novaRota = '/' + idLimpo;
    if (window.location.pathname !== novaRota) {
      history.pushState(null, null, novaRota);
    }
  }

  // --------------------------------------------------------------------------
  // 6.5.1. NAVEGAÇÃO POR CARDS DA PÁGINA (.bloco-btn)
  // --------------------------------------------------------------------------
  const botoesCard = document.querySelectorAll('.bloco-btn');

  botoesCard.forEach(botao => {
    botao.addEventListener('click', (event) => {
      // Pega o id do data-target ou remove o '#' do href
      const destino = botao.dataset.target || botao.getAttribute('href');

      // Se o destino for apenas "#" ou estiver vazio, ignora para não quebrar a tela
      if (!destino || destino === '#') return;

      event.preventDefault();
      event.stopPropagation(); // Evita disparar o evento de outros escutadores da página

      navegarParaSecao(destino);
    });
  });
  // --------------------------------------------------------------------------
  // 6.5.2. NAVEGAÇÃO PELO MENU PRINCIPAL E SUBMENUS
  // --------------------------------------------------------------------------
  links.forEach(link => {
    link.addEventListener("click", function (e) {
      const targetId = this.getAttribute("href");

      // Intercepta apenas links de navegação interna (iniciados com # ou /)
      if (targetId && (targetId.startsWith("#") || targetId.startsWith("/")) &&
        !targetId.match(/\.(pdf|txt|doc|docx|xls|xlsx|ppt|pptx)(\?|#|$)/i)) {
        e.preventDefault();
        e.stopPropagation();
        navegarParaSecao(targetId);
      }
    });
  });

  // Clique no logotipo/perfil para retornar à Página Inicial
  if (navProfile) {
    navProfile.addEventListener("click", function (e) {
      e.preventDefault();
      mostrarPaginaInicial();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // --------------------------------------------------------------------------
  // 6.5.3. GESTÃO DE HISTÓRICO E ROTA INICIAL (F5 / NAVEGAÇÃO DO BROWSER)
  // --------------------------------------------------------------------------
  function carregarEstadoInicialOuHash() {
    const caminhoOuHash = window.location.pathname.replace('/', '') || window.location.hash.replace('#', '');

    // Carrega a secção diretamente se houver uma rota válida na URL, senão carrega a Home
    if (caminhoOuHash && document.getElementById(caminhoOuHash)) {
      navegarParaSecao(caminhoOuHash);
    } else {
      mostrarPaginaInicial();
    }
  }

  // Executa a verificação ao carregar e sincroniza com os botões voltar/avançar do navegador
  carregarEstadoInicialOuHash();
  window.addEventListener("popstate", carregarEstadoInicialOuHash);

  // --------------------------------------------------------------------------
  // 6.6. SISTEMA DE PESQUISA INTERNA (MOBILE & DESKTOP)
  // --------------------------------------------------------------------------
  function executarPesquisa(termo) {
    const termoFormatado = termo.trim().toLowerCase();

    if (termoFormatado === "") {
      carregarEstadoInicialOuHash();
      return;
    }

    if (carousel) carousel.classList.add("escondido");

    seccoes.forEach(seccao => {
      const textoSecao = seccao.textContent.toLowerCase();
      if (textoSecao.includes(termoFormatado)) {
        seccao.classList.add("ativo");
      } else {
        seccao.classList.remove("ativo");
      }
    });
  }

  // Pesquisa Mobile
  const searchContainer = document.getElementById('searchContainer');
  const searchOpenBtn = document.getElementById('searchOpenBtn');
  const searchCloseBtn = document.getElementById('searchCloseBtn');
  const searchInput = document.getElementById('searchInput');
  const navHeader = document.querySelector('.nav-header');

  if (searchOpenBtn && searchContainer) {
    searchOpenBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      searchContainer.classList.add('ativo');
      if (navHeader) navHeader.classList.add('search-active');
      if (searchInput) searchInput.focus();
    });

    document.addEventListener('click', (e) => {
      if (!searchContainer.contains(e.target)) {
        searchContainer.classList.remove('ativo');
        if (navHeader) navHeader.classList.remove('search-active');
      }
    });

    if (searchCloseBtn) {
      searchCloseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        searchContainer.classList.remove('ativo');
        if (navHeader) navHeader.classList.remove('search-active');
      });
    }

    searchContainer.addEventListener('click', (e) => e.stopPropagation());
  }

  if (searchInput) {
    searchInput.addEventListener('input', (e) => executarPesquisa(e.target.value));
  }

  // Pesquisa Desktop
  const searchDesktopWrapper = document.getElementById('searchDesktopWrapper');
  const searchDesktopBtn = document.getElementById('searchDesktopBtn');
  const searchDesktopClose = document.getElementById('searchDesktopClose');
  const searchInputDesktop = document.getElementById('searchInputDesktop');

  if (searchDesktopBtn && searchDesktopWrapper) {
    searchDesktopBtn.addEventListener('click', (e) => {
      if (!isMobile()) {
        e.stopPropagation();
        searchDesktopWrapper.classList.add('ativo');
        if (searchInputDesktop) searchInputDesktop.focus();
      }
    });

    if (searchDesktopClose) {
      searchDesktopClose.addEventListener('click', (e) => {
        if (!isMobile()) {
          e.stopPropagation();
          searchDesktopWrapper.classList.remove('ativo');
        }
      });
    }

    document.addEventListener('click', (e) => {
      if (!isMobile() && searchDesktopWrapper && !searchDesktopWrapper.contains(e.target)) {
        searchDesktopWrapper.classList.remove('ativo');
      }
    });

    searchDesktopWrapper.addEventListener('click', (e) => {
      if (!isMobile()) e.stopPropagation();
    });
  }

  if (searchInputDesktop) {
    searchInputDesktop.addEventListener('input', (e) => {
      if (!isMobile()) executarPesquisa(e.target.value);
    });
  }

  // ============================================================================
  // 6.7 INTERCEPTADOR DE LINKS DE DOCUMENTOS (PDF, TXT, DOC, DOCX, XLS, XLSX, PPT, PPTX)
  // ============================================================================
  document.addEventListener('click', (event) => {
    // Captura links com extensões de documento ou a classe .embed-link
    const link = event.target.closest('.embed-link, a[href*=".pdf"], a[href*=".txt"], a[href*=".doc"], a[href*=".docx"], a[href*=".xls"], a[href*=".xlsx"], a[href*=".ppt"], a[href*=".pptx"]');

    // Se o link existir E NÃO tiver o atributo download, abre no modal
    if (link && !link.hasAttribute('download')) {
      const docPath = link.getAttribute('href') || link.getAttribute('data-doc');
      const docTitle = link.getAttribute('data-title') || link.textContent.trim() || 'Visualizador de Documento';
      const ext = extrairExtensaoDocumento(docPath, docTitle);

      if (!link.classList.contains('embed-link') && !['pdf', 'txt', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(ext)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation(); // Evita interrupção pelo roteador SPA

      abrirPreviewModal(docPath, docTitle);
    }
  }, true);

});


// ============================================================================
// 7. ENVIO DE FICHEIROS PARA A VERCEL (BACK-END) E FORMULÁRIO
// ============================================================================

const URL_DA_VERCEL = 'https://backend-upload-sooty.vercel.app/api/upload';
let isUploading = false;

// ----------------------------------------------------------------------------
// 7.1. ALTERNAR CAMPOS ENTRE FICHEIRO E LINK
// ----------------------------------------------------------------------------
function alternarTipoEnvio() {
  const tipo = document.getElementById('select-tipo-envio')?.value;
  const containerFicheiro = document.getElementById('container-ficheiro');
  const containerReferencia = document.getElementById('container-referencia');
  const containerUrl = document.getElementById('container-url');
  const btnEnviar = document.getElementById('btn-enviar');

  if (tipo === 'link') {
    if (containerFicheiro) containerFicheiro.style.display = 'none';
    if (containerReferencia) containerReferencia.style.display = 'block';
    if (containerUrl) containerUrl.style.display = 'block';
    if (btnEnviar) btnEnviar.textContent = 'Enviar Link';
  } else {
    if (containerFicheiro) containerFicheiro.style.display = 'block';
    if (containerReferencia) containerReferencia.style.display = 'none';
    if (containerUrl) containerUrl.style.display = 'none';
    if (btnEnviar) btnEnviar.textContent = 'Enviar Ficheiro';
  }
}

// ----------------------------------------------------------------------------
// 7.2. CONTROLAR VISIBILIDADE DO CAMPO DE ACTIVIDADE NO FORMULÁRIO
// ----------------------------------------------------------------------------
function controlarVisibilidadeActividade() {
  const selectSeccao = document.getElementById('select-seccao');
  const containerActividade = document.getElementById('container-actividade');
  if (!selectSeccao || !containerActividade) return;

  if (selectSeccao.value === 'actividades') {
    containerActividade.style.display = 'block';
  } else {
    containerActividade.style.display = 'none';
  }
}

// ----------------------------------------------------------------------------
// 7.3. FUNÇÃO PRINCIPAL DE ENVIO (COM VALIDAÇÃO DE PRAZOS DO config.js)
// ----------------------------------------------------------------------------
async function enviarFicheiro(event) {
  if (event) event.preventDefault();
  if (isUploading) return;

  const selectSeccao = document.getElementById('select-seccao');
  const selectCurso = document.getElementById('select-curso');
  const selectAno = document.getElementById('select-ano');
  const selectActividade = document.getElementById('select-actividade');
  const selectTipoEnvio = document.getElementById('select-tipo-envio');
  const inputFicheiro = document.getElementById('input-ficheiro');
  const inputUrl = document.getElementById('input-url');
  const inputReferencia = document.getElementById('input-referencia');
  const btnEnviar = document.getElementById('btn-enviar');

  const seccao = selectSeccao ? selectSeccao.value : '';
  const curso = selectCurso ? selectCurso.value : '';
  const ano = selectAno ? selectAno.value : '';
  const actividade = selectActividade ? selectActividade.value : '';
  const tipoEnvio = selectTipoEnvio ? selectTipoEnvio.value : 'ficheiro';

  // Validações básicas de preenchimento
  if (!seccao) return alert('Por favor, selecione a Secção / Categoria.');
  if (seccao === 'actividades' && !actividade) return alert('Por favor, selecione a Actividade.');
  if (!curso) return alert('Por favor, selecione o Curso.');
  if (!ano) return alert('Por favor, selecione o Ano Lectivo.');

  // Validação dos prazos vindos do config.js (Com salvaguarda para novos cursos)
  if (typeof PERIODOS_SUBMISSAO !== 'undefined') {
    let prazo = null;
    const agora = new Date();

    if (seccao === 'actividades') {
      prazo = PERIODOS_SUBMISSAO.actividades?.[curso]?.[actividade];
    } else {
      prazo = PERIODOS_SUBMISSAO[seccao]?.[curso];
    }

    if (prazo && prazo.inicio && prazo.fim) {
      if (agora < prazo.inicio || agora > prazo.fim) {
        return alert('O carregamento para esta secção/curso encontra-se encerrado fora do período permitido.');
      }
    }
  }

  // Constrói o caminho da pasta de destino na Vercel
  let caminhoPastaDestino = `${seccao}/${curso}/${ano}`;
  if (seccao === 'actividades' && actividade) {
    caminhoPastaDestino = `${seccao}/${actividade}/${curso}/${ano}`;
  }

  isUploading = true;

  // Submissão de Link / Referência
  if (tipoEnvio === 'link') {
    const url = inputUrl ? inputUrl.value.trim() : '';
    const referencia = inputReferencia ? inputReferencia.value.trim() : '';

    if (!referencia) {
      isUploading = false;
      return alert('Por favor, insira a Referência Bibliográfica.');
    }
    if (!url) {
      isUploading = false;
      return alert('Por favor, insira o Link / URL.');
    }

    const conteudoTexto = `Referência: ${referencia || 'N/A'}\nURL: ${url}`;
    const base64Content = btoa(unescape(encodeURIComponent(conteudoTexto)));
    const nomeLinkExato = `link_${(referencia || 'artigo').substring(0, 30).replace(/[^a-zA-Z0-9]/g, '_')}.txt`;

    const payload = {
      tipo: 'link',
      url: url,
      referencia: referencia,
      nomeArquivo: nomeLinkExato,
      content: base64Content,
      conteudoBase64: base64Content,
      curso: caminhoPastaDestino
    };

    await enviarPayloadParaVercel(payload, btnEnviar);
    return;
  }

  // Submissão de Ficheiro Físico
  if (!inputFicheiro || !inputFicheiro.files[0]) {
    isUploading = false;
    return alert('Por favor, selecione um ficheiro primeiro.');
  }

  const ficheiro = inputFicheiro.files[0];
  const nomeExatoFicheiro = ficheiro.name;

  if (btnEnviar) {
    btnEnviar.disabled = true;
    btnEnviar.textContent = 'A enviar...';
  }

  const reader = new FileReader();
  reader.readAsDataURL(ficheiro);

  reader.onload = async function () {
    const conteudoBase64 = reader.result.split(',')[1];
    const payload = {
      tipo: 'ficheiro',
      nomeArquivo: nomeExatoFicheiro,
      content: conteudoBase64,
      conteudoBase64: conteudoBase64,
      curso: caminhoPastaDestino
    };

    await enviarPayloadParaVercel(payload, btnEnviar);
  };
}

// ----------------------------------------------------------------------------
// 7.4. AUXILIAR DE FETCH PARA A VERCEL (COMUNICAÇÃO COM O BACK-END)
// ----------------------------------------------------------------------------
async function enviarPayloadParaVercel(payload, btnEnviar) {
  if (btnEnviar) {
    btnEnviar.disabled = true;
    btnEnviar.textContent = 'A processar...';
  }

  try {
    const resposta = await fetchScriptComTimeout(URL_DA_VERCEL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }, 12000);

    const dados = await resposta.json();

    if (resposta.ok) {
      alert('Submissão realizada com sucesso!');

      // Limpeza dos campos do formulário após sucesso
      document.getElementById('select-tipo-envio').value = 'ficheiro';
      document.getElementById('select-seccao').value = '';
      document.getElementById('select-curso').value = '';
      document.getElementById('select-ano').value = '';
      document.getElementById('select-actividade').value = '';
      document.getElementById('input-ficheiro').value = '';
      document.getElementById('input-url').value = '';
      document.getElementById('input-referencia').value = '';

      alternarTipoEnvio();
      controlarVisibilidadeActividade();
      invalidarCacheListarScript();

      if (typeof carregarFicheirosExistentes === 'function') {
        await carregarFicheirosExistentes(true);
      }
    } else {
      alert('Erro no envio: ' + (dados.error || JSON.stringify(dados)));
    }
  } catch (erro) {
    console.error('Erro ao conectar com a API:', erro);
    const msg = erro && erro.name === 'AbortError'
      ? 'Tempo limite excedido (timeout) ao comunicar com o servidor.'
      : 'Falha na comunicação com o servidor.';
    alert(msg);
  } finally {
    isUploading = false;
    if (btnEnviar) {
      btnEnviar.disabled = false;
      const selectTipoEnvio = document.getElementById('select-tipo-envio');
      btnEnviar.textContent = selectTipoEnvio?.value === 'link' ? 'Enviar Link' : 'Enviar Ficheiro';
    }
  }
}


// ============================================================================
// 8. CARREGAMENTO, VISUALIZAÇÃO E GESTÃO DE FICHEIROS EXISTENTES
// ============================================================================

// Dicionário de códigos de acesso por curso (para desbloquear as Actividades)
const CODIGOS_CURSOS_ACTIVIDADES = {
  'biologia': 'L2BIO2026',
  'cienciasnaturais': 'CNA2026',
  'matematica': 'MAT2026',
  'economia': 'L5ECO2026',
  'gestao-empresa': 'GES2026',
  'gestao-iscgvsm': 'ISC2026',
  'enfermagem-a': 'ENFA2026',
  'enfermagem-b': 'CHEFEKATIA123',
  'contabilidade': 'CONT2026',
  'agronomia': 'AGR2026',
  'turismo': 'TUR2026',
  'geografia': 'GEO2026',
  'educacao-infancia': 'EDU2026'
};

// Formatar tamanho de bytes para formato legível (KB, MB, etc.)
function formatarTamanho(bytes) {
  if (!bytes || bytes === 0) return '0 Bytes';
  const k = 1024;
  const tamanhos = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + tamanhos[i];
}

// Formatar data para o padrão português
function formatarData(stringData) {
  if (!stringData) return 'N/A';
  const d = new Date(stringData);
  if (isNaN(d.getTime())) return 'N/A';
  return d.toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

// Função Auxiliar para Ordenar Ficheiros: Modelos no Topo e restantes por Data Decrescente
function ordenarFicheiros(listaFicheiros) {
  const prefixosModelo = ['Modelo_', 'Template_', 'Enunciado_', 'Ficha_', 'Lista_', 'Base_', 'Dados_'];

  return listaFicheiros.sort((a, b) => {
    const aIsModelo = prefixosModelo.some(p => a.nome && a.nome.startsWith(p));
    const bIsModelo = prefixosModelo.some(p => b.nome && b.nome.startsWith(p));

    // 1. Modelos vêm sempre em primeiro lugar
    if (aIsModelo && !bIsModelo) return -1;
    if (!aIsModelo && bIsModelo) return 1;

    // 2. Se ambos forem modelos ou ambos forem submissões, ordena por data DECRESCENTE (mais recente primeiro)
    const dataA = a.data ? new Date(a.data).getTime() : 0;
    const dataB = b.data ? new Date(b.data).getTime() : 0;

    return dataB - dataA;
  });
}

// Inicializar os selects (dropdowns) do formulário principal
function inicializarSelectsFormulario() {
  const selectTipoEnvio = document.getElementById('select-tipo-envio');
  if (selectTipoEnvio && selectTipoEnvio.children.length === 0) {
    selectTipoEnvio.innerHTML = `
      <option value="ficheiro" selected>Ficheiro (Upload)</option>
      <option value="link">Link / URL (Site)</option>
    `;
    selectTipoEnvio.addEventListener('change', alternarTipoEnvio);
  }

  const seccoes = [
    { id: 'actividades', nome: 'Exercícios / Actividades' },
    { id: 'grupo', nome: 'Trabalhos de Grupo (Pesquisa)' },
    { id: 'publicacoes', nome: 'Produção Científica' }
  ];

  const selectSeccao = document.getElementById('select-seccao');
  if (selectSeccao) {
    selectSeccao.innerHTML = '<option value="" disabled selected>Selecione a secção</option>';
    seccoes.forEach(sec => {
      const option = document.createElement('option');
      option.value = sec.id;
      option.textContent = sec.nome;
      selectSeccao.appendChild(option);
    });

    selectSeccao.removeEventListener('change', controlarVisibilidadeActividade);
    selectSeccao.addEventListener('change', controlarVisibilidadeActividade);
  }

  const actividades = [
    { id: 'actividade-1', nome: 'Actividade 1' },
    { id: 'actividade-2', nome: 'Actividade 2' },
    { id: 'actividade-3', nome: 'Actividade 3' },
    { id: 'actividade-4', nome: 'Actividade 4' },
    { id: 'actividade-5', nome: 'Actividade 5' },
    { id: 'actividade-6', nome: 'Actividade 6' },
    { id: 'actividade-7', nome: 'Actividade 7' },
    { id: 'actividade-8', nome: 'Actividade 8' }
  ];

  const selectActividade = document.getElementById('select-actividade');
  if (selectActividade && selectActividade.children.length <= 1) {
    selectActividade.innerHTML = '<option value="" disabled selected>Selecione a atividade</option>';
    actividades.forEach(act => {
      const option = document.createElement('option');
      option.value = act.id;
      option.textContent = act.nome;
      selectActividade.appendChild(option);
    });
  }

  const anosLectivos = ['2023-2024', '2024-2025', '2025-2026', '2026-2027'];
  const selectAno = document.getElementById('select-ano');
  if (selectAno && selectAno.children.length <= 1) {
    selectAno.innerHTML = '<option value="" disabled selected>Selecione o ano</option>';
    anosLectivos.forEach(ano => {
      const option = document.createElement('option');
      option.value = ano;
      option.textContent = ano;
      selectAno.appendChild(option);
    });
  }

  const cursos = [
    { id: 'biologia', nome: 'Licenciatura em Biologia' },
    { id: 'cienciasnaturais', nome: 'Licenciatura em Ensino Básico - C. N. Sociais' },
    { id: 'matematica', nome: 'Licenciatura em Matemática' },
    { id: 'economia', nome: 'Licenciatura em Economia' },
    { id: 'gestao-empresa', nome: 'Licenciatura em Gestão de Empresa' },
    { id: 'gestao-iscgvsm', nome: 'Licenciatura em Gestão - ISCSVSM' },
    { id: 'enfermagem-a', nome: 'Licenciatura em Enfermagem - A' },
    { id: 'enfermagem-b', nome: 'Licenciatura em Enfermagem - B' },
    { id: 'contabilidade', nome: 'Licenciatura em Contabilidade' },
    { id: 'agronomia', nome: 'Licenciatura em Agronomia' },
    { id: 'turismo', nome: 'Licenciatura em Turismo' },
    { id: 'geografia', nome: 'Licenciatura em Geografia' },
    { id: 'educacao-infancia', nome: 'Licenciatura em Educação de Infância' }
  ];

  const selectCurso = document.getElementById('select-curso');
  if (selectCurso && selectCurso.children.length <= 1) {
    selectCurso.innerHTML = '<option value="" disabled selected>Selecione um curso</option>';
    cursos.forEach(curso => {
      const option = document.createElement('option');
      option.value = curso.id;
      option.textContent = curso.nome;
      selectCurso.appendChild(option);
    });
  }

  alternarTipoEnvio();
  controlarVisibilidadeActividade();
}

// ----------------------------------------------------------------------------
// 8.1. CARREGAR FICHEIROS PADRÃO (Trabalhos Individuais, Grupo, Produção)
// ----------------------------------------------------------------------------
async function carregarFicheirosPorSeccao(tipoSeccao, containerId, forcarRede = false) {
  const containerGeral = document.getElementById(containerId);
  if (!containerGeral) return;

  containerGeral.innerHTML = '';

  const cursos = [
    { id: 'biologia', nome: 'Licenciatura em Biologia' },
    { id: 'cienciasnaturais', nome: 'Licenciatura em Ensino Básico - C. N. Sociais' },
    { id: 'matematica', nome: 'Licenciatura em Matemática' },
    { id: 'economia', nome: 'Licenciatura em Economia' },
    { id: 'gestao-empresa', nome: 'Licenciatura em Gestão de Empresa' },
    { id: 'gestao-iscgvsm', nome: 'Licenciatura em Gestão - ISCSVSM' },
    { id: 'enfermagem-a', nome: 'Licenciatura em Enfermagem - A' },
    { id: 'enfermagem-b', nome: 'Licenciatura em Enfermagem - B' },
    { id: 'contabilidade', nome: 'Licenciatura em Contabilidade' },
    { id: 'agronomia', nome: 'Licenciatura em Agronomia' },
    { id: 'turismo', nome: 'Licenciatura em Turismo' },
    { id: 'geografia', nome: 'Licenciatura em Geografia' },
    { id: 'educacao-infancia', nome: 'Licenciatura em Educação de Infância' }
  ];

  const agora = new Date();
  let houveFalhaComFallback = false;

  const blocosCursos = await mapLimitScript(cursos, 4, async (curso) => {
    const { dados, deCache, erro } = await listarComCacheEFallback(`${tipoSeccao}/${curso.id}`, forcarRede);
    if (erro && deCache) houveFalhaComFallback = true;
    if (!dados || !dados.estrutura) return null;

    const estruturaComFicheiros = dados.estrutura.filter(
      blocoAno => blocoAno.ficheiros && blocoAno.ficheiros.length > 0
    );
    if (estruturaComFicheiros.length === 0) return null;

    const divCurso = document.createElement('div');
    divCurso.style.cssText = 'margin-top: 40px; margin-bottom: 20px; display: block; clear: both; position: relative !important;';

    const h3 = document.createElement('h3');
    h3.textContent = `Curso: ${curso.nome}`;
    h3.style.cssText = 'font-size: 1.3rem; color: #0d3b66; margin-bottom: 15px; display: block; border-bottom: 2px solid #d90429; padding-bottom: 5px;';
    divCurso.appendChild(h3);

    for (const blocoAno of estruturaComFicheiros) {
      const divAno = document.createElement('div');
      divAno.style.cssText = 'margin-left: 20px; margin-bottom: 25px; display: block; clear: both;';

      const h4 = document.createElement('p');
      h4.innerHTML = `<strong>Ano Lectivo:</strong> ${blocoAno.ano}`;
      h4.style.cssText = 'font-size: 1rem; color: #333; margin: 10px 0;';
      divAno.appendChild(h4);

      const divTabelaWrapper = document.createElement('div');
      divTabelaWrapper.style.cssText = 'width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; margin-top: 5px;';

      const tabela = document.createElement('table');
      tabela.style.cssText = 'width: 100%; min-width: 500px; border-collapse: collapse; display: table !important;';

      tabela.innerHTML = `
        <thead>
          <tr style="background-color: #f8f9fa; border-bottom: 2px solid #dee2e6; text-align: left;">
            <th style="padding: 10px; width: 60%; white-space: nowrap;">Nome / Referência</th>
            <th style="padding: 10px; width: 20%; white-space: nowrap;">Data de Envio</th>
            <th style="padding: 10px; width: 20%; white-space: nowrap;">Tamanho / Tipo</th>
          </tr>
        </thead>
        <tbody></tbody>
      `;

      const tbody = tabela.querySelector('tbody');
      const ficheirosOrdenados = ordenarFicheiros(blocoAno.ficheiros);

      for (const item of ficheirosOrdenados) {
        const tr = document.createElement('tr');
        tr.style.cssText = 'border-bottom: 1px solid #e9ecef;';

        const prefixosPermitidos = ['Modelo_', 'Template_', 'Enunciado_', 'Ficha_', 'Lista_', 'Base_', 'Dados_'];
        const isModelo = prefixosPermitidos.some(prefixo => item.nome && item.nome.startsWith(prefixo));
        const isLink = item.tipo === 'link' || item.isLink || item.nome?.startsWith('link_') || item.nome?.endsWith('.txt');

        let textoReferencia = item.referencia || item.nome;
        let urlDestino = item.url;

        if (isLink && item.url) {
          try {
            const resFicheiro = await fetchScriptComTimeout(item.url, {}, 5000);
            if (resFicheiro.ok) {
              const conteudoTexto = await resFicheiro.text();
              const matchRef = conteudoTexto.match(/Referência:\s*(.*)/i);
              const matchUrl = conteudoTexto.match(/URL:\s*(.*)/i);
              if (matchRef && matchRef[1].trim()) textoReferencia = matchRef[1].trim();
              if (matchUrl && matchUrl[1].trim()) urlDestino = matchUrl[1].trim();
            }
          } catch (errLink) {
            console.warn('Erro ao ler o conteúdo do link:', errLink);
          }
        }

        let linkBloqueado = false;

        if (!isModelo) {
          if (typeof PERIODOS_SUBMISSAO !== 'undefined' && PERIODOS_SUBMISSAO[tipoSeccao]?.[curso.id]) {
            const prazo = PERIODOS_SUBMISSAO[tipoSeccao][curso.id];
            if (prazo && prazo.fim && agora <= new Date(prazo.fim)) {
              linkBloqueado = true;
            }
          }
        }

        let conteudoColunaNome = '';
        const comandoPopup = `window.open(this.href, 'janelaPopup', 'width=900,height=700,scrollbars=yes,resizable=yes'); return false;`;

        if (linkBloqueado) {
          conteudoColunaNome = `<span style="color: #6c757d; cursor: not-allowed;">${isLink ? textoReferencia : item.nome} 🔒 <em style="font-size: 0.85em; color: #d93025; font-style: normal;">(Pendente - Prazo a decorrer)</em></span>`;
        } else if (isModelo) {
          conteudoColunaNome = `<span style="background: #e2f0d9; color: #385723; padding: 2px 6px; border-radius: 4px; font-size: 0.85em; font-weight: bold; margin-right: 6px;">Modelo</span> <a href="${item.url}" class="embed-link" data-title="${item.name || item.nome || 'Documento'}" target="_blank" rel="noopener noreferrer" style="color: #0066cc; font-weight: bold; text-decoration: underline;">${item.nome}</a>`;
        } else if (isLink) {
          conteudoColunaNome = `<span>${textoReferencia}</span> <a href="${urlDestino}" onclick="${comandoPopup}" style="color: #0066cc; font-weight: bold; text-decoration: underline; margin-left: 4px;">(Aceder)</a>`;
        } else {
          conteudoColunaNome = `<a href="${item.url}" class="embed-link" data-title="${item.name || item.nome || 'Documento'}" target="_blank" rel="noopener noreferrer" style="color: #0066cc; text-decoration: underline;">${item.nome}</a>`;
        }

        tr.innerHTML = `
          <td style="padding: 10px; word-break: break-word;">${conteudoColunaNome}</td>
          <td style="padding: 10px; color: #555; white-space: nowrap;">${isModelo ? 'Ficheiro de Apoio' : formatarData(item.data)}</td>
          <td style="padding: 10px; color: #555; white-space: nowrap;">${isLink ? 'Link Externo' : formatarTamanho(item.tamanho)}</td>
        `;
        tbody.appendChild(tr);
      }

      divTabelaWrapper.appendChild(tabela);
      divAno.appendChild(divTabelaWrapper);
      divCurso.appendChild(divAno);
    }

    return divCurso;
  });

  blocosCursos.forEach(divCurso => {
    if (divCurso) containerGeral.appendChild(divCurso);
  });

  exibirAvisoFallbackScript(
    containerGeral,
    houveFalhaComFallback ? 'Ligação lenta ou indisponível: a mostrar listagem em cache.' : ''
  );
}

// ----------------------------------------------------------------------------
// 8.2. RENDERIZAR SECÇÃO ACTIVIDADES (POR CURSO/ANO E ATIVIDADE)
// ----------------------------------------------------------------------------
async function carregarFicheirosActividades(containerId, forcarRede = false) {
  const containerGeral = document.getElementById(containerId);
  if (!containerGeral) return;

  containerGeral.innerHTML = '';

  const cursos = [
    { id: 'biologia', nome: 'Licenciatura em Biologia' },
    { id: 'cienciasnaturais', nome: 'Licenciatura em Ensino Básico - C. N. Sociais' },
    { id: 'matematica', nome: 'Licenciatura em Matemática' },
    { id: 'economia', nome: 'Licenciatura em Economia' },
    { id: 'gestao-empresa', nome: 'Licenciatura em Gestão de Empresa' },
    { id: 'gestao-iscgvsm', nome: 'Licenciatura em Gestão - ISCSVSM' },
    { id: 'enfermagem-a', nome: 'Licenciatura em Enfermagem - A' },
    { id: 'enfermagem-b', nome: 'Licenciatura em Enfermagem - B' },
    { id: 'contabilidade', nome: 'Licenciatura em Contabilidade' },
    { id: 'agronomia', nome: 'Licenciatura em Agronomia' },
    { id: 'turismo', nome: 'Licenciatura em Turismo' },
    { id: 'geografia', nome: 'Licenciatura em Geografia' },
    { id: 'educacao-infancia', nome: 'Licenciatura em Educação de Infância' }
  ];

  const actividadesDisponiveis = [
    { id: 'actividade-1', nome: 'Actividade 1' },
    { id: 'actividade-2', nome: 'Actividade 2' },
    { id: 'actividade-3', nome: 'Actividade 3' },
    { id: 'actividade-4', nome: 'Actividade 4' },
    { id: 'actividade-5', nome: 'Actividade 5' },
    { id: 'actividade-6', nome: 'Actividade 6' },
    { id: 'actividade-7', nome: 'Actividade 7' },
    { id: 'actividade-8', nome: 'Actividade 8' }
  ];

  const anosLectivos = ['2023-2024', '2024-2025', '2025-2026', '2026-2027'];
  let houveFalhaComFallback = false;

  const blocosCursos = await mapLimitScript(cursos, 3, async (curso) => {
    const divCurso = document.createElement('div');
    divCurso.style.cssText = 'margin-top: 40px; margin-bottom: 20px; display: block; clear: both;';

    const h3 = document.createElement('h3');
    h3.textContent = `Curso: ${curso.nome}`;
    h3.style.cssText = 'font-size: 1.3rem; color: #0d3b66; margin-bottom: 15px; display: block; border-bottom: 2px solid #d90429; padding-bottom: 5px;';
    divCurso.appendChild(h3);

    let temConteudoCurso = false;

    const resultadosAtividades = await mapLimitScript(actividadesDisponiveis, 4, async (act) => {
      const { dados, deCache, erro } = await listarComCacheEFallback(`actividades/${act.id}/${curso.id}`, forcarRede);
      if (erro && deCache) houveFalhaComFallback = true;
      return { act, dados };
    });

    for (const ano of anosLectivos) {
      const divAno = document.createElement('div');
      divAno.style.cssText = 'margin-left: 20px; margin-bottom: 25px; display: block; clear: both;';

      const h4 = document.createElement('p');
      h4.innerHTML = `<strong>Ano Lectivo:</strong> ${ano}`;
      h4.style.cssText = 'font-size: 1rem; color: #333; margin: 10px 0;';
      divAno.appendChild(h4);

      const divGrid = document.createElement('div');
      divGrid.style.cssText = 'display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; margin-top: 10px; margin-bottom: 15px;';

      let temAtividadesNoAno = false;

      for (const { act, dados } of resultadosAtividades) {
        if (dados && dados.estrutura) {
          const blocoDoAno = dados.estrutura.find(b => b.ano === ano);
          if (blocoDoAno && blocoDoAno.ficheiros && blocoDoAno.ficheiros.length > 0) {
            temAtividadesNoAno = true;
            temConteudoCurso = true;

            const card = document.createElement('div');
            card.style.cssText = 'background: #f8f9fa; border: 1px solid #ced4da; padding: 15px; border-radius: 8px; cursor: pointer; text-align: center; transition: background 0.2s; display: flex; flex-direction: column; align-items: center; justify-content: center;';
            card.innerHTML = `
                  <div style="font-size: 1.8rem; margin-bottom: 8px; line-height: 1;">📁</div>
                  <div style="color: #0d3b66; margin: 0 0 5px 0; font-size: 1rem; font-weight: bold;">${act.nome}</div>
                  <span style="font-size: 0.75rem; color: #6c757d;">Aceder com código da Turma</span>
              `;

            card.onmouseover = () => card.style.background = '#e2e6ea';
            card.onmouseout = () => card.style.background = '#f8f9fa';
            card.onclick = () => solicitarCodigoEAbrirActividadeTurma(act.id, act.nome, curso.id, curso.nome, ano, containerGeral);

            divGrid.appendChild(card);
          }
        }
      }

      if (temAtividadesNoAno) {
        divAno.appendChild(divGrid);
        divCurso.appendChild(divAno);
      }
    }

    return temConteudoCurso ? divCurso : null;
  });

  blocosCursos.forEach(divCurso => {
    if (divCurso) containerGeral.appendChild(divCurso);
  });

  exibirAvisoFallbackScript(
    containerGeral,
    houveFalhaComFallback ? 'Ligação lenta ou indisponível: a mostrar atividades em cache.' : ''
  );
}

// ----------------------------------------------------------------------------
// 8.3. SOLICITAR CÓDIGO DE ACESSO PARA ACTIVIDADES
// ----------------------------------------------------------------------------
function solicitarCodigoEAbrirActividadeTurma(actId, actNome, cursoId, cursoNome, anoLectivo, containerPai) {
  const codigoEsperado = CODIGOS_CURSOS_ACTIVIDADES[cursoId];
  const codigoInformado = prompt(`Introduza o código de acesso para visualizar a ${actNome} (${cursoNome} - ${anoLectivo}):`);

  if (!codigoInformado) return;

  if (codigoInformado.trim() !== codigoEsperado) {
    return alert('Código de acesso incorreto! Acesso negado.');
  }

  abrirTabelaDetalhadaActividade(actId, actNome, cursoId, cursoNome, anoLectivo, containerPai);
}

// ----------------------------------------------------------------------------
// 8.4. ABRIR TABELA DETALHADA DA ACTIVIDADE APÓS AUTORIZAÇÃO
// ----------------------------------------------------------------------------
async function abrirTabelaDetalhadaActividade(actId, actNome, cursoId, cursoNome, anoLectivo, containerPai) {
  containerPai.innerHTML = `
    <button onclick="carregarFicheirosActividades('${containerPai.id}')" style="margin-bottom: 15px; padding: 8px 12px; background: #6c757d; color: white; border: none; border-radius: 4px; cursor: pointer;">
      ← Voltar às Actividades
    </button>
    <h3 style="color: #0d3b66; font-size: 1.3rem; margin-bottom: 15px; border-bottom: 2px solid #d90429; padding-bottom: 5px;">Curso: ${cursoNome}</h3>
    <p style="font-size: 1rem; color: #333; margin: 10px 0;"><strong>Ano Lectivo:</strong> ${anoLectivo} | <strong>Pasta:</strong> ${actNome}</p>
  `;

  try {
    const { dados, deCache, erro } = await listarComCacheEFallback(`actividades/${actId}/${cursoId}`, false);

    if (dados && dados.estrutura) {
      if (erro && deCache) {
        exibirAvisoFallbackScript(containerPai, 'Ligação falhou ou demorou: a mostrar dados em cache.');
      }

      const blocoDoAno = dados.estrutura.find(b => b.ano === anoLectivo);

      if (blocoDoAno && blocoDoAno.ficheiros && blocoDoAno.ficheiros.length > 0) {
        const divTabelaWrapper = document.createElement('div');
        divTabelaWrapper.style.cssText = 'width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; margin-top: 5px;';

        const tabela = document.createElement('table');
        tabela.style.cssText = 'width: 100%; min-width: 500px; border-collapse: collapse; display: table !important;';

        tabela.innerHTML = `
          <thead>
            <tr style="background-color: #f8f9fa; border-bottom: 2px solid #dee2e6; text-align: left;">
              <th style="padding: 10px; width: 60%; white-space: nowrap;">Nome / Referência</th>
              <th style="padding: 10px; width: 20%; white-space: nowrap;">Data de Envio</th>
              <th style="padding: 10px; width: 20%; white-space: nowrap;">Tamanho</th>
            </tr>
          </thead>
          <tbody></tbody>
        `;

        const tbody = tabela.querySelector('tbody');

        // APLICA A ORDENAÇÃO: Modelos em cima, restantes por data decrescente
        const ficheirosOrdenados = ordenarFicheiros(blocoDoAno.ficheiros);
        const agora = new Date();

        for (const item of ficheirosOrdenados) {
          const tr = document.createElement('tr');
          tr.style.cssText = 'border-bottom: 1px solid #e9ecef;';

          // Identifica se é um ficheiro modelo pelo prefixo do nome
          const prefixosPermitidos = ['Modelo_', 'Template_', 'Enunciado_', 'Ficha_', 'Lista_', 'Base_', 'Dados_'];
          const isModelo = prefixosPermitidos.some(prefixo => item.nome && item.nome.startsWith(prefixo));

          let linkBloqueado = false;

          if (isModelo) {
            // MODELOS: Sempre acessíveis e desbloqueados
            linkBloqueado = false;
          } else {
            // SUBMISSÕES NORMAIS: Bloqueadas enquanto a data atual NÃO ultrapassar o fim do prazo
            if (typeof PERIODOS_SUBMISSAO !== 'undefined' &&
              PERIODOS_SUBMISSAO.actividades?.[cursoId]?.[actId]) {
              const prazoAct = PERIODOS_SUBMISSAO.actividades[cursoId][actId];
              if (prazoAct && prazoAct.fim && agora <= new Date(prazoAct.fim)) {
                linkBloqueado = true;
              }
            }
          }

          let conteudoColunaNome = '';

          if (linkBloqueado) {
            conteudoColunaNome = `<span style="color: #6c757d; cursor: not-allowed;">${item.nome} 🔒 <em style="font-size: 0.85em; color: #d93025; font-style: normal;">(Pendente - Prazo a decorrer)</em></span>`;
          } else {
            conteudoColunaNome = isModelo
              ? `<span style="background: #e2f0d9; color: #385723; padding: 2px 6px; border-radius: 4px; font-size: 0.85em; font-weight: bold; margin-right: 6px;">Modelo</span> <a href="${item.url}" class="embed-link" data-title="${item.name || item.nome || 'Documento'}" target="_blank" rel="noopener noreferrer" style="color: #0066cc; font-weight: bold; text-decoration: underline;">${item.nome}</a>`
              : `<a href="${item.url}" class="embed-link" data-title="${item.name || item.nome || 'Documento'}" target="_blank" rel="noopener noreferrer" style="color: #0066cc; text-decoration: underline;">${item.nome}</a>`;
          }

          tr.innerHTML = `
            <td style="padding: 10px; word-break: break-word;">${conteudoColunaNome}</td>
            <td style="padding: 10px; color: #555; white-space: nowrap;">${isModelo ? 'Ficheiro de Apoio' : formatarData(item.data)}</td>
            <td style="padding: 10px; color: #555; white-space: nowrap;">${formatarTamanho(item.tamanho)}</td>
          `;
          tbody.appendChild(tr);
        }

        divTabelaWrapper.appendChild(tabela);
        containerPai.appendChild(divTabelaWrapper);
      } else {
        containerPai.innerHTML += '<p style="color: #666; font-style: italic; margin-top: 15px;">Nenhum ficheiro encontrado nesta atividade.</p>';
      }
    } else {
      containerPai.innerHTML += '<p style="color: #666; font-style: italic; margin-top: 15px;">Não foi possível carregar os ficheiros desta atividade no momento.</p>';
    }
  } catch (e) {
    console.warn('Erro ao carregar detalhes da atividade:', e);
    containerPai.innerHTML += '<p style="color: #666; font-style: italic; margin-top: 15px;">Erro de ligação ao carregar os detalhes da atividade.</p>';
  }
}

// ----------------------------------------------------------------------------
// 8.5. CARREGAMENTO GERAL AO ABRIR A PÁGINA
// ----------------------------------------------------------------------------
async function carregarFicheirosExistentes(forcarRede = false) {
  inicializarSelectsFormulario();

  await Promise.all([
    carregarFicheirosPorSeccao('grupo', 'lista-grupo-container', forcarRede),
    carregarFicheirosPorSeccao('publicacoes', 'lista-publicacoes-container', forcarRede),
    carregarFicheirosActividades('lista-actividades-container', forcarRede)
  ]);
}

document.addEventListener('DOMContentLoaded', () => {
  const btnEnviar = document.getElementById('btn-enviar');
  if (btnEnviar) {
    btnEnviar.addEventListener('click', enviarFicheiro);
  }

  carregarFicheirosExistentes();
});


/* ============================================================================
 * NAVEGAÇÃO SPA E BOTÃO VOLTAR (OFFLINE / TRADICIONAL)
 * ============================================================================ */
function inicializarBotaoVoltar() {
  // Executa APENAS se estiver a correr dentro da app nativa (Android/iOS)
  if (!window.Capacitor || typeof window.Capacitor.isNativePlatform !== 'function' || !window.Capacitor.isNativePlatform()) {
    return;
  }

  // Importa apenas o plugin App do Capacitor para gerir o botão voltar
  import('@capacitor/app').then(({ App }) => {
    App.addListener('backButton', () => {
      const secaoAtual = window.location.hash.replace('#', '') || 'inicio';

      // Se não estiver no início, usa a sua função existente de navegação
      if (secaoAtual !== 'inicio' && typeof navegarParaSecao === 'function') {
        navegarParaSecao('inicio');
      } else {
        App.exitApp();
      }
    });
  }).catch(erro => {
    console.warn('Erro ao carregar o plugin App do Capacitor:', erro);
  });
}

// Inicializa sem bloquear o DOMContentLoaded principal da aplicação
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', inicializarBotaoVoltar);
} else {
  inicializarBotaoVoltar();
}