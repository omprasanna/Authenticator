import { ext } from '../shared/browser';
import { clearDomClipboard } from '../shared/clipboard';

ext.runtime.onMessage.addListener(
  (
    message: { target?: string; type?: string },
    _sender,
    sendResponse: (res: { ok: boolean }) => void,
  ) => {
    if (message?.target === 'offscreen' && message?.type === 'CLEAR_CLIPBOARD') {
      void clearDomClipboard()
        .then((ok) => sendResponse({ ok }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    return false;
  },
);
