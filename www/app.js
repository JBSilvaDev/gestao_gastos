const GOOGLE_CLIENT_ID = '790664424495-f0kjnrm67mfa4c9r6k3c1ta00dckfg86.apps.googleusercontent.com';
const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile';
const DEFAULT_SPREADSHEET_ID = '15W20bARXrzi-pmdkGk5TTFyZbceGfHdBZibFfptjh8w';
const STORAGE_SPREADSHEET_ID_KEY = 'gg_spreadsheet_id';
let SPREADSHEET_ID = localStorage.getItem(STORAGE_SPREADSHEET_ID_KEY) || DEFAULT_SPREADSHEET_ID;
const SHEET_NAME = 'Base_Dados';
let baseSheetGid = null;
let baseSheetGidSpreadsheetId = null;
const CARD_EXTRACT_SHEET = 'Extrato_Cartao';
const CARD_EXTRACT_HEADERS = ['UUID', 'Parent_UUID', 'Data', 'Descrição', 'Valor', 'Recorrente', 'Qtd_Recorrencia', 'Fechamento', 'Ativo', 'Created_At', 'Updated_At', 'Created_By'];

const STORAGE_TOKEN_KEY = 'gg_access_token';
const STORAGE_EXPIRES_KEY = 'gg_token_expires_at';
const STORAGE_EMAIL_KEY = 'gg_user_email';
const STORAGE_NAME_KEY = 'gg_user_name';
const STORAGE_PICTURE_KEY = 'gg_user_picture';
const STORAGE_THEME_KEY = 'gg_theme';

const CHART_COLORS = ['#f59e0b', '#8b5cf6', '#ef4444', '#3b82f6', '#ec4899', '#10b981'];

(() => {
  const origAdd = EventTarget.prototype.addEventListener;
  const origRemove = EventTarget.prototype.removeEventListener;
  const wrappedListeners = new WeakMap();

  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (
      typeof listener === 'function' &&
      ((type === 'click' && this instanceof HTMLButtonElement) ||
        (type === 'submit' && this instanceof HTMLFormElement && this.id !== 'ai-chat-form'))
    ) {
      let wrapped = wrappedListeners.get(listener);
      if (!wrapped) {
        wrapped = function (e) {
          if (type === 'click' && this instanceof HTMLButtonElement) {
            if (this.matches('.ai-audio-play-btn, .ai-audio-speed-btn, #btn-toggle-eye, #btn-toggle-eye-tx')) {
              return listener.call(this, e);
            }
            if (this._asyncBusy) return;
            const res = listener.call(this, e);
            if (res && typeof res.then === 'function') {
              this._asyncBusy = true;
              const prevDisabled = this.disabled;
              if (!this.classList.contains('is-stop')) this.disabled = true;
              Promise.resolve(res).finally(() => {
                this._asyncBusy = false;
                if (!this.classList.contains('is-stop')) this.disabled = prevDisabled;
              });
            }
            return res;
          }

          if (type === 'submit' && this instanceof HTMLFormElement) {
            if (this._asyncSubmitBusy) {
              e.preventDefault();
              return;
            }
            const res = listener.call(this, e);
            if (res && typeof res.then === 'function') {
              this._asyncSubmitBusy = true;
              const submitBtn = this.querySelector('button[type="submit"]');
              if (submitBtn) submitBtn.disabled = true;
              Promise.resolve(res).finally(() => {
                this._asyncSubmitBusy = false;
                if (submitBtn) submitBtn.disabled = false;
              });
            }
            return res;
          }

          return listener.call(this, e);
        };
        wrappedListeners.set(listener, wrapped);
      }
      return origAdd.call(this, type, wrapped, options);
    }
    return origAdd.call(this, type, listener, options);
  };

  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    const wrapped = typeof listener === 'function' ? wrappedListeners.get(listener) : null;
    return origRemove.call(this, type, wrapped || listener, options);
  };
})();

let tokenClient = null;
let accessToken = null;
let tokenRenewalPromise = null;
let transactions = [];
let cardExtractItems = [];
let cardItemsByParentUuid = {};
let cardExtractSheetEnsured = false;
let cardExtractSheetName = CARD_EXTRACT_SHEET;
let cardExtractSheetGid = null;
let cardExtractLastRow = 1;
let sheetLastRow = 1;
let hideValues = true;
const getCurrentAnoMes = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
let selectedPeriod = getCurrentAnoMes();

let selectedExpenseIdx = null;
let activeExpenseCount = 0;
let expensePieSlices = [];
let expensePieAnimId = null;
let expensePieRotation = -Math.PI / 2;
let targetPieRotation = -Math.PI / 2;
let expenseItemsByCategory = {};

function syncExpensePieAngles() {
  let cursor = expensePieRotation;
  for (const slice of expensePieSlices) {
    slice.startAngle = cursor;
    slice.endAngle = cursor + slice.sweep;
    slice.midAngle = cursor + slice.sweep / 2;
    cursor = slice.endAngle;
  }
}

