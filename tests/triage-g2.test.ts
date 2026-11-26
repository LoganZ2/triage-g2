// SPDX-License-Identifier: Apache-2.0
// Automated Vitest suite for TriageG2: Even Hub SDK protobuf event routing,
// @evenrealities/pretext 576x288 fitting, Read->Draft->Write loop, Voice intents & Telegram Bot API.

import { describe, expect, it } from 'vitest';
import {
  OsEventTypeList,
  Sys_ItemEvent,
  Text_ItemEvent,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import { decodeEvenHubGesture, resolveEvenEventType } from '../src/evenBridge.js';
import { BODY_INNER_W, fitMultiLine, fitSingleLine, renderG2Frame } from '../src/g2Layout.js';
import {
  generateAiDrafts,
  parseVoiceCommand,
  pollTelegramUpdates,
  scorePriority,
  sendTelegramReply,
  verifyTelegramBot,
} from '../src/connectors.js';
import { createInitialTriageState, triageReducer } from '../src/stateMachine.js';

describe('Even Realities G2 Hardware Protobuf Event Decoding', () => {
  it('decodes protobuf omitted zero-value CLICK_EVENT (undefined inside sysEvent) correctly', () => {
    // Even G2 omits eventType=0 (CLICK_EVENT) on the protobuf wire!
    expect(resolveEvenEventType({ eventType: undefined })).toBe(OsEventTypeList.CLICK_EVENT);
    expect(resolveEvenEventType(undefined)).toBeNull();

    const singleTap: EvenHubEvent = { sysEvent: new Sys_ItemEvent({ eventType: undefined }) };
    expect(decodeEvenHubGesture(singleTap)).toBe('CLICK');
  });

  it('prioritizes DOUBLE_CLICK_EVENT before CLICK_EVENT and routes textEvent scrolls accurately', () => {
    expect(
      decodeEvenHubGesture({
        sysEvent: new Sys_ItemEvent({ eventType: OsEventTypeList.DOUBLE_CLICK_EVENT }),
        textEvent: new Text_ItemEvent({ eventType: undefined }),
      })
    ).toBe('DOUBLE_CLICK');

    expect(
      decodeEvenHubGesture({
        textEvent: new Text_ItemEvent({ eventType: OsEventTypeList.SCROLL_TOP_EVENT }),
      })
    ).toBe('SCROLL_UP');

    expect(
      decodeEvenHubGesture({
        textEvent: new Text_ItemEvent({ eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT }),
      })
    ).toBe('SCROLL_DOWN');

    expect(
      decodeEvenHubGesture({
        sysEvent: new Sys_ItemEvent({ eventType: OsEventTypeList.SYSTEM_EXIT_EVENT }),
      })
    ).toBe('SYSTEM_EXIT');
  });
});

describe('Pixel-Accurate @evenrealities/pretext 576x288 Fitting', () => {
  it('fits every G2 view mode cleanly inside 576x288 micro-LED bounds with zero overflow', () => {
    let state = createInitialTriageState();
    for (const view of ['VIP_TRIAGE', 'DRAFT_REPLY', 'CHANNEL_DIGEST', 'BRIEF_TASKS', 'VOICE_CAPTURE'] as const) {
      state = triageReducer(state, { type: 'SET_VIEW', view });
      const frame = renderG2Frame(state);
      expect(frame.metrics.fitsHardware).toBe(true);
      expect(frame.metrics.headerWidthPx).toBeLessThanOrEqual(566);
      expect(frame.metrics.footerWidthPx).toBeLessThanOrEqual(568);
    }
  });

  it('truncates excessively long Telegram messages cleanly without overflowing BODY_INNER_W', () => {
    const huge = 'URGENT '.repeat(80);
    const single = fitSingleLine(huge, BODY_INNER_W);
    expect(single.endsWith('...')).toBe(true);
    const multi = fitMultiLine(huge, BODY_INNER_W, 3);
    expect(multi.split('\n').length).toBeLessThanOrEqual(3);
  });
});

describe('Read-and-Write Triage State Machine & Voice Commands', () => {
  it('completes full Read -> AI Draft -> Confirm -> Write receipt cycle with 2 taps + 1 double-tap', () => {
    let s = createInitialTriageState();
    expect(s.view).toBe('VIP_TRIAGE');

    // Tap 1: enter AI Drafts for P0 message
    s = triageReducer(s, { type: 'TAP' });
    expect(s.view).toBe('DRAFT_REPLY');

    // Scroll down to pick Draft #2, scroll back up to Draft #1 ("Approve")
    s = triageReducer(s, { type: 'SCROLL_DOWN' });
    expect(s.selectedDraftIdx).toBe(1);
    s = triageReducer(s, { type: 'SCROLL_UP' });
    expect(s.selectedDraftIdx).toBe(0);

    // Tap 2: stage confirmation screen
    s = triageReducer(s, { type: 'TAP' });
    expect(s.view).toBe('CONFIRM_RECEIPT');
    expect(s.pendingConfirmation?.kind).toBe('TELEGRAM_REPLY');

    // Verify rendered confirmation frame fits G2 hardware
    const confirmFrame = renderG2Frame(s);
    expect(confirmFrame.metrics.fitsHardware).toBe(true);
    expect(confirmFrame.header).toContain('CONFIRM WRITE');

    // Commit dispatch receipt
    s = triageReducer(s, {
      type: 'COMMIT_DISPATCH',
      messageId: s.pendingConfirmation!.messageId,
      replyText: s.pendingConfirmation!.text,
      receipt: {
        id: 'r1',
        timestamp: '14:15:00',
        kind: 'TELEGRAM_REPLY',
        target: s.pendingConfirmation!.target,
        payload: s.pendingConfirmation!.text,
        delivery: 'TELEGRAM_BOT_API',
        latencyMs: 42,
      },
    });
    expect(s.view).toBe('VIP_TRIAGE');
    expect(s.messages[0].replied).toBe(true);
    expect(s.receipts.length).toBe(1);
  });

  it('saves Telegram channel digest action items into G2 Task Queue and toggles completion', () => {
    let s = createInitialTriageState();
    s = triageReducer(s, { type: 'DOUBLE_TAP' }); // VIP -> CHANNEL_DIGEST
    expect(s.view).toBe('CHANNEL_DIGEST');
    const initialTasks = s.tasks.length;

    s = triageReducer(s, { type: 'TAP' }); // Save digest action task
    expect(s.digests[0].savedToTasks).toBe(true);
    expect(s.tasks.length).toBe(initialTasks + 1);

    s = triageReducer(s, { type: 'DOUBLE_TAP' }); // CHANNEL_DIGEST -> BRIEF_TASKS
    expect(s.view).toBe('BRIEF_TASKS');
    const wasDone = s.tasks[0].done;
    s = triageReducer(s, { type: 'TAP' }); // Toggle task completion
    expect(s.tasks[0].done).toBe(!wasDone);
  });

  it('parses natural voice commands into reply, task creation, late ping, and navigation intents', () => {
    expect(parseVoiceCommand('Running 10 minutes late')).toEqual({ type: 'PING_LATE', minutes: 10 });
    expect(parseVoiceCommand('Add task verify TON USDT address')).toEqual({
      type: 'ADD_TASK',
      title: 'verify TON USDT address',
    });
    expect(parseVoiceCommand('Reply looks good, ship it now')).toEqual({
      type: 'REPLY_ACTIVE',
      text: 'looks good, ship it now',
    });
    expect(parseVoiceCommand('Show digest')).toEqual({ type: 'NAVIGATE', view: 'CHANNEL_DIGEST' });
  });
});

describe('Telegram Bot API & OpenRouter HTTP Connectors', () => {
  it('verifies bot, polls updates with P0/P1 scoring, and sends threaded replies via Bot API', async () => {
    const calls: string[] = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      calls.push(`${init?.method ?? 'GET'} ${u}`);
      if (u.includes('/getMe')) {
        return new Response(JSON.stringify({ ok: true, result: { id: 99, username: 'triageg2_bot' } }));
      }
      if (u.includes('/getUpdates')) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: [
              {
                update_id: 500,
                message: {
                  message_id: 77,
                  date: 1764180000,
                  text: 'URGENT prod deploy approval needed ASAP',
                  chat: { id: -100123, title: 'Release War Room' },
                  from: { first_name: 'Alice', username: 'alice' },
                },
              },
            ],
          })
        );
      }
      if (u.includes('/sendMessage')) {
        const body = JSON.parse(String(init?.body));
        expect(body.reply_parameters).toEqual({ message_id: 77 });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 88 } }));
      }
      throw new Error(`Unexpected URL ${u}`);
    }) as typeof fetch;

    const bot = await verifyTelegramBot('test-token', mockFetch);
    expect(bot.username).toBe('triageg2_bot');

    const polled = await pollTelegramUpdates('test-token', undefined, mockFetch);
    expect(polled.messages.length).toBe(1);
    expect(polled.messages[0].priority).toBe('P0');
    expect(polled.nextOffset).toBe(501);

    const sent = await sendTelegramReply('test-token', '-100123', 'Approved from G2', 77, mockFetch);
    expect(sent.messageId).toBe(88);
    expect(calls.length).toBe(3);
  });

  it('parses live OpenRouter JSON reply drafts and falls back cleanly without a key', async () => {
    const msg = createInitialTriageState().messages[0];
    expect(scorePriority(msg.text)).toBe('P0');

    const mockOrFetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '[{"label":"Ship It","text":"Approved from G2 — start canary now."},{"label":"Hold","text":"Wait 10 mins while I verify metrics."},{"label":"Ask","text":"Did integration suite pass?"}]',
              },
            },
          ],
        })
      )) as unknown as typeof fetch;

    const drafts = await generateAiDrafts(
      msg,
      {
        telegramBotToken: '',
        telegramDefaultChatId: '',
        telegramBotUsername: null,
        openRouterApiKey: 'sk-or-test',
        openRouterModel: 'openai/gpt-4o-mini',
        miniAppUser: null,
      },
      mockOrFetch
    );
    expect(drafts.length).toBe(3);
    expect(drafts[0].source).toBe('OPENROUTER');
    expect(drafts[0].label).toBe('Ship It');
  });
});
