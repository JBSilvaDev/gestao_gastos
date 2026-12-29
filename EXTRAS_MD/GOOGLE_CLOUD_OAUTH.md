# Guia de Configuração: Google Cloud OAuth (Login Google + Google Sheets)

Este guia descreve os passos para configurar o **Google Cloud Console** para autenticar usuários com **Login com Google** e validar o acesso a planilhas (**Google Sheets API**) no **Inteligência de Bolso** — tanto na versão **Android** (`com.inteligenciadebolso.app`) quanto na versão **Web** ([inteligencia-de-bolso.web.app](https://inteligencia-de-bolso.web.app/)).

---

## 1. Criar ou Selecionar Projeto no Google Cloud

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/).
2. Crie um novo projeto (ex.: `Inteligência de Bolso`) ou selecione o projeto existente.

---

## 2. Ativar as APIs Necessárias

No menu lateral, acesse **APIs e Serviços > Biblioteca** e ative:
- **Google Sheets API** *(obrigatória)* — permite ler e gravar lançamentos na planilha do usuário.
- **Google Drive API** *(opcional/recomendada)* — útil caso o app precise listar ou localizar a planilha no Drive do usuário.

---

## 3. Configurar o Google Auth Platform (Tela de Consentimento)

No menu lateral, acesse **Google Auth Platform** (ou **APIs e Serviços > Tela de permissão OAuth**) e siga as etapas abaixo:

### 3.1. Visão geral (Configuração Inicial)
1. **Informações do app:**
   - **Nome do app:** `Inteligência de Bolso`
   - **E-mail de suporte do usuário:** informe seu e-mail de suporte.
2. **Público-alvo:**
   - Selecione **Externo** para permitir login de qualquer conta Google pessoal *(a opção **Interno** é voltada apenas para usuários da mesma organização no Google Workspace)*.
3. **Informações de contato:**
   - Preencha **Dados de contato do desenvolvedor** com o e-mail que receberá avisos do Google.
4. **Concluir:**
   - Concorde com a Política de Dados do Usuário dos Serviços de API do Google e clique em **Criar**.

### 3.2. Branding (Marca)
- Preencha os campos de **Domínio do app**:
  - **Página inicial do aplicativo:** `https://inteligencia-de-bolso.web.app`
  - **Link da Política de Privacidade** e **Link dos Termos de Serviço** *(necessários para habilitar a publicação do app)*.
- Em **Domínios autorizados**, adicione os domínios usados (ex.: `web.app`, `github.com`).
- Clique em **Salvar** antes de avançar.

### 3.3. Público-alvo (Audience)
- Enquanto o app estiver em status **Testando**, adicione em **Usuários de teste** todos os e-mails Google autorizados a fazer login.
- Quando finalizar o **Branding**, clique em **Publicar app** caso queira liberar o login para qualquer conta Google sem precisar cadastrar cada e-mail manualmente.

### 3.4. Acesso a dados / Escopos (Scopes)
Configure os escopos necessários para o aplicativo:
- **Login básico:** `openid`, `email`, `profile`
- **Google Sheets:** `https://www.googleapis.com/auth/spreadsheets` *(leitura e escrita)* ou `https://www.googleapis.com/auth/spreadsheets.readonly` *(somente leitura)*

---

## 4. Obter o SHA-1 da Keystore (Android)

Para o Google reconhecer que o APK foi assinado por você, extraia a impressão digital **SHA-1** da keystore gerada conforme o [KEYSTORE_GUIDE.md](./KEYSTORE_GUIDE.md):

```powershell
keytool -list -v -keystore "C:\caminho\para\release-key.jks" -alias meu-app-alias
```

1. Digite a senha da keystore quando solicitado *(os caracteres ficam ocultos no terminal)*.
2. Na saída do comando, localize **Impressões digitais do certificado** (ou **Certificate fingerprints**) e copie o código da linha **SHA1:** (formato `AA:BB:CC:...`).
3. Guarde esse código para colar no **Passo 5A**.

> **Builds de debug (Android Studio):** para testar localmente em modo debug, obtenha também o SHA-1 da keystore padrão `%USERPROFILE%\.android\debug.keystore` (senha padrão: `android`).

---

## 5. Criar Credenciais OAuth 2.0

No menu lateral, acesse **Google Auth Platform > Clientes** (ou **APIs e Serviços > Credenciais > + Criar credenciais > ID do cliente OAuth**). Você precisará criar **dois clientes** no mesmo projeto:

### A) Cliente Android *(obrigatório para o APK)*
1. **Tipo de aplicativo:** `Android`
2. **Nome:** `Inteligência de Bolso Android`
3. **Nome do pacote:** `com.inteligenciadebolso.app`
4. **Impressão digital do certificado SHA-1:** cole o código `SHA1` obtido no **Passo 4**.
5. Clique em **Criar**.

> **Importante:** o ID do cliente Android **não** é colocado no código JavaScript. O Google Play Services valida o app automaticamente pelo par `com.inteligenciadebolso.app` + SHA-1.

### B) Cliente Web *(obrigatório para Web e como `webClientId` no Android)*
1. Sem apagar o cliente Android, crie um **novo ID do cliente OAuth**.
2. **Tipo de aplicativo:** `Aplicativo da Web`
3. **Nome:** `Inteligência de Bolso Web`
4. **Origens JavaScript autorizadas:** adicione os endereços onde a versão web será acessada:
   - Produção: `https://inteligencia-de-bolso.web.app`
   - Testes locais: `http://localhost:5000` *(Firebase Hosting local)*, `http://localhost` ou `http://127.0.0.1:5500`
5. **URIs de redirecionamento autorizados:** pode deixar em branco.
6. Clique em **Criar**, copie o **ID do cliente** gerado e configure na constante `GOOGLE_CLIENT_ID` em `www/app.js`.

---

## 6. Validação e Boas Práticas

- Ao testar o login (na Web ou no Android), confirme se a tela de consentimento solicita acesso ao **Google Sheets**.
- Nunca versione arquivos de credenciais (`google-services.json`, `.jks`, `.keystore`, chaves privadas ou `client_secret`) no repositório Git.
- Caso receba erro `10` (`DEVELOPER_ERROR`) no Android, confira se o `applicationId` (`com.inteligenciadebolso.app`) e o **SHA-1** da keystore usada no build batem exatamente com o cliente Android cadastrado no Google Cloud Console.
