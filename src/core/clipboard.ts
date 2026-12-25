/**
 * Computes how many seconds after copying the clipboard should be cleared.
 * Returns `null` when auto-clear is disabled.
 *
 * - `0`: disabled
 * - `-1`: clear when the TOTP code expires (minimum 5s floor; 30s fallback for HOTP/recovery)
 * - positive N: clear after N seconds (clamped to [5, 300])
 */
export function computeClipboardClearDelaySeconds(
  setting: number,
  remainingSeconds?: number,
): number | null {
  if (!Number.isFinite(setting) || setting === 0) {
    return null;
  }

  if (setting === -1) {
    if (
      typeof remainingSeconds === 'number' &&
      Number.isFinite(remainingSeconds) &&
      remainingSeconds > 0
    ) {
      return Math.max(5, Math.ceil(remainingSeconds));
    }
    return 30;
  }

  if (setting > 0) {
    return Math.min(300, Math.max(5, Math.round(setting)));
  }

  return null;
}

/**
 * Formats a human-readable label for a clipboard auto-clear setting value.
 */
export function formatClipboardClearLabel(setting: number): string {
  if (setting === 0) return 'Disabled';
  if (setting === -1) return 'When code expires';
  return `After ${Math.round(setting)}s`;
}