function shadeHexColor(hex, factor) {
  const clean = String(hex || '#3b82f6').replace('#', '');
  const num = parseInt(clean, 16);
  const r = Math.min(255, Math.max(0, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((num & 255) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

function draw3DPieExpenses() {
  const canvas = document.getElementById('chart-expenses');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || 180;
  const height = rect.height || 155;
  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(width * dpr);
  const targetH = Math.round(height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (expensePieSlices.length === 0) return;

  const tiltY = 0.46;
  const depth = 14;
  const rx = Math.min(width * 0.4, (height - depth - 24) * 0.68);
  const ry = rx * tiltY;
  const cx = width / 2;
  const cy = (height - depth) / 2 + 4;

  // Sombra ambiente da pizza inteira sobre a superfície
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy + depth + 4, rx * 0.98, ry * 0.98, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.filter = 'blur(6px)';
  ctx.fill();
  ctx.restore();

  // Painter's algorithm: desenha de trás para frente, mantendo a fatia erguida por cima
  const ordered = [...expensePieSlices].sort((a, b) => {
    const aLifted = a.lift > 0.5 ? 1 : 0;
    const bLifted = b.lift > 0.5 ? 1 : 0;
    if (aLifted !== bLifted) return aLifted - bLifted;
    return Math.sin(a.midAngle) - Math.sin(b.midAngle);
  });

  for (const slice of ordered) {
    const isSelectedSlice = selectedExpenseIdx === slice.index && slice.offset > 0.5;
    const scale = 1 + ((slice.lift || 0) / 18) * 0.08;
    const sRx = rx * scale;
    const sRy = ry * scale;
    const ox = Math.cos(slice.midAngle) * slice.offset;
    const oy = Math.sin(slice.midAngle) * slice.offset * tiltY;
    const scx = cx + ox;
    const scy = cy + oy - (slice.lift || 0);

    // Sombra projetada na "forma" abaixo da fatia erguida
    if (slice.lift > 0.5) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(scx, cy + oy + depth * 0.6);
      ctx.ellipse(scx, cy + oy + depth * 0.6, sRx * 0.96, sRy * 0.96, 0, slice.startAngle, slice.endAngle);
      ctx.closePath();
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.32, (slice.lift / 18) * 0.32).toFixed(2)})`;
      ctx.filter = 'blur(4px)';
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    if (slice.lift > 0.5) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 6;
    }

    // Iluminação direcional cilíndrica na parede externa
    const rimGrad = ctx.createLinearGradient(scx - sRx, scy, scx + sRx, scy);
    rimGrad.addColorStop(0, shadeHexColor(slice.color, 0.85));
    rimGrad.addColorStop(0.45, shadeHexColor(slice.color, 0.68));
    rimGrad.addColorStop(1, shadeHexColor(slice.color, 0.42));

    // Parede lateral esquerda/direita com sombreamento baseado no ângulo da face
    const drawCutWall = (angle, isStart) => {
      const ex = scx + Math.cos(angle) * sRx;
      const ey = scy + Math.sin(angle) * sRy;
      const normalFactor = isStart ? Math.sin(angle + 0.6) : -Math.sin(angle + 0.6);
      const shade = 0.68 + normalFactor * 0.18;
      ctx.beginPath();
      ctx.moveTo(scx, scy);
      ctx.lineTo(ex, ey);
      ctx.lineTo(ex, ey + depth);
      ctx.lineTo(scx, scy + depth);
      ctx.closePath();
      ctx.fillStyle = shadeHexColor(slice.color, shade);
      ctx.fill();
    };

    if (slice.offset > 0.5 || Math.cos(slice.startAngle) !== 0) {
      drawCutWall(slice.startAngle, true);
      drawCutWall(slice.endAngle, false);
    }

    // Parede curva externa (extrusão 3D)
    const steps = Math.max(10, Math.ceil(((slice.endAngle - slice.startAngle) * 36) / Math.PI));
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) {
      const a = slice.startAngle + ((slice.endAngle - slice.startAngle) * s) / steps;
      const x = scx + Math.cos(a) * sRx;
      const y = scy + Math.sin(a) * sRy;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let s = steps; s >= 0; s--) {
      const a = slice.startAngle + ((slice.endAngle - slice.startAngle) * s) / steps;
      const x = scx + Math.cos(a) * sRx;
      const y = scy + Math.sin(a) * sRy + depth;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // Face superior da fatia com gradiente radial/diagonal de luz
    ctx.beginPath();
    ctx.moveTo(scx, scy);
    ctx.ellipse(scx, scy, sRx, sRy, 0, slice.startAngle, slice.endAngle);
    ctx.closePath();
    const topGrad = ctx.createLinearGradient(scx - sRx * 0.7, scy - sRy, scx + sRx * 0.7, scy + sRy);
    topGrad.addColorStop(0, shadeHexColor(slice.color, isSelectedSlice ? 1.26 : 1.16));
    topGrad.addColorStop(0.55, slice.color);
    topGrad.addColorStop(1, shadeHexColor(slice.color, 0.86));
    ctx.fillStyle = topGrad;
    ctx.fill();
    ctx.lineWidth = isSelectedSlice ? 1.6 : 0.9;
    ctx.strokeStyle = isSelectedSlice ? 'rgba(255, 255, 255, 0.75)' : 'rgba(255, 255, 255, 0.28)';
    ctx.stroke();

    ctx.restore();
  }
}

function animate3DPieExpenses() {
  if (expensePieAnimId) cancelAnimationFrame(expensePieAnimId);
  const step = () => {
    let needsMore = false;

    const rotDiff = targetPieRotation - expensePieRotation;
    if (Math.abs(rotDiff) > 0.003) {
      expensePieRotation += rotDiff * 0.07;
      syncExpensePieAngles();
      needsMore = true;
    } else if (expensePieRotation !== targetPieRotation) {
      expensePieRotation = targetPieRotation;
      syncExpensePieAngles();
    }

    for (const slice of expensePieSlices) {
      const targetOffset = selectedExpenseIdx === slice.index ? 26 : 0;
      const targetLift = selectedExpenseIdx === slice.index ? 18 : 0;
      const diffOffset = targetOffset - slice.offset;
      const diffLift = targetLift - (slice.lift || 0);
      if (Math.abs(diffOffset) > 0.25 || Math.abs(diffLift) > 0.2) {
        slice.offset += diffOffset * 0.14;
        slice.lift = (slice.lift || 0) + diffLift * 0.14;
        needsMore = true;
      } else {
        slice.offset = targetOffset;
        slice.lift = targetLift;
      }
    }
    draw3DPieExpenses();
    if (needsMore) {
      expensePieAnimId = requestAnimationFrame(step);
    } else {
      expensePieAnimId = null;
    }
  };
  expensePieAnimId = requestAnimationFrame(step);
}

function applyExpenseSelection(idx) {
  const nextIdx = typeof idx === 'number' && idx >= 0 && idx < activeExpenseCount ? idx : null;
  selectedExpenseIdx = nextIdx;

  if (nextIdx !== null && expensePieSlices[nextIdx]) {
    const desiredRotation = Math.PI / 2 - expensePieSlices[nextIdx].baseMidAngle;
    const twoPi = Math.PI * 2;
    let delta = (desiredRotation - expensePieRotation) % twoPi;
    if (delta > Math.PI) delta -= twoPi;
    if (delta < -Math.PI) delta += twoPi;
    targetPieRotation = expensePieRotation + delta;
  }

  animate3DPieExpenses();

  if (expenseLegendEl) {
    const items = expenseLegendEl.querySelectorAll('li');
    items.forEach((li, i) => {
      li.classList.toggle('is-selected', nextIdx !== null && i === nextIdx);
      li.classList.toggle('is-dimmed', nextIdx !== null && i !== nextIdx);
    });
  }
}

const loginScreen = document.getElementById('login-screen');
const appScreen = document.getElementById('app-screen');
const btnGoogleLogin = document.getElementById('btn-google-login');
const btnLogout = document.getElementById('btn-logout');
const btnThemeToggle = document.getElementById('btn-theme-toggle');
const btnToggleEye = document.getElementById('btn-toggle-eye');
const btnToggleEyeTx = document.getElementById('btn-toggle-eye-tx');
const loginError = document.getElementById('login-error');
const userEmailEl = document.getElementById('user-email');
const periodBtn = document.getElementById('period-btn');
const periodMenu = document.getElementById('period-menu');

const totalIncomeEl = document.getElementById('total-income');
const totalExpenseEl = document.getElementById('total-expense');
const totalBalanceEl = document.getElementById('total-balance');
const expenseLegendEl = document.getElementById('expense-legend');

const txForm = document.getElementById('transaction-form');
const formTitle = document.getElementById('form-title');
const txRowIndex = document.getElementById('tx-row-index');
const txDate = document.getElementById('tx-date');
const txType = document.getElementById('tx-type');
const txDesc = document.getElementById('tx-desc');
const txCategory = document.getElementById('tx-category');
const txCategoryNew = document.getElementById('tx-category-new');
const txAmount = document.getElementById('tx-amount');
const txAmountCalcBtn = document.getElementById('tx-amount-calc-btn');
const txAmountCalcPanel = document.getElementById('tx-amount-calc-panel');
const txCalcCloseBtn = document.getElementById('tx-calc-close-btn');
const txCalcDeltaInput = document.getElementById('tx-calc-delta');
const txCalcApplyBtn = document.getElementById('tx-calc-apply-btn');
const txCalcPreviewEl = document.getElementById('tx-calc-preview');
const txCalcOpButtons = [...document.querySelectorAll('.amount-calc-op')];
let txCalcOperation = '+';
const txObs = document.getElementById('tx-obs');
const txObsClearBtn = document.getElementById('tx-obs-clear-btn');
const txDescCatRow = document.getElementById('tx-desc-cat-row');
const txFixed = document.getElementById('tx-fixed');
const txRecurring = document.getElementById('tx-recurring');
const txFixedRow = document.getElementById('tx-fixed-row');
const txRecurringRow = document.getElementById('tx-recurring-row');
const txInstallment = document.getElementById('tx-installment');
const txInstallmentRow = document.getElementById('tx-installment-row');
const txInstallmentCountRow = document.getElementById('tx-installment-count-row');
const txInstallmentCount = document.getElementById('tx-installment-count');
const btnCancelEdit = document.getElementById('btn-cancel-edit');

const filterType = document.getElementById('filter-type');
const txStatus = document.getElementById('tx-status');
const txList = document.getElementById('tx-list');

const tabViews = {
  dashboard: document.getElementById('tab-dashboard'),
  transactions: document.getElementById('tab-transactions'),
  form: document.getElementById('tab-form'),
  ai: document.getElementById('tab-ai'),
  about: document.getElementById('tab-about'),
};
const navButtons = document.querySelectorAll('[data-tab]');

const navFab = document.querySelector('.nav-fab');
const bottomNav = document.querySelector('.bottom-nav');
const navIndicator = document.querySelector('.nav-indicator');
let currentTab = null;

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

function formatBRL(value) {
  if (hideValues) return 'R$ •••••';
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getLocalIsoDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseBRL(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw)
    .replace(/R\$/g, '')
    .replace(/\s+/g, '');
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const num = parseFloat(normalized);
  return Number.isNaN(num) ? 0 : num;
}

function showLoginError(message) {
  loginError.textContent = message;
  loginError.classList.remove('hidden');
}

function clearLoginError() {
  loginError.textContent = '';
  loginError.classList.add('hidden');
}

function setStatus(message) {
  txStatus.textContent = message;
}

async function renewTokenInPlace() {
  if (tokenRenewalPromise) return tokenRenewalPromise;
  if (window.Capacitor?.isNativePlatform?.()) {
    tokenRenewalPromise = loginWithNativeGoogle(true).finally(() => {
      tokenRenewalPromise = null;
    });
    return tokenRenewalPromise;
  }
  if (!tokenClient) initGoogleAuth();
  if (!tokenClient) {
    throw new Error('Autenticação do Google indisponível para renovar a sessão.');
  }
  tokenRenewalPromise = new Promise((resolve, reject) => {
    tokenRenewalPromise._resolve = resolve;
    tokenRenewalPromise._reject = reject;
    tokenClient.requestAccessToken({ prompt: '' });
  }).finally(() => {
    tokenRenewalPromise = null;
  });
  return tokenRenewalPromise;
}

async function sheetsFetch(url, options = {}) {
  const expiresAt = Number(localStorage.getItem(STORAGE_EXPIRES_KEY) || 0);
  if (!accessToken || Date.now() >= expiresAt) {
    await renewTokenInPlace();
  }

  const doFetch = () =>
    fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

  let response = await doFetch();

  if (response.status === 401) {
    await renewTokenInPlace();
    response = await doFetch();
  }

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    const msg = errBody.error?.message || `Erro HTTP ${response.status}`;
    throw new Error(msg);
  }
  return response.json();
}

async function fetchUserEmail(token) {
  const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return '';
  const data = await response.json();
  const fallbackName = (data.email || '').split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  const displayName = data.name || data.given_name || fallbackName;
  if (displayName) { localStorage.setItem(STORAGE_NAME_KEY, displayName); }
  if (data.picture) { localStorage.setItem(STORAGE_PICTURE_KEY, data.picture); }
  return data.email || '';
}

const PT_MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const PT_MONTH_SHORT = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
];

function formatPeriodLabel(val) {
  if (val === 'Todos') return 'Todos os períodos';
  const match = val.match(/^(\d{4})-(\d{2})$/);
  if (match) {
    const mIdx = parseInt(match[2], 10) - 1;
    return `${PT_MONTH_SHORT[mIdx] || match[2]} / ${match[1]}`;
  }
  return val;
}

function selectPeriod(val) {
  selectedPeriod = val;
  periodBtn.textContent = `${formatPeriodLabel(val)} ▾`;
  periodMenu.classList.add('hidden');
  populatePeriods();
  renderAll();
}

function populateCategories() {
  const now = new Date();
  const currMonthDate = new Date(now.getFullYear(), now.getMonth(), 1);
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const fmtAnoMes = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const lastTwoMonths = new Set([fmtAnoMes(currMonthDate), fmtAnoMes(prevMonthDate)]);

  const recentActive = transactions.filter(
    (t) => t.ativo && t.category && lastTwoMonths.has(getTxAnoMes(t))
  );
  const source = recentActive.length
    ? recentActive
    : transactions.filter((t) => t.ativo && t.category);

  const categories = [...new Set(source.map((t) => t.category))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR')
  );
  const current = txCategory.value;
  txCategory.innerHTML = '<option value="">Selecione...</option>';
  categories.forEach((cat) => {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    txCategory.appendChild(opt);
  });
  const newOpt = document.createElement('option');
  newOpt.value = '__new__';
  newOpt.textContent = '+ Nova categoria...';
  txCategory.appendChild(newOpt);

  if (current && (categories.includes(current) || current === '__new__')) {
    txCategory.value = current;
  }
}

function isSettledStatus(status) {
  return ['pago', 'recebido'].includes(String(status || '').trim().toLowerCase());
}

function isClosedNonFinancialStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return s.includes('isento') || s.includes('cancelado');
}

function isResolvedStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return s !== '' && s !== 'pendente';
}

function appendCardObs(existingObs, newObsText, amountVal) {
  const cleanNew = String(newObsText || '').trim();
  const formattedAmt = Number(amountVal || 0).toFixed(2).replace('.', ',');
  const hasPrice = /R\$\s*\d/i.test(cleanNew);
  const entry = cleanNew
    ? (hasPrice ? cleanNew : `${cleanNew} (R$ ${formattedAmt})`)
    : `Gasto (R$ ${formattedAmt})`;
  const cleanExisting = String(existingObs || '').trim();
  return cleanExisting ? `${cleanExisting} | ${entry}` : entry;
}

function isCreditCardCategory(category) {
  const norm = String(category || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  return /cart(ao|oes)/.test(norm);
}

function computeDiferenca(valOrig, valFinal) {
  const orig = Number(valOrig) || 0;
  const fin = Number(valFinal) || 0;
  return Number((orig - fin).toFixed(2));
}

function getMesReferenciaFromAnoMes(anoMes) {
  const m = parseInt(String(anoMes || '').split('-')[1], 10);
  return m >= 1 && m <= 12 ? PT_MONTH_NAMES[m - 1] : '';
}

function getAnoFromAnoMes(anoMes) {
  const y = String(anoMes || '').split('-')[0] || '';
  return /^\d{4}$/.test(y) ? y : '';
}

function parseAnoMesFromSheet(mesRef, ano, vencimentoBr) {
  const cleanAno = String(ano || '').trim();
  if (/^\d{4}-\d{2}$/.test(cleanAno)) return cleanAno;

  const cleanMes = String(mesRef || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const monthIdx = PT_MONTH_NAMES.findIndex(
    (name) => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === cleanMes
  );
  if (monthIdx >= 0 && /^\d{4}$/.test(cleanAno)) {
    return `${cleanAno}-${String(monthIdx + 1).padStart(2, '0')}`;
  }

  const fallbackDate = String(vencimentoBr || mesRef || '').trim();
  const match = fallbackDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) return `${match[3]}-${match[2]}`;
  return '';
}

function advanceBrDateWithPeriodOffset(origBrDate, origAnoMes, targetAnoMes) {
  const [tYearStr, tMonthStr] = String(targetAnoMes || '').split('-');
  const tYear = parseInt(tYearStr, 10);
  const tMonth = parseInt(tMonthStr, 10);
  const fallback = () => {
    const maxDay = new Date(tYear, tMonth, 0).getDate();
    const origDay = parseInt(String(origBrDate || '').split('/')[0], 10) || 1;
    const day = Math.min(Math.max(origDay, 1), maxDay);
    return `${String(day).padStart(2, '0')}/${String(tMonth).padStart(2, '0')}/${tYear}`;
  };

  const dateMatch = String(origBrDate || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const origMatch = String(origAnoMes || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!dateMatch || !origMatch || !tYear || !tMonth) return fallback();

  const origDay = parseInt(dateMatch[1], 10);
  const origDateMonth = parseInt(dateMatch[2], 10);
  const origDateYear = parseInt(dateMatch[3], 10);
  const origPeriodYear = parseInt(origMatch[1], 10);
  const origPeriodMonth = parseInt(origMatch[2], 10);
  const deltaMonths = (tYear - origPeriodYear) * 12 + (tMonth - origPeriodMonth);

  if (deltaMonths <= 0) return fallback();

  const totalMonths = origDateYear * 12 + (origDateMonth - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (totalMonths % 12) + 1;
  const maxDay = new Date(nextYear, nextMonth, 0).getDate();
  const nextDay = Math.min(Math.max(origDay, 1), maxDay);
  return `${String(nextDay).padStart(2, '0')}/${String(nextMonth).padStart(2, '0')}/${nextYear}`;
}

function getTxAnoMes(t) {
  const anoMes = String(t.anoMes || '').trim();
  if (/^\d{4}-\d{2}$/.test(anoMes)) return anoMes;
  const match = String(t.date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) return `${match[3]}-${match[2]}`;
  return '';
}

function getTxCashflowAnoMes(t) {
  const payMatch = String(t.dataPagamento || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (payMatch) return `${payMatch[3]}-${payMatch[2]}`;
  return getTxAnoMes(t);
}

function populatePeriods() {
  const monthKeys = new Set();
  transactions.forEach((t) => {
    const key = getTxAnoMes(t);
    if (/^\d{4}-\d{2}$/.test(key)) {
      monthKeys.add(key);
    }
  });

  const validKeys = [...monthKeys];
  const currentAnoMes = getCurrentAnoMes();
  if (selectedPeriod !== 'Todos' && !validKeys.includes(selectedPeriod)) {
    selectedPeriod = validKeys.includes(currentAnoMes) ? currentAnoMes : 'Todos';
  }
  periodBtn.textContent = `${formatPeriodLabel(selectedPeriod)} ▾`;

  periodMenu.innerHTML = '';

  const addOption = (container, value, label) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `period-option${selectedPeriod === value ? ' active' : ''}`;
    btn.textContent = label;
    btn.addEventListener('click', () => selectPeriod(value));
    container.appendChild(btn);
  };

  addOption(periodMenu, 'Todos', 'Todos os períodos');

  const byYear = {};
  validKeys.forEach((key) => {
    const [year, month] = key.split('-');
    if (!byYear[year]) byYear[year] = [];
    byYear[year].push({ key, month: parseInt(month, 10) });
  });

  const years = Object.keys(byYear).sort((a, b) => b.localeCompare(a));
  years.forEach((year, idx) => {
    const yearBtn = document.createElement('button');
    yearBtn.type = 'button';
    yearBtn.className = 'period-year-btn';
    const itemsDiv = document.createElement('div');
    const isExpanded = idx === 0 || byYear[year].some((item) => item.key === selectedPeriod);
    itemsDiv.className = `period-year-items${isExpanded ? '' : ' hidden'}`;
    yearBtn.innerHTML = `<span>${year}</span><span>${isExpanded ? '▾' : '▸'}</span>`;

    yearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const hidden = itemsDiv.classList.toggle('hidden');
      yearBtn.lastElementChild.textContent = hidden ? '▸' : '▾';
    });

    // Ordem de Dezembro (12) a Janeiro (1)
    byYear[year]
      .sort((a, b) => b.month - a.month)
      .forEach(({ key, month }) => {
        addOption(itemsDiv, key, PT_MONTH_NAMES[month - 1] || String(month));
      });

    periodMenu.appendChild(yearBtn);
    periodMenu.appendChild(itemsDiv);
  });
}

function getPeriodTransactions() {
  if (selectedPeriod === 'Todos') return transactions;
  // selectedPeriod no formato YYYY-MM
  return transactions.filter((t) => getTxAnoMes(t) === selectedPeriod);
}

function isSheetTrue(val) {
  const normalized = String(val || '').trim().toUpperCase();
  return normalized === 'TRUE' || normalized === 'VERDADEIRO';
}

function parseTxInstallmentSuffix(desc) {
  const m = String(desc || '').trim().match(/^(.*?)\s*\((\d+)\/(\d+)\)\s*$/);
  if (!m) return null;
  const current = parseInt(m[2], 10);
  const total = parseInt(m[3], 10);
  if (!Number.isFinite(current) || !Number.isFinite(total) || total < 2) return null;
  return { baseDesc: m[1].trim(), current, total };
}

function diffAnoMesMonths(fromAnoMes, toAnoMes) {
  if (!/^\d{4}-\d{2}$/.test(fromAnoMes) || !/^\d{4}-\d{2}$/.test(toAnoMes)) return 1;
  const [y1, m1] = fromAnoMes.split('-').map(Number);
  const [y2, m2] = toAnoMes.split('-').map(Number);
  return Math.max(1, (y2 - y1) * 12 + (m2 - m1));
}

async function replicateRecurringTransactions(allTransactions) {
  const now = new Date();
  console.log('[Recorrencia] Iniciando verificação...', {
    dia: now.getDate(),
    totalTransacoes: allTransactions.length,
  });

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const targetAnoMes = `${year}-${month}`;
  const nowBr = formatNowBr();
  const loggedEmail = localStorage.getItem(STORAGE_EMAIL_KEY) || '';

  const recurringByKey = new Map();
  for (const tx of allTransactions) {
    if (!tx.recorrencia || !tx.ativo || tx.anoMes >= targetAnoMes) continue;
    const inst = parseTxInstallmentSuffix(tx.desc);
    if (inst && inst.current >= inst.total) continue;
    const baseDesc = inst ? inst.baseDesc : tx.desc;
    const key = `${tx.type}|${tx.category}|${baseDesc}`;
    const existing = recurringByKey.get(key);
    if (!existing || tx.anoMes >= existing.anoMes) {
      recurringByKey.set(key, tx);
    }
  }

  console.log('[Recorrencia] Mês alvo:', targetAnoMes, '| Recorrentes encontrados:', recurringByKey.size);
  if (recurringByKey.size === 0) return false;

  const existingKeysInMonth = new Set(
    allTransactions
      .filter((tx) => tx.ativo && tx.anoMes === targetAnoMes)
      .map((tx) => {
        const inst = parseTxInstallmentSuffix(tx.desc);
        return `${tx.type}|${tx.category}|${inst ? inst.baseDesc : tx.desc}`;
      })
  );
  console.log('[Recorrencia] Já existentes no mês alvo:', existingKeysInMonth.size);

  const newRows = [];
  const sourceRowIndices = [];
  for (const [key, tx] of recurringByKey.entries()) {
    if (existingKeysInMonth.has(key)) continue;

    const inst = parseTxInstallmentSuffix(tx.desc);
    let nextDesc = tx.desc;
    let nextRecorrencia = 'TRUE';
    let valorOriginal = tx.gastoFixo ? tx.valOrig : '';

    if (inst) {
      const monthDiff = diffAnoMesMonths(tx.anoMes, targetAnoMes);
      const nextNum = inst.current + monthDiff;
      if (nextNum > inst.total) {
        sourceRowIndices.push(tx.rowIndex);
        continue;
      }
      nextDesc = `${inst.baseDesc} (${nextNum}/${inst.total})`;
      nextRecorrencia = nextNum < inst.total ? 'TRUE' : 'FALSE';
      valorOriginal = tx.valOrig || '';
    }

    sourceRowIndices.push(tx.rowIndex);

    const brDate = advanceBrDateWithPeriodOffset(tx.date, tx.anoMes, targetAnoMes);
    const mesReferencia = getMesReferenciaFromAnoMes(targetAnoMes);
    const anoRef = getAnoFromAnoMes(targetAnoMes);

    const uuid = crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());
    const tipoPlanilha = tx.type === 'Receita' ? 'Entrada' : 'Saída';
    const status = 'Pendente';
    const valorFinal = '';
    const createdBy = loggedEmail && loggedEmail !== 'Conectado' ? loggedEmail : (tx.createdBy || '');

    newRows.push([
      uuid,
      mesReferencia,
      anoRef,
      brDate,
      tipoPlanilha,
      tx.category,
      nextDesc,
      valorOriginal,
      valorFinal,
      computeDiferenca(valorOriginal, valorFinal),
      status,
      tx.obs || '',
      tx.gastoFixo ? 'TRUE' : 'FALSE',
      '',
      nextRecorrencia,
      'TRUE',
      nowBr,
      nowBr,
      createdBy,
    ]);
  }

  console.log('[Recorrencia] Novas linhas a inserir:', newRows.length);
  if (newRows.length === 0) return false;

  setStatus(`Replicando ${newRows.length} recorrência(s) do mês...`);
  const hasDataRows = sheetLastRow >= 2;
  const insertRow = hasDataRows ? sheetLastRow : 2;

  if (sourceRowIndices.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: sourceRowIndices.map((rowIdx) => ({
            range: `${SHEET_NAME}!O${rowIdx}`,
            values: [['FALSE']],
          })),
        }),
      }
    );
  }

  if (hasDataRows) {
    const targetSheetGid = await ensureBaseSheetGid();
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              insertDimension: {
                range: {
                  sheetId: targetSheetGid,
                  dimension: 'ROWS',
                  startIndex: insertRow - 1,
                  endIndex: insertRow - 1 + newRows.length,
                },
                inheritFromBefore: true,
              },
            },
          ],
        }),
      }
    );
  }

  const range = encodeURIComponent(`${SHEET_NAME}!A${insertRow}:S${insertRow + newRows.length - 1}`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
    { method: 'PUT', body: JSON.stringify({ values: newRows }) }
  );

  console.log('[Recorrencia] Replicação concluída com sucesso!');
  return true;
}

async function ensureBaseSheetGid(forceRefresh = false) {
  if (!forceRefresh && baseSheetGid !== null && baseSheetGidSpreadsheetId === SPREADSHEET_ID) {
    return baseSheetGid;
  }
  const meta = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(SPREADSHEET_ID)}?fields=sheets.properties(sheetId,title)`
  );
  const baseSheet = (meta.sheets || []).find(
    (s) => String(s.properties?.title || '').trim().toLowerCase() === SHEET_NAME.toLowerCase()
  );
  if (!baseSheet?.properties || baseSheet.properties.sheetId === undefined || baseSheet.properties.sheetId === null) {
    throw new Error(`Aba "${SHEET_NAME}" não encontrada na planilha.`);
  }
  baseSheetGid = baseSheet.properties.sheetId;
  baseSheetGidSpreadsheetId = SPREADSHEET_ID;
  return baseSheetGid;
}

async function ensureCardExtractSheet() {
  if (cardExtractSheetEnsured && cardExtractSheetGid !== null) return;
  const meta = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}?fields=sheets.properties(sheetId,title)`
  );
  const existingSheet = (meta.sheets || []).find(
    (s) => String(s.properties?.title || '').trim().toLowerCase() === CARD_EXTRACT_SHEET.toLowerCase()
  );
  if (existingSheet?.properties) {
    cardExtractSheetName = existingSheet.properties.title;
    cardExtractSheetGid = existingSheet.properties.sheetId;
  } else {
    const created = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [{ addSheet: { properties: { title: CARD_EXTRACT_SHEET } } }],
        }),
      }
    );
    cardExtractSheetName = CARD_EXTRACT_SHEET;
    cardExtractSheetGid = created?.replies?.[0]?.addSheet?.properties?.sheetId ?? null;
    const headerRange = encodeURIComponent(`${cardExtractSheetName}!A1:L1`);
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${headerRange}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [CARD_EXTRACT_HEADERS] }),
      }
    );
  }
  cardExtractSheetEnsured = true;
}

async function loadCardExtractItems() {
  cardExtractItems = [];
  cardItemsByParentUuid = {};
  cardExtractLastRow = 1;
  try {
    await ensureCardExtractSheet();
    const range = encodeURIComponent(`${cardExtractSheetName}!A1:L`);
    const data = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`
    );
    const rows = data.values || [];
    cardExtractLastRow = Math.max(rows.length, 1);
    for (let idx = 1; idx < rows.length; idx++) {
      const row = rows[idx];
      if (!row || row.length < 5) continue;
      const ativo = String(row[8] ?? 'TRUE').trim().toUpperCase() !== 'FALSE';
      if (!ativo) continue;
      const uuid = String(row[0] || '').trim();
      const parentUuid = String(row[1] || '').trim();
      const date = String(row[2] || '').trim();
      const desc = String(row[3] || '').trim();
      const amount = parseBRL(row[4]);
      const recorrente = isSheetTrue(row[5]);
      const rawQtd = parseInt(row[6], 10);
      const qtdRecorrencia = Number.isFinite(rawQtd) && rawQtd > 0 ? rawQtd : 0;
      const rawFechamento = parseInt(row[7], 10);
      const fechamento = Number.isFinite(rawFechamento) && rawFechamento >= 1 && rawFechamento <= 31 ? rawFechamento : 0;
      const createdAt = String(row[9] || '').trim();
      const updatedAt = String(row[10] || '').trim();
      const createdBy = String(row[11] || '').trim();
      if (!parentUuid || (!desc && amount === 0)) continue;
      const item = {
        rowIndex: idx + 1,
        uuid,
        parentUuid,
        date,
        desc,
        amount,
        recorrente,
        qtdRecorrencia,
        fechamento,
        createdAt,
        updatedAt,
        createdBy,
      };
      cardExtractItems.push(item);
      if (!cardItemsByParentUuid[parentUuid]) cardItemsByParentUuid[parentUuid] = [];
      cardItemsByParentUuid[parentUuid].push(item);
    }
  } catch (_) {
    // Aba Extrato_Cartao ainda não criada ou inacessível
  }
}

