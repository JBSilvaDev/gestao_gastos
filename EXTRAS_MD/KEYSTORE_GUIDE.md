# Guia Passo a Passo: Gerar Keystore (.jks) para Android

Este guia explica como instalar o JDK, gerar um arquivo de assinatura `.jks` (Java KeyStore) para assinar builds de release do aplicativo Android (Capacitor / Gradle) e prepará-lo para uso local ou em CI/CD (GitHub Actions).

---

## 1. Pré-requisitos (Instalar o JDK)

O utilitário `keytool` vem junto com o **Java Development Kit (JDK)**.

### Verificar se já está instalado
```powershell
keytool -version
```

### Como instalar o JDK no Windows (sem permissão de administrador)

Tente primeiro pelo `winget` no escopo do usuário:

```powershell
winget install EclipseAdoptium.Temurin.17.JDK
```

Caso o instalador ainda peça permissão de administrador (UAC), use a versão **portátil (`.zip`)**:

1. Baixe o arquivo **`.zip`** (não o `.msi`) do **Temurin 17 (Windows x64)** em [adoptium.net](https://adoptium.net/).
2. Extraia para uma pasta do seu usuário, por exemplo: `C:\Users\SEU_USUARIO\jdk-17`.
3. Adicione a pasta `bin` ao **PATH do usuário** no PowerShell (sem admin):

```powershell
$jdkBin = "$env:USERPROFILE\jdk-17\bin"
[Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";$jdkBin", "User")
```

> Após a instalação, **feche e reabra o terminal** e rode `keytool -version` para confirmar.

---

## 2. Gerando o arquivo `.jks` (Keystore)

No terminal (PowerShell ou CMD), navegue até uma pasta segura (de preferência **fora** do repositório ou em um local ignorado pelo `.gitignore`) e execute:

```powershell
keytool -genkeypair -v -keystore release-key.jks -alias meu-app-alias -keyalg RSA -keysize 2048 -validity 10000
```

### O que cada parâmetro faz:
- `-keystore release-key.jks`: nome do arquivo `.jks` que será gerado.
- `-alias meu-app-alias`: apelido (alias) da chave dentro da keystore (anote esse nome).
- `-keyalg RSA`: algoritmo de criptografia.
- `-keysize 2048`: tamanho da chave em bits.
- `-validity 10000`: validade da chave em dias (~27 anos).

### Durante a execução, o `keytool` vai pedir:
1. **Senha da Keystore** (mínimo 6 caracteres) — **anote em local seguro**.
2. **Nome e Sobrenome**, **Unidade Organizacional**, **Organização**, **Cidade**, **Estado** e **Código do País** (ex: `BR`).
3. Confirmação dos dados (`sim` ou `yes`).
4. **Senha da Chave (Key Password)** — pressione `Enter` para usar a mesma senha da Keystore, ou defina uma senha específica.

Ao final, o arquivo `release-key.jks` será criado no diretório atual.

---

## 3. Convertendo para Base64 (para GitHub Actions / CI)

Se você for usar a keystore em pipelines do GitHub Actions, geralmente é necessário salvar o arquivo em Base64 como *Secret* no repositório.

No PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("release-key.jks")) | Set-Clipboard
```

Esse comando copia a string Base64 diretamente para a área de transferência, pronta para colar nos **Secrets** do GitHub (`Settings > Secrets and variables > Actions > Repository secrets`).

### Secrets necessárias no GitHub Actions

Cadastre ou atualize exatamente estas 4 secrets no repositório:

| Secret | Valor |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | String Base64 gerada pelo comando acima |
| `ANDROID_KEYSTORE_PASSWORD` | Senha da keystore |
| `ANDROID_KEY_ALIAS` | Apelido (`-alias`) da chave dentro do `.jks` (no exemplo deste guia: `meu-app-alias`) |
| `ANDROID_KEY_PASSWORD` | Senha da chave (se apertou `Enter` na criação, é a mesma senha da keystore) |

> **Esqueceu o alias?** Rode `keytool -list -keystore release-key.jks` e digite a senha da keystore. O texto antes da primeira vírgula na linha `PrivateKeyEntry` é o valor exato de `ANDROID_KEY_ALIAS`.

---

## 4. Obter o SHA-1 da Keystore (Google Cloud OAuth / Firebase)

Se você já gerou a keystore e precisa apenas do **SHA-1** para cadastrar no Google Cloud Console, **não** gere uma nova chave — apenas liste os dados da keystore existente:

```powershell
keytool -list -v -keystore release-key.jks -alias meu-app-alias
```

Copie o valor exibido em **SHA1**.

---

## 5. Boas Práticas de Segurança

- **Nunca faça commit** do arquivo `.jks` ou `.keystore` nem das senhas no repositório Git.
- Certifique-se de que `*.jks` e `*.keystore` estejam listados no `.gitignore`.
- **Guarde um backup** do arquivo `.jks`, do `alias` e das senhas em um gerenciador de senhas ou cofre seguro. Se você perder a keystore, não será possível atualizar o app publicado na Google Play Store com a mesma assinatura.
