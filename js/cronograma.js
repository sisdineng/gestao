/* =========================================================
   Cronograma — visão estilo MS Project
   Tarefas à esquerda, linha do tempo ao lado direito.
   Visão: Dia / Mês / Ano + Semana atual (cards e modal independentes).
   Tarefas e datas vêm da aba Tarefas; predecessoras vêm da aba tarefa_pred.
   Percentual de conclusão continua usando os dados complementares da aba Cronograma.
========================================================= */

// ===== Adaptador: chama o backend (REST) via window.api =====
// (O timeout/retry das requisições é responsabilidade do api.js, com
// AbortController real — não há mais corrida com Promise.race aqui.)

async function chamarApiCronograma(action, dados) {
  dados = dados || {};
  if (typeof window.api === 'undefined') {
    return { success: false, erro: 'api.js não carregou' };
  }
  try {
    switch (action) {
      case 'getCronograma': {
        // Chamadas individuais em paralelo: cada lista vem do CacheService do
        // backend (5 min) e o paralelismo esconde o custo de execução. O lote
        // /cronograma/dados só ganha quando quente, mas em execução fria lê as
        // 5 abas numa execução só (>10s), estourava o timeout e ainda deixava
        // uma execução órfã rodando — deixando o Apps Script todo mais lento.
        const [listaTarefas, listaPredecessoras, obras, usuarios] = await Promise.all([
          window.api.tarefas.listar(),
          window.api.tarefaPred.listar(),
          window.api.obras.listar(),
          window.api.usuarios.listar()
        ]);
        const nomesPorId = new Map((listaTarefas || []).map(t => [
          String(t.id_tarefa),
          t.descricao || t.nome || ''
        ]));
        const obrasInfo = new Map((obras || []).map(o => [
          String(o.id),
          {
            nome: o.interessado || o.cod || ('Obra ' + o.id),
            cod: o.cod != null && o.cod !== '' ? String(o.cod) : ''
          }
        ]));
        const usuariosPorId = new Map((usuarios || []).map(u => [
          String(u.id_usuario),
          u.nome || ''
        ]));
        const predecessorasPorTarefa = new Map();
        (listaPredecessoras || []).forEach(function (vinculo) {
          const idTarefa = String(vinculo.id_tarefa || '');
          const idPredecessora = String(vinculo.id_predecessora || '');
          if (!idTarefa || !idPredecessora) return;
          const lista = predecessorasPorTarefa.get(idTarefa) || [];
          lista.push({
            id: idPredecessora,
            tipo: normalizarTipoVinculo(vinculo.tipo),
            latencia: Number(vinculo.latencia) || 0
          });
          predecessorasPorTarefa.set(idTarefa, lista);
        });
        const tarefas = (listaTarefas || []).map(function (t) {
          const predecessoras = predecessorasPorTarefa.get(String(t.id_tarefa)) || [];
          const idObra = t.id_projeto == null || t.id_projeto === ''
            ? 'sem-obra'
            : String(t.id_projeto);
          const status = String(t.status || '').trim().toUpperCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const concluida = status.startsWith('CONCLUID');
          const previstoInicioOriginal = normalizarDataISO(t.previsao_inicio);
          const previstoFimOriginal = normalizarDataISO(t.previsao_termino || t.data_vencimento);
          const executadoInicio = normalizarDataISO(t.data_inicio);
          const executadoFimRegistrado = normalizarDataISO(t.data_conclusao);
          const hoje = normalizarDataISO(new Date().toISOString());
          const executadoFim = executadoInicio
            ? (executadoFimRegistrado || (concluida
              ? executadoInicio
              : (hoje < executadoInicio ? executadoInicio : hoje)))
            : '';
          const previstoInicio = previstoInicioOriginal || previstoFimOriginal;
          const previstoFim = previstoFimOriginal || previstoInicioOriginal;
          const inicio = previstoInicio || executadoInicio || previstoFim || executadoFim;
          const fim = previstoFim || executadoFim || executadoInicio || inicio;
          return {
            id: String(t.id_tarefa),
            id_tarefa: String(t.id_tarefa),
            id_obra: idObra,
            obra: idObra === 'sem-obra'
              ? 'Sem obra vinculada'
              : ((obrasInfo.get(idObra) || {}).nome || ('Obra ' + idObra)),
            obraCod: idObra === 'sem-obra' ? '' : ((obrasInfo.get(idObra) || {}).cod || ''),
            name: t.descricao || t.nome || ('Tarefa ' + t.id_tarefa),
            start: inicio,
            end: fim,
            previstoInicio: previstoInicio,
            previstoFim: previstoFim,
            executadoInicio: executadoInicio,
            executadoFim: executadoFim,
            fimExecutadoRegistrado: Boolean(executadoFimRegistrado),
            executadoEmAndamento: Boolean(executadoInicio && !executadoFimRegistrado && !concluida),
            progress: Math.max(0, Math.min(100, Number(
              t.percentual_concluido != null
                ? t.percentual_concluido
                : (concluida ? 100 : 0)
            ) || 0)),
            responsavel: usuariosPorId.get(String(t.id_responsavel)) || t.id_responsavel || '',
            predecessoras: predecessoras.map(function (vinculo) {
              return {
                id: vinculo.id,
                name: nomesPorId.get(vinculo.id) || 'ID ' + vinculo.id,
                tipo: vinculo.tipo,
                latencia: vinculo.latencia
              };
            }),
            predecessoraIds: predecessoras.map(vinculo => vinculo.id).join(','),
            predecessora: predecessoras.map(vinculo =>
              (nomesPorId.get(vinculo.id) || 'ID ' + vinculo.id) + ' (' + vinculo.id + ')'
            ).join('; ')
          };
        }).filter(t => parseISO(t.start) && parseISO(t.end));
        return { success: true, tarefas: tarefas };
      }
      case 'atualizarPercento': {
        await window.api.tarefas.atualizar(String(dados.id_tarefa), {
          percentual_concluido: dados.percentual
        });
        return { success: true };
      }
      default:
        return { success: false, erro: 'Ação desconhecida: ' + action };
    }
  } catch (err) {
    return { success: false, erro: err.message || 'Erro de conexão com o servidor' };
  }
}

// ===== Estado =====
let dadosCronograma = [];
let filtroSemanaAtiva = false;   // filtro de semana dos cards
let filtroSemanaModal = false;   // filtro de semana do modal
let modoModal = 'Month';         // visão do modal (independente dos cards)
const ALTURA_LINHA_GANTT = 76;
const ALTURA_LINHA_PROJETO = 46;
let estadoEditorTarefa = null;

// Carrega tudo ao abrir a página (sem botão "atualizar dados")
document.addEventListener('DOMContentLoaded', carregarCronograma);

/** Carrega as tarefas da aba Tarefas via backend */
async function carregarCronograma() {
  const container = document.getElementById('lista-obras');
  if (container) container.setAttribute('aria-busy', 'true');
  try {
    const r = await chamarApiCronograma('getCronograma');
    if (r.success && Array.isArray(r.tarefas)) {
      dadosCronograma = r.tarefas;
    } else {
      throw new Error(r.erro || 'Não foi possível carregar o cronograma.');
    }
    popularFiltroObras();
    // Página de impressão abre com ?obra=<id>: filtra já no primeiro render
    aplicarFiltro(obraInicialDaURL());
    if (container) container.setAttribute('aria-busy', 'false');
  } catch (erro) {
    dadosCronograma = [];
    if (container) {
      container.innerHTML = '<p class="status-mensagem erro-api">' +
        escaparHTML(erro.message || String(erro)) + '</p>';
      container.setAttribute('aria-busy', 'false');
    }
    console.error('Erro ao carregar cronograma:', erro);
  }
}

/** Preenche o select de obras com o cod como número do projeto (ex.: "22. Teste") */
function popularFiltroObras() {
  const select = document.getElementById('filtro-obra');
  if (!select) return;

  const exibicao = {};
  dadosCronograma.forEach(function (t) {
    const chave = t.id_obra || '';
    if (!exibicao[chave]) {
      exibicao[chave] = t.obraCod ? t.obraCod + '. ' + (t.obra || ('Obra ' + chave)) : (t.obra || ('Obra ' + chave));
    }
  });

  let html = '<option value="">Todas as obras</option>';
  Object.keys(exibicao).forEach(function (idObra) {
    html += '<option value="' + escaparHTML(idObra) + '">' + escaparHTML(exibicao[idObra]) + '</option>';
  });
  select.innerHTML = html;
}

/** Obra pedida na URL (?obra=<id>) — usada pela página de impressão */
function obraInicialDaURL() {
  try {
    return new URLSearchParams(window.location.search).get('obra') || '';
  } catch (e) {
    return '';
  }
}

