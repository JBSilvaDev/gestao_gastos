# Guia de Configuração: Google Cloud OAuth (Login Google + Google Sheets)

Este guia descreve os passos para configurar o **Google Cloud Console** para autenticar usuários com **Login com Google** e validar o acesso a planilhas (**Google Sheets API**) no aplicativo Android **Inteligência de Bolso** (`com.inteligenciadebolso.app`).

---

## 1. Criar ou Selecionar Projeto no Google Cloud

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/).
2. Crie um novo projeto ou selecione o projeto existente.

---

## 2. Ativar as APIs Necessárias

No menu lateral, vá em **APIs e Serviços > Biblioteca** e ative:
- **Google Sheets API** (obrigatória para ler/escrever dados na planilha).
- **Google Drive API** (opcional/recomendada caso o app precise listar ou localizar a planilha no Drive do usuário).

---

## 3. Configurar Branding, Público-alvo e Escopos (Google Auth Platform)

No menu lateral, acesse **Google Auth Platform** (ou **APIs e Serviços > Tela de permissão OAuth**):



1. **Branding (Marca):**
   - Preencha o **Nome do app** (`Inteligência de Bolso`), o **E-mail de suporte do usuário** e os **Dados de contato do desenvolvedor**.
   - Para habilitar o botão **Publicar app** na aba **Público-alvo**, preencha também os 3 links de **Domínio do app** (**Página inicial do aplicativo**, **Link da Política de Privacidade** e **Link dos Termos de Serviço**) e adicione o domínio correspondente (ex: `github.com`) em **Domínios autorizados**.
   - Salve antes de avançar.
2. **Público-alvo (Audience):**
   - Escolha o tipo de usuário (**Externo** para contas Google comuns).
   - Se o app estiver em modo **Testando**, adicione os e-mails das contas Google que farão login em **Usuários de teste** (ou clique em **Publicar app** após concluir o Branding).
3. **Acesso a dados / Escopos (Scopes):**
   - Login básico: `openid`, `email`, `profile`
   - Acesso à planilha: `https://www.googleapis.com/auth/spreadsheets` (leitura e escrita) ou `https://www.googleapis.com/auth/spreadsheets.readonly` (somente leitura)

---

## 4. Obter o SHA-1 da Keystore

Para o Google reconhecer que o APK foi assinado por você, extraia a impressão digital **SHA-1** da keystore criada conforme o [KEYSTORE_GUIDE.md](./KEYSTORE_GUIDE.md):

```powershell
keytool -list -v -keystore "C:\Users\SEU_USUARIO\inteligencia-de-bolso.jks"
```

1. Digite a senha da keystore quando solicitado.
2. Na saída do terminal, procure a seção **Impressões digitais do certificado** (ou **Certificate fingerprints**) e copie o código da linha **SHA1:** (formato `AA:BB:CC:...`).
3. Guarde esse código para colar no **Passo 5** abaixo.

> Para testar em builds de **debug** (rodando direto pelo Android Studio), obtenha também o SHA-1 da `debug.keystore` padrão do Android (`%USERPROFILE%\.android\debug.keystore`, senha padrão `android`).

---

## 5. Criar Credenciais OAuth 2.0 (Onde colar o SHA-1)

No menu lateral, acesse **Google Auth Platform > Clientes** (ou **APIs e Serviços > Credenciais > + Criar credenciais > ID do cliente OAuth**):

### A) Cliente Android (obrigatório para o app)
1. **Tipo de aplicativo:** `Android`
2. **Nome do pacote:** `com.inteligenciadebolso.app`
3. **Impressão digital do certificado SHA-1:** **cole aqui o código `SHA1` copiado no Passo 4**.
4. Clique em **Criar**.

### B) Cliente Web (se o plugin Capacitor exigir `serverClientId` / `webClientId` ou uso no navegador)
1. Sem apagar o cliente Android, crie um **novo ID do cliente OAuth**.
2. **Tipo de aplicativo:** `Aplicativo da Web`.
3. **Nome:** `Inteligência de Bolso` (ou `Inteligência de Bolso Web`).
4. **Origens JavaScript autorizadas:**
   - Se for usar **apenas** como `serverClientId` no Android, pode deixar em branco.
   - Se for testar o login **no navegador** (ex: `localhost` ou Live Server), adicione a URL local (ex: `http://localhost` ou `http://127.0.0.1:5500`).
5. **URIs de redirecionamento autorizados:** pode deixar em branco.
6. Clique em **Criar** e guarde o **ID do cliente** gerado para configurar o `client_id` no código JS / plugin de autenticação.

---

## 6. Validação e Boas Práticas

- Ao testar o login no app, confirme que a tela de consentimento exibe a permissão para acessar o **Google Sheets**.
- Nunca versione arquivos de credenciais (`google-services.json`, `.jks`, chaves privadas ou `client_secret`) no repositório Git.
- Cadastre tanto o SHA-1 de **debug** quanto o de **release** no Google Cloud Console para evitar erro `10` (`DEVELOPER_ERROR`) ao testar localmente e em produção.
