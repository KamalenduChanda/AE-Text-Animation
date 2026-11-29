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

  it('executes generated JSX cleanly against strict After Effects ExtendScript API semantics', () => {
    const alerts: string[] = [];
    const makeProp = (valueType: string) => {
      const keys: Array<{ t: number; v: unknown }> = [];
      return {
        propertyValueType: valueType,
        numKeys: 0,
        expression: '',
        setValue: () => {},
        setValueAtTime(t: number, v: unknown) {
          keys.push({ t, v });
          this.numKeys = keys.length;
        },
        setTemporalEaseAtKey(_idx: number, ein: unknown[], eout: unknown[]) {
          if (valueType === 'ThreeD' && (ein.length !== 3 || eout.length !== 3)) {
            throw new Error(`Expected 3 ease values for Scale, got ${ein.length}`);
          }
        },
      };
    };

    const makeLayer = () => {
      let locked = false;
      const assertUnlocked = () => {
        if (locked) throw new Error('Cannot modify a locked layer');
      };
      const fxParade = {
        addProperty(matchName: string) {
          assertUnlocked();
          return {
            property: (sub: string) => makeProp(sub.includes('0001') ? 'TwoD' : 'OneD'),
            matchName,
          };
        },
      };
      const makeSelectorGroup = () => ({
        addProperty(mn: string) {
          if (mn !== 'ADBE Text Expressible Selector') {
            throw new Error(`Unexpected selector: ${mn}`);
          }
          return {
            property(sub: string) {
              if (sub === 'ADBE Text Expressible Based On') {
                throw new Error('Removed invalid matchName ADBE Text Expressible Based On');
              }
              if (sub === 'ADBE Text Range Type2' || sub === 'ADBE Text Expressible Amount') {
                return makeProp('OneD');
              }
              return null;
            },
          };
        },
      });
      const animPropsGroup = {
        addProperty: () => makeProp('ThreeD'),
      };
      const animatorsGroup = {
        addProperty: () => ({
          name: '',
          enabled: true,
          property(sub: string) {
            if (sub === 'ADBE Text Animator Properties') return animPropsGroup;
            if (sub === 'ADBE Text Selectors') return makeSelectorGroup();
            return null;
          },
        }),
      };
      const textDoc = {
        fontSize: 60,
        fillColor: [1, 1, 1],
        applyFill: true,
        applyStroke: false,
        strokeColor: [0, 0, 0],
        strokeWidth: 0,
        justification: 0,
        tracking: 0,
        leading: 60,
        font: 'Arial',
      };
      const sourceTextProp = {
        value: textDoc,
        setValue: () => assertUnlocked(),
      };
      return {
        name: '',
        enabled: true,
        inPoint: 0,
        outPoint: 4,
        motionBlur: false,
        get locked() {
          return locked;
        },
        set locked(v: boolean) {
          locked = v;
        },
        sourceRectAtTime: () => ({ left: -100, top: -30, width: 200, height: 60 }),
        property(name: string) {
          if (name === 'ADBE Effect Parade') return fxParade;
          if (name === 'ADBE Text Properties') {
            return {
              property: (p: string) =>
                p === 'ADBE Text Animators' ? animatorsGroup : null,
            };
          }
          if (name === 'Source Text') return sourceTextProp;
          if (name === 'Scale') return makeProp('ThreeD');
          if (name === 'Position' || name === 'Anchor Point') return makeProp('ThreeD_SPATIAL');
          if (name === 'ADBE Root Vectors Group') {
            return {
              addProperty: () => ({
                property: () => ({
                  addProperty: () => ({ property: () => makeProp('TwoD') }),
                }),
              }),
            };
          }
          return makeProp('OneD');
        },
      };
    };

    const mockComp = {
      bgColor: [0, 0, 0],
      motionBlur: false,
      openInViewer: () => {},
      layers: {
        addSolid: () => makeLayer(),
        addText: () => makeLayer(),
        addShape: () => makeLayer(),
      },
    };
    const mockApp = {
      project: { items: { addComp: () => mockComp } },
      newProject: () => {},
      beginUndoGroup: () => {},
      endUndoGroup: () => {},
    };
    const mockGlobals = {
      app: mockApp,
      alert: (msg: string) => alerts.push(msg),
      ParagraphJustification: { LEFT_JUSTIFY: 0, RIGHT_JUSTIFY: 1, CENTER_JUSTIFY: 2 },
      PropertyValueType: { ThreeD: 'ThreeD', TwoD: 'TwoD', ThreeD_SPATIAL: 'ThreeD_SPATIAL' },
      KeyframeEase: function (_spd: number, _inf: number) {},
    };

    const jsx = generateJSX(BUILT_IN_PRESETS[0].spec);
    expect(jsx).not.toContain('ADBE Text Expressible Based On');
    expect(jsx).toContain('ADBE Text Range Type2');

    const fn = new Function(...Object.keys(mockGlobals), jsx);
    fn(...Object.values(mockGlobals));
    expect(alerts).toEqual([]);
  });
});
