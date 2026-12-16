// obras.js — lógica da gestão de obras (100% via planilha / code.gs)
// Estrutura conforme a aba "Geral" da planilha:
// id | cod | Interessado | End | Responsavel | Telefone | TIPO PROPOSTA | Responsavel_Dineng |
// Cadastro | Data Solicitacao | Status | Data Envio | data_novo_status | Status Anterior | aparelho

// ===== URL da API (definida no auth.js; fallback para não quebrar sem ele) =====
// ===== Adaptador: chama o backend Node (REST) via window.api =====
// Chamadas individuais (o lote /obras/dados leria as abas numa execução só,
// que em carga fria estoura o timeout e deixa execução órfã no Apps Script).
async function chamarApiObras(action, dados) {
  dados = dados || {};
  if (typeof window.api === 'undefined') {
    return { success: false, erro: 'api.js não carregou' };
  }
  try {
    switch (action) {
      case 'getStatusGeral': {
        const status = await window.api.status.geral();
        return { success: true, status };
      }
      case 'getObras': {
        const obras = await window.api.obras.listar();
        return { success: true, obras };
      }
      case 'salvarObra': {
        const { id, ...campos } = dados;
        const obra = id
          ? await window.api.obras.atualizar(String(id), campos)
          : await window.api.obras.criar(campos);
        return { success: true, obra };
      }
      case 'excluirObra': {
        await window.api.obras.excluir(String(dados.id));
        return { success: true };
      }
      case 'avancarStatus': {
        const obra = await window.api.obras.avancarStatus(String(dados.id_obra), {
          novo_status: dados.novo_status,
          data_envio: dados.data_envio
        });
        return { success: true, obra };
      }
      case 'getHistorico': {
        const historico = await window.api.historico.listar(String(dados.id_obra));
        return { success: true, historico };
      }
      default:
        return { success: false, erro: 'Ação desconhecida: ' + action };
    }
  } catch (err) {
    return { success: false, erro: err.message || 'Erro de conexão com o servidor' };
  }
}
// =========================================================
// STATUS — base local com ícones (fallback) + carregado da planilha
// A aba status_geral fornece NOME | PRAZO | SEGUENCIA; o ícone
// é definido aqui para preservar o visual atual.
// =========================================================
const STATUS_BASE = [
  { nome: 'CADASTRADA',             icone: 'cadastrada', prazo: 2,    sequencia: 0 },
  { nome: 'ELABORAÇÃO DA PROPOSTA', icone: 'elaboracao', prazo: 4,    sequencia: 1 },
  { nome: 'PROPOSTA ENVIADA',       icone: 'proposta',   prazo: 8,    sequencia: 2 },
  { nome: 'CANCELADO',              icone: 'cancelado',  prazo: 0,    sequencia: 3 },
  { nome: 'CONTRATO EM ANDAMENTO',  icone: 'contrato',   prazo: null, sequencia: 3 },
  { nome: 'CONTRATO ENCERRADO',     icone: 'encerrado',  prazo: 0,    sequencia: 4 },
  { nome: 'ANALISE ENERGISA',       icone: 'analise',    prazo: 5,    sequencia: 5 },
  { nome: 'AGUARDANDO PAGAMENTO',   icone: 'pagamento',  prazo: 5,    sequencia: 5 }
];

let STATUS_ATIVOS = [...STATUS_BASE];

// Carrega os status da aba status_geral e mescla com os ícones locais
async function carregarStatus() {
  try {
    const r = await chamarApiObras('getStatusGeral');
    if (r.success && Array.isArray(r.status) && r.status.length) {
      STATUS_ATIVOS = r.status.map(function (s) {
        const base = STATUS_BASE.find(function (b) {
          return normalizarStatus(b.nome) === normalizarStatus(s.nome);
        });
        return {
          nome: s.nome,
          icone: base ? base.icone : 'contrato',
          prazo: Number(s.prazo || 0),
          sequencia: Number(s.sequencia || 0)
        };
      });
    }
  } catch (e) {
    // mantém STATUS_BASE como fallback
  }
  popularSelects();
}

// Busca a configuração de um status pelo nome
function configStatus(nome) {
  const n = String(nome || '').trim();
  if (!n) return null;
  return STATUS_ATIVOS.find(function (s) {
    return String(s.nome || '').trim().toUpperCase() === n.toUpperCase();
  }) || null;
}

// Todos os status na menor sequência maior que a atual são opções para a próxima etapa.
function proximosStatus(nomeAtual) {
  const atual = configStatus(nomeAtual);
  if (!atual) return [];

  const sequenciasMaiores = STATUS_ATIVOS
    .filter(function (s) { return s.sequencia > atual.sequencia; })
    .map(function (s) { return s.sequencia; });

  const sequenciaSeguinte = sequenciasMaiores.length
    ? Math.min.apply(null, sequenciasMaiores)
    : null;
  const opcoes = sequenciaSeguinte === null
    ? []
    : STATUS_ATIVOS.filter(function (s) { return s.sequencia === sequenciaSeguinte; });
  const nomesOpcoes = opcoes.map(status => normalizarStatus(status.nome));
  const mesmaSequencia = STATUS_ATIVOS.filter(function (status) {
    return Number(status.sequencia) === Number(atual.sequencia);
  });
  mesmaSequencia.forEach(function (status) {
    const nome = normalizarStatus(status.nome);
    if (normalizarStatus(atual.nome) === 'ANALISE ENERGISA' && nome === 'AGUARDANDO PAGAMENTO') return;
    if (nome !== normalizarStatus(atual.nome) && nomesOpcoes.indexOf(nome) === -1) {
      opcoes.push(status);
      nomesOpcoes.push(nome);
    }
  });
  if (normalizarStatus(atual.nome) === 'ANALISE ENERGISA') {
    const contratoEmAndamento = configStatus('CONTRATO EM ANDAMENTO');
    const nome = contratoEmAndamento && normalizarStatus(contratoEmAndamento.nome);
    if (contratoEmAndamento && nomesOpcoes.indexOf(nome) === -1) {
      opcoes.push(contratoEmAndamento);
      nomesOpcoes.push(nome);
    }
  }
  const statusExtras = ['CANCELADO', 'ANALISE ENERGISA'];
  statusExtras.forEach(function (nome) {
    const status = configStatus(nome);
    if (status && normalizarStatus(status.nome) !== normalizarStatus(atual.nome) &&
        nomesOpcoes.indexOf(normalizarStatus(status.nome)) === -1) {
      opcoes.push(status);
      nomesOpcoes.push(normalizarStatus(status.nome));
    }
  });
  return opcoes;
}

// ===== Obras (cache em memória, preenchido pelo getObras) =====
let obrasCache = null;
let obrasCarregamento = null;

function normalizarObra(o) {
  let historico = [];
  if (o.status_anterior) {
    historico = [{ de: o.status_anterior, para: o.status, data: o.data_novo_status || '', usuario: '' }];
  }
  return {
    id: o.id,
    cod: o.cod || String(o.id),
    interessado: o.interessado || '',
    endereco: o.endereco || '',
    responsavel: o.responsavel || '',
    telefone: o.telefone || '',
    tipo: o.tipo_proposta || o.tipo || '',
    responsavel_dineng: o.responsavel_dineng || '',
    cadastro: o.cadastro || '',
    data_solicitacao: o.data_solicitacao || '',
    data_envio: o.data_envio || '',
    aparelho: o.aparelho || '',
    status: o.status || 'CADASTRADA',
    status_anterior: o.status_anterior || '',
    data_novo_status: o.data_novo_status || '',
    criado_por: o.criado_por || '',
    criado_em: o.criado_em || '',
    caminho: o.caminho || '',
    historico: historico
  };
}

async function carregarObras(refresh) {
  if (obrasCache && !refresh) return obrasCache;
  if (obrasCarregamento && !refresh) return obrasCarregamento;

  const carregamento = (async function () {
    try {
      const r = await chamarApiObras('getObras');
      if (r.success && Array.isArray(r.obras)) {
        obrasCache = r.obras.map(normalizarObra);
        return obrasCache;
      }
      // Falha na API: limpa cache local para forçar retry no próximo carregamento
      console.error('getObras falhou:', r.erro);
      obrasCache = null;
      return [];
    } catch (e) {
      console.error('Erro de conexão ao carregar obras:', e);
      obrasCache = null;
      return [];
    }
  })();
  obrasCarregamento = carregamento;

  try {
    return await carregamento;
  } finally {
    if (obrasCarregamento === carregamento) obrasCarregamento = null;
  }
}

