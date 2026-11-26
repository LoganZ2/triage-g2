// SPDX-License-Identifier: Apache-2.0
// Real Telegram Bot API, Telegram Mini App bridge, OpenRouter AI reply drafter, and Voice command parser.

import type {
  LiveConnectorConfig,
  PriorityLevel,
  ReplyDraft,
  TelegramMessage,
} from './types.js';

export function scorePriority(text: string): PriorityLevel {
  const lower = text.toLowerCase();
  if (/(urgent|asap|p0|prod|down|outage|approve|sign|liquidation|margin|now|blocking|deadline|critical)/.test(lower)) {
    return 'P0';
  }
  if (/(meeting|review|confirm|call|pr|deploy|today|eta|schedule|invoice|question|\?)/.test(lower)) {
    return 'P1';
  }
  return 'P2';
}

export function buildDeterministicDrafts(text: string, sender: string): readonly ReplyDraft[] {
  const lower = text.toLowerCase();
  if (/(meeting|call|sync|zoom|pitch|demo|late|schedule|min)/.test(lower)) {
    return [
      { id: 'd1', label: 'Confirm', text: `On track — joining in 2 mins.`, source: 'AI_LOCAL' },
      { id: 'd2', label: '5m Late', text: `Running 5m late, please start without me.`, source: 'AI_LOCAL' },
      { id: 'd3', label: 'Reschedule', text: `Can we push 30 mins? Wrapping an urgent item.`, source: 'AI_LOCAL' },
    ];
  }
  if (/(approve|sign|deploy|release|merge|ship|pr|mainnet|testnet)/.test(lower)) {
    return [
      { id: 'd1', label: 'Approve', text: `Approved from G2 — green light to proceed.`, source: 'AI_LOCAL' },
      { id: 'd2', label: 'Hold', text: `Hold 15 mins — reviewing diff before sign-off.`, source: 'AI_LOCAL' },
      { id: 'd3', label: 'Check Logs', text: `Send test pass link & I will confirm right away.`, source: 'AI_LOCAL' },
    ];
  }
  return [
    { id: 'd1', label: 'Ack', text: `Got it ${sender.split(' ')[0]} — on it now.`, source: 'AI_LOCAL' },
    { id: 'd2', label: 'Confirm', text: `Confirmed. Will follow up with details shortly.`, source: 'AI_LOCAL' },
    { id: 'd3', label: 'Clarify', text: `Quick check: what is the deadline on this?`, source: 'AI_LOCAL' },
  ];
}

