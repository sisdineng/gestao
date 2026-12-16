# Implantação: Carregamento Progressivo do Planner

## Resumo do Problema

O Planner travava ao abrir a página, exibindo a mensagem **"A API demorou demais para responder. Tente novamente."** ou **"A API não respondeu após várias tentativas. Verifique a conexão e recarregue a página."** O quadro Kanban não aparecia porque a inicialização aguardava **seis leituras em paralelo** antes de renderizar qualquer coisa.

### Causa Raiz Identificada

1. **Timeout e repetição excessivos no cliente** (`api.js`):
   - Cada chamada tem timeout de **10 s** (`TEMPO_LIMITE_REQ_MS`)
   - Leituras fazem **até 3 tentativas** com backoff (600 ms + 1.200 ms)
   - Uma chamada que falha em todas as tentativas leva **~31,8 s**
   - Com 6 chamadas e fila serializada (1 por vez), o tempo total pode passar de **3 minutos**

2. **Serialização do cliente** (`api.js`):
   - `LIMITE_CONCORRENTES_APPS_SCRIPT = 1` — apenas uma requisição por vez por aba
   - O Planner dispara 2 chamadas por etapa; a etapa só termina quando **ambas** resolvem
   - Sem cache, a primeira etapa (obras + tarefas) pode levar ~1 minuto

3. **Apps Script não garante serialização de leituras**:
   - `LockService` só é usado em gravações específicas (`withLock_`)
   - O comentário no `api.js` assume serialização automática, mas o código não a implementa para GET

4. **Cache desalinhado**:
   - Cliente: TTL 30 s, janela stale 6 min
   - Servidor (`code.gs`): TTL 5 min (`CACHE_LISTA_TTL_SEGUNDOS = 300`)

---

## Solução Implementada: Carregamento em 3 Etapas

### Arquivos Alterados

| Arquivo | Mudança |
|---------|---------|
| `js/planner-loader.js` | Novo executor `executarEtapasPlanner(etapas)` — roda loaders de cada etapa com `Promise.allSettled`, aguarda `aposCarregar` e continua para a próxima etapa mesmo se houver falha |
| `js/planner.js` | Inicialização dividida em 3 etapas; falhas são exibidas no status sem remover o que já carregou; botão "Nova Tarefa" e ações de editar/arrastar ficam desabilitados até `plannerDadosFormularioProntos = true` |
| `pages/planner.html` | Status acessível (`#planner-carga-status` com `role="status"/"alert"`), botão "Nova Tarefa" inicia desabilitado, script `planner-loader.js` carregado antes de `planner.js` |
| `service-worker.js` | `planner-loader.js` adicionado ao precache |
| `tests/planner-loader.test.js` | 2 testes: ordem das etapas e continuação após rejeição |

### Fluxo das Etapas

| Etapa | Loaders | Renderização | Próxima etapa |
|-------|---------|--------------|---------------|
| 1 | `carregarObrasAndamento`, `carregarTarefas` | Lista de obras + Kanban | "tipos e responsáveis" |
| 2 | `carregarTiposTarefa`, `carregarResponsaveis` | Selects de responsável + refresh do Kanban | "cronograma e predecessoras" |
| 3 | `carregarCronogramaTarefas`, `carregarTarefaPred` | Disponibilidade de cronograma + refresh final | — (fim) |

**Comportamento em falha**: a etapa falha é registrada em `falhasCarregamentoPlanner`, o status mostra o erro e a mensagem "Continuando: próxima etapa", o quadro já renderizado permanece visível, e as ações de criação/edição continuam bloqueadas.

---

## Validação Realizada

```bash
# Testes unitários
node --test
# ✔ 7 testes passaram (incluindo 2 do planner-loader)

# Verificação de sintaxe
node --check js/planner.js js/planner-loader.js service-worker.js
# ✔ Sem erros

# Simulação no navegador (servidor estático local)
# - Quadro aparece após etapa 1
# - Falha simulada na etapa 3: quadro preservado, erro visível, botões bloqueados
```

