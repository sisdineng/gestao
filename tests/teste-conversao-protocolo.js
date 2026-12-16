// Teste da conversão pastaobra:// -> UNC (mesma lógica do abrir-pasta.ps1)
function converter(url) {
  let u = String(url).replace(/^\s*pastaobra:?\/*/, '');
  try { u = decodeURIComponent(u); } catch (e) {}
  u = u.replace(/\//g, '\\');
  u = u.replace(/\\{2,}/g, '\\');
  if (!u.startsWith('\\\\')) u = '\\\\' + u;
  u = u.replace(/\\+$/, '');
  return u;
}
const B = '\\';
const BASE = B + B + 'srv-ad' + B + 'COMERCIAL' + B + 'PROJETOS';
const casos = [
  ['pastaobra://srv-ad/COMERCIAL/PROJETOS/Cliente%202025/Projeto%20X', BASE + B + 'Cliente 2025' + B + 'Projeto X'],
  ['pastaobra://srv-ad/COMERCIAL/PROJETOS/Constru%C3%A7%C3%A3o%20Reforma', BASE + B + 'Construção Reforma'],
  ['pastaobra://srv-ad/COMERCIAL/PROJETOS', BASE],
  ['pastaobra://srv-ad/COMERCIAL/PROJETOS/', BASE],
  ['pastaobra://srv-ad/COMERCIAL/PROJETOS/A&B', BASE + B + 'A&B'],
];
let erros = 0;
for (const [ent, esp] of casos) {
  const obt = converter(ent);
  if (obt !== esp) { erros++; console.log('FALHA', JSON.stringify(ent), '->', JSON.stringify(obt), '| esperado', JSON.stringify(esp)); }
}
// validação de segurança
const valido = (u) => /^\\\\srv-ad\\/.test(converter(u));
if (valido('pastaobra://OUTRO/Pasta')) { erros++; console.log('FALHA: caminho fora da base passou na validação'); }
if (!valido('pastaobra://srv-ad/X')) { erros++; console.log('FALHA: caminho válido da base foi negado'); }
console.log(erros === 0 ? 'CONVERSAO OK (' + casos.length + ' casos + validação)' : erros + ' falha(s)');
process.exit(erros ? 1 : 0);
