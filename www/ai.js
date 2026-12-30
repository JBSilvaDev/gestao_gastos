async function updateAiTabVisibility() {
  const aiBtn = document.getElementById('nav-btn-ai');
  if (!aiBtn) return;
  try {
    const keys = await fetchUserApiKeys();
    aiBtn.classList.toggle('hidden', !keys || keys.length === 0);
  } catch (_) {
    aiBtn.classList.add('hidden');
  }
  if (typeof window.updateNavIndicator === 'function') {
    requestAnimationFrame(() => window.updateNavIndicator());
  }
}
// Módulo de Inteligência Artificial (Gemini) com fallback de chaves e modelos
const AI_KEYS_SHEET = 'API_Keys';

const AI_MODELS = [
  { id: 'gemini-helium', label: 'Gemini Helium', role: 'Velocidade e Eficiência' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', role: 'Raciocínio Avançado' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', role: 'Assistente Conversacional' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', role: 'Análises' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', role: 'Categorização e Parsing Estruturado' },
];

const AI_PREFERRED_MODEL_STORAGE_KEY = 'gg_ai_preferred_model_id';
const AI_PREFERRED_API_KEY_FP_STORAGE_KEY = 'gg_ai_preferred_api_key_fp';

function getApiKeyFingerprint(apiKey) {
  const s = String(apiKey || '').trim();
  if (!s) return '';
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

let lastSuccessfulModelId = (() => {
  try {
    return localStorage.getItem(AI_PREFERRED_MODEL_STORAGE_KEY) || '';
  } catch (_) {
    return '';
  }
})();
let lastSuccessfulApiKeyFp = (() => {
  try {
    return localStorage.getItem(AI_PREFERRED_API_KEY_FP_STORAGE_KEY) || '';
  } catch (_) {
    return '';
  }
})();

function getOrderedAiModels() {
  const startIdx = AI_MODELS.findIndex((m) => m.id === lastSuccessfulModelId);
  if (startIdx <= 0) return [...AI_MODELS];
  return [...AI_MODELS.slice(startIdx), ...AI_MODELS.slice(0, startIdx)];
}

function getOrderedApiKeys(apiKeys) {
  if (!Array.isArray(apiKeys) || apiKeys.length <= 1 || !lastSuccessfulApiKeyFp) {
    return Array.isArray(apiKeys) ? [...apiKeys] : [];
  }
  const startIdx = apiKeys.findIndex((k) => getApiKeyFingerprint(k) === lastSuccessfulApiKeyFp);
  if (startIdx <= 0) return [...apiKeys];
  return [...apiKeys.slice(startIdx), ...apiKeys.slice(0, startIdx)];
}

const AI_CHAT_STORAGE_PREFIX = 'gg_ai_chat_v1';
const AI_MAX_STORED_DISPLAY_MSGS = 100;
const AI_CONTEXT_HISTORY_LIMIT = 5;
const AI_CHAT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias corridos

let aiChatHistory = [];
let aiDisplayMessages = [];
let aiIsProcessing = false;
let activeAiAudioPlayer = null;
let aiActiveAbortController = null;
let aiRetryTurnHandler = null;

function createAiCancelledError() {
  const err = new Error('Processamento interrompido pelo usuário.');
  err.name = 'AiCancelledError';
  err.isAiCancelled = true;
  return err;
}

function getAiChatStorageKey() {
  const email = (localStorage.getItem(typeof STORAGE_EMAIL_KEY !== 'undefined' ? STORAGE_EMAIL_KEY : 'gg_user_email') || '')
    .trim()
    .toLowerCase();
  return email && email !== 'conectado' ? `${AI_CHAT_STORAGE_PREFIX}_${email}` : AI_CHAT_STORAGE_PREFIX;
}

function pruneExpiredAiChat(now = Date.now()) {
  const cutoff = now - AI_CHAT_TTL_MS;
  let changed = false;

  const normalizeAndFilter = (list) => {
    if (!Array.isArray(list)) return [];
    const next = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') {
        changed = true;
        continue;
      }
      if (typeof item.createdAt !== 'number' || !Number.isFinite(item.createdAt)) {
        item.createdAt = now;
        changed = true;
      }
      if (item.createdAt >= cutoff) {
        next.push(item);
      } else {
        changed = true;
      }
    }
    return next;
  };

  aiChatHistory = normalizeAndFilter(aiChatHistory);
  aiDisplayMessages = normalizeAndFilter(aiDisplayMessages);
  return changed;
}

function saveAiChatToStorage() {
  pruneExpiredAiChat();
  const key = getAiChatStorageKey();
  const history = aiChatHistory.slice(-AI_CONTEXT_HISTORY_LIMIT);
  const messages = aiDisplayMessages.slice(-AI_MAX_STORED_DISPLAY_MSGS).map((m) => ({ ...m }));

  try {
    if (history.length === 0 && messages.length === 0) {
      localStorage.removeItem(key);
      return;
    }
    localStorage.setItem(key, JSON.stringify({ history, messages }));
  } catch (err) {
    // Se exceder a cota do localStorage (ex: muitos áudios), remove áudios mais antigos primeiro
    try {
      for (let i = 0; i < messages.length; i++) {
        if (messages[i].audio) {
          delete messages[i].audio;
          try {
            localStorage.setItem(key, JSON.stringify({ history, messages }));
            return;
          } catch (_) {}
        }
      }
      while (messages.length > 1) {
        messages.shift();
        try {
          localStorage.setItem(key, JSON.stringify({ history, messages }));
          return;
        } catch (_) {}
      }
    } catch (_) {}
    console.warn('[AI] Não foi possível salvar histórico no localStorage:', err);
  }
}

function clearAiChatStorage() {
  if (activeAiAudioPlayer) {
    try { activeAiAudioPlayer.pause(); } catch (_) {}
    activeAiAudioPlayer = null;
  }
  aiChatHistory = [];
  aiDisplayMessages = [];
  try {
    localStorage.removeItem(getAiChatStorageKey());
  } catch (_) {}
}

function formatAiMsgTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function loadAiChatFromStorage() {
  try {
    const raw = localStorage.getItem(getAiChatStorageKey());
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    aiChatHistory = Array.isArray(parsed?.history) ? parsed.history.slice(-AI_CONTEXT_HISTORY_LIMIT) : [];
    aiDisplayMessages = Array.isArray(parsed?.messages) ? parsed.messages.slice(-AI_MAX_STORED_DISPLAY_MSGS) : [];

    const prunedOrMigrated = pruneExpiredAiChat();
    if (prunedOrMigrated) {
      saveAiChatToStorage();
    }

    const container = document.getElementById('ai-messages');
    if (container && aiDisplayMessages.length > 0) {
      container.innerHTML = '';
      let lastUserEl = null;
      aiDisplayMessages.forEach((msg) => {
        const el = appendAiMessage(msg.text, msg.type || 'bot', false, msg.timestamp || '', msg.audio || null);
        if ((msg.type || 'bot') === 'user') {
          lastUserEl = el;
        }
      });

      const lastMsg = aiDisplayMessages[aiDisplayMessages.length - 1];
      if (lastMsg && lastMsg.type === 'user' && typeof aiRetryTurnHandler === 'function') {
        const retryPayload = buildRetryPayloadFromDisplayMsg(lastMsg, lastUserEl);
        if (retryPayload) {
          const retryEl = appendAiMessage('Esta mensagem ainda não foi respondida.', 'bot', false);
          if (retryEl) retryEl.classList.add('ai-msg-unanswered-hint');
          attachAiRetryButton(retryEl, retryPayload);
        }
      }
      return true;
    }
  } catch (err) {
    console.warn('[AI] Não foi possível restaurar histórico do localStorage:', err);
  }
  return false;
}

function resetAiChat() {
  clearAiChatStorage();
  const container = document.getElementById('ai-messages');
  if (container) {
    container.innerHTML = '';
    appendAiMessage('Olá! Sou seu assistente financeiro. Posso analisar seus gastos, registrar novos lançamentos ou atualizar itens existentes.', 'bot', false, formatAiMsgTimestamp());
  }
}

