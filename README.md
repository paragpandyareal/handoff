# Handoff

One-click context carry-over for AI chats. Works with Claude, ChatGPT, Gemini, and Perplexity.

## What it does

When your AI conversation gets too long and the model starts losing context, click the Handoff icon. It automatically:

1. Asks the AI to summarize the conversation
2. Captures the summary and your last exchange
3. Opens a new chat tab
4. Pastes a structured context message and submits it

One click. Zero copy-pasting.

## Install from Chrome Web Store

*(Coming soon)*

## Install manually (Developer Mode)

1. Download or clone this repository
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (toggle in the top-right corner)
4. Click **Load unpacked**
5. Select the folder containing these files
6. The Handoff icon will appear in your toolbar — if you don't see it, click the puzzle piece icon and pin it

## How to use

1. Open an active conversation on **Claude**, **ChatGPT**, **Gemini**, or **Perplexity**
2. Click the **Handoff** icon in your toolbar
3. Wait for the badge to show "..." (working), then "NEW" (opening new tab)
4. A new chat opens with your conversation context pre-loaded

## Customize the summary prompt

Right-click the Handoff icon and select **Options**, or go to `chrome://extensions` > Handoff > **Extension options**.

## Tips

- Make sure you are on an active conversation page (not the homepage) before clicking
- Wait for the AI to finish responding before clicking Handoff
- If the badge shows "ERR", refresh the page and try again

## Supported platforms

| Platform | Status |
|----------|--------|
| Claude (claude.ai) | Supported |
| ChatGPT (chatgpt.com) | Supported |
| Gemini (gemini.google.com) | Supported |
| Perplexity (perplexity.ai) | Supported |

## Privacy

- No data collection whatsoever
- No external servers or analytics
- All data stays in your browser
- See [privacy-policy.html](privacy-policy.html) for details

## Disclaimer

This extension is provided as-is, with no warranty of any kind. The developer assumes no responsibility or liability for any issues, data loss, or unintended behavior arising from the use of this extension. Use at your own risk.

This extension is not affiliated with, endorsed by, or associated with Anthropic (Claude), OpenAI (ChatGPT), Google (Gemini), or Perplexity AI. AI chat platforms may update their interfaces at any time, which could temporarily break functionality.

## License

MIT
