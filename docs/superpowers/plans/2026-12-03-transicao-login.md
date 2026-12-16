# Transicao de Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Melhorar o estado "Entrando" do login com bloqueio claro dos campos, feedback visual moderno e uma saída suave antes do redirecionamento.

**Architecture:** A tela continuara responsavel pela transicao visual em `js/auth.js`, `css/login.css` e `index.html`. Um pequeno modulo puro `js/login-transition.js` sera usado para centralizar os estados de carregamento e sucesso, permitindo testes sem abrir o navegador.

**Tech Stack:** HTML, CSS, JavaScript vanilla e Node.js `node:test`.

**Spec:** Short design approved by the user: complete transition, including disabled fields, spinner, success state, and smooth exit.

## Global Constraints

- Preserve the existing login flow and redirect to `pages/dashboard.html`.
- Keep the form accessible and responsive.
- Respect `prefers-reduced-motion`.
- Do not change authentication API calls or session storage behavior.

## Review Focus

- Double submit is blocked: test `beginLoading` and `isSubmitting`.
- Failure restores the editable form: test `reset` behavior in the DOM helper contract.
- Success remains visible briefly before navigation: test success state before redirect.
- Reduced motion is handled in CSS, not JavaScript.
- Small screens keep the card and status visible without overflow.

---

### Task 1: State Helper and Test

**Files:**
- Create: `js/login-transition.js`
- Create: `tests/login-transition.test.js`
- Modify: `js/auth.js`
- Modify: `css/login.css`
- Modify: `index.html`

**Interfaces:**
- `LoginTransition.begin(form, button, email, password)`: disables the form fields and submit button and adds `carregando`.
- `LoginTransition.success(card, button)`: disables form state, replaces the button content with a success message and adds `sucesso`.
- `LoginTransition.reset(form, button, originalButtonText)`: restores fields and button state.

- [ ] **Step 1: Write a failing test in `tests/login-transition.test.js`**

Test that `begin()` disables a submit button and inputs, test that `success()` marks the card and button as successful, and test that `reset()` restores the original button text and enables controls.

- [ ] **Step 2: Run `node --test tests/login-transition.test.js` and verify it fails because `LoginTransition` is not implemented**

Expected: module-not-found failure.

- [ ] **Step 3: Implement the pure DOM helper in `js/login-transition.js`**

Use CommonJS export and `window.LoginTransition` export. Keep DOM operations real and isolated from API behavior.

- [ ] **Step 4: Run `node --test tests/login-transition.test.js` and verify all tests pass**

- [ ] **Step 5: Integrate the helper into `js/auth.js`**

Block repeated submissions, call `begin` before authentication, call `success` after `resp.success`, wait 500 ms, then redirect. Call `reset` on failure or caught errors.

- [ ] **Step 6: Add the transition markup and styles**

Load `js/login-transition.js` before `auth.js`. Add a status area in the card and CSS for loading pulse, success check, card exit, and reduced-motion fallback.

- [ ] **Step 7: Run the complete Node test suite and syntax checks**

Run: `node --test && node --check js/auth.js && node --check js/login-transition.js`

Expected: 0 failures and no syntax errors.
