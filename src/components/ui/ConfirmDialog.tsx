import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  requireChallengeCode?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = true,
  requireChallengeCode = false,
  onConfirm,
  onCancel,
}) => {
  const [challengeCode, setChallengeCode] = useState('');
  const [typedCode, setTypedCode] = useState('');

  useEffect(() => {
    if (open && requireChallengeCode) {
      const random4Digit = String(Math.floor(1000 + Math.random() * 9000));
      setChallengeCode(random4Digit);
      setTypedCode('');
    } else if (!open) {
      setTypedCode('');
    }
  }, [open, requireChallengeCode]);

  if (!open) return null;

  const isChallengeSatisfied =
    !requireChallengeCode || typedCode.trim() === challengeCode;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md overflow-hidden whitespace-normal break-words rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-start gap-3">
          <div
            className={`rounded-xl p-2.5 ${
              danger
                ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
            }`}
          >
            {requireChallengeCode ? (
              <ShieldAlert className="h-5 w-5" />
            ) : (
              <AlertTriangle className="h-5 w-5" />
            )}
          </div>
          <div className="flex-1">
            <h3
              id="confirm-dialog-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {description}
            </p>
          </div>
        </div>

        {requireChallengeCode && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/5 p-3.5 dark:bg-[#182230]">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              Por seguridad, introduce el siguiente número de verificación para confirmar la acción:
            </p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <span
                data-testid="challenge-code-display"
                className="select-none rounded-lg border border-red-500/40 bg-white px-3.5 py-1.5 font-mono text-lg font-extrabold tracking-widest text-red-600 dark:bg-[#182230] dark:text-red-400"
              >
                {challengeCode}
              </span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                value={typedCode}
                onChange={(e) => setTypedCode(e.target.value)}
                placeholder="Escribe el número…"
                aria-label="Código numérico de confirmación"
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-red-500 focus:outline-none dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              />
            </div>
          </div>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={!isChallengeSatisfied}
            onClick={() => {
              if (!isChallengeSatisfied) return;
              onConfirm();
            }}
            className={`rounded-xl px-4 py-2 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40 ${
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