async function fetchUserApiKeys() {
  const loggedEmail = (localStorage.getItem(STORAGE_EMAIL_KEY) || '').trim().toLowerCase();
  if (!loggedEmail || loggedEmail === 'conectado') {
    throw new Error('E-mail do usuário não identificado para buscar chaves de API.');
  }

  const range = encodeURIComponent(`${AI_KEYS_SHEET}!A2:B`);
  const data = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}`
  );

  const rows = data.values || [];
  const keys = [];
  for (const row of rows) {
    const email = (row[0] || '').trim().toLowerCase();
    const key = (row[1] || '').trim();
    if (email === loggedEmail && key) {
      keys.push(key);
    }
  }

  if (keys.length === 0) {
    throw new Error(`Nenhuma chave de API encontrada na aba "${AI_KEYS_SHEET}" para ${loggedEmail}.`);
  }
  return keys;
}

function shiftAnoMes(anoMes, deltaMonths) {
  const match = String(anoMes || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return '';
  const d = new Date(Number(match[1]), Number(match[2]) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function buildSpreadsheetContext() {
  const activeTxs = Array.isArray(transactions) ? transactions : [];
  const categories = [...new Set(activeTxs.map((t) => t.category).filter(Boolean))];
  const getAnoMes = (t) => (typeof getTxAnoMes === 'function' ? getTxAnoMes(t) : t.anoMes);
  const getCashflowAnoMes = (t) =>
    typeof getTxCashflowAnoMes === 'function' ? getTxCashflowAnoMes(t) : getAnoMes(t);

  const realCurrentPeriod = typeof getCurrentAnoMes === 'function'
    ? getCurrentAnoMes()
    : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const minWindowPeriod = shiftAnoMes(realCurrentPeriod, -11);
  const maxWindowPeriod = shiftAnoMes(realCurrentPeriod, 3);

  const periods = [...new Set(activeTxs.flatMap((t) => [getAnoMes(t), getCashflowAnoMes(t)]).filter(Boolean))]
    .sort()
    .reverse();

  const currentPeriod = typeof selectedPeriod !== 'undefined' && selectedPeriod && selectedPeriod !== 'Todos'
    ? selectedPeriod
    : realCurrentPeriod;

  const isIn15MonthWindow = (p) => Boolean(p && p >= minWindowPeriod && p <= maxWindowPeriod);

  const resumoPorPeriodo = [...periods]
    .filter((p) => isIn15MonthWindow(p) || p === currentPeriod)
    .sort()
    .map((p) => {
      const competenceItems = activeTxs.filter((t) => getAnoMes(t) === p);
      const cashflowItems = activeTxs.filter((t) => getCashflowAnoMes(t) === p);
      const receitas = cashflowItems
        .filter((t) => t.type === 'Receita')
        .reduce((s, t) => s + (t.realizedAmount ?? 0), 0);
      const despesas = cashflowItems
        .filter((t) => t.type === 'Despesa')
        .reduce((s, t) => s + (t.realizedAmount ?? 0), 0);
      const cumulativeItems = activeTxs.filter((t) => {
        const cp = getCashflowAnoMes(t);
        return Boolean(cp && cp <= p);
      });
      const saldoAcumulado = cumulativeItems.reduce(
        (s, t) => s + (t.type === 'Receita' ? (t.realizedAmount ?? 0) : -(t.realizedAmount ?? 0)),
        0
      );
      return {
        periodo: p,
        qtd: competenceItems.length,
        receitas: Number(receitas.toFixed(2)),
        despesas: Number(despesas.toFixed(2)),
        saldoAcumulado: Number(saldoAcumulado.toFixed(2)),
      };
    })
    .reverse();

  const scopedTxs = activeTxs.filter((t) => {
    const p = getAnoMes(t);
    const cp = getCashflowAnoMes(t);
    return (
      isIn15MonthWindow(p) ||
      isIn15MonthWindow(cp) ||
      (selectedPeriod !== 'Todos' && (p === currentPeriod || cp === currentPeriod))
    );
  });

  const getExtractSummary = (t) => {
    if (!t?.uuid || typeof cardItemsByParentUuid !== 'object' || !cardItemsByParentUuid) return [];
    const list = cardItemsByParentUuid[t.uuid];
    return Array.isArray(list)
      ? list.map((item) => ({
          data: item.date,
          desc: item.desc,
          valor: item.amount,
          recorrente: Boolean(item.recorrente),
          qtdRecorrencia: item.qtdRecorrencia || 0,
          fechamento: item.fechamento || 0,
        }))
      : [];
  };

  const compactTxs = scopedTxs.map((t) => {
    const periodo = getAnoMes(t);
    const periodoCaixa = getCashflowAnoMes(t);
    return {
      rowIndex: t.rowIndex,
      mesReferencia: t.mesReferencia || '',
      ano: t.ano || '',
      periodo,
      periodoCaixa,
      vencimento: t.date,
      tipo: t.type,
      categoria: t.category,
      descricao: t.desc,
      valorOriginal: t.valOrig,
      valorFinal: t.valFinal,
      valorRealizado: Number((t.realizedAmount ?? 0).toFixed(2)),
      diferenca: calcAiDiferenca(t.valOrig, t.valFinal),
      valor: t.amount,
      status: t.status || 'Pendente',
      obs: t.obs || '',
      itensExtrato: getExtractSummary(t),
      fixo: Boolean(t.gastoFixo),
      recorrente: Boolean(t.recorrencia),
      dataPagamento: t.dataPagamento || '',
    };
  });

  const isSettled = (status) => {
    if (typeof isResolvedStatus === 'function') return isResolvedStatus(status);
    const s = String(status || '').trim().toLowerCase();
    return s !== '' && s !== 'pendente';
  };
  const despesasPendentes = activeTxs
    .filter((t) => t.ativo && t.type === 'Despesa' && !isSettled(t.status))
    .map((t) => ({
      rowIndex: t.rowIndex,
      mesReferencia: t.mesReferencia || '',
      ano: t.ano || '',
      periodo: getAnoMes(t),
      vencimento: t.date,
      categoria: t.category,
      descricao: t.desc,
      valorOriginal: t.valOrig,
      valorFinal: t.valFinal,
      diferenca: calcAiDiferenca(t.valOrig, t.valFinal),
      valor: t.amount,
      status: t.status || 'Pendente',
      obs: t.obs || '',
      itensExtrato: getExtractSummary(t),
    }));

  const receitasPendentes = activeTxs
    .filter((t) => t.ativo && t.type === 'Receita' && !isSettled(t.status))
    .map((t) => ({
      rowIndex: t.rowIndex,
      mesReferencia: t.mesReferencia || '',
      ano: t.ano || '',
      periodo: getAnoMes(t),
      vencimento: t.date,
      categoria: t.category,
      descricao: t.desc,
      valorOriginal: t.valOrig,
      valorFinal: t.valFinal,
      diferenca: calcAiDiferenca(t.valOrig, t.valFinal),
      valor: t.amount,
      status: t.status || 'Pendente',
      obs: t.obs || '',
    }));

  const dataAtual = typeof getLocalIsoDate === 'function'
    ? getLocalIsoDate()
    : new Date().toLocaleDateString('sv-SE');

  const saldoAtual = Number(
    activeTxs
      .filter((t) => {
        const cp = getCashflowAnoMes(t);
        return Boolean(cp && cp <= currentPeriod);
      })
      .reduce((s, t) => s + (t.type === 'Receita' ? (t.realizedAmount ?? 0) : -(t.realizedAmount ?? 0)), 0)
      .toFixed(2)
  );

  return {
    dataAtual,
    mesAtual: realCurrentPeriod,
    janelaHistorico: { inicio: minWindowPeriod, fim: maxWindowPeriod, totalMeses: 15 },
    periodoSelecionado: typeof selectedPeriod !== 'undefined' ? selectedPeriod : '',
    periodoDetalhado: currentPeriod,
    saldoAtual,
    totalRegistros: activeTxs.length,
    registrosNaJanela: compactTxs.length,
    categoriasExistentes: categories,
    resumoPorPeriodo,
    despesasPendentes,
    receitasPendentes,
    lancamentos: compactTxs,
  };
}

function buildSystemPrompt(context) {
  return `Você é o assistente financeiro inteligente do app Inteligência de Bolso.
