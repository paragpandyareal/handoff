// content.js — Multi-platform content script for Handoff extension

(function () {
  'use strict';

  if (window.__handoffLoaded) return;
  window.__handoffLoaded = true;

  // ── Safe messaging (handles extension context invalidation after reload) ──
  function safeSendMessage(msg) {
    try {
      if (!chrome.runtime?.id) return Promise.resolve(null);
      return chrome.runtime.sendMessage(msg);
    } catch {
      console.warn('Handoff: extension context invalidated, ignoring.');
      return Promise.resolve(null);
    }
  }

  // ── Default summary prompt ──
  const DEFAULT_PROMPT =
    'Summarize this entire conversation in a concise paragraph. Include all key decisions, context, and outcomes. Format it as a handoff summary that would let someone continue this work without losing anything important.';

  // ── Platform-specific selectors and behaviors ──
  const PLATFORMS = {
    claude: {
      inputSelector: '.ProseMirror[contenteditable="true"]',
      inputType: 'prosemirror',
      userMessageSelector: '[data-testid="user-message"]',
      assistantMessageSelector: '.font-claude-response',
      streamingSelector: '[data-is-streaming]',
      sendButtonSelector: 'fieldset button[aria-label="Send message"]',
      conversationSelector: '.flex-1.flex.flex-col.px-4.max-w-3xl',
      newChatUrl: 'claude.ai/new',
      isConversation: (url) => url.includes('claude.ai/chat/'),
      isNewChat: (url) => url.includes('claude.ai/new'),
      isStreamingDone: (el) => el.dataset.isStreaming === 'false',
    },

    chatgpt: {
      // ChatGPT has two textboxes; #prompt-textarea is the classic ID, fall back to placeholder
      inputSelector: '#prompt-textarea, [role="textbox"][placeholder="Ask anything"]',
      inputType: 'contenteditable-div',
      userMessageSelector: '[data-message-author-role="user"]',
      assistantMessageSelector: '[data-message-author-role="assistant"]',
      streamingSelector: 'button[aria-label="Stop streaming"], button[data-testid="stop-button"]',
      sendButtonSelector: 'button[data-testid="send-button"], form button[aria-label="Send"]',
      conversationSelector: '[role="presentation"]',
      newChatUrl: 'chatgpt.com',
      isConversation: (url) => url.includes('chatgpt.com/c/'),
      isNewChat: (url) => /chatgpt\.com\/?(\?|$)/.test(url),
      isStreamingDone: null,
    },

    gemini: {
      // Gemini input is a textbox labeled "Enter a prompt for Gemini"
      inputSelector: '[aria-label="Enter a prompt for Gemini"], rich-textarea [contenteditable="true"]',
      inputType: 'auto', // detect at runtime
      // Gemini uses custom elements or divs; detect responses by their action buttons
      userMessageSelector: '.query-content, user-query, [data-turn-role="user"]',
      assistantMessageSelector: '.response-content, model-response, [data-turn-role="model"]',
      // Gemini has no reliable streaming indicator; use the Copy button as a "done" signal
      streamingSelector: '.loading-indicator, .response-streaming',
      sendButtonSelector: 'button[aria-label="Send message"]',
      conversationSelector: 'main',
      newChatUrl: 'gemini.google.com/app',
      isConversation: (url) => /gemini\.google\.com\/app\/[a-f0-9]/.test(url),
      isNewChat: (url) => /gemini\.google\.com\/app\/?(\?|$)/.test(url),
      isStreamingDone: null,
      // Custom: use Copy button count as response detection
      responseReadySelector: 'button[aria-label="Copy"]',
    },

    perplexity: {
      // Perplexity input is a textbox with "Ask a follow-up" placeholder
      inputSelector: 'textarea, [role="textbox"]',
      inputType: 'auto',
      // Use "Copy query" buttons to count user turns, "Copy" buttons for assistant turns
      // Text extraction uses the responseReadySelector fallback (walks up to parent container)
      userMessageSelector: 'button[aria-label="Edit query"]',
      assistantMessageSelector: 'button[aria-label="Helpful"]',
      streamingSelector: '[class*="loading"], [class*="streaming"]',
      sendButtonSelector: 'button[aria-label="Submit"]',
      conversationSelector: 'main',
      newChatUrl: 'perplexity.ai',
      isConversation: (url) => url.includes('perplexity.ai/search/'),
      isNewChat: (url) => /perplexity\.ai\/?(\?|$)/.test(url),
      isStreamingDone: null,
      // "Helpful" button appears only after a complete response
      responseReadySelector: 'button[aria-label="Helpful"]',
    },
  };

  // ── Detect which platform we're on ──
  function detectPlatform() {
    const url = location.href;
    for (const [name, config] of Object.entries(PLATFORMS)) {
      if (url.includes(name === 'chatgpt' ? 'chatgpt.com' : name === 'perplexity' ? 'perplexity.ai' : name === 'gemini' ? 'gemini.google.com' : 'claude.ai')) {
        return { name, config };
      }
    }
    return null;
  }

  // ── Message Listeners ──
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'ping') {
      sendResponse({ ok: true });
      return false;
    }

    if (msg.action === 'start-handoff') {
      const platform = PLATFORMS[msg.platform];
      if (platform) {
        const prompt = msg.summaryPrompt || DEFAULT_PROMPT;
        runHandoffFlow(msg.platform, platform, prompt).catch((err) => {
          console.error('Handoff flow error:', err);
          safeSendMessage({ action: 'handoff-error', error: err.message });
        });
      }
      sendResponse({ ok: true });
    }
    return false;
  });

  // ── On page load: check for pending context to paste ──
  checkAndPastePendingContext().catch(() => {});

  // SPA navigation detection
  let lastUrl = location.href;
  const observer = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(() => checkAndPastePendingContext().catch(() => {}), 1500);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // ── Get the conversation container (scopes all queries to avoid sidebar pollution) ──
  function getConversationContainer(platform) {
    return document.querySelector(platform.conversationSelector) || document.body;
  }

  // ── Main Handoff Flow ──
  async function runHandoffFlow(platformName, platform, summaryPrompt) {
    const container = getConversationContainer(platform);

    // Step 1: Grab last exchange before sending summary prompt
    const lastExchange = getLastExchange(platform, container);

    // Step 2: Count existing assistant messages (scoped to container)
    const assistantCountBefore = container.querySelectorAll(platform.assistantMessageSelector).length;

    // Step 3: Inject summary prompt and submit
    const injected = await injectAndSubmit(platform, summaryPrompt);
    if (!injected) {
      safeSendMessage({ action: 'handoff-error', error: 'Could not inject summary prompt' });
      return;
    }

    // Step 4: Wait for the response
    let summary = null;
    try {
      await waitForNewResponse(platform, container, assistantCountBefore);
      // Grab the last assistant response (scoped to container)
      const allResponses = container.querySelectorAll(platform.assistantMessageSelector);
      if (allResponses.length > 0) {
        summary = getTextFromElement(allResponses[allResponses.length - 1]);
      }
    } catch (err) {
      console.warn('Timeout waiting for summary response:', err);
      if (!lastExchange) {
        safeSendMessage({ action: 'handoff-error', error: 'Timed out waiting for summary' });
        return;
      }
    }

    // Step 5: Send data to background
    safeSendMessage({
      action: 'content-data-ready',
      data: {
        summary,
        lastExchange,
        platform: platformName,
      },
    });
  }

  // ── DOM Helpers ──

  function getLastExchange(platform, container) {
    const userMsgs = container.querySelectorAll(platform.userMessageSelector);
    const assistantMsgs = container.querySelectorAll(platform.assistantMessageSelector);

    if (assistantMsgs.length === 0) return null;

    return {
      user: userMsgs.length > 0 ? getTextFromElement(userMsgs[userMsgs.length - 1]) : '(not captured)',
      assistant: getTextFromElement(assistantMsgs[assistantMsgs.length - 1]),
    };
  }

  // Extract meaningful text from an element. If the element itself is a small button/marker,
  // walk up the DOM to find the nearest parent with substantial text content.
  function getTextFromElement(el) {
    const text = el.innerText?.trim() || '';
    // If the element has enough text, use it directly
    if (text.length > 50) return text;
    // Otherwise it's probably a button/marker — walk up to find the turn container
    let parent = el.parentElement;
    for (let i = 0; i < 8; i++) {
      if (!parent) break;
      const parentText = parent.innerText?.trim() || '';
      if (parentText.length > 100) return parentText;
      parent = parent.parentElement;
    }
    return text; // return whatever we have
  }

  async function injectAndSubmit(platform, text) {
    const input = document.querySelector(platform.inputSelector);
    if (!input) return false;

    // Determine actual input type (auto-detect or use config)
    const inputType = resolveInputType(platform.inputType, input);

    // Inject text based on input type
    if (inputType === 'textarea') {
      input.focus();
      // Use native setter to trigger React/framework onChange
      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype, 'value'
      ).set;
      nativeSetter.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      // prosemirror or contenteditable-div
      input.focus();
      // Clear existing content first
      input.innerHTML = '';
      await sleep(50);
      // Insert as paragraphs
      input.innerHTML = `<p>${escapeHtml(text)}</p>`;
      // Fire multiple events to ensure frameworks pick up the change
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Wait for UI to update (send button to appear/enable)
    await sleep(400);

    // Try clicking the send button
    const sendBtn = document.querySelector(platform.sendButtonSelector);
    if (sendBtn && !sendBtn.disabled) {
      sendBtn.click();
      return true;
    }

    // Fallback: Enter key on the input element
    await sleep(100);
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      })
    );

    return true;
  }

  function waitForNewResponse(platform, container, assistantCountBefore) {
    return new Promise((resolve, reject) => {
      const TIMEOUT = 120000;
      const POLL_INTERVAL = 500;
      const MAX_STREAMING_WAIT = 30000; // max 30s after finding new message

      const timeout = setTimeout(() => {
        clearInterval(interval);
        reject(new Error('timeout'));
      }, TIMEOUT);

      // Also track a secondary signal (e.g. Gemini's Copy buttons)
      const readySel = platform.responseReadySelector;
      const readyCountBefore = readySel ? container.querySelectorAll(readySel).length : -1;

      let foundNew = false;
      let foundNewAt = 0;
      const interval = setInterval(() => {
        const assistantMsgs = container.querySelectorAll(platform.assistantMessageSelector);

        // Phase 1: Wait for a new assistant message to appear
        // Check both the primary selector and the secondary "ready" selector
        if (!foundNew) {
          const primaryNew = assistantMsgs.length > assistantCountBefore;
          const secondaryNew = readySel
            ? container.querySelectorAll(readySel).length > readyCountBefore
            : false;

          if (primaryNew || secondaryNew) {
            foundNew = true;
            foundNewAt = Date.now();
            console.log(`Handoff: new response detected (primary: ${primaryNew}, secondary: ${secondaryNew})`);
          }
          return;
        }

        // Phase 2: Wait for streaming to finish
        let isDone = false;

        if (readySel) {
          // For platforms with a "ready" selector (Gemini Copy btn, Perplexity Helpful btn):
          // wait for the ready count to increase — this means the new response is fully rendered
          const currentReadyCount = container.querySelectorAll(readySel).length;
          isDone = currentReadyCount > readyCountBefore;
        } else {
          // For Claude/ChatGPT: use streaming indicator check
          isDone = isResponseComplete(platform, container);
        }

        // Safety net: auto-resolve after max wait (handles edge cases)
        const waitedTooLong = Date.now() - foundNewAt > MAX_STREAMING_WAIT;

        if (isDone || waitedTooLong) {
          clearInterval(interval);
          clearTimeout(timeout);
          // Extra delay to ensure text is fully rendered
          setTimeout(resolve, 500);
        }
      }, POLL_INTERVAL);
    });
  }

  function isResponseComplete(platform, container) {
    // Claude: check data-is-streaming attribute
    if (platform.isStreamingDone) {
      const streamEls = container.querySelectorAll(platform.streamingSelector);
      if (streamEls.length === 0) return true;
      const last = streamEls[streamEls.length - 1];
      return platform.isStreamingDone(last);
    }

    // ChatGPT: stop button disappears when done
    // Gemini/Perplexity: loading indicators disappear when done
    // Use document-level for these since the stop button may be outside the conversation container
    const streamingIndicator = document.querySelector(platform.streamingSelector);
    return !streamingIndicator;
  }

  // ── Paste Pending Context into New Chat ──

  async function checkAndPastePendingContext() {
    const detected = detectPlatform();
    if (!detected) return;

    const { name: platformName, config: platform } = detected;

    // Check if this is a new-chat page for this platform
    if (!platform.isNewChat(location.href)) return;

    const response = await safeSendMessage({ action: 'get-pending-context' });
    if (!response || !response.context) return;

    const { message, platform: ctxPlatform, timestamp } = response.context;

    // Only paste if the platform matches
    if (ctxPlatform !== platformName) return;

    // Expire after 5 minutes
    if (Date.now() - timestamp > 5 * 60 * 1000) {
      safeSendMessage({ action: 'context-pasted' });
      return;
    }

    // Wait for input to be available
    const input = await waitForElement(platform.inputSelector, 10000);
    if (!input) {
      safeSendMessage({ action: 'handoff-error', error: 'Could not find input on new chat' });
      return;
    }

    await sleep(800);

    // Inject and submit using the shared helper
    await injectAndSubmit(platform, message);

    safeSendMessage({ action: 'context-pasted' });
  }

  // ── Utilities ──

  function resolveInputType(configType, element) {
    if (configType !== 'auto') return configType;
    // Auto-detect: check if it's a textarea, input, or contenteditable
    const tag = element.tagName.toLowerCase();
    if (tag === 'textarea') return 'textarea';
    if (tag === 'input') return 'textarea'; // treat input like textarea for value setting
    if (element.getAttribute('contenteditable') === 'true') return 'contenteditable-div';
    // Check if it has a value property (textarea-like)
    if ('value' in element && tag !== 'div') return 'textarea';
    return 'contenteditable-div';
  }

  function waitForElement(selector, timeoutMs = 10000) {
    return new Promise((resolve) => {
      const existing = document.querySelector(selector);
      if (existing) {
        resolve(existing);
        return;
      }
      let elapsed = 0;
      const step = 200;
      const interval = setInterval(() => {
        elapsed += step;
        const el = document.querySelector(selector);
        if (el) {
          clearInterval(interval);
          resolve(el);
        } else if (elapsed >= timeoutMs) {
          clearInterval(interval);
          resolve(null);
        }
      }, step);
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
})();
