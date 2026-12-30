const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const MAX_SVG_BYTES = 64 * 1024;
const TARGET_ICON_SIZE = 128;

export type LogoUploadResult =
  | { ok: true; dataUrl: string }
  | { ok: false; error: string };

/**
 * Validates and shrinks an uploaded logo image file to a compact data URL safe for browser storage.
 */
export async function processLogoFile(file: File): Promise<LogoUploadResult> {
  if (!file.type.startsWith('image/')) {
    return { ok: false, error: 'Please select an image file (PNG, JPEG, WebP, or SVG).' };
  }

  if (file.size > MAX_LOGO_BYTES) {
    return { ok: false, error: 'Logo file must be under 2 MB.' };
  }

  if (file.type === 'image/svg+xml') {
    if (file.size > MAX_SVG_BYTES) {
      return { ok: false, error: 'SVG logos must be 64 KB or smaller.' };
    }
    const text = await file.text();
    const trimmed = text.trim();
    if (!trimmed.toLowerCase().includes('<svg') || /<script[\s>]/i.test(trimmed)) {
      return { ok: false, error: 'Invalid or unsafe SVG logo file.' };
    }
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trimmed)}`;
    return { ok: true, dataUrl };
  }

  return new Promise<LogoUploadResult>((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve({ ok: false, error: 'Unable to read logo image.' });
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        resolve({ ok: false, error: 'Empty image file.' });
        return;
      }
      const img = new Image();
      img.onerror = () => resolve({ ok: false, error: 'Unsupported or corrupted image format.' });
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = TARGET_ICON_SIZE;
          canvas.height = TARGET_ICON_SIZE;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ ok: false, error: 'Canvas unavailable for resizing logo.' });
            return;
          }
          ctx.clearRect(0, 0, TARGET_ICON_SIZE, TARGET_ICON_SIZE);
          const scale = Math.min(
            TARGET_ICON_SIZE / Math.max(1, img.width),
            TARGET_ICON_SIZE / Math.max(1, img.height)
          );
          const drawW = Math.max(1, Math.round(img.width * scale));
          const drawH = Math.max(1, Math.round(img.height * scale));
          const dx = Math.round((TARGET_ICON_SIZE - drawW) / 2);
          const dy = Math.round((TARGET_ICON_SIZE - drawH) / 2);
          ctx.drawImage(img, dx, dy, drawW, drawH);
          resolve({ ok: true, dataUrl: canvas.toDataURL('image/png') });
        } catch {
          resolve({ ok: false, error: 'Failed to process logo image.' });
        }
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

