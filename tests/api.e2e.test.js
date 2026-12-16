// Harness: carrega o js/api.js REAL em Node com stubs de browser e valida a
// cadeia completa (fila escalonada + paginação + fallback) contra três
// comportamentos possíveis do backend.
'use strict';
const fs = require('fs');
const path = require('path');

function carregarApi(mockFetch) {
  const sandbox = {
    window: {},
    sessionStorage: {
      _d: new Map(),
      getItem(k) { return this._d.has(k) ? this._d.get(k) : null; },
      setItem(k, v) { this._d.set(k, String(v)); },
      removeItem(k) { this._d.delete(k); },
    },
    fetch: mockFetch,
    AbortController: global.AbortController,
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)), // acelera escalonamento
    clearTimeout,
    URL: global.URL,
    URLSearchParams: global.URLSearchParams,
    Date,
    Promise,
    structuredClone,
  };
  sandbox.window.location = { origin: 'http://localhost:8077' };
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'js', 'api.js'), 'utf8');
  const fn = new Function('window', 'sessionStorage', 'fetch', 'AbortController', 'setTimeout', 'clearTimeout', 'URL', 'URLSearchParams', codigo);
  fn(sandbox.window, sandbox.sessionStorage, sandbox.fetch, sandbox.AbortController, sandbox.setTimeout, sandbox.clearTimeout, sandbox.URL, sandbox.URLSearchParams);
  return sandbox.window.api;
}

function gerarTarefas(n) {
  return Array.from({ length: n }, (_, i) => ({ id_tarefa: i + 1, descricao: 'T' + (i + 1) }));
}

function paginar(dados, query) {
  const pagina = parseInt(query.page, 10) || 0;
  const tamanho = parseInt(query.pageSize, 10) || 0;
  if (!pagina || !tamanho) return dados;
  const inicio = (pagina - 1) * tamanho;
  return {
    success: true, pagina, tamanho_pagina: tamanho, total: dados.length,
    total_paginas: Math.max(1, Math.ceil(dados.length / tamanho)),
    itens: dados.slice(inicio, inicio + tamanho),
  };
}

function respostaJson(obj) {
  return { ok: true, status: 200, json: async () => obj };
}

async function main() {
  const tarefas = gerarTarefas(540);
  let falhas = 0;
  const checar = (nome, cond, extra) => {
    console.log((cond ? 'OK  ' : 'FALHA') + ' ' + nome + (extra ? ' | ' + extra : ''));
    if (!cond) falhas++;
  };

  // ---------- Cenário 1: backend NOVO (paginado) ----------
  let chamadas = 0;
  let api = carregarApi(async (url, config) => {
    chamadas++;
    const pedido = JSON.parse(config.body);
    if (pedido.path !== '/api/tarefas') throw new Error('rota inesperada ' + pedido.path);
    return respostaJson(paginar(tarefas, pedido.query));
  });
  chamadas = 0;
  const r1 = await api.tarefas.listar();
  checar('backend paginado: 540 itens concatenados', r1.length === 540 && r1[539].id_tarefa === 540, r1.length + ' itens');
  checar('backend paginado: 3 requisições de página', chamadas === 3, chamadas + ' chamadas');

  // 2ª chamada: deve vir do cache (0 chamadas novas)
  await api.tarefas.listar();
  checar('backend paginado: 2ª leitura vem do cache', chamadas === 3, chamadas + ' chamadas');

  // ---------- Cenário 2: backend ANTIGO (array completo, ignora query) ----------
  api = carregarApi(async (url, config) => {
    chamadas++;
    return respostaJson(tarefas);
  });
  chamadas = 0;
  const r2 = await api.tarefas.listar();
  checar('backend antigo: fallback devolve array completo', r2.length === 540 && chamadas === 1, r2.length + ' itens em ' + chamadas + ' chamada(s)');

  // ---------- Cenário 3: backend devolvendo HTML (implantação quebrada) ----------
  api = carregarApi(async () => ({
    ok: true, status: 200,
    json: async () => { throw new SyntaxError('Unexpected token < in JSON'); },
  }));
  let erroHtml = null;
  try { await api.tarefas.listar(); } catch (e) { erroHtml = e.message; }
  checar('backend com HTML: falha clara ("Resposta inválida...")',
    erroHtml === 'Resposta inválida da API do Google Apps Script.', erroHtml);

  // ---------- Cenário 4: paralelismo real das 6 listas do planner ----------
  const emVoo = { valor: 0, pico: 0 };
  const listas = {
    '/api/tarefas': tarefas, '/api/obras': gerarTarefas(7), '/api/usuarios': gerarTarefas(3),
  };
  api = carregarApi(async (url, config) => {
    emVoo.valor++;
    emVoo.pico = Math.max(emVoo.pico, emVoo.valor);
    await new Promise(r => setTimeout(r, 5));
    const pedido = JSON.parse(config.body);
    const dados = listas[pedido.path];
    emVoo.valor--;
    if (!dados) throw new Error('rota ' + pedido.path);
    return respostaJson(paginar(dados, pedido.query));
  });
  const resultados = await Promise.allSettled([
    api.obras.listar(), api.tarefas.listar(), api.usuarios.listar(),
    api.cronograma.listar().catch(e => e), api.tarefaPred.listar().catch(e => e),
    api.status.tarefas().catch(e => e),
  ]);
  const okLista = resultados[0].status === 'fulfilled' && resultados[1].status === 'fulfilled';
  checar('planner: chamadas simultâneas resolvem pela fila', okLista,
    'pico de concorrência=' + emVoo.pico);
  checar('fila respeita limite de 2 em voo', emVoo.pico <= 2, 'pico=' + emVoo.pico);

  console.log(falhas === 0 ? '\nTODOS OS CENÁRIOS OK' : '\n' + falhas + ' FALHAS');
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch(e => { console.error('ERRO DO HARNESS:', e); process.exit(1); });
