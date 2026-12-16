# Implantação EAP — Como funciona hoje e como corrigir

> Documento de análise e plano de correção. **Correções aplicadas em 4.1 e 4.2 (a–d) —
> ver Seção 6.** Item 4.2(e) e as melhorias de 4.3 seguem pendentes.

---

## 0. Correções aplicadas (implementação)

| # | Correção | Arquivo / função | Status |
|---|---|---|---|
| 1 | GET `/api/eap` somente leitura: removida a regravação da coluna `predecessoras` (causa raiz) | `code.gs` — `sortedEapTarefas_` | ✅ Aplicada |
| 2 | Coluna `predecessoras` protegida com formato texto (`setNumberFormat('@')`) na leitura e na gravação | `code.gs` — `sortedEapTarefas_`, `appendEapRow_` | ✅ Aplicada |
| 3 | Migração única e idempotente do legado (`id_tarefa` → `id` interno), fora do GET | `code.gs` — `migrarPredecessorasLegadoEap()` | ✅ Aplicada |
| 4 | Predecessora desconhecida rejeitada com erro explícito (antes: descarte silencioso) | `code.gs` — `createEapTarefa_` | ✅ Aplicada |
| 5 | Referências órfãs limpas ao excluir atividade | `code.gs` — `removeEapTarefa_` | ✅ Aplicada |
| 6 | Aviso ao usuário quando vínculo da EAP não puder ser convertido na inserção | `js/planner.js` — `concluirAdicaoAtividadesEap` | ✅ Aplicada |
| 7 | Sincronização do cronograma independente de `cronogramaCarregado` | `js/planner.js` — `sincronizarCronograma` | ⏳ Pendente |

**Verificação realizada:** sintaxe validada (`node --check` em `code.gs`, `js/planner.js`,
`js/eap.js`); suíte existente `node --test tests/*.test.js` — 8/8 OK; simulação da lógica
confirmou: (1) id interno válido preservado onde antes era corrompido, (2) legado
`id_tarefa` convertido para id interno, (3) segunda execução da migração idempotente,
(4) predecessora desconhecida rejeitada com erro, (5) órfão removido na exclusão.

**Depois de implantar o `code.gs` atualizado, rodar UMA VEZ no editor do Apps Script:**
`migrarPredecessorasLegadoEap()` — converte os registros legados que sobreviveram e
corrige o que a normalização antiga não destruiu. Vínculos já corrompidos por ela
precisam de correção manual (ver 4.4, item 6).

---

## 1. Visão geral da arquitetura atual

A EAP (Estrutura Analítica do Projeto) vive em três lugares:

| Camada | Arquivo | Papel |
|---|---|---|
| Planilha (backend Apps Script) | `code.gs` | Abas `Cadastro_EAP` (títulos) e `EAP` (atividades); API REST |
| Tela de montagem | `pages/eap.html` + `js/eap.js` | Cadastrar EAPs, adicionar atividades com predecessoras |
| Consumo | `js/planner.js`, `js/cronograma.js` | Inserir as atividades da EAP como tarefas da obra e exibir vínculos |

### 1.1 Modelo de dados

**Aba `Cadastro_EAP`** — títulos das EAPs:

| id_eap | nome |
|---|---|
| 1 | Projetos de Rede |

**Aba `EAP`** — atividades de cada EAP:

| id | eap | id_tarefa | nome_tarefa | previa_prazos | predecessoras |
|---|---|---|---|---|---|
| 1 | 1 | 3 | Levantamento | 5 | |
| 2 | 1 | 5 | Projeto executivo | 10 | 1 |
| 3 | 1 | 1 | Aprovação | 2 | 2 |

**Atenção aos dois identificadores** — esta dualidade é o centro do problema:

- `id` — identificador **interno da atividade**, sequencial **por EAP** (1, 2, 3…), gerado em `createEapTarefa_` (`code.gs:767-806`). É ele que a coluna `predecessoras` referencia.
- `id_tarefa` — ID do **tipo de tarefa** no catálogo `status_tarefas` (ex.: 3 = "Levantamento"). Não identifica a atividade; várias atividades de EAPs diferentes podem ter o mesmo `id_tarefa`.

