// dashboard.js — painel principal (KPIs + gráficos)

// ===== Dados em cache =====
let dadosObras = [];
let dadosTarefas = [];
let dadosCronograma = [];

async function carregarDados() {
  const alvo = document.getElementById('dashboard-status');
  if (!alvo) return;

  try {
    // Estado de carregando com spinner
    alvo.textContent = 'Carregando dados...';
    alvo.className = 'dashboard-status carregando';

    const [obras, tarefas] = await Promise.all([
      window.api.obras.listar(),
      window.api.tarefas.listar()
    ]);

    dadosObras = obras;
    dadosTarefas = tarefas;
    dadosCronograma = tarefas.map(item => ({
      id_obra: item.id_projeto,
      obra: obras.find(obra => String(obra.id) === String(item.id_projeto))?.interessado || '',
      progress: item.percentual_concluido
    }));

    // Estado "Atualizado" com check animado
    alvo.textContent = 'Atualizado';
    alvo.className = 'dashboard-status atualizado';

    // Limpa a mensagem após 2 segundos
    setTimeout(() => {
      if (alvo.classList.contains('atualizado')) {
        alvo.textContent = '';
        alvo.className = 'dashboard-status';
      }
    }, 2000);

  } catch (e) {
    console.error('Erro ao carregar dados do dashboard:', e);
    alvo.textContent = 'Não foi possível carregar os dados.';
    alvo.className = 'dashboard-status erro';
  }
}

// ===== Cálculo dos KPIs =====
function calcularKpis() {
  // Obras Ativas: todas exceto canceladas e com contrato encerrado
  const statusTerminal = ['CANCELADO', 'CONTRATO ENCERRADO'];
  const obrasAtivas = dadosObras.filter(function (o) {
    const s = String(o.status || '').trim().toUpperCase();
    return s && statusTerminal.indexOf(s) === -1;
  }).length;

  // Tarefas: separa pendentes e concluídas
  let tarefasPendentes = 0;
  let tarefasConcluidas = 0;
  dadosTarefas.forEach(function (t) {
    const s = String(t.status || '').trim().toUpperCase();
    if (s === 'CONCLUÍDO' || s === 'CONCLUIDO' || s === 'CONCLUIDA') tarefasConcluidas++;
    else tarefasPendentes++;
  });

  // Progresso Médio: média do % concluído das tarefas do cronograma
  const progressos = dadosCronograma
    .map(function (c) { return Number(c.progress); })
    .filter(function (n) { return !isNaN(n) && n >= 0; });
  const progressoMedio = progressos.length
    ? Math.round(progressos.reduce(function (a, b) { return a + b; }, 0) / progressos.length)
    : 0;

  return {
    obrasAtivas: obrasAtivas,
    tarefasPendentes: tarefasPendentes,
    tarefasConcluidas: tarefasConcluidas,
    progressoMedio: progressoMedio
  };
}

// Atualiza um KPI: tenta por ID (vários candidatos) e, se não achar,
// procura o bloco que contém o rótulo (ex.: "Obras Ativas") e atualiza o valor.
function definirKpi(idCandidatos, rotulo, valor) {
  let alvo = null;

  for (let i = 0; i < idCandidatos.length; i++) {
    const el = document.getElementById(idCandidatos[i]);
    if (el) { alvo = el; break; }
  }

  if (!alvo) {
    const label = String(rotulo || '').trim().toLowerCase();
    const blocos = document.querySelectorAll('.kpi, .kpi-card, .card-kpi, .card, [class*="kpi"], [class*="card"]');
    for (let i = 0; i < blocos.length; i++) {
      const bloco = blocos[i];
      if (label && (bloco.textContent || '').toLowerCase().indexOf(label) === -1) continue;
      // Prioriza o filho que exibe o número (classe de valor ou texto '--')
      const filho = bloco.querySelector('.valor, .numero, .kpi-valor, .kpi-numero, [data-kpi], b, strong, span');
      if (filho && filho !== bloco && filho.parentNode === bloco) { alvo = filho; break; }
      if (bloco.textContent.indexOf('--') !== -1) { alvo = bloco; break; }
      alvo = bloco;
      break;
    }
  }

  if (!alvo) return;

  // Não sobrescreve o rótulo num card que contenha texto descritivo
  if (alvo.textContent && String(alvo.textContent).trim() && String(alvo.textContent).indexOf(rotulo || '') !== -1) {
    const num = String(valor);
    const texto = String(alvo.textContent).replace(/--|\d+/g, num);
    alvo.textContent = texto;
  } else {
    alvo.textContent = valor;
  }
}

