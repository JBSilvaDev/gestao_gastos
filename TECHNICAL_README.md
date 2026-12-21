# Documentação Técnica — Gestão de Gastos

Aplicativo mobile de gestão de gastos desenvolvido com **Capacitor** (`@capacitor/core` e `@capacitor/android` v9.2.0, `@aparajita/capacitor-biometric-auth` v10.0.0, `@capgo/capacitor-social-login` v7.5.0), HTML5, JavaScript (ES6+), CSS3 e **Chart.js** no frontend, integrado com a **API v4 do Google Sheets** como banco de dados em nuvem.

---

## 1. Arquitetura & Fluxo de Dados

```mermaid
flowchart TD
    A[Usuário / Dispositivo] -->|Login Google OAuth 2.0| B[Google Identity Services]
    B -->|Access Token| C[App Web / Capacitor www/]
    C -->|GET / PUT / POST| D[Google Sheets API v4]
    D -->|Persistência em Nuvem| E[(Planilha Base_Dados)]

    subgraph App Front-end
        C --> F[Gerenciador de Estado local]
        F --> G[Renderizador de UI - Dashboard / Transações]
        F --> H[Módulo de Replicação de Recorrência]
        F --> I[Módulo de Pagamentos / Quitação]
        F --> J[Assistente de IA - Gemini ai.js]
    end

    J -->|Busca Chaves| K[(Aba API_Keys)]
    J -->|Fallback de Modelos| L[Google Gemini API]
    L -->|Ações Estruturadas JSON| J
    J -->|insert / update / deactivate| D
```

---

## 2. Estrutura de Arquivos

- `www/`: código-fonte web do aplicativo (`webDir` do Capacitor).
  - `www/index.html`: layout responsivo, modais, navegação por abas e scripts CDN (Google GSI, Chart.js).
  - `www/app.js`: lógica de autenticação, integração com Google Sheets API v4, gráficos Chart.js, cálculo de resumos e gerenciamento de transações.
  - `www/ai.js`: módulo de inteligência artificial financeira com busca de chaves de API, fallback entre modelos Gemini e execução automática de ações (`insert`, `update`, `deactivate`).
  - `www/styles.css`: estilos de UI, tema claro (`:root`) e escuro (`[data-theme="dark"]`) com tokens semânticos de contraste, botões, modais e componentes responsivos.
- `android/`: projeto nativo Android gerado e sincronizado pelo Capacitor.
- `capacitor.config.json`: configurações do Capacitor (`appId: com.gestaogastos.app`, `appName: Gestão de Gastos`).
- `.github/workflows/build-apk.yml`: pipeline CI/CD de build automático do APK Android via GitHub Actions, com upload em Artifacts e publicação automática na aba **Releases** (`gestao-gastos.apk`).
- `EXTRAS_MD/`: guias auxiliares de infraestrutura:
  - `GOOGLE_CLOUD_OAUTH.md`: guia de configuração do projeto Google Cloud Console e escopos OAuth.
  - `KEYSTORE_GUIDE.md`: guia para geração e assinatura de Keystore Android para distribuição.

---

## 3. Estrutura da Base de Dados

A aplicação utiliza duas abas do Google Sheets como banco de dados:

### 3.1. Aba `Base_Dados` (Lançamentos Financeiros)
As colunas (A a S) seguem o seguinte esquema:

| Coluna | Campo | Tipo | Descrição / Regras |
| :---: | :--- | :---: | :--- |
| **A** | `UUID` | String | Identificador único (`crypto.randomUUID()`). |
| **B** | `Data` | String | Data de referência no formato `DD/MM/YYYY`. |
| **C** | `AnoMes` | String | Ano e mês no formato `YYYY-MM`. |
| **D** | `Ciclo` | String | `Dia 15` (dia <= 15) ou `Dia 30` (dia > 15). |
| **E** | `Tipo` | String | `Entrada` (Receita) ou `Saída` (Despesa). |
| **F** | `Categoria` | String | Categoria do lançamento (ex: Alimentação, Moradia). |
| **G** | `Descrição` | String | Nome ou descrição do lançamento. |
| **H** | `Valor_Original` | Number | Valor previsto / cadastrado inicialmente. |
| **I** | `Valor_Final` | Number | Valor efetivamente pago / recebido. |
| **J** | `Taxa_Desconto` | Number | Taxas ou descontos aplicados (padrão `0`). |
| **K** | `Status` | String | `Pendente`, `Pago` ou `Recebido`. |
| **L** | `Observação` | String | Notas auxiliares do lançamento. |
| **M** | `Gasto_Fixo` | Boolean | `TRUE` ou `FALSE`. Se `TRUE`, oculta input de valor final no modal de pagamento. |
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
Criada automaticamente pelo app (`ensureCardExtractSheet`) na primeira gravação caso ainda não exista. Armazena as compras individuais vinculadas ao `UUID` da fatura pai em `Base_Dados` (colunas A a I):

