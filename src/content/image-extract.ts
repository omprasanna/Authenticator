(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const win = window as any;
  if (win.__AUTHENTICATOR_IMG_EXTRACT_LOADED__) return;
  win.__AUTHENTICATOR_IMG_EXTRACT_LOADED__ = true;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const extApi = (globalThis as any).browser ?? (globalThis as any).chrome;

  function findTargetImage(srcUrl: string): HTMLImageElement | null {
    const imgs = Array.from(document.querySelectorAll('img'));
    if (!srcUrl) return imgs[0] ?? null;

    const exact = imgs.find((img) => img.currentSrc === srcUrl || img.src === srcUrl);
    if (exact) return exact;

    try {
      const targetUrl = new URL(srcUrl, window.location.href).href;
      return (
        imgs.find((img) => {
          try {
            return new URL(img.currentSrc || img.src, window.location.href).href === targetUrl;
          } catch {
            return false;
          }
        }) ?? null
      );
    } catch {
      return null;
    }
  }

  function extractImage(srcUrl: string): {
    dataUrl?: string;
    rect?: {
      x: number;
      y: number;
      width: number;
      height: number;
      dpr: number;
      viewportWidth: number;
      viewportHeight: number;
    };
  } {
    const img = findTargetImage(srcUrl);
    if (!img) return {};

    const rect = img.getBoundingClientRect();
    const bounds = {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
      dpr: window.devicePixelRatio || 1,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };

    try {
      const w = img.naturalWidth || Math.round(rect.width);
      const h = img.naturalHeight || Math.round(rect.height);
      if (w > 0 && h > 0) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/png');
          return { dataUrl, rect: bounds };
        }
      }
    } catch {
      // Cross-origin tainted canvas: return bounding rect so background can crop screenshot
    }

    return { rect: bounds };
  }

  extApi.runtime.onMessage.addListener(
    (
      message: { type?: string; srcUrl?: string },
      _sender: unknown,
      sendResponse: (res: unknown) => void,
    ) => {
      if (message?.type === 'AUTH_EXTRACT_IMAGE') {
        sendResponse(extractImage(message.srcUrl ?? ''));
        return true;
      }
      return false;
    },
  );
})();
