// =========================================================
// sugestao-ia.js — componente genérico do botão "Melhorar com IA".
// Envia o texto do campo para o webhook n8n e oferece a sugestão
// para aplicar no campo (mesmo fluxo do botão de obras).
// Uso:
//   window.SugestaoIA.vincular({
//     chave: 'nome-atividade',
//     botao: 'btn-sugerir-...', textoBotao: 'texto-btn-sugerir-...',
//     botaoUsar: 'btn-usar-sugestao-...', campo: 'id-do-campo',
//     status: 'status-sugestao-...', sugestao: 'sugestao-...',
//     resultado: 'resultado-sugestao-...',
//     rotulo: 'Melhorar com IA',      // rótulo do botão (padrão)
//     mensagemVazio: 'Digite ... antes de pedir uma sugestão.'
//   });
//   window.SugestaoIA.limpar('nome-atividade'); // ao reabrir o modal
// =========================================================

const WEBHOOK_SUGESTAO_TEXTO = 'https://n8n.srv1633314.hstgr.cloud/webhook/Mensagem';

(function (global) {
  'use strict';

  function extrairTextoSugestao(resposta) {
    if (typeof resposta === 'string') return resposta.trim();
    if (Array.isArray(resposta)) {
      for (const item of resposta) {
        const texto = extrairTextoSugestao(item);
        if (texto) return texto;
      }
      return '';
    }
    if (!resposta || typeof resposta !== 'object') return '';

    const campos = ['sugestao', 'suggestion', 'output', 'text', 'response', 'message', 'content', 'result', 'data'];
    for (const campo of campos) {
      if (Object.prototype.hasOwnProperty.call(resposta, campo)) {
        const texto = extrairTextoSugestao(resposta[campo]);
        if (texto) return texto;
      }
    }
    return '';
  }

  const instancias = {};

  function vincular(config) {
    const id = (valor) => (typeof valor === 'string' ? document.getElementById(valor) : valor);
    const botao = id(config.botao);
    const textoBotao = id(config.textoBotao);
    const botaoUsar = id(config.botaoUsar);
    const campo = id(config.campo);
    const status = id(config.status);
    const sugestao = id(config.sugestao);
    const resultado = id(config.resultado);
    if (!botao || !campo || !status || !sugestao || !resultado) return null;

    const rotulo = config.rotulo || 'Melhorar com IA';
    const mensagemVazio = config.mensagemVazio || 'Digite um texto antes de pedir uma sugestão.';
    const estado = { textoSugestaoAtual: '', gerando: false };

    function limpar() {
      estado.textoSugestaoAtual = '';
      sugestao.textContent = '';
      if (resultado) resultado.hidden = true;
      if (status) status.textContent = '';
    }

    if (botaoUsar) {
      botaoUsar.addEventListener('click', () => {
        if (!estado.textoSugestaoAtual) return;
        campo.value = campo.maxLength > 0
          ? estado.textoSugestaoAtual.slice(0, campo.maxLength)
          : estado.textoSugestaoAtual;
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        if (status) status.textContent = 'Sugestão aplicada. Revise o texto antes de salvar.';
        campo.focus();
      });
    }

    botao.addEventListener('click', async () => {
      if (estado.gerando) return;
      const texto = campo.value.trim();
      if (!texto) {
        status.textContent = mensagemVazio;
        campo.focus();
        return;
      }

      estado.gerando = true;
      botao.disabled = true;
      if (textoBotao) textoBotao.textContent = 'Gerando sugestão...';
      if (resultado) resultado.hidden = true;
      estado.textoSugestaoAtual = '';
      sugestao.textContent = '';
      status.textContent = 'Enviando para a IA...';

      try {
        const resposta = await fetch(WEBHOOK_SUGESTAO_TEXTO, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: new URLSearchParams({ texto })
        });
        const corpo = await resposta.text();
        if (!resposta.ok) {
          throw new Error(`O webhook respondeu com status ${resposta.status}${corpo ? `: ${corpo.slice(0, 200)}` : '.'}`);
        }

        let dados = corpo;
        try {
          dados = JSON.parse(corpo);
        } catch (erro) {
          // Respostas em texto simples também podem conter a sugestão.
        }
        const textoSugestao = extrairTextoSugestao(dados);
        if (!textoSugestao) {
          throw new Error('O webhook respondeu, mas não retornou uma sugestão em texto.');
        }

        estado.textoSugestaoAtual = textoSugestao;
        sugestao.textContent = `Sugestão da IA: ${textoSugestao}`;
        if (resultado) resultado.hidden = false;
        status.textContent = 'Sugestão recebida.';
      } catch (erro) {
        const mensagem = erro instanceof TypeError
          ? 'Falha de rede/CORS. Confirme a conexão e se o webhook de produção permite a origem desta página.'
          : erro.message;
        status.textContent = `Não foi possível gerar a sugestão: ${mensagem}`;
      } finally {
        estado.gerando = false;
        botao.disabled = false;
        if (textoBotao) textoBotao.textContent = rotulo;
      }
    });

    const instancia = { limpar: limpar, extrairTextoSugestao: extrairTextoSugestao };
    if (config.chave) instancias[config.chave] = instancia;
    return instancia;
  }

  function limpar(chave) {
    const instancia = instancias[chave];
    if (instancia) instancia.limpar();
  }

  global.SugestaoIA = { vincular: vincular, limpar: limpar, extrairTextoSugestao: extrairTextoSugestao };
})(typeof window !== 'undefined' ? window : globalThis);
