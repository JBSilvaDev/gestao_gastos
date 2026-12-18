const GOOGLE_CLIENT_ID = '624418514831-6qnj6tr42vb7dvom3ik7n0kc87gua220.apps.googleusercontent.com';
const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email';
const SPREADSHEET_ID = '15W20bARXrzi-pmdkGk5TTFyZbceGfHdBZibFfptjh8w';
const SHEET_NAME = 'Base_Dados';
const SHEET_GID = 2025863322;

const STORAGE_TOKEN_KEY = 'gg_access_token';
const STORAGE_EXPIRES_KEY = 'gg_token_expires_at';
const STORAGE_EMAIL_KEY = 'gg_user_email';

let tokenClient = null;
let accessToken = null;
let transactions = [];

const loginScreen = document.getElementById('login-screen');
const appScreen = document.getElementById('app-screen');
const btnGoogleLogin = document.getElementById('btn-google-login');
const btnLogout = document.getElementById('btn-logout');
const btnRefresh = document.getElementById('btn-refresh');
const loginError = document.getElementById('login-error');
const userEmailEl = document.getElementById('user-email');

const totalIncomeEl = document.getElementById('total-income');
const totalExpenseEl = document.getElementById('total-expense');
const totalBalanceEl = document.getElementById('total-balance');

const txForm = document.getElementById('transaction-form');
const formTitle = document.getElementById('form-title');
const txRowIndex = document.getElementById('tx-row-index');
const txDate = document.getElementById('tx-date');
const txType = document.getElementById('tx-type');
const txDesc = document.getElementById('tx-desc');
const txCategory = document.getElementById('tx-category');
const txAmount = document.getElementById('tx-amount');
const btnCancelEdit = document.getElementById('btn-cancel-edit');

const filterType = document.getElementById('filter-type');
const txStatus = document.getElementById('tx-status');
const txList = document.getElementById('tx-list');

function formatBRL(value) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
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

async function sheetsFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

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
  return data.email || '';
}

function parseBRL(raw) {
  if (!raw) return 0;
  const cleaned = String(raw)
    .replace(/R\$/g, '')
    .replace(/\s+/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isNaN(num) ? 0 : num;
}

async function loadTransactions() {
  setStatus('Carregando lançamentos...');
  try {
    const range = encodeURIComponent(`${SHEET_NAME}!A1:I`);
    const data = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}`
    );

    const rows = data.values || [];
    const parsed = [];
    let currentPeriod = '';

    rows.forEach((row, idx) => {
      const colA = (row[0] || '').trim();
      const colB = (row[1] || '').trim();
      const colC = (row[2] || '').trim();
      const colD = (row[3] || '').trim();
      const colE = (row[4] || '').trim();
      const colF = (row[5] || '').trim();
      const colI = (row[8] || '').trim();

      if (colA && !colA.toLowerCase().startsWith('debitos') && !colA.toLowerCase().startsWith('adiantamento')) {
        currentPeriod = colA;
      }

      // Ignora linhas de cabeçalho
      if (colB === 'Entradas' || colD === 'Saidas') return;

      // Entrada (Colunas B e C)
      if (colB && colB !== 'Entradas') {
        const val = parseBRL(colC);
        if (val > 0 || colC) {
          parsed.push({
            rowIndex: idx + 1,
            date: currentPeriod,
            type: 'Receita',
            desc: colB,
            category: colI || 'Entrada',
            amount: val,
          });
        }
      }

      // Saída (Colunas D, E e F)
      if (colD && colD !== 'Saidas') {
        const valFinal = parseBRL(colF);
        const valOrig = parseBRL(colE);
        const val = valFinal > 0 ? valFinal : valOrig;
        if (val > 0 || colE || colF) {
          parsed.push({
            rowIndex: idx + 1,
            date: currentPeriod,
            type: 'Despesa',
            desc: colD,
            category: colI || 'Saída',
            amount: val,
          });
        }
      }
    });

    transactions = parsed;
    renderSummary();
    renderList();
    setStatus(transactions.length ? '' : 'Nenhum lançamento encontrado.');
  } catch (err) {
    setStatus(`Erro ao carregar: ${err.message}`);
  }
}

function renderSummary() {
  const income = transactions
    .filter((t) => t.type === 'Receita')
    .reduce((sum, t) => sum + t.amount, 0);
  const expense = transactions
    .filter((t) => t.type === 'Despesa')
    .reduce((sum, t) => sum + t.amount, 0);

  totalIncomeEl.textContent = formatBRL(income);
  totalExpenseEl.textContent = formatBRL(expense);
  totalBalanceEl.textContent = formatBRL(income - expense);
}

function renderList() {
  const filter = filterType.value;
  const filtered =
    filter === 'Todos' ? transactions : transactions.filter((t) => t.type === filter);

  txList.innerHTML = '';
  filtered.forEach((tx) => {
    const li = document.createElement('li');
    li.className = 'tx-item';
    li.innerHTML = `
      <div class="tx-info">
        <strong>${tx.desc}</strong>
        <small>${tx.date} • ${tx.category} • ${tx.type}</small>
      </div>
      <div class="tx-right">
        <span class="tx-amount ${tx.type === 'Receita' ? 'income' : 'expense'}">
          ${tx.type === 'Receita' ? '+' : '-'} ${formatBRL(tx.amount)}
        </span>
        <div class="tx-actions">
          <button type="button" class="btn-ghost btn-sm" data-action="edit">Editar</button>
          <button type="button" class="btn-ghost btn-sm" data-action="delete">Excluir</button>
        </div>
      </div>
    `;

    li.querySelector('[data-action="edit"]').addEventListener('click', () => startEdit(tx));
    li.querySelector('[data-action="delete"]').addEventListener('click', () => deleteTransaction(tx.rowIndex));
    txList.appendChild(li);
  });
}

function startEdit(tx) {
  txRowIndex.value = tx.rowIndex;
  txDate.value = tx.date;
  txType.value = tx.type;
  txDesc.value = tx.desc;
  txCategory.value = tx.category;
  txAmount.value = tx.amount;
  formTitle.textContent = 'Editar Lançamento';
  btnCancelEdit.classList.remove('hidden');
}

function resetForm() {
  txForm.reset();
  txRowIndex.value = '';
  formTitle.textContent = 'Novo Lançamento';
  btnCancelEdit.classList.add('hidden');
}

async function saveTransaction(e) {
  e.preventDefault();
  const values = [[
    txDate.value,
    txType.value,
    txDesc.value.trim(),
    txCategory.value.trim(),
    parseFloat(txAmount.value),
  ]];

  setStatus('Salvando...');
  try {
    const row = txRowIndex.value;
    if (row) {
      const range = encodeURIComponent(`${SHEET_NAME}!A${row}:E${row}`);
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
        { method: 'PUT', body: JSON.stringify({ values }) }
      );
    } else {
      const range = encodeURIComponent(`${SHEET_NAME}!A:E`);
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}:append?valueInputOption=USER_ENTERED`,
        { method: 'POST', body: JSON.stringify({ values }) }
      );
    }
    resetForm();
    await loadTransactions();
  } catch (err) {
    setStatus(`Erro ao salvar: ${err.message}`);
  }
}

