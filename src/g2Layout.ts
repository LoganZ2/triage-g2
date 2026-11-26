// SPDX-License-Identifier: Apache-2.0
// Pixel-accurate Even Realities G2 (576x288 micro-LED) layout engine backed by @evenrealities/pretext.

import { getTextWidth, measureTextWrap, pxTruncate } from '@evenrealities/pretext';
import type { G2RenderedFrame, TriageState } from './types.js';

export const G2_CANVAS = {
  width: 576,
  height: 288,
  header: { x: 0, y: 0, w: 576, h: 38, pad: 4, border: 1 },
  body: { x: 0, y: 42, w: 576, h: 204, pad: 6, border: 1 },
  footer: { x: 0, y: 250, w: 576, h: 38, pad: 4, border: 0 },
} as const;

export const HEADER_INNER_W = G2_CANVAS.header.w - 2 * (G2_CANVAS.header.pad + G2_CANVAS.header.border); // 566px
export const BODY_INNER_W = G2_CANVAS.body.w - 2 * (G2_CANVAS.body.pad + G2_CANVAS.body.border); // 562px
export const BODY_INNER_H = G2_CANVAS.body.h - 2 * (G2_CANVAS.body.pad + G2_CANVAS.body.border); // 190px
export const FOOTER_INNER_W = G2_CANVAS.footer.w - 2 * (G2_CANVAS.footer.pad + G2_CANVAS.footer.border); // 568px

export function fitSingleLine(text: string, maxPx: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return pxTruncate(clean, maxPx);
}

/**
 * Word-wraps and trims a paragraph so it never exceeds `maxLines` or `maxPx`
 * on the Even Realities G2 LVGL text renderer.
 */
export function fitMultiLine(text: string, maxPx: number, maxLines: number): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (getTextWidth(candidate) <= maxPx) {
      current = candidate;
    } else {
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i)].filter(Boolean).join(' ');
        lines.push(pxTruncate(rest, maxPx));
        return lines.join('\n');
      }
      if (current) lines.push(current);
      current = getTextWidth(word) <= maxPx ? word : pxTruncate(word, maxPx);
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines).join('\n');
}

function buildFrame(headerRaw: string, bodyRaw: string, footerRaw: string): G2RenderedFrame {
  const header = fitSingleLine(headerRaw, HEADER_INNER_W);
  const footer = fitSingleLine(footerRaw, FOOTER_INNER_W);
  const bodyMeasurement = measureTextWrap(bodyRaw, BODY_INNER_W);
  const headerWidthPx = getTextWidth(header);
  const footerWidthPx = getTextWidth(footer);

  return {
    header,
    body: bodyRaw,
    footer,
    metrics: {
      headerWidthPx,
      bodyLines: bodyMeasurement.lineCount,
      bodyHeightPx: bodyMeasurement.height,
      footerWidthPx,
      fitsHardware:
        headerWidthPx <= HEADER_INNER_W &&
        footerWidthPx <= FOOTER_INNER_W &&
        bodyMeasurement.height <= BODY_INNER_H + 14,
    },
  };
}

