import { open } from '@tauri-apps/plugin-dialog';
import { readFile } from '@tauri-apps/plugin-fs';

/** Longest edge of a stored cover. Large enough for an ebook cover, small enough for SQLite. */
const MAX_EDGE = 1600;
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/**
 * Lets the writer pick a cover image and returns it as a resized JPEG data URL.
 * The image is read from the chosen local file only; nothing leaves the device.
 * Returns null when the dialog is cancelled.
 */
export async function chooseCoverImage(): Promise<string | null> {
  const picked = await open({
    multiple: false,
    directory: false,
    filters: [{ name: 'Cover image', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
  });
  if (!picked || Array.isArray(picked)) return null;
  const ext = picked.split('.').pop()?.toLowerCase() ?? '';
  const mime = MIME[ext];
  if (!mime) throw new Error('Choose a JPG, PNG or WebP image.');
  const bytes = await readFile(picked);
  if (bytes.byteLength > MAX_SOURCE_BYTES) throw new Error('That image is larger than 25 MB. Choose a smaller file.');
  return resizeToJpeg(new Blob([bytes], { type: mime }));
}

async function resizeToJpeg(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('The image could not be processed.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    bitmap.close();
  }
}