**Aba `tarefa_pred`** — vínculos reais entre tarefas do Planner:
`id`, `id_tarefa`, `id_predecessora`, `tipo` (II/IT/FI/FT), `latencia`.

### 1.2 Fluxo atual, ponta a ponta

```
[Tela EAP]                        [Planner]                              [Cronograma]
Adicionar atividade          Inserir tarefas pela EAP               Leitura dos vínculos
marca predecessoras   ──►    criar tarefas + converter       ──►    tarefa_pred → setas
(coluna predecessoras         ids internos → ids reais               do Gantt
 como CSV de ids internos)    grava em tarefa_pred
```

**Etapa 1 — Montagem da EAP (`js/eap.js`)**
1. `carregarDados()` busca `GET /api/eap/cadastros`, `GET /api/eap` e `status_tarefas`.
2. Botão “+ Adicionar atividade” abre o modal; as predecessoras são checkboxes das
   atividades **já existentes na mesma EAP** (`renderizarOpcoesPredecessoras`,
   `js/eap.js:280`), com valor = `id` interno.
3. `POST /api/eap` → `createEapTarefa_` (`code.gs:767`): valida as predecessoras contra
   os ids internos da EAP, gera o próximo `id` interno e grava o CSV na coluna
   `predecessoras`.

**Etapa 2 — Leitura da EAP (`sortedEapTarefas_`, `code.gs:617-687`)**
- A cada `GET /api/eap`, preenche a coluna `id` de linhas antigas sem id.
- **Executa uma “normalização” da coluna `predecessoras` e regrava o resultado na
  planilha** (detalhado na Seção 2 — é aqui que o relacionamento quebra).

**Etapa 3 — Inserção no Planner (`js/planner.js:1531-1797`)**
1. Botão da obra abre `modal-eap-atividades`. A seleção é **por EAP inteira**
   (checkbox no cabeçalho do grupo) — não é possível escolher atividades individuais.
2. `calcularDatasEapSelecionada` (`js/planner.js:1576`) calcula as datas encadeando as
   predecessoras: início = fim da predecessora + 1 dia. Se houver ciclo, aborta com
   “A EAP possui uma relação circular de predecessoras.”
3. `concluirAdicaoAtividadesEap` (`js/planner.js:1661`):
   - cria cada tarefa via `POST /tarefas` (datas previstas calculadas);
   - converte os ids internos da EAP → ids reais das tarefas criadas;
   - grava os vínculos em `tarefa_pred` via `salvarPredecessorasTarefa`
     (`js/planner.js:1391`), tipo fixo `termino-inicio`, latência 0;
   - sincroniza a aba Cronograma (coluna legado `predecessora`) via
     `sincronizarCronograma` (`js/planner.js:832`) — **somente se o cronograma já
     estiver carregado**, caso contrário aborta em silêncio.

**Etapa 4 — Exibição (`js/cronograma.js:26-115`)**
- Lê `tarefa_pred` e monta `predecessoras` / `predecessoraIds` por tarefa;
  o Gantt desenha as setas a partir desses vínculos.

---

### 1.3 IDs e a ordem de geração dos vínculos

Formatos de ID envolvidos:

| Onde | Formato | Exemplo | Quem gera |
|---|---|---|---|
| Atividade da EAP (`EAP!id`) | Sequencial por EAP | `1`, `2`, `3` | `createEapTarefa_` |
| Tarefa do Planner (`Tarefas!id_tarefa`) | 8 caracteres hex | `0c29e9a7` | `generateId_` no `POST /tarefas` |
| Registro de vínculo (`tarefa_pred!id`) | 8 caracteres hex | `928f447e` | `generateId_` no `POST /tarefa_pred` |

O `id` do registro em `tarefa_pred` é apenas o identificador da **linha**; o
relacionamento em si é dado pelo par `id_tarefa` + `id_predecessora`, ambos IDs reais
de tarefa (formato `0c29e9a7`).

