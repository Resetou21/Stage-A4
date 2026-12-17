import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckSquare,
  FileSpreadsheet,
  Loader2,
  MapPin,
  Plus,
  Search,
  Square,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import { GroupContactEntry } from '../services/prospectionCampaignService';

export function dedupeGroupContacts(list: GroupContactEntry[]): {
  unique: GroupContactEntry[];
  duplicatesRemoved: number;
} {
  const map = new Map<string, GroupContactEntry>();
  let duplicatesRemoved = 0;
  for (const item of list) {
    const email = String(item.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) continue;
    if (map.has(email)) {
      duplicatesRemoved++;
      const prev = map.get(email)!;
      map.set(email, {
        ...prev,
        name: prev.name || item.name,
        company: prev.company || item.company,
        phone: prev.phone || item.phone,
        ville: prev.ville || item.ville,
        animateur: prev.animateur || item.animateur,
      });
    } else {
      map.set(email, { ...item, email, id: item.id || email });
    }
  }
  return { unique: Array.from(map.values()), duplicatesRemoved };
}

export function parseManualContactsText(raw: string): GroupContactEntry[] {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: GroupContactEntry[] = [];
  const seen = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const line of lines) {
    const emailMatches = line.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
    if (!emailMatches || !emailMatches.length) continue;

    const parts = line
      .split(/[;,|\t]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    let name = '';
    let company = '';
    if (parts.length >= 3) {
      name = parts[0].includes('@') ? '' : parts[0];
      company = parts[1].includes('@') ? '' : parts[1];
    } else if (parts.length === 2) {
      const other = parts[0].includes('@') ? parts[1] : parts[0];
      name = other.includes('@') ? '' : other;
    } else if (emailMatches.length === 1) {
      const before = line.replace(emailMatches[0], '').replace(/[<>()]/g, '').trim();
      if (before) name = before;
    }

    for (const em of emailMatches) {
      const email = em.trim().toLowerCase();
      if (seen.has(email)) continue;
      seen.add(email);
      out.push({
        id: email,
        email,
        name: name || undefined,
        company: company || undefined,
        addedAt: nowIso,
      });
    }
  }
  return out;
}

export interface ParsedExcelResult {
  fileName: string;
  unique: GroupContactEntry[];
  duplicatesRemoved: number;
  rawRowCount: number;
  detectedColumns: string[];
}

export async function parseExcelContactsSpreadsheet(file: File): Promise<ParsedExcelResult> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    return { fileName: file.name, unique: [], duplicatesRemoved: 0, rawRowCount: 0, detectedColumns: [] };
  }
  const sheet = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' });
  if (!rows.length) {
    return { fileName: file.name, unique: [], duplicatesRemoved: 0, rawRowCount: 0, detectedColumns: [] };
  }

  const norm = (s: any) =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

  let headerRowIdx = -1;
  let emailIdx = -1;
  let nameIdx = -1;
  let companyIdx = -1;
  let phoneIdx = -1;
  let villeIdx = -1;

  for (let r = 0; r < Math.min(5, rows.length); r++) {
    const row = Array.isArray(rows[r]) ? rows[r] : [];
    const foundEmail = row.findIndex((c) => /mail|courriel/.test(norm(c)));
    if (foundEmail >= 0) {
      headerRowIdx = r;
      emailIdx = foundEmail;
      nameIdx = row.findIndex(
        (c, idx) => idx !== foundEmail && /interlocuteur|nom|contact|prenom|dirigeant/.test(norm(c))
      );
      companyIdx = row.findIndex(
        (c, idx) =>
          idx !== foundEmail &&
          idx !== nameIdx &&
          /societe|entreprise|client|chantier|etablissement|raison|officine|site/.test(norm(c))
      );
      phoneIdx = row.findIndex((c) => /tel|phone|portable|mobile/.test(norm(c)));
      villeIdx = row.findIndex((c) => /ville|commune|secteur/.test(norm(c)));
      break;
    }
  }

  const detectedColumns: string[] = [];
  if (emailIdx >= 0) detectedColumns.push('E-mail');
  if (companyIdx >= 0) detectedColumns.push('Société / Chantier');
  if (nameIdx >= 0) detectedColumns.push('Interlocuteur');
  if (phoneIdx >= 0) detectedColumns.push('Téléphone');
  if (villeIdx >= 0) detectedColumns.push('Ville');
  if (detectedColumns.length === 0) detectedColumns.push('Détection auto des e-mails');

  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const extracted: GroupContactEntry[] = [];
  const nowIso = new Date().toISOString();

  for (let r = startRow; r < rows.length; r++) {
    const row = Array.isArray(rows[r]) ? rows[r] : [];
    if (!row.length) continue;

    const emailCell = emailIdx >= 0 ? String(row[emailIdx] ?? '') : row.map((c) => String(c ?? '')).join(' ');
    const matches = emailCell.match(emailRegex);
    if (!matches || !matches.length) continue;

    const name = nameIdx >= 0 ? String(row[nameIdx] ?? '').trim() : '';
    const company = companyIdx >= 0 ? String(row[companyIdx] ?? '').trim() : '';
    const phone = phoneIdx >= 0 ? String(row[phoneIdx] ?? '').trim() : '';
    const ville = villeIdx >= 0 ? String(row[villeIdx] ?? '').trim() : '';

    for (const m of matches) {
      const cleanEmail = m.trim().toLowerCase();
      if (!cleanEmail) continue;
      extracted.push({
        id: cleanEmail,
        email: cleanEmail,
        name: name || undefined,
        company: company || undefined,
        phone: phone || undefined,
        ville: ville || undefined,
        addedAt: nowIso,
      });
    }
  }

  const { unique, duplicatesRemoved } = dedupeGroupContacts(extracted);
  return {
    fileName: file.name,
    unique,
    duplicatesRemoved,
    rawRowCount: Math.max(0, rows.length - startRow),
    detectedColumns,
  };
}