| Coluna | Campo | Tipo | Descrição |
| :---: | :--- | :---: | :--- |
| **A** | `UUID` | String | Identificador único do item filho. |
| **B** | `Parent_UUID` | String | `UUID` do lançamento pai na aba `Base_Dados`. |
| **C** | `Data` | String | Data da compra (`DD/MM/YYYY`). |
| **D** | `Descrição` | String | Descrição da compra no cartão. |
| **E** | `Valor` | Number | Valor individual da compra. |
| **F** | `Ativo` | Boolean | `TRUE` (ativo) ou `FALSE` (exclusão lógica). |
| **G** | `Created_At` | String | Data/hora de criação. |
| **H** | `Updated_At` | String | Data/hora da última atualização. |
| **I** | `Created_By` | String | E-mail do usuário responsável. |

---

## 4. Regras de Negócio & Lógicas Internas

### 🤖 Módulo de Inteligência Artificial Gemini (`www/ai.js`)
- **Busca Dinâmica de Chaves & Validação de Duplicidade:** O app recupera a chave de API cadastrada para o e-mail do usuário logado na aba `API_Keys` e impede o cadastro duplicado da mesma chave.
- **Transmissão Segura de Chaves:** As chaves de API da Gemini API são enviadas via cabeçalho HTTP `x-goog-api-key` em vez de query string na URL, evitando exposição do token em logs de rede.
- **Fallback Automático entre Modelos:** Tenta realizar a chamada na API do Google Gemini utilizando em sequência a lista de modelos:
  1. `gemini-3.5-flash-lite`
  2. `gemini-4-hydrogen`
  3. `gemini-3.8-flash`
  4. `gemini-decision-2`
  5. `gemini-2.5-flash-lite`
- **Controle de Sessão e UX:**
  - **Screen Wake Lock API:** Solicita `navigator.wakeLock.request('screen')` durante requisições de IA para impedir o bloqueio de tela do dispositivo.
  - **Notificações de Conclusão:** Dispara `Notification` do navegador/sistema (`notifyActionFinished`) ao concluir ações na planilha.
  - **Entrada de Áudio:** Suporte a captura de voz via microfone (`MediaRecorder`) para envio de áudio e comandos por voz.
- **Execução de Ações Estruturadas (`executeAiActions`):**
  - `insert`: adiciona novos lançamentos na planilha respeitando a inserção via `insertDimension`, com suporte a recorrência, parcelamento, dia de fechamento e cálculo real da fatura.
  - `add_to_existing`: soma `addAmount` ao `Valor_Original` (Coluna H) de uma fatura/despesa pendente existente e registra um item filho na aba `Extrato_Cartao` via `addCardExtractItem` (mantendo `Observação` do pai limpa). Caso o usuário não informe o cartão, o prompt instrui o modelo a perguntar antes de agir.
  - `update`: atualiza colunas de lançamentos existentes com base no `rowIndex`.
  - `deactivate`: realiza exclusão lógica alterando `Ativo` para `FALSE`.
- **Contexto de Pendências (`buildSpreadsheetContext`):** Inclui `despesasPendentes` com todas as despesas ativas não quitadas para identificação precisa de cartões em aberto independentemente do período selecionado.
- **Persistência de Chat e Janela de Contexto (`www/ai.js`):** As mensagens exibidas no chat ficam persistidas no `localStorage` do dispositivo (chave `gg_ai_chat_v1_<email>`), enquanto o histórico enviado ao Gemini é limitado às 5 últimas mensagens (`AI_CONTEXT_HISTORY_LIMIT = 5`) para economizar tokens.
- **Mapeamento de Índices Absolutos:** Mapeamento rigoroso do `rowIndex` para evitar deslocamento de linhas durante execuções concorrentes de IA e atualizações em lote.

