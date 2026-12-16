# Carregamento progressivo do Planner

## Intenção

Reduzir o tempo de espera e a pressão simultânea na API ao abrir o Planner, exibindo o quadro assim que obras e tarefas estiverem disponíveis e carregando os dados complementares em etapas.

## Diagnóstico e escopo

Hoje a inicialização dispara seis leituras em paralelo e só renderiza a página depois que todas terminam. A mensagem exata “A API demorou demais para responder. Tente novamente.” é produzida pelo cliente para falhas em escritas não-GET; as seis chamadas da inicialização são GETs. O escopo desta mudança é distribuir as leituras iniciais e exibir o quadro antes, sem mascarar erros de escrita nem alterar seus timeouts.

## Abordagens consideradas

- **Sequencial, renderizar no fim:** reduz chamadas simultâneas, mas mantém a tela esperando todos os dados.
- **Progressiva (escolhida):** carregar em três etapas, com no máximo duas leituras simultâneas; renderizar o quadro após obras e tarefas, enriquecer após status e usuários, e atualizar os dados de execução/vínculos após cronograma e predecessoras. Foi escolhida para reduzir a espera percebida sem concentrar as seis leituras numa única rajada.

## Comportamento e limites

- Filtros, nomes de responsáveis, tipos, percentuais e predecessoras são atualizados conforme cada etapa termina.
- Evitar que ações de criação/edição sejam concluídas antes de os dados exigidos pelo formulário estarem prontos.
- Manter os endpoints individuais, cache, regras de negócio e formato visual existentes; não usar o endpoint consolidado pesado.
- Não alterar outros módulos ou corrigir a mensagem de timeout de escrita sem evidência de que ela pertence ao fluxo de abertura.

## Validação

Verificar que o quadro aparece após a primeira etapa, que os dados auxiliares são aplicados sem perder filtros/seleção e que as ações do formulário só ficam disponíveis quando seus dados estão carregados. Confirmar também que erros das etapas posteriores são visíveis e não deixam a tela permanentemente em estado de carregamento.