/** Aplica filtro por obra e por semana, depois renderiza */
function aplicarFiltro(idObra) {
  let tarefas = idObra
    ? dadosCronograma.filter(function (t) { return String(t.id_obra) === String(idObra); })
    : dadosCronograma;

  if (filtroSemanaAtiva) {
    tarefas = tarefas.filter(tarefaNaSemana);
  }

  atualizarTituloImpressao(idObra);
  renderizarObras(tarefas);
}

/** Título exibido apenas na versão impressa (PDF) do cronograma */
function atualizarTituloImpressao(idObra) {
  const titulo = document.getElementById('imprimir-titulo');
  if (!titulo) return;
  let nome = 'Todas as obras';
  if (idObra) {
    const select = document.getElementById('filtro-obra');
    const opcao = select && select.selectedOptions && select.selectedOptions[0];
    if (opcao) {
      nome = opcao.textContent;
    } else {
      // Página de impressão: deriva o nome da obra a partir dos dados
      const t = dadosCronograma.find(function (x) { return String(x.id_obra) === String(idObra); });
      nome = t
        ? (t.obraCod ? t.obraCod + '. ' + t.obra : (t.obra || 'Obra ' + idObra))
        : 'Obra ' + idObra;
    }
  }
  titulo.textContent = 'Cronograma — ' + nome + ' · Emitido em ' +
    formatarBR(normalizarDataISO(new Date().toISOString()));
}

/** Agrupa por obra e monta UM único quadro: projetos como grupos, tarefas como subtítulos */
function renderizarObras(tarefas) {
  const container = document.getElementById('lista-obras');
  container.innerHTML = '';

  if (!tarefas.length) {
    container.innerHTML = '<p class="status-mensagem">Nenhuma tarefa neste filtro.</p>';
    return;
  }

  const grupos = {};
  tarefas.forEach(function (t) {
    if (!grupos[t.id_obra]) grupos[t.id_obra] = [];
    grupos[t.id_obra].push(t);
  });

  const ordenados = Object.keys(grupos).map(function (idObra) {
    grupos[idObra].sort(function (a, b) { return (a.start || '').localeCompare(b.start || ''); });
    return { idObra: idObra, cod: grupos[idObra][0].obraCod || '', tarefas: grupos[idObra] };
  }).sort(function (a, b) {
    const na = parseFloat(a.cod);
    const nb = parseFloat(b.cod);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
    return (a.tarefas[0].obra || '').localeCompare(b.tarefas[0].obra || '');
  });

  container.appendChild(montarQuadroUnico(ordenados));
}

function linkEditarTarefaHTML(tarefa) {
  // Mesmo padrão de botão do Planner e das Obras: btn-acao + ícone SVG da biblioteca
  return '<button type="button" class="btn-acao" data-editar-tarefa="' +
    escaparHTML(tarefa.id_tarefa) + '" title="Editar" aria-label="Editar tarefa">' +
    (window.Icones ? window.Icones.svg('editar', 15) : '✏️') + '</button>';
}

function definirOpcoes(select, itens, valor, textoVazio, formatar) {
  select.replaceChildren();
  const opcaoVazia = document.createElement('option');
  opcaoVazia.value = '';
  opcaoVazia.textContent = textoVazio;
  select.appendChild(opcaoVazia);
  itens.forEach(function(item) {
    const opcao = document.createElement('option');
    opcao.value = String(item.value == null ? '' : item.value);
    opcao.textContent = formatar(item);
    select.appendChild(opcao);
  });
  if (valor && !Array.from(select.options).some(option => option.value === String(valor))) {
    const atual = document.createElement('option');
    atual.value = String(valor);
    atual.textContent = String(valor);
    select.appendChild(atual);
  }
  select.value = String(valor == null ? '' : valor);
}

function preencherSelectEditor(select, itens, valor, textoVazio, formatar) {
  definirOpcoes(select, itens, valor, textoVazio, formatar);
}

function adicionarLinhaPredecessoraEditor(vinculo) {
  const tbody = document.getElementById('editor-predecessoras');
  if (!tbody || !estadoEditorTarefa) return;
  const atual = vinculo || {};
  const linha = document.createElement('tr');
  const celulaTarefa = document.createElement('td');
  const selectTarefa = document.createElement('select');
  selectTarefa.className = 'editor-predecessora-id';
  selectTarefa.setAttribute('aria-label', 'Tarefa predecessora');
  definirOpcoes(selectTarefa, estadoEditorTarefa.tarefas
    .filter(task => String(task.id_tarefa) !== String(estadoEditorTarefa.tarefa.id_tarefa) &&
      String(task.id_projeto || '') === String(estadoEditorTarefa.tarefa.id_projeto || '')
    )
    .map(task => ({ value: task.id_tarefa, name: task.descricao || task.nome || 'Tarefa' })),
  atual.id_predecessora, 'Selecione uma tarefa', item => item.name + ' (' + item.value + ')');
  celulaTarefa.appendChild(selectTarefa);

  const celulaTipo = document.createElement('td');
  const selectTipo = document.createElement('select');
  selectTipo.className = 'editor-predecessora-tipo';
  selectTipo.setAttribute('aria-label', 'Tipo de vínculo');
  [
    ['inicio-inicio', 'Início-Início (II/SS)'],
    ['inicio-termino', 'Início-Término (IT/SF)'],
    ['termino-inicio', 'Término-Início (TI/FS)'],
    ['termino-termino', 'Término-Término (TT/FF)']
  ].forEach(function(tipo) {
    const option = document.createElement('option');
    option.value = tipo[0];
    option.textContent = tipo[1];
    selectTipo.appendChild(option);
  });
  selectTipo.value = normalizarTipoVinculo(atual.tipo);
  celulaTipo.appendChild(selectTipo);

  const celulaLatencia = document.createElement('td');
  const latencia = document.createElement('input');
  latencia.className = 'editor-latencia';
  latencia.type = 'number';
  latencia.step = '1';
  latencia.value = Number(atual.latencia) || 0;
  latencia.setAttribute('aria-label', 'Latência em dias');
  celulaLatencia.appendChild(latencia);

  const celulaAcao = document.createElement('td');
  const remover = document.createElement('button');
  remover.type = 'button';
  remover.className = 'editor-remover-predecessora';
  remover.textContent = 'Remover';
  remover.addEventListener('click', () => {
    linha.remove();
    atualizarContagemPredecessoras();
  });
  celulaAcao.appendChild(remover);
  linha.append(celulaTarefa, celulaTipo, celulaLatencia, celulaAcao);
  tbody.appendChild(linha);
  atualizarContagemPredecessoras();
}

/** Atualiza o contador de predecessoras exibido na aba */
function atualizarContagemPredecessoras() {
  const contagem = document.getElementById('aba-contagem-predecessoras');
  if (!contagem) return;
  const tbody = document.getElementById('editor-predecessoras');
  const n = tbody ? tbody.querySelectorAll('tr').length : 0;
  contagem.textContent = n ? '(' + n + ')' : '';
}

/** Mostra a aba indicada do editor de tarefa ('tarefa' ou 'predecessoras') */
function ativarAbaEditor(nomeAba) {
  document.querySelectorAll('#form-editor-tarefa .editor-abas .btn-modo[data-aba]').forEach(function (aba) {
    const ativa = aba.dataset.aba === nomeAba;
    aba.classList.toggle('ativo', ativa);
    aba.setAttribute('aria-selected', ativa ? 'true' : 'false');
  });
  document.querySelectorAll('#form-editor-tarefa .editor-painel').forEach(function (painel) {
    painel.hidden = painel.dataset.painel !== nomeAba;
  });
}

function fecharEditorTarefa() {
  const modal = document.getElementById('modal-editar-tarefa');
  if (!modal) return;
  modal.classList.remove('aberto');
  modal.setAttribute('aria-hidden', 'true');
  estadoEditorTarefa = null;
}