export function renderG2Frame(state: TriageState): G2RenderedFrame {
  const unreadCount = state.messages.filter((m) => !m.replied).length;

  if (state.view === 'CONFIRM_RECEIPT' && state.pendingConfirmation) {
    const p = state.pendingConfirmation;
    const header = `CONFIRM WRITE  ·  ${p.target}`;
    const body = [
      fitSingleLine(`[ACTION] ${p.title}`, BODY_INNER_W),
      '',
      fitMultiLine(`"${p.text}"`, BODY_INNER_W, 3),
      '',
      fitSingleLine('>> DOUBLE-TAP TO SEND NOW  ·  SCROLL TO CANCEL', BODY_INNER_W),
    ].join('\n');
    const footer = '2x TAP: DISPATCH  ·  SCROLL: BACK TO DRAFTS';
    return buildFrame(header, body, footer);
  }

  if (state.view === 'VOICE_CAPTURE') {
    const header = state.voiceListening
      ? 'G2 MIC LIVE  ·  SPEAK COMMAND OR REPLY'
      : 'VOICE READY  ·  TAP MIC TO SPEAK';
    const transcriptLine = state.voiceTranscript
      ? fitMultiLine(`"${state.voiceTranscript}"`, BODY_INNER_W, 3)
      : 'Say: "Reply yes confirmed", "Add task review PR",\nor "Running 5 min late"';
    const body = [
      state.voiceListening ? '[● LISTENING · 16kHz PCM STREAM]' : '[○ MIC STANDBY]',
      '',
      transcriptLine,
    ].join('\n');
    const footer = 'TAP: CONFIRM VOICE ACTION  ·  SCROLL: CANCEL';
    return buildFrame(header, body, footer);
  }

  if (state.view === 'VIP_TRIAGE') {
    const msg = state.messages[state.selectedMsgIdx];
    if (!msg) {
      return buildFrame(
        '01 VIP TRIAGE  ·  INBOX CLEAR',
        'All priority Telegram threads triaged.\nNo pending messages require action.',
        'SCROLL: SWITCH VIEW  ·  2x TAP: EXIT'
      );
    }
    const statusTag = msg.replied ? 'REPLIED' : msg.priority;
    const header = `01 VIP [${state.selectedMsgIdx + 1}/${state.messages.length}] · ${statusTag} · ${unreadCount} OPEN`;
    const senderLine = fitSingleLine(`${msg.sender} (${msg.chatTitle}) · ${msg.timestamp}`, BODY_INNER_W);
    const bodyText = fitMultiLine(msg.text, BODY_INNER_W, 3);
    const replyNote = msg.replied && msg.replyText
      ? fitSingleLine(`✓ SENT: "${msg.replyText}"`, BODY_INNER_W)
      : fitSingleLine(`AI DRAFTS READY (${msg.drafts.length}) · TAP TO REPLY`, BODY_INNER_W);
    const body = [senderLine, '', bodyText, '', replyNote].join('\n');
    const footer = 'SCROLL: NEXT MSG  ·  TAP: AI DRAFTS  ·  2x TAP: DIGEST';
    return buildFrame(header, body, footer);
  }

  if (state.view === 'DRAFT_REPLY') {
    const msg = state.messages[state.selectedMsgIdx];
    const header = `02 AI REPLY  ·  TO ${msg?.sender ?? 'VIP'} (${msg?.chatTitle ?? 'TG'})`;
    const drafts = msg?.drafts ?? [];
    const rows = drafts.map((d, idx) => {
      const marker = idx === state.selectedDraftIdx ? '>' : ' ';
      return fitSingleLine(`${marker} [${idx + 1}] ${d.label}: ${d.text}`, BODY_INNER_W);
    });
    const voiceRow = fitSingleLine(
      `${state.selectedDraftIdx === drafts.length ? '>' : ' '} [V] Speak custom voice reply via G2 mic`,
      BODY_INNER_W
    );
    const body = [
      fitSingleLine(`RE: ${msg?.text ?? ''}`, BODY_INNER_W),
      '',
      ...rows,
      voiceRow,
    ].join('\n');
    const footer = 'SCROLL: PICK DRAFT  ·  TAP: REVIEW & SEND  ·  2x TAP: BACK';
    return buildFrame(header, body, footer);
  }

  if (state.view === 'CHANNEL_DIGEST') {
    const dig = state.digests[state.selectedDigestIdx];
    const header = `03 TG DIGEST [${state.selectedDigestIdx + 1}/${state.digests.length}] · ${dig?.channel ?? ''}`;
    const body = dig
      ? [
          fitSingleLine(dig.headline, BODY_INNER_W),
          fitSingleLine(`• ${dig.bullets[0]}`, BODY_INNER_W),
          fitSingleLine(`• ${dig.bullets[1]}`, BODY_INNER_W),
          fitSingleLine(`• ${dig.bullets[2]}`, BODY_INNER_W),
          fitSingleLine(
            dig.savedToTasks ? '✓ ACTION SAVED TO TASK QUEUE' : `+ TAP TO SAVE TASK: ${dig.actionTask}`,
            BODY_INNER_W
          ),
        ].join('\n')
      : 'No channel digests synced.';
    const footer = 'SCROLL: NEXT CH  ·  TAP: SAVE TASK  ·  2x TAP: BRIEF';
    return buildFrame(header, body, footer);
  }

  // BRIEF_TASKS
  const m = state.meeting;
  const openTasks = state.tasks.filter((t) => !t.done).length;
  const header = `04 BRIEF & TASKS  ·  NEXT IN ${m.startsInMin}m  ·  ${openTasks} OPEN`;
  const meetingLine = fitSingleLine(`MEET: ${m.title} (${m.timeRange})`, BODY_INNER_W);
  const noteLine = fitSingleLine(
    m.latePingSent ? `✓ PINGED ${m.telegramGroup}: "Running 5m late"` : `NOTE: ${m.keyNote}`,
    BODY_INNER_W
  );
  const taskRows = state.tasks.slice(0, 3).map((t, idx) => {
    const sel = idx === state.selectedTaskIdx ? '>' : ' ';
    const box = t.done ? '[x]' : '[ ]';
    return fitSingleLine(`${sel} ${box} ${t.title}`, BODY_INNER_W);
  });
  const body = [meetingLine, noteLine, '', ...taskRows].join('\n');
  const footer = 'SCROLL: TASK  ·  TAP: TOGGLE/PING 5m LATE  ·  2x TAP: VIP';
  return buildFrame(header, body, footer);
}