### 🛡️ Segurança e Prevenção contra XSS
- **Sanitização de HTML (`escapeHtml`):** Todos os dados dinâmicos renderizados na interface (descrições, categorias, tipo e datas de lançamentos) passam por sanitização prévia para evitar injeções XSS no DOM.

### 🔐 Autenticação OAuth 2.0 e Prevenção de Race Condition
- **Gestão Concorrente de Tokens:** Utilização de controle assíncrono para inicialização e renovação do `accessToken`, impedindo race conditions em requisições disparadas em paralelo antes da conclusão da autenticação.

### 🔄 Replicação de Recorrência (`replicateRecurringTransactions`)
- Ao carregar lançamentos, o app verifica se há lançamentos com `Recorrencia = TRUE` em meses anteriores que ainda não existem no mês atual.
- As novas linhas são inseridas na planilha usando o método `insertDimension` da Google Sheets API v4 para expandir dinamicamente a tabela formatada.
- A linha de origem tem a coluna `Recorrencia` atualizada para `FALSE` para evitar duplicações.

### 💳 Quitação, Reversão, Exclusão e Acúmulo em Cartão (`informPayment`, `revertPayment`, `deleteTransaction`, `saveTransaction`)
- **Gastos no Cartão de Crédito (Pai + Extrato de Itens Filhos):** O acúmulo de compras em faturas de cartão de crédito é realizado via assistente de IA (`add_to_existing`) ou diretamente pelo modal de extrato do cartão (`#view-modal`). Ao registrar uma compra, o valor é somado ao `Valor_Original` (Coluna H) do item pai na `Base_Dados` e o detalhe da compra é gravado como um registro filho na aba `Extrato_Cartao` (vinculado por `Parent_UUID`), sem poluir a coluna `Observação`.
- **Quitação e Pagamento Parcial:** Atualiza as colunas `Valor_Final` (Coluna I), `Status` (Coluna K), `Data_Pagamento` (Coluna N) e `Updated_At` (Coluna R) via `batchUpdate`. Para despesas (`Saída`), `Valor_Final` acumula o total já pago; se a diferença (`Valor_Original - Valor_Final`) for maior que zero, o `Status` permanece `Pendente`, o app exibe o saldo devedor restante na lista de pendentes e adiciona automaticamente `Parcial (MM/YY) R$ 0,00` na `Observação` (Coluna L). O item só muda para `Pago` quando a diferença é zerada (`<= 0`).
- **Cálculo de Saldo Realizado (`renderSummary`, `renderCharts`):** O saldo da tela inicial e os gráficos consideram exclusivamente `realizedAmount` (receitas com status `Recebido` e despesas já pagas, incluindo o valor efetivamente pago em pagamentos parciais), de modo que pendências não pagas não alteram o saldo.
- **Reversão:** Limpa `Valor_Final` e `Data_Pagamento`, retornando o `Status` para `Pendente`.
- **Visualização de Detalhes e Extrato (`viewTransaction` / `#view-modal`):** Exibe modal com nome, valor (destacando valor original e já pago em caso de pagamento parcial), seção **Extrato do Cartão** (com opção de adicionar, editar e excluir itens filhos recalculando o `Valor_Original` do pai via `updateParentValOrig`) e observações separadas por `|` renderizadas em lista numerada.
- **Exclusão Lógica e Modal Assíncrono:** Exibe modal personalizado de confirmação (`askDeleteConfirmation`) baseado em `Promise`. Ao confirmar, atualiza a coluna `Ativo` (Coluna P) para `FALSE` e grava `Updated_At` (Coluna R). O app ignora qualquer linha com `Ativo = FALSE` na leitura.

