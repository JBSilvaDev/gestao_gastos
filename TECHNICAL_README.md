# Documentação Técnica — Inteligência de Bolso

Aplicativo mobile de gestão de gastos desenvolvido com **Capacitor** (`@capacitor/core` e `@capacitor/android` v9.2.0, `@aparajita/capacitor-biometric-auth` v10.0.0, `@capgo/capacitor-social-login` v7.5.0), HTML5, JavaScript (ES6+), CSS3 e **Chart.js** no frontend, integrado com a **API v4 do Google Sheets** como banco de dados em nuvem.

---

## 1. Arquitetura & Fluxo de Dados

```mermaid
flowchart TD
    A[Usuário / Dispositivo] -->|Login Google OAuth / SocialLogin| B[GSI / BiometricAuthNative]
    B -->|Access Token| C[App Web / Capacitor www/]
    C -->|GET / PUT / POST| D[Google Sheets API v4]
    D -->|Persistência em Nuvem| E[(Aba Base_Dados)]
    D -->|Itens Filhos / Parcelas| E2[(Aba Extrato_Cartao)]

    subgraph App Front-end
        C --> F[Gerenciador de Estado local]
        F --> G[Renderizador de UI - Dashboard / Transações / Sobre]
        F --> H[Replicação Base e Extrato de Cartão]
        F --> I[Módulo de Pagamentos / Quitação / Parcial]
        F --> J[Assistente de IA & Insights 12m - js/ai/]
    end

    J -->|Busca Chaves| K[(Aba API_Keys)]
    J -->|Fallback de Modelos + Chaves| L[Google Gemini API]
    L -->|JSON Estruturado| J
    J -->|insert / update / add_to_existing / deactivate| D
```

---

## 2. Estrutura de Arquivos

- `www/`: código-fonte web do aplicativo (`webDir` do Capacitor).
  - `www/index.html`: layout responsivo, modais, navegação por abas (Dashboard, Transações, Formulário, IA, Sobre) e scripts CDN (Google GSI, Chart.js 4.4.7).
  - `www/js/`: módulos JavaScript do aplicativo carregados em escopo global via `<script>` sequencial (sem bundler):
    - `config.js`: constantes globais, chaves de `localStorage`, estado compartilhado e referências do DOM.
    - `utils.js`: formatação BRL, datas, períodos, categorias, status e helpers de parcelas/extratos.
    - `charts.js`: gráfico de pizza 3D interativo, Chart.js, resumo financeiro e modal de detalhes por categoria.
    - `sheets.js`: integração com Google Sheets API v4 (`Base_Dados` e `Extrato_Cartao`) e replicação automática de recorrências/parcelas.
    - `transactions.js`: listagem de transações, formulário de cadastro/edição, quitação/pagamento parcial e modal de extrato do cartão.
    - `ui.js`: navegação por abas, tema claro/escuro, modo privacidade, gestos mobile, modal de planilha, tela Sobre e proteção de duplo clique.
    - `auth.js`: autenticação Google OAuth (GSI web e `SocialLogin` nativo), biometria (`BiometricAuthNative`) e bootstrap no `load`.
  - `www/js/ai/`: módulo de inteligência artificial financeira (chat multimodal + insights da tela inicial com projeção de 12 meses):
    - `config.js`: visibilidade da aba IA, lista de modelos Gemini, ordenação de chaves (`API_Keys`) e persistência/TTL do chat.
    - `gemini.js`: construção de contexto financeiro, system prompt e cliente Gemini JSON com fallback entre modelos e chaves.
    - `actions.js`: executor de ações estruturadas na planilha (`insert`, `update`, `add_to_existing`, `deactivate`).
    - `chat-ui.js`: renderizador Markdown, player de áudio estilo WhatsApp, gravação, reenvio e modal de chave de API.
    - `insights.js`: projeção de 12 meses e renderização dos cards de insights na tela inicial.
  - `www/css/`: folhas de estilo modulares carregadas no `index.html`:
    - `base.css`: tokens de tema (`:root` e `[data-theme="dark"]`), reset, login, topbar e layout base.
    - `dashboard.css`: hero card de saldo, gráficos e cards de seção.
    - `transactions.css`: formulário, lista de transações, barra inferior e modais de pagamento/extrato.
    - `ai.css`: chat do Assistente IA, player de áudio e tela Sobre.
  - `www/icon.svg`: ícone vetorial base utilizado como favicon web e como origem na geração dos ícones Android no CI.
- `android/`: projeto nativo Android gerado e sincronizado pelo Capacitor.
  - `app/src/main/java/.../SecureSessionStoragePlugin.java`: guarda a sessão Google cifrada com AES/GCM e chave não exportável do Android Keystore.
  - `app/src/main/res/xml/backup_rules.xml` e `data_extraction_rules.xml`: excluem o arquivo de sessão dos backups e transferências entre aparelhos.
