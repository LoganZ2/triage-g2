// SPDX-License-Identifier: Apache-2.0
// Pure Read-and-Write state machine for TriageG2 (driven identically by Even R1 Ring, G2 temple tap, and Companion UI).

import { buildDeterministicDrafts, parseVoiceCommand } from './connectors.js';
import type { ActionReceipt, G2ViewMode, TelegramMessage, TriageState } from './types.js';

export function createInitialTriageState(): TriageState {
  const rawMessages: Array<Omit<TelegramMessage, 'drafts'>> = [
    {
      id: 'msg-1',
      chatId: '-1002948102',
      chatTitle: 'Core Eng · Release',
      sender: 'Elena Vance',
      handle: '@elenavance',
      priority: 'P0',
      timestamp: '14:12',
      text: 'Mainnet PR #418 passed all 92 tests. Approve canary rollout before 15:00 UTC?',
      replied: false,
    },
    {
      id: 'msg-2',
      chatId: '-1002948210',
      chatTitle: 'Dubai Demo Ops',
      sender: 'Tariq Al-Mansoor',
      handle: '@tariqops',
      priority: 'P1',
      timestamp: '14:08',
      text: 'Judges moved the G2 Discord dry-run up by 15 mins. Can you join at 14:30?',
      replied: false,
    },
    {
      id: 'msg-3',
      chatId: '77420911',
      chatTitle: 'Direct Message',
      sender: 'Kenji Sato',
      handle: '@kenjisato',
      priority: 'P1',
      timestamp: '13:54',
      text: 'Confirming invoice #1042 for Q4 hardware kits — still good to wire on Friday?',
      replied: false,
    },
  ];

  const messages: TelegramMessage[] = rawMessages.map((m) => ({
    ...m,
    drafts: buildDeterministicDrafts(m.text, m.sender),
  }));

  return {
    view: 'VIP_TRIAGE',
    messages,
    selectedMsgIdx: 0,
    selectedDraftIdx: 0,
    digests: [
      {
        id: 'dig-1',
        channel: '@EvenDevBuilders',
        category: 'Hardware SDK',
        timestamp: '14:05',
        headline: 'Even Hub SDK 0.0.16 + Pretext LVGL Release',
        bullets: [
          'Protobuf omits zero CLICK_EVENT — resolve inside envelope check',
          'Debounce BLE textContainerUpgrade writes to >=120ms',
          'Use @evenrealities/pretext pxTruncate for 576x288 fitting',
        ],
        actionTask: 'Verify G2 .ehpk bundle with evenhub pack',
        savedToTasks: false,
      },
      {
        id: 'dig-2',
        channel: '@TON_DeFi_Pulse',
        category: 'Telegram Ecosystem',
        timestamp: '13:40',
        headline: 'TON USDT Liquidity & Mini App Auth Update',
        bullets: [
          'TON native USDT transfer volume up 18% this week',
          'Telegram Mini Apps 8.0 adds fullscreen biometrics',
          'Bot API reply_parameters improves thread quoting',
        ],
        actionTask: 'Enable Bot API reply_parameters in TriageG2',
        savedToTasks: false,
      },
    ],
    selectedDigestIdx: 0,
    meeting: {
      title: 'Heads Up G2 Finalist Dry-Run',
      startsInMin: 12,
      timeRange: '14:30 – 14:55',
      telegramGroup: 'Dubai Demo Ops',
      telegramChatId: '-1002948210',
      attendees: 'Tariq, Elena, Even Hub Mentors',
      keyNote: 'Show Read -> Voice/Tap Confirm -> Live Telegram Write in <10s',
      latePingSent: false,
    },
    tasks: [
      { id: 't-1', title: 'Approve Core Eng PR #418 rollout', source: 'Telegram P0', done: false },
      { id: 't-2', title: 'Verify 576x288 zero-overflow on G2', source: 'Pretext Check', done: true },
      { id: 't-3', title: 'Export narrated walkthrough demo.mp4', source: 'Submission', done: false },
    ],
    selectedTaskIdx: 0,
    voiceListening: false,
    voiceTranscript: '',
    pendingConfirmation: null,
    lastReceiptBanner: null,
    receipts: [],
  };
}

