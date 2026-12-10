import React, { useState, useMemo, useRef, useEffect } from 'react';
import { MapPin, Link2, Car, X, ChevronDown, Check, Plus, Building2 } from 'lucide-react';
import {
  findMatchingChantier,
  findMatchingVehicule,
  normalizeChantierName,
} from '../services/maintenanceApi';

export interface SiteAffectationPickerProps {
  value: string;
  onChange: (nextSite: string) => void;
  existingSites: string[];
  chantiersList: Array<{ id: string; name: string }>;
  vehiculesList: Array<{ id: string; name: string; immat: string; number: string }>;
  label?: string;
  placeholder?: string;
  required?: boolean;
  showQuickChips?: boolean;
}

interface SiteOption {
  label: string;
  source: 'existing' | 'chantier' | 'vehicule';
  hasChantier: boolean;
  hasVehicule: boolean;
}

const QUICK_SITE_CHIPS = [
  { label: 'GROUPE FACILITY', display: 'GROUPE FACILITY (Atelier)' },
  { label: 'MACHINE DE PRÊT', display: 'Machine de prêt' },
];

export const SiteAffectationPicker: React.FC<SiteAffectationPickerProps> = ({
  value,
  onChange,
  existingSites,
  chantiersList,
  vehiculesList,
  label = "Site ou Véhicule d'affectation",
  placeholder = 'Choisir ou saisir un chantier, véhicule, site...',
  required = false,
  showQuickChips = true,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Fusion dédoublonnée (insensible à la casse/accents) : étiquettes existantes + chantiers + véhicules
  const allOptions = useMemo<SiteOption[]>(() => {
    const seen = new Map<string, SiteOption>();

    const addOpt = (rawLabel: string, source: SiteOption['source']) => {
      const clean = (rawLabel || '').trim();
      if (!clean || clean === '—') return;
      const key = normalizeChantierName(clean);
      if (!key) return;
      if (seen.has(key)) return;
      const hasVehicule = source === 'vehicule' || Boolean(findMatchingVehicule(clean, vehiculesList));
      const hasChantier =
        !hasVehicule && (source === 'chantier' || Boolean(findMatchingChantier(clean, chantiersList)));
      seen.set(key, {
        label: clean,
        source,
        hasChantier,
        hasVehicule,
      });
    };

    // 1. Étiquettes déjà présentes sur Monday (prioritaires pour préserver la casse canonique)
    for (const s of existingSites) {
      addOpt(s, 'existing');
    }
    // 2. Tous les véhicules du parc
    for (const v of vehiculesList) {
      const vLabel = v.number ? `VEHICULE N°${v.number}${v.immat ? ` (${v.immat})` : ''}` : v.name;
      addOpt(vLabel, 'vehicule');
    }
    // 3. Tous les chantiers du Tableau complet chantier
    for (const c of chantiersList) {
      addOpt(c.name, 'chantier');
    }

    return Array.from(seen.values()).sort((a, b) =>
      a.label.localeCompare(b.label, 'fr', { numeric: true, sensitivity: 'base' })
    );
  }, [existingSites, chantiersList, vehiculesList]);

  const query = normalizeChantierName(value);

  const filteredOptions = useMemo(() => {
    if (!query) return allOptions.slice(0, 80);
    const starts: SiteOption[] = [];
    const contains: SiteOption[] = [];
    for (const opt of allOptions) {
      const norm = normalizeChantierName(opt.label);
      if (norm.startsWith(query)) starts.push(opt);
      else if (norm.includes(query)) contains.push(opt);
    }
    return [...starts, ...contains].slice(0, 60);
  }, [allOptions, query]);

  const exactOption = useMemo(() => {
    if (!query) return null;
    return allOptions.find((o) => normalizeChantierName(o.label) === query) || null;
  }, [allOptions, query]);

  const matchedVehicule = useMemo(
    () => findMatchingVehicule(value, vehiculesList),
    [value, vehiculesList]
  );

  const matchedChantier = useMemo(
    () => (matchedVehicule ? null : findMatchingChantier(value, chantiersList)),
    [value, chantiersList, matchedVehicule]
  );

  const handleSelect = (picked: string) => {
    onChange(picked);
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Ne JAMAIS soumettre le formulaire parent en appuyant sur Entrée dans le champ Site !
      e.preventDefault();
      e.stopPropagation();
      if (exactOption) {
        onChange(exactOption.label);
      } else if (filteredOptions.length === 1 && value.trim()) {
        onChange(filteredOptions[0].label);
      } else if (value.trim()) {
        onChange(value.trim());
      }
      setIsOpen(false);
      inputRef.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '5px',
          flexWrap: 'wrap',
        }}
      >
        <label
          style={{
            display: 'block',
            fontSize: '11.5px',
            fontWeight: 800,
            color: '#1B4565',
            fontFamily: "'Ruda', sans-serif",
          }}
        >
          {label}
          {required && <span style={{ color: '#E2445C', marginLeft: '3px' }}>*</span>}
        </label>

        {matchedChantier && (
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 800,
              color: '#0E7042',
              backgroundColor: '#E6F8F0',
              border: '1px solid #A3E9C7',
              padding: '2px 7px',
              borderRadius: '6px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
            title={`Liaison automatique avec le chantier Monday : ${matchedChantier.name}`}
          >
            <Link2 size={11} strokeWidth={2.5} />
            Chantier : {matchedChantier.name}
          </span>
        )}
        {matchedVehicule && (
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 800,
              color: '#0369A1',
              backgroundColor: '#F0F9FF',
              border: '1px solid #BAE6FD',
              padding: '2px 7px',
              borderRadius: '6px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
            title={`Liaison automatique avec le véhicule Monday : ${matchedVehicule.name}`}
          >
            <Car size={11} strokeWidth={2.5} />
            Véhicule : {matchedVehicule.name}
          </span>
        )}
      </div>

      {/* Champ Combobox direct : la valeur tapée EST la valeur enregistrée (aucune perte possible !) */}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
        }}
      >
        <MapPin
          size={15}
          color={value.trim() ? '#39A9DC' : '#94A3B8'}
          style={{ position: 'absolute', left: '11px', pointerEvents: 'none', flexShrink: 0 }}
        />
        <input
          ref={inputRef}
          type="text"
          value={value}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className="erp-mobile-input"
          style={{
            width: '100%',
            padding: '10px 64px 10px 34px',
            borderRadius: '10px',
            border: isOpen ? '1.5px solid #39A9DC' : '1.5px solid #C8DCE8',
            backgroundColor: '#FFFFFF',
            color: '#1B4565',
            fontSize: '13.5px',
            fontWeight: 700,
            boxSizing: 'border-box',
            outline: 'none',
            boxShadow: isOpen ? '0 0 0 3px rgba(57, 169, 220, 0.15)' : 'none',
            transition: 'all 0.15s ease',
          }}
        />

        <div
          style={{
            position: 'absolute',
            right: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setIsOpen(true);
                inputRef.current?.focus();
              }}
              title="Effacer le site"
              style={{
                width: '24px',
                height: '24px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#F1F5F9',
                color: '#64748B',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              <X size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setIsOpen((o) => !o);
              if (!isOpen) inputRef.current?.focus();
            }}
            title="Afficher les sites existants"
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              color: '#57778E',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <ChevronDown
              size={15}
              style={{
                transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.15s ease',
              }}
            />
          </button>
        </div>
      </div>

      {/* Raccourcis explicites en 1 tap (évite d'appliquer GROUPE FACILITY par erreur !) */}
      {showQuickChips && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            flexWrap: 'wrap',
            marginTop: '6px',
          }}
        >
          <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>Accès rapide :</span>
          {QUICK_SITE_CHIPS.map((chip) => {
            const active = normalizeChantierName(value) === normalizeChantierName(chip.label);
            return (
              <button
                key={chip.label}
                type="button"
                onClick={() => handleSelect(chip.label)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 9px',
                  borderRadius: '999px',
                  border: active ? '1.5px solid #39A9DC' : '1px solid #CBD5E1',
                  backgroundColor: active ? '#EBF6FC' : '#F8FAFC',
                  color: active ? '#0369A1' : '#475569',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Building2 size={11} />
                {chip.display}
              </button>
            );
          })}
        </div>
      )}

      {/* Liste des suggestions en flux (jamais rognée sur mobile par overflow:hidden) */}
      {isOpen && (
        <div
          style={{
            marginTop: '6px',
            backgroundColor: '#FFFFFF',
            borderRadius: '12px',
            border: '1.5px solid #39A9DC',
            boxShadow: '0 10px 28px rgba(27, 69, 101, 0.16)',
            padding: '6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          {/* Option de création explicite si nouvelle étiquette */}
          {value.trim() && !exactOption && (
            <button
              type="button"
              onClick={() => handleSelect(value.trim())}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '9px 11px',
                backgroundColor: '#E6F8F0',
                border: '1px dashed #00C875',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 800,
                color: '#0E7042',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Plus size={14} strokeWidth={3} />
              <span>
                Utiliser cette nouvelle étiquette : « <b>{value.trim()}</b> »
              </span>
            </button>
          )}

          <div
            style={{
              maxHeight: '190px',
              overflowY: 'auto',
              WebkitOverflowScrolling: 'touch',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            {filteredOptions.length === 0 ? (
              <div style={{ padding: '10px', textAlign: 'center', color: '#64748B', fontSize: '12px' }}>
                Aucun site existant ne correspond — votre saisie sera créée automatiquement sur Monday.
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = normalizeChantierName(value) === normalizeChantierName(opt.label);
                return (
                  <button
                    key={`${opt.source}-${opt.label}`}
                    type="button"
                    onClick={() => handleSelect(opt.label)}
                    style={{
                      width: '100%',
                      border: 'none',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      backgroundColor: isSelected ? '#EBF6FC' : 'transparent',
                      color: isSelected ? '#0369A1' : '#1B4565',
                      fontSize: '12.5px',
                      fontWeight: isSelected ? 800 : 600,
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        flexWrap: 'wrap',
                        minWidth: 0,
                      }}
                    >
                      <MapPin size={12} color={isSelected ? '#39A9DC' : '#94A3B8'} style={{ flexShrink: 0 }} />
                      <span style={{ wordBreak: 'break-word' }}>{opt.label}</span>
                      {opt.hasChantier && (
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            color: '#0E7042',
                            backgroundColor: '#E6F8F0',
                            borderRadius: '4px',
                            padding: '1px 5px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                          }}
                        >
                          <Link2 size={9} /> Chantier
                        </span>
                      )}
                      {opt.hasVehicule && (
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            color: '#0369A1',
                            backgroundColor: '#F0F9FF',
                            borderRadius: '4px',
                            padding: '1px 5px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                          }}
                        >
                          <Car size={9} /> Véhicule
                        </span>
                      )}
                    </span>
                    {isSelected && <Check size={14} color="#39A9DC" strokeWidth={3} style={{ flexShrink: 0 }} />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
