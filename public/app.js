const state = { sessionId: null };

async function init() {
  const res = await fetch('/chat/session', { method: 'POST' });
  const data = await res.json();
  state.sessionId = data.sessionId;
  document.getElementById('providerBadge').textContent = `session ${state.sessionId.slice(0, 8)}`;
}

function logIngest(message, ok) {
  const log = document.getElementById('ingestLog');
  const entry = document.createElement('div');
  entry.className = `log-entry ${ok ? 'ok' : 'error'}`;
  entry.textContent = message;
  log.prepend(entry);
}

async function ingestRequest(url, options, onSuccessLabel) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'Ingestion failed');
  logIngest(`✓ ${data.source}: ${data.chunksIndexed} chunk(s) indexed (${onSuccessLabel})`, true);
}

document.getElementById('fileForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('fileInput');
  const file = input.files[0];
  if (!file) return;

  const formData = new FormData();
  formData.append('file', file);
  const submitButton = e.target.querySelector('button');
  submitButton.disabled = true;

  try {
    await ingestRequest('/ingest/file', { method: 'POST', body: formData }, file.name);
    e.target.reset();
  } catch (err) {
    logIngest(`✗ ${err.message}`, false);
  } finally {
    submitButton.disabled = false;
  }
});

document.getElementById('urlForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('urlInput');
  const url = input.value.trim();
  if (!url) return;

  const submitButton = e.target.querySelector('button');
  submitButton.disabled = true;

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
    submitButton.disabled = false;
  }
});

function appendMessage(role, text) {
  const messages = document.getElementById('messages');
  const el = document.createElement('div');
  el.className = `msg ${role}`;
  el.textContent = text;
  messages.appendChild(el);
  messages.scrollTop = messages.scrollHeight;
  return el;
}

function renderCitations(container, citations) {
  if (!citations || citations.length === 0) return;
  const box = document.createElement('div');
  box.className = 'citations';

  const title = document.createElement('div');
  title.className = 'citation-title';
  title.textContent = 'Sources';
  box.appendChild(title);

  citations.forEach((c) => {
    const line = document.createElement('div');
    line.textContent = `[${c.index}] ${c.source} — score ${c.score}`;
    box.appendChild(line);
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

  appendMessage('user', message);
  input.value = '';

  const assistantEl = appendMessage('assistant', '');
  const messages = document.getElementById('messages');
  let text = '';

  const submitButton = e.target.querySelector('button');
  submitButton.disabled = true;

  try {
    await streamChat(state.sessionId, message, {
      onToken: (content) => {
        text += content;
        assistantEl.textContent = text;
        messages.scrollTop = messages.scrollHeight;
      },
      onDone: (payload) => {
        if (payload.insufficientContext) assistantEl.classList.add('insufficient');
        renderCitations(assistantEl, payload.citations);
        renderTimings(assistantEl, payload.timings);
      },
      onError: (payload) => {
        assistantEl.textContent = `Error: ${payload.message}`;
        assistantEl.classList.add('insufficient');
      },
    });
  } catch (err) {
    assistantEl.textContent = `Error: ${err.message}`;
    assistantEl.classList.add('insufficient');
  } finally {
    submitButton.disabled = false;
  }
});

init();