async function addCardExtractItemsBatch(items) {
  if (!Array.isArray(items) || items.length === 0) return;
  await ensureCardExtractSheet();
  const nowBr = formatNowBr();
  const loggedEmail = localStorage.getItem(STORAGE_EMAIL_KEY) || '';
  const createdBy = loggedEmail && loggedEmail !== 'Conectado' ? loggedEmail : '';

  const rows = items.map((it) => {
    const uuid = it.uuid || (crypto.randomUUID ? crypto.randomUUID() : `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const isRec = Boolean(it.recorrente);
    const qtdVal = isRec ? (Number.isFinite(it.qtdRecorrencia) ? it.qtdRecorrencia : 0) : '';
    const fechamentoVal = Number.isFinite(it.fechamento) && it.fechamento >= 1 && it.fechamento <= 31 ? it.fechamento : '';
    return [uuid, it.parentUuid, it.date, it.desc, it.amount, isRec ? 'TRUE' : 'FALSE', qtdVal, fechamentoVal, 'TRUE', nowBr, nowBr, createdBy];
  });

  const hasDataRows = cardExtractLastRow >= 2;
  const targetRow = hasDataRows ? cardExtractLastRow : 2;

  if (hasDataRows && cardExtractSheetGid !== null) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              insertDimension: {
                range: {
                  sheetId: cardExtractSheetGid,
                  dimension: 'ROWS',
                  startIndex: targetRow - 1,
                  endIndex: targetRow - 1 + rows.length,
                },
                inheritFromBefore: true,
              },
            },
          ],
        }),
      }
    );
  }

  const endRow = targetRow + rows.length - 1;
  const range = encodeURIComponent(`${cardExtractSheetName}!A${targetRow}:L${endRow}`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
    { method: 'PUT', body: JSON.stringify({ values: rows }) }
  );
  cardExtractLastRow = endRow + 1;
}

async function addCardExtractItem({ uuid, parentUuid, date, desc, amount, recorrente = false, qtdRecorrencia = 0, fechamento = 0 }) {
  return addCardExtractItemsBatch([{ uuid, parentUuid, date, desc, amount, recorrente, qtdRecorrencia, fechamento }]);
}

async function updateCardExtractItemsBatch(updates) {
  if (!Array.isArray(updates) || updates.length === 0) return;
  await ensureCardExtractSheet();
  const nowBr = formatNowBr();
  const data = [];
  for (const entry of updates) {
    const { item, date, desc, amount, recorrente = false, qtdRecorrencia = 0, fechamento = 0 } = entry;
    const qtdVal = recorrente ? (Number.isFinite(qtdRecorrencia) ? qtdRecorrencia : 0) : '';
    const fechamentoVal = Number.isFinite(fechamento) && fechamento >= 1 && fechamento <= 31 ? fechamento : '';
    data.push(
      { range: `${cardExtractSheetName}!C${item.rowIndex}:H${item.rowIndex}`, values: [[date, desc, amount, recorrente ? 'TRUE' : 'FALSE', qtdVal, fechamentoVal]] },
      { range: `${cardExtractSheetName}!K${item.rowIndex}`, values: [[nowBr]] }
    );
  }
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data,
      }),
    }
  );
}

async function updateCardExtractItem(item, { date, desc, amount, recorrente = false, qtdRecorrencia = 0, fechamento = 0 }) {
  return updateCardExtractItemsBatch([{ item, date, desc, amount, recorrente, qtdRecorrencia, fechamento }]);
}

async function deleteCardExtractItemsBatch(items) {
  if (!Array.isArray(items) || items.length === 0) return;
  await ensureCardExtractSheet();
  const nowBr = formatNowBr();
  const data = [];
  for (const item of items) {
    data.push(
      { range: `${cardExtractSheetName}!I${item.rowIndex}`, values: [['FALSE']] },
      { range: `${cardExtractSheetName}!K${item.rowIndex}`, values: [[nowBr]] }
    );
  }
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data,
      }),
    }
  );
}

async function deleteCardExtractItem(item) {
  return deleteCardExtractItemsBatch([item]);
}

function computeParentValOrigFromExtract(tx, previousItems, nextItems) {
  const expensesSum = (nextItems || [])
    .filter((it) => Number(it.amount) > 0)
    .reduce((s, it) => s + Number(it.amount), 0);
  return Math.max(0, Number(expensesSum.toFixed(2)));
}

function computeParentValFinalFromExtract(tx, previousItems, nextItems) {
  const prevDeposits = (previousItems || [])
    .filter((it) => Number(it.amount) < 0)
    .reduce((s, it) => s + Math.abs(Number(it.amount)), 0);
  const nextDeposits = (nextItems || [])
    .filter((it) => Number(it.amount) < 0)
    .reduce((s, it) => s + Math.abs(Number(it.amount)), 0);
  const prevValFinal = Number(tx?.valFinal || 0);
  const manualPaid = Math.max(0, Number((prevValFinal - prevDeposits).toFixed(2)));
  return Math.max(0, Number((manualPaid + nextDeposits).toFixed(2)));
}

async function updateParentValOrig(parentTx, newValOrig, newValFinal = parentTx.valFinal) {
  const roundedOrig = Math.max(0, Number(Number(newValOrig || 0).toFixed(2)));
  const roundedFinal = Math.max(0, Number(Number(newValFinal || 0).toFixed(2)));
  const diferenca = computeDiferenca(roundedOrig, roundedFinal);
  const nowBr = formatNowBr();
  const data = [
    { range: `${SHEET_NAME}!H${parentTx.rowIndex}`, values: [[roundedOrig]] },
    { range: `${SHEET_NAME}!I${parentTx.rowIndex}`, values: [[roundedFinal > 0 ? roundedFinal : '']] },
    { range: `${SHEET_NAME}!J${parentTx.rowIndex}`, values: [[diferenca]] },
    { range: `${SHEET_NAME}!R${parentTx.rowIndex}`, values: [[nowBr]] },
  ];
  if (parentTx.type === 'Despesa' && isSettledStatus(parentTx.status) && roundedOrig > roundedFinal) {
    data.push({ range: `${SHEET_NAME}!K${parentTx.rowIndex}`, values: [['Pendente']] });
  }
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }),
    }
  );
  parentTx.valOrig = roundedOrig;
  parentTx.valFinal = roundedFinal;
}

async function loadTransactions(skipBaseReplication = false, skipCardReplication = skipBaseReplication) {
  setStatus('Carregando lançamentos...');
  try {
    const range = encodeURIComponent(`${SHEET_NAME}!A1:S`);
    const data = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`
    );

    const rows = data.values || [];
    sheetLastRow = Math.max(rows.length, 1);
    const parsed = [];

    for (let idx = 1; idx < rows.length; idx++) {
      const row = rows[idx];
      if (!row || row.length < 8) continue;

      const ativo = String(row[15] ?? 'TRUE').trim().toUpperCase() !== 'FALSE';
      if (!ativo) continue;

      const str = (v) => String(v ?? '').trim();

      const uuid = str(row[0]);
      const mesReferencia = str(row[1]);
      const anoRef = str(row[2]);
      const date = str(row[3]);
      const anoMes = parseAnoMesFromSheet(mesReferencia, anoRef, date);
      const rawType = str(row[4]).toLowerCase();
      const type = rawType.startsWith('entrad') || rawType.startsWith('receit') ? 'Receita' : 'Despesa';
      const category = str(row[5]);
      const desc = str(row[6]);
      const valOrig = parseBRL(row[7]);
      const valFinal = parseBRL(row[8]);
      const status = str(row[10]);
      const settled = isSettledStatus(status);
      const closedNonFinancial = isClosedNonFinancialStatus(status);
      const isPartialExpense = !settled && !closedNonFinancial && type === 'Despesa' && valFinal > 0;
      const remainingAmount = isPartialExpense
        ? Math.max(0, Number((valOrig - valFinal).toFixed(2)))
        : valOrig;
      const amount = closedNonFinancial
        ? 0
        : settled
          ? (valFinal > 0 ? valFinal : valOrig)
          : remainingAmount;
      const realizedAmount = closedNonFinancial
        ? 0
        : settled
          ? amount
          : (type === 'Despesa' && valFinal > 0 ? valFinal : 0);
      const obs = str(row[11]);
      const gastoFixo = isSheetTrue(row[12]);
      const dataPagamento = str(row[13]);
      const recorrencia = isSheetTrue(row[14]);
      const createdAt = str(row[16]);
      const updatedAt = str(row[17]);
      const createdBy = str(row[18]);

      if (!desc && amount === 0) continue;

      parsed.push({
        rowIndex: idx + 1,
        uuid,
        date,
        anoMes,
        mesReferencia,
        ano: anoRef,
        type,
        category: category || type,
        desc: desc || category,
        valOrig,
        valFinal,
        amount,
        realizedAmount,
        status,
        obs,
        gastoFixo,
        dataPagamento,
        recorrencia,
        ativo,
        createdAt,
        updatedAt,
        createdBy,
      });
    }

    transactions = parsed;
    if (!skipBaseReplication) {
      const replicated = await replicateRecurringTransactions(parsed);
      if (replicated) {
        return loadTransactions(true, false);
      }
    }
    await loadCardExtractItems();
    if (!skipCardReplication) {
      const cardReplicated = await replicateCardExtractRecurring(parsed);
      if (cardReplicated) {
        return loadTransactions(true, true);
      }
    }
    transactions.forEach((t) => {
      if (t.type !== 'Despesa' || !t.uuid) return;
      const children = cardItemsByParentUuid[t.uuid] || [];
      const extractCredits = Number(
        children
          .filter((item) => item.amount < 0)
          .reduce((sum, item) => sum + Math.abs(item.amount), 0)
          .toFixed(2)
      );
      if (extractCredits <= 0) return;
      const extractExpenses = Number(
        children
          .filter((item) => item.amount > 0)
          .reduce((sum, item) => sum + item.amount, 0)
          .toFixed(2)
      );
      const legacyNet = Math.max(0, Number((extractExpenses - extractCredits).toFixed(2)));
      const isLegacyNetInvoice = extractExpenses > 0
        && Math.abs(t.valOrig - legacyNet) < 0.01
        && t.valOrig < extractExpenses - 0.01;
      if (isLegacyNetInvoice) {
        const settled = isSettledStatus(t.status);
        const closedNonFinancial = isClosedNonFinancialStatus(t.status);
        t.valOrig = extractExpenses;
        t.valFinal = Number((t.valFinal + extractCredits).toFixed(2));
        if (!closedNonFinancial) {
          if (settled) {
            t.amount = t.valFinal > 0 ? t.valFinal : t.valOrig;
            t.realizedAmount = t.amount;
          } else {
            t.amount = Math.max(0, Number((t.valOrig - t.valFinal).toFixed(2)));
            t.realizedAmount = t.valFinal;
          }
        }
      }
    });
    await autoSettleZeroCardInvoices(transactions);
    populatePeriods();
    populateCategories();
    renderAll();
    setStatus(transactions.length ? '' : 'Nenhum lançamento encontrado.');
  } catch (err) {
    setStatus(`Erro ao carregar: ${err.message}`);
  }
}

function renderAll() {
  renderSummary();
  renderList();
}

function renderSummary() {
  const isAll = selectedPeriod === 'Todos';
  const list = isAll
    ? transactions
    : transactions.filter((t) => getTxCashflowAnoMes(t) === selectedPeriod);

  const income = list
    .filter((t) => t.type === 'Receita')
    .reduce((s, t) => s + (t.realizedAmount ?? 0), 0);
  const expense = list
    .filter((t) => t.type === 'Despesa')
    .reduce((s, t) => s + (t.realizedAmount ?? 0), 0);

  const cumulativeList = isAll
    ? transactions
    : transactions.filter((t) => {
        const cashflowPeriod = getTxCashflowAnoMes(t);
        return Boolean(cashflowPeriod && cashflowPeriod <= selectedPeriod);
      });
  const cumulativeIncome = cumulativeList
    .filter((t) => t.type === 'Receita')
    .reduce((s, t) => s + (t.realizedAmount ?? 0), 0);
  const cumulativeExpense = cumulativeList
    .filter((t) => t.type === 'Despesa')
    .reduce((s, t) => s + (t.realizedAmount ?? 0), 0);
  const balance = cumulativeIncome - cumulativeExpense;

  totalIncomeEl.textContent = formatBRL(income);
  totalExpenseEl.textContent = formatBRL(expense);
  totalBalanceEl.textContent = formatBRL(balance);

  renderCharts(list);
  if (typeof window.refreshHomeAiInsights === 'function') {
    window.refreshHomeAiInsights();
  }
}

function openExpenseCategoryModal(categoryName, totalVal, items, color) {
  const modal = document.getElementById('expense-category-modal');
  const titleEl = document.getElementById('expense-cat-modal-title');
  const dotEl = document.getElementById('expense-cat-modal-dot');
  const totalEl = document.getElementById('expense-cat-modal-total');
  const countLabelEl = document.getElementById('expense-cat-modal-count-label');
  const listEl = document.getElementById('expense-cat-modal-list');
  if (!modal || !titleEl || !totalEl || !listEl) return;

  titleEl.textContent = categoryName || 'Gastos da Categoria';
  if (dotEl) dotEl.style.background = color || '#3b82f6';
  totalEl.textContent = `- ${formatBRL(totalVal || 0)}`;
  const sortedItems = [...(items || [])].sort((a, b) => (b.realizedAmount ?? 0) - (a.realizedAmount ?? 0));
  if (countLabelEl) {
    countLabelEl.textContent = sortedItems.length
      ? `Lançamentos (${sortedItems.length})`
      : 'Lançamentos';
  }

  if (sortedItems.length === 0) {
    listEl.innerHTML = '<p class="view-obs-empty">Nenhum gasto encontrado nesta categoria.</p>';
  } else {
    const ul = document.createElement('ul');
    ul.className = 'expense-cat-items-list';

    sortedItems.forEach((tx) => {
      const li = document.createElement('li');
      li.className = 'expense-cat-item';

      const obsParts = String(tx.obs || '')
        .split(/\s*\|\s*|\r?\n+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const childExtract = (tx.uuid && cardItemsByParentUuid[tx.uuid]) || [];
      const dateParts = [];
      if (tx.date) dateParts.push(`Venc. ${tx.date}`);
      if (tx.dataPagamento) dateParts.push(`Pago em ${tx.dataPagamento}`);
      const dateStr = dateParts.join(' • ');

      const obsHtml = obsParts.length > 0
        ? `<div class="expense-cat-item-obs">${obsParts.map((o) => `<span>• ${escapeHtml(o)}</span>`).join('')}</div>`
        : '';

      const extractHtml = childExtract.length > 0
        ? `<div class="expense-cat-item-obs">${childExtract.map((c) => `<span>• ${escapeHtml(c.desc)}${c.date ? ` (${escapeHtml(c.date)})` : ''}: ${escapeHtml(formatBRL(Math.abs(c.amount)))}</span>`).join('')}</div>`
        : '';

      li.innerHTML = `
        <div class="expense-cat-item-top">
          <div class="expense-cat-item-info">
            <strong>${escapeHtml(tx.desc || tx.category || '-')}</strong>
            ${dateStr ? `<small>${escapeHtml(dateStr)}</small>` : ''}
          </div>
          <span class="expense-cat-item-val">- ${escapeHtml(formatBRL(tx.realizedAmount ?? 0))}</span>
        </div>
        ${obsHtml}
        ${extractHtml}
      `;

      li.addEventListener('click', () => {
        modal.classList.add('hidden');
        viewTransaction(tx);
      });

      ul.appendChild(li);
    });

    listEl.innerHTML = '';
    listEl.appendChild(ul);
  }

  modal.classList.remove('hidden');
}

const expenseCatModalEl = document.getElementById('expense-category-modal');
const expenseCatCloseBtn = document.getElementById('expense-cat-close-btn');
if (expenseCatModalEl && expenseCatCloseBtn) {
  expenseCatCloseBtn.addEventListener('click', () => {
    expenseCatModalEl.classList.add('hidden');
  });
}

function renderCharts(periodList) {
  // 1. Despesas por Categoria (Top 6) + Pizza 3D + Legenda lateral
  const expenseMap = {};
  expenseItemsByCategory = {};
  periodList
    .filter((t) => t.type === 'Despesa' && (t.realizedAmount ?? 0) > 0)
    .forEach((t) => {
      const key = t.category || t.desc;
      expenseMap[key] = (expenseMap[key] || 0) + t.realizedAmount;
      if (!expenseItemsByCategory[key]) expenseItemsByCategory[key] = [];
      expenseItemsByCategory[key].push(t);
    });

  const topExpenses = Object.entries(expenseMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  selectedExpenseIdx = null;
  activeExpenseCount = topExpenses.length;

  expenseLegendEl.innerHTML = '';
  topExpenses.forEach(([name, val], i) => {
    const li = document.createElement('li');
    li.className = 'expense-legend-item';
    li.innerHTML = `
      <span class="legend-left">
        <span class="legend-dot" style="background:${CHART_COLORS[i % CHART_COLORS.length]}"></span>
        <span class="legend-name">${escapeHtml(name)}</span>
      </span>
      <strong>${formatBRL(val)}</strong>
    `;
    li.addEventListener('click', (e) => {
      e.stopPropagation();
      applyExpenseSelection(i);
      openExpenseCategoryModal(
        name,
        val,
        expenseItemsByCategory[name] || [],
        CHART_COLORS[i % CHART_COLORS.length]
      );
    });
    expenseLegendEl.appendChild(li);
  });

  const totalExpense = topExpenses.reduce((acc, [, val]) => acc + val, 0);
  expensePieRotation = -Math.PI / 2;
  targetPieRotation = -Math.PI / 2;
  let baseCursor = 0;
  expensePieSlices = topExpenses.map(([name, val], i) => {
    const sweep = totalExpense > 0 ? (val / totalExpense) * Math.PI * 2 : 0;
    const baseMidAngle = baseCursor + sweep / 2;
    baseCursor += sweep;
    return {
      index: i,
      label: name,
      value: val,
      color: CHART_COLORS[i % CHART_COLORS.length],
      sweep,
      baseMidAngle,
      startAngle: 0,
      endAngle: 0,
      midAngle: 0,
      offset: 0,
      lift: 0,
    };
  });
  syncExpensePieAngles();

  const canvas = document.getElementById('chart-expenses');
  if (canvas && !canvas.dataset.pieBound) {
    canvas.dataset.pieBound = '1';
    canvas.style.cursor = 'pointer';

    canvas.addEventListener('click', (e) => {
      e.stopPropagation();
      if (expensePieSlices.length === 0) return;
      const rect = canvas.getBoundingClientRect();
      const width = rect.width || 180;
      const height = rect.height || 155;
      const tiltY = 0.46;
      const depth = 14;
      const rx = Math.min(width * 0.4, (height - depth - 24) * 0.68);
      const cx = width / 2;
      const cy = (height - depth) / 2 + 4;

      const dx = (e.clientX - rect.left) - cx;
      const dy = ((e.clientY - rect.top) - cy) / tiltY;
      if (Math.hypot(dx, dy) > rx + 18) {
        applyExpenseSelection(null);
        return;
      }

      const rawAngle = Math.atan2(dy, dx);
      const twoPi = Math.PI * 2;
      const hit = expensePieSlices.find((s) => {
        const rel = (((rawAngle - s.startAngle) % twoPi) + twoPi) % twoPi;
        return rel <= s.sweep;
      });
      if (hit) {
        applyExpenseSelection(selectedExpenseIdx === hit.index ? null : hit.index);
      } else {
        applyExpenseSelection(null);
      }
    });
  }

  draw3DPieExpenses();
}

function parseBrDateTimeMs(brStr) {
  const m = String(brStr || '').match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}):(\d{2}))?$/);
  if (!m) return 0;
  return new Date(
    Number(m[3]),
    Number(m[2]) - 1,
    Number(m[1]),
    Number(m[4] || 0),
    Number(m[5] || 0),
    Number(m[6] || 0)
  ).getTime();
}

