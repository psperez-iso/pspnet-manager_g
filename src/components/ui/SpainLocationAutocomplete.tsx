import React, { useMemo, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { SPAIN_LOCATIONS_CATALOG } from '../../domain/models/spainLocationsCatalog';
import { normalizeForSearch } from '../../utils/sanitize';

interface SpainLocationAutocompleteProps {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

/**
 * Campo de Ubicación / Provincia con autocompletado instantáneo 100 % local
 * sobre provincias, comunidades y municipios de España (permitiendo también texto libre).
 */
export const SpainLocationAutocomplete: React.FC<
  SpainLocationAutocompleteProps
> = ({
  value,
  onChange,
  disabled = false,
  placeholder = 'Escribe municipio o provincia (ej. Almudévar, Zaragoza, Cádiz…)',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const blurTimerRef = useRef<number | null>(null);

  const suggestions = useMemo(() => {
    const q = normalizeForSearch(value);
    if (!q) {
      // Sin texto aún: mostrar las primeras provincias ordenadas alfabéticamente al enfocar
      return SPAIN_LOCATIONS_CATALOG.slice(0, 12);
    }

    const startsWithMatches: string[] = [];
    const containsMatches: string[] = [];

    for (const loc of SPAIN_LOCATIONS_CATALOG) {
      const normLoc = normalizeForSearch(loc);
      if (normLoc === q) continue;
      if (normLoc.startsWith(q)) {
        startsWithMatches.push(loc);
      } else if (normLoc.includes(q)) {
        containsMatches.push(loc);
      }
    }

    return [...startsWithMatches, ...containsMatches].slice(0, 14);
  }, [value]);

  const handleSelect = (item: string) => {
    onChange(item);
    setOpen(false);
  };

  return (
    <div className="relative">
      <div className="relative">
        <MapPin className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
        <input
          type="text"
          disabled={disabled}
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
            setActiveIndex(0);
            setOpen(true);
          }}
          onBlur={() => {
            blurTimerRef.current = window.setTimeout(() => {
              setOpen(false);
            }, 150);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!open || suggestions.length === 0) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((i) => (i + 1) % suggestions.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex(
                (i) => (i - 1 + suggestions.length) % suggestions.length
              );
            } else if (e.key === 'Enter' && open && suggestions[activeIndex]) {
              // Sólo interceptar Enter si el desplegable está abierto y el texto aún no coincide exacto
              e.preventDefault();
              handleSelect(suggestions[activeIndex]);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          className={
            className ||
            'mt-1 w-full rounded-xl border border-slate-300 bg-white py-2 pr-3.5 pl-9 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white'
          }
        />
      </div>

      {open && !disabled && suggestions.length > 0 && (
        <div className="absolute z-[85] mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-emerald-500/40 bg-white p-1 text-xs shadow-xl dark:border-emerald-500/35 dark:bg-slate-950">
          {suggestions.map((loc, idx) => (
            <button
              key={loc}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelect(loc);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
                idx === activeIndex
                  ? 'bg-emerald-500/15 font-bold text-emerald-900 dark:text-emerald-200'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-900'
              }`}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span className="truncate">{loc}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
