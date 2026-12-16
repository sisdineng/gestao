const test = require('node:test');
const assert = require('node:assert/strict');
const { resolverAcaoCartao } = require('../js/planner-click');

function criarElemento(dataset, pai) {
  return {
    dataset,
    pai,
    closest(selector) {
      let atual = this;
      while (atual) {
        if (selector === '[data-editar]' && atual.dataset.editar) return atual;
        if (selector === '[data-historico]' && atual.dataset.historico) return atual;
        atual = atual.pai;
      }
      return null;
    }
  };
}

test('resolve editar quando o clique ocorre no ícone dentro do botão', () => {
  const botao = criarElemento({ editar: '42' });
  const icone = criarElemento({}, botao);
  assert.deepEqual(resolverAcaoCartao(icone), { tipo: 'editar', id: '42' });
});

test('resolve histórico quando o clique ocorre no elemento filho', () => {
  const botao = criarElemento({ historico: '7' });
  const icone = criarElemento({}, botao);
  assert.deepEqual(resolverAcaoCartao(icone), { tipo: 'historico', id: '7' });
});
