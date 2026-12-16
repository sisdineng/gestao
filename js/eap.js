// =========================================================
// eap.js — Tela de EAP (Estrutura Analítica do Projeto).
// Montagem de conjuntos de tarefas com predecessoras por EAP
// e cadastro dos títulos de EAP (abas "EAP" e "Cadastro_EAP").
// =========================================================

(function () {
  'use strict';

  // ===== Estado =====
  let cadastros = [];       // títulos: { id_eap, nome }
  let tarefas = [];         // atividades: { eap, id_tarefa, nome_tarefa, previa_prazos, predecessoras }
  let tiposTarefa = [];     // opções da tabela status_tarefas: { id, nome }
  let eapSelecionada = null;
  let exclusaoPendente = null; // { tipo: 'eap' | 'tarefa', ... }

  function el(id) { return document.getElementById(id); }

  function escaparHtml(valor) {
    const div = document.createElement('div');
    div.textContent = valor == null ? '' : String(valor);
    return div.innerHTML;
  }

  function toast(mensagem, tipo) {
    const elemento = el('toast-eap');
    if (!elemento) return;
    // Notificação discreta: pill pequena no canto inferior, fade rápido.
    elemento.textContent = mensagem;
    elemento.className = 'toast-eap ' + (tipo === 'erro' ? 'erro' : 'sucesso');
    // Reinicia a transição mesmo em toasts consecutivos.
    void elemento.offsetWidth;
    elemento.classList.add('visivel');
    clearTimeout(toast.temporizador);
    toast.temporizador = setTimeout(() => {
      elemento.classList.remove('visivel');
    }, 3000);
  }

  function mensagemErro(erro) {
    return (erro && erro.message) ? erro.message : 'Não foi possível concluir a operação.';
  }

  // ===== UI otimista =====
  // A tela responde na hora: a alteração entra na tabela local e é gravada na
  // planilha em segundo plano. Se a gravação falhar, a linha volta ao estado
  // da planilha (recarga silenciosa) e o erro é avisado de forma discreta.
  let sequenciaTemp = 0;

  function idTemporario() {
    sequenciaTemp += 1;
    return 'temp-' + Date.now() + '-' + sequenciaTemp;
  }

  function recarregarEmFundo() {
    return carregarDados().catch(() => { /* silencioso: próxima ação reconcilia */ });
  }

  function sincronizarEmFundo(operacao, aoFalhar) {
    return operacao
      .then(() => recarregarEmFundo())
      .catch((erro) => {
        aoFalhar(erro);
        return recarregarEmFundo();
      });
  }

  // ===== Carregamento =====
  async function carregarDados() {
    const [listaCadastros, listaTarefas, listaTiposTarefa] = await Promise.all([
      window.api.eap.cadastros(),
      window.api.eap.tarefas(),
      window.api.status.tarefas()
    ]);
    cadastros = Array.isArray(listaCadastros) ? listaCadastros : [];
    tarefas = Array.isArray(listaTarefas) ? listaTarefas : [];
    tiposTarefa = Array.isArray(listaTiposTarefa) ? listaTiposTarefa : [];

    // Mantém a seleção se a EAP ainda existe; senão seleciona a primeira.
    if (eapSelecionada != null && !cadastros.some(c => String(c.id_eap) === String(eapSelecionada))) {
      eapSelecionada = null;
    }
    if (eapSelecionada == null && cadastros.length) eapSelecionada = cadastros[0].id_eap;

    renderizarListaEaps();
    renderizarMontagem();
  }

  function cadastroSelecionado() {
    return cadastros.find(c => String(c.id_eap) === String(eapSelecionada)) || null;
  }

  function tarefasSelecionadas() {
    return tarefas
      .filter(t => String(t.eap) === String(eapSelecionada))
      .sort((a, b) =>
        (Number(a.id) || Number(a.id_tarefa) || 0) - (Number(b.id) || Number(b.id_tarefa) || 0)
      );
  }

  function identificadorAtividade(tarefa) {
    return String(tarefa.id != null && tarefa.id !== '' ? tarefa.id : tarefa.id_tarefa || '');
  }

  function nomeTipoTarefa(idTarefa) {
    const tipo = tiposTarefa.find(item => String(item.id) === String(idTarefa));
    return tipo ? (tipo.nome || '') : '';
  }

  // ===== Renderização =====
  function renderizarListaEaps() {
    const lista = el('eap-lista');
    const vazio = el('eap-lista-vazio');
    if (!lista) return;
    lista.replaceChildren();

    vazio.hidden = cadastros.length > 0;

    cadastros.forEach(cadastro => {
      const item = document.createElement('li');
      item.className = 'eap-lista-item' + (String(cadastro.id_eap) === String(eapSelecionada) ? ' ativo' : '');

      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'eap-lista-botao';
      botao.textContent = cadastro.nome;
      botao.title = 'Montar/visualizar ' + cadastro.nome;
      botao.addEventListener('click', () => {
        eapSelecionada = cadastro.id_eap;
        renderizarListaEaps();
        renderizarMontagem();
      });

      const editar = document.createElement('button');
      editar.type = 'button';
      editar.className = 'btn-acao editar';
      editar.title = 'Renomear ' + cadastro.nome;
      editar.setAttribute('aria-label', 'Renomear EAP ' + cadastro.nome);
      editar.innerHTML = window.Icones.svg('editar', 15);
      editar.addEventListener('click', () => abrirRenomearEap(cadastro));

      const excluir = document.createElement('button');
      excluir.type = 'button';
      excluir.className = 'btn-acao excluir';
      excluir.title = 'Excluir EAP ' + cadastro.nome;
      excluir.setAttribute('aria-label', 'Excluir EAP ' + cadastro.nome);
      excluir.innerHTML = window.Icones.svg('excluir', 15);
      excluir.addEventListener('click', () => {
        abrirConfirmacao({
          tipo: 'eap',
          id: cadastro.id_eap,
          nome: cadastro.nome,
          texto: 'Excluir a EAP "' + cadastro.nome + '"? Todas as suas atividades também serão excluídas.'
        });
      });

      item.append(botao, editar, excluir);
      lista.appendChild(item);
    });
  }

  function nomesPredecessoras(tarefa, tarefasDaEap) {
    const ids = String(tarefa.predecessoras || '').split(',').map(v => v.trim()).filter(Boolean);
    if (!ids.length) return '—';
    const nomes = ids.map(id => {
      const encontrada = tarefasDaEap.find(t => identificadorAtividade(t) === id);
      if (!encontrada) return '#' + id;
      const tipo = nomeTipoTarefa(encontrada.id_tarefa);
      const detalhe = encontrada.nome_tarefa || '';
      return '#' + encontrada.id_tarefa + ' ' + (detalhe || tipo);
    });
    return nomes.join(', ');
  }

  function renderizarMontagem() {
    const titulo = el('eap-titulo-principal');
    const wrapper = el('eap-tarefas-wrapper');
    const corpo = el('eap-tarefas-corpo');
    const vazio = el('eap-tarefas-vazio');
    const botaoAdd = el('btn-add-atividade');
    if (!titulo || !corpo) return;

    const cadastro = cadastroSelecionado();

    if (!cadastro) {
      titulo.textContent = 'Selecione uma EAP';
      wrapper.hidden = true;
      vazio.hidden = true;
      botaoAdd.hidden = true;
      return;
    }

    titulo.textContent = cadastro.nome;
    botaoAdd.hidden = false;

    const lista = tarefasSelecionadas();
    wrapper.hidden = lista.length === 0;
    vazio.hidden = lista.length > 0;
    corpo.replaceChildren();

    lista.forEach(tarefa => {
      const linha = document.createElement('tr');

      const celulaTipo = document.createElement('td');
      const idTag = document.createElement('span');
      idTag.className = 'eap-id-tarefa';
      idTag.textContent = '#' + tarefa.id_tarefa;
      const tipo = document.createElement('span');
      tipo.textContent = nomeTipoTarefa(tarefa.id_tarefa) || tarefa.tarefa || 'Tarefa #' + tarefa.id_tarefa;
      celulaTipo.append(idTag, ' ', tipo);

      const celulaNome = document.createElement('td');
      celulaNome.textContent = tarefa.nome_tarefa || '—';

      const celulaPrazo = document.createElement('td');
      celulaPrazo.className = 'eap-col-prazo';
      const prazo = String(tarefa.previa_prazos == null ? '' : tarefa.previa_prazos).trim();
      celulaPrazo.textContent = prazo !== '' ? prazo + (prazo === '1' ? ' dia' : ' dias') : '—';

      const celulaPred = document.createElement('td');
      celulaPred.textContent = nomesPredecessoras(tarefa, lista);

      const celulaAcoes = document.createElement('td');
      celulaAcoes.className = 'eap-col-acoes';
      const botaoEditar = document.createElement('button');
      botaoEditar.type = 'button';
      botaoEditar.className = 'btn-acao editar';
      botaoEditar.title = 'Editar atividade';
      botaoEditar.setAttribute('aria-label', 'Editar atividade ' + tarefa.nome_tarefa);
      botaoEditar.innerHTML = window.Icones.svg('editar', 15);
      botaoEditar.addEventListener('click', () => abrirEditarAtividade(tarefa));
      const botaoExcluir = document.createElement('button');
      botaoExcluir.type = 'button';
      botaoExcluir.className = 'btn-acao excluir';
      botaoExcluir.title = 'Remover atividade';
      botaoExcluir.setAttribute('aria-label', 'Remover atividade ' + tarefa.nome_tarefa);
      botaoExcluir.innerHTML = window.Icones.svg('excluir', 15);
      botaoExcluir.addEventListener('click', () => {
        abrirConfirmacao({
          tipo: 'tarefa',
          eap: tarefa.eap,
          idTarefa: identificadorAtividade(tarefa),
          nome: tarefa.nome_tarefa,
          texto: 'Remover a atividade "' + tarefa.nome_tarefa + '" desta EAP?'
        });
      });
      celulaAcoes.append(botaoEditar, botaoExcluir);

      linha.append(celulaTipo, celulaNome, celulaPrazo, celulaPred, celulaAcoes);
      corpo.appendChild(linha);
    });
  }

  // ===== Modais (abrir/fechar) =====
  function abrirModal(id) { const modal = el(id); if (modal) modal.classList.add('aberto'); }
  function fecharModal(id) { const modal = el(id); if (modal) modal.classList.remove('aberto'); }

  function abrirConfirmacao(dados) {
    exclusaoPendente = dados;
    el('modal-confirmar-exclusao-eap-texto').textContent = dados.texto;
    abrirModal('modal-confirmar-exclusao-eap');
  }

  // ===== Cadastro de EAP (título) =====
  let eapEmEdicao = null; // null = criando; objeto cadastro = renomeando

  function abrirCadastroEap() {
    eapEmEdicao = null;
    el('form-cadastro-eap').reset();
    el('erro-cadastro-eap').textContent = '';
    el('modal-cadastro-eap-titulo').textContent = 'Cadastrar EAP';
    el('btn-salvar-cadastro-eap').textContent = 'Salvar EAP';
    abrirModal('modal-cadastro-eap');
    el('eap-novo-nome').focus();
  }

  function abrirRenomearEap(cadastro) {
    eapEmEdicao = cadastro;
    el('form-cadastro-eap').reset();
    el('erro-cadastro-eap').textContent = '';
    el('modal-cadastro-eap-titulo').textContent = 'Renomear EAP';
    el('btn-salvar-cadastro-eap').textContent = 'Salvar alterações';
    el('eap-novo-nome').value = cadastro.nome || '';
    abrirModal('modal-cadastro-eap');
    el('eap-novo-nome').focus();
  }

  function configurarCadastroEap() {
    el('btn-cadastrar-eap').addEventListener('click', abrirCadastroEap);
    el('btn-fechar-cadastro-eap').addEventListener('click', () => fecharModal('modal-cadastro-eap'));
    el('btn-cancelar-cadastro-eap').addEventListener('click', () => fecharModal('modal-cadastro-eap'));

    el('form-cadastro-eap').addEventListener('submit', async (evento) => {
      evento.preventDefault();
      const nome = el('eap-novo-nome').value.trim();
      if (!nome) return;
      const botao = el('btn-salvar-cadastro-eap');
      botao.disabled = true;
      try {
        if (eapEmEdicao) {
          await window.api.eap.atualizarCadastro(eapEmEdicao.id_eap, { nome: nome });
          fecharModal('modal-cadastro-eap');
          toast('EAP renomeada para "' + nome + '".');
          if (String(eapSelecionada) === String(eapEmEdicao.id_eap)) eapSelecionada = eapEmEdicao.id_eap;
        } else {
          const criada = await window.api.eap.criarCadastro({ nome: nome });
          fecharModal('modal-cadastro-eap');
          toast('EAP "' + criada.nome + '" cadastrada.');
          eapSelecionada = criada.id_eap;
        }
        await carregarDados();
      } catch (erro) {
        el('erro-cadastro-eap').textContent = mensagemErro(erro);
      } finally {
        botao.disabled = false;
      }
    });
  }

  function configurarSugestaoIA() {
    if (!window.SugestaoIA) return;
    window.SugestaoIA.vincular({
      chave: 'nome-atividade',
      botao: 'btn-sugerir-nome-atividade',
      textoBotao: 'texto-btn-sugerir-nome-atividade',
      botaoUsar: 'btn-usar-sugestao-nome-atividade',
      campo: 'atividade-detalhe',
      status: 'status-sugestao-nome-atividade',
      sugestao: 'sugestao-nome-atividade',
      resultado: 'resultado-sugestao-nome-atividade',
      rotulo: 'Melhorar com IA',
      mensagemVazio: 'Digite o nome da tarefa antes de pedir uma sugestão.'
    });
    window.SugestaoIA.vincular({
      chave: 'nome-atividade-editar',
      botao: 'btn-sugerir-nome-atividade-editar',
      textoBotao: 'texto-btn-sugerir-nome-atividade-editar',
      botaoUsar: 'btn-usar-sugestao-nome-atividade-editar',
      campo: 'editar-atividade-detalhe',
      status: 'status-sugestao-nome-atividade-editar',
      sugestao: 'sugestao-nome-atividade-editar',
      resultado: 'resultado-sugestao-nome-atividade-editar',
      rotulo: 'Melhorar com IA',
      mensagemVazio: 'Digite o nome da tarefa antes de pedir uma sugestão.'
    });
  }

  // ===== Adicionar / editar atividade =====
  // Preenche um container de checkboxes com as atividades da EAP selecionada.
  // excluirId: atividade em edição (não pode ser predecessora de si mesma).
  // selecionadas: ids já marcados (modo edição).
  function renderizarOpcoesPredecessorasEm(containerId, vazioId, excluirId, selecionadas) {
    const container = el(containerId);
    const vazio = el(vazioId);
    if (!container) return;
    container.replaceChildren();

    const marcadas = new Set((selecionadas || []).map(valor => String(valor)));
    const lista = tarefasSelecionadas().filter(tarefa =>
      excluirId == null || identificadorAtividade(tarefa) !== String(excluirId)
    );
    if (vazio) vazio.hidden = lista.length > 0;

    lista.forEach(tarefa => {
      const rotulo = document.createElement('label');
      rotulo.className = 'eap-predecessora-opcao';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = identificadorAtividade(tarefa);
      checkbox.checked = marcadas.has(checkbox.value);

      const texto = document.createElement('span');
      const tipo = nomeTipoTarefa(tarefa.id_tarefa);
      texto.textContent = '#' + tarefa.id_tarefa + ' ' + (tarefa.nome_tarefa || tipo);

      rotulo.append(checkbox, texto);
      container.appendChild(rotulo);
    });
  }

  function renderizarOpcoesPredecessoras() {
    renderizarOpcoesPredecessorasEm('atividade-predecessoras-opcoes', 'atividade-predecessoras-vazio', null, []);
  }

  function renderizarOpcoesTarefaEm(selectId) {
    const select = el(selectId);
    if (!select) return;
    select.replaceChildren();

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Selecione uma tarefa';
    select.appendChild(placeholder);

    tiposTarefa
      .slice()
      .sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0))
      .forEach(tipo => {
        const option = document.createElement('option');
        option.value = String(tipo.id);
        option.textContent = tipo.nome || ('Tarefa #' + tipo.id);
        select.appendChild(option);
      });
  }

  function renderizarOpcoesTarefa() {
    renderizarOpcoesTarefaEm('atividade-nome');
  }

  // ===== Modal: editar atividade =====
  let atividadeEmEdicao = null;

  function abrirEditarAtividade(tarefa) {
    if (eapSelecionada == null) return;
    atividadeEmEdicao = tarefa;
    el('form-editar-atividade-eap').reset();
    el('erro-editar-atividade-eap').textContent = '';
    if (window.SugestaoIA) window.SugestaoIA.limpar('nome-atividade-editar');
    renderizarOpcoesTarefaEm('editar-atividade-tipo');
    renderizarOpcoesPredecessorasEm(
      'editar-atividade-predecessoras-opcoes',
      'editar-atividade-predecessoras-vazio',
      identificadorAtividade(tarefa),
      String(tarefa.predecessoras || '').split(',')
    );
    el('editar-atividade-tipo').value = String(tarefa.id_tarefa == null ? '' : tarefa.id_tarefa);
    el('editar-atividade-detalhe').value = tarefa.nome_tarefa || '';
    const prazo = String(tarefa.previa_prazos == null ? '' : tarefa.previa_prazos).trim();
    el('editar-atividade-prazo').value = prazo === '' ? '' : prazo;
    abrirModal('modal-editar-atividade-eap');
    el('editar-atividade-detalhe').focus();
  }

  function configurarEdicaoAtividade() {
    el('btn-fechar-editar-atividade-eap').addEventListener('click', () => fecharModal('modal-editar-atividade-eap'));
    el('btn-cancelar-editar-atividade-eap').addEventListener('click', () => fecharModal('modal-editar-atividade-eap'));

    el('form-editar-atividade-eap').addEventListener('submit', async (evento) => {
      evento.preventDefault();
      if (!atividadeEmEdicao || eapSelecionada == null) return;
      const idTarefa = el('editar-atividade-tipo').value.trim();
      if (!idTarefa) {
        el('erro-editar-atividade-eap').textContent = 'Selecione uma tarefa válida.';
        return;
      }
      const tipoSelecionado = tiposTarefa.find(tipo => String(tipo.id) === idTarefa);
      if (!tipoSelecionado) {
        el('erro-editar-atividade-eap').textContent = 'Selecione uma tarefa válida.';
        return;
      }
      const detalhe = el('editar-atividade-detalhe').value.trim();
      if (!detalhe) {
        el('erro-editar-atividade-eap').textContent = 'Informe o nome da tarefa.';
        return;
      }
      const prazo = el('editar-atividade-prazo').value;
      const predecessoras = [...el('editar-atividade-predecessoras-opcoes').querySelectorAll('input:checked')]
        .map(input => input.value);

      const botao = el('btn-salvar-editar-atividade-eap');
      botao.disabled = true;
      const alvo = atividadeEmEdicao;
      const dadosAnteriores = {
        id_tarefa: alvo.id_tarefa,
        nome_tarefa: alvo.nome_tarefa,
        previa_prazos: alvo.previa_prazos,
        predecessoras: alvo.predecessoras
      };
      // UI otimista: aplica na tabela local, fecha o modal e grava em segundo plano.
      const atualizadaLocal = Object.assign({}, alvo, {
        id_tarefa: idTarefa,
        nome_tarefa: detalhe,
        previa_prazos: prazo === '' ? '' : Number(prazo),
        predecessoras: predecessoras.join(',')
      });
      tarefas = tarefas.map(t => (t === alvo ? atualizadaLocal : t));
      renderizarMontagem();
      fecharModal('modal-editar-atividade-eap');
      botao.disabled = false;
      toast('Atividade "' + detalhe + '" atualizada com sucesso.');
      sincronizarEmFundo(
        window.api.eap.atualizarTarefa(eapSelecionada, identificadorAtividade(alvo), {
          id_tarefa: idTarefa,
          nome_tarefa: detalhe,
          previa_prazos: prazo === '' ? '' : Number(prazo),
          predecessoras: predecessoras.join(',')
        }),
        () => {
          // Reverte localmente (a recarga silenciosa consolida com a planilha).
          tarefas = tarefas.map(t => (t === atualizadaLocal ? Object.assign({}, alvo, dadosAnteriores) : t));
          renderizarMontagem();
          toast('Não foi possível salvar a alteração de "' + dadosAnteriores.nome_tarefa + '": a planilha manteve o valor anterior.', 'erro');
        }
      );
      atividadeEmEdicao = null;
    });
  }

  function configurarAtividade() {
    el('btn-add-atividade').addEventListener('click', () => {
      if (eapSelecionada == null) return;
      el('form-atividade-eap').reset();
      el('erro-atividade-eap').textContent = '';
      if (window.SugestaoIA) window.SugestaoIA.limpar('nome-atividade');
      renderizarOpcoesTarefa();
      renderizarOpcoesPredecessoras();
      abrirModal('modal-atividade-eap');
      el('atividade-nome').focus();
    });
    el('btn-fechar-atividade-eap').addEventListener('click', () => fecharModal('modal-atividade-eap'));
    el('btn-cancelar-atividade-eap').addEventListener('click', () => fecharModal('modal-atividade-eap'));

    el('form-atividade-eap').addEventListener('submit', async (evento) => {
      evento.preventDefault();
      const idTarefa = el('atividade-nome').value.trim();
      if (!idTarefa || eapSelecionada == null) return;
      const tipoSelecionado = tiposTarefa.find(tipo => String(tipo.id) === idTarefa);
      if (!tipoSelecionado) {
        el('erro-atividade-eap').textContent = 'Selecione uma tarefa válida.';
        return;
      }
      const detalhe = el('atividade-detalhe').value.trim();
      if (!detalhe) {
        el('erro-atividade-eap').textContent = 'Informe o nome da tarefa.';
        return;
      }
      const prazo = el('atividade-prazo').value;
      const predecessoras = [...el('atividade-predecessoras-opcoes').querySelectorAll('input:checked')]
        .map(input => input.value);

      const botao = el('btn-salvar-atividade-eap');
      botao.disabled = false;
      // UI otimista: exibe a atividade na hora e grava na planilha em segundo plano.
      const tarefaTemporaria = {
        id: idTemporario(),
        eap: eapSelecionada,
        id_tarefa: idTarefa,
        nome_tarefa: detalhe,
        previa_prazos: prazo === '' ? '' : Number(prazo),
        predecessoras: predecessoras.join(',')
      };
      tarefas = [...tarefas, tarefaTemporaria];
      renderizarMontagem();
      fecharModal('modal-atividade-eap');
      toast('Atividade "' + detalhe + '" cadastrada com sucesso.');
      sincronizarEmFundo(
        window.api.eap.criarTarefa({
          eap: eapSelecionada,
          id_tarefa: idTarefa,
          nome_tarefa: detalhe,
          previa_prazos: prazo === '' ? '' : Number(prazo),
          predecessoras: predecessoras.join(',')
        }),
        (erro) => {
          tarefas = tarefas.filter(t => t !== tarefaTemporaria);
          renderizarMontagem();
          toast('Não foi possível cadastrar a atividade "' + detalhe + '": ' + mensagemErro(erro), 'erro');
        }
      );
    });
  }

  // ===== Exclusão (EAP ou atividade) =====
  function configurarExclusao() {
    el('btn-fechar-confirmar-exclusao-eap').addEventListener('click', () => fecharModal('modal-confirmar-exclusao-eap'));
    el('btn-cancelar-exclusao-eap').addEventListener('click', () => fecharModal('modal-confirmar-exclusao-eap'));

    el('btn-confirmar-exclusao-eap').addEventListener('click', () => {
      if (!exclusaoPendente) return;
      const dados = exclusaoPendente;
      exclusaoPendente = null;
      fecharModal('modal-confirmar-exclusao-eap');

      if (dados.tipo === 'eap') {
        // Excluir a EAP inteira mexe em muitas linhas: mantém a espera pela
        // resposta e recarrega depois.
        const botao = el('btn-confirmar-exclusao-eap');
        botao.disabled = true;
        window.api.eap.excluirCadastro(dados.id)
          .then(() => {
            if (String(eapSelecionada) === String(dados.id)) eapSelecionada = null;
            toast('EAP "' + dados.nome + '" excluída com sucesso.');
          })
          .catch((erro) => toast(mensagemErro(erro), 'erro'))
          .finally(() => {
            botao.disabled = false;
            recarregarEmFundo();
          });
        return;
      }

      // Atividade: UI otimista — remove da tabela na hora e grava em segundo plano.
      const alvo = tarefas.find(t =>
        String(t.eap) === String(dados.eap) && identificadorAtividade(t) === String(dados.idTarefa)
      );
      tarefas = tarefas.filter(t => t !== alvo);
      renderizarMontagem();
      toast('Atividade "' + dados.nome + '" excluída com sucesso.');
      sincronizarEmFundo(
        window.api.eap.excluirTarefa(dados.eap, dados.idTarefa),
        () => {
          if (alvo) {
            tarefas = [...tarefas, alvo];
            renderizarMontagem();
          }
          toast('Não foi possível excluir a atividade "' + dados.nome + '": ela foi mantida na EAP.', 'erro');
        }
      );
    });
  }

  // ===== Inicialização =====
  document.addEventListener('DOMContentLoaded', () => {
    if (!el('eap-lista')) return; // página não é a de EAP
    configurarCadastroEap();
    configurarAtividade();
    configurarEdicaoAtividade();
    configurarExclusao();
    configurarSugestaoIA();

    const finalizarCarregamento = () => {
      const carregando = el('eap-carregando');
      const layout = el('eap-layout');
      if (carregando) carregando.hidden = true;
      if (layout) {
        layout.hidden = false;
        layout.setAttribute('aria-busy', 'false');
      }
    };

    carregarDados()
      .then(finalizarCarregamento)
      .catch(erro => {
        finalizarCarregamento();
        toast(mensagemErro(erro), 'erro');
        renderizarListaEaps();
        renderizarMontagem();
      });
  });
})();
