import { describe, expect, it } from 'vitest';
import {
  ALL_STYLE_PRESETS,
  STYLE_CATEGORIES,
} from '../src/engine/presets';
import { evaluateSpecAtTime } from '../src/engine/evaluator';
import { generateJSX } from '../src/export/jsxGenerator';
import { generateAllExpressions } from '../src/export/expressionGenerator';
import { validateExport } from '../src/export/validator';
import {
  loadFavoriteStyleIds,
  saveFavoriteStyleIds,
  toggleFavoriteStyleId,
} from '../src/storage/favoriteStorage';

describe('102 Modern Text Animation Styles Catalog', () => {
  it('defines all 102 uniquely numbered styles across all 11 categories', () => {
    expect(ALL_STYLE_PRESETS).toHaveLength(102);
    expect(STYLE_CATEGORIES).toHaveLength(11);

    const seenIds = new Set<string>();
    const seenNumbers = new Set<number>();

    for (let i = 0; i < ALL_STYLE_PRESETS.length; i++) {
      const style = ALL_STYLE_PRESETS[i];
      expect(style.number).toBe(i + 1);
      expect(seenIds.has(style.id)).toBe(false);
      expect(seenNumbers.has(style.number)).toBe(false);
      seenIds.add(style.id);
      seenNumbers.add(style.number);
      expect(STYLE_CATEGORIES as readonly string[]).toContain(style.category);
      expect(style.spec.layers.some((l) => l.type === 'text')).toBe(true);
    }
  });

  it('evaluates every single style cleanly across t=0, midpoint, and end and generates valid ES3 JSX + honest validation', () => {
    for (const preset of ALL_STYLE_PRESETS) {
      const dur = preset.spec.composition.duration;
      const samples = [0, dur * 0.35, dur * 0.75, dur];

      for (const t of samples) {
        const frame = evaluateSpecAtTime(preset.spec, t);
        expect(frame.layers.length).toBeGreaterThan(0);
        for (const layer of frame.layers) {
          expect(Number.isFinite(layer.x)).toBe(true);
          expect(Number.isFinite(layer.y)).toBe(true);
          expect(Number.isFinite(layer.scaleX)).toBe(true);
          expect(Number.isFinite(layer.scaleY)).toBe(true);
          expect(Number.isFinite(layer.opacity)).toBe(true);
          for (const unit of layer.units) {
            expect(Number.isFinite(unit.xOffset)).toBe(true);
            expect(Number.isFinite(unit.yOffset)).toBe(true);
            expect(Number.isFinite(unit.scale)).toBe(true);
            expect(Number.isFinite(unit.scaleX)).toBe(true);
            expect(Number.isFinite(unit.scaleY)).toBe(true);
            expect(Number.isFinite(unit.skewX)).toBe(true);
            expect(Number.isFinite(unit.rotation)).toBe(true);
            expect(Number.isFinite(unit.opacity)).toBe(true);
          }
        }
      }

      const jsx = generateJSX(preset.spec);
      const exprs = generateAllExpressions(preset.spec);
      const validation = validateExport(preset.spec, jsx, exprs);

      expect(jsx).toContain('app.project.items.addComp');
      expect(jsx).not.toMatch(/\b(const|let)\s+/);
      expect(exprs.length).toBeGreaterThan(0);
      expect(validation.valid).toBe(true);
    }
  });

  it('evaluates specialized reveal modes, posterizeTime, skewX, fontWeight, and honest warnings', () => {
    // #5 Variable Font Weight Morph
    const weightStyle = ALL_STYLE_PRESETS[4];
    const wStart = evaluateSpecAtTime(weightStyle.spec, 0.05).layers[0];
    const wEnd = evaluateSpecAtTime(weightStyle.spec, 2.5).layers[0];
    const nonWsStart = wStart.units.find((u) => !u.isWhitespace)!;
    const nonWsEnd = wEnd.units.find((u) => !u.isWhitespace)!;
    expect(nonWsStart.fontWeight).toBeLessThan(300);
    expect(nonWsEnd.fontWeight).toBeGreaterThan(800);

    // #24 Terminal Typewriter + Cursor
    const typeStyle = ALL_STYLE_PRESETS[23];
    const typeMid = evaluateSpecAtTime(typeStyle.spec, 1.0).layers[0];
    expect(typeMid.units.some((u) => u.opacity === 0)).toBe(true);
    expect(typeMid.units.some((u) => u.opacity > 0)).toBe(true);

    // #28 Live Data Counter
    const counterStyle = ALL_STYLE_PRESETS[27];
    const countStart = evaluateSpecAtTime(counterStyle.spec, 0.25).layers[0];
    const countEnd = evaluateSpecAtTime(counterStyle.spec, 2.5).layers[0];
    const strStart = countStart.units.map((u) => u.text).join('');
    const strEnd = countEnd.units.map((u) => u.text).join('');
    expect(strStart).not.toBe(strEnd);
    expect(strEnd).toContain('1,240');

    // #66 Posterized Low-FPS Step quantizes effectiveTime
    const postStyle = ALL_STYLE_PRESETS[65];
    const p1 = evaluateSpecAtTime(postStyle.spec, 0.61).layers[0];
    const p2 = evaluateSpecAtTime(postStyle.spec, 0.72).layers[0];
    expect(p1.effectiveTime).toBe(p2.effectiveTime);

    // #69 Diagonal Shear Slam includes skewX in JSX + validator checks procedural styles honestly
    const shearStyle = ALL_STYLE_PRESETS[68];
    const shearJsx = generateJSX(shearStyle.spec);
    expect(shearJsx).toContain('ADBE Text Skew');

    const rgbStyle = ALL_STYLE_PRESETS[21];
    const rgbVal = validateExport(
      rgbStyle.spec,
      generateJSX(rgbStyle.spec),
      generateAllExpressions(rgbStyle.spec)
    );
    expect(rgbVal.fullyCompatible).toBe(false);
    expect(rgbVal.checkedEffects.some((e) => e.effectType === 'rgbSplit' && e.status === 'unsupported')).toBe(true);
  });

  it('toggles and persists favorite style IDs cleanly without duplicates', () => {
    saveFavoriteStyleIds([]);
    let favs = toggleFavoriteStyleId([], 'style-021');
    expect(favs).toEqual(['style-021']);

    favs = toggleFavoriteStyleId(favs, 'style-045');
    expect(favs).toEqual(['style-045', 'style-021']);

    favs = toggleFavoriteStyleId(favs, 'style-021');
    expect(favs).toEqual(['style-045']);
    expect(loadFavoriteStyleIds()).toEqual(['style-045']);
  });
});
