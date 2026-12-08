import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import {
  filterCatalogOptions,
  normalizeSearchText,
  type CatalogOption,
} from '../shared/catalogOptions';

interface SearchableCatalogPickerProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: CatalogOption[];
  extraValues?: string[];
  placeholder?: string;
  searchPlaceholder?: string;
  showValueBadge?: boolean;
  align?: 'left' | 'right';
  required?: boolean;
}

export const SearchableCatalogPicker: React.FC<SearchableCatalogPickerProps> = ({
  id,
  label,
  value,
  onChange,
  options,
  extraValues = [],
  placeholder = 'Selecionar...',
  searchPlaceholder = 'Pesquisar...',
  showValueBadge = false,
  align = 'left',
  required = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState('Todas');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Merge any clinic-specific custom values not already in the built-in catalog
  const mergedOptions = useMemo<CatalogOption[]>(() => {
    const known = new Set(options.map((o) => normalizeSearchText(o.value)));
    const customExtras: CatalogOption[] = [];

    const candidates = [...extraValues, ...(value.trim() ? [value.trim()] : [])];
    for (const raw of candidates) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      const norm = normalizeSearchText(cleaned);
      if (known.has(norm)) continue;
      known.add(norm);
      customExtras.push({
        value: cleaned,
        label: cleaned,
        group: 'Na clínica',
        description: 'Valor personalizado já utilizado',
      });
    }

    return customExtras.length > 0 ? [...customExtras, ...options] : options;
  }, [options, extraValues, value]);

  const groups = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = ['Todas'];
    for (const opt of mergedOptions) {
      if (!seen.has(opt.group)) {
        seen.add(opt.group);
        list.push(opt.group);
      }
    }
    return list;
  }, [mergedOptions]);

  const filteredOptions = useMemo(
    () => filterCatalogOptions(mergedOptions, query, activeGroup),
    [mergedOptions, query, activeGroup],
  );

  const groupedFiltered = useMemo(() => {
    const map = new Map<string, CatalogOption[]>();
    for (const opt of filteredOptions) {
      const bucket = map.get(opt.group);
      if (bucket) bucket.push(opt);
      else map.set(opt.group, [opt]);
    }
    return Array.from(map.entries());
  }, [filteredOptions]);

  const selectedOption = useMemo(
    () =>
      mergedOptions.find(
        (o) => normalizeSearchText(o.value) === normalizeSearchText(value),
      ) || null,
    [mergedOptions, value],
  );

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const norm = normalizeSearchText(trimmedQuery);
    return mergedOptions.some(
      (o) =>
        normalizeSearchText(o.value) === norm || normalizeSearchText(o.label) === norm,
    );
  }, [mergedOptions, trimmedQuery]);

  // Close on click outside
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Focus search input when opening
  useEffect(() => {
    if (open) {
      setHighlightedIndex(0);
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    } else {
      setQuery('');
      setActiveGroup('Todas');
    }
  }, [open]);

  // Keep highlightedIndex in bounds
  useEffect(() => {
    if (highlightedIndex >= filteredOptions.length) {
      setHighlightedIndex(0);
    }
  }, [filteredOptions.length, highlightedIndex]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue.trim());
    setOpen(false);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setHighlightedIndex((prev) =>
          prev === 0 ? filteredOptions.length - 1 : prev - 1,
        );
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredOptions[highlightedIndex]) {
        handleSelect(filteredOptions[highlightedIndex].value);
      } else if (trimmedQuery) {
        handleSelect(trimmedQuery);
      }
    }
  };

  const flatIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    filteredOptions.forEach((opt, idx) => map.set(opt.value, idx));
    return map;
  }, [filteredOptions]);

  return (
    <div ref={containerRef} className="relative">
      <label
        htmlFor={id}
        className="block text-xs font-semibold text-slate-700 mb-1.5"
      >
        {label}
      </label>

      {/* Hidden native input for HTML form required validation */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="sr-only"
        />
      )}

      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full px-3 py-2 text-xs bg-white border rounded-xl flex items-center justify-between gap-2 text-left transition-colors focus:outline-none min-h-[34px] ${
          open
            ? 'border-teal-600 ring-2 ring-teal-600/15'
            : 'border-slate-200 hover:border-slate-300 focus:border-teal-600'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          {value ? (
            showValueBadge ? (
              <>
                <span className="shrink-0 font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200/70">
                  {value}
                </span>
                {selectedOption &&
                  normalizeSearchText(selectedOption.label) !==
                    normalizeSearchText(value) && (
                    <span className="truncate text-slate-600">
                      {selectedOption.label}
                    </span>
                  )}
              </>
            ) : (
              <span className="truncate text-slate-900 font-medium">
                {selectedOption ? selectedOption.label : value}
              </span>
            )
          ) : (
            <span className="truncate text-slate-400">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-teal-600' : ''
          }`}
        />
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[1px] sm:hidden"
          />
          <div
            role="dialog"
            aria-label={`Selecionar ${label}`}
            className={`fixed inset-x-3 bottom-3 z-50 sm:inset-auto sm:bottom-auto sm:absolute sm:z-40 sm:mt-1.5 sm:w-[372px] bg-white border border-slate-200 rounded-2xl shadow-2xl sm:shadow-xl shadow-slate-900/15 overflow-hidden ${
              align === 'right' ? 'sm:right-0' : 'sm:left-0'
            }`}
          >
            {/* Mobile title bar */}
            <div className="flex sm:hidden items-center justify-between px-3.5 py-2.5 border-b border-slate-100 bg-white">
              <span className="text-xs font-semibold text-slate-900">{label}</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar lista"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          {/* Search Header */}
          <div className="p-2.5 border-b border-slate-100 bg-slate-50/70 space-y-2">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder={searchPlaceholder}
                aria-label={`Pesquisar ${label}`}
                className="w-full pl-8 pr-14 py-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Limpar pesquisa"
                  className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 rounded-md"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <span className="absolute right-2.5 text-[10px] font-medium text-slate-400 tabular-nums pointer-events-none">
                  {mergedOptions.length} itens
                </span>
              )}
            </div>

            {/* Group filter tabs */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {groups.map((grp) => {
                const isActive = activeGroup === grp;
                return (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => {
                      setActiveGroup(grp);
                      setHighlightedIndex(0);
                      searchInputRef.current?.focus();
                    }}
                    className={`shrink-0 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-teal-700 text-white'
                        : 'bg-white text-slate-600 border border-slate-200/80 hover:border-teal-300 hover:text-teal-800'
                    }`}
                  >
                    {grp}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Options List */}
          <div
            ref={listRef}
            role="listbox"
            aria-label={`Lista de ${label}`}
            className="max-h-[260px] overflow-y-auto overscroll-contain p-1.5 space-y-2"
          >
            {groupedFiltered.length === 0 ? (
              <div className="px-3 py-5 text-center space-y-1">
                <p className="text-xs font-medium text-slate-700">
                  Nenhuma opção encontrada para “{trimmedQuery}”.
                </p>
                <p className="text-[11px] text-slate-500">
                  Você pode adicionar esse valor personalizado abaixo.
                </p>
              </div>
            ) : (
              groupedFiltered.map(([groupName, groupItems]) => (
                <div key={groupName}>
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                    <span>{groupName}</span>
                    <span className="tabular-nums font-medium">{groupItems.length}</span>
                  </div>
                  <div className="space-y-0.5">
                    {groupItems.map((opt) => {
                      const isSelected =
                        normalizeSearchText(opt.value) === normalizeSearchText(value);
                      const flatIdx = flatIndexMap.get(opt.value) ?? -1;
                      const isHighlighted = flatIdx === highlightedIndex;

                      return (
                        <button
                          key={`${opt.group}-${opt.value}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => {
                            if (flatIdx >= 0) setHighlightedIndex(flatIdx);
                          }}
                          onClick={() => handleSelect(opt.value)}
                          className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors ${
                            isSelected
                              ? 'bg-teal-50 text-teal-950'
                              : isHighlighted
                                ? 'bg-slate-100/90 text-slate-900'
                                : 'text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 min-w-0">
                              {showValueBadge && (
                                <span
                                  className={`shrink-0 font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded-md border ${
                                    isSelected
                                      ? 'bg-teal-700 text-white border-teal-700'
                                      : 'bg-slate-100 text-slate-700 border-slate-200/90'
                                  }`}
                                >
                                  {opt.value}
                                </span>
                              )}
                              <span
                                className={`text-xs truncate ${
                                  isSelected ? 'font-semibold text-teal-950' : 'font-medium'
                                }`}
                              >
                                {opt.label}
                              </span>
                            </div>
                            {opt.description && (
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {opt.description}
                              </p>
                            )}
                          </div>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 shrink-0 text-teal-700" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Custom value action when user types something new */}
          {trimmedQuery && !hasExactMatch && (
            <div className="p-2 border-t border-slate-100 bg-slate-50/80">
              <button
                type="button"
                onClick={() => handleSelect(trimmedQuery)}
                className="w-full px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Usar “{trimmedQuery}”</span>
              </button>
            </div>
          )}

          {/* Footer helper */}
          <div className="px-3 py-1.5 border-t border-slate-100 bg-white flex items-center justify-between text-[10px] text-slate-400">
            <span>
              {filteredOptions.length}{' '}
              {filteredOptions.length === 1 ? 'resultado' : 'resultados'}
            </span>
            <span>Digite para filtrar ou criar nova</span>
          </div>
          </div>
        </>
      )}
    </div>
  );
};
