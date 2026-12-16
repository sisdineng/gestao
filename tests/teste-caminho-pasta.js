// Teste temporário das funções de caminho da pasta de obra (obras.js) em Node.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'obras.js'), 'utf8');
const ctx = {
  document: {
    addEventListener() {},
    getElementById() { return null; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    createElement() { return { style: {}, setAttribute() {}, select() {} }; },
    body: { appendChild() {}, removeChild() {} },
  },
  window: {},
  navigator: {},
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  console,
};
vm.createContext(ctx);
vm.runInContext(code, ctx);

const B = String.fromCharCode(92); // uma barra invertida
const BASE = B + B + 'srv-ad' + B + 'COMERCIAL' + B + 'PROJETOS';

const casos = [
  ['', ''],
  ['Cliente 2025' + B + 'Projeto X', BASE + B + 'Cliente 2025' + B + 'Projeto X'],
  ['Cliente 2025/Projeto X', BASE + B + 'Cliente 2025' + B + 'Projeto X'],
  [B + 'Cliente', BASE + B + 'Cliente'],
  ['Cliente' + B, BASE + B + 'Cliente'],
  [BASE, ''],
  [BASE + B, ''],
  [B + B + 'srv-ad' + B + 'OUTRO' + B + 'Pasta', B + B + 'srv-ad' + B + 'OUTRO' + B + 'Pasta'],
  ['D:' + B + 'Local' + B + 'Pasta', 'D:' + B + 'Local' + B + 'Pasta'],
];

let erros = 0;
for (const [sub, esperado] of casos) {
  const obtido = ctx.montarCaminhoPasta(sub);
  if (obtido !== esperado) {
    erros++;
    console.log('FALHA montar:', JSON.stringify(sub), '->', JSON.stringify(obtido), '| esperado', JSON.stringify(esperado));
  }
}

// Ida e volta: caminho registrado -> subcaminho -> montar == caminho normalizado
// Obs.: a pasta base sozinha NÃO é registrável por design (montar(base) === ''),
// então os casos com a base pura são verificados separadamente abaixo.
const caminhos = [
  BASE + B + 'Cliente 2025' + B + 'Projeto X',
  B + B + 'srv-ad' + B + 'OUTRO' + B + 'Pasta',
  '',
];
for (const c of caminhos) {
  const volta = ctx.montarCaminhoPasta(ctx.subcaminhoPasta(c));
  const esperado = c.replace(/[\\/]+$/, '');
  if (volta !== esperado) {
    erros++;
    console.log('FALHA roundtrip:', JSON.stringify(c), '->', JSON.stringify(volta), '| esperado', JSON.stringify(esperado));
  }
}

// Base sozinha (ou com barras sobrando) não registra caminho
for (const c of [BASE, BASE + B]) {
  if (ctx.montarCaminhoPasta(c) !== '' || ctx.montarCaminhoPasta(ctx.subcaminhoPasta(c)) !== '') {
    erros++;
    console.log('FALHA base-sozinha:', JSON.stringify(c), 'deveria resultar em caminho vazio');
  }
}

// Protocolo
const url = ctx.caminhoParaUrlProtocolo(B + B + 'srv-ad' + B + 'COMERCIAL' + B + 'PROJETOS' + B + 'Cliente');
if (url !== 'pastaobra://srv-ad/COMERCIAL/PROJETOS/Cliente') {
  erros++;
  console.log('FALHA protocolo:', JSON.stringify(url));
}

// normalizarObra deve preservar o caminho da pasta (senão a UI nunca "vê" o caminho salvo)
const obraNormalizada = ctx.normalizarObra({
  id: 'abc123',
  caminho: BASE + B + 'Cliente 2025' + B + 'Projeto X',
});
if (obraNormalizada.caminho !== BASE + B + 'Cliente 2025' + B + 'Projeto X') {
  erros++;
  console.log('FALHA normalizarObra: caminho perdido ->', JSON.stringify(obraNormalizada.caminho));
}
if (ctx.normalizarObra({ id: 'x' }).caminho !== '') {
  erros++;
  console.log('FALHA normalizarObra: caminho ausente deveria vir como string vazia');
}

console.log(erros === 0 ? 'TODOS OS TESTES DE CAMINHO PASSARAM (' + (casos.length + caminhos.length + 1) + ' casos)' : erros + ' falha(s)');
process.exit(erros === 0 ? 0 : 1);