async function deleteTransaction(rowIndex) {
  if (!confirm('Deseja excluir este lançamento?')) return;
  setStatus('Excluindo...');
  try {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              deleteDimension: {
                range: {
                  sheetId: SHEET_GID,
                  dimension: 'ROWS',
                  startIndex: rowIndex - 1,
                  endIndex: rowIndex,
                },
              },
            },
          ],
        }),
      }
    );
    await loadTransactions();
  } catch (err) {
    setStatus(`Erro ao excluir: ${err.message}`);
  }
}

function initGoogleAuth() {
  if (!window.google?.accounts?.oauth2) {
    showLoginError('Biblioteca do Google não carregou. Verifique sua conexão.');
    return;
  }

  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: GOOGLE_SCOPES,
    callback: async (tokenResponse) => {
      if (tokenResponse.error) {
        showLoginError(`Erro na autenticação: ${tokenResponse.error}`);
        return;
      }

      accessToken = tokenResponse.access_token;
      const expiresAt = Date.now() + ((tokenResponse.expires_in || 3600) - 60) * 1000;
      clearLoginError();

      const email = await fetchUserEmail(accessToken);
      localStorage.setItem(STORAGE_TOKEN_KEY, accessToken);
      localStorage.setItem(STORAGE_EXPIRES_KEY, String(expiresAt));
      localStorage.setItem(STORAGE_EMAIL_KEY, email || 'Conectado');

      userEmailEl.textContent = email || 'Conectado';

      loginScreen.classList.add('hidden');
      appScreen.classList.remove('hidden');
      await loadTransactions();
    },
  });
}

btnGoogleLogin.addEventListener('click', () => {
  clearLoginError();
  if (!tokenClient) initGoogleAuth();
  if (tokenClient) tokenClient.requestAccessToken({ prompt: 'consent' });
});

btnLogout.addEventListener('click', () => {
  if (accessToken && window.google?.accounts?.oauth2) {
    google.accounts.oauth2.revoke(accessToken);
  }
  accessToken = null;
  transactions = [];
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_EXPIRES_KEY);
  localStorage.removeItem(STORAGE_EMAIL_KEY);
  userEmailEl.textContent = '';
  appScreen.classList.add('hidden');
  loginScreen.classList.remove('hidden');
});

btnRefresh.addEventListener('click', loadTransactions);
btnCancelEdit.addEventListener('click', resetForm);
txForm.addEventListener('submit', saveTransaction);
filterType.addEventListener('change', renderList);

window.addEventListener('load', async () => {
  if (window.google?.accounts?.oauth2) {
    initGoogleAuth();
  }

  const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY);
  const expiresAt = Number(localStorage.getItem(STORAGE_EXPIRES_KEY) || 0);
  if (savedToken && Date.now() < expiresAt) {
    accessToken = savedToken;
    userEmailEl.textContent = localStorage.getItem(STORAGE_EMAIL_KEY) || 'Conectado';
    loginScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');
    await loadTransactions();
  }
});
