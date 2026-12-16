(function (global) {
  function resolverAcaoCartao(target) {
    if (!target || typeof target.closest !== 'function') return null;

    const botaoEditar = target.closest('[data-editar]');
    if (botaoEditar) {
      return { tipo: 'editar', id: botaoEditar.dataset.editar };
    }

    const botaoHistorico = target.closest('[data-historico]');
    if (botaoHistorico) {
      return { tipo: 'historico', id: botaoHistorico.dataset.historico };
    }

    return null;
  }

  const PlannerClick = { resolverAcaoCartao: resolverAcaoCartao };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PlannerClick;
  }
  global.PlannerClick = PlannerClick;
})(typeof window !== 'undefined' ? window : globalThis);
