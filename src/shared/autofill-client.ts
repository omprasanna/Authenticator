import {
  rankAutofillFrames,
  type FrameProbeCandidate,
  type OtpFillResult,
  type OtpProbeResult,
} from '../core/autofill-engine';
import { ext } from './browser';

/**
 * Injects the autofill content script into all frames of a tab, probes each frame
 * without mutating the DOM, and fills the OTP code only into the highest-confidence frame.
 * When `preferredFrameId` is provided (e.g., from a right-click context menu), tries that
 * frame first and falls back to probing all frames if it does not fill.
 */
export async function autofillCodeInTab(
  tabId: number,
  code: string,
  options?: {
    preferredFrameId?: number;
    allowHost?: (hostname: string) => boolean;
    autoSubmit?: boolean;
  },
): Promise<{ filled: boolean; mode?: 'single' | 'split'; frameId?: number; submitted?: boolean }> {
  if (typeof options?.preferredFrameId === 'number' && Number.isFinite(options.preferredFrameId)) {
    const preferredFrameId = options.preferredFrameId;
    try {
      await ext.scripting.executeScript({
        target: { tabId, frameIds: [preferredFrameId] },
        files: ['content/autofill.js'],
      });
      let canFillPreferred = true;
      if (options.allowHost) {
        const probe = (await ext.tabs.sendMessage(
          tabId,
          { type: 'AUTH_PROBE_OTP', codeLength: code.length },
          { frameId: preferredFrameId },
        )) as OtpProbeResult | undefined;
        canFillPreferred = Boolean(probe?.hostname && options.allowHost(probe.hostname));
      }
      if (canFillPreferred) {
        const fillRes = (await ext.tabs.sendMessage(
          tabId,
          {
            type: 'AUTH_AUTOFILL_CODE',
            code,
            ...(options.autoSubmit ? { autoSubmit: true } : {}),
          },
          { frameId: preferredFrameId },
        )) as OtpFillResult | undefined;

        if (fillRes?.filled) {
          return {
            filled: true,
            mode: fillRes.mode,
            frameId: preferredFrameId,
            ...(fillRes.submitted !== undefined ? { submitted: fillRes.submitted } : {}),
          };
        }
      }
    } catch {
      // Fall through to all-frames probe-and-fill below
    }
  }

  let injections: Array<{ frameId?: number }> | undefined;
  try {
    injections = await ext.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['content/autofill.js'],
    });
  } catch {
    injections = await ext.scripting.executeScript({
      target: { tabId },
      files: ['content/autofill.js'],
    });
  }

  const frameIds = Array.from(
    new Set(
      (injections ?? [])
        .map((res) => res?.frameId)
        .filter((id): id is number => typeof id === 'number' && Number.isFinite(id)),
    ),
  );
  if (frameIds.length === 0) {
    frameIds.push(0);
  }

  const probeResults = await Promise.allSettled(
    frameIds.map(async (frameId): Promise<FrameProbeCandidate | null> => {
      const probe = (await ext.tabs.sendMessage(
        tabId,
        { type: 'AUTH_PROBE_OTP', codeLength: code.length },
        { frameId },
      )) as OtpProbeResult | undefined;

      if (!probe || !probe.found) return null;
      if (options?.allowHost && (!probe.hostname || !options.allowHost(probe.hostname))) {
        return null;
      }
      return { frameId, probe };
    }),
  );

  const candidates: FrameProbeCandidate[] = [];
  for (const res of probeResults) {
    if (res.status === 'fulfilled' && res.value) {
      candidates.push(res.value);
    }
  }

  const ranked = rankAutofillFrames(candidates);
  for (const candidate of ranked) {
    try {
      const fillRes = (await ext.tabs.sendMessage(
        tabId,
        {
          type: 'AUTH_AUTOFILL_CODE',
          code,
          ...(options?.autoSubmit ? { autoSubmit: true } : {}),
        },
        { frameId: candidate.frameId },
      )) as OtpFillResult | undefined;

      if (fillRes?.filled) {
        return {
          filled: true,
          mode: fillRes.mode,
          frameId: candidate.frameId,
          ...(fillRes.submitted !== undefined ? { submitted: fillRes.submitted } : {}),
        };
      }
    } catch {
      // Frame may have navigated or detached between probe and fill — try next ranked frame
    }
  }

  return { filled: false };
}
