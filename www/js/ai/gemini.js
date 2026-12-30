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