- `capacitor.config.json`: configurações do Capacitor (`appId: com.inteligenciadebolso.app`, `appName: Inteligência de Bolso`).
- `.github/workflows/build-apk.yml`: pipeline CI/CD de build e assinatura do APK Release Android via GitHub Actions, com geração de ícones, upload em Artifacts e publicação automática na aba **Releases** (`inteligencia-de-bolso.apk`).
- `EXTRAS_MD/`: guias auxiliares de infraestrutura:
  - `GOOGLE_CLOUD_OAUTH.md`: guia de configuração do projeto Google Cloud Console e escopos OAuth.
  - `KEYSTORE_GUIDE.md`: guia para geração e assinatura de Keystore Android para distribuição (incluindo as secrets do GitHub Actions).
  - `FIREBASE_HOSTING_GUIDE.md`: guia de configuração e deploy da versão web no Firebase Hosting.

---

## 3. Estrutura da Base de Dados

A aplicação utiliza duas abas do Google Sheets como banco de dados:

### 3.1. Aba `Base_Dados` (Lançamentos Financeiros)
As colunas (A a S) seguem o seguinte esquema:

| Coluna | Campo | Tipo | Descrição / Regras |
| :---: | :--- | :---: | :--- |
| **A** | `UUID` | String | Identificador único (`crypto.randomUUID()`). |
| **B** | `Mes_Referencia` | String | Nome do mês de referência (ex: `Janeiro`, `Dezembro`). |
| **C** | `Ano` | String | Ano de referência (`YYYY`, ex: `2026`). |
| **D** | `Vencimento` | String | Data de vencimento do débito ou recebimento da receita (`DD/MM/YYYY`). |
| **E** | `Tipo` | String | `Entrada` (Receita) ou `Saída` (Despesa). |
| **F** | `Categoria` | String | Categoria do lançamento (ex: Alimentação, Moradia). |
| **G** | `Descricao` | String | Nome ou descrição do lançamento. |
| **H** | `Valor_Original` | Number | Valor previsto / cadastrado inicialmente (aceita `0` ou em branco para valores ainda não definidos). |
| **I** | `Valor_Final` | Number | Valor efetivamente pago / recebido. |
| **J** | `Diferenca` | Number | Calculada e gravada pelo app (`Valor_Original - Valor_Final`) em criação, edição, pagamento, recebimento e reversão. |
| **K** | `Status` | String | `Pendente`, `Pago` ou `Recebido`. |
| **L** | `Observacoes` | String | Notas auxiliares do lançamento. |
| **M** | `Fixo` | Boolean | `TRUE` ou `FALSE`. Se `TRUE` e `Valor_Original > 0`, oculta input de valor final no modal de pagamento. |
| **N** | `Data_Pagamento` | String | Data efetiva do pagamento/recebimento (`DD/MM/YYYY`). |
| **O** | `Recorrencia` | Boolean | `TRUE` se deve replicar no mês seguinte. Marcado como `FALSE` na origem após replicação. |
| **P** | `Ativo` | Boolean | `TRUE` (ativo) ou `FALSE` (exclusão lógica). |
| **Q** | `Created_At` | String | Data/hora de criação (`DD/MM/YYYY HH:mm:ss`). |
| **R** | `Updated_At` | String | Data/hora da última atualização (`DD/MM/YYYY HH:mm:ss`). |
| **S** | `Created_By` | String | E-mail do usuário responsável pelo cadastro. |

### 3.2. Aba `API_Keys` (Chaves de API da IA)
Mapeamento de chaves individuais do Google Gemini por usuário:

| Coluna | Campo | Tipo | Descrição |
| :---: | :--- | :---: | :--- |
| **A** | `Email` | String | E-mail do usuário logado no app. |
| **B** | `API_Key` | String | Chave de API da Google AI Studio individual do usuário. |

### 3.3. Aba `Extrato_Cartao` (Itens Filhos do Cartão de Crédito)
Criada automaticamente pelo app (`ensureCardExtractSheet`) na primeira gravação caso ainda não exista. Armazena compras individuais, entradas/abatimentos (valores negativos), recorrências e parcelas vinculadas ao `UUID` da fatura pai em `Base_Dados` (colunas A a L, definidas em `CARD_EXTRACT_HEADERS`):

| Coluna | Campo | Tipo | Descrição |
| :---: | :--- | :---: | :--- |
| **A** | `UUID` | String | Identificador único do item filho (compartilhado entre parcelas/ocorrências da mesma série). |
| **B** | `Parent_UUID` | String | `UUID` do lançamento pai na aba `Base_Dados`. |
| **C** | `Data` | String | Data da compra/abatimento (`DD/MM/YYYY`). |
| **D** | `Descrição` | String | Descrição do item no cartão (inclui sufixo `(i/N)` em parcelas). |
| **E** | `Valor` | Number | Valor individual (positivo para compras/`Saída`, negativo para abatimentos/estornos/`Entrada`). |
| **F** | `Recorrente` | Boolean | `TRUE` se o item deve replicar no mês seguinte (contínuo ou parcela ainda não finalizada). |
| **G** | `Qtd_Recorrencia` | Number | `0`/vazio para recorrência contínua; `2` a `120` para total de parcelas. |
| **H** | `Fechamento` | Number | Dia de fechamento da fatura (`1` a `31`) usado no direcionamento de novas compras. |
| **I** | `Ativo` | Boolean | `TRUE` (ativo) ou `FALSE` (exclusão lógica). |
| **J** | `Created_At` | String | Data/hora de criação. |
| **K** | `Updated_At` | String | Data/hora da última atualização. |
| **L** | `Created_By` | String | E-mail do usuário responsável. |