// Nome do usuário logado (sessão criada no login, definida no auth.js)
function usuarioLogado() {
  const sessao = typeof obterSessao === 'function' ? obterSessao() : null;
  return sessao && sessao.nome ? sessao.nome : '';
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

// Data ISO 8601 (ex.: 2026-04-29T21:44:47.000Z ou 2026-04-29) para dd/mm/aaaa hh:mm:ss
function formatarDataBR(valor) {
  if (!valor) return '';
  const s = String(valor).trim();
  if (!s) return '';
  if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return s;
  const dateOnly = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`;
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function dataParaInput(valor) {
  const value = String(valor || '').trim();
  if (!value) return '';
  const brDate = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brDate) return `${brDate[3]}-${brDate[2]}-${brDate[1]}`;
  const isoDate = value.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoDate) return isoDate[1];
  return '';
}

// ===== Classes CSS por status =====
function classeStatus(s) {
  const nome = normalizarStatus(s);
  if (nome === 'ELABORACAO DA PROPOSTA') return 'st-elaboracao';
  if (nome === 'PROPOSTA ENVIADA') return 'st-proposta';
  if (nome === 'CANCELADO') return 'st-cancelado';
  if (nome === 'CONTRATO EM ANDAMENTO') return 'st-andamento';
  if (nome === 'ANALISE ENERGISA') return 'st-analise';
  if (nome === 'CONTRATO ENCERRADO') return 'st-encerrado';
  if (nome === 'AGUARDANDO PAGAMENTO') return 'st-pagamento';
  return 'st-cadastrada';
}

function normalizarStatus(nome) {
  return String(nome || '').trim().toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function statusSelecionados() {
  const opcoes = document.querySelectorAll('#filtro-status-opcoes input[type="checkbox"]:checked');
  return Array.from(opcoes).map(function (opcao) { return normalizarStatus(opcao.value); });
}

function atualizarResumoFiltroStatus() {
  const resumo = document.getElementById('filtro-status-resumo');
  if (!resumo) return;
  const selecionados = statusSelecionados();
  const total = document.querySelectorAll('#filtro-status-opcoes input[type="checkbox"]').length;
  resumo.textContent = selecionados.length === total
    ? 'Todos'
    : selecionados.length + ' selecionado' + (selecionados.length === 1 ? '' : 's');
}

function dataCadastroTimestamp(valor) {
  const texto = String(valor || '').trim();
  if (!texto) return null;

  const dataBR = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (dataBR) {
    return new Date(
      Number(dataBR[3]), Number(dataBR[2]) - 1, Number(dataBR[1]),
      Number(dataBR[4] || 0), Number(dataBR[5] || 0), Number(dataBR[6] || 0)
    ).getTime();
  }

  const timestamp = Date.parse(texto);
  return Number.isNaN(timestamp) ? null : timestamp;
}

function ordenarCadastroMaisRecente(a, b) {
  let dataA = dataCadastroTimestamp(a.cadastro);
  let dataB = dataCadastroTimestamp(b.cadastro);
  if (dataA === null) dataA = dataCadastroTimestamp(a.criado_em);
  if (dataB === null) dataB = dataCadastroTimestamp(b.criado_em);
  if (dataA === null && dataB === null) return 0;
  if (dataA === null) return 1;
  if (dataB === null) return -1;
  return dataB - dataA;
}

// ===== Ordenação da tabela =====
let ordenacaoAtual = { coluna: 'cadastro', direcao: 'desc' };

function obterValorOrdenacao(obra, coluna) {
  switch (coluna) {
    case 'cod':
      // Ordenar numericamente se possível
      const num = Number(obra.cod);
      return Number.isNaN(num) ? String(obra.cod || '').toLowerCase() : num;
    case 'interessado':
      return String(obra.interessado || '').toLowerCase();
    case 'tipo':
      return String(obra.tipo || '').toLowerCase();
    case 'responsavel':
      return String(obra.responsavel || '').toLowerCase();
    case 'cadastro':
      const ts = dataCadastroTimestamp(obra.cadastro);
      return ts !== null ? ts : (dataCadastroTimestamp(obra.criado_em) || 0);
    case 'status':
      // Ordenar por sequência do status, depois por nome
      const cfg = configStatus(obra.status);
      const seq = cfg ? cfg.sequencia : 999;
      return seq * 1000 + String(obra.status || '').toLowerCase().charCodeAt(0);
    default:
      return '';
  }
}

function compararOrdenacao(a, b, coluna, direcao) {
  const valorA = obterValorOrdenacao(a, coluna);
  const valorB = obterValorOrdenacao(b, coluna);

  let resultado = 0;
  if (valorA < valorB) resultado = -1;
  else if (valorA > valorB) resultado = 1;

  return direcao === 'asc' ? resultado : -resultado;
}

function aplicarOrdenacao(obras) {
  return [...obras].sort((a, b) => compararOrdenacao(a, b, ordenacaoAtual.coluna, ordenacaoAtual.direcao));
}

function alternarOrdenacao(coluna) {
  if (ordenacaoAtual.coluna === coluna) {
    ordenacaoAtual.direcao = ordenacaoAtual.direcao === 'asc' ? 'desc' : 'asc';
  } else {
    ordenacaoAtual.coluna = coluna;
    ordenacaoAtual.direcao = 'asc';
  }
  atualizarIndicadoresOrdenacao();
  renderizarTabela();
}

function atualizarIndicadoresOrdenacao() {
  document.querySelectorAll('#tabela-obras thead th.ordenavel').forEach(th => {
    const coluna = th.dataset.coluna;
    if (coluna === ordenacaoAtual.coluna) {
      th.setAttribute('aria-sort', ordenacaoAtual.direcao === 'asc' ? 'ascending' : 'descending');
    } else {
      th.removeAttribute('aria-sort');
    }
  });
}

function iconeStatus(nome) {
  // SVG padronizado (Icones.svgStatus) — usado dentro de innerHTML
  return window.Icones.svgStatus(nome, 14);
}

// ===== KPIs =====
async function atualizarKpis() {
  const obras = await carregarObras();
  const contar = function (status) { return obras.filter(function (o) { return String(o.status).toUpperCase() === status; }).length; };

  const el = (id) => document.getElementById(id);
  if (el('kpi-total')) el('kpi-total').textContent = obras.length;
  if (el('kpi-andamento')) el('kpi-andamento').textContent = contar('CONTRATO EM ANDAMENTO');
  if (el('kpi-propostas')) el('kpi-propostas').textContent = contar('PROPOSTA ENVIADA');
  if (el('kpi-canceladas')) el('kpi-canceladas').textContent = contar('CANCELADO');
}

// ===== Renderização da tabela (com filtros, usando o cache) =====
async function renderizarTabela() {
  const corpo = document.getElementById('corpo-tabela-obras');
  if (!corpo) return;

  const busca = (document.getElementById('busca-obra') || {}).value ? document.getElementById('busca-obra').value.toLowerCase().trim() : '';
  const statusFiltrados = new Set(statusSelecionados());

  const obras = await carregarObras();

  const filtradas = aplicarOrdenacao(obras.filter(function (o) {
    const casaBusca = !busca ||
      String(o.interessado || '').toLowerCase().includes(busca) ||
      String(o.tipo || '').toLowerCase().includes(busca) ||
      String(o.responsavel || '').toLowerCase().includes(busca);
    const casaStatus = statusFiltrados.has(normalizarStatus(o.status));
    return casaBusca && casaStatus;
  }));

  if (!filtradas.length) {
    corpo.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--cor-texto-suave);">Nenhuma obra encontrada.</td></tr>';
    return;
  }

  corpo.innerHTML = filtradas.map(function (o) {
    const btnHistorico = '<button class="btn-acao" data-historico="' + o.id + '" title="Histórico de status" aria-label="Histórico de status da obra">' + window.Icones.svg('historico', 15) + '</button>';
    // Botão de pasta sempre visível na coluna de ações; se a obra não tem
    // caminho registrado, o clique avisa para cadastrar a pasta.
    const btnAbrirPasta = '<button class="btn-acao' + (o.caminho ? '' : ' pasta-vazia') + '" data-abrir-pasta="' + o.id + '" title="' + (o.caminho ? 'Abrir pasta da obra no servidor' : 'Abrir pasta (obra sem pasta registrada — edite a obra para cadastrar)') + '" aria-label="Abrir pasta da obra no servidor">' + window.Icones.svg('pasta', 15) + '</button>';
    const btnDetalhes = '<button class="btn-acao" data-detalhes="' + o.id + '" title="Visualizar todas as informações" aria-label="Visualizar todas as informações da obra">' + window.Icones.svg('info', 15) + '</button>';
    const btnPlanner = normalizarStatus(o.status) === 'CONTRATO EM ANDAMENTO'
      ? '<button class="btn-acao" data-planner-atividade="' + o.id + '" title="Adicionar atividade no Planner" aria-label="Adicionar atividade no Planner">' + window.Icones.svg('mais', 15) + '</button>'
      : '';

    return (
      '<tr>' +
        '<td>' + o.cod + '</td>' +
        '<td>' + (o.interessado || '--') + '</td>' +
        '<td><span class="texto-longo" title="' + (o.tipo || '') + '">' + (o.tipo || '--') + '</span></td>' +
        '<td>' + (o.responsavel || '--') + '</td>' +
        '<td style="white-space:nowrap;">' + (formatarDataBR(o.cadastro) || '--') + '</td>' +
        '<td><span class="etiqueta-status ' + classeStatus(o.status) + '">' + iconeStatus(o.status) + ' ' + o.status + '</span></td>' +
        '<td style="white-space:nowrap;">' +
          '<span style="display:inline-flex;align-items:center;gap:6px;">' +
            btnAbrirPasta + btnDetalhes + btnHistorico + btnPlanner +
            '<button class="btn-acao" data-editar="' + o.id + '" title="Editar" aria-label="Editar obra">' + window.Icones.svg('editar', 15) + '</button>' +
            '<button class="btn-acao excluir" data-excluir="' + o.id + '" title="Excluir" aria-label="Excluir obra">' + window.Icones.svg('excluir', 15) + '</button>' +
          '</span>' +
        '</td>' +
      '</tr>'
    );
  }).join('');
}

let obraDetalhesAberta = null;

function adicionarCampoDetalhe(container, rotulo, valor, chave) {
  // Agrupa cada par rótulo/valor em um <div> (permitido dentro de <dl>)
  // para que o grid do CSS trate cada campo como uma célula única.
  const grupo = document.createElement('div');
  grupo.className = 'detalhe-campo';
  const term = document.createElement('dt');
  term.textContent = rotulo;
  const description = document.createElement('dd');
  description.textContent = valor || '—';
  if (chave) description.dataset.detalheCampo = chave;
  grupo.append(term, description);
  container.appendChild(grupo);
}

function renderizarStatusDetalhes(obra) {
  const statusContainer = document.getElementById('detalhes-obra-status');
  const avancarButton = document.getElementById('btn-avancar-detalhes');
  const statusField = document.querySelector('[data-detalhe-campo="status"]');
  const statusIcon = iconeStatus(obra.status);
  if (statusContainer) {
    statusContainer.replaceChildren();
    const badge = document.createElement('span');
    badge.className = 'etiqueta-status ' + classeStatus(obra.status);
    badge.innerHTML = statusIcon;
    badge.appendChild(document.createTextNode(' ' + obra.status));
    statusContainer.appendChild(badge);
  }
  if (statusField) {
    // Insere o ícone como HTML (e não como texto) dentro de um badge.
    statusField.replaceChildren();
    const badge = document.createElement('span');
    badge.className = 'etiqueta-status ' + classeStatus(obra.status);
    badge.innerHTML = statusIcon;
    badge.appendChild(document.createTextNode(' ' + obra.status));
    statusField.appendChild(badge);
  }
  if (avancarButton) {
    const temProximo = proximosStatus(obra.status).length > 0;
    avancarButton.disabled = !temProximo;
    avancarButton.innerHTML = temProximo
      ? window.Icones.svg('avancar', 15) + ' Avançar status'
      : 'Sem próximo status';
    avancarButton.title = temProximo ? '' : 'Este status encerra o fluxo da obra.';
  }
}

function renderizarObservacoesDetalhes(observacoes) {
  const container = document.getElementById('detalhes-obra-observacoes');
  if (!container) return;
  container.replaceChildren();
  if (!observacoes.length) {
    container.textContent = 'Nenhuma observação registrada para esta obra.';
    return;
  }
  observacoes.forEach(observacao => {
    const item = document.createElement('article');
    item.className = 'detalhe-observacao';
    const data = document.createElement('time');
    data.textContent = formatarDataBR(observacao.data) || 'Data não informada';
    const texto = document.createElement('p');
    texto.textContent = observacao.observacao || '';
    item.append(data, texto);
    container.appendChild(item);
  });
}

async function carregarObservacoesDetalhes(id) {
  const lista = await window.api.observacoes.listarObra(String(id));
  if (obraDetalhesAberta !== String(id)) return;
  if (!Array.isArray(lista)) throw new Error('A resposta de observações está em formato inválido.');
  renderizarObservacoesDetalhes(lista);
}

async function abrirModalDetalhes(id) {
  const modal = document.getElementById('modal-detalhes-obra');
  if (!modal) return;
  let obra = (obrasCache || []).find(item => String(item.id) === String(id));
  if (!obra) {
    const obras = await carregarObras(true);
    obra = obras.find(item => String(item.id) === String(id));
  }
  if (!obra) {
    mostrarToastObra('Não foi possível encontrar os dados desta obra.', 'erro');
    return;
  }

  obraDetalhesAberta = String(obra.id);
  document.getElementById('detalhes-obra-titulo').textContent = 'Obra ' + obra.cod + ' — ' + (obra.interessado || 'Sem interessado');
  const campos = document.getElementById('detalhes-obra-campos');
  campos.replaceChildren();
  adicionarCampoDetalhe(campos, 'Código', obra.cod);
  adicionarCampoDetalhe(campos, 'Interessado', obra.interessado);
  adicionarCampoDetalhe(campos, 'Status', '', 'status');
  adicionarCampoDetalhe(campos, 'Tipo de proposta', obra.tipo);
  adicionarCampoDetalhe(campos, 'Responsável da empresa', obra.responsavel);
  adicionarCampoDetalhe(campos, 'Responsável DINENG', obra.responsavel_dineng || 'Não atribuído', 'responsavel-dineng');
  adicionarCampoDetalhe(campos, 'Telefone', obra.telefone);
  adicionarCampoDetalhe(campos, 'Endereço', obra.endereco);
  adicionarCampoDetalhe(campos, 'Pasta da obra', obra.caminho || 'Não registrada', 'pasta-obra');
  adicionarCampoDetalhe(campos, 'Data de solicitação', formatarDataBR(obra.data_solicitacao));
  adicionarCampoDetalhe(campos, 'Data de cadastro', formatarDataBR(obra.cadastro));
  adicionarCampoDetalhe(campos, 'Data de envio', formatarDataBR(obra.data_envio));
  adicionarCampoDetalhe(campos, 'Status anterior', obra.status_anterior);
  adicionarCampoDetalhe(campos, 'Data da mudança de status', formatarDataBR(obra.data_novo_status));
  adicionarCampoDetalhe(campos, 'Aparelho', obra.aparelho);
  adicionarCampoDetalhe(campos, 'ID do usuário que cadastrou', obra.criado_por);
  adicionarCampoDetalhe(campos, 'Data e hora do cadastro', formatarDataBR(obra.criado_em));
  renderizarStatusDetalhes(obra);

  // Botão "Abrir pasta" junto ao campo da pasta no modal de detalhes
  const campoPasta = campos.querySelector('[data-detalhe-campo="pasta-obra"]');
  if (campoPasta && obra.caminho) {
    const btnAbrir = document.createElement('button');
    btnAbrir.type = 'button';
    btnAbrir.className = 'btn-acao btn-abrir-pasta-detalhe';
    btnAbrir.title = 'Abre a pasta no servidor (ou copia o caminho)';
    btnAbrir.innerHTML = window.Icones.svg('pasta', 14);
    btnAbrir.setAttribute('aria-label', 'Abrir pasta da obra no servidor');
    btnAbrir.addEventListener('click', () => abrirPastaObra(obra));
    campoPasta.prepend(btnAbrir, document.createTextNode(' '));
  }

  // Botão de ação "Abrir pasta" no rodapé do modal de detalhes (sempre visível)
  const btnAbrirPastaAcao = document.getElementById('btn-abrir-pasta-detalhes');
  if (btnAbrirPastaAcao) {
    btnAbrirPastaAcao.hidden = false;
    btnAbrirPastaAcao.innerHTML = window.Icones.svg('pasta', 15) + ' Abrir pasta';
    btnAbrirPastaAcao.title = obra.caminho
      ? 'Abre a pasta da obra no servidor (ou copia o caminho)'
      : 'Esta obra ainda não tem pasta registrada — edite a obra para cadastrar';
    btnAbrirPastaAcao.onclick = () => abrirPastaObra(obra);
  }

  const observacoes = document.getElementById('detalhes-obra-observacoes');
  observacoes.textContent = 'Carregando observações...';
  const observationForm = document.getElementById('form-nova-observacao-detalhes');
  const observationInput = document.getElementById('texto-nova-observacao');
  const observationError = document.getElementById('erro-nova-observacao');
  if (observationForm) {
    observationForm.reset();
    observationForm.hidden = true;
  }
  if (observationError) observationError.textContent = '';
  if (observationInput) observationInput.setAttribute('aria-invalid', 'false');
  modal.classList.add('aberto');

  if (obra.responsavel_dineng) {
    window.api.usuarios.listar().then(usuarios => {
      if (obraDetalhesAberta !== String(obra.id)) return;
      const responsavel = usuarios.find(usuario =>
        String(usuario.id || usuario.id_usuario) === String(obra.responsavel_dineng)
      );
      const responsavelNome = responsavel
        ? formatarResponsavel(responsavel)
        : 'Usuário não encontrado · ID ' + obra.responsavel_dineng;
      const field = document.querySelector('[data-detalhe-campo="responsavel-dineng"]');
      if (field) field.textContent = responsavelNome;
    }).catch(error => {
      console.error('Não foi possível carregar o responsável DINENG da obra:', error);
      if (obraDetalhesAberta !== String(obra.id)) return;
      const field = document.querySelector('[data-detalhe-campo="responsavel-dineng"]');
      if (field) field.textContent = 'Não foi possível carregar · ID ' + obra.responsavel_dineng;
    });
  }

  carregarObservacoesDetalhes(obra.id).catch(error => {
    console.error('Não foi possível carregar as observações da obra:', error);
    if (obraDetalhesAberta !== String(obra.id)) return;
    observacoes.textContent = 'Não foi possível carregar as observações: ' + error.message;
  });
}

// ===== Preenche os selects (filtro e formulário) com os status carregados =====
function popularSelects() {
  // <option> não renderiza SVG: usa apenas o texto do status
  const opcoesHtml = STATUS_ATIVOS.map(function (s) {
    return '<option value="' + s.nome + '">' + s.nome + '</option>';
  }).join('');

  const filtroOpcoes = document.getElementById('filtro-status-opcoes');
  if (filtroOpcoes) {
    const checkboxesAtuais = Array.from(filtroOpcoes.querySelectorAll('input[type="checkbox"]'));
    const statusJaConhecidos = new Set(checkboxesAtuais.map(function (checkbox) {
      return normalizarStatus(checkbox.value);
    }));
    const statusSelecionadosAtuais = new Set(checkboxesAtuais.filter(function (checkbox) {
      return checkbox.checked;
    }).map(function (checkbox) {
      return normalizarStatus(checkbox.value);
    }));

    filtroOpcoes.replaceChildren();
    STATUS_ATIVOS.forEach(function (status) {
      const nomeNormalizado = normalizarStatus(status.nome);
      const label = document.createElement('label');
      label.className = 'filtro-status-opcao';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = status.nome;
      checkbox.checked = statusJaConhecidos.has(nomeNormalizado)
        ? statusSelecionadosAtuais.has(nomeNormalizado)
        : nomeNormalizado !== 'CANCELADO';
      const nome = document.createElement('span');
      nome.innerHTML = iconeStatus(status.nome);
      nome.appendChild(document.createTextNode(' ' + status.nome));
      label.append(checkbox, nome);
      filtroOpcoes.appendChild(label);
    });
    atualizarResumoFiltroStatus();
    atualizarEstadoIndicadores();
  }

  const selStatus = document.getElementById('obra-status');
  if (selStatus) {
    selStatus.innerHTML = opcoesHtml;
  }
}

function atualizarEstadoIndicadores() {
  const selecionados = new Set(statusSelecionados());
  const statusDisponiveis = Array.from(document.querySelectorAll('#filtro-status-opcoes input[type="checkbox"]'))
    .map(function (opcao) { return normalizarStatus(opcao.value); });
  document.querySelectorAll('.filtro-kpi').forEach(function (indicador) {
    const filtro = indicador.dataset.statusFilter;
    const statusDoIndicador = filtro === '__TODOS__'
      ? statusDisponiveis
      : [normalizarStatus(filtro)];
    const ativo = selecionados.size === statusDoIndicador.length &&
      statusDoIndicador.every(function (status) { return selecionados.has(status); });
    indicador.classList.toggle('is-active', ativo);
    indicador.setAttribute('aria-pressed', String(ativo));
  });
}

function definirStatusSelecionados(statuses) {
  const selecionados = new Set(statuses.map(normalizarStatus));
  document.querySelectorAll('#filtro-status-opcoes input[type="checkbox"]').forEach(function (opcao) {
    opcao.checked = selecionados.has(normalizarStatus(opcao.value));
  });
  atualizarResumoFiltroStatus();
  atualizarEstadoIndicadores();
  renderizarTabela();
}

function restaurarFiltroStatusPadrao() {
  definirStatusSelecionados(STATUS_ATIVOS
    .filter(function (status) { return normalizarStatus(status.nome) !== 'CANCELADO'; })
    .map(function (status) { return status.nome; }));
}

function limparFiltroStatus() {
  definirStatusSelecionados([]);
}

// ===== Modal: Avançar status =====
let obraPendenteStatus = null; // id da obra sendo avançada
let statusDestinoPendente = null;
let salvandoStatus = false;

function statusExigeDataEnvio(nomeStatus) {
  return normalizarStatus(nomeStatus) === 'PROPOSTA ENVIADA';
}

function mostrarFormularioDadosStatus(status) {
  const opcoes = document.getElementById('status-opcoes');
  const form = document.getElementById('form-dados-status');
  const fieldset = document.getElementById('status-data-envio-campo');
  const inputDataEnvio = document.getElementById('status-data-envio');
  const error = document.getElementById('status-dados-erro');
  const titulo = document.getElementById('status-dados-titulo');
  const confirmar = document.getElementById('btn-confirmar-dados-status');
  const progresso = document.getElementById('status-progresso');
  if (!opcoes || !form || !fieldset || !inputDataEnvio) return;

  statusDestinoPendente = status;
  const precisaDataEnvio = statusExigeDataEnvio(status.nome);
  opcoes.hidden = true;
  form.hidden = false;
  if (progresso) progresso.hidden = true;
  fieldset.hidden = !precisaDataEnvio;
  inputDataEnvio.required = precisaDataEnvio;
  if (titulo) titulo.textContent = 'Dados para ' + status.nome;
  if (error) error.textContent = '';
  if (confirmar) confirmar.textContent = precisaDataEnvio ? 'Confirmar mudança' : 'Confirmar status';

  const id = obraPendenteStatus;
  const obra = (obrasCache || []).find(item => String(item.id) === String(id));
  inputDataEnvio.value = precisaDataEnvio && obra ? dataParaInput(obra.data_envio) : '';
  inputDataEnvio.setAttribute('aria-invalid', 'false');
  if (precisaDataEnvio) inputDataEnvio.focus();
}

function abrirModalStatus(id) {
  const obrasC = obrasCache || [];
  const obra = obrasC.find(function (o) { return String(o.id) === String(id); });
  const modal = document.getElementById('modal-status');
  if (!obra || !modal) return;

  const opcoes = proximosStatus(obra.status);

  if (!opcoes.length) {
    alert('Este status não possui próximo na sequência.');
    return;
  }

  obraPendenteStatus = id;

  const atual = configStatus(obra.status);
  const elNome = document.getElementById('status-obra-nome');
  if (elNome) elNome.textContent = obra.interessado;

  const elAtual = document.getElementById('status-atual-display');
  if (elAtual) {
    elAtual.innerHTML = '<span class="etiqueta-status ' + classeStatus(obra.status) + '">' + iconeStatus(obra.status) + ' ' + obra.status + '</span>';
  }

  const container = document.getElementById('status-opcoes');
  if (container) {
    container.innerHTML = opcoes.map(function (s) {
      const prazoTexto = s.prazo ? 'Prazo: ' + s.prazo + (s.prazo > 1 ? ' dias' : ' dia') : 'Sem prazo definido';
      const opcaoExtra = ['CANCELADO', 'ANALISE ENERGISA'].indexOf(normalizarStatus(s.nome)) !== -1;
      const mesmaSequenciaAtual = atual && Number(s.sequencia) === Number(atual.sequencia);
      return (
        '<button type="button" class="btn-status-opcao ' + classeStatus(s.nome) + '" data-status="' + encodeURIComponent(s.nome) + '">' +
          '<span class="icone-status">' + iconeStatus(s.nome) + '</span>' +
          '<span class="info">' +
            '<span class="nome-status">' + s.nome + '</span>' +
            '<span class="prazo-status">' + (opcaoExtra ? 'Opção extra · ' : mesmaSequenciaAtual ? 'Mesma sequência · ' : 'Próxima sequência · ') +
              'Sequência ' + s.sequencia + ' · ' + prazoTexto + '</span>' +
          '</span>' +
        '</button>'
      );
    }).join('');
  }

  const listaOpcoes = document.getElementById('status-opcoes');
  const formDados = document.getElementById('form-dados-status');
  const campoDataEnvio = document.getElementById('status-data-envio-campo');
  const inputDataEnvio = document.getElementById('status-data-envio');
  const erroDados = document.getElementById('status-dados-erro');
  const progresso = document.getElementById('status-progresso');
  if (listaOpcoes) listaOpcoes.hidden = false;
  if (formDados) formDados.hidden = true;
  if (campoDataEnvio) campoDataEnvio.hidden = true;
  if (progresso) progresso.hidden = true;
  if (inputDataEnvio) {
    inputDataEnvio.value = '';
    inputDataEnvio.required = false;
    inputDataEnvio.setAttribute('aria-invalid', 'false');
  }
  if (erroDados) erroDados.textContent = '';
  salvandoStatus = false;
  statusDestinoPendente = null;
  modal.classList.add('aberto');
}

function fecharModalStatus() {
  if (salvandoStatus) return;
  const modal = document.getElementById('modal-status');
  if (modal) modal.classList.remove('aberto');
  obraPendenteStatus = null;
  statusDestinoPendente = null;
}

function fecharModalDetalhes() {
  const modal = document.getElementById('modal-detalhes-obra');
  if (modal) modal.classList.remove('aberto');
  obraDetalhesAberta = null;
}

function definirStatusEmAndamento(emAndamento, statusNome) {
  salvandoStatus = emAndamento;
  const modal = document.getElementById('modal-status');
  const progresso = document.getElementById('status-progresso');
  const progressoTexto = document.getElementById('status-progresso-texto');
  const opcoes = document.getElementById('status-opcoes');
  const form = document.getElementById('form-dados-status');
  if (progresso) progresso.hidden = !emAndamento;
  if (progressoTexto) progressoTexto.textContent = 'Atualizando para ' + statusNome + '...';
  if (modal) modal.querySelectorAll('button').forEach(button => { button.disabled = emAndamento; });
  if (opcoes) opcoes.querySelectorAll('button').forEach(button => { button.disabled = emAndamento; });
  if (form) form.querySelectorAll('input').forEach(input => { input.disabled = emAndamento; });
}

// Aplica a transição escolhida no modal (chama avancarStatus no servidor)
async function aplicaStatus(id, novoStatus, dadosStatus) {
  if (salvandoStatus) return;
  const obraAnterior = (obrasCache || []).find(obra => String(obra.id) === String(id));
  if (!obraAnterior) {
    mostrarToastObra('Não foi possível encontrar a obra para atualizar o status.', 'erro');
    return;
  }
  definirStatusEmAndamento(true, novoStatus);
  try {
    const r = await chamarApiObras('avancarStatus', {
      id_obra: String(id),
      novo_status: novoStatus,
      data_envio: dadosStatus && dadosStatus.data_envio || '',
      responsavel: usuarioLogado()
    });
    if (!r.success || !r.obra) {
      throw new Error(r.erro || 'O servidor não confirmou a atualização do status.');
    }
    const obraAtualizada = Object.assign({}, obraAnterior, normalizarObra(r.obra));
    obrasCache = (obrasCache || []).map(obra =>
      String(obra.id) === String(id) ? obraAtualizada : obra
    );
    renderizarTabela();
    atualizarKpis();
    if (obraDetalhesAberta === String(id)) renderizarStatusDetalhes(obraAtualizada);
    definirStatusEmAndamento(false, novoStatus);
    fecharModalStatus();
    mostrarToastObra('Status atualizado para ' + novoStatus + '.', 'sucesso');
  } catch (error) {
    definirStatusEmAndamento(false, novoStatus);
    const errorMessage = 'Não foi possível atualizar o status: ' + error.message;
    const errorElement = document.getElementById('status-dados-erro');
    const formDados = document.getElementById('form-dados-status');
    if (errorElement && formDados && !formDados.hidden) errorElement.textContent = errorMessage;
    else mostrarToastObra(errorMessage, 'erro');
  } finally {
    if (salvandoStatus) definirStatusEmAndamento(false, novoStatus);
  }
}

// ===== Modal: Histórico de status (vindo da planilha) =====
async function abrirModalHistorico(id) {
  const modal = document.getElementById('modal-historico');
  if (!modal) return;

  const obra = (obrasCache || []).find(function (o) { return String(o.id) === String(id); });
  const elNome = document.getElementById('historico-obra-nome');
  if (elNome && obra) elNome.textContent = obra.interessado;

  const lista = document.getElementById('historico-lista');
  if (!lista) return;

  lista.innerHTML = '<p class="historico-vazio">Carregando histórico...</p>';
  modal.classList.add('aberto');

  try {
    const r = await chamarApiObras('getHistorico', { id_obra: String(id) });
    const itens = r.success && Array.isArray(r.historico) ? r.historico : [];

    if (!itens.length) {
      lista.innerHTML = '<p class="historico-vazio">Nenhum evento registrado ainda.</p>';
    } else {
      lista.replaceChildren();
      itens.slice().reverse().forEach(h => {
        const item = document.createElement('div');
        item.className = 'historico-item';
        const marker = document.createElement('div');
        const content = document.createElement('div');
        content.className = 'historico-conteudo';
        const title = document.createElement('div');
        title.className = 'historico-transicao';
        const date = document.createElement('div');
        date.className = 'historico-data';

        if (h.acao) {
          marker.className = 'historico-marcador st-cadastrada';
          title.textContent = h.descricao || h.acao;
          date.innerHTML = window.Icones.svg('relogio', 12);
          date.appendChild(document.createTextNode(' ' + (formatarDataBR(h.criado_em) || 'sem data registrada')));
        } else {
          const previousStatus = h.status_anterior || '';
          const nextStatus = h.status_novo || '';
          const previousConfig = configStatus(previousStatus);
          const nextConfig = configStatus(nextStatus);
          marker.className = 'historico-marcador ' + classeStatus(nextStatus);
          const previous = document.createElement('span');
          previous.className = 'etiqueta-status ' + classeStatus(previousStatus);
          previous.innerHTML = previousConfig ? iconeStatus(previousStatus) : '';
          previous.appendChild(document.createTextNode(' ' + (previousStatus || '—')));
          const arrow = document.createElement('span');
          arrow.className = 'historico-seta';
          arrow.textContent = '→';
          const next = document.createElement('span');
          next.className = 'etiqueta-status ' + classeStatus(nextStatus);
          next.innerHTML = nextConfig ? iconeStatus(nextStatus) : '';
          next.appendChild(document.createTextNode(' ' + nextStatus));
          title.append(previous, arrow, next);
          date.innerHTML = window.Icones.svg('relogio', 12);
          date.appendChild(document.createTextNode(
            ' ' + (formatarDataBR(h.data || h.criado_em) || 'sem data registrada') + ' · '
          ));
          date.insertAdjacentHTML('beforeend', window.Icones.svg('usuario', 12));
          date.appendChild(document.createTextNode(' ' + (h.responsavel || h.usuario || 'Registro da planilha')));
        }
        item.append(marker, content);
        content.append(title, date);
        lista.appendChild(item);
      });
    }
  } catch (e) {
    lista.innerHTML = '<p class="historico-vazio">Não foi possível carregar o histórico.</p>';
  }
}

function fecharModalHistorico() {
  const modal = document.getElementById('modal-historico');
  if (modal) modal.classList.remove('aberto');
}

// ===== Modal: Confirmação de Exclusão =====
let obraParaExcluir = null;
let tarefasVinculadasExclusao = 0;

function abrirModalConfirmarExclusao(obra, qtdAtividades) {
  obraParaExcluir = obra;
  tarefasVinculadasExclusao = qtdAtividades;

  const modal = document.getElementById('modal-confirmar-exclusao');
  if (!modal) return;

  const mensagem = document.getElementById('confirmar-exclusao-mensagem');
  const detalhes = document.getElementById('confirmar-exclusao-detalhes');
  const aviso = document.getElementById('confirmar-exclusao-aviso');
  const avisoTexto = document.getElementById('confirmar-exclusao-aviso-texto');
  const btnConfirmar = document.getElementById('btn-confirmar-exclusao');

  if (mensagem) {
    mensagem.textContent = 'Tem certeza que deseja excluir a obra "' + obra.interessado + '"?';
  }

  if (detalhes) {
    detalhes.innerHTML = 'Código: <strong>' + obra.cod + '</strong><br>Status: <strong>' + obra.status + '</strong>';
    detalhes.hidden = false;
  }

  if (aviso && avisoTexto && qtdAtividades > 0) {
    avisoTexto.textContent = 'Esta obra possui ' + qtdAtividades + ' atividade(s) no Planner que também serão excluídas permanentemente.';
    aviso.hidden = false;
  } else if (aviso) {
    aviso.hidden = true;
  }

  if (btnConfirmar) {
    btnConfirmar.disabled = false;
    btnConfirmar.textContent = 'Excluir permanentemente';
  }

  modal.classList.add('aberto');
  // Foca no botão cancelar por segurança (não exclui por Enter acidental)
  const btnCancelar = document.getElementById('btn-cancelar-exclusao');
  if (btnCancelar) btnCancelar.focus();
}

function fecharModalConfirmarExclusao() {
  const modal = document.getElementById('modal-confirmar-exclusao');
  if (modal) modal.classList.remove('aberto');
  obraParaExcluir = null;
  tarefasVinculadasExclusao = 0;
}

async function confirmarExclusao() {
  if (!obraParaExcluir || !obraParaExcluir.id) return;

  const btnConfirmar = document.getElementById('btn-confirmar-exclusao');
  if (btnConfirmar) {
    btnConfirmar.disabled = true;
    btnConfirmar.textContent = 'Excluindo...';
  }

  try {
    const r = await chamarApiObras('excluirObra', { id: String(obraParaExcluir.id) });
    if (r.success) {
      obrasCache = null;
      renderizarTabela();
      atualizarKpis();
      const msgSucesso = 'Obra excluída com sucesso.'
        + (r.tarefasRemovidas ? ' (' + r.tarefasRemovidas + ' atividade(s) removida(s) do Planner)' : '');
      mostrarToastObra(msgSucesso, 'sucesso');
    } else {
      mostrarToastObra('Erro: ' + (r.erro || 'não foi possível excluir.'), 'erro');
    }
  } catch (err) {
    mostrarToastObra('Erro de conexão com o servidor. Tente novamente.', 'erro');
  } finally {
    fecharModalConfirmarExclusao();
  }
}

// ===== Modal: Criar / Editar obra =====
const RASCUNHO_OBRA_KEY = 'gestao:rascunho:nova-obra';
let etapaWizardObra = 1;
let responsavelSelecionado = null;
let timerBuscaResponsavel = null;
let sequenciaBuscaResponsavel = 0;
let opcoesBuscaResponsavel = [];
let usuariosResponsavelCache = null;
let promessaUsuariosResponsavel = null;
let editandoObra = false;
let salvandoObra = false;

function valorCampo(id) {
  const campo = document.getElementById(id);
  return campo ? campo.value.trim() : '';
}

function formatarResponsavel(usuario) {
  return [usuario.nome, usuario.matricula ? 'Matrícula ' + usuario.matricula : '', usuario.departamento || ''].filter(Boolean).join(' · ');
}

function mostrarErroCampo(id, mensagem) {
  const campo = document.getElementById(id);
  const erro = document.getElementById('erro-' + id);
  if (campo) campo.setAttribute('aria-invalid', mensagem ? 'true' : 'false');
  if (erro) erro.textContent = mensagem || '';
}

function validarCampoObra(id) {
  const value = valorCampo(id);
  let error = '';
  if (id === 'obra-interessado' && !value) error = 'Informe o interessado.';
  if (id === 'obra-tipo' && !value) error = 'Informe o tipo de proposta.';
  if (id === 'obra-responsavel' && !value) error = 'Informe a empresa responsável.';
  if (id === 'obra-data-solicitacao' && value) {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) {
      error = 'Selecione uma data válida no calendário.';
    } else {
      const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      if (date.getFullYear() !== Number(match[1]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) {
        error = 'Informe uma data válida.';
      }
    }
  }
  mostrarErroCampo(id, error);
  return !error;
}

function validarEtapaObra(step) {
  let fields = [];
  if (step === 1) fields = ['obra-interessado', 'obra-tipo', 'obra-responsavel', 'obra-data-solicitacao'];
  if (step === 2 && !editandoObra) {
    if (!responsavelSelecionado || !responsavelSelecionado.id) {
      const manualMode = document.querySelector('[data-responsavel-mode="matricula"]').classList.contains('ativo');
      if (manualMode) {
        const error = document.getElementById('erro-responsavel-matricula');
        if (error) error.textContent = 'Selecione um responsável ativo.';
        const registration = document.getElementById('responsavel-matricula');
        if (registration) registration.setAttribute('aria-invalid', 'true');
      } else {
        mostrarErroCampo('obra-responsavel-dineng', 'Selecione um responsável DINENG ativo.');
      }
      return false;
    }
    mostrarErroCampo('obra-responsavel-dineng', '');
    const registrationError = document.getElementById('erro-responsavel-matricula');
    if (registrationError) registrationError.textContent = '';
    const registration = document.getElementById('responsavel-matricula');
    if (registration) registration.setAttribute('aria-invalid', 'false');
    return true;
  }
  return fields.map(validarCampoObra).every(Boolean);
}

function focarPrimeiroInvalido(step) {
  if (step === 2) {
    const manualMode = document.querySelector('[data-responsavel-mode="matricula"]').classList.contains('ativo');
    const input = document.getElementById(manualMode ? 'responsavel-matricula' : 'obra-responsavel-dineng');
    if (input) input.focus();
    return;
  }
  const invalid = document.querySelector('[data-wizard-step="' + step + '"] [aria-invalid="true"]');
  if (invalid) invalid.focus();
}

function atualizarControlesWizard() {
  const continuar = document.getElementById('btn-continuar');
  if (continuar) continuar.disabled = editandoObra || salvandoObra || !validarEtapaObra(etapaWizardObra);
}

function mostrarEtapaWizard(step) {
  etapaWizardObra = step;
  document.querySelectorAll('[data-wizard-step]').forEach(section => {
    const sectionStep = Number(section.dataset.wizardStep);
    const active = sectionStep === step;
    const visible = editandoObra ? sectionStep !== 3 : active;
    section.hidden = !visible;
    section.classList.toggle('ativo', active);
  });
  document.querySelectorAll('[data-step-indicator]').forEach(indicator => {
    const active = Number(indicator.dataset.stepIndicator) === step;
    indicator.classList.toggle('ativo', active);
    if (active) indicator.setAttribute('aria-current', 'step');
    else indicator.removeAttribute('aria-current');
  });
  const previous = document.getElementById('btn-etapa-anterior');
  const next = document.getElementById('btn-continuar');
  const save = document.getElementById('btn-salvar-obra');
  if (previous) previous.hidden = editandoObra || step === 1;
  if (next) next.hidden = editandoObra || step === 3;
  if (save) save.hidden = !editandoObra && step !== 3;
  if (step === 3 && !editandoObra) renderizarResumoObra();
  atualizarControlesWizard();
  const focusTarget = step === 1 ? document.getElementById('obra-interessado') :
    step === 2 ? document.getElementById('obra-responsavel-dineng') : document.getElementById('btn-etapa-anterior');
  if (focusTarget && !focusTarget.hidden) focusTarget.focus();
}

function renderizarResumoObra() {
  const resumo = document.getElementById('resumo-obra');
  if (!resumo) return;
  const rows = [
    ['Interessado', valorCampo('obra-interessado')],
    ['Tipo de proposta', valorCampo('obra-tipo')],
    ['Empresa responsável', valorCampo('obra-responsavel')],
    ['Observações gerais', valorCampo('obra-observacao-geral') || '—'],
    ['Telefone', valorCampo('obra-telefone') || '—'],
    ['Endereço', valorCampo('obra-endereco') || '—'],
    ['Data de solicitação', valorCampo('obra-data-solicitacao') || '—'],
    ['Status', valorCampo('obra-status')],
    ['Responsável DINENG', responsavelSelecionado ? formatarResponsavel(responsavelSelecionado) : '—']
  ];
  resumo.replaceChildren();
  rows.forEach(row => {
    const term = document.createElement('dt');
    term.textContent = row[0];
    const description = document.createElement('dd');
    description.textContent = row[1];
    resumo.append(term, description);
  });
}

function obterDadosRascunho() {
  return {
    interessado: valorCampo('obra-interessado'),
    tipo_proposta: valorCampo('obra-tipo'),
    telefone: valorCampo('obra-telefone'),
    endereco: valorCampo('obra-endereco'),
    observacao: valorCampo('obra-observacao-geral'),
    data_solicitacao: valorCampo('obra-data-solicitacao'),
    status: valorCampo('obra-status'),
    etapa: etapaWizardObra,
    modo: document.querySelector('[data-responsavel-mode].ativo')?.dataset.responsavelMode || 'lista',
    matricula: valorCampo('responsavel-matricula'),
    responsavel: responsavelSelecionado
  };
}

function salvarRascunhoObra() {
  if (editandoObra) return;
  localStorage.setItem(RASCUNHO_OBRA_KEY, JSON.stringify(obterDadosRascunho()));
}

function restaurarRascunhoObra() {
  const raw = localStorage.getItem(RASCUNHO_OBRA_KEY);
  if (!raw) return false;
  let draft;
  try {
    draft = JSON.parse(raw);
  } catch (error) {
    console.error('Rascunho de obra inválido:', error);
    localStorage.removeItem(RASCUNHO_OBRA_KEY);
    return false;
  }
  const draftFields = {
    interessado: 'obra-interessado',
    tipo_proposta: 'obra-tipo',
    responsavel: 'obra-responsavel',
    telefone: 'obra-telefone',
    endereco: 'obra-endereco',
    observacao: 'obra-observacao-geral',
    data_solicitacao: 'obra-data-solicitacao',
    status: 'obra-status'
  };
  Object.keys(draftFields).forEach(key => {
    const field = document.getElementById(draftFields[key]);
    if (field && draft[key] != null) field.value = draft[key];
  });
  if (draft.responsavel && draft.responsavel.id) selecionarResponsavel(draft.responsavel, false);
  const registration = document.getElementById('responsavel-matricula');
  if (registration && draft.matricula) registration.value = draft.matricula;
  if (draft.modo === 'matricula') trocarModoResponsavel('matricula', false);
  mostrarEtapaWizard(Number(draft.etapa) >= 1 && Number(draft.etapa) <= 3 ? Number(draft.etapa) : 1);
  return true;
}

function alternarOpcoesResponsavel(visivel) {
  const list = document.getElementById('responsavel-opcoes');
  const input = document.getElementById('obra-responsavel-dineng');
  if (list) list.hidden = !visivel;
  if (input) input.setAttribute('aria-expanded', visivel ? 'true' : 'false');
}

function selecionarResponsavel(usuario, focus = true) {
  responsavelSelecionado = {
    id: usuario.id || usuario.id_usuario,
    nome: usuario.nome || '',
    matricula: usuario.matricula || '',
    departamento: usuario.departamento || ''
  };
  const input = document.getElementById('obra-responsavel-dineng');
  const hidden = document.getElementById('obra-responsavel-dineng-id');
  const selected = document.getElementById('responsavel-selecionado');
  const selectedText = document.getElementById('responsavel-selecionado-texto');
  if (input) {
    input.value = formatarResponsavel(responsavelSelecionado);
    input.readOnly = true;
  }
  if (hidden) hidden.value = responsavelSelecionado.id;
  if (selected) selected.hidden = false;
  if (selectedText) selectedText.textContent = formatarResponsavel(responsavelSelecionado);
  alternarOpcoesResponsavel(false);
  mostrarErroCampo('obra-responsavel-dineng', '');
  if (focus && input) input.focus();
  salvarRascunhoObra();
  atualizarControlesWizard();
}

function limparResponsavel() {
  responsavelSelecionado = null;
  const input = document.getElementById('obra-responsavel-dineng');
  const hidden = document.getElementById('obra-responsavel-dineng-id');
  const selected = document.getElementById('responsavel-selecionado');
  if (input) {
    input.value = '';
    input.readOnly = false;
    input.focus();
  }
  if (hidden) hidden.value = '';
  if (selected) selected.hidden = true;
  salvarRascunhoObra();
  atualizarControlesWizard();
}

function trocarModoResponsavel(mode, persist = true) {
  document.querySelectorAll('[data-responsavel-mode]').forEach(button => {
    const active = button.dataset.responsavelMode === mode;
    button.classList.toggle('ativo', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const list = document.getElementById('responsavel-modo-lista');
  const manual = document.getElementById('responsavel-modo-matricula');
  if (list) list.hidden = mode !== 'lista';
  if (manual) manual.hidden = mode !== 'matricula';
  const result = document.getElementById('resultado-matricula');
  if (result && mode === 'lista') result.hidden = true;
  if (persist) salvarRascunhoObra();
}

async function buscarResponsaveis(term) {
  const status = document.getElementById('responsavel-busca-status');
  const list = document.getElementById('responsavel-opcoes');
  const requestId = ++sequenciaBuscaResponsavel;
  if (status) status.textContent = 'Buscando usuários...';
  try {
    if (!usuariosResponsavelCache) {
      if (!promessaUsuariosResponsavel) {
        promessaUsuariosResponsavel = window.api.usuarios.listar()
          .then(function (usuarios) {
            usuariosResponsavelCache = usuarios;
            return usuarios;
          })
          .finally(function () {
            promessaUsuariosResponsavel = null;
          });
      }
      await promessaUsuariosResponsavel;
    }
    const users = window.BuscaResponsaveis
      ? window.BuscaResponsaveis.filtrarUsuarios(usuariosResponsavelCache, term, 10)
      : [];
    if (requestId !== sequenciaBuscaResponsavel) return;
    if (!list) return;
    opcoesBuscaResponsavel = users;
    list.replaceChildren();
    users.forEach((user, index) => {
      const option = document.createElement('li');
      option.id = 'responsavel-opcao-' + index;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.tabIndex = -1;
      option.textContent = formatarResponsavel(user);
      option.dataset.userId = user.id;
      option.addEventListener('click', () => selecionarResponsavel(user));
      list.appendChild(option);
    });
    if (status) status.textContent = users.length ? users.length + ' usuários encontrados.' : 'Nenhum usuário ativo encontrado.';
    alternarOpcoesResponsavel(users.length > 0);
  } catch (error) {
    if (requestId !== sequenciaBuscaResponsavel) return;
    if (status) status.textContent = 'Não foi possível buscar usuários: ' + error.message;
    alternarOpcoesResponsavel(false);
  }
}

async function buscarMatriculaResponsavel() {
  const registration = valorCampo('responsavel-matricula');
  const result = document.getElementById('resultado-matricula');
  const error = document.getElementById('erro-responsavel-matricula');
  if (!/^\d{4,10}$/.test(registration)) {
    if (error) error.textContent = 'A matrícula deve conter de 4 a 10 dígitos.';
    document.getElementById('responsavel-matricula').setAttribute('aria-invalid', 'true');
    if (result) result.hidden = true;
    document.getElementById('responsavel-matricula').focus();
    return;
  }
  if (error) error.textContent = '';
  document.getElementById('responsavel-matricula').setAttribute('aria-invalid', 'false');
  if (result) {
    result.hidden = false;
    result.textContent = 'Buscando matrícula...';
  }
  try {
    const user = await window.api.usuarios.porMatricula(registration);
    if (!result) return;
    result.replaceChildren();
    const details = document.createElement('p');
    details.textContent = formatarResponsavel(user);
    result.appendChild(details);
    if (String(user.situacao || '').trim().toLowerCase() !== 'ativo') {
      const inactive = document.createElement('p');
      inactive.className = 'erro-campo';
      inactive.textContent = String(user.situacao || '').trim().toLowerCase() === 'inativo'
        ? 'Este usuário está inativo e não pode ser vinculado.'
        : 'Este usuário não está ativo e não pode ser vinculado.';
      result.appendChild(inactive);
      return;
    }
    const useButton = document.createElement('button');
    useButton.type = 'button';
    useButton.className = 'btn';
    useButton.textContent = 'Usar este usuário';
    useButton.addEventListener('click', () => selecionarResponsavel(user));
    result.appendChild(useButton);
  } catch (error) {
    if (result) result.textContent = error.message.includes('Matrícula não encontrada') ? 'Matrícula não encontrada' : 'Erro ao consultar matrícula: ' + error.message;
  }
}

// ===== Pasta da obra no servidor (\\srv-ad\COMERCIAL\PROJETOS) =====
const PASTA_BASE_OBRA = '\\\\srv-ad\\COMERCIAL\\PROJETOS';

function normalizarBarras(texto) {
  let t = String(texto || '').replace(/\//g, '\\').trim();
  // Preserva o prefixo UNC (\\servidor) e colapsa repetições só no restante.
  const unc = t.startsWith('\\\\');
  if (unc) t = t.slice(2);
  t = t.replace(/\\{2,}/g, '\\');
  return (unc ? '\\\\' : '') + t;
}

// Devolve o que sobra do caminho registrado depois da pasta base.
// Caminhos fora da base são mantidos inteiros (o input aceita caminho completo).
function subcaminhoPasta(caminho) {
  const normalizado = normalizarBarras(caminho).replace(/\\+$/, '');
  if (!normalizado) return '';
  const base = PASTA_BASE_OBRA;
  const alvo = normalizado.toLowerCase();
  const prefixo = base.toLowerCase();
  if (alvo === prefixo) return '';
  if (alvo.startsWith(prefixo + '\\')) return normalizado.slice(base.length + 1);
  return normalizado;
}

// Monta o caminho completo a partir do subcaminho digitado.
// Aceita também um caminho completo (UNC ou letra de unidade) digitado direto.
// Se o resultado é exatamente a pasta base, não registra nada ('').
function montarCaminhoPasta(sub) {
  const bruto = String(sub || '').trim();
  if (!bruto) return '';
  const completo = normalizarBarras(bruto).replace(/\\+$/, '');
  if (!completo) return '';
  // Caminho completo digitado direto (UNC ou letra de unidade)
  if (/^\\\\/.test(completo) || /^[a-zA-Z]:/.test(completo)) {
    return completo === PASTA_BASE_OBRA ? '' : completo;
  }
  const parte = completo.replace(/^\\+/, '');
  if (!parte) return '';
  return PASTA_BASE_OBRA + '\\' + parte;
}

// \\srv-ad\COMERCIAL\X -> pastaobra://srv-ad/COMERCIAL/X (protocolo local, ver apoio/abrir-pasta/LEIA-ME.md)
function caminhoParaUrlProtocolo(caminho) {
  const normalizado = normalizarBarras(caminho).replace(/^[\\]+/, '');
  if (!normalizado) return '';
  return 'pastaobra://' + normalizado.replace(/\\/g, '/');
}

function copiarViaTextarea(texto) {
  const area = document.createElement('textarea');
  area.value = texto;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  document.body.removeChild(area);
  return ok;
}

function copiarTextoPlano(texto) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(texto).catch(() => copiarViaTextarea(texto));
  }
  return Promise.resolve(copiarViaTextarea(texto));
}

async function abrirPastaObra(obra) {
  const caminho = normalizarBarras(obra && obra.caminho);
  if (!caminho) {
    mostrarToastObra('Esta obra não tem pasta registrada. Edite a obra e informe a pasta no servidor.', 'erro');
    return;
  }
  if (/^https?:\/\//i.test(caminho)) {
    window.open(caminho, '_blank', 'noopener');
    return;
  }
  // Navegadores não abrem caminhos UNC (\\servidor\...) por segurança.
  // Copia o caminho e dispara o protocolo local pastaobra:// (se instalado na máquina).
  try { await copiarTextoPlano(caminho); } catch (e) { /* segue com o protocolo */ }
  window.location.href = caminhoParaUrlProtocolo(caminho);
  mostrarToastObra('Abrindo pasta... Se não abrir, o caminho está copiado — cole no Explorer (Win+E): ' + caminho, 'sucesso');
}

function atualizarPreviewCaminho() {
  const input = document.getElementById('obra-caminho-sub');
  const preview = document.getElementById('obra-caminho-preview');
  if (!preview) return;
  const sub = input ? input.value.trim() : '';
  if (!sub) {
    preview.textContent = 'Pasta completa: —';
    return;
  }
  const completo = montarCaminhoPasta(sub);
  const erro = document.getElementById('erro-obra-caminho');
  if (completo) {
    preview.textContent = 'Pasta completa: ' + completo;
    if (erro) erro.textContent = '';
  } else {
    preview.textContent = 'Pasta completa: —';
  }
}

function mostrarToastObra(message, type) {
  const toast = document.getElementById('toast-obras');
  if (!toast) return;
  toast.textContent = message;
  toast.className = 'toast-obras ' + (type || 'sucesso');
  toast.hidden = false;
  window.setTimeout(() => { toast.hidden = true; }, 4000);
}

function abrirModal(obra) {
  const modal = document.getElementById('modal-obra');
  if (!modal) return;

  const titulo = document.getElementById('modal-titulo');
  editandoObra = !!obra;
  responsavelSelecionado = null;
  document.getElementById('form-obra').reset();
  document.querySelectorAll('.erro-campo').forEach(element => { element.textContent = ''; });
  document.querySelectorAll('[aria-invalid]').forEach(element => element.removeAttribute('aria-invalid'));
  document.getElementById('responsavel-selecionado').hidden = true;
  document.getElementById('resultado-matricula').hidden = true;
  const hiddenResponsavel = document.getElementById('obra-responsavel-dineng-id');
  if (hiddenResponsavel) hiddenResponsavel.value = '';
  const responsibleInput = document.getElementById('obra-responsavel-dineng');
  if (responsibleInput) responsibleInput.readOnly = false;
  if (timerBuscaResponsavel) window.clearTimeout(timerBuscaResponsavel);
  sequenciaBuscaResponsavel += 1;
  alternarOpcoesResponsavel(false);
  const searchStatus = document.getElementById('responsavel-busca-status');
  if (searchStatus) searchStatus.textContent = '';
  if (responsibleInput) responsibleInput.removeAttribute('aria-activedescendant');
  const optionList = document.getElementById('responsavel-opcoes');
  if (optionList) optionList.replaceChildren();
  opcoesBuscaResponsavel = [];
  trocarModoResponsavel('lista', false);
  salvandoObra = false;
  document.getElementById('btn-salvar-obra').disabled = false;
  document.getElementById('btn-salvar-obra').textContent = 'Salvar obra';

  if (obra) {
    titulo.textContent = 'Editar Obra';
    const ui = (id) => document.getElementById(id);
    if (ui('obra-id')) ui('obra-id').value = obra.id;
    if (ui('obra-interessado')) ui('obra-interessado').value = obra.interessado;
    if (ui('obra-tipo')) ui('obra-tipo').value = obra.tipo;
    if (ui('obra-responsavel')) ui('obra-responsavel').value = obra.responsavel || '';
    const observationLabel = document.querySelector('label[for="obra-observacao-geral"]');
    if (observationLabel) observationLabel.textContent = 'Nova observação geral (Obs_Geral)';
    if (ui('obra-observacao-geral')) ui('obra-observacao-geral').placeholder = 'Adicione uma nova observação para consulta futura...';
    if (obra.responsavel_dineng && /^[a-f0-9]{8}$/i.test(String(obra.responsavel_dineng))) {
      selecionarResponsavel({ id: obra.responsavel_dineng, nome: 'Carregando responsável DINENG...' }, false);
      window.api.usuarios.listar().then(users => {
        if (!editandoObra || String(document.getElementById('obra-id').value) !== String(obra.id)) return;
        const responsible = users.find(user => String(user.id || user.id_usuario) === String(obra.responsavel_dineng));
        if (responsible) selecionarResponsavel(responsible, false);
        else limparResponsavel();
      }).catch(error => console.error('Não foi possível carregar os dados do responsável:', error));
    } else if (ui('obra-responsavel-dineng-id')) {
      ui('obra-responsavel-dineng-id').value = '';
    }
    if (ui('obra-telefone')) ui('obra-telefone').value = obra.telefone;
    if (ui('obra-endereco')) ui('obra-endereco').value = obra.endereco;
    if (ui('obra-data-solicitacao')) ui('obra-data-solicitacao').value = dataParaInput(obra.data_solicitacao);
    if (ui('obra-status')) ui('obra-status').value = obra.status;
    if (ui('obra-cadastro')) ui('obra-cadastro').value = formatarDataBR(obra.cadastro);
    if (ui('obra-caminho-sub')) ui('obra-caminho-sub').value = subcaminhoPasta(obra.caminho);
    atualizarPreviewCaminho();
  } else {
    titulo.textContent = 'Nova Obra';
    const ui = (id) => document.getElementById(id);
    if (ui('obra-id')) ui('obra-id').value = '';
    if (ui('obra-cadastro')) ui('obra-cadastro').value = hojeFormatado();
    if (ui('obra-caminho-sub')) ui('obra-caminho-sub').value = '';
    atualizarPreviewCaminho();
    const observationLabel = document.querySelector('label[for="obra-observacao-geral"]');
    if (observationLabel) observationLabel.textContent = 'Observações gerais (Obs_Geral)';
    if (ui('obra-observacao-geral')) ui('obra-observacao-geral').placeholder = 'Registre informações para consulta futura...';
  }

  document.getElementById('wizard-progresso').hidden = editandoObra;
  document.querySelectorAll('[data-wizard-step]').forEach(section => {
    section.hidden = editandoObra ? Number(section.dataset.wizardStep) === 3 : Number(section.dataset.wizardStep) !== 1;
    section.classList.toggle('ativo', !editandoObra && Number(section.dataset.wizardStep) === 1);
  });
  if (editandoObra) {
    document.querySelector('[data-wizard-step="1"]').hidden = false;
    document.querySelector('[data-wizard-step="2"]').hidden = false;
  }
  const buttonCancel = document.getElementById('btn-cancelar');
  if (buttonCancel) buttonCancel.textContent = 'Cancelar';
  mostrarEtapaWizard(1);
  if (!obra) restaurarRascunhoObra();
  modal.classList.add('aberto');
  const firstFocus = document.getElementById(editandoObra ? 'obra-interessado' : 'obra-interessado');
  if (firstFocus) firstFocus.focus();
}

function fecharModal(force) {
  const modal = document.getElementById('modal-obra');
  if (!force && !editandoObra && localStorage.getItem(RASCUNHO_OBRA_KEY)) {
    if (!confirm('Há alterações não salvas. Deseja descartar o rascunho?')) return;
    localStorage.removeItem(RASCUNHO_OBRA_KEY);
  }
  if (timerBuscaResponsavel) window.clearTimeout(timerBuscaResponsavel);
  sequenciaBuscaResponsavel += 1;
  alternarOpcoesResponsavel(false);
  if (modal) modal.classList.remove('aberto');
}

// ===== Eventos =====
document.addEventListener('DOMContentLoaded', () => {
  const formObra = document.getElementById('form-obra');
  const wizardNext = document.getElementById('btn-continuar');
  const wizardPrevious = document.getElementById('btn-etapa-anterior');
  const comboResponsavel = document.getElementById('obra-responsavel-dineng');
  const comboOptions = document.getElementById('responsavel-opcoes');

  if (wizardNext) wizardNext.addEventListener('click', () => {
    if (!validarEtapaObra(etapaWizardObra)) {
      focarPrimeiroInvalido(etapaWizardObra);
      atualizarControlesWizard();
      return;
    }
    if (etapaWizardObra < 3) {
      mostrarEtapaWizard(etapaWizardObra + 1);
      salvarRascunhoObra();
    }
  });
  if (wizardPrevious) wizardPrevious.addEventListener('click', () => {
    mostrarEtapaWizard(Math.max(1, etapaWizardObra - 1));
    salvarRascunhoObra();
  });

  ['obra-interessado', 'obra-tipo', 'obra-responsavel', 'obra-data-solicitacao'].forEach(id => {
    const input = document.getElementById(id);
    if (!input) return;
    ['input', 'change', 'blur'].forEach(eventName => input.addEventListener(eventName, () => {
      validarCampoObra(id);
      salvarRascunhoObra();
      atualizarControlesWizard();
      if (etapaWizardObra === 3) renderizarResumoObra();
    }));
  });
  ['obra-telefone', 'obra-endereco', 'obra-observacao-geral', 'obra-status'].forEach(id => {
    const input = document.getElementById(id);
    if (input) input.addEventListener('input', () => {
      salvarRascunhoObra();
      if (etapaWizardObra === 3) renderizarResumoObra();
    });
    if (input) input.addEventListener('change', () => {
      salvarRascunhoObra();
      if (etapaWizardObra === 3) renderizarResumoObra();
    });
  });
  const inputCaminhoSub = document.getElementById('obra-caminho-sub');
  if (inputCaminhoSub) inputCaminhoSub.addEventListener('input', atualizarPreviewCaminho);
  document.querySelectorAll('[data-responsavel-mode]').forEach(button => {
    button.addEventListener('click', () => trocarModoResponsavel(button.dataset.responsavelMode));
  });
  const clearResponsible = document.getElementById('limpar-responsavel');
  if (clearResponsible) clearResponsible.addEventListener('click', limparResponsavel);

  if (comboResponsavel) {
    comboResponsavel.addEventListener('input', () => {
      if (responsavelSelecionado) limparResponsavel();
      const query = comboResponsavel.value.trim();
      mostrarErroCampo('obra-responsavel-dineng', '');
      if (timerBuscaResponsavel) window.clearTimeout(timerBuscaResponsavel);
      if (query.length < 1) {
        alternarOpcoesResponsavel(false);
        const status = document.getElementById('responsavel-busca-status');
        if (status) status.textContent = 'Digite o nome, a matrícula ou o e-mail.';
        atualizarControlesWizard();
        return;
      }
      timerBuscaResponsavel = window.setTimeout(() => buscarResponsaveis(query), 180);
      atualizarControlesWizard();
    });
    comboResponsavel.addEventListener('keydown', event => {
      const options = comboOptions ? Array.from(comboOptions.querySelectorAll('[role="option"]')) : [];
      const activeIndex = options.findIndex(option => option.getAttribute('aria-selected') === 'true');
      if (event.key === 'ArrowDown' && options.length) {
        event.preventDefault();
        const next = options[Math.min(activeIndex + 1, options.length - 1)];
        options.forEach(option => option.setAttribute('aria-selected', option === next ? 'true' : 'false'));
        comboResponsavel.setAttribute('aria-activedescendant', next.id);
      } else if (event.key === 'ArrowUp' && options.length) {
        event.preventDefault();
        const previous = options[Math.max(activeIndex - 1, 0)];
        options.forEach(option => option.setAttribute('aria-selected', option === previous ? 'true' : 'false'));
        comboResponsavel.setAttribute('aria-activedescendant', previous.id);
      } else if (event.key === 'Enter' && options.length) {
        event.preventDefault();
        event.stopPropagation();
        const active = options.find(option => option.getAttribute('aria-selected') === 'true') || options[0];
        const user = opcoesBuscaResponsavel.find(item => String(item.id) === active.dataset.userId);
        if (user) selecionarResponsavel(user);
      } else if (event.key === 'Escape') {
        event.stopPropagation();
        alternarOpcoesResponsavel(false);
      }
    });
    comboResponsavel.addEventListener('blur', () => {
      if (!editandoObra && etapaWizardObra === 2 && !responsavelSelecionado) {
        mostrarErroCampo('obra-responsavel-dineng', 'Selecione um responsável DINENG ativo.');
      }
    });
  }
  if (comboOptions) comboOptions.addEventListener('mousedown', event => event.preventDefault());
  const searchRegistration = document.getElementById('buscar-matricula');
  if (searchRegistration) searchRegistration.addEventListener('click', buscarMatriculaResponsavel);
  const registrationInput = document.getElementById('responsavel-matricula');
  if (registrationInput) {
    registrationInput.addEventListener('input', () => {
      const error = document.getElementById('erro-responsavel-matricula');
      if (error) error.textContent = '';
      registrationInput.setAttribute('aria-invalid', 'false');
      salvarRascunhoObra();
    });
    registrationInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        buscarMatriculaResponsavel();
      }
    });
  }

  if (formObra) {
    formObra.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        fecharModal();
      } else if (event.key === 'Enter' && !event.target.matches('textarea') && !editandoObra && etapaWizardObra < 3) {
        event.preventDefault();
        if (wizardNext && !wizardNext.disabled) wizardNext.click();
        else {
          validarEtapaObra(etapaWizardObra);
          focarPrimeiroInvalido(etapaWizardObra);
        }
      }
    });
  }

  // Status e obras são independentes; carregar em paralelo evita somar a latência das duas chamadas.
  const obrasStatus = document.getElementById('obras-status');
  if (obrasStatus) {
    obrasStatus.textContent = 'Carregando dados...';
    obrasStatus.className = 'dashboard-status carregando';
  }

  Promise.all([carregarStatus(), carregarObras()]).then(function () {
    renderizarTabela();
    atualizarKpis();
    if (obrasStatus) {
      obrasStatus.textContent = 'Atualizado';
      obrasStatus.className = 'dashboard-status atualizado';
      setTimeout(() => {
        if (obrasStatus.classList.contains('atualizado')) {
          obrasStatus.textContent = '';
          obrasStatus.className = 'dashboard-status';
        }
      }, 2000);
    }
  }).catch(function (e) {
    console.error('Erro ao carregar dados das obras:', e);
    if (obrasStatus) {
      obrasStatus.textContent = 'Não foi possível carregar os dados.';
      obrasStatus.className = 'dashboard-status erro';
    }
  });

  // Botão "Nova Obra"
  const btnNova = document.getElementById('btn-nova-obra');
  if (btnNova) btnNova.addEventListener('click', () => abrirModal(null));

  // Fechar modal de obra (X, Cancelar e clique fora)
  const btnFechar = document.getElementById('btn-fechar-modal');
  if (btnFechar) btnFechar.addEventListener('click', fecharModal);

  const btnCancelar = document.getElementById('btn-cancelar');
  if (btnCancelar) btnCancelar.addEventListener('click', fecharModal);

  const modalFundo = document.getElementById('modal-obra');
  if (modalFundo) {
    modalFundo.addEventListener('click', (e) => {
      if (e.target.id === 'modal-obra') fecharModal();
    });
  }

  const btnFecharDetalhes = document.getElementById('btn-fechar-detalhes-obra');
  const btnFecharDetalhesAcao = document.getElementById('btn-fechar-detalhes-acao');
  const modalDetalhes = document.getElementById('modal-detalhes-obra');
  if (btnFecharDetalhes) btnFecharDetalhes.addEventListener('click', fecharModalDetalhes);
  if (btnFecharDetalhesAcao) btnFecharDetalhesAcao.addEventListener('click', fecharModalDetalhes);
  if (modalDetalhes) {
    modalDetalhes.addEventListener('click', event => {
      if (event.target.id === 'modal-detalhes-obra') fecharModalDetalhes();
    });
  }
  const btnAvancarDetalhes = document.getElementById('btn-avancar-detalhes');
  if (btnAvancarDetalhes) {
    btnAvancarDetalhes.addEventListener('click', () => {
      if (!obraDetalhesAberta) return;
      abrirModalStatus(obraDetalhesAberta);
    });
  }
  const btnNovaObservacao = document.getElementById('btn-nova-observacao-detalhes');
  const formNovaObservacao = document.getElementById('form-nova-observacao-detalhes');
  const campoNovaObservacao = document.getElementById('texto-nova-observacao');
  const btnCancelarObservacao = document.getElementById('btn-cancelar-nova-observacao');
  const btnSalvarObservacao = document.getElementById('btn-salvar-nova-observacao');
  const erroNovaObservacao = document.getElementById('erro-nova-observacao');
  if (btnNovaObservacao && formNovaObservacao) {
    btnNovaObservacao.addEventListener('click', () => {
      formNovaObservacao.hidden = !formNovaObservacao.hidden;
      if (!formNovaObservacao.hidden && campoNovaObservacao) campoNovaObservacao.focus();
    });
  }
  if (btnCancelarObservacao && formNovaObservacao) {
    btnCancelarObservacao.addEventListener('click', () => {
      formNovaObservacao.reset();
      formNovaObservacao.hidden = true;
      if (erroNovaObservacao) erroNovaObservacao.textContent = '';
      if (campoNovaObservacao) campoNovaObservacao.setAttribute('aria-invalid', 'false');
    });
  }
  if (formNovaObservacao) {
    formNovaObservacao.addEventListener('submit', async event => {
      event.preventDefault();
      const obraId = obraDetalhesAberta;
      const texto = campoNovaObservacao ? campoNovaObservacao.value.trim() : '';
      if (!obraId || !texto) {
        if (erroNovaObservacao) erroNovaObservacao.textContent = 'Digite uma observação antes de salvar.';
        if (campoNovaObservacao) {
          campoNovaObservacao.setAttribute('aria-invalid', 'true');
          campoNovaObservacao.focus();
        }
        return;
      }

      if (btnSalvarObservacao) {
        btnSalvarObservacao.disabled = true;
        btnSalvarObservacao.textContent = 'Salvando...';
      }
      if (erroNovaObservacao) erroNovaObservacao.textContent = '';
      if (campoNovaObservacao) campoNovaObservacao.setAttribute('aria-invalid', 'false');
      try {
        await window.api.observacoes.criarObra(obraId, { observacao: texto });
        if (obraDetalhesAberta !== obraId) return;
        formNovaObservacao.reset();
        formNovaObservacao.hidden = true;
        mostrarToastObra('Observação adicionada com sucesso.', 'sucesso');
        try {
          await carregarObservacoesDetalhes(obraId);
        } catch (error) {
          console.error('Observação salva, mas não foi possível atualizar a lista:', error);
          const listaObservacoes = document.getElementById('detalhes-obra-observacoes');
          if (listaObservacoes) listaObservacoes.textContent = 'Observação salva, mas não foi possível atualizar a lista: ' + error.message;
        }
      } catch (error) {
        console.error('Não foi possível salvar a nova observação:', error);
        if (obraDetalhesAberta === obraId && erroNovaObservacao) {
          erroNovaObservacao.textContent = 'Não foi possível salvar a observação: ' + error.message;
        }
      } finally {
        if (btnSalvarObservacao) {
          btnSalvarObservacao.disabled = false;
          btnSalvarObservacao.textContent = 'Salvar observação';
        }
      }
    });
  }

  // Fechar modal de status (X, Cancelar e clique fora)
  const btnFecharStatus = document.getElementById('btn-fechar-modal-status');
  if (btnFecharStatus) btnFecharStatus.addEventListener('click', fecharModalStatus);

  const btnCancelarStatus = document.getElementById('btn-cancelar-status');
  if (btnCancelarStatus) btnCancelarStatus.addEventListener('click', fecharModalStatus);

  const modalStatusFundo = document.getElementById('modal-status');
  if (modalStatusFundo) {
    modalStatusFundo.addEventListener('click', (e) => {
      if (e.target.id === 'modal-status') fecharModalStatus();
    });
  }

  // Clique em uma das opções de próximo status
  const opcoesContainer = document.getElementById('status-opcoes');
  if (opcoesContainer) {
    opcoesContainer.addEventListener('click', (e) => {
      const botao = e.target.closest('.btn-status-opcao');
      if (!botao || obraPendenteStatus === null) return;
      const destino = STATUS_ATIVOS.find(status => status.nome === decodeURIComponent(botao.dataset.status || ''));
      if (!destino) {
        alert('O status selecionado não está mais disponível na aba status_geral. Atualize a página.');
        return;
      }
      if (statusExigeDataEnvio(destino.nome)) {
        mostrarFormularioDadosStatus(destino);
        return;
      }
      aplicaStatus(obraPendenteStatus, destino.nome);
    });
  }
  const btnVoltarStatusOpcoes = document.getElementById('btn-voltar-status-opcoes');
  if (btnVoltarStatusOpcoes) {
    btnVoltarStatusOpcoes.addEventListener('click', () => {
      statusDestinoPendente = null;
      const opcoes = document.getElementById('status-opcoes');
      const form = document.getElementById('form-dados-status');
      const error = document.getElementById('status-dados-erro');
      if (opcoes) opcoes.hidden = false;
      if (form) form.hidden = true;
      if (error) error.textContent = '';
    });
  }
  const formDadosStatus = document.getElementById('form-dados-status');
  const inputDataEnvio = document.getElementById('status-data-envio');
  const erroDadosStatus = document.getElementById('status-dados-erro');
  if (formDadosStatus) {
    formDadosStatus.addEventListener('submit', event => {
      event.preventDefault();
      if (!obraPendenteStatus || !statusDestinoPendente) return;
      const dataEnvio = inputDataEnvio ? inputDataEnvio.value : '';
      if (statusExigeDataEnvio(statusDestinoPendente.nome) && !dataEnvio) {
        if (erroDadosStatus) erroDadosStatus.textContent = 'Informe a data de envio da proposta.';
        if (inputDataEnvio) {
          inputDataEnvio.setAttribute('aria-invalid', 'true');
          inputDataEnvio.focus();
        }
        return;
      }
      const id = obraPendenteStatus;
      const destino = statusDestinoPendente.nome;
      const dados = statusExigeDataEnvio(destino) ? { data_envio: dataEnvio } : {};
      aplicaStatus(id, destino, dados);
    });
  }

  // Fechar modal de histórico (X, Fechar e clique fora)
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

  // Fechar modal de confirmação de exclusão (X, Cancelar, Confirmar, clique fora e Escape)
  const btnFecharConfirmarExclusao = document.getElementById('btn-fechar-confirmar-exclusao');
  if (btnFecharConfirmarExclusao) btnFecharConfirmarExclusao.addEventListener('click', fecharModalConfirmarExclusao);

  const btnCancelarExclusao = document.getElementById('btn-cancelar-exclusao');
  if (btnCancelarExclusao) btnCancelarExclusao.addEventListener('click', fecharModalConfirmarExclusao);

  const btnConfirmarExclusao = document.getElementById('btn-confirmar-exclusao');
  if (btnConfirmarExclusao) btnConfirmarExclusao.addEventListener('click', confirmarExclusao);

  const modalConfirmarExclusaoFundo = document.getElementById('modal-confirmar-exclusao');
  if (modalConfirmarExclusaoFundo) {
    modalConfirmarExclusaoFundo.addEventListener('click', (e) => {
      if (e.target.id === 'modal-confirmar-exclusao') fecharModalConfirmarExclusao();
    });
  }

  // Escape para fechar modal de confirmação de exclusão
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modal = document.getElementById('modal-confirmar-exclusao');
      if (modal && modal.classList.contains('aberto')) {
        fecharModalConfirmarExclusao();
      }
    }
  });

  // Filtros: busca e seleção múltipla de status
  const busca = document.getElementById('busca-obra');
  const filtro = document.getElementById('filtro-status');
  if (busca) busca.addEventListener('input', renderizarTabela);
  if (filtro) {
    filtro.addEventListener('change', function (event) {
      if (!event.target.matches('input[type="checkbox"]')) return;
      atualizarResumoFiltroStatus();
      atualizarEstadoIndicadores();
      renderizarTabela();
    });
  }

  const restaurarFiltro = document.getElementById('filtro-status-restaurar');
  if (restaurarFiltro) restaurarFiltro.addEventListener('click', restaurarFiltroStatusPadrao);

  const limparFiltro = document.getElementById('filtro-status-limpar');
  if (limparFiltro) limparFiltro.addEventListener('click', limparFiltroStatus);

  document.querySelectorAll('.filtro-kpi').forEach(function (indicador) {
    indicador.addEventListener('click', function () {
      const filtroStatus = indicador.dataset.statusFilter;
      const todosStatus = Array.from(document.querySelectorAll('#filtro-status-opcoes input[type="checkbox"]'))
        .map(function (opcao) { return normalizarStatus(opcao.value); });
      const statusAlvo = filtroStatus === '__TODOS__'
        ? todosStatus
        : [normalizarStatus(filtroStatus)];
      const selecionados = new Set(statusSelecionados());
      const jaAtivo = selecionados.size === statusAlvo.length &&
        statusAlvo.every(function (status) { return selecionados.has(status); });

      if (jaAtivo) {
        restaurarFiltroStatusPadrao();
      } else {
        definirStatusSelecionados(filtroStatus === '__TODOS__'
          ? Array.from(document.querySelectorAll('#filtro-status-opcoes input[type="checkbox"]'))
            .map(function (opcao) { return opcao.value; })
          : [filtroStatus]);
      }
    });
  });

  // Cabeçalhos ordenáveis da tabela
  document.querySelectorAll('#tabela-obras thead th.ordenavel').forEach(function (th) {
    th.addEventListener('click', function () {
      const coluna = th.dataset.coluna;
      if (coluna) alternarOrdenacao(coluna);
    });
    th.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const coluna = th.dataset.coluna;
        if (coluna) alternarOrdenacao(coluna);
      }
    });
  });

  // Inicializar indicadores de ordenação
  atualizarIndicadoresOrdenacao();

  // Botões da tabela: detalhes, histórico, Planner, editar e excluir
  const corpo = document.getElementById('corpo-tabela-obras');
  if (corpo) {
    corpo.addEventListener('click', async (e) => {
      const botao = e.target.closest('button');
      if (!botao) return;
      const { plannerAtividade: idPlanner, detalhes: idDetalhes, historico: idHistorico, editar: idEditar, excluir: idExcluir, abrirPasta: idAbrirPasta } = botao.dataset;

      if (idAbrirPasta) {
        const obras = await carregarObras();
        const obra = obras.find(function (o) { return String(o.id) === String(idAbrirPasta); });
        if (obra) await abrirPastaObra(obra);
        return;
      }

      if (idPlanner) {
        window.location.href = 'planner.html?obra=' + encodeURIComponent(idPlanner) + '&novaAtividade=1';
        return;
      }

      if (idDetalhes) {
        await abrirModalDetalhes(idDetalhes);
        return;
      }

      if (idHistorico) {
        abrirModalHistorico(idHistorico);
        return;
      }

      if (idEditar) {
        const obras = await carregarObras();
        const obra = obras.find(function (o) { return String(o.id) === String(idEditar); });
        if (obra) abrirModal(obra);
      }

      if (idExcluir) {
        const btn = e.target.closest('.btn-acao.excluir');
        if (btn) btn.classList.add('animando');
        setTimeout(() => { if (btn) btn.classList.remove('animando'); }, 350);

        const obras = await carregarObras();
        const obra = obras.find(function (o) { return String(o.id) === String(idExcluir); });
        if (!obra) return;

        // Verifica quantas atividades (tarefas) estão vinculadas a esta obra
        let qtdAtividades = 0;
        try {
          const tarefas = await window.api.tarefas.listar();
          qtdAtividades = tarefas.filter(t => String(t.id_projeto) === String(obra.id)).length;
        } catch (e) {
          console.warn('Não foi possível verificar atividades vinculadas:', e);
        }

        abrirModalConfirmarExclusao(obra, qtdAtividades);
      }
    });
  }

  // Salvar (criar ou editar) — via API salvarObra
  const form = document.getElementById('form-obra');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const id = (document.getElementById('obra-id') || {}).value || '';

      // Pasta da obra: validação leve do subcaminho antes de montar o caminho final
      const erroCaminho = document.getElementById('erro-obra-caminho');
      if (erroCaminho) erroCaminho.textContent = '';
      const subCaminho = valorCampo('obra-caminho-sub');
      const subValido = !subCaminho ||
        /^[a-zA-Z]:/.test(subCaminho) ||
        subCaminho.startsWith('\\\\') ||
        !/[<>:"|?*]/.test(subCaminho);
      if (!subValido) {
        if (erroCaminho) erroCaminho.textContent = 'O nome da pasta não pode conter os caracteres < > : " | ? *';
        if (erroCaminho) erroCaminho.setAttribute('role', 'status');
        mostrarEtapaWizard(1);
        const inputCaminho = document.getElementById('obra-caminho-sub');
        if (inputCaminho) inputCaminho.focus();
        return;
      }

      const dados = {
        interessado: (document.getElementById('obra-interessado') || {}).value ? document.getElementById('obra-interessado').value.trim() : '',
        tipo_proposta: (document.getElementById('obra-tipo') || {}).value ? document.getElementById('obra-tipo').value.trim() : '',
        responsavel: valorCampo('obra-responsavel'),
        observacao: valorCampo('obra-observacao-geral'),
        telefone: (document.getElementById('obra-telefone') || {}).value ? document.getElementById('obra-telefone').value.trim() : '',
        endereco: (document.getElementById('obra-endereco') || {}).value ? document.getElementById('obra-endereco').value.trim() : '',
        data_solicitacao: (document.getElementById('obra-data-solicitacao') || {}).value ? document.getElementById('obra-data-solicitacao').value.trim() : '',
        status: (document.getElementById('obra-status') || {}).value || 'CADASTRADA',
        caminho: montarCaminhoPasta(subCaminho)
      };

      if (!editandoObra) {
        if (!validarEtapaObra(1)) {
          mostrarEtapaWizard(1);
          focarPrimeiroInvalido(1);
          return;
        }
        if (!validarEtapaObra(2)) {
          mostrarEtapaWizard(2);
          focarPrimeiroInvalido(2);
          return;
        }
        dados.responsavelDinengId = responsavelSelecionado.id;
      } else {
        const selectedId = document.getElementById('obra-responsavel-dineng-id').value;
        if (responsavelSelecionado && selectedId) dados.responsavelDinengId = selectedId;
        dados.responsavel = valorCampo('obra-responsavel');
      }

      // Edição: preserva campos que o modal não edita
      if (id) {
        const obras = await carregarObras();
        const obra = obras.find(function (o) { return String(o.id) === String(id); });
        if (obra) {
          dados.cod = obra.cod;
          dados.cadastro = obra.cadastro;
          if (!dados.responsavelDinengId) dados.responsavel_dineng = obra.responsavel_dineng || '';
          dados.data_envio = obra.data_envio || '';
          dados.aparelho = obra.aparelho || '';
          dados.status_anterior = obra.status_anterior || '';
          dados.data_novo_status = obra.data_novo_status || '';
        }
      } else {
        dados.cadastro = (document.getElementById('obra-cadastro') || {}).value || hojeFormatado();
      }

      const saveButton = document.getElementById('btn-salvar-obra');
      const observacaoGeral = dados.observacao;
      if (id) delete dados.observacao;
      salvandoObra = true;
      if (saveButton) {
        saveButton.disabled = true;
        saveButton.textContent = 'Salvando...';
      }
      try {
        const r = await chamarApiObras('salvarObra', { id: id, ...dados });
        if (r.success) {
          if (id && observacaoGeral) {
            try {
              await window.api.observacoes.criarObra(id, { observacao: observacaoGeral });
            } catch (errorObservacao) {
              obrasCache = null;
              await carregarObras(true);
              renderizarTabela();
              atualizarKpis();
              fecharModal(true);
              mostrarToastObra('Obra atualizada, mas a observação não foi salva: ' + errorObservacao.message, 'erro');
              return;
            }
          }
          obrasCache = null;
          await carregarObras(true);
          renderizarTabela();
          atualizarKpis();
          if (!id) {
            localStorage.removeItem(RASCUNHO_OBRA_KEY);
            mostrarToastObra('Obra cadastrada com sucesso.', 'sucesso');
          } else {
            mostrarToastObra('Obra atualizada com sucesso.', 'sucesso');
          }
          fecharModal(true);
        } else {
          mostrarToastObra('Erro ao salvar: ' + (r.erro || 'tente novamente.'), 'erro');
        }
      } catch (err) {
        mostrarToastObra('Erro ao salvar a obra: ' + (err.message || 'tente novamente.'), 'erro');
      } finally {
        salvandoObra = false;
        if (saveButton) {
          saveButton.disabled = false;
          saveButton.textContent = 'Salvar obra';
        }
      }
    });
  }
});