export type TriageAction =
  | { type: 'SCROLL_DOWN' }
  | { type: 'SCROLL_UP' }
  | { type: 'TAP' }
  | { type: 'DOUBLE_TAP' }
  | { type: 'SET_VIEW'; view: G2ViewMode }
  | { type: 'OPEN_VOICE'; listening?: boolean }
  | { type: 'SET_VOICE_TRANSCRIPT'; transcript: string; listening?: boolean }
  | { type: 'EXECUTE_VOICE'; transcript: string }
  | { type: 'INJECT_MESSAGE'; message: TelegramMessage }
  | { type: 'SET_DRAFTS'; messageId: string; drafts: readonly TelegramMessage['drafts'][number][] }
  | {
      type: 'COMMIT_DISPATCH';
      receipt: ActionReceipt;
      messageId?: string;
      replyText?: string;
      markLatePing?: boolean;
    };

export function triageReducer(state: TriageState, action: TriageAction): TriageState {
  switch (action.type) {
    case 'SET_VIEW':
      return {
        ...state,
        view: action.view,
        voiceListening: false,
        pendingConfirmation: null,
      };

    case 'SCROLL_DOWN': {
      if (state.view === 'CONFIRM_RECEIPT') {
        return { ...state, view: 'DRAFT_REPLY', pendingConfirmation: null };
      }
      if (state.view === 'VOICE_CAPTURE') {
        return { ...state, view: 'VIP_TRIAGE', voiceListening: false, voiceTranscript: '' };
      }
      if (state.view === 'VIP_TRIAGE' && state.messages.length > 0) {
        return {
          ...state,
          selectedMsgIdx: (state.selectedMsgIdx + 1) % state.messages.length,
          selectedDraftIdx: 0,
        };
      }
      if (state.view === 'DRAFT_REPLY') {
        const msg = state.messages[state.selectedMsgIdx];
        const total = (msg?.drafts.length ?? 0) + 1; // +1 for voice option
        return { ...state, selectedDraftIdx: (state.selectedDraftIdx + 1) % total };
      }
      if (state.view === 'CHANNEL_DIGEST' && state.digests.length > 0) {
        return { ...state, selectedDigestIdx: (state.selectedDigestIdx + 1) % state.digests.length };
      }
      if (state.view === 'BRIEF_TASKS' && state.tasks.length > 0) {
        return { ...state, selectedTaskIdx: (state.selectedTaskIdx + 1) % state.tasks.length };
      }
      return state;
    }

    case 'SCROLL_UP': {
      if (state.view === 'CONFIRM_RECEIPT') {
        return { ...state, view: 'DRAFT_REPLY', pendingConfirmation: null };
      }
      if (state.view === 'VOICE_CAPTURE') {
        return { ...state, view: 'VIP_TRIAGE', voiceListening: false, voiceTranscript: '' };
      }
      if (state.view === 'VIP_TRIAGE' && state.messages.length > 0) {
        return {
          ...state,
          selectedMsgIdx: (state.selectedMsgIdx - 1 + state.messages.length) % state.messages.length,
          selectedDraftIdx: 0,
        };
      }
      if (state.view === 'DRAFT_REPLY') {
        const msg = state.messages[state.selectedMsgIdx];
        const total = (msg?.drafts.length ?? 0) + 1;
        return { ...state, selectedDraftIdx: (state.selectedDraftIdx - 1 + total) % total };
      }
      if (state.view === 'CHANNEL_DIGEST' && state.digests.length > 0) {
        return {
          ...state,
          selectedDigestIdx: (state.selectedDigestIdx - 1 + state.digests.length) % state.digests.length,
        };
      }
      if (state.view === 'BRIEF_TASKS' && state.tasks.length > 0) {
        return {
          ...state,
          selectedTaskIdx: (state.selectedTaskIdx - 1 + state.tasks.length) % state.tasks.length,
        };
      }
      return state;
    }

    case 'TAP': {
      if (state.view === 'VIP_TRIAGE') {
        if (!state.messages[state.selectedMsgIdx]) return state;
        return { ...state, view: 'DRAFT_REPLY', selectedDraftIdx: 0 };
      }

      if (state.view === 'DRAFT_REPLY') {
        const msg = state.messages[state.selectedMsgIdx];
        if (!msg) return state;
        if (state.selectedDraftIdx >= msg.drafts.length) {
          return { ...state, view: 'VOICE_CAPTURE', voiceListening: true, voiceTranscript: '' };
        }
        const draft = msg.drafts[state.selectedDraftIdx];
        return {
          ...state,
          view: 'CONFIRM_RECEIPT',
          pendingConfirmation: {
            title: `Send Telegram Reply (${draft.label})`,
            target: `${msg.sender} · ${msg.chatTitle}`,
            text: draft.text,
            kind: 'TELEGRAM_REPLY',
            chatId: msg.chatId,
            messageId: msg.id,
            telegramMessageId: msg.telegramMessageId,
          },
        };
      }

      if (state.view === 'CHANNEL_DIGEST') {
        const dig = state.digests[state.selectedDigestIdx];
        if (!dig || dig.savedToTasks) return state;
        const newTask = {
          id: `t-dig-${Date.now()}`,
          title: dig.actionTask,
          source: dig.channel,
          done: false,
        };
        const receipt: ActionReceipt = {
          id: `rcpt-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          kind: 'TASK_CREATED',
          target: 'G2 Task Queue',
          payload: dig.actionTask,
          delivery: 'SANDBOX_SIMULATOR',
          latencyMs: 14,
        };
        return {
          ...state,
          digests: state.digests.map((d, i) =>
            i === state.selectedDigestIdx ? { ...d, savedToTasks: true } : d
          ),
          tasks: [newTask, ...state.tasks],
          receipts: [receipt, ...state.receipts],
          lastReceiptBanner: `Saved task from ${dig.channel}: "${dig.actionTask}"`,
        };
      }

      if (state.view === 'BRIEF_TASKS') {
        const targetTask = state.tasks[state.selectedTaskIdx];
        if (!targetTask) return state;
        const nextDone = !targetTask.done;
        const receipt: ActionReceipt = {
          id: `rcpt-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          kind: 'TASK_DONE',
          target: 'G2 Task Queue',
          payload: `${nextDone ? 'Completed' : 'Reopened'}: ${targetTask.title}`,
          delivery: 'SANDBOX_SIMULATOR',
          latencyMs: 9,
        };
        return {
          ...state,
          tasks: state.tasks.map((t, i) => (i === state.selectedTaskIdx ? { ...t, done: nextDone } : t)),
          receipts: [receipt, ...state.receipts],
          lastReceiptBanner: `${nextDone ? 'Completed' : 'Reopened'} task: "${targetTask.title}"`,
        };
      }

      return state;
    }

    case 'DOUBLE_TAP': {
      // Double-tap moves cleanly through primary views (or returns from sub-views)
      if (state.view === 'DRAFT_REPLY') {
        return { ...state, view: 'VIP_TRIAGE' };
      }
      if (state.view === 'VIP_TRIAGE') {
        return { ...state, view: 'CHANNEL_DIGEST' };
      }
      if (state.view === 'CHANNEL_DIGEST') {
        return { ...state, view: 'BRIEF_TASKS' };
      }
      if (state.view === 'BRIEF_TASKS') {
        return { ...state, view: 'VIP_TRIAGE' };
      }
      return state;
    }

    case 'OPEN_VOICE':
      return {
        ...state,
        view: 'VOICE_CAPTURE',
        voiceListening: action.listening ?? true,
        voiceTranscript: '',
        pendingConfirmation: null,
      };

    case 'SET_VOICE_TRANSCRIPT':
      return {
        ...state,
        voiceTranscript: action.transcript,
        voiceListening: action.listening ?? state.voiceListening,
      };

    case 'EXECUTE_VOICE': {
      const intent = parseVoiceCommand(action.transcript);
      if (intent.type === 'NAVIGATE') {
        return { ...state, view: intent.view, voiceListening: false, voiceTranscript: '' };
      }
      if (intent.type === 'ADD_TASK') {
        const newTask = {
          id: `t-voice-${Date.now()}`,
          title: intent.title,
          source: 'G2 Voice',
          done: false,
        };
        const receipt: ActionReceipt = {
          id: `rcpt-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          kind: 'TASK_CREATED',
          target: 'G2 Voice -> Tasks',
          payload: intent.title,
          delivery: 'SANDBOX_SIMULATOR',
          latencyMs: 18,
        };
        return {
          ...state,
          view: 'BRIEF_TASKS',
          voiceListening: false,
          voiceTranscript: '',
          tasks: [newTask, ...state.tasks],
          selectedTaskIdx: 0,
          receipts: [receipt, ...state.receipts],
          lastReceiptBanner: `Voice task created: "${intent.title}"`,
        };
      }
      if (intent.type === 'PING_LATE') {
        return {
          ...state,
          view: 'CONFIRM_RECEIPT',
          voiceListening: false,
          voiceTranscript: '',
          pendingConfirmation: {
            title: `Voice Meeting Ping (${intent.minutes}m Late)`,
            target: state.meeting.telegramGroup,
            text: `Running ${intent.minutes}m late for ${state.meeting.title} — joining shortly.`,
            kind: 'MEETING_PING',
            chatId: state.meeting.telegramChatId,
          },
        };
      }
      // REPLY_ACTIVE
      const msg = state.messages[state.selectedMsgIdx] ?? state.messages[0];
      if (!msg) return { ...state, view: 'VIP_TRIAGE', voiceListening: false };
      return {
        ...state,
        view: 'CONFIRM_RECEIPT',
        voiceListening: false,
        voiceTranscript: '',
        pendingConfirmation: {
          title: 'Send Voice Telegram Reply',
          target: `${msg.sender} · ${msg.chatTitle}`,
          text: intent.text,
          kind: 'VOICE_DISPATCH',
          chatId: msg.chatId,
          messageId: msg.id,
          telegramMessageId: msg.telegramMessageId,
        },
      };
    }

    case 'INJECT_MESSAGE': {
      const exists = state.messages.some((m) => m.id === action.message.id);
      if (exists) return state;
      return {
        ...state,
        messages: [action.message, ...state.messages],
        selectedMsgIdx: 0,
        selectedDraftIdx: 0,
        view: 'VIP_TRIAGE',
        lastReceiptBanner: `Incoming ${action.message.priority} Telegram message from ${action.message.sender} pushed to G2 lens`,
      };
    }

    case 'SET_DRAFTS':
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.id === action.messageId ? { ...m, drafts: action.drafts } : m
        ),
      };

    case 'COMMIT_DISPATCH': {
      const nextMessages = action.messageId
        ? state.messages.map((m) =>
            m.id === action.messageId ? { ...m, replied: true, replyText: action.replyText } : m
          )
        : state.messages;
      return {
        ...state,
        view: action.markLatePing ? 'BRIEF_TASKS' : 'VIP_TRIAGE',
        messages: nextMessages,
        meeting: action.markLatePing ? { ...state.meeting, latePingSent: true } : state.meeting,
        pendingConfirmation: null,
        receipts: [action.receipt, ...state.receipts],
        lastReceiptBanner: `Dispatched (${action.receipt.delivery === 'TELEGRAM_BOT_API' ? 'LIVE TG' : 'SIM'}): "${action.receipt.payload}"`,
      };
    }

    default:
      return state;
  }
}