### 3.4. Checklist de Tipagem ao Importar `EXTRAS_MD/GESTÃO DE GASTOS.xlsx` para o Google Sheets
Ao importar o template `.xlsx` e convertê-lo para Google Sheets, alguns tipos/controles visuais do Google Sheets não são preservados automaticamente na importação e devem ser ajustados nas colunas (a partir da linha 2):

- **Aba `Base_Dados`:**
  - `C` (`Ano`): **Número** (sem casas decimais).
  - `D` (`Vencimento`) e `N` (`Data_Pagamento`): **Data** no formato brasileiro `DD/MM/YYYY` (evita falha no parse de `parseAnoMesFromSheet` e `getTxCashflowAnoMes`, que exigem `DD/MM/YYYY`).
  - `E` (`Tipo`), `F` (`Categoria`) e `K` (`Status`): **Menu suspenso** (validação por lista).
  - `H` (`Valor_Original`) — bem como `I` (`Valor_Final`) e `J` (`Diferenca`): **Número / Moeda** (garante retorno numérico em `UNFORMATTED_VALUE`).
  - `M` (`Fixo`), `O` (`Recorrencia`) e `P` (`Ativo`): **Caixa de seleção** (valores booleanos `TRUE`/`FALSE`).
- **Aba `Extrato_Cartao`:**
  - `C` (`Data`): **Data** (`DD/MM/YYYY`).
  - `F` (`Recorrente`) e `I` (`Ativo`): **Caixa de seleção** (`TRUE`/`FALSE`).
  - `G` (`Qtd_Recorrencia`): **Número** (inteiro).

---

## 4. Regras de Negócio & Lógicas Internas

### 🤖 Módulo de Inteligência Artificial Gemini (`www/ai.js`)
- **Busca Dinâmica de Chaves & Validação de Duplicidade:** O app recupera a chave de API cadastrada para o e-mail do usuário logado na aba `API_Keys` e impede o cadastro duplicado da mesma chave.
- **Transmissão Segura de Chaves:** As chaves de API da Gemini API são enviadas via cabeçalho HTTP `x-goog-api-key` em vez de query string na URL, evitando exposição do token em logs de rede.
- **Requisição Compartilhada & Fallback Inteligente Circular entre Modelos e Chaves (`requestGeminiJson`):** Timeout de `45s` via `AbortController`, envio da chave no header `x-goog-api-key`, pulo imediato em `HTTP 404` e mensagens amigáveis para `HTTP 503` (alta demanda) e `HTTP 401/403` (autenticação). Utiliza rotação circular (`getOrderedAiModels` / `getOrderedApiKeys`) iniciando sempre pelo último modelo (`gg_ai_preferred_model_id`) e pela última chave que retornou `HTTP 200` (persistida via hash seguro `gg_ai_preferred_api_key_fp`, sem gravar a chave real em `localStorage`), compartilhada entre o Chat e o agente de Insights da tela inicial. Reporta progresso em tempo real via callback `onProgress` exibindo o modelo e a tentativa (`#k/N`). Sequência base de modelos (`AI_MODELS`):
  1. `gemini-3.5-flash-lite`
  2. `gemini-4-hydrogen`
  3. `gemini-3.8-flash`
  4. `gemini-decision-2`
  5. `gemini-2.5-flash-lite`
- **Insights da Tela Inicial (`refreshHomeAiInsights`, `buildHomeInsightsContext`, `buildRecurringPatterns`, `renderHomeAiInsights`):**
  - Analisa a janela de **15 meses** (`mês atual + 11 anteriores` até `mês atual + 3 futuros`), separando `despesasFixas` de `despesasPontuais`, calculando `mediaDespesasUltimos3Meses` e resumindo `proximos3Meses`.
  - Consolida `previsaoPeriodoAtual` usando o período efetivo de caixa (`getTxCashflowAnoMes`) para `entradasJaRealizadas`, `saidasJaPagas`, `saldoAnterior` e `saldoAtual`, diferenciando **resultado mensal estimado** (`resultadoMensalEstimado`) de **saldo acumulado final estimado** (`saldoAcumuladoFinalEstimado`).
  - Inclui `pagamentosAntecipadosJanela` e os campos `pagamentoAntecipado`, `periodoCompetencia` e `periodoCaixa` em `despesasDetalhadasAtual`, além de débitos atrasados de meses anteriores em `pendentesAtual` (`atrasado: true`) e `saidasPendentesAnteriores`.
  - Utiliza a **data real de pagamento/recebimento** (`dataPagamento || date`) em `buildRecurringPatterns` para identificar `diaTipicoRecebimentoOuPagamento` e `ultimaDataReal`.
  - Inclui `diaFechamento`, `dataVencimento`, `dataPagamento`, `obs` e `extratoCartao` em `despesasDetalhadasAtual`, além de recorrências de cartão em `padroesExtratoCartao`.
  - Cache em `localStorage` (`gg_ai_home_insights_v2_<email>`) com chave semanal baseada no domingo mais recente (`getHomeAiWeekKey()` — formato `YYYY-MM-DD`), sendo resetado e regenerado automaticamente a cada domingo ou quando o usuário aciona `Atualizar` (`forceRefresh = true`), mantendo os valores numéricos do grid de projeção atualizados pelo `ctx` atual e exibindo progresso de fallback de modelos/chaves durante a geração ou resumo estatístico em caso de falha da API.
  - Formatação escaneável via `renderAiMarkdown` em `renderHomeAiInsights` (`.ai-insights-proj-text` e `.ai-insight-item-body`), exigindo de 1 a 2 cards de cada tipo (`critica`, `aviso`, `sugestao`) com fallback explícito caso algum período não tenha ocorrências, além de tópicos curtos (`- `), destaques em `**negrito**` e ação prática em `sugestao` (fingerprint `15m-v8`).
  - Limpo automaticamente no logout via `resetHomeAiInsights()`.