function atualizarKpis() {
  const k = calcularKpis();
  definirKpi(['kpi-obras-ativas', 'kpi-obras', 'kpi-ativas', 'obras-ativas'], 'Obras Ativas', k.obrasAtivas);
  definirKpi(['kpi-tarefas-pendentes', 'kpi-tarefas', 'tarefas-pendentes'], 'Tarefas Pendentes', k.tarefasPendentes);
  definirKpi(['kpi-tarefas-concluidas', 'kpi-concluidas', 'tarefas-concluidas'], 'Tarefas Concluídas', k.tarefasConcluidas);
  definirKpi(['kpi-progresso-medio', 'kpi-progresso', 'progresso-medio'], 'Progresso Médio', k.progressoMedio + '%');
}

// ===== Cores dos gráficos =====
const CORES_STATUS = {
  'CANCELADO':              '#dc2626',
  'CONTRATO EM ANDAMENTO':  '#2771f4',
  'PROPOSTA ENVIADA':       '#0ea5e9',
  'ANALISE ENERGISA':       '#f59e0b',
  'CONTRATO ENCERRADO':     '#16a34a',
  'AGUARDANDO PAGAMENTO':   '#8b5cf6',
  'ELABORAÇÃO DA PROPOSTA': '#14b8a6',
  'CADASTRADA':             '#64748b'
};

// Paleta para status de tarefas sem cor mapeada
const PALETA_EXTRA = ['#2771f4', '#14b8a6', '#f59e0b', '#8b5cf6', '#0ea5e9', '#f97316'];

const CORES_PRIORIDADE = {
  'ALTA':  '#dc2626',
  'MÉDIA': '#f59e0b',
  'MEDIA': '#f59e0b',
  'BAIXA': '#16a34a'
};

function corStatus(status, indice) {
  const s = String(status || '').toUpperCase();
  return CORES_STATUS[s] || PALETA_EXTRA[indice % PALETA_EXTRA.length];
}

// Conta ocorrências de um campo em uma lista, ordenando da maior para a menor
function contarPor(lista, extrair) {
  const contagem = {};
  lista.forEach(function (item) {
    const chave = String(extrair(item) || 'SEM INFORMAÇÃO').trim();
    contagem[chave] = (contagem[chave] || 0) + 1;
  });
  return Object.keys(contagem)
    .map(function (chave) { return { chave: chave, total: contagem[chave] }; })
    .sort(function (a, b) { return b.total - a.total; });
}

// ===== Gráfico: obras por status (barras horizontais) =====
function renderizarGraficoStatus() {
  const canvas = document.getElementById('grafico-principal')
    || document.getElementById('grafico-status')
    || document.getElementById('grafico-obras-status');
  if (!canvas || !canvas.getContext) return;

  const itens = contarPor(dadosObras, function (o) { return o.status; });
  if (!itens.length) return;

  window.Graficos.barrasHorizontais(
    canvas,
    itens.map(function (item, i) {
      return { rotulo: item.chave, valor: item.total, cor: corStatus(item.chave, i) };
    })
  );
}

