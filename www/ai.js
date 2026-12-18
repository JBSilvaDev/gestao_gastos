async function updateAiTabVisibility() {
  const aiBtn = document.getElementById('nav-btn-ai');
  if (!aiBtn) return;
  try {
    const keys = await fetchUserApiKeys();
    aiBtn.classList.toggle('hidden', !keys || keys.length === 0);
  } catch (_) {
    aiBtn.classList.add('hidden');
  }
}
// Módulo de Inteligência Artificial (Gemini) com fallback de chaves e modelos
const AI_KEYS_SHEET = 'API_Keys';

const AI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', role: 'Parsing Estruturado' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', role: 'Assistente Conversacional' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', role: 'Análises' },
  { id: 'gemini-decision-2', label: 'Gemini Decision 2', role: 'Categorização' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', role: 'Fallback Econômico' },
];

let aiChatHistory = [];
let aiIsProcessing = false;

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

function buildSpreadsheetContext() {
  const activeTxs = Array.isArray(transactions) ? transactions : [];
  const categories = [...new Set(activeTxs.map((t) => t.category).filter(Boolean))];
  const periods = [...new Set(activeTxs.map((t) => t.anoMes).filter(Boolean))].sort().reverse();

  const compactTxs = activeTxs.map((t) => ({
    rowIndex: t.rowIndex,
    data: t.date,
    periodo: t.anoMes,
    tipo: t.type,
    categoria: t.category,
    descricao: t.desc,
    valor: t.amount,
    status: t.status || 'Pendente',
    obs: t.obs || '',
    fixo: Boolean(t.gastoFixo),
    recorrente: Boolean(t.recorrencia),
    dataPagamento: t.dataPagamento || '',
  }));

  return {
    dataAtual: new Date().toISOString().slice(0, 10),
    periodoSelecionado: typeof selectedPeriod !== 'undefined' ? selectedPeriod : '',
    totalRegistros: compactTxs.length,
    categoriasExistentes: categories,
    periodosDisponiveis: periods,
    lancamentos: compactTxs,
  };
}

function buildSystemPrompt(context) {
  return `Você é o assistente financeiro inteligente do app Gestão de Gastos.
Você tem acesso 100% ao banco de dados (planilha Google Sheets) abaixo, considerando descrição, observação, períodos, status, gasto fixo, recorrência e anotações em geral.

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
  "reply": "Sua resposta em português, clara, natural e objetiva para o usuário.",
  "actions": [
    // Opcional: inclua apenas se o usuário pediu para inserir, alterar ou desativar algo.
    // Para INSERIR:
    // { "type": "insert", "data": { "date": "DD/MM/YYYY", "type": "Despesa" | "Receita", "category": "...", "desc": "...", "amount": 123.45, "status": "Pago" | "Pendente", "obs": "...", "gastoFixo": false, "recorrencia": false } }
    // Para ALTERAR:
    // { "type": "update", "rowIndex": 12, "data": { "date": "...", "type": "...", "category": "...", "desc": "...", "amount": 123.45, "status": "...", "obs": "...", "gastoFixo": false, "recorrencia": false } }
    // Para DESATIVAR:
    // { "type": "deactivate", "rowIndex": 12 }
  ]
}

Se o usuário apenas fizer uma pergunta ou pedir sugestões, retorne "actions": [].
Entenda valores em reais (R$), se é entrada (Receita) ou saída (Despesa), escolha a categoria mais adequada dentre as existentes (ou crie uma coerente se não houver), preencha observações quando relevante, identifique se já foi pago ou está pendente, e se é gasto fixo ou recorrente.`;
}