### 📱 Ajustes de Layout, Animações e Navegação por Gestos
- **Respeito a Telas com Notch (`styles.css`):** Uso de `env(safe-area-inset-top)` e `env(safe-area-inset-bottom)` no cabeçalho e na barra de navegação inferior para perfeita renderização em aparelhos modernos.
- **Barra Inferior Animada (`.nav-indicator` & `updateNavIndicator`):** Indicador deslizante posicionado dinamicamente sobre a aba ativa via `offsetLeft`/`offsetWidth` e `transform: translateX(...)`, com recálculo automático em `resize` e ao exibir/ocultar a aba da IA (`updateAiTabVisibility`).
- **Tela Sobre (`#tab-about` & `renderAboutUserInfo`):** View centralizada sem card externo (seguindo o padrão visual do app), acessível pelo menu do usuário (`#btn-about`), exibindo dados do usuário autenticado (`STORAGE_NAME_KEY`, `STORAGE_EMAIL_KEY`, `STORAGE_PICTURE_KEY`), hiperlinks (Portfólio, GitHub, LinkedIn, e-mail) e copyright.
- **Transição Direcional, Swipe Horizontal e Pull-to-Refresh (`switchTab` & `initAppGestures`):** Animações CSS direcionais (`tab-enter-right`, `tab-enter-left`, `tab-enter-up`) ao alternar abas (com suporte a `prefers-reduced-motion`), gesto horizontal estritamente travado no eixo X (`dx > 2*dy` com `preventDefault`) em `main.container` para navegar entre as abas visíveis (`dashboard`, `transactions`, `ai`), e gesto vertical reto no topo da página (`pull-refresh-indicator`) para disparar `loadTransactions()`.
- **Interação Mobile:** Utilização de `touch-action: manipulation` para evitar conflitos de rolagem e ocultação de barras de rolagem nativas via CSS.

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
- `EdgeToEdge.enable(this)` no `MainActivity.java`: estende a WebView sob as barras do sistema (combinado com `env(safe-area-inset-*)` no CSS).
- `WebChromeClient.onPermissionRequest`: concessão nativa de `RESOURCE_AUDIO_CAPTURE` no `MainActivity.java` quando `RECORD_AUDIO` está autorizado.

### Testes Unitários e Instrumentados
- Pacote de testes atualizado para `com.gestaogastos.app`:
  - `ExampleUnitTest.java`: testes locais de unidade.
  - `ExampleInstrumentedTest.java`: testes instrumentados validando o `applicationId` da aplicação.

### Credenciais OAuth & Google Sheets
- **Client ID Google OAuth**: configurado na constante `GOOGLE_CLIENT_ID` em `www/app.js`.
- **ID e GID da Planilha**: configurados em `SPREADSHEET_ID`, `SHEET_NAME = 'Base_Dados'` e `SHEET_GID = 1001` (acoplado ao `sheetId` numérico da aba `Base_Dados` para chamadas `insertDimension`) em `www/app.js`.
- **Escopos Utilizados**: `https://www.googleapis.com/auth/spreadsheets`, `https://www.googleapis.com/auth/userinfo.email` e `https://www.googleapis.com/auth/userinfo.profile`.

---

## 6. Comandos Principais

```powershell
# Instalar dependências
npm install

# Sincronizar assets web (www/) com a plataforma Android
npm run cap:sync

# Abrir o projeto nativo no Android Studio
npm run cap:open
```

---

## 7. Build, Versionamento & CI/CD (GitHub Actions)

O workflow `.github/workflows/build-apk.yml` é acionado automaticamente em `push` para a branch `main` ou via execução manual (`workflow_dispatch`):
1. Configura Node.js 24 (exigido pelo `@capacitor/cli` v9) e JDK 21 (Temurin).
2. Executa `npm ci`, `npm run build` e `npx cap sync android`.
3. Resolve a versão a partir do `package.json` e define `VERSION_NAME`, `VERSION_CODE` (`${{ github.run_number }}`) e `RELEASE_TAG` (`v<version>.<run_number>`).
4. Executa `./gradlew assembleDebug` dentro de `android/` injetando `VERSION_CODE` e `VERSION_NAME` para o `android/app/build.gradle`.
5. Disponibiliza `gestao-gastos.apk` nos **Artifacts** e publica automaticamente na aba **Releases** do GitHub.

### Como atualizar a versão do app
- **Builds via GitHub Actions:** altere apenas o campo `"version"` em `package.json` (ex: `"1.0.1"`). O workflow atualiza automaticamente o `versionName`, incrementa o `versionCode` pelo `github.run_number` (permitindo instalar atualizações por cima da versão anterior no Android) e cria a tag no GitHub Releases.
- **Builds locais (Android Studio / Gradle direto):** caso compile localmente sem as variáveis `VERSION_CODE` e `VERSION_NAME`, os valores padrão de fallback estão em `android/app/build.gradle` (`versionCode` e `versionName`).

