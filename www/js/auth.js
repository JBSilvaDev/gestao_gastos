let nativeGoogleInitialized = false;

async function completeLoginWithToken(token, expiresIn = 3600, isRenewal = false) {
  accessToken = token;
  const expiresAt = Date.now() + ((expiresIn || 3600) - 60) * 1000;
  clearLoginError();

  localStorage.setItem(STORAGE_TOKEN_KEY, accessToken);
  localStorage.setItem(STORAGE_EXPIRES_KEY, String(expiresAt));

  if (isRenewal) return accessToken;

  const email = await fetchUserEmail(accessToken);
  localStorage.setItem(STORAGE_EMAIL_KEY, email || 'Conectado');

  userEmailEl.textContent = localStorage.getItem(STORAGE_NAME_KEY) || email || 'Conectado';
  renderUserAvatar();

  loginScreen.classList.add('hidden');
  appScreen.classList.remove('hidden');
  switchTab('dashboard');
  await loadTransactions();
  if (typeof updateAiTabVisibility === 'function') updateAiTabVisibility();
  return accessToken;
}

async function loginWithNativeGoogle(isRenewal = false) {
  const SocialLogin = window.Capacitor?.Plugins?.SocialLogin;
  if (!SocialLogin) {
    const msg = 'Plugin nativo de login do Google não encontrado.';
    if (isRenewal) throw new Error(msg);
    showLoginError(msg);
    return null;
  }

  try {
    if (!nativeGoogleInitialized) {
      await SocialLogin.initialize({
        google: { webClientId: GOOGLE_CLIENT_ID },
      });
      nativeGoogleInitialized = true;
    }

    const res = await SocialLogin.login({
      provider: 'google',
      options: { scopes: GOOGLE_SCOPES.split(' ') },
    });

    const token = res?.result?.accessToken?.token;
    if (!token) {
      throw new Error('Token de acesso não retornado pelo Google.');
    }

    return await completeLoginWithToken(token, 3600, isRenewal);
  } catch (err) {
    const msg = err?.message || 'Erro na autenticação com o Google.';
    if (isRenewal) throw new Error(`Sessão expirada: ${msg}`);
    showLoginError(`Erro na autenticação: ${msg}`);
    return null;
  }
}

function initGoogleAuth() {
  if (window.Capacitor?.isNativePlatform?.()) return;
  if (!window.google?.accounts?.oauth2) {
    showLoginError('Biblioteca do Google não carregou. Verifique sua conexão.');
    return;
  }

  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: GOOGLE_SCOPES,
    include_granted_scopes: true,
    callback: async (tokenResponse) => {
      if (tokenResponse.error) {
        if (tokenRenewalPromise?._reject) {
          tokenRenewalPromise._reject(new Error(`Sessão expirada: ${tokenResponse.error}`));
          return;
        }
        showLoginError(`Erro na autenticação: ${tokenResponse.error}`);
        return;
      }

      if (tokenRenewalPromise?._resolve) {
        await completeLoginWithToken(tokenResponse.access_token, tokenResponse.expires_in, true);
        tokenRenewalPromise._resolve(accessToken);
        return;
      }

      await completeLoginWithToken(tokenResponse.access_token, tokenResponse.expires_in, false);
    },
  });
}

btnGoogleLogin.addEventListener('click', () => {
  clearLoginError();
  if (window.Capacitor?.isNativePlatform?.()) {
    loginWithNativeGoogle(false);
    return;
  }
  if (!tokenClient) initGoogleAuth();
  if (tokenClient) tokenClient.requestAccessToken({ prompt: 'consent' });
});

btnLogout.addEventListener('click', () => {
  if (window.Capacitor?.isNativePlatform?.()) {
    window.Capacitor?.Plugins?.SocialLogin?.logout({ provider: 'google' }).catch(() => {});
  } else if (accessToken && window.google?.accounts?.oauth2) {
    google.accounts.oauth2.revoke(accessToken);
  }
  accessToken = null;
  tokenRenewalPromise = null;
  transactions = [];
  sheetLastRow = 1;
  selectedExpenseIdx = null;
  expensePieSlices = [];
  draw3DPieExpenses();
  if (typeof resetAiChat === 'function') resetAiChat();
  if (typeof resetHomeAiInsights === 'function') resetHomeAiInsights();
  document.getElementById('nav-btn-ai')?.classList.add('hidden');
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_EXPIRES_KEY);
  localStorage.removeItem(STORAGE_EMAIL_KEY);
  localStorage.removeItem(STORAGE_NAME_KEY);
  localStorage.removeItem(STORAGE_PICTURE_KEY);
  renderUserAvatar();
  userEmailEl.textContent = '';
  appScreen.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  btnBiometricLogin?.classList.add('hidden');
});

const btnBiometricLogin = document.getElementById('btn-biometric-login');

function getBiometricPlugin() {
  const plugins = window.Capacitor?.Plugins;
  if (!plugins) return null;
  return plugins.BiometricAuthNative || plugins.BiometricAuth || null;
}

async function promptBiometricAuth(plugin) {
  const options = {
    reason: 'Desbloqueie para acessar o Inteligência de Bolso',
    cancelTitle: 'Cancelar',
    allowDeviceCredential: true,
    androidTitle: 'Inteligência de Bolso',
    androidSubtitle: 'Confirme sua digital para continuar',
  };
  if (typeof plugin.internalAuthenticate === 'function') {
    return plugin.internalAuthenticate(options);
  }
  return plugin.authenticate(options);
}

async function unlockWithBiometrics(isManualClick = false) {
  clearLoginError();
  const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY);
  const expiresAt = Number(localStorage.getItem(STORAGE_EXPIRES_KEY) || 0);
  const hasValidToken = Boolean(savedToken && Date.now() < expiresAt);
  const BiometricAuth = getBiometricPlugin();

  if (window.Capacitor?.isNativePlatform?.() && BiometricAuth) {
    try {
      const info = await BiometricAuth.checkBiometry();
      if (info?.isAvailable || info?.deviceIsSecure) {
        await promptBiometricAuth(BiometricAuth);
      } else if (isManualClick) {
        showLoginError('Biometria indisponível neste aparelho. Entre com o Google.');
        return;
      }
    } catch (err) {
      showLoginError('Autenticação biométrica cancelada. Tente novamente ou entre com o Google.');
      return;
    }
  } else if (isManualClick) {
    showLoginError('Plugin de biometria não encontrado. Entre com o Google.');
    return;
  }

  if (hasValidToken) {
    accessToken = savedToken;
    userEmailEl.textContent = localStorage.getItem(STORAGE_NAME_KEY) || localStorage.getItem(STORAGE_EMAIL_KEY) || 'Conectado';
    if (!localStorage.getItem(STORAGE_NAME_KEY)) {
      fetchUserEmail(accessToken).then(() => {
        const name = localStorage.getItem(STORAGE_NAME_KEY);
        if (name) userEmailEl.textContent = name;
        renderUserAvatar();
      }).catch(() => {});
    }
    loginScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');
    switchTab('dashboard');
    await loadTransactions();
    if (typeof updateAiTabVisibility === 'function') updateAiTabVisibility();
    return;
  }

  if (window.Capacitor?.isNativePlatform?.()) {
    await loginWithNativeGoogle(false);
  }
}

if (btnBiometricLogin) {
  btnBiometricLogin.addEventListener('click', () => {
    unlockWithBiometrics(true);
  });
}

window.addEventListener('load', async () => {
  if (window.google?.accounts?.oauth2) {
    initGoogleAuth();
  }

  const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY);
  const expiresAt = Number(localStorage.getItem(STORAGE_EXPIRES_KEY) || 0);
  const savedEmail = localStorage.getItem(STORAGE_EMAIL_KEY);
  const hasValidToken = Boolean(savedToken && Date.now() < expiresAt);
  const BiometricAuth = getBiometricPlugin();

  if (window.Capacitor?.isNativePlatform?.() && (hasValidToken || savedEmail)) {
    if (btnBiometricLogin && BiometricAuth) {
      btnBiometricLogin.classList.remove('hidden');
    }
    await unlockWithBiometrics(false);
    return;
  }

  if (hasValidToken) {
    await unlockWithBiometrics(false);
  }
});

