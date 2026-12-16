const test = require('node:test');
const assert = require('node:assert/strict');
const { LoginTransition } = require('../js/login-transition');

function criarElemento(classes = []) {
  return {
    disabled: false,
    textContent: '',
    classList: {
      set: new Set(classes),
      add(valor) { this.set.add(valor); },
      remove(valor) { this.set.delete(valor); },
      contains(valor) { return this.set.has(valor); }
    }
  };
}

test('begin desabilita campos e marca o botão como carregando', () => {
  const usuario = criarElemento();
  const senha = criarElemento();
  const botao = criarElemento();
  const form = { elements: [usuario, senha, botao] };

  LoginTransition.begin(form, botao);

  assert.equal(usuario.disabled, true);
  assert.equal(senha.disabled, true);
  assert.equal(botao.disabled, true);
  assert.equal(botao.classList.contains('carregando'), true);
  assert.equal(botao.textContent, 'Entrando…');
});

test('success mostra estado concluído e reset restaura o formulário', () => {
  const usuario = criarElemento();
  const botao = criarElemento();
  const card = criarElemento();
  const form = { elements: [usuario, botao] };

  LoginTransition.success(card, botao);
  assert.equal(card.classList.contains('sucesso'), true);
  assert.equal(botao.classList.contains('sucesso'), true);
  assert.equal(botao.textContent, 'Acesso autorizado');

  LoginTransition.reset(form, botao, 'Entrar', card);
  assert.equal(usuario.disabled, false);
  assert.equal(botao.disabled, false);
  assert.equal(botao.textContent, 'Entrar');
  assert.equal(card.classList.contains('sucesso'), false);
});
