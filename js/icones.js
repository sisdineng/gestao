// =========================================================
// icones.js — Biblioteca de ícones SVG inline (padrão da marca).
// Mesmo estilo de traço dos ícones do menu: stroke currentColor,
// cantos arredondados. Uso: Icones.svg('nome', tamanho).
// =========================================================

(function () {
  'use strict';

  const CAMINHOS = {
    // ===== Ações =====
    'info': '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line>',
    'pasta': '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>',
    'mais': '<line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line>',
    'editar': '<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path>',
    'excluir': '<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line>',
    'historico': '<path d="M1 4v6h6"></path><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path><polyline points="12 7 12 12 15 15"></polyline>',
    'fechar': '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>',
    'avancar': '<polygon points="5 4 15 12 5 20 5 4"></polygon><line x1="19" y1="5" x2="19" y2="19"></line>',
    'seta-baixo': '<line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline>',
    'relogio': '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>',
    'usuario': '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle>',
    'busca': '<circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>',

    // ===== Status de obra =====
    'cadastrada': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="12" y1="18" x2="12" y2="12"></line><line x1="9" y1="15" x2="15" y2="15"></line>',
    'elaboracao': '<path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>',
    'proposta': '<line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>',
    'cancelado': '<circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line>',
    'contrato': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line>',
    'encerrado': '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>',
    'analise': '<circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>',
    'pagamento': '<line x1="12" y1="1" x2="12" y2="23"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>',

    // ===== Prioridade (planner) =====
    'prio-alta': '<circle cx="12" cy="12" r="10" fill="currentColor"></circle>',
    'prio-media': '<circle cx="12" cy="12" r="7"></circle>',
    'prio-baixa': '<circle cx="12" cy="12" r="5"></circle>',
    'prio-indefinida': '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="4 4"></circle>',

    // ===== Ícones gerais do planner (mesmo estilo da tela obras) =====
    'obra': '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>',
    'concluido': '<polyline points="20 6 9 17 4 12"></polyline>',
    'iniciar': '<line x1="12" y1="2" x2="12" y2="22"></line><line x1="4" y1="12" x2="20" y2="12"></line>',
    'andamento': '<polygon points="12 2 2 7 12 12 2 17 12 22"></polygon><line x1="12" y1="12" x2="22" y2="12"></line>',
    'calendario': '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>',
    'previsao': '<line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>',
    'inicio': '<line x1="5" y1="19" x2="9" y2="15"></line><polyline points="2 6 9 3 16 6"></polyline>',
    'percentual': '<path d="M21 12a9 9 0 0 0-9-9 9 9 0 0 0-9 9 9 9 0 0 0 9 9 9 9 0 0 0 9-9"></path><line x1="12" y1="7" x2="12" y2="12"></line><line x1="12" y1="12" x2="15" y2="15"></line>',
    'predecessora': '<line x1="17" y1="12" x2="17" y2="22"></line><polyline points="18 6 12 2 6 6"></polyline><line x1="17" y1="12" x2="7" y2="12"></line>',
    'usuario': '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle>',

    // ===== Tipos de tarefa (planner) =====
    'campo': '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle>',
    'projeto': '<path d="M12 19l7-7 3 3-7 7-3-3z"></path><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"></path><path d="M2 2l7.586 7.586"></path><circle cx="11" cy="11" r="2"></circle>',
    'carrinho': '<circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>',
    'upload': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line>',
    'comissionamento': '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect><polyline points="9 14 11 16 15 12"></polyline>'
  };

  const ATRIBUTOS_PADRAO =
    'viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

  // Retorna o SVG como string HTML. Tamanho padrão: 16px.
  function svg(nome, tamanho) {
    const caminho = CAMINHOS[nome] || CAMINHOS['info'];
    const lado = Number(tamanho) || 16;
    return (
      '<svg class="icone-svg" ' + ATRIBUTOS_PADRAO +
      ' width="' + lado + '" height="' + lado + '">' + caminho + '</svg>'
    );
  }

  // Ícone de um status de obra pelo nome (aceita variações de acento/caixa)
  function svgStatus(nome, tamanho) {
    return svg(nomeStatus_(nome), tamanho);
  }

  function nomeStatus_(nome) {
    const chave = String(nome || '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const mapa = {
      'CADASTRADA': 'cadastrada',
      'ELABORACAO DA PROPOSTA': 'elaboracao',
      'PROPOSTA ENVIADA': 'proposta',
      'CANCELADO': 'cancelado',
      'CONTRATO EM ANDAMENTO': 'contrato',
      'CONTRATO ENCERRADO': 'encerrado',
      'ANALISE ENERGISA': 'analise',
      'AGUARDANDO PAGAMENTO': 'pagamento'
    };
    return mapa[chave] || 'contrato';
  }

  window.Icones = { svg: svg, svgStatus: svgStatus };
})();
