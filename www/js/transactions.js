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
  const selectedCategory =
    txCategory.value === '__new__' ? txCategoryNew.value.trim() : txCategory.value.trim();
  const isNewCardMode = !isEditing && isExpense && isCreditCardCategory(selectedCategory);

  if (txDescCatRow) {
    txDescCatRow.classList.remove('hidden');
  }
  if (txAmountLabelText) {
    txAmountLabelText.textContent = isNewCardMode ? 'Valor do Lançamento' : 'Valor';
  }
  if (txDescLabelText) {
    txDescLabelText.textContent = isNewCardMode ? 'Nome do Cartão' : 'Descrição';
  }
  txDesc.placeholder = isNewCardMode
    ? 'Ex: Nubank, Inter, Itaú...'
    : 'Ex: Mercado, Salário...';
  if (txCardItemRow) {
    txCardItemRow.classList.toggle('hidden', !isNewCardMode);
  }
  if (!isNewCardMode && txCardItemDesc) {
    txCardItemDesc.value = '';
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

  const categoryValue =
    txCategory.value === '__new__' ? txCategoryNew.value.trim() : txCategory.value.trim();

  const iso = txDate.value;
  const brDate = toBrDate(iso);
  const rowIdx = Number(txRowIndex.value);
  const existingTx = rowIdx ? transactions.find((t) => t.rowIndex === rowIdx) : null;
  const isCardMode = !existingTx && txType.value === 'Despesa' && isCreditCardCategory(categoryValue);
  const cardItemDesc = (txCardItemDesc?.value || '').trim();

  if (isCardMode && amountVal > 0 && !cardItemDesc) {
    setStatus('Informe a descrição do lançamento no cartão (ex: Água).');
    txCardItemDesc?.focus();
    return;
  }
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
  const recorrencia = !isCardMode && txRecurring.checked ? 'TRUE' : 'FALSE';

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
  } else if (!existingTx && isInstallmentMode && !isCardMode) {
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
    const initialValOrig = isCardMode && isInstallmentMode ? 0 : valOrig;
    const initialDif = isCardMode && isInstallmentMode ? 0 : computeDiferenca(valOrig, valFinal);
    rowsToInsert = [[
      uuid,
      mesReferencia,
      anoRef,
      brDate,
      tipoPlanilha,
      categoryValue,
      txDesc.value.trim(),
      initialValOrig,
      valFinal,
      initialDif,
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

      if (isCardMode && (cardItemDesc || amountVal > 0)) {
        const itemLabel = cardItemDesc || txDesc.value.trim();
        if (isInstallmentMode) {
          const createdParentTx = {
            rowIndex: lastRow,
            uuid,
            anoMes,
            mesReferencia,
            ano: anoRef,
            date: brDate,
            type: 'Despesa',
            category: categoryValue,
            desc: txDesc.value.trim(),
            valOrig: 0,
            valFinal: 0,
            diferenca: 0,
            status: 'Pendente',
            obs: '',
            gastoFixo: txFixed.checked,
            dataPagamento: '',
            recorrente: false,
            ativo: true,
          };
          transactions.push(createdParentTx);
          await createInstallmentCardExtractItems(createdParentTx, {
            brDate,
            desc: itemLabel,
            amount: amountVal,
            totalInstallments,
            fechamento: 0,
          });
        } else {
          await addCardExtractItem({
            parentUuid: uuid,
            date: brDate,
            desc: itemLabel,
            amount: amountVal,
            recorrente: Boolean(txRecurring?.checked),
            qtdRecorrencia: 0,
          });
        }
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
        const parentAnoMesByUuid = new Map();
        for (const t of transactions) {
          if (t.ativo && t.uuid) parentAnoMesByUuid.set(t.uuid, t.anoMes || '');
        }
        const currentAnoMes = tx.anoMes || parentAnoMesByUuid.get(item.parentUuid) || '';
        const itemsToDelete = isSeriesItem
          ? cardExtractItems.filter((i) => {
              if (i.rowIndex === item.rowIndex) return true;
              if (i.uuid !== item.uuid) return false;
              if (!currentAnoMes) return true;
              const pAnoMes = parentAnoMesByUuid.get(i.parentUuid) || '';
              return !pAnoMes || pAnoMes >= currentAnoMes;
            })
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
  const tx = transactions.find((t) => t.rowIndex === rowIndex) || null;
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

    if (tx && isCreditCardCategory(tx.category) && tx.uuid) {
      const directChildren = cardExtractItems.filter((i) => i.parentUuid === tx.uuid);
      if (directChildren.length > 0) {
        const parentAnoMesByUuid = new Map();
        for (const t of transactions) {
          if (t.ativo && t.uuid) parentAnoMesByUuid.set(t.uuid, t.anoMes || '');
        }
        const txAnoMes = tx.anoMes || '';
        const deleteMap = new Map();
        for (const child of directChildren) {
          deleteMap.set(child.rowIndex, child);
          const isSeries = Boolean(child.uuid && (child.recorrente || child.qtdRecorrencia > 0));
          if (isSeries) {
            for (const sib of cardExtractItems) {
              if (sib.uuid !== child.uuid) continue;
              const sibAnoMes = parentAnoMesByUuid.get(sib.parentUuid) || '';
              if (!txAnoMes || !sibAnoMes || sibAnoMes >= txAnoMes) {
                deleteMap.set(sib.rowIndex, sib);
              }
            }
          }
        }

        const itemsToDelete = Array.from(deleteMap.values());
        await deleteCardExtractItemsBatch(itemsToDelete);

        const deleteRowSet = new Set(itemsToDelete.map((i) => i.rowIndex));
        const otherParentUuids = new Set(
          itemsToDelete
            .map((i) => i.parentUuid)
            .filter((pUuid) => pUuid && pUuid !== tx.uuid)
        );
        for (const pUuid of otherParentUuids) {
          const otherParent = transactions.find((t) => t.ativo && t.uuid === pUuid);
          if (!otherParent) continue;
          const prevItems = cardItemsByParentUuid[pUuid] || [];
          const nextItems = prevItems.filter((i) => !deleteRowSet.has(i.rowIndex));
          const newValOrig = computeParentValOrigFromExtract(otherParent, prevItems, nextItems);
          const newValFinal = computeParentValFinalFromExtract(otherParent, prevItems, nextItems);
          await updateParentValOrig(otherParent, newValOrig, newValFinal);
        }
      }
    }

    await loadTransactions();
  } catch (err) {
    setStatus(`Erro ao excluir: ${err.message}`);
  }
}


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
  updateCreditCardFormState();
  if (isNew) txCategoryNew.focus();
});
txCategoryNew.addEventListener('input', () => {
  updateCreditCardFormState();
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
