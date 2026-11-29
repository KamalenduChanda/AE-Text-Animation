import { describe, expect, it, vi } from 'vitest';
import { deriveFontFamilyFromFilename } from '../src/storage/fontStorage';
import { pickSupportedVideoMime } from '../src/export/videoExporter';
import { buildZipBlob, buildZipBytes, crc32 } from '../src/export/zipBuilder';

describe('Custom Font Import & Stock Video Export Helpers', () => {
  it('derives clean font family names from .ttf/.otf/.woff2 filenames', () => {
    expect(deriveFontFamilyFromFilename('BebasNeue-Regular.ttf')).toBe('BebasNeue');
    expect(deriveFontFamilyFromFilename('Space_Grotesk_Bold.woff2')).toBe(
      'Space Grotesk'
    );
    expect(deriveFontFamilyFromFilename('PlayfairDisplay-SemiBold.otf')).toBe(
      'PlayfairDisplay'
    );
  });

  it('selects WebM with alpha fallback when transparent background is requested', () => {
    const prevMR = globalThis.MediaRecorder;
    globalThis.MediaRecorder = {
      isTypeSupported: vi.fn(
        (mime: string) =>
          mime === 'video/webm;codecs=vp9' || mime === 'video/mp4;codecs=avc1'
      ),
    } as unknown as typeof MediaRecorder;

    try {
      const alphaRes = pickSupportedVideoMime('mp4', true);
      expect(alphaRes.extension).toBe('webm');
      expect(alphaRes.mimeType).toBe('video/webm;codecs=vp9');
      expect(alphaRes.note).toContain('transparent alpha');

      const mp4Res = pickSupportedVideoMime('mp4', false);
      expect(mp4Res.extension).toBe('mp4');
      expect(mp4Res.mimeType).toBe('video/mp4;codecs=avc1');
    } finally {
      globalThis.MediaRecorder = prevMR;
    }
  });

  it('builds a valid Store-mode ZIP archive for PNG image sequence export', () => {
    const sample = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(crc32(sample)).toBeGreaterThan(0);
    const items = [
      { name: 'frame_0000.png', data: sample },
      { name: 'frame_0001.png', data: sample },
    ];
    const zipBlob = buildZipBlob(items);
    expect(zipBlob.type).toBe('application/zip');
    const bytes = buildZipBytes(items);
    // PK\x03\x04 Local File Header at byte 0 & End of Central Directory PK\x05\x06 at tail
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    expect(bytes[bytes.length - 22]).toBe(0x50);
    expect(bytes[bytes.length - 21]).toBe(0x4b);
    expect(bytes[bytes.length - 20]).toBe(0x05);
    expect(bytes[bytes.length - 19]).toBe(0x06);
  });
});
