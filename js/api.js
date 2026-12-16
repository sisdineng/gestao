// =========================================================
// api.js — Camada de comunicação com a API REST.
// Preencha a URL da implantação Apps Script para usar o Google Sheets.
// =========================================================

const API_BASE = '/api';
const GOOGLE_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbx6vEtMWLGLIn8fRDnrnBlW3LOESqCEok38FN3EW3CclRayQULuDQg2eDgXseScUzFm/exec';
const TOKEN_STORAGE_KEY = 'gestao_api_token';

// ========================================================================
// Cache simples em memória (apenas para a tela atual)
// TTL curto (30s) — evita requisições duplicadas na mesma navegação
// Dois F5 limpa o cache e força busca fresca no servidor
// ========================================================================
const CACHE_TTL_MS = 30000; // 30 segundos
const CACHE_PREFIXO = 'api-cache:';
const cacheMemoria = new Map();      // caminho -> { dados, expira }
const requisicoesEmVoo = new Map();  // caminho -> Promise (dedupe de GETs idênticos)

// Recursos cujos caches devem ser limpos quando um recurso muda
const RECURSOS_RELACIONADOS = {
  obras: ['obras', 'cronograma', 'historico', 'relatorio', 'planner'],
  tarefas: ['tarefas', 'cronograma', 'tarefa_pred', 'relatorio', 'planner'],
  cronograma: ['cronograma', 'relatorio', 'planner'],
  usuarios: ['usuarios', 'cronograma', 'planner'],
  tarefa_pred: ['tarefa_pred', 'tarefas', 'cronograma', 'planner'],
  status: ['status', 'planner'],
  planner: ['planner'],
  eap: ['eap']
};

// Retorna { dados } ou null. Dado dentro do TTL vem fresco; fora expirou.
function lerCache(caminho) {
  const agora = Date.now();
  const item = cacheMemoria.get(caminho);
  if (!item) return null;
  if (item.expira > agora) return { dados: clonarDados(item.dados) };
  cacheMemoria.delete(caminho);
  return null;
}

// Devolve uma cópia para a página nunca mutar o objeto do cache
function clonarDados(dados) {
  try {
    if (typeof structuredClone === 'function') return structuredClone(dados);
  } catch { /* cai para o clone por JSON */ }
  try {
    return JSON.parse(JSON.stringify(dados));
  } catch {
    return dados;
  }
}

function gravarCache(caminho, dados) {
  const item = { dados: dados, expira: Date.now() + CACHE_TTL_MS };
  cacheMemoria.set(caminho, item);
}

function invalidarCacheRecursos(recursos) {
  const prefixos = (recursos || []).map(function (recurso) { return '/' + recurso; });
  const casa = function (caminho) {
    return prefixos.some(function (prefixo) {
      return caminho === prefixo || caminho.startsWith(prefixo + '/') || caminho.startsWith(prefixo + '?');
    });
  };

  cacheMemoria.forEach(function (valor, caminho) {
    if (casa(caminho)) cacheMemoria.delete(caminho);
  });
}

// ========================================================================
// Detecção de duplo F5 (recarregar duas vezes em 12s) — limpa cache e força refresh
// ========================================================================
const CHAVE_DUplo_F5 = 'gestao_duplo_f5';
const LIMITE_DUplo_F5_MS = 12000;

function limparTodoCacheLeituraApi() {
  cacheMemoria.clear();
}

function configurarDuploF5() {
  let navegacaoReload = false;
  try {
    const navegacoes = performance.getEntriesByType
      ? performance.getEntriesByType('navigation')
      : [];
    navegacaoReload = Boolean(navegacoes.length && navegacoes[0].type === 'reload');
  } catch {
    navegacaoReload = false;
  }
  if (!navegacaoReload) return;

  let estado = { contagem: 0, ultimo: 0 };
  try {
    estado = JSON.parse(sessionStorage.getItem(CHAVE_DUplo_F5)) || estado;
  } catch {
    estado = { contagem: 0, ultimo: 0 };
  }

  const agora = Date.now();
  const consecutivo = agora - Number(estado.ultimo || 0) <= LIMITE_DUplo_F5_MS;
  const contagem = consecutivo ? Number(estado.contagem || 0) + 1 : 1;

  if (contagem >= 2) {
    limparTodoCacheLeituraApi();
    window.__GESTAO_FORCAR_RECARREGAMENTO_DADOS__ = true;
    try {
      sessionStorage.removeItem(CHAVE_DUplo_F5);
    } catch {
      // Cache limpo mesmo sem sessionStorage.
    }
    return;
  }

  try {
    sessionStorage.setItem(CHAVE_DUplo_F5, JSON.stringify({
      contagem: contagem,
      ultimo: agora
    }));
  } catch {
    // Sem persistência, o segundo F5 não pode ser detectado nesta sessão.
  }
}

