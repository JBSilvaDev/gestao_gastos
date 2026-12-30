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
  document.getElementById('topbar-total-income').textContent = totalIncomeEl.textContent;
  document.getElementById('topbar-total-expense').textContent = totalExpenseEl.textContent;
  document.getElementById('topbar-total-balance').textContent = totalBalanceEl.textContent;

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