// ===== Gráfico: tarefas por status (rosca) =====
function renderizarGraficoTarefas() {
  const canvas = document.getElementById('grafico-tarefas');
  if (!canvas || !canvas.getContext) return;

  const itens = contarPor(dadosTarefas, function (t) { return t.status; });
  if (!itens.length) return;

  window.Graficos.rosca(
    canvas,
    itens.map(function (item, i) {
      return { rotulo: item.chave, valor: item.total, cor: corStatus(item.chave, i + 2) };
    }),
    { rotuloCentro: 'tarefas' }
  );
}

// ===== Gráfico: tarefas por prioridade (rosca) =====
function renderizarGraficoPrioridades() {
  const canvas = document.getElementById('grafico-prioridades');
  if (!canvas || !canvas.getContext) return;

  const ordem = { 'ALTA': 0, 'MÉDIA': 1, 'MEDIA': 1, 'BAIXA': 2 };
  const itens = contarPor(dadosTarefas, function (t) { return t.prioridade; })
    .sort(function (a, b) {
      return (ordem[a.chave.toUpperCase()] === undefined ? 9 : ordem[a.chave.toUpperCase()]) -
             (ordem[b.chave.toUpperCase()] === undefined ? 9 : ordem[b.chave.toUpperCase()]);
    });
  if (!itens.length) return;

  window.Graficos.rosca(
    canvas,
    itens.map(function (item, i) {
      const chave = item.chave.toUpperCase();
      return {
        rotulo: item.chave.charAt(0).toUpperCase() + item.chave.slice(1).toLowerCase(),
        valor: item.total,
        cor: CORES_PRIORIDADE[chave] || PALETA_EXTRA[i % PALETA_EXTRA.length]
      };
    }),
    { rotuloCentro: 'tarefas' }
  );
}

// ===== Gráfico: progresso médio por obra (barras horizontais) =====
function renderizarGraficoProgresso() {
  const canvas = document.getElementById('grafico-progresso');
  if (!canvas || !canvas.getContext) return;

  // Agrupa o cronograma por obra e calcula o % médio concluído
  const soma = {};
  const contagem = {};
  dadosCronograma.forEach(function (c) {
    const percentual = Number(c.progress);
    if (isNaN(percentual) || percentual < 0) return;
    const chave = String(c.obra || c.id_obra || 'Sem obra').trim();
    soma[chave] = (soma[chave] || 0) + percentual;
    contagem[chave] = (contagem[chave] || 0) + 1;
  });

  const itens = Object.keys(soma)
    .map(function (chave) {
      return { chave: chave, media: Math.round(soma[chave] / contagem[chave]) };
    })
    .sort(function (a, b) { return b.media - a.media; })
    .slice(0, 8); // top 8 obras
  if (!itens.length) return;

  window.Graficos.barrasHorizontais(
    canvas,
    itens.map(function (item) {
      return {
        rotulo: item.chave,
        valor: item.media,
        cor: item.media >= 75 ? '#16a34a' : item.media >= 40 ? '#2771f4' : '#f59e0b'
      };
    }),
    { formatarValor: function (v) { return v + '%'; } }
  );
}

// Re-renderiza todos os gráficos
function renderizarGraficos() {
  renderizarGraficoStatus();
  renderizarGraficoTarefas();
  renderizarGraficoPrioridades();
  renderizarGraficoProgresso();
}

// ===== Inicialização =====
document.addEventListener('DOMContentLoaded', async () => {
  await carregarDados();
  atualizarKpis();
  renderizarGraficos();

  // Redesenha os gráficos quando o tema muda (cores acompanham o fundo)
  new MutationObserver(function () { renderizarGraficos(); })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // Redesenha ao redimensionar a janela (com pequeno atraso)
  let temporizadorRedimensionar = null;
  window.addEventListener('resize', function () {
    clearTimeout(temporizadorRedimensionar);
    temporizadorRedimensionar = setTimeout(renderizarGraficos, 200);
  });
});
