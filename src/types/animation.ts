export type EasingType =
  | 'linear'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'cubicBezier'
  | 'overshoot'
  | 'spring';

export interface EasingSpec {
  type: EasingType;
  bezier?: [number, number, number, number];
  overshoot?: number; // 0..1.5 (e.g. 0.25 = 25% overshoot)
  damping?: number; // 0.1..2.0 for spring
  frequency?: number; // Hz for spring
}

export type AnimatableProperty =
  | 'positionX'
  | 'positionY'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'opacity'
  | 'tracking'
  | 'blur';

export type AnimatorTarget = 'character' | 'word' | 'line' | 'whole';
export type AnimatorOrder = 'forward' | 'reverse' | 'centerOut' | 'random';

export type AnimatorPropertyKey =
  | 'positionX'
  | 'positionY'
  | 'scale'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'skewX'
  | 'opacity'
  | 'blur'
  | 'tracking'
  | 'fontWeight';

export type TextRevealMode =
  | 'none'
  | 'typewriterCursor'
  | 'cipherScramble'
  | 'odometerRoll'
  | 'counterRoll'
  | 'splitFlap'
  | 'karaokeHighlight'
  | 'ransomCollage'
  | 'boilingLine';

export type RevealMaskType =
  | 'none'
  | 'boxClip'
  | 'splitCenter'
  | 'tornEdge'
  | 'spotlight'
  | 'mirrorFloor'
  | 'xrayScan'
  | 'frostedWipe';

export interface AnimatorPropertySpec {
  id: string;
  property: AnimatorPropertyKey;
  initialValue: number;
  finalValue: number;
  startTime: number;
  endTime: number;
  easing: EasingSpec;
  delay: number;
  stagger: number;
  animationTarget: AnimatorTarget;
  confidenceLevel: number; // 0..1
  isEstimated?: boolean;
  uncertaintyNote?: string;
}

export interface TextAnimatorSpec {
  id: string;
  name: string;
  enabled: boolean;
  target: AnimatorTarget;
  order: AnimatorOrder;
  startTime: number;
  endTime: number;
  delay: number;
  stagger: number; // seconds per unit
  easing: EasingSpec;
  overshoot: number; // 0..1.5
  textRevealMode?: TextRevealMode;
  properties: AnimatorPropertySpec[];
}

export interface Keyframe {
  id: string;
  time: number; // seconds
  value: number;
  easing: EasingSpec;
}

export type EffectType =
  | 'gaussianBlur'
  | 'dropShadow'
  | 'glow'
  | 'motionBlur'
  | 'gradientOverlay'
  | 'rgbSplit'
  | 'glitchSlice'
  | 'pixelate'
  | 'crtScanlines'
  | 'extrude3d'
  | 'waveDistort'
  | 'lightSweep'
  | 'echoTrail'
  | 'posterizeTime'
  | 'particleDissolve'
  | 'strokeDraw'
  | 'marquee'
  | 'orbitRing'
  | 'karaokeBox'
  | 'strobeInvert';

export interface LayerEffectSpec {
  id: string;
  type: EffectType;
  enabled: boolean;
  params: Record<string, number | string | boolean>;
}

export interface BaseTransform {
  x: number;
  y: number;
  scaleX: number; // percentage, 100 = 1.0x
  scaleY: number; // percentage, 100 = 1.0x
  rotation: number; // degrees
  opacity: number; // 0..100
  tracking: number; // AE tracking units (-200..600)
  blur: number; // px
}

export interface TextStyleSpec {
  text: string;
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  textAlign: 'left' | 'center' | 'right';
  lineHeight: number;
}

export interface ShapeStyleSpec {
  kind: 'rectangle' | 'roundedRect' | 'ellipse' | 'line';
  width: number;
  height: number;
  cornerRadius: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
}

export interface AnimationLayer {
  id: string;
  name: string;
  type: 'text' | 'shape' | 'solid';
  enabled: boolean;
  locked: boolean;
  inPoint: number;
  outPoint: number;
  blendMode: 'normal' | 'screen' | 'add' | 'multiply';
  baseTransform: BaseTransform;
  textStyle?: TextStyleSpec;
  shapeStyle?: ShapeStyleSpec;
  keyframes: Partial<Record<AnimatableProperty, Keyframe[]>>;
  textAnimators: TextAnimatorSpec[];
  effects: LayerEffectSpec[];
  revealMask?: {
    type: RevealMaskType;
    startTime?: number;
    endTime?: number;
  };
}

export interface CompositionSettings {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  backgroundColor: string;
  backgroundGradient?: {
    enabled: boolean;
    startColor: string;
    endColor: string;
    angle: number;
  };
}

export type SpecOrigin =
  | 'preset'
  | 'ai-video-recreation'
  | 'ai-prompt'
  | 'custom'
  | 'manual';

export interface AnimationSpec {
  schemaVersion: 1;
  composition: CompositionSettings;
  layers: AnimationLayer[];
  source: SpecOrigin;
  notes?: string;
}

export type PreviewQuality = 'low' | 'medium' | 'high';
export type PreviewFpsTarget = '30' | '60' | 'adaptive';

export interface PreviewSettings {
  quality: PreviewQuality;
  fpsTarget: PreviewFpsTarget;
  useOffscreenCanvas: boolean;
}

