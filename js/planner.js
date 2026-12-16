// planner.js — Planner em modelo Kanban por STATUS (100% via planilha / code.gs)
// Colunas do quadro = status da tarefa (À Iniciar | Em Andamento | Concluído)
// Estrutura conforme a aba "Tarefas" da planilha:
// ID_Tarefa | ID_Projeto | Nome | Descrição | Prioridade | Data_Vencimento | Status |
// ID_Responsável | Esforço_Estimado | Previsão Inicio | Previsão_Termino | Data_Inicio | Data_Conclusão |
// Data_criação | observação
// O NOME da tarefa é a coluna Descrição da planilha.
// Referências resolvidas por nome:
//   ID_Responsável -> aba Usuários (ID_Usuário -> Nome)
//   ID_Projeto     -> aba Geral (id -> Interessado), filtrada p/ CONTRATO EM ANDAMENTO
//   Tipo           -> ID da aba status_tarefas
// CRONOGRAMA: datas previstas e percentual são derivados da aba Tarefas.
//   - Predecessoras, tipo de vínculo e latência ficam em tarefa_pred.
//   - As datas previstas permanecem separadas das datas reais.

// ===== URL da API (definida no auth.js; fallback para não quebrar sem ele) =====
// ===== Adaptador: chama o backend Node (REST) via window.api =====
// Leituras iniciais do Planner usam o endpoint em lote /planner/dados para
// carregar as listas necessárias em uma única execução do Apps Script.
async function chamarApiPlanner(action, dados) {
  dados = dados || {};
  if (typeof window.api === 'undefined') {
    return { success: false, erro: 'api.js não carregou' };
  }
  try {
    switch (action) {
      case 'getPlannerDados': {
        const lote = await window.api.lote.planner();
        return {
          success: Boolean(lote && lote.success),
          erro: lote && lote.erro,
          dados: lote
        };
      }
      case 'getStatusTarefas': {
        const status = await window.api.status.tarefas();
        return { success: true, status };
      }
      case 'getUsuarios': {
        const usuarios = (await window.api.usuarios.listar()).map(u => ({
          id: u.id_usuario,
          nome: u.nome,
          email: u.email || ''
        }));
        return { success: true, usuarios };
      }
      case 'getObras': {
        const obras = await window.api.obras.listar();
        return { success: true, obras };
      }
      case 'getTarefas': {
        const tarefas = (await window.api.tarefas.listar()).map(t => ({
          ...t,
          id: t.id_tarefa,
          esforco: t.esforco_estimado_dias ?? ''
        }));
        return { success: true, tarefas };
      }
      case 'getCronograma': {
        const tarefas = await window.api.tarefas.listar();
        const predecessoras = await window.api.tarefaPred.listar();
        const porTarefa = new Map();
        (predecessoras || []).forEach(function(vinculo) {
          const id = String(vinculo.id_tarefa || '');
          if (!id) return;
          const ids = porTarefa.get(id) || [];
          if (vinculo.id_predecessora) ids.push(String(vinculo.id_predecessora));
          porTarefa.set(id, ids);
        });
        const cronograma = (tarefas || []).map(function(tarefa) {
          const id = String(tarefa.id_tarefa || '');
          return {
            id_cronograma: id,
            id_tarefa: id,
            id_obra: tarefa.id_projeto || '',
            inicio: tarefa.previsao_inicio || '',
            fim: tarefa.previsao_termino || tarefa.data_vencimento || '',
            percentual_concluido: Math.max(0, Math.min(100,
              Number(tarefa.percentual_concluido) ||
              (String(tarefa.status || '').toUpperCase().startsWith('CONCLU') ? 100 : 0))),
            predecessora: (porTarefa.get(id) || []).join(',')
          };
        });
        return { success: true, cronograma };
      }
      case 'getTarefaPred': {
        const predecessoras = await window.api.tarefaPred.listar();
        return { success: true, predecessoras };
      }
      case 'salvarTarefaPred': {
        const predecessoras = await window.api.tarefaPred.salvar(dados.id_tarefa, dados.predecessoras);
        return { success: true, predecessoras };
      }
      case 'salvarTarefa': {
        const campos = { ...dados };
        if (campos.esforco !== undefined) {
          campos.esforco_estimado_dias = campos.esforco;
          delete campos.esforco;
        }
        const { id, ...resto } = campos;
        const tarefa = id
          ? await window.api.tarefas.atualizar(String(id), resto)
          : await window.api.tarefas.criar(resto);
        return { success: true, id: tarefa.id_tarefa };
      }
      case 'salvarCronograma': {
          await window.api.tarefas.atualizar(String(dados.id_tarefa), {
            id_projeto: dados.id_obra || '',
            previsao_inicio: dados.inicio || '',
            previsao_termino: dados.fim || '',
            percentual_concluido: dados.percentual_concluido
          });
          if (dados.predecessora) {
            await window.api.tarefaPred.salvar(String(dados.id_tarefa),
              String(dados.predecessora).split(',').map(function(id) {
                return { id_predecessora: id.trim(), tipo: 'termino-inicio', latencia: 0 };
              }).filter(function(vinculo) { return vinculo.id_predecessora; }));
          }
          return { success: true, id: String(dados.id_tarefa) };
      }
      // Caso exista excluir no arquivo completo, é só adicionar:
      // case 'excluirTarefa': { await window.api.tarefas.excluir(String(dados.id)); return { success: true }; }
      default:
        return { success: false, erro: 'Ação desconhecida: ' + action };
    }
  } catch (err) {
    return { success: false, erro: err.message || 'Erro de conexão com o servidor' };
  }
}

// ===== Colunas do Kanban = status da tarefa =====
const STATUS_KANBAN = [
  { nome: 'À Iniciar',    icone: window.Icones ? window.Icones.svg('iniciar', 14) : '⏳' },
  { nome: 'Em Andamento', icone: window.Icones ? window.Icones.svg('andamento', 14) : '🔄' },
  { nome: 'Concluído',    icone: window.Icones ? window.Icones.svg('concluido', 14) : '✅' }
];

// ===== Tipos de tarefa (Tarefas.tipo -> status_tarefas.id) =====
const TIPOS_TAREFA_BASE = [
  { id: 1, nome: 'Levantamento de Campo',          icone: window.Icones ? window.Icones.svg('campo', 14) : '📍' },
  { id: 2, nome: 'Elaboração de Projeto',          icone: window.Icones ? window.Icones.svg('elaboracao', 14) : '📐' },
  { id: 3, nome: 'Projeto em Analise',             icone: window.Icones ? window.Icones.svg('busca', 14) : '🔍' },
  { id: 4, nome: 'Cotação/Aquisição de Materiais', icone: window.Icones ? window.Icones.svg('carrinho', 14) : '🛒' },
  { id: 5, nome: 'Execução da Obra',               icone: window.Icones ? window.Icones.svg('obra', 14) : '🏗️' },
  { id: 6, nome: 'Solicitação de Comissionamento', icone: window.Icones ? window.Icones.svg('upload', 14) : '📤' },
  { id: 7, nome: 'Analise de Comissionamento',     icone: window.Icones ? window.Icones.svg('comissionamento', 14) : '✅' },
  { id: 8, nome: 'Elaboração de Proposta',         icone: window.Icones ? window.Icones.svg('elaboracao', 14) : '📝' }
];

let TIPOS_TAREFA_ATIVOS = [...TIPOS_TAREFA_BASE];
let tiposTarefaCarregamento = null;

async function carregarTiposTarefa() {
  if (tiposTarefaCarregamento) return tiposTarefaCarregamento;
  tiposTarefaCarregamento = (async function () {
    const r = await chamarApiPlanner('getStatusTarefas');
    if (!r.success || !Array.isArray(r.status)) {
      throw new Error(r.erro || 'Não foi possível carregar os tipos de tarefa.');
    }
    if (r.status.length) {
      TIPOS_TAREFA_ATIVOS = r.status.map(function (s) {
        const base = TIPOS_TAREFA_BASE.find(function (b) { return String(b.id) === String(s.id); });
        return { id: s.id, nome: s.nome || '', icone: base ? base.icone : '•' };
      });
    }
    return TIPOS_TAREFA_ATIVOS;
  })();

  try {
    return await tiposTarefaCarregamento;
  } finally {
    tiposTarefaCarregamento = null;
  }
}

function tipoTarefaPorId(id) {
  return TIPOS_TAREFA_ATIVOS.find(function (s) { return String(s.id) === String(id); }) || null;
}

// Cor do selo de cada tipo (mesma paleta das etiquetas de status da tela obras)
function classeCorTipo(id) {
  const cores = {
    1: 'tipo-cor-1', 2: 'tipo-cor-2', 3: 'tipo-cor-3', 4: 'tipo-cor-4',
    5: 'tipo-cor-5', 6: 'tipo-cor-6', 7: 'tipo-cor-7', 8: 'tipo-cor-8'
  };
  return cores[id] || 'tipo-cor-0';
}

// ===== Seletor visual de tipo (ícone + cor, como as opções de status da tela obras) =====
// O <select> nativo continua existindo (oculto) para o formulário; por cima dele
// renderizamos um botão com o tipo escolhido e um painel de opções com ícones coloridos.
function montarTipoSeletor() {
  const select = document.getElementById('tarefa-tipo');
  if (!select || select.dataset.seletorMontado === 'true') return;
  select.dataset.seletorMontado = 'true';
  select.classList.add('tipo-select-nativo');

  const wrapper = document.createElement('div');
  wrapper.className = 'tipo-seletor';

  const botao = document.createElement('button');
  botao.type = 'button';
  botao.id = 'tarefa-tipo-display';
  botao.className = 'tipo-seletor-botao';
  botao.setAttribute('aria-haspopup', 'listbox');

  const painel = document.createElement('div');
  painel.className = 'tipo-seletor-painel';
  painel.hidden = true;

  painel.innerHTML = Array.prototype.map.call(select.options, function (op) {
    const tipo = tipoTarefaPorId(op.value);
    return (
      '<button type="button" class="tipo-seletor-opcao" role="option" data-valor="' + op.value + '">' +
        '<span class="tipo-selo ' + classeCorTipo(op.value) + '">' + (tipo ? tipo.icone : '') + '</span>' +
        '<span class="tipo-opcao-nome">' + (tipo ? tipo.nome : op.textContent.trim()) + '</span>' +
      '</button>'
    );
  }).join('');

  select.parentNode.insertBefore(wrapper, select);
  wrapper.appendChild(botao);
  wrapper.appendChild(painel);
  wrapper.appendChild(select);

  botao.addEventListener('click', function (e) {
    e.stopPropagation();
    painel.hidden = !painel.hidden;
  });

  painel.addEventListener('click', function (e) {
    const opcao = e.target.closest('.tipo-seletor-opcao');
    if (!opcao) return;
    select.value = opcao.dataset.valor;
    atualizarTipoSeletor();
    painel.hidden = true;
  });

  document.addEventListener('click', function (e) {
    if (!wrapper.contains(e.target)) painel.hidden = true;
  });

  select.addEventListener('change', atualizarTipoSeletor);

  atualizarTipoSeletor();
}

function atualizarTipoSeletor() {
  const select = document.getElementById('tarefa-tipo');
  const botao = document.getElementById('tarefa-tipo-display');
  if (!select || !botao) return;
  const tipo = tipoTarefaPorId(select.value);
  botao.innerHTML =
    '<span class="tipo-selo ' + classeCorTipo(select.value) + '">' + (tipo ? tipo.icone : '') + '</span>' +
    '<span class="tipo-seletor-nome">' + (tipo ? tipo.nome : 'Selecione o tipo') + '</span>' +
    (window.Icones ? window.Icones.svg('seta-baixo', 14) : '');
  document.querySelectorAll('.tipo-seletor-opcao').forEach(function (op) {
    op.classList.toggle('ativa', String(op.dataset.valor) === String(select.value));
  });
}

// =========================================================
// RESPONSÁVEIS — referência da aba Usuários (ID_Usuário -> Nome)
// =========================================================
let RESPONSAVEIS = [];
let responsaveisCarregamento = null;

async function carregarResponsaveis() {
  if (responsaveisCarregamento) return responsaveisCarregamento;
  responsaveisCarregamento = (async function () {
    const r = await chamarApiPlanner('getUsuarios');
    if (!r.success || !Array.isArray(r.usuarios)) {
      throw new Error(r.erro || 'Não foi possível carregar os responsáveis.');
    }
    RESPONSAVEIS = r.usuarios.map(function (u) {
      return { id: String(u.id), nome: u.nome || '', email: u.email || '' };
    });
    return RESPONSAVEIS;
  })();

  try {
    return await responsaveisCarregamento;
  } finally {
    responsaveisCarregamento = null;
  }
}

function respPorId(id) {
  if (RESPONSAVEIS.length) {
    const r = RESPONSAVEIS.find(function (x) { return String(x.id) === String(id); });
    if (r) return r.nome;
  }
  return '';
}

function nomeResp(responsavelId) {
  return respPorId(responsavelId) || responsavelId || '';
}

function usuarioLogadoId() {
  const sessao = typeof obterSessao === 'function' ? obterSessao() : null;
  const id = sessao && (sessao.id != null ? sessao.id : sessao.id_usuario);
  return id == null ? '' : String(id);
}

