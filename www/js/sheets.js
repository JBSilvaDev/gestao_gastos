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
