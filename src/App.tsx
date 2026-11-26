// SPDX-License-Identifier: Apache-2.0
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCheck,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import { renderG2Frame } from './g2Layout.js';
import { TriageG2Bridge, type EvenBridgeStatus } from './evenBridge.js';
import {
  buildDeterministicDrafts,
  detectTelegramMiniApp,
  generateAiDrafts,
  pollTelegramUpdates,
  scorePriority,
  sendTelegramReply,
  verifyTelegramBot,
} from './connectors.js';
import { createInitialTriageState, triageReducer } from './stateMachine.js';
import type { ActionReceipt, BridgeTelemetryEvent, LiveConnectorConfig } from './types.js';

type DockTab = 'feed' | 'connectors' | 'receipts' | 'sdk';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const App: React.FC = () => {
  const [state, dispatch] = useReducer(triageReducer, undefined, createInitialTriageState);
  const [dockTab, setDockTab] = useState<DockTab>('feed');
  const [bridgeStatus, setBridgeStatus] = useState<EvenBridgeStatus | null>(null);
  const [telemetry, setTelemetry] = useState<BridgeTelemetryEvent[]>([]);
  const [connector, setConnector] = useState<LiveConnectorConfig>(() => ({
    telegramBotToken: '',
    telegramDefaultChatId: '',
    telegramBotUsername: null,
    openRouterApiKey: '',
    openRouterModel: 'openai/gpt-4o-mini',
    miniAppUser: detectTelegramMiniApp(),
  }));
  const [connectorNotice, setConnectorNotice] = useState<string | null>(null);
  const [tgOffset, setTgOffset] = useState<number | undefined>(undefined);
  const [walkingDemo, setWalkingDemo] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const connectorRef = useRef(connector);
  connectorRef.current = connector;
  const bridgeRef = useRef<TriageG2Bridge | null>(null);

  const frame = useMemo(() => renderG2Frame(state), [state]);

  const pushTelemetry = useCallback((ev: BridgeTelemetryEvent) => {
    setTelemetry((prev) => [ev, ...prev].slice(0, 60));
  }, []);

  const executeConfirmedWrite = useCallback(async () => {
    const pending = stateRef.current.pendingConfirmation;
    if (!pending) return;

    const start = performance.now();
    const token = connectorRef.current.telegramBotToken.trim();
    const targetChat = connectorRef.current.telegramDefaultChatId.trim() || pending.chatId;
    let delivery: ActionReceipt['delivery'] = 'SANDBOX_SIMULATOR';

    if (token && targetChat) {
      try {
        await sendTelegramReply(token, targetChat, pending.text, pending.telegramMessageId);
        delivery = 'TELEGRAM_BOT_API';
        pushTelemetry({
          id: Date.now(),
          timestamp: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          direction: 'TG_API',
          method: 'POST /sendMessage',
          detail: `LIVE Telegram reply sent to chat ${targetChat}`,
        });
      } catch (err) {
        setConnectorNotice(
          `Telegram Bot API fallback to Simulator: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    const receipt: ActionReceipt = {
      id: `rcpt-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      kind: pending.kind,
      target: pending.target,
      payload: pending.text,
      delivery,
      latencyMs: Math.max(12, Math.round(performance.now() - start)),
    };

    dispatch({
      type: 'COMMIT_DISPATCH',
      receipt,
      messageId: pending.messageId,
      replyText: pending.text,
      markLatePing: pending.kind === 'MEETING_PING',
    });
  }, [pushTelemetry]);

  const handleGesture = useCallback(
    (gesture: 'CLICK' | 'DOUBLE_CLICK' | 'SCROLL_UP' | 'SCROLL_DOWN' | 'SYSTEM_EXIT') => {
      const cur = stateRef.current;
      if (gesture === 'DOUBLE_CLICK' && cur.view === 'CONFIRM_RECEIPT' && cur.pendingConfirmation) {
        void executeConfirmedWrite();
        return;
      }
      if (gesture === 'CLICK' && cur.view === 'VOICE_CAPTURE' && cur.voiceTranscript.trim()) {
        dispatch({ type: 'EXECUTE_VOICE', transcript: cur.voiceTranscript });
        return;
      }
      if (gesture === 'SCROLL_UP') dispatch({ type: 'SCROLL_UP' });
      else if (gesture === 'SCROLL_DOWN') dispatch({ type: 'SCROLL_DOWN' });
      else if (gesture === 'CLICK') dispatch({ type: 'TAP' });
      else if (gesture === 'DOUBLE_CLICK') dispatch({ type: 'DOUBLE_TAP' });
    },
    [executeConfirmedWrite]
  );

  // Mount real @evenrealities/even_hub_sdk hardware bridge
  useEffect(() => {
    const bridge = new TriageG2Bridge(handleGesture, pushTelemetry);
    bridgeRef.current = bridge;
    void bridge.connect(renderG2Frame(stateRef.current)).then(setBridgeStatus);
    return () => bridge.dispose();
  }, [handleGesture, pushTelemetry]);

  // Push every rendered 576x288 G2 frame to the BLE bridge (120ms debounced & serialized)
  useEffect(() => {
    bridgeRef.current?.pushFrame(frame);
  }, [frame]);

  // Keyboard hardware shortcuts (simulating Even R1 Ring + G2 temple tap)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleGesture('SCROLL_DOWN');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleGesture('SCROLL_UP');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleGesture('CLICK');
      } else if (e.key === ' ') {
        e.preventDefault();
        handleGesture('DOUBLE_CLICK');
      } else if (e.key.toLowerCase() === 'v') {
        e.preventDefault();
        dispatch({ type: 'OPEN_VOICE', listening: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleGesture]);

  const startLiveVoice = async () => {
    dispatch({ type: 'OPEN_VOICE', listening: true });
    await bridgeRef.current?.setAudioCapture(true);

    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const Rec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Rec) {
      setConnectorNotice(
        'Browser Web Speech API unavailable — click any voice preset chip below to simulate G2 microphone capture.'
      );
      return;
    }

    const rec = new Rec();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) {
        text += ev.results[i][0].transcript;
      }
      dispatch({ type: 'SET_VOICE_TRANSCRIPT', transcript: text.trim(), listening: true });
    };
    rec.onend = () => {
      void bridgeRef.current?.setAudioCapture(false);
      dispatch({
        type: 'SET_VOICE_TRANSCRIPT',
        transcript: stateRef.current.voiceTranscript,
        listening: false,
      });
    };
    rec.onerror = () => {
      void bridgeRef.current?.setAudioCapture(false);
    };
    try {
      rec.start();
    } catch {
      void bridgeRef.current?.setAudioCapture(false);
    }
  };

  const triggerVoicePreset = async (phrase: string) => {
    await bridgeRef.current?.setAudioCapture(true);
    dispatch({ type: 'OPEN_VOICE', listening: true });
    dispatch({ type: 'SET_VOICE_TRANSCRIPT', transcript: phrase, listening: false });
    await bridgeRef.current?.setAudioCapture(false);
    dispatch({ type: 'EXECUTE_VOICE', transcript: phrase });
  };

  const injectUrgentTelegram = () => {
    const id = `vip-${Date.now()}`;
    const text =
      'URGENT: Hyperliquid testnet hedge script passed review — approve deploy before 15:00?';
    dispatch({
      type: 'INJECT_MESSAGE',
      message: {
        id,
        chatId: connector.telegramDefaultChatId || '-1009912044',
        chatTitle: 'Quant Ops · VIP',
        sender: 'Maya Lin',
        handle: '@mayalin_ops',
        priority: scorePriority(text),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        text,
        replied: false,
        drafts: buildDeterministicDrafts(text, 'Maya Lin'),
      },
    });
  };

  const runGuidedWalkthrough = async () => {
    if (walkingDemo) return;
    setWalkingDemo(true);
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      injectUrgentTelegram();
      await wait(900);
      dispatch({ type: 'TAP' }); // Open AI drafts for injected P0 VIP message
      await wait(950);
      dispatch({ type: 'TAP' }); // Pick #1 "Approve" -> Confirm Write screen
      await wait(950);
      await executeConfirmedWrite(); // Double-tap confirm & dispatch!
      await wait(850);
      dispatch({ type: 'SET_VIEW', view: 'CHANNEL_DIGEST' });
      await wait(850);
      dispatch({ type: 'TAP' }); // Save digest action item to Tasks
      await wait(700);
      dispatch({ type: 'SET_VIEW', view: 'BRIEF_TASKS' });
      setDockTab('receipts');
    } finally {
      setWalkingDemo(false);
    }
  };

  const handleConnectTelegramBot = async () => {
    try {
      const info = await verifyTelegramBot(connector.telegramBotToken);
      setConnector((c) => ({ ...c, telegramBotUsername: `@${info.username}` }));
      setConnectorNotice(`Connected live Telegram Bot @${info.username} (id=${info.id}). Click Poll Inbox to pull real messages.`);
      pushTelemetry({
        id: Date.now(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        direction: 'TG_API',
        method: 'GET /getMe',
        detail: `Verified @${info.username}`,
      });
    } catch (err) {
      setConnectorNotice(`Bot error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handlePollTelegram = async () => {
    try {
      const { messages, nextOffset } = await pollTelegramUpdates(connector.telegramBotToken, tgOffset);
      setTgOffset(nextOffset);
      for (const m of messages) {
        dispatch({ type: 'INJECT_MESSAGE', message: m });
      }
      setConnectorNotice(
        messages.length > 0
          ? `Pulled ${messages.length} live Telegram message(s) onto the G2 lens!`
          : 'No new Telegram updates right now — send a message to your bot and click Poll again.'
      );
      pushTelemetry({
        id: Date.now(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        direction: 'TG_API',
        method: 'GET /getUpdates',
        detail: `Fetched ${messages.length} live messages`,
      });
    } catch (err) {
      setConnectorNotice(`Poll error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRefreshAiDrafts = async () => {
    const active = state.messages[state.selectedMsgIdx];
    if (!active) return;
    try {
      const drafts = await generateAiDrafts(active, connector);
      dispatch({ type: 'SET_DRAFTS', messageId: active.id, drafts });
      setConnectorNotice(
        connector.openRouterApiKey
          ? `Generated 3 live OpenRouter drafts (${connector.openRouterModel}) for ${active.sender}.`
          : 'Refreshed offline context-aware AI drafts (add an OpenRouter key for live LLM drafting).'
      );
      pushTelemetry({
        id: Date.now(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        direction: 'AI_API',
        method: connector.openRouterApiKey ? 'POST openrouter/chat' : 'local-drafter',
        detail: `3 G2-fitted reply drafts ready for ${active.sender}`,
      });
    } catch (err) {
      setConnectorNotice(`AI Drafter error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="bench-shell">
      {/* LEFT STAGE: Physical Even Realities G2 Optical Bench (ZERO generic top headerbar!) */}
      <main className="optical-stage">
        <div className="stage-top-strip">
          <span>TRIAGE / G2 · EVEN REALITIES HEADS UP HACKATHON</span>
          <span>
            {bridgeStatus?.mode === 'EVEN_G2_HARDWARE' ? '● LIVE G2 BLE BRIDGE' : '● 576×288 OPTICAL BENCH'}
          </span>
        </div>

        <div className="stage-headline-block">
          <div>
            <h1 className="stage-title">Read &amp; Write Telegram on Even G2.</h1>
            <p className="stage-sub">
              One urgent message, one R1 ring scroll, one tap to send an AI or voice reply — built on{' '}
              <span className="mono">@evenrealities/even_hub_sdk</span> &amp;{' '}
              <span className="mono">pretext</span>.
            </p>
          </div>
          <button
            className="hw-btn hw-btn-green"
            disabled={walkingDemo}
            onClick={() => void runGuidedWalkthrough()}
          >
            <Play size={13} /> {walkingDemo ? 'RUNNING DEMO...' : 'RUN 6S READ & WRITE DEMO'}
          </button>
        </div>

        {/* Sculpted Even G2 Waveguide 576x288 Micro-LED Viewport */}
        <section className="lens-mount" aria-label="Even Realities G2 576x288 Micro-LED Display">
          <div className="lens-frame">
            <div className="lens-frame-meta">
              <span>EVEN G2 · LEFT WAVEGUIDE · 576×288 4-BIT PHOSPHOR</span>
              <span>
                {frame.metrics.fitsHardware ? 'PRETEXT FIT: 0 OVERFLOW ✓' : 'CLIPPING WARNING'}
              </span>
            </div>

            <div className="lens-glass">
              <div className="g2-box g2-header">
                <span>{frame.header}</span>
              </div>
              <div className="g2-box g2-body">{frame.body}</div>
              <div className="g2-box g2-footer">
                <span>{frame.footer}</span>
              </div>
            </div>

            <div className="lens-metrics-bar">
              <span>HDR {frame.metrics.headerWidthPx}/566px</span>
              <span>
                BODY {frame.metrics.bodyLines}L · {frame.metrics.bodyHeightPx}/190px
              </span>
              <span>FTR {frame.metrics.footerWidthPx}/568px</span>
              <span>BLE DEBOUNCE 120ms</span>
            </div>
          </div>
        </section>

        {/* Even R1 Smart Ring & Temple-Tap Hardware Control Deck */}
        <section className="hardware-deck" aria-label="Even R1 Ring and G2 Temple Controls">
          <div className="r1-ring-pad">
            <div className="r1-wheel">EVEN R1</div>
            <div className="hw-btn-grid">
              <button className="hw-btn" onClick={() => handleGesture('SCROLL_UP')} title="Arrow Up">
                <ArrowUp size={13} /> SCROLL ↑
              </button>
              <button className="hw-btn" onClick={() => handleGesture('SCROLL_DOWN')} title="Arrow Down">
                <ArrowDown size={13} /> SCROLL ↓
              </button>
              <button className="hw-btn hw-btn-primary" onClick={() => handleGesture('CLICK')} title="Enter">
                <Send size={13} /> TAP · ACT
              </button>
              <button
                className={`hw-btn ${state.view === 'CONFIRM_RECEIPT' ? 'hw-btn-signal' : 'hw-btn-green'}`}
                onClick={() => handleGesture('DOUBLE_CLICK')}
                title="Space"
              >
                <CheckCheck size={13} />
                {state.view === 'CONFIRM_RECEIPT' ? '2× SEND!' : '2× VIEW'}
              </button>
            </div>
          </div>

          <div className="mode-switch-card">
            <div className="mode-pills">
              {(
                [
                  ['VIP_TRIAGE', '01 VIP'],
                  ['DRAFT_REPLY', '02 DRAFT'],
                  ['CHANNEL_DIGEST', '03 DIGEST'],
                  ['BRIEF_TASKS', '04 BRIEF'],
                ] as const
              ).map(([viewKey, label]) => (
                <button
                  key={viewKey}
                  className={`mode-pill ${state.view === viewKey ? 'active' : ''}`}
                  onClick={() => dispatch({ type: 'SET_VIEW', view: viewKey })}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="voice-preset-row">
              <button className="hw-btn hw-btn-primary" style={{ padding: '5px 10px' }} onClick={() => void startLiveVoice()}>
                <Mic size={13} /> G2 MIC
              </button>
              <button className="chip-btn" onClick={() => void triggerVoicePreset('Reply approved, ship canary now')}>
                &ldquo;Reply approved&rdquo;
              </button>
              <button className="chip-btn" onClick={() => void triggerVoicePreset('Running 5 min late')}>
                &ldquo;Running 5m late&rdquo;
              </button>
              <button className="chip-btn" onClick={() => void triggerVoicePreset('Add task review Ton wallet PR')}>
                &ldquo;Add task…&rdquo;
              </button>
            </div>
          </div>
        </section>

        <footer className="nameplate">
          <span>
            KEYS: ↑/↓ SCROLL · ENTER TAP · SPACE 2× TAP · V MIC &nbsp;|&nbsp; TRACKS: MESSAGING &amp; AI WORK + BEST TELEGRAM
          </span>
          <span>
            <a href="https://github.com/LoganZ2/triage-g2" target="_blank" rel="noreferrer">
              GITHUB ↗
            </a>{' '}
            ·{' '}
            <a href="./demo.mp4" target="_blank" rel="noreferrer">
              DEMO MP4 ↗
            </a>{' '}
            · APACHE-2.0
          </span>
        </footer>
      </main>

      {/* RIGHT CONSOLE: Matte Anodized Companion Telemetry & Live Connectors */}
      <aside className="companion-dock">
        <div className="dock-tabs">
          {(
            [
              ['feed', `FEED (${state.messages.filter((m) => !m.replied).length})`],
              ['connectors', 'LIVE API'],
              ['receipts', `WRITES (${state.receipts.length})`],
              ['sdk', `SDK (${telemetry.length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              className={`dock-tab ${dockTab === k ? 'active' : ''}`}
              onClick={() => setDockTab(k)}
            >
              {label}
            </button>
          ))}
        </div>

        {(state.lastReceiptBanner || connectorNotice) && (
          <div className="status-toast">{connectorNotice ?? state.lastReceiptBanner}</div>
        )}

        {dockTab === 'feed' && (
          <>
            <div className="dock-card">
              <div className="dock-kicker">
                <span>TELEGRAM VIP THREADS</span>
                <button className="dock-btn dock-btn-green" style={{ padding: '4px 8px' }} onClick={injectUrgentTelegram}>
                  <Plus size={12} /> INJECT P0 MSG
                </button>
              </div>
              {state.messages.map((m, idx) => (
                <button
                  key={m.id}
                  className={`msg-item ${idx === state.selectedMsgIdx && (state.view === 'VIP_TRIAGE' || state.view === 'DRAFT_REPLY') ? 'active' : ''}`}
                  onClick={() => {
                    dispatch({ type: 'SET_VIEW', view: 'VIP_TRIAGE' });
                    // Advance selection cleanly via direct view
                    const diff = (idx - state.selectedMsgIdx + state.messages.length) % state.messages.length;
                    for (let i = 0; i < diff; i++) dispatch({ type: 'SCROLL_DOWN' });
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: '0.84rem' }}>
                      {m.sender}{' '}
                      <span className="mono" style={{ fontSize: '0.72rem', color: '#989b93', fontWeight: 400 }}>
                        · {m.chatTitle}
                      </span>
                    </strong>
                    {m.replied ? (
                      <span className="badge badge-ok">SENT</span>
                    ) : (
                      <span className={`badge ${m.priority === 'P0' ? 'badge-p0' : 'badge-p1'}`}>{m.priority}</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.79rem', color: '#c8cac2' }}>{m.text}</div>
                  {m.replied && m.replyText && (
                    <div className="mono" style={{ fontSize: '0.71rem', color: '#42f57b' }}>
                      ✓ Replied: &ldquo;{m.replyText}&rdquo;
                    </div>
                  )}
                </button>
              ))}
            </div>

            <div className="dock-card">
              <div className="dock-kicker">
                <span>NEXT MEETING BRIEF &amp; TASKS</span>
                <button
                  className="dock-btn"
                  style={{ padding: '4px 8px' }}
                  onClick={() => void triggerVoicePreset('Running 5 min late')}
                >
                  PING 5M LATE
                </button>
              </div>
              <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                {state.meeting.title}{' '}
                <span className="mono" style={{ color: '#42f57b', fontSize: '0.75rem' }}>
                  (in {state.meeting.startsInMin}m)
                </span>
              </div>
              <div style={{ fontSize: '0.76rem', color: '#989b93' }}>
                {state.meeting.telegramGroup} · {state.meeting.keyNote}
              </div>
              <div style={{ borderTop: '1px solid #2b2e29', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
                {state.tasks.map((t) => (
                  <div key={t.id} className="mono" style={{ fontSize: '0.73rem', color: t.done ? '#73776e' : '#e6e8e0' }}>
                    {t.done ? '[x]' : '[ ]'} {t.title}{' '}
                    <span style={{ color: '#73776e' }}>({t.source})</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {dockTab === 'connectors' && (
          <>
            <div className="dock-card">
              <div className="dock-kicker">
                <span>TELEGRAM BOT API (LIVE READ &amp; WRITE)</span>
                <span className="badge badge-ok">
                  {connector.telegramBotUsername ?? 'SANDBOX READY'}
                </span>
              </div>
              <div style={{ fontSize: '0.77rem', color: '#989b93' }}>
                Paste any Telegram Bot Token to pull real messages (<span className="mono">/getUpdates</span>) onto the
                G2 display and send real replies (<span className="mono">/sendMessage</span>) on double-tap. Kept in
                browser memory only — never stored or committed.
              </div>
              <input
                type="password"
                className="dock-input"
                placeholder="123456:ABC-DEF... (Telegram Bot Token)"
                value={connector.telegramBotToken}
                onChange={(e) => setConnector((c) => ({ ...c, telegramBotToken: e.target.value }))}
              />
              <input
                type="text"
                className="dock-input"
                placeholder="Optional fallback chat_id (e.g. 123456789)"
                value={connector.telegramDefaultChatId}
                onChange={(e) => setConnector((c) => ({ ...c, telegramDefaultChatId: e.target.value }))}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="dock-btn dock-btn-green"
                  disabled={!connector.telegramBotToken.trim()}
                  onClick={() => void handleConnectTelegramBot()}
                >
                  VERIFY BOT
                </button>
                <button
                  className="dock-btn"
                  disabled={!connector.telegramBotToken.trim()}
                  onClick={() => void handlePollTelegram()}
                >
                  <RefreshCw size={12} /> POLL INBOX
                </button>
              </div>
              {connector.miniAppUser && (
                <div className="mono" style={{ fontSize: '0.72rem', color: '#42f57b' }}>
                  ✓ Telegram Mini App Detected: {connector.miniAppUser}
                </div>
              )}
            </div>

            <div className="dock-card">
              <div className="dock-kicker">
                <span>OPENROUTER AI DRAFTER (OPTIONAL)</span>
                <span className="badge badge-p1">
                  {connector.openRouterApiKey ? 'LIVE LLM' : 'OFFLINE SMART'}
                </span>
              </div>
              <input
                type="password"
                className="dock-input"
                placeholder="sk-or-v1-... (Optional OpenRouter API Key)"
                value={connector.openRouterApiKey}
                onChange={(e) => setConnector((c) => ({ ...c, openRouterApiKey: e.target.value }))}
              />
              <input
                type="text"
                className="dock-input"
                value={connector.openRouterModel}
                onChange={(e) => setConnector((c) => ({ ...c, openRouterModel: e.target.value }))}
              />
              <button className="dock-btn" onClick={() => void handleRefreshAiDrafts()}>
                <Sparkles size={12} /> REGENERATE 3 G2 DRAFTS FOR ACTIVE MSG
              </button>
            </div>
          </>
        )}

        {dockTab === 'receipts' && (
          <div className="dock-card">
            <div className="dock-kicker">
              <span>CONFIRMED WRITE ACTION RECEIPTS</span>
              <span>{state.receipts.length} TOTAL</span>
            </div>
            {state.receipts.length === 0 ? (
              <div style={{ fontSize: '0.78rem', color: '#989b93' }}>
                No write actions confirmed yet. Click <strong>RUN 6S READ &amp; WRITE DEMO</strong> or tap a VIP message
                and double-tap to send a reply from the G2 glasses.
              </div>
            ) : (
              state.receipts.map((r) => (
                <div key={r.id} className="telemetry-line">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                    <span className="badge badge-ok">{r.kind}</span>
                    <span style={{ color: '#989b93' }}>
                      {r.timestamp} · {r.latencyMs}ms · {r.delivery === 'TELEGRAM_BOT_API' ? 'LIVE TG' : 'SIM'}
                    </span>
                  </div>
                  <div style={{ color: '#f1f0ea' }}>
                    <strong>{r.target}:</strong> &ldquo;{r.payload}&rdquo;
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {dockTab === 'sdk' && (
          <div className="dock-card">
            <div className="dock-kicker">
              <span>@evenrealities/even_hub_sdk WIRE STREAM</span>
              <span>BLE 120ms</span>
            </div>
            {telemetry.map((ev) => (
              <div key={ev.id} className="telemetry-line">
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#989b93' }}>
                  <span style={{ color: ev.direction === 'HOST->G2' ? '#42f57b' : '#fbbf24' }}>
                    [{ev.direction}] {ev.method}
                  </span>
                  <span>{ev.timestamp}</span>
                </div>
                <div style={{ color: '#d7dad0', marginTop: 2 }}>{ev.detail}</div>
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
};