configurarDuploF5();

// Extrai o recurso (primeiro segmento do caminho): '/obras/12' → 'obras'
function recursoDoCaminho(caminho) {
  const partes = String(caminho).split('?')[0].split('/').filter(Boolean);
  return partes[0] || '';
}

// Rotas de autenticação nunca são cacheadas (aceita com ou sem prefixo /api)
function eRotaAuth(caminho) {
  return /^\/(api\/)?auth\//.test(String(caminho));
}

function recursosParaInvalidar(caminho) {
  const recurso = recursoDoCaminho(caminho);
  const relacionados = RECURSOS_RELACIONADOS[recurso] || [recurso];
  return relacionados.concat('historico', 'relatorio');
}

// ========================================================================
// Requisição (com cache simples em memória + dedupe nas leituras)
// ========================================================================
async function requisicao(caminho, opcoes = {}) {
  const metodo = String(opcoes.method || 'GET').toUpperCase();

  // Suporta opção query para construir URL com parâmetros
  const query = opcoes.query;
  if (query && typeof query === 'object') {
    const params = new URLSearchParams();
    for (const [chave, valor] of Object.entries(query)) {
      if (valor !== undefined && valor !== null) params.append(chave, String(valor));
    }
    const qs = params.toString();
    if (qs) caminho += (caminho.includes('?') ? '&' : '?') + qs;
  }

  // Escritas: não usa cache e invalida as listas relacionadas
  if (metodo !== 'GET') {
    if (eRotaAuth(caminho)) {
      const r = await requisicaoReal(caminho, opcoes);
      return r.data || r;
    }
    const resultado = await requisicaoReal(caminho, opcoes);
    const recursos = recursosParaInvalidar(caminho);
    invalidarCacheRecursos(recursos);
    return resultado.data || resultado;
  }

  // Leitura: cache primeiro (autenticação nunca é cacheada)
  if (!eRotaAuth(caminho)) {
    // Verifica flag de duplo F5 para forçar busca fresca
    const forcarRefresh = window.__GESTAO_FORCAR_RECARREGAMENTO_DADOS__ === true;
    if (forcarRefresh) {
      window.__GESTAO_FORCAR_RECARREGAMENTO_DADOS__ = false;
    }

    const cacheado = forcarRefresh ? null : lerCache(caminho);
    if (cacheado) return cacheado.dados;

    // Dedupe: chamadas idênticas simultâneas compartilham a mesma requisição
    if (requisicoesEmVoo.has(caminho)) {
      return requisicoesEmVoo.get(caminho);
    }
    const promessa = requisicaoReal(caminho, opcoes).then(
      function (resultado) {
        const dados = resultado.data || resultado;
        gravarCache(caminho, dados);
        requisicoesEmVoo.delete(caminho);
        return dados;
      },
      function (erro) {
        requisicoesEmVoo.delete(caminho);
        throw erro;
      }
    );
    requisicoesEmVoo.set(caminho, promessa);
    return promessa;
  }

  const r = await requisicaoReal(caminho, opcoes);
  return r.data || r;
}

// ========================================================================
// Requisição real ao backend (Apps Script ou API local)
// ========================================================================
async function requisicaoReal(caminho, opcoes = {}) {
  if (GOOGLE_APPS_SCRIPT_URL) {
    return requisicaoAppsScript(caminho, opcoes);
  }

  const config = {
    method: opcoes.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
    credentials: 'same-origin'
  };
  if (opcoes.body) {
    config.body = typeof opcoes.body === 'string' ? opcoes.body : JSON.stringify(opcoes.body);
  }
  const resp = await fetch(API_BASE + caminho, config);
  let dados;
  try {
    dados = await resp.json();
  } catch {
    throw new Error('Resposta inválida da API.');
  }
  if (!resp.ok) {
    const erro = new Error(dados.erro || `Erro na requisição (HTTP ${resp.status})`);
    erro.status = resp.status;
    throw erro;
  }
  return { data: dados, headers: resp.headers };
}

