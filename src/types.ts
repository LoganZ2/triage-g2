// SPDX-License-Identifier: Apache-2.0

export type PriorityLevel = 'P0' | 'P1' | 'P2';

export type G2ViewMode =
  | 'VIP_TRIAGE'
  | 'DRAFT_REPLY'
  | 'CHANNEL_DIGEST'
  | 'BRIEF_TASKS'
  | 'VOICE_CAPTURE'
  | 'CONFIRM_RECEIPT';

export interface ReplyDraft {
  readonly id: string;
  readonly label: string;
  readonly text: string;
  readonly source: 'AI_LOCAL' | 'OPENROUTER' | 'VOICE';
}

export interface TelegramMessage {
  readonly id: string;
  readonly chatId: string;
  readonly telegramMessageId?: number;
  readonly chatTitle: string;
  readonly sender: string;
  readonly handle: string;
  readonly priority: PriorityLevel;
  readonly timestamp: string;
  readonly text: string;
  readonly replied: boolean;
  readonly replyText?: string;
  readonly drafts: readonly ReplyDraft[];
}

export interface ChannelDigestItem {
  readonly id: string;
  readonly channel: string;
  readonly category: string;
  readonly timestamp: string;
  readonly headline: string;
  readonly bullets: readonly [string, string, string];
  readonly actionTask: string;
  readonly savedToTasks: boolean;
}

export interface MeetingBrief {
  readonly title: string;
  readonly startsInMin: number;
  readonly timeRange: string;
  readonly telegramGroup: string;
  readonly telegramChatId: string;
  readonly attendees: string;
  readonly keyNote: string;
  readonly latePingSent: boolean;
}

export interface TaskItem {
  readonly id: string;
  readonly title: string;
  readonly source: string;
  readonly done: boolean;
}

export interface ActionReceipt {
  readonly id: string;
  readonly timestamp: string;
  readonly kind: 'TELEGRAM_REPLY' | 'MEETING_PING' | 'TASK_CREATED' | 'TASK_DONE' | 'VOICE_DISPATCH';
  readonly target: string;
  readonly payload: string;
  readonly delivery: 'TELEGRAM_BOT_API' | 'SANDBOX_SIMULATOR';
  readonly latencyMs: number;
}

export interface BridgeTelemetryEvent {
  readonly id: number;
  readonly timestamp: string;
  readonly direction: 'HOST->G2' | 'G2->HOST' | 'TG_API' | 'AI_API';
  readonly method: string;
  readonly detail: string;
}

export interface LiveConnectorConfig {
  readonly telegramBotToken: string;
  readonly telegramDefaultChatId: string;
  readonly telegramBotUsername: string | null;
  readonly openRouterApiKey: string;
  readonly openRouterModel: string;
  readonly miniAppUser: string | null;
}

export interface G2RenderedFrame {
  readonly header: string;
  readonly body: string;
  readonly footer: string;
  readonly metrics: {
    readonly headerWidthPx: number;
    readonly bodyLines: number;
    readonly bodyHeightPx: number;
    readonly footerWidthPx: number;
    readonly fitsHardware: boolean;
  };
}

export interface TriageState {
  readonly view: G2ViewMode;
  readonly messages: readonly TelegramMessage[];
  readonly selectedMsgIdx: number;
  readonly selectedDraftIdx: number;
  readonly digests: readonly ChannelDigestItem[];
  readonly selectedDigestIdx: number;
  readonly meeting: MeetingBrief;
  readonly tasks: readonly TaskItem[];
  readonly selectedTaskIdx: number;
  readonly voiceListening: boolean;
  readonly voiceTranscript: string;
  readonly pendingConfirmation: {
    readonly title: string;
    readonly target: string;
    readonly text: string;
    readonly kind: ActionReceipt['kind'];
    readonly chatId: string;
    readonly messageId?: string;
    readonly telegramMessageId?: number;
  } | null;
  readonly lastReceiptBanner: string | null;
  readonly receipts: readonly ActionReceipt[];
}