export interface PreviewTelemetry {
  actualFps: number;
  frameTimeMs: number;
  targetFpsLabel: string;
  renderWidth: number;
  renderHeight: number;
  offscreenActive: boolean;
  pausedByVisibility: boolean;
  currentTime: number;
}

export interface AnalyzedLayerSummary {
  layerName: string;
  textContent: string;
  estimatedFontFamily: string;
  estimatedFontWeight: number;
  estimatedFontSize: number;
  textColor: string;
  textAlign: 'left' | 'center' | 'right';
  sequencingMode: AnimatorTarget;
  sequencingOrder: AnimatorOrder;
  appearanceDescription: string;
  disappearanceDescription: string;
  movementDirection: string;
  visualEffects: string[];
  animationStartTime: number;
  animationEndTime: number;
  transitionDuration: number;
  staggerTiming: number;
  overshootAmount: number;
  properties: AnimatorPropertySpec[];
}

export interface VideoAnalysisResult {
  summary: string;
  overallConfidence: number;
  uncertainProperties: string[];
  background: {
    primaryColor: string;
    secondaryColor?: string;
    hasGradient: boolean;
    gradientAngle?: number;
    description: string;
  };
  compositionEstimate: {
    duration: number;
    fps: number;
  };
  layers: AnalyzedLayerSummary[];
  timelineObservations: {
    textAppearance: string;
    textDisappearance: string;
    sequencing: string;
    positionAndDirection: string;
    scaleAndRotation: string;
    opacity: string;
    blur: string;
    trackingAndLetterSpacing: string;
    easing: string;
    overshoot: string;
    staggerTiming: string;
    transitionDuration: string;
    backgroundAndColor: string;
    visualEffects: string;
    startAndEndTimes: string;
  };
}

export interface ReferenceVideoMetadata {
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  duration: number;
  width: number;
  height: number;
  rangeStart: number;
  rangeEnd: number;
  analysisDetail: 'low' | 'medium' | 'high';
  samplingDensity: 'sparse' | 'balanced' | 'dense';
  motionDetectionEnabled: boolean;
  geminiFileUri?: string;
  geminiFileName?: string;
  analyzedAt?: string;
  analysis?: VideoAnalysisResult;
}

export interface ExtractedFrame {
  id: string;
  timestamp: number;
  dataUrl: string;
  motionScore: number;
  reason: 'anchor' | 'motion-peak' | 'transition' | 'uniform';
}

export interface DifferenceRecommendation {
  id: string;
  area: string;
  observation: string;
  severity: 'low' | 'medium' | 'high';
  suggestedFix: string;
  specPatch?: Partial<AnimationSpec> | {
    layerId?: string;
    animatorUpdates?: Partial<TextAnimatorSpec>;
    propertyUpdates?: Partial<AnimatorPropertySpec>[];
    layerTransformUpdates?: Partial<BaseTransform>;
    compositionUpdates?: Partial<CompositionSettings>;
  };
}

export interface DifferenceAnalysisResult {
  overallMatchScore: number; // 0..100
  summary: string;
  differences: DifferenceRecommendation[];
}

export interface ChatProposedChange {
  summary: string;
  isMajor: boolean;
  reason: string;
  mode: 'patch' | 'replace' | 'newVersion';
  updatedSpec: AnimationSpec;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  proposedChange?: ChatProposedChange;
  changeStatus?: 'pending' | 'applied' | 'applied-as-version' | 'dismissed';
}

export interface ProjectVersion {
  id: string;
  name: string;
  createdAt: string;
  source: string;
  spec: AnimationSpec;
}

export interface ProjectState {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  spec: AnimationSpec;
  selectedLayerId: string | null;
  referenceMetadata?: ReferenceVideoMetadata;
  versions: ProjectVersion[];
  chatHistory: ChatMessage[];
}

export interface GeneratedExpression {
  id: string;
  layerId: string;
  layerName: string;
  propertyName:
    | 'Source Text'
    | 'Position'
    | 'Scale'
    | 'Rotation'
    | 'Opacity'
    | 'Tracking'
    | 'Text Animator'
    | 'Expression Selector';
  aePropertyPath: string;
  code: string;
  notes: string;
  parameters: Array<{ name: string; value: string; description: string }>;
}

export interface ExportValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category: 'syntax' | 'property' | 'font' | 'effect' | 'compatibility';
  message: string;
  detail?: string;
}

export interface ExportValidationResult {
  valid: boolean; // false if any severity === 'error'
  fullyCompatible: boolean; // true ONLY when zero errors AND zero warnings
  statusLabel: 'Verified Compatible' | 'Compatible with Warnings' | 'Validation Errors';
  issues: ExportValidationIssue[];
  checkedFonts: Array<{ fontFamily: string; status: 'standard' | 'install-recommended' }>;
  checkedEffects: Array<{ effectType: string; layerName: string; status: 'supported' | 'approximated' | 'unsupported'; note: string }>;
}

export interface LibraryEntry {
  id: string;
  name: string;
  category: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  previewThumbnail: string;
  spec: AnimationSpec;
  referenceMetadata?: ReferenceVideoMetadata;
  chatHistory: ChatMessage[];
  expressionsSnapshot: GeneratedExpression[];
  jsxSnapshot: string;
}