type ImporterTab = 'excel' | 'monday' | 'manual';

interface BrevoContactImporterProps {
  /** Clients actifs Monday live (groupe dynamique) */
  liveClients: GroupContactEntry[];
  /** Emails déjà présents dans le groupe cible (pour éviter les doublons visuels) */
  existingEmails?: Set<string>;
  /**
   * 'inline' : bouton de validation directe dans un groupe existant
   * 'staging' : synchronisation live vers la modale Nouveau Groupe (zéro clic intermédiaire requis)
   */
  mode: 'inline' | 'staging';
  groupLabel?: string;
  onCommitInline?: (contacts: GroupContactEntry[]) => Promise<void>;
  onStagedChange?: (contacts: GroupContactEntry[]) => void;
  onSuggestGroupName?: (name: string) => void;
  onNotify: (toast: { type: 'ok' | 'err'; text: string }) => void;
}

export default function BrevoContactImporter({
  liveClients,
  existingEmails,
  mode,
  groupLabel,
  onCommitInline,
  onStagedChange,
  onSuggestGroupName,
  onNotify,
}: BrevoContactImporterProps) {
  const [tab, setTab] = useState<ImporterTab>('excel');

  // Onglet 1 : Excel / CSV (Drag & drop + aperçu tableau Brevo)
  const [dragActive, setDragActive] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [excelResult, setExcelResult] = useState<ParsedExcelResult | null>(null);

  // Onglet 2 : Piocher dans Clients Monday (filtres Animatrice / Ville / Recherche)
  const [mondaySearch, setMondaySearch] = useState('');
  const [mondayAnimFilter, setMondayAnimFilter] = useState('');
  const [mondayVilleFilter, setMondayVilleFilter] = useState('');
  const [selectedMondayEmails, setSelectedMondayEmails] = useState<Set<string>>(() => new Set());

  // Onglet 3 : Saisie 1 contact + Copier-coller
  const [singleName, setSingleName] = useState('');
  const [singleCompany, setSingleCompany] = useState('');
  const [singleEmail, setSingleEmail] = useState('');
  const [singlePhone, setSinglePhone] = useState('');
  const [manualEntries, setManualEntries] = useState<GroupContactEntry[]>([]);
  const [bulkPasteRaw, setBulkPasteRaw] = useState('');

  const [committing, setCommitting] = useState(false);

  const animOptions: FacilitySelectOption[] = useMemo(() => {
    const set = new Set<string>();
    liveClients.forEach((c) => {
      if (c.animateur && c.animateur.trim()) set.add(c.animateur.trim());
    });
    return [
      { value: '', label: 'Toutes les animatrices' },
      ...Array.from(set)
        .sort((a, b) => a.localeCompare(b, 'fr'))
        .map((a) => ({ value: a, label: a })),
    ];
  }, [liveClients]);

  const villeOptions: FacilitySelectOption[] = useMemo(() => {
    const set = new Set<string>();
    liveClients.forEach((c) => {
      if (c.ville && c.ville.trim()) set.add(c.ville.trim());
    });
    return [
      { value: '', label: 'Toutes les villes' },
      ...Array.from(set)
        .sort((a, b) => a.localeCompare(b, 'fr'))
        .map((v) => ({ value: v, label: v })),
    ];
  }, [liveClients]);

  const filteredMondayClients = useMemo(() => {
    const q = mondaySearch.trim().toLowerCase();
    return liveClients.filter((c) => {
      if (mondayAnimFilter && (c.animateur || '').trim() !== mondayAnimFilter) return false;
      if (mondayVilleFilter && (c.ville || '').trim() !== mondayVilleFilter) return false;
      if (q) {
        const hay = `${c.company || ''} ${c.name || ''} ${c.email} ${c.ville || ''} ${c.animateur || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [liveClients, mondayAnimFilter, mondayVilleFilter, mondaySearch]);

  const liveClientByEmail = useMemo(() => new Map(liveClients.map((c) => [c.email, c])), [liveClients]);

  const bulkParsed = useMemo(() => parseManualContactsText(bulkPasteRaw), [bulkPasteRaw]);

  // Agrégation dédoublonnée des 3 sources
  const combinedReady = useMemo(() => {
    const all: GroupContactEntry[] = [];
    if (excelResult?.unique.length) all.push(...excelResult.unique);
    selectedMondayEmails.forEach((em) => {
      const c = liveClientByEmail.get(em);
      if (c) all.push(c);
    });
    if (manualEntries.length) all.push(...manualEntries);
    if (bulkParsed.length) all.push(...bulkParsed);
    // Si l'utilisateur a rempli un e-mail dans le mini-form sans cliquer "+ Ajouter", on le prend aussi !
    const cleanSingle = singleEmail.trim().toLowerCase();
    if (cleanSingle && cleanSingle.includes('@')) {
      all.push({
        id: cleanSingle,
        email: cleanSingle,
        name: singleName.trim() || undefined,
        company: singleCompany.trim() || undefined,
        phone: singlePhone.trim() || undefined,
        addedAt: new Date().toISOString(),
      });
    }
    const { unique } = dedupeGroupContacts(all);
    if (!existingEmails || existingEmails.size === 0) return unique;
    return unique.filter((u) => !existingEmails.has(u.email));
  }, [
    excelResult,
    selectedMondayEmails,
    liveClientByEmail,
    manualEntries,
    bulkParsed,
    singleEmail,
    singleName,
    singleCompany,
    singlePhone,
    existingEmails,
  ]);

  React.useEffect(() => {
    if (mode === 'staging' && onStagedChange) {
      onStagedChange(combinedReady);
    }
  }, [mode, combinedReady, onStagedChange]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setParsingFile(true);
    try {
      const parsed = await parseExcelContactsSpreadsheet(file);
      if (parsed.unique.length === 0) {
        onNotify({ type: 'err', text: `Aucune adresse e-mail détectée dans « ${file.name} ».` });
        return;
      }
      setExcelResult(parsed);
      if (onSuggestGroupName) {
        const cleanBase = file.name.replace(/\.(xlsx|xls|csv)$/i, '').replace(/[_-]+/g, ' ').trim();
        if (cleanBase) onSuggestGroupName(cleanBase);
      }
      onNotify({
        type: 'ok',
        text: `${parsed.unique.length} contact(s) détecté(s) dans « ${file.name} »${
          parsed.duplicatesRemoved > 0 ? ` (${parsed.duplicatesRemoved} doublons fusionnés)` : ''
        }.`,
      });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Impossible de lire ce fichier Excel / CSV.' });
    } finally {
      setParsingFile(false);
    }
  };

  const handleAddSingleManual = () => {
    const clean = singleEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      onNotify({ type: 'err', text: 'Saisissez une adresse e-mail valide.' });
      return;
    }
    const entry: GroupContactEntry = {
      id: clean,
      email: clean,
      name: singleName.trim() || undefined,
      company: singleCompany.trim() || undefined,
      phone: singlePhone.trim() || undefined,
      addedAt: new Date().toISOString(),
    };
    setManualEntries((prev) => dedupeGroupContacts([...prev, entry]).unique);
    setSingleName('');
    setSingleCompany('');
    setSingleEmail('');
    setSinglePhone('');
  };

  const resetAllSources = () => {
    setExcelResult(null);
    setSelectedMondayEmails(new Set());
    setManualEntries([]);
    setBulkPasteRaw('');
    setSingleName('');
    setSingleCompany('');
    setSingleEmail('');
    setSinglePhone('');
  };

  const handleInlineSubmit = async () => {
    if (!onCommitInline || combinedReady.length === 0) return;
    setCommitting(true);
    try {
      await onCommitInline(combinedReady);
      resetAllSources();
    } finally {
      setCommitting(false);
    }
  };

  const excelCount = excelResult?.unique.length || 0;
  const mondayCount = selectedMondayEmails.size;
  const manualCount =
    manualEntries.length +
    bulkParsed.length +
    (singleEmail.trim().includes('@') ? 1 : 0);

  return (
    <div
      style={{
        backgroundColor: '#F8FBFE',
        border: '1.5px solid #CFE4F2',
        borderRadius: '14px',
        overflow: 'hidden',
      }}
    >
      {/* 3 onglets façon Brevo */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          padding: '8px 10px 0',
          backgroundColor: '#EFF7FC',
          borderBottom: '1px solid #D9EAF4',
          overflowX: 'auto',
        }}
      >
        {(
          [
            {
              id: 'excel' as const,
              icon: <FileSpreadsheet size={14} />,
              label: 'Fichier Excel / CSV',
              badge: excelCount > 0 ? excelCount : undefined,
            },
            {
              id: 'monday' as const,
              icon: <Building2 size={14} />,
              label: `Piocher dans Clients Monday (${liveClients.length})`,
              badge: mondayCount > 0 ? mondayCount : undefined,
            },
            {
              id: 'manual' as const,
              icon: <UserPlus size={14} />,
              label: 'Saisie / Copier-coller',
              badge: manualCount > 0 ? manualCount : undefined,
            },
          ] as const
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '9px 13px',
                borderRadius: '10px 10px 0 0',
                border: active ? '1px solid #D9EAF4' : '1px solid transparent',
                borderBottom: active ? '2px solid #FFFFFF' : '2px solid transparent',
                marginBottom: '-1px',
                backgroundColor: active ? '#FFFFFF' : 'transparent',
                color: active ? '#1B4565' : '#4E7694',
                fontSize: '12px',
                fontWeight: active ? 900 : 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.badge !== undefined && (
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 900,
                    padding: '1px 7px',
                    borderRadius: '999px',
                    backgroundColor: '#39A9DC',
                    color: '#FFFFFF',
                  }}
                >
                  +{t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Contenu de l'onglet actif */}
      <div style={{ padding: '14px', backgroundColor: '#FFFFFF', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* ONGLET 1 : DRAG & DROP EXCEL / CSV + APERÇU COLONNES BREVO */}
        {tab === 'excel' && (
          <>
            {!excelResult ? (
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  void handleFile(f);
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '24px 16px',
                  borderRadius: '12px',
                  border: `2px dashed ${dragActive ? '#39A9DC' : '#B4DDF0'}`,
                  backgroundColor: dragActive ? '#E6F4FB' : '#F8FBFE',
                  cursor: parsingFile ? 'wait' : 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.15s ease',
                }}
              >
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '12px',
                    backgroundColor: '#E6F4FB',
                    color: '#39A9DC',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {parsingFile ? <Loader2 size={22} className="animate-spin" /> : <Upload size={22} />}
                </div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                  {parsingFile
                    ? 'Analyse du fichier en cours…'
                    : 'Glissez-déposez un fichier Excel (.xlsx) ou CSV ici'}
                </div>
                <div style={{ fontSize: '12px', color: '#4E7694' }}>
                  ou <strong style={{ color: '#39A9DC', textDecoration: 'underline' }}>parcourez votre ordinateur</strong> · Détection automatique des colonnes (E-mail, Société, Interlocuteur, Tél, Ville) et dédoublonnage
                </div>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  disabled={parsingFile}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void handleFile(f);
                  }}
                  style={{ display: 'none' }}
                />
              </label>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* Bandeau fichier analysé */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '8px',
                    padding: '10px 12px',
                    borderRadius: '11px',
                    backgroundColor: '#ECFDF5',
                    border: '1px solid #A7F3D0',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '9px', flexWrap: 'wrap' }}>
                    <FileSpreadsheet size={18} color="#047857" />
                    <div>
                      <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#065F46' }}>
                        {excelResult.fileName} — {excelResult.unique.length} contact{excelResult.unique.length > 1 ? 's' : ''} unique{excelResult.unique.length > 1 ? 's' : ''} prêt{excelResult.unique.length > 1 ? 's' : ''}
                      </div>
                      <div style={{ fontSize: '11px', color: '#047857', marginTop: '1px' }}>
                        Colonnes détectées : <strong>{excelResult.detectedColumns.join(' · ')}</strong>
                        {excelResult.duplicatesRemoved > 0
                          ? ` · ${excelResult.duplicatesRemoved} doublon(s) fusionné(s)`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExcelResult(null)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '5px 9px',
                      borderRadius: '8px',
                      border: '1px solid #A7F3D0',
                      backgroundColor: '#FFFFFF',
                      color: '#047857',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <X size={12} /> Changer de fichier
                  </button>
                </div>

                {/* Aperçu des 5 premières lignes façon Brevo */}
                <div style={{ border: '1px solid #DCEBF5', borderRadius: '10px', overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'left' }}>
                        <th style={{ padding: '7px 10px' }}>Société / Chantier</th>
                        <th style={{ padding: '7px 10px' }}>Interlocuteur</th>
                        <th style={{ padding: '7px 10px' }}>E-mail</th>
                        <th style={{ padding: '7px 10px' }}>Téléphone</th>
                        <th style={{ padding: '7px 10px' }}>Ville</th>
                      </tr>
                    </thead>
                    <tbody>
                      {excelResult.unique.slice(0, 5).map((c) => (
                        <tr key={c.email} style={{ borderTop: '1px solid #EEF5FA' }}>
                          <td style={{ padding: '6px 10px', fontWeight: 700, color: '#1B4565' }}>{c.company || '—'}</td>
                          <td style={{ padding: '6px 10px', color: '#334155' }}>{c.name || '—'}</td>
                          <td style={{ padding: '6px 10px', color: '#3989B7', fontWeight: 700 }}>{c.email}</td>
                          <td style={{ padding: '6px 10px', color: '#64748B' }}>{c.phone || '—'}</td>
                          <td style={{ padding: '6px 10px', color: '#64748B' }}>{c.ville || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {excelResult.unique.length > 5 && (
                    <div style={{ padding: '6px 10px', fontSize: '11px', color: '#64748B', backgroundColor: '#FAFDFE', textAlign: 'center' }}>
                      … et {excelResult.unique.length - 5} autre{excelResult.unique.length - 5 > 1 ? 's' : ''} contact{excelResult.unique.length - 5 > 1 ? 's' : ''} prêt{excelResult.unique.length - 5 > 1 ? 's' : ''} à importer
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* ONGLET 2 : PIOCHER DIRECTEMENT DANS CLIENTS MONDAY (par Animatrice / Ville / Recherche) */}
        {tab === 'monday' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: '1 1 180px', minWidth: '170px' }}>
                <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  value={mondaySearch}
                  onChange={(e) => setMondaySearch(e.target.value)}
                  placeholder="Filtrer client, contact, e-mail…"
                  style={{
                    width: '100%',
                    height: '36px',
                    padding: '0 10px 0 30px',
                    borderRadius: '9px',
                    border: '1px solid #C6DCEB',
                    fontSize: '12px',
                    color: '#1B4565',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              <div style={{ minWidth: '175px' }}>
                <FacilitySelect
                  value={mondayAnimFilter}
                  options={animOptions}
                  onChange={setMondayAnimFilter}
                  icon={<Users size={12} color="#39A9DC" />}
                  placeholder="Animatrice…"
                  minWidth="175px"
                />
              </div>
              <div style={{ minWidth: '165px' }}>
                <FacilitySelect
                  value={mondayVilleFilter}
                  options={villeOptions}
                  onChange={setMondayVilleFilter}
                  searchable
                  icon={<MapPin size={12} color="#39A9DC" />}
                  placeholder="Ville…"
                  minWidth="165px"
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#3989B7' }}>
                {filteredMondayClients.length} client{filteredMondayClients.length > 1 ? 's' : ''} affiché{filteredMondayClients.length > 1 ? 's' : ''} ·{' '}
                <strong style={{ color: '#1B4565' }}>{selectedMondayEmails.size} sélectionné{selectedMondayEmails.size > 1 ? 's' : ''}</strong>
              </span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => {
                    const next = new Set(selectedMondayEmails);
                    filteredMondayClients.forEach((c) => {
                      if (!existingEmails?.has(c.email)) next.add(c.email);
                    });
                    setSelectedMondayEmails(next);
                  }}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '8px',
                    border: '1px solid #39A9DC',
                    backgroundColor: '#EBF6FC',
                    color: '#1B4565',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Tout cocher ({filteredMondayClients.filter((c) => !existingEmails?.has(c.email)).length})
                </button>
                {selectedMondayEmails.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedMondayEmails(new Set())}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      color: '#64748B',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Tout décocher
                  </button>
                )}
              </div>
            </div>

            <div style={{ maxHeight: '220px', overflowY: 'auto', border: '1px solid #DCEBF5', borderRadius: '10px' }}>
              {filteredMondayClients.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', fontSize: '12px', color: '#64748B' }}>
                  Aucun client ne correspond à ces filtres.
                </div>
              ) : (
                filteredMondayClients.slice(0, 200).map((c) => {
                  const alreadyIn = Boolean(existingEmails?.has(c.email));
                  const checked = selectedMondayEmails.has(c.email);
                  return (
                    <div
                      key={c.email}
                      onClick={() => {
                        if (alreadyIn) return;
                        setSelectedMondayEmails((prev) => {
                          const next = new Set(prev);
                          if (next.has(c.email)) next.delete(c.email);
                          else next.add(c.email);
                          return next;
                        });
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '8px 11px',
                        borderTop: '1px solid #EEF5FA',
                        backgroundColor: alreadyIn ? '#F8FAFC' : checked ? '#EBF6FC' : '#FFFFFF',
                        cursor: alreadyIn ? 'default' : 'pointer',
                        opacity: alreadyIn ? 0.65 : 1,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                        {alreadyIn ? (
                          <Check size={15} color="#059669" />
                        ) : checked ? (
                          <CheckSquare size={15} color="#39A9DC" />
                        ) : (
                          <Square size={15} color="#94A3B8" />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {c.company || c.name || c.email}
                          </div>
                          <div style={{ fontSize: '11px', color: '#3989B7', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {c.name && c.company ? `${c.name} · ` : ''}
                            {c.email}
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#64748B', whiteSpace: 'nowrap', flexShrink: 0 }}>
                        {alreadyIn ? (
                          <span style={{ color: '#047857', fontWeight: 800 }}>Déjà dans le groupe</span>
                        ) : (
                          [c.ville, c.animateur].filter(Boolean).join(' · ') || '—'
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ONGLET 3 : AJOUT RAPIDE 1 CONTACT + COPIER-COLLER EN MASSE */}
        {tab === 'manual' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {/* Ajout 1 contact propre */}
            <div
              style={{
                backgroundColor: '#F4F9FC',
                border: '1px solid #DCEBF5',
                borderRadius: '11px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#1B4565' }}>
                Ajouter 1 contact rapidement
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '7px' }}>
                <input
                  type="text"
                  value={singleName}
                  onChange={(e) => setSingleName(e.target.value)}
                  placeholder="Interlocuteur (ex : M. Durand)"
                  style={{ height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid #C6DCEB', fontSize: '12px' }}
                />
                <input
                  type="text"
                  value={singleCompany}
                  onChange={(e) => setSingleCompany(e.target.value)}
                  placeholder="Société / Chantier"
                  style={{ height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid #C6DCEB', fontSize: '12px' }}
                />
                <input
                  type="email"
                  value={singleEmail}
                  onChange={(e) => setSingleEmail(e.target.value)}
                  placeholder="email@domaine.fr *"
                  style={{ height: '34px', padding: '0 10px', borderRadius: '8px', border: '1.5px solid #39A9DC', fontSize: '12px' }}
                />
                <input
                  type="text"
                  value={singlePhone}
                  onChange={(e) => setSinglePhone(e.target.value)}
                  placeholder="Téléphone (optionnel)"
                  style={{ height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid #C6DCEB', fontSize: '12px' }}
                />
              </div>
              <div>
                <button
                  type="button"
                  onClick={handleAddSingleManual}
                  disabled={!singleEmail.trim().includes('@')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: singleEmail.trim().includes('@') ? '#39A9DC' : '#CBD5E1',
                    color: '#FFFFFF',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: singleEmail.trim().includes('@') ? 'pointer' : 'not-allowed',
                  }}
                >
                  <Plus size={13} /> Ajouter ce contact à la liste
                </button>
              </div>
              {manualEntries.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '2px' }}>
                  {manualEntries.map((m) => (
                    <span
                      key={m.email}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '3px 8px',
                        borderRadius: '999px',
                        backgroundColor: '#E6F4FB',
                        color: '#1B4565',
                        fontSize: '11px',
                        fontWeight: 700,
                      }}
                    >
                      {m.name ? `${m.name} (${m.email})` : m.email}
                      <button
                        type="button"
                        onClick={() => setManualEntries((prev) => prev.filter((x) => x.email !== m.email))}
                        style={{ border: 'none', background: 'transparent', color: '#4E7694', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Copier-coller en masse */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#3989B7' }}>
                  Ou collez plusieurs contacts d’un coup (1 par ligne)
                </label>
                {bulkParsed.length > 0 && (
                  <span style={{ fontSize: '11px', fontWeight: 800, color: '#047857' }}>
                    ✓ {bulkParsed.length} e-mail{bulkParsed.length > 1 ? 's' : ''} détecté{bulkParsed.length > 1 ? 's' : ''}
                  </span>
                )}
              </div>
              <textarea
                rows={3}
                value={bulkPasteRaw}
                onChange={(e) => setBulkPasteRaw(e.target.value)}
                placeholder={'Jean Durand ; Pharmacie du Port ; contact@pharmacie.fr\nou collez simplement une colonne d’adresses e-mail'}
                style={{
                  width: '100%',
                  padding: '8px 11px',
                  borderRadius: '9px',
                  border: '1px solid #C6DCEB',
                  fontSize: '12px',
                  fontFamily: 'inherit',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          </div>
        )}

        {/* Barre récapitulative & validation */}
        {mode === 'inline' ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              paddingTop: '10px',
              borderTop: '1px solid #EBF3F9',
            }}
          >
            <span style={{ fontSize: '12px', fontWeight: 800, color: combinedReady.length > 0 ? '#047857' : '#64748B' }}>
              {combinedReady.length > 0
                ? `🎯 ${combinedReady.length} nouveau${combinedReady.length > 1 ? 'x' : ''} contact${combinedReady.length > 1 ? 's' : ''} prêt${combinedReady.length > 1 ? 's' : ''} à ajouter`
                : 'Sélectionnez un fichier, des clients Monday ou saisissez un e-mail ci-dessus'}
            </span>
            <button
              type="button"
              disabled={committing || combinedReady.length === 0}
              onClick={() => void handleInlineSubmit()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 15px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: combinedReady.length > 0 ? '#059669' : '#CBD5E1',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 800,
                cursor: committing || combinedReady.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              {committing ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              {committing
                ? 'Import en cours…'
                : `Importer ${combinedReady.length} contact${combinedReady.length > 1 ? 's' : ''}${groupLabel ? ` dans « ${groupLabel} »` : ''}`}
            </button>
          </div>
        ) : (
          combinedReady.length > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                padding: '8px 11px',
                borderRadius: '9px',
                backgroundColor: '#ECFDF5',
                border: '1px solid #A7F3D0',
                fontSize: '12px',
                fontWeight: 800,
                color: '#065F46',
              }}
            >
              <span>
                🎯 {combinedReady.length} contact{combinedReady.length > 1 ? 's' : ''} unique{combinedReady.length > 1 ? 's' : ''} prêt{combinedReady.length > 1 ? 's' : ''} à être enregistré{combinedReady.length > 1 ? 's' : ''} dans ce groupe
              </span>
              <button
                type="button"
                onClick={resetAllSources}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#047857',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                Tout vider
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
}
