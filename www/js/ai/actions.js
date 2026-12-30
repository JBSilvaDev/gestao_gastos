function normalizeAiBrDate(dateStr) {
  if (!dateStr) {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) return dateStr;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }
  return dateStr;
}

function toAnoMes(brDate) {
  const parts = brDate.split('/');
  if (parts.length === 3) return `${parts[2]}-${parts[1]}`;
  return getCurrentAnoMes();
}

function calcAiDiferenca(valOrig, valFinal) {
  if (typeof computeDiferenca === 'function') return computeDiferenca(valOrig, valFinal);
  return Number(((Number(valOrig) || 0) - (Number(valFinal) || 0)).toFixed(2));
}

function parseAiAmount(val) {
  if (typeof parseBRL === 'function') return parseBRL(val);
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
}

async function executeAiActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0) return [];
  const logs = [];
  const loggedEmail = localStorage.getItem(STORAGE_EMAIL_KEY) || '';
  const createdBy = loggedEmail && loggedEmail !== 'Conectado' ? loggedEmail : '';
  const nowBr = typeof formatNowBr === 'function' ? formatNowBr() : new Date().toLocaleString('pt-BR');

  // Agrupa múltiplos add_to_existing do mesmo rowIndex para gravação em lote na Tabela e soma exata no pai
  const addGroups = new Map();
  const nonAddActions = [];
  for (const action of actions) {
    if (action.type === 'add_to_existing' && action.rowIndex) {
      const key = Number(action.rowIndex);
      if (!addGroups.has(key)) addGroups.set(key, []);
      addGroups.get(key).push(action);
    } else {
      nonAddActions.push(action);
    }
  }

  // Executa updates, add_to_existing (agrupados) e deactivates antes de inserts para não deslocar rowIndex durante o lote
  const orderedActions = [
    ...nonAddActions.filter((a) => a.type === 'update' || a.type === 'deactivate'),
    ...[...addGroups.entries()].map(([rowIndex, items]) => ({ type: 'add_to_existing_batch', rowIndex, items })),
    ...nonAddActions.filter((a) => a.type === 'insert'),
  ];

  let nextInsertRow = typeof sheetLastRow === 'number' && sheetLastRow >= 2
    ? sheetLastRow
    : (transactions.length ? Math.max(...transactions.map((t) => t.rowIndex)) : 1);

  for (const action of orderedActions) {
    if (action.type === 'insert' && action.data) {
      const d = action.data;
      const hasExplicitDate = Boolean(d.date);
      const brDate = normalizeAiBrDate(d.date);
      const explicitAnoMes = /^\d{4}-\d{2}$/.test(String(d.anoMes || '').trim())
        ? String(d.anoMes).trim()
        : '';
      const activeFilterPeriod = typeof selectedPeriod !== 'undefined' && /^\d{4}-\d{2}$/.test(selectedPeriod)
        ? selectedPeriod
        : '';
      const anoMes = explicitAnoMes || (hasExplicitDate ? toAnoMes(brDate) : (activeFilterPeriod || toAnoMes(brDate)));
      const tipoSheet = (d.type || '').toLowerCase().startsWith('receit') || (d.type || '').toLowerCase().startsWith('entrad')
        ? 'Entrada'
        : 'Saída';
      const parsedItems = Array.isArray(d.items)
        ? d.items
            .map((it) => {
              const rawQtd = parseInt(it?.qtdRecorrencia ?? it?.parcelas ?? 0, 10);
              const qtdRec = Number.isFinite(rawQtd) && rawQtd >= 2 ? Math.min(rawQtd, 120) : 0;
              const isRec = Boolean(it?.recorrente || it?.recorrencia || qtdRec >= 2);
              return {
                date: normalizeAiBrDate(it?.date || brDate),
                desc: String(it?.desc || it?.obs || 'Gasto no cartão').trim(),
                amount: parseAiAmount(it?.amount),
                recorrente: isRec,
                qtdRecorrencia: isRec ? qtdRec : 0,
              };
            })
            .filter((it) => it.amount > 0)
        : [];
      const itemsSum = parsedItems.reduce((sum, it) => sum + it.amount, 0);
      const amountNum = parsedItems.length > 0 ? Number(itemsSum.toFixed(2)) : parseAiAmount(d.amount);
      const status = d.status || 'Pendente';
      const isSettledStatus = ['pago', 'recebido'].includes(String(status).trim().toLowerCase());
      const dataPag = isSettledStatus ? brDate : '';
      const valOrig = amountNum;
      const valFinal = isSettledStatus ? amountNum : '';
      const mesReferencia = typeof getMesReferenciaFromAnoMes === 'function' ? getMesReferenciaFromAnoMes(anoMes) : '';
      const anoRef = typeof getAnoFromAnoMes === 'function' ? getAnoFromAnoMes(anoMes) : '';
      const uuid = crypto.randomUUID ? crypto.randomUUID() : `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const hasCardItems = Boolean(
        tipoSheet === 'Saída' &&
        typeof addCardExtractItem === 'function' &&
        (parsedItems.length > 0 || ((d.isCreditCard || (typeof isCreditCardCategory === 'function' && isCreditCardCategory(d.category))) && String(d.obs || '').trim()))
      );
      const cardItemsToCreate = parsedItems.length > 0
        ? parsedItems
        : (hasCardItems ? [{ date: brDate, desc: String(d.obs).trim(), amount: amountNum }] : []);

      const rawParcelas = parseInt(d.parcelas ?? d.qtdRecorrencia ?? 0, 10);
      const totalInstallments = !hasCardItems && Number.isFinite(rawParcelas) && rawParcelas >= 2
        ? Math.min(rawParcelas, 120)
        : 1;

      let rowsToInsert = [];
      if (totalInstallments >= 2) {
        const rawBaseDesc = String(d.desc || d.category || 'Lançamento IA')
          .replace(/\s*\(\d+\/\d+\)\s*$/, '')
          .trim();
        const existingPeriods = new Set(
          transactions.filter((t) => t.ativo && t.anoMes).map((t) => t.anoMes)
        );
        existingPeriods.add(anoMes);

        let curAnoMes = anoMes;
        for (let i = 1; i <= totalInstallments; i++) {
          if (!existingPeriods.has(curAnoMes)) break;
          const curBrDate = i === 1
            ? brDate
            : (typeof advanceBrDateWithPeriodOffset === 'function'
              ? advanceBrDateWithPeriodOffset(brDate, anoMes, curAnoMes)
              : brDate);
          const curMesRef = typeof getMesReferenciaFromAnoMes === 'function' ? getMesReferenciaFromAnoMes(curAnoMes) : '';
          const curAnoRef = typeof getAnoFromAnoMes === 'function' ? getAnoFromAnoMes(curAnoMes) : '';
          const curUuid = i === 1
            ? uuid
            : (crypto.randomUUID ? crypto.randomUUID() : `ai-${Date.now()}-${i}`);
          const curDesc = `${rawBaseDesc} (${i}/${totalInstallments})`;
          const curRecorrencia = i < totalInstallments ? 'TRUE' : 'FALSE';

          rowsToInsert.push([
            curUuid,
            curMesRef,
            curAnoRef,
            curBrDate,
            tipoSheet,
            d.category || tipoSheet,
            curDesc,
            valOrig,
            valFinal,
            calcAiDiferenca(valOrig, valFinal),
            status,
            d.obs || '',
            d.gastoFixo ? 'TRUE' : 'FALSE',
            dataPag,
            curRecorrencia,
            'TRUE',
            nowBr,
            nowBr,
            createdBy,
          ]);
          curAnoMes = typeof getNextAnoMes === 'function' ? getNextAnoMes(curAnoMes) : '';
          if (!curAnoMes) break;
        }
      } else {
        rowsToInsert = [[
          uuid,
          mesReferencia,
          anoRef,
          brDate,
          tipoSheet,
          d.category || tipoSheet,
          d.desc || d.category || 'Lançamento IA',
          valOrig,
          valFinal,
          calcAiDiferenca(valOrig, valFinal),
          status,
          hasCardItems ? '' : (d.obs || ''),
          d.gastoFixo ? 'TRUE' : 'FALSE',
          dataPag,
          d.recorrencia ? 'TRUE' : 'FALSE',
          'TRUE',
          nowBr,
          nowBr,
          createdBy,
        ]];
      }

      const hasDataRows = nextInsertRow >= 2;
      const targetRow = hasDataRows ? nextInsertRow : 2;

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
                      startIndex: targetRow - 1,
                      endIndex: targetRow - 1 + rowsToInsert.length,
                    },
                    inheritFromBefore: true,
                  },
                },
              ],
            }),
          }
        );
      }

      const endInsertRow = targetRow + rowsToInsert.length - 1;
      const range = encodeURIComponent(`${SHEET_NAME}!A${targetRow}:S${endInsertRow}`);
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
        { method: 'PUT', body: JSON.stringify({ values: rowsToInsert }) }
      );
      if (cardItemsToCreate.length > 0) {
        const insertedTxObj = {
          rowIndex: targetRow,
          uuid,
          anoMes,
          mesReferencia,
          ano: anoRef,
          date: brDate,
          type: tipoSheet === 'Entrada' ? 'Receita' : 'Despesa',
          category: d.category || tipoSheet,
          desc: d.desc || d.category || 'Lançamento IA',
          valOrig,
          valFinal: valFinal || 0,
          status,
          recorrencia: Boolean(d.recorrencia),
          ativo: true,
        };
        transactions.push(insertedTxObj);

        const installmentItems = cardItemsToCreate.filter((it) => it.qtdRecorrencia >= 2);
        const regularItems = cardItemsToCreate.filter((it) => !it.qtdRecorrencia || it.qtdRecorrencia < 2);

        if (regularItems.length > 0) {
          if (typeof addCardExtractItemsBatch === 'function') {
            await addCardExtractItemsBatch(
              regularItems.map((item) => ({
                parentUuid: uuid,
                date: item.date,
                desc: item.desc,
                amount: item.amount,
                recorrente: Boolean(item.recorrente),
                qtdRecorrencia: item.recorrente ? 0 : '',
                fechamento: 0,
              }))
            );
          } else {
            for (const item of regularItems) {
              await addCardExtractItem({
                parentUuid: uuid,
                date: item.date,
                desc: item.desc,
                amount: item.amount,
                recorrente: Boolean(item.recorrente),
                qtdRecorrencia: item.recorrente ? 0 : '',
                fechamento: 0,
              });
            }
          }
        }

        if (installmentItems.length > 0 && typeof createInstallmentCardExtractItems === 'function') {
          for (const item of installmentItems) {
            await createInstallmentCardExtractItems(insertedTxObj, {
              brDate: item.date,
              desc: item.desc,
              amount: item.amount,
              totalInstallments: item.qtdRecorrencia,
              fechamento: 0,
            });
          }
        }
      }
      nextInsertRow = targetRow + rowsToInsert.length;
      logs.push(
        rowsToInsert.length > 1
          ? `Inserido parcelado (${rowsToInsert.length}/${totalInstallments} meses existentes): ${d.desc || d.category || 'Lançamento IA'} (R$ ${amountNum.toFixed(2)})`
          : `Inserido: ${d.desc || d.category || 'Lançamento IA'} (R$ ${amountNum.toFixed(2)})`
      );
    } else if (action.type === 'update' && action.rowIndex && action.data) {
      const existing = transactions.find((t) => t.rowIndex === Number(action.rowIndex));
      if (!existing) continue;

      const d = action.data;
      const brDate = d.date ? normalizeAiBrDate(d.date) : existing.date;
      const explicitAnoMes = /^\d{4}-\d{2}$/.test(String(d.anoMes || '').trim())
        ? String(d.anoMes).trim()
        : '';
      const anoMes = explicitAnoMes || (d.date ? toAnoMes(brDate) : (existing.anoMes || toAnoMes(brDate)));
      const mesReferencia = typeof getMesReferenciaFromAnoMes === 'function' ? getMesReferenciaFromAnoMes(anoMes) : '';
      const anoRef = typeof getAnoFromAnoMes === 'function' ? getAnoFromAnoMes(anoMes) : '';
      const tipoRaw = d.type || existing.type;
      const tipoSheet = tipoRaw.toLowerCase().startsWith('receit') || tipoRaw.toLowerCase().startsWith('entrad')
        ? 'Entrada'
        : 'Saída';
      const normalizedType = tipoSheet === 'Entrada' ? 'Receita' : 'Despesa';
      const hasPaidInput = d.paidAmount !== undefined || d.valFinal !== undefined;
      const paidDelta = d.paidAmount !== undefined
        ? parseAiAmount(d.paidAmount)
        : (d.valFinal !== undefined ? Math.max(0, parseAiAmount(d.valFinal) - (existing.valFinal || 0)) : 0);
      const amountNum = d.amount !== undefined ? parseAiAmount(d.amount) : (existing.valOrig || existing.amount);
      let status = d.status !== undefined ? d.status : existing.status;
      let isSettledStatus = ['pago', 'recebido'].includes(String(status || '').trim().toLowerCase());
      let valOrig = (isSettledStatus || hasPaidInput) && existing.valOrig > 0
        ? (d.amount !== undefined && d.amount !== existing.amount ? amountNum : existing.valOrig)
        : amountNum;
      let valFinal = existing.valFinal > 0 ? existing.valFinal : '';
      let dataPag = existing.dataPagamento || '';
      let finalObs = d.clearObs === true ? (d.obs ? String(d.obs) : '') : (d.obs ?? existing.obs);

      if (hasPaidInput && !isSettledStatus && tipoSheet === 'Saída' && valOrig > 0) {
        const prevPaid = existing.valFinal > 0 ? existing.valFinal : 0;
        const totalPaid = d.valFinal !== undefined
          ? parseAiAmount(d.valFinal)
          : Number((prevPaid + Math.max(0, paidDelta)).toFixed(2));
        valFinal = totalPaid;
        dataPag = brDate;
        if (Number((valOrig - totalPaid).toFixed(2)) <= 0) {
          status = 'Pago';
          isSettledStatus = true;
        } else {
          status = 'Pendente';
          const mmYy = `${brDate.slice(3, 5)}/${brDate.slice(8, 10)}`;
          const partialNote = `Parcial (${mmYy}) R$ ${Number(paidDelta || totalPaid).toFixed(2).replace('.', ',')}`;
          if (!String(finalObs || '').includes(partialNote)) {
            finalObs = finalObs ? `${finalObs} | ${partialNote}` : partialNote;
          }
        }
      } else if (isSettledStatus) {
        const prevPaid = tipoSheet === 'Saída' && existing.valFinal > 0 ? existing.valFinal : 0;
        valOrig = existing.valOrig > 0 && d.amount === undefined ? existing.valOrig : amountNum;
        if (d.valFinal !== undefined) {
          valFinal = parseAiAmount(d.valFinal);
        } else if (d.paidAmount !== undefined) {
          const paidNow = Math.max(0, parseAiAmount(d.paidAmount));
          const remainingBeforePay = Math.max(0, Number((valOrig - prevPaid).toFixed(2)));
          valFinal = prevPaid > 0 && paidNow <= remainingBeforePay + 0.01
            ? Number((prevPaid + paidNow).toFixed(2))
            : paidNow;
        } else {
          valFinal = prevPaid > 0 ? Math.max(prevPaid, valOrig) : amountNum;
        }
        dataPag = existing.dataPagamento || brDate;
      }

      const rawParcelas = parseInt(d.parcelas ?? d.qtdRecorrencia ?? 0, 10);
      const totalInstallments = Number.isFinite(rawParcelas) && rawParcelas >= 2
        ? Math.min(rawParcelas, 120)
        : 0;
      const nextCategory = d.category ?? existing.category;
      const nextFixoBool = Boolean(d.gastoFixo ?? existing.gastoFixo);
      const nextFixoStr = nextFixoBool ? 'TRUE' : 'FALSE';
      let finalDesc = d.desc ?? existing.desc;
      let finalRecStr = (d.recorrencia ?? existing.recorrencia) ? 'TRUE' : 'FALSE';
      const existingSeriesUpdates = [];
      const extraInstallmentRows = [];

      if (totalInstallments >= 2 && typeof parseTxInstallmentSuffix === 'function') {
        const prevInst = parseTxInstallmentSuffix(existing.desc);
        const inputInst = parseTxInstallmentSuffix(finalDesc);
        const baseDesc = (inputInst ? inputInst.baseDesc : String(finalDesc || ''))
          .replace(/\s*\(\d+\/\d+\)\s*$/, '')
          .trim();
        const prevBaseDesc = prevInst ? prevInst.baseDesc : baseDesc;
        const currentNum = inputInst ? inputInst.current : (prevInst ? prevInst.current : 1);
        const clampedCurrentNum = Math.min(currentNum, totalInstallments);
        finalDesc = `${baseDesc} (${clampedCurrentNum}/${totalInstallments})`;
        finalRecStr = clampedCurrentNum < totalInstallments ? 'TRUE' : 'FALSE';

        const existingPeriods = new Set(
          transactions.filter((t) => t.ativo && t.anoMes).map((t) => t.anoMes)
        );
        let curAnoMes = typeof getNextAnoMes === 'function' ? getNextAnoMes(anoMes) : '';
        for (let i = clampedCurrentNum + 1; i <= totalInstallments; i++) {
          if (!curAnoMes || !existingPeriods.has(curAnoMes)) break;
          const matchSib = transactions.find((t) => {
            if (!t.ativo || t.rowIndex === existing.rowIndex || t.anoMes !== curAnoMes) return false;
            if (t.type !== normalizedType) return false;
            if (t.category !== existing.category && t.category !== nextCategory) return false;
            const sibInst = parseTxInstallmentSuffix(t.desc);
            const sibBase = sibInst ? sibInst.baseDesc : t.desc;
            return sibBase === prevBaseDesc || sibBase === baseDesc;
          });
          const curBrDate = typeof advanceBrDateWithPeriodOffset === 'function'
            ? advanceBrDateWithPeriodOffset(brDate, anoMes, curAnoMes)
            : brDate;
          const curDesc = `${baseDesc} (${i}/${totalInstallments})`;
          const curRec = i < totalInstallments ? 'TRUE' : 'FALSE';
          if (matchSib) {
            const sibSettled = ['pago', 'recebido'].includes(String(matchSib.status || '').trim().toLowerCase());
            const sibValFinal = sibSettled
              ? (matchSib.valFinal > 0 ? matchSib.valFinal : valOrig)
              : (matchSib.valFinal > 0 ? matchSib.valFinal : '');
            const sibUpdates = [
              { range: `${SHEET_NAME}!D${matchSib.rowIndex}`, values: [[curBrDate]] },
              { range: `${SHEET_NAME}!F${matchSib.rowIndex}`, values: [[nextCategory]] },
              { range: `${SHEET_NAME}!G${matchSib.rowIndex}`, values: [[curDesc]] },
              { range: `${SHEET_NAME}!H${matchSib.rowIndex}`, values: [[valOrig]] },
              { range: `${SHEET_NAME}!J${matchSib.rowIndex}`, values: [[calcAiDiferenca(valOrig, sibValFinal)]] },
              { range: `${SHEET_NAME}!M${matchSib.rowIndex}`, values: [[nextFixoStr]] },
              { range: `${SHEET_NAME}!O${matchSib.rowIndex}`, values: [[curRec]] },
              { range: `${SHEET_NAME}!R${matchSib.rowIndex}`, values: [[nowBr]] },
            ];
            if (d.clearObs === true || d.obs !== undefined) {
              sibUpdates.push({ range: `${SHEET_NAME}!L${matchSib.rowIndex}`, values: [[finalObs]] });
            }
            existingSeriesUpdates.push(...sibUpdates);
          } else {
            const curMesRef = typeof getMesReferenciaFromAnoMes === 'function' ? getMesReferenciaFromAnoMes(curAnoMes) : '';
            const curAnoRef = typeof getAnoFromAnoMes === 'function' ? getAnoFromAnoMes(curAnoMes) : '';
            const curUuid = crypto.randomUUID ? crypto.randomUUID() : `ai-${Date.now()}-${i}`;
            extraInstallmentRows.push([
              curUuid,
              curMesRef,
              curAnoRef,
              curBrDate,
              tipoSheet,
              nextCategory,
              curDesc,
              valOrig,
              '',
              calcAiDiferenca(valOrig, ''),
              'Pendente',
              finalObs,
              nextFixoStr,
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
      }

      const diferenca = calcAiDiferenca(valOrig, valFinal);
      const updates = [
        { range: `${SHEET_NAME}!B${existing.rowIndex}:D${existing.rowIndex}`, values: [[mesReferencia, anoRef, brDate]] },
        { range: `${SHEET_NAME}!E${existing.rowIndex}:J${existing.rowIndex}`, values: [[tipoSheet, nextCategory, finalDesc, valOrig, valFinal, diferenca]] },
        { range: `${SHEET_NAME}!K${existing.rowIndex}:O${existing.rowIndex}`, values: [[status, finalObs, nextFixoStr, dataPag, finalRecStr]] },
        { range: `${SHEET_NAME}!R${existing.rowIndex}`, values: [[nowBr]] },
        ...existingSeriesUpdates,
      ];

      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: updates }),
        }
      );

      if (extraInstallmentRows.length > 0) {
        const hasDataRows = nextInsertRow >= 2;
        const targetExtraRow = hasDataRows ? nextInsertRow : 2;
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
                        startIndex: targetExtraRow - 1,
                        endIndex: targetExtraRow - 1 + extraInstallmentRows.length,
                      },
                      inheritFromBefore: true,
                    },
                  },
                ],
              }),
            }
          );
        }
        const extraRange = encodeURIComponent(`${SHEET_NAME}!A${targetExtraRow}:S${targetExtraRow + extraInstallmentRows.length - 1}`);
        await sheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${extraRange}?valueInputOption=USER_ENTERED`,
          { method: 'PUT', body: JSON.stringify({ values: extraInstallmentRows }) }
        );
        nextInsertRow = targetExtraRow + extraInstallmentRows.length;
      }

      logs.push(`Atualizado linha ${existing.rowIndex}: ${finalDesc}`);
    } else if (action.type === 'add_to_existing_batch' && action.rowIndex) {
      const existing = transactions.find((t) => t.rowIndex === Number(action.rowIndex));
      if (!existing) continue;
      const isSettledStatus = ['pago', 'recebido'].includes(String(existing.status || '').trim().toLowerCase());
      if (isSettledStatus) continue;

      const validItems = action.items
        .map((it) => {
          const rawVal = parseAiAmount(it.addAmount ?? it.amount);
          const isEntry = Boolean(it.isEntry || it.isAbatimento || String(it.type || '').toLowerCase().startsWith('entrad') || rawVal < 0);
          const signedVal = rawVal === 0 ? 0 : (isEntry ? -Math.abs(rawVal) : Math.abs(rawVal));
          const rawQtd = parseInt(it.qtdRecorrencia ?? it.parcelas ?? 0, 10);
          const qtdRec = !isEntry && Number.isFinite(rawQtd) && rawQtd >= 2 ? Math.min(rawQtd, 120) : 0;
          const isRec = !isEntry && Boolean(it.recorrente || it.recorrencia || qtdRec >= 2);
          return {
            addVal: signedVal,
            obsText: String(it.obsEntry || it.obs || (isEntry ? 'Pagamento antecipado' : 'Gasto no cartão')).trim(),
            itemDateBr: it.date ? normalizeAiBrDate(it.date) : normalizeAiBrDate(''),
            recorrente: isRec,
            qtdRecorrencia: isRec ? qtdRec : 0,
          };
        })
        .filter((it) => Number.isFinite(it.addVal) && it.addVal !== 0);
      if (validItems.length === 0) continue;

      const totalAdd = Number(validItems.reduce((s, it) => s + it.addVal, 0).toFixed(2));
      const baseVal = existing.valOrig > 0 ? existing.valOrig : existing.amount;
      const newAmount = Math.max(0, Number((baseVal + totalAdd).toFixed(2)));

      const isCardParent = Boolean(
        typeof addCardExtractItemsBatch === 'function' &&
        (
          (typeof isCreditCardCategory === 'function' && isCreditCardCategory(existing.category)) ||
          (existing.uuid && typeof cardItemsByParentUuid === 'object' && cardItemsByParentUuid && Array.isArray(cardItemsByParentUuid[existing.uuid]) && cardItemsByParentUuid[existing.uuid].length > 0)
        )
      );

      if (isCardParent) {
        if (!existing.uuid && typeof ensureTransactionUuid === 'function') {
          await ensureTransactionUuid(existing);
        }
        const existingItems = (existing.uuid && cardItemsByParentUuid[existing.uuid]) || [];
        const cardFechamento = existingItems.find((i) => i.fechamento > 0)?.fechamento
          || (Array.isArray(cardExtractItems) ? cardExtractItems.find((i) => {
            const p = transactions.find((t) => t.ativo && t.uuid === i.parentUuid);
            return p
              && typeof normalizeExtractDesc === 'function'
              && normalizeExtractDesc(p.category) === normalizeExtractDesc(existing.category)
              && normalizeExtractDesc(p.desc) === normalizeExtractDesc(existing.desc)
              && i.fechamento > 0;
          })?.fechamento : 0)
          || 0;

        const installmentItems = validItems.filter((it) => it.qtdRecorrencia >= 2);
        const singleOrContinuousItems = validItems.filter((it) => it.qtdRecorrencia < 2);

        if (singleOrContinuousItems.length > 0) {
          const byTargetInvoice = new Map();
          for (const it of singleOrContinuousItems) {
            const itemAnoMes = typeof brDateToAnoMes === 'function'
              ? brDateToAnoMes(it.itemDateBr, existing.anoMes)
              : existing.anoMes;
            const purchaseDay = parseInt(String(it.itemDateBr || '').split('/')[0], 10) || 1;
            const shiftedForClosing = it.addVal > 0 && cardFechamento > 0 && purchaseDay >= cardFechamento;
            const targetAnoMes = shiftedForClosing && typeof getNextAnoMes === 'function'
              ? getNextAnoMes(itemAnoMes)
              : itemAnoMes;

            let targetInvoice = targetAnoMes === existing.anoMes
              ? existing
              : (typeof findCardInvoiceForMonth === 'function' ? findCardInvoiceForMonth(transactions, existing, targetAnoMes) : null);
            if (!targetInvoice && typeof createNextCardInvoice === 'function') {
              targetInvoice = await createNextCardInvoice(existing, targetAnoMes);
              transactions.push(targetInvoice);
            }
            const inv = targetInvoice || existing;
            if (!byTargetInvoice.has(inv.uuid)) {
              byTargetInvoice.set(inv.uuid, { invoice: inv, items: [] });
            }
            byTargetInvoice.get(inv.uuid).items.push(it);
          }

          for (const { invoice, items } of byTargetInvoice.values()) {
            const batchPayload = items.map((it) => ({
              parentUuid: invoice.uuid,
              date: it.itemDateBr,
              desc: it.obsText,
              amount: it.addVal,
              recorrente: it.recorrente,
              qtdRecorrencia: it.recorrente ? 0 : '',
              fechamento: cardFechamento,
            }));
            await addCardExtractItemsBatch(batchPayload);

            const prevList = (invoice.uuid && cardItemsByParentUuid[invoice.uuid]) || [];
            const nextList = [...prevList, ...batchPayload];
            if (typeof computeParentValOrigFromExtract === 'function' && typeof updateParentValOrig === 'function') {
              const recalculated = computeParentValOrigFromExtract(invoice, prevList, nextList);
              const recalculatedFinal = typeof computeParentValFinalFromExtract === 'function'
                ? computeParentValFinalFromExtract(invoice, prevList, nextList)
                : invoice.valFinal;
              await updateParentValOrig(invoice, recalculated, recalculatedFinal);
              invoice.valOrig = recalculated;
              invoice.valFinal = recalculatedFinal;
              invoice.amount = Math.max(0, Number((recalculated - recalculatedFinal).toFixed(2)));
            }
          }
        }

        if (installmentItems.length > 0 && typeof createInstallmentCardExtractItems === 'function') {
          for (const it of installmentItems) {
            await createInstallmentCardExtractItems(existing, {
              brDate: it.itemDateBr,
              desc: it.obsText,
              amount: it.addVal,
              totalInstallments: it.qtdRecorrencia,
              fechamento: cardFechamento,
            });
          }
        }
      } else {
        let newObs = existing.obs || '';
        for (const it of validItems) {
          const formattedAmt = it.addVal.toFixed(2).replace('.', ',');
          const obsEntryFallback = /R\$\s*\d/i.test(it.obsText) ? it.obsText : `${it.obsText} (R$ ${formattedAmt})`;
          newObs = typeof appendCardObs === 'function'
            ? appendCardObs(newObs, it.obsText, it.addVal)
            : (newObs ? `${newObs} | ${obsEntryFallback}` : obsEntryFallback);
        }

        await sheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
          {
            method: 'POST',
            body: JSON.stringify({
              valueInputOption: 'USER_ENTERED',
              data: [
                { range: `${SHEET_NAME}!H${existing.rowIndex}`, values: [[newAmount]] },
                { range: `${SHEET_NAME}!J${existing.rowIndex}`, values: [[calcAiDiferenca(newAmount, existing.valFinal)]] },
                { range: `${SHEET_NAME}!L${existing.rowIndex}`, values: [[newObs]] },
                { range: `${SHEET_NAME}!R${existing.rowIndex}`, values: [[nowBr]] },
              ],
            }),
          }
        );
      }
      existing.valOrig = newAmount;
      existing.amount = newAmount;
      const deltaAbs = Math.abs(totalAdd).toFixed(2);
      const deltaSign = totalAdd < 0 ? '-' : '+';
      logs.push(
        validItems.length === 1
          ? (totalAdd < 0
              ? `Abatido R$ ${deltaAbs} em "${existing.desc}" (Total: R$ ${newAmount.toFixed(2)})`
              : `Somado R$ ${deltaAbs} em "${existing.desc}" (Total: R$ ${newAmount.toFixed(2)})`)
          : `Adicionados ${validItems.length} itens em "${existing.desc}" (${deltaSign} R$ ${deltaAbs} | Total: R$ ${newAmount.toFixed(2)})`
      );
    } else if (action.type === 'deactivate' && action.rowIndex) {
      const rowIdx = Number(action.rowIndex);
      const existing = transactions.find((t) => t.rowIndex === rowIdx);
      if (!existing || rowIdx < 2) continue;

      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: [
              { range: `${SHEET_NAME}!P${rowIdx}`, values: [['FALSE']] },
              { range: `${SHEET_NAME}!R${rowIdx}`, values: [[nowBr]] },
            ],
          }),
        }
      );
      logs.push(`Desativado item da linha ${rowIdx}`);
    }
  }

  if (logs.length > 0 && typeof loadTransactions === 'function') {
    await loadTransactions(true);
  }
  return logs;
}

