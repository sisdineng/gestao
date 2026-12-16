// charts.js — desenho de gráficos em canvas puro (sem bibliotecas),
// com animação de entrada, suporte a telas de alta densidade (DPR)
// e cores que acompanham o tema claro/escuro.

(function () {
  'use strict';

  // Lê uma variável CSS do tema atual (ex.: --cor-texto)
  function corCss(nome, padrao) {
    const v = getComputedStyle(document.body).getPropertyValue(nome).trim();
    return v || padrao;
  }

  // Prepara o canvas: dimensão física x DPR e limpa a área
  function prepararCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const largura = canvas.clientWidth || 600;
    const altura = canvas.clientHeight || 280;
    canvas.width = Math.round(largura * dpr);
    canvas.height = Math.round(altura * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, largura, altura);
    return { ctx: ctx, largura: largura, altura: altura };
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  // Anima de 0 a 1 em `duracao` ms, chamando passo(progresso) a quadro
  function animar(duracao, passo) {
    const inicio = performance.now();
    function quadro(agora) {
      const t = duracao <= 0 ? 1 : Math.min(1, (agora - inicio) / duracao);
      passo(easeOutCubic(t));
      if (t < 1) requestAnimationFrame(quadro);
    }
    requestAnimationFrame(quadro);
  }

  function textoTruncado(ctx, texto, larguraMax) {
    if (ctx.measureText(texto).width <= larguraMax) return texto;
    while (texto.length > 3 && ctx.measureText(texto + '…').width > larguraMax) {
      texto = texto.slice(0, -1);
    }
    return texto + '…';
  }

  // ====================================================================
  // Barras horizontais
  // itens: [{ rotulo, valor, cor }]
  // opcoes: { formatarValor(valor), duracao }
  // ====================================================================
  function barrasHorizontais(canvas, itens, opcoes) {
    opcoes = opcoes || {};
    if (!canvas || !itens || !itens.length) return;

    const formatarValor = opcoes.formatarValor || function (v) { return String(v); };
    const corTexto = corCss('--cor-texto', '#1f2937');
    const corSuave = corCss('--cor-texto-suave', '#6b7280');
    const corTrilha = corCss('--cor-borda', '#e5e7eb');
    const duracao = opcoes.duracao === undefined ? 700 : opcoes.duracao;

    const area = prepararCanvas(canvas);
    const ctx = area.ctx;
    const W = area.largura;
    const H = area.altura;

    // Mede o rótulo mais largo para reservar a coluna de legendas
    ctx.font = '600 12px ' + getComputedStyle(document.body).fontFamily;
    let largRotulo = 0;
    itens.forEach(function (item) {
      largRotulo = Math.max(largRotulo, ctx.measureText(String(item.rotulo)).width);
    });
    largRotulo = Math.min(largRotulo + 16, W * 0.4);

    const padDir = 44;
    const largUtil = Math.max(40, W - largRotulo - padDir);
    const alturaUtil = H - 8;
    const altLinha = alturaUtil / itens.length;
    const altBarra = Math.max(10, Math.min(24, altLinha - 10));
    const maxValor = Math.max.apply(null, itens.map(function (i) { return i.valor; })) || 1;

    function desenhar(progresso) {
      ctx.clearRect(0, 0, W, H);
      itens.forEach(function (item, i) {
        const y = 4 + i * altLinha + (altLinha - altBarra) / 2;
        const cor = item.cor || '#95a5a6';

        // Trilha da barra
        ctx.fillStyle = corTrilha;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(largRotulo, y, largUtil, altBarra, 6);
        else ctx.rect(largRotulo, y, largUtil, altBarra);
        ctx.fill();
        ctx.globalAlpha = 1;

        // Barra animada
        const comprimento = Math.max(4, (item.valor / maxValor) * largUtil * progresso);
        ctx.fillStyle = cor;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(largRotulo, y, comprimento, altBarra, 6);
        else ctx.rect(largRotulo, y, comprimento, altBarra);
        ctx.fill();

        // Rótulo
        ctx.fillStyle = corTexto;
        ctx.font = '600 12px ' + getComputedStyle(document.body).fontFamily;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(textoTruncado(ctx, String(item.rotulo), largRotulo - 16), largRotulo - 8, y + altBarra / 2);

        // Valor ao final da barra
        if (progresso > 0.15) {
          ctx.globalAlpha = Math.min(1, (progresso - 0.15) / 0.3);
          ctx.fillStyle = corSuave;
          ctx.font = '700 12px ' + getComputedStyle(document.body).fontFamily;
          ctx.textAlign = 'left';
          ctx.fillText(formatarValor(item.valor), largRotulo + comprimento + 8, y + altBarra / 2);
          ctx.globalAlpha = 1;
        }
      });
    }

    animar(duracao, desenhar);
  }

  // ====================================================================
  // Rosca (donut) com legenda ao lado
  // itens: [{ rotulo, valor, cor }]
  // opcoes: { rotuloCentro, duracao }
  // ====================================================================
  function rosca(canvas, itens, opcoes) {
    opcoes = opcoes || {};
    if (!canvas || !itens || !itens.length) return;

    const corTexto = corCss('--cor-texto', '#1f2937');
    const corSuave = corCss('--cor-texto-suave', '#6b7280');
    const duracao = opcoes.duracao === undefined ? 800 : opcoes.duracao;
    const total = itens.reduce(function (s, i) { return s + i.valor; }, 0);
    if (!total) return;

    const area = prepararCanvas(canvas);
    const ctx = area.ctx;
    const W = area.largura;
    const H = area.altura;

    const raio = Math.min(H / 2 - 14, 92);
    const cx = Math.min(raio + 24, W * 0.32);
    const cy = H / 2;
    const espessura = Math.max(18, raio * 0.42);

    // Legenda à direita
    ctx.font = '500 12px ' + getComputedStyle(document.body).fontFamily;
    let largLegenda = 0;
    itens.forEach(function (item) {
      const texto = item.rotulo + '  (' + item.valor + ')';
      largLegenda = Math.max(largLegenda, ctx.measureText(texto).width);
    });
    largLegenda += 26;

    const legendaX = Math.min(W - largLegenda - 8, cx + raio + 28);
    const altLinhaLegenda = Math.min(26, (H - 16) / itens.length);
    const legendaY0 = H / 2 - ((itens.length - 1) * altLinhaLegenda) / 2;

    // Ângulo inicial de cada fatia
    let acumulado = 0;
    const fatias = itens.map(function (item) {
      const inicio = (acumulado / total) * Math.PI * 2 - Math.PI / 2;
      acumulado += item.valor;
      return {
        item: item,
        inicio: inicio,
        fim: (acumulado / total) * Math.PI * 2 - Math.PI / 2
      };
    });

    function desenhar(progresso) {
      ctx.clearRect(0, 0, W, H);

      // Trilha
      ctx.beginPath();
      ctx.arc(cx, cy, raio - espessura / 2, 0, Math.PI * 2);
      ctx.strokeStyle = corCss('--cor-borda', '#e5e7eb');
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = espessura;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Fatias animadas
      fatias.forEach(function (fatia) {
        const fim = fatia.inicio + (fatia.fim - fatia.inicio) * progresso;
        if (fim <= fatia.inicio) return;
        ctx.beginPath();
        ctx.arc(cx, cy, raio - espessura / 2, fatia.inicio, fim);
        ctx.strokeStyle = fatia.item.cor || '#95a5a6';
        ctx.lineWidth = espessura;
        ctx.lineCap = 'butt';
        ctx.stroke();
      });

      // Total no centro
      ctx.fillStyle = corTexto;
      ctx.font = '700 ' + Math.round(raio * 0.38) + 'px ' + getComputedStyle(document.body).fontFamily;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.round(total * progresso)), cx, cy - 4);
      ctx.fillStyle = corSuave;
      ctx.font = '600 ' + Math.round(raio * 0.16) + 'px ' + getComputedStyle(document.body).fontFamily;
      ctx.fillText(opcoes.rotuloCentro || 'total', cx, cy + raio * 0.22);

      // Legenda
      itens.forEach(function (item, i) {
        const y = legendaY0 + i * altLinhaLegenda;

        ctx.globalAlpha = progresso;
        ctx.fillStyle = item.cor || '#95a5a6';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(legendaX, y - 5, 12, 12, 3);
        else ctx.rect(legendaX, y - 5, 12, 12);
        ctx.fill();

        ctx.fillStyle = corTexto;
        ctx.font = '500 12px ' + getComputedStyle(document.body).fontFamily;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(textoTruncado(ctx, String(item.rotulo), largLegenda - 46), legendaX + 18, y);
        ctx.fillStyle = corSuave;
        ctx.font = '700 12px ' + getComputedStyle(document.body).fontFamily;
        ctx.fillText(String(item.valor), legendaX + largLegenda - 28, y);
        ctx.globalAlpha = 1;
      });
    }

    animar(duracao, desenhar);
  }

  // API global
  window.Graficos = {
    barrasHorizontais: barrasHorizontais,
    rosca: rosca
  };
})();
