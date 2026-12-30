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
let accessTokenExpiresAt = 0;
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


const loginScreen = document.getElementById('login-screen');
const appScreen = document.getElementById('app-screen');
const btnGoogleLogin = document.getElementById('btn-google-login');
const btnLogout = document.getElementById('btn-logout');
const btnThemeToggle = document.getElementById('btn-theme-toggle');
const btnToggleEye = document.getElementById('btn-toggle-eye');
const btnToggleEyeTx = document.getElementById('btn-toggle-eye-tx');
const btnToggleEyeTopbar = document.getElementById('btn-toggle-eye-topbar');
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
const txDescLabelText = document.getElementById('tx-desc-label-text');
const txCategory = document.getElementById('tx-category');
const txCategoryNew = document.getElementById('tx-category-new');
const txCardItemRow = document.getElementById('tx-card-item-row');
const txCardItemDesc = document.getElementById('tx-card-item-desc');
const txAmount = document.getElementById('tx-amount');
const txAmountLabelText = document.getElementById('tx-amount-label-text');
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