Ordem correta da implantação via EAP (`concluirAdicaoAtividadesEap`, `js/planner.js:1661`):

```
Fase 1 — cria as tarefas primeiro (uma a uma, aguardando cada resposta):
  EAP id interno 1,2,3  →  POST /tarefas  →  IDs reais 0c29e9a7, 5f3a11bc, ...
                            (generateId_ gera o id_tarefa; a resposta substitui o id temporário)

Fase 2 — só depois cria os vínculos, já entre IDs reais:
  converte id interno 1 → 0c29e9a7 (usando o array das tarefas criadas na Fase 1)
  POST /tarefa_pred     →  linha 928f447e:  id_tarefa=5f3a11bc, id_predecessora=0c29e9a7
```

Pontos importantes dessa ordem:

- **A conversão do id interno da EAP para o ID real é o elo frágil**: ela lê a coluna
  `predecessoras` da aba EAP. Se essa coluna estiver corrompida (bug da Seção 2), a
  tarefa nasce com ID real válido, mas **sem linha em `tarefa_pred`** ou apontando para
  a tarefa errada — o `filter(Boolean)` descarta a conversão em silêncio.
- **Sem rollback**: se o `POST /tarefa_pred` falhar depois de as tarefas já criadas, as
  tarefas ficam órfãs (sem vínculo); não há desfazer.
- **Reinserção gera IDs novos**: inserir a mesma EAP em outra obra (ou de novo na mesma)
  gera IDs e vínculos novos a cada vez, sem conflito com os anteriores.

## 2. Defeito confirmado: a normalização destrói os relacionamentos

### 2.1 Onde está

`sortedEapTarefas_`, trecho da normalização (`code.gs:665-678`):

```js
if (indicePredecessoras != null) {
  const atualizadas = sheet.getDataRange().getValues();
  for (let linha = 1; linha < atualizadas.length; linha += 1) {
    const ids = String(row[indicePredecessoras] || '')
      .split(',').map(v => v.trim()).filter(Boolean);
    if (!ids.length) continue;
    const normalizados = ids.map(function(id) {
      const macro = eap + ':' + id;
      return macroParaId[macro] || id;        // ◄── defeito
    }).filter((id, i, todos) => todos.indexOf(id) === i);
    sheet.getRange(linha + 1, indicePredecessoras + 1)
      .setValue(normalizados.join(','));      // ◄── regrava na planilha
  }
}
```

`macroParaId` mapeia `eap:id_tarefa → id interno` (foi criado para migrar registros
legados que guardavam o `id_tarefa` em vez do `id` interno). O defeito: a conversão é
aplicada **a todo valor da coluna, sem distinguir id interno de id_tarefa** — e os dois
espaços de ids colidem o tempo todo, porque ambos são inteiros pequenos (1, 2, 3…).

### 2.2 Demonstração (simulação da lógica exata)

EAP 1 com três atividades:

| Atividade | id interno | id_tarefa | Predecessora gravada | Após “normalização” |
|---|---|---|---|---|
| Levantamento | 1 | 3 | — | — |
| Projeto executivo | 2 | 5 | `1` (Levantamento) | **`3` (Aprovação!)** |
| Aprovação | 3 | 1 | `2` (Projeto) | `2` |

A predecessora “1” de *Projeto executivo* foi reescrita para “3”, porque existe uma
atividade com `id_tarefa = 1` cujo `id` interno é 3. Consequências:

- *Projeto executivo* passa a depender de *Aprovação*, que depende de *Projeto
  executivo* → **relação circular**;
- o valor corrompido é **gravado de volta na planilha** (`setValue`), tornando o
  estrago permanente;
- isso roda **em todo `GET /api/eap`** — ou seja, toda vez que a tela EAP carrega ou o
  Planner abre o modal de EAP.

### 2.3 Sintomas observáveis