async function abrirEditorTarefa(idTarefa) {
  const modal = document.getElementById('modal-editar-tarefa');
  const form = document.getElementById('form-editor-tarefa');
  const mensagem = document.getElementById('editor-tarefa-mensagem');
  const botaoSalvar = document.getElementById('btn-salvar-editor-tarefa');
  const idElemento = document.getElementById('editor-tarefa-id');
  if (!modal || !form || !window.api) return;

  modal.classList.add('aberto');
  modal.setAttribute('aria-hidden', 'false');
  mensagem.hidden = true;
  mensagem.textContent = '';
  idElemento.textContent = 'Carregando dados da tarefa…';
  botaoSalvar.disabled = true;
  ativarAbaEditor('tarefa');
  try {
    const [tarefa, tarefas, obras, usuarios, predecessoras] = await Promise.all([
      window.api.tarefas.buscar(String(idTarefa)),
      window.api.tarefas.listar(),
      window.api.obras.listar(),
      window.api.usuarios.listar(),
      window.api.tarefaPred.listar()
    ]);
    estadoEditorTarefa = { tarefa, tarefas, obras, usuarios };
    idElemento.textContent = 'ID ' + tarefa.id_tarefa;

    const campo = name => form.elements.namedItem(name);
    preencherSelectEditor(
      campo('id_responsavel'),
      usuarios.map(usuario => ({ value: usuario.id_usuario, name: usuario.nome || usuario.id_usuario })),
      tarefa.id_responsavel,
      'Sem responsável',
      item => item.name
    );
    ['data_vencimento', 'previsao_inicio', 'previsao_termino', 'data_inicio', 'data_conclusao']
      .forEach(name => { campo(name).value = normalizarDataISO(tarefa[name]); });
    campo('esforco_estimado_dias').value = tarefa.esforco_estimado_dias || '';
    campo('previsao_automatica').checked =
      tarefa.previsao_automatica === true || String(tarefa.previsao_automatica).toUpperCase() === 'TRUE';
    campo('percentual_concluido').value = Math.max(0, Math.min(100,
      Number(tarefa.percentual_concluido) || 0));
    document.getElementById('editor-predecessoras').replaceChildren();
    (predecessoras || [])
      .filter(item => String(item.id_tarefa) === String(idTarefa))
      .forEach(item => adicionarLinhaPredecessoraEditor(item));
    botaoSalvar.disabled = false;
  } catch (error) {
    mensagem.hidden = false;
    mensagem.textContent = 'Não foi possível carregar a tarefa para edição: ' + (error.message || error);
    idElemento.textContent = 'Falha ao carregar';
  } finally {
    botaoSalvar.disabled = !estadoEditorTarefa;
  }
}

function lerPredecessorasEditor() {
  return Array.from(document.querySelectorAll('#editor-predecessoras tr'))
    .map(function(linha) {
      return {
        id_predecessora: linha.querySelector('.editor-predecessora-id').value,
        tipo: linha.querySelector('.editor-predecessora-tipo').value,
        latencia: Number(linha.querySelector('.editor-latencia').value) || 0
      };
    }).filter(link => link.id_predecessora);
}

async function salvarEditorTarefa(event) {
  event.preventDefault();
  if (!estadoEditorTarefa) return;
  const form = event.currentTarget;
  const mensagem = document.getElementById('editor-tarefa-mensagem');
  const botaoSalvar = document.getElementById('btn-salvar-editor-tarefa');
  if (!form.reportValidity()) return;

  const tarefa = estadoEditorTarefa.tarefa;
  const campo = name => form.elements.namedItem(name);
  // Campos fora do editor (nome, obra, tipo, status, prioridade, observação)
  // preservam o valor original da tarefa — o modal não os edita mais.
  const valorOriginal = (name, original) => {
    const el = campo(name);
    if (el) return el.value;
    return original == null ? '' : original;
  };
  const links = lerPredecessorasEditor();
  if (links.some(link => String(link.id_predecessora) === String(tarefa.id_tarefa))) {
    mensagem.hidden = false;
    mensagem.textContent = 'Uma tarefa não pode ser predecessora de si mesma.';
    return;
  }
  const predecessoraOutraObra = links.find(function(link) {
    const predecessora = estadoEditorTarefa.tarefas.find(item =>
      String(item.id_tarefa) === String(link.id_predecessora)
    );
    return predecessora &&
      String(predecessora.id_projeto || '') !== String(tarefa.id_projeto || '');
  });
  if (predecessoraOutraObra) {
    mensagem.hidden = false;
    mensagem.textContent = 'Remova ou substitua as predecessoras destacadas: elas pertencem a outra obra.';
    return;
  }
  if (links.some(link => !Number.isInteger(link.latencia))) {
    mensagem.hidden = false;
    mensagem.textContent = 'A latência de cada predecessora deve ser um número inteiro de dias.';
    return;
  }

  const dados = {
    id_projeto: valorOriginal('id_projeto', tarefa.id_projeto),
    tipo: valorOriginal('tipo', tarefa.tipo),
    nome: tarefa.nome || '',
    descricao: String(valorOriginal('descricao', tarefa.descricao || tarefa.nome) || '').trim(),
    prioridade: valorOriginal('prioridade', tarefa.prioridade || 'Média'),
    data_vencimento: campo('data_vencimento').value,
    status: valorOriginal('status', tarefa.status),
    id_responsavel: campo('id_responsavel').value,
    esforco_estimado_dias: campo('esforco_estimado_dias').value,
    previsao_inicio: campo('previsao_inicio').value,
    previsao_termino: campo('previsao_termino').value,
    previsao_automatica: campo('previsao_automatica').checked,
    data_inicio: campo('data_inicio').value,
    data_conclusao: campo('data_conclusao').value,
    data_criacao: tarefa.data_criacao || '',
    observacao: String(valorOriginal('observacao', tarefa.observacao) || '').trim()
  };
  const percentualConcluido = dados.status === 'Concluído'
    ? 100
    : Math.max(0, Math.min(100, Number(campo('percentual_concluido').value) || 0));
  campo('percentual_concluido').value = percentualConcluido;
  const hoje = normalizarDataISO(new Date().toISOString());
  if (dados.status === 'Em Andamento' && !dados.data_inicio) dados.data_inicio = hoje;
  if (dados.status === 'Concluído') {
    if (!dados.data_inicio) dados.data_inicio = hoje;
    if (!dados.data_conclusao) dados.data_conclusao = hoje;
    campo('data_inicio').value = dados.data_inicio;
    campo('data_conclusao').value = dados.data_conclusao;
  }
  dados.percentual_concluido = percentualConcluido;

  botaoSalvar.disabled = true;
  mensagem.hidden = true;
  let etapa = 'tarefa';
  try {
    await window.api.tarefas.atualizar(String(tarefa.id_tarefa), dados);
    etapa = 'predecessoras';
    const salvas = await window.api.tarefaPred.salvar(String(tarefa.id_tarefa), links);
    if (!Array.isArray(salvas) || salvas.length !== links.length) {
      throw new Error('A API não confirmou todos os vínculos de predecessoras.');
    }
    fecharEditorTarefa();
    await carregarCronograma();
  } catch (error) {
    mensagem.hidden = false;
    mensagem.textContent = etapa === 'tarefa'
      ? 'Não foi possível salvar a tarefa: ' + (error.message || error)
      : 'A tarefa foi salva, mas falhou ao gravar ' + etapa + ': ' + (error.message || error) +
        '. Corrija o problema e salve novamente.';
  } finally {
    botaoSalvar.disabled = false;
  }
}

function nomeObraDoEditor(id) {
  const obra = estadoEditorTarefa && estadoEditorTarefa.obras.find(item => String(item.id) === String(id));
  return obra ? (obra.interessado || obra.cod || ('Obra ' + obra.id)) : '';
}

function nomeResponsavelDoEditor(id) {
  const usuario = estadoEditorTarefa && estadoEditorTarefa.usuarios.find(item =>
    String(item.id_usuario) === String(id)
  );
  return usuario ? usuario.nome : '';
}