const sectionCollapsed = { pending: false, received: true, paid: true };

function renderList() {
  const list = getPeriodTransactions();
  const filter = filterType.value;
  const sortTx = (a, b) =>
    parseBrDateTimeMs(b.createdAt) - parseBrDateTimeMs(a.createdAt) || b.rowIndex - a.rowIndex;
  const matchesTypeFilter = (t) => filter === 'Todos' || t.type === filter;
  const filtered = list.filter(matchesTypeFilter).slice().sort(sortTx);

  txList.innerHTML = '';

  const isSettled = (t) => isResolvedStatus(t.status);

  const referencePeriod = selectedPeriod === 'Todos' ? getCurrentAnoMes() : selectedPeriod;
  const pendingMap = new Map();
  filtered
    .filter((t) => !isSettled(t))
    .forEach((t) => pendingMap.set(t.rowIndex, t));

  // Lançamentos (despesas e receitas) não resolvidos de meses anteriores devem aparecer nas pendências independente do filtro aplicado
  transactions.forEach((t) => {
    if (isSettled(t)) return;
    const txPeriod = getTxAnoMes(t);
    if (txPeriod && txPeriod < referencePeriod && !pendingMap.has(t.rowIndex)) {
      pendingMap.set(t.rowIndex, t);
    }
  });
  const pendingItems = [...pendingMap.values()].sort(sortTx);

  const settledMap = new Map();
  filtered
    .filter((t) => isSettled(t))
    .forEach((t) => settledMap.set(t.rowIndex, t));

  if (selectedPeriod !== 'Todos') {
    transactions.forEach((t) => {
      if (!isSettled(t) || !matchesTypeFilter(t)) return;
      if (getTxCashflowAnoMes(t) === selectedPeriod && !settledMap.has(t.rowIndex)) {
        settledMap.set(t.rowIndex, t);
      }
    });
  }
  const settledItems = [...settledMap.values()].sort(sortTx);

  const renderGroup = (key, title, items) => {
    const isCollapsed = sectionCollapsed[key];
    const groupTotal = items.reduce((sum, tx) => sum + (tx.type === 'Receita' ? tx.amount : -tx.amount), 0);
    const totalClass = groupTotal > 0 ? 'income-text' : groupTotal < 0 ? 'expense-text' : '';
    const header = document.createElement('li');
    header.className = 'tx-section-header';
    header.innerHTML = `<span>${title} (${items.length})</span><span class="tx-section-right"><strong class="tx-section-total ${totalClass}">${formatBRL(groupTotal)}</strong><span class="tx-section-chevron">${isCollapsed ? '▸' : '▾'}</span></span>`;
    header.addEventListener('click', () => {
      sectionCollapsed[key] = !sectionCollapsed[key];
      renderList();
    });
    txList.appendChild(header);

    if (isCollapsed) return;

    items.forEach((tx) => {
      const isPartial = !isSettled(tx) && tx.type === 'Despesa' && tx.valFinal > 0;
      const childCount = (tx.uuid && cardItemsByParentUuid[tx.uuid]) ? cardItemsByParentUuid[tx.uuid].length : 0;
      const li = document.createElement('li');
      li.className = 'tx-item';
      li.innerHTML = `
      <div class="tx-info">
        <strong>${escapeHtml(tx.desc)}</strong>
        <small>${tx.date ? `Venc. ${escapeHtml(tx.date)} • ` : ''}${escapeHtml(tx.category)} • ${escapeHtml(tx.type)}${isClosedNonFinancialStatus(tx.status) ? ` • ${escapeHtml(tx.status)}` : ''}${childCount ? ` • ${childCount} ${childCount === 1 ? 'item' : 'itens'} no extrato` : ''}${tx.dataPagamento ? ` • Pago em ${escapeHtml(tx.dataPagamento)}` : ''}${isPartial ? ` • Pago parcial: ${formatBRL(tx.valFinal)} de ${formatBRL(tx.valOrig)}` : ''}</small>
      </div>
      <div class="tx-right">
        <span class="tx-amount ${tx.type === 'Receita' ? 'income' : 'expense'}">
          ${tx.type === 'Receita' ? '+' : '-'} ${formatBRL(tx.amount)}
        </span>
        <div class="tx-actions">
          ${
            isSettled(tx)
              ? `<button type="button" class="view-obs-icon-btn" data-action="revert" title="Reverter quitação" aria-label="Reverter quitação">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path>
                    <path d="M3 3v5h5"></path>
                  </svg>
                </button>`
              : `<button type="button" class="view-obs-icon-btn is-pay" data-action="pay" title="${tx.type === 'Receita' ? 'Registrar recebimento' : 'Informar pagamento'}" aria-label="${tx.type === 'Receita' ? 'Registrar recebimento' : 'Informar pagamento'}">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5"></path>
                  </svg>
                </button>`
          }
          <button type="button" class="view-obs-icon-btn" data-action="edit" title="Editar lançamento" aria-label="Editar lançamento">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 20h9"></path>
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>
            </svg>
          </button>
          ${
            isSettled(tx)
              ? ''
              : `<button type="button" class="view-obs-icon-btn is-delete" data-action="delete" title="Excluir lançamento" aria-label="Excluir lançamento">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M3 6h18"></path>
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
                  </svg>
                </button>`
          }
        </div>
      </div>
    `;

      li.style.cursor = 'pointer';
      li.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        viewTransaction(tx);
      });
      const payBtn = li.querySelector('[data-action="pay"]');
      if (payBtn) payBtn.addEventListener('click', () => informPayment(tx));
      const revertBtn = li.querySelector('[data-action="revert"]');
      if (revertBtn) revertBtn.addEventListener('click', () => revertPayment(tx));
      li.querySelector('[data-action="edit"]').addEventListener('click', () => startEdit(tx));
      const deleteBtn = li.querySelector('[data-action="delete"]');
      if (deleteBtn) deleteBtn.addEventListener('click', () => deleteTransaction(tx.rowIndex));
      txList.appendChild(li);
    });
  };

  const receivedItems = settledItems.filter((t) => t.type === 'Receita');
  const paidItems = settledItems.filter((t) => t.type === 'Despesa');

  renderGroup('pending', 'Pendentes', pendingItems);
  if (filter !== 'Despesa') {
    renderGroup('received', 'Recebidos', receivedItems);
  }
  if (filter !== 'Receita') {
    renderGroup('paid', 'Pagos', paidItems);
  }
}

function toInputDate(brDate) {
  const m = String(brDate || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : brDate;
}

function toBrDate(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

function formatNowBr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function toggleFixedVisibility() {
  const isExpense = txType.value === 'Despesa';
  const showFixed = isExpense || Boolean(txRecurring?.checked) || Boolean(txInstallment?.checked);
  txFixedRow.classList.toggle('hidden', !showFixed);
  if (!showFixed) txFixed.checked = false;
}

function syncTypeSegment() {
  const btns = document.querySelectorAll('.type-seg-btn');
  btns.forEach((btn) => {
    const isSelected = btn.dataset.txType === txType.value;
    btn.classList.remove('active-expense', 'active-income');
    if (isSelected) {
      btn.classList.add(txType.value === 'Receita' ? 'active-income' : 'active-expense');
    }
  });
}

function updateCreditCardFormState() {
  syncTypeSegment();
  const isEditing = Boolean(txRowIndex.value);
  const isExpense = txType.value === 'Despesa';

  if (txDescCatRow) {
    txDescCatRow.classList.remove('hidden');
  }
  txDesc.required = true;
  txCategory.required = true;
  txCategoryNew.required = txCategory.value === '__new__';

  const showFixed = isExpense || Boolean(txRecurring?.checked) || Boolean(txInstallment?.checked);
  txFixedRow.classList.toggle('hidden', !showFixed);
  if (!showFixed) txFixed.checked = false;
  if (txRecurringRow) {
    txRecurringRow.classList.remove('hidden');
  }
  if (txInstallmentRow) {
    txInstallmentRow.classList.remove('hidden');
  }
  if (txInstallmentCountRow && txInstallmentCount) {
    const showInstallmentCount = Boolean(txInstallment?.checked);
    txInstallmentCountRow.classList.toggle('hidden', !showInstallmentCount);
    txInstallmentCount.required = showInstallmentCount;
    if (!showInstallmentCount) {
      txInstallmentCount.value = '';
    }
  }

  txObs.required = false;
  if (!isEditing) {
    txObs.placeholder = 'Opcional';
  }
}

function updateAmountCalcPreview() {
  if (!txCalcPreviewEl) return;
  const current = Math.max(0, parseBRL(txAmount.value));
  const delta = Math.max(0, parseBRL(txCalcDeltaInput?.value));
  const next = txCalcOperation === '-'
    ? Number((current - delta).toFixed(2))
    : Number((current + delta).toFixed(2));
  const opSymbol = txCalcOperation === '-' ? '−' : '+';
  txCalcPreviewEl.classList.toggle('is-error', next < 0);
  if (next < 0) {
    txCalcPreviewEl.textContent = `${formatBRL(current)} ${opSymbol} ${formatBRL(delta)} = ${formatBRL(next)} (não pode ficar negativo)`;
  } else {
    txCalcPreviewEl.textContent = `${formatBRL(current)} ${opSymbol} ${formatBRL(delta)} = ${formatBRL(next)}`;
  }
}

function closeAmountCalcPanel() {
  if (txAmountCalcPanel) txAmountCalcPanel.classList.add('hidden');
  if (txAmountCalcBtn) txAmountCalcBtn.classList.remove('is-active');
  if (txCalcDeltaInput) txCalcDeltaInput.value = '';
  if (txCalcPreviewEl) {
    txCalcPreviewEl.textContent = '';
    txCalcPreviewEl.classList.remove('is-error');
  }
}

function applyAmountCalcAdjustment() {
  const current = Math.max(0, parseBRL(txAmount.value));
  const delta = Math.max(0, parseBRL(txCalcDeltaInput?.value));
  if (!delta) {
    closeAmountCalcPanel();
    return;
  }
  const next = txCalcOperation === '-'
    ? Number((current - delta).toFixed(2))
    : Number((current + delta).toFixed(2));
  if (next < 0) {
    updateAmountCalcPreview();
    return;
  }
  txAmount.value = next.toFixed(2).replace('.', ',');
  closeAmountCalcPanel();
  txAmount.focus();
}

if (txAmountCalcBtn) {
  txAmountCalcBtn.addEventListener('click', () => {
    if (!txAmountCalcPanel) return;
    const willOpen = txAmountCalcPanel.classList.contains('hidden');
    if (willOpen) {
      txAmountCalcPanel.classList.remove('hidden');
      txAmountCalcBtn.classList.add('is-active');
      updateAmountCalcPreview();
      if (txCalcDeltaInput) txCalcDeltaInput.focus();
    } else {
      closeAmountCalcPanel();
    }
  });
}

if (txCalcCloseBtn) {
  txCalcCloseBtn.addEventListener('click', closeAmountCalcPanel);
}

txCalcOpButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    txCalcOperation = btn.dataset.calcOp === '-' ? '-' : '+';
    txCalcOpButtons.forEach((b) => b.classList.toggle('active', b === btn));
    updateAmountCalcPreview();
  });
});

if (txCalcDeltaInput) {
  txCalcDeltaInput.addEventListener('input', updateAmountCalcPreview);
  txCalcDeltaInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyAmountCalcAdjustment();
    }
  });
}

if (txAmount) {
  txAmount.addEventListener('input', () => {
    if (txAmountCalcPanel && !txAmountCalcPanel.classList.contains('hidden')) {
      updateAmountCalcPreview();
    }
  });
}

if (txCalcApplyBtn) {
  txCalcApplyBtn.addEventListener('click', applyAmountCalcAdjustment);
}

function startEdit(tx) {
  txRowIndex.value = tx.rowIndex;
  txRowIndex.dataset.uuid = tx.uuid || '';
  txRowIndex.dataset.createdAt = tx.createdAt || '';
  txRowIndex.dataset.createdBy = tx.createdBy || '';
  txDate.value = toInputDate(tx.date);
  txType.value = tx.type;
  txDesc.value = tx.desc;
  if (tx.category && ![...txCategory.options].some((o) => o.value === tx.category)) {
    const opt = document.createElement('option');
    opt.value = tx.category;
    opt.textContent = tx.category;
    const newOpt = txCategory.querySelector('option[value="__new__"]');
    txCategory.insertBefore(opt, newOpt || null);
  }
  txCategory.value = tx.category;
  txCategoryNew.classList.add('hidden');
  txCategoryNew.required = false;
  const editAmount = !isSettledStatus(tx.status) && tx.type === 'Despesa' && tx.valOrig > 0
    ? tx.valOrig
    : tx.amount;
  txAmount.value = editAmount ? editAmount.toFixed(2).replace('.', ',') : '';
  txObs.value = '';
  txObs.placeholder = tx.obs ? tx.obs : 'Opcional';
  txObs.dataset.clearObs = 'false';
  if (txObsClearBtn) {
    txObsClearBtn.classList.toggle('hidden', !String(tx.obs || '').trim());
  }
  const editInst = parseTxInstallmentSuffix(tx.desc);
  txFixed.checked = Boolean(tx.gastoFixo);
  if (txInstallment && txInstallmentCount) {
    txInstallment.checked = Boolean(editInst);
    txInstallmentCount.value = editInst ? String(editInst.total) : '';
  }
  txRecurring.checked = editInst ? false : Boolean(tx.recorrencia);
  toggleFixedVisibility();
  updateCreditCardFormState();
  if (txAmountCalcBtn) txAmountCalcBtn.classList.remove('hidden');
  closeAmountCalcPanel();
  formTitle.textContent = 'Editar Lançamento';
  btnCancelEdit.classList.remove('hidden');
  switchTab('form');
}

function resetForm() {
  txForm.reset();
  txRowIndex.value = '';
  txRowIndex.dataset.uuid = '';
  txRowIndex.dataset.createdAt = '';
  txRowIndex.dataset.createdBy = '';
  txDate.value = getLocalIsoDate();
  txObs.placeholder = 'Opcional';
  txObs.dataset.clearObs = 'false';
  if (txObsClearBtn) txObsClearBtn.classList.add('hidden');
  txCategoryNew.classList.add('hidden');
  txCategoryNew.required = false;
  toggleFixedVisibility();
  updateCreditCardFormState();
  if (txAmountCalcBtn) txAmountCalcBtn.classList.add('hidden');
  closeAmountCalcPanel();
  formTitle.textContent = 'Novo Lançamento';
  btnCancelEdit.classList.add('hidden');
}

