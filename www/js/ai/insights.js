const AI_HOME_INSIGHTS_STORAGE_PREFIX = 'gg_ai_home_insights_v2';
let homeAiInsightsLoading = false;
let lastHomeAiWeekKey = '';
let lastHomeAiData = null;

function getHomeAiStorageKey() {
  const email = (localStorage.getItem(typeof STORAGE_EMAIL_KEY !== 'undefined' ? STORAGE_EMAIL_KEY : 'gg_user_email') || '')
    .trim()
    .toLowerCase();
  return email && email !== 'conectado' ? `${AI_HOME_INSIGHTS_STORAGE_PREFIX}_${email}` : AI_HOME_INSIGHTS_STORAGE_PREFIX;
}

function getHomeAiWeekKey(date = new Date()) {
  const sunday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
  const y = sunday.getFullYear();
  const m = String(sunday.getMonth() + 1).padStart(2, '0');
  const d = String(sunday.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resetHomeAiInsights() {
  lastHomeAiWeekKey = '';
  lastHomeAiData = null;
  lastSuccessfulApiKeyFp = '';
  try {
    localStorage.removeItem(getHomeAiStorageKey());
    localStorage.removeItem(AI_PREFERRED_API_KEY_FP_STORAGE_KEY);
  } catch (_) {}
  const container = document.getElementById('ai-home-insights');
  if (container) {
    container.innerHTML = '<p class="ai-insights-placeholder">Carregando análise financeira dos últimos 12 meses...</p>';
  }
}

function buildRecurringPatterns(txList, targetType, limit = 10) {
  const groups = new Map();
  for (const t of txList) {
    if (t.type !== targetType) continue;
    const normDesc = String(t.desc || t.category || '').trim().toLowerCase();
    if (!normDesc) continue;
    const key = `${String(t.category || '').trim().toLowerCase()}|${normDesc}`;
    const entry = groups.get(key) || {
      desc: t.desc || t.category,
      category: t.category || '-',
      items: [],
    };
    entry.items.push(t);
    groups.set(key, entry);
  }

  const results = [];
  for (const g of groups.values()) {
    const hasRecurringFlag = g.items.some((i) => i.recorrencia || i.gastoFixo);
    if (g.items.length < 2 && !hasRecurringFlag) continue;

    const sorted = [...g.items].sort((a, b) => String(a.anoMes || '').localeCompare(String(b.anoMes || '')));
    const values = sorted
      .map((i) => i.realizedAmount || i.valFinal || i.valOrig || i.amount || 0)
      .filter((v) => v > 0);
    if (values.length === 0) continue;

    const realDays = sorted
      .map((i) => {
        const refDate = i.dataPagamento || i.date || '';
        return parseInt(String(refDate).split('/')[0], 10);
      })
      .filter((d) => Number.isFinite(d) && d >= 1 && d <= 31);
    const diaTipico = realDays.length > 0 ? Math.round(realDays.reduce((s, d) => s + d, 0) / realDays.length) : null;
    const valorMedio = Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(2));
    const lastItem = sorted[sorted.length - 1];
    const lastSettled = [...sorted].reverse().find((i) => i.dataPagamento || i.realizedAmount > 0) || lastItem;

    results.push({
      desc: g.desc,
      category: g.category,
      ocorrencias: sorted.length,
      diaTipicoRecebimentoOuPagamento: diaTipico,
      ultimaDataReal: lastSettled.dataPagamento || lastSettled.date || '',
      valorMedio,
      ultimoValor: Number((lastSettled.realizedAmount || lastSettled.valFinal || lastSettled.valOrig || lastSettled.amount || 0).toFixed(2)),
      ultimoMes: lastSettled.anoMes || '',
    });
  }

  return results
    .sort((a, b) => (b.ocorrencias * b.valorMedio) - (a.ocorrencias * a.valorMedio))
    .slice(0, limit);
}

function formatInsightsPeriodLabel(period) {
  if (!period || period === 'Todos') return 'Média Mensal';
  const parts = String(period).split('-');
  if (parts.length !== 2) return period;
  const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const mIdx = parseInt(parts[1], 10) - 1;
  const label = monthNames[mIdx] || parts[1];
  return `${label}/${parts[0]}`;
}

function buildHomeInsightsContext() {
  const activeTxs = Array.isArray(transactions) ? transactions.filter((t) => t.ativo !== false) : [];
  const getAnoMes = (t) => (typeof getTxAnoMes === 'function' ? getTxAnoMes(t) : t.anoMes);
  const getCashflowAnoMes = (t) =>
    typeof getTxCashflowAnoMes === 'function' ? getTxCashflowAnoMes(t) : getAnoMes(t);
  const isSettled = (status) => {
    if (typeof isResolvedStatus === 'function') return isResolvedStatus(status);
    const s = String(status || '').trim().toLowerCase();
    return s !== '' && s !== 'pendente';
  };

  const allPeriods = [...new Set(activeTxs.flatMap((t) => [getAnoMes(t), getCashflowAnoMes(t)]).filter(Boolean))].sort();
  const isAllSelected = typeof selectedPeriod === 'undefined' || !selectedPeriod || selectedPeriod === 'Todos';

  const realCurrentPeriod = typeof getCurrentAnoMes === 'function'
    ? getCurrentAnoMes()
    : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const currentPeriod = !isAllSelected
    ? selectedPeriod
    : (allPeriods.includes(realCurrentPeriod) ? realCurrentPeriod : (allPeriods[allPeriods.length - 1] || realCurrentPeriod));

  // Janela de 15 meses: mês atual + 11 anteriores até mês atual + 3 futuros
  const minWindowPeriod = shiftAnoMes(currentPeriod, -11);
  const maxWindowPeriod = shiftAnoMes(currentPeriod, 3);
  const last12Periods = [];
  for (let i = -11; i <= -1; i++) {
    const p = shiftAnoMes(currentPeriod, i);
    if (allPeriods.includes(p)) last12Periods.push(p);
  }
  const next3Periods = [];
  for (let i = 1; i <= 3; i++) {
    next3Periods.push(shiftAnoMes(currentPeriod, i));
  }

  const summarizePeriod = (period) => {
    const competenceItems = activeTxs.filter((t) => getAnoMes(t) === period);
    const cashflowItems = activeTxs.filter((t) => getCashflowAnoMes(t) === period);
    const receitasRealizadas = cashflowItems.filter((t) => t.type === 'Receita').reduce((s, t) => s + (t.realizedAmount ?? 0), 0);
    const receitasPrevistas = competenceItems.filter((t) => t.type === 'Receita').reduce((s, t) => s + (t.valOrig || t.amount || 0), 0);
    const despesasRealizadas = cashflowItems.filter((t) => t.type === 'Despesa').reduce((s, t) => s + (t.realizedAmount ?? 0), 0);
    const despesasPrevistas = competenceItems.filter((t) => t.type === 'Despesa').reduce((s, t) => s + (t.valOrig || t.amount || 0), 0);
    const despesasFixas = competenceItems
      .filter((t) => t.type === 'Despesa' && (t.gastoFixo || t.recorrencia))
      .reduce((s, t) => s + (t.valOrig || t.amount || 0), 0);
    const despesasPontuais = Math.max(0, despesasPrevistas - despesasFixas);
    const saldoAcumulado = activeTxs
      .filter((t) => {
        const cp = getCashflowAnoMes(t);
        return Boolean(cp && cp <= period);
      })
      .reduce((s, t) => s + (t.type === 'Receita' ? (t.realizedAmount ?? 0) : -(t.realizedAmount ?? 0)), 0);

    const byCat = {};
    for (const t of competenceItems) {
      if (t.type !== 'Despesa') continue;
      const cat = t.category || 'Outros';
      byCat[cat] = (byCat[cat] || 0) + (t.valOrig || t.amount || 0);
    }

    return {
      periodo: period,
      qtd: competenceItems.length,
      receitasRealizadas: Number(receitasRealizadas.toFixed(2)),
      receitasPrevistas: Number(receitasPrevistas.toFixed(2)),
      despesasRealizadas: Number(despesasRealizadas.toFixed(2)),
      despesasPrevistas: Number(despesasPrevistas.toFixed(2)),
      despesasFixas: Number(despesasFixas.toFixed(2)),
      despesasPontuais: Number(despesasPontuais.toFixed(2)),
      resultadoMensalRealizado: Number((receitasRealizadas - despesasRealizadas).toFixed(2)),
      resultadoMensalPrevisto: Number((receitasPrevistas - despesasPrevistas).toFixed(2)),
      saldoAcumulado: Number(saldoAcumulado.toFixed(2)),
      despesasPorCategoria: Object.entries(byCat)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([categoria, valor]) => ({ categoria, valor: Number(valor.toFixed(2)) })),
    };
  };

  const historico12Meses = last12Periods.map(summarizePeriod);
  const divisor = Math.max(historico12Meses.length, 1);
  const projecaoReceitas = Number((historico12Meses.reduce((s, m) => s + (m.receitasPrevistas || m.receitasRealizadas), 0) / divisor).toFixed(2));
  const projecaoDespesas = Number((historico12Meses.reduce((s, m) => s + (m.despesasPrevistas || m.despesasRealizadas), 0) / divisor).toFixed(2));
  const projecaoFixas = Number((historico12Meses.reduce((s, m) => s + (m.despesasFixas || 0), 0) / divisor).toFixed(2));
  const projecaoPontuais = Number((historico12Meses.reduce((s, m) => s + (m.despesasPontuais || 0), 0) / divisor).toFixed(2));
  const projecaoResultadoMensal = Number((projecaoReceitas - projecaoDespesas).toFixed(2));

  const recent3 = historico12Meses.slice(-3);
  const recent3Div = Math.max(recent3.length, 1);
  const mediaDespesasUltimos3Meses = Number((recent3.reduce((s, m) => s + (m.despesasPrevistas || m.despesasRealizadas), 0) / recent3Div).toFixed(2));

  const historicalPeriodSet = new Set(last12Periods);
  const historicalTxs = activeTxs.filter((t) => historicalPeriodSet.has(getAnoMes(t)));
  const padroesEntradas = buildRecurringPatterns(historicalTxs, 'Receita', 10);
  const padroesSaidas = buildRecurringPatterns(historicalTxs, 'Despesa', 12);

  const proximos3Meses = next3Periods
    .filter((p) => allPeriods.includes(p))
    .map((p) => {
      const items = activeTxs.filter((t) => getAnoMes(t) === p);
      const receitasPrevistas = items.filter((t) => t.type === 'Receita').reduce((s, t) => s + (t.valOrig || t.amount || 0), 0);
      const despesasPrevistas = items.filter((t) => t.type === 'Despesa').reduce((s, t) => s + (t.valOrig || t.amount || 0), 0);
      const despesasJaPagasAntecipado = items.filter((t) => t.type === 'Despesa').reduce((s, t) => s + (t.realizedAmount ?? 0), 0);
      const despesasPendentesFuturas = items
        .filter((t) => t.type === 'Despesa' && !isSettled(t.status))
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      return {
        periodo: p,
        qtd: items.length,
        receitasPrevistas: Number(receitasPrevistas.toFixed(2)),
        despesasPrevistas: Number(despesasPrevistas.toFixed(2)),
        despesasJaPagasAntecipado: Number(despesasJaPagasAntecipado.toFixed(2)),
        despesasPendentesFuturas: Number(despesasPendentesFuturas.toFixed(2)),
      };
    });

  const currentCompetenceItems = !isAllSelected
    ? activeTxs.filter((t) => getAnoMes(t) === currentPeriod)
    : activeTxs;
  const currentCashflowItems = !isAllSelected
    ? activeTxs.filter((t) => getCashflowAnoMes(t) === currentPeriod)
    : activeTxs;
  const currentItemsMap = new Map();
  currentCompetenceItems.forEach((t) => currentItemsMap.set(t.rowIndex, t));
  currentCashflowItems.forEach((t) => currentItemsMap.set(t.rowIndex, t));
  const currentItems = [...currentItemsMap.values()];

  const saldoAnterior = isAllSelected
    ? 0
    : Number(
        activeTxs
          .filter((t) => {
            const cp = getCashflowAnoMes(t);
            return Boolean(cp && cp < currentPeriod);
          })
          .reduce((s, t) => s + (t.type === 'Receita' ? (t.realizedAmount ?? 0) : -(t.realizedAmount ?? 0)), 0)
          .toFixed(2)
      );
  const saldoAtual = Number(
    activeTxs
      .filter((t) => {
        if (isAllSelected) return true;
        const cp = getCashflowAnoMes(t);
        return Boolean(cp && cp <= currentPeriod);
      })
      .reduce((s, t) => s + (t.type === 'Receita' ? (t.realizedAmount ?? 0) : -(t.realizedAmount ?? 0)), 0)
      .toFixed(2)
  );

  const atualResumo = !isAllSelected
    ? summarizePeriod(currentPeriod)
    : {
        periodo: 'Todos',
        qtd: currentItems.length,
        receitasRealizadas: Number(currentCashflowItems.filter((t) => t.type === 'Receita').reduce((s, t) => s + (t.realizedAmount ?? 0), 0).toFixed(2)),
        receitasPrevistas: Number(currentCompetenceItems.filter((t) => t.type === 'Receita').reduce((s, t) => s + (t.valOrig || t.amount || 0), 0).toFixed(2)),
        despesasRealizadas: Number(currentCashflowItems.filter((t) => t.type === 'Despesa').reduce((s, t) => s + (t.realizedAmount ?? 0), 0).toFixed(2)),
        despesasPrevistas: Number(currentCompetenceItems.filter((t) => t.type === 'Despesa').reduce((s, t) => s + (t.valOrig || t.amount || 0), 0).toFixed(2)),
        saldoAcumulado: saldoAtual,
      };

  const entradasAtuais = currentItems
    .filter((t) => t.type === 'Receita')
    .map((t) => {
      const periodoCompetencia = getAnoMes(t);
      const periodoCaixa = getCashflowAnoMes(t);
      return {
        desc: t.desc,
        category: t.category,
        valor: Number((t.valOrig || t.amount || 0).toFixed(2)),
        valorRealizado: Number((t.realizedAmount ?? 0).toFixed(2)),
        vencimento: t.date,
        dataPagamento: t.dataPagamento || '',
        periodoCompetencia,
        periodoCaixa,
        recebimentoAntecipado: Boolean(t.dataPagamento && periodoCompetencia && periodoCaixa && periodoCompetencia > periodoCaixa),
        status: t.status || 'Pendente',
      };
    })
    .slice(0, 10);

  // Inclui pendentes do mês atual + débitos atrasados de meses anteriores
  const overdueDebits = !isAllSelected
    ? activeTxs.filter((t) => {
        if (t.type !== 'Despesa' || isSettled(t.status)) return false;
        const p = getAnoMes(t);
        return Boolean(p && p < currentPeriod);
      })
    : [];
  const pendentesMap = new Map();
  currentCompetenceItems
    .filter((t) => t.type === 'Despesa' && !isSettled(t.status))
    .forEach((t) => pendentesMap.set(t.rowIndex, t));
  overdueDebits.forEach((t) => pendentesMap.set(t.rowIndex, t));
  const pendentesList = [...pendentesMap.values()];

  const pendentesAtual = pendentesList
    .map((t) => ({
      desc: t.desc,
      category: t.category,
      periodoCompetencia: getAnoMes(t),
      atrasado: !isAllSelected && Boolean(getAnoMes(t) && getAnoMes(t) < currentPeriod),
      valorOriginal: Number((t.valOrig || 0).toFixed(2)),
      valorRestante: Number((t.amount || 0).toFixed(2)),
      valorEmAberto: (t.valOrig || 0) === 0,
      vencimento: t.date,
    }))
    .slice(0, 15);

  const despesasDetalhadasAtual = currentItems
    .filter((t) => t.type === 'Despesa')
    .sort((a, b) => (b.valOrig || b.amount || 0) - (a.valOrig || a.amount || 0))
    .slice(0, 40)
    .map((t) => {
      const rawExtract = t.uuid && typeof cardItemsByParentUuid === 'object' && cardItemsByParentUuid
        ? (cardItemsByParentUuid[t.uuid] || [])
        : [];
      const extractList = rawExtract.map((it) => ({
        data: it.date,
        desc: it.desc,
        valor: Number((it.amount || 0).toFixed(2)),
        recorrente: Boolean(it.recorrente),
        qtdRecorrencia: it.qtdRecorrencia || 0,
      }));
      const diaFechamento = rawExtract.find((it) => it.fechamento > 0)?.fechamento || 0;
      const periodoCompetencia = getAnoMes(t);
      const periodoCaixa = getCashflowAnoMes(t);
      const pagamentoAntecipado = Boolean(t.dataPagamento && periodoCompetencia && periodoCaixa && periodoCompetencia > periodoCaixa);
      const item = {
        desc: t.desc,
        category: t.category,
        mesReferencia: t.mesReferencia || '',
        ano: t.ano || '',
        periodoCompetencia,
        periodoCaixa,
        dataVencimento: t.date,
        dataPagamento: t.dataPagamento || '',
        pagamentoAntecipado,
        valorPrevisto: Number((t.valOrig || 0).toFixed(2)),
        valorPago: Number((t.realizedAmount ?? 0).toFixed(2)),
        valorRestante: Number((t.amount || 0).toFixed(2)),
        valorEmAberto: (t.valOrig || 0) === 0 && !isSettled(t.status),
        status: t.status || 'Pendente',
        gastoFixo: Boolean(t.gastoFixo),
        recorrente: Boolean(t.recorrencia),
      };
      if (diaFechamento > 0) item.diaFechamento = diaFechamento;
      if (t.obs) item.obs = t.obs;
      if (extractList.length > 0) item.extratoCartao = extractList;
      return item;
    });

  // Pagamentos e recebimentos antecipados realizados dentro da janela de 15 meses
  const isEarlyCashflowInWindow = (t, targetType) => {
    if (t.type !== targetType || !t.dataPagamento || (t.realizedAmount ?? 0) <= 0) return false;
    const pComp = getAnoMes(t);
    const pCaixa = getCashflowAnoMes(t);
    if (!pComp || !pCaixa || pComp <= pCaixa) return false;
    return pCaixa >= minWindowPeriod && pCaixa <= maxWindowPeriod;
  };
  const mapEarlyItem = (t, fallbackStatus) => ({
    desc: t.desc,
    category: t.category,
    vencimento: t.date,
    periodoCompetencia: getAnoMes(t),
    dataPagamento: t.dataPagamento,
    periodoCaixa: getCashflowAnoMes(t),
    valorPago: Number((t.realizedAmount ?? 0).toFixed(2)),
    status: t.status || fallbackStatus,
  });
  const pagamentosAntecipadosJanela = activeTxs
    .filter((t) => isEarlyCashflowInWindow(t, 'Despesa'))
    .map((t) => mapEarlyItem(t, 'Pago'))
    .slice(0, 20);
  const recebimentosAntecipadosJanela = activeTxs
    .filter((t) => isEarlyCashflowInWindow(t, 'Receita'))
    .map((t) => mapEarlyItem(t, 'Recebido'))
    .slice(0, 20);

  const historicalTxByUuid = new Map(historicalTxs.filter((t) => t.uuid).map((t) => [t.uuid, t]));
  const cardGroups = new Map();
  if (Array.isArray(cardExtractItems)) {
    for (const it of cardExtractItems) {
      const parent = historicalTxByUuid.get(it.parentUuid);
      if (!parent) continue;
      const cleanDesc = String(it.desc || '').replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();
      if (!cleanDesc) continue;
      const key = `${String(parent.desc || parent.category || '').toLowerCase()}|${cleanDesc.toLowerCase()}`;
      const g = cardGroups.get(key) || {
        cartao: parent.desc || parent.category,
        desc: cleanDesc,
        ocorrencias: 0,
        somaValor: 0,
        ultimoValor: 0,
        ultimoMes: '',
        recorrente: false,
        qtdRecorrencia: 0,
      };
      g.ocorrencias += 1;
      g.somaValor += Number(it.amount || 0);
      if (!g.ultimoMes || String(parent.anoMes || '') >= g.ultimoMes) {
        g.ultimoMes = parent.anoMes || '';
        g.ultimoValor = Number((it.amount || 0).toFixed(2));
        g.recorrente = Boolean(it.recorrente);
        g.qtdRecorrencia = it.qtdRecorrencia || g.qtdRecorrencia;
      }
      cardGroups.set(key, g);
    }
  }
  const padroesExtratoCartao = [...cardGroups.values()]
    .filter((g) => g.ocorrencias >= 2 || g.recorrente || g.qtdRecorrencia > 0)
    .map((g) => ({
      cartao: g.cartao,
      desc: g.desc,
      ocorrencias: g.ocorrencias,
      valorMedio: Number((g.somaValor / g.ocorrencias).toFixed(2)),
      ultimoValor: g.ultimoValor,
      ultimoMes: g.ultimoMes,
      recorrente: g.recorrente,
      qtdRecorrencia: g.qtdRecorrencia,
    }))
    .sort((a, b) => (b.ocorrencias * Math.abs(b.valorMedio)) - (a.ocorrencias * Math.abs(a.valorMedio)))
    .slice(0, 15);

  const patternByIncomeKey = new Map(
    padroesEntradas.map((p) => [`${String(p.category || '').toLowerCase()}|${String(p.desc || '').toLowerCase()}`, p])
  );
  const entradasJaRealizadas = Number(
    currentCashflowItems
      .filter((t) => t.type === 'Receita')
      .reduce((s, t) => s + (t.realizedAmount ?? 0), 0)
      .toFixed(2)
  );
  const entradasPrevistasRestantes = Number(
    currentCompetenceItems
      .filter((t) => t.type === 'Receita' && !isSettled(t.status))
      .reduce((s, t) => {
        const rawRemaining = Number(t.amount || 0);
        if (rawRemaining > 0) return s + rawRemaining;
        const pKey = `${String(t.category || '').toLowerCase()}|${String(t.desc || t.category || '').toLowerCase()}`;
        const matched = patternByIncomeKey.get(pKey);
        return s + (matched ? matched.valorMedio : 0);
      }, 0)
      .toFixed(2)
  );
  const saidasJaPagas = Number(
    currentCashflowItems
      .filter((t) => t.type === 'Despesa')
      .reduce((s, t) => s + (t.realizedAmount ?? 0), 0)
      .toFixed(2)
  );
  const saidasPendentesMes = Number(
    currentCompetenceItems
      .filter((t) => t.type === 'Despesa' && !isSettled(t.status))
      .reduce((s, t) => s + Number(t.amount || 0), 0)
      .toFixed(2)
  );
  const saidasPendentesAnteriores = Number(
    overdueDebits
      .reduce((s, t) => s + Number(t.amount || 0), 0)
      .toFixed(2)
  );
  const saidasPendentes = Number((saidasPendentesMes + saidasPendentesAnteriores).toFixed(2));
  const totalEntradasEstimado = Number((entradasJaRealizadas + entradasPrevistasRestantes).toFixed(2));
  const totalSaidasEstimado = Number((saidasJaPagas + saidasPendentesMes).toFixed(2));
  const resultadoMensalEstimado = Number((totalEntradasEstimado - totalSaidasEstimado).toFixed(2));
  const saldoAcumuladoFinalEstimado = Number((saldoAtual + entradasPrevistasRestantes - saidasPendentes).toFixed(2));

  const extractCount = Array.isArray(cardExtractItems) ? cardExtractItems.length : 0;
  const fingerprint = `15m-v8|${currentPeriod}|${activeTxs.length}|${saldoAtual}|${atualResumo.receitasRealizadas}|${atualResumo.despesasRealizadas}|${saidasPendentes}|${extractCount}`;
  const periodLabel = formatInsightsPeriodLabel(currentPeriod || 'Todos');

  return {
    fingerprint,
    dataHoje: new Date().toLocaleDateString('pt-BR'),
    currentPeriod: currentPeriod || 'Todos',
    periodLabel,
    janelaHistorico: { inicio: minWindowPeriod, fim: maxWindowPeriod, totalMeses: 15 },
    saldoAnterior,
    saldoAtual,
    historico12Meses,
    proximos3Meses,
    pagamentosAntecipadosJanela,
    recebimentosAntecipadosJanela,
    projecao12Meses: {
      mesesBase: last12Periods,
      mesesBaseCount: last12Periods.length,
      receitasProjetadas: projecaoReceitas,
      despesasProjetadas: projecaoDespesas,
      despesasFixasProjetadas: projecaoFixas,
      despesasPontuaisProjetadas: projecaoPontuais,
      saldoProjetado: projecaoResultadoMensal,
      resultadoMensalProjetado: projecaoResultadoMensal,
      mediaDespesasUltimos3Meses,
    },
    previsaoPeriodoAtual: {
      periodo: periodLabel,
      saldoAnterior,
      saldoAtual,
      entradasJaRealizadas,
      entradasPrevistasRestantes,
      totalEntradasEstimado,
      saidasJaPagas,
      saidasPendentesMes,
      saidasPendentesAnteriores,
      saidasPendentes,
      totalSaidasEstimado,
      resultadoMensalEstimado,
      saldoFinalEstimado: resultadoMensalEstimado,
      saldoAcumuladoFinalEstimado,
    },
    padroesEntradas,
    padroesSaidas,
    padroesExtratoCartao,
    periodoAtual: atualResumo,
    entradasAtuais,
    pendentesAtual,
    despesasDetalhadasAtual,
  };
}