- **Controle de Sessão e UX:**
  - **Screen Wake Lock API:** Solicita `navigator.wakeLock.request('screen')` durante requisições de IA para impedir o bloqueio de tela do dispositivo.
  - **Notificações de Conclusão:** Usa `Capacitor.Plugins.LocalNotifications` quando disponível ou `Notification` web (`notifyActionFinished`) ao concluir ações na planilha.
  - **Entrada e Reprodução de Áudio (Fluxo Híbrido `>= 7s`):** Captura de voz por long-press (`MediaRecorder`, mínimo `400ms`) com fallback de constraints (`echoCancellation/noiseSuppression/autoGainControl: false` → `{ audio: true }`) para compatibilidade com Android WebView. Em paralelo, tenta iniciar `SpeechRecognition` / `webkitSpeechRecognition` (`pt-BR`). Para áudios menores que `7s` (ou caso a transcrição ao vivo falhe/conflite no aparelho), envia o áudio multimodal ao Gemini; para áudios `>= 7s` transcritos com sucesso localmente, envia apenas o texto transcrito ao Gemini para economizar tokens. Em ambos os casos, o áudio gravado é persistido em `dataUrl` com a transcrição exibida logo abaixo do player (`createWhatsAppAudioPlayer`).
  - **Controle do Botão Enviar/Parar e Cancelamento (`syncAiSendButtonState`, `AbortController`):** O botão `#ai-send-btn` alterna entre estado bloqueado/cinza (input vazio), ativo/azul (`.is-ready` com texto) e botão de parada (`.is-stop` durante `aiIsProcessing`), disparando `aiActiveAbortController.abort()` para interromper imediatamente o `fetch` e o loop de fallback de chaves/modelos em `requestGeminiJson`.
  - **Renderização Segura em Markdown (`renderAiMarkdown`):** Sanitiza HTML e formata títulos, negrito, itálico, código inline/bloco, listas e citações.
- **Execução de Ações Estruturadas (`executeAiActions`):**
  - `insert`: adiciona novos lançamentos na planilha respeitando a inserção via `insertDimension`, com suporte a recorrência, parcelamento de cartão (`items`), parcelamento sob demanda na `Base_Dados` (`parcelas >= 2` criando apenas nos meses existentes), `gastoFixo` (inclusive para receitas recorrentes/parceladas), dia de fechamento e cálculo real da fatura.
  - `add_to_existing` / `add_to_existing_batch`: agrupa múltiplos lançamentos/extrato colado para o mesmo `rowIndex` (garantindo `UUID` em registros antigos via `ensureTransactionUuid`), atualiza `Valor_Original` (Coluna H, soma das compras reais) e `Valor_Final` (Coluna I, soma dos depósitos/abatimentos preservando pagamentos parciais) e grava os itens filhos em lote na aba `Extrato_Cartao` via `addCardExtractItemsBatch`. Suporta `isEntry: true` (valor negativo para depósito, pagamento antecipado, estorno ou abatimento), `recorrente` e `qtdRecorrencia` (`>= 2` cria parcelas via `createInstallmentCardExtractItems`). Direciona compras feitas em/após o dia de fechamento para a fatura do mês seguinte.
  - `update`: atualiza colunas de lançamentos existentes com base no `rowIndex`, suportando `clearObs` (limpeza de observações), edição/remoção individual em `obs`, preservação de `Valor_Final` em edições comuns, acumulação segura de `paidAmount` ao quitar saldo restante (inclusive quitação com `0` quando o saldo devedor já está zerado) e `parcelas >= 2` com propagação automática dos campos editados para todas as parcelas seguintes já existentes na planilha.
  - `deactivate`: realiza exclusão lógica alterando `Ativo` para `FALSE`.
- **Contexto de Pendências e Janela de 15 Meses (`buildSpreadsheetContext`):** Inclui `despesasPendentes` e `receitasPendentes` com todas as despesas e receitas ativas não quitadas (além dos respectivos `itensExtrato` nos cartões) para identificação precisa de pendências antigas e faturas em aberto independentemente do período selecionado. Em `lancamentos` e `resumoPorPeriodo`, envia a janela de **15 meses** (`mês atual + 11 anteriores` até `mês atual + 3 futuros`, além de lançamentos pagos antecipadamente dentro dessa janela), expondo `periodoCaixa`, `valorRealizado`, `saldoAcumulado` e `saldoAtual` para que a IA identifique exatamente para onde foi o dinheiro em pagamentos antecipados e viradas de mês.
- **Persistência de Chat, TTL de 30 Dias e Janela de Contexto (`www/ai.js`):** Até 100 mensagens exibidas (`AI_MAX_STORED_DISPLAY_MSGS = 100`, incluindo payload de áudio quando houver) ficam persistidas no `localStorage` do dispositivo (chave `gg_ai_chat_v1_<email>`). Cada item armazena `createdAt` (epoch ms) e passa por limpeza automática (`pruneExpiredAiChat`) com validade individual de **30 dias corridos** (`AI_CHAT_TTL_MS`), além de fallback automático caso a cota do `localStorage` seja atingida. O histórico enviado ao Gemini é limitado às 5 últimas mensagens (`AI_CONTEXT_HISTORY_LIMIT = 5`) para economizar tokens.
- **Mapeamento de Índices Absolutos:** Mapeamento rigoroso do `rowIndex` para evitar deslocamento de linhas durante execuções concorrentes de IA e atualizações em lote.