/** Monta o quadro único: um card só, com todos os projetos e tarefas na mesma linha do tempo */
function montarQuadroUnico(ordenados) {
  const todas = [];
  ordenados.forEach(function (g) {
    g.tarefas.forEach(function (t) { todas.push(t); });
  });
  const limites = limitesPeriodo(todas);

  const quadro = document.createElement('div');
  quadro.className = 'card-obra card-quadro-unico';

  if (!limites) {
    quadro.innerHTML = '<p class="status-mensagem">Sem datas para exibir.</p>';
    return quadro;
  }

  // Página de impressão: cada linha leva tarefa + barra JUNTAS (estrutura
  // pareada). O Chromium não fragmenta as duas colunas display:flex/table-cell
  // em sincronia — tarefas saíam nas páginas 1-3 e barras nas 3-4 (PDF cortado).
  // Com a linha atômica (break-inside: avoid), tarefa e barra quebram de página juntas.
  const modoImpressao = document.body.classList.contains('impressao-cronograma');
  let linhasEsq = '';
  let linhasDir = '';
  let linhasPareadas = '';
  const flat = [];      // tarefas na ordem renderizada (para as setas)
  const offsets = [];   // deslocamento vertical (px) de cada tarefa no corpo
  let y = 0;

  // Linha vertical "Hoje": na impressão vira um segmento por linha (contínua)
  let segmentoHoje = '';
  if (modoImpressao) {
    const hojeISO = normalizarDataISO(new Date().toISOString());
    const hoje = parseISO(hojeISO);
    if (hoje && hoje >= limites.min && hoje <= limites.max) {
      const pctHoje = (diasEntre(limites.min, hoje) / limites.total) * 100;
      segmentoHoje = '<div class="gantt-linha-hoje" style="left:' + pctHoje.toFixed(2) + '%"></div>';
    }
  }

  ordenados.forEach(function (g) {
    const nomeObra = g.tarefas[0].obra || ('Obra ' + g.idObra);
    let soma = 0;
    g.tarefas.forEach(function (t) { soma += t.progress; });
    const media = Math.round(soma / g.tarefas.length);

    // Linha do projeto (grupo) — o cod como número do projeto
    const projetoLinha =
      '<div class="gantt-linha-projeto">' +
        '<span class="projeto-wbs">' +
          (g.cod ? '<span class="wbs-cod">' + escaparHTML(g.cod) + '.</span> ' : '') +
          escaparHTML(nomeObra) +
        '</span>' +
        '<span class="badge-obra" id="badge-' + escaparHTML(g.idObra) + '">' + media + '%</span>' +
      '</div>';
    linhasEsq += projetoLinha;
    if (modoImpressao) linhasPareadas += projetoLinha;
    linhasDir += '<div class="gantt-linha-projeto gantt-linha-projeto-vazia" aria-hidden="true"></div>';
    y += ALTURA_LINHA_PROJETO;

    // Linhas das tarefas — subtítulos numerados "COD.1", "COD.2"...
    g.tarefas.forEach(function (t, i) {
      flat.push(t);
      offsets.push(y);
      y += ALTURA_LINHA_GANTT;

      const sit = situacaoTarefa(t);
      const wbs = g.cod ? '<span class="wbs-cod">' + escaparHTML(g.cod) + '.' + (i + 1) + '</span> ' : '';

      const conteudoEsq =
        '<span class="seq-numero sit-' + sit + '">' + (i + 1) + '</span>' +
        '<div class="tarefa-info">' +
          '<div class="nome-tarefa-linha">' +
            '<div class="nome-tarefa" title="' + escaparHTML(t.name) + '">' +
              wbs + escaparHTML(t.name) + '</div>' +
            linkEditarTarefaHTML(t) +
          '</div>' +
          '<div class="periodo-tarefa">' +
            '<span><b>Previsto:</b> ' + formatarPeriodo(t.previstoInicio, t.previstoFim) + '</span>' +
            '<span><b>Executado:</b> ' + formatarPeriodo(t.executadoInicio, t.executadoFim) +
              (t.executadoEmAndamento ? ' · em andamento' : '') + '</span>' +
          '</div>' +
        '</div>' +
        '<span class="responsavel-tarefa" title="Responsável">' + escaparHTML(t.responsavel || 'sem responsável') + '</span>' +
        '<div class="campo-percento">' +
          '<input type="number" min="0" max="100" step="5" value="' + t.progress +
            '" data-id="' + t.id + '" title="Percentual concluído">' +
        '</div>';

      linhasEsq += '<div class="gantt-linha" data-id="' + t.id + '">' + conteudoEsq + '</div>';

      const posPrevista = t.previstoInicio && t.previstoFim
        ? posicaoPeriodo(limites, t.previstoInicio, t.previstoFim)
        : null;
      const posExecutada = t.executadoInicio && t.executadoFim
        ? posicaoPeriodo(limites, t.executadoInicio, t.executadoFim)
        : null;
      const conteudoDir =
          (posPrevista
            ? '<div class="barra-tarefa barra-prevista sit-' + sit + '" style="left:' + posPrevista.ini + '%;width:' + posPrevista.larg + '%" title="Previsto: ' +
              formatarBR(t.previstoInicio) + ' a ' + formatarBR(t.previstoFim) + '">' +
                '<span class="barra-progresso" style="width:' + t.progress + '%"></span>' +
                '<span class="barra-rotulo">' + t.progress + '%</span>' +
              '</div>'
            : '') +
          (posExecutada
            ? '<div class="barra-tarefa barra-executada" style="left:' + posExecutada.ini + '%;width:' + posExecutada.larg + '%" title="Executado: ' +
              formatarBR(t.executadoInicio) + ' a ' + formatarBR(t.executadoFim) +
              (t.executadoEmAndamento ? ' (em andamento)' : '') + '"></div>'
            : '');

      linhasDir += '<div class="gantt-linha-barra" data-id="' + escaparHTML(t.id) + '">' + conteudoDir + '</div>';

      if (modoImpressao) {
        linhasPareadas +=
          '<div class="gantt-linha-pareada" data-id="' + escaparHTML(t.id) + '">' +
            '<div class="pareada-esq">' + conteudoEsq + '</div>' +
            '<div class="pareada-dir gantt-linha-barra" data-id="' + escaparHTML(t.id) + '">' +
              conteudoDir + segmentoHoje +
            '</div>' +
          '</div>';
      }
    });
  });

  // Na impressão o SVG de setas vive no corpo pareado (sem a escala de 26px no topo):
  // deslocamentoTopo = -26 compensa a alturaCabecalho embutida nas coordenadas Y.
  const setas = renderizarSetasPredecessoras(
    flat, limites, ALTURA_LINHA_GANTT, modoImpressao ? -26 : 0, offsets);

  let detalhe = '';
  ordenados.forEach(function (g) {
    const nomeObra = g.tarefas[0].obra || ('Obra ' + g.idObra);
    detalhe += '<b>' + (g.cod ? g.cod + '. ' : '') + escaparHTML(nomeObra) + '</b><br>';
    g.tarefas.forEach(function (t, i) {
      detalhe += '• ' + (g.cod ? g.cod + '.' + (i + 1) + ' ' : '') + escaparHTML(t.name) +
        ' — ID ' + t.id + ' (' +
        'previsto ' + formatarPeriodo(t.previstoInicio, t.previstoFim) +
        '; executado ' + formatarPeriodo(t.executadoInicio, t.executadoFim) + ', ' + t.progress + '%, ' +
        rotuloSituacao(situacaoTarefa(t)) + ', ' +
        escaparHTML(t.responsavel || 'sem responsável') + ')<br>';
    });
  });

  const quadroGantt = modoImpressao
    ? // Impressão: linhas pareadas (tarefa + barra atômicas) — paginação sincronizada
      '<div class="gantt-pareado">' +
        '<div class="gantt-pareada-cabecalho">' +
          '<div class="gantt-espaco"><span class="gantt-titulo-coluna">Projetos e tarefas</span></div>' +
          '<div class="pareada-dir pareada-escala">' +
            '<div class="gantt-escala">' + escalaHTML(limites, modoAtual()) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="gantt-pareado-corpo">' + linhasPareadas +
          // Setas só sobre a coluna das barras (overlay deslocado pela coluna esquerda),
          // senão o viewBox de 1000 de largura estica sobre a coluna de tarefas.
          '<div class="pareada-overlay">' + setas + '</div>' +
        '</div>' +
      '</div>'
    : // Tela: duas colunas com sticky e rolagem horizontal
      '<div class="gantt-msproject">' +
        '<div class="gantt-tarefas">' +
          '<div class="gantt-espaco"><span class="gantt-titulo-coluna">Projetos e tarefas</span></div>' +
          linhasEsq +
        '</div>' +
        '<div class="gantt-barras">' +
          '<div class="gantt-conteudo' + (modoAtual() === 'Day' ? ' modo-day' : '') + '">' +
            '<div class="gantt-escala">' + escalaHTML(limites, modoAtual()) + '</div>' +
            linhaHojeHTML(limites) +
            linhasDir + setas +
          '</div>' +
        '</div>' +
      '</div>';

  quadro.innerHTML =
    '<div class="cabecalho-obra cabecalho-quadro">' +
      '<span class="cabecalho-obra-icone">' + (window.Icones ? window.Icones.svg('calendario', 16) : '') + '</span>' +
      '<div class="cabecalho-obra-texto">' +
        '<h3>Cronograma geral</h3>' +
        '<span class="obra-subtitulo">' + ordenados.length + ' projeto(s) · ' + todas.length + ' tarefa(s) na mesma linha do tempo</span>' +
      '</div>' +
    '</div>' +
    quadroGantt +
    '<button class="btn-detalhar">Ver detalhamento</button>' +
    '<div class="detalhamento">' + detalhe + '</div>';

  quadro.querySelector('.btn-detalhar').addEventListener('click', function () {
    quadro.classList.toggle('aberto');
  });

  quadro.querySelectorAll('.campo-percento input').forEach(function (input) {
    input.addEventListener('change', function () {
      const t = flat.find(function (x) { return x.id === input.dataset.id; });
      const grupo = t && ordenados.find(function (g) { return g.tarefas.indexOf(t) !== -1; });
      if (t && grupo) atualizarPercento(quadro, grupo.idObra, grupo.tarefas, input);
    });
  });

  // Destaque sincronizado: passar o mouse na tarefa acende a barra (e vice-versa)
  quadro.querySelectorAll('.gantt-linha[data-id], .gantt-linha-barra[data-id]').forEach(function (el) {
    el.addEventListener('mouseenter', function () {
      quadro.querySelectorAll('[data-id="' + el.dataset.id + '"]').forEach(function (x) {
        x.classList.add('linha-destaque');
      });
    });
    el.addEventListener('mouseleave', function () {
      quadro.querySelectorAll('.linha-destaque').forEach(function (x) {
        x.classList.remove('linha-destaque');
      });
    });
  });

  // Passar o mouse nas setas de predecessora destaca origem e destino
  conectarHoverSetas(quadro);

  return quadro;
}

