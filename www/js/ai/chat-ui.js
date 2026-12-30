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

