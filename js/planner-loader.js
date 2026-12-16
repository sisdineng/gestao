(function (global) {
  async function executarEtapasPlanner(etapas) {
    const resultadosEtapas = [];
    for (const etapa of etapas) {
      const resultados = await Promise.allSettled(etapa.carregar.map(function (carregar) {
        return carregar();
      }));
      resultadosEtapas.push(resultados);
      if (typeof etapa.aposCarregar === 'function') {
        await etapa.aposCarregar(resultados);
      }
    }
    return resultadosEtapas;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = executarEtapasPlanner;
  }
  global.executarEtapasPlanner = executarEtapasPlanner;
})(typeof window !== 'undefined' ? window : globalThis);