| Sintoma | Origem |
|---|---|
| Erro “A EAP possui uma relação circular de predecessoras.” ao inserir a EAP no Planner | `js/planner.js:1698` detecta o ciclo criado pela normalização |
| Datas e vínculos errados nas tarefas inseridas pela EAP | Predecessora apontando para a atividade errada |
| Coluna “Predecessoras” da tela EAP mostrando nomes trocados, ou vínculos que “mudam sozinhos” após recarregar | A regravação corrompe a planilha a cada leitura |
| Tarefas inseridas sem nenhum vínculo | Id corrompido não encontra a atividade e é descartado em silêncio (ver 3.2) |

---

## 3. Problemas secundários (mesmo fluxo)

### 3.1 Planilha pode converter o CSV em número

A coluna `predecessoras` é gravada com `setValue`/`appendRow` sem formatação de texto
(nenhuma chamada a `setNumberFormat('@')` no projeto). Em planilha com locale pt-BR,
um valor como `1,2` pode ser interpretado como o **número 1,2** (vírgula decimal),
destruindo a lista de vínculos. Recomenda-se formatar a coluna como texto e gravar com
prefixo seguro quando necessário.

### 3.2 Descarte silencioso de vínculos inválidos

- `createEapTarefa_` (`code.gs:789-791`) filtra predecessoras desconhecidas sem avisar o
  usuário: `filter(id => idsValidos.has(id) && id !== String(proximoId))`.
- No Planner, o mapeamento de ids internos → ids reais também descarta em silêncio
  (`filter(Boolean)`, `js/planner.js:1761`).

Vínculos perdidos não geram erro nem aviso — o relacionamento simplesmente não aparece.

### 3.3 Exclusão de atividade deixa referências órfãs

`removeEapTarefa_` (`code.gs:808-827`) apaga a linha da atividade, mas não remove as
referências a ela na coluna `predecessoras` das demais atividades da mesma EAP.

### 3.4 Sincronização do cronograma é condicional

`sincronizarCronograma` (`js/planner.js:832`) aborta em silêncio se
`cronogramaCarregado` for falso — a coluna legado `predecessora` da aba Cronograma pode
ficar desatualizada. (Os vínculos canônicos em `tarefa_pred` são gravados antes, então o
Gantt ainda os recebe; o risco é só de metadado legado dessincronizado.)

### 3.5 Seleção no Planner é por EAP inteira

O modal `modal-eap-atividades` só permite marcar EAPs completas (checkbox no cabeçalho do
grupo); não há checkboxes por atividade. Se a intenção é implantar apenas parte da EAP,
hoje não é possível sem cadastrar uma EAP nova.

---

## 4. Plano de correção proposto

### 4.1 Correção principal — parar de regravar `predecessoras` em GET (obrigatória)

**Objetivo:** `GET /api/eap` passa a ser somente leitura.

1. **Remover a regravação** do bloco `if (indicePredecessoras != null)` em
   `sortedEapTarefas_` (`code.gs:665-678`): nenhum `setValue` na coluna
   `predecessoras` durante leitura.
2. **Tornar a conversão de legado idempotente e explícita** — mover para uma função de
   migração única (`migrarPredecessorasLegado_`), executada sob `withLock_`, que:
   - converte para `id` interno **apenas** valores que não correspondem a nenhum `id`
     interno existente na EAP, mas correspondem a um `id_tarefa` da mesma EAP;
   - valores que já são ids internos válidos ficam intocados (resolve a colisão);
   - registra no log quantas linhas foram convertidas.
3. **Executar a migração uma única vez** (manual ou flag de controle), nunca em rotina
   de leitura.

> Alternativa mais simples (também aceitável): eliminar de vez o legado — normalizar a
> coluna uma única vez offline (na própria planilha) e assumir que `predecessoras`
> guarda **sempre** ids internos; validar isso em `createEapTarefa_` com erro explícito
> em vez de filtro silencioso.

### 4.2 Correções de robustez (recomendadas)

