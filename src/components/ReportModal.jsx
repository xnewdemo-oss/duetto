import React, { useState } from 'react';
import { Flag, ShieldAlert } from 'lucide-react';
import { Modal } from './Modal.jsx';

const REASONS = [
  { id: 'Harassment', desc: 'Abusive language, threats, or bullying' },
  { id: 'Spam', desc: 'Ads, scam links, or repetitive messages' },
  { id: 'Inappropriate Content', desc: 'NSFW, explicit, or unsafe behavior' },
  { id: 'Other', desc: 'Something else violating community guidelines' },
];

export function ReportModal({ open, onClose, partnerName, lastMessageText, onSubmit }) {
  const [reason, setReason] = useState('Harassment');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSubmit({
        reason,
        details: details.trim(),
        messageContext: lastMessageText || '',
      });
      setDetails('');
      setReason('Harassment');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Report ${partnerName || 'Stranger'}`}
      subtitle="This will save a moderation report and skip to the next person."
      maxWidth="max-w-md"
    >
      <form onSubmit={handleConfirm} className="space-y-4">
        <div className="space-y-2">
          {REASONS.map((item) => {
            const selected = reason === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setReason(item.id)}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition cursor-pointer ${
                  selected
                    ? 'border-rose-400/60 bg-rose-500/15 text-white'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="text-sm font-medium">{item.id}</div>
                <div className="text-xs text-slate-400">{item.desc}</div>
              </button>
            );
          })}
        </div>

        <div>
          <label
            htmlFor="report-details"
            className="block text-xs font-medium text-slate-300 mb-1.5"
          >
            Additional details (optional)
          </label>
          <textarea
            id="report-details"
            rows={2}
            maxLength={350}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Briefly describe what happened..."
            className="w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-400/60 resize-none"
          />
        </div>

        {lastMessageText && (
          <div className="flex items-start gap-2 rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-xs text-slate-300">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="text-slate-400">Latest message included: </span>
              <span className="italic break-words">“{lastMessageText.slice(0, 120)}”</span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:bg-white/10 transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-600 text-white transition disabled:opacity-50 cursor-pointer"
          >
            <Flag className="w-4 h-4" />
            {submitting ? 'Submitting...' : 'Report & Skip'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
