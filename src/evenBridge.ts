// SPDX-License-Identifier: Apache-2.0
// Real @evenrealities/even_hub_sdk@0.0.16 Hardware Bridge Controller with BLE write serialization,
// protobuf zero-value CLICK_EVENT handling, and graceful browser Optical Bench fallback.

import {
  CreateStartUpPageContainer,
  OsEventTypeList,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import { G2_CANVAS } from './g2Layout.js';
import type { BridgeTelemetryEvent, G2RenderedFrame } from './types.js';

export type HardwareInputGesture =
  | 'CLICK'
  | 'DOUBLE_CLICK'
  | 'SCROLL_UP'
  | 'SCROLL_DOWN'
  | 'SYSTEM_EXIT';

/**
 * Even Realities G2 protobuf omits zero-value fields on the wire, so CLICK_EVENT (0)
 * arrives as an envelope with `eventType === undefined`. Always resolve the default
 * strictly INSIDE the envelope check.
 */
export function resolveEvenEventType(
  envelope?: { eventType?: OsEventTypeList }
): OsEventTypeList | null {
  if (!envelope) return null;
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT;
}

export function decodeEvenHubGesture(event: EvenHubEvent): HardwareInputGesture | null {
  const sysType = resolveEvenEventType(event.sysEvent);
  const textType = resolveEvenEventType(event.textEvent);

  // Check DOUBLE_CLICK_EVENT before CLICK_EVENT!
  if (
    sysType === OsEventTypeList.DOUBLE_CLICK_EVENT ||
    textType === OsEventTypeList.DOUBLE_CLICK_EVENT
  ) {
    return 'DOUBLE_CLICK';
  }
  if (sysType === OsEventTypeList.SYSTEM_EXIT_EVENT) {
    return 'SYSTEM_EXIT';
  }
  if (textType === OsEventTypeList.SCROLL_TOP_EVENT || sysType === OsEventTypeList.SCROLL_TOP_EVENT) {
    return 'SCROLL_UP';
  }
  if (
    textType === OsEventTypeList.SCROLL_BOTTOM_EVENT ||
    sysType === OsEventTypeList.SCROLL_BOTTOM_EVENT
  ) {
    return 'SCROLL_DOWN';
  }
  if (sysType === OsEventTypeList.CLICK_EVENT || textType === OsEventTypeList.CLICK_EVENT) {
    return 'CLICK';
  }
  return null;
}

export interface EvenBridgeStatus {
  readonly mode: 'EVEN_G2_HARDWARE' | 'BROWSER_OPTICAL_BENCH';
  readonly connected: boolean;
  readonly note: string;
}

export class TriageG2Bridge {
  private bridge: EvenAppBridge | null = null;
  private initialized = false;
  private renderQueue: Promise<unknown> = Promise.resolve();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSent: { header: string; body: string; footer: string } = {
    header: '',
    body: '',
    footer: '',
  };
  private unsub: (() => void) | null = null;
  private telemetrySeq = 0;

  constructor(
    private readonly onGesture: (gesture: HardwareInputGesture) => void,
    private readonly onTelemetry: (ev: BridgeTelemetryEvent) => void
  ) {}

  private emit(direction: BridgeTelemetryEvent['direction'], method: string, detail: string): void {
    this.telemetrySeq += 1;
    this.onTelemetry({
      id: this.telemetrySeq,
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      direction,
      method,
      detail,
    });
  }

  async connect(initialFrame: G2RenderedFrame): Promise<EvenBridgeStatus> {
    const hasNativeWebView =
      typeof window !== 'undefined' &&
      ('flutter_inappwebview' in window || '__evenAppBridge' in window);

    if (!hasNativeWebView) {
      this.emit(
        'HOST->G2',
        'createStartUpPageContainer',
        'Optical Bench Mode (3 containers: header 576x38, body 576x204, footer 576x38)'
      );
      this.lastSent = {
        header: initialFrame.header,
        body: initialFrame.body,
        footer: initialFrame.footer,
      };
      return {
        mode: 'BROWSER_OPTICAL_BENCH',
        connected: true,
        note: 'No native Even App WebView detected — mirroring exact @evenrealities/even_hub_sdk 3-container payloads on 576x288 Optical Bench.',
      };
    }

    try {
      const bridge = await Promise.race<EvenAppBridge>([
        waitForEvenAppBridge(),
        new Promise<EvenAppBridge>((_, reject) =>
          setTimeout(() => reject(new Error('Bridge timeout')), 1200)
        ),
      ]);
      this.bridge = bridge;

      const headerBox = new TextContainerProperty({
        xPosition: G2_CANVAS.header.x,
        yPosition: G2_CANVAS.header.y,
        width: G2_CANVAS.header.w,
        height: G2_CANVAS.header.h,
        borderWidth: G2_CANVAS.header.border,
        borderColor: 5,
        paddingLength: G2_CANVAS.header.pad,
        containerID: 1,
        containerName: 'header',
        content: initialFrame.header,
        isEventCapture: 0,
      });

      const bodyBox = new TextContainerProperty({
        xPosition: G2_CANVAS.body.x,
        yPosition: G2_CANVAS.body.y,
        width: G2_CANVAS.body.w,
        height: G2_CANVAS.body.h,
        borderWidth: G2_CANVAS.body.border,
        borderColor: 5,
        paddingLength: G2_CANVAS.body.pad,
        containerID: 2,
        containerName: 'body',
        content: initialFrame.body,
        isEventCapture: 1,
      });

      const footerBox = new TextContainerProperty({
        xPosition: G2_CANVAS.footer.x,
        yPosition: G2_CANVAS.footer.y,
        width: G2_CANVAS.footer.w,
        height: G2_CANVAS.footer.h,
        borderWidth: G2_CANVAS.footer.border,
        borderColor: 5,
        paddingLength: G2_CANVAS.footer.pad,
        containerID: 3,
        containerName: 'footer',
        content: initialFrame.footer,
        isEventCapture: 0,
      });

      const rc = await bridge.createStartUpPageContainer(
        new CreateStartUpPageContainer({
          containerTotalNum: 3,
          textObject: [headerBox, bodyBox, footerBox],
        })
      );
      this.initialized = rc === 0;
      this.lastSent = {
        header: initialFrame.header,
        body: initialFrame.body,
        footer: initialFrame.footer,
      };
      this.emit('HOST->G2', 'createStartUpPageContainer', `rc=${rc} (3 TextContainers mounted)`);

      this.unsub = bridge.onEvenHubEvent((event) => {
        const gesture = decodeEvenHubGesture(event);
        if (!gesture) return;
        this.emit('G2->HOST', 'onEvenHubEvent', `decoded gesture=${gesture}`);
        if (gesture === 'SYSTEM_EXIT') {
          void bridge.shutDownPageContainer(1);
          return;
        }
        this.onGesture(gesture);
      });

      return {
        mode: 'EVEN_G2_HARDWARE',
        connected: this.initialized,
        note: 'Connected live to Even Realities G2 / EvenHub Simulator BLE bridge.',
      };
    } catch {
      this.emit(
        'HOST->G2',
        'createStartUpPageContainer',
        'Fallback to Browser Optical Bench (3 containers: 576x288)'
      );
      return {
        mode: 'BROWSER_OPTICAL_BENCH',
        connected: true,
        note: 'Even App bridge unavailable in desktop browser — running exact 576x288 Optical Bench simulator.',
      };
    }
  }

  /**
   * Debounces (120ms) and serializes BLE `textContainerUpgrade` writes so rapid R1 ring scrolls
   * never saturate the Even G2 BLE render queue.
   */
  pushFrame(frame: G2RenderedFrame): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      const changed: Array<{ id: number; name: string; content: string }> = [];
      if (frame.header !== this.lastSent.header) {
        changed.push({ id: 1, name: 'header', content: frame.header });
      }
      if (frame.body !== this.lastSent.body) {
        changed.push({ id: 2, name: 'body', content: frame.body });
      }
      if (frame.footer !== this.lastSent.footer) {
        changed.push({ id: 3, name: 'footer', content: frame.footer });
      }
      if (changed.length === 0) return;

      this.lastSent = { header: frame.header, body: frame.body, footer: frame.footer };

      if (!this.bridge || !this.initialized) {
        this.emit(
          'HOST->G2',
          'textContainerUpgrade',
          `updated [${changed.map((c) => c.name).join(', ')}] · ${frame.metrics.bodyLines} lines (${frame.metrics.bodyHeightPx}px)`
        );
        return;
      }

      const b = this.bridge;
      this.renderQueue = this.renderQueue.then(async () => {
        for (const item of changed) {
          await b.textContainerUpgrade(
            new TextContainerUpgrade({
              containerID: item.id,
              containerName: item.name,
              content: item.content,
            })
          );
        }
        this.emit(
          'HOST->G2',
          'textContainerUpgrade',
          `BLE flushed [${changed.map((c) => c.name).join(', ')}]`
        );
      });
    }, 120);
  }

  async setAudioCapture(enabled: boolean): Promise<void> {
    this.emit('HOST->G2', 'audioControl', `mic=${enabled ? 'OPEN (16kHz PCM)' : 'CLOSED'}`);
    if (this.bridge && typeof this.bridge.audioControl === 'function') {
      try {
        await this.bridge.audioControl(enabled);
      } catch {
        // ignore in browser fallback
      }
    }
  }

  dispose(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.unsub) this.unsub();
  }
}