/** Aplica o % digitado na tarefa, atualiza barra/cor/média e persiste o valor */
async function atualizarPercento(card, idObra, lista, input) {
  let valor = parseInt(input.value, 10);
  if (isNaN(valor)) valor = 0;
  valor = Math.min(Math.max(valor, 0), 100);
  input.value = valor;

  const t = lista.find(function (x) { return x.id === input.dataset.id; });
  if (!t) return;
  t.progress = valor;

  const sit = situacaoTarefa(t);

  const linha = card.querySelector('.gantt-linha[data-id="' + t.id + '"]');
  if (linha) {
    linha.querySelector('.seq-numero').className = 'seq-numero sit-' + sit;
  }

  const barraLinha = card.querySelector('.gantt-linha-barra[data-id="' + t.id + '"]');
  if (barraLinha) {
    const barra = barraLinha.querySelector('.barra-prevista');
    if (barra) {
      barra.className = 'barra-tarefa barra-prevista sit-' + sit;
      barra.querySelector('.barra-progresso').style.width = valor + '%';
      barra.querySelector('.barra-rotulo').textContent = valor + '%';
    }
  }

  let soma = 0;
  lista.forEach(function (x) { soma += x.progress; });
  const badge = document.getElementById('badge-' + idObra);
  if (badge) badge.textContent = Math.round(soma / lista.length) + '%';

  // Persiste o percentual como dado complementar vinculado à tarefa.
  try {
    const r = await chamarApiCronograma('atualizarPercento', {
      id_tarefa: t.id_tarefa,
      id_obra: t.id_obra,
      obra: t.obra,
      tarefa: t.name,
      inicio: t.start,
      fim: t.end,
      percentual: valor,
      responsavel: t.responsavel,
      predecessora: t.predecessoraIds
    });
    if (!r.success) console.warn('Não foi possível salvar o percentual:', r.erro);
  } catch (e) {
    console.warn('Falha ao salvar o percentual:', e);
  }
}

// ===== Situação da tarefa (define a cor) =====
function situacaoTarefa(t) {
  if (t.progress >= 100) return 'no-prazo';

  const fim = parseISO(t.end);
  if (!fim) return 'no-prazo';

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const dias = diasEntre(hoje, fim);

  if (dias < 0) return 'atrasada';
  if (dias <= 7) return 'proximo';
  if (t.progress > 0) return 'atencao';
  return 'no-prazo';
}

function rotuloSituacao(sit) {
  if (sit === 'atrasada') return 'ATRASADA';
  if (sit === 'proximo') return 'PRÓXIMO DE VENCER';
  if (sit === 'atencao') return 'PRESTAR ATENÇÃO';
  return 'NO PRAZO';
}

// ===== Limites e posicionamento =====
function limitesPeriodo(lista) {
  let minD = null;
  let maxD = null;
  lista.forEach(function (t) {
    [t.previstoInicio, t.previstoFim, t.executadoInicio, t.executadoFim, t.start, t.end]
      .forEach(function (valor) {
        const data = parseISO(valor);
        if (data && (!minD || data < minD)) minD = data;
        if (data && (!maxD || data > maxD)) maxD = data;
      });
  });
  if (!minD || !maxD) return null;

  minD = addDias(minD, -2);
  maxD = addDias(maxD, 2);
  const total = Math.max(diasEntre(minD, maxD), 1);
  return { min: minD, max: maxD, total: total };
}

function posicaoBarra(limites, t) {
  return posicaoPeriodo(limites, t.start, t.end);
}

function posicaoPeriodo(limites, inicio, termino) {
  const ini = parseISO(inicio);
  const fim = parseISO(termino);
  if (!ini || !fim) return null;
  const iniPct = (diasEntre(limites.min, ini) / limites.total) * 100;
  const largPct = Math.max(((diasEntre(ini, fim) + 1) / limites.total) * 100, 2);
  return { ini: iniPct.toFixed(2), larg: largPct.toFixed(2) };
}

