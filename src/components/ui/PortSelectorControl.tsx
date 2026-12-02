import React from 'react';
import {
  CABLE_PORT_PREFIX,
  CABLE_PORT_TYPES,
  CABLE_PORT_TYPE_LABELS,
  type CablePortType,
} from '../../domain/models/catalogs';

interface PortSelectorControlProps {
  portType: CablePortType;
  portNumberText: string;
  onChangePortType: (next: CablePortType) => void;
  onChangePortNumberText: (next: string) => void;
  disabled?: boolean;
  labelPrefix?: string;
}

export function buildCanonicalPortName(
  portType: CablePortType,
  portNumberText: string
): string {
  const cleanNum = portNumberText.trim();
  const prefix = CABLE_PORT_PREFIX[portType] ?? 'eth';
  if (!cleanNum) return `${prefix} 1`;
  // Si el usuario ya escribió una etiqueta completa manual (ej. "Gi0/1" o "eth 52"), respetarla
  if (/^[a-zA-Z]/.test(cleanNum)) {
    return cleanNum;
  }
  return `${prefix} ${cleanNum}`;
}

export const PortSelectorControl: React.FC<PortSelectorControlProps> = ({
  portType,
  portNumberText,
  onChangePortType,
  onChangePortNumberText,
  disabled = false,
  labelPrefix = 'Boca',
}) => {
  const isCom =
    portType === 'com' || portType === 'com_485' || portType === 'com_232';
  const maxSuggested = isCom ? 10 : 48;
  const listId = React.useId();

  const numericOptions = Array.from(
    { length: maxSuggested },
    (_, idx) => String(idx + 1)
  );

  return (
    <div className="flex items-center gap-1.5">
      <select
        aria-label={`${labelPrefix} tipo`}
        disabled={disabled}
        value={portType}
        onChange={(e) => onChangePortType(e.target.value as CablePortType)}
        className="w-[138px] shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
      >
        {CABLE_PORT_TYPES.map((pt) => (
          <option key={pt} value={pt}>
            {CABLE_PORT_TYPE_LABELS[pt]}
          </option>
        ))}
      </select>

      <div className="relative flex-1">
        <input
          type="text"
          list={listId}
          disabled={disabled}
          value={portNumberText}
          onChange={(e) => onChangePortNumberText(e.target.value)}
          placeholder={isCom ? '1–10' : '1–48'}
          aria-label={`${labelPrefix} número`}
          className="w-full min-w-[68px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
        <datalist id={listId}>
          {numericOptions.map((num) => (
            <option key={num} value={num}>
              {`${CABLE_PORT_PREFIX[portType]} ${num}`}
            </option>
          ))}
        </datalist>
      </div>
    </div>
  );
};