// Limite de espera por requisição: o Apps Script tem cold start e, na prática,
// parte das chamadas fica presa por mais de 1 min. Melhor falhar rápido e
// tentar de novo (a repetição costuma cair numa execução já quente, ~2s).
// AUMENTADO para 35s para cobrir cold start + leitura completa da planilha na 1ª página.
// O Apps Script tem limite de 30s execução, mas o fetch pode levar mais pra responder.
const TEMPO_LIMITE_REQ_MS = 35000;
const TENTATIVAS_GET = 3;
// Escritas (POST/PUT/DELETE) NÃO são repetidas (não idempotentes: repetir
// arriscaria gravar em dobro). Como só têm UMA chance, o timeout delas precisa
// cobrir uma execução fria completa do Apps Script — gravação invalida o cache
// de listas e escreve na planilha, o que costuma passar de 8s.
const TEMPO_LIMITE_ESCRITA_MS = 30000;

// ========================================================================
// Escalonamento de requisições ao Apps Script
// ---------------------------------------------------------------------
// O Apps Script serializa execuções do mesmo usuário: disparar várias
// chamadas em paralelo não ganha tempo — só empilha a fila do servidor,
// e cada cliente ainda reapete com timeout, multiplicando a carga e
// travando as requisições seguintes. Aqui as chamadas saem ESCALONADAS:
//   - no máximo LIMITE_CONCORRENTES em voo ao mesmo tempo;
//   - INTERVALO_ENTRE_ENVIOS entre um envio e o próximo;
//   - o slot fica retido durante as tentativas de repetição (evita que
//     as repetições de várias chamadas colidam entre si).
// As páginas continuam chamando em paralelo; o escalonador é transparente.
const LIMITE_CONCORRENTES_APPS_SCRIPT = 2;
const INTERVALO_ENTRE_ENVIOS_MS = 150;
const ESPERA_ENTRE_TENTATIVAS_MS = 2000; // 2s entre tentativas (aquece a instância)

let execucoesAtivasAppsScript = 0;
let filaEsperaAppsScript = [];       // resolvers de promessas à espera de slot
let proximoEnvioPermitidoEm = 0;     // carimbo do próximo envio escalonado

function despacharFilaAppsScript() {
  if (execucoesAtivasAppsScript >= LIMITE_CONCORRENTES_APPS_SCRIPT) return;
  const resolver = filaEsperaAppsScript.shift();
  if (!resolver) return;
  execucoesAtivasAppsScript++;
  const agora = Date.now();
  const espera = Math.max(0, proximoEnvioPermitidoEm - agora);
  proximoEnvioPermitidoEm = Math.max(agora, proximoEnvioPermitidoEm) + INTERVALO_ENTRE_ENVIOS_MS;
  setTimeout(function () {
    let liberado = false;
    resolver(function liberarSlot() {
      if (liberado) return;
      liberado = true;
      execucoesAtivasAppsScript--;
      despacharFilaAppsScript();
    });
  }, espera);
}

function aguardarVezAppsScript() {
  return new Promise(function (resolver) {
    filaEsperaAppsScript.push(resolver);
    despacharFilaAppsScript();
  });
}

function aguardar(ms) {
  return new Promise(function (resolver) { setTimeout(resolver, ms); });
}

async function buscarComLimite(url, config, limiteMs) {
  const controlador = new AbortController();
  const temporizador = setTimeout(function () { controlador.abort(); }, limiteMs);
  try {
    return await fetch(url, Object.assign({}, config, { signal: controlador.signal }));
  } finally {
    clearTimeout(temporizador);
  }
}