### 🛡️ Segurança e Prevenção contra XSS
- **Sanitização de HTML (`escapeHtml`):** Todos os dados dinâmicos renderizados na interface (descrições, categorias, tipo e datas de lançamentos) passam por sanitização prévia para evitar injeções XSS no DOM.

### 🔐 Autenticação OAuth 2.0, Login Nativo, Biometria e Prevenção de Race Condition
- **Gestão Concorrente de Tokens (`renewTokenInPlace`):** Utilização de `tokenRenewalPromise` para inicialização e renovação do `accessToken`, impedindo race conditions em requisições disparadas em paralelo antes da conclusão da autenticação.
- **Login Nativo Android (`loginWithNativeGoogle`):** Em plataforma nativa Capacitor, utiliza `Capacitor.Plugins.SocialLogin` (`@capgo/capacitor-social-login`) para obter o access token Google com os escopos necessários.
- **Desbloqueio Biométrico (`getBiometricPlugin`, `unlockWithBiometrics`, `promptBiometricAuth`):** Usa a bridge `BiometricAuthNative` (com fallback para `BiometricAuth`) do plugin `@aparajita/capacitor-biometric-auth`, invocando `internalAuthenticate` (fallback `authenticate`) com `allowDeviceCredential: true`.
- **Sessão Nativa Protegida (`SecureSessionStoragePlugin`, `saveSession`, `readSavedSession`):** No Android, o token OAuth e a validade ficam cifrados em AES/GCM com chave Android Keystore. Sessões válidas só são reutilizadas após biometria ou credencial segura do aparelho; sessões antigas em `localStorage` são migradas após autenticação bem-sucedida. O arquivo de sessão é excluído do backup e da transferência de dispositivo.
- **Privacidade Inicial:** `hideValues = true` por padrão ao abrir o aplicativo.

### 🔄 Replicação de Recorrência (`replicateRecurringTransactions` e `replicateCardExtractRecurring`)
- **Base Principal (`Base_Dados`):** Ao carregar lançamentos, o app verifica registros com `Recorrencia = TRUE` em meses anteriores que ainda não existem no mês atual (agrupando séries parceladas `(X/Y)` pela descrição base via `parseTxInstallmentSuffix`), expande a tabela via `insertDimension` e marca `Recorrencia = FALSE` na origem. Para lançamentos criados com **Parcelado** (`#tx-installment`), `saveTransaction` insere em lote apenas as parcelas `(1/N)` correspondentes aos meses (`anoMes`) já existentes na `Base_Dados`, e `replicateRecurringTransactions` gera as próximas parcelas na virada de cada mês (encerrando com `Recorrencia = FALSE` em `N/N`).
- **Extrato do Cartão (`Extrato_Cartao`):** Após `loadCardExtractItems()`, `replicateCardExtractRecurring` replica itens recorrentes contínuos (`Qtd_Recorrencia = 0`) e parcelas não concluídas (`currentCount < Qtd_Recorrencia`) para a fatura do mês atual (criando-a via `createNextCardInvoice` se necessário, com ajuste automático de `rowIndex` em memória dos registros empurrados para baixo pelo `insertDimension`) e recalcula o `Valor_Original` do pai.
- **Propagação e Parcelamento:** `createInstallmentCardExtractItems` gera todas as `N` parcelas (`2..120`) respeitando o dia de `fechamento`; `propagateContinuousRecurringToExistingInvoices` propaga assinaturas contínuas para faturas futuras já criadas.