async function saveTransaction(e) {
  e.preventDefault();
  const rawAmount = String(txAmount.value || '').trim();
  const amountVal = rawAmount ? parseBRL(rawAmount) : 0;
  if (amountVal < 0) {
    setStatus('O valor não pode ser negativo.');
    return;
  }

  const obsRaw = txObs.value.trim();
  const nowBr = formatNowBr();
  const isCardMode = false;

  const categoryValue =
    txCategory.value === '__new__' ? txCategoryNew.value.trim() : txCategory.value.trim();

  const iso = txDate.value;
  const brDate = toBrDate(iso);
  const rowIdx = Number(txRowIndex.value);
  const existingTx = rowIdx ? transactions.find((t) => t.rowIndex === rowIdx) : null;
  const filteredMonth = typeof selectedPeriod !== 'undefined' && /^\d{4}-\d{2}$/.test(selectedPeriod)
    ? selectedPeriod
    : '';
  const anoMes = existingTx
    ? (existingTx.anoMes || (iso ? iso.slice(0, 7) : ''))
    : (filteredMonth || (iso ? iso.slice(0, 7) : ''));
  const mesReferencia = getMesReferenciaFromAnoMes(anoMes);
  const anoRef = getAnoFromAnoMes(anoMes);
  const tipoPlanilha = txType.value === 'Receita' ? 'Entrada' : 'Saída';
  const uuid = txRowIndex.dataset.uuid || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
  const createdAt = txRowIndex.dataset.createdAt || nowBr;
  const loggedEmail = localStorage.getItem(STORAGE_EMAIL_KEY) || '';
  const createdBy = txRowIndex.dataset.createdBy || (loggedEmail !== 'Conectado' ? loggedEmail : '');
  let status = existingTx ? existingTx.status : 'Pendente';
  let settled = isSettledStatus(status);
  const valOrig = existingTx && settled && existingTx.valOrig > 0 ? existingTx.valOrig : amountVal;
  let valFinal = settled ? amountVal : '';
  if (!settled && existingTx && existingTx.type === 'Despesa' && existingTx.valFinal > 0) {
    valFinal = existingTx.valFinal;
    if (Number((valOrig - valFinal).toFixed(2)) <= 0) {
      status = 'Pago';
      settled = true;
    }
  }
  const dataPagamento = existingTx ? (existingTx.dataPagamento || '') : '';
  const now = new Date();
  const commentDdMm = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  const datedObs = obsRaw
    ? (/\(\d{2}\/\d{2}\)/.test(obsRaw) ? obsRaw : `${obsRaw} (${commentDdMm})`)
    : '';
  let finalObs;
  if (existingTx) {
    const shouldClearPrevObs = txObs.dataset.clearObs === 'true';
    const prevObs = shouldClearPrevObs ? '' : (existingTx.obs || '').trim();
    if (prevObs && datedObs) {
      finalObs = `${prevObs} | ${datedObs}`;
    } else {
      finalObs = datedObs || prevObs;
    }
  } else {
    finalObs = isCardMode ? '' : datedObs;
  }

  const gastoFixo = txFixed.checked ? 'TRUE' : 'FALSE';
  const recorrencia = txRecurring.checked ? 'TRUE' : 'FALSE';

  const isInstallmentMode = Boolean(txInstallment?.checked);
  let totalInstallments = 1;
  if (isInstallmentMode) {
    totalInstallments = parseInt(txInstallmentCount?.value || '', 10);
    if (!Number.isFinite(totalInstallments) || totalInstallments < 2 || totalInstallments > 120) {
      setStatus('Informe uma quantidade de parcelas entre 2 e 120.');
      return;
    }
  }

  let rowsToInsert = [];
  const existingSeriesUpdates = [];
  let extraInstallmentRows = [];

  if (existingTx && isInstallmentMode) {
    const prevInst = parseTxInstallmentSuffix(existingTx.desc);
    const inputInst = parseTxInstallmentSuffix(txDesc.value.trim());
    const baseDesc = (inputInst ? inputInst.baseDesc : txDesc.value.trim()).replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();
    const prevBaseDesc = prevInst ? prevInst.baseDesc : baseDesc;
    const currentNum = inputInst ? inputInst.current : (prevInst ? prevInst.current : 1);
    const clampedCurrentNum = Math.min(currentNum, totalInstallments);
    const editedDesc = `${baseDesc} (${clampedCurrentNum}/${totalInstallments})`;
    const editedRecorrencia = clampedCurrentNum < totalInstallments ? 'TRUE' : 'FALSE';

    rowsToInsert = [[
      uuid,
      mesReferencia,
      anoRef,
      brDate,
      tipoPlanilha,
      categoryValue,
      editedDesc,
      valOrig,
      valFinal,
      computeDiferenca(valOrig, valFinal),
      status,
      finalObs,
      gastoFixo,
      dataPagamento,
      editedRecorrencia,
      'TRUE',
      createdAt,
      nowBr,
      createdBy,
    ]];

    const existingPeriods = new Set(
      transactions.filter((t) => t.ativo && t.anoMes).map((t) => t.anoMes)
    );
    let curAnoMes = getNextAnoMes(anoMes);
    for (let i = clampedCurrentNum + 1; i <= totalInstallments; i++) {
      if (!existingPeriods.has(curAnoMes)) break;
      const matchSib = transactions.find((t) => {
        if (!t.ativo || t.rowIndex === existingTx.rowIndex || t.anoMes !== curAnoMes) return false;
        if (t.type !== txType.value) return false;
        if (t.category !== existingTx.category && t.category !== categoryValue) return false;
        const sibInst = parseTxInstallmentSuffix(t.desc);
        const sibBase = sibInst ? sibInst.baseDesc : t.desc;
        return sibBase === prevBaseDesc || sibBase === baseDesc;
      });
      const curBrDate = advanceBrDateWithPeriodOffset(brDate, anoMes, curAnoMes);
      const curDesc = `${baseDesc} (${i}/${totalInstallments})`;
      const curRec = i < totalInstallments ? 'TRUE' : 'FALSE';
      if (matchSib) {
        const sibValFinal = isSettledStatus(matchSib.status)
          ? (matchSib.valFinal > 0 ? matchSib.valFinal : valOrig)
          : (matchSib.valFinal > 0 ? matchSib.valFinal : '');
        const sibUpdates = [
          { range: `${SHEET_NAME}!D${matchSib.rowIndex}`, values: [[curBrDate]] },
          { range: `${SHEET_NAME}!F${matchSib.rowIndex}`, values: [[categoryValue]] },
          { range: `${SHEET_NAME}!G${matchSib.rowIndex}`, values: [[curDesc]] },
          { range: `${SHEET_NAME}!H${matchSib.rowIndex}`, values: [[valOrig]] },
          { range: `${SHEET_NAME}!J${matchSib.rowIndex}`, values: [[computeDiferenca(valOrig, sibValFinal)]] },
          { range: `${SHEET_NAME}!M${matchSib.rowIndex}`, values: [[gastoFixo]] },
          { range: `${SHEET_NAME}!O${matchSib.rowIndex}`, values: [[curRec]] },
          { range: `${SHEET_NAME}!R${matchSib.rowIndex}`, values: [[nowBr]] },
        ];
        if (txObs.dataset.clearObs === 'true') {
          sibUpdates.push({ range: `${SHEET_NAME}!L${matchSib.rowIndex}`, values: [[datedObs]] });
        } else if (datedObs) {
          const prevSibObs = String(matchSib.obs || '').trim();
          const nextSibObs = prevSibObs ? `${prevSibObs} | ${datedObs}` : datedObs;
          sibUpdates.push({ range: `${SHEET_NAME}!L${matchSib.rowIndex}`, values: [[nextSibObs]] });
        }
        existingSeriesUpdates.push(...sibUpdates);
      } else {
        const curMesRef = getMesReferenciaFromAnoMes(curAnoMes);
        const curAnoRef = getAnoFromAnoMes(curAnoMes);
        const curUuid = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${i}`;
        extraInstallmentRows.push([
          curUuid,
          curMesRef,
          curAnoRef,
          curBrDate,
          tipoPlanilha,
          categoryValue,
          curDesc,
          valOrig,
          '',
          computeDiferenca(valOrig, ''),
          'Pendente',
          finalObs,
          gastoFixo,
          '',
          curRec,
          'TRUE',
          nowBr,
          nowBr,
          createdBy,
        ]);
      }
      curAnoMes = getNextAnoMes(curAnoMes);
    }
  } else if (!existingTx && isInstallmentMode) {
    const baseDesc = txDesc.value.trim().replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();
    const existingPeriods = new Set(
      transactions.filter((t) => t.ativo && t.anoMes).map((t) => t.anoMes)
    );
    existingPeriods.add(anoMes);

    let curAnoMes = anoMes;
    for (let i = 1; i <= totalInstallments; i++) {
      if (!existingPeriods.has(curAnoMes)) break;
      const curBrDate = i === 1
        ? brDate
        : advanceBrDateWithPeriodOffset(brDate, anoMes, curAnoMes);
      const curMesRef = getMesReferenciaFromAnoMes(curAnoMes);
      const curAnoRef = getAnoFromAnoMes(curAnoMes);
      const curUuid = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${i}`;
      const curDesc = `${baseDesc} (${i}/${totalInstallments})`;
      const curRecorrencia = i < totalInstallments ? 'TRUE' : 'FALSE';

      rowsToInsert.push([
        curUuid,
        curMesRef,
        curAnoRef,
        curBrDate,
        tipoPlanilha,
        categoryValue,
        curDesc,
        valOrig,
        valFinal,
        computeDiferenca(valOrig, valFinal),
        status,
        finalObs,
        gastoFixo,
        dataPagamento,
        curRecorrencia,
        'TRUE',
        nowBr,
        nowBr,
        createdBy,
      ]);
      curAnoMes = getNextAnoMes(curAnoMes);
    }
  } else {
    rowsToInsert = [[
      uuid,
      mesReferencia,
      anoRef,
      brDate,
      tipoPlanilha,
      categoryValue,
      txDesc.value.trim(),
      valOrig,
      valFinal,
      computeDiferenca(valOrig, valFinal),
      status,
      finalObs,
      gastoFixo,
      dataPagamento,
      recorrencia,
      'TRUE',
      createdAt,
      nowBr,
      createdBy,
    ]];
  }
  const values = rowsToInsert;

  const submitBtn = txForm.querySelector('button[type="submit"]');
  if (submitBtn) {
    if (submitBtn.disabled) return;
    submitBtn.disabled = true;
  }
  setStatus('Salvando...');
  try {
    const row = txRowIndex.value;
    if (row) {
      const range = encodeURIComponent(`${SHEET_NAME}!A${row}:S${row}`);
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
        { method: 'PUT', body: JSON.stringify({ values }) }
      );
      if (existingSeriesUpdates.length > 0) {
        await sheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
          {
            method: 'POST',
            body: JSON.stringify({
              valueInputOption: 'USER_ENTERED',
              data: existingSeriesUpdates,
            }),
          }
        );
      }
      if (extraInstallmentRows.length > 0) {
        const lastRow = transactions.length
          ? Math.max(...transactions.map((t) => t.rowIndex))
          : 2;
        const targetSheetGid = await ensureBaseSheetGid();
        await sheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
          {
            method: 'POST',
            body: JSON.stringify({
              requests: [
                {
                  insertDimension: {
                    range: {
                      sheetId: targetSheetGid,
                      dimension: 'ROWS',
                      startIndex: lastRow - 1,
                      endIndex: lastRow - 1 + extraInstallmentRows.length,
                    },
                    inheritFromBefore: true,
                  },
                },
              ],
            }),
          }
        );
        const extraRange = encodeURIComponent(`${SHEET_NAME}!A${lastRow}:S${lastRow + extraInstallmentRows.length - 1}`);
        await sheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${extraRange}?valueInputOption=USER_ENTERED`,
          { method: 'PUT', body: JSON.stringify({ values: extraInstallmentRows }) }
        );
      }
    } else {
      // Insere uma linha dentro da tabela (antes da última linha) para o Sheets expandir a tabela automaticamente
      const lastRow = transactions.length
        ? Math.max(...transactions.map((t) => t.rowIndex))
        : 2;
      const targetSheetGid = await ensureBaseSheetGid();

      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [
              {
                insertDimension: {
                  range: {
                    sheetId: targetSheetGid,
                    dimension: 'ROWS',
                    startIndex: lastRow - 1,
                    endIndex: lastRow - 1 + rowsToInsert.length,
                  },
                  inheritFromBefore: true,
                },
              },
            ],
          }),
        }
      );

      const endRow = lastRow + rowsToInsert.length - 1;
      const range = encodeURIComponent(`${SHEET_NAME}!A${lastRow}:S${endRow}`);
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
        { method: 'PUT', body: JSON.stringify({ values }) }
      );

      if (isCardMode) {
        await addCardExtractItem({
          parentUuid: uuid,
          date: brDate,
          desc: obsRaw,
          amount: amountVal,
        });
      }
    }
    resetForm();
    switchTab('transactions');
    await loadTransactions();
  } catch (err) {
    setStatus(`Erro ao salvar: ${err.message}`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

const paymentModal = document.getElementById('payment-modal');
const paymentModalTitle = document.getElementById('payment-modal-title');
const paymentModalDesc = document.getElementById('payment-modal-desc');
const paymentModalOrig = document.getElementById('payment-modal-orig');
const paymentForm = document.getElementById('payment-form');
const paymentDateInput = document.getElementById('payment-date');
const paymentAmountGroup = document.getElementById('payment-amount-group');
const paymentAmountInput = document.getElementById('payment-amount');
const paymentError = document.getElementById('payment-error');
const paymentCancelBtn = document.getElementById('payment-cancel-btn');

let activePaymentTx = null;
const manuallyRevertedZeroCardKeys = new Set();

function getZeroCardTxKey(tx) {
  return tx?.uuid || String(tx?.rowIndex || '');
}

async function autoSettleZeroCardInvoices(allTransactions) {
  const todayIso = getLocalIsoDate();
  const eligible = (allTransactions || []).filter((t) => {
    if (!t || !t.ativo || t.type !== 'Despesa') return false;
    if (!isCreditCardCategory(t.category)) return false;
    if (isSettledStatus(t.status) || isClosedNonFinancialStatus(t.status)) return false;
    const remaining = Math.max(0, Number((Number(t.valOrig || 0) - Number(t.valFinal || 0)).toFixed(2)));
    if (remaining !== 0) return false;
    if (manuallyRevertedZeroCardKeys.has(getZeroCardTxKey(t))) return false;
    const dueIso = toInputDate(t.date);
    return /^\d{4}-\d{2}-\d{2}$/.test(dueIso) && dueIso <= todayIso;
  });
  if (!eligible.length) return false;

  const nowBr = formatNowBr();
  const batchData = [];
  for (const tx of eligible) {
    const settledValFinal = Math.max(0, Number(Number(tx.valFinal || 0).toFixed(2)));
    const paymentDateBr = tx.date;
    batchData.push(
      { range: `${SHEET_NAME}!H${tx.rowIndex}`, values: [[Math.max(0, Number(Number(tx.valOrig || 0).toFixed(2)))]] },
      { range: `${SHEET_NAME}!I${tx.rowIndex}`, values: [[settledValFinal]] },
      { range: `${SHEET_NAME}!J${tx.rowIndex}`, values: [[computeDiferenca(tx.valOrig, settledValFinal)]] },
      { range: `${SHEET_NAME}!K${tx.rowIndex}`, values: [['Pago']] },
      { range: `${SHEET_NAME}!N${tx.rowIndex}`, values: [[paymentDateBr]] },
      { range: `${SHEET_NAME}!R${tx.rowIndex}`, values: [[nowBr]] }
    );
  }

  try {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: batchData,
        }),
      }
    );
    for (const tx of eligible) {
      const settledValFinal = Math.max(0, Number(Number(tx.valFinal || 0).toFixed(2)));
      tx.valFinal = settledValFinal;
      tx.status = 'Pago';
      tx.dataPagamento = tx.date;
      tx.updatedAt = nowBr;
      tx.amount = settledValFinal > 0 ? settledValFinal : tx.valOrig;
      tx.realizedAmount = tx.amount;
    }
    return true;
  } catch (err) {
    console.warn('Falha ao quitar automaticamente faturas zeradas:', err);
    return false;
  }
}

function getSuggestedPaymentAmount(tx) {
  const isIncome = tx.type === 'Receita';
  const previouslyPaid = !isIncome && !isSettledStatus(tx.status) && tx.valFinal > 0 ? tx.valFinal : 0;
  if (!isIncome && previouslyPaid > 0) {
    return Math.max(0, Number((tx.valOrig - previouslyPaid).toFixed(2)));
  }
  return Math.max(0, Number(Number(tx.valOrig || 0).toFixed(2)));
}

function closePaymentModal() {
  activePaymentTx = null;
  paymentModal.classList.add('hidden');
  paymentError.classList.add('hidden');
  paymentError.textContent = '';
}

paymentCancelBtn.addEventListener('click', closePaymentModal);

function informPayment(tx) {
  activePaymentTx = tx;
  const isIncome = tx.type === 'Receita';
  paymentModalTitle.textContent = isIncome ? 'Registrar Recebimento' : 'Informar Pagamento';
  paymentModalDesc.textContent = `${tx.desc} (${tx.category})`;
  if (!isIncome && !isSettledStatus(tx.status) && tx.valFinal > 0) {
    paymentModalOrig.textContent = `Valor original: ${formatBRL(tx.valOrig)} • Já pago: ${formatBRL(tx.valFinal)} • Saldo devedor: ${formatBRL(tx.amount)}`;
  } else {
    paymentModalOrig.textContent = `Valor original: ${formatBRL(tx.valOrig)}`;
  }

  const todayIso = getLocalIsoDate();
  const dueIso = toInputDate(tx.date);
  const hasPastOrTodayDue = /^\d{4}-\d{2}-\d{2}$/.test(dueIso) && dueIso <= todayIso;
  paymentDateInput.max = todayIso;
  paymentDateInput.value = tx.dataPagamento
    ? toInputDate(tx.dataPagamento)
    : (hasPastOrTodayDue ? dueIso : todayIso);

  if (tx.gastoFixo && tx.valOrig > 0) {
    paymentAmountGroup.classList.add('hidden');
    paymentAmountInput.required = false;
    paymentAmountInput.value = '';
    paymentAmountInput.placeholder = '0,00';
  } else {
    const suggestedAmount = getSuggestedPaymentAmount(tx);
    const allowsZero = !isIncome && suggestedAmount === 0;
    const canUsePlaceholder = suggestedAmount > 0 || allowsZero;
    paymentAmountGroup.classList.remove('hidden');
    paymentAmountInput.required = !canUsePlaceholder;
    paymentAmountInput.value = '';
    paymentAmountInput.placeholder = suggestedAmount.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  paymentError.classList.add('hidden');
  paymentModal.classList.remove('hidden');
}

paymentForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activePaymentTx) return;

  const tx = activePaymentTx;
  const isoDate = paymentDateInput.value;
  const todayIso = getLocalIsoDate();
  if (!isoDate) {
    paymentError.textContent = 'Informe uma data válida.';
    paymentError.classList.remove('hidden');
    return;
  }
  if (isoDate > todayIso) {
    paymentError.textContent = 'A data de pagamento deve ser a data atual ou anterior.';
    paymentError.classList.remove('hidden');
    return;
  }
  const paymentDateBr = toBrDate(isoDate);

  const isIncome = tx.type === 'Receita';
  const previouslyPaid = !isIncome && tx.valFinal > 0 ? tx.valFinal : 0;
  let paidNow;
  if (tx.gastoFixo && tx.valOrig > 0) {
    paidNow = isIncome
      ? tx.valOrig
      : Math.max(0, Number((tx.valOrig - previouslyPaid).toFixed(2)));
  } else {
    const rawAmount = paymentAmountInput.value.trim();
    const suggestedAmount = getSuggestedPaymentAmount(tx);
    const allowsZero = !isIncome && suggestedAmount === 0;
    let parsed;
    if (!rawAmount && (suggestedAmount > 0 || allowsZero)) {
      parsed = suggestedAmount;
    } else {
      const cleanedAmount = rawAmount.replace(/R\$/g, '').replace(/\s+/g, '');
      const normalizedAmount = cleanedAmount.includes(',')
        ? cleanedAmount.replace(/\./g, '').replace(',', '.')
        : cleanedAmount;
      parsed = rawAmount && /^-?\d+(?:\.\d+)?$/.test(normalizedAmount)
        ? Number(normalizedAmount)
        : NaN;
    }
    if (!Number.isFinite(parsed) || (allowsZero ? parsed < 0 : parsed <= 0)) {
      paymentError.textContent = allowsZero
        ? 'Valor Final é obrigatório e deve ser maior ou igual a zero.'
        : 'Valor Final é obrigatório e deve ser maior que zero.';
      paymentError.classList.remove('hidden');
      return;
    }
    paidNow = parsed;
  }

  manuallyRevertedZeroCardKeys.delete(getZeroCardTxKey(tx));

  let valorFinal;
  let status;
  const batchData = [];

  if (isIncome) {
    valorFinal = paidNow;
    status = 'Recebido';
  } else {
    const totalPaid = Number((previouslyPaid + paidNow).toFixed(2));
    const diferenca = Number((tx.valOrig - totalPaid).toFixed(2));
    valorFinal = totalPaid;

    if (diferenca > 0) {
      status = 'Pendente';
      const mmYy = `${isoDate.slice(5, 7)}/${isoDate.slice(2, 4)}`;
      const formattedPaid = Number(paidNow || 0).toFixed(2).replace('.', ',');
      const partialNote = `Parcial (${mmYy}) R$ ${formattedPaid}`;
      const updatedObs = tx.obs ? `${tx.obs} | ${partialNote}` : partialNote;
      batchData.push({ range: `${SHEET_NAME}!L${tx.rowIndex}`, values: [[updatedObs]] });
    } else {
      status = 'Pago';
    }
  }

  const diferenca = computeDiferenca(tx.valOrig, valorFinal);
  batchData.push(
    { range: `${SHEET_NAME}!I${tx.rowIndex}`, values: [[valorFinal]] },
    { range: `${SHEET_NAME}!J${tx.rowIndex}`, values: [[diferenca]] },
    { range: `${SHEET_NAME}!K${tx.rowIndex}`, values: [[status]] },
    { range: `${SHEET_NAME}!N${tx.rowIndex}`, values: [[paymentDateBr]] },
    { range: `${SHEET_NAME}!R${tx.rowIndex}`, values: [[formatNowBr()]] }
  );

  const submitBtn = paymentForm.querySelector('button[type="submit"]');
  if (submitBtn) {
    if (submitBtn.disabled) return;
    submitBtn.disabled = true;
  }
  closePaymentModal();
  setStatus('Registrando...');
  try {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: batchData,
        }),
      }
    );
    await loadTransactions(true);
  } catch (err) {
    setStatus(`Erro ao registrar: ${err.message}`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});

async function revertPayment(tx) {
  setStatus('Revertendo pagamento...');
  const extractDeposits = tx.type === 'Despesa' && tx.uuid
    ? Number(
      (cardItemsByParentUuid[tx.uuid] || [])
        .filter((item) => item.amount < 0)
        .reduce((sum, item) => sum + Math.abs(item.amount), 0)
        .toFixed(2)
    )
    : 0;
  const revertedValFinal = extractDeposits > 0 ? extractDeposits : '';
  const remainingAfterRevert = Math.max(0, Number((Number(tx.valOrig || 0) - extractDeposits).toFixed(2)));
  if (tx.type === 'Despesa' && isCreditCardCategory(tx.category) && remainingAfterRevert === 0) {
    manuallyRevertedZeroCardKeys.add(getZeroCardTxKey(tx));
  }
  try {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            { range: `${SHEET_NAME}!I${tx.rowIndex}`, values: [[revertedValFinal]] },
            { range: `${SHEET_NAME}!J${tx.rowIndex}`, values: [[computeDiferenca(tx.valOrig, extractDeposits)]] },
            { range: `${SHEET_NAME}!K${tx.rowIndex}`, values: [['Pendente']] },
            { range: `${SHEET_NAME}!N${tx.rowIndex}`, values: [['']] },
            { range: `${SHEET_NAME}!R${tx.rowIndex}`, values: [[formatNowBr()]] },
          ],
        }),
      }
    );
    await loadTransactions(true);
  } catch (err) {
    setStatus(`Erro ao reverter: ${err.message}`);
  }
}

let activeViewTx = null;

function renderViewExtract(tx) {
  const section = document.getElementById('view-extract-section');
  const labelEl = document.getElementById('view-extract-label');
  const listEl = document.getElementById('view-extract-list');
  const addBtn = document.getElementById('view-extract-add-btn');
  const formEl = document.getElementById('view-extract-form');
  if (!section || !labelEl || !listEl) return;

  const childItems = ((tx.uuid && cardItemsByParentUuid[tx.uuid]) ? [...cardItemsByParentUuid[tx.uuid]] : [])
    .sort((a, b) =>
      parseBrDateTimeMs(b.date) - parseBrDateTimeMs(a.date) ||
      parseBrDateTimeMs(b.createdAt) - parseBrDateTimeMs(a.createdAt) ||
      b.rowIndex - a.rowIndex
    );
  const showExtract = isCreditCardCategory(tx.category) || childItems.length > 0;
  section.classList.toggle('hidden', !showExtract);
  const closingWrap = document.getElementById('view-closing-day-wrap');
  const closingInput = document.getElementById('view-extract-closing-day');
  if (closingWrap) closingWrap.classList.toggle('hidden', !showExtract);
  if (!showExtract) return;

  const canEdit = !isSettledStatus(tx.status);
  if (closingInput) {
    const currentClosing = childItems.find((i) => i.fechamento > 0)?.fechamento
      || cardExtractItems.find((i) => {
        const parent = transactions.find((t) => t.ativo && t.uuid === i.parentUuid);
        return parent
          && normalizeExtractDesc(parent.category) === normalizeExtractDesc(tx.category)
          && normalizeExtractDesc(parent.desc) === normalizeExtractDesc(tx.desc)
          && i.fechamento > 0;
      })?.fechamento
      || 0;
    if (currentClosing > 0 && tx.anoMes) {
      const [yStr, mStr] = tx.anoMes.split('-');
      const y = parseInt(yStr, 10);
      const m = parseInt(mStr, 10);
      const maxDay = new Date(y, m, 0).getDate();
      const clampedDay = Math.min(currentClosing, maxDay);
      closingInput.value = `${y}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
    } else {
      closingInput.value = '';
    }
    closingInput.disabled = !canEdit;
  }

  labelEl.textContent = childItems.length ? `Extrato do Cartão (${childItems.length})` : 'Extrato do Cartão';
  if (addBtn) addBtn.classList.toggle('hidden', !canEdit);
  if (formEl && !canEdit) formEl.classList.add('hidden');

  if (childItems.length === 0) {
    listEl.innerHTML = '<p class="view-obs-empty">Nenhum item no extrato ainda.</p>';
    return;
  }

  const ul = document.createElement('ul');
  ul.className = 'view-extract-list';

  childItems.forEach((item) => {
    const isEntry = item.amount < 0;
    const li = document.createElement('li');
    li.className = `view-extract-item${isEntry ? ' is-entry' : ''}`;
    li.innerHTML = `
      <div class="view-extract-info">
        <strong>${escapeHtml(item.desc)}</strong>
        <small>${escapeHtml(item.date || '-')}${isEntry ? ' • Entrada' : ''}</small>
      </div>
      <div class="view-extract-right">
        <span class="view-extract-val${isEntry ? ' is-entry' : ''}">${isEntry ? '+ ' : ''}${escapeHtml(formatBRL(Math.abs(item.amount)))}</span>
        ${canEdit ? `
          <div class="view-extract-actions">
            <button type="button" class="view-obs-icon-btn" data-extract-action="edit" title="Editar lançamento" aria-label="Editar lançamento">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>
              </svg>
            </button>
            <button type="button" class="view-obs-icon-btn is-delete" data-extract-action="delete" title="Excluir lançamento" aria-label="Excluir lançamento">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 6h18"></path>
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
              </svg>
            </button>
          </div>
        ` : ''}
      </div>
    `;

    if (canEdit) {
      li.querySelector('[data-extract-action="edit"]')?.addEventListener('click', () => {
        const editRowInput = document.getElementById('view-extract-edit-row');
        const typeSelect = document.getElementById('view-extract-type');
        const dateInput = document.getElementById('view-extract-date');
        const amountInput = document.getElementById('view-extract-amount');
        const descInput = document.getElementById('view-extract-desc');
        const recurringInput = document.getElementById('view-extract-recurring');
        const installmentsInput = document.getElementById('view-extract-installments');
        if (!formEl || !editRowInput || !dateInput || !amountInput || !descInput) return;
        editRowInput.value = String(item.rowIndex);
        if (typeSelect) typeSelect.value = item.amount < 0 ? 'Entrada' : 'Saida';
        dateInput.value = toInputDate(item.date) || getLocalIsoDate();
        const absAmt = Math.abs(item.amount);
        amountInput.value = absAmt ? absAmt.toFixed(2).replace('.', ',') : '';
        descInput.value = item.desc || '';
        if (recurringInput) recurringInput.checked = Boolean(item.recorrente);
        if (installmentsInput) {
          installmentsInput.value = item.recorrente && item.qtdRecorrencia > 0 ? String(item.qtdRecorrencia) : '';
          installmentsInput.classList.toggle('hidden', !item.recorrente);
        }
        syncExtractRecurringAvailability();
        formEl.classList.remove('hidden');
        descInput.focus();
      });

      li.querySelector('[data-extract-action="delete"]')?.addEventListener('click', async () => {
        const confirmed = await askDeleteConfirmation();
        if (!confirmed) return;
        const isSeriesItem = Boolean(item.uuid && (item.recorrente || item.qtdRecorrencia > 0));
        const itemsToDelete = isSeriesItem
          ? cardExtractItems.filter((i) => i.uuid === item.uuid)
          : [item];
        const deleteRowSet = new Set(itemsToDelete.map((i) => i.rowIndex));

        setStatus(
          itemsToDelete.length > 1
            ? `Removendo ${itemsToDelete.length} lançamentos da série...`
            : 'Removendo item do extrato...'
        );
        try {
          await deleteCardExtractItemsBatch(itemsToDelete);

          const affectedParentUuids = new Set(itemsToDelete.map((i) => i.parentUuid).filter(Boolean));
          for (const pUuid of affectedParentUuids) {
            const parentTx = transactions.find((t) => t.ativo && t.uuid === pUuid);
            if (!parentTx) continue;
            const prevParentItems = cardItemsByParentUuid[pUuid] || [];
            const nextParentItems = prevParentItems.filter((i) => !deleteRowSet.has(i.rowIndex));
            const newValOrig = computeParentValOrigFromExtract(parentTx, prevParentItems, nextParentItems);
            const newValFinal = computeParentValFinalFromExtract(parentTx, prevParentItems, nextParentItems);
            await updateParentValOrig(parentTx, newValOrig, newValFinal);
          }

          await loadTransactions(true);
          const updatedTx = findUpdatedTransaction(tx);
          if (updatedTx) viewTransaction(updatedTx);
          setStatus('');
        } catch (err) {
          setStatus(`Erro ao excluir item: ${err.message}`);
        }
      });
    }

    ul.appendChild(li);
  });

  listEl.innerHTML = '';
  listEl.appendChild(ul);
}