function renderHomeAiInsights(data, ctx = null) {
  const container = document.getElementById('ai-home-insights');
  if (!container) return;

  const badgeLabels = {
    critica: 'Crítica',
    aviso: 'Aviso',
    sugestao: 'Sugestão',
  };

  const fmt = (v) => (typeof formatBRL === 'function' ? formatBRL(v) : `R$ ${Number(v || 0).toFixed(2)}`);
  const periodLabel = ctx?.periodLabel || formatInsightsPeriodLabel(ctx?.currentPeriod || '');
  const baseCount = ctx?.projecao12Meses?.mesesBaseCount || 0;
  const forecast = ctx?.previsaoPeriodoAtual;

  const forecastGridHtml = forecast
    ? `<div class="ai-forecast-grid">
        <div class="ai-forecast-cell">
          <small>Entradas (${escapeAiHtml(periodLabel)})</small>
          <strong class="income-text">${escapeAiHtml(fmt(forecast.totalEntradasEstimado))}</strong>
          <span>A receber: ${escapeAiHtml(fmt(forecast.entradasPrevistasRestantes))}</span>
        </div>
        <div class="ai-forecast-cell">
          <small>Saídas (${escapeAiHtml(periodLabel)})</small>
          <strong class="expense-text">${escapeAiHtml(fmt(forecast.totalSaidasEstimado))}</strong>
          <span>A pagar: ${escapeAiHtml(fmt(forecast.saidasPendentes))}</span>
        </div>
        <div class="ai-forecast-cell">
          <small>Saldo final est.</small>
          <strong class="${(forecast.saldoAcumuladoFinalEstimado ?? forecast.saldoFinalEstimado) >= 0 ? 'income-text' : 'expense-text'}">${escapeAiHtml(fmt(forecast.saldoAcumuladoFinalEstimado ?? forecast.saldoFinalEstimado))}</strong>
          <span>Mês: ${escapeAiHtml(fmt(forecast.resultadoMensalEstimado ?? forecast.saldoFinalEstimado))}</span>
        </div>
      </div>`
    : '';

  const headerLabel = baseCount > 0
    ? `Projeção mensal (${periodLabel} • base ${baseCount} ${baseCount === 1 ? 'mês' : 'meses'})`
    : `Projeção mensal (${periodLabel})`;

  const projectionHtml = (data?.resumoProjecao || forecastGridHtml)
    ? `<div class="ai-insights-projection">
        <div class="ai-insights-proj-title"><strong>${escapeAiHtml(headerLabel)}</strong></div>
        ${forecastGridHtml}
        ${data?.resumoProjecao ? `<div class="ai-insights-proj-text">${renderAiMarkdown(data.resumoProjecao)}</div>` : ''}
      </div>`
    : '';

  const rawMessages = Array.isArray(data?.mensagens) ? data.mensagens : [];
  const normalizeType = (t) => {
    const raw = String(t || 'sugestao').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return raw === 'critica' || raw === 'aviso' || raw === 'sugestao' ? raw : 'sugestao';
  };
  const emptyFallbacks = {
    critica: { tipo: 'critica', titulo: 'Sem críticas no período', texto: 'Não há críticas identificadas para o período analisado.' },
    aviso: { tipo: 'aviso', titulo: 'Sem avisos no período', texto: 'Não há avisos relevantes identificados para o período analisado.' },
    sugestao: { tipo: 'sugestao', titulo: 'Sem sugestões no período', texto: 'Não há sugestões adicionais necessárias para o período analisado.' },
  };
  const byType = { critica: [], aviso: [], sugestao: [] };
  for (const m of rawMessages) {
    const safeType = normalizeType(m?.tipo);
    if (byType[safeType].length < 2) {
      byType[safeType].push({ ...m, tipo: safeType });
    }
  }
  const messages = ['critica', 'aviso', 'sugestao'].flatMap((type) =>
    byType[type].length > 0 ? byType[type] : [emptyFallbacks[type]]
  );
  const listHtml = messages.length > 0
    ? `<div class="ai-insights-list">${messages.map((m) => {
        const safeType = m.tipo;
        const label = badgeLabels[safeType] || 'Sugestão';
        const titleHtml = m?.titulo ? `<strong>${escapeAiHtml(m.titulo)}</strong>` : '';
        return `
          <div class="ai-insight-item is-${safeType}">
            <div class="ai-insight-item-head">
              <span class="ai-insight-badge is-${safeType}">${label}</span>
              ${titleHtml}
            </div>
            <div class="ai-insight-item-body">${renderAiMarkdown(m?.texto || '')}</div>
          </div>
        `;
      }).join('')}</div>`
    : '<p class="ai-insights-placeholder">Nenhuma observação gerada para este período.</p>';

  container.innerHTML = `${projectionHtml}${listHtml}`;
}

