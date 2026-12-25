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
 */
export async function autofillCodeInTab(
  tabId: number,
  code: string,
): Promise<{ filled: boolean; mode?: 'single' | 'split'; frameId?: number }> {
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
        { type: 'AUTH_AUTOFILL_CODE', code },
        { frameId: candidate.frameId },
      )) as OtpFillResult | undefined;

      if (fillRes?.filled) {
        return { filled: true, mode: fillRes.mode, frameId: candidate.frameId };
      }
    } catch {
      // Frame may have navigated or detached between probe and fill — try next ranked frame
    }
  }

  return { filled: false };
}
