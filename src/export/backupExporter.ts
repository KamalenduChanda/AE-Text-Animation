import type {
  AnimationSpec,
  ChatMessage,
  ProjectState,
  ProjectVersion,
  ReferenceVideoMetadata,
} from '../types/animation';

export interface ProjectBackupPayload {
  backupFormat: 'motioncraft-project-backup';
  schemaVersion: 1;
  exportedAt: string;
  project: {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
    selectedLayerId: string | null;
  };
  animationSpec: AnimationSpec;
  referenceMetadata?: ReferenceVideoMetadata;
  versions: ProjectVersion[];
  chatHistory: ChatMessage[];
}

const SENSITIVE_KEY_PATTERN =
  /^(api[_-]?key|gemini[_-]?api[_-]?key|gemini[_-]?key|x-gemini-api-key|secret|access[_-]?token|auth[_-]?token|password)$/i;

const API_KEY_VALUE_PATTERN = /(?:AIza|AQ\.)[0-9A-Za-z._-]{20,}/g;

export function sanitizeForBackup<T>(value: T): T {
  if (typeof value === 'string') {
    return value.replace(API_KEY_VALUE_PATTERN, '[REDACTED_API_KEY]') as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForBackup(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        continue;
      }
      out[k] = sanitizeForBackup(v);
    }
    return out as T;
  }
  return value;
}

export function createProjectBackupPayload(
  project: ProjectState
): ProjectBackupPayload {
  const raw: ProjectBackupPayload = {
    backupFormat: 'motioncraft-project-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    project: {
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      selectedLayerId: project.selectedLayerId,
    },
    animationSpec: project.spec,
    referenceMetadata: project.referenceMetadata,
    versions: project.versions,
    chatHistory: project.chatHistory,
  };

  return sanitizeForBackup(raw);
}

export function exportProjectBackupJson(project: ProjectState): string {
  const sanitized = createProjectBackupPayload(project);
  return JSON.stringify(sanitized, null, 2);
}

export function importProjectBackupJson(jsonText: string): ProjectState {
  const parsed = JSON.parse(jsonText) as Partial<ProjectBackupPayload>;
  if (
    !parsed ||
    parsed.backupFormat !== 'motioncraft-project-backup' ||
    !parsed.animationSpec ||
    !parsed.animationSpec.composition ||
    !Array.isArray(parsed.animationSpec.layers)
  ) {
    throw new Error(
      'Invalid project backup file. Expected a valid MotionCraft backup JSON containing animationSpec.'
    );
  }

  const sanitized = sanitizeForBackup(parsed);
  const now = new Date().toISOString();

  return {
    id: sanitized.project?.id || `proj-${Math.random().toString(36).slice(2, 9)}`,
    name: sanitized.project?.name || sanitized.animationSpec!.composition.name || 'Imported Project',
    createdAt: sanitized.project?.createdAt || now,
    updatedAt: now,
    selectedLayerId:
      sanitized.project?.selectedLayerId ??
      sanitized.animationSpec!.layers[0]?.id ??
      null,
    spec: sanitized.animationSpec!,
    referenceMetadata: sanitized.referenceMetadata,
    versions: Array.isArray(sanitized.versions) ? sanitized.versions : [],
    chatHistory: Array.isArray(sanitized.chatHistory) ? sanitized.chatHistory : [],
  };
}
