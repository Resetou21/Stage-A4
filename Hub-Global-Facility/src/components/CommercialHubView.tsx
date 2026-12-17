import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Euro,
  ExternalLink,
  Filter,
  Loader2,
  MapPin,
  PackageCheck,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  BOARD_CHANTIERS_ID,
  BOARD_RELANCE_ID,
  ChantierCommercial,
  RelanceDevisItem,
  cleanChantierName,
  fetchCommercialDataset,
  getCachedCommercialData,
  getUniqueLostChantiers,
  getUniqueNewChantiers,
  isChantierNewUnder3Months,
  isCommercialCacheFresh,
  isExpiredNewBadgeChantier,
  removeNewBadgeFromChantier,
} from '../services/commercialService';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import HubTabBar, { HubTabItem } from './HubTabBar';
import ProspectionCampaignsView from './ProspectionCampaignsView';
import BrevoCampaignsGroupsPanel from './BrevoCampaignsGroupsPanel';
import {
  CaDonutChart,
  GainsLossesBarChart,
  GainsLossesPeriodDetail,
  SectorBalanceChart,
} from './CommercialCharts';

interface CommercialHubViewProps {
  monday: any;
  initialSection?: string;
  sectionNonce?: number;
  enableProspectionTab?: boolean;
  currentUserName?: string;
}

const formatNumber = (n: number): string =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n);

const formatDateFr = (iso: string): string => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

const getCaSortOrder = (label: string): number => {
  const l = label.toLowerCase();
  if (!l) return 0;
  if (l.includes('0') && l.includes('5')) return 1;
  if (l.includes('5') && l.includes('20')) return 2;
  if (l.includes('20') && l.includes('50')) return 3;
  if (l.includes('50') && l.includes('100')) return 4;
  if (l.includes('plus') || l.includes('>')) return 5;
  return 0;
};

type SortKey = 'name' | 'ville' | 'activite' | 'ca' | 'date' | 'provenance' | 'animateur';

const buildBreakdown = (
  items: ChantierCommercial[],
  getter: (c: ChantierCommercial) => string
) => {
  const map = new Map<string, { label: string; count: number }>();
  const missingItems: ChantierCommercial[] = [];

  items.forEach((c) => {
    const raw = getter(c).trim();
    if (!raw) {
      missingItems.push(c);
      return;
    }
    const cur = map.get(raw) || { label: raw, count: 0 };
    cur.count += 1;
    map.set(raw, cur);
  });

  const rows = Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return {
    rows,
    missingCount: missingItems.length,
    missingItems,
    knownTotal: items.length - missingItems.length,
    total: items.length,
  };
};

export default function CommercialHubView({
  monday,
  initialSection,
  sectionNonce,
  enableProspectionTab = false,
  currentUserName,
}: CommercialHubViewProps) {
  const [hubMode, setHubMode] = useState<'portefeuille' | 'prospection'>(() =>
    enableProspectionTab && initialSection === 'prospection' ? 'prospection' : 'portefeuille'
  );
  const [prospectionSubTab, setProspectionSubTab] = useState<'campaigns' | 'groups' | 'prospects'>('campaigns');
  const [prospectionToast, setProspectionToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [activeNavTab, setActiveNavTab] = useState<string>(() =>
    enableProspectionTab && initialSection === 'prospection'
      ? 'prospection'
      : initialSection === 'graphiques' || initialSection === 'portefeuille'
        ? initialSection
        : 'kpis'
  );
  const initialCache = getCachedCommercialData();
  const [items, setItems] = useState<ChantierCommercial[]>(() => initialCache?.items || []);
  const [relances, setRelances] = useState<RelanceDevisItem[]>(() => initialCache?.relances || []);
  const [loading, setLoading] = useState<boolean>(() => !initialCache);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string>(() => initialCache?.syncTime || '');

  const currentYearStr = String(new Date().getFullYear());
  const [selectedYear, setSelectedYear] = useState<string>(currentYearStr);
  const [selectedAnim, setSelectedAnim] = useState<string>('all');
  const [selectedCa, setSelectedCa] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'actifs' | 'nouveaux' | 'perdus' | 'sensibles'>('actifs');
  const [activiteSource, setActiviteSource] = useState<'chantiers' | 'relance' | 'relance_signes'>('chantiers');
  const [provenanceSource, setProvenanceSource] = useState<'devis' | 'signes' | 'contrats'>('devis');
  const [kpiModal, setKpiModal] = useState<'actifs' | 'nouveaux' | 'perdus' | 'hygiene' | null>(null);
  const [kpiModalSearch, setKpiModalSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Modale de nettoyage des badges « 🆕 » dépassant 3 mois sur Monday
  const [newBadgeCleanupModal, setNewBadgeCleanupModal] = useState(false);
  const [cleaningBadgeIds, setCleaningBadgeIds] = useState<Record<string, boolean>>({});
  const [cleaningAllBadges, setCleaningAllBadges] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);

  // Modales de vérification pour Graphiques (Gains/Pertes, Provenance Devis, Secteur, Activité, Motif)
  const [gainsPeriodModal, setGainsPeriodModal] = useState<GainsLossesPeriodDetail | null>(null);
  const [gainsPeriodTab, setGainsPeriodTab] = useState<'gains' | 'losses'>('gains');
  const [relanceDetailModal, setRelanceDetailModal] = useState<{ title: string; subtitle: string; rows: RelanceDevisItem[] } | null>(null);
  const [customChantiersModal, setCustomChantiersModal] = useState<{ title: string; subtitle: string; rows: ChantierCommercial[] } | null>(null);
  const [drillSearch, setDrillSearch] = useState('');

  const openMondayItem = (itemId: string, boardId: number = BOARD_CHANTIERS_ID) => {
    try {
      monday.execute('openItemCard', { itemId: Number(itemId) });
    } catch {
      window.open(`https://groupefacility.monday.com/boards/${boardId}/pulses/${itemId}`, '_blank', 'noopener,noreferrer');
    }
  };

  const scrollToCommercialSection = (id: string) => {
    const el = document.getElementById(`commercial-sec-${id}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    if (!initialSection) return;
    if (initialSection === 'prospection' && enableProspectionTab) {
      setHubMode('prospection');
      setActiveNavTab('prospection');
      return;
    }
    setHubMode('portefeuille');
    setActiveNavTab(
      initialSection === 'graphiques' || initialSection === 'portefeuille' ? initialSection : 'kpis'
    );
    const t = window.setTimeout(() => scrollToCommercialSection(initialSection), 180);
    return () => window.clearTimeout(t);
  }, [initialSection, sectionNonce, enableProspectionTab]);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const loadData = async (force = false) => {
    const cached = getCachedCommercialData();
    if (!force && cached && isCommercialCacheFresh(cached)) {
      setItems(cached.items);
      setRelances(cached.relances || []);
      setLastSync(cached.syncTime);
      setLoading(false);
      return;
    }

    // Stale-while-revalidate : si on a déjà des données, on n'affiche jamais d'écran blanc
    if (cached && cached.items.length > 0) {
      setItems(cached.items);
      setRelances(cached.relances || []);
      setLastSync(cached.syncTime);
      setLoading(false);
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    setError(null);
    try {
      const ds = await fetchCommercialDataset(monday, force);
      setItems(ds.items);
      setRelances(ds.relances || []);
      setLastSync(ds.syncTime);
    } catch (err: any) {
      setError(err?.message || 'Impossible de charger les données du Tableau Complet Chantier.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  // Années détectées dynamiquement (Chantiers + Devis/Relances + année civile courante -> auto 2027, 2028...)
  const availableYears = useMemo(() => {
    const yrs = new Set<string>([currentYearStr]);
    items.forEach((c) => {
      if (c.dateDebut && c.dateDebut.length >= 4) yrs.add(c.dateDebut.slice(0, 4));
      if (c.dateFin && c.dateFin.length >= 4) yrs.add(c.dateFin.slice(0, 4));
    });
    relances.forEach((r) => {
      if (r.date && r.date.length >= 4) yrs.add(r.date.slice(0, 4));
    });
    return Array.from(yrs)
      .filter((y) => /^\d{4}$/.test(y))
      .sort((a, b) => b.localeCompare(a));
  }, [items, relances, currentYearStr]);

  // Animatrices disponibles (inclut "Non assigné" si présent)
  const availableAnims = useMemo(() => {
    const map = new Map<string, number>();
    items.forEach((c) => {
      if (c.groupId === 'topics') {
        const key = c.animateur.trim() || 'Non assigné';
        map.set(key, (map.get(key) || 0) + 1);
      }
    });
    return Array.from(map.entries()).sort((a, b) => {
      if (a[0] === 'Non assigné') return 1;
      if (b[0] === 'Non assigné') return -1;
      return b[1] - a[1];
    });
  }, [items]);

  // Tranches de CA disponibles
  const availableCaBrackets = useMemo(() => {
    const map = new Map<string, number>();
    items.forEach((c) => {
      if (c.groupId === 'topics') {
        const k = c.caAnnuel.trim() || 'Non renseigné';
        map.set(k, (map.get(k) || 0) + 1);
      }
    });
    return Array.from(map.entries());
  }, [items]);

  // Options pour FacilitySelect
  const yearOptions: FacilitySelectOption[] = useMemo(
    () => [
      ...availableYears.map((y) => ({
        value: y,
        label: y === currentYearStr ? `Année ${y} (en cours)` : `Année ${y}`,
      })),
      { value: 'all', label: 'Toutes les années' },
    ],
    [availableYears, currentYearStr]
  );

  const animOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: 'all', label: 'Tous les secteurs' },
      ...availableAnims.map(([name, count]) => ({
        value: name,
        label: name,
        badge: `${count}`,
      })),
    ],
    [availableAnims]
  );

  const caOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: 'all', label: 'Toutes tranches de CA' },
      ...availableCaBrackets.map(([label, count]) => ({
        value: label,
        label,
        badge: `${count}`,
      })),
    ],
    [availableCaBrackets]
  );

  // Filtrage par animatrice (gère aussi "Non assigné")
  const animFiltered = useMemo(() => {
    if (selectedAnim === 'all') return items;
    return items.filter((c) => (c.animateur.trim() || 'Non assigné') === selectedAnim);
  }, [items, selectedAnim]);

  // Filtrage additionnel par tranche CA
  const scopedItems = useMemo(() => {
    if (selectedCa === 'all') return animFiltered;
    return animFiltered.filter((c) => (c.caAnnuel.trim() || 'Non renseigné') === selectedCa);
  }, [animFiltered, selectedCa]);

  // Segmentation métier des groupes
  const activeChantiersAllCa = useMemo(
    () => animFiltered.filter((c) => c.groupId === 'topics'),
    [animFiltered]
  );

  const activeChantiers = useMemo(
    () => scopedItems.filter((c) => c.groupId === 'topics'),
    [scopedItems]
  );

  // Sources uniques dédupliquées (Gains / Pertes — 100 % alignées entre KPIs et Graphiques)
  const uniqueNewAllYears = useMemo(() => getUniqueNewChantiers(scopedItems), [scopedItems]);
  const uniqueLostAllYears = useMemo(() => getUniqueLostChantiers(scopedItems), [scopedItems]);

  const nouveauxChantiers = useMemo(() => {
    if (selectedYear === 'all') return uniqueNewAllYears;
    return uniqueNewAllYears.filter((c) => c.dateDebut.startsWith(selectedYear));
  }, [uniqueNewAllYears, selectedYear]);

  const perdusChantiers = useMemo(() => {
    if (selectedYear === 'all') return uniqueLostAllYears;
    return uniqueLostAllYears.filter((c) => c.dateFin.startsWith(selectedYear));
  }, [uniqueLostAllYears, selectedYear]);

  const sensiblesChantiers = useMemo(
    () => activeChantiers.filter((c) => c.sensible),
    [activeChantiers]
  );

  // Chantiers actifs ayant encore l'emoji « 🆕 » dans leur nom Monday après 3 mois
  const expiredNewBadgeItems = useMemo(
    () => items.filter(isExpiredNewBadgeChantier),
    [items]
  );

  const handleCleanSingleNewBadge = async (c: ChantierCommercial) => {
    setCleaningBadgeIds((prev) => ({ ...prev, [c.id]: true }));
    setCleanupNotice(null);
    try {
      const newName = await removeNewBadgeFromChantier(monday, c.id, c.name);
      setItems((prev) => prev.map((it) => (it.id === c.id ? { ...it, name: newName } : it)));
      setCleanupNotice(`Badge 🆕 retiré sur Monday pour « ${newName} ».`);
    } catch (err: any) {
      setCleanupNotice(`Erreur : ${err?.message || 'impossible de renommer sur Monday.'}`);
    } finally {
      setCleaningBadgeIds((prev) => ({ ...prev, [c.id]: false }));
    }
  };

  const handleCleanAllExpiredNewBadges = async () => {
    if (expiredNewBadgeItems.length === 0) return;
    setCleaningAllBadges(true);
    setCleanupNotice(null);
    let cleanedCount = 0;
    try {
      for (const c of expiredNewBadgeItems) {
        const newName = await removeNewBadgeFromChantier(monday, c.id, c.name);
        setItems((prev) => prev.map((it) => (it.id === c.id ? { ...it, name: newName } : it)));
        cleanedCount += 1;
      }
      setCleanupNotice(`${cleanedCount} chantier${cleanedCount > 1 ? 's' : ''} mis à jour sur Monday (badge 🆕 retiré).`);
    } catch (err: any) {
      setCleanupNotice(`Erreur après ${cleanedCount} fiche(s) : ${err?.message || 'renommage interrompu.'}`);
    } finally {
      setCleaningAllBadges(false);
    }
  };

  // KPIs agrégés
  const kpis = useMemo(() => {
    const hygieneCount = activeChantiers.filter((c) => c.hasHygiene).length;
    const hygienePct = activeChantiers.length > 0 ? Math.round((hygieneCount / activeChantiers.length) * 100) : 0;
    const soldeNet = nouveauxChantiers.length - perdusChantiers.length;

    return {
      actifs: activeChantiers.length,
      sensibles: sensiblesChantiers.length,
      nouveaux: nouveauxChantiers.length,
      perdus: perdusChantiers.length,
      soldeNet,
      hygieneCount,
      hygienePct,
    };
  }, [activeChantiers, nouveauxChantiers, perdusChantiers, sensiblesChantiers]);

  // Provenance issue du tableau Relance (Devis) strictement filtrée par année si sélectionnée
  const scopedRelances = useMemo(() => {
    return relances.filter((r) => {
      if (selectedYear !== 'all' && !(r.date && r.date.startsWith(selectedYear))) return false;
      if (provenanceSource === 'signes') return r.isSigned;
      if (provenanceSource === 'contrats') return r.type.toUpperCase() === 'CONTRAT';
      return true;
    });
  }, [relances, selectedYear, provenanceSource]);

  const relanceProvenanceBreakdown = useMemo(() => {
    const map = new Map<string, { label: string; count: number; signed: number; ca: number; rows: RelanceDevisItem[] }>();
    let missingCount = 0;
    const missingRows: RelanceDevisItem[] = [];

    scopedRelances.forEach((r) => {
      const key = r.provenance.trim();
      if (!key) {
        missingCount += 1;
        missingRows.push(r);
        return;
      }
      const cur = map.get(key) || { label: key, count: 0, signed: 0, ca: 0, rows: [] };
      cur.count += 1;
      if (r.isSigned) cur.signed += 1;
      cur.ca += r.caAnnuel;
      cur.rows.push(r);
      map.set(key, cur);
    });

    const rows = Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    return { rows, missingCount, missingRows, knownTotal: scopedRelances.length - missingCount };
  }, [scopedRelances]);

  // Top Secteurs d'Activité sur le tableau Relance (filtré strictement par année + option Signés)
  const scopedRelancesActivite = useMemo(() => {
    return relances.filter((r) => {
      if (selectedYear !== 'all' && !(r.date && r.date.startsWith(selectedYear))) return false;
      if (activiteSource === 'relance_signes') return r.isSigned;
      return true;
    });
  }, [relances, selectedYear, activiteSource]);

  const relanceActiviteBreakdown = useMemo(() => {
    const map = new Map<string, { label: string; count: number; signed: number; ca: number; rows: RelanceDevisItem[] }>();
    let missingCount = 0;
    const missingRows: RelanceDevisItem[] = [];

    scopedRelancesActivite.forEach((r) => {
      const key = r.activite.trim();
      if (!key) {
        missingCount += 1;
        missingRows.push(r);
        return;
      }
      const cur = map.get(key) || { label: key, count: 0, signed: 0, ca: 0, rows: [] };
      cur.count += 1;
      if (r.isSigned) cur.signed += 1;
      cur.ca += r.caAnnuel;
      cur.rows.push(r);
      map.set(key, cur);
    });

    const rows = Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    return { rows, missingCount, missingRows, knownTotal: scopedRelancesActivite.length - missingCount };
  }, [scopedRelancesActivite]);

  // Répartitions analytiques complètes (aucune troncature : 100 % des fiches visibles)
  const activiteData = useMemo(() => buildBreakdown(activeChantiers, (c) => c.activite), [activeChantiers]);
  const raisonArretData = useMemo(() => buildBreakdown(perdusChantiers, (c) => c.raisonArret), [perdusChantiers]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'date' || key === 'ca' ? 'desc' : 'asc');
    }
  };

  // Liste affichée dans l'explorateur (filtrée + triée)
  const currentTabList = useMemo(() => {
    const base =
      activeTab === 'actifs'
        ? activeChantiers
        : activeTab === 'nouveaux'
        ? nouveauxChantiers
        : activeTab === 'perdus'
        ? perdusChantiers
        : sensiblesChantiers;

    const q = searchQuery.toLowerCase().trim();
    const filtered = q
      ? base.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.ville.toLowerCase().includes(q) ||
            c.activite.toLowerCase().includes(q) ||
            c.provenance.toLowerCase().includes(q) ||
            c.codeChantier.toLowerCase().includes(q) ||
            c.animateur.toLowerCase().includes(q) ||
            c.raisonArret.toLowerCase().includes(q)
        )
      : [...base];

    const mult = sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return cleanChantierName(a.name).localeCompare(cleanChantierName(b.name), 'fr') * mult;
        case 'ville':
          return (a.ville || 'zzz').localeCompare(b.ville || 'zzz', 'fr') * mult;
        case 'activite':
          return (a.activite || 'zzz').localeCompare(b.activite || 'zzz', 'fr') * mult;
        case 'ca':
          return (getCaSortOrder(a.caAnnuel) - getCaSortOrder(b.caAnnuel)) * mult;
        case 'date': {
          const da = activeTab === 'perdus' ? a.dateFin : a.dateDebut;
          const db = activeTab === 'perdus' ? b.dateFin : b.dateDebut;
          return (da || '').localeCompare(db || '') * mult;
        }
        case 'provenance':
          return (a.provenance || 'zzz').localeCompare(b.provenance || 'zzz', 'fr') * mult;
        case 'animateur':
          return (a.animateur || 'zzz').localeCompare(b.animateur || 'zzz', 'fr') * mult;
        default:
          return 0;
      }
    });

    return filtered;
  }, [activeTab, activeChantiers, nouveauxChantiers, perdusChantiers, sensiblesChantiers, searchQuery, sortKey, sortDir]);

  const hasActiveFilters = selectedYear !== currentYearStr || selectedAnim !== 'all' || selectedCa !== 'all';
  const periodLabel = selectedYear === 'all' ? 'Toutes années' : selectedYear;

  const renderAnalyticalCard = (
    title: string,
    subtitle: string,
    data: {
      rows: Array<{ label: string; count: number }>;
      missingCount: number;
      missingItems: ChantierCommercial[];
      knownTotal: number;
      total: number;
    },
    accentColor: string,
    emptyText: string,
    onRowClick?: (label: string) => void,
    onMissingClick?: () => void,
    badgeLabel?: string
  ) => {
    const maxVal = Math.max(1, ...data.rows.map((d) => d.count));
    const denom = Math.max(1, data.knownTotal);

    return (
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '18px',
          border: '1.5px solid #D7EAF5',
          padding: '18px 20px',
          boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <div>
          <div style={{ marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                {title}
              </h3>
              {badgeLabel && (
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: '999px',
                    backgroundColor: '#FFF4EB',
                    color: '#D66927',
                  }}
                >
                  {badgeLabel}
                </span>
              )}
            </div>
            <p style={{ margin: '2px 0 0 0', fontSize: '11.5px', color: '#64748B' }}>{subtitle}</p>
          </div>

          {data.rows.length === 0 ? (
            <div style={{ padding: '18px 0', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
              {emptyText}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {data.rows.map((row) => {
                const pctOfMax = Math.max(8, Math.round((row.count / maxVal) * 100));
                const share = Math.round((row.count / denom) * 100);
                return (
                  <div
                    key={row.label}
                    onClick={onRowClick ? () => onRowClick(row.label) : undefined}
                    title={onRowClick ? `Cliquer pour voir les ${row.count} fiches « ${row.label} »` : undefined}
                    style={{
                      cursor: onRowClick ? 'pointer' : 'default',
                      padding: '3px 4px',
                      margin: '-3px -4px',
                      borderRadius: '8px',
                      transition: 'background-color 0.12s ease',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        marginBottom: '4px',
                        fontSize: '12px',
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 700,
                          color: '#1B4565',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {row.label}
                      </span>
                      <span style={{ fontWeight: 800, color: accentColor, whiteSpace: 'nowrap', fontSize: '11.5px' }}>
                        {row.count} <span style={{ color: '#94A3B8', fontWeight: 600 }}>({share}%)</span>
                      </span>
                    </div>
                    <div
                      style={{
                        height: '7px',
                        borderRadius: '999px',
                        backgroundColor: '#EBF6FC',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${pctOfMax}%`,
                          height: '100%',
                          borderRadius: '999px',
                          backgroundColor: accentColor,
                          transition: 'width 0.35s ease',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div
          style={{
            paddingTop: '8px',
            borderTop: '1px dashed #E2EFF7',
            fontSize: '11px',
            color: '#64748B',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span>Total : {data.knownTotal} renseigné{data.knownTotal > 1 ? 's' : ''} / {data.total}</span>
          {data.missingCount > 0 ? (
            <button
              type="button"
              onClick={onMissingClick}
              style={{
                border: 'none',
                background: 'transparent',
                padding: 0,
                color: '#D66927',
                fontWeight: 800,
                fontSize: '11px',
                cursor: onMissingClick ? 'pointer' : 'default',
                textDecoration: onMissingClick ? 'underline' : 'none',
              }}
            >
              {data.missingCount} non renseigné{data.missingCount > 1 ? 's' : ''}
            </button>
          ) : (
            <strong style={{ color: '#0E7042' }}>100 % renseigné</strong>
          )}
        </div>
      </div>
    );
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
      {/* En-tête Commercial */}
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
          gap: '16px',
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
            <Briefcase size={24} color="#F7AC37" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '21px', fontWeight: 900, color: '#FFFFFF' }}>
                Hub Commercial &amp; Chantiers en Cours
              </h1>
              <span
                style={{
                  fontSize: '10.5px',
                  fontWeight: 800,
                  padding: '2px 9px',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(255,255,255,0.16)',
                  color: '#FEF6E7',
                  border: '1px solid rgba(255,255,255,0.28)',
                }}
              >
                Tableau Complet Chantier • En direct
              </span>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: 'rgba(255,255,255,0.86)' }}>
              Pilotage des chantiers en cours, dynamique gains/pertes, tranches de CA et provenances.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <a
            href={`https://groupefacility.monday.com/boards/${BOARD_CHANTIERS_ID}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 13px',
              borderRadius: '10px',
              backgroundColor: 'rgba(255,255,255,0.15)',
              border: '1px solid rgba(255,255,255,0.32)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            <span>Ouvrir Monday</span>
            <ExternalLink size={13} />
          </a>

          <button
            type="button"
            className="ui-btn"
            onClick={() => void loadData(true)}
            disabled={loading || refreshing}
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
              cursor: loading || refreshing ? 'wait' : 'pointer',
            }}
          >
            <RefreshCw size={13} className={loading || refreshing ? 'animate-spin' : ''} />
            <span>
              {loading || refreshing ? 'Synchronisation...' : lastSync ? `Actualiser (${lastSync})` : 'Actualiser'}
            </span>
          </button>
        </div>
      </div>

      {/* Barre d'onglets unifiée Groupe Facility (style Hub QHSE & Hub R. Secteur) */}
      <HubTabBar
        ariaLabel="Navigation Hub Commercial"
        activeId={hubMode === 'prospection' ? 'prospection' : activeNavTab}
        tabs={(
          [
            { id: 'kpis', label: 'Portefeuille & Indicateurs', shortLabel: 'Indicateurs' },
            { id: 'graphiques', label: 'Graphiques' },
            { id: 'portefeuille', label: 'Chantiers en cours', shortLabel: 'Chantiers', badge: kpis.actifs || undefined },
            ...(enableProspectionTab
              ? [
                  {
                    id: 'prospection',
                    label: 'Prospection & Campagnes',
                    shortLabel: 'Prospection',
                  },
                ]
              : []),
          ] as HubTabItem[]
        )}
        onSelect={(id) => {
          setActiveNavTab(id);
          if (id === 'prospection' && enableProspectionTab) {
            setHubMode('prospection');
            return;
          }
          const wasProspection = hubMode === 'prospection';
          setHubMode('portefeuille');
          if (wasProspection) {
            window.setTimeout(() => scrollToCommercialSection(id), 80);
          } else {
            scrollToCommercialSection(id);
          }
        }}
      />

      {enableProspectionTab && hubMode === 'prospection' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div
              style={{
                display: 'inline-flex',
                gap: '4px',
                padding: '4px',
                borderRadius: '12px',
                backgroundColor: '#FFFFFF',
                border: '1px solid #D7EAF5',
              }}
            >
              {(
                [
                  { id: 'campaigns' as const, label: '📊 Campagnes & Suivi Brevo' },
                  { id: 'groups' as const, label: '👥 Groupes & Clients Live' },
                  { id: 'prospects' as const, label: '🎯 Prospects 1-à-1 (Go)' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setProspectionSubTab(t.id)}
                  style={{
                    padding: '7px 13px',
                    borderRadius: '9px',
                    border: 'none',
                    backgroundColor: prospectionSubTab === t.id ? '#1B4565' : 'transparent',
                    color: prospectionSubTab === t.id ? '#FFFFFF' : '#3989B7',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {prospectionToast && (
              <div
                style={{
                  padding: '7px 12px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 800,
                  backgroundColor: prospectionToast.type === 'ok' ? '#ECFDF5' : '#FEF2F2',
                  color: prospectionToast.type === 'ok' ? '#047857' : '#B91C1C',
                  border: `1px solid ${prospectionToast.type === 'ok' ? '#A7F3D0' : '#FECACA'}`,
                }}
              >
                {prospectionToast.text}
              </div>
            )}
          </div>

          {prospectionSubTab === 'prospects' ? (
            <ProspectionCampaignsView monday={monday} currentUserName={currentUserName} />
          ) : (
            <BrevoCampaignsGroupsPanel
              mode={prospectionSubTab}
              onNotify={(t) => {
                setProspectionToast(t);
                window.setTimeout(() => setProspectionToast(null), 4500);
              }}
              onSwitchToCampaigns={() => setProspectionSubTab('campaigns')}
            />
          )}
        </div>
      ) : (
        <>

      {/* Barre de filtres custom FacilitySelect (zéro <select> natif) */}
      <div
        id="commercial-sec-kpis"
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '14px',
          border: '1.5px solid #D7EAF5',
          padding: '12px 16px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 800, color: '#1B4565' }}>
            <Filter size={14} color="#39A9DC" />
            Filtres :
          </span>

          <FacilitySelect
            value={selectedYear}
            options={yearOptions}
            onChange={setSelectedYear}
            icon={<Calendar size={13} color="#39A9DC" />}
            minWidth="185px"
          />

          <FacilitySelect
            value={selectedAnim}
            options={animOptions}
            onChange={setSelectedAnim}
            searchable
            icon={<Users size={13} color="#39A9DC" />}
            minWidth="195px"
          />

          <FacilitySelect
            value={selectedCa}
            options={caOptions}
            onChange={setSelectedCa}
            icon={<Euro size={13} color="#39A9DC" />}
            minWidth="195px"
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSelectedYear(currentYearStr);
                setSelectedAnim('all');
                setSelectedCa('all');
              }}
              style={{
                padding: '6px 11px',
                borderRadius: '9px',
                border: '1px solid #FDBA74',
                backgroundColor: '#FFF4EB',
                color: '#D66927',
                fontSize: '11.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              Réinitialiser ({currentYearStr})
            </button>
          )}
        </div>

        <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#3989B7' }}>
          {items.length} fiches synchronisées
        </span>
      </div>

      {error && (
        <div
          style={{
            padding: '14px 18px',
            borderRadius: '12px',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#DC2626',
            fontSize: '13px',
            fontWeight: 700,
            marginBottom: '18px',
          }}
        >
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            border: '1.5px solid #D7EAF5',
            padding: '60px 20px',
            textAlign: 'center',
            color: '#3989B7',
          }}
        >
          <Loader2 size={30} className="animate-spin" style={{ margin: '0 auto 12px', color: '#39A9DC' }} />
          <div style={{ fontSize: '14px', fontWeight: 800, color: '#1B4565' }}>
            Chargement des indicateurs commerciaux...
          </div>
          <div style={{ fontSize: '12px', color: '#64748B', marginTop: '4px' }}>
            Lecture optimisée du Tableau Complet Chantier (1976599627)
          </div>
        </div>
      ) : (
        <>
          {/* 4 KPIs Commerciaux */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 215px), 1fr))',
              gap: '14px',
              marginBottom: '20px',
            }}
          >
            <div
              className="kpi-interactive-card"
              onClick={() => {
                setKpiModalSearch('');
                setKpiModal('actifs');
              }}
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '16px',
                border: '1.5px solid #D7EAF5',
                borderLeft: '4px solid #39A9DC',
                padding: '16px 18px',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '6px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#3989B7' }}>CHANTIERS EN COURS</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#EBF6FC', color: '#3989B7' }}>
                    Parc actuel
                  </span>
                  <Building2 size={16} color="#39A9DC" />
                </span>
              </div>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '28px', fontWeight: 900, color: '#1B4565', lineHeight: 1.1 }}>
                {kpis.actifs}
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span>dont <strong style={{ color: '#D66927' }}>{kpis.sensibles} sensibles</strong></span>
                <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#3989B7' }}>Détail →</span>
              </div>
            </div>

            <div
              className="kpi-interactive-card"
              onClick={() => {
                setKpiModalSearch('');
                setKpiModal('nouveaux');
              }}
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '16px',
                border: '1.5px solid #D7EAF5',
                borderLeft: '4px solid #00C875',
                padding: '16px 18px',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '6px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#0E7042' }}>NOUVEAUX CHANTIERS</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#E6F9F1', color: '#0E7042' }}>
                    {periodLabel}
                  </span>
                  <TrendingUp size={16} color="#00C875" />
                </span>
              </div>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '28px', fontWeight: 900, color: '#0E7042', lineHeight: 1.1 }}>
                +{kpis.nouveaux}
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span>
                  {selectedYear === 'all' ? 'Toutes années (uniques)' : <>Démarrés en <strong>{selectedYear}</strong></>}
                </span>
                <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#0E7042' }}>Détail →</span>
              </div>
            </div>

            <div
              className="kpi-interactive-card"
              onClick={() => {
                setKpiModalSearch('');
                setKpiModal('perdus');
              }}
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '16px',
                border: '1.5px solid #D7EAF5',
                borderLeft: '4px solid #D66927',
                padding: '16px 18px',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '6px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#D66927' }}>CHANTIERS PERDUS</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#FFF4EB', color: '#D66927' }}>
                    {periodLabel}
                  </span>
                  <TrendingDown size={16} color="#D66927" />
                </span>
              </div>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '28px', fontWeight: 900, color: '#D66927', lineHeight: 1.1 }}>
                {kpis.perdus}
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span>
                  Solde net :{' '}
                  <strong style={{ color: kpis.soldeNet >= 0 ? '#0E7042' : '#D66927' }}>
                    {kpis.soldeNet >= 0 ? `+${kpis.soldeNet}` : kpis.soldeNet}
                  </strong>
                </span>
                <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#D66927' }}>Détail →</span>
              </div>
            </div>

            <div
              className="kpi-interactive-card"
              onClick={() => {
                setKpiModalSearch('');
                setKpiModal('hygiene');
              }}
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '16px',
                border: '1.5px solid #D7EAF5',
                borderLeft: '4px solid #F7AC37',
                padding: '16px 18px',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '6px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#B87414' }}>CONTRATS HYGIÈNE</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#FEF6E7', color: '#B87414' }}>
                    Parc actuel
                  </span>
                  <PackageCheck size={16} color="#F7AC37" />
                </span>
              </div>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '28px', fontWeight: 900, color: '#1B4565', lineHeight: 1.1 }}>
                {kpis.hygieneCount}
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span><strong>{kpis.hygienePct}%</strong> du parc équipé</span>
                <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#B87414' }}>Détail →</span>
              </div>
            </div>
          </div>

          {/* Ligne 1 : 2 Grands Graphiques SVG Interactifs (Gains vs Pertes + Donut Tranches CA) */}
          <div
            id="commercial-sec-graphiques"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 440px), 1fr))',
              gap: '16px',
              marginBottom: '18px',
              scrollMarginTop: '20px',
            }}
          >
            <GainsLossesBarChart
              allItems={scopedItems}
              selectedYear={selectedYear}
              availableYears={availableYears}
              onInspectPeriod={(detail) => {
                setDrillSearch('');
                setGainsPeriodTab(detail.gains.length > 0 ? 'gains' : 'losses');
                setGainsPeriodModal(detail);
              }}
            />
            <CaDonutChart
              activeChantiers={activeChantiersAllCa}
              selectedCa={selectedCa}
              onSelectCa={setSelectedCa}
            />
          </div>

          {/* Ligne 2 : Charge Secteurs + 3 Analyses détaillées (toutes cliquables) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))',
              gap: '16px',
              marginBottom: '24px',
            }}
          >
            <SectorBalanceChart
              activeChantiers={activeChantiers}
              selectedAnim={selectedAnim}
              onSelectAnim={setSelectedAnim}
              onInspectSector={(animName, sectorItems) => {
                setDrillSearch('');
                const sens = sectorItems.filter((c) => c.sensible).length;
                const hyg = sectorItems.filter((c) => c.hasHygiene).length;
                setCustomChantiersModal({
                  title: `Secteur ${animName} (${sectorItems.length} chantiers en cours)`,
                  subtitle: `${sens} sensible${sens > 1 ? 's' : ''} • ${hyg} contrat${hyg > 1 ? 's' : ''} hygiène — Tableau complet chantier.`,
                  rows: [...sectorItems].sort((a, b) => cleanChantierName(a.name).localeCompare(cleanChantierName(b.name), 'fr')),
                });
              }}
            />
            {/* CARTE TOP SECTEURS D'ACTIVITÉ : SWITCH CHANTIERS EN COURS <-> RELANCE (DEVIS) */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '18px',
                border: '1.5px solid #D7EAF5',
                padding: '18px 20px',
                boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ marginBottom: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                      Secteurs d’Activité
                    </h3>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 800,
                        padding: '2px 7px',
                        borderRadius: '999px',
                        backgroundColor: activiteSource === 'chantiers' ? '#EBF6FC' : '#E6F9F1',
                        color: activiteSource === 'chantiers' ? '#3989B7' : '#0E7042',
                      }}
                    >
                      {activiteSource === 'chantiers' ? 'Parc actuel' : periodLabel}
                    </span>
                  </div>
                  <p style={{ margin: '2px 0 0 0', fontSize: '11.5px', color: '#64748B' }}>
                    {activiteSource === 'chantiers'
                      ? `Tous les secteurs — ${activeChantiers.length} chantiers en cours`
                      : `Tableau Relance / Devis (${periodLabel})`}
                  </p>
                </div>

                {/* Switch Chantiers <-> Devis <-> Signés sur 1 seule ligne */}
                <div
                  style={{
                    display: 'inline-flex',
                    flexWrap: 'nowrap',
                    backgroundColor: '#F4F9FC',
                    border: '1px solid #D7EAF5',
                    borderRadius: '9px',
                    padding: '2px',
                    gap: '2px',
                    marginBottom: '12px',
                    maxWidth: '100%',
                  }}
                >
                  {(
                    [
                      { id: 'chantiers', label: 'Chantiers' },
                      { id: 'relance', label: 'Devis' },
                      { id: 'relance_signes', label: 'Signés' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiviteSource(tab.id)}
                      style={{
                        padding: '3px 9px',
                        borderRadius: '7px',
                        border: 'none',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        backgroundColor: activiteSource === tab.id ? '#1B4565' : 'transparent',
                        color: activiteSource === tab.id ? '#FFFFFF' : '#475569',
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {activiteSource === 'chantiers' ? (
                  activiteData.rows.length === 0 ? (
                    <div style={{ padding: '18px 0', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
                      Aucune activité renseignée.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                      {activiteData.rows.map((row) => {
                        const maxV = Math.max(1, ...activiteData.rows.map((d) => d.count));
                        const pctOfMax = Math.max(8, Math.round((row.count / maxV) * 100));
                        const share = Math.round((row.count / Math.max(1, activiteData.knownTotal)) * 100);
                        return (
                          <div
                            key={row.label}
                            onClick={() => {
                              setDrillSearch('');
                              const matched = activeChantiers.filter((c) => c.activite.trim() === row.label);
                              setCustomChantiersModal({
                                title: `Secteur d’activité (Chantiers) : ${row.label} (${matched.length})`,
                                subtitle: 'Chantiers actifs issus du « Tableau complet chantier ».',
                                rows: matched,
                              });
                            }}
                            style={{ cursor: 'pointer' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px', fontSize: '12px' }}>
                              <span style={{ fontWeight: 700, color: '#1B4565', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {row.label}
                              </span>
                              <span style={{ fontWeight: 800, color: '#3989B7', whiteSpace: 'nowrap', fontSize: '11.5px' }}>
                                {row.count} <span style={{ color: '#94A3B8', fontWeight: 600 }}>({share}%)</span>
                              </span>
                            </div>
                            <div style={{ height: '7px', borderRadius: '999px', backgroundColor: '#EBF6FC', overflow: 'hidden' }}>
                              <div style={{ width: `${pctOfMax}%`, height: '100%', borderRadius: '999px', backgroundColor: '#3989B7', transition: 'width 0.35s ease' }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : relanceActiviteBreakdown.rows.length === 0 ? (
                  <div style={{ padding: '18px 0', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
                    Aucun devis renseigné sur ce filtre.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                    {relanceActiviteBreakdown.rows.map((row) => {
                      const maxV = Math.max(1, ...relanceActiviteBreakdown.rows.map((d) => d.count));
                      const pctOfMax = Math.max(8, Math.round((row.count / maxV) * 100));
                      const share = Math.round((row.count / Math.max(1, relanceActiviteBreakdown.knownTotal)) * 100);
                      const convPct = row.count > 0 ? Math.round((row.signed / row.count) * 100) : 0;
                      return (
                        <div
                          key={row.label}
                          onClick={() => {
                            setDrillSearch('');
                            setRelanceDetailModal({
                              title: `Secteur d’activité (Relance) : ${row.label} (${row.count})`,
                              subtitle: `Tableau Relance (5093424499) — ${row.signed} signé${row.signed > 1 ? 's' : ''} sur ${row.count} (${convPct}% transformation).`,
                              rows: row.rows,
                            });
                          }}
                          style={{ cursor: 'pointer' }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '4px', fontSize: '12px' }}>
                            <span style={{ fontWeight: 700, color: '#1B4565', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {row.label}
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', fontSize: '11.5px' }}>
                              {activiteSource === 'relance' && (
                                <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#E6F9F1', color: '#0E7042' }}>
                                  {convPct}% signés
                                </span>
                              )}
                              <strong style={{ color: '#3989B7' }}>{row.count}</strong>
                              <span style={{ color: '#94A3B8', fontWeight: 600 }}>({share}%)</span>
                            </span>
                          </div>
                          <div style={{ height: '7px', borderRadius: '999px', backgroundColor: '#EBF6FC', overflow: 'hidden' }}>
                            <div style={{ width: `${pctOfMax}%`, height: '100%', borderRadius: '999px', backgroundColor: '#3989B7', transition: 'width 0.35s ease' }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div
                style={{
                  paddingTop: '8px',
                  borderTop: '1px dashed #E2EFF7',
                  fontSize: '11px',
                  color: '#64748B',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span>
                  {activiteSource === 'chantiers'
                    ? `Total : ${activiteData.knownTotal} renseignés / ${activiteData.total}`
                    : `Renseigné : ${relanceActiviteBreakdown.knownTotal} / ${scopedRelancesActivite.length}`}
                </span>
                {activiteSource === 'chantiers' ? (
                  activiteData.missingCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDrillSearch('');
                        setCustomChantiersModal({
                          title: `Secteur d’activité non renseigné (${activiteData.missingCount})`,
                          subtitle: 'Chantiers en cours dont la colonne « Activité » est vide sur Tableau complet chantier.',
                          rows: activiteData.missingItems,
                        });
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        color: '#D66927',
                        fontWeight: 800,
                        fontSize: '11px',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                    >
                      {activiteData.missingCount} non renseigné{activiteData.missingCount > 1 ? 's' : ''}
                    </button>
                  ) : (
                    <strong style={{ color: '#0E7042' }}>100 % renseigné</strong>
                  )
                ) : relanceActiviteBreakdown.missingCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDrillSearch('');
                      setRelanceDetailModal({
                        title: `Devis sans secteur d’activité (${relanceActiviteBreakdown.missingCount})`,
                        subtitle: `Tableau Relance (5093424499) — période ${periodLabel}.`,
                        rows: relanceActiviteBreakdown.missingRows,
                      });
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: '#D66927',
                      fontWeight: 800,
                      fontSize: '11px',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    {relanceActiviteBreakdown.missingCount} vide{relanceActiviteBreakdown.missingCount > 1 ? 's' : ''}
                  </button>
                ) : (
                  <strong style={{ color: '#0E7042' }}>100 % renseigné</strong>
                )}
              </div>
            </div>

            {/* CARTE PROVENANCE COMMERCIALE : RELANCE (DEVIS / SIGNÉS / CONTRATS) */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '18px',
                border: '1.5px solid #D7EAF5',
                padding: '18px 20px',
                boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                        Provenance Commerciale
                      </h3>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: '999px',
                          backgroundColor: '#E6F9F1',
                          color: '#0E7042',
                        }}
                      >
                        {periodLabel}
                      </span>
                    </div>
                    <p style={{ margin: '2px 0 0 0', fontSize: '11.5px', color: '#64748B' }}>
                      Tableau Relance / Devis — cliquez sur un canal
                    </p>
                  </div>
                </div>

                {/* Mini-sélecteur propre en 1 ligne */}
                <div
                  style={{
                    display: 'inline-flex',
                    flexWrap: 'nowrap',
                    backgroundColor: '#F4F9FC',
                    border: '1px solid #D7EAF5',
                    borderRadius: '9px',
                    padding: '2px',
                    gap: '2px',
                    marginBottom: '12px',
                  }}
                >
                  {(
                    [
                      { id: 'devis', label: 'Devis' },
                      { id: 'signes', label: 'Signés' },
                      { id: 'contrats', label: 'Contrats' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setProvenanceSource(tab.id)}
                      style={{
                        padding: '3px 8px',
                        borderRadius: '7px',
                        border: 'none',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        backgroundColor: provenanceSource === tab.id ? '#1B4565' : 'transparent',
                        color: provenanceSource === tab.id ? '#FFFFFF' : '#475569',
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {relanceProvenanceBreakdown.rows.length === 0 ? (
                  <div style={{ padding: '18px 0', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
                    Aucun devis trouvé pour ce filtre.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                    {relanceProvenanceBreakdown.rows.map((row) => {
                      const maxV = Math.max(1, ...relanceProvenanceBreakdown.rows.map((d) => d.count));
                      const pctOfMax = Math.max(8, Math.round((row.count / maxV) * 100));
                      const share = Math.round((row.count / Math.max(1, relanceProvenanceBreakdown.knownTotal)) * 100);
                      const convPct = row.count > 0 ? Math.round((row.signed / row.count) * 100) : 0;
                      return (
                        <div
                          key={row.label}
                          onClick={() => {
                            setDrillSearch('');
                            setRelanceDetailModal({
                              title: `Provenance Devis : ${row.label} (${row.count})`,
                              subtitle: `Tableau Relance (5093424499) — ${row.signed} signé${row.signed > 1 ? 's' : ''} sur ${row.count} (${convPct}% transformation).`,
                              rows: row.rows,
                            });
                          }}
                          title="Cliquer pour voir tous les devis de cette provenance"
                          style={{ cursor: 'pointer' }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '4px', fontSize: '12px' }}>
                            <span style={{ fontWeight: 700, color: '#1B4565', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {row.label}
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', fontSize: '11.5px' }}>
                              {provenanceSource !== 'signes' && (
                                <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#E6F9F1', color: '#0E7042' }}>
                                  {convPct}% signés
                                </span>
                              )}
                              <strong style={{ color: '#39A9DC' }}>{row.count}</strong>
                              <span style={{ color: '#94A3B8', fontWeight: 600 }}>({share}%)</span>
                            </span>
                          </div>
                          <div style={{ height: '7px', borderRadius: '999px', backgroundColor: '#EBF6FC', overflow: 'hidden' }}>
                            <div style={{ width: `${pctOfMax}%`, height: '100%', borderRadius: '999px', backgroundColor: '#39A9DC', transition: 'width 0.35s ease' }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div
                style={{
                  paddingTop: '8px',
                  borderTop: '1px dashed #E2EFF7',
                  fontSize: '11px',
                  color: '#64748B',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span>
                  {`Renseigné (Relance) : ${relanceProvenanceBreakdown.knownTotal} / ${scopedRelances.length}`}
                </span>
                {relanceProvenanceBreakdown.missingCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDrillSearch('');
                      setRelanceDetailModal({
                        title: `Devis sans provenance (${relanceProvenanceBreakdown.missingCount})`,
                        subtitle: `Tableau Relance (5093424499) — période ${periodLabel}.`,
                        rows: relanceProvenanceBreakdown.missingRows,
                      });
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: '#D66927',
                      fontWeight: 800,
                      fontSize: '11px',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    {`${relanceProvenanceBreakdown.missingCount} vide${relanceProvenanceBreakdown.missingCount > 1 ? 's' : ''}`}
                  </button>
                ) : (
                  <strong style={{ color: '#0E7042' }}>100 % renseigné</strong>
                )}
              </div>
            </div>

            {renderAnalyticalCard(
              'Motifs d’Arrêt',
              `Causes de résiliation — ${periodLabel} (cliquez pour le détail)`,
              raisonArretData,
              '#D66927',
              'Aucun motif d’arrêt enregistré sur cette période.',
              (label) => {
                setDrillSearch('');
                const matched = perdusChantiers.filter((c) => c.raisonArret.trim() === label);
                setCustomChantiersModal({
                  title: `Motif d’arrêt : ${label} (${matched.length})`,
                  subtitle: `Chantiers perdus (${periodLabel}) enregistrés sous ce motif sur « Tableau complet chantier ».`,
                  rows: matched,
                });
              },
              () => {
                setDrillSearch('');
                setCustomChantiersModal({
                  title: `Motif d’arrêt non renseigné (${raisonArretData.missingCount})`,
                  subtitle: `Chantiers perdus (${periodLabel}) dont la colonne « Raison arrêt » est vide sur Monday.`,
                  rows: raisonArretData.missingItems,
                });
              },
              periodLabel
            )}
          </div>

          {/* Alerte nettoyage automatique des badges « 🆕 » dépassant 3 mois sur Monday */}
          {(expiredNewBadgeItems.length > 0 || cleanupNotice) && (
            <div
              style={{
                marginBottom: '14px',
                padding: '12px 16px',
                borderRadius: '14px',
                border: expiredNewBadgeItems.length > 0 ? '1.5px solid #FDBA74' : '1.5px solid #86EFAC',
                backgroundColor: expiredNewBadgeItems.length > 0 ? '#FFF7ED' : '#F0FDF4',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: '1 1 260px' }}>
                {expiredNewBadgeItems.length > 0 ? (
                  <Sparkles size={18} color="#D66927" style={{ flexShrink: 0 }} />
                ) : (
                  <CheckCircle2 size={18} color="#0E7042" style={{ flexShrink: 0 }} />
                )}
                <div style={{ fontSize: '12px', color: '#1B4565', lineHeight: 1.4 }}>
                  {expiredNewBadgeItems.length > 0 ? (
                    <>
                      <strong>
                        {expiredNewBadgeItems.length} chantier{expiredNewBadgeItems.length > 1 ? 's' : ''} actif{expiredNewBadgeItems.length > 1 ? 's' : ''}
                      </strong>{' '}
                      porte{expiredNewBadgeItems.length > 1 ? 'nt' : ''} encore l’emoji <strong>🆕</strong> dans son nom Monday alors qu’il a dépassé <strong>3 mois</strong>.
                    </>
                  ) : (
                    <strong style={{ color: '#0E7042' }}>{cleanupNotice}</strong>
                  )}
                </div>
              </div>
              {expiredNewBadgeItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCleanupNotice(null);
                    setNewBadgeCleanupModal(true);
                  }}
                  style={{
                    padding: '7px 13px',
                    borderRadius: '10px',
                    border: 'none',
                    backgroundColor: '#D66927',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Vérifier &amp; retirer 🆕 sur Monday ({expiredNewBadgeItems.length})
                </button>
              )}
            </div>
          )}

          {/* Explorateur de Portefeuille */}
          <div id="commercial-sec-portefeuille" style={{ scrollMarginTop: '20px' }} />
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              border: '1.5px solid #D7EAF5',
              overflow: 'hidden',
              boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
            }}
          >
            <div
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid #D7EAF5',
                backgroundColor: '#F4F9FC',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { id: 'actifs' as const, label: `En cours (${activeChantiers.length})`, color: '#39A9DC' },
                  { id: 'nouveaux' as const, label: `Nouveaux ${periodLabel} (${nouveauxChantiers.length})`, color: '#00C875' },
                  { id: 'perdus' as const, label: `Perdus ${periodLabel} (${perdusChantiers.length})`, color: '#D66927' },
                  { id: 'sensibles' as const, label: `Sensibles (${sensiblesChantiers.length})`, color: '#F7AC37' },
                ].map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(t.id);
                        if (t.id === 'nouveaux' || t.id === 'perdus') {
                          setSortKey('date');
                          setSortDir('desc');
                        } else {
                          setSortKey('name');
                          setSortDir('asc');
                        }
                      }}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '9px',
                        border: active ? `1.5px solid ${t.color}` : '1px solid #CBD5E1',
                        backgroundColor: active ? '#1B4565' : '#FFFFFF',
                        color: active ? '#FFFFFF' : '#1B4565',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div style={{ position: 'relative', minWidth: '220px', flex: '0 1 300px' }}>
                <Search size={14} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un chantier, ville, activité..."
                  style={{
                    width: '100%',
                    padding: '7px 10px 7px 32px',
                    borderRadius: '9px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    fontSize: '12px',
                    color: '#1B4565',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            {currentTabList.length === 0 ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
                <BarChart3 size={28} color="#B7D8EA" style={{ margin: '0 auto 8px' }} />
                Aucun chantier ne correspond à ces filtres.
              </div>
            ) : (
              <>
                {/* Vue Desktop Tableau */}
                <div className="desktop-table-container" style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F8FBFD', borderBottom: '1.5px solid #D7EAF5', textAlign: 'left' }}>
                        {(
                          [
                            { key: 'name' as SortKey, label: 'Chantier', pad: '10px 14px', color: '#1B4565' },
                            { key: 'ville' as SortKey, label: 'Ville', pad: '10px 10px', color: '#3989B7' },
                            { key: 'activite' as SortKey, label: 'Activité', pad: '10px 10px', color: '#3989B7' },
                            { key: 'ca' as SortKey, label: 'CA Annuel', pad: '10px 10px', color: '#3989B7' },
                            { key: 'date' as SortKey, label: activeTab === 'perdus' ? 'Date fin' : 'Date début', pad: '10px 10px', color: '#3989B7' },
                            { key: 'provenance' as SortKey, label: 'Provenance', pad: '10px 10px', color: '#3989B7' },
                            { key: 'animateur' as SortKey, label: 'Animatrice', pad: '10px 10px', color: '#3989B7' },
                          ]
                        ).map((col) => {
                          const isSorted = sortKey === col.key;
                          return (
                            <th
                              key={col.key}
                              onClick={() => toggleSort(col.key)}
                              style={{ padding: col.pad, color: isSorted ? '#1B4565' : col.color, fontWeight: 800, cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
                            >
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                {col.label}
                                {isSorted ? (
                                  sortDir === 'asc' ? <ArrowUp size={12} color="#39A9DC" /> : <ArrowDown size={12} color="#39A9DC" />
                                ) : (
                                  <ArrowUpDown size={11} color="#B7D8EA" />
                                )}
                              </span>
                            </th>
                          );
                        })}
                        {activeTab === 'perdus' && (
                          <th style={{ padding: '10px 10px', color: '#D66927', fontWeight: 800 }}>Raison d’arrêt</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {currentTabList.slice(0, 150).map((c) => {
                        const displayName = cleanChantierName(c.name);
                        const isNew = activeTab !== 'perdus' && isChantierNewUnder3Months(c.dateDebut);
                        const dateValue = activeTab === 'perdus' ? c.dateFin : c.dateDebut;
                        return (
                          <tr key={c.id} style={{ borderBottom: '1px solid #EBF6FC' }}>
                            <td style={{ padding: '10px 14px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  onClick={() => openMondayItem(c.id)}
                                  style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', fontWeight: 800, color: '#1B4565', cursor: 'pointer', fontSize: '12px' }}
                                >
                                  {displayName}
                                </button>
                                {isNew && (
                                  <span
                                    title={`Nouveau chantier (< 3 mois — début : ${formatDateFr(c.dateDebut)})`}
                                    style={{
                                      fontSize: '9.5px',
                                      fontWeight: 900,
                                      padding: '1px 6px',
                                      borderRadius: '999px',
                                      backgroundColor: '#DCFCE7',
                                      color: '#0E7042',
                                      border: '1px solid #86EFAC',
                                    }}
                                  >
                                    NEW
                                  </span>
                                )}
                                {c.sensible && (
                                  <span
                                    style={{
                                      fontSize: '9.5px',
                                      fontWeight: 800,
                                      padding: '1px 6px',
                                      borderRadius: '999px',
                                      backgroundColor: '#FFF4EB',
                                      color: '#D66927',
                                      border: '1px solid #FDBA74',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                    }}
                                  >
                                    <AlertTriangle size={9} /> Sensible
                                  </span>
                                )}
                                {c.hasHygiene && (
                                  <span
                                    style={{
                                      fontSize: '9.5px',
                                      fontWeight: 800,
                                      padding: '1px 6px',
                                      borderRadius: '999px',
                                      backgroundColor: '#EBF6FC',
                                      color: '#3989B7',
                                    }}
                                  >
                                    Hygiène
                                  </span>
                                )}
                              </div>
                              {c.codeChantier && (
                                <div style={{ fontSize: '10.5px', color: '#94A3B8' }}>Code : {c.codeChantier}</div>
                              )}
                            </td>
                            <td style={{ padding: '10px', color: '#475569' }}>{c.ville || '—'}</td>
                            <td style={{ padding: '10px', color: '#475569' }}>{c.activite || '—'}</td>
                            <td style={{ padding: '10px', fontWeight: 700, color: '#1B4565' }}>{c.caAnnuel || '—'}</td>
                            <td style={{ padding: '10px', fontWeight: 700, color: activeTab === 'perdus' ? '#D66927' : '#475569', whiteSpace: 'nowrap' }}>
                              {formatDateFr(dateValue)}
                            </td>
                            <td style={{ padding: '10px', color: '#475569' }}>{c.provenance || '—'}</td>
                            <td style={{ padding: '10px', color: '#3989B7', fontWeight: 700 }}>{c.animateur || '—'}</td>
                            {activeTab === 'perdus' && (
                              <td style={{ padding: '10px', color: '#D66927', fontWeight: 700 }}>
                                {c.raisonArret || '—'}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Vue Mobile Cartes */}
                <div className="mobile-cards-container" style={{ flexDirection: 'column', gap: '10px', padding: '12px' }}>
                  {currentTabList.slice(0, 60).map((c) => {
                    const displayName = cleanChantierName(c.name);
                    const isNew = activeTab !== 'perdus' && isChantierNewUnder3Months(c.dateDebut);
                    const dateValue = activeTab === 'perdus' ? c.dateFin : c.dateDebut;
                    return (
                      <div
                        key={c.id}
                        style={{
                          backgroundColor: '#F8FBFD',
                          borderRadius: '12px',
                          border: '1px solid #D7EAF5',
                          padding: '12px 14px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontWeight: 800, fontSize: '13px', color: '#1B4565' }}>
                            {displayName}
                            {isNew && (
                              <span style={{ fontSize: '9.5px', fontWeight: 900, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#DCFCE7', color: '#0E7042', border: '1px solid #86EFAC' }}>
                                NEW
                              </span>
                            )}
                          </span>
                          {dateValue && (
                            <span
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: '999px',
                                backgroundColor: activeTab === 'perdus' ? '#FFF4EB' : '#EBF6FC',
                                color: activeTab === 'perdus' ? '#D66927' : '#1B4565',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {formatDateFr(dateValue)}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '11.5px', color: '#64748B' }}>
                          {c.ville && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              <MapPin size={11} color="#39A9DC" /> {c.ville}
                            </span>
                          )}
                          {c.activite && <span>• {c.activite}</span>}
                          {c.caAnnuel && <span style={{ fontWeight: 700, color: '#1B4565' }}>• {c.caAnnuel}</span>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: '#3989B7', fontWeight: 700 }}>
                          <span>{c.animateur || 'Secteur non assigné'}</span>
                          <span>{c.provenance || ''}</span>
                        </div>
                        {activeTab === 'perdus' && c.raisonArret && (
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#D66927' }}>
                            Motif : {c.raisonArret}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {currentTabList.length > 150 && (
                  <div style={{ padding: '10px 16px', textAlign: 'center', fontSize: '11.5px', color: '#64748B', borderTop: '1px solid #EBF6FC' }}>
                    Affichage des 150 premiers résultats sur {currentTabList.length}. Utilisez la barre de recherche ou le tri pour affiner.
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* MODALE DÉTAIL DES 5 KPI COMMERCIAUX (VÉRIFICATION DES LIGNES PRISES EN COMPTE) */}
      {kpiModal && (() => {
        const q = kpiModalSearch.trim().toLowerCase();
        const modalConfig = {
          actifs: {
            title: `Chantiers en Cours (${activeChantiers.length})`,
            subtitle: 'Chantiers du groupe « Liste des chantiers en cours » correspondant aux filtres actifs.',
            rows: activeChantiers,
          },
          nouveaux: {
            title: `Nouveaux Chantiers — ${periodLabel} (+${nouveauxChantiers.length})`,
            subtitle:
              selectedYear === 'all'
                ? 'Liste unique et dédupliquée des nouveaux chantiers toutes années confondues.'
                : `Liste unique et dédupliquée des chantiers démarrés en ${selectedYear}.`,
            rows: nouveauxChantiers,
          },
          perdus: {
            title: `Chantiers Perdus — ${periodLabel} (${perdusChantiers.length})`,
            subtitle:
              selectedYear === 'all'
                ? 'Liste unique et dédupliquée des chantiers perdus toutes années confondues.'
                : `Chantiers arrêtés en ${selectedYear} (dédupliqués entre Liste et Archives).`,
            rows: perdusChantiers,
          },
          hygiene: {
            title: `Contrats Hygiène (${kpis.hygieneCount})`,
            subtitle: 'Chantiers actifs ayant au moins 1 quantité produit consommable 🧻 > 0 (100 % aligné avec Inventaires Consommables).',
            rows: activeChantiers.filter((c) => c.hasHygiene),
          },
        }[kpiModal];

        const filteredModalRows = q
          ? modalConfig.rows.filter((c) =>
              `${c.name} ${c.animateur} ${c.ville} ${c.activite} ${(c.hygieneProducts || []).join(' ')}`
                .toLowerCase()
                .includes(q)
            )
          : modalConfig.rows;

        return (
          <div
            onClick={() => setKpiModal(null)}
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.5)',
              backdropFilter: 'blur(3px)',
              zIndex: 340,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: '760px',
                maxHeight: '84vh',
                backgroundColor: '#FFFFFF',
                borderRadius: '18px',
                boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '15.5px', fontWeight: 900 }}>{modalConfig.title}</div>
                  <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.82)', marginTop: '2px' }}>{modalConfig.subtitle}</div>
                </div>
                <button type="button" onClick={() => setKpiModal(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '12px 18px', borderBottom: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 220px' }}>
                  <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={kpiModalSearch}
                    onChange={(e) => setKpiModalSearch(e.target.value)}
                    placeholder="Filtrer par chantier, animatrice, ville, produit…"
                    style={{ width: '100%', height: '34px', paddingLeft: '30px', paddingRight: '10px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                  />
                </div>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#3989B7' }}>
                  {filteredModalRows.length} fiche{filteredModalRows.length > 1 ? 's' : ''}
                </span>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filteredModalRows.length === 0 ? (
                  <div style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
                    Aucune fiche trouvée.
                  </div>
                ) : (
                  filteredModalRows.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        padding: '11px 14px',
                        borderRadius: '11px',
                        border: '1px solid #E2EEF6',
                        backgroundColor: '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ minWidth: '200px', flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{cleanChantierName(c.name)}</span>
                          {kpiModal !== 'perdus' && isChantierNewUnder3Months(c.dateDebut) && (
                            <span style={{ fontSize: '9.5px', fontWeight: 900, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#DCFCE7', color: '#0E7042', border: '1px solid #86EFAC' }}>
                              NEW
                            </span>
                          )}
                          {c.sensible && (
                            <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#FFF4EB', color: '#D66927' }}>
                              Sensible
                            </span>
                          )}
                          {c.activite && (
                            <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 7px', borderRadius: '999px', backgroundColor: '#EBF6FC', color: '#1B4565' }}>
                              {c.activite}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '3px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <span>{c.animateur || 'Non assigné'}</span>
                          {c.ville && <span>• {c.ville}</span>}
                          {c.caAnnuel && <span>• {c.caAnnuel}</span>}
                          {kpiModal === 'nouveaux' && c.dateDebut && <span>• Début : {formatDateFr(c.dateDebut)}</span>}
                          {kpiModal === 'perdus' && c.dateFin && <span>• Fin : {formatDateFr(c.dateFin)}</span>}
                          {kpiModal === 'perdus' && c.raisonArret && <span style={{ color: '#D66927', fontWeight: 700 }}>• {c.raisonArret}</span>}
                        </div>
                        {kpiModal === 'hygiene' && c.hygieneProducts && c.hygieneProducts.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
                            {c.hygieneProducts.map((p) => (
                              <span key={p} style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '6px', backgroundColor: '#FEF6E7', color: '#B87414' }}>
                                🧻 {p}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => openMondayItem(c.id)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#1B4565', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                      >
                        <span>Fiche</span>
                        <ExternalLink size={11} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODALE DÉTAIL GAINS VS PERTES (PAR MOIS OU ANNÉE) */}
      {gainsPeriodModal && (() => {
        const list = gainsPeriodTab === 'gains' ? gainsPeriodModal.gains : gainsPeriodModal.losses;
        const q = drillSearch.trim().toLowerCase();
        const filtered = q
          ? list.filter((c) => `${c.name} ${c.animateur} ${c.ville} ${c.raisonArret}`.toLowerCase().includes(q))
          : list;
        return (
          <div
            onClick={() => setGainsPeriodModal(null)}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)', zIndex: 340, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ width: '100%', maxWidth: '760px', maxHeight: '84vh', backgroundColor: '#FFFFFF', borderRadius: '18px', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
            >
              <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '15.5px', fontWeight: 900 }}>
                    Gains vs Pertes — {gainsPeriodModal.label}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.82)', marginTop: '2px' }}>
                    Gains = date « ➕ chantiers » • Pertes = groupes Perdus avec date « ➖ chantiers » (Tableau complet chantier)
                  </div>
                </div>
                <button type="button" onClick={() => setGainsPeriodModal(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '12px 18px', borderBottom: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setGainsPeriodTab('gains')}
                    style={{ padding: '6px 12px', borderRadius: '9px', border: 'none', backgroundColor: gainsPeriodTab === 'gains' ? '#0E7042' : '#E6F9F1', color: gainsPeriodTab === 'gains' ? '#FFFFFF' : '#0E7042', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    Gains (+{gainsPeriodModal.gains.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGainsPeriodTab('losses')}
                    style={{ padding: '6px 12px', borderRadius: '9px', border: 'none', backgroundColor: gainsPeriodTab === 'losses' ? '#D66927' : '#FFF4EB', color: gainsPeriodTab === 'losses' ? '#FFFFFF' : '#D66927', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    Pertes (-{gainsPeriodModal.losses.length})
                  </button>
                </div>
                <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: '280px' }}>
                  <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={drillSearch}
                    onChange={(e) => setDrillSearch(e.target.value)}
                    placeholder="Filtrer..."
                    style={{ width: '100%', height: '34px', paddingLeft: '30px', paddingRight: '10px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filtered.length === 0 ? (
                  <div style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>Aucune fiche sur cette période.</div>
                ) : (
                  filtered.map((c) => (
                    <div key={`${gainsPeriodTab}-${c.id}`} style={{ padding: '10px 14px', borderRadius: '11px', border: '1px solid #E2EEF6', backgroundColor: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                      <div style={{ minWidth: '200px', flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{cleanChantierName(c.name)}</span>
                          {gainsPeriodTab === 'gains' && isChantierNewUnder3Months(c.dateDebut) && (
                            <span style={{ fontSize: '9.5px', fontWeight: 900, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#DCFCE7', color: '#0E7042', border: '1px solid #86EFAC' }}>
                              NEW
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <span>{c.animateur || 'Non assigné'}</span>
                          <span>• Groupe : {c.groupTitle}</span>
                          {gainsPeriodTab === 'gains' && c.dateDebut && <span style={{ color: '#0E7042', fontWeight: 700 }}>• ➕ {formatDateFr(c.dateDebut)}</span>}
                          {gainsPeriodTab === 'losses' && c.dateFin && <span style={{ color: '#D66927', fontWeight: 700 }}>• ➖ {formatDateFr(c.dateFin)}</span>}
                          {gainsPeriodTab === 'losses' && c.raisonArret && <span>• {c.raisonArret}</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openMondayItem(c.id, BOARD_CHANTIERS_ID)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#1B4565', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        <span>Fiche</span>
                        <ExternalLink size={11} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODALE DÉTAIL DEVIS / PROVENANCE (TABLEAU RELANCE 5093424499) */}
      {relanceDetailModal && (() => {
        const q = drillSearch.trim().toLowerCase();
        const filtered = q
          ? relanceDetailModal.rows.filter((r) => `${r.name} ${r.vrp} ${r.type} ${r.etat} ${r.ville}`.toLowerCase().includes(q))
          : relanceDetailModal.rows;
        return (
          <div
            onClick={() => setRelanceDetailModal(null)}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)', zIndex: 340, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ width: '100%', maxWidth: '760px', maxHeight: '84vh', backgroundColor: '#FFFFFF', borderRadius: '18px', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
            >
              <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '15.5px', fontWeight: 900 }}>{relanceDetailModal.title}</div>
                  <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.82)', marginTop: '2px' }}>{relanceDetailModal.subtitle}</div>
                </div>
                <button type="button" onClick={() => setRelanceDetailModal(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                  <X size={18} />
                </button>
              </div>
              <div style={{ padding: '12px 18px', borderBottom: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 220px' }}>
                  <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={drillSearch}
                    onChange={(e) => setDrillSearch(e.target.value)}
                    placeholder="Filtrer par client, VRP, état, type…"
                    style={{ width: '100%', height: '34px', paddingLeft: '30px', paddingRight: '10px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                  />
                </div>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#3989B7' }}>{filtered.length} devis</span>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filtered.map((r) => (
                  <div key={r.id} style={{ padding: '10px 14px', borderRadius: '11px', border: '1px solid #E2EEF6', backgroundColor: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ minWidth: '200px', flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{r.name}</span>
                        {r.type && (
                          <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 6px', borderRadius: '6px', backgroundColor: '#EBF6FC', color: '#1B4565' }}>
                            {r.type}
                          </span>
                        )}
                        {r.etat && (
                          <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: r.isSigned ? '#E6F9F1' : '#FFF4EB', color: r.isSigned ? '#0E7042' : '#D66927' }}>
                            {r.etat}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '3px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {r.vrp && <span>VRP : {r.vrp}</span>}
                        {r.date && <span>• {r.date}</span>}
                        {r.caAnnuel > 0 && <span style={{ fontWeight: 700, color: '#1B4565' }}>• {formatNumber(r.caAnnuel)} €</span>}
                        {r.ville && <span>• {r.ville}</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openMondayItem(r.id, BOARD_RELANCE_ID)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#1B4565', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      <span>Devis</span>
                      <ExternalLink size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODALE DÉTAIL SECTEUR / ACTIVITÉ / MOTIF D'ARRÊT */}
      {customChantiersModal && (() => {
        const q = drillSearch.trim().toLowerCase();
        const filtered = q
          ? customChantiersModal.rows.filter((c) => `${c.name} ${c.animateur} ${c.ville} ${c.activite}`.toLowerCase().includes(q))
          : customChantiersModal.rows;
        return (
          <div
            onClick={() => setCustomChantiersModal(null)}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)', zIndex: 340, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ width: '100%', maxWidth: '760px', maxHeight: '84vh', backgroundColor: '#FFFFFF', borderRadius: '18px', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
            >
              <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '15.5px', fontWeight: 900 }}>{customChantiersModal.title}</div>
                  <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.82)', marginTop: '2px' }}>{customChantiersModal.subtitle}</div>
                </div>
                <button type="button" onClick={() => setCustomChantiersModal(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                  <X size={18} />
                </button>
              </div>
              <div style={{ padding: '12px 18px', borderBottom: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 220px' }}>
                  <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={drillSearch}
                    onChange={(e) => setDrillSearch(e.target.value)}
                    placeholder="Filtrer par chantier, ville, animatrice…"
                    style={{ width: '100%', height: '34px', paddingLeft: '30px', paddingRight: '10px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                  />
                </div>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#3989B7' }}>{filtered.length} fiche(s)</span>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filtered.map((c) => (
                  <div key={c.id} style={{ padding: '10px 14px', borderRadius: '11px', border: '1px solid #E2EEF6', backgroundColor: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ minWidth: '200px', flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{cleanChantierName(c.name)}</span>
                        {c.activite && (
                          <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 7px', borderRadius: '999px', backgroundColor: '#EBF6FC', color: '#1B4565' }}>
                            {c.activite}
                          </span>
                        )}
                        {c.sensible && (
                          <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#FFF4EB', color: '#D66927' }}>
                            Sensible
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '3px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <span>{c.animateur || 'Non assigné'}</span>
                        {c.ville && <span>• {c.ville}</span>}
                        {c.caAnnuel && <span>• {c.caAnnuel}</span>}
                        {c.dateFin && <span style={{ color: '#D66927', fontWeight: 700 }}>• Fin : {formatDateFr(c.dateFin)}</span>}
                        {!c.dateFin && c.dateDebut && <span>• Début : {formatDateFr(c.dateDebut)}</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openMondayItem(c.id, BOARD_CHANTIERS_ID)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#1B4565', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      <span>Fiche</span>
                      <ExternalLink size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODALE NETTOYAGE DES BADGES « 🆕 » DÉPASSANT 3 MOIS SUR MONDAY */}
      {newBadgeCleanupModal && (
        <div
          onClick={() => setNewBadgeCleanupModal(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)', zIndex: 350, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '680px', maxHeight: '84vh', backgroundColor: '#FFFFFF', borderRadius: '18px', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
          >
            <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '15.5px', fontWeight: 900 }}>
                  Retirer l’emoji « 🆕 » après 3 mois (Chantiers en cours)
                </div>
                <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.82)', marginTop: '2px' }}>
                  Modifie uniquement le nom dans « Liste des chantiers en cours » (les groupes Nouveaux &amp; Archives ne sont jamais touchés).
                </div>
              </div>
              <button type="button" onClick={() => setNewBadgeCleanupModal(false)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {cleanupNotice && (
                <div style={{ padding: '10px 14px', borderRadius: '10px', backgroundColor: '#F0FDF4', border: '1px solid #86EFAC', color: '#0E7042', fontSize: '12px', fontWeight: 700 }}>
                  {cleanupNotice}
                </div>
              )}

              {expiredNewBadgeItems.length === 0 ? (
                <div style={{ padding: '28px 16px', textAlign: 'center', color: '#0E7042', fontSize: '13px', fontWeight: 700 }}>
                  <CheckCircle2 size={28} color="#00C875" style={{ margin: '0 auto 8px' }} />
                  Tous les chantiers actifs de plus de 3 mois sont propres (aucun 🆕 résiduel) !
                </div>
              ) : (
                expiredNewBadgeItems.map((c) => {
                  const busy = Boolean(cleaningBadgeIds[c.id]) || cleaningAllBadges;
                  return (
                    <div
                      key={c.id}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '12px',
                        border: '1px solid #E2EEF6',
                        backgroundColor: '#F8FBFD',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ flex: '1 1 260px' }}>
                        <div style={{ fontSize: '11px', color: '#94A3B8', fontWeight: 700 }}>
                          Avant : <span style={{ textDecoration: 'line-through', color: '#D66927' }}>{c.name}</span>
                        </div>
                        <div style={{ fontSize: '13px', fontWeight: 900, color: '#1B4565', marginTop: '2px' }}>
                          Après : {cleanChantierName(c.name)}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748B', marginTop: '3px' }}>
                          Début : <strong>{formatDateFr(c.dateDebut)}</strong> • {c.animateur || 'Non assigné'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCleanSingleNewBadge(c)}
                        style={{
                          padding: '7px 12px',
                          borderRadius: '9px',
                          border: 'none',
                          backgroundColor: '#1B4565',
                          color: '#FFFFFF',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: busy ? 'wait' : 'pointer',
                          opacity: busy ? 0.65 : 1,
                        }}
                      >
                        {busy ? 'Mise à jour...' : 'Retirer 🆕'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {expiredNewBadgeItems.length > 0 && (
              <div style={{ padding: '12px 20px', borderTop: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '11px', color: '#64748B' }}>
                  Les chantiers de moins de 3 mois gardent automatiquement leur 🆕.
                </span>
                <button
                  type="button"
                  disabled={cleaningAllBadges}
                  onClick={() => void handleCleanAllExpiredNewBadges()}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    backgroundColor: '#D66927',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: cleaningAllBadges ? 'wait' : 'pointer',
                  }}
                >
                  {cleaningAllBadges ? 'Nettoyage en cours...' : `Tout nettoyer (${expiredNewBadgeItems.length})`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