Você tem acesso 100% ao banco de dados (planilha Google Sheets) abaixo, considerando descrição, observação, períodos, status, fixo, recorrência e anotações em geral.

CONTEXTO ATUAL DA PLANILHA (JSON):
${JSON.stringify(context)}

SUAS CAPACIDADES (SOB DEMANDA DO USUÁRIO):
1. Inserir novos registros na planilha.
2. Alterar dados existentes na planilha (usando o rowIndex exato do registro).
3. Desativar um item (usando o rowIndex exato do registro).
4. Tirar dúvidas financeiras com base nos dados reais.
5. Sugerir ações financeiras práticas com base nos gastos, receitas, recorrências e pendências do usuário.

REGRAS DE RESPOSTA:
Responda SEMPRE em JSON válido (sem markdown \`\`\`json) com a seguinte estrutura:
{
  "reply": "Sua resposta em português, clara, natural e objetiva para o usuário. IMPORTANTE: se a entrada for um áudio, NUNCA inclua a transcrição ou repetição do que foi falado no áudio dentro de \"reply\".",
  "transcript": "Opcional: se a entrada for um áudio, coloque aqui apenas a transcrição literal do que foi falado em português.",
  "actions": [
    // Opcional: inclua apenas se o usuário pediu para inserir, alterar ou desativar algo.
    // Para INSERIR (para cartão novo com 1 ou vários itens de extrato, use "items": [{ "date": "DD/MM/YYYY", "desc": "...", "amount": 45.50, "recorrente": false, "qtdRecorrencia": 0 }]):
    // { "type": "insert", "data": { "date": "DD/MM/YYYY", "anoMes": "YYYY-MM", "type": "Despesa" | "Receita", "category": "...", "desc": "...", "amount": 123.45, "status": "Pago" | "Recebido" | "Pendente", "obs": "...", "gastoFixo": false, "recorrencia": false, "parcelas": 0, "isCreditCard": false, "items": [] } }
    // Para SOMAR gasto ou ABATER depósito/entrada/pagamento antecipado em cartão de crédito existente (mantém o total real das compras em Valor_Original, registra depósitos/abatimentos em Valor_Final e cria item filho no extrato do cartão):
    // { "type": "add_to_existing", "rowIndex": 12, "addAmount": 45.50, "obsEntry": "Almoço", "date": "DD/MM/YYYY", "isEntry": false, "recorrente": false, "qtdRecorrencia": 0 } (use "isEntry": true quando for depósito, pagamento antecipado, estorno ou abatimento na fatura; use "recorrente": true e "qtdRecorrencia": 0 para assinatura contínua, ou "qtdRecorrencia": N >= 2 para compra parcelada em N vezes)
    // Para ALTERAR (use "paidAmount" ou "valFinal" para pagamento parcial/valor final pago diferente do original; use "parcelas": N >= 2 para converter/atualizar série parcelada e propagar alterações às parcelas seguintes; use "clearObs": true para limpar observações):
    // { "type": "update", "rowIndex": 12, "data": { "date": "...", "anoMes": "YYYY-MM", "type": "...", "category": "...", "desc": "...", "amount": 123.45, "paidAmount": 0, "status": "...", "obs": "...", "clearObs": false, "gastoFixo": false, "recorrencia": false, "parcelas": 0 } }
    // Para DESATIVAR:
    // { "type": "deactivate", "rowIndex": 12 }
  ]
}

REGRAS DA BASE DE DADOS ATUAL:
- "lancamentos" contém os registros da janela de 15 meses (mês atual + 11 meses anteriores + até 3 meses futuros, além de eventuais pagamentos antecipados realizados dentro dessa janela).
- "despesasPendentes" e "receitasPendentes" contêm todas as despesas e receitas ainda não resolvidas (incluindo meses anteriores fora da janela).
- Saldo acumulado e pagamentos antecipados: o saldo do app é mantido na virada do mês ("saldoAtual" e "saldoAcumulado" em "resumoPorPeriodo"). Quando um débito com vencimento futuro ("periodo" futuro) é pago antes ("dataPagamento" / "periodoCaixa" no mês atual ou anterior), o valor já é descontado do saldo em "periodoCaixa" — use "periodoCaixa", "dataPagamento" e "valorRealizado" para explicar para onde foi o dinheiro.
- "date" representa o **Vencimento** (para Despesa) ou data prevista de **Recebimento** (para Receita), no formato "DD/MM/YYYY".
- "anoMes" ("YYYY-MM", opcional) define a competência ("Mes_Referencia" + "Ano"). Se o usuário pedir um lançamento para o mês atual/filtrado ("periodoSelecionado") mas com vencimento em outro mês (ex: conta de dezembro que vence em 05/01), informe "anoMes" do mês de competência e "date" com o vencimento; se não houver divergência, pode omitir "anoMes" (ou alinhar ao mês de "date").
- Parcelamento sob demanda para lançamentos gerais (não cartão): quando o usuário pedir para registrar uma Despesa ou Receita parcelada em N vezes ("parcelas": N, de 2 a 120), use "parcelas": N em "insert" (com "amount" igual ao valor de UMA parcela). O sistema cria automaticamente as parcelas "(1/N)", "(2/N)"... apenas para os meses já existentes na planilha (gravando "recorrencia": true até N-1 e false na última), e as próximas serão criadas automaticamente na virada de cada mês.
- Atualização de série parcelada em "update": ao enviar "parcelas": N (>= 2) em "update" (para converter um item existente em parcelado, alterar o valor/categoria/descrição/fixo ou mudar a quantidade de parcelas), o sistema atualiza o item selecionado para "(X/N)" e propaga automaticamente as alterações (Vencimento, Categoria, Descrição, Valor, Fixo, Recorrência e Observação) para todas as parcelas **seguintes** já existentes na planilha (sem alterar as anteriores), criando parcelas faltantes nos meses futuros já existentes se necessário.
- Flag "gastoFixo" em Receitas e Despesas: além de Despesas, "gastoFixo": true também deve ser usado em **Receitas** quando "recorrencia": true ou "parcelas" >= 2 e o valor for fixo (ex.: salário, consignado), facilitando a quitação direta sem redigitar valor.
- Gestão de Observações ("obs" e "clearObs"): múltiplas observações no mesmo item ficam separadas por " | ". Para limpar todas as observações anteriores de um lançamento, envie "clearObs": true (ou "obs": ""). Para editar ou excluir apenas uma observação específica da lista, envie em "obs" o texto atualizado mantendo apenas as observações que devem permanecer separadas por " | ".
- Replicação e próximo mês de itens com vencimento deslocado: sempre que replicar ou projetar um lançamento existente para o próximo mês (ex: "lança essa conta pro mês que vem"), avance "anoMes" em +1 mês (virando o ano quando passar de Dezembro para Janeiro) E avance "date" (Vencimento) em +1 mês a partir do vencimento atual do item (ex: competência Dezembro/2026 com vencimento 05/01/2027 passa para competência Janeiro/2027 com vencimento 05/02/2027).
- Valores em aberto ("amount": 0): o sistema PERMITE registrar lançamentos com valor 0 quando o usuário ainda não sabe o valor (ex: conta de água/luz fixa sem valor definido ou boleto futuro sem valor). Nunca diga que um item pendente com "valorOriginal": 0 custa "grátis" — trate como valor em aberto / a definir.
- "diferenca" = "valorOriginal - valorFinal" (calculada automaticamente pelo sistema; em despesas pendentes, "valor" é o saldo devedor restante). Em pagamentos parciais de despesa (ex: "paguei 100 da conta de 300"), use "update" com "paidAmount": 100 e "status": "Pendente" (o sistema soma ao "valorFinal" existente). Ao quitar o saldo restante de uma fatura/despesa já abatida parcialmente (ex: fatura de 1000 com 900 já em "valorFinal", usuário paga os 100 finais), use "update" com "status": "Pago" e "paidAmount": 100 (o sistema acumula em "valorFinal" = 1000 sem perder os 900 anteriores). Se o saldo devedor já for 0 (fatura zerada ou 100% abatida por depósitos), use "update" com "status": "Pago" (e "paidAmount": 0 se quiser explicitar); além disso, faturas de cartão com saldo devedor 0 na data de vencimento são quitadas automaticamente pelo app. Se a conta estava com "valorOriginal": 0 e foi paga com valor real agora (ex: "paguei a luz, deu 120"), use "update" com "status": "Pago" e "amount": 120.

REGRAS PARA GASTOS E ABATIMENTOS NO CARTÃO DE CRÉDITO (EXCLUSIVO PARA CARTÃO DE CRÉDITO):
- IMPORTANTE: As regras abaixo (itens filhos no extrato / "items" / "add_to_existing" com "isEntry") aplicam-se EXCLUSIVAMENTE a lançamentos de **Cartão de Crédito**. Lançamentos de outros tipos (despesas comuns, PIX, débito, contas fixas, receitas, pagamentos de outras contas) DEVEM seguir o registro normal diretamente na tabela principal ("Base_Dados") via "insert" ou "update".
- Sempre que o usuário informar um gasto no cartão de crédito (ex: "passei no cartão", "comprei no crédito", "gastei no cartão"):
  1. Se o usuário NÃO informou em qual cartão foi o gasto, NÃO insira nem altere nada ("actions": []) e pergunte em "reply" em qual cartão foi feito o gasto.
  2. Se o usuário informou o cartão, procure em "despesasPendentes" (e "lancamentos") um lançamento pendente (não Pago) correspondente a esse cartão no período adequado.
  3. Se já existir um lançamento não pago para esse cartão: use a ação "add_to_existing" com o "rowIndex" dele, "addAmount" com o valor do novo gasto, "date" (DD/MM/YYYY) e "obsEntry" descrevendo o que foi gasto. Se o usuário colar um extrato com várias compras para um cartão existente, retorne uma ação "add_to_existing" para cada compra do extrato (todas apontando para o mesmo "rowIndex").
  4. Se NÃO existir lançamento não pago para esse cartão: use "insert" com "type": "Despesa", "status": "Pendente", "isCreditCard": true, "desc" com o nome do cartão, "category" adequada (ex: "Cartão de Crédito" ou similar existente), "amount" com a soma total e "items" com a lista de compras [{ "date": "DD/MM/YYYY", "desc": "...", "amount": 45.50 }] (se for só 1 compra, pode usar "items" com 1 item ou "obs" descrevendo o gasto).
- A cada inserção ou soma no cartão, preencha obrigatoriamente "items", "obsEntry" ou "obs" com o que foi gasto.
- Se o usuário colar um extrato/fatura de cartão com várias linhas (data, estabelecimento, valor), extraia todos os itens e lance automaticamente no extrato do cartão correspondente (perguntando apenas se não souber qual é o cartão).
- Se o usuário informar assinatura/cobrança recorrente no cartão (ex: Netflix, Vivo, Spotify), preencha "recorrente": true e "qtdRecorrencia": 0 no item do cartão. Se informar compra parcelada em X vezes (ex: "em 3x", "parcelado em 10x"), informe o valor de UMA parcela em "addAmount"/"amount", "recorrente": true e "qtdRecorrencia": X (o sistema lançará automaticamente todas as X parcelas nas faturas corretas e respeitará o dia de fechamento configurado no cartão).
- DEPÓSITO / PAGAMENTO ANTECIPADO / ABATIMENTO / ESTORNO NO CARTÃO: se o usuário informar que fez um depósito no cartão, pagamento antecipado, adiantamento, abatimento ou recebeu estorno em um cartão de crédito, NÃO crie uma nova linha na tabela principal ("insert"). Procure a fatura pendente do cartão em "despesasPendentes" e use "add_to_existing" com o "rowIndex" dela, "isEntry": true, "addAmount" com o valor depositado/abatido, "date" (DD/MM/YYYY) e "obsEntry" descrevendo (ex: "Depósito / Pagamento antecipado"). O sistema gravará como valor negativo no extrato, manterá o total real das compras em "Valor_Original" e somará o depósito em "Valor_Final", reduzindo automaticamente o saldo devedor ("diferenca") sem distorcer a despesa real do cartão.

Se o usuário apenas fizer uma pergunta, pedir uma explicação, tirar dúvidas ou solicitar sugestões/análises, retorne "actions": [] e formate o texto de "reply" em Markdown bem organizado (use títulos ###, negrito **...**, listas com - ou 1., e quebras de linha para facilitar a leitura).
Entenda valores em reais (R$), se é entrada (Receita) ou saída (Despesa), escolha a categoria mais adequada dentre as existentes (ou crie uma coerente se não houver), preencha observações quando relevante, identifique se já foi pago ou está pendente, e se é valor fixo ou recorrente.`;
}

