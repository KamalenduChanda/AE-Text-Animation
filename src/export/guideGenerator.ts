import type { AnimationSpec, ExportValidationResult } from '../types/animation';

export interface ContextualInstallationGuide {
  jsxSteps: Array<{ step: number; title: string; detail: string }>;
  expressionSteps: Array<{ step: number; title: string; detail: string }>;
  troubleshootingNotes: Array<{ issue: string; resolution: string }>;
}

export function generateContextualGuide(
  spec: AnimationSpec,
  validation?: ExportValidationResult
): ContextualInstallationGuide {
  const compName = spec.composition.name;
  const primaryLayer =
    spec.layers.find((l) => l.type === 'text') ?? spec.layers[0];
  const layerName = primaryLayer?.name ?? 'Hero Title';
  const primaryAnimator = primaryLayer?.textAnimators?.[0];

  const hasAnimator = Boolean(primaryAnimator);
  const animatorName = primaryAnimator?.name ?? 'Animator 1';
  const targetLabel =
    primaryAnimator?.target === 'character'
      ? 'Characters (or Characters Excluding Spaces)'
      : primaryAnimator?.target === 'word'
        ? 'Words'
        : primaryAnimator?.target === 'line'
          ? 'Lines'
          : 'Words / Lines';

  const fontsList = Array.from(
    new Set(
      spec.layers
        .filter((l) => l.type === 'text' && l.textStyle)
        .map((l) => l.textStyle!.fontFamily)
    )
  );

  const jsxSteps = [
    {
      step: 1,
      title: `Download ${compName}.jsx`,
      detail: `Use the "Download .jsx Script" button above after validation passes. Save it to an easily accessible folder (for example Documents/AfterEffectsScripts).`,
    },
    {
      step: 2,
      title: 'Open Adobe After Effects',
      detail: `Launch After Effects (CC 2019 or newer recommended). Open an existing project or create a blank project—the script will automatically create composition "${compName}" (${spec.composition.width}x${spec.composition.height} at ${spec.composition.fps} fps, ${spec.composition.duration}s).`,
    },
    {
      step: 3,
      title: 'Select File > Scripts > Run Script File...',
      detail: `In the top menu bar, choose File > Scripts > Run Script File... (do not double-click the .jsx outside After Effects, which may open a code editor).`,
    },
    {
      step: 4,
      title: `Select ${compName}.jsx`,
      detail: `Browse to your downloaded .jsx file and click Open. The script executes inside a single Undo group ("MotionCraft: ${compName}"), so you can press Ctrl+Z (Windows) / Cmd+Z (Mac) to undo the entire import cleanly.`,
    },
    {
      step: 5,
      title: 'Follow Any Prompts & Inspect the Generated Composition',
      detail: `If any fonts (${fontsList.join(', ') || 'none'}) are missing on your workstation, an alert dialog lists them so you can install or substitute them. Inspect all ${spec.layers.length} generated layer(s), keyframes, and Text Animators directly in the timeline.`,
    },
  ];

  const expressionSteps = [
    {
      step: 1,
      title: `Select Layer "${layerName}"`,
      detail: `In your After Effects composition timeline, click the target layer "${layerName}"${
        spec.layers.length > 1
          ? ` (or choose any of the ${spec.layers.length} layers listed in the Expressions tab)`
          : ''
      }.`,
    },
    {
      step: 2,
      title: 'Reveal the Target Property',
      detail: hasAnimator
        ? `Press P (Position), S (Scale), R (Rotation), or T (Opacity) for Transform expressions, or expand Text > ${animatorName} > Expression Selector 1 > Amount for per-${primaryAnimator?.target ?? 'unit'} stagger.`
        : `Press P (Position), S (Scale), R (Rotation), or T (Opacity) to reveal transform properties, or twirl open Text > Source Text.`,
    },
    {
      step: 3,
      title: 'Enable the Expression (Alt-Click Stopwatch on Windows)',
      detail: `Hold Alt and click the stopwatch icon next to the property name on Windows (Option-click on macOS). The property value turns red and an expression editor box opens in the timeline.`,
    },
    {
      step: 4,
      title: 'Paste the Generated Expression Code',
      detail: `Click Copy on the matching expression card in the Expressions tab, paste it into the AE expression editor box (Ctrl+V / Cmd+V), and click outside the box to evaluate.`,
    },
    {
      step: 5,
      title: 'Customize Parameters Directly at the Top of the Snippet',
      detail: `Adjust variables such as startTime, endTime, stagger, delay, overshootAmt, or key arrays at the top of the pasted expression—or link them to Slider Controls for artist-friendly keyframes.`,
    },
  ];

  const troubleshootingNotes: Array<{ issue: string; resolution: string }> = [
    {
      issue: 'Expression error mentioning "SyntaxError" or "evalCurve"',
      resolution:
        'Open File > Project Settings > Expressions and verify Expression Engine is set to "JavaScript" (all generated expressions also avoid ES6 syntax so Legacy ExtendScript works, but JavaScript mode is faster and recommended in AE CC 2019+).',
    },
    {
      issue: `Stagger timing applies to whole text instead of ${targetLabel}`,
      resolution: `Expand Text > ${animatorName} > Expression Selector 1 and verify "Based On" is set to ${targetLabel}.`,
    },
    {
      issue: `Missing font warning (${fontsList.join(', ') || 'custom fonts'})`,
      resolution:
        'After Effects requires fonts to be installed locally on your OS (or activated via Adobe Fonts) using their exact PostScript family/weight before running the JSX script.',
    },
    {
      issue: 'Glow or Gaussian Blur differs slightly from browser preview',
      resolution:
        'Browser Canvas 2D blur/glow uses CSS/Canvas pixel radii while AE uses ADBE Gaussian Blur 2 and ADBE Glo2. Fine-tune Glow Radius / Intensity or Blur Repeat Edge Pixels inside Effect Controls.',
    },
  ];

  if (validation && !validation.fullyCompatible) {
    troubleshootingNotes.unshift({
      issue: 'Compatibility warnings detected in current export',
      resolution: `Review the ${validation.issues.length} validation warning(s) above before running in After Effects.`,
    });
  }

  return {
    jsxSteps,
    expressionSteps,
    troubleshootingNotes,
  };
}
