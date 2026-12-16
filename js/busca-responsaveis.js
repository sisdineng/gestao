(function (global) {
  function normalizarTexto(valor) {
    return String(valor || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function filtrarUsuarios(usuarios, termo, limite = 10) {
    const texto = normalizarTexto(termo);
    if (!texto) return [];

    return (Array.isArray(usuarios) ? usuarios : [])
      .filter(function (usuario) {
        const situacao = normalizarTexto(usuario.situacao || usuario.status || 'ATIVO');
        return situacao === 'ativo';
      })
      .filter(function (usuario) {
        const campos = [
          usuario.nome,
          usuario.nome_usuario,
          usuario.matricula,
          usuario.email,
          usuario.id,
          usuario.id_usuario
        ].map(normalizarTexto);
        return campos.some(function (campo) { return campo.includes(texto); });
      })
      .slice(0, limite);
  }

  const api = { filtrarUsuarios: filtrarUsuarios };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.BuscaResponsaveis = api;
})(typeof window !== 'undefined' ? window : globalThis);