async function refreshHomeAiInsights(forceRefresh = false) {
  const container = document.getElementById('ai-home-insights');
  const refreshBtn = document.getElementById('ai-home-refresh-btn');
  if (!container) return;

  if (!Array.isArray(transactions) || transactions.length === 0) {
    container.innerHTML = '<p class="ai-insights-placeholder">Adicione transações para que o assistente analise seus últimos 12 meses e gere projeções.</p>';
    return;
  }

  const ctx = buildHomeInsightsContext();
  const weekKey = getHomeAiWeekKey();
  if (!forceRefresh && lastHomeAiData && lastHomeAiWeekKey === weekKey) {
    renderHomeAiInsights(lastHomeAiData, ctx);
    return;
  }

  if (!forceRefresh) {
    try {
      const cachedRaw = localStorage.getItem(getHomeAiStorageKey());
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached?.weekKey === weekKey && cached?.data) {
          lastHomeAiWeekKey = weekKey;
          lastHomeAiData = cached.data;
          renderHomeAiInsights(cached.data, ctx);
          return;
        }
        localStorage.removeItem(getHomeAiStorageKey());
      }
    } catch (_) {}
  } else {
    lastHomeAiWeekKey = '';
    lastHomeAiData = null;
    try {
      localStorage.removeItem(getHomeAiStorageKey());
    } catch (_) {}
  }

  if (homeAiInsightsLoading) return;
  homeAiInsightsLoading = true;
  if (refreshBtn) refreshBtn.disabled = true;
  container.innerHTML = '<p class="ai-insights-placeholder">Analisando os últimos 12 meses e o período atual...</p>';

  const systemPrompt = `Você é um consultor financeiro pessoal direto e prático.
Analise os dados financeiros do usuário em JSON (janela de até 15 meses: mês atual + 11 anteriores + até 3 futuros):
- "dataHoje", "periodLabel", "saldoAnterior" (saldo acumulado vindo de meses anteriores) e "saldoAtual" (saldo acumulado real hoje, mantido na virada do mês — idêntico ao card "Saldo atual" do app).
- "historico12Meses": até 11 meses anteriores com receitas/despesas realizadas (por data de pagamento/caixa), previstas (por competência), "despesasFixas" vs "despesasPontuais", "resultadoMensalRealizado" e "saldoAcumulado".
- "proximos3Meses": previsão dos próximos 3 meses futuros (incluindo "despesasJaPagasAntecipado" e "despesasPendentesFuturas").
- "pagamentosAntecipadosJanela" e "recebimentosAntecipadosJanela": débitos ou receitas com vencimento futuro pagos/recebidos antecipadamente dentro da janela de 15 meses (mostra "periodoCompetencia", "periodoCaixa", "dataPagamento" e "valorPago" para explicar exatamente de onde veio ou para onde saiu o dinheiro do saldo).
- "projecao12Meses": média mensal projetada (base meses anteriores) separando "despesasFixasProjetadas" e "despesasPontuaisProjetadas", além de "mediaDespesasUltimos3Meses".
- "previsaoPeriodoAtual": previsão consolidada com "saldoAnterior", "saldoAtual", "entradasJaRealizadas" (caixa do mês), "entradasPrevistasRestantes", "saidasJaPagas" (caixa do mês, incluindo pagamentos antecipados de meses futuros), "saidasPendentesMes", "saidasPendentesAnteriores", "saidasPendentes", "resultadoMensalEstimado" (receita - despesa do mês) e "saldoAcumuladoFinalEstimado" (saldo total real ao fim do mês após pendências).
- "padroesEntradas" e "padroesSaidas": histórico de entradas e saídas recorrentes com "diaTipicoRecebimentoOuPagamento" e valor médio.
- "padroesExtratoCartao", "entradasAtuais", "pendentesAtual" (incluindo "atrasado": true para débitos não pagos de meses anteriores) e "despesasDetalhadasAtual" (incluindo "pagamentoAntecipado", "periodoCompetencia", "periodoCaixa", "diaFechamento", "dataVencimento", "dataPagamento", "obs" e "extratoCartao").

OBJETIVO DA ANÁLISE:
1. NUNCA confunda o **resultado mensal** ("resultadoMensalEstimado") com o **saldo acumulado real** ("saldoAtual" / "saldoAcumuladoFinalEstimado"). Se o usuário tem saldo acumulado alto (ex: reserva de dezenas de milhares), NÃO diga que ele está "sem dinheiro" ou "vai quebrar/ficar sem saldo para pagar a fatura"; diga com precisão se o **mês** fecha no azul ou no vermelho (superávit/déficit mensal) e qual será o **saldo acumulado final**.
2. Quando houver pagamentos ou recebimentos antecipados em "pagamentosAntecipadosJanela", "recebimentosAntecipadosJanela", "despesasDetalhadasAtual" ("pagamentoAntecipado": true) ou "entradasAtuais" ("recebimentoAntecipado": true), explique que o valor já entrou ou saiu do saldo no mês efetivo ("periodoCaixa" / "dataPagamento") referente à competência futura ("periodoCompetencia").
3. Destaque eventuais débitos atrasados de meses anteriores ("atrasado": true em "pendentesAtual") e o impacto dos "proximos3Meses".
4. Quando uma entrada pendente em "entradasAtuais" estiver com valor 0, use "padroesEntradas" para estimar valor e dia real de recebimento. Quando uma despesa em "pendentesAtual" ou "despesasDetalhadasAtual" estiver com "valorEmAberto": true, use "padroesSaidas" para estimar e lembre o usuário de atualizar quando o boleto chegar.
5. Considere "diaFechamento" e "dataVencimento" das faturas e cite compras/parcelas específicas de "extratoCartao" quando relevantes. Em faturas de cartão, "valorPrevisto"/"valorOriginal" representa o total real de compras, "valorPago" inclui depósitos/abatimentos já feitos no extrato e "valorRestante" é o saldo devedor (faturas com "valorRestante": 0 são quitadas automaticamente no vencimento).

REGRAS DE RESPOSTA (JSON ESTRITO):
Retorne APENAS um JSON válido com:
{
  "resumoProjecao": "1 frase curta resumindo o cenário real com **negrito** nos valores principais (saldo acumulado estimado, resultado do mês e médias fixa/pontual).",
  "mensagens": [
    {
      "tipo": "critica" | "aviso" | "sugestao",
      "titulo": "Título curto (2 a 5 palavras)",
      "texto": "1 linha curta de resumo seguida de 2 a 4 tópicos com '- ' separados por \\n, destacando valores em **R$ ...**, datas e itens relevantes em **negrito**. Sem parágrafos longos."
    }
  ]
}
Inclua OBRIGATORIAMENTE os 3 tipos ("critica", "aviso" e "sugestao"), com no mínimo 1 e no máximo 2 mensagens de cada tipo:
- "critica" (1 a 2): apenas para problemas reais de caixa, atraso ou risco imediato (não use para saldo acumulado confortável com déficit mensal pontual). Se não houver nada a criticar, retorne 1 card de "critica" informando que não há críticas no período analisado.
- "aviso" (1 a 2): para fatos/alertas relevantes (ex.: gastos acima da média, impacto de pagamento antecipado no caixa, vencimentos próximos). Se não houver nada a avisar, retorne 1 card de "aviso" informando que não há avisos no período analisado.
- "sugestao" (1 a 2): OBRIGATÓRIO conter uma recomendação prática e acionável (o que o usuário deve fazer, ajustar, reservar ou revisar nos próximos dias/meses) — NUNCA use "sugestao" apenas para relatar algo que já aconteceu sem propor uma ação. Se não houver nada a sugerir, retorne 1 card de "sugestao" informando que não há sugestões no período analisado.
Seja específico aos números e datas fornecidos e priorize leitura rápida com tópicos curtos.`;

  try {
    const { parsed } = await requestGeminiJson({
      systemPrompt,
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(ctx) }] }],
      onProgress: (status) => {
        container.innerHTML = `<p class="ai-insights-placeholder">Analisando os últimos 12 meses e o período atual...<br><small>${escapeAiHtml(status)}</small></p>`;
      },
      temperature: 0.3,
    });

    lastHomeAiWeekKey = weekKey;
    lastHomeAiData = parsed;
    try {
      localStorage.setItem(
        getHomeAiStorageKey(),
        JSON.stringify({
          weekKey,
          generatedAt: new Date().toISOString(),
          fingerprint: ctx.fingerprint,
          data: parsed,
        })
      );
    } catch (_) {}

    renderHomeAiInsights(parsed, ctx);
  } catch (err) {
    const fmt = (v) => (typeof formatBRL === 'function' ? formatBRL(v) : `R$ ${Number(v || 0).toFixed(2)}`);
    const fallbackProjection = `Média (base ${ctx.projecao12Meses.mesesBaseCount || 1}m): Entradas ${fmt(ctx.projecao12Meses.receitasProjetadas)} • Saídas ${fmt(ctx.projecao12Meses.despesasProjetadas)} (Fixas ${fmt(ctx.projecao12Meses.despesasFixasProjetadas)} + Pontuais ${fmt(ctx.projecao12Meses.despesasPontuaisProjetadas)}).`;
    renderHomeAiInsights({ resumoProjecao: fallbackProjection, mensagens: [] }, ctx);
    const errP = document.createElement('p');
    errP.className = 'ai-insights-placeholder';
    errP.textContent = err.message || 'Não foi possível gerar a análise da IA agora.';
    container.appendChild(errP);
  } finally {
    homeAiInsightsLoading = false;
    if (refreshBtn) refreshBtn.disabled = false;
  }
}

window.refreshHomeAiInsights = refreshHomeAiInsights;

document.addEventListener('DOMContentLoaded', () => {
  initApiKeyModal();
  const refreshBtn = document.getElementById('ai-home-refresh-btn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => refreshHomeAiInsights(true));
  }
});
