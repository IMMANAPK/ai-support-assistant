const state = { sessionId: null };
const SESSION_STORAGE_KEY = 'ai-support-assistant:sessionId';

// Deliberately specific, not "summarize everything" — a shared knowledge base
// can accumulate many unrelated documents, and a vague question mixes all of
// them. The "Ingested sources" list is what tells you what's actually in scope.
const EXAMPLE_QUESTIONS = [
  'What does the most recently ingested document cover?',
  'List the main topics covered in this document.',
];

// Uploaded files are stored as "<uuid>-original-name.ext" so re-uploads don't
// collide; strip that prefix for a readable label, keep the full value as a tooltip.
function prettifySource(source) {
  return source.replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i, '');
}

function wireExampleChips() {
  const chips = document.getElementById('exampleChips');
  EXAMPLE_QUESTIONS.forEach((q) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = q;
    chip.addEventListener('click', () => {
      document.getElementById('chatInput').value = q;
      document.getElementById('chatForm').requestSubmit();
    });
    chips.appendChild(chip);
  });
}

function resetChat() {
  document.getElementById('messages').innerHTML = `
    <div class="welcome" id="welcome">
      <p>Ingest a document, then ask a question about it. Answers are cited and streamed — try one:</p>
      <div class="chips" id="exampleChips"></div>
    </div>
  `;
  wireExampleChips();
}

async function startNewSession() {
  const res = await fetch('/chat/session', { method: 'POST' });
  const data = await res.json();
  state.sessionId = data.sessionId;
  localStorage.setItem(SESSION_STORAGE_KEY, state.sessionId);
}

/** Repaints prior turns for a session that survived a page refresh. Timings
 * aren't persisted (they're per-request diagnostics, not conversation state),
 * so restored assistant messages show citations but not the latency line. */
async function restoreHistory(sessionId) {
  try {
    const res = await fetch(`/chat/${sessionId}/history`);
    if (!res.ok) return;
    const { messages } = await res.json();
    if (messages.length === 0) return;
    document.getElementById('welcome')?.remove();
    messages.forEach((m) => {
      const { bubble } = appendMessageRow(m.role === 'user' ? 'user' : 'assistant');
      bubble.innerHTML = renderMarkdownLite(m.content);
      if (m.citations && m.citations.length > 0) renderCitations(bubble, m.citations);
    });
  } catch {
    // Best-effort — fall through to an empty chat pane if this fails.
  }
}

async function init() {
  wireExampleChips();

  const storedSessionId = localStorage.getItem(SESSION_STORAGE_KEY);
  if (storedSessionId) {
    state.sessionId = storedSessionId;
    await restoreHistory(storedSessionId);
  } else {
    await startNewSession();
  }

  document.getElementById('statusText').textContent = `session ${state.sessionId.slice(0, 8)} · ready`;
  document.getElementById('statusDot').classList.add('ready');

  document.getElementById('clearKbBtn').addEventListener('click', async () => {
    if (!confirm('Clear the entire knowledge base? This removes all ingested chunks (uploaded files on disk are kept).')) {
      return;
    }
    const res = await fetch('/ingest', { method: 'DELETE' });
    if (res.ok) {
      logIngest('✓ Knowledge base cleared', true);
      document.getElementById('ingestLog').innerHTML = '';
      await startNewSession();
      resetChat();
    } else {
      logIngest('✗ Failed to clear knowledge base', false);
    }
    refreshSources();
  });

  refreshSources();
}

async function refreshSources() {
  const list = document.getElementById('sourcesList');
  const res = await fetch('/ingest/sources');
  const { sources } = await res.json();

  if (sources.length === 0) {
    list.innerHTML = '<p class="sources-empty">Nothing ingested yet.</p>';
    return;
  }

  list.innerHTML = '';
  sources.forEach((s) => {
    const item = document.createElement('div');
    item.className = 'source-item';
    item.title = s.source;
    item.innerHTML = `
      <span class="source-name">${escapeHtml(prettifySource(s.source))}</span>
      <span class="source-count">${s.chunks} chunk${s.chunks === 1 ? '' : 's'}</span>
    `;
    list.appendChild(item);
  });
}

function logIngest(message, ok) {
  const log = document.getElementById('ingestLog');
  const entry = document.createElement('div');
  entry.className = `log-entry ${ok ? 'ok' : 'error'}`;
  entry.textContent = message;
  log.prepend(entry);
}

function setBusy(button, busy) {
  button.disabled = busy;
  button.querySelector('.spinner').hidden = !busy;
}

async function ingestRequest(url, options, label) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'Ingestion failed');
  logIngest(`✓ ${data.source}: ${data.chunksIndexed} chunk(s) indexed (${label})`, true);
  refreshSources();
}

document.getElementById('fileForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('fileInput');
  const file = input.files[0];
  if (!file) return;

  const formData = new FormData();
  formData.append('file', file);
  const submitButton = e.target.querySelector('button');
  setBusy(submitButton, true);

  try {
    await ingestRequest('/ingest/file', { method: 'POST', body: formData }, file.name);
    e.target.reset();
  } catch (err) {
    logIngest(`✗ ${err.message}`, false);
  } finally {
    setBusy(submitButton, false);
  }
});

document.getElementById('urlForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('urlInput');
  const url = input.value.trim();
  if (!url) return;

  const submitButton = e.target.querySelector('button');
  setBusy(submitButton, true);

  try {
    await ingestRequest(
      '/ingest/url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      },
      url,
    );
    e.target.reset();
  } catch (err) {
    logIngest(`✗ ${err.message}`, false);
  } finally {
    setBusy(submitButton, false);
  }
});

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/** Minimal, dependency-free markdown: paragraphs, "- " bullet lists, **bold**,
 * `code`. Input is HTML-escaped first, so this never introduces raw markup
 * from the model's output — it only wraps already-safe text. */
