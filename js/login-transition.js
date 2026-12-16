(function (global) {
  function begin(form, button) {
    if (form && form.elements) {
      Array.from(form.elements).forEach(function (control) {
        control.disabled = true;
      });
    }
    if (button) {
      button.disabled = true;
      button.classList.add('carregando');
      button.textContent = 'Entrando…';
    }
  }

  function success(card, button) {
    if (card) card.classList.add('sucesso');
    if (button) {
      button.classList.remove('carregando');
      button.classList.add('sucesso');
      button.disabled = true;
      button.textContent = 'Acesso autorizado';
    }
  }

  function reset(form, button, originalButtonText, card) {
    if (form && form.elements) {
      Array.from(form.elements).forEach(function (control) {
        control.disabled = false;
      });
    }
    if (button) {
      button.disabled = false;
      button.classList.remove('carregando');
      button.classList.remove('sucesso');
      button.textContent = originalButtonText || 'Entrar';
    }
    if (!card && typeof document !== 'undefined' && document.querySelector) {
      card = document.querySelector('.login-card');
    }
    if (card) card.classList.remove('sucesso');
  }

  const LoginTransition = { begin: begin, success: success, reset: reset };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LoginTransition: LoginTransition };
  }
  global.LoginTransition = LoginTransition;
})(typeof window !== 'undefined' ? window : globalThis);
