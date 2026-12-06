(() => {
  const OVERLAY_HOST_ID = '__authenticator_qr_capture_host__';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const extApi = (globalThis as any).browser ?? (globalThis as any).chrome;

  // Abort the previous instance's listeners before mounting a new overlay. The
  // script can be injected again while an overlay is open, and removing the
  // host element alone leaves the old keydown listener attached.
  const CONTROLLER_KEY = Symbol.for('authenticator.qr-capture.abort');
  const controllerStore = window as unknown as Record<symbol, AbortController | undefined>;
  controllerStore[CONTROLLER_KEY]?.abort();
  const controller = new AbortController();
  controllerStore[CONTROLLER_KEY] = controller;

  // Remove any stale capture overlay before mounting
  const existing = document.getElementById(OVERLAY_HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.id = OVERLAY_HOST_ID;
  host.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;margin:0;padding:0;border:0;pointer-events:auto;';

  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    * { box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .backdrop {
      position: fixed;
      inset: 0;
      background: rgba(9, 11, 20, 0.45);
      cursor: crosshair;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
    }
    .toolbar {
      position: fixed;
      top: 18px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.94);
      color: #f8fafc;
      border: 1px solid rgba(148, 163, 184, 0.28);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(10px);
      font-size: 13px;
      line-height: 1.2;
      z-index: 3;
      cursor: default;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #34d399;
      box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.25);
    }
    .btn {
      appearance: none;
      border: 1px solid rgba(148, 163, 184, 0.35);
      background: rgba(30, 41, 59, 0.9);
      color: #f8fafc;
      font-size: 12px;
      font-weight: 600;
      padding: 5px 11px;
      border-radius: 999px;
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease;
    }
    .btn:hover { background: rgba(51, 65, 85, 0.95); border-color: rgba(148, 163, 184, 0.6); }
    .btn-primary {
      background: #4f46e5;
      border-color: #6366f1;
      color: #ffffff;
    }
    .btn-primary:hover { background: #4338ca; }
    .selection {
      position: fixed;
      display: none;
      border: 2px solid #818cf8;
      border-radius: 6px;
      background: rgba(99, 102, 241, 0.08);
      box-shadow: 0 0 0 9999px rgba(9, 11, 20, 0.56);
      pointer-events: none;
      z-index: 2;
    }
    .size-pill {
      position: absolute;
      bottom: -24px;
      right: 0;
      padding: 2px 7px;
      border-radius: 4px;
      background: rgba(15, 23, 42, 0.92);
      color: #e2e8f0;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `;

  const backdrop = document.createElement('div');
  backdrop.className = 'backdrop';

  const selection = document.createElement('div');
  selection.className = 'selection';
  const sizePill = document.createElement('span');
  sizePill.className = 'size-pill';
  selection.appendChild(sizePill);

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';

  const dot = document.createElement('span');
  dot.className = 'dot';

  const label = document.createElement('span');
  label.textContent = 'Drag over QR code to scan';

  const fullBtn = document.createElement('button');
  fullBtn.type = 'button';
  fullBtn.className = 'btn btn-primary';
  fullBtn.textContent = 'Scan Full Screen';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn';
  cancelBtn.textContent = 'Cancel (Esc)';

  toolbar.append(dot, label, fullBtn, cancelBtn);
  shadow.append(style, backdrop, selection, toolbar);
  document.documentElement.appendChild(host);

  let dragging = false;
  let startX = 0;
  let startY = 0;
  let currentRect = { x: 0, y: 0, width: 0, height: 0 };

  function cleanup(): void {
    controller.abort();
    if (controllerStore[CONTROLLER_KEY] === controller) {
      delete controllerStore[CONTROLLER_KEY];
    }
    host.remove();
  }

  function cancel(): void {
    cleanup();
    void extApi.runtime.sendMessage({ type: 'CANCEL_SCREEN_CAPTURE' });
  }

  function submitFullScreen(): void {
    cleanup();
    requestAnimationFrame(() => {
      void extApi.runtime.sendMessage({
        type: 'DECODE_CAPTURE_REGION',
        fullScreen: true,
      });
    });
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  }

  window.addEventListener('keydown', onKeyDown, { capture: true, signal: controller.signal });

  toolbar.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });

  fullBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    submitFullScreen();
  });

  cancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    cancel();
  });

  backdrop.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    currentRect = { x: startX, y: startY, width: 0, height: 0 };
    backdrop.style.background = 'transparent';
    selection.style.display = 'block';
    selection.style.left = `${startX}px`;
    selection.style.top = `${startY}px`;
    selection.style.width = '0px';
    selection.style.height = '0px';
    backdrop.setPointerCapture(e.pointerId);
  });

  backdrop.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const x = Math.min(startX, e.clientX);
    const y = Math.min(startY, e.clientY);
    const width = Math.abs(e.clientX - startX);
    const height = Math.abs(e.clientY - startY);
    currentRect = { x, y, width, height };
    selection.style.left = `${x}px`;
    selection.style.top = `${y}px`;
    selection.style.width = `${width}px`;
    selection.style.height = `${height}px`;
    sizePill.textContent = `${Math.round(width)} × ${Math.round(height)}`;
  });

  backdrop.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;

    if (currentRect.width < 16 || currentRect.height < 16) {
      backdrop.style.background = 'rgba(9, 11, 20, 0.45)';
      selection.style.display = 'none';
      return;
    }

    const rectToSend = {
      ...currentRect,
      dpr: window.devicePixelRatio || 1,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
    cleanup();
    requestAnimationFrame(() => {
      void extApi.runtime.sendMessage({
        type: 'DECODE_CAPTURE_REGION',
        rect: rectToSend,
        fullScreen: false,
      });
    });
  });
})();
