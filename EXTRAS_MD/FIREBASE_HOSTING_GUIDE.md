# Guia Passo a Passo: Publicação Web no Firebase Hosting

Este guia descreve como configurar o ambiente, testar localmente e publicar a versão web do **Inteligência de Bolso** no **Firebase Hosting**.

---

## 1. Pré-requisitos (Instalar o Node.js)

O **Firebase CLI** é instalado via `npm`, que vem junto com o **Node.js**.

### Verificar se já está instalado
```powershell
node -v
npm -v
```

### Instalar no Windows (sem permissão de administrador)
1. Tente pelo `winget` no escopo do usuário:
   ```powershell
   winget install OpenJS.NodeJS.LTS
   ```
2. Caso o instalador peça elevação de privilégio, baixe a versão **ZIP portátil (LTS)** em [nodejs.org](https://nodejs.org/), extraia em uma pasta do seu usuário (ex.: `C:\Users\SEU_USUARIO\node`) e adicione essa pasta ao **PATH do usuário** no PowerShell:
   ```powershell
   $nodeDir = "$env:USERPROFILE\node"
   [Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";$nodeDir", "User")
   ```

> Feche e reabra o terminal após a instalação e confirme com `node -v` e `npm -v`.

---

## 2. Instalar o Firebase CLI

```powershell
npm install -g firebase-tools
```

Para validar a instalação:
```powershell
firebase --version
```

---

## 3. Autenticar e Validar Login

1. Faça login na sua conta Google vinculada ao projeto Firebase:
   ```powershell
   firebase login
   ```
2. Valide o login listando os projetos disponíveis (e anote o **Project ID** do projeto **Inteligência de Bolso**):
   ```powershell
   firebase projects:list
   ```

---

## 4. Configurar o `.firebaserc`

Na raiz do projeto, crie ou edite o arquivo `.firebaserc` apontando para o **Project ID** retornado em `firebase projects:list`:

```json
{
  "projects": {
    "default": "SEU_PROJECT_ID_AQUI"
  }
}
```

- `default`: projeto usado automaticamente pelos comandos `firebase serve` e `firebase deploy` sem precisar passar `--project`.
- Se você tiver ambientes separados (ex.: desenvolvimento e produção), pode adicionar outros aliases como `"staging"` ou `"prod"` dentro de `"projects"`.

---

## 5. Configurar o `firebase.json`

O schema padrão do Firebase inclui vários serviços (`firestore`, `functions`, `storage`, `emulators`, etc.). Como o **Inteligência de Bolso** utiliza apenas o **Google Sheets** como banco de dados e precisa publicar apenas os arquivos estáticos de `www/`, a configuração recomendada do `firebase.json` na raiz do projeto é:

```json
{
  "$schema": "https://raw.githubusercontent.com/firebase/firebase-tools/master/schema/firebase-config.json",
  "hosting": {
    "public": "www",
    "ignore": [
      "firebase.json",
      "**/.*",
      "**/node_modules/**",
      ".firebaserc",
      ".firebase/**",
      ".vscode/**",
      "README.md",
      "TECHNICAL_README.md",
      "EXTRAS_MD/**",
      "android/**",
      "tests/**"
    ],
    "cleanUrls": true,
    "trailingSlash": false,
    "headers": [
      {
        "source": "/",
        "headers": [
          {
            "key": "Cache-Control",
            "value": "no-cache"
          }
        ]
      },
      {
        "source": "/**",
        "headers": [
          {
            "key": "Cache-Control",
            "value": "no-cache"
          }
        ]
      }
    ]
  }
}
```

### Principais pontos da configuração
- `"public": "www"`: publica somente a pasta web do aplicativo (mesmo `webDir` do `capacitor.config.json`), evitando expor arquivos de configuração, `android/` ou documentações.
- `"cleanUrls": true` e `"trailingSlash": false`: mantém URLs limpas (sem `.html` e sem barra final).
- `"Cache-Control": "no-cache"`: garante que os usuários sempre carreguem a versão mais recente do app após um novo deploy.
- `"ignore"`: lista arquivos e diretórios que nunca devem ser enviados para o Hosting.

> Caso futuramente você passe a usar outros recursos do Firebase (como `firestore`, `storage`, `functions` ou `emulators`), basta adicionar as respectivas chaves no `firebase.json` conforme o schema oficial referenciado em `$schema`.

---

## 6. Testar Localmente

Para subir um servidor local simulando o Firebase Hosting:

```powershell
firebase serve --only hosting
```

O app ficará acessível no endereço exibido no terminal (por padrão `http://localhost:5000`).

> **Lembrete OAuth Web:** adicione `http://localhost:5000` e o domínio publicado `https://inteligencia-de-bolso.web.app` (e, se aplicável, `https://SEU_PROJECT_ID.firebaseapp.com`) em **Origens JavaScript autorizadas** no cliente OAuth Web do Google Cloud Console.

---

## 7. Publicar no Firebase Hosting

Para enviar o projeto para produção:

```powershell
firebase deploy --only hosting
```

Ao concluir, o terminal exibirá a URL pública (`Hosting URL`). A versão publicada está disponível em:

- [https://inteligencia-de-bolso.web.app/](https://inteligencia-de-bolso.web.app/)