function usuarioLogado() {
  const sessao = typeof obterSessao === 'function' ? obterSessao() : null;
  return sessao && sessao.nome ? sessao.nome : '';
}

function normalizarPrioridade(prioridade) {
  return String(prioridade || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function prioridadeVisual(prioridade) {
  const nome = normalizarPrioridade(prioridade);
  if (nome === 'alta') return { nome: 'Alta', icone: window.Icones ? window.Icones.svg('prio-alta', 14) : '🔴', classe: 'alta' };
  if (nome === 'media') return { nome: 'Média', icone: window.Icones ? window.Icones.svg('prio-media', 14) : '🟠', classe: 'media' };
  if (nome === 'baixa') return { nome: 'Baixa', icone: window.Icones ? window.Icones.svg('prio-baixa', 14) : '🟢', classe: 'baixa' };
  return { nome: prioridade || 'Não definida', icone: window.Icones ? window.Icones.svg('prio-indefinida', 14) : '⚪', classe: 'indefinida' };
}

// ===== Obras (da aba Geral) =====
let obrasAndamentoCarregamento = null;

async function carregarObrasAndamento() {
  if (obrasAndamentoCarregamento) return obrasAndamentoCarregamento;
  obrasAndamentoCarregamento = (async function () {
    const r = await chamarApiPlanner('getObras');
    if (!r.success || !Array.isArray(r.obras)) {
      throw new Error(r.erro || 'Não foi possível carregar as obras.');
    }
    window.OBRAS_TODAS = r.obras.map(function (o) {
      return {
        id: String(o.id),
        cod: String(o.cod || o.id),
        nome: o.interessado || '',
        status: String(o.status || '').trim().toUpperCase()
      };
    });
    window.OBRAS_ANDAMENTO = window.OBRAS_TODAS.filter(function (o) {
      return o.status === 'CONTRATO EM ANDAMENTO';
    }).map(function (o) {
      return { id: o.id, cod: o.cod, nome: o.nome };
    });
    return window.OBRAS_TODAS;
  })();

  try {
    return await obrasAndamentoCarregamento;
  } finally {
    obrasAndamentoCarregamento = null;
  }
}

window.OBRAS_ANDAMENTO = window.OBRAS_ANDAMENTO || [];
window.OBRAS_TODAS = window.OBRAS_TODAS || [];

function obraPorId(id) {
  return (window.OBRAS_ANDAMENTO || []).find(function (o) { return String(o.id) === String(id); }) || null;
}

function obraPorIdCompleto(id) {
  const o = (window.OBRAS_TODAS || []).find(function (x) { return String(x.id) === String(id); });
  if (o) return o;
  return obraPorId(id);
}

function nomeObraPorId(id) {
  const o = obraPorIdCompleto(id);
  return o ? o.nome : (id || '');
}

// ===== Tarefas (aba Tarefas) =====
let tarefasCache = null;
let tarefasCarregamento = null;
let tarefaPredPorTarefa = new Map();
let tarefaPredCarregada = false;
let tarefaPredCarregamento = null;
let cronogramaPorTarefa = new Map();
let cronogramaCarregamento = null;
let cronogramaCarregado = false;
const historicoLocal = {};
const statusSalvamentos = new Set();
let salvamentoFormularioEmAndamento = false;
let plannerDadosFormularioProntos = false;
let falhasCarregamentoPlanner = [];

function atualizarStatusCargaPlanner(etapa, resultados, proximaEtapa) {
  const falhas = resultados.filter(function (resultado) {
    return resultado.status === 'rejected';
  }).map(function (resultado) {
    return resultado.reason && resultado.reason.message
      ? resultado.reason.message
      : String(resultado.reason);
  });
  if (falhas.length) {
    falhasCarregamentoPlanner.push(etapa + ': ' + falhas.join('; '));
  }

  const status = document.getElementById('planner-carga-status');
  if (!status) return;

  if (falhasCarregamentoPlanner.length) {
    status.hidden = false;
    status.textContent = 'Falha ao carregar ' + falhasCarregamentoPlanner.join(' | ') +
      (proximaEtapa ? '. Continuando: ' + proximaEtapa + '.' : '.');
    status.setAttribute('role', 'alert');
    status.setAttribute('aria-live', 'assertive');
  } else if (proximaEtapa) {
    status.hidden = false;
    status.textContent = 'Carregando ' + proximaEtapa + '...';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
  } else {
    status.hidden = true;
  }
}

function normStatus(s) {
  const v = String(s || '').trim();
  if (!v || v.toUpperCase() === 'A FAZER') return 'À Iniciar';
  if (v.toUpperCase() === 'EM ANDAMENTO') return 'Em Andamento';
  if (v.toUpperCase() === 'CONCLUÍDO' || v.toUpperCase() === 'CONCLUIDO') return 'Concluído';
  return v;
}

function normalizarTarefa(t) {
  const id = String(t.id || '');
  const descricao = t.descricao || '';
  const nomeColuna = t.nome || '';
  return {
    id: id,
    projeto: String(t.id_projeto || t.projeto || ''),
    tipo: String(t.tipo != null && t.tipo !== '' ? t.tipo : (t.etapa != null && t.etapa !== '' ? t.etapa : 1)),
    // BUSCA: o nome da tarefa vem da coluna Descrição (fallback: Nome)
    nome: descricao || nomeColuna,
    nome_coluna: nomeColuna,
    descricao: descricao,
    prioridade: t.prioridade || 'Média',
    vencimento: t.data_vencimento || t.vencimento || '',
    status: normStatus(t.status),
    responsavel: String(t.id_responsavel || t.responsavel || ''),
    esforco: t.esforco || '',
    observacao: t.observacao || '',
    previsao: t.previsao_inicio || '',
    previsaoTermino: t.previsao_termino || '',
    previsaoAutomatica: String(t.previsao_automatica).toUpperCase() === 'TRUE' || t.previsao_automatica === true,
    inicio: t.data_inicio || '',
    conclusao: t.data_conclusao || '',
    percentualConcluido: Math.max(0, Math.min(100,
      Number(t.percentual_concluido) || (normStatus(t.status) === 'Concluído' ? 100 : 0))),
    criacao: t.data_criacao || '',
    get historico() { return historicoLocal[id] || []; },
    set historico(v) { historicoLocal[id] = v; }
  };
}

async function carregarCronogramaTarefas() {
  if (cronogramaCarregamento) return cronogramaCarregamento;
  cronogramaCarregamento = (async function () {
    try {
      const r = await chamarApiPlanner('getCronograma');
      if (!r.success || !Array.isArray(r.cronograma)) {
        throw new Error(r.erro || 'Não foi possível carregar os vínculos do cronograma.');
      }
      cronogramaPorTarefa = new Map(r.cronograma
        .filter(item => item.id_tarefa != null && item.id_tarefa !== '')
        .map(item => [String(item.id_tarefa), {
          id: String(item.id_cronograma || ''),
          predecessora: serializarIdsPredecessoras(item.predecessora),
          percentual: Math.max(0, Math.min(100, Number(item.percentual_concluido) || 0))
        }]));
      cronogramaCarregado = true;
      return cronogramaPorTarefa;
    } catch (error) {
      console.error('Erro ao carregar dados do cronograma para o Planner:', error);
      cronogramaCarregado = false;
      throw error;
    }
  })();
  try {
    return await cronogramaCarregamento;
  } finally {
    cronogramaCarregamento = null;
  }
}

async function carregarTarefaPred() {
  if (tarefaPredCarregamento) return tarefaPredCarregamento;
  tarefaPredCarregamento = (async function () {
    const r = await chamarApiPlanner('getTarefaPred');
    if (!r.success || !Array.isArray(r.predecessoras)) {
      throw new Error(r.erro || 'Não foi possível carregar a aba tarefa_pred.');
    }
    tarefaPredPorTarefa = new Map();
    r.predecessoras.forEach(function (item) {
      const taskId = String(item.id_tarefa || '');
      const predecessorId = String(item.id_predecessora || '');
      if (!taskId || !predecessorId) return;
      const vinculos = tarefaPredPorTarefa.get(taskId) || [];
      vinculos.push({
        id_predecessora: predecessorId,
        tipo: normalizarTipoVinculo(item.tipo),
        latencia: Number(item.latencia) || 0
      });
      tarefaPredPorTarefa.set(taskId, vinculos);
    });
    tarefaPredCarregada = true;
    return tarefaPredPorTarefa;
  })();
  try {
    return await tarefaPredCarregamento;
  } catch (error) {
    tarefaPredCarregada = false;
    console.error('Erro ao carregar predecessoras da aba tarefa_pred:', error);
    throw error;
  } finally {
    tarefaPredCarregamento = null;
  }
}

async function carregarTarefas(refresh) {
  if (tarefasCache && !refresh) return tarefasCache;
  if (tarefasCarregamento) return tarefasCarregamento;

  const carregamento = (async function () {
    try {
      const r = await chamarApiPlanner('getTarefas');
      if (!r.success || !Array.isArray(r.tarefas)) {
        throw new Error(r.erro || 'Não foi possível carregar as tarefas.');
      }
      tarefasCache = r.tarefas.map(normalizarTarefa);
      return tarefasCache;
    } catch (e) {
      console.error('Erro de conexão ao carregar tarefas:', e);
      throw e;
    }
  })();
  tarefasCarregamento = carregamento;

  try {
    return await carregamento;
  } finally {
    if (tarefasCarregamento === carregamento) tarefasCarregamento = null;
  }
}

async function carregarDadosLotePlanner() {
  // 1. Carrega dados mestres + tarefas leves (modo=resumo = padrão no api.js)
  const resposta = await chamarApiPlanner('getPlannerDados');
  const dados = resposta && resposta.dados;
  const listasObrigatorias = ['status', 'usuarios', 'obras', 'tarefas', 'predecessoras'];
  if (!resposta || !resposta.success || !dados ||
      listasObrigatorias.some(function(nome) { return !Array.isArray(dados[nome]); })) {
    throw new Error(resposta && resposta.erro
      ? resposta.erro
      : 'A API não retornou todas as listas necessárias do Planner.');
  }

  const tipos = dados.status.map(function(status) {
    const base = TIPOS_TAREFA_BASE.find(function(tipo) {
      return String(tipo.id) === String(status.id);
    });
    return {
      id: status.id,
      nome: status.nome || '',
      icone: base ? base.icone : '•'
    };
  });
  const responsaveis = dados.usuarios.map(function(usuario) {
    return {
      id: String(usuario.id_usuario),
      nome: usuario.nome || '',
      email: usuario.email || ''
    };
  });
  const obras = dados.obras.map(function(obra) {
    return {
      id: String(obra.id),
      cod: String(obra.cod || obra.id),
      nome: obra.interessado || '',
      status: String(obra.status || '').trim().toUpperCase()
    };
  });
  const tarefas = dados.tarefas.map(function(tarefa) {
    return normalizarTarefa(Object.assign({}, tarefa, {
      id: tarefa.id_tarefa,
      esforco: tarefa.esforco_estimado_dias == null ? '' : tarefa.esforco_estimado_dias
    }));
  });
  const predecessorasPorTarefa = new Map();
  dados.predecessoras.forEach(function(vinculo) {
    const idTarefa = String(vinculo.id_tarefa || '');
    const idPredecessora = String(vinculo.id_predecessora || '');
    if (!idTarefa || !idPredecessora) return;
    const lista = predecessorasPorTarefa.get(idTarefa) || [];
    lista.push({
      id_predecessora: idPredecessora,
      tipo: normalizarTipoVinculo(vinculo.tipo),
      latencia: Number(vinculo.latencia) || 0
    });
    predecessorasPorTarefa.set(idTarefa, lista);
  });

  // 2. Cronograma: se veio no lote (modo=completo legado), usa; senão carrega separado
  let cronograma;
  if (Array.isArray(dados.cronograma) && dados.cronograma.length) {
    cronograma = new Map(dados.cronograma
      .filter(function(item) { return item.id_tarefa != null && item.id_tarefa !== ''; })
      .map(function(item) {
        return [String(item.id_tarefa), {
          id: String(item.id_cronograma || ''),
          predecessora: serializarIdsPredecessoras(item.predecessora),
          percentual: Math.max(0, Math.min(100, Number(item.percentual_concluido) || 0))
        }];
      }));
  } else {
    // Fallback: carrega cronograma separado (paginado, cacheado)
    try {
      const resp = await window.api.cronograma.dados('resumo', 1, 500);
      if (resp && Array.isArray(resp.tarefas)) {
        cronograma = new Map(resp.tarefas
          .filter(function(t) { return t.id_tarefa != null && t.id_tarefa !== ''; })
          .map(function(t) {
            return [String(t.id_tarefa), {
              id: String(t.id_cronograma || ''),
              predecessora: String(t.predecessora || ''),
              percentual: Math.max(0, Math.min(100, Number(t.percentual_concluido) || 0))
            }];
          }));
      } else {
        cronograma = new Map();
      }
    } catch (e) {
      console.warn('Falha ao carregar cronograma separado, usando vazio:', e);
      cronograma = new Map();
    }
  }

  TIPOS_TAREFA_ATIVOS = tipos.length ? tipos : [...TIPOS_TAREFA_BASE];
  RESPONSAVEIS = responsaveis;
  window.OBRAS_TODAS = obras;
  window.OBRAS_ANDAMENTO = obras
    .filter(function(obra) { return obra.status === 'CONTRATO EM ANDAMENTO'; })
    .map(function(obra) { return { id: obra.id, cod: obra.cod, nome: obra.nome }; });
  tarefasCache = tarefas;
  tarefaPredPorTarefa = predecessorasPorTarefa;
  tarefaPredCarregada = true;
  cronogramaPorTarefa = cronograma;
  cronogramaCarregado = true;
}

// GRAVAÇÃO: o nome digitado no modal vai para a coluna Descrição
async function salvarTarefaBackend(t) {
  const idSalvo = t.id && String(t.id).indexOf('temp-') !== 0 ? t.id : '';
  const dados = {
    id: idSalvo,
    id_projeto: t.projeto,
    tipo: t.tipo,
    nome: t.nome_coluna || '',
    descricao: t.nome || t.descricao || '',
    prioridade: t.prioridade,
    data_vencimento: t.vencimento,
    status: t.status,
    id_responsavel: t.responsavel,
    esforco: t.esforco,
    observacao: t.observacao,
    previsao_inicio: t.previsao,
    previsao_termino: t.previsaoTermino,
    previsao_automatica: t.previsaoAutomatica,
    data_inicio: t.inicio,
    data_conclusao: t.conclusao,
    percentual_concluido: t.percentualConcluido,
    data_criacao: t.criacao
  };
  const r = await chamarApiPlanner('salvarTarefa', dados);
  if (!r.success) throw new Error(r.erro || 'Não foi possível salvar a tarefa.');
  return r;
}

// ===== Utilitários de data =====
function hojeISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function hojeFormatado() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function agoraFormatado() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// yyyy-mm-dd (input date) -> dd/mm/aaaa (planilha)
function dataInputParaBR(valor) {
  const iso = formatarDataInput(valor);
  if (!iso) return '';
  const p = iso.split('-');
  return `${p[2]}/${p[1]}/${p[0]}`;
}

function formatarDataInput(valor) {
  if (!valor) return '';
  const s = String(valor).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) {
    const p = s.split('/');
    return `${p[2]}-${p[1]}-${p[0]}`;
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatarDataBR(valor) {
  if (!valor) return '';
  const s = String(valor).trim();
  if (!s) return '';
  if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return s;
  const isoDate = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

// Calcula a data de fim = início + quantidade de dias (esforço estimado)
function calcularFimISO(inicioISO, dias) {
  if (!inicioISO) return '';
  const d = new Date(inicioISO + 'T12:00:00');
  if (isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + (Number(dias) || 0));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function adicionarDiasISO(dataISO, dias) {
  if (!dataISO) return '';
  const data = new Date(dataISO + 'T12:00:00');
  if (isNaN(data.getTime())) return '';
  data.setDate(data.getDate() + (Number(dias) || 0));
  const pad = (n) => String(n).padStart(2, '0');
  return `${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())}`;
}

function subtrairDiasISO(dataISO, dias) {
  return adicionarDiasISO(dataISO, -(Number(dias) || 0));
}

function normalizarTipoVinculo(tipo) {
  const valor = String(tipo || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z-]/g, '');
  const tipos = {
    'inicio-inicio': 'inicio-inicio',
    'inicio-termino': 'inicio-termino',
    'termino-inicio': 'termino-inicio',
    'termino-termino': 'termino-termino'
  };
  return tipos[valor] || 'termino-inicio';
}

function calcularAgendaAutomatica(idTarefa, tarefas, vinculosPorTarefa, atualizando, emProcessamento) {
  const id = String(idTarefa);
  if (emProcessamento.has(id)) {
    throw new Error('Há um ciclo nas predecessoras da tarefa ' + id + '. Revise os vínculos.');
  }
  if (atualizando.has(id)) return atualizando.get(id);
  const tarefa = tarefas.get(id);
  if (!tarefa) throw new Error('Tarefa predecessora não encontrada: ' + id);

  emProcessamento.add(id);
  const esforco = Math.max(0, Number(tarefa.esforco) || 0);
  const inicioBase = formatarDataInput(tarefa.previsao || '');
  if (!tarefa.previsaoAutomatica) {
    const agendaManual = {
      inicio: inicioBase || hojeISO(),
      fim: formatarDataInput(tarefa.previsaoTermino) ||
        calcularFimISO(inicioBase || hojeISO(), esforco)
    };
    emProcessamento.delete(id);
    atualizando.set(id, agendaManual);
    return agendaManual;
  }
  const vinculos = vinculosPorTarefa.get(id) || [];
  let inicioMaisTarde = vinculos.length ? '' : inicioBase;

  vinculos.forEach(function(vinculo) {
    const predecessora = calcularAgendaAutomatica(
      vinculo.id_predecessora,
      tarefas,
      vinculosPorTarefa,
      atualizando,
      emProcessamento
    );
    const tipo = normalizarTipoVinculo(vinculo.tipo);
    const latencia = Number(vinculo.latencia) || 0;
    const dependeDeTermino = tipo === 'termino-inicio' || tipo === 'termino-termino';
    const dataReferencia = dependeDeTermino ? predecessora.fim : predecessora.inicio;
    if (!dataReferencia) {
      throw new Error('A predecessora ' + vinculo.id_predecessora + ' não tem previsão de datas.');
    }
    const dataMinimaInicio = tipo === 'termino-inicio' || tipo === 'inicio-inicio'
      ? adicionarDiasISO(dataReferencia, latencia)
      : subtrairDiasISO(adicionarDiasISO(dataReferencia, latencia), esforco);
    if (!inicioMaisTarde || dataMinimaInicio > inicioMaisTarde) inicioMaisTarde = dataMinimaInicio;
  });

  if (!inicioMaisTarde) inicioMaisTarde = hojeISO();
  const agenda = { inicio: inicioMaisTarde, fim: calcularFimISO(inicioMaisTarde, esforco) };
  emProcessamento.delete(id);
  atualizando.set(id, agenda);
  return agenda;
}

function calcularPrevisaoAutomatica() {
  const tarefaId = document.getElementById('tarefa-id').value;
  const idTemporario = tarefaId || '__nova__';
  const tarefaAtual = {
    ...(tarefasCache || []).find(function(t) { return String(t.id) === String(tarefaId); }),
    id: idTemporario,
    projeto: document.getElementById('tarefa-obra').value,
    previsao: document.getElementById('tarefa-inicio').value,
    previsaoTermino: document.getElementById('tarefa-previsao-termino').value,
    previsaoAutomatica: true,
    esforco: document.getElementById('tarefa-esforco').value
  };
  const tarefas = new Map((tarefasCache || []).map(function(t) { return [String(t.id), t]; }));
  tarefas.set(idTemporario, tarefaAtual);
  const vinculos = new Map(tarefaPredPorTarefa);
  vinculos.set(idTemporario, lerVinculosPredecessores());
  const agenda = calcularAgendaAutomatica(
    idTemporario,
    tarefas,
    vinculos,
    new Map(),
    new Set()
  );
  document.getElementById('tarefa-inicio').value = agenda.inicio;
  document.getElementById('tarefa-previsao-termino').value = agenda.fim;
}

// =========================================================
// SINCRONIZAÇÃO COM O CRONOGRAMA (aba Cronograma)
// Toda tarefa criada/alterada é refletida no cronograma.
//   - Início e fim previstos são separados das datas reais de execução.
//   - Predecessora e percentual concluído são mantidos no registro do cronograma.
// =========================================================
async function sincronizarCronograma(dados) {
  if (!cronogramaCarregado) {
    console.error('Cronograma não carregado; alterações de predecessora e percentual não foram sincronizadas.');
    return;
  }
  try {
    const r = await chamarApiPlanner('salvarCronograma', dados);
    if (!r || !r.success) {
      console.warn('salvarCronograma retornou erro:', r && r.erro);
    } else {
      atualizarCronogramaLocal(dados.id_tarefa, dados);
      const atual = cronogramaPorTarefa.get(String(dados.id_tarefa));
      if (atual && r.id) atual.id = String(r.id);
    }
  } catch (e) {
    console.error('Falha ao sincronizar cronograma:', e);
  }
}

function dadosCronogramaDaTarefa(t, idTarefa) {
  const inicioBR = t.previsao || '';
  const inicioISO = formatarDataInput(inicioBR);
  const esforcoDias = Number(t.esforco) || 0;
  const fimISO = formatarDataInput(t.previsaoTermino) || calcularFimISO(inicioISO, esforcoDias);
  const cronograma = cronogramaPorTarefa.get(String(idTarefa)) || {};
  const predecessoras = Object.prototype.hasOwnProperty.call(t, 'predecessora')
    ? t.predecessora
    : cronograma.predecessora;
  const percentual = t.percentualConcluido != null
    ? t.percentualConcluido
    : (cronograma.percentual != null ? cronograma.percentual : (t.status === 'Concluído' ? 100 : 0));
  return {
    id_tarefa: String(idTarefa),
    id_obra: t.projeto || '',
    obra: nomeObraPorId(t.projeto),
    tarefa: t.nome || '',
    inicio: inicioISO,
    fim: fimISO,
    esforco_dias: esforcoDias,
    responsavel: nomeResp(t.responsavel),
    predecessora: serializarIdsPredecessoras(predecessoras),
    percentual_concluido: Math.max(0, Math.min(100, Number(percentual) || 0))
  };
}

function atualizarCronogramaLocal(idTarefa, dados) {
  if (!cronogramaCarregado) return;
  const atual = cronogramaPorTarefa.get(String(idTarefa)) || {};
  cronogramaPorTarefa.set(String(idTarefa), {
    id: atual.id || '',
    predecessora: serializarIdsPredecessoras(dados.predecessora),
    percentual: Math.max(0, Math.min(100, Number(dados.percentual_concluido) || 0))
  });
}

// ===== Estado =====
let obraSelecionada = null;

async function renderListaObras() {
  const tarefas = tarefasCache || await carregarTarefas();
  const container = document.getElementById('lista-obras');
  if (!container) return;

  const contar = function (id) { return tarefas.filter(function (t) { return String(t.projeto) === String(id); }).length; };

  const itens = [
    '<button class="obra-item ' + (obraSelecionada === null ? 'ativo' : '') + '" data-obra="">' +
      '<span class="obra-nome">' + (window.Icones ? window.Icones.svg('obra', 14) : '📋') + ' Todas as obras</span>' +
      '<span class="obra-contagem">' + tarefas.length + '</span>' +
    '</button>'
  ];

  (window.OBRAS_ANDAMENTO || []).forEach(function (o) {
    const qtd = contar(o.id);
    if (!qtd) return;
    itens.push(
      '<button class="obra-item ' + (String(obraSelecionada) === String(o.id) ? 'ativo' : '') + '" data-obra="' + o.id + '">' +
        '<span class="obra-nome">' + (window.Icones ? window.Icones.svg('obra', 14) : '') + '<strong>Cod ' + o.cod + '</strong> · ' + o.nome + '</span>' +
        '<span class="obra-contagem">' + qtd + '</span>' +
      '</button>'
    );
  });

  container.innerHTML = itens.join('');
}

// ===== Kanban por STATUS =====
function classeStatusTarefa(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'concluído' || s === 'concluido') return 'st-concluido';
  if (s === 'em andamento') return 'st-andamento';
  return 'st-iniciar';
}

// Ícone do status da tarefa (mesmo padrão de iconeStatus da tela obras)
function iconeStatusTarefa(status) {
  if (!window.Icones) return '';
  const s = String(status || '').toLowerCase();
  if (s === 'concluído' || s === 'concluido') return window.Icones.svg('concluido', 14);
  if (s === 'em andamento') return window.Icones.svg('andamento', 14);
  return window.Icones.svg('iniciar', 14);
}

// ===== Filtros compartilhados entre as visões (cartões e tabela) =====
function filtrarTarefasPlanner(visiveis) {
  const responsavelFiltro = document.getElementById('planner-filtro-responsavel');
  const responsavelSelecionado = responsavelFiltro ? responsavelFiltro.value : '';
  const prioridadeFiltro = document.getElementById('planner-filtro-prioridade');
  const prioridadeSelecionada = prioridadeFiltro ? normalizarPrioridade(prioridadeFiltro.value) : '';
  const statusFiltro = document.getElementById('planner-filtro-status');
  const statusSelecionado = statusFiltro ? statusFiltro.value : '';
  return visiveis.filter(function (t) {
    const responsavelCorresponde = responsavelSelecionado === '__MINHAS_TAREFAS__'
      ? Boolean(usuarioLogadoId()) && String(t.responsavel) === usuarioLogadoId()
      : !responsavelSelecionado || String(t.responsavel) === responsavelSelecionado;
    const prioridadeCorresponde = !prioridadeSelecionada ||
      normalizarPrioridade(t.prioridade) === prioridadeSelecionada;
    const statusCorresponde = !statusSelecionado || t.status === statusSelecionado;
    return responsavelCorresponde && prioridadeCorresponde && statusCorresponde;
  });
}

// ===== Visão em tabela =====
// Estado persistido: o usuário volta à última visão usada.
let visaoPlanner = 'kanban';
try {
  if (localStorage.getItem('planner-visao') === 'tabela') visaoPlanner = 'tabela';
} catch (e) { /* storage indisponível: segue em cartões */ }

function definirVisaoPlanner(visao) {
  visaoPlanner = visao === 'tabela' ? 'tabela' : 'kanban';
  try { localStorage.setItem('planner-visao', visaoPlanner); } catch (e) { /* ignora */ }
  atualizarBotoesVisaoPlanner();
  renderKanban();
}

function atualizarBotoesVisaoPlanner() {
  const btnKanban = document.getElementById('visao-kanban');
  const btnTabela = document.getElementById('visao-tabela');
  if (btnKanban) btnKanban.classList.toggle('ativo', visaoPlanner === 'kanban');
  if (btnTabela) btnTabela.classList.toggle('ativo', visaoPlanner === 'tabela');
}

function renderTabelaTarefas(container, filtradas) {
  if (!container) return;
  const ordemStatus = STATUS_KANBAN.map(function (c) { return c.nome; });
  const linhas = filtradas.slice().sort(function (a, b) {
    const diferencaStatus = ordemStatus.indexOf(a.status) - ordemStatus.indexOf(b.status);
    if (diferencaStatus !== 0) return diferencaStatus;
    return String(a.vencimento || '').localeCompare(String(b.vencimento || '')) ||
      String(a.nome || '').localeCompare(String(b.nome || ''));
  });

  if (!linhas.length) {
    container.innerHTML = '<p class="planner-tabela-vazio">Nenhuma tarefa encontrada com os filtros atuais.</p>';
    return;
  }

  const celulas = linhas.map(function (t) {
    const obra = obraPorIdCompleto(t.projeto);
    const tipo = tipoTarefaPorId(t.tipo);
    const respNome = respPorId(t.responsavel) || t.responsavel || '--';
    const prioridade = prioridadeVisual(t.prioridade);
    const venc = formatarDataBR(t.vencimento) || '--';
    const dataInicio = formatarDataInput(t.previsao);
    const previsaoTermino = formatarDataBR(t.previsaoTermino || calcularFimISO(dataInicio, t.esforco)) || 'A definir';
    const cronograma = cronogramaPorTarefa.get(String(t.id)) || {};
    const percentual = t.percentualConcluido != null
      ? Number(t.percentualConcluido)
      : (cronograma.percentual != null ? cronograma.percentual : (t.status === 'Concluído' ? 100 : 0));
    const predecessoras = (tarefaPredPorTarefa.get(String(t.id)) || [])
      .map(function (vinculo) {
        const idPredecessora = String(vinculo.id_predecessora);
        const tarefaPredecessora = tarefasCache && tarefasCache.find(function (item) { return String(item.id) === idPredecessora; });
        return tarefaPredecessora ? tarefaPredecessora.nome + ' (' + idPredecessora + ')' : 'Tarefa ' + idPredecessora;
      });
    return (
      '<tr data-id="' + t.id + '" class="prio-linha-' + prioridade.classe + '">' +
        '<td class="planner-tabela-tarefa" title="' + t.nome + '">' + t.nome + '</td>' +
        (obraSelecionada === null ? '<td>' + (obra ? obra.nome : '--') + '</td>' : '') +
        '<td>' + (tipo ? tipo.icone + ' ' + tipo.nome : '--') + '</td>' +
        '<td><span class="etiqueta-status ' + classeStatusTarefa(t.status) + '">' + t.status + '</span></td>' +
        '<td><span class="chip chip-prio chip-prio-' + prioridade.classe + '">' + prioridade.icone + ' ' + prioridade.nome + '</span></td>' +
        '<td>' + respNome + '</td>' +
        '<td>' + venc + '</td>' +
        '<td>' + previsaoTermino + '</td>' +
        '<td class="planner-tabela-percentual">' +
          '<div class="planner-tabela-barra"><div class="planner-tabela-barra-preenchimento" style="width:' + Math.max(0, Math.min(100, Number(percentual) || 0)) + '%"></div></div>' +
          '<span>' + percentual + '%</span>' +
        '</td>' +
        '<td>' + (predecessoras.length ? predecessoras.join(', ') : '--') + '</td>' +
        '<td class="planner-tabela-acoes">' +
          (t.historico.length ? '<button class="btn-acao" data-historico="' + t.id + '" title="Histórico (' + t.historico.length + ')" aria-label="Histórico da tarefa">' + (window.Icones ? window.Icones.svg('historico', 15) : '📜') + '</button>' : '') +
          '<button class="btn-acao" data-editar="' + t.id + '" title="Editar" aria-label="Editar tarefa" ' + (plannerDadosFormularioProntos ? '' : 'disabled') + '>' + (window.Icones ? window.Icones.svg('editar', 15) : '✏️') + '</button>' +
        '</td>' +
      '</tr>'
    );
  }).join('');

  container.innerHTML =
    '<div class="tabela-wrapper"><table class="tabela planner-tabela">' +
      '<thead><tr>' +
        '<th scope="col">Tarefa</th>' +
        (obraSelecionada === null ? '<th scope="col">Obra</th>' : '') +
        '<th scope="col">Tipo</th>' +
        '<th scope="col">Status</th>' +
        '<th scope="col">Prioridade</th>' +
        '<th scope="col">Responsável</th>' +
        '<th scope="col">Vencimento</th>' +
        '<th scope="col">Previsão término</th>' +
        '<th scope="col">% concluído</th>' +
        '<th scope="col">Predecessoras</th>' +
        '<th scope="col"><span class="sr-only">Ações</span></th>' +
      '</tr></thead>' +
      '<tbody>' + celulas + '</tbody>' +
    '</table></div>';
}

async function renderKanban() {
  const kanban = document.getElementById('kanban');
  if (!kanban) return;

  // Sem cache: sinaliza atualização (fade) enquanto os dados chegam,
  // para reduzir a percepção de latência.
  const semCache = !tarefasCache;
  if (semCache) kanban.classList.add('kanban-atualizando');
  let tarefas;
  try {
    tarefas = tarefasCache || await carregarTarefas();
  } catch (e) {
    kanban.classList.remove('kanban-atualizando');
    throw e;
  }

  const rotulo = document.getElementById('kanban-obra-nome');
  if (rotulo) {
    const obra = obraSelecionada ? obraPorIdCompleto(obraSelecionada) : null;
    rotulo.innerHTML = obra
      ? (window.Icones ? window.Icones.svg('obra', 14) : '🏗️') + ' ' + obra.nome
      : 'Todas as obras em andamento';
  }

  const visiveis = obraSelecionada
    ? tarefas.filter(function (t) { return String(t.projeto) === String(obraSelecionada); })
    : tarefas;
  const filtradas = filtrarTarefasPlanner(visiveis);

  // Alterna a visão exibida (cartões ou tabela) sem recarregar os dados.
  const tabelaContainer = document.getElementById('planner-tabela');
  const emModoTabela = visaoPlanner === 'tabela';
  kanban.hidden = emModoTabela;
  if (tabelaContainer) tabelaContainer.hidden = !emModoTabela;

  if (emModoTabela) {
    renderTabelaTarefas(tabelaContainer, filtradas);
    requestAnimationFrame(function () {
      kanban.classList.remove('kanban-atualizando');
    });
    return;
  }

  kanban.innerHTML = STATUS_KANBAN.map(function (coluna) {
    const cartoes = filtradas.filter(function (t) { return t.status === coluna.nome; });

    const cartoesHtml = cartoes.map(function (t) {
      const obra = obraPorIdCompleto(t.projeto);
      const tipo = tipoTarefaPorId(t.tipo);
      const respNome = respPorId(t.responsavel) || t.responsavel || '--';
      const prioridade = prioridadeVisual(t.prioridade);
      const venc = formatarDataBR(t.vencimento) || '--';
      const dataInicio = formatarDataInput(t.previsao);
      const previsaoTermino = formatarDataBR(t.previsaoTermino || calcularFimISO(dataInicio, t.esforco)) || 'A definir';
      const dataConclusao = formatarDataBR(t.conclusao);
      const cronograma = cronogramaPorTarefa.get(String(t.id)) || {};
      const predecessoras = (tarefaPredPorTarefa.get(String(t.id)) || [])
        .map(function (vinculo) {
          const idPredecessora = String(vinculo.id_predecessora);
          const tarefaPredecessora = tarefas.find(function (item) { return String(item.id) === idPredecessora; });
          return tarefaPredecessora
            ? tarefaPredecessora.nome + ' (' + idPredecessora + ')'
            : 'Tarefa indisponível (' + idPredecessora + ')';
        });
      const percentual = t.percentualConcluido != null
        ? Number(t.percentualConcluido)
        : (cronograma.percentual != null ? cronograma.percentual : (t.status === 'Concluído' ? 100 : 0));
      return (
        '<div class="kanban-cartao prio-' + prioridade.classe + (statusSalvamentos.has(String(t.id)) ? ' status-salvando' : '') + '" draggable="' + (plannerDadosFormularioProntos && !statusSalvamentos.has(String(t.id))) + '" data-id="' + t.id + '">' +
          '<div class="cartao-nome" title="' + t.nome + '">' + t.nome + '</div>' +
          '<div class="cartao-chips">' +
            (tipo ? '<span class="chip chip-etapa" title="Tipo">' + tipo.icone + ' ' + tipo.nome + '</span>' : '') +
            '<span class="chip chip-prio chip-prio-' + prioridade.classe + '">' + prioridade.icone + ' ' + prioridade.nome + '</span>' +
          '</div>' +
          '<div class="cartao-rodape">' +
            (obraSelecionada === null && obra ? '<span title="Código ' + obra.cod + '">' + (window.Icones ? window.Icones.svg('obra', 14) : '🏗️') + ' ' + obra.nome + '</span>' : '') +
            '<span title="Vencimento">' + (window.Icones ? window.Icones.svg('calendario', 14) : '📅') + ' ' + venc + '</span>' +
            '<span title="Previsão de término">' + (window.Icones ? window.Icones.svg('previsao', 14) : '🏁') + ' Previsão: ' + previsaoTermino + '</span>' +
            (t.inicio ? '<span title="Data de início real">' + (window.Icones ? window.Icones.svg('inicio', 14) : '▶️') + ' Início real: ' + formatarDataBR(t.inicio) + '</span>' : '') +
            (dataConclusao ? '<span title="Data de conclusão">' + (window.Icones ? window.Icones.svg('concluido', 14) : '✅') + ' Concluída: ' + dataConclusao + '</span>' : '') +
            (predecessoras.length ? '<span title="Predecessoras">' + (window.Icones ? window.Icones.svg('predecessora', 14) : '⛓️') + ' Depende de: ' + predecessoras.join(', ') + '</span>' : '') +
            '<span title="Percentual concluído">' + (window.Icones ? window.Icones.svg('percentual', 14) : '📈') + ' ' + percentual + '% concluído</span>' +
            '<span title="Responsável">' + (window.Icones ? window.Icones.svg('usuario', 14) : '👤') + ' ' + respNome + '</span>' +
          '</div>' +
          '<div class="cartao-acoes">' +
            (t.historico.length ? '<button class="btn-acao" data-historico="' + t.id + '" title="Histórico (' + t.historico.length + ')" aria-label="Histórico da tarefa">' + (window.Icones ? window.Icones.svg('historico', 15) : '📜') + '</button>' : '') +
            '<button class="btn-acao" data-editar="' + t.id + '" title="Editar" aria-label="Editar tarefa" ' + (plannerDadosFormularioProntos ? '' : 'disabled') + '>' + (window.Icones ? window.Icones.svg('editar', 15) : '✏️') + '</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="kanban-coluna" data-status="' + coluna.nome + '">' +
        '<div class="kanban-coluna-cabecalho">' +
          '<span class="etiqueta-status ' + classeStatusTarefa(coluna.nome) + '">' + coluna.icone + ' ' + coluna.nome + '</span>' +
          '<span class="coluna-contagem">' + cartoes.length + '</span>' +
        '</div>' +
        '<div class="kanban-coluna-corpo">' + cartoesHtml + '</div>' +
      '</div>'
    );
  }).join('');

  configurarArrastarKanban(kanban);

  requestAnimationFrame(function () {
    kanban.classList.remove('kanban-atualizando');
  });
}

function configurarArrastarKanban(kanban) {
  if (kanban.dataset.dragConfigurado === 'true') return;
  kanban.dataset.dragConfigurado = 'true';
  let tarefaArrastada = '';

  kanban.addEventListener('dragstart', function (event) {
    const cartao = event.target.closest('.kanban-cartao');
    if (!cartao || !event.dataTransfer) return;
    if (!plannerDadosFormularioProntos || statusSalvamentos.has(String(cartao.dataset.id)) || event.target.closest('button')) {
      event.preventDefault();
      return;
    }
    tarefaArrastada = cartao.dataset.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', tarefaArrastada);
    cartao.classList.add('arrastando');
  });

  kanban.addEventListener('dragend', function () {
    tarefaArrastada = '';
    kanban.querySelectorAll('.arrastando').forEach(function (cartao) {
      cartao.classList.remove('arrastando');
    });
    kanban.querySelectorAll('.sobre').forEach(function (coluna) {
      coluna.classList.remove('sobre');
    });
  });

  kanban.addEventListener('dragover', function (event) {
    const coluna = event.target.closest('.kanban-coluna');
    if (!coluna) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    kanban.querySelectorAll('.sobre').forEach(function (item) {
      if (item !== coluna) item.classList.remove('sobre');
    });
    coluna.classList.add('sobre');
  });

  kanban.addEventListener('dragleave', function (event) {
    const coluna = event.target.closest('.kanban-coluna');
    if (coluna && (!event.relatedTarget || !coluna.contains(event.relatedTarget))) {
      coluna.classList.remove('sobre');
    }
  });

  kanban.addEventListener('drop', function (event) {
    const coluna = event.target.closest('.kanban-coluna');
    if (!coluna) return;
    event.preventDefault();
    coluna.classList.remove('sobre');
    const id = event.dataTransfer && event.dataTransfer.getData('text/plain') || tarefaArrastada;
    if (id) void moverTarefa(id, coluna.dataset.status);
  });
}

async function moverTarefa(id, novoStatus) {
  if (!plannerDadosFormularioProntos) return;
  const tarefas = tarefasCache || [];
  const tarefa = tarefas.find(function (t) { return String(t.id) === String(id); });
  if (!tarefa || tarefa.status === novoStatus || statusSalvamentos.has(String(id))) return;

  const statusAnterior = tarefa.status;
  const conclusaoAnterior = tarefa.conclusao;
  const inicioAnterior = tarefa.inicio;
  const percentualAnterior = tarefa.percentualConcluido;
  const tinhaCronograma = cronogramaPorTarefa.has(String(id));
  const cronogramaAnterior = cronogramaPorTarefa.get(String(id));
  const patch = { status: novoStatus };
  const data = agoraFormatado();
  historicoLocal[tarefa.id] = historicoLocal[tarefa.id] || [];
  historicoLocal[tarefa.id].push({ de: tarefa.status, para: novoStatus, data: data, usuario: usuarioLogado() });

  if (novoStatus === 'Em Andamento' && !tarefa.inicio) {
    tarefa.inicio = data;
    patch.data_inicio = data;
  }
  if (novoStatus === 'Concluído') {
    tarefa.conclusao = data;
    patch.data_conclusao = data;
  }
  if (novoStatus === 'À Iniciar') {
    tarefa.conclusao = '';
    patch.data_conclusao = '';
  }
  tarefa.status = novoStatus;
  if (novoStatus === 'Concluído') {
    tarefa.percentualConcluido = 100;
    atualizarCronogramaLocal(id, Object.assign({}, dadosCronogramaDaTarefa(tarefa, id), { percentual_concluido: 100 }));
  }

  statusSalvamentos.add(String(id));
  renderKanban();

  let erroMovimento = null;
  try {
    const r = await chamarApiPlanner('salvarTarefa', Object.assign({ id: tarefa.id }, patch));
    if (!r.success) throw new Error(r.erro || 'Não foi possível atualizar o status.');
  } catch (e) {
    tarefa.status = statusAnterior;
    tarefa.conclusao = conclusaoAnterior;
    tarefa.inicio = inicioAnterior;
    if (percentualAnterior == null) delete tarefa.percentualConcluido;
    else tarefa.percentualConcluido = percentualAnterior;
    if (tinhaCronograma) cronogramaPorTarefa.set(String(id), cronogramaAnterior);
    else cronogramaPorTarefa.delete(String(id));
    historicoLocal[tarefa.id].pop();
    erroMovimento = e;
  } finally {
    statusSalvamentos.delete(String(id));
    renderKanban();
  }

  if (erroMovimento) {
    alert('Erro ao mover a tarefa: ' + erroMovimento.message);
    return;
  }

  if (tarefa.status === novoStatus) {
    const dadosCronograma = dadosCronogramaDaTarefa(tarefa, tarefa.id);
    if (novoStatus === 'Concluído') dadosCronograma.percentual_concluido = 100;
    void sincronizarCronograma(dadosCronograma);
  }
}

// ===== Modal: Histórico da tarefa =====
async function abrirModalHistorico(id) {
  const tarefas = await carregarTarefas();
  const tarefa = tarefas.find(function (t) { return String(t.id) === String(id); });
  const modal = document.getElementById('modal-historico');
  if (!tarefa || !modal) return;

  const elNome = document.getElementById('historico-tarefa-nome');
  if (elNome) elNome.textContent = tarefa.nome;

  const lista = document.getElementById('historico-lista');
  if (!lista) return;

  if (!tarefa.historico.length) {
    lista.innerHTML = '<p class="historico-vazio">Nenhuma mudança de status registrada ainda.</p>';
  } else {
    lista.innerHTML = tarefa.historico.slice().reverse().map(function (h) {
      return (
        '<div class="historico-item">' +
          '<div class="historico-marcador ' + classeStatusTarefa(h.para) + '"></div>' +
          '<div class="historico-conteudo">' +
            '<div class="historico-transicao">' +
              '<span class="etiqueta-status ' + classeStatusTarefa(h.de) + '">' + iconeStatusTarefa(h.de) + ' ' + h.de + '</span>' +
              '<span class="historico-seta">→</span>' +
              '<span class="etiqueta-status ' + classeStatusTarefa(h.para) + '">' + iconeStatusTarefa(h.para) + ' ' + h.para + '</span>' +
            '</div>' +
            '<div class="historico-data">' + (window.Icones ? window.Icones.svg('relogio', 12) : '🕒') + ' ' + (h.data || 'sem data registrada') + ' · ' + (window.Icones ? window.Icones.svg('usuario', 12) : '👤') + ' ' + (h.usuario || 'Registro da planilha') + '</div>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  modal.classList.add('aberto');
}

function fecharModalHistorico() {
  const modal = document.getElementById('modal-historico');
  if (modal) modal.classList.remove('aberto');
}

// ===== Responsável: converte o campo em select mostrando o NOME =====
function prepararSelectResponsavel() {
  const campo = document.getElementById('tarefa-responsavel');
  if (!campo || campo.tagName === 'SELECT') return;

  const select = document.createElement('select');
  select.id = campo.id;
  select.name = campo.name;
  select.className = campo.className;
  select.style.cssText = campo.style.cssText;

  const opVazia = document.createElement('option');
  opVazia.value = '';
  opVazia.textContent = 'Selecione o responsável...';
  select.appendChild(opVazia);

  RESPONSAVEIS.forEach(function (r) {
    const opt = document.createElement('option');
    opt.value = r.id;
    opt.textContent = r.nome;
    select.appendChild(opt);
  });

  const valorAtual = campo.value || '';
  if (valorAtual && !RESPONSAVEIS.some(function (r) { return String(r.id) === String(valorAtual); })) {
    const opt = document.createElement('option');
    opt.value = valorAtual;
    opt.textContent = valorAtual;
    select.appendChild(opt);
  }

  campo.parentNode.replaceChild(select, campo);
  select.value = valorAtual;
}

function prepararFiltroResponsavel() {
  const filtro = document.getElementById('planner-filtro-responsavel');
  if (!filtro) return;

  const valorAtual = filtro.value;
  filtro.replaceChildren();

  const todos = document.createElement('option');
  todos.value = '';
  todos.textContent = 'Todos os responsáveis';
  filtro.appendChild(todos);

  if (usuarioLogadoId()) {
    const minhasTarefas = document.createElement('option');
    minhasTarefas.value = '__MINHAS_TAREFAS__';
    minhasTarefas.textContent = 'Minhas tarefas';
    filtro.appendChild(minhasTarefas);
  }

  RESPONSAVEIS.forEach(function (responsavel) {
    const opcao = document.createElement('option');
    opcao.value = responsavel.id;
    opcao.textContent = responsavel.nome || 'Usuário ' + responsavel.id;
    filtro.appendChild(opcao);
  });

  filtro.value = Array.from(filtro.options).some(function (opcao) {
    return opcao.value === valorAtual;
  }) ? valorAtual : '';
}

function garantirOpcaoSelect(select, valor, texto) {
  if (!select || !valor) return;
  const existe = Array.from(select.options || []).some(function (o) { return String(o.value) === String(valor); });
  if (existe) return;
  const opt = document.createElement('option');
  opt.value = valor;
  opt.textContent = texto || valor;
  select.appendChild(opt);
}

function normalizarIdsPredecessoras(valor) {
  const valores = Array.isArray(valor) ? valor : String(valor || '').split(/[,;\n]+/);
  return Array.from(new Set(valores.map(function (item) {
    return String(item || '').trim();
  }).filter(Boolean)));
}

function serializarIdsPredecessoras(valor) {
  return normalizarIdsPredecessoras(valor).join(',');
}

function prepararSelectPredecessora(tarefaAtual) {
  const corpo = document.getElementById('tarefa-predecessoras');
  if (!corpo) return;
  corpo.replaceChildren();
  const links = tarefaAtual
    ? (tarefaPredPorTarefa.get(String(tarefaAtual.id)) || [])
    : [];
  links.forEach(function(link) { adicionarLinhaPredecessora(link, tarefaAtual); });
}

function adicionarLinhaPredecessora(vinculo, tarefaAtual) {
  const corpo = document.getElementById('tarefa-predecessoras');
  const selectObra = document.getElementById('tarefa-obra');
  if (!corpo || !selectObra) return;
  const valores = vinculo || {};
  const idAtual = String((tarefaAtual && tarefaAtual.id) || document.getElementById('tarefa-id').value || '');
  const projeto = String(selectObra.value || (tarefaAtual && tarefaAtual.projeto) || '');
  const linha = document.createElement('tr');
  const celulaTarefa = document.createElement('td');
  const selectTarefa = document.createElement('select');
  selectTarefa.className = 'planner-predecessora-tarefa';
  selectTarefa.setAttribute('aria-label', 'Tarefa predecessora');
  const vazia = document.createElement('option');
  vazia.value = '';
  vazia.textContent = 'Selecione uma tarefa';
  selectTarefa.appendChild(vazia);
  const disponiveis = new Set();
  (tarefasCache || []).forEach(function(tarefa) {
    if (String(tarefa.projeto) !== projeto || String(tarefa.id) === idAtual) return;
    const opcao = document.createElement('option');
    opcao.value = String(tarefa.id);
    opcao.textContent = (tarefa.nome || 'Tarefa') + ' (' + tarefa.id + ')';
    selectTarefa.appendChild(opcao);
    disponiveis.add(opcao.value);
  });
  const predecessorId = String(valores.id_predecessora || '');
  if (predecessorId && !disponiveis.has(predecessorId)) {
    const opcao = document.createElement('option');
    opcao.value = predecessorId;
    opcao.textContent = 'Tarefa indisponível (' + predecessorId + ')';
    selectTarefa.appendChild(opcao);
  }
  selectTarefa.value = predecessorId;
  celulaTarefa.appendChild(selectTarefa);

  const celulaTipo = document.createElement('td');
  const selectTipo = document.createElement('select');
  selectTipo.className = 'planner-predecessora-tipo';
  selectTipo.setAttribute('aria-label', 'Tipo de vínculo');
  [
    ['inicio-inicio', 'Início-Início (II)'],
    ['inicio-termino', 'Início-Término (IT)'],
    ['termino-inicio', 'Término-Início (TI)'],
    ['termino-termino', 'Término-Término (TT)']
  ].forEach(function(opcao) {
    const elemento = document.createElement('option');
    elemento.value = opcao[0];
    elemento.textContent = opcao[1];
    selectTipo.appendChild(elemento);
  });
  selectTipo.value = normalizarTipoVinculo(valores.tipo);
  celulaTipo.appendChild(selectTipo);

  const celulaLatencia = document.createElement('td');
  const inputLatencia = document.createElement('input');
  inputLatencia.type = 'number';
  inputLatencia.step = '1';
  inputLatencia.value = Number(valores.latencia) || 0;
  inputLatencia.className = 'planner-predecessora-latencia';
  inputLatencia.setAttribute('aria-label', 'Latência em dias');
  celulaLatencia.appendChild(inputLatencia);

  const celulaAcao = document.createElement('td');
  const remover = document.createElement('button');
  remover.type = 'button';
  remover.className = 'btn-secundario planner-remover-predecessora';
  remover.textContent = 'Remover';
  remover.addEventListener('click', function() {
    linha.remove();
    atualizarResumoDatasModal();
  });
  celulaAcao.appendChild(remover);
  linha.append(celulaTarefa, celulaTipo, celulaLatencia, celulaAcao);
  corpo.appendChild(linha);
}

function lerVinculosPredecessores() {
  return Array.from(document.querySelectorAll('#tarefa-predecessoras tr')).map(function(linha) {
    return {
      id_predecessora: linha.querySelector('.planner-predecessora-tarefa').value,
      tipo: linha.querySelector('.planner-predecessora-tipo').value,
      latencia: Number(linha.querySelector('.planner-predecessora-latencia').value) || 0
    };
  }).filter(function(vinculo) { return Boolean(vinculo.id_predecessora); });
}

async function salvarPredecessorasTarefa(idTarefa, predecessoras) {
  const resposta = await chamarApiPlanner('salvarTarefaPred', {
    id_tarefa: String(idTarefa),
    predecessoras: predecessoras
  });
  if (!resposta.success || !Array.isArray(resposta.predecessoras)) {
    throw new Error(resposta.erro || 'Não foi possível salvar as predecessoras na aba tarefa_pred.');
  }

  const salvas = resposta.predecessoras.map(function(vinculo) {
    return {
      id_predecessora: String(vinculo.id_predecessora || ''),
      tipo: normalizarTipoVinculo(vinculo.tipo),
      latencia: Number(vinculo.latencia) || 0
    };
  });
  if (salvas.length !== predecessoras.length || salvas.some(function(vinculo, indice) {
    const enviada = predecessoras[indice];
    return vinculo.id_predecessora !== String(enviada.id_predecessora) ||
      vinculo.tipo !== normalizarTipoVinculo(enviada.tipo) ||
      vinculo.latencia !== (Number(enviada.latencia) || 0);
  })) {
    throw new Error('A API não confirmou todos os vínculos de predecessoras enviados.');
  }

  tarefaPredPorTarefa.set(String(idTarefa), salvas);
  return salvas;
}

function atualizarDisponibilidadeCronograma() {
  const percentual = document.getElementById('tarefa-percentual');
  const adicionarPredecessora = document.getElementById('btn-adicionar-predecessora');
  const aviso = document.getElementById('planner-cronograma-aviso');
  if (percentual) percentual.disabled = !cronogramaCarregado;
  if (adicionarPredecessora) adicionarPredecessora.disabled = !tarefaPredCarregada;
  document.querySelectorAll('#tarefa-predecessoras select, #tarefa-predecessoras input, #tarefa-predecessoras button')
    .forEach(function(elemento) { elemento.disabled = !tarefaPredCarregada; });
  if (aviso) {
    const problemas = [];
    if (!cronogramaCarregado) problemas.push('percentual do Cronograma');
    if (!tarefaPredCarregada) problemas.push('predecessoras da aba tarefa_pred');
    aviso.hidden = problemas.length === 0;
    aviso.textContent = problemas.length
      ? 'Não foi possível carregar ' + problemas.join(' e ') + '.'
      : '';
  }
}

function atualizarResumoDatasModal(recalcularManual) {
  const inicio = document.getElementById('tarefa-inicio');
  const esforco = document.getElementById('tarefa-esforco');
  const previsao = document.getElementById('tarefa-previsao-termino');
  const automatica = document.getElementById('tarefa-previsao-automatica');
  const aviso = document.getElementById('planner-previsao-aviso');
  if (!previsao || !inicio || !esforco) return;
  if (automatica && automatica.checked) {
    try {
      calcularPrevisaoAutomatica();
      if (aviso) aviso.textContent = '';
    } catch (error) {
      if (aviso) aviso.textContent = error.message;
    }
  } else if (!previsao.value || recalcularManual) {
    const fim = calcularFimISO(inicio ? inicio.value : '', esforco ? esforco.value : '');
    previsao.value = fim || '';
    if (aviso) aviso.textContent = '';
  }
}

function atualizarPrioridadeModal() {
  const select = document.getElementById('tarefa-prioridade');
  const indicador = document.getElementById('tarefa-prioridade-indicador');
  if (!select) return;
  const prioridade = prioridadeVisual(select.value);
  const classe = 'prio-' + prioridade.classe;
  select.classList.remove('prio-alta', 'prio-media', 'prio-baixa', 'prio-indefinida');
  select.classList.add(classe);
  if (indicador) {
    indicador.className = 'prioridade-indicador ' + classe;
    indicador.innerHTML = prioridade.icone + ' ' + prioridade.nome;
  }
}

function atualizarDataConclusaoModal(valor) {
  const saida = document.getElementById('tarefa-data-conclusao');
  const data = formatarDataBR(valor);
  if (saida) saida.textContent = data || 'Ainda não concluída';
}

function atualizarDataInicioRealModal(valor) {
  const saida = document.getElementById('tarefa-data-inicio-real');
  const data = formatarDataBR(valor);
  if (saida) saida.textContent = data || 'Aguardando início';
}

function ativarAbaTarefa(abaAtiva) {
  document.querySelectorAll('.planner-aba').forEach(function (aba) {
    const ativa = aba.dataset.aba === abaAtiva;
    aba.classList.toggle('ativa', ativa);
    aba.setAttribute('aria-selected', String(ativa));
    aba.tabIndex = ativa ? 0 : -1;
  });
  document.querySelectorAll('.planner-painel-aba').forEach(function (painel) {
    painel.hidden = painel.dataset.painel !== abaAtiva;
  });
}

// ===== Modal: abrir / fechar =====
let eapAtividadesCarregamento = null;

function identificadorEapAtividade(tarefa) {
  if (tarefa.id != null && tarefa.id !== '') return String(tarefa.id);
  return String(tarefa.id_tarefa || '');
}

function fecharModalEapAtividades() {
  const modal = document.getElementById('modal-eap-atividades');
  if (modal) modal.classList.remove('aberto');
}

async function carregarEapAtividades() {
  if (eapAtividadesCarregamento) return eapAtividadesCarregamento;
  eapAtividadesCarregamento = (async function () {
    const [cadastros, atividades] = await Promise.all([
      window.api.eap.cadastros(),
      window.api.eap.tarefas()
    ]);
    return {
      cadastros: Array.isArray(cadastros) ? cadastros : [],
      atividades: Array.isArray(atividades) ? atividades : []
    };
  })();
  try {
    return await eapAtividadesCarregamento;
  } catch (error) {
    eapAtividadesCarregamento = null;
    throw error;
  }
}

async function abrirModalEapAtividades(obraId) {
  const modal = document.getElementById('modal-eap-atividades');
  if (!modal) return;
  obraSelecionada = String(obraId || '');
  const form = document.getElementById('form-eap-atividades');
  if (form) form.reset();
  const dataInicio = document.getElementById('eap-atividades-data-inicio');
  if (dataInicio) dataInicio.value = hojeISO();
  const status = document.getElementById('eap-atividades-status');
  const erro = document.getElementById('eap-atividades-erro');
  const opcoes = document.getElementById('eap-atividades-opcoes');
  if (erro) erro.textContent = '';
  if (status) status.textContent = 'Carregando EAPs...';
  if (opcoes) opcoes.replaceChildren();
  modal.classList.add('aberto');

  try {
    const dados = await carregarEapAtividades();
    const tiposPorId = new Map((TIPOS_TAREFA_ATIVOS || []).map(function(tipo) {
      return [String(tipo.id), tipo.nome];
    }));
    if (!dados.cadastros.length) {
      if (status) status.textContent = 'Nenhuma EAP cadastrada.';
      return;
    }
    if (status) status.textContent = 'Selecione uma ou mais EAPs.';
    dados.cadastros.forEach(function(cadastro) {
      const atividades = dados.atividades
        .filter(function(atividade) {
          return String(atividade.eap) === String(cadastro.id_eap);
        })
        .sort(function(a, b) {
          return (Number(identificadorEapAtividade(a)) || 0) -
            (Number(identificadorEapAtividade(b)) || 0);
        });
      if (!atividades.length) return;

      const grupo = document.createElement('div');
      grupo.className = 'planner-eap-grupo';
      const cabecalho = document.createElement('label');
      cabecalho.className = 'planner-eap-cabecalho';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'planner-eap-selecao';
      checkbox.value = String(cadastro.id_eap);
      const titulo = document.createElement('span');
      titulo.textContent = cadastro.nome;
      cabecalho.append(checkbox, titulo);
      grupo.appendChild(cabecalho);

      const lista = document.createElement('div');
      lista.className = 'planner-eap-atividades';
      atividades.forEach(function(atividade) {
        const tipo = tiposPorId.get(String(atividade.id_tarefa)) || 'Tarefa #' + atividade.id_tarefa;
        const detalhe = document.createElement('span');
        detalhe.textContent = tipo + ' — ' + (atividade.nome_tarefa || 'Sem nome detalhado') +
          ' (' + (atividade.previa_prazos || 0) + ' dias)';
        lista.appendChild(detalhe);
      });
      grupo.appendChild(lista);
      opcoes.appendChild(grupo);
    });
  } catch (error) {
    if (status) status.textContent = 'Não foi possível carregar as EAPs.';
    if (erro) erro.textContent = error.message || 'Erro ao carregar as EAPs.';
  }
}

function calcularDatasEapSelecionada(cadastroId, dados, dataPartida) {
  const atividades = dados.atividades
    .filter(function(atividade) {
      return String(atividade.eap) === String(cadastroId);
    })
    .map(function(atividade) {
      return {
        atividade: atividade,
        chave: String(cadastroId) + ':' + identificadorEapAtividade(atividade)
      };
    });
  const porChave = new Map(atividades.map(function(item) {
    return [item.chave, item];
  }));
  const porMacro = new Map();
  atividades.forEach(function(item) {
    const macro = String(cadastroId) + ':' + String(item.atividade.id_tarefa);
    if (!porMacro.has(macro)) porMacro.set(macro, item);
  });
  const agendas = new Map();
  const visitando = new Set();

  function calcular(item) {
    const chave = item.chave;
    if (agendas.has(chave)) return agendas.get(chave);
    if (visitando.has(chave)) throw new Error('A EAP possui uma relação circular de predecessoras.');
    visitando.add(chave);

    const predecessoras = String(item.atividade.predecessoras || '')
      .split(',')
      .map(function(valor) { return valor.trim(); })
      .filter(Boolean);
    let inicio = dataPartida;
    predecessoras.forEach(function(idPredecessora) {
      const chaveExata = String(cadastroId) + ':' + idPredecessora;
      const predecessor = porChave.get(chaveExata) ||
        porMacro.get(String(cadastroId) + ':' + idPredecessora);
      if (predecessor && predecessor.chave === chave) return;
      if (!predecessor) return;
      const agendaPredecessora = calcular(predecessor);
      const inicioSucessora = adicionarDiasISO(agendaPredecessora.fim, 1);
      if (inicioSucessora > inicio) inicio = inicioSucessora;
    });

    const prazo = Math.max(0, Number(item.atividade.previa_prazos) || 0);
    const fim = calcularFimISO(inicio, prazo);
    const agenda = { inicio: inicio, fim: fim || inicio };
    visitando.delete(chave);
    agendas.set(chave, agenda);
    return agenda;
  }

  atividades.forEach(calcular);
  return atividades.map(function(item) {
    return {
      atividade: item.atividade,
      chave: item.chave,
      agenda: agendas.get(item.chave)
    };
  });
}

async function concluirAdicaoAtividadesEap(obraId) {
  const form = document.getElementById('form-eap-atividades');
  const dataInicio = document.getElementById('eap-atividades-data-inicio');
  const erro = document.getElementById('eap-atividades-erro');
  const botao = document.getElementById('btn-concluir-modal-eap');
  const idsEap = Array.from(document.querySelectorAll('.planner-eap-selecao:checked'))
    .map(function(input) { return input.value; });
  if (erro) erro.textContent = '';
  if (!idsEap.length) {
    if (erro) erro.textContent = 'Selecione ao menos uma EAP.';
    return;
  }
  if (!dataInicio || !dataInicio.value) {
    if (erro) erro.textContent = 'Informe a data de partida.';
    return;
  }

  if (botao) {
    botao.disabled = true;
    botao.textContent = 'Adicionando...';
  }
  try {
    const dados = await carregarEapAtividades();
    const novasTarefas = [];
    const itensCalculados = [];
    const avisosPredecessoras = [];
    idsEap.forEach(function(idEap) {
      calcularDatasEapSelecionada(idEap, dados, dataInicio.value)
        .forEach(function(item) { itensCalculados.push({ eap: idEap, ...item }); });
    });

    for (const item of itensCalculados) {
      const atividade = item.atividade;
      const nomeDetalhado = String(atividade.nome_tarefa || '').trim();
      if (!nomeDetalhado) throw new Error('Uma atividade da EAP não possui Nome da tarefa.');
      const prazo = Math.max(0, Number(atividade.previa_prazos) || 0);
      const tarefa = normalizarTarefa({
        id: 'temp-eap-' + Date.now() + '-' + novasTarefas.length,
        id_projeto: String(obraId),
        tipo: String(atividade.id_tarefa),
        nome: '',
        descricao: nomeDetalhado,
        prioridade: 'Média',
        data_vencimento: formatarDataBR(item.agenda.fim),
        status: 'À Iniciar',
        id_responsavel: '',
        esforco: String(prazo),
        observacao: '',
        previsao_inicio: formatarDataBR(item.agenda.inicio),
        previsao_termino: formatarDataBR(item.agenda.fim),
        previsao_automatica: false,
        data_inicio: '',
        data_conclusao: '',
        data_criacao: hojeFormatado()
      });

      const salvo = await salvarTarefaBackend(tarefa);
      if (!salvo.id) throw new Error('Não foi possível obter o ID da tarefa criada.');
      tarefa.id = String(salvo.id);
      novasTarefas.push({ tarefa: tarefa, item: item });
      tarefasCache = tarefasCache || [];
      tarefasCache.push(tarefa);
    }

    for (const novo of novasTarefas) {
      const item = novo.item;
      const cadastroId = item.eap;
      const predecessoras = String(item.atividade.predecessoras || '')
        .split(',')
        .map(function(valor) { return valor.trim(); })
        .filter(Boolean);
      const idsNaoMapeadas = [];
      const idsPredecessoras = predecessoras.map(function(idPredecessora) {
        const encontrada = novasTarefas.find(function(nova) {
          return String(nova.item.eap) === String(cadastroId) &&
            identificadorEapAtividade(nova.item.atividade) === idPredecessora;
        }) || novasTarefas.find(function(nova) {
          return String(nova.item.eap) === String(cadastroId) &&
            String(nova.item.atividade.id_tarefa) === idPredecessora;
        });
        if (!encontrada) idsNaoMapeadas.push('#' + idPredecessora);
        return encontrada ? encontrada.tarefa.id : '';
      }).filter(Boolean);

      // Vínculo da EAP que não pôde ser convertido não é descartado em silêncio.
      if (idsNaoMapeadas.length) {
        avisosPredecessoras.push('Atividade "' + (item.atividade.nome_tarefa || item.atividade.id_tarefa) +
          '": predecessora ' + idsNaoMapeadas.join(', ') + ' não encontrada na EAP.');
      }

      novo.tarefa.predecessora = serializarIdsPredecessoras(idsPredecessoras);
      await salvarPredecessorasTarefa(novo.tarefa.id, idsPredecessoras.map(function(id) {
        return { id_predecessora: id, tipo: 'termino-inicio', latencia: 0 };
      }));
      const cronograma = dadosCronogramaDaTarefa(novo.tarefa, novo.tarefa.id);
      cronograma.predecessora = novo.tarefa.predecessora;
      await sincronizarCronograma(cronograma);
    }

    fecharModalEapAtividades();
    await carregarTarefas(true);
    await renderKanban();
    renderListaObras();
    if (typeof toast === 'function') {
      toast(novasTarefas.length + ' atividade(s) adicionada(s) à obra.');
    } else {
      alert(novasTarefas.length + ' atividade(s) adicionada(s) à obra.');
    }
    if (avisosPredecessoras.length) {
      const aviso = 'Alguns vínculos de predecessora não foram criados:\n' +
        avisosPredecessoras.join('\n');
      if (typeof toast === 'function') {
        toast(aviso, 'erro');
      } else {
        alert(aviso);
      }
    }
  } catch (error) {
    if (erro) erro.textContent = error.message || 'Não foi possível adicionar as atividades.';
  } finally {
    if (botao) {
      botao.disabled = false;
      botao.textContent = 'Concluir';
    }
  }
}

function abrirModal(tarefa) {
  const modal = document.getElementById('modal-tarefa');
  if (!modal) return;

  prepararSelectResponsavel();
  const selectObra = document.getElementById('tarefa-obra');
  if (selectObra && !selectObra.options.length) {
    selectObra.innerHTML = (window.OBRAS_ANDAMENTO || []).map(function (o) {
      return '<option value="' + o.id + '">' + o.nome + ' · Cod ' + o.cod + '</option>';
    }).join('');
  }

  const selectTipo = document.getElementById('tarefa-tipo');
  if (selectTipo && !selectTipo.options.length) {
    selectTipo.innerHTML = TIPOS_TAREFA_ATIVOS.map(function (s) {
      return '<option value="' + s.id + '">' + s.nome + '</option>';
    }).join('');
    montarTipoSeletor();
  }

  const titulo = document.getElementById('modal-titulo');
  const ui = (id) => document.getElementById(id);

  if (tarefa) {
    titulo.textContent = 'Editar Tarefa';
    if (ui('tarefa-id')) ui('tarefa-id').value = tarefa.id;
    if (ui('tarefa-nome')) ui('tarefa-nome').value = tarefa.nome;

    if (selectObra) {
      selectObra.value = tarefa.projeto;
      const ob = obraPorIdCompleto(tarefa.projeto);
      garantirOpcaoSelect(selectObra, tarefa.projeto, ob ? ob.nome + ' · Cod ' + ob.cod : tarefa.projeto);
      selectObra.value = tarefa.projeto;
    }

    if (ui('tarefa-tipo')) ui('tarefa-tipo').value = tarefa.tipo;
    if (ui('tarefa-status')) ui('tarefa-status').value = tarefa.status;
    if (ui('tarefa-prioridade')) ui('tarefa-prioridade').value = tarefa.prioridade;
    if (ui('tarefa-vencimento')) ui('tarefa-vencimento').value = formatarDataInput(tarefa.vencimento);
    if (ui('tarefa-inicio')) ui('tarefa-inicio').value = formatarDataInput(tarefa.previsao);
    if (ui('tarefa-previsao-termino')) ui('tarefa-previsao-termino').value = formatarDataInput(tarefa.previsaoTermino);
    if (ui('tarefa-previsao-automatica')) ui('tarefa-previsao-automatica').checked = tarefa.previsaoAutomatica;
    atualizarDataConclusaoModal(tarefa.conclusao);
    atualizarDataInicioRealModal(tarefa.inicio);

    const selResp = ui('tarefa-responsavel');
    if (selResp) {
      const nomeRespAtual = respPorId(tarefa.responsavel);
      garantirOpcaoSelect(selResp, tarefa.responsavel, nomeRespAtual || tarefa.responsavel);
      selResp.value = tarefa.responsavel;
    }

    if (ui('tarefa-esforco')) ui('tarefa-esforco').value = tarefa.esforco;
    if (ui('tarefa-percentual')) ui('tarefa-percentual').value =
      (cronogramaPorTarefa.get(String(tarefa.id)) || {}).percentual != null
        ? (cronogramaPorTarefa.get(String(tarefa.id)) || {}).percentual
        : (tarefa.status === 'Concluído' ? 100 : 0);
    if (ui('tarefa-observacao')) ui('tarefa-observacao').value = tarefa.observacao;
  } else {
    titulo.textContent = 'Nova Tarefa';
    const form = document.getElementById('form-tarefa');
    if (form) form.reset();
    if (ui('tarefa-id')) ui('tarefa-id').value = '';
    if (document.getElementById('tarefa-inicio')) document.getElementById('tarefa-inicio').value = '';
    if (ui('tarefa-previsao-termino')) ui('tarefa-previsao-termino').value = '';
    if (ui('tarefa-previsao-automatica')) ui('tarefa-previsao-automatica').checked = false;
    atualizarDataConclusaoModal('');
    atualizarDataInicioRealModal('');
    if (ui('tarefa-percentual')) ui('tarefa-percentual').value = '0';
    if (obraSelecionada && selectObra) {
      const obra = obraPorIdCompleto(obraSelecionada);
      garantirOpcaoSelect(selectObra, obraSelecionada, obra ? obra.nome + ' · Cod ' + obra.cod : obraSelecionada);
      selectObra.value = obraSelecionada;
    }
  }

  prepararSelectPredecessora(tarefa || null);
  atualizarDisponibilidadeCronograma();
  atualizarPrioridadeModal();
  atualizarResumoDatasModal();
  atualizarTipoSeletor();
  ativarAbaTarefa('home');
  modal.classList.add('aberto');
}

function fecharModal() {
  const modal = document.getElementById('modal-tarefa');
  if (modal) modal.classList.remove('aberto');
}

// ===== Eventos =====
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.planner-aba').forEach(function (aba) {
    aba.addEventListener('click', function () {
      ativarAbaTarefa(aba.dataset.aba);
    });
  });

  const btnNova = document.getElementById('btn-nova-tarefa');
  if (btnNova) btnNova.addEventListener('click', () => abrirModal(null));

  const btnFechar = document.getElementById('btn-fechar-modal');
  if (btnFechar) btnFechar.addEventListener('click', fecharModal);

  const btnCancelar = document.getElementById('btn-cancelar');
  if (btnCancelar) btnCancelar.addEventListener('click', fecharModal);

  const btnFecharEap = document.getElementById('btn-fechar-modal-eap');
  if (btnFecharEap) btnFecharEap.addEventListener('click', fecharModalEapAtividades);

  const btnCancelarEap = document.getElementById('btn-cancelar-modal-eap');
  if (btnCancelarEap) btnCancelarEap.addEventListener('click', fecharModalEapAtividades);

  const modalEapFundo = document.getElementById('modal-eap-atividades');
  if (modalEapFundo) {
    modalEapFundo.addEventListener('click', function(event) {
      if (event.target.id === 'modal-eap-atividades') fecharModalEapAtividades();
    });
  }

  const formEap = document.getElementById('form-eap-atividades');
  if (formEap) {
    formEap.addEventListener('submit', function(event) {
      event.preventDefault();
      concluirAdicaoAtividadesEap(obraSelecionada);
    });
  }

  const modalFundo = document.getElementById('modal-tarefa');
  if (modalFundo) {
    modalFundo.addEventListener('click', (e) => {
      if (e.target.id === 'modal-tarefa') fecharModal();
    });
  }

  const btnFecharHistorico = document.getElementById('btn-fechar-modal-historico');
  if (btnFecharHistorico) btnFecharHistorico.addEventListener('click', fecharModalHistorico);

  const btnCancelarHistorico = document.getElementById('btn-cancelar-historico');
  if (btnCancelarHistorico) btnCancelarHistorico.addEventListener('click', fecharModalHistorico);

  const modalHistoricoFundo = document.getElementById('modal-historico');
  if (modalHistoricoFundo) {
    modalHistoricoFundo.addEventListener('click', (e) => {
      if (e.target.id === 'modal-historico') fecharModalHistorico();
    });
  }

  const lista = document.getElementById('lista-obras');
  if (lista) {
    lista.addEventListener('click', (e) => {
      const item = e.target.closest('.obra-item');
      if (!item) return;
      obraSelecionada = item.dataset.obra || null;
      renderListaObras();
      renderKanban();
    });
  }

  const filtroResponsavel = document.getElementById('planner-filtro-responsavel');
  if (filtroResponsavel) {
    filtroResponsavel.addEventListener('change', renderKanban);
  }

  const filtroPrioridade = document.getElementById('planner-filtro-prioridade');
  if (filtroPrioridade) {
    filtroPrioridade.addEventListener('change', renderKanban);
  }

  const filtroStatus = document.getElementById('planner-filtro-status');
  if (filtroStatus) {
    filtroStatus.addEventListener('change', renderKanban);
  }

  const visaoKanban = document.getElementById('visao-kanban');
  const visaoTabela = document.getElementById('visao-tabela');
  if (visaoKanban) visaoKanban.addEventListener('click', function () { definirVisaoPlanner('kanban'); });
  if (visaoTabela) visaoTabela.addEventListener('click', function () { definirVisaoPlanner('tabela'); });
  atualizarBotoesVisaoPlanner();

  const tabelaPlanner = document.getElementById('planner-tabela');
  if (tabelaPlanner) {
    tabelaPlanner.addEventListener('click', async (e) => {
      const acao = window.PlannerClick
        ? window.PlannerClick.resolverAcaoCartao(e.target)
        : null;

      if (acao && acao.tipo === 'historico') {
        abrirModalHistorico(acao.id);
        return;
      }

      if (acao && acao.tipo === 'editar') {
        if (!plannerDadosFormularioProntos) return;
        const tarefas = await carregarTarefas();
        const tarefa = tarefas.find((t) => String(t.id) === String(acao.id));
        if (tarefa) abrirModal(tarefa);
      }
    });
  }

  const obraTarefa = document.getElementById('tarefa-obra');
  if (obraTarefa) {
    obraTarefa.addEventListener('change', function () {
      prepararSelectPredecessora();
      atualizarResumoDatasModal();
    });
  }

  const btnAdicionarPredecessora = document.getElementById('btn-adicionar-predecessora');
  if (btnAdicionarPredecessora) {
    btnAdicionarPredecessora.addEventListener('click', function() {
      adicionarLinhaPredecessora();
    });
  }

  const tabelaPredecessoras = document.getElementById('tarefa-predecessoras');
  if (tabelaPredecessoras) {
    tabelaPredecessoras.addEventListener('change', atualizarResumoDatasModal);
    tabelaPredecessoras.addEventListener('input', atualizarResumoDatasModal);
  }

  const previsaoAutomatica = document.getElementById('tarefa-previsao-automatica');
  if (previsaoAutomatica) previsaoAutomatica.addEventListener('change', atualizarResumoDatasModal);
  ['tarefa-inicio', 'tarefa-esforco'].forEach(function(id) {
    const campo = document.getElementById(id);
    if (campo) campo.addEventListener('input', function() { atualizarResumoDatasModal(true); });
  });

  const kanban = document.getElementById('kanban');
  if (kanban) {
    kanban.addEventListener('click', async (e) => {
      const acao = window.PlannerClick
        ? window.PlannerClick.resolverAcaoCartao(e.target)
        : null;

      if (acao && acao.tipo === 'historico') {
        abrirModalHistorico(acao.id);
        return;
      }

      if (acao && acao.tipo === 'editar') {
        if (!plannerDadosFormularioProntos) return;
        const tarefas = await carregarTarefas();
        const tarefa = tarefas.find((t) => String(t.id) === String(acao.id));
        if (tarefa) abrirModal(tarefa);
      }
    });
  }

  const form = document.getElementById('form-tarefa');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!plannerDadosFormularioProntos) {
        alert('Aguarde o carregamento dos dados do Planner antes de salvar.');
        return;
      }
      if (!form.checkValidity()) {
        ativarAbaTarefa('home');
        form.reportValidity();
        return;
      }
      if (!tarefaPredCarregada) {
        alert('Não foi possível carregar a aba tarefa_pred. A tarefa não foi salva para evitar perder os vínculos de predecessoras.');
        return;
      }
      if (salvamentoFormularioEmAndamento) return;
      const autoPrevisao = document.getElementById('tarefa-previsao-automatica');
      if (autoPrevisao && autoPrevisao.checked) {
        try {
          calcularPrevisaoAutomatica();
        } catch (error) {
          ativarAbaTarefa('prevista');
          alert('Não foi possível calcular a previsão: ' + error.message);
          return;
        }
      }

      const id = (document.getElementById('tarefa-id') || {}).value || '';
      const dadosForm = {
        projeto: (document.getElementById('tarefa-obra') || {}).value || '',
        tipo: (document.getElementById('tarefa-tipo') || {}).value || '1',
        status: (document.getElementById('tarefa-status') || {}).value || 'À Iniciar',
        prioridade: (document.getElementById('tarefa-prioridade') || {}).value || 'Média',
        nome: (document.getElementById('tarefa-nome') || {}).value ? document.getElementById('tarefa-nome').value.trim() : '',
        vencimento: (document.getElementById('tarefa-vencimento') || {}).value || '',
        inicio: (document.getElementById('tarefa-inicio') || {}).value || '',
        previsaoTermino: (document.getElementById('tarefa-previsao-termino') || {}).value || '',
        previsaoAutomatica: Boolean((document.getElementById('tarefa-previsao-automatica') || {}).checked),
        responsavel: (document.getElementById('tarefa-responsavel') || {}).value || '',
        esforco: (document.getElementById('tarefa-esforco') || {}).value || '',
        vinculosPredecessores: lerVinculosPredecessores(),
        percentualConcluido: Math.max(0, Math.min(100, Number((document.getElementById('tarefa-percentual') || {}).value) || 0)),
        observacao: (document.getElementById('tarefa-observacao') || {}).value ? document.getElementById('tarefa-observacao').value.trim() : ''
      };
      if (dadosForm.vinculosPredecessores.some(function(v) {
        return String(v.id_predecessora) === String(id);
      })) {
        ativarAbaTarefa('prevista');
        alert('A tarefa não pode ser predecessora de si mesma.');
        return;
      }

      const emAndamento = dadosForm.status === 'Em Andamento' || dadosForm.status === 'Concluído';
      const prevBR = dataInputParaBR(dadosForm.inicio);
      const prevTerminoBR = dataInputParaBR(dadosForm.previsaoTermino);
      let tarefa = null;
      let tarefaOriginal = null;
      let cronogramaOriginal = null;
      let tarefaTemporaria = false;
      let tarefaSalvaBackend = false;
      const botaoSalvar = form.querySelector('button[type="submit"]');
      salvamentoFormularioEmAndamento = true;
      if (botaoSalvar) {
        botaoSalvar.disabled = true;
        botaoSalvar.textContent = 'Salvando...';
      }

      try {
        const tarefas = tarefasCache || await carregarTarefas();
        if (id) {
          const indice = tarefas.findIndex((t) => String(t.id) === String(id));
          if (indice === -1) {
            throw new Error('Tarefa não encontrada.');
          }
          tarefa = tarefas[indice];
          tarefaOriginal = { ...tarefa, historico: tarefa.historico.slice() };
          const metadadosCronograma = cronogramaPorTarefa.get(String(tarefa.id));
          cronogramaOriginal = metadadosCronograma ? { ...metadadosCronograma } : null;

          if (dadosForm.status !== tarefa.status) {
            const data = agoraFormatado();
            historicoLocal[tarefa.id] = historicoLocal[tarefa.id] || [];
            historicoLocal[tarefa.id].push({ de: tarefa.status, para: dadosForm.status, data: data, usuario: usuarioLogado() });
            if (dadosForm.status === 'Em Andamento' && !tarefa.inicio) tarefa.inicio = data;
            if (dadosForm.status === 'Concluído' && !tarefa.conclusao) tarefa.conclusao = data;
          }
          if (emAndamento && !tarefa.inicio) tarefa.inicio = agoraFormatado();
          if (dadosForm.status === 'Concluído' && !tarefa.conclusao) {
            tarefa.conclusao = agoraFormatado();
          }

          const previsaoInicio = prevBR || tarefa.previsao || '';
          const previsaoTermino = prevTerminoBR || formatarDataBR(calcularFimISO(formatarDataInput(previsaoInicio), dadosForm.esforco));
          const atualizada = {
            ...tarefa,
            projeto: dadosForm.projeto,
            tipo: dadosForm.tipo,
            status: dadosForm.status,
            prioridade: dadosForm.prioridade,
            nome: dadosForm.nome || tarefa.descricao,
            nome_coluna: tarefa.nome_coluna || '',
            descricao: dadosForm.nome || tarefa.descricao,
            vencimento: dataInputParaBR(dadosForm.vencimento),
            responsavel: dadosForm.responsavel,
            esforco: dadosForm.esforco,
            observacao: dadosForm.observacao,
            previsao: previsaoInicio,
            previsaoTermino: previsaoTermino,
            previsaoAutomatica: dadosForm.previsaoAutomatica,
            inicio: tarefa.inicio || (emAndamento ? agoraFormatado() : ''),
            predecessora: serializarIdsPredecessoras(dadosForm.vinculosPredecessores.map(function(v) { return v.id_predecessora; })),
            percentualConcluido: dadosForm.status === 'Concluído' ? 100 : dadosForm.percentualConcluido
          };
          Object.assign(tarefa, atualizada);
          atualizarCronogramaLocal(tarefa.id, {
            predecessora: tarefa.predecessora,
            percentual_concluido: tarefa.percentualConcluido
          });
        } else {
          const inicioReal = emAndamento ? agoraFormatado() : '';
          const previsaoTermino = prevTerminoBR || formatarDataBR(calcularFimISO(formatarDataInput(prevBR), dadosForm.esforco));
          tarefaTemporaria = true;
          tarefa = normalizarTarefa({
            id: 'temp-' + Date.now(),
            id_projeto: dadosForm.projeto,
            tipo: dadosForm.tipo,
            nome: '',
            descricao: dadosForm.nome,
            prioridade: dadosForm.prioridade,
            data_vencimento: dataInputParaBR(dadosForm.vencimento),
            status: dadosForm.status,
            id_responsavel: dadosForm.responsavel,
            esforco: dadosForm.esforco,
            observacao: dadosForm.observacao,
            previsao_inicio: prevBR,
            previsao_termino: previsaoTermino,
            previsao_automatica: dadosForm.previsaoAutomatica,
            data_inicio: inicioReal,
            data_conclusao: dadosForm.status === 'Concluído' ? agoraFormatado() : '',
            data_criacao: hojeFormatado()
          });
          tarefa.predecessora = serializarIdsPredecessoras(dadosForm.vinculosPredecessores.map(function(v) { return v.id_predecessora; }));
          tarefa.percentualConcluido = dadosForm.status === 'Concluído' ? 100 : dadosForm.percentualConcluido;
          tarefasCache.push(tarefa);
        }

        fecharModal();
        void renderKanban();
        renderListaObras();

        const salvo = await salvarTarefaBackend(tarefa);
        tarefaSalvaBackend = true;
        if (tarefaTemporaria && salvo.id) {
          tarefa.id = String(salvo.id);
          atualizarCronogramaLocal(tarefa.id, {
            predecessora: tarefa.predecessora,
            percentual_concluido: tarefa.percentualConcluido
          });
        }
        if (tarefaPredCarregada) {
          await salvarPredecessorasTarefa(tarefa.id, dadosForm.vinculosPredecessores);
        }
        void renderKanban();
        const cronograma = dadosCronogramaDaTarefa(tarefa, tarefa.id);
        cronograma.predecessora = tarefa.predecessora;
        if (tarefa.status === 'Concluído') cronograma.percentual_concluido = 100;
        void sincronizarCronograma(cronograma);
      } catch (err) {
        if (tarefaSalvaBackend) {
          if (tarefaTemporaria && tarefa && tarefa.id.indexOf('temp-') === 0) {
            tarefasCache = (tarefasCache || []).filter((item) => item !== tarefa);
          }
        } else if (tarefaTemporaria && tarefa) {
          tarefasCache = (tarefasCache || []).filter((item) => item !== tarefa);
        } else if (tarefa && tarefaOriginal) {
          Object.assign(tarefa, tarefaOriginal);
          if (!Object.prototype.hasOwnProperty.call(tarefaOriginal, 'predecessora')) delete tarefa.predecessora;
          if (!Object.prototype.hasOwnProperty.call(tarefaOriginal, 'percentualConcluido')) delete tarefa.percentualConcluido;
          historicoLocal[tarefa.id] = tarefaOriginal.historico;
          if (cronogramaOriginal) cronogramaPorTarefa.set(String(tarefa.id), cronogramaOriginal);
          else cronogramaPorTarefa.delete(String(tarefa.id));
        }
        void renderKanban();
        renderListaObras();
        const modal = document.getElementById('modal-tarefa');
        if (modal) modal.classList.add('aberto');
        alert((tarefaSalvaBackend
          ? 'A tarefa foi salva, mas houve um erro ao salvar as predecessoras: '
          : 'Erro ao salvar: ') + err.message);
      } finally {
        salvamentoFormularioEmAndamento = false;
        if (botaoSalvar) {
          botaoSalvar.disabled = false;
          botaoSalvar.textContent = 'Salvar';
        }
      }
    });
  }

  const btnNovaTarefa = document.getElementById('btn-nova-tarefa');
  const estadoCarregamento = document.getElementById('planner-carregando');
  const layoutPlanner = document.getElementById('planner-layout');
  if (btnNovaTarefa) btnNovaTarefa.disabled = true;

  executarEtapasPlanner([
    {
      carregar: [carregarDadosLotePlanner],
      aposCarregar: async function (resultados) {
        atualizarStatusCargaPlanner('dados do Planner', resultados, null);
        const falhou = resultados.some(function(resultado) {
          return resultado.status === 'rejected';
        });
        if (falhou) {
          if (estadoCarregamento) estadoCarregamento.hidden = true;
          if (layoutPlanner) layoutPlanner.setAttribute('aria-busy', 'false');
          plannerDadosFormularioProntos = false;
          if (btnNovaTarefa) btnNovaTarefa.disabled = true;
          return;
        }

        if (estadoCarregamento) estadoCarregamento.hidden = true;
        if (layoutPlanner) {
          layoutPlanner.hidden = false;
          layoutPlanner.setAttribute('aria-busy', 'false');
        }
        prepararSelectResponsavel();
        prepararFiltroResponsavel();
        atualizarDisponibilidadeCronograma();
        plannerDadosFormularioProntos = true;
        if (btnNovaTarefa) btnNovaTarefa.disabled = !plannerDadosFormularioProntos;
        await renderListaObras();
        await renderKanban();

        const campoPrioridade = document.getElementById('tarefa-prioridade');
        if (campoPrioridade) campoPrioridade.addEventListener('change', atualizarPrioridadeModal);
        const params = new URLSearchParams(window.location.search);
        const tarefaEditarId = params.get('editarTarefa');
        const obraId = params.get('obra');
        if (tarefaEditarId) {
          const tarefa = (tarefasCache || []).find(item =>
            String(item.id) === String(tarefaEditarId)
          );
          if (!tarefa) {
            alert('A tarefa solicitada não foi encontrada. Atualize o cronograma e tente novamente.');
          } else {
            abrirModal(tarefa);
          }
          window.history.replaceState(null, '', window.location.pathname);
        } else if (params.get('novaAtividade') === '1' && obraId) {
          const obra = obraPorIdCompleto(obraId);
          if (!obra) {
            alert('A obra selecionada não foi encontrada. Atualize a lista de obras e tente novamente.');
            return;
          }
          obraSelecionada = obraPorId(obraId) ? String(obraId) : null;
          renderListaObras();
          renderKanban();
          abrirModalEapAtividades(obra.id);
          window.history.replaceState(null, '', window.location.pathname);
        }
    }
  }
]).catch(function (error) {
  console.error('Erro inesperado ao carregar o Planner:', error);
  falhasCarregamentoPlanner.push('Planner: ' + (error.message || String(error)));
  plannerDadosFormularioProntos = false;
  if (btnNovaTarefa) btnNovaTarefa.disabled = true;
  if (estadoCarregamento) estadoCarregamento.hidden = true;
  if (layoutPlanner) {
    layoutPlanner.hidden = true;
    layoutPlanner.setAttribute('aria-busy', 'false');
  }
  const status = document.getElementById('planner-carga-status');
  if (status) {
    status.hidden = false;
    status.textContent = 'Falha ao carregar o Planner: ' + (error && error.message ? error.message : String(error));
    status.setAttribute('role', 'alert');
    status.setAttribute('aria-live', 'assertive');
  }
});
});
