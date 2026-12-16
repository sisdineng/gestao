const test = require('node:test');
const assert = require('node:assert/strict');
const { filtrarUsuarios } = require('../js/busca-responsaveis');

test('busca responsável por nome, matrícula e e-mail sem distinguir acentos', () => {
  const usuarios = [
    { id: '1', nome: 'João Silva', matricula: '12345', email: 'joao@dineng.com', situacao: 'ATIVO' },
    { id: '2', nome: 'Maria Souza', matricula: '98765', email: 'maria@dineng.com', situacao: 'ATIVO' }
  ];

  assert.deepEqual(filtrarUsuarios(usuarios, 'joao'), [usuarios[0]]);
  assert.deepEqual(filtrarUsuarios(usuarios, '12345'), [usuarios[0]]);
  assert.deepEqual(filtrarUsuarios(usuarios, 'MARIA'), [usuarios[1]]);
  assert.deepEqual(filtrarUsuarios(usuarios, 'ativo'), []);
});