function renderizarSetasPredecessoras(lista, limites, alturaLinha, deslocamentoTopo, offsets) {
  const linhasPorId = new Map(lista.map((tarefa, indice) => [String(tarefa.id), indice]));
  const alturaCabecalho = 26;
  const topo = Number(deslocamentoTopo) || 0;
  // Com linhas de projeto intercaladas, cada tarefa tem seu próprio deslocamento vertical
  const yDeIndice = function (indice) {
    return (offsets && offsets[indice] != null) ? offsets[indice] : indice * alturaLinha;
  };
  const alturaCorpo = (offsets && offsets.length)
    ? offsets[offsets.length - 1] + alturaLinha
    : lista.length * alturaLinha;
  const altura = topo + alturaCabecalho + alturaCorpo;
  const markerId = 'gantt-arrow-' + (++renderizarSetasPredecessoras.contador);
  const larguraVista = 1000;
  const arestas = [];
  const saidasPorTarefa = new Map();
  const entradasPorTarefa = new Map();

  function coordenadaData(valor, fimInclusivo) {
    const data = parseISO(valor);
    if (!data) return null;
    const dias = diasEntre(limites.min, data) + (fimInclusivo ? 1 : 0);
    return Math.max(0, Math.min(larguraVista, (dias / limites.total) * larguraVista));
  }

  // Altura da barra de Previsto dentro da linha: no topo (19px) quando as
  // barras de Executado são exibidas; centrada (38px) quando ocultas —
  // a seta deve chegar onde a barra realmente está desenhada.
  const yPrevisto = (typeof document !== 'undefined' &&
    document.body.classList.contains('ocultar-executado')) ? 38 : 19;

  lista.forEach(function (tarefa, indice) {
    (tarefa.predecessoras || []).forEach(function (vinculo) {
      const origemIndice = linhasPorId.get(String(vinculo.id));
      if (origemIndice == null || String(vinculo.id) === String(tarefa.id)) return;

      const partesTipo = normalizarTipoVinculo(vinculo.tipo).split('-');
      const origemEhInicio = partesTipo[0] === 'inicio';
      const destinoEhInicio = partesTipo[1] === 'inicio';
      const origem = lista[origemIndice];
      const dataOrigem = origemEhInicio
        ? (origem.previstoInicio || origem.executadoInicio || origem.start)
        : (origem.previstoFim || origem.executadoFim || origem.end);
      const dataDestino = destinoEhInicio
        ? (tarefa.previstoInicio || tarefa.executadoInicio || tarefa.start)
        : (tarefa.previstoFim || tarefa.executadoFim || tarefa.end);
      const xOrigem = coordenadaData(dataOrigem, !origemEhInicio);
      const xDestino = coordenadaData(dataDestino, !destinoEhInicio);
      if (xOrigem == null || xDestino == null) return;

      arestas.push({
        origem: origem,
        origemIndice: origemIndice,
        tarefa: tarefa,
        tarefaIndice: indice,
        vinculo: vinculo,
        xOrigem: xOrigem,
        xDestino: xDestino,
        // A seta chega na barra que realmente é desenhada: previsto (centrado
        // se o Executado está oculto, topo caso contrário) se existir,
        // senão executado (embaixo). Mesma condição usada ao renderizar as barras.
        yOrigem: topo + alturaCabecalho + yDeIndice(origemIndice) +
          (origem.previstoInicio && origem.previstoFim ? yPrevisto : 55),
        yDestino: topo + alturaCabecalho + yDeIndice(indice) +
          (tarefa.previstoInicio && tarefa.previstoFim ? yPrevisto : 55),
        saidaIndice: saidasPorTarefa.get(String(origem.id)) || 0,
        entradaIndice: entradasPorTarefa.get(String(tarefa.id)) || 0
      });
      saidasPorTarefa.set(String(origem.id), (saidasPorTarefa.get(String(origem.id)) || 0) + 1);
      entradasPorTarefa.set(String(tarefa.id), (entradasPorTarefa.get(String(tarefa.id)) || 0) + 1);
    });
  });

  if (!arestas.length) return '';
  arestas.forEach(function(aresta, indice) {
    const sentidoLinha = Math.sign(aresta.yDestino - aresta.yOrigem) || 1;
    const deslocamentoTrilho = Math.min(
      8,
      Math.abs(aresta.yDestino - aresta.yOrigem) * 0.18,
      (aresta.saidaIndice + aresta.entradaIndice) * 2
    );
    const trilhoY = (aresta.yOrigem + aresta.yDestino) / 2 +
      sentidoLinha * deslocamentoTrilho;
    const direcaoOrigem = aresta.vinculo.tipo.split('-')[0] === 'inicio' ? -1 : 1;
    const distanciaConector = 10;
    const origemConectorX = Math.max(0, Math.min(
      larguraVista,
      aresta.xOrigem + direcaoOrigem * distanciaConector
    ));
    const destinoConectorX = Math.max(0, Math.min(
      larguraVista,
      aresta.xDestino - distanciaConector
    ));
    const pontos = [
      [aresta.xOrigem, aresta.yOrigem],
      [origemConectorX, aresta.yOrigem],
      [origemConectorX, trilhoY],
      [destinoConectorX, trilhoY],
      [destinoConectorX, aresta.yDestino],
      [aresta.xDestino, aresta.yDestino]
    ];
    aresta.segmentos = pontos.slice(1).map(function(ponto, segmentoIndice) {
      return {
        inicio: pontos[segmentoIndice],
        fim: ponto,
        lacunas: []
      };
    });
  });

  function registrarLacuna(segmento, x, y) {
    segmento.lacunas.push(segmento.inicio[0] === segmento.fim[0] ? y : x);
  }

  function registrarCruzamento(segmentoA, segmentoB) {
    const horizontalA = segmentoA.inicio[1] === segmentoA.fim[1];
    const horizontalB = segmentoB.inicio[1] === segmentoB.fim[1];
    if (horizontalA === horizontalB) return;
    const horizontal = horizontalA ? segmentoA : segmentoB;
    const vertical = horizontalA ? segmentoB : segmentoA;
    const x = vertical.inicio[0];
    const y = horizontal.inicio[1];
    const minX = Math.min(horizontal.inicio[0], horizontal.fim[0]);
    const maxX = Math.max(horizontal.inicio[0], horizontal.fim[0]);
    const minY = Math.min(vertical.inicio[1], vertical.fim[1]);
    const maxY = Math.max(vertical.inicio[1], vertical.fim[1]);
    if (x <= minX + 3 || x >= maxX - 3 || y <= minY + 3 || y >= maxY - 3) return;
    registrarLacuna(segmentoA, x, y);
  }

  for (let atual = 0; atual < arestas.length; atual += 1) {
    for (let anterior = 0; anterior < atual; anterior += 1) {
      arestas[anterior].segmentos.forEach(function(segmentoAnterior) {
        arestas[atual].segmentos.forEach(function(segmentoAtual) {
          registrarCruzamento(segmentoAnterior, segmentoAtual);
        });
      });
    }
  }

  function renderizarSegmento(segmento) {
    const inicio = segmento.inicio;
    const fim = segmento.fim;
    const horizontal = inicio[1] === fim[1];
    const comprimento = Math.abs(horizontal ? fim[0] - inicio[0] : fim[1] - inicio[1]);
    if (comprimento < 1) return '';
    const sentido = horizontal ? Math.sign(fim[0] - inicio[0]) : Math.sign(fim[1] - inicio[1]);
    const lacunas = segmento.lacunas.map(valor =>
      (horizontal ? valor - inicio[0] : valor - inicio[1]) * sentido
    ).map(valor => [Math.max(0, valor - 4), Math.min(comprimento, valor + 4)])
      .sort((a, b) => a[0] - b[0]);
    const trechos = [];
    let inicioTrecho = 0;
    lacunas.forEach(function(lacuna) {
      if (lacuna[0] > inicioTrecho) trechos.push([inicioTrecho, lacuna[0]]);
      inicioTrecho = Math.max(inicioTrecho, lacuna[1]);
    });
    if (inicioTrecho < comprimento) trechos.push([inicioTrecho, comprimento]);
    return trechos.map(function(trecho) {
      const x1 = horizontal ? inicio[0] + sentido * trecho[0] : inicio[0];
      const y1 = horizontal ? inicio[1] : inicio[1] + sentido * trecho[0];
      const x2 = horizontal ? inicio[0] + sentido * trecho[1] : inicio[0];
      const y2 = horizontal ? inicio[1] : inicio[1] + sentido * trecho[1];
      return 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
        (horizontal ? ' H ' + x2.toFixed(1) : ' V ' + y2.toFixed(1));
    }).join(' ');
  }

  const caminhos = arestas.map(function(aresta) {
    const d = aresta.segmentos.map(renderizarSegmento).filter(Boolean).join(' ');
    const titulo = aresta.origem.name + ' (' + aresta.origem.id + ') → ' +
      aresta.tarefa.name + ' (' + aresta.tarefa.id + '): ' +
      rotuloTipoVinculo(aresta.vinculo.tipo) + ', latência ' +
      (Number(aresta.vinculo.latencia) || 0) + ' dia(s)';
    // TI/FS (o vínculo padrão) é linha cheia; os demais vínculos são tracejados
    const classe = 'gantt-seta-predecessora' +
      (aresta.vinculo.tipo !== 'termino-inicio' ? ' seta-tracejada' : '');
    return '<path class="' + classe + '"' +
      ' data-origem="' + escaparHTML(aresta.origem.id) + '"' +
      ' data-destino="' + escaparHTML(aresta.tarefa.id) + '"' +
      ' d="' + d + '" marker-end="url(#' + markerId + ')"><title>' +
      escaparHTML(titulo) + '</title></path>';
  });
  return '<svg class="gantt-dependencias" viewBox="0 0 ' + larguraVista + ' ' + altura +
    '" preserveAspectRatio="none" style="height:' + altura + 'px;width:100%" aria-label="Setas de predecessoras">' +
      '<defs><marker id="' + markerId + '" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto" markerUnits="strokeWidth">' +
        '<path d="M0,0 L8,4.5 L0,9 L2.2,4.5 z"></path>' +
      '</marker></defs>' + caminhos.join('') +
    '</svg>';
}

/** Passe o mouse numa seta: destaca a tarefa de origem e a de destino (e a própria seta) */
function conectarHoverSetas(escopo) {
  if (!escopo) return;
  escopo.querySelectorAll('.gantt-seta-predecessora[data-origem]').forEach(function (seta) {
    seta.addEventListener('mouseenter', function () {
      escopo.querySelectorAll('.linha-destaque').forEach(function (x) {
        x.classList.remove('linha-destaque');
      });
      ['data-origem', 'data-destino'].forEach(function (attr) {
        escopo.querySelectorAll('[data-id="' + seta.getAttribute(attr) + '"]').forEach(function (x) {
          x.classList.add('linha-destaque');
        });
      });
      seta.classList.add('seta-destaque');
    });
    seta.addEventListener('mouseleave', function () {
      escopo.querySelectorAll('.linha-destaque').forEach(function (x) {
        x.classList.remove('linha-destaque');
      });
      seta.classList.remove('seta-destaque');
    });
  });
}
renderizarSetasPredecessoras.contador = 0;

function rotuloTipoVinculo(tipo) {
  const rotulos = {
    'inicio-inicio': 'Início-Início (II/SS)',
    'inicio-termino': 'Início-Término (IT/SF)',
    'termino-inicio': 'Término-Início (TI/FS)',
    'termino-termino': 'Término-Término (TT/FF)'
  };
  return rotulos[tipo] || 'Término-Início';
}

function normalizarTipoVinculo(tipo) {
  const valor = String(tipo || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z-]/g, '');
  const tipos = {
    'ii': 'inicio-inicio',
    'ss': 'inicio-inicio',
    'inicio-inicio': 'inicio-inicio',
    'inicioainicio': 'inicio-inicio',
    'start-to-start': 'inicio-inicio',
    'it': 'inicio-termino',
    'sf': 'inicio-termino',
    'inicio-termino': 'inicio-termino',
    'inicioatermino': 'inicio-termino',
    'start-to-finish': 'inicio-termino',
    'ti': 'termino-inicio',
    'fs': 'termino-inicio',
    'termino-inicio': 'termino-inicio',
    'terminoainicio': 'termino-inicio',
    'finish-to-start': 'termino-inicio',
    'tt': 'termino-termino',
    'ff': 'termino-termino',
    'termino-termino': 'termino-termino',
    'terminoatermino': 'termino-termino',
    'finish-to-finish': 'termino-termino'
  };
  return tipos[valor] || 'termino-inicio';
}

// ===== Escala da linha do tempo: Dia / Mês / Ano =====
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Linha vertical tracejada marcando a data de hoje dentro do período visível */
function linhaHojeHTML(limites) {
  const hojeISO = normalizarDataISO(new Date().toISOString());
  const hoje = parseISO(hojeISO);
  if (!hoje || !limites || hoje < limites.min || hoje > limites.max) return '';
  const pct = (diasEntre(limites.min, hoje) / limites.total) * 100;
  return '<div class="gantt-linha-hoje" style="left:' + pct.toFixed(2) + '%">' +
    '<span>Hoje · ' + formatarBR(hojeISO) + '</span>' +
  '</div>';
}

