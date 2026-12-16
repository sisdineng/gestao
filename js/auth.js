// =========================================================
// auth.js — Login, primeiro acesso e sessão.
// =========================================================

// Guarda: se o api.js não carregou, mostra erro claro em vez de "api is not defined"
if (typeof window.api === 'undefined') {
  console.error('ERRO: api.js não carregou. Verifique o caminho <script src="js/api.js"> e se o arquivo existe.');
  alert('Falha ao carregar a API. Verifique o console.');
}

// ===== Sessão =====
function salvarSessao(usuario) {
  sessionStorage.setItem('usuario', JSON.stringify(usuario));
}

function obterSessao() {
  const dados = sessionStorage.getItem('usuario');
  return dados ? JSON.parse(dados) : null;
}

// Protege páginas internas: sem sessão, volta pro login
function exigirLogin() {
  if (!obterSessao()) {
    window.location.href = '../index.html';
  }
}

// Valida a sessão no servidor (cookie httpOnly)
async function validarSessao() {
  try {
    const resp = await api.auth.me();
    if (!resp.success) sair();
  } catch {
    sair();
  }
}

function sair() {
  api.auth.logout().catch(() => {});
  sessionStorage.removeItem('usuario');
  window.location.href = '../index.html';
}

// ===== Tela de login (index.html) =====
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('form-login');
  const loginErro = document.getElementById('login-erro');

  function mostrarErro(el, msg) {
    if (el) { el.textContent = msg; el.style.display = 'block'; }
  }

  if (form) {
    const btn = form.querySelector('button[type="submit"]');
    const textoOriginalBtn = btn ? btn.textContent : '';
    const loginStatus = document.getElementById('login-status');

    // Estado "entrando": botão com spinner, evita duplo clique
    function iniciarCarregando() {
      if (!btn) return;
      if (window.LoginTransition) {
        window.LoginTransition.begin(form, btn);
      } else {
        btn.disabled = true;
        btn.classList.add('carregando');
        btn.textContent = 'Entrando…';
      }
      if (loginStatus) {
        loginStatus.textContent = 'Validando suas credenciais…';
        loginStatus.classList.add('visivel');
      }
    }

    function pararCarregando() {
      if (!btn) return;
      if (window.LoginTransition) {
        window.LoginTransition.reset(form, btn, textoOriginalBtn);
      } else {
        btn.disabled = false;
        btn.classList.remove('carregando');
        btn.textContent = textoOriginalBtn;
      }
      if (loginStatus) {
        loginStatus.textContent = '';
        loginStatus.classList.remove('visivel');
        loginStatus.classList.remove('sucesso');
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (btn && btn.disabled) return; // já está processando
      if (loginErro) loginErro.style.display = 'none';

      const email = document.getElementById('usuario').value.trim();
      const senha = document.getElementById('senha').value;
      iniciarCarregando();
      try {
        const resp = await api.auth.login(email, senha);
        if (!resp.success) {
          mostrarErro(loginErro, resp.erro || 'Erro no login');
          pararCarregando();
          return;
        }
        salvarSessao(resp.usuario);

        // Dispara prefetch das listas principais no Service Worker (não bloqueia navegação)
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'PREFETCH_LISTS' });
        }

        const card = document.querySelector('.login-card');
        if (window.LoginTransition) {
          window.LoginTransition.success(card, btn);
        }
        if (loginStatus) {
          loginStatus.textContent = 'Login confirmado';
          loginStatus.classList.add('visivel', 'sucesso');
        }
        if (card) {
          card.classList.add('saindo');
          await new Promise((r) => setTimeout(r, 500));
        }
        window.location.href = 'pages/dashboard.html';
      } catch (erro) {
        mostrarErro(loginErro, erro.message || 'Erro no login');
        pararCarregando();
      }
    });
  }
});
