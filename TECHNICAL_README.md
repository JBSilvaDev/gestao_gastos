# Documentação Técnica — Gestão de Gastos

Aplicativo mobile de gestão de gastos desenvolvido com **Capacitor** (`@capacitor/core` e `@capacitor/android` v9.2.0) e assets web em `www/`.

---

## 1. Estrutura do Projeto

- `www/`: arquivos estáticos da aplicação web (`webDir` configurado no `capacitor.config.json`).
- `android/`: projeto nativo Android gerado e sincronizado via Capacitor.
- `.github/workflows/build-apk.yml`: pipeline de CI no GitHub Actions para geração do APK de debug.
- `EXTRAS_MD/`: guias auxiliares de configuração (Keystore Android e Google Cloud OAuth).
- `capacitor.config.json`: configuração do Capacitor (`appId: com.gestaogastos.app`, `appName: Gestão de Gastos`).

---

## 2. Pré-requisitos

- **Node.js** 22+
- **Java JDK** 21 (para builds Android/Gradle)
- **Android Studio / Android SDK** (para execução local em emulador ou dispositivo)

---

## 3. Comandos Principais

```powershell
# Instalar dependências
npm install

# Sincronizar assets web com o projeto Android
npm run cap:sync

# Abrir o projeto no Android Studio
npm run cap:open
```

---

## 4. Build & CI/CD (GitHub Actions)

O workflow `.github/workflows/build-apk.yml` é disparado em `push` para `main` ou manualmente via `workflow_dispatch`:
1. Configura Node.js 22 e Java JDK 21 (Temurin).
2. Executa `npm ci`, `npm run build` e `npx cap sync android`.
3. Executa `./gradlew assembleDebug` em `android/`.
4. Publica o artefato `gestao-gastos-debug-apk` (`android/app/build/outputs/apk/debug/app-debug.apk`).
