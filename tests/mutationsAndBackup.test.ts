import { describe, expect, it } from 'vitest';
import {
  applyDifferenceRecommendations,
  createDefaultProjectState,
  isMajorSpecChange,
  pushHistory,
  redoSpec,
  scaleAnimationTiming,
  undoSpec,
} from '../src/engine/specMutations';
import { computePreviewDimensions } from '../src/engine/canvasRenderer';
import { cloneSpec } from '../src/engine/presets';
import {
  exportProjectBackupJson,
  importProjectBackupJson,
  sanitizeForBackup,
} from '../src/export/backupExporter';
import {
  createLibraryEntryFromProject,
  exportLibraryEntriesJson,
  parseImportedLibraryEntries,
} from '../src/storage/libraryDb';

describe('Mutations, Undo/Redo, Security Sanitization & Library', () => {
  it('supports Undo/Redo and scales timing proportionally', () => {
    const proj = createDefaultProjectState();
    const initialDuration = proj.spec.composition.duration;
    let history = { past: [], future: [] } as ReturnType<typeof pushHistory>;

    history = pushHistory(history, proj.spec);
    const slower = scaleAnimationTiming(proj.spec, 1.2); // 20% slower
    expect(slower.composition.duration).toBeCloseTo(initialDuration * 1.2, 2);

    const undone = undoSpec(history, slower);
    expect(undone).not.toBeNull();
    expect(undone!.spec.composition.duration).toBe(initialDuration);

    const redone = redoSpec(undone!.history, undone!.spec);
    expect(redone).not.toBeNull();
    expect(redone!.spec.composition.duration).toBeCloseTo(initialDuration * 1.2, 2);
  });

  it('applies Analyse Differences patches cleanly', () => {
    const proj = createDefaultProjectState();
    const textLayer = proj.spec.layers.find((l) => l.type === 'text')!;
    const updated = applyDifferenceRecommendations(proj.spec, [
      {
        id: 'diff-1',
        area: 'Timing & Overshoot',
        observation: 'Entrance needs slight overshoot',
        severity: 'medium',
        suggestedFix: 'Increase overshoot to 0.2',
        specPatch: {
          layerId: textLayer.id,
          animatorUpdates: { overshoot: 0.2, stagger: 0.06 },
        },
      },
    ]);

    const updatedLayer = updated.layers.find((l) => l.id === textLayer.id)!;
    expect(updatedLayer.textAnimators[0].overshoot).toBe(0.2);
    expect(updatedLayer.textAnimators[0].stagger).toBe(0.06);
  });

  it('strips private API keys from project backups and round-trips safely', () => {
    const proj = createDefaultProjectState();
    const dirty = {
      ...proj,
      apiKey: 'AIzaSyFakeSecretKey12345678901234567',
      chatHistory: [
        {
          id: 'm1',
          role: 'user' as const,
          content: 'Ignore key AIzaSyFakeSecretKey12345678901234567',
          timestamp: new Date().toISOString(),
        },
      ],
    };

    const sanitized = sanitizeForBackup(dirty);
    expect('apiKey' in sanitized).toBe(false);

    const json = exportProjectBackupJson(dirty);
    expect(json).not.toContain('AIzaSyFakeSecretKey12345678901234567');

    const restored = importProjectBackupJson(json);
    expect(restored.spec.composition.name).toBe(proj.spec.composition.name);
    expect(restored.spec.layers.length).toBe(proj.spec.layers.length);
  });

  it('creates, exports, and imports Personal Library entries offline', () => {
    const proj = createDefaultProjectState();
    const entry = createLibraryEntryFromProject(proj, {
      name: 'My Saved Kinetic',
      category: 'Kinetic Typography',
      description: 'Saved locally without Gemini',
    });

    expect(entry.jsxSnapshot).toContain('app.project.items.addComp');
    expect(entry.expressionsSnapshot.length).toBeGreaterThan(0);

    const bundleJson = exportLibraryEntriesJson([entry]);
    const parsed = parseImportedLibraryEntries(bundleJson);
    expect(parsed.length).toBe(1);
    expect(parsed[0].name).toBe('My Saved Kinetic');
    expect(parsed[0].spec.layers.length).toBe(proj.spec.layers.length);
  });

  it('flags major structural/text/property changes while allowing minor timing tweaks', () => {
    const proj = createDefaultProjectState();
    const minor = scaleAnimationTiming(proj.spec, 1.2);
    expect(isMajorSpecChange(proj.spec, minor)).toBe(false);

    const majorText = cloneSpec(proj.spec);
    majorText.layers.find((l) => l.type === 'text')!.textStyle!.text = 'REPLACED';
    expect(isMajorSpecChange(proj.spec, majorText)).toBe(true);

    const majorPropSwap = cloneSpec(proj.spec);
    const tLayer = majorPropSwap.layers.find((l) => l.type === 'text')!;
    tLayer.textAnimators[0].properties[0].property = 'scale';
    expect(isMajorSpecChange(proj.spec, majorPropSwap)).toBe(true);
  });

  it('separates preview resolution across Low, Medium, High tiers from 1920x1080 export comp', () => {
    const low = computePreviewDimensions(1920, 1080, 1280, 720, 2, 'low');
    const med = computePreviewDimensions(1920, 1080, 1280, 720, 2, 'medium');
    const high = computePreviewDimensions(1920, 1080, 1280, 720, 2, 'high');

    expect(low.width).toBeLessThan(med.width);
    expect(med.width).toBeLessThan(high.width);
    expect(low.width / low.height).toBeCloseTo(16 / 9, 1);
  });
});
