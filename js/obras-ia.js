const WEBHOOK_SUGESTAO_PROPOSTA = 'https://n8n.srv1633314.hstgr.cloud/webhook/Mensagem';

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

document.addEventListener('DOMContentLoaded', () => {
  const botao = document.getElementById('btn-sugerir-tipo-proposta');
  const textoBotao = document.getElementById('texto-btn-sugerir-tipo-proposta');
  const botaoUsarSugestao = document.getElementById('btn-usar-sugestao-tipo-proposta');
  const campo = document.getElementById('obra-tipo');
  const status = document.getElementById('status-sugestao-tipo-proposta');
  const sugestao = document.getElementById('sugestao-tipo-proposta');
  const resultado = document.getElementById('resultado-sugestao-tipo-proposta');
  if (!botao || !textoBotao || !botaoUsarSugestao || !campo || !status || !sugestao || !resultado) return;

  let textoSugestaoAtual = '';

  botaoUsarSugestao.addEventListener('click', () => {
    if (!textoSugestaoAtual) return;
    campo.value = textoSugestaoAtual;
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    status.textContent = 'Sugestão aplicada. Revise o texto antes de salvar.';
    campo.focus();
  });

  botao.addEventListener('click', async () => {
    const texto = campo.value.trim();
    if (!texto) {
      status.textContent = 'Digite o tipo de proposta antes de pedir uma sugestão.';
      campo.focus();
      return;
    }

    botao.disabled = true;
    textoBotao.textContent = 'Gerando sugestão...';
    resultado.hidden = true;
    textoSugestaoAtual = '';
    sugestao.textContent = '';
    status.textContent = 'Enviando para a IA...';

    try {
      const resposta = await fetch(WEBHOOK_SUGESTAO_PROPOSTA, {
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

      textoSugestaoAtual = textoSugestao;
      sugestao.textContent = `Sugestão da IA: ${textoSugestao}`;
      resultado.hidden = false;
      status.textContent = 'Sugestão recebida.';
    } catch (erro) {
      const mensagem = erro instanceof TypeError
        ? 'Falha de rede/CORS. Confirme a conexão e se o webhook de produção permite a origem desta página.'
        : erro.message;
      status.textContent = `Não foi possível gerar a sugestão: ${mensagem}`;
    } finally {
      botao.disabled = false;
      textoBotao.textContent = 'Gerar sugestão com IA';
    }
  });
});