### 💳 Quitação, Reversão, Exclusão e Acúmulo em Cartão (`informPayment`, `revertPayment`, `deleteTransaction`, `saveTransaction`)
- **Gastos, Entradas e Séries no Cartão de Crédito:** O extrato do cartão (`#view-modal`) suporta `Saída` (compra, valor positivo) e `Entrada` (depósito/abatimento/estorno/pagamento antecipado, valor negativo). `computeParentValOrigFromExtract` soma apenas os gastos reais (`amount > 0`) em `Valor_Original` (Coluna H), enquanto `computeParentValFinalFromExtract` contabiliza os depósitos/entradas (`amount < 0`) em `Valor_Final` (Coluna I) — preservando pagamentos manuais parciais — para que a `Base_Dados`, a aba **Pagos** e o Dashboard reflitam a despesa real total do cartão (e mantendo compatibilidade em memória com faturas legadas gravadas pelo valor líquido). Ao definir/alterar `#view-extract-closing-day`, a coluna `H` (`Fechamento`) é atualizada em lote nas faturas atual e futuras do mesmo cartão.
- **Edição e Exclusão em Lote de Parcelados/Recorrentes:** Ao editar (`updateCardExtractItemsBatch`) ou excluir (`deleteCardExtractItemsBatch`) um item que pertence a uma série com o mesmo `UUID`, **todos os itens parcelados/recorrentes com aquele `UUID`** são atualizados (incluindo deslocamento de datas, descrição e recálculo de parcelas) ou desativados logicamente em conjunto, recalculando o `Valor_Original` de todas as faturas pai afetadas via `computeParentValOrigFromExtract` e `updateParentValOrig`. Se um item simples for convertido em parcelado e sua 1ª parcela pertencer a outro mês devido ao fechamento, o app remove o item da fatura atual e recria a série a partir do mês correto.
- **Quitação, Placeholder Inteligente, Auto-quitação de Fatura Zerada e Pagamento Parcial:** Atualiza as colunas `Valor_Final` (Coluna I), `Diferenca` (Coluna J, `Valor_Original - Valor_Final`), `Status` (Coluna K), `Data_Pagamento` (Coluna N) e `Updated_At` (Coluna R) via `batchUpdate`. Ao abrir `#payment-modal` (`informPayment`), o campo `#payment-amount` permanece vazio exibindo o valor sugerido (`getSuggestedPaymentAmount`: saldo devedor em pagamentos parciais ou `Valor_Original`) no `placeholder`, permitindo confirmar diretamente com um clique sem precisar apagar o campo para digitar um valor diferente. Para despesas (`Saída`), `Valor_Final` acumula o total já pago e permite quitação com valor `0` quando `Valor_Original === 0`; adicionalmente, `autoSettleZeroCardInvoices` marca automaticamente como `Pago` (com `Data_Pagamento` igual ao vencimento, que já é `<= todayIso`) faturas de cartão de crédito pendentes com saldo devedor zerado (`valOrig - valFinal === 0`) cuja data de vencimento já chegou (`dueIso <= todayIso`), respeitando reversões manuais feitas na sessão (`manuallyRevertedZeroCardKeys`). O modal de pagamento (`informPayment` / `paymentForm`) também limita `Data_Pagamento` à data atual ou anterior (`<= todayIso`), evitando lançamentos de pagamento no futuro. Se a diferença (`Valor_Original - Valor_Final`) for maior que zero, o `Status` permanece `Pendente`, o app exibe o saldo devedor restante na lista de pendentes e adiciona automaticamente `Parcial (MM/YY) R$ 0,00` na `Observação` (Coluna L), mudando para `Pago` quando a diferença é zerada (`<= 0`).
- **Cálculo de Saldo Realizado, Virada de Mês e Gráficos (`getTxCashflowAnoMes`, `renderSummary`, `renderCharts`):** O mês efetivo de caixa de uma movimentação realizada é determinado por `getTxCashflowAnoMes(t)` (que prioriza `Data_Pagamento` em `YYYY-MM`, com fallback para `getTxAnoMes(t)`), garantindo que pagamentos antecipados de débitos com vencimento futuro sejam descontados imediatamente do saldo do mês em que foram pagos. Em `renderSummary()`, as **Receitas** e **Despesas** exibem o fluxo realizado no período selecionado, enquanto o **Saldo atual** (`#total-balance`) soma o saldo acumulado até o período (`cashflowPeriod <= selectedPeriod`), preservando o saldo na virada de mês. Os gráficos (**Principais despesas** — rosca Top 6) utilizam exclusivamente `realizedAmount`.
- **Pendências de Meses Anteriores, Seções Separadas e Status `Isento`/`Cancelado` (`renderList`, `isClosedNonFinancialStatus`, `isResolvedStatus`):** Lançamentos (`Despesa` e `Receita`) não resolvidos de períodos anteriores (`getTxAnoMes(t) < referencePeriod`) são incluídos automaticamente na seção **Pendentes** independentemente do filtro de período ou tipo (`#filter-type`) selecionado, evitando duplicação via `Map` por `rowIndex`. Lançamentos com status `Isento`/`Cancelado` possuem `amount = 0` e `realizedAmount = 0` (não afetando o saldo) e são agrupados via `isResolvedStatus`, além de serem excluídos das pendências enviadas à IA. Os itens resolvidos são exibidos separadamente nas seções **Recebidos** (entradas) e **Pagos** (saídas), cada uma com seu total alinhado à direita e estado recolhível independente (`sectionCollapsed`), incluindo lançamentos futuros quitados no mês de pagamento.
- **Reversão:** Limpa `Valor_Final` e `Data_Pagamento`, retornando o `Status` para `Pendente`.
- **Gráfico Pizza 3D Interativo e Saldo Compacto na Rolagem (`draw3DPieExpenses`, `animate3DPieExpenses`, `openExpenseCategoryModal`, `.balance-hero.is-compact`):** O gráfico de **Principais Despesas** utiliza `<canvas>` nativo com extrusão 3D, iluminação cilíndrica direcional, giro automático da fatia selecionada para a frente (`Math.PI / 2`), elevação vertical com sombra projetada e desseleção ao clicar fora. Ao clicar em uma legenda (`#expense-legend`), além de destacar a fatia, abre `#expense-category-modal` listando descrição, observações, itens de extrato (quando houver) e valores realizados da categoria (permitindo abrir `viewTransaction` ao tocar no item). Na rolagem do painel, `.balance-hero` fixa abaixo da `.topbar` com fundo sólido (`var(--bg)`), ocultando os rótulos de texto e reduzindo os valores e ícones.
- **Visualização de Detalhes, Extrato, Calculadora de Edição e Observações (`viewTransaction` / `#view-modal` / `startEdit`):** Exibe modal com nome, seletor de data de fechamento (para cartões), valor (destacando valor original e já pago em caso de pagamento parcial), seção **Extrato do Cartão** (CRUD completo com tipo, recorrência e parcelas) e observações separadas por `|` ou quebra de linha renderizadas em lista numerada com edição inline e exclusão individual (`updateTransactionObs` grava a coluna `L` e `Updated_At` na coluna `R`). Na edição de lançamento (`startEdit` / `saveTransaction`), `#tx-obs-clear-btn` marca `txObs.dataset.clearObs = 'true'` para limpar observações anteriores ao salvar, e `#tx-amount-calc-btn` / `#tx-amount-calc-panel` exibem uma calculadora inline exclusiva do modo edição para somar ou subtrair um delta sobre `#tx-amount` com prévia em tempo real.
- **Exclusão Lógica e Modal Assíncrono:** Exibe modal personalizado de confirmação (`askDeleteConfirmation`) baseado em `Promise`. Ao confirmar, atualiza a coluna `Ativo` (Coluna P) para `FALSE` e grava `Updated_At` (Coluna R). O app ignora qualquer linha com `Ativo = FALSE` na leitura.