function renderMarkdownLite(rawText) {
  const escaped = escapeHtml(rawText);
  const blocks = escaped.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);

  const html = blocks
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim());
      const isList = lines.every((l) => /^[-*]\s+/.test(l));
      const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>');

      if (isList) {
        return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^[-*]\s+/, ''))}</li>`).join('')}</ul>`;
      }
      return `<p>${inline(block.replace(/\n/g, '<br>'))}</p>`;
    })
    .join('');

  return html || '<p></p>';
}

function appendMessageRow(role) {
  const messages = document.getElementById('messages');
  document.getElementById('welcome')?.remove();

  const row = document.createElement('div');
  row.className = `msg-row ${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = role === 'user' ? '🙂' : '✦';

  const bubble = document.createElement('div');
  bubble.className = 'msg';

  row.append(role === 'user' ? bubble : avatar, role === 'user' ? avatar : bubble);
  messages.appendChild(row);
  messages.scrollTop = messages.scrollHeight;
  return { row, bubble };
}

function scoreClass(score) {
  if (score >= 0.55) return 'good';
  if (score >= 0.4) return 'mid';
  return 'low';
}

function renderCitations(container, citations) {
  if (!citations || citations.length === 0) return;
  const box = document.createElement('div');
  box.className = 'citations';

  const title = document.createElement('div');
  title.className = 'citation-title';
  title.textContent = `Sources (${citations.length})`;
  box.appendChild(title);

  citations.forEach((c) => {
    const wrap = document.createElement('div');
    wrap.className = 'citation';

    const line = document.createElement('button');
    line.type = 'button';
    line.className = 'citation-item';
    line.innerHTML = `
      <span class="citation-chevron">›</span>
      <span class="citation-index">[${c.index}]</span>
      <span class="citation-source">${escapeHtml(c.source)}</span>
      <span class="score-badge ${scoreClass(c.score)}">${c.score.toFixed(2)}</span>
    `;

    const detail = document.createElement('div');
    detail.className = 'citation-detail';
    detail.hidden = true;
    detail.innerHTML = `<p>${escapeHtml(c.snippet)}</p>`;

    line.addEventListener('click', () => {
      detail.hidden = !detail.hidden;
      wrap.classList.toggle('open', !detail.hidden);
    });

    wrap.append(line, detail);
    box.appendChild(wrap);
  });

  container.appendChild(box);
}

function renderTimings(container, timings) {
  if (!timings) return;
  const line = document.createElement('div');
  line.className = 'timings';
  const parts = [
    timings.rewriteMs > 0 && `rewrite ${timings.rewriteMs}ms`,
    timings.embedMs > 0 && `embed ${timings.embedMs}ms`,
    timings.retrievalMs > 0 && `retrieval ${timings.retrievalMs}ms`,
    timings.ttfbMs > 0 && `first token ${timings.ttfbMs}ms`,
    timings.generationMs > 0 && `generation ${timings.generationMs}ms`,
    `total ${timings.totalMs}ms`,
  ].filter(Boolean);
  line.textContent = parts.join(' · ');
  container.appendChild(line);
}

/** Manually parses the `event: X\ndata: {...}\n\n` SSE framing from a fetch()
 * ReadableStream — native EventSource can't be used because it only supports GET. */
async function streamChat(sessionId, message, handlers) {
  const res = await fetch('/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, message }),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Chat request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const rawEvent = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);

      let eventType = 'message';
      let dataLine = '';
      for (const line of rawEvent.split('\n')) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;

      let payload;
      try {
        payload = JSON.parse(dataLine);
      } catch {
        continue;
      }

      if (eventType === 'token') handlers.onToken?.(payload.content);
      else if (eventType === 'done') handlers.onDone?.(payload);
      else if (eventType === 'error') handlers.onError?.(payload);
    }
  }
}

document.getElementById('chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const message = input.value.trim();
  if (!message || !state.sessionId) return;

  appendMessageRow('user').bubble.innerHTML = renderMarkdownLite(message);
  input.value = '';

  const { row: assistantRow, bubble: assistantBubble } = appendMessageRow('assistant');
  assistantBubble.innerHTML = '<span class="typing-dots"><span></span><span></span><span></span></span>';
  const messages = document.getElementById('messages');
  let text = '';
  let gotFirstToken = false;

  const submitButton = e.target.querySelector('button');
  setBusy(submitButton, true);

  try {
    await streamChat(state.sessionId, message, {
      onToken: (content) => {
        if (!gotFirstToken) {
          gotFirstToken = true;
          assistantBubble.innerHTML = '';
        }
        text += content;
        assistantBubble.innerHTML = renderMarkdownLite(text);
        messages.scrollTop = messages.scrollHeight;
      },
      onDone: (payload) => {
        if (payload.insufficientContext) assistantRow.classList.add('insufficient');
        renderCitations(assistantBubble, payload.citations);
        renderTimings(assistantBubble, payload.timings);
      },
      onError: (payload) => {
        assistantBubble.innerHTML = `Error: ${escapeHtml(payload.message)}`;
        assistantRow.classList.add('insufficient');
      },
    });
  } catch (err) {
    assistantBubble.innerHTML = `Error: ${escapeHtml(err.message)}`;
    assistantRow.classList.add('insufficient');
  } finally {
    setBusy(submitButton, false);
  }
});

init();
