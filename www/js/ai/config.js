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