function findUpdatedTransaction(tx) {
  if (!tx) return null;
  return transactions.find((t) => t.rowIndex === tx.rowIndex)
    || (tx.uuid ? transactions.find((t) => t.uuid === tx.uuid) : null);
}

async function ensureTransactionUuid(tx) {
  if (!tx) return '';
  if (tx.uuid) return tx.uuid;
  const newUuid = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  tx.uuid = newUuid;
  if (tx.rowIndex) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            { range: `${SHEET_NAME}!A${tx.rowIndex}`, values: [[newUuid]] },
          ],
        }),
      }
    );
  }
  return newUuid;
}

async function updateTransactionObs(tx, nextObsItems) {
  const nextObs = nextObsItems
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(' | ');
  setStatus('Atualizando observação...');
  try {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            { range: `${SHEET_NAME}!L${tx.rowIndex}`, values: [[nextObs]] },
            { range: `${SHEET_NAME}!R${tx.rowIndex}`, values: [[formatNowBr()]] },
          ],
        }),
      }
    );
    await loadTransactions(true);
    const updatedTx = findUpdatedTransaction(tx);
    viewTransaction(updatedTx || { ...tx, obs: nextObs });
    setStatus('');
  } catch (err) {
    setStatus(`Erro ao atualizar observação: ${err.message}`);
  }
}

function viewTransaction(tx) {
  const modal = document.getElementById('view-modal');
  const nameEl = document.getElementById('view-modal-name');
  const amountEl = document.getElementById('view-modal-amount');
  const obsContainer = document.getElementById('view-modal-obs');
  if (!modal || !nameEl || !amountEl || !obsContainer) return;

  activeViewTx = tx;
  const extractFormEl = document.getElementById('view-extract-form');
  if (extractFormEl) extractFormEl.classList.add('hidden');

  nameEl.textContent = tx.desc || tx.category || '-';

  const isIncome = tx.type === 'Receita';
  const isPartial = !isSettledStatus(tx.status) && tx.type === 'Despesa' && tx.valFinal > 0;
  amountEl.className = `view-value ${isIncome ? 'income' : 'expense'}`;
  const mainAmountText = `${isIncome ? '+' : '-'} ${formatBRL(tx.amount)}`;
  amountEl.innerHTML = isPartial
    ? `${escapeHtml(mainAmountText)}<small class="view-subvalue">Original: ${escapeHtml(formatBRL(tx.valOrig))} • Pago: ${escapeHtml(formatBRL(tx.valFinal))}</small>`
    : escapeHtml(mainAmountText);

  renderViewExtract(tx);

  const obsLabelEl = document.getElementById('view-modal-obs-label');
  const viewPayBtn = document.getElementById('view-pay-btn');
  if (viewPayBtn) {
    const closedNonFin = isClosedNonFinancialStatus(tx.status);
    const settled = isSettledStatus(tx.status);
    viewPayBtn.classList.toggle('hidden', closedNonFin);
    if (!closedNonFin) {
      viewPayBtn.classList.toggle('is-revert', settled);
      if (settled) {
        viewPayBtn.innerHTML =
          '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path>' +
            '<path d="M3 3v5h5"></path>' +
          '</svg>' +
          '<span>Reverter</span>';
      } else {
        const label = tx.type === 'Receita' ? 'Registrar' : 'Pagar';
        viewPayBtn.innerHTML =
          '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M20 6 9 17l-5-5"></path>' +
          '</svg>' +
          `<span>${label}</span>`;
      }
    }
  }
  const obsItems = String(tx.obs || '')
    .split(/\s*\|\s*|\r?\n+/)
    .map((item) => item.trim())
    .filter(Boolean);

  if (obsLabelEl) {
    obsLabelEl.textContent = obsItems.length ? `Observações (${obsItems.length})` : 'Observações';
  }

  if (obsItems.length === 0) {
    obsContainer.innerHTML = '<p class="view-obs-empty">Nenhuma observação registrada.</p>';
  } else {
    const ol = document.createElement('ol');
    ol.className = 'view-obs-list';

    obsItems.forEach((item, idx) => {
      const isPartialObs = /^parcial\s*\(/i.test(item);
      const li = document.createElement('li');
      li.className = `view-obs-item${isPartialObs ? ' is-partial' : ''}`;
      li.innerHTML = `
        <span class="view-obs-idx">${idx + 1}.</span>
        <span class="view-obs-text">${escapeHtml(item)}</span>
        <div class="view-obs-actions">
          <button type="button" class="view-obs-icon-btn" data-obs-action="edit" title="Editar observação" aria-label="Editar observação">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 20h9"></path>
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>
            </svg>
          </button>
          <button type="button" class="view-obs-icon-btn is-delete" data-obs-action="delete" title="Excluir observação" aria-label="Excluir observação">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 6h18"></path>
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
            </svg>
          </button>
        </div>
      `;

      li.querySelector('[data-obs-action="edit"]')?.addEventListener('click', () => {
        const textEl = li.querySelector('.view-obs-text');
        const actionsEl = li.querySelector('.view-obs-actions');
        if (!textEl || !actionsEl) return;

        const editWrap = document.createElement('div');
        editWrap.className = 'view-obs-edit-wrap';

        const editInput = document.createElement('input');
        editInput.type = 'text';
        editInput.className = 'view-obs-edit-input';
        editInput.value = item;

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn-ghost btn-sm view-obs-save-btn';
        saveBtn.textContent = 'Salvar';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn-ghost btn-sm';
        cancelBtn.textContent = 'Cancelar';

        const commitEdit = async () => {
          const updatedText = editInput.value.trim();
          if (!updatedText || updatedText === item) {
            viewTransaction(tx);
            return;
          }
          saveBtn.disabled = true;
          cancelBtn.disabled = true;
          const nextObsItems = obsItems.map((obsVal, i) => (i === idx ? updatedText : obsVal));
          await updateTransactionObs(tx, nextObsItems);
        };

        saveBtn.addEventListener('click', commitEdit);
        cancelBtn.addEventListener('click', () => viewTransaction(tx));
        editInput.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commitEdit();
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            viewTransaction(tx);
          }
        });

        editWrap.appendChild(editInput);
        editWrap.appendChild(saveBtn);
        editWrap.appendChild(cancelBtn);
        textEl.replaceWith(editWrap);
        actionsEl.remove();
        editInput.focus();
        editInput.setSelectionRange(editInput.value.length, editInput.value.length);
      });

      li.querySelector('[data-obs-action="delete"]')?.addEventListener('click', async () => {
        const confirmed = await askDeleteConfirmation();
        if (!confirmed) return;
        const nextObsItems = obsItems.filter((_, i) => i !== idx);
        await updateTransactionObs(tx, nextObsItems);
      });

      ol.appendChild(li);
    });

    obsContainer.innerHTML = '';
    obsContainer.appendChild(ol);
  }

  modal.classList.remove('hidden');
}

const viewModalEl = document.getElementById('view-modal');
const viewCloseBtn = document.getElementById('view-close-btn');
const viewPayBtn = document.getElementById('view-pay-btn');
if (viewModalEl && viewCloseBtn) {
  const closeViewModal = () => {
    activeViewTx = null;
    viewModalEl.classList.add('hidden');
  };
  viewCloseBtn.addEventListener('click', closeViewModal);
  if (viewPayBtn) {
    viewPayBtn.addEventListener('click', async () => {
      const tx = activeViewTx;
      if (!tx) return;
      closeViewModal();
      if (isSettledStatus(tx.status)) {
        await revertPayment(tx);
      } else {
        informPayment(tx);
      }
    });
  }
}

const viewExtractAddBtn = document.getElementById('view-extract-add-btn');
const viewExtractForm = document.getElementById('view-extract-form');
const viewExtractCancelBtn = document.getElementById('view-extract-cancel-btn');
const viewExtractType = document.getElementById('view-extract-type');
const viewExtractRecurring = document.getElementById('view-extract-recurring');
const viewExtractInstallments = document.getElementById('view-extract-installments');

function syncExtractRecurringAvailability() {
  const isEntry = viewExtractType?.value === 'Entrada';
  const row = document.querySelector('.view-extract-recurring-row');
  if (row) row.classList.toggle('hidden', isEntry);
  if (viewExtractRecurring) {
    viewExtractRecurring.disabled = isEntry;
    if (isEntry) viewExtractRecurring.checked = false;
  }
  if (viewExtractInstallments) {
    if (isEntry || !viewExtractRecurring?.checked) {
      viewExtractInstallments.value = '';
      viewExtractInstallments.classList.add('hidden');
    }
  }
}

if (viewExtractType) {
  viewExtractType.addEventListener('change', syncExtractRecurringAvailability);
}

function getClosingDayFromInput() {
  const iso = document.getElementById('view-extract-closing-day')?.value || '';
  if (!iso) return 0;
  const parts = iso.split('-');
  const day = parts.length === 3 ? parseInt(parts[2], 10) : parseInt(iso, 10);
  return Number.isFinite(day) && day >= 1 && day <= 31 ? day : 0;
}

const viewExtractClosingDay = document.getElementById('view-extract-closing-day');
if (viewExtractClosingDay) {
  viewExtractClosingDay.addEventListener('change', async () => {
    if (!activeViewTx) return;
    const fechamento = getClosingDayFromInput();
    const fechamentoCell = fechamento > 0 ? fechamento : '';

    const targetInvoiceUuids = new Set(
      transactions
        .filter(
          (t) =>
            t.ativo &&
            normalizeExtractDesc(t.category) === normalizeExtractDesc(activeViewTx.category) &&
            normalizeExtractDesc(t.desc) === normalizeExtractDesc(activeViewTx.desc) &&
            t.anoMes >= activeViewTx.anoMes &&
            t.uuid
        )
        .map((t) => t.uuid)
    );
    const itemsToUpdate = cardExtractItems.filter((i) => targetInvoiceUuids.has(i.parentUuid));
    if (itemsToUpdate.length === 0) {
      setStatus(fechamento > 0 ? `Dia de fechamento ${fechamento} definido para os próximos lançamentos.` : 'Dia de fechamento limpo.');
      return;
    }

    setStatus('Atualizando dia de fechamento nas faturas...');
    try {
      await ensureCardExtractSheet();
      const nowBr = formatNowBr();
      const data = [];
      for (const item of itemsToUpdate) {
        data.push(
          { range: `${cardExtractSheetName}!H${item.rowIndex}`, values: [[fechamentoCell]] },
          { range: `${cardExtractSheetName}!K${item.rowIndex}`, values: [[nowBr]] }
        );
        item.fechamento = fechamento;
      }
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }),
        }
      );
      setStatus(
        fechamento > 0
          ? `Fechamento dia ${fechamento} salvo em ${itemsToUpdate.length} item(ns) da fatura atual e próximas.`
          : `Dia de fechamento removido de ${itemsToUpdate.length} item(ns).`
      );
    } catch (err) {
      setStatus(`Erro ao salvar dia de fechamento: ${err.message}`);
    }
  });
}

if (viewExtractRecurring && viewExtractInstallments) {
  viewExtractRecurring.addEventListener('change', () => {
    const showInstallments = viewExtractRecurring.checked;
    viewExtractInstallments.classList.toggle('hidden', !showInstallments);
    if (!showInstallments) viewExtractInstallments.value = '';
  });
}

if (viewExtractAddBtn && viewExtractForm) {
  viewExtractAddBtn.addEventListener('click', () => {
    document.getElementById('view-extract-edit-row').value = '';
    const typeSelect = document.getElementById('view-extract-type');
    if (typeSelect) typeSelect.value = 'Saida';
    const defaultDate = activeViewTx?.anoMes && activeViewTx.anoMes !== getCurrentAnoMes()
      ? (toInputDate(activeViewTx.date) || getLocalIsoDate())
      : getLocalIsoDate();
    document.getElementById('view-extract-date').value = defaultDate;
    document.getElementById('view-extract-amount').value = '';
    document.getElementById('view-extract-desc').value = '';
    if (viewExtractRecurring) viewExtractRecurring.checked = false;
    if (viewExtractInstallments) {
      viewExtractInstallments.value = '';
      viewExtractInstallments.classList.add('hidden');
    }
    syncExtractRecurringAvailability();
    viewExtractForm.classList.remove('hidden');
    document.getElementById('view-extract-desc').focus();
  });
}

if (viewExtractCancelBtn && viewExtractForm) {
  viewExtractCancelBtn.addEventListener('click', () => {
    viewExtractForm.classList.add('hidden');
  });
}

if (viewExtractForm) {
  viewExtractForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeViewTx) return;
    const tx = activeViewTx;
    const editRowVal = document.getElementById('view-extract-edit-row').value;
    const itemType = document.getElementById('view-extract-type')?.value || 'Saida';
    const isoDate = document.getElementById('view-extract-date').value;
    const desc = document.getElementById('view-extract-desc').value.trim();
    const rawAmount = parseBRL(document.getElementById('view-extract-amount').value);

    if (!isoDate || !desc || !Number.isFinite(rawAmount) || rawAmount <= 0) {
      setStatus('Preencha data, descrição e valor maior que zero.');
      return;
    }

    const signedAmount = itemType === 'Entrada' ? -Math.abs(rawAmount) : Math.abs(rawAmount);
    const brDate = toBrDate(isoDate);
    const isRecurring = itemType !== 'Entrada' && Boolean(document.getElementById('view-extract-recurring')?.checked);
    const rawInstallments = parseInt(document.getElementById('view-extract-installments')?.value || '', 10);
    const fechamento = getClosingDayFromInput();
    const qtdRecorrencia = isRecurring && Number.isFinite(rawInstallments) && rawInstallments >= 2
      ? Math.min(rawInstallments, 120)
      : 0;
    const totalInstallments = !editRowVal && qtdRecorrencia >= 2 ? qtdRecorrencia : 1;

    const extractSubmitBtn = viewExtractForm.querySelector('button[type="submit"]');
    if (extractSubmitBtn) {
      if (extractSubmitBtn.disabled) return;
      extractSubmitBtn.disabled = true;
    }
    viewExtractForm.classList.add('hidden');
    setStatus(totalInstallments > 1 ? `Lançando ${totalInstallments} parcelas...` : 'Salvando item no extrato...');
    try {
      const childList = (tx.uuid && cardItemsByParentUuid[tx.uuid]) || [];
      let nextItems = childList;
      if (editRowVal) {
        const targetItem = childList.find((i) => String(i.rowIndex) === editRowVal);
        if (targetItem) {
          const cleanBaseDesc = String(desc || '').replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();
          const hasInstallmentSuffix = /\(\d+\/\d+\)/.test(desc);
          const purchaseAnoMes = brDateToAnoMes(brDate, tx.anoMes);
          const purchaseDay = parseInt(String(brDate || '').split('/')[0], 10) || 1;
          const shiftedForClosing = signedAmount > 0 && fechamento > 0 && purchaseDay >= fechamento;
          const firstInvoiceAnoMes = shiftedForClosing ? getNextAnoMes(purchaseAnoMes) : purchaseAnoMes;
          const sameIdItems = targetItem.uuid
            ? cardExtractItems.filter((i) => i.uuid === targetItem.uuid)
            : [targetItem];

          if (sameIdItems.length <= 1 && isRecurring && qtdRecorrencia >= 2 && firstInvoiceAnoMes !== tx.anoMes) {
            // A 1ª parcela pertence a outro mês (ex: compra de novembro editada dentro da fatura de dezembro):
            // remove o item da fatura atual e recria a série a partir de firstInvoiceAnoMes
            await deleteCardExtractItemsBatch([targetItem]);
            const remainingInCurrent = childList.filter((i) => i.rowIndex !== targetItem.rowIndex);
            const newCurrentVal = computeParentValOrigFromExtract(tx, childList, remainingInCurrent);
            const newCurrentFinal = computeParentValFinalFromExtract(tx, childList, remainingInCurrent);
            await updateParentValOrig(tx, newCurrentVal, newCurrentFinal);

            // Atualiza em memória para que createInstallmentCardExtractItems calcule o saldo da fatura atual sem o item removido
            if (tx.uuid) {
              cardItemsByParentUuid[tx.uuid] = remainingInCurrent;
            }
            cardExtractItems = cardExtractItems.filter((i) => i.rowIndex !== targetItem.rowIndex);

            await createInstallmentCardExtractItems(tx, {
              brDate,
              desc: cleanBaseDesc,
              amount: signedAmount,
              totalInstallments: qtdRecorrencia,
              fechamento,
              existingUuid: targetItem.uuid || null,
              skipFirst: false,
            });
          } else {
            const preservingLastInstallmentSeries =
              sameIdItems.length > 1 &&
              !isRecurring &&
              !targetItem.recorrente &&
              targetItem.qtdRecorrencia >= 2;
            const dateChanged = brDate !== targetItem.date;

            const batchUpdates = sameIdItems.map((sib) => {
              const sibMatch = String(sib.desc || '').match(/\((\d+)\/(\d+)\)\s*$/);
              const sibNum = sibMatch ? parseInt(sibMatch[1], 10) : null;
              const sibParentTx = transactions.find((t) => t.ativo && t.uuid === sib.parentUuid);
              const sibDate = sib.rowIndex === targetItem.rowIndex
                ? brDate
                : (dateChanged
                  ? shiftBrDateByOneMonth(brDate, brDateToAnoMes(sib.date, sibParentTx?.anoMes || tx.anoMes))
                  : sib.date);

              let sibDesc;
              let sibRecorrente;
              let sibQtd;

              if (preservingLastInstallmentSeries) {
                const effectiveTotal = targetItem.qtdRecorrencia;
                sibDesc = sibMatch ? `${cleanBaseDesc} (${sibMatch[1]}/${effectiveTotal})` : cleanBaseDesc;
                sibRecorrente = sib.recorrente;
                sibQtd = sib.qtdRecorrencia;
              } else if (isRecurring && qtdRecorrencia >= 2) {
                if (sibMatch) {
                  sibDesc = `${cleanBaseDesc} (${sibMatch[1]}/${qtdRecorrencia})`;
                  sibRecorrente = sibNum < qtdRecorrencia;
                } else if (sib.rowIndex === targetItem.rowIndex && !hasInstallmentSuffix) {
                  sibDesc = `${cleanBaseDesc} (1/${qtdRecorrencia})`;
                  sibRecorrente = true;
                } else {
                  sibDesc = desc;
                  sibRecorrente = true;
                }
                sibQtd = qtdRecorrencia;
              } else if (isRecurring && qtdRecorrencia === 0) {
                sibDesc = cleanBaseDesc || desc;
                sibRecorrente = true;
                sibQtd = 0;
              } else {
                sibDesc = sibMatch ? `${cleanBaseDesc} (${sibMatch[1]}/${sibMatch[2]})` : desc;
                sibRecorrente = false;
                sibQtd = 0;
              }

              return {
                item: sib,
                date: sibDate,
                desc: sibDesc,
                amount: signedAmount,
                recorrente: sibRecorrente,
                qtdRecorrencia: sibQtd,
                fechamento,
              };
            });

            await updateCardExtractItemsBatch(batchUpdates);

            const updatedByRow = new Map(batchUpdates.map((u) => [u.item.rowIndex, u]));
            cardExtractItems = cardExtractItems.map((i) => {
              const u = updatedByRow.get(i.rowIndex);
              return u
                ? { ...i, date: u.date, desc: u.desc, amount: u.amount, recorrente: u.recorrente, qtdRecorrencia: u.qtdRecorrencia, fechamento: u.fechamento }
                : i;
            });

            const affectedParentUuids = new Set(sameIdItems.map((i) => i.parentUuid).filter(Boolean));
            if (tx.uuid) affectedParentUuids.add(tx.uuid);

            for (const pUuid of affectedParentUuids) {
              const parentTx = transactions.find((t) => t.ativo && t.uuid === pUuid);
              if (!parentTx) continue;
              const prevParentItems = cardItemsByParentUuid[pUuid] || [];
              const nextParentItems = prevParentItems.map((i) => {
                const u = updatedByRow.get(i.rowIndex);
                return u
                  ? { ...i, date: u.date, desc: u.desc, amount: u.amount, recorrente: u.recorrente, qtdRecorrencia: u.qtdRecorrencia, fechamento: u.fechamento }
                  : i;
              });
              cardItemsByParentUuid[pUuid] = nextParentItems;
              const newValOrig = computeParentValOrigFromExtract(parentTx, prevParentItems, nextParentItems);
              const newValFinal = computeParentValFinalFromExtract(parentTx, prevParentItems, nextParentItems);
              await updateParentValOrig(parentTx, newValOrig, newValFinal);
            }

            if (sameIdItems.length <= 1 && isRecurring && qtdRecorrencia >= 2) {
              await createInstallmentCardExtractItems(tx, {
                brDate,
                desc: cleanBaseDesc,
                amount: signedAmount,
                totalInstallments: qtdRecorrencia,
                fechamento,
                existingUuid: targetItem.uuid || null,
                skipFirst: true,
              });
            } else if (isRecurring && qtdRecorrencia === 0) {
              await propagateContinuousRecurringToExistingInvoices(tx, {
                uuid: targetItem.uuid || null,
                brDate,
                desc: cleanBaseDesc || desc,
                amount: signedAmount,
                fechamento,
              });
            }
          }
        } else {
          const newValOrig = computeParentValOrigFromExtract(tx, childList, nextItems);
          const newValFinal = computeParentValFinalFromExtract(tx, childList, nextItems);
          await updateParentValOrig(tx, newValOrig, newValFinal);
        }
      } else if (totalInstallments > 1) {
        await ensureTransactionUuid(tx);
        await createInstallmentCardExtractItems(tx, {
          brDate,
          desc,
          amount: signedAmount,
          totalInstallments,
          fechamento,
        });
      } else {
        const targetInvoice = tx;
        await ensureTransactionUuid(targetInvoice);

        const prevTargetItems = (targetInvoice.uuid && cardItemsByParentUuid[targetInvoice.uuid]) || [];
        const seriesUuid = isRecurring && crypto.randomUUID
          ? crypto.randomUUID()
          : undefined;
        await addCardExtractItem({
          uuid: seriesUuid,
          parentUuid: targetInvoice.uuid,
          date: brDate,
          desc,
          amount: signedAmount,
          recorrente: isRecurring,
          qtdRecorrencia: isRecurring ? 0 : '',
          fechamento,
        });
        const nextTargetItems = [...prevTargetItems, { uuid: seriesUuid, date: brDate, desc, amount: signedAmount, recorrente: isRecurring, qtdRecorrencia: 0, fechamento }];
        const newValOrig = computeParentValOrigFromExtract(targetInvoice, prevTargetItems, nextTargetItems);
        const newValFinal = computeParentValFinalFromExtract(targetInvoice, prevTargetItems, nextTargetItems);
        await updateParentValOrig(targetInvoice, newValOrig, newValFinal);

        if (isRecurring) {
          await propagateContinuousRecurringToExistingInvoices(targetInvoice, {
            uuid: seriesUuid || null,
            brDate,
            desc,
            amount: signedAmount,
            fechamento,
          });
        }
      }
      await loadTransactions(true);
      const updatedTx = findUpdatedTransaction(tx);
      if (updatedTx) viewTransaction(updatedTx);
      setStatus('');
    } catch (err) {
      setStatus(`Erro ao salvar item: ${err.message}`);
    } finally {
      if (extractSubmitBtn) extractSubmitBtn.disabled = false;
    }
  });
}

function askDeleteConfirmation() {
  const modal = document.getElementById('delete-modal');
  const cancelBtn = document.getElementById('delete-cancel-btn');
  const confirmBtn = document.getElementById('delete-confirm-btn');
  if (!modal || !cancelBtn || !confirmBtn) return Promise.resolve(false);

  return new Promise((resolve) => {
    const cleanup = (result) => {
      modal.classList.add('hidden');
      cancelBtn.removeEventListener('click', onCancel);
      confirmBtn.removeEventListener('click', onConfirm);
      resolve(result);
    };
    const onCancel = () => cleanup(false);
    const onConfirm = () => cleanup(true);

    cancelBtn.addEventListener('click', onCancel);
    confirmBtn.addEventListener('click', onConfirm);
    modal.classList.remove('hidden');
  });
}

async function deleteTransaction(rowIndex) {
  const confirmed = await askDeleteConfirmation();
  if (!confirmed) return;
  setStatus('Excluindo...');
  try {
    const ativoRange = encodeURIComponent(`${SHEET_NAME}!P${rowIndex}`);
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${ativoRange}?valueInputOption=USER_ENTERED`,
      { method: 'PUT', body: JSON.stringify({ values: [['FALSE']] }) }
    );

    const updatedRange = encodeURIComponent(`${SHEET_NAME}!R${rowIndex}`);
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${updatedRange}?valueInputOption=USER_ENTERED`,
      { method: 'PUT', body: JSON.stringify({ values: [[formatNowBr()]] }) }
    );

    await loadTransactions();
  } catch (err) {
    setStatus(`Erro ao excluir: ${err.message}`);
  }
}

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
btnCancelEdit.addEventListener('click', () => {
  resetForm();
  switchTab('transactions');
});
document.querySelectorAll('.type-seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    txType.value = btn.dataset.txType;
    txType.dispatchEvent(new Event('change'));
  });
});
txType.addEventListener('change', () => {
  toggleFixedVisibility();
  updateCreditCardFormState();
});
txCategory.addEventListener('change', () => {
  const isNew = txCategory.value === '__new__';
  txCategoryNew.classList.toggle('hidden', !isNew);
  txCategoryNew.required = isNew;
  if (isNew) txCategoryNew.focus();
});
txForm.addEventListener('submit', saveTransaction);
if (txInstallment) {
  txInstallment.addEventListener('change', () => {
    if (txInstallment.checked && txRecurring) {
      txRecurring.checked = false;
    }
    updateCreditCardFormState();
    if (txInstallment.checked && txInstallmentCount) {
      txInstallmentCount.focus();
    }
  });
}
if (txRecurring) {
  txRecurring.addEventListener('change', () => {
    if (txRecurring.checked && txInstallment?.checked) {
      txInstallment.checked = false;
      updateCreditCardFormState();
    } else {
      toggleFixedVisibility();
    }
  });
}
if (txObsClearBtn) {
  txObsClearBtn.addEventListener('click', () => {
    txObs.value = '';
    txObs.dataset.clearObs = 'true';
    txObs.placeholder = 'Observações serão limpas ao salvar';
    txObsClearBtn.classList.add('hidden');
    txObs.focus();
  });
}
filterType.addEventListener('change', renderList);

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

function getNextAnoMes(anoMes) {
  const [yStr, mStr] = String(anoMes || '').split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (!y || !m) {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
  }
  const nextMonth = m === 12 ? 1 : m + 1;
  const nextYear = m === 12 ? y + 1 : y;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

function shiftBrDateByOneMonth(brDate, targetAnoMes) {
  const [tYearStr, tMonthStr] = targetAnoMes.split('-');
  const tYear = parseInt(tYearStr, 10);
  const tMonth = parseInt(tMonthStr, 10);
  const maxDay = new Date(tYear, tMonth, 0).getDate();
  const origDay = parseInt(String(brDate || '').split('/')[0], 10) || 1;
  const day = Math.min(Math.max(origDay, 1), maxDay);
  return `${String(day).padStart(2, '0')}/${String(tMonth).padStart(2, '0')}/${tYear}`;
}

function parseInstallmentInfo(desc) {
  const text = String(desc || '');
  const match = text.match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
  if (!match) return null;
  const current = parseInt(match[1], 10);
  const total = parseInt(match[2], 10);
  if (!total || current <= 0 || total < 2 || current > total) return null;
  if (current === total) {
    return { isInstallment: true, isLast: true, nextDesc: text };
  }
  const nextNum = String(current + 1).padStart(match[1].length, '0');
  const nextDesc = text.replace(match[0], `${nextNum}/${match[2]}`);
  return { isInstallment: true, isLast: false, nextDesc };
}

async function createNextCardInvoice(sourceTx, targetAnoMes) {
  const brDate = advanceBrDateWithPeriodOffset(sourceTx.date, sourceTx.anoMes, targetAnoMes);
  const mesReferencia = getMesReferenciaFromAnoMes(targetAnoMes);
  const anoRef = getAnoFromAnoMes(targetAnoMes);
  const uuid = crypto.randomUUID ? crypto.randomUUID() : `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowBr = formatNowBr();
  const loggedEmail = localStorage.getItem(STORAGE_EMAIL_KEY) || '';
  const createdBy = loggedEmail && loggedEmail !== 'Conectado' ? loggedEmail : '';
  const tipoPlanilha = sourceTx.type === 'Receita' ? 'Entrada' : 'Saída';

  const lastRow = transactions.length
    ? Math.max(...transactions.map((t) => t.rowIndex))
    : 2;
  const targetSheetGid = await ensureBaseSheetGid();

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            insertDimension: {
              range: {
                sheetId: targetSheetGid,
                dimension: 'ROWS',
                startIndex: lastRow - 1,
                endIndex: lastRow,
              },
              inheritFromBefore: true,
            },
          },
        ],
      }),
    }
  );

  // Ajusta o rowIndex em memória das linhas que foram empurradas para baixo pelo insertDimension
  for (const t of transactions) {
    if (t.rowIndex >= lastRow) {
      t.rowIndex += 1;
    }
  }

  const values = [[
    uuid,
    mesReferencia,
    anoRef,
    brDate,
    tipoPlanilha,
    sourceTx.category,
    sourceTx.desc,
    0,
    '',
    0,
    'Pendente',
    '',
    'FALSE',
    '',
    sourceTx.recorrencia ? 'TRUE' : 'FALSE',
    'TRUE',
    nowBr,
    nowBr,
    createdBy,
  ]];

  const range = encodeURIComponent(`${SHEET_NAME}!A${lastRow}:S${lastRow}`);
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
    { method: 'PUT', body: JSON.stringify({ values }) }
  );

  return {
    rowIndex: lastRow,
    uuid,
    anoMes: targetAnoMes,
    mesReferencia,
    ano: anoRef,
    date: brDate,
    type: sourceTx.type,
    category: sourceTx.category,
    desc: sourceTx.desc,
    valOrig: 0,
    valFinal: 0,
    status: 'Pendente',
  };
}

function findCardInvoiceForMonth(allTransactions, sourceTx, targetAnoMes) {
  const targetCat = normalizeExtractDesc(sourceTx.category);
  const targetDesc = normalizeExtractDesc(sourceTx.desc);
  return (
    allTransactions.find(
      (t) =>
        t.ativo &&
        t.anoMes === targetAnoMes &&
        normalizeExtractDesc(t.category) === targetCat &&
        normalizeExtractDesc(t.desc) === targetDesc
    ) || null
  );
}

function normalizeExtractDesc(desc) {
  return String(desc || '').trim().toLowerCase();
}

function hasExtractItemInInvoice(invoiceTx, desc) {
  if (!invoiceTx || !invoiceTx.uuid) return false;
  const targetDesc = normalizeExtractDesc(desc);
  const items = cardItemsByParentUuid[invoiceTx.uuid] || [];
  return items.some((it) => normalizeExtractDesc(it.desc) === targetDesc);
}

function incrementInstallmentDesc(desc) {
  const text = String(desc || '');
  const match = text.match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
  if (!match) return text;
  const current = parseInt(match[1], 10);
  const total = parseInt(match[2], 10);
  if (!total || current <= 0 || current >= total) return text;
  const nextNum = String(current + 1).padStart(match[1].length, '0');
  return text.replace(match[0], `${nextNum}/${match[2]}`);
}

function brDateToAnoMes(brDate, fallbackAnoMes) {
  const parts = String(brDate || '').split('/');
  if (parts.length === 3) {
    const m = parseInt(parts[1], 10);
    const y = parseInt(parts[2], 10);
    if (y > 0 && m >= 1 && m <= 12) {
      return `${y}-${String(m).padStart(2, '0')}`;
    }
  }
  return fallbackAnoMes;
}

async function propagateContinuousRecurringToExistingInvoices(sourceInvoice, { uuid, brDate, desc, amount, fechamento = 0 }) {
  const targetCat = normalizeExtractDesc(sourceInvoice.category);
  const targetDesc = normalizeExtractDesc(sourceInvoice.desc);
  const futureInvoices = transactions
    .filter(
      (t) =>
        t.ativo &&
        t.anoMes > sourceInvoice.anoMes &&
        normalizeExtractDesc(t.category) === targetCat &&
        normalizeExtractDesc(t.desc) === targetDesc &&
        t.uuid
    )
    .sort((a, b) => a.anoMes.localeCompare(b.anoMes));

  if (futureInvoices.length === 0) return;

  const itemsToInsert = [];
  const affectedInvoices = [];

  for (const futureTx of futureInvoices) {
    if (hasExtractItemInInvoice(futureTx, desc)) continue;
    const nextDate = shiftBrDateByOneMonth(brDate, futureTx.anoMes);
    const newItem = {
      uuid: uuid || undefined,
      parentUuid: futureTx.uuid,
      date: nextDate,
      desc,
      amount,
      recorrente: true,
      qtdRecorrencia: 0,
      fechamento,
    };
    itemsToInsert.push(newItem);
    affectedInvoices.push({ invoice: futureTx, addedItem: newItem });
  }

  if (itemsToInsert.length === 0) return;

  await addCardExtractItemsBatch(itemsToInsert);
  for (const { invoice, addedItem } of affectedInvoices) {
    const prevList = (invoice.uuid && cardItemsByParentUuid[invoice.uuid]) || [];
    const nextList = [...prevList, addedItem];
    const newValOrig = computeParentValOrigFromExtract(invoice, prevList, nextList);
    const newValFinal = computeParentValFinalFromExtract(invoice, prevList, nextList);
    await updateParentValOrig(invoice, newValOrig, newValFinal);
  }
}

async function createInstallmentCardExtractItems(sourceTx, { brDate, desc, amount, totalInstallments, fechamento = 0, existingUuid = null, skipFirst = false }) {
  const cleanBaseDesc = String(desc || '').replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();
  const seriesUuid = existingUuid || (crypto.randomUUID
    ? crypto.randomUUID()
    : `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const purchaseAnoMes = brDateToAnoMes(brDate, sourceTx.anoMes);
  const purchaseDay = parseInt(String(brDate || '').split('/')[0], 10) || 1;
  const shiftedForClosing = amount > 0 && fechamento > 0 && purchaseDay >= fechamento;
  let invoiceAnoMes = skipFirst
    ? getNextAnoMes(sourceTx.anoMes)
    : (shiftedForClosing ? getNextAnoMes(purchaseAnoMes) : purchaseAnoMes);
  let displayAnoMes = skipFirst ? getNextAnoMes(purchaseAnoMes) : purchaseAnoMes;
  const itemsToInsert = [];
  const affectedInvoices = new Map();

  for (let i = 1; i <= totalInstallments; i++) {
    if (skipFirst && i === 1) {
      continue;
    }
    const isLastInstallment = i === totalInstallments;
    const installmentDesc = `${cleanBaseDesc} (${i}/${totalInstallments})`;
    const itemDate = i === 1 ? brDate : shiftBrDateByOneMonth(brDate, displayAnoMes);

    let targetInvoice = invoiceAnoMes === sourceTx.anoMes
      ? sourceTx
      : findCardInvoiceForMonth(transactions, sourceTx, invoiceAnoMes);

    if (!targetInvoice) {
      targetInvoice = await createNextCardInvoice(sourceTx, invoiceAnoMes);
      transactions.push(targetInvoice);
    }

    if (!hasExtractItemInInvoice(targetInvoice, installmentDesc)) {
      itemsToInsert.push({
        uuid: seriesUuid,
        parentUuid: targetInvoice.uuid,
        date: itemDate,
        desc: installmentDesc,
        amount,
        recorrente: !isLastInstallment,
        qtdRecorrencia: totalInstallments,
        fechamento,
      });

      const prevList = affectedInvoices.get(targetInvoice.uuid)?.prevList || (cardItemsByParentUuid[targetInvoice.uuid] || []);
      const entry = affectedInvoices.get(targetInvoice.uuid) || { invoice: targetInvoice, prevList, added: [] };
      entry.added.push({ date: itemDate, desc: installmentDesc, amount });
      affectedInvoices.set(targetInvoice.uuid, entry);
    }

    invoiceAnoMes = getNextAnoMes(invoiceAnoMes);
    displayAnoMes = getNextAnoMes(displayAnoMes);
  }

  if (itemsToInsert.length > 0) {
    await addCardExtractItemsBatch(itemsToInsert);
    for (const { invoice, prevList, added } of affectedInvoices.values()) {
      const nextList = [...prevList, ...added];
      const newValOrig = computeParentValOrigFromExtract(invoice, prevList, nextList);
      const newValFinal = computeParentValFinalFromExtract(invoice, prevList, nextList);
      await updateParentValOrig(invoice, newValOrig, newValFinal);
    }
  }
}

async function replicateCardExtractRecurring(allTransactions) {
  const now = new Date();
  const targetAnoMes = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const txByUuid = new Map();
  for (const tx of allTransactions) {
    if (tx.ativo && tx.uuid) txByUuid.set(tx.uuid, tx);
  }

  // Conta quantos itens ativos existem por UUID para controlar limite de Qtd_Recorrencia
  const countByItemUuid = new Map();
  for (const item of cardExtractItems) {
    if (!item.uuid) continue;
    countByItemUuid.set(item.uuid, (countByItemUuid.get(item.uuid) || 0) + 1);
  }

  // Agrupa itens recorrentes por (categoria da fatura + UUID ou descrição) pegando o mais recente anterior ao mês atual
  const recurringByKey = new Map();
  for (const item of cardExtractItems) {
    if (!item.recorrente) continue;
    const parentTx = txByUuid.get(item.parentUuid);
    if (!parentTx || parentTx.anoMes >= targetAnoMes) continue;

    if (item.qtdRecorrencia > 0 && item.uuid) {
      const currentCount = countByItemUuid.get(item.uuid) || 1;
      if (currentCount >= item.qtdRecorrencia) continue;
    }

    const cardKey = `${normalizeExtractDesc(parentTx.category)}|${normalizeExtractDesc(parentTx.desc)}`;
    const key = item.uuid
      ? `${cardKey}|uuid:${item.uuid}`
      : `${cardKey}|desc:${normalizeExtractDesc(item.desc)}`;
    const existing = recurringByKey.get(key);
    if (!existing || parentTx.anoMes >= existing.parentTx.anoMes) {
      recurringByKey.set(key, { item, parentTx });
    }
  }

  if (recurringByKey.size === 0) return false;

  const itemsToInsert = [];
  const affectedInvoices = new Map();

  for (const { item, parentTx } of recurringByKey.values()) {
    const nextDesc = item.qtdRecorrencia > 0 ? incrementInstallmentDesc(item.desc) : item.desc;
    let targetInvoice = findCardInvoiceForMonth(allTransactions, parentTx, targetAnoMes);

    // Verifica se já existe item com mesma descrição na fatura do mês atual (pesquisa por descrição + categoria)
    if (targetInvoice && (hasExtractItemInInvoice(targetInvoice, nextDesc) || hasExtractItemInInvoice(targetInvoice, item.desc))) {
      continue;
    }

    if (!targetInvoice) {
      targetInvoice = await createNextCardInvoice(parentTx, targetAnoMes);
      allTransactions.push(targetInvoice);
      if (targetInvoice.uuid) txByUuid.set(targetInvoice.uuid, targetInvoice);
    }

    const nextDate = shiftBrDateByOneMonth(item.date, targetAnoMes);
    const currentCount = item.uuid ? (countByItemUuid.get(item.uuid) || 1) : 1;
    const isLastAfterInsert = item.qtdRecorrencia > 0 && (currentCount + 1 >= item.qtdRecorrencia);
    itemsToInsert.push({
      uuid: item.uuid || undefined,
      parentUuid: targetInvoice.uuid,
      date: nextDate,
      desc: nextDesc,
      amount: item.amount,
      recorrente: !isLastAfterInsert,
      qtdRecorrencia: item.qtdRecorrencia,
      fechamento: item.fechamento || 0,
    });

    const prevList = affectedInvoices.get(targetInvoice.uuid)?.prevList || (cardItemsByParentUuid[targetInvoice.uuid] || []);
    const entry = affectedInvoices.get(targetInvoice.uuid) || { invoice: targetInvoice, prevList, added: [] };
    entry.added.push({ date: nextDate, desc: nextDesc, amount: item.amount });
    affectedInvoices.set(targetInvoice.uuid, entry);
  }

  if (itemsToInsert.length === 0) return false;

  setStatus(`Replicando ${itemsToInsert.length} item(ns) recorrente(s) do cartão...`);
  await addCardExtractItemsBatch(itemsToInsert);
  for (const { invoice, prevList, added } of affectedInvoices.values()) {
    const nextList = [...prevList, ...added];
    const newValOrig = computeParentValOrigFromExtract(invoice, prevList, nextList);
    const newValFinal = computeParentValFinalFromExtract(invoice, prevList, nextList);
    await updateParentValOrig(invoice, newValOrig, newValFinal);
  }
  return true;
}