export async function generateAiDrafts(
  message: TelegramMessage,
  config: LiveConnectorConfig,
  fetchImpl: typeof fetch = fetch
): Promise<readonly ReplyDraft[]> {
  if (!config.openRouterApiKey.trim()) {
    return buildDeterministicDrafts(message.text, message.sender);
  }

  const res = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.openRouterApiKey.trim()}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://loganz2.github.io/triage-g2/',
      'X-Title': 'TriageG2 Even Realities G2',
    },
    body: JSON.stringify({
      model: config.openRouterModel || 'openai/gpt-4o-mini',
      temperature: 0.3,
      messages: [
        {
          role: 'system',
          content:
            'You draft ultra-concise Telegram replies for Even Realities G2 smart glasses (576x288 micro-LED). Return strict JSON array of 3 objects: [{"label":"<=10 chars","text":"<=58 chars"}]. No markdown.',
        },
        {
          role: 'user',
          content: `Sender: ${message.sender} in ${message.chatTitle}\nMessage: ${message.text}`,
        },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenRouter HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = data.choices?.[0]?.message?.content?.trim() ?? '';
  const match = raw.match(/\[[\s\S]*\]/);
  if (!match) return buildDeterministicDrafts(message.text, message.sender);

  const parsed = JSON.parse(match[0]) as Array<{ label?: string; text?: string }>;
  const valid = parsed
    .filter((x) => x.label && x.text)
    .slice(0, 3)
    .map((x, i) => ({
      id: `or-${i + 1}`,
      label: String(x.label).slice(0, 12),
      text: String(x.text).slice(0, 80),
      source: 'OPENROUTER' as const,
    }));

  return valid.length === 3 ? valid : buildDeterministicDrafts(message.text, message.sender);
}

// ── Real Telegram Bot API Client ──────────────────────────────────────────────

export async function verifyTelegramBot(
  token: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; username: string; id: number }> {
  const clean = token.trim();
  if (!clean) throw new Error('Telegram Bot Token is empty');
  const res = await fetchImpl(`https://api.telegram.org/bot${clean}/getMe`);
  const data = (await res.json()) as {
    ok: boolean;
    result?: { id: number; username: string };
    description?: string;
  };
  if (!data.ok || !data.result) {
    throw new Error(data.description ?? `Telegram getMe failed (HTTP ${res.status})`);
  }
  return { ok: true, username: data.result.username, id: data.result.id };
}

export async function pollTelegramUpdates(
  token: string,
  offset?: number,
  fetchImpl: typeof fetch = fetch
): Promise<{ messages: TelegramMessage[]; nextOffset?: number }> {
  const clean = token.trim();
  const q = offset ? `?offset=${offset}&limit=10` : '?limit=10';
  const res = await fetchImpl(`https://api.telegram.org/bot${clean}/getUpdates${q}`);
  const data = (await res.json()) as {
    ok: boolean;
    result?: Array<{
      update_id: number;
      message?: {
        message_id: number;
        date: number;
        text?: string;
        chat: { id: number; title?: string; username?: string; first_name?: string };
        from?: { first_name?: string; last_name?: string; username?: string };
      };
      channel_post?: {
        message_id: number;
        date: number;
        text?: string;
        chat: { id: number; title?: string; username?: string };
      };
    }>;
    description?: string;
  };

  if (!data.ok || !data.result) {
    throw new Error(data.description ?? `Telegram getUpdates failed (HTTP ${res.status})`);
  }

  let maxUpdateId: number | undefined;
  const messages: TelegramMessage[] = [];

  for (const upd of data.result) {
    maxUpdateId = Math.max(maxUpdateId ?? 0, upd.update_id);
    const msgObj = upd.message;
    const chanObj = upd.channel_post;
    const m = msgObj ?? chanObj;
    if (!m || !m.text) continue;

    const from = msgObj?.from;
    const senderName = from
      ? [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || 'Telegram User'
      : m.chat.title ?? 'Channel';
    const handle = from?.username
      ? `@${from.username}`
      : m.chat.username
        ? `@${m.chat.username}`
        : `chat:${m.chat.id}`;
    const chatTitle =
      m.chat.title ?? (msgObj?.chat.first_name ?? handle);
    const dt = new Date(m.date * 1000);
    const hhmm = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;

    messages.push({
      id: `tg-${upd.update_id}`,
      chatId: String(m.chat.id),
      telegramMessageId: m.message_id,
      chatTitle,
      sender: senderName,
      handle,
      priority: scorePriority(m.text),
      timestamp: hhmm,
      text: m.text,
      replied: false,
      drafts: buildDeterministicDrafts(m.text, senderName),
    });
  }

  return {
    messages,
    nextOffset: maxUpdateId !== undefined ? maxUpdateId + 1 : offset,
  };
}

export async function sendTelegramReply(
  token: string,
  chatId: string,
  text: string,
  replyToMessageId?: number,
  fetchImpl: typeof fetch = fetch
): Promise<{ messageId: number; delivery: 'TELEGRAM_BOT_API' }> {
  const clean = token.trim();
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
  };
  if (replyToMessageId) {
    payload.reply_parameters = { message_id: replyToMessageId };
  }

  const res = await fetchImpl(`https://api.telegram.org/bot${clean}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    ok: boolean;
    result?: { message_id: number };
    description?: string;
  };
  if (!data.ok || !data.result) {
    throw new Error(data.description ?? `Telegram sendMessage failed (HTTP ${res.status})`);
  }
  return { messageId: data.result.message_id, delivery: 'TELEGRAM_BOT_API' };
}

interface TelegramMiniAppWindow {
  Telegram?: {
    WebApp?: {
      ready?: () => void;
      initDataUnsafe?: {
        user?: { username?: string; first_name?: string };
      };
    };
  };
}

export function detectTelegramMiniApp(): string | null {
  if (typeof globalThis === 'undefined') return null;
  const tg = (globalThis as unknown as TelegramMiniAppWindow).Telegram?.WebApp;
  if (!tg) return null;
  try {
    tg.ready?.();
  } catch {
    // ignore outside Mini App
  }
  const u = tg.initDataUnsafe?.user;
  if (!u) return 'Telegram Mini App Bridge Active';
  return u.username ? `@${u.username}` : u.first_name ?? 'Telegram User';
}

// ── Voice Command Parser (G2 Microphone -> Read/Write Actions) ────────────────

export type ParsedVoiceIntent =
  | { readonly type: 'REPLY_ACTIVE'; readonly text: string }
  | { readonly type: 'ADD_TASK'; readonly title: string }
  | { readonly type: 'PING_LATE'; readonly minutes: number }
  | { readonly type: 'NAVIGATE'; readonly view: 'VIP_TRIAGE' | 'CHANNEL_DIGEST' | 'BRIEF_TASKS' };

export function parseVoiceCommand(rawTranscript: string): ParsedVoiceIntent {
  const clean = rawTranscript.trim();
  const lower = clean.toLowerCase();

  const lateMatch = lower.match(/(?:running\s+)?(\d+)?\s*(?:min|minute|minutes|m)\s+late|running late/);
  if (lateMatch) {
    const mins = lateMatch[1] ? Math.max(1, Math.min(60, parseInt(lateMatch[1], 10))) : 5;
    return { type: 'PING_LATE', minutes: mins };
  }

  const taskMatch = clean.match(/^(?:add\s+task|create\s+task|remind\s+me(?:\s+to)?|todo)\s*[:,-]?\s*(.+)$/i);
  if (taskMatch && taskMatch[1].trim()) {
    return { type: 'ADD_TASK', title: taskMatch[1].trim() };
  }

  if (/^(?:open\s+|show\s+)?digest\b/.test(lower)) {
    return { type: 'NAVIGATE', view: 'CHANNEL_DIGEST' };
  }
  if (/^(?:open\s+|show\s+)?(?:brief|meetings?|tasks?)\b/.test(lower)) {
    return { type: 'NAVIGATE', view: 'BRIEF_TASKS' };
  }
  if (/^(?:open\s+|show\s+)?(?:inbox|vip|messages?)\b/.test(lower)) {
    return { type: 'NAVIGATE', view: 'VIP_TRIAGE' };
  }

  const replyPrefix = clean.replace(/^(?:reply|send|tell\s+\w+|say)\s*[:,-]?\s*/i, '').trim();
  return { type: 'REPLY_ACTIVE', text: replyPrefix || clean };
}