async function callGeminiWithFallback(userMessage, onProgress = () => {}, audioData = null) {
  onProgress('Buscando chaves de API na aba API_Keys...');
  console.log('[AI] Buscando chaves de API na aba API_Keys...');
  const apiKeys = await fetchUserApiKeys();
  console.log(`[AI] ${apiKeys.length} chave(s) encontrada(s). Montando contexto da planilha...`);
  onProgress(`Montando contexto (${transactions.length} lançamentos)...`);
  const context = buildSpreadsheetContext();
  const systemPrompt = buildSystemPrompt(context);

  const contents = [
    ...aiChatHistory.slice(-8).map((msg) => ({
      role: msg.role === 'user' ? 'user' : 'model',
      parts: [{ text: msg.text }],
    })),
        {
      role: 'user',
      parts: audioData
        ? [
            { text: userMessage || 'Transcreva este áudio em português, entenda o contexto financeiro e execute ou responda ao que foi pedido.' },
            { inlineData: { mimeType: audioData.mimeType, data: audioData.base64 } },
          ]
        : [{ text: userMessage }],
    },
  ];

  const errors = [];

  for (const model of AI_MODELS) {
    for (let kIdx = 0; kIdx < apiKeys.length; kIdx++) {
      const apiKey = apiKeys[kIdx];
      const stepMsg = `Tentando ${model.label} (chave #${kIdx + 1}/${apiKeys.length})...`;
      console.log(`[AI] ${stepMsg}`);
      onProgress(stepMsg);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);

      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.id)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
          const errText = await response.text().catch(() => '');
          const errMsg = `${model.id} (chave #${kIdx + 1}): HTTP ${response.status} ${errText.slice(0, 120)}`;
          console.warn(`[AI] Falha: ${errMsg}`);
          errors.push(errMsg);
          continue;
        }

        const result = await response.json();
        const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          const errMsg = `${model.id} (chave #${kIdx + 1}): resposta vazia`;
          console.warn(`[AI] Falha: ${errMsg}`, result);
          errors.push(errMsg);
          continue;
        }

        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleaned);
        console.log(`[AI] Sucesso com ${model.label}!`, parsed);
        return { parsed, modelUsed: model.label };
      } catch (err) {
        clearTimeout(timeoutId);
        const msg = err.name === 'AbortError' ? 'Timeout (45s)' : err.message;
        const errMsg = `${model.id} (chave #${kIdx + 1}): ${msg}`;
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

function toBrDate(dateStr) {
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

async function executeAiActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0) return [];
  const logs = [];
  const loggedEmail = localStorage.getItem(STORAGE_EMAIL_KEY) || '';
  const createdBy = loggedEmail && loggedEmail !== 'Conectado' ? loggedEmail : '';
  const nowBr = typeof formatNowBr === 'function' ? formatNowBr() : new Date().toLocaleString('pt-BR');

  for (const action of actions) {
    if (action.type === 'insert' && action.data) {
      const d = action.data;
      const brDate = toBrDate(d.date);
      const anoMes = toAnoMes(brDate);
      const tipoSheet = (d.type || '').toLowerCase().startsWith('receit') || (d.type || '').toLowerCase().startsWith('entrad')
        ? 'Entrada'
        : 'Saída';
      const amountNum = Number(d.amount) || 0;
      const status = d.status || 'Pendente';
      const dataPag = status.toLowerCase() === 'pago' ? brDate : '';
      const uuid = crypto.randomUUID ? crypto.randomUUID() : `ai-${Date.now()}`;

      const row = [
        uuid,
        brDate,
        anoMes,
        d.ciclo || 'Outro',
        tipoSheet,
        d.category || tipoSheet,
        d.desc || d.category || 'Lançamento IA',
        amountNum,
        amountNum,
        0,
        status,
        d.obs || '',
        d.gastoFixo ? 'TRUE' : 'FALSE',
        dataPag,
        d.recorrencia ? 'TRUE' : 'FALSE',
        'TRUE',
        nowBr,
        nowBr,
        createdBy,
      ];

      // Insere uma linha dentro da tabela (antes da última linha) para o Sheets expandir a tabela automaticamente
      const lastRow = transactions.length
        ? Math.max(...transactions.map((t) => t.rowIndex))
        : 2;

      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [
              {
                insertDimension: {
                  range: {
                    sheetId: SHEET_GID,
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

      const range = encodeURIComponent(`${SHEET_NAME}!A${lastRow}:S${lastRow}`);
      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
        { method: 'PUT', body: JSON.stringify({ values: [row] }) }
      );
      logs.push(`Inserido: ${d.desc} (R$ ${amountNum.toFixed(2)})`);
    } else if (action.type === 'update' && action.rowIndex && action.data) {
      const existing = transactions.find((t) => t.rowIndex === Number(action.rowIndex));
      if (!existing) continue;

      const d = action.data;
      const brDate = d.date ? toBrDate(d.date) : existing.date;
      const anoMes = toAnoMes(brDate);
      const tipoRaw = d.type || existing.type;
      const tipoSheet = tipoRaw.toLowerCase().startsWith('receit') || tipoRaw.toLowerCase().startsWith('entrad')
        ? 'Entrada'
        : 'Saída';
      const amountNum = d.amount !== undefined ? Number(d.amount) : existing.amount;
      const status = d.status !== undefined ? d.status : existing.status;
      const dataPag = status.toLowerCase() === 'pago' ? (existing.dataPagamento || brDate) : '';

      const updates = [
        { range: `${SHEET_NAME}!B${existing.rowIndex}:C${existing.rowIndex}`, values: [[brDate, anoMes]] },
        { range: `${SHEET_NAME}!E${existing.rowIndex}:I${existing.rowIndex}`, values: [[tipoSheet, d.category ?? existing.category, d.desc ?? existing.desc, amountNum, amountNum]] },
        { range: `${SHEET_NAME}!K${existing.rowIndex}:O${existing.rowIndex}`, values: [[status, d.obs ?? existing.obs, (d.gastoFixo ?? existing.gastoFixo) ? 'TRUE' : 'FALSE', dataPag, (d.recorrencia ?? existing.recorrencia) ? 'TRUE' : 'FALSE']] },
        { range: `${SHEET_NAME}!R${existing.rowIndex}`, values: [[nowBr]] },
      ];

      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: updates }),
        }
      );
      logs.push(`Atualizado linha ${existing.rowIndex}: ${d.desc ?? existing.desc}`);
    } else if (action.type === 'deactivate' && action.rowIndex) {
      const rowIdx = Number(action.rowIndex);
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

function appendAiMessage(text, type = 'bot') {
  const container = document.getElementById('ai-messages');
  if (!container) return null;
  const div = document.createElement('div');
  div.className = `ai-msg ai-msg-${type}`;
  div.textContent = text;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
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
  if (!('Notification' in window)) {
    console.warn('[AI] API de Notification não suportada neste navegador.');
    return;
  }
  try {
    if (Notification.permission === 'default') {
      await Notification.requestPermission();
    }
    console.log('[AI] Notification.permission:', Notification.permission);
    if (Notification.permission === 'granted') {
      const n = new Notification('Gestão de Gastos', { body: actionText });
      n.onerror = (err) => console.error('[AI] Erro ao exibir notificação:', err);
    }
  } catch (err) {
    console.error('[AI] Erro na notificação:', err);
  }
}
async function processAiRequest(displayText, promptText, audioData = null) {
    if (aiIsProcessing) return;
    appendAiMessage(displayText, 'user');
    aiChatHistory.push({ role: 'user', text: displayText });

    aiIsProcessing = true;
    if (sendBtn) sendBtn.disabled = true;
    if (micBtn) micBtn.disabled = true;
    const loadingEl = appendAiMessage('Analisando...', 'bot');
    let wakeLock = null;
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (_) {}

    try {
      const { parsed, modelUsed } = await callGeminiWithFallback(
        promptText,
        (status) => {
          if (loadingEl) loadingEl.textContent = "Analisando...\n[" + status + "]";
        },
        audioData
      );
      if (badge) badge.textContent = "Modelo ativo: " + modelUsed;

      const replyText = parsed.reply || 'Pronto!';
      if (loadingEl) loadingEl.textContent = replyText;
      aiChatHistory.push({ role: 'model', text: replyText });

      if (Array.isArray(parsed.actions) && parsed.actions.length > 0) {
        const logs = await executeAiActions(parsed.actions);
        for (const log of logs) {
          const actionMsg = "✓ " + log;
          appendAiMessage(actionMsg, 'action');
          notifyActionFinished(actionMsg);
        }
      }
    } catch (err) {
      if (loadingEl) loadingEl.textContent = err.message;
    } finally {
      try { await wakeLock?.release(); } catch (_) {}
      aiIsProcessing = false;
      if (sendBtn) sendBtn.disabled = false;
      if (micBtn) micBtn.disabled = false;
      input.focus();
    }
  }

  if (micBtn && navigator.mediaDevices?.getUserMedia) {
    const startRecording = async (e) => {
      e.preventDefault();
      if (aiIsProcessing || isRecording) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
        mediaRecorder = new MediaRecorder(stream, { mimeType });
        audioChunks = [];

        mediaRecorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunks.push(ev.data);
        };

        mediaRecorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          if (audioChunks.length === 0) return;
          const blob = new Blob(audioChunks, { type: mimeType });
          const reader = new FileReader();
          reader.onloadend = () => {
            const base64 = String(reader.result).split(',')[1];
            processAiRequest('🎤 Áudio enviado', '', { mimeType, base64 });
          };
          reader.readAsDataURL(blob);
        };

        mediaRecorder.start();
        isRecording = true;
        micBtn.classList.add('recording');
        micBtn.title = 'Solte para enviar';
      } catch (err) {
        appendAiMessage('Não foi possível acessar o microfone: ' + err.message, 'bot');
      }
    };

    const stopRecording = () => {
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
    micBtn.addEventListener('pointerleave', stopRecording);
    micBtn.addEventListener('contextmenu', (e) => e.preventDefault());
  } else if (micBtn) {
    micBtn.style.display = 'none';
  }

  const autoResize = () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  };
  input.addEventListener('input', autoResize);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      aiChatHistory = [];
      const container = document.getElementById('ai-messages');
      if (container) {
        container.innerHTML = '';
        appendAiMessage('Conversa limpa. Como posso ajudar com suas finanças?', 'bot');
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
    input.style.height = 'auto';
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
  const autoResizeKey = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; };
  input.addEventListener('input', autoResizeKey);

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
        'https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(apiKey)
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
      const lastRow = Math.max((existingData.values || []).length, 2);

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

document.addEventListener('DOMContentLoaded', () => { initApiKeyModal(); updateAiTabVisibility(); });