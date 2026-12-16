const test = require('node:test');
const assert = require('node:assert/strict');

let executarEtapasPlanner;
try {
  executarEtapasPlanner = require('../js/planner-loader');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

test('aguarda cada etapa e renderiza antes de iniciar a próxima', async () => {
  assert.equal(typeof executarEtapasPlanner, 'function', 'executor de etapas disponível');

  const eventos = [];
  let liberarPrimeiraEtapa;
  const primeiraEtapaPendente = new Promise((resolve) => {
    liberarPrimeiraEtapa = resolve;
  });

  const carregamento = executarEtapasPlanner([
    {
      carregar: [() => {
        eventos.push('primeira-leitura');
        return primeiraEtapaPendente;
      }],
      aposCarregar: (resultados) => {
        assert.deepEqual(resultados, [{ status: 'fulfilled', value: 'obras' }]);
        eventos.push('primeira-renderizacao');
      }
    },
    {
      carregar: [() => {
        eventos.push('segunda-leitura');
        return Promise.resolve('usuarios');
      }],
      aposCarregar: () => eventos.push('segunda-renderizacao')
    }
  ]);

  assert.deepEqual(eventos, ['primeira-leitura']);
  liberarPrimeiraEtapa('obras');
  await carregamento;

  assert.deepEqual(eventos, [
    'primeira-leitura',
    'primeira-renderizacao',
    'segunda-leitura',
    'segunda-renderizacao'
  ]);
});

test('continua para a próxima etapa e reporta falha da anterior', async () => {
  assert.equal(typeof executarEtapasPlanner, 'function', 'executor de etapas disponível');

  const erro = new Error('falha ao carregar obras');
  let iniciouEtapaSeguinte = false;

  await executarEtapasPlanner([
    {
      carregar: [() => Promise.reject(erro)],
      aposCarregar: (resultados) => {
        assert.equal(resultados[0].status, 'rejected');
        assert.equal(resultados[0].reason, erro);
      }
    },
    {
      carregar: [() => {
        iniciouEtapaSeguinte = true;
        return Promise.resolve();
      }],
      aposCarregar: () => {}
    }
  ]);

  assert.equal(iniciouEtapaSeguinte, true);
});
