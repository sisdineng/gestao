document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('form-cadastro-admin');
  const error = document.getElementById('cadastro-admin-erro');
  const submit = document.getElementById('btn-cadastrar-admin');

  form.addEventListener('submit', async event => {
    event.preventDefault();
    error.style.display = 'none';

    const senha = document.getElementById('senha-admin').value;
    const confirmacao = document.getElementById('confirmar-senha-admin').value;
    if (senha !== confirmacao) {
      error.textContent = 'As senhas não conferem.';
      error.style.display = 'block';
      return;
    }

    submit.disabled = true;
    try {
      const result = await window.api.auth.configurarAdministrador({
        codigo: document.getElementById('codigo-admin').value.trim().toUpperCase(),
        nome: document.getElementById('nome-admin').value.trim(),
        email: document.getElementById('email-admin').value.trim(),
        senha
      });
      sessionStorage.setItem('usuario', JSON.stringify(result.usuario));
      window.location.href = 'pages/dashboard.html';
    } catch (requestError) {
      error.textContent = requestError.message || 'Não foi possível criar o administrador.';
      error.style.display = 'block';
    } finally {
      submit.disabled = false;
    }
  });
});
