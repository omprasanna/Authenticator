(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const win = window as any;
  if (win.__AUTHENTICATOR_TOAST_LOADED__) return;
  win.__AUTHENTICATOR_TOAST_LOADED__ = true;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const extApi = (globalThis as any).browser ?? (globalThis as any).chrome;
  const TOAST_HOST_ID = '__authenticator_toast_host__';
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  function renderToast(text: string, variant: 'success' | 'warning' | 'error'): void {
    if (hideTimer) clearTimeout(hideTimer);
    const existing = document.getElementById(TOAST_HOST_ID);
    if (existing) existing.remove();

    const host = document.createElement('div');
    host.id = TOAST_HOST_ID;
    host.style.cssText =
      'position:fixed;bottom:22px;right:22px;z-index:2147483647;pointer-events:none;';

    const shadow = host.attachShadow({ mode: 'closed' });
    const accent =
      variant === 'error' ? '#f87171' : variant === 'warning' ? '#fbbf24' : '#34d399';

    const style = document.createElement('style');
    style.textContent = `
      .toast {
        display: flex;
        align-items: center;
        gap: 10px;
        max-width: 360px;
        padding: 12px 16px;
        border-radius: 12px;
        background: rgba(15, 23, 42, 0.96);
        color: #f8fafc;
        border: 1px solid rgba(148, 163, 184, 0.28);
        border-left: 4px solid ${accent};
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.4);
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        line-height: 1.35;
        animation: slideIn 180ms cubic-bezier(0.16, 1, 0.3, 1);
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: ${accent};
        flex-shrink: 0;
      }
      @keyframes slideIn {
        from { opacity: 0; transform: translateY(10px); }
        to { opacity: 1; transform: translateY(0); }
      }
    `;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');

    const dot = document.createElement('span');
    dot.className = 'dot';

    const msg = document.createElement('span');
    msg.textContent = text;

    toast.append(dot, msg);
    shadow.append(style, toast);
    document.documentElement.appendChild(host);

    hideTimer = setTimeout(() => {
      host.remove();
    }, 3800);
  }

  extApi.runtime.onMessage.addListener(
    (
      message: { type?: string; text?: string; variant?: 'success' | 'warning' | 'error' },
      _sender: unknown,
      sendResponse: (res: unknown) => void,
    ) => {
      if (message?.type === 'AUTH_SHOW_TOAST' && typeof message.text === 'string') {
        renderToast(message.text, message.variant ?? 'success');
        sendResponse({ ok: true });
        return true;
      }
      return false;
    },
  );
})();
