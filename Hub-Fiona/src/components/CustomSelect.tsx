import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  dotColor?: string;
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  allowCreate?: boolean;
  onCreateOption?: (newLabel: string) => void;
  onDeleteOption?: (value: string) => void;
  variant?: 'default' | 'pill';
  pillClassName?: string;
  className?: string;
}

export default function CustomSelect({
  value,
  options,
  onChange,
  placeholder = 'Sélectionner...',
  disabled = false,
  searchable,
  allowCreate = false,
  onCreateOption,
  onDeleteOption,
  variant = 'default',
  pillClassName = '',
  className = '',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number }>({
    left: 0,
    width: 180,
  });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);
  const showSearch = searchable ?? (allowCreate || options.length > 6);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const updatePos = () => {
      const btn = btnRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const menuW = Math.max(r.width, variant === 'pill' ? 195 : 180);
      const left = Math.max(8, Math.min(r.left, vw - menuW - 8));
      const spaceBelow = vh - r.bottom;
      if (spaceBelow < 240 && r.top > 240) {
        setPos({ bottom: vh - r.top + 6, left, width: menuW });
      } else {
        setPos({ top: r.bottom + 6, left, width: menuW });
      }
    };
    updatePos();

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [open, variant]);

  const filtered = query.trim()
    ? options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  const triggerBase =
    variant === 'pill'
      ? `inline-flex items-center justify-between gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 ${pillClassName}`
      : `inline-flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:border-slate-300 hover:bg-slate-50/70 transition-all cursor-pointer disabled:opacity-50 ${className}`;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={triggerBase}
      >
        <span className="flex items-center gap-1.5 truncate">
          {selected?.dotColor && (
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: selected.dotColor }}
            />
          )}
          <span className="truncate">{selected ? selected.label : value || placeholder}</span>
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              width: pos.width,
              zIndex: 9999,
            }}
            className="rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-slate-900/5"
          >
            {showSearch && (
              <div className="relative mb-1.5">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Rechercher..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-7 pr-2 text-xs text-slate-800 focus:border-[#0097D7] focus:bg-white focus:outline-none"
                />
              </div>
            )}
            <div className="max-h-60 overflow-y-auto space-y-0.5">
              {allowCreate &&
                query.trim() &&
                !options.some((o) => o.label.toLowerCase() === query.trim().toLowerCase()) && (
                  <button
                    type="button"
                    onClick={() => {
                      const created = query.trim();
                      onCreateOption?.(created);
                      onChange(created);
                      setOpen(false);
                    }}
                    className="flex w-full items-center gap-1.5 rounded-lg bg-sky-50 px-2.5 py-1.5 text-left text-xs font-bold text-[#0097D7] hover:bg-sky-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Ajouter « {query.trim()} »</span>
                  </button>
                )}
              {filtered.length === 0 ? (
                <p className="px-2.5 py-2 text-center text-[11px] text-slate-400">
                  {allowCreate ? 'Tapez un nom pour l’ajouter' : 'Aucun résultat'}
                </p>
              ) : (
                filtered.map((opt) => {
                  const active = opt.value === value;
                  return (
                    <div
                      key={opt.value}
                      className={`group flex w-full items-center justify-between gap-1 rounded-lg transition-colors ${
                        active
                          ? 'bg-sky-50 font-bold text-[#0B2D48]'
                          : 'font-medium text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onChange(opt.value);
                          setOpen(false);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left text-xs cursor-pointer"
                      >
                        {opt.dotColor && (
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: opt.dotColor }}
                          />
                        )}
                        <span className="truncate">{opt.label}</span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1 pr-1.5">
                        {active && <Check className="h-3.5 w-3.5 text-[#0097D7]" />}
                        {onDeleteOption && opt.value && (
                          <button
                            type="button"
                            title={`Retirer « ${opt.label} »`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteOption(opt.value);
                              if (active) onChange('');
                            }}
                            className="rounded p-0.5 text-slate-300 opacity-60 hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