function escalaHTML(limites, modo) {
  if (modo === 'Day') return escalaDias(limites);
  if (modo === 'Year') return escalaAnos(limites);
  return escalaMeses(limites);
}

function escalaMeses(limites) {
  let html = '';
  let atual = new Date(limites.min.getFullYear(), limites.min.getMonth(), 1);
  const fim = new Date(limites.max.getFullYear(), limites.max.getMonth(), 1);

  while (atual <= fim) {
    const ini = atual < limites.min ? limites.min : atual;
    const fimMes = new Date(atual.getFullYear(), atual.getMonth() + 1, 0);
    const fimEscala = fimMes > limites.max ? limites.max : fimMes;
    const iniPct = (diasEntre(limites.min, ini) / limites.total) * 100;
    const largPct = Math.max(((diasEntre(ini, fimEscala) + 1) / limites.total) * 100, 0);

    html += '<span class="escala-mes" style="left:' + iniPct.toFixed(2) + '%;width:' +
      largPct.toFixed(2) + '%">' + MESES[atual.getMonth()] + '/' +
      String(atual.getFullYear()).slice(-2) + '</span>';
    atual = new Date(atual.getFullYear(), atual.getMonth() + 1, 1);
  }
  return html;
}

function escalaDias(limites) {
  let html = '';
  const passo = Math.max(Math.ceil(limites.total / 15), 1);
  let i = 0;
  let atual = new Date(limites.min.getTime());

  while (atual <= limites.max) {
    if (i % passo === 0) {
      const iniPct = (i / limites.total) * 100;
      const largPct = Math.max((passo / limites.total) * 100, 0);
      const rotulo = ('0' + atual.getDate()).slice(-2) + '/' + ('0' + (atual.getMonth() + 1)).slice(-2);
      html += '<span class="escala-mes" style="left:' + iniPct.toFixed(2) + '%;width:' +
        largPct.toFixed(2) + '%">' + rotulo + '</span>';
    }
    atual = addDias(atual, 1);
    i++;
  }
  return html;
}

function escalaAnos(limites) {
  let html = '';
  let ano = limites.min.getFullYear();
  const anoFim = limites.max.getFullYear();

  while (ano <= anoFim) {
    const iniAno = new Date(ano, 0, 1);
    const fimAno = new Date(ano, 11, 31);
    const ini = iniAno < limites.min ? limites.min : iniAno;
    const fim = fimAno > limites.max ? limites.max : fimAno;
    const iniPct = (diasEntre(limites.min, ini) / limites.total) * 100;
    const largPct = Math.max(((diasEntre(ini, fim) + 1) / limites.total) * 100, 0);

    html += '<span class="escala-mes" style="left:' + iniPct.toFixed(2) + '%;width:' +
      largPct.toFixed(2) + '%">' + ano + '</span>';
    ano++;
  }
  return html;
}

// ===== Linha do tempo geral (modal) =====
// Usa os filtros PRÓPRIOS do modal: modoModal e filtroSemanaModal
function renderizarTimelineGeral() {
  const alvo = document.getElementById('timeline-geral');
  if (!alvo) return;

  let tarefas = filtroSemanaModal
    ? dadosCronograma.filter(tarefaNaSemana)
    : dadosCronograma;

  if (!tarefas.length) {
    alvo.innerHTML = '<p class="status-mensagem">Nenhuma tarefa nesta semana.</p>';
    return;
  }

  const limites = limitesPeriodo(tarefas);
  const ordenadas = tarefas.slice().sort(function (a, b) {
    return (a.start || '').localeCompare(b.start || '');
  });

  let esq = '';
  let dir = '';

  ordenadas.forEach(function (t) {
    const sit = situacaoTarefa(t);
    const posPrevista = t.previstoInicio && t.previstoFim
      ? posicaoPeriodo(limites, t.previstoInicio, t.previstoFim)
      : null;
    const posExecutada = t.executadoInicio && t.executadoFim
      ? posicaoPeriodo(limites, t.executadoInicio, t.executadoFim)
      : null;

    esq +=
      '<div class="gantt-linha">' +
        '<div class="tarefa-info">' +
          '<div class="nome-tarefa-linha">' +
            '<span class="obra-mini" title="' + escaparHTML(t.obra || '') + '">' + escaparHTML(t.obra || '') + '</span>' +
            '<div class="nome-tarefa" title="' + escaparHTML(t.name) + '">' + escaparHTML(t.name) + '</div>' +
            linkEditarTarefaHTML(t) +
          '</div>' +
          '<div class="periodo-tarefa">' +
            '<span><b>Previsto:</b> ' + formatarPeriodo(t.previstoInicio, t.previstoFim) + '</span>' +
            '<span><b>Executado:</b> ' + formatarPeriodo(t.executadoInicio, t.executadoFim) +
              (t.executadoEmAndamento ? ' · em andamento' : '') + '</span>' +
          '</div>' +
        '</div>' +
      '</div>';

    dir +=
      '<div class="gantt-linha-barra" data-id="' + escaparHTML(t.id) + '">' +
        (posPrevista
          ? '<div class="barra-tarefa barra-prevista sit-' + sit + '" style="left:' + posPrevista.ini + '%;width:' + posPrevista.larg +
            '%" title="' + escaparHTML(t.obra || '') + ' — ' + escaparHTML(t.name) + ' · Previsto: ' +
            formatarBR(t.previstoInicio) + ' a ' + formatarBR(t.previstoFim) + '">' +
              '<span class="barra-progresso" style="width:' + t.progress + '%"></span>' +
              '<span class="barra-rotulo">' + t.progress + '%</span>' +
            '</div>'
          : '') +
        (posExecutada
          ? '<div class="barra-tarefa barra-executada" style="left:' + posExecutada.ini + '%;width:' + posExecutada.larg +
            '%" title="Executado: ' + formatarBR(t.executadoInicio) + ' a ' + formatarBR(t.executadoFim) +
            (t.executadoEmAndamento ? ' (em andamento)' : '') + '"></div>'
          : '') +
      '</div>';
  });

  const setas = renderizarSetasPredecessoras(
    ordenadas,
    limites,
    ALTURA_LINHA_GANTT,
    0
  );
  alvo.innerHTML =
    '<div class="gantt-msproject">' +
      '<div class="gantt-tarefas">' +
        '<div class="gantt-espaco"><span class="gantt-titulo-coluna">Todas as tarefas (' +
          ordenadas.length + ')</span></div>' +
        esq +
      '</div>' +
      '<div class="gantt-barras">' +
        '<div class="gantt-conteudo' + (modoModal === 'Day' ? ' modo-day' : '') + '">' +
          '<div class="gantt-escala">' + escalaHTML(limites, modoModal) + '</div>' +
          linhaHojeHTML(limites) +
          dir + setas +
        '</div>' +
      '</div>' +
    '</div>';
  conectarHoverSetas(alvo);
}

