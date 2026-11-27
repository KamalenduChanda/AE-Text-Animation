import { describe, expect, it } from 'vitest';
import { BUILT_IN_PRESETS, cloneSpec } from '../src/engine/presets';
import { generateJSX } from '../src/export/jsxGenerator';
import { generateAllExpressions } from '../src/export/expressionGenerator';
import { generateContextualGuide } from '../src/export/guideGenerator';
import {
  validateExport,
  validateExpressionSyntax,
  validateJsxSyntax,
} from '../src/export/validator';

describe('Universal Export System & Validation', () => {
  it('generates live JSX, all AE Expressions, and contextual Guide from canonical spec', () => {
    const spec = cloneSpec(BUILT_IN_PRESETS[0].spec);
    // Modify text content to verify exports reflect the latest edit immediately
    const textLayer = spec.layers.find((l) => l.type === 'text')!;
    textLayer.textStyle!.text = 'UPDATED HEADLINE';

    const jsx = generateJSX(spec);
    const expressions = generateAllExpressions(spec);
    const validation = validateExport(spec, jsx, expressions);
    const guide = generateContextualGuide(spec, validation);

    expect(jsx).toContain('UPDATED HEADLINE');
    expect(jsx).toContain('app.project.items.addComp');
    expect(jsx).toContain('ADBE Text Expressible Selector');
    expect(jsx).not.toMatch(/\b(const|let)\s+/); // Strict ES3 ExtendScript!

    const propNames = expressions.map((e) => e.propertyName);
    expect(propNames).toContain('Source Text');
    expect(propNames).toContain('Position');
    expect(propNames).toContain('Scale');
    expect(propNames).toContain('Rotation');
    expect(propNames).toContain('Opacity');
    expect(propNames).toContain('Tracking');
    expect(propNames).toContain('Text Animator');
    expect(propNames).toContain('Expression Selector');

    expect(validation.valid).toBe(true);
    // Montserrat + Glow + Text Blur trigger honest compatibility warnings -> never falsely claim full compatibility!
    expect(validation.fullyCompatible).toBe(false);
    expect(validation.statusLabel).toBe('Compatible with Warnings');
    expect(guide.jsxSteps.length).toBe(5);
    expect(guide.expressionSteps.length).toBe(5);
    expect(guide.expressionSteps[2].detail).toContain('Alt');
  });

  it('reports Verified Compatible only when zero errors and zero warnings exist', () => {
    const spec = cloneSpec(BUILT_IN_PRESETS[0].spec);
    spec.layers = spec.layers.filter((l) => l.type === 'text');
    const layer = spec.layers[0];
    layer.textStyle!.fontFamily = 'Arial';
    layer.effects = [];
    layer.textAnimators = [
      {
        ...layer.textAnimators[0],
        properties: layer.textAnimators[0].properties.filter(
          (p) => p.property !== 'blur'
        ),
      },
    ];

    const jsx = generateJSX(spec);
    const expressions = generateAllExpressions(spec);
    const validation = validateExport(spec, jsx, expressions);

    expect(validation.valid).toBe(true);
    expect(validation.fullyCompatible).toBe(true);
    expect(validation.statusLabel).toBe('Verified Compatible');
  });

  it('catches JSX ES6 violations and syntax errors', () => {
    const badJsx = `const x = () => { app.project.items.addComp("A", 1920, 1080, 1, 4, 60);`;
    const issues = validateJsxSyntax(badJsx);
    expect(issues.some((i) => i.severity === 'error')).toBe(true);
    expect(issues.some((i) => i.message.includes('Unclosed'))).toBe(true);
    expect(issues.some((i) => i.message.includes('ES3'))).toBe(true);
  });

  it('catches invalid browser globals and syntax errors in AE expressions', () => {
    const issues = validateExpressionSyntax({
      id: 'bad-1',
      layerId: 'l1',
      layerName: 'Title',
      propertyName: 'Position',
      aePropertyPath: 'Title > Transform > Position',
      code: 'window.location.href + (10;',
      notes: '',
      parameters: [],
    });
    expect(issues.length).toBeGreaterThanOrEqual(2);
    expect(issues.every((i) => i.severity === 'error')).toBe(true);
  });
});