---

## Pendências e Recomendações para Estabilizar

### 1. Ajustar Timeouts e Repetições (Prioridade Alta)

Em `api.js`, reduzir o tempo total de falha para que a primeira etapa apareça em segundos, não minutos:

```javascript
// api.js — valores sugeridos
const TEMPO_LIMITE_REQ_MS = 8000;        // era 10000
const TENTATIVAS_GET = 2;                // era 3 (1 inicial + 1 repetição)
const ESPERA_ENTRE_TENTATIVAS_MS = 400;  // era 600
const LIMITE_CONCORRENTES_APPS_SCRIPT = 2; // era 1 — permite 2 em paralelo
const INTERVALO_ENTRE_ENVIOS_MS = 150;   // era 250
```

**Impacto estimado**: uma chamada que falha totalmente cai de ~31,8 s para ~16,4 s; com 2 concorrentes, a primeira etapa (2 chamadas) termina em ~16 s no pior caso, em vez de ~1 min.

### 2. Alinhar TTL do Cache

```javascript
// api.js — alinhar com code.gs (5 min)
const CACHE_TTL_MS = 300000;      // era 30000 (30 s)
const CACHE_JANELA_STALE_MS = 3600000; // era 360000 (6 min) → 1 h
```

### 3. Usar Endpoint Consolidado `/planner/dados` (Opcional)

O `code.gs` já expõe `/api/planner/dados` que retorna **todas as 6 listas em uma execução**. Se a implantação do Apps Script estiver atualizada, o `api.js` já tenta esse lote primeiro (`window.api.lote.planner()`) e cai para chamadas individuais em caso de erro. Verificar se o endpoint está ativo e, se estiver, o carregamento progressivo pode ser simplificado para 1–2 chamadas.

### 4. Adicionar Lock Global no Apps Script para Leituras (Se Necessário)

Se houver contenção real no servidor, envolver `listCached_` com `withLock_` (já existe em `code.gs:1126`). Isso serializa leituras no lado do servidor, evitando que execuções paralelas do mesmo usuário se bloqueiem mutuamente na planilha.

### 5. Monitoramento

- Adicionar `console.time/timeEnd` nas etapas do Planner para medir tempo real em produção
- Logar `falhasCarregamentoPlanner` no console para diagnóstico pós-implantação

---

## Checklist de Implantação

- [ ] Aplicar ajustes de timeout/repetição/concorrência em `js/api.js`
- [ ] Alinhar TTL do cache em `js/api.js`
- [ ] Testar em ambiente de homologação com rede lenta simulada (DevTools → Network → Slow 3G)
- [ ] Verificar se endpoint `/planner/dados` responde; se sim, avaliar simplificação
- [ ] Implantar `js/planner-loader.js`, `js/planner.js`, `pages/planner.html`, `service-worker.js`
- [ ] Limpar cache do navegador / service worker do usuário final (ou incrementar versão do SW)
- [ ] Monitorar console por 24–48 h: zero ocorrências de "A API não respondeu após várias tentativas" na abertura do Planner

---

## Rollback

Caso a mudança cause regressão, basta restaurar os arquivos anteriores (o Git resolve para o diretório do usuário; não houve commit). Os arquivos modificados são:

```
js/planner-loader.js      (novo)
js/planner.js
pages/planner.html
service-worker.js
tests/planner-loader.test.js (novo)
```

---

## Observação Importante

A mensagem **"A API demorou demais para responder. Tente novamente."** é lançada **apenas para escritas** (método lógico ≠ GET) quando o timeout de 10 s estoura na primeira tentativa ([api.js:280](C:/Users/a.miranda.DINENG/Desktop/gestao_v2/js/api.js:280)). A abertura do Planner faz **apenas leituras (GET lógico)**, portanto essa mensagem **não deveria aparecer** no carregamento inicial. Se ainda aparecer, verificar no Network/Console qual chamada está usando método não-GET ou se há código implantado/cacheado diferente do analisado.