import React from 'react';
import { X } from 'lucide-react';
import type { UserProfile } from '../types';
import { ConnectMeLogo } from './ConnectMeLogo';
import { AuthPanel, type AuthMode } from './AuthPanel';

export type { AuthMode };

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthMode;
  onClose: () => void;
  onSuccess: (user: UserProfile, token: string, message?: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  onClose,
  onSuccess,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-panel-title"
    >
      <div className="w-full max-w-md cm-card-accent rounded-2xl p-6 relative my-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close authentication dialog"
          className="absolute top-4 right-4 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-4">
          <ConnectMeLogo size={32} />
        </div>

        <AuthPanel
          initialMode={initialMode}
          onDismiss={onClose}
          onSuccess={onSuccess}
        />
      </div>
    </div>
  );
};
