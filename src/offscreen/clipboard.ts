import { ext } from '../shared/browser';
import { writeDomClipboard } from '../shared/clipboard';

ext.runtime.onMessage.addListener(
  (
    message: { target?: string; type?: string; text?: string },
    _sender,
    sendResponse: (res: { ok: boolean }) => void,
  ) => {
    if (message?.target === 'offscreen' && message?.type === 'CLEAR_CLIPBOARD') {
      void writeDomClipboard('')
        .then((ok) => sendResponse({ ok }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    if (
      message?.target === 'offscreen' &&
      message?.type === 'WRITE_CLIPBOARD' &&
      typeof message.text === 'string'
    ) {
      void writeDomClipboard(message.text)
        .then((ok) => sendResponse({ ok }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    return false;
  },
);
