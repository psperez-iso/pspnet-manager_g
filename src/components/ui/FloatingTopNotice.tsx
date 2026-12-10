import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export interface FloatingTopNoticeProps {
  message: string | null;
  variant?: 'success' | 'error' | 'warning' | 'info';
  /** Duración total antes de cerrarse automáticamente (por defecto 8000 ms; 3000 ms para "Restaurado"; 30000 ms para errores/avisos largos) */
  durationMs?: number;
  onClose: () => void;
}

/**
 * Aviso emergente flotante en la parte superior central de la pantalla:
 * - Mantiene exactamente la misma estética (forma y colores) de los recuadros de aviso de la app.
 * - Siempre visible aunque el usuario haya hecho scroll hacia abajo.
 * - No bloquea en absoluto el uso de la web (`pointer-events-none` en el contenedor exterior).
 * - Se desvanece progresivamente antes de cerrarse automáticamente o al pulsar «Cerrar».
 */
export const FloatingTopNotice: React.FC<FloatingTopNoticeProps> = ({
  message,
  variant = 'success',
  durationMs = 8000,
  onClose,
}) => {
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!message) {
      setFading(false);
      return;
    }
    setFading(false);
    const fadeLead = durationMs <= 3500 ? Math.max(900, Math.round(durationMs * 0.45)) : 2500;
    const fadeStart = Math.max(400, durationMs - fadeLead);

    const tFade = window.setTimeout(() => {
      setFading(true);
    }, fadeStart);

    const tClose = window.setTimeout(() => {
      onClose();
    }, durationMs);

    return () => {
      window.clearTimeout(tFade);
      window.clearTimeout(tClose);
    };
  }, [message, durationMs, onClose]);

  if (!message) return null;

  const toneCls =
    variant === 'error'
      ? 'border-red-500/45 bg-white/95 text-red-700 shadow-red-950/20 dark:border-red-500/40 dark:bg-[#1a1115]/95 dark:text-red-200'
      : variant === 'warning'
        ? 'border-amber-500/45 bg-white/95 text-amber-900 shadow-amber-950/20 dark:border-amber-500/40 dark:bg-[#1c1710]/95 dark:text-amber-200'
        : variant === 'info'
          ? 'border-sky-500/45 bg-white/95 text-sky-900 shadow-sky-950/20 dark:border-sky-500/40 dark:bg-[#101a24]/95 dark:text-sky-200'
          : 'border-emerald-500/45 bg-white/95 text-emerald-900 shadow-emerald-950/20 dark:border-emerald-500/40 dark:bg-[#0f1d18]/95 dark:text-emerald-200';

  const pillAccent =
    variant === 'error'
      ? 'bg-red-500/15'
      : variant === 'warning'
        ? 'bg-amber-500/15'
        : variant === 'info'
          ? 'bg-sky-500/15'
          : 'bg-emerald-500/15';

  const transitionStyle: React.CSSProperties = {
    transitionProperty: 'opacity, transform',
    transitionDuration: durationMs <= 3500 ? '1400ms' : '2200ms',
  };

  return (
    <div className="pointer-events-none fixed top-4 right-4 left-4 z-[95] flex justify-center">
      <div
        role={variant === 'error' ? 'alert' : 'status'}
        style={transitionStyle}
        className={`pointer-events-auto flex max-w-2xl items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-2xl backdrop-blur-md ${toneCls} ${
          fading ? '-translate-y-1 opacity-0' : 'translate-y-0 opacity-100'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <span className={`rounded-lg p-1 ${pillAccent}`}>
            {variant === 'error' || variant === 'warning' ? (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            ) : variant === 'info' ? (
              <Info className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
          </span>
          <span className="leading-snug">{message}</span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="shrink-0 font-bold underline opacity-85 hover:opacity-100"
        >
          Cerrar
        </button>
      </div>
    </div>
  );
};