| # | Correção | Onde |
|---|---|---|
| a | Formatar a coluna `predecessoras` da aba `EAP` como **texto** (`setNumberFormat('@')`) ao criar/verificar a aba, e gravar o CSV preservando formato | `code.gs` — `ensureHeaders_` / `appendEapRow_` |
| b | Substituir o descarte silencioso por **erro explícito**: “Predecessora inválida: #X não existe nesta EAP.” | `createEapTarefa_` (`code.gs:789`) |
| c | Ao excluir atividade, **limpar referências órfãs**: remover o id apagado da coluna `predecessoras` das outras linhas da mesma EAP | `removeEapTarefa_` (`code.gs:808`) |
| d | No Planner, avisar (toast/erro) quando um vínculo da EAP não puder ser convertido para a tarefa criada, em vez de `filter(Boolean)` silencioso | `concluirAdicaoAtividadesEap` (`js/planner.js:1752-1764`) |
| e | Tornar a sincronização da coluna legado do Cronograma independente de `cronogramaCarregado`, ou remover o legado de vez (lendo só `tarefa_pred`) | `sincronizarCronograma` (`js/planner.js:832`) |

### 4.3 Melhorias opcionais (produto)

- Checkboxes por **atividade** no modal do Planner (hoje é por EAP inteira).
- Permitir escolher o **tipo de vínculo** (II/IT/FI/FT) e latência na tela EAP — hoje o
  insert do Planner fixa `termino-inicio` com latência 0.
- Detectar e reportar ciclos já na tela EAP (hoje o ciclo só aparece no Planner).

### 4.4 Ordem de execução e validação

1. **Backup da planilha** (a coluna `predecessoras` pode estar corrompida hoje).
2. Aplicar 4.1 (parar a regravação) e implantar o `code.gs` atualizado.
3. Rodar a migração única de legado e **auditar a coluna `predecessoras`**: nenhum id
   pode apontar para atividade inexistente na mesma EAP; não pode haver ciclo.
4. Aplicar 4.2 conforme prioridade (a e c primeiro — proteção de dados).
5. Validação ponta a ponta:
   - Montar EAP de teste com 3+ atividades encadeadas (A ← B ← C);
   - Recarregar a tela EAP 2–3 vezes e conferir que a coluna **não muda**;
   - Inserir a EAP em uma obra pelo Planner e conferir as datas (C começa após B, B após A);
   - Abrir o Cronograma e conferir as setas do Gantt;
   - Excluir a atividade do meio e conferir que a referência órfã sumiu.
6. Repassar a EAP real do usuário: corrigir manualmente os vínculos que a normalização
   já corrompeu (a correção não restaura o que foi perdido — só para de perder).

---

## 6. Edição da EAP cadastrada (implementada)

Nova funcionalidade adicionada junto com as correções da Seção 0:

**Renomear EAP (título)**
- Botão de lápis na lista "EAPs cadastradas" abre o mesmo modal de cadastro em modo
  edição (título "Renomear EAP");
- Backend: `PUT /api/eap/cadastros/{id}` → `updateEapCadastro_` (valida nome obrigatório
  e duplicidade, preserva o `id_eap` — atividades e vínculos não são afetados).

**Editar atividade (tipo, nome, prazo e predecessoras)**
- Botão de lápis em cada linha da tabela abre o modal "Editar atividade", pré-preenchido;
- As predecessoras excluem a própria atividade (não pode ser predecessora de si mesma)
  e vêm pré-marcadas conforme o CSV gravado;
- Backend: `PUT /api/eap/{eap}/tarefas/{id}` → `updateEapTarefa_`:
  - valida tipo contra `status_tarefas`, nome obrigatório;
  - valida predecessoras com as mesmas regras da criação (mesma EAP, sem a própria,
    **erro explícito** em caso de inválida) e grava com formato texto;
  - localiza a linha pelo id interno, com fallback ao `id_tarefa` para linhas antigas;
  - atualiza as células in place — **o `id` interno é preservado**, então vínculos já
    gravados (na EAP e nas tarefas criadas no Planner) continuam válidos.

**Cliente** (`js/api.js`): `eap.atualizarCadastro(id, dados)` e
`eap.atualizarTarefa(eap, idTarefa, dados)`.

