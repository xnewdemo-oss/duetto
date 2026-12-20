import React from 'react';
import { AlertCircle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';

export function Toast({ toast, onDismiss }) {
  if (!toast) return null;

  const styles = {
    success: 'border-emerald-400/30 bg-emerald-950/80 text-emerald-100',
    error: 'border-rose-400/30 bg-rose-950/85 text-rose-100',
    warning: 'border-amber-400/30 bg-amber-950/85 text-amber-100',
    info: 'border-cyan-400/30 bg-slate-900/90 text-slate-100',
  };

  const Icon =
    toast.type === 'success'
      ? CheckCircle2
      : toast.type === 'error'
      ? AlertCircle
      : toast.type === 'warning'
      ? ShieldAlert
      : Info;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-md pointer-events-none"
    >
      <div
        className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl border backdrop-blur-xl shadow-2xl animate-screen-in ${
          styles[toast.type] || styles.info
        }`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className="text-sm font-medium flex-1 min-w-0 break-words">
          {toast.message}
        </span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="p-1 rounded-md hover:bg-white/10 transition cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
