const DEFAULT_PROMPT =
  'Summarize this entire conversation in a concise paragraph. Include all key decisions, context, and outcomes. Format it as a handoff summary that would let someone continue this work without losing anything important.';

const promptEl = document.getElementById('prompt');
const statusEl = document.getElementById('status');

// Load
chrome.storage.sync.get({ summaryPrompt: DEFAULT_PROMPT }, (data) => {
  promptEl.value = data.summaryPrompt;
});

// Save
document.getElementById('save').addEventListener('click', () => {
  const value = promptEl.value.trim();
  if (!value) {
    statusEl.textContent = 'Prompt cannot be empty.';
    statusEl.style.color = '#dc2626';
    return;
  }
  chrome.storage.sync.set({ summaryPrompt: value }, () => {
    statusEl.textContent = 'Saved';
    statusEl.style.color = '#16a34a';
    setTimeout(() => { statusEl.textContent = ''; }, 2000);
  });
});

// Reset
document.getElementById('reset').addEventListener('click', () => {
  promptEl.value = DEFAULT_PROMPT;
  chrome.storage.sync.set({ summaryPrompt: DEFAULT_PROMPT }, () => {
    statusEl.textContent = 'Reset to default';
    statusEl.style.color = '#16a34a';
    setTimeout(() => { statusEl.textContent = ''; }, 2000);
  });
});