**Cache estático**: versão do service worker elevada para `v42` (arquivos
`eap.html`, `eap.css`, `eap.js`, `api.js`, `planner.js` e o novo `sugestao-ia.js` alterados).

**Melhorar nome da tarefa com IA** (implementado)
- O botão "Melhorar com IA" (mesmo visual e webhook de obras) foi adicionado ao campo
  **Nome da tarefa** nos dois modais da EAP: adicionar atividade e editar atividade;
- Componente genérico novo em `js/sugestao-ia.js` (`window.SugestaoIA.vincular(...)`),
  reutilizando o CSS `obras-ia.css` e o mesmo webhook n8n de sugestão de texto;
- Fluxo: digite o nome → "Melhorar com IA" → a sugestão aparece em bloco próprio →
  "Usar sugestão" aplica no campo (respeitando o limite de 150 caracteres);
- O estado da sugestão é limpo ao reabrir cada modal (`SugestaoIA.limpar(chave)`).

**Resposta imediata (UI otimista) + notificação discreta** (implementado)
- Adicionar, editar e excluir **atividade** atualizam a tabela na hora (sem esperar o
  round-trip do Apps Script); a gravação na planilha acontece em segundo plano e uma
  recarga silenciosa reconcilia os IDs reais logo depois;
- Se a gravação falhar, a linha volta ao estado da planilha e um aviso discreto informa
  (ex.: “Não foi possível cadastrar a atividade X…”) — nada é perdido silenciosamente;
- A notificação de sucesso/erro virou uma **pill discreta** no canto inferior
  (fundo escuro translúcido, 3s, com fade) em vez do bloco verde antigo;
- Excluir a **EAP inteira** continua aguardando a resposta (operação em cascata),
  com a mesma notificação discreta;
- Implementação: `sincronizarEmFundo()`/`recarregarEmFundo()` em `js/eap.js`;
  CSS `.toast-eap` em `css/eap.css`; cache do service worker → `v43`.

**Visão em tabela no Planner + filtro de status** (implementado)
- Alternador **Cartões / Tabela** no cabeçalho do quadro do Planner (persistido em
  `localStorage`, chave `planner-visao`);
- A tabela mostra cada tarefa em colunas: Tarefa, Obra (quando "Todas as obras"), Tipo,
  Status, Prioridade, Responsável, Vencimento, Previsão término, % concluído (com barra),
  Predecessoras e Ações (histórico e editar);
- Novo filtro **Status** (À Iniciar / Em Andamento / Concluído), compartilhado pelas duas
  visões via `filtrarTarefasPlanner()` (refatoração dos filtros que estavam inline no
  `renderKanban`);
- Tabela ordenada por status → vencimento → nome; cliques de editar/histórico reutilizam
  o mesmo `PlannerClick` do Kanban;
- Arquivos: `pages/planner.html`, `js/planner.js`, `css/style.css`; cache do service
  worker → `v44`.

**Design dos status e prioridades** (implementado)
- Status de tarefa no Planner (Kanban e tabela) com identidade visual própria: pílula
  com ponto indicador, gradiente suave e borda na cor — **À Iniciar** cinza-azulado,
  **Em Andamento** azul (antes usava verde, confundindo com Concluído) e **Concluído** verde;
- Chips de prioridade com gradiente, borda e sombra (Alta vermelho, Média laranja,
  Baixa verde, Indefinida cinza);
- Na tabela, cada linha ganha uma **borda lateral** na cor da prioridade e a prioridade
  é exibida como chip (mesmo visual do cartão do Kanban);
- Tudo com variantes para **tema escuro**; escopo `.planner-pagina`, sem alterar a tela
  de obras; cache do service worker → `v45`.

**Alterar o tipo de uma atividade já implantada numa obra**: a edição muda somente a
EAP; tarefas já criadas no Planner não são afetadas (elas copiam a EAP no momento da
inserção). Para refletir mudanças, insira a EAP novamente ou edite as tarefas no Planner.

---

## 7. Resumo executivo