// ===== Eventos do modal, modos de visão e semana atual =====
document.addEventListener('DOMContentLoaded', function () {
  const modal = document.getElementById('modal-timeline');
  const btnAbrir = document.getElementById('btn-timeline-geral');
  const btnFechar = document.getElementById('btn-fechar-timeline');
  const editorModal = document.getElementById('modal-editar-tarefa');
  const editorForm = document.getElementById('form-editor-tarefa');

  if (btnAbrir) {
    btnAbrir.addEventListener('click', function () {
      renderizarTimelineGeral();
      modal.classList.add('aberto');
    });
  }

  if (btnFechar) {
    btnFechar.addEventListener('click', function () { modal.classList.remove('aberto'); });
  }

  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal) modal.classList.remove('aberto');
    });
  }

  document.addEventListener('click', function(event) {
    const btnEditar = event.target.closest('[data-editar-tarefa]');
    if (btnEditar) {
      abrirEditorTarefa(btnEditar.dataset.editarTarefa);
      return;
    }
  });

  const fecharEditor = document.getElementById('btn-fechar-editor-tarefa');
  const cancelarEditor = document.getElementById('btn-cancelar-editor-tarefa');
  [fecharEditor, cancelarEditor].forEach(function(botao) {
    if (botao) botao.addEventListener('click', fecharEditorTarefa);
  });

  if (editorModal) {
    editorModal.addEventListener('click', function(event) {
      if (event.target === editorModal) fecharEditorTarefa();
    });
  }

  const adicionarPredecessora = document.getElementById('btn-editor-adicionar-predecessora');
  if (adicionarPredecessora) {
    adicionarPredecessora.addEventListener('click', function() {
      adicionarLinhaPredecessoraEditor();
    });
  }

  // Abas do editor de tarefa: Tarefa / Predecessoras
  document.querySelectorAll('#form-editor-tarefa .editor-abas .btn-modo[data-aba]').forEach(function (aba) {
    aba.addEventListener('click', function () {
      ativarAbaEditor(aba.dataset.aba);
    });
  });

  if (editorForm) editorForm.addEventListener('submit', salvarEditorTarefa);

  document.addEventListener('keydown', function(event) {
    if (event.key === 'Escape' && editorModal && editorModal.classList.contains('aberto')) {
      fecharEditorTarefa();
    }
  });

  // Troca de visão dos CARDS: Dia / Mês / Ano
  document.querySelectorAll('.btn-modo[data-modo]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.btn-modo[data-modo]').forEach(function (b) { b.classList.remove('ativo'); });
      btn.classList.add('ativo');
      const filtro = document.getElementById('filtro-obra');
      aplicarFiltro(filtro ? filtro.value : '');
    });
  });

  // Troca de visão do MODAL: Dia / Mês / Ano (independente)
  document.querySelectorAll('.btn-modo[data-modo-modal]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.btn-modo[data-modo-modal]').forEach(function (b) { b.classList.remove('ativo'); });
      btn.classList.add('ativo');
      modoModal = btn.dataset.modoModal;
      renderizarTimelineGeral();
    });
  });

  // Filtro por obra
  const filtroObra = document.getElementById('filtro-obra');
  if (filtroObra) {
    filtroObra.addEventListener('change', function () { aplicarFiltro(filtroObra.value); });
  }

  // Imprimir / PDF: habilitado quando uma obra está selecionada no filtro
  // Zoom do eixo de datas (tela geral e página de impressão usam os mesmos ids)
  aplicarZoomGantt(zoomGanttAtual());
  const btnZoomMenos = document.getElementById('btn-zoom-menos');
  const btnZoomMais = document.getElementById('btn-zoom-mais');
  const btnZoomNivel = document.getElementById('btn-zoom-nivel');
  if (btnZoomMenos) btnZoomMenos.addEventListener('click', function () { aplicarZoomGantt(zoomGanttAtual() - ZOOM_GANTT_PASSO); });
  if (btnZoomMais) btnZoomMais.addEventListener('click', function () { aplicarZoomGantt(zoomGanttAtual() + ZOOM_GANTT_PASSO); });
  if (btnZoomNivel) btnZoomNivel.addEventListener('click', function () { aplicarZoomGantt(100); });

  // Barras de Executado (Real): ocultas por padrão (preferência lembrada)
  const chkExecutado = document.getElementById('chk-executado');
  if (chkExecutado) {
    chkExecutado.checked = executadoVisivel();
    chkExecutado.addEventListener('change', function () {
      definirExecutadoVisivel(chkExecutado.checked);
    });
  }
  aplicarExecutado();

  const btnImprimir = document.getElementById('btn-imprimir');
  if (btnImprimir && filtroObra) {
    btnImprimir.disabled = !filtroObra.value;
    filtroObra.addEventListener('change', function () {
      btnImprimir.disabled = !filtroObra.value;
      btnImprimir.title = filtroObra.value
        ? 'Abre a versão para impressão/PDF (A4 paisagem) desta obra'
        : 'Selecione uma obra para gerar o PDF em paisagem';
    });
    btnImprimir.addEventListener('click', function () {
      if (btnImprimir.disabled) return;
      // Abre a página dedicada de impressão (já entra no diálogo de PDF);
      // se o navegador bloquear o popup, imprime a própria página
      const janela = window.open(
        '../pages/impressao-cronograma.html?obra=' + encodeURIComponent(filtroObra.value),
        '_blank'
      );
      if (!janela) window.print();
    });
  }

  // Semana atual (cards): liga/desliga o filtro da semana corrente
  const btnSemana = document.getElementById('btn-semana-atual');
  if (btnSemana) {
    btnSemana.addEventListener('click', function () {
      filtroSemanaAtiva = !filtroSemanaAtiva;
      btnSemana.classList.toggle('ativo', filtroSemanaAtiva);
      aplicarFiltro(filtroObra ? filtroObra.value : '');
    });
  }

  // Semana atual (modal da linha do tempo geral)
  const btnSemanaModal = document.getElementById('btn-semana-modal');
  if (btnSemanaModal) {
    btnSemanaModal.addEventListener('click', function () {
      filtroSemanaModal = !filtroSemanaModal;
      btnSemanaModal.classList.toggle('ativo', filtroSemanaModal);
      renderizarTimelineGeral();
    });
  }
});

// ===== Zoom do eixo de datas (compartilhado: tela geral + página de impressão) =====
const ZOOM_GANTT_CHAVE = 'gestao_impressao_zoom';
const ZOOM_GANTT_MIN = 50;
const ZOOM_GANTT_MAX = 200;
const ZOOM_GANTT_PASSO = 10;

function zoomGanttAtual() {
  const salvo = parseInt(sessionStorage.getItem(ZOOM_GANTT_CHAVE), 10);
  if (isNaN(salvo)) return 100;
  return Math.min(ZOOM_GANTT_MAX, Math.max(ZOOM_GANTT_MIN, salvo));
}

function aplicarZoomGantt(valor) {
  valor = Math.min(ZOOM_GANTT_MAX, Math.max(ZOOM_GANTT_MIN, valor));
  sessionStorage.setItem(ZOOM_GANTT_CHAVE, String(valor));
  // Multiplica só a largura do eixo de datas (variável CSS consumida por
  // .gantt-conteudo na tela e por .gantt-pareado na impressão) — o restante
  // da página fica intacto.
  document.body.style.setProperty('--eixo-zoom', String(valor / 100));
  document.querySelectorAll('#btn-zoom-nivel').forEach(function (n) {
    n.textContent = valor + '%';
  });
}

// ===== Barras de Executado (Real): ocultas por padrão; a opção mostra =====
const EXECUTADO_CHAVE = 'gestao_mostrar_executado';

function executadoVisivel() {
  try { return localStorage.getItem(EXECUTADO_CHAVE) === '1'; } catch (e) { return false; }
}

function aplicarExecutado() {
  document.body.classList.toggle('ocultar-executado', !executadoVisivel());
}

function definirExecutadoVisivel(mostrar) {
  try { localStorage.setItem(EXECUTADO_CHAVE, mostrar ? '1' : '0'); } catch (e) { /* sem storage */ }
  aplicarExecutado();
}

/** Modo de visão dos cards selecionado nos botões */
function modoAtual() {
  // Página de impressão: escala sempre em dias
  if (document.body.classList.contains('impressao-cronograma')) return 'Day';
  const ativo = document.querySelector('.btn-modo[data-modo].ativo');
  return ativo ? ativo.dataset.modo : 'Month';
}

// ===== Utilitários de data e texto =====
function parseISO(iso) {
  if (!iso) return null;
  const p = String(iso).split('-');
  if (p.length < 3) return null;
  const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return isNaN(d.getTime()) ? null : d;
}

function normalizarDataISO(valor) {
  if (!valor) return '';
  const texto = String(valor).trim();
  const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[1] + '-' + iso[2] + '-' + iso[3];
  const brasileira = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brasileira) return brasileira[3] + '-' + brasileira[2] + '-' + brasileira[1];
  return '';
}

function addDias(data, n) {
  const d = new Date(data.getTime());
  d.setDate(d.getDate() + n);
  return d;
}

function diasEntre(a, b) {
  const ms = new Date(b.getFullYear(), b.getMonth(), b.getDate()) -
             new Date(a.getFullYear(), a.getMonth(), a.getDate());
  return Math.round(ms / 86400000);
}

function formatarBR(iso) {
  if (!iso) return '';
  const d = parseISO(iso);
  if (!d) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
}

function formatarPeriodo(inicio, fim) {
  if (!inicio && !fim) return '—';
  if (inicio && fim && inicio !== fim) return formatarBR(inicio) + ' → ' + formatarBR(fim);
  return formatarBR(inicio || fim);
}

function escaparHTML(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Filtro de semana atual (segunda a domingo) */
function tarefaNaSemana(t) {
  const agora = new Date();
  const diaSemana = (agora.getDay() + 6) % 7; // segunda-feira = 0
  const inicioSemana = addDias(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()), -diaSemana);
  const fimSemana = addDias(inicioSemana, 6);
  const intervalos = [
    [parseISO(t.previstoInicio), parseISO(t.previstoFim)],
    [parseISO(t.executadoInicio), parseISO(t.executadoFim)]
  ];
  return intervalos.some(function(intervalo) {
    const inicio = intervalo[0];
    const fim = intervalo[1];
    return inicio && fim && inicio <= fimSemana && fim >= inicioSemana;
  });
}