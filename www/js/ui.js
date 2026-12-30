function getVisibleNavTabs() {
  if (!bottomNav) return ['dashboard', 'transactions'];
  return Array.from(bottomNav.querySelectorAll('.nav-btn:not(.hidden)'))
    .map((btn) => btn.dataset.tab)
    .filter(Boolean);
}

function updateNavIndicator(tabName = currentTab) {
  if (!bottomNav || !navIndicator) return;
  const activeBtn = bottomNav.querySelector(`.nav-btn[data-tab="${tabName}"]:not(.hidden)`);
  if (!activeBtn || activeBtn.offsetWidth === 0) {
    navIndicator.style.opacity = '0';
    return;
  }
  navIndicator.style.width = `${activeBtn.offsetWidth}px`;
  navIndicator.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
  navIndicator.style.opacity = '1';
}

window.updateNavIndicator = updateNavIndicator;
window.addEventListener('resize', () => updateNavIndicator());

function switchTab(tabName) {
  const order = getVisibleNavTabs();
  const prevIdx = order.indexOf(currentTab);
  const nextIdx = order.indexOf(tabName);
  let animClass = '';

  if (currentTab && currentTab !== tabName) {
    if (prevIdx !== -1 && nextIdx !== -1) {
      animClass = nextIdx > prevIdx ? 'tab-enter-right' : 'tab-enter-left';
    } else if (tabName === 'form') {
      animClass = 'tab-enter-up';
    } else {
      animClass = 'tab-enter-left';
    }
  }

  Object.entries(tabViews).forEach(([key, el]) => {
    el.classList.remove('tab-enter-right', 'tab-enter-left', 'tab-enter-up');
    el.classList.toggle('hidden', key !== tabName);
  });

  if (animClass && tabViews[tabName]) {
    void tabViews[tabName].offsetWidth;
    tabViews[tabName].classList.add(animClass);
  }

  navButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  if (navFab) {
    navFab.classList.toggle('hidden', tabName === 'form' || tabName === 'ai' || tabName === 'about');
  }
  if (tabName === 'about') {
    renderAboutUserInfo();
  }

  currentTab = tabName;
  requestAnimationFrame(() => {
    updateNavIndicator(tabName);
    if (tabName === 'ai') {
      const aiMsgs = document.getElementById('ai-messages');
      if (aiMsgs) aiMsgs.scrollTop = aiMsgs.scrollHeight;
    }
  });
}


const EYE_OPEN_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_CLOSED_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

function updateEyeIcons() {
  const svg = hideValues ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
  btnToggleEye.innerHTML = svg;
  btnToggleEyeTx.innerHTML = svg;
}

function toggleHideValues() {
  hideValues = !hideValues;
  updateEyeIcons();
  renderAll();
}
function applyTheme(theme) {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = normalized;
  localStorage.setItem(STORAGE_THEME_KEY, normalized);
  if (btnThemeToggle) {
    btnThemeToggle.textContent = normalized === 'dark' ? '☀️' : '🌙';
    btnThemeToggle.title = normalized === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro';
  }
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  applyTheme(current === 'dark' ? 'light' : 'dark');
  renderAll();
}

applyTheme(localStorage.getItem(STORAGE_THEME_KEY) || 'dark');
if (btnThemeToggle) {
  btnThemeToggle.addEventListener('click', toggleTheme);
}

updateEyeIcons();
btnToggleEye.addEventListener('click', toggleHideValues);
btnToggleEyeTx.addEventListener('click', toggleHideValues);
periodBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  periodMenu.classList.toggle('hidden');
});
document.addEventListener('click', (e) => {
  periodMenu.classList.add('hidden');
  if (selectedExpenseIdx !== null && !e.target.closest('#chart-expenses, #expense-legend')) {
    applyExpenseSelection(null);
  }
});

function extractSpreadsheetId(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  const urlMatch = val.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return urlMatch ? urlMatch[1] : val;
}

function maskSpreadsheetId(id) {
  const clean = String(id || '').trim();
  if (!clean) return 'Cole o ID ou link da planilha...';
  if (clean.length <= 12) return `${clean.slice(0, 3)}...${clean.slice(-3)}`;
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

function initSpreadsheetModal() {
  const btnOpen = document.getElementById('btn-config-spreadsheet');
  const modal = document.getElementById('spreadsheet-modal');
  const form = document.getElementById('spreadsheet-form');
  const input = document.getElementById('spreadsheet-input');
  const errorEl = document.getElementById('spreadsheet-error');
  const cancelBtn = document.getElementById('spreadsheet-cancel-btn');
  const confirmBtn = document.getElementById('spreadsheet-confirm-btn');
  const userMenu = document.getElementById('user-menu');

  if (!btnOpen || !modal || !form || !input) return;

  const showError = (msg) => {
    if (!errorEl) return;
    errorEl.textContent = msg;
    errorEl.classList.remove('hidden');
  };

  const closeModal = () => {
    modal.classList.add('hidden');
    if (errorEl) errorEl.classList.add('hidden');
    input.value = '';
  };

  btnOpen.addEventListener('click', (e) => {
    e.stopPropagation();
    if (userMenu) userMenu.classList.add('hidden');
    if (errorEl) errorEl.classList.add('hidden');
    const savedUserId = (localStorage.getItem(STORAGE_SPREADSHEET_ID_KEY) || '').trim();
    const displayId = savedUserId || DEFAULT_SPREADSHEET_ID;
    input.value = '';
    input.placeholder = maskSpreadsheetId(displayId);
    modal.classList.remove('hidden');
    input.focus();
  });

  if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newId = extractSpreadsheetId(input.value);
    if (!/^[a-zA-Z0-9-_]{15,}$/.test(newId)) {
      showError('Informe um ID ou link válido de planilha Google Sheets.');
      return;
    }

    if (errorEl) errorEl.classList.add('hidden');
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Validando...';
    }

    try {
      const meta = await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(newId)}?fields=properties.title,sheets.properties(sheetId,title)`
      );
      const baseSheet = (meta.sheets || []).find(
        (s) => String(s.properties?.title || '').trim().toLowerCase() === SHEET_NAME.toLowerCase()
      );
      if (!baseSheet?.properties || baseSheet.properties.sheetId === undefined || baseSheet.properties.sheetId === null) {
        throw new Error(`Aba "${SHEET_NAME}" não encontrada nesta planilha.`);
      }

      SPREADSHEET_ID = newId;
      localStorage.setItem(STORAGE_SPREADSHEET_ID_KEY, newId);
      baseSheetGid = baseSheet.properties.sheetId;
      baseSheetGidSpreadsheetId = newId;
      cardExtractSheetEnsured = false;
      cardExtractSheetName = CARD_EXTRACT_SHEET;
      cardExtractSheetGid = null;
      cardExtractLastRow = 1;
      sheetLastRow = 1;
      transactions = [];
      cardExtractItems = [];
      cardItemsByParentUuid = {};
      closeModal();

      if (typeof resetHomeAiInsights === 'function') resetHomeAiInsights();
      if (typeof resetAiChat === 'function') resetAiChat();
      await loadTransactions(true);
      if (typeof updateAiTabVisibility === 'function') updateAiTabVisibility();
      if (typeof loadHomeAiInsights === 'function') loadHomeAiInsights();
      setStatus('Planilha atualizada com sucesso!');
      setTimeout(() => setStatus(''), 3000);
    } catch (err) {
      showError(err?.message || 'Não foi possível acessar esta planilha. Verifique o ID e as permissões.');
    } finally {
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Validar e Salvar';
      }
    }
  });
}
function initGlobalButtonGuard() {
  let globalClickShieldUntil = 0;

  // Ao fechar qualquer modal (.modal-overlay -> .hidden), bloqueia click-through nos elementos de trás
  if (typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target.classList?.contains('hidden')) {
          globalClickShieldUntil = Date.now() + 450;
          break;
        }
      }
    });
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      observer.observe(overlay, { attributes: true, attributeFilter: ['class'] });
    });
  }

  document.addEventListener(
    'pointerdown',
    (e) => {
      const btn = e.target?.closest?.('button');
      if (!btn || btn.disabled || btn.id === 'ai-mic-btn') return;
      btn.classList.add('is-tapped');
      clearTimeout(btn._tapTimer);
      btn._tapTimer = setTimeout(() => btn.classList.remove('is-tapped'), 150);
    },
    { passive: true }
  );

  document.addEventListener(
    'click',
    (e) => {
      const now = Date.now();
      if (now < globalClickShieldUntil) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }

      const btn = e.target?.closest?.('button');
      if (!btn || btn.disabled) return;
      if (btn.matches('.ai-audio-play-btn, .ai-audio-speed-btn, #btn-toggle-eye, #btn-toggle-eye-tx')) return;

      const last = Number(btn.dataset.lastClickAt || 0);
      if (last && now - last < 500) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      btn.dataset.lastClickAt = String(now);
    },
    true
  );
}
initGlobalButtonGuard();

initSpreadsheetModal();

(() => {
  const balanceHeroEl = document.querySelector('#tab-dashboard .balance-hero');
  if (!balanceHeroEl) return;

  const COMPACT_ENTER_Y = 110;
  const COMPACT_EXIT_Y = 16;
  const MIN_SCROLLABLE_RANGE = 140;
  const TOGGLE_COOLDOWN_MS = 240;

  let isHeroCompact = false;
  let lastToggleAt = 0;
  let scrollRafId = null;
  let cooldownTimer = null;

  const updateHeroCompactState = () => {
    scrollRafId = null;
    if (currentTab !== 'dashboard') return;

    const now = performance.now();
    const remaining = TOGGLE_COOLDOWN_MS - (now - lastToggleAt);
    if (remaining > 0) {
      if (!cooldownTimer) {
        cooldownTimer = window.setTimeout(() => {
          cooldownTimer = null;
          updateHeroCompactState();
        }, remaining);
      }
      return;
    }

    const y = window.scrollY || window.pageYOffset || 0;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

    if (!isHeroCompact && y > COMPACT_ENTER_Y && maxScroll > MIN_SCROLLABLE_RANGE) {
      isHeroCompact = true;
      lastToggleAt = now;
      balanceHeroEl.classList.add('is-compact');
    } else if (isHeroCompact && y <= COMPACT_EXIT_Y) {
      isHeroCompact = false;
      lastToggleAt = now;
      balanceHeroEl.classList.remove('is-compact');
    }
  };

  window.addEventListener(
    'scroll',
    () => {
      if (scrollRafId !== null) return;
      scrollRafId = window.requestAnimationFrame(updateHeroCompactState);
    },
    { passive: true }
  );
})();

navButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.tab === 'form') resetForm();
    switchTab(btn.dataset.tab);
  });
});

(function initAppGestures() {
  const container = document.querySelector('main.container');
  const pullIndicator = document.getElementById('pull-refresh-indicator');
  const pullText = pullIndicator?.querySelector('.pull-refresh-text');
  const pullIcon = pullIndicator?.querySelector('.pull-refresh-icon');
  if (!container) return;

  const PULL_THRESHOLD = 64;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let axis = null; // 'x' | 'y-refresh' | 'scroll'
  let activeEl = null;
  let pullDist = 0;
  let isRefreshing = false;

  function resetPullIndicator() {
    if (!pullIndicator) return;
    pullIndicator.style.transition = 'height 0.22s ease, opacity 0.2s ease, margin-bottom 0.22s ease';
    pullIndicator.style.height = '0px';
    pullIndicator.style.opacity = '0';
    pullIndicator.classList.remove('visible', 'ready', 'refreshing');
    if (pullIcon) pullIcon.textContent = '↓';
    if (pullText) pullText.textContent = 'Puxe para atualizar';
  }

  container.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1 || isRefreshing) return;
      if (document.querySelector('.modal-overlay:not(.hidden)')) return;
      if (e.target.closest('input, textarea, select, option, [contenteditable="true"]')) return;

      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      startTime = Date.now();
      axis = null;
      pullDist = 0;
      activeEl = tabViews[currentTab] || null;
    },
    { passive: true },
  );

  container.addEventListener(
    'touchmove',
    (e) => {
      if (!activeEl || axis === 'scroll' || isRefreshing || e.touches.length !== 1) return;

      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (axis === null) {
        if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;

        // Exige gesto reto: horizontal (dx > 2*dy) ou vertical para baixo no topo (dy > 2*dx)
        if (currentTab !== 'form' && Math.abs(dx) > Math.abs(dy) * 2) {
          axis = 'x';
        } else if (dy > 0 && dy > Math.abs(dx) * 2) {
          const scrollParent = e.target.closest('#ai-messages, .period-menu, .user-menu');
          const atPageTop = (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
          const atInnerTop = !scrollParent || scrollParent.scrollTop <= 0;
          axis = atPageTop && atInnerTop ? 'y-refresh' : 'scroll';
        } else {
          axis = 'scroll';
        }

        if (axis === 'scroll') return;
      }

      if (axis === 'x') {
        e.preventDefault();
        const order = getVisibleNavTabs();
        const idx = order.indexOf(currentTab);
        const hasTarget = (dx < 0 && idx < order.length - 1) || (dx > 0 && idx > 0);
        const factor = hasTarget ? 0.32 : 0.1;
        const offsetX = Math.max(-90, Math.min(90, dx * factor));

        activeEl.style.transition = 'none';
        activeEl.style.transform = `translateX(${offsetX}px)`;
        if (hasTarget) {
          activeEl.style.opacity = String(Math.max(0.6, 1 - Math.abs(dx) / 500));
        }
      } else if (axis === 'y-refresh' && pullIndicator) {
        e.preventDefault();
        const clampedDy = Math.max(0, dy);
        pullDist = Math.min(96, Math.pow(clampedDy, 0.85));

        pullIndicator.style.transition = 'none';
        pullIndicator.style.height = `${Math.min(44, pullDist * 0.65)}px`;
        pullIndicator.style.opacity = String(Math.min(1, pullDist / 36));
        pullIndicator.classList.add('visible');

        const isReady = pullDist >= PULL_THRESHOLD;
        pullIndicator.classList.toggle('ready', isReady);
        if (pullText) {
          pullText.textContent = isReady ? 'Solte para atualizar' : 'Puxe para atualizar';
        }

        activeEl.style.transition = 'none';
        activeEl.style.transform = `translateY(${pullDist * 0.3}px)`;
      }
    },
    { passive: false },
  );

  async function finishGesture(e, cancelled) {
    if (!activeEl) return;
    const el = activeEl;
    const gestureAxis = axis;
    activeEl = null;
    axis = null;

    if (gestureAxis === 'x') {
      const touch = e.changedTouches && e.changedTouches[0];
      const dx = touch ? touch.clientX - startX : 0;
      const elapsed = Date.now() - startTime;
      const order = getVisibleNavTabs();
      const idx = order.indexOf(currentTab);
      const targetTab = dx < 0 ? order[idx + 1] : order[idx - 1];
      const shouldSwitch = !cancelled && Boolean(targetTab) && (Math.abs(dx) >= 65 || (Math.abs(dx) >= 32 && elapsed < 260));

      if (shouldSwitch) {
        el.style.transition = '';
        el.style.transform = '';
        el.style.opacity = '';
        switchTab(targetTab);
      } else {
        el.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease';
        el.style.transform = '';
        el.style.opacity = '';
        setTimeout(() => {
          if (el.style.transition.includes('cubic-bezier')) {
            el.style.transition = '';
          }
        }, 240);
      }
    } else if (gestureAxis === 'y-refresh') {
      el.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = '';
      setTimeout(() => {
        if (el.style.transition.includes('cubic-bezier')) {
          el.style.transition = '';
        }
      }, 240);

      if (!cancelled && pullDist >= PULL_THRESHOLD && !isRefreshing) {
        isRefreshing = true;
        if (pullIndicator) {
          pullIndicator.style.transition = 'height 0.2s ease, opacity 0.2s ease';
          pullIndicator.style.height = '40px';
          pullIndicator.style.opacity = '1';
          pullIndicator.classList.remove('ready');
          pullIndicator.classList.add('visible', 'refreshing');
          if (pullIcon) pullIcon.textContent = '↻';
          if (pullText) pullText.textContent = 'Atualizando...';
        }
        try {
          await loadTransactions();
        } finally {
          isRefreshing = false;
          resetPullIndicator();
        }
      } else {
        resetPullIndicator();
      }
    }
  }

  container.addEventListener('touchend', (e) => finishGesture(e, false), { passive: true });
  container.addEventListener('touchcancel', (e) => finishGesture(e, true), { passive: true });
})();


function renderAboutUserInfo() {
  const nameEl = document.getElementById('about-user-name');
  const emailEl = document.getElementById('about-user-email');
  const avatarEl = document.getElementById('about-user-avatar');

  const storedName = localStorage.getItem(STORAGE_NAME_KEY);
  const storedEmail = localStorage.getItem(STORAGE_EMAIL_KEY);
  const pic = localStorage.getItem(STORAGE_PICTURE_KEY);

  if (nameEl) nameEl.textContent = storedName || 'Usuário conectado';
  if (emailEl) {
    emailEl.textContent = storedEmail && storedEmail !== 'Conectado' ? storedEmail : 'E-mail não disponível';
  }
  if (avatarEl) {
    if (pic) {
      avatarEl.innerHTML = '';
      const img = document.createElement('img');
      img.src = pic;
      img.alt = 'Avatar do usuário';
      img.className = 'avatar-img';
      img.referrerPolicy = 'no-referrer';
      avatarEl.appendChild(img);
    } else {
      avatarEl.textContent = '👤';
    }
  }
}

function renderUserAvatar() {
  const avatarEl = document.querySelector('.topbar-user .avatar');
  if (!avatarEl) return;
  const pic = localStorage.getItem(STORAGE_PICTURE_KEY);
  if (pic) {
    avatarEl.innerHTML = '';
    const img = document.createElement('img');
    img.src = pic;
    img.alt = 'Avatar';
    img.className = 'avatar-img';
    img.referrerPolicy = 'no-referrer';
    avatarEl.appendChild(img);
  } else {
    avatarEl.textContent = '👤';
  }
}
renderUserAvatar();
const userMenuTrigger = document.getElementById('user-menu-trigger');
const userMenu = document.getElementById('user-menu');
const btnAbout = document.getElementById('btn-about');
const btnAboutBack = document.getElementById('btn-about-back');
if (userMenuTrigger && userMenu) {
  userMenuTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    userMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', () => {
    userMenu.classList.add('hidden');
  });
}
if (btnAbout && userMenu) {
  btnAbout.addEventListener('click', (e) => {
    e.stopPropagation();
    userMenu.classList.add('hidden');
    switchTab('about');
  });
}
if (btnAboutBack) {
  btnAboutBack.addEventListener('click', () => {
    switchTab('dashboard');
  });
}

