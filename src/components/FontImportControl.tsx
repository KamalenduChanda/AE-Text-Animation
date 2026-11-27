import React, { useRef, useState } from 'react';
import { Check, Loader2, Plus, Upload } from 'lucide-react';
import {
  importCustomFontFile,
  importGoogleFontByName,
  type CustomFontRecord,
} from '../storage/fontStorage';

interface FontImportControlProps {
  onFontImported: (record: CustomFontRecord) => void;
}

export const FontImportControl: React.FC<FontImportControlProps> = ({
  onFontImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [googleName, setGoogleName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const rec = await importCustomFontFile(file);
      onFontImported(rec);
      setSuccessMsg(`Imported "${rec.fontFamily}"`);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Font import failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const rec = await importGoogleFontByName(googleName);
      onFontImported(rec);
      setGoogleName('');
      setSuccessMsg(`Loaded "${rec.fontFamily}"`);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Google Font.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setError(null);
          }}
          className="flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200 font-medium"
        >
          <Plus className="w-3 h-3" />
          <span>Import Custom / Google Font</span>
        </button>

        {successMsg && (
          <span className="flex items-center gap-1 text-[10px] text-emerald-400">
            <Check className="w-3 h-3" />
            <span>{successMsg}</span>
          </span>
        )}
      </div>

      {open && (
        <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 space-y-2 text-[11px]">
          <button
            type="button"
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-200 hover:bg-cyan-500/25 font-medium"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>Upload Font File (.ttf, .otf, .woff, .woff2)</span>
          </button>

          <form onSubmit={handleGoogleSubmit} className="flex gap-1.5">
            <input
              value={googleName}
              onChange={(e) => setGoogleName(e.target.value)}
              placeholder="Or Google Font (e.g. Bebas Neue)"
              className="flex-1 bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-100 outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={loading || !googleName.trim()}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40"
            >
              Load
            </button>
          </form>

          {error && <p className="text-[10px] text-rose-400">{error}</p>}

          <input
            ref={fileInputRef}
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
        </div>
      )}
    </div>
  );
};