async function requestGeminiJson({ systemPrompt, contents, onProgress = () => {}, temperature = 0.2, abortSignal = null }) {
  if (abortSignal?.aborted) throw createAiCancelledError();
  onProgress('Buscando chaves de API na aba API_Keys...');
  const apiKeys = await fetchUserApiKeys();
  if (abortSignal?.aborted) throw createAiCancelledError();
  const errors = [];

  const orderedModels = getOrderedAiModels();
  const orderedApiKeys = getOrderedApiKeys(apiKeys);
  const totalAttempts = orderedModels.length * orderedApiKeys.length;
  let attempt = 0;

  for (const model of orderedModels) {
    for (let kIdx = 0; kIdx < orderedApiKeys.length; kIdx++) {
      if (abortSignal?.aborted) throw createAiCancelledError();
      attempt += 1;
      const apiKey = orderedApiKeys[kIdx];
      const origKeyNum = apiKeys.indexOf(apiKey) + 1;
      const stepMsg = `${model.label} • ${attempt}/${totalAttempts}`;
      onProgress(stepMsg);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);
      const onExternalAbort = () => controller.abort();
      if (abortSignal) {
        abortSignal.addEventListener('abort', onExternalAbort, { once: true });
      }

      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.id)}:generateContent`;
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: {
              temperature,
              responseMimeType: 'application/json',
            },
          }),
        });
        clearTimeout(timeoutId);
        if (abortSignal) abortSignal.removeEventListener('abort', onExternalAbort);
        if (abortSignal?.aborted) throw createAiCancelledError();

        if (!response.ok) {
          const errText = await response.text().catch(() => '');
          const errMsg = `${model.id} (chave #${origKeyNum}): HTTP ${response.status} ${errText.slice(0, 120)}`;
          console.warn(`[AI] Falha: ${errMsg}`);
          errors.push(errMsg);
          if (response.status === 404) break;
          continue;
        }

        const result = await response.json();
        const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          const errMsg = `${model.id} (chave #${origKeyNum}): resposta vazia`;
          console.warn(`[AI] Falha: ${errMsg}`, result);
          errors.push(errMsg);
          continue;
        }

        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleaned);
        lastSuccessfulModelId = model.id;
        lastSuccessfulApiKeyFp = getApiKeyFingerprint(apiKey);
        try {
          localStorage.setItem(AI_PREFERRED_MODEL_STORAGE_KEY, model.id);
          localStorage.setItem(AI_PREFERRED_API_KEY_FP_STORAGE_KEY, lastSuccessfulApiKeyFp);
        } catch (_) {}
        console.log(`[AI] Sucesso com ${model.label} (chave #${origKeyNum})!`, parsed);
        return { parsed, modelUsed: model.label };
      } catch (err) {
        clearTimeout(timeoutId);
        if (abortSignal) abortSignal.removeEventListener('abort', onExternalAbort);
        if (err?.isAiCancelled || abortSignal?.aborted) {
          throw createAiCancelledError();
        }
        const msg = err.name === 'AbortError' ? 'Timeout (45s)' : err.message;
        const errMsg = `${model.id} (chave #${origKeyNum}): ${msg}`;
        console.warn(`[AI] Erro: ${errMsg}`);
        errors.push(errMsg);
      }
    }
  }

  console.error('[AI] Falha total no fallback:\n' + errors.join('\n'));
  const hasHighDemand = errors.some((e) => e.includes('HTTP 503'));
  const hasAuthError = errors.some((e) => e.includes('HTTP 401') || e.includes('HTTP 403'));

  if (hasHighDemand) {
    throw new Error('Os servidores de IA estão com alta demanda no momento. Tente novamente em alguns instantes.');
  }
  if (hasAuthError) {
    throw new Error('Chave de API inválida ou sem permissão. Verifique a aba API_Keys.');
  }
  throw new Error('Não foi possível obter resposta dos modelos de IA no momento. Tente novamente em alguns instantes.');
}

