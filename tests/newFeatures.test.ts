import { describe, expect, it, vi } from 'vitest';
import { deriveFontFamilyFromFilename } from '../src/storage/fontStorage';
import { pickSupportedVideoMime } from '../src/export/videoExporter';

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
});
