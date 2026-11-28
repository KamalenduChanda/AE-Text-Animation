export interface CustomFontRecord {
  id: string;
  fontFamily: string;
  source: 'file' | 'google';
  fileName?: string;
  dataBase64?: string;
  addedAt: string;
}

const CUSTOM_FONTS_KEY = 'motioncraft_custom_fonts_v1';
const loadedFamilies = new Set<string>();

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function listSavedCustomFonts(): CustomFontRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_FONTS_KEY);
    return raw ? (JSON.parse(raw) as CustomFontRecord[]) : [];
  } catch {
    return [];
  }
}

function saveCustomFontsList(list: CustomFontRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_FONTS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function deriveFontFamilyFromFilename(filename: string): string {
  return (
    filename
      .replace(/\.(ttf|otf|woff2?)$/i, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\b(regular|bold|semibold|medium|light|italic)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || 'Custom Font'
  );
}

export async function registerFontBuffer(
  fontFamily: string,
  buffer: ArrayBuffer
): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  const face = new FontFace(fontFamily, buffer);
  const loaded = await face.load();
  document.fonts.add(loaded);
  loadedFamilies.add(fontFamily);
}

export async function importCustomFontFile(
  file: File,
  customFamilyName?: string
): Promise<CustomFontRecord> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!['ttf', 'otf', 'woff', 'woff2'].includes(ext)) {
    throw new Error(
      `Unsupported font file ".${ext}". Please upload .ttf, .otf, .woff, or .woff2.`
    );
  }

  const family =
    customFamilyName?.trim() || deriveFontFamilyFromFilename(file.name);
  const buffer = await file.arrayBuffer();
  await registerFontBuffer(family, buffer);

  const record: CustomFontRecord = {
    id: uid('font'),
    fontFamily: family,
    source: 'file',
    fileName: file.name,
    dataBase64: arrayBufferToBase64(buffer),
    addedAt: new Date().toISOString(),
  };

  const existing = listSavedCustomFonts().filter(
    (f) => f.fontFamily.toLowerCase() !== family.toLowerCase()
  );
  saveCustomFontsList([record, ...existing]);
  return record;
}

export async function importGoogleFontByName(
  familyInput: string
): Promise<CustomFontRecord> {
  const family = familyInput.trim();
  if (!family) {
    throw new Error('Enter a Google Font name (for example: Bebas Neue, Poppins, Oswald).');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'You are offline. Use "Upload Font File (.ttf / .otf / .woff)" to load custom fonts 100% offline.'
    );
  }

  if (typeof document !== 'undefined') {
    const encoded = encodeURIComponent(family).replace(/%20/g, '+');
    const linkId = `mc-gfont-${family.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    if (!document.getElementById(linkId)) {
      const link = document.createElement('link');
      link.id = linkId;
      link.rel = 'stylesheet';
      link.href = `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;500;600;700;800&display=swap`;
      document.head.appendChild(link);

      await new Promise<void>((resolve, reject) => {
        link.onload = () => resolve();
        link.onerror = () =>
          reject(
            new Error(
              `Could not load Google Font "${family}". Verify the exact font name.`
            )
          );
      });
    }

    if (document.fonts) {
      await document.fonts.load(`700 48px "${family}"`);
    }
    loadedFamilies.add(family);
  }

  const record: CustomFontRecord = {
    id: uid('gfont'),
    fontFamily: family,
    source: 'google',
    addedAt: new Date().toISOString(),
  };

  const existing = listSavedCustomFonts().filter(
    (f) => f.fontFamily.toLowerCase() !== family.toLowerCase()
  );
  saveCustomFontsList([record, ...existing]);
  return record;
}

export async function restoreSavedCustomFonts(): Promise<CustomFontRecord[]> {
  const saved = listSavedCustomFonts();
  for (const item of saved) {
    if (loadedFamilies.has(item.fontFamily)) continue;
    try {
      if (item.source === 'file' && item.dataBase64) {
        await registerFontBuffer(item.fontFamily, base64ToArrayBuffer(item.dataBase64));
      } else if (
        item.source === 'google' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false) &&
        (typeof window === 'undefined' || window.location.protocol !== 'file:')
      ) {
        await importGoogleFontByName(item.fontFamily);
      }
    } catch {
      // Skip any unreachable external font gracefully
    }
  }
  return saved;
}

export function deleteSavedCustomFont(id: string): CustomFontRecord[] {
  const next = listSavedCustomFonts().filter((f) => f.id !== id);
  saveCustomFontsList(next);
  return next;
}