async function requisicaoAppsScript(caminho, opcoes = {}) {
  const url = new URL(API_BASE + caminho, window.location.origin);
  const query = Object.fromEntries(new URLSearchParams(url.search));
  const token = sessionStorage.getItem(TOKEN_STORAGE_KEY);
  const metodo = String(opcoes.method || 'GET').toUpperCase();
  const customHeaders = { ...(opcoes.headers || {}) };
  const config = {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    credentials: 'omit',
    body: JSON.stringify({
      path: url.pathname,
      method: metodo,
      body: opcoes.body || {},
      query,
      token,
      headers: customHeaders
    })
  };
  let resp;
  const liberarSlot = await aguardarVezAppsScript();
  const limiteMs = metodo !== 'GET' ? TEMPO_LIMITE_ESCRITA_MS : TEMPO_LIMITE_REQ_MS;
  try {
    try {
      resp = await buscarComLimite(GOOGLE_APPS_SCRIPT_URL, config, limiteMs);
    } catch (erroRede) {
      // Detecta timeout/abort do fetch
      const eTimeout = erroRede.name === 'AbortError' || String(erroRede).includes('Abort');
      if (metodo !== 'GET') {
        throw new Error(eTimeout
          ? 'A API demorou demais para responder (timeout). Tente novamente.'
          : 'Erro de conexão: ' + (erroRede.message || erroRede));
      }
      let ultimoErro = erroRede;
      for (let tentativa = 1; tentativa < TENTATIVAS_GET; tentativa++) {
        await aguardar(ESPERA_ENTRE_TENTATIVAS_MS * tentativa);
        try {
          resp = await buscarComLimite(GOOGLE_APPS_SCRIPT_URL, config, TEMPO_LIMITE_REQ_MS);
          ultimoErro = null;
          break;
        } catch (erroTentativa) {
          ultimoErro = erroTentativa;
        }
      }
      if (ultimoErro) {
        const msg = ultimoErro.name === 'AbortError' || String(ultimoErro).includes('Abort')
          ? 'A API demorou demais para responder (timeout) após várias tentativas. O Apps Script pode estar em cold start — aguarde alguns segundos e recarregue.'
          : 'A API não respondeu após várias tentativas: ' + (ultimoErro.message || ultimoErro);
        throw new Error(msg);
      }
    }
  } finally {
    liberarSlot();
  }
  // Se não houve resposta (timeout em todas as tentativas), resp será undefined
  if (!resp) {
    throw new Error('Sem resposta do servidor (timeout). Tente recarregar a página.');
  }
  let dados;
  try {
    const texto = await resp.text();
    console.log('[api.js] Raw response text length:', texto.length, 'preview:', texto.slice(0, 200));
    if (!texto || texto.trim() === '') {
      throw new Error('Resposta vazia do servidor (Apps Script pode ter estourado o tempo de execução de 30s). Tente recarregar.');
    }
    dados = JSON.parse(texto);
    console.log('[api.js] Parsed JSON keys:', Object.keys(dados));
  } catch (e) {
    if (e instanceof SyntaxError) {
      throw new Error('Resposta inválida da API do Google Apps Script (não é JSON).');
    }
    throw e;
  }
  if (!resp.ok || dados.erro) {
    const erro = new Error(dados.erro || `Erro na requisição (HTTP ${resp.status})`);
    erro.status = resp.status;
    throw erro;
  }
  if (dados.token) sessionStorage.setItem(TOKEN_STORAGE_KEY, dados.token);
  if ((opcoes.method || 'GET') === 'POST' && url.pathname === '/api/auth/logout') {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
  return { data: dados.data !== undefined ? dados.data : dados, etag: dados.etag };
}

// window.api garante que o objeto fica global (acessível em todos os scripts)
window.api = {
  // ===== Autenticação =====
  auth: {
    login: (email, senha) => requisicao('/auth/login', { method: 'POST', body: { email, senha } }),
    configurarAdministrador: (dados) => requisicao('/auth/setup-admin', { method: 'POST', body: dados }),
    logout: () => requisicao('/auth/logout', { method: 'POST' }),
    me: () => requisicao('/auth/me'),
    definirSenha: (email, senha, codigo) => requisicao('/auth/senha', { method: 'POST', body: { email, senha, codigo } })
  },

  // ===== Obras =====
  obras: {
    listar: () => listarEmPaginas('/obras'),
    buscar: (id) => requisicao(`/obras/${id}`),
    criar: (dados) => requisicao('/obras', { method: 'POST', body: dados }),
    atualizar: (id, dados) => requisicao(`/obras/${id}`, { method: 'PUT', body: dados }),
    excluir: (id) => requisicao(`/obras/${id}`, { method: 'DELETE' }),
    avancarStatus: (id, dados) => requisicao(`/obras/${id}/avancar-status`, { method: 'POST', body: dados })
  },

  // ===== Tarefas =====
  tarefas: {
    listar: () => listarEmPaginas('/tarefas'),
    buscar: (id) => requisicao(`/tarefas/${id}`),
    criar: (dados) => requisicao('/tarefas', { method: 'POST', body: dados }),
    atualizar: (id, dados) => requisicao(`/tarefas/${id}`, { method: 'PUT', body: dados }),
    excluir: (id) => requisicao(`/tarefas/${id}`, { method: 'DELETE' })
  },

  tarefaPred: {
    listar: () => listarEmPaginas('/tarefa_pred'),
    salvar: (idTarefa, predecessoras) => requisicao('/tarefa_pred', {
      method: 'POST',
      body: { id_tarefa: idTarefa, predecessoras }
    })
  },

  // ===== Cronograma =====
  cronograma: {
    listar: () => listarEmPaginas('/cronograma'),
    dados: (modo = 'resumo', page = 1, pageSize = 200) => requisicao('/cronograma/dados', { query: { modo, page, pageSize } }),
    salvar: (dados) => requisicao('/cronograma', { method: 'POST', body: dados }),
    atualizar: (id, dados) => requisicao(`/cronograma/${id}`, { method: 'PUT', body: dados }),
    excluir: (id) => requisicao(`/cronograma/${id}`, { method: 'DELETE' })
  },

  // ===== Usuários =====
  usuarios: {
    listar: () => listarEmPaginas('/usuarios'),
    buscar: (q, limite = 10) => requisicao(`/usuarios/busca?q=${encodeURIComponent(q)}&limite=${limite}`),
    porMatricula: (matricula) => requisicao(`/usuarios/matricula/${encodeURIComponent(matricula)}`),
    criar: (dados) => requisicao('/usuarios', { method: 'POST', body: dados }),
    atualizar: (id, dados) => requisicao(`/usuarios/${id}`, { method: 'PUT', body: dados }),
    definirSituacao: (id, situacao) => requisicao(`/usuarios/${id}/situacao`, { method: 'PATCH', body: { situacao } }),
    redefinirSenha: (id, senha) => requisicao(`/usuarios/${id}/senha`, { method: 'POST', body: { senha } })
  },

  // ===== Status e listas =====
  status: {
    geral: () => requisicao('/status/geral'),
    tarefas: () => requisicao('/status/tarefas'),
    financeiro: () => requisicao('/status/financeiro'),
    tiposProposta: () => requisicao('/status/tipos-proposta')
  },

  // ===== Histórico =====
  historico: {
    listar: (idObra) => requisicao(`/historico${idObra ? `?obra=${idObra}` : ''}`)
  },

  // ===== Relatório =====
  relatorio: {
    listar: () => requisicao('/relatorio')
  },

  // ===== Lotes (1 execução no Apps Script no lugar de várias) =====
  lote: {
    planner: (modo = 'resumo') => requisicao('/planner/dados', { query: { modo } }),
    obras: () => requisicao('/obras/dados')
  },

  // ===== EAP (Estrutura Analítica do Projeto) =====
  eap: {
    cadastros: () => listarEmPaginas('/eap/cadastros'),
    criarCadastro: (dados) => requisicao('/eap/cadastros', { method: 'POST', body: dados }),
    atualizarCadastro: (id, dados) => requisicao(`/eap/cadastros/${encodeURIComponent(id)}`, { method: 'PUT', body: dados }),
    excluirCadastro: (id) => requisicao(`/eap/cadastros/${id}`, { method: 'DELETE' }),
    tarefas: () => listarEmPaginas('/eap'),
    criarTarefa: (dados) => requisicao('/eap', { method: 'POST', body: dados }),
    atualizarTarefa: (eap, idTarefa, dados) => requisicao(`/eap/${encodeURIComponent(eap)}/tarefas/${encodeURIComponent(idTarefa)}`, { method: 'PUT', body: dados }),
    excluirTarefa: (eap, idTarefa) => requisicao(`/eap/${eap}/tarefas/${idTarefa}`, { method: 'DELETE' })
  },

  // ===== Observações =====
  observacoes: {
    listarObra: (idObra) => requisicao(`/obras/${idObra}/observacoes`),
    listarTarefa: (idTarefa) => requisicao(`/tarefas/${idTarefa}/observacoes`),
    criarObra: (idObra, dados) => requisicao(`/obras/${idObra}/observacoes`, { method: 'POST', body: dados }),
    criarTarefa: (idTarefa, dados) => requisicao(`/tarefas/${idTarefa}/observacoes`, { method: 'POST', body: dados })
  }
};

// Mantém compatibilidade com os scripts antigos que chamam api.getObras() etc.
window.api.getObras = () => window.api.obras.listar();
window.api.getTarefas = () => window.api.tarefas.listar();
window.api.getUsuarios = () => window.api.usuarios.listar();
window.api.getCronograma = () => window.api.cronograma.listar();
window.api.chamarApi = requisicao;
window.api.limparCacheDados = function () {
  limparTodoCacheLeituraApi();
};

// ========================================================================
// Listas paginadas
// ---------------------------------------------------------------------
// O backend (code.gs) aceita ?page=N&pageSize=N e devolve
// { itens, pagina, total_paginas, ... }. Aqui percorremos as páginas e
// devolvemos o array completo — as chamadas continuam transparentes para
// as páginas. Cada requisição de página é leve, passa pela fila
// escalonada e é cacheada individualmente (TTL 30s + invalidação por
// recurso, que já cobre caminhos com query).
// Compatibilidade: se o backend implantado ainda não pagina (responde o
// array completo), usamos a resposta como está.
const TAMANHO_PADRAO_PAGINA = 50;   // menor = request mais rápido (evita timeout 30s do Apps Script)
const MAXIMO_PAGINAS_LISTA = 200;   // salvaguarda contra loop infinito

async function listarEmPaginas(caminhoBase, tamanhoPagina) {
  const tamanho = Number(tamanhoPagina) > 0 ? Number(tamanhoPagina) : TAMANHO_PADRAO_PAGINA;
  const separador = caminhoBase.indexOf('?') === -1 ? '?' : '&';
  const itens = [];

  // Paginação obrigatória para listas principais (obras, tarefas, usuarios, cronograma, tarefa_pred, eap/cadastros, eap)
  // O fallback sem paginação causava timeout no Apps Script (lê tudo de uma vez).
  // Com pageSize=50, cada request é leve e completa < 5s.
  // PRIMEIRA PÁGINA: retry com timeout maior (backend lê tudo na 1ª vez)
  const MAX_TENTATIVAS_PAGINA_1 = 3;

  for (let pagina = 1; pagina <= MAXIMO_PAGINAS_LISTA; pagina++) {
    const isPrimeiraPagina = pagina === 1;
    const maxTentativas = isPrimeiraPagina ? MAX_TENTATIVAS_PAGINA_1 : 1;

    let resposta = null;
    for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
      try {
        resposta = await requisicao(caminhoBase + separador + 'page=' + pagina + '&pageSize=' + tamanho);
        break; // sucesso
      } catch (e) {
        if (tentativa === maxTentativas) throw e;
        // Aguarda mais entre tentativas da página 1
        const espera = isPrimeiraPagina ? 3000 * tentativa : 1000;
        console.warn('[api.js] Tentativa', tentativa, 'falhou para', caminhoBase, 'página', pagina, '- retry em', espera, 'ms:', e.message);
        await new Promise(r => setTimeout(r, espera));
      }
    }

    // Backend sem paginação (compatibilidade) — retorna array direto
    if (Array.isArray(resposta)) return resposta;

    // Backend devolveu erro — propaga
    if (resposta && resposta.erro) {
      throw new Error(resposta.erro);
    }

    // Resposta inválida (vazia, {}, etc.) — trata como fim da lista
    if (!resposta || !Array.isArray(resposta.itens)) {
      console.warn('[api.js] Resposta inválida na página', pagina, 'de', caminhoBase, '- parando.', {
        resposta,
        tipo: typeof resposta,
        chaves: resposta && typeof resposta === 'object' ? Object.keys(resposta) : 'N/A',
        json: JSON.stringify(resposta)
      });
      break;
    }

    itens.push.apply(itens, resposta.itens);

    // Fim da lista
    if (!resposta.itens.length || pagina >= Number(resposta.total_paginas || 1)) break;
  }

  return itens;
}