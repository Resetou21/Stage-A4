import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ExternalLink,
  FileSpreadsheet,
  LayoutGrid,
  RefreshCw,
  Search,
  Table2,
  UserCheck,
} from 'lucide-react';
import { HubKey } from '../config/hubPermissions';
import {
  InboxItem,
  InboxSeverity,
  isInboxItemVisibleForHubs,
} from '../services/inboxService';

interface AlertesGlobalViewProps {
  monday: any;
  items: InboxItem[];
  loading: boolean;
  hiddenHubs: HubKey[];
  currentUserName: string;
  onRefresh: () => void;
  onNavigateView: (view: string, section?: string) => void;
}

interface FlatAlertRow {
  rowKey: string;
  severity: InboxSeverity;
  hubLabel: string;
  sourceBoardName: string;
  alertTitle: string;
  elementTitle: string;
  person: string;
  meta: string;
  badge: string;
  mondayItemId?: string;
  mondayBoardId?: string;
  targetView?: string;
  targetSection?: string;
}

const norm = (s?: string) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const SEV_META: Record<InboxSeverity, { label: string; bg: string; color: string; rank: number }> = {
  critical: { label: 'Critique', bg: '#FEE2E2', color: '#B91C1C', rank: 0 },
  warning: { label: 'À suivre', bg: '#FFEDD5', color: '#C2410C', rank: 1 },
  info: { label: 'Info', bg: '#EBF6FC', color: '#1B4565', rank: 2 },
  success: { label: 'OK', bg: '#DCFCE7', color: '#0E7042', rank: 3 },
};

type SortCol = 'severity' | 'hub' | 'alert' | 'element' | 'person' | 'badge';

export default function AlertesGlobalView({
  monday,
  items,
  loading,
  hiddenHubs,
  currentUserName,
  onRefresh,
  onNavigateView,
}: AlertesGlobalViewProps) {
  const [viewMode, setViewMode] = useState<'table' | 'fiches'>('table');
  const [selectedPerson, setSelectedPerson] = useState<string>('AUTO_ME');
  const [selectedHub, setSelectedHub] = useState<string>('ALL');
  const [selectedSev, setSelectedSev] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState<SortCol>('severity');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Uniquement les alertes des Hubs affichés par l'utilisateur
  const visibleAlertGroups = useMemo(() => {
    return items.filter(
      (it) => it.tab === 'alerts' && isInboxItemVisibleForHubs(it, hiddenHubs)
    );
  }, [items, hiddenHubs]);

  // Aplatissement en lignes de tableau global (1 ligne = 1 élément d'alerte)
  const allRows: FlatAlertRow[] = useMemo(() => {
    const out: FlatAlertRow[] = [];
    for (const grp of visibleAlertGroups) {
      const boardName = grp.sourceBoardName || grp.hubLabel;
      if (Array.isArray(grp.details) && grp.details.length > 0) {
        grp.details.forEach((d, idx) => {
          out.push({
            rowKey: `${grp.id}_${d.id}_${idx}`,
            severity: grp.severity,
            hubLabel: grp.hubLabel,
            sourceBoardName: boardName,
            alertTitle: grp.title,
            elementTitle: d.title,
            person: (d.person || d.meta || 'Non assigné').trim(),
            meta: d.meta || '',
            badge: d.badge || '',
            mondayItemId: d.mondayItemId,
            mondayBoardId: d.mondayBoardId || grp.sourceBoardId,
            targetView: grp.targetView,
            targetSection: grp.targetSection,
          });
        });
      } else {
        out.push({
          rowKey: grp.id,
          severity: grp.severity,
          hubLabel: grp.hubLabel,
          sourceBoardName: boardName,
          alertTitle: grp.title,
          elementTitle: grp.subtitle || grp.title,
          person: grp.author || 'Équipe',
          meta: grp.body || '',
          badge: '',
          mondayItemId: grp.mondayItemId,
          mondayBoardId: grp.mondayBoardId || grp.sourceBoardId,
          targetView: grp.targetView,
          targetSection: grp.targetSection,
        });
      }
    }
    return out;
  }, [visibleAlertGroups]);

  const myFirst = norm(currentUserName).split(/\s+/)[0] || '';

  const matchesCurrentUser = (person: string): boolean => {
    if (!myFirst || myFirst.length < 3) return false;
    return norm(person).includes(myFirst);
  };

  const myRowsCount = useMemo(
    () => allRows.filter((r) => matchesCurrentUser(r.person)).length,
    [allRows, currentUserName]
  );

  // Si AUTO_ME et l'utilisateur a des alertes à son nom -> filtre sur lui ; sinon affiche toutes ses alertes Hubs visibles
  const effectivePersonFilter =
    selectedPerson === 'AUTO_ME' ? (myRowsCount > 0 ? '__ME__' : 'ALL') : selectedPerson;

  const availablePersons = useMemo(() => {
    const map = new Map<string, number>();
    allRows.forEach((r) => {
      const p = r.person || 'Non assigné';
      map.set(p, (map.get(p) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
  }, [allRows]);

  const availableHubs = useMemo(() => {
    const set = new Set<string>();
    allRows.forEach((r) => set.add(r.hubLabel));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const q = norm(search);
    const list = allRows.filter((r) => {
      if (effectivePersonFilter === '__ME__' && !matchesCurrentUser(r.person)) return false;
      if (
        effectivePersonFilter !== 'ALL' &&
        effectivePersonFilter !== '__ME__' &&
        r.person !== effectivePersonFilter
      ) {
        return false;
      }
      if (selectedHub !== 'ALL' && r.hubLabel !== selectedHub) return false;
      if (selectedSev !== 'ALL' && r.severity !== selectedSev) return false;
      if (!q) return true;
      return norm(`${r.hubLabel} ${r.sourceBoardName} ${r.alertTitle} ${r.elementTitle} ${r.person} ${r.meta} ${r.badge}`).includes(q);
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      switch (sortCol) {
        case 'severity':
          return (SEV_META[a.severity].rank - SEV_META[b.severity].rank) * mult;
        case 'hub':
          return a.hubLabel.localeCompare(b.hubLabel, 'fr') * mult;
        case 'alert':
          return a.alertTitle.localeCompare(b.alertTitle, 'fr') * mult;
        case 'element':
          return a.elementTitle.localeCompare(b.elementTitle, 'fr') * mult;
        case 'person':
          return a.person.localeCompare(b.person, 'fr') * mult;
        case 'badge':
          return a.badge.localeCompare(b.badge, 'fr') * mult;
        default:
          return 0;
      }
    });
    return list;
  }, [allRows, effectivePersonFilter, selectedHub, selectedSev, search, sortCol, sortDir]);

  // Regroupement par Fiche / Tableau source pour la vue « Format Fiches »
  const groupedFiches = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        sourceBoardName: string;
        hubLabel: string;
        alertTitle: string;
        severity: InboxSeverity;
        targetView?: string;
        targetSection?: string;
        mondayBoardId?: string;
        rows: FlatAlertRow[];
      }
    >();
    filteredRows.forEach((r) => {
      const k = `${r.hubLabel}__${r.alertTitle}`;
      const existing = map.get(k);
      if (existing) {
        existing.rows.push(r);
      } else {
        map.set(k, {
          key: k,
          sourceBoardName: r.sourceBoardName,
          hubLabel: r.hubLabel,
          alertTitle: r.alertTitle,
          severity: r.severity,
          targetView: r.targetView,
          targetSection: r.targetSection,
          mondayBoardId: r.mondayBoardId,
          rows: [r],
        });
      }
    });
    return Array.from(map.values()).sort(
      (a, b) => SEV_META[a.severity].rank - SEV_META[b.severity].rank || a.alertTitle.localeCompare(b.alertTitle, 'fr')
    );
  }, [filteredRows]);

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  const openMondayItem = (itemId?: string, boardId?: string) => {
    if (!itemId) return;
    try {
      monday.execute('openItemCard', { itemId: Number(itemId) });
    } catch {
      const url = boardId
        ? `https://groupefacility.monday.com/boards/${boardId}/pulses/${itemId}`
        : `https://groupefacility.monday.com/pulses/${itemId}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      className="hub-view-container"
      style={{
        padding: '24px 32px 60px',
        maxWidth: '1380px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* En-tête */}
      <div
        style={{
          background: 'linear-gradient(135deg, #1B4565 0%, #2B6D98 58%, #39A9DC 100%)',
          borderRadius: '20px',
          padding: '22px 26px',
          color: '#FFFFFF',
          marginBottom: '18px',
          boxShadow: '0 14px 32px rgba(27, 69, 101, 0.16)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '14px',
              backgroundColor: 'rgba(247, 172, 55, 0.22)',
              border: '1.5px solid rgba(247, 172, 55, 0.65)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <AlertTriangle size={24} color="#F7AC37" />
          </div>
          <div>
            <h1 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '21px', fontWeight: 900, color: '#FFFFFF' }}>
              Tableau Alertes Global &amp; Fiches Tableaux
            </h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: 'rgba(255,255,255,0.88)' }}>
              Toutes les alertes de vos Hubs affichés, triées par personne concernée, avec redirection directe vers l’endroit exact.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              backgroundColor: 'rgba(255,255,255,0.16)',
              border: '1px solid rgba(255,255,255,0.32)',
              borderRadius: '10px',
              padding: '3px',
              gap: '3px',
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode('table')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '7px',
                border: 'none',
                backgroundColor: viewMode === 'table' ? '#FFFFFF' : 'transparent',
                color: viewMode === 'table' ? '#1B4565' : '#FFFFFF',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Table2 size={13} />
              <span>Tableau global</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('fiches')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '7px',
                border: 'none',
                backgroundColor: viewMode === 'fiches' ? '#FFFFFF' : 'transparent',
                color: viewMode === 'fiches' ? '#1B4565' : '#FFFFFF',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <LayoutGrid size={13} />
              <span>Format Fiches</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '10px',
              backgroundColor: '#F7AC37',
              border: 'none',
              color: '#1B4565',
              fontSize: '12px',
              fontWeight: 800,
              cursor: loading ? 'wait' : 'pointer',
            }}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {/* Barre de filtres par Personne concernée, Hub, Gravité */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '14px',
          border: '1.5px solid #D7EAF5',
          padding: '12px 16px',
          marginBottom: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {myRowsCount > 0 && (
            <button
              type="button"
              onClick={() => setSelectedPerson('__ME__')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 12px',
                borderRadius: '9px',
                border: effectivePersonFilter === '__ME__' ? '1.5px solid #1B4565' : '1px solid #CBD5E1',
                backgroundColor: effectivePersonFilter === '__ME__' ? '#1B4565' : '#FFFFFF',
                color: effectivePersonFilter === '__ME__' ? '#FFFFFF' : '#1B4565',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <UserCheck size={13} />
              <span>Mes alertes ({currentUserName.split(/\s+/)[0]})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSelectedPerson('ALL')}
            style={{
              padding: '6px 12px',
              borderRadius: '9px',
              border: effectivePersonFilter === 'ALL' ? '1.5px solid #1B4565' : '1px solid #CBD5E1',
              backgroundColor: effectivePersonFilter === 'ALL' ? '#1B4565' : '#FFFFFF',
              color: effectivePersonFilter === 'ALL' ? '#FFFFFF' : '#1B4565',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Toutes les personnes
          </button>

          <select
            value={effectivePersonFilter === '__ME__' ? 'ALL' : effectivePersonFilter}
            onChange={(e) => setSelectedPerson(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: '9px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#F8FAFC',
              color: '#1B4565',
              fontSize: '12px',
              fontWeight: 700,
              outline: 'none',
            }}
          >
            <option value="ALL">Personne concernée : Toutes</option>
            {availablePersons.map(([name]) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>

          <select
            value={selectedHub}
            onChange={(e) => setSelectedHub(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: '9px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#F8FAFC',
              color: '#1B4565',
              fontSize: '12px',
              fontWeight: 700,
              outline: 'none',
            }}
          >
            <option value="ALL">Hub : Tous mes Hubs affichés</option>
            {availableHubs.map((h) => (
              <option key={h} value={h}>{h}</option>
            ))}
          </select>

          <select
            value={selectedSev}
            onChange={(e) => setSelectedSev(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: '9px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#F8FAFC',
              color: '#1B4565',
              fontSize: '12px',
              fontWeight: 700,
              outline: 'none',
            }}
          >
            <option value="ALL">Gravité : Toutes</option>
            <option value="critical">Critiques</option>
            <option value="warning">À suivre</option>
            <option value="info">Informations</option>
          </select>
        </div>

        <div style={{ position: 'relative', flex: '0 1 260px', minWidth: '180px' }}>
          <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer chantier, machine, personne…"
            style={{
              width: '100%',
              padding: '6px 10px 6px 30px',
              borderRadius: '9px',
              border: '1px solid #CBD5E1',
              fontSize: '12px',
              color: '#1B4565',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
      </div>

      {filteredRows.length === 0 ? (
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            border: '1.5px solid #D7EAF5',
            padding: '48px 20px',
            textAlign: 'center',
            color: '#64748B',
          }}
        >
          <FileSpreadsheet size={32} color="#B7D8EA" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontSize: '15px', fontWeight: 800, color: '#1B4565' }}>
            Aucune alerte active pour cette sélection
          </div>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px' }}>
            Seuls les Hubs actuellement affichés dans votre espace sont pris en compte.
          </p>
        </div>
      ) : viewMode === 'table' ? (
        /* VUE TABLEAU GLOBAL UNIFIÉ */
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            border: '1.5px solid #D7EAF5',
            overflow: 'hidden',
            boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
          }}
        >
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr style={{ backgroundColor: '#F8FBFD', borderBottom: '1.5px solid #D7EAF5', textAlign: 'left' }}>
                  {(
                    [
                      { key: 'severity' as SortCol, label: 'Gravité' },
                      { key: 'hub' as SortCol, label: 'Hub / Tableau' },
                      { key: 'alert' as SortCol, label: 'Type d’alerte' },
                      { key: 'element' as SortCol, label: 'Élément concerné' },
                      { key: 'person' as SortCol, label: 'Personne concernée' },
                      { key: 'badge' as SortCol, label: 'Statut / Date' },
                    ]
                  ).map((col) => {
                    const active = sortCol === col.key;
                    return (
                      <th
                        key={col.key}
                        onClick={() => toggleSort(col.key)}
                        style={{
                          padding: '11px 12px',
                          color: active ? '#1B4565' : '#3989B7',
                          fontWeight: 800,
                          cursor: 'pointer',
                          userSelect: 'none',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          {col.label}
                          {active ? (
                            sortDir === 'asc' ? <ArrowUp size={12} color="#39A9DC" /> : <ArrowDown size={12} color="#39A9DC" />
                          ) : (
                            <ArrowUpDown size={11} color="#B7D8EA" />
                          )}
                        </span>
                      </th>
                    );
                  })}
                  <th style={{ padding: '11px 12px', color: '#1B4565', fontWeight: 800, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const sev = SEV_META[row.severity];
                  return (
                    <tr key={row.rowKey} style={{ borderBottom: '1px solid #EBF6FC' }}>
                      <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: sev.bg,
                            color: sev.color,
                          }}
                        >
                          {sev.label}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <div style={{ fontWeight: 800, color: '#1B4565' }}>{row.hubLabel}</div>
                        <div style={{ fontSize: '10.5px', color: '#64748B' }}>{row.sourceBoardName}</div>
                      </td>
                      <td style={{ padding: '10px 12px', color: '#334155', fontWeight: 700 }}>{row.alertTitle}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <div style={{ fontWeight: 800, color: '#0F172A' }}>{row.elementTitle}</div>
                        {row.meta && row.meta !== row.person && (
                          <div style={{ fontSize: '10.5px', color: '#64748B' }}>{row.meta}</div>
                        )}
                      </td>
                      <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: matchesCurrentUser(row.person) ? '#EBF6FC' : '#F1F5F9',
                            color: matchesCurrentUser(row.person) ? '#1B4565' : '#475569',
                          }}
                        >
                          {row.person}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px', whiteSpace: 'nowrap', fontWeight: 700, color: '#475569' }}>
                        {row.badge || '—'}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {row.targetView && (
                            <button
                              type="button"
                              onClick={() => onNavigateView(row.targetView!, row.targetSection)}
                              style={{
                                padding: '4px 9px',
                                borderRadius: '7px',
                                border: '1px solid #B7D8EA',
                                backgroundColor: '#EBF6FC',
                                color: '#1B4565',
                                fontSize: '11px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              Ouvrir Hub →
                            </button>
                          )}
                          {row.mondayItemId && (
                            <button
                              type="button"
                              onClick={() => openMondayItem(row.mondayItemId, row.mondayBoardId)}
                              title="Ouvrir la fiche Monday"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '4px 8px',
                                borderRadius: '7px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
                                color: '#475569',
                                fontSize: '11px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <span>Fiche</span>
                              <ExternalLink size={10} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* VUE FORMAT FICHES PAR TABLEAU CONCERNÉ */
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 440px), 1fr))',
            gap: '16px',
          }}
        >
          {groupedFiches.map((fiche) => {
            const sev = SEV_META[fiche.severity];
            return (
              <div
                key={fiche.key}
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '18px',
                  border: '1.5px solid #D7EAF5',
                  borderTop: `4px solid ${sev.color}`,
                  padding: '16px 18px',
                  boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '4px' }}>
                      <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 7px', borderRadius: '6px', backgroundColor: '#EBF6FC', color: '#1B4565' }}>
                        {fiche.hubLabel}
                      </span>
                      <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', backgroundColor: sev.bg, color: sev.color }}>
                        {sev.label}
                      </span>
                    </div>
                    <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '14.5px', fontWeight: 900, color: '#1B4565' }}>
                      {fiche.alertTitle}
                    </h3>
                    <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px' }}>
                      Tableau source : <strong>{fiche.sourceBoardName}</strong>
                    </div>
                  </div>
                  {fiche.targetView && (
                    <button
                      type="button"
                      onClick={() => onNavigateView(fiche.targetView!, fiche.targetSection)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '8px',
                        border: '1px solid #B7D8EA',
                        backgroundColor: '#EBF6FC',
                        color: '#1B4565',
                        fontSize: '11px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                    >
                      Ouvrir dans le Hub →
                    </button>
                  )}
                </div>

                <div
                  style={{
                    borderRadius: '11px',
                    border: '1px solid #E2EFF7',
                    overflow: 'hidden',
                    maxHeight: '280px',
                    overflowY: 'auto',
                  }}
                >
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F8FBFD', borderBottom: '1px solid #E2EFF7', textAlign: 'left' }}>
                        <th style={{ padding: '7px 10px', color: '#3989B7', fontWeight: 800 }}>Élément</th>
                        <th style={{ padding: '7px 8px', color: '#3989B7', fontWeight: 800 }}>Personne</th>
                        <th style={{ padding: '7px 8px', color: '#3989B7', fontWeight: 800, textAlign: 'right' }}>Info</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fiche.rows.map((r) => (
                        <tr
                          key={r.rowKey}
                          onClick={() => openMondayItem(r.mondayItemId, r.mondayBoardId)}
                          style={{ borderTop: '1px solid #F1F5F9', cursor: r.mondayItemId ? 'pointer' : 'default' }}
                        >
                          <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0F172A' }}>{r.elementTitle}</td>
                          <td style={{ padding: '7px 8px', color: '#475569', fontWeight: 600 }}>{r.person}</td>
                          <td style={{ padding: '7px 8px', textAlign: 'right', color: '#64748B', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {r.badge || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