### 📱 Ajustes de Layout, Animações e Navegação por Gestos
- **Respeito a Telas com Notch (`styles.css`):** Uso de `env(safe-area-inset-top)` e `env(safe-area-inset-bottom)` no cabeçalho e na barra de navegação inferior para perfeita renderização em aparelhos modernos.
- **Barra Inferior Flutuante (`.bottom-nav`):** Barra fixa flutuante com bordas arredondadas, fundo translúcido (`backdrop-filter: blur(14px)`) e destaque em negrito no item ativo.
- **Menu do Usuário (`.user-menu`):** Dropdown com ícones SVG inline, divisor (`role="separator"`) e itens em linha única (`Incluir Chave de API`, `ID da Planilha`, `Sobre`, `Sair`). A opção `ID da Planilha` (`#btn-config-spreadsheet` / `#spreadsheet-modal` / `initSpreadsheetModal`) exibe o ID atual mascarado no `placeholder` (`maskSpreadsheetId`, priorizando `localStorage` `gg_spreadsheet_id` e usando `DEFAULT_SPREADSHEET_ID` apenas como fallback), mascara a entrada (`type="password"`), extrai o ID de URLs ou strings diretas (`extractSpreadsheetId`), valida o acesso e a existência da aba `Base_Dados` via Google Sheets API, resolve o `sheetId` dinâmico (`baseSheetGid`), persiste em `localStorage` (`gg_spreadsheet_id`), reseta os caches de estado/IA (`Extrato_Cartao`, insights e histórico do chat) e recarrega os dados. No logout, limpa tokens, cache de chat da IA e cache de insights da tela inicial.
- **Tela Sobre (`#tab-about` & `renderAboutUserInfo`):** View centralizada sem card externo (seguindo o padrão visual do app), acessível pelo menu do usuário (`#btn-about`), exibindo dados do usuário autenticado (`STORAGE_NAME_KEY`, `STORAGE_EMAIL_KEY`, `STORAGE_PICTURE_KEY`), hiperlinks (Portfólio, GitHub, LinkedIn, e-mail) e copyright.
- **Transição Direcional, Swipe Horizontal e Pull-to-Refresh (`switchTab` & `initAppGestures`):** Animações CSS direcionais (`tab-enter-right`, `tab-enter-left`, `tab-enter-up`) ao alternar abas (com suporte a `prefers-reduced-motion`), gesto horizontal estritamente travado no eixo X (`dx > 2*dy` com `preventDefault`) em `main.container` para navegar entre as abas visíveis (`dashboard`, `transactions`, `ai`), e gesto vertical reto no topo da página (`pull-refresh-indicator`) para disparar `loadTransactions()`.
- **Interação Mobile e Proteção Global contra Duplo Clique (`initGlobalButtonGuard` & interceptor de `addEventListener`):** Utilização de `touch-action: manipulation`, feedback tátil visual instantâneo (`.is-tapped`), bloqueio global de duplo clique (`500ms`), trava automática em todos os botões e formulários `async` enquanto a `Promise` está pendente e escudo de `450ms` via `MutationObserver` ao fechar modais para evitar *click-through*.

---

## 5. Pré-requisitos & Configuração

- **Node.js**: 22+
- **Java JDK**: 21 (Temurin) para compilação Android/Gradle.
- **Android Studio / Android SDK**: para execução e testes locais no emulador/dispositivo.

