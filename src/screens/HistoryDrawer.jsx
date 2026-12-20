import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Hash,
  MessageSquare,
  Mic,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { formatDuration, formatRelativeTime } from '../lib/historyStore.js';

/**
 * Accessible slide-over History & Account Drawer using native <dialog>.
 */
export function HistoryDrawer({
  open,
  onClose,
  userProfile,
  history,
  onClearHistory,
}) {
  const dialogRef = useRef(null);
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.returnValue = '';
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose?.();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const handleBackdropClick = (e) => {
    if (e.target === dialogRef.current) {
      dialogRef.current?.close();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Call history and account drawer"
      onClick={handleBackdropClick}
      className="fixed inset-0 m-0 p-0 max-w-none max-h-none w-full h-full bg-transparent border-0 overflow-hidden"
    >
      <div className="ml-auto h-full w-full max-w-md glass-strong border-l border-white/15 shadow-2xl flex flex-col animate-drawer-in text-slate-100">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 pt-safe border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-base font-bold text-white shrink-0 border border-white/20"
              style={{ backgroundColor: userProfile?.avatarColor || '#6366F1' }}
            >
              {userProfile?.avatarInitial || 'G'}
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-white truncate">
                {userProfile?.displayName || 'Guest'}
              </div>
              <div className="text-xs text-slate-400">
                {userProfile?.isGuest
                  ? 'Guest session (stored locally)'
                  : `@${userProfile?.username} • Synced history`}
              </div>
            </div>
          </div>

          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            aria-label="Close history drawer"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 custom-scroll p-4 space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-cyan-300" />
              Past Sessions ({history.length})
            </span>

            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="text-xs font-medium text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-rose-500/15 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear all
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center text-slate-400 space-y-2">
              <Clock className="w-8 h-8 mx-auto opacity-40" />
              <div className="text-sm font-medium text-slate-300">
                No call history yet
              </div>
              <p className="text-xs text-slate-500">
                Completed audio/video sessions and chat transcripts will appear here.
              </p>
            </div>
          ) : (
            history.map((item) => {
              const expanded = expandedId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-2xl glass-card border border-white/10 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : item.id)}
                    className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/5 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold text-white shrink-0"
                        style={{ backgroundColor: item.partnerColor || '#22D3EE' }}
                      >
                        {item.partnerInitial || 'S'}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {item.partnerName || 'Stranger'}
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1">
                            {item.mode === 'audio' ? (
                              <Mic className="w-3 h-3 text-cyan-300" />
                            ) : (
                              <Video className="w-3 h-3 text-indigo-300" />
                            )}
                            {item.mode === 'audio' ? 'Audio' : 'Video'}
                          </span>
                          <span>•</span>
                          <span className="font-mono">
                            {formatDuration(item.durationSeconds)}
                          </span>
                          <span>•</span>
                          <span>{formatRelativeTime(item.startedAt)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 text-slate-400">
                      <span className="text-[11px] inline-flex items-center gap-1">
                        <MessageSquare className="w-3 h-3" />
                        {item.messageCount ?? item.transcript?.length ?? 0}
                      </span>
                      {expanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </div>
                  </button>

                  {expanded && (
                    <div className="px-3.5 pb-3.5 pt-1 border-t border-white/10 space-y-2.5 bg-black/20">
                      {Array.isArray(item.sharedTags) && item.sharedTags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {item.sharedTags.map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-[10px] text-cyan-200 inline-flex items-center gap-0.5"
                            >
                              <Hash className="w-2.5 h-2.5" />
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {Array.isArray(item.transcript) && item.transcript.length > 0 ? (
                        <div className="space-y-1.5 max-h-44 custom-scroll pr-1">
                          {item.transcript.map((m, idx) => (
                            <div
                              key={idx}
                              className="text-xs leading-snug text-slate-300"
                            >
                              <span
                                className={`font-semibold mr-1.5 ${
                                  m.self ? 'text-cyan-300' : 'text-indigo-300'
                                }`}
                              >
                                {m.self ? 'You:' : `${m.senderName || 'Stranger'}:`}
                              </span>
                              <span className="break-words">{m.text}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-slate-500 italic">
                          No text messages were exchanged in this session.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 pb-safe border-t border-white/10 text-[11px] text-slate-500">
          {userProfile?.isGuest
            ? 'Guest history is stored only in this browser. Sign up to sync across devices.'
            : 'History is stored safely on your Duetto server account.'}
        </div>
      </div>
    </dialog>
  );
}
