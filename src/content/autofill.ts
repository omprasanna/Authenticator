import { fillOtpInDocument, probeOtpInDocument } from '../core/autofill-engine';

(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const win = window as any;
  if (win.__AUTHENTICATOR_AUTOFILL_LOADED__) return;
  win.__AUTHENTICATOR_AUTOFILL_LOADED__ = true;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const extApi = (globalThis as any).browser ?? (globalThis as any).chrome;

  extApi.runtime.onMessage.addListener(
    (
      message: { type?: string; code?: string; codeLength?: number },
      _sender: unknown,
      sendResponse: (res: unknown) => void,
    ) => {
      if (message?.type === 'AUTH_PROBE_OTP' && typeof message.codeLength === 'number') {
        sendResponse({
          ...probeOtpInDocument(document, message.codeLength),
          hostname: window.location.hostname,
        });
        return true;
      }
      if (message?.type === 'AUTH_AUTOFILL_CODE' && typeof message.code === 'string') {
        sendResponse(
          fillOtpInDocument(document, message.code, {
            autoSubmit: Boolean((message as { autoSubmit?: boolean }).autoSubmit),
          }),
        );
        return true;
      }
      return false;
    },
  );
})();
