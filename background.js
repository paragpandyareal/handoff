// background.js — Service worker for Handoff extension

let isRunning = false;

// One-click: extension icon click triggers the flow directly (no popup)
chrome.action.onClicked.addListener((tab) => {
  handleHandoff(tab);
});

// Listen for messages from content script
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'content-data-ready') {
    handleContentData(msg.data, sender.tab);
    sendResponse({ ok: true });
  }

  if (msg.action === 'get-pending-context') {
    chrome.storage.local.get('pendingContext', (result) => {
      sendResponse({ context: result.pendingContext || null });
    });
    return true; // async response
  }

  if (msg.action === 'context-pasted') {
    chrome.storage.local.remove('pendingContext');
    setBadge('OK', '#22c55e');
    setTimeout(() => clearBadge(), 3000);
    sendResponse({ ok: true });
  }

  if (msg.action === 'handoff-error') {
    isRunning = false;
    setBadge('ERR', '#ef4444');
    setTimeout(() => clearBadge(), 5000);
    sendResponse({ ok: true });
  }

  return false;
});

async function handleHandoff(tab) {
  if (isRunning) return;

  const platform = detectPlatform(tab.url);
  if (!platform) {
    setBadge('ERR', '#ef4444');
    setTimeout(() => clearBadge(), 3000);
    return;
  }

  isRunning = true;
  setBadge('...', '#f59e0b');

  try {
    await ensureContentScript(tab.id);

    // Load user's custom summary prompt
    const { summaryPrompt } = await chrome.storage.sync.get({ summaryPrompt: '' });

    await chrome.tabs.sendMessage(tab.id, {
      action: 'start-handoff',
      platform,
      summaryPrompt: summaryPrompt || ''
    });
  } catch (err) {
    console.error('Handoff error:', err);
    setBadge('ERR', '#ef4444');
    setTimeout(() => clearBadge(), 5000);
    isRunning = false;
  }
}

async function handleContentData(data, sourceTab) {
  try {
    setBadge('NEW', '#3b82f6');

    const message = buildMessage(data);

    await chrome.storage.local.set({
      pendingContext: {
        message,
        platform: data.platform,
        timestamp: Date.now()
      }
    });

    // Open new chat for the same platform
    const newChatUrl = getNewChatUrl(data.platform);
    await chrome.tabs.create({
      url: newChatUrl,
      index: sourceTab ? sourceTab.index + 1 : undefined
    });

    isRunning = false;
  } catch (err) {
    console.error('handleContentData error:', err);
    setBadge('ERR', '#ef4444');
    setTimeout(() => clearBadge(), 5000);
    isRunning = false;
  }
}

function buildMessage(data) {
  const parts = ['[Context carried over from previous conversation]\n'];

  if (data.summary) {
    parts.push('## Compacted Summary:');
    parts.push(data.summary);
    parts.push('');
  }

  if (data.lastExchange) {
    parts.push('## Last Exchange:');
    parts.push(`**User:** ${data.lastExchange.user}`);
    parts.push(`**Assistant:** ${data.lastExchange.assistant}`);
    parts.push('');
  }

  parts.push('## Continue from here:');
  if (data.lastExchange) {
    parts.push('Please continue where we left off. Refer to the summary and last exchange above for full context.');
  } else {
    parts.push('Please continue where we left off. Refer to the summary above for full context.');
  }

  return parts.join('\n');
}

function detectPlatform(url) {
  if (!url) return null;
  if (url.includes('claude.ai/chat/')) return 'claude';
  if (url.includes('chatgpt.com/c/')) return 'chatgpt';
  if (url.includes('gemini.google.com/app/')) return 'gemini';
  if (url.includes('perplexity.ai/search/')) return 'perplexity';
  return null;
}

function getNewChatUrl(platform) {
  const urls = {
    claude: 'https://claude.ai/new',
    chatgpt: 'https://chatgpt.com/',
    gemini: 'https://gemini.google.com/app',
    perplexity: 'https://www.perplexity.ai/'
  };
  return urls[platform];
}

async function ensureContentScript(tabId) {
  const alive = await pingContentScript(tabId);
  if (alive) return;

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js']
  });
  await new Promise((resolve) => setTimeout(resolve, 300));

  const aliveAfter = await pingContentScript(tabId);
  if (!aliveAfter) {
    throw new Error('Content script failed to initialize');
  }
}

async function pingContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'ping' });
    return true;
  } catch {
    return false;
  }
}

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

function clearBadge() {
  chrome.action.setBadgeText({ text: '' });
}
