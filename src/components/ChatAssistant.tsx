import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  GitBranch,
  Loader2,
  MessageSquare,
  Redo2,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  AnimationSpec,
  ChatMessage,
  ProjectState,
} from '../types/animation';
import {
  getGitSyncStatus,
  pushGitUpdate,
  sendAssistantChat,
} from '../services/geminiClient';
import { isMajorSpecChange } from '../engine/specMutations';

interface ChatAssistantProps {
  project: ProjectState;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAppendChatMessage: (msg: ChatMessage) => void;
  onUpdateChatMessageStatus: (
    msgId: string,
    status: ChatMessage['changeStatus']
  ) => void;
  onClearChatHistory: () => void;
  onApplySpecChange: (nextSpec: AnimationSpec, mode: 'patch' | 'replace') => void;
  onCreateNewVersion: (nextSpec: AnimationSpec, versionName: string) => void;
  onOpenApiSettings?: () => void;
  onClose: () => void;
}

const EXAMPLE_PROMPTS = [
  'Make the animation 20% slower.',
  'Add a slight overshoot.',
  'Make the entrance more cinematic.',
  'Explain how this animation works in After Effects.',
];

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export const ChatAssistant: React.FC<ChatAssistantProps> = ({
  project,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAppendChatMessage,
  onUpdateChatMessageStatus,
  onClearChatHistory,
  onApplySpecChange,
  onCreateNewVersion,
  onOpenApiSettings,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pushingGit, setPushingGit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleGitPushAction = async (commitNote?: string) => {
    if (pushingGit) return;
    setError(null);
    setPushingGit(true);
    try {
      const status = await getGitSyncStatus();
      if (!status.available) {
        onAppendChatMessage({
          id: uid('msg-a'),
          role: 'assistant',
          content:
            status.reason ||
            'GitHub sync from AI Helper is available when running inside your local workspace.',
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const res = await pushGitUpdate(
        commitNote || `Update from AI Helper (${project.name})`
      );
      onAppendChatMessage({
        id: uid('msg-a'),
        role: 'assistant',
        content: res.committed
          ? `Pushed update to GitHub (\`${res.branch}\`, commit \`${res.commitHash}\`): "${res.message}".`
          : `Workspace is already up to date with GitHub (\`${res.branch}\`, \`${res.commitHash}\`).`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub push failed.');
    } finally {
      setPushingGit(false);
    }
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [project.chatHistory.length]);

  const selectedLayer =
    project.spec.layers.find((l) => l.id === project.selectedLayerId) ??
    project.spec.layers[0];

  const handleSend = async (promptOverride?: string) => {
    const text = (promptOverride ?? input).trim();
    if (!text || sending) return;

    setError(null);
    if (!promptOverride) setInput('');

    const userMsg: ChatMessage = {
      id: uid('msg-u'),
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };
    onAppendChatMessage(userMsg);

    // Handle direct "push update to github" instructions from AI Helper
    const lower = text.toLowerCase();
    if (
      /\b(push|sync)\b/.test(lower) &&
      /\b(github|repo|update|changes|code|commit)\b/.test(lower)
    ) {
      await handleGitPushAction(text);
      return;
    }

    setSending(true);

    try {
      const res = await sendAssistantChat({
        message: text,
        spec: project.spec,
        selectedLayerId: project.selectedLayerId,
        referenceMetadata: project.referenceMetadata,
        versions: project.versions,
        chatHistory: [...project.chatHistory, userMsg],
      });

      const hasSpecUpdate = Boolean(res.updatedSpec);
      const structuralMajor =
        res.updatedSpec !== null &&
        isMajorSpecChange(project.spec, res.updatedSpec);
      const isMajor =
        res.changeClassification === 'major' ||
        res.proposedMode === 'replace' ||
        res.proposedMode === 'newVersion' ||
        structuralMajor;

      const assistantMsg: ChatMessage = {
        id: uid('msg-a'),
        role: 'assistant',
        content: res.reply,
        timestamp: new Date().toISOString(),
        proposedChange:
          hasSpecUpdate && res.updatedSpec
            ? {
                summary: res.summaryOfChanges || 'Proposed animation adjustment',
                isMajor,
                reason: res.reason,
                mode: res.proposedMode,
                updatedSpec: res.updatedSpec,
              }
            : undefined,
        changeStatus: hasSpecUpdate
          ? isMajor
            ? 'pending'
            : 'applied'
          : undefined,
      };

      onAppendChatMessage(assistantMsg);

      // IMPORTANT: Only auto-apply minor non-destructive tweaks; ALWAYS ask before major overwrites!
      if (hasSpecUpdate && res.updatedSpec && !isMajor) {
        onApplySpecChange(res.updatedSpec, 'patch');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Assistant request failed.'
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <aside className="fixed right-0 top-14 bottom-0 z-40 shadow-2xl xl:static xl:top-auto xl:bottom-auto xl:z-auto xl:shadow-none w-[340px] xl:w-[375px] shrink-0 border-l border-slate-800/90 bg-[#0b0e16] flex flex-col h-[calc(100vh-3.5rem)] xl:h-full overflow-hidden">
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-slate-800/90 bg-[#0d111a] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
            <MessageSquare className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-slate-100 truncate">
              AI Motion Graphics Assistant
            </h3>
            <p className="text-[10px] text-slate-400 truncate">
              Connected to live spec • {project.name}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleGitPushAction()}
            disabled={pushingGit}
            title="Commit & push latest updates to GitHub"
            className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 text-[11px] font-medium disabled:opacity-40"
          >
            {pushingGit ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <UploadCloud className="w-3 h-3" />
            )}
            <span>Push</span>
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo last change"
            className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:text-white disabled:opacity-35"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo change"
            className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:text-white disabled:opacity-35"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClearChatHistory}
            title="Clear project chat history"
            className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-300"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close Assistant"
            className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Connected Context Bar */}
      <div className="px-3 py-1.5 border-b border-slate-800/80 bg-slate-950/60 flex flex-wrap gap-1.5 text-[10px]">
        <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
          Layer: {selectedLayer?.name ?? 'None'}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
          {project.spec.composition.duration}s @ {project.spec.composition.fps}fps
        </span>
        {project.referenceMetadata?.analysis && (
          <span className="px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">
            Ref Analysis Linked
          </span>
        )}
      </div>

      {/* Messages Feed */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {project.chatHistory.length === 0 && (
          <div className="space-y-3">
            <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-3 text-xs text-slate-300 leading-relaxed">
              Ask me to adjust timing, overshoot, easing, direction, or AE expressions—or ask how your current animation translates to After Effects. Major changes will always ask for your confirmation before overwriting.
            </div>
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Try an instruction
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLE_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => void handleSend(p)}
                    className="text-left text-[11px] px-2 py-1 rounded-md bg-slate-900/90 border border-slate-800 hover:border-indigo-500/50 text-slate-300 hover:text-white transition-colors"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {project.chatHistory.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col gap-1.5 ${
              msg.role === 'user' ? 'items-end' : 'items-start'
            }`}
          >
            <div
              className={`max-w-[92%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                msg.role === 'user'
                  ? 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-50'
                  : 'bg-slate-900/90 border border-slate-800 text-slate-200'
              }`}
            >
              {msg.content}
            </div>

            {/* Proposed Change Confirmation Card (Major changes ask before overwriting!) */}
            {msg.proposedChange && (
              <div
                className={`w-full rounded-xl p-2.5 border text-xs space-y-2 ${
                  msg.changeStatus === 'pending'
                    ? 'bg-amber-500/10 border-amber-500/40'
                    : 'bg-slate-900/70 border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                    {msg.proposedChange.isMajor ? (
                      <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    )}
                    <span>
                      {msg.proposedChange.isMajor
                        ? 'Confirm Major Change'
                        : 'Applied Adjustment'}
                    </span>
                  </div>
                  <span className="text-[10px] uppercase font-mono text-slate-400">
                    {msg.changeStatus}
                  </span>
                </div>

                <p className="text-[11px] text-slate-300">
                  {msg.proposedChange.summary}
                </p>

                {msg.changeStatus === 'pending' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onApplySpecChange(msg.proposedChange!.updatedSpec, 'replace');
                        onUpdateChatMessageStatus(msg.id, 'applied');
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[11px]"
                    >
                      <Check className="w-3 h-3" />
                      <span>Apply & Overwrite</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCreateNewVersion(
                          msg.proposedChange!.updatedSpec,
                          `AI Alt (${msg.proposedChange!.summary.slice(0, 24)})`
                        );
                        onUpdateChatMessageStatus(msg.id, 'applied-as-version');
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 hover:bg-indigo-500/30 text-[11px]"
                    >
                      <GitBranch className="w-3 h-3" />
                      <span>Save as New Version</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateChatMessageStatus(msg.id, 'dismissed')}
                      className="px-2 py-1 rounded bg-slate-800 text-slate-300 hover:text-white text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {msg.changeStatus === 'applied' && (
                  <div className="text-[10px] text-emerald-400">
                    Updated live canonical specification (use Undo above to revert).
                  </div>
                )}
                {msg.changeStatus === 'applied-as-version' && (
                  <div className="text-[10px] text-indigo-300">
                    Created and switched to new project version.
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
            <span>Thinking about your composition & After Effects spec...</span>
          </div>
        )}
      </div>

      {error && (
        <div className="mx-3 mb-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-200 space-y-2">
          <div>{error}</div>
          {onOpenApiSettings && error.toLowerCase().includes('api') && (
            <button
              type="button"
              onClick={onOpenApiSettings}
              className="px-2.5 py-1 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[11px]"
            >
              Open Gemini API Settings
            </button>
          )}
        </div>
      )}

      {/* Input Box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="p-2.5 border-t border-slate-800/90 bg-[#0d111a] flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about AE or request an animation edit..."
          className="flex-1 bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-medium text-xs disabled:opacity-40 flex items-center gap-1"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </aside>
  );
};
