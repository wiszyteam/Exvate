import React, { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface ReportModalProps {
  target: {
    targetType: 'user' | 'post' | 'video' | 'comment' | 'community';
    targetId: string;
    label: string;
  } | null;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

const PRESET_REASONS = [
  'Spam or misleading promotion',
  'Harassment or hate speech',
  'Inappropriate or explicit content',
  'Impersonation or intellectual property concern',
];

export const ReportModal: React.FC<ReportModalProps> = ({ target, onClose, onSubmitted }) => {
  const [reason, setReason] = useState(PRESET_REASONS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!target) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    setError(null);
    setSubmitting(true);
    try {
      const fullReason = details.trim() ? `${reason}: ${details.trim()}` : reason;
      const res = await apiFetch<{ message: string }>('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: target.targetType,
          targetId: target.targetId,
          reason: fullReason,
        }),
      });
      onSubmitted(res.message);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
    >
      <div className="w-full max-w-md cm-card-accent rounded-2xl p-6 relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close report dialog"
          className="absolute top-4 right-4 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2.5 mb-2">
          <Flag className="w-5 h-5 text-[#A78BFA]" />
          <h2 id="report-modal-title" className="font-display text-lg font-bold text-white">
            Report {target.targetType}
          </h2>
        </div>
        <p className="text-sm text-zinc-400 mb-4 truncate">Reporting: {target.label}</p>

        {error && (
          <div className="mb-3 rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-sm text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            {PRESET_REASONS.map((item) => (
              <label
                key={item}
                className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                  reason === item
                    ? 'border-[#8B5CF6] bg-[#8B5CF6]/10 text-white'
                    : 'border-white/10 bg-[#08070D] text-zinc-300 hover:border-white/20'
                }`}
              >
                <input
                  type="radio"
                  name="report-reason"
                  checked={reason === item}
                  onChange={() => setReason(item)}
                  className="accent-[#8B5CF6]"
                />
                <span className="text-sm">{item}</span>
              </label>
            ))}
          </div>

          <div>
            <label htmlFor="report-details" className="block text-xs font-medium text-zinc-300 mb-1.5">
              Additional context (optional)
            </label>
            <textarea
              id="report-details"
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Share details for the ConnectMe safety moderators..."
              className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-zinc-300 hover:text-white hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="cm-glow-btn px-4 py-2 rounded-xl text-sm font-semibold text-white"
            >
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