O mecanismo de gravação está correto (tela EAP → coluna `predecessoras` → Planner →
`tarefa_pred`). Quem destrói os relacionamentos é a **normalização automática dentro de
`sortedEapTarefas_` (`code.gs:665-678`)**: ela reinterpreta ids internos como
`id_tarefa`, reescreve os vínculos para as atividades erradas (gerando inclusive ciclos)
e regrava o resultado na planilha **a cada leitura**. A correção obrigatória é tornar o
GET somente leitura e isolar a migração de legado em uma rotina única e idempotente;
as demais correções eliminam os descartes silenciosos e protegem a coluna contra
conversão de tipo pela planilha.

## 8. Pasta da obra no servidor (tela Obras — implementada)

### O que foi feito

- **Campo "Pasta da obra no servidor"** no wizard do modal de obra (etapa 1,
  após "Data de cadastro"): o início do caminho é fixo (`\srv-ad\COMERCIAL\PROJETOS`,
  exibido como prefixo) e o usuário digita apenas a subpasta
  (ex.: `Cliente 2025\Projeto X`). Um preview mostra o caminho completo em tempo real.
- **Registro na planilha**: o caminho completo é gravado na coluna `caminho` da aba
  Obras (`createWork_` já inclui o campo; `updateWork_` repassa no PATCH de edição).
- **Botão "Abrir pasta"** na coluna de ações da tabela de obras — **sempre visível**
  (atenuado quando a obra não tem pasta; o clique avisa para cadastrar). No modal de
  detalhes: ícone junto ao campo "Pasta da obra" e botão de ação "Abrir pasta" no
  rodapé do modal (junto a Fechar / Avançar status).
- **Edição**: ao editar uma obra, o campo volta preenchido com o subcaminho
  (o sistema remove o prefixo fixo automaticamente).
- Service worker atualizado para **v46** (obras.html/obras.js/obras.css/icones.js).

### Como funciona a abertura da pasta

Navegadores **não abrem caminhos UNC** (`\servidor\...`) por clique — é bloqueio de
segurança do próprio navegador. A solução tem duas camadas:

1. **Protocolo local `pastaobra://`** (se instalado na máquina): o sistema dispara
   `pastaobra://srv-ad/COMERCIAL/...` e o script local
   (`apoio/abrir-pasta/abrir-pasta.bat`, instalado em `C:\DINENG\` + registro via
   `apoio/abrir-pasta/Instalar-Abrir-Pasta.reg` — ver `apoio/abrir-pasta/LEIA-ME.md`) converte de
   volta para `\srv-ad\...`, valida que o caminho começa com `\srv-ad\` e abre o
   Windows Explorer. Instalação: uma vez por máquina.
2. **Fallback sem instalação**: o caminho completo é copiado para a área de
   transferência e um aviso discreto orienta a colar no Explorer (`Win+E`).

### Regras do caminho

- Aceita subpasta com barras `/` ou `\` (normalizadas para `\`).
- Aceita também um caminho completo digitado direto (UNC fora da base ou letra de
  unidade `D:\...`).
- A pasta base sozinha (`\srv-ad\COMERCIAL\PROJETOS`) **não** é registrável — deve
  existir ao menos uma subpasta.
- Caracteres inválidos em nome de pasta (`< > : " | ? *`) são rejeitados com erro no
  formulário.
- Links `http(s)://` registrados abrem em nova aba (window.open).

### Limitações (esperadas)

- Só abre de fato **dentro da rede** que enxerga `\srv-ad`. Fora dela, o caminho
  copiado continua útil para quem está na rede, mas o Explorer não encontrará o servidor.
- Sem o protocolo instalado, o clique não abre o Explorer automaticamente — copia o
  caminho e avisa.

### Testes

- `node tests/teste-caminho-pasta.js` — 13 casos de normalização
  (montagem do caminho, ida e volta registro↔campo, prefixo UNC preservado, protocolo).
- Correção durante o desenvolvimento: `normalizarBarras` original colapsava `\` → `\`
  (destruía o prefixo UNC); corrigido para preservar o prefixo e colapsar repetições
  apenas no restante do caminho.
