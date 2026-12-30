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

