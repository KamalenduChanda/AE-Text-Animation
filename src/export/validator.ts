import type {
  AnimationSpec,
  ExportValidationIssue,
  ExportValidationResult,
  GeneratedExpression,
} from '../types/animation';

const STANDARD_SYSTEM_FONTS = new Set([
  'arial',
  'helvetica',
  'helvetica neue',
  'times new roman',
  'georgia',
  'verdana',
  'courier new',
  'impact',
  'trebuchet ms',
  'tahoma',
  'segoe ui',
  'myriad pro',
]);

interface LexicalScanResult {
  balanced: boolean;
  errorMessage?: string;
  strippedCode: string; // code with strings & comments blanked out
}

/**
 * Scans JS / ExtendScript code respecting single/double strings, line comments, and block comments.
 */
export function scanJsLexicalSyntax(code: string): LexicalScanResult {
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closingToOpen: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;
  let line = 1;
  const strippedChars: string[] = [];

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1] ?? '';

    if (ch === '\n') {
      line++;
      if (inLineComment) inLineComment = false;
      strippedChars.push('\n');
      continue;
    }

    if (inLineComment) {
      strippedChars.push(' ');
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        strippedChars.push(' ', ' ');
        i++;
      } else {
        strippedChars.push(' ');
      }
      continue;
    }

    if (inSingle) {
      strippedChars.push(' ');
      if (ch === '\\') {
        i++;
        strippedChars.push(' ');
        continue;
      }
      if (ch === "'") inSingle = false;
      continue;
    }

    if (inDouble) {
      strippedChars.push(' ');
      if (ch === '\\') {
        i++;
        strippedChars.push(' ');
        continue;
      }
      if (ch === '"') inDouble = false;
      continue;
    }

    if (inBacktick) {
      strippedChars.push(' ');
      if (ch === '\\') {
        i++;
        strippedChars.push(' ');
        continue;
      }
      if (ch === '`') inBacktick = false;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      strippedChars.push(' ', ' ');
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      strippedChars.push(' ', ' ');
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      strippedChars.push(' ');
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      strippedChars.push(' ');
      continue;
    }
    if (ch === '`') {
      inBacktick = true;
      strippedChars.push('`');
      continue;
    }

    strippedChars.push(ch);

    if (pairs[ch]) {
      stack.push({ ch, line });
    } else if (closingToOpen[ch]) {
      const top = stack.pop();
      if (!top || top.ch !== closingToOpen[ch]) {
        return {
          balanced: false,
          errorMessage: `Unexpected '${ch}' at line ${line}.`,
          strippedCode: strippedChars.join(''),
        };
      }
    }
  }

  if (inSingle || inDouble || inBacktick) {
    return {
      balanced: false,
      errorMessage: 'Unterminated string literal detected.',
      strippedCode: strippedChars.join(''),
    };
  }
  if (inBlockComment) {
    return {
      balanced: false,
      errorMessage: 'Unterminated block comment (/* ... */).',
      strippedCode: strippedChars.join(''),
    };
  }
  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    return {
      balanced: false,
      errorMessage: `Unclosed '${unclosed.ch}' opened at line ${unclosed.line}.`,
      strippedCode: strippedChars.join(''),
    };
  }

  return {
    balanced: true,
    strippedCode: strippedChars.join(''),
  };
}

export function validateJsxSyntax(jsxCode: string): ExportValidationIssue[] {
  const issues: ExportValidationIssue[] = [];
  if (!jsxCode || jsxCode.trim().length < 20) {
    issues.push({
      id: 'jsx-empty',
      severity: 'error',
      category: 'syntax',
      message: 'Generated JSX script is empty.',
    });
    return issues;
  }

  const scan = scanJsLexicalSyntax(jsxCode);
  if (!scan.balanced) {
    issues.push({
      id: 'jsx-delimiters',
      severity: 'error',
      category: 'syntax',
      message: `ExtendScript syntax error: ${scan.errorMessage}`,
    });
  }

  // ExtendScript is ES3: detect forbidden ES6+ tokens outside strings/comments
  if (/\b(const|let|class|import|export)\b/.test(scan.strippedCode)) {
    issues.push({
      id: 'jsx-es6-keyword',
      severity: 'error',
      category: 'syntax',
      message: 'ExtendScript ES3 compatibility violation: found ES6 keyword (const/let/class).',
    });
  }
  if (/=>/.test(scan.strippedCode) || scan.strippedCode.includes('`')) {
    issues.push({
      id: 'jsx-es6-arrow',
      severity: 'error',
      category: 'syntax',
      message: 'ExtendScript ES3 compatibility violation: arrow function or template literal found.',
    });
  }

  if (!jsxCode.includes('app.project.items.addComp')) {
    issues.push({
      id: 'jsx-no-comp',
      severity: 'error',
      category: 'syntax',
      message: 'Missing After Effects composition creation call (addComp).',
    });
  }
  if (!jsxCode.includes('app.beginUndoGroup') || !jsxCode.includes('app.endUndoGroup')) {
    issues.push({
      id: 'jsx-no-undo',
      severity: 'warning',
      category: 'compatibility',
      message: 'Missing beginUndoGroup/endUndoGroup wrapper.',
    });
  }

  return issues;
}