### Permissões e Suporte Nativo no Android (`MainActivity.java` & `AndroidManifest.xml`)
- `INTERNET`: acesso à API do Google Sheets e serviços Gemini.
- `WAKE_LOCK`: permite manter o processador/tela ativos durante requisições da IA.
- `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`: mantém a aplicação ativa em segundo plano mesmo sob economia de bateria do sistema.
- `POST_NOTIFICATIONS`: envio de notificações de conclusão de ações financeiras da IA.
- `RECORD_AUDIO` e `MODIFY_AUDIO_SETTINGS`: captura de voz do microfone concedida nativamente via `WebChromeClient.onPermissionRequest` (e `onRequestPermissionsResult`) no `MainActivity.java`, com fallback de constraints em `www/ai.js` para evitar erro `Could not start audio source` no Android WebView.
- `USE_BIOMETRIC`: desbloqueio biométrico nativo do aplicativo via `BiometricAuthNative`.
- `EdgeToEdge.enable(this)` no `MainActivity.java`: estende a WebView sob as barras do sistema (combinado com `env(safe-area-inset-*)` no CSS).
- `WebChromeClient.onPermissionRequest`: concessão nativa de `RESOURCE_AUDIO_CAPTURE` no `MainActivity.java` quando `RECORD_AUDIO` está autorizado.

### Testes Unitários e Instrumentados
- Pacote de testes atualizado para `com.inteligenciadebolso.app`:
  - `ExampleUnitTest.java`: testes locais de unidade.
  - `ExampleInstrumentedTest.java`: testes instrumentados validando o `applicationId` da aplicação.

### Credenciais OAuth & Google Sheets
- **Client ID Google OAuth**: configurado na constante `GOOGLE_CLIENT_ID` em `www/js/config.js`.
- **ID e GID da Planilha**: `DEFAULT_SPREADSHEET_ID` (sobrescrito por `localStorage` `gg_spreadsheet_id`) e `SHEET_NAME = 'Base_Dados'` em `www/js/config.js`; o `sheetId` numérico da aba `Base_Dados` (`baseSheetGid`) é resolvido dinamicamente via `ensureBaseSheetGid()` em `www/js/sheets.js` para chamadas `insertDimension` em qualquer planilha.
- **Escopos Utilizados**: `https://www.googleapis.com/auth/spreadsheets`, `https://www.googleapis.com/auth/userinfo.email` e `https://www.googleapis.com/auth/userinfo.profile`.

---

## 6. Comandos Principais

```powershell
# Instalar dependências
npm install

# Validar sintaxe de todos os módulos JS (www/js e www/js/ai) e copiar assets web para Android
npm run build

# Sincronizar assets web (www/) com a plataforma Android
npm run cap:sync

# Abrir o projeto nativo no Android Studio
npm run cap:open
```

---

## 7. Build, Versionamento & CI/CD (GitHub Actions)

O workflow `.github/workflows/build-apk.yml` é acionado automaticamente em `push` para a branch `main` ou via execução manual (`workflow_dispatch`):
1. Utiliza `actions/checkout@v7`, `actions/setup-node@v7` (**Node.js 24**, exigido pelo `@capacitor/cli` v9) e `actions/setup-java@v6` (**JDK 21 Temurin**).
2. Instala dependências com `npm install --legacy-peer-deps`.
3. Aplica patch nos `build.gradle` de plugins em `node_modules` trocando `proguard-android.txt` por `proguard-android-optimize.txt` (compatibilidade com **Gradle 9**).
4. Executa `npm run build` (validação `node -c` em todos os arquivos de `www/js/` e `www/js/ai/` + `npx @capacitor/cli copy android`).
5. Gera os ícones Android a partir de `www/icon.svg` usando `@resvg/resvg-js-cli` e `@capacitor/assets` (`--iconBackgroundColor '#030712'`).
6. Executa `npx cap sync android`.
7. Resolve a versão a partir do `package.json` (atual: `1.1.9`) definindo `VERSION_NAME`, `VERSION_CODE` (`${{ github.run_number }}`) e `RELEASE_TAG` (`v${APP_VERSION}`).
8. Decodifica o secret `ANDROID_KEYSTORE_BASE64` em `android/app/release.keystore` e executa `./gradlew assembleRelease` (`minifyEnabled true`, `proguard-android-optimize.txt`) usando os secrets `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` e `ANDROID_KEY_PASSWORD`.
9. Copia `app-release.apk` para `release-apk/inteligencia-de-bolso.apk`, publica o artifact (`inteligencia-de-bolso-release-apk`) e cria/atualiza a release no GitHub via `softprops/action-gh-release@v3`.

### Como atualizar a versão do app
- **Builds via GitHub Actions:** altere apenas o campo `"version"` em `package.json` (ex: `"1.1.2"`). O workflow atualiza automaticamente o `versionName`, incrementa o `versionCode` pelo `github.run_number` (permitindo instalar atualizações por cima da versão anterior no Android) e cria a tag `v<version>` no GitHub Releases.
- **Builds locais (Android Studio / Gradle direto):** caso compile localmente sem as variáveis `VERSION_CODE`, `VERSION_NAME` ou `ANDROID_KEYSTORE_PATH`, os fallbacks (`versionCode = 1`, `versionName = "1.0.0"`) e a assinatura condicional estão configurados em `android/app/build.gradle`.

### Deploy Web (Firebase Hosting)
- **URL em produção:** [https://inteligencia-de-bolso.web.app/](https://inteligencia-de-bolso.web.app/)
- Passo a passo completo em `EXTRAS_MD/FIREBASE_HOSTING_GUIDE.md`.

