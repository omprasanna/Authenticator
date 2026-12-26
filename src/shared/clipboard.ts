import { computeClipboardClearDelaySeconds } from '../core/clipboard';
import { sendRuntimeMessage } from './browser';

/**
 * Writes text (or empty string to clear) to the system clipboard using the async
 * Clipboard API when permitted, falling back to a transient offscreen `<textarea>`
 * + `copy` event handler for unfocused Chromium offscreen documents.
 */
export async function writeDomClipboard(
  text: string,
  doc: Document | undefined = globalThis.document,
  nav: Navigator | undefined = globalThis.navigator,
): Promise<boolean> {
  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand('copy') fallback below
    }
  }

  if (!doc?.body || typeof doc.execCommand !== 'function') {
    return false;
  }

  const textarea = doc.createElement('textarea');
  // Keep a non-empty value so selection is non-empty and execCommand('copy') fires the copy event.
  textarea.value = text || ' ';
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  textarea.style.opacity = '0';
  doc.body.appendChild(textarea);

  const onCopy = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', text);
    event.preventDefault();
  };

  try {
    doc.addEventListener('copy', onCopy, true);
    textarea.focus();
    textarea.select();
    return doc.execCommand('copy');
  } catch {
    return false;
  } finally {
    doc.removeEventListener('copy', onCopy, true);
    textarea.remove();
  }
}

/**
 * Clears the system clipboard.
 */
export async function clearDomClipboard(
  doc: Document | undefined = globalThis.document,
  nav: Navigator | undefined = globalThis.navigator,
): Promise<boolean> {
  return writeDomClipboard('', doc, nav);
}

/**
 * Schedules a background clipboard auto-clear when enabled.
 */
export async function scheduleClipboardAutoClear(
  setting: number,
  remainingSeconds?: number,
): Promise<number | null> {
  const delaySeconds = computeClipboardClearDelaySeconds(setting, remainingSeconds);
  if (delaySeconds === null) {
    return null;
  }

  try {
    await sendRuntimeMessage({ type: 'SCHEDULE_CLIPBOARD_CLEAR', delaySeconds });
  } catch {
    // Ignore when runtime listener is unavailable (e.g. unit tests)
  }

  return delaySeconds;
}