export function validateExpressionSyntax(
  expr: GeneratedExpression
): ExportValidationIssue[] {
  const issues: ExportValidationIssue[] = [];
  if (!expr.code || expr.code.trim().length === 0) {
    issues.push({
      id: `expr-empty-${expr.id}`,
      severity: 'error',
      category: 'syntax',
      message: `Empty expression for ${expr.layerName} > ${expr.propertyName}.`,
    });
    return issues;
  }

  const scan = scanJsLexicalSyntax(expr.code);
  if (!scan.balanced) {
    issues.push({
      id: `expr-syntax-${expr.id}`,
      severity: 'error',
      category: 'syntax',
      message: `Expression syntax error in ${expr.layerName} (${expr.propertyName}): ${scan.errorMessage}`,
    });
  }

  if (/\b(window|document|requestAnimationFrame|console\.log)\b/.test(scan.strippedCode)) {
    issues.push({
      id: `expr-dom-${expr.id}`,
      severity: 'error',
      category: 'syntax',
      message: `Expression for ${expr.layerName} (${expr.propertyName}) references unsupported browser DOM globals.`,
    });
  }

  return issues;
}

export function validateExport(
  spec: AnimationSpec,
  jsxCode: string,
  expressions: GeneratedExpression[]
): ExportValidationResult {
  const issues: ExportValidationIssue[] = [];

  // 1. Validate JSX syntax
  issues.push(...validateJsxSyntax(jsxCode));

  // 2. Validate Expressions & verify layer/property references
  const layerIds = new Set(spec.layers.map((l) => l.id));
  for (const expr of expressions) {
    if (!layerIds.has(expr.layerId)) {
      issues.push({
        id: `ref-missing-${expr.id}`,
        severity: 'error',
        category: 'property',
        message: `Expression references missing layer "${expr.layerName}" (${expr.layerId}).`,
      });
    }
    issues.push(...validateExpressionSyntax(expr));
  }

  if (spec.layers.length === 0) {
    issues.push({
      id: 'no-layers',
      severity: 'error',
      category: 'property',
      message: 'Composition has no layers to export.',
    });
  }

  // 3. Font verification
  const checkedFontsMap = new Map<string, 'standard' | 'install-recommended'>();
  for (const layer of spec.layers) {
    if (layer.type !== 'text' || !layer.textStyle) continue;
    const fam = layer.textStyle.fontFamily.trim();
    const isStd = STANDARD_SYSTEM_FONTS.has(fam.toLowerCase());
    if (!checkedFontsMap.has(fam)) {
      checkedFontsMap.set(fam, isStd ? 'standard' : 'install-recommended');
      if (!isStd) {
        issues.push({
          id: `font-${fam}`,
          severity: 'warning',
          category: 'font',
          message: `Font "${fam}" (layer "${layer.name}") is a web/custom font.`,
          detail:
            'After Effects requires this font to be installed on your OS or synced via Adobe Fonts; otherwise AE will fall back to its default font.',
        });
      }
    }
  }

  // 4. Effects & feature compatibility audit
  const checkedEffects: ExportValidationResult['checkedEffects'] = [];

  for (const layer of spec.layers) {
    if (layer.blendMode !== 'normal') {
      issues.push({
        id: `blend-${layer.id}`,
        severity: 'warning',
        category: 'compatibility',
        message: `Layer "${layer.name}" uses blend mode "${layer.blendMode}".`,
        detail:
          'Verify layer Blending Mode in AE timeline (Modes column) after running JSX; script creates the layer with normal blend unless manually switched.',
      });
    }

    for (const fx of layer.effects) {
      if (!fx.enabled) continue;
      if (fx.type === 'gaussianBlur' || fx.type === 'dropShadow' || fx.type === 'motionBlur') {
        checkedEffects.push({
          effectType: fx.type,
          layerName: layer.name,
          status: 'supported',
          note: `Native AE support (${
            fx.type === 'gaussianBlur'
              ? 'ADBE Gaussian Blur 2'
              : fx.type === 'dropShadow'
                ? 'ADBE Drop Shadow'
                : 'Layer Motion Blur'
          }).`,
        });
      } else if (fx.type === 'glow' || fx.type === 'lightSweep' || fx.type === 'echoTrail' || fx.type === 'pixelate' || fx.type === 'waveDistort' || fx.type === 'posterizeTime') {
        const aeMap: Record<string, string> = {
          glow: 'ADBE Glo2',
          lightSweep: 'CC Light Sweep',
          echoTrail: 'ADBE Echo',
          pixelate: 'ADBE Mosaic',
          waveDistort: 'ADBE Wave Warp',
          posterizeTime: 'ADBE Posterize Time',
        };
        const aeName = aeMap[fx.type];
        checkedEffects.push({
          effectType: fx.type,
          layerName: layer.name,
          status: fx.type === 'posterizeTime' ? 'supported' : 'approximated',
          note: `Maps to AE "${aeName}"; adjust fine timing/radius inside After Effects Effect Controls.`,
        });
        if (fx.type !== 'posterizeTime') {
          issues.push({
            id: `fx-approx-${fx.id}`,
            severity: 'warning',
            category: 'effect',
            message: `Effect "${fx.type}" on "${layer.name}" is approximated via AE "${aeName}".`,
            detail: `Fine-tune "${aeName}" parameters inside After Effects to match the Canvas preview.`,
          });
        }
      } else {
        checkedEffects.push({
          effectType: fx.type,
          layerName: layer.name,
          status: 'unsupported',
          note: `Procedural Canvas effect "${fx.type}" exports full layer geometry, while its visual overlay requires manual setup or plugins in AE.`,
        });
        issues.push({
          id: `fx-proc-${fx.id}`,
          severity: 'warning',
          category: 'effect',
          message: `Effect "${fx.type}" on "${layer.name}" is Canvas-procedural and not auto-built in AE.`,
          detail: 'Use Stock Video Export for pixel-exact output, or recreate this pass with AE masks/third-party plugins.',
        });
      }
    }

    if (layer.revealMask && layer.revealMask.type !== 'none') {
      issues.push({
        id: `mask-${layer.id}`,
        severity: 'warning',
        category: 'compatibility',
        message: `Layer "${layer.name}" uses "${layer.revealMask.type}" reveal matte in Canvas.`,
        detail: 'Add a Track Matte or Mask keyframe in After Effects to reproduce this reveal edge.',
      });
    }

    // Check animator features with subtle AE behavior notes
    for (const anim of layer.textAnimators) {
      if (!anim.enabled) continue;
      if (anim.textRevealMode && anim.textRevealMode !== 'none') {
        issues.push({
          id: `anim-reveal-${anim.id}`,
          severity: 'warning',
          category: 'compatibility',
          message: `Animator "${anim.name}" uses procedural text mode "${anim.textRevealMode}".`,
          detail: 'In After Effects, drive Source Text with an expression or export crisp Stock Video directly.',
        });
      }
      if (anim.target === 'whole' && anim.properties.length > 0) {
        issues.push({
          id: `anim-whole-${anim.id}`,
          severity: 'warning',
          category: 'compatibility',
          message: `Animator "${anim.name}" on "${layer.name}" targets "whole" layer via Text Animator.`,
          detail:
            'In After Effects, Expression Selector uses Lines mode for whole-block timing; multi-line text will stagger by line unless you keep a single line.',
        });
      }
      if (anim.properties.some((p) => p.property === 'blur')) {
        issues.push({
          id: `anim-blur-${anim.id}`,
          severity: 'warning',
          category: 'effect',
          message: `Animator "${anim.name}" animates per-unit Text Blur.`,
          detail: 'AE Text Blur renders slightly sharper than Canvas 2D Gaussian blur; verify softness in AE.',
        });
      }
    }
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  const valid = errors.length === 0;
  const fullyCompatible = errors.length === 0 && warnings.length === 0;
  const statusLabel: ExportValidationResult['statusLabel'] = !valid
    ? 'Validation Errors'
    : fullyCompatible
      ? 'Verified Compatible'
      : 'Compatible with Warnings';

  return {
    valid,
    fullyCompatible,
    statusLabel,
    issues,
    checkedFonts: Array.from(checkedFontsMap.entries()).map(([fontFamily, status]) => ({
      fontFamily,
      status,
    })),
    checkedEffects,
  };
}
