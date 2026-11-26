# TriageG2 — Zero-Phone Telegram & AI Read-and-Write HUD for Even Realities G2

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-141513.svg)](LICENSE)
[![Even Hub SDK](https://img.shields.io/badge/Even_Hub_SDK-0.0.16_%2B_Pretext_0.1.4-0d2b18.svg)](package.json)
[![Tests](https://img.shields.io/badge/Vitest-9%2F9_Passing-0b6e4f.svg)](tests/triage-g2.test.ts)

**TriageG2** brings true **read-and-write** Telegram, AI reply drafting, channel digests, and meeting triage to **Even Realities G2** smart glasses (`576×288` 4-bit monochrome green micro-LED) and the **Even R1** smart ring.

- **Tracks:** `01 · Messaging & News` (Primary) + `04 · AI Assistants & Work` (Secondary) + **Special Prize: `Best Telegram Integration`**
- **Live Interactive Optical Bench (Zero Setup):** https://loganz2.github.io/triage-g2/
- **Narrated Walkthrough Video (Direct `.mp4`):** https://loganz2.github.io/triage-g2/demo.mp4
- **Packaged Even G2 `.ehpk` Release:** https://github.com/LoganZ2/triage-g2/releases/tag/v1.0.0

---

## Problem & Solution

Checking urgent Telegram messages, group approvals, or meeting schedule shifts shouldn't pull you into a 15-minute phone scroll. **TriageG2** turns Even Realities G2 into a calm, zero-phone **Read → Confirm → Write** instrument:

1. **01 · VIP Triage (`Messaging & News`):** Shows ONE priority-scored Telegram message (`P0 / P1`) at a time from your chosen VIP chats or Telegram Bot inbox. Scroll with the Even R1 ring; single-tap to open AI reply drafts.
2. **02 · AI Draft & Live Send (`Messaging & News` + `AI Assistants & Work`):** Offers 3 concise, G2-fitted AI reply drafts (via live **OpenRouter API** or instant context-aware local fallback) plus a live **G2 Microphone Voice Reply** slot (`bridge.audioControl(true)` + Web Speech API). Double-tap confirms and dispatches a real threaded Telegram `sendMessage` (with `reply_parameters`) — or sandbox delivery when testing without keys.
3. **03 · Telegram Channel Digest (`Messaging & News`):** Compresses noisy Telegram crypto/dev channels into a 3-bullet glanceable brief; single-tap saves the extracted action item straight into your Task Queue.
4. **04 · Next Meeting Brief & Tasks (`AI Assistants & Work`):** Displays your next meeting countdown, talking points, and voice/Telegram-created tasks; tap to toggle completion or say `"Running 5 min late"` to dispatch an immediate Telegram group ping.

---

## Built Properly for Real Even G2 Hardware

- **Official Even Hub SDK (`@evenrealities/even_hub_sdk@0.0.16`):**
  - Mounts 3 exact `TextContainerProperty` boxes (`header` `576×38`, `body` `576×204`, `footer` `576×38`) via `createStartUpPageContainer`.
  - Correctly handles the G2 protobuf zero-value quirk (`OsEventTypeList.CLICK_EVENT === 0` arrives with `eventType === undefined`) inside `resolveEvenEventType`, checks `DOUBLE_CLICK_EVENT` before `CLICK_EVENT`, and routes `sysEvent` vs `textEvent` cleanly.
  - Serializes and debounces BLE `textContainerUpgrade` writes (`120ms`) so rapid R1 ring scrolls never flood the glasses' BLE render queue.
- **Pixel-Accurate LVGL Fitting (`@evenrealities/pretext@0.1.4`):**
  - Every header, body paragraph, and footer is measured and fitted with `getTextWidth`, `pxTruncate`, and `measureTextWrap` so **zero lines ever clip or overflow** on the 576×288 micro-LED lens.
- **Real Telegram Bot API + Telegram Mini App + OpenRouter:**
  - Paste any Telegram Bot Token in the Companion Console (`LIVE API` tab) to verify via `GET /getMe`, pull real incoming chats via `GET /getUpdates`, and send real threaded replies via `POST /sendMessage` — keys remain in browser memory only and are never stored or committed.
  - Automatically detects `window.Telegram.WebApp` when launched as a Telegram Mini App.
  - Works immediately in **Sandbox Mode** with zero API keys so judges can click **RUN 6S READ & WRITE DEMO** or use keyboard shortcuts (`↑` `↓` `Enter` `Space` `V`) right in the browser.

---

## Quickstart & Testing on Even Hub Simulator or Real G2

```bash
git clone https://github.com/LoganZ2/triage-g2.git
cd triage-g2
npm install

# Run automated Vitest suite (protobuf decoding, pretext 576x288 fit, state machine, Telegram/OpenRouter APIs)
npm test

# Start local dev server
npm run dev

# Point the official Even Hub Simulator at TriageG2
npx @evenrealities/evenhub-simulator http://localhost:5173

# Or build & package a real .ehpk bundle for Even G2 glasses
npm run pack
```

---

## License

Licensed under the **Apache License 2.0**. See [`LICENSE`](LICENSE).