async function callGeminiWithFallback(userMessage, onProgress = () => {}, audioData = null, abortSignal = null) {
  onProgress(`Montando contexto (${transactions.length} lançamentos)...`);
  const context = buildSpreadsheetContext();
  const systemPrompt = buildSystemPrompt(context);

  const contents = [
    ...aiChatHistory.slice(-AI_CONTEXT_HISTORY_LIMIT).map((msg) => ({
      role: msg.role === 'user' ? 'user' : 'model',
      parts: [{ text: msg.text }],
    })),
    {
      role: 'user',
      parts: audioData
        ? [
            { text: userMessage || 'Transcreva este áudio em português no campo JSON "transcript" (NUNCA inclua a transcrição dentro de "reply"), entenda o contexto financeiro e execute ou responda ao que foi pedido em "reply".' },
            { inlineData: { mimeType: audioData.mimeType, data: audioData.base64 } },
          ]
        : [{ text: userMessage }],
    },
  ];

  return requestGeminiJson({ systemPrompt, contents, onProgress, temperature: 0.2, abortSignal });
}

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

function escapeAiHtml(str) {
  if (typeof escapeHtml === 'function') return escapeHtml(str);
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatAiInlineMarkdown(text) {
  let html = escapeAiHtml(text);
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  return html;
}

function renderAiMarkdown(rawText) {
  const normalized = String(rawText ?? '').replace(/\r\n/g, '\n');
  const codeBlocks = [];
  const withPlaceholders = normalized.replace(/```(?:\w+)?\n?([\s\S]*?)```/g, (_, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${escapeAiHtml(code.replace(/\n$/, ''))}</code></pre>`);
    return `\n@@CODEBLOCK_${idx}@@\n`;
  });

  const lines = withPlaceholders.split('\n');
  const out = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    const codeMatch = line.match(/^@@CODEBLOCK_(\d+)@@$/);
    if (codeMatch) {
      closeLists();
      out.push(codeBlocks[Number(codeMatch[1])] || '');
      continue;
    }

    if (!line) {
      closeLists();
      continue;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      closeLists();
      out.push('<hr />');
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      closeLists();
      const level = Math.min(headingMatch[1].length + 1, 5);
      out.push(`<h${level}>${formatAiInlineMarkdown(headingMatch[2])}</h${level}>`);
      continue;
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) { out.push('<ul>'); inUl = true; }
      out.push(`<li>${formatAiInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) { out.push('<ol>'); inOl = true; }
      out.push(`<li>${formatAiInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    const quoteMatch = line.match(/^>\s+(.+)$/);
    if (quoteMatch) {
      closeLists();
      out.push(`<blockquote>${formatAiInlineMarkdown(quoteMatch[1])}</blockquote>`);
      continue;
    }

    closeLists();
    out.push(`<p>${formatAiInlineMarkdown(line)}</p>`);
  }

  closeLists();
  return out.join('');
}

const AI_AUDIO_PLAY_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.14v14l11-7-11-7z"/></svg>';
const AI_AUDIO_PAUSE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';

function formatAudioDuration(seconds) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function buildAudioWaveformPeaks(seedStr, barCount = 28) {
  const peaks = [];
  const len = seedStr ? seedStr.length : 0;
  let hash = 2166136261;
  for (let i = 0; i < Math.min(len, 240); i++) {
    hash ^= seedStr.charCodeAt((i * 17) % len);
    hash = Math.imul(hash, 16777619);
  }
  for (let i = 0; i < barCount; i++) {
    hash ^= i + 1;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 100) / 100;
    const envelope = Math.sin(((i + 0.5) / barCount) * Math.PI);
    const height = 0.25 + (0.45 * norm + 0.3 * envelope);
    peaks.push(Math.min(1, Math.max(0.22, Number(height.toFixed(2)))));
  }
  return peaks;
}

function createWhatsAppAudioPlayer(audioPayload) {
  const wrapper = document.createElement('div');
  wrapper.className = 'ai-audio-player';

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'ai-audio-play-btn';
  playBtn.setAttribute('aria-label', 'Reproduzir áudio');
  playBtn.innerHTML = AI_AUDIO_PLAY_ICON;

  const trackCol = document.createElement('div');
  trackCol.className = 'ai-audio-track-col';

  const waveform = document.createElement('div');
  waveform.className = 'ai-audio-waveform';
  waveform.setAttribute('role', 'slider');
  waveform.setAttribute('aria-label', 'Progresso do áudio');
  waveform.setAttribute('aria-valuemin', '0');
  waveform.setAttribute('aria-valuemax', '100');
  waveform.setAttribute('aria-valuenow', '0');

  const peaks = buildAudioWaveformPeaks(audioPayload.dataUrl, 28);
  const bars = peaks.map((p) => {
    const bar = document.createElement('span');
    bar.className = 'ai-audio-bar';
    bar.style.height = `${Math.round(p * 100)}%`;
    waveform.appendChild(bar);
    return bar;
  });

  const scrubber = document.createElement('span');
  scrubber.className = 'ai-audio-scrubber';
  scrubber.style.left = '0%';
  waveform.appendChild(scrubber);

  const meta = document.createElement('div');
  meta.className = 'ai-audio-meta';

  const durationEl = document.createElement('span');
  durationEl.className = 'ai-audio-duration';
  let knownDuration = Number(audioPayload.durationSec) > 0 ? Number(audioPayload.durationSec) : 0;
  durationEl.textContent = formatAudioDuration(knownDuration);

  const speedBtn = document.createElement('button');
  speedBtn.type = 'button';
  speedBtn.className = 'ai-audio-speed-btn';
  speedBtn.textContent = '1x';
  speedBtn.title = 'Velocidade de reprodução';

  meta.appendChild(durationEl);
  meta.appendChild(speedBtn);
  trackCol.appendChild(waveform);
  trackCol.appendChild(meta);
  wrapper.appendChild(playBtn);
  wrapper.appendChild(trackCol);

  const audio = new Audio(audioPayload.dataUrl);
  audio.preload = 'metadata';

  const rates = [1, 1.5, 2];
  let rateIdx = 0;

  const updateProgressUi = (ratio, currentSec) => {
    const clamped = Math.min(1, Math.max(0, ratio || 0));
    const activeCount = Math.round(clamped * bars.length);
    bars.forEach((b, idx) => {
      b.classList.toggle('played', idx < activeCount);
    });
    scrubber.style.left = `${(clamped * 100).toFixed(1)}%`;
    waveform.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
    if (currentSec !== null) {
      durationEl.textContent = formatAudioDuration(currentSec);
    }
  };

  const getEffectiveDuration = () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      knownDuration = audio.duration;
      return audio.duration;
    }
    return knownDuration;
  };

  audio.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      knownDuration = audio.duration;
      if (audio.paused && audio.currentTime === 0) {
        durationEl.textContent = formatAudioDuration(knownDuration);
      }
    }
  });

  audio.addEventListener('timeupdate', () => {
    const total = getEffectiveDuration();
    const ratio = total > 0 ? audio.currentTime / total : 0;
    updateProgressUi(ratio, audio.currentTime);
  });

  audio.addEventListener('play', () => {
    if (activeAiAudioPlayer && activeAiAudioPlayer !== audio) {
      activeAiAudioPlayer.pause();
    }
    activeAiAudioPlayer = audio;
    wrapper.classList.add('playing');
    playBtn.innerHTML = AI_AUDIO_PAUSE_ICON;
    playBtn.setAttribute('aria-label', 'Pausar áudio');
  });

  audio.addEventListener('pause', () => {
    wrapper.classList.remove('playing');
    playBtn.innerHTML = AI_AUDIO_PLAY_ICON;
    playBtn.setAttribute('aria-label', 'Reproduzir áudio');
    if (activeAiAudioPlayer === audio) {
      activeAiAudioPlayer = null;
    }
  });

  audio.addEventListener('ended', () => {
    wrapper.classList.remove('playing');
    playBtn.innerHTML = AI_AUDIO_PLAY_ICON;
    playBtn.setAttribute('aria-label', 'Reproduzir áudio');
    updateProgressUi(0, knownDuration);
    if (activeAiAudioPlayer === audio) {
      activeAiAudioPlayer = null;
    }
  });

  audio.addEventListener('error', () => {
    wrapper.classList.remove('playing');
    playBtn.innerHTML = AI_AUDIO_PLAY_ICON;
    durationEl.textContent = 'Erro';
  });

  playBtn.addEventListener('click', () => {
    if (audio.paused) {
      audio.play().catch((err) => {
        console.warn('[AI] Falha ao reproduzir áudio:', err);
      });
    } else {
      audio.pause();
    }
  });

  speedBtn.addEventListener('click', () => {
    rateIdx = (rateIdx + 1) % rates.length;
    const rate = rates[rateIdx];
    audio.playbackRate = rate;
    speedBtn.textContent = `${rate}x`;
  });

  let isSeeking = false;
  const seekAtClientX = (clientX) => {
    const rect = waveform.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const total = getEffectiveDuration();
    if (total > 0) {
      audio.currentTime = ratio * total;
      updateProgressUi(ratio, audio.currentTime);
    }
  };

  waveform.addEventListener('pointerdown', (e) => {
    isSeeking = true;
    waveform.setPointerCapture?.(e.pointerId);
    seekAtClientX(e.clientX);
  });
  waveform.addEventListener('pointermove', (e) => {
    if (isSeeking) seekAtClientX(e.clientX);
  });
  waveform.addEventListener('pointerup', () => {
    isSeeking = false;
  });
  waveform.addEventListener('pointercancel', () => {
    isSeeking = false;
  });

  return wrapper;
}

function buildRetryPayloadFromDisplayMsg(msg, userMsgEl = null) {
  if (!msg || msg.type !== 'user') return null;
  let audioData = null;
  if (msg.audio && typeof msg.audio.dataUrl === 'string' && msg.audio.dataUrl.includes(',')) {
    const [header, base64] = msg.audio.dataUrl.split(',');
    const mimeMatch = header.match(/^data:([^;]+);/i);
    const mimeType = mimeMatch ? mimeMatch[1] : 'audio/webm';
    audioData = {
      mimeType,
      base64,
      dataUrl: msg.audio.dataUrl,
      durationSec: Number(msg.audio.durationSec) > 0 ? Number(msg.audio.durationSec) : 0,
      ...(msg.audio.transcript ? { localTranscript: msg.audio.transcript } : {}),
    };
  }
  const useLocalTranscript = Boolean(
    audioData && audioData.durationSec >= 7 && audioData.localTranscript
  );
  return {
    displayText: msg.text || (audioData ? '🎤 Áudio enviado' : ''),
    promptText: useLocalTranscript ? audioData.localTranscript : (audioData ? '' : (msg.text || '')),
    audioData: useLocalTranscript ? { ...audioData, skipGeminiAudio: true } : audioData,
    userMsgEl,
    userDisplayEntry: msg,
  };
}

function attachAiRetryButton(bubbleEl, retryPayload) {
  if (!bubbleEl || !retryPayload) return;
  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'ai-retry-actions';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ai-retry-btn';
  btn.innerHTML =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path>' +
      '<path d="M3 3v5h5"></path>' +
    '</svg>' +
    '<span>Reenviar</span>';

  btn.addEventListener('click', () => {
    if (aiIsProcessing || typeof aiRetryTurnHandler !== 'function') return;
    if (bubbleEl.isConnected) {
      bubbleEl.remove();
    }
    aiRetryTurnHandler(retryPayload);
  });

  actionsDiv.appendChild(btn);
  bubbleEl.appendChild(actionsDiv);
}

function clearStaleAiRetryButtons() {
  document.querySelectorAll('#ai-messages .ai-retry-actions').forEach((el) => el.remove());
  document.querySelectorAll('#ai-messages .ai-msg-unanswered-hint').forEach((el) => el.remove());
}

function setAiLoadingContent(el, statusText = '') {
  if (!el) return;
  let statusEl = el.querySelector('.ai-msg-status');
  if (!el.querySelector('.ai-typing-indicator')) {
    el.innerHTML =
      '<div class="ai-msg-body ai-typing-indicator" aria-label="Pensando">' +
        '<span class="ai-typing-dot"></span>' +
        '<span class="ai-typing-dot"></span>' +
        '<span class="ai-typing-dot"></span>' +
      '</div>' +
      '<span class="ai-msg-status"></span>';
    statusEl = el.querySelector('.ai-msg-status');
  }
  if (statusEl) {
    statusEl.textContent = statusText;
    statusEl.style.display = statusText ? 'block' : 'none';
  }
}

function setAiMessageContent(el, text, type = 'bot', timestamp = '', audioPayload = null) {
  if (!el) return;
  const timeHtml = timestamp ? `<span class="ai-msg-time">${escapeAiHtml(timestamp)}</span>` : '';
  if (audioPayload && audioPayload.dataUrl) {
    el.classList.add('ai-msg-has-audio');
    const transcriptText = typeof audioPayload.transcript === 'string' ? audioPayload.transcript.trim() : '';
    const transcriptHtml = transcriptText
      ? `<div class="ai-audio-transcript">"${escapeAiHtml(transcriptText)}"</div>`
      : '';
    el.innerHTML = `<div class="ai-msg-body ai-msg-audio-slot"></div>${transcriptHtml}${timeHtml}`;
    const slot = el.querySelector('.ai-msg-audio-slot');
    if (slot) slot.appendChild(createWhatsAppAudioPlayer(audioPayload));
    return;
  }
  const bodyHtml = type === 'bot'
    ? `<div class="ai-msg-body">${renderAiMarkdown(text)}</div>`
    : `<div class="ai-msg-body">${escapeAiHtml(text)}</div>`;
  el.innerHTML = `${bodyHtml}${timeHtml}`;
}

function appendAiMessage(text, type = 'bot', persist = true, customTimestamp = null, audioPayload = null) {
  const container = document.getElementById('ai-messages');
  if (!container) return null;
  const timestamp = customTimestamp !== null ? customTimestamp : (persist ? formatAiMsgTimestamp() : '');
  const div = document.createElement('div');
  div.className = `ai-msg ai-msg-${type}`;
  setAiMessageContent(div, text, type, timestamp, audioPayload);
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  if (persist) {
    const entry = { text, type, timestamp, createdAt: Date.now() };
    if (audioPayload && audioPayload.dataUrl) {
      entry.audio = audioPayload;
    }
    aiDisplayMessages.push(entry);
    saveAiChatToStorage();
  }
  return div;
}

function initAiChat() {
  const form = document.getElementById('ai-chat-form');
  const input = document.getElementById('ai-chat-input');
  const sendBtn = document.getElementById('ai-send-btn');
  const clearBtn = document.getElementById('ai-clear-btn');
  const badge = document.getElementById('ai-model-badge');

  if (!form || !input) return;

  const micBtn = document.getElementById('ai-mic-btn');
  let mediaRecorder = null;
  let audioChunks = [];
  let isRecording = false;

async function notifyActionFinished(actionText) {
  try {
    if (window.Capacitor?.Plugins?.LocalNotifications) {
      await window.Capacitor.Plugins.LocalNotifications.schedule({
        notifications: [{ id: Math.floor(Date.now() % 100000), title: 'Inteligência de Bolso', body: actionText }]
      });
      return;
    }
    if (typeof window.Notification === 'function' && 'permission' in window.Notification) {
      if (Notification.permission === 'default') {
        await Notification.requestPermission();
      }
      if (Notification.permission === 'granted') {
        new Notification('Inteligência de Bolso', { body: actionText });
      }
    }
  } catch (err) {
    console.warn('[AI] Não foi possível exibir notificação:', err);
  }
}
async function executeAiTurn({ displayText, promptText, audioData = null, userMsgEl = null, userDisplayEntry = null }) {
    if (aiIsProcessing) return;
    clearStaleAiRetryButtons();

    aiIsProcessing = true;
    const abortController = new AbortController();
    aiActiveAbortController = abortController;
    syncAiSendButtonState();
    if (micBtn) micBtn.disabled = true;
    const loadingEl = appendAiMessage('', 'bot', false);
    setAiLoadingContent(loadingEl, 'Preparando...');
    let wakeLock = null;
    let replyRendered = false;
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (_) {}

    try {
      const sendAudioToGemini = audioData && !audioData.skipGeminiAudio ? audioData : null;
      const { parsed, modelUsed } = await callGeminiWithFallback(
        promptText,
        (status) => {
          if (loadingEl && !abortController.signal.aborted) {
            setAiLoadingContent(loadingEl, status);
          }
        },
        sendAudioToGemini,
        abortController.signal
      );
      if (abortController.signal.aborted) throw createAiCancelledError();
      if (badge) badge.textContent = "Modelo ativo: " + modelUsed;

      const normalizedParsed = Array.isArray(parsed) ? (parsed[0] || {}) : (parsed || {});
      const replyText = normalizedParsed.reply || 'Pronto!';
      const replyTimestamp = formatAiMsgTimestamp();
      if (loadingEl && loadingEl.isConnected) {
        setAiMessageContent(loadingEl, replyText, 'bot', replyTimestamp);
        const msgContainer = document.getElementById('ai-messages');
        if (msgContainer) msgContainer.scrollTop = msgContainer.scrollHeight;
      } else {
        appendAiMessage(replyText, 'bot', false, replyTimestamp);
      }
      replyRendered = true;

      const localTranscript = audioData && typeof audioData.localTranscript === 'string'
        ? audioData.localTranscript.trim()
        : '';
      const geminiTranscript = audioData && typeof normalizedParsed.transcript === 'string'
        ? normalizedParsed.transcript.trim().replace(/^["“]+|["”]+$/g, '')
        : '';
      const transcriptText = localTranscript || geminiTranscript;
      if (transcriptText && userDisplayEntry && userDisplayEntry.audio) {
        userDisplayEntry.audio.transcript = transcriptText;
        if (userMsgEl && userMsgEl.isConnected && !userMsgEl.querySelector('.ai-audio-transcript')) {
          const transcriptEl = document.createElement('div');
          transcriptEl.className = 'ai-audio-transcript';
          transcriptEl.textContent = `"${transcriptText}"`;
          const timeEl = userMsgEl.querySelector('.ai-msg-time');
          if (timeEl) {
            userMsgEl.insertBefore(transcriptEl, timeEl);
          } else {
            userMsgEl.appendChild(transcriptEl);
          }
        }
      }

      const userHistoryText = audioData
        ? (transcriptText ? `[Áudio]: ${transcriptText}` : `[Áudio respondido]: ${replyText}`)
        : displayText;
      const nowMs = Date.now();
      aiChatHistory.push({ role: 'user', text: userHistoryText, createdAt: nowMs });
      aiChatHistory.push({ role: 'model', text: replyText, createdAt: nowMs });
      aiChatHistory = aiChatHistory.slice(-AI_CONTEXT_HISTORY_LIMIT);
      aiDisplayMessages.push({ text: replyText, type: 'bot', timestamp: replyTimestamp, createdAt: nowMs });
      saveAiChatToStorage();

      if (Array.isArray(normalizedParsed.actions) && normalizedParsed.actions.length > 0) {
        const logs = await executeAiActions(normalizedParsed.actions);
        for (const log of logs) {
          const actionMsg = "✓ " + log;
          appendAiMessage(actionMsg, 'action');
          notifyActionFinished(actionMsg);
        }
      }
    } catch (err) {
      const errMsg = err?.isAiCancelled || abortController.signal.aborted
        ? 'Processamento interrompido.'
        : err.message;
      const retryPayload = !replyRendered
        ? { displayText, promptText, audioData, userMsgEl, userDisplayEntry }
        : null;
      if (replyRendered) {
        appendAiMessage('⚠️ ' + errMsg, 'bot', false);
      } else if (loadingEl && loadingEl.isConnected) {
        setAiMessageContent(loadingEl, errMsg, 'bot');
        attachAiRetryButton(loadingEl, retryPayload);
      } else {
        const fallbackErrEl = appendAiMessage(errMsg, 'bot', false);
        attachAiRetryButton(fallbackErrEl, retryPayload);
      }
    } finally {
      try { await wakeLock?.release(); } catch (_) {}
      aiActiveAbortController = null;
      aiIsProcessing = false;
      syncAiSendButtonState();
      if (micBtn) micBtn.disabled = false;
      const tabAi = document.getElementById('tab-ai');
      if (tabAi && !tabAi.classList.contains('hidden')) {
        input.focus();
      }
    }
  }

async function processAiRequest(displayText, promptText, audioData = null) {
    if (aiIsProcessing) return;
    clearStaleAiRetryButtons();
    const initialTranscript = audioData && typeof audioData.localTranscript === 'string'
      ? audioData.localTranscript.trim()
      : '';
    const audioPayload = audioData
      ? {
          dataUrl: audioData.dataUrl || `data:${audioData.mimeType};base64,${audioData.base64}`,
          durationSec: Number(audioData.durationSec) > 0 ? Number(audioData.durationSec) : 0,
          ...(initialTranscript ? { transcript: initialTranscript } : {}),
        }
      : null;
    const userMsgEl = appendAiMessage(displayText, 'user', true, null, audioPayload);
    const userDisplayEntry = aiDisplayMessages[aiDisplayMessages.length - 1] || null;
    await executeAiTurn({ displayText, promptText, audioData, userMsgEl, userDisplayEntry });
  }

  aiRetryTurnHandler = executeAiTurn;

  const syncAiSendButtonState = () => {
    if (!sendBtn) return;
    if (aiIsProcessing) {
      sendBtn.disabled = false;
      sendBtn.type = 'button';
      sendBtn.classList.add('is-stop');
      sendBtn.classList.remove('is-ready');
      sendBtn.title = 'Parar processamento';
      sendBtn.setAttribute('aria-label', 'Parar processamento');
      return;
    }

    const hasText = input.value.trim().length > 0;
    sendBtn.type = 'submit';
    sendBtn.disabled = !hasText;
    sendBtn.classList.remove('is-stop');
    sendBtn.classList.toggle('is-ready', hasText);
    sendBtn.title = 'Enviar mensagem';
    sendBtn.setAttribute('aria-label', 'Enviar mensagem');
  };

  syncAiSendButtonState();

  if (sendBtn) {
    sendBtn.addEventListener('click', (e) => {
      if (!aiIsProcessing) return;
      e.preventDefault();
      if (aiActiveAbortController && !aiActiveAbortController.signal.aborted) {
        aiActiveAbortController.abort();
      }
    });
  }

  loadAiChatFromStorage();

  if (micBtn && navigator.mediaDevices?.getUserMedia) {
    let recordingStartTime = 0;
    let isStartingRecording = false;
    let cancelledWhileStarting = false;

    const getAudioStreamWithFallback = async () => {
      const attempts = [
        { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } },
        { audio: true },
      ];
      let lastErr;
      for (const constraints of attempts) {
        try {
          return await navigator.mediaDevices.getUserMedia(constraints);
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr;
    };

    const startRecording = async (e) => {
      e.preventDefault();
      if (aiIsProcessing || isRecording || isStartingRecording) return;
      isStartingRecording = true;
      cancelledWhileStarting = false;
      let stream = null;
      try {
        micBtn.setPointerCapture?.(e.pointerId);
        stream = await getAudioStreamWithFallback();
        if (cancelledWhileStarting) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const mimeType = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
        mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        const activeMimeType = mediaRecorder.mimeType || mimeType || 'audio/webm';
        audioChunks = [];
        recordingStartTime = Date.now();

        // Transcrição ao vivo em paralelo (usada se áudio >= 7s para economizar tokens)
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        let recognition = null;
        let finalLiveTranscript = '';
        let interimLiveTranscript = '';
        let recognitionEnded = false;
        let onRecognitionEndResolve = null;

        if (SpeechRec) {
          try {
            recognition = new SpeechRec();
            recognition.lang = 'pt-BR';
            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.onresult = (ev) => {
              let nextFinal = '';
              let nextInterim = '';
              for (let i = 0; i < ev.results.length; i++) {
                const res = ev.results[i];
                if (res.isFinal) nextFinal += res[0].transcript + ' ';
                else nextInterim += res[0].transcript;
              }
              finalLiveTranscript = nextFinal.trim();
              interimLiveTranscript = nextInterim.trim();
            };
            recognition.onerror = () => {
              recognitionEnded = true;
              onRecognitionEndResolve?.();
            };
            recognition.onend = () => {
              recognitionEnded = true;
              onRecognitionEndResolve?.();
            };
            recognition.start();
          } catch (_) {
            recognition = null;
          }
        }

        const stopLiveRecognitionAndRead = async () => {
          if (!recognition) return '';
          if (!recognitionEnded) {
            await new Promise((resolve) => {
              onRecognitionEndResolve = resolve;
              try {
                recognition.stop();
              } catch (_) {
                resolve();
              }
              setTimeout(resolve, 260);
            });
          }
          return `${finalLiveTranscript} ${interimLiveTranscript}`.replace(/\s+/g, ' ').trim();
        };

        mediaRecorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunks.push(ev.data);
        };

        mediaRecorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const durationMs = Date.now() - recordingStartTime;
          if (audioChunks.length === 0 || durationMs < 400) {
            if (recognition) { try { recognition.stop(); } catch (_) {} }
            return;
          }
          const blob = new Blob(audioChunks, { type: activeMimeType });
          const durationSec = Number((durationMs / 1000).toFixed(1));
          const reader = new FileReader();
          reader.onloadend = async () => {
            const dataUrl = String(reader.result);
            const base64 = dataUrl.split(',')[1];
            const liveTranscript = durationSec >= 7 ? await stopLiveRecognitionAndRead() : '';
            if (recognition && durationSec < 7) {
              try { recognition.stop(); } catch (_) {}
            }
            const useHybridTextOnly = durationSec >= 7 && liveTranscript.length > 0;
            processAiRequest(
              '🎤 Áudio enviado',
              useHybridTextOnly ? liveTranscript : '',
              {
                mimeType: activeMimeType,
                base64,
                dataUrl,
                durationSec,
                ...(useHybridTextOnly ? { localTranscript: liveTranscript, skipGeminiAudio: true } : {}),
              }
            );
          };
          reader.readAsDataURL(blob);
        };

        mediaRecorder.start();
        isRecording = true;
        micBtn.classList.add('recording');
        micBtn.title = 'Solte para enviar';
      } catch (err) {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        appendAiMessage('Não foi possível acessar o microfone: ' + err.message, 'bot');
      } finally {
        isStartingRecording = false;
      }
    };

    const stopRecording = () => {
      if (isStartingRecording) {
        cancelledWhileStarting = true;
        return;
      }
      if (!isRecording || !mediaRecorder) return;
      if (mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      }
      isRecording = false;
      micBtn.classList.remove('recording');
      micBtn.title = 'Segure para gravar áudio';
    };

    micBtn.addEventListener('pointerdown', startRecording);
    micBtn.addEventListener('pointerup', stopRecording);
    micBtn.addEventListener('pointercancel', stopRecording);
    micBtn.addEventListener('contextmenu', (e) => e.preventDefault());
  } else if (micBtn) {
    micBtn.style.display = 'none';
  }

  const autoResize = () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  };
  input.addEventListener('input', () => {
    autoResize();
    syncAiSendButtonState();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      clearAiChatStorage();
      const container = document.getElementById('ai-messages');
      if (container) {
        container.innerHTML = '';
        appendAiMessage('Conversa limpa. Como posso ajudar com suas finanças?', 'bot', false);
      }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (aiIsProcessing) return;

    const text = input.value.trim();
    if (!text) return;

    input.value = '';
    input.style.height = 'auto';
    syncAiSendButtonState();
    await processAiRequest(text, text);
  });
}
document.addEventListener('DOMContentLoaded', initAiChat);


function initApiKeyModal() {
  const btnOpen = document.getElementById('btn-add-apikey');
  const modal = document.getElementById('apikey-modal');
  const form = document.getElementById('apikey-form');
  const input = document.getElementById('apikey-input');
  const errorEl = document.getElementById('apikey-error');
  const cancelBtn = document.getElementById('apikey-cancel-btn');
  const confirmBtn = document.getElementById('apikey-confirm-btn');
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
    input.style.height = 'auto';
  };

  btnOpen.addEventListener('click', (e) => {
    e.stopPropagation();
    if (userMenu) userMenu.classList.add('hidden');
    modal.classList.remove('hidden');
    input.focus();
  });

  if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const apiKey = input.value.trim();
    if (!apiKey) return;

    const loggedEmail = (localStorage.getItem(STORAGE_EMAIL_KEY) || '').trim();
    if (!loggedEmail || loggedEmail === 'Conectado') {
      showError('E-mail do usuário não identificado. Faça login novamente.');
      return;
    }

    if (errorEl) errorEl.classList.add('hidden');
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Validando...';
    }

    try {
      const valResp = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models',
        { headers: { 'x-goog-api-key': apiKey } }
      );
      if (!valResp.ok) {
        throw new Error('Chave de API inválida ou sem permissão.');
      }

      if (confirmBtn) confirmBtn.textContent = 'Salvando...';
      const meta = await sheetsFetch(
        'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + '?fields=sheets.properties'
      );
      const apiKeysSheet = (meta.sheets || []).find((s) => s.properties?.title === AI_KEYS_SHEET);
      if (!apiKeysSheet) {
        throw new Error('Aba "' + AI_KEYS_SHEET + '" não encontrada na planilha.');
      }
      const apiKeysSheetId = apiKeysSheet.properties.sheetId;

      const existingData = await sheetsFetch(
        'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + '/values/' + encodeURIComponent(AI_KEYS_SHEET + '!A1:B')
      );
      const existingRows = existingData.values || [];
      const isDuplicate = existingRows.slice(1).some((row) => (
        (row[0] || '').trim().toLowerCase() === loggedEmail.toLowerCase() &&
        (row[1] || '').trim() === apiKey
      ));
      if (isDuplicate) {
        throw new Error('Esta chave de API já está cadastrada para o seu usuário.');
      }
      const lastRow = Math.max(existingRows.length, 2);

      await sheetsFetch(
        'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + ':batchUpdate',
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [
              {
                insertDimension: {
                  range: {
                    sheetId: apiKeysSheetId,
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

      const putRange = encodeURIComponent(AI_KEYS_SHEET + '!A' + lastRow + ':B' + lastRow);
      await sheetsFetch(
        'https://sheets.googleapis.com/v4/spreadsheets/' + SPREADSHEET_ID + '/values/' + putRange + '?valueInputOption=USER_ENTERED',
        {
          method: 'PUT',
          body: JSON.stringify({ values: [[loggedEmail, apiKey]] }),
        }
      );

      closeModal();
      await updateAiTabVisibility();
      appendAiMessage('✓ Chave de API validada e salva com sucesso!', 'action');
    } catch (err) {
      showError(err.message);
    } finally {
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Validar e Salvar';
      }
    }
  });
}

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
          <div class="ai-insight-item">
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