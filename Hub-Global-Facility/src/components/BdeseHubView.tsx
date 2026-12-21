import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HeartPulse,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import HubTabBar, { HubTabItem } from './HubTabBar';
import FacilitySelect from './FacilitySelect';
import {
  AbsenceMotifEntry,
  BdeseAnnualRecord,
  BdeseMonthlyRecord,
  BdeseParseResult,
  FRENCH_MONTHS,
  parseBdeseFiles,
  retargetBdeseParseYear,
} from '../services/bdeseParser';
import {
  BDESE_ABSENCES_BOARD_ID,
  BDESE_ANNUAL_BOARD_ID,
  BDESE_CONTRACTS_BOARD_ID,
  BDESE_DEMO_BOARD_ID,
  BDESE_EMPLOYEES_BOARD_ID,
  BDESE_MONTHLY_BOARD_ID,
  BDESE_WORKSPACE_ID,
  BdeseEmployeeDrillItem,
  BdeseEmployeesDrillResult,
  BdeseLoadedData,
  exportBdeseToExcel,
  fetchBdeseData,
  fetchBdeseEmployees,
  upsertBdeseImport,
} from '../services/bdeseService';

interface BdeseHubViewProps {
  monday: any;
  isAdmin?: boolean;
  isViewerAccount?: boolean;
  initialSection?: string;
  sectionNonce?: number;
}

type BdeseTab = 'effectifs' | 'mouvements' | 'absenteisme' | 'doeth' | 'egalite';

interface EmployeeDrillSpec {
  id: string;
  predicate: (e: BdeseEmployeeDrillItem) => boolean;
  sortBy?: 'ageAsc' | 'ageDesc' | 'ancDesc' | 'sortieDesc' | 'nameAsc';
  showExitInfo?: boolean;
}

interface DetailModalData {
  title: string;
  value: string;
  accent: string;
  sourceFile: string;
  mondayBoardName: string;
  mondayBoardId: string;
  formula: string;
  rgpdNote?: string;
  rows: Array<{ label: string; value: string; highlight?: boolean; drill?: EmployeeDrillSpec }>;
  footerNote?: string;
  initialDrillId?: string;
}

const fmtDateFr = (iso?: string) => {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
};

const shortContratLabel = (raw: string) => {
  const clean = (raw || '').replace(/^\d+\s*/, '').trim();
  return clean || '—';
};

const matchAgeTranche = (tranche: string, age: number): boolean => {
  const t = (tranche || '').toLowerCase();
  if (t.includes('moins') || t.includes('< 25') || t.includes('<25')) return age > 0 && age < 25;
  if (t.includes('25') && t.includes('34')) return age >= 25 && age < 35;
  if (t.includes('35') && t.includes('44')) return age >= 35 && age < 45;
  if (t.includes('45') && t.includes('54')) return age >= 45 && age < 55;
  if (t.includes('55')) return age >= 55;
  return false;
};

const matchSeniorityTranche = (tranche: string, anc: number): boolean => {
  const t = (tranche || '').toLowerCase();
  if (t.includes('moins')) return anc < 1;
  if (t.includes('1') && t.includes('3') && !t.includes('10')) return anc >= 1 && anc < 3;
  if (t.includes('3') && t.includes('5')) return anc >= 3 && anc < 5;
  if (t.includes('5') && t.includes('10')) return anc >= 5 && anc < 10;
  if (t.includes('10')) return anc >= 10;
  return false;
};

const CACHE_KEY = 'facility_bdese_hub_v4';
const CACHE_TTL_MS = 5 * 60 * 1000;

const fmtNum = (n?: number, digits = 0) => {
  if (n === undefined || n === null || Number.isNaN(n)) return '—';
  return n.toLocaleString('fr-FR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
};

const fmtPct = (n?: number, digits = 2) => {
  if (n === undefined || n === null || Number.isNaN(n)) return '—';
  return `${n.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`;
};

const fmtEuro = (n?: number) => {
  if (n === undefined || n === null || Number.isNaN(n) || n === 0) return '—';
  return `${n.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €`;
};

const monthShort = (m: number) => FRENCH_MONTHS[m - 1]?.short || `M${m}`;

const isSubiMotif = (motif: string) => {
  const up = (motif || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return up.includes('(MAL)') || up.includes('(AT)') || up.includes('(INJ)') || up.includes('NON JUSTIFI');
};

const isExcludedMotif = (motif: string) => {
  const up = (motif || '').toUpperCase();
  return up.includes('(CP)') || up.includes('(MOD)');
};

function KpiCard({
  label,
  value,
  sub,
  accent = '#0F766E',
  icon: Icon,
  badge,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
  badge?: string;
  onClick?: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        textAlign: 'left',
        width: '100%',
        backgroundColor: '#FFFFFF',
        border: hovered && onClick ? `1.5px solid ${accent}` : '1px solid #E2EEF6',
        borderRadius: '14px',
        padding: '15px 16px',
        boxShadow:
          hovered && onClick
            ? '0 8px 22px rgba(27, 69, 101, 0.10)'
            : '0 2px 10px rgba(27, 69, 101, 0.04)',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        position: 'relative',
        overflow: 'hidden',
        cursor: onClick ? 'pointer' : 'default',
        transform: hovered && onClick ? 'translateY(-1px)' : 'none',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease',
        fontFamily: 'inherit',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '3px',
          backgroundColor: accent,
        }}
      />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', width: '100%' }}>
        <span style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
          {label}
        </span>
        <span
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '8px',
            backgroundColor: `${accent}14`,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Icon size={15} color={accent} />
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#1B4565', lineHeight: 1.1 }}>
          {value}
        </span>
        {badge && (
          <span
            style={{
              padding: '2px 7px',
              borderRadius: '999px',
              backgroundColor: `${accent}14`,
              color: accent,
              fontSize: '10.5px',
              fontWeight: 800,
            }}
          >
            {badge}
          </span>
        )}
      </div>
      {sub && <div style={{ fontSize: '11.5px', color: '#64748B', fontWeight: 600, lineHeight: 1.35 }}>{sub}</div>}
      {onClick && (
        <div
          style={{
            marginTop: 'auto',
            paddingTop: '4px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '11px',
            fontWeight: 800,
            color: hovered ? accent : '#94A3B8',
            transition: 'color 0.15s ease',
          }}
        >
          <Info size={12} />
          <span>Détail &amp; source</span>
          <ChevronRight size={12} />
        </div>
      )}
    </button>
  );
}

export default function BdeseHubView({
  monday,
  isViewerAccount = false,
  initialSection,
  sectionNonce,
}: BdeseHubViewProps) {
  const [activeTab, setActiveTab] = useState<BdeseTab>(() => {
    if (
      initialSection === 'effectifs' ||
      initialSection === 'mouvements' ||
      initialSection === 'absenteisme' ||
      initialSection === 'doeth' ||
      initialSection === 'egalite'
    ) {
      return initialSection;
    }
    return 'effectifs';
  });

  useEffect(() => {
    if (
      initialSection === 'effectifs' ||
      initialSection === 'mouvements' ||
      initialSection === 'absenteisme' ||
      initialSection === 'doeth' ||
      initialSection === 'egalite'
    ) {
      setActiveTab(initialSection);
    }
  }, [initialSection, sectionNonce]);

  const [data, setData] = useState<BdeseLoadedData>({
    monthly: [],
    annual: [],
    monthlyGroupsByYear: {},
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [selectedAbsMonth, setSelectedAbsMonth] = useState<number | 'all'>('all');

  // États de survol stables (zéro layout shift) + mode d'affichage graphique Effectifs
  const [hoveredEffIdx, setHoveredEffIdx] = useState<number | null>(null);
  const [hoveredMovIdx, setHoveredMovIdx] = useState<number | null>(null);
  const [hoveredAbsIdx, setHoveredAbsIdx] = useState<number | null>(null);
  const [effChartMode, setEffChartMode] = useState<'both' | 'headcount' | 'etp'>('both');

  // Modale Détail & Provenance (desktop & mobile) + drill-down nominatif à la demande (RGPD natif Monday)
  const [detailModal, setDetailModal] = useState<DetailModalData | null>(null);
  const [employeesCache, setEmployeesCache] = useState<BdeseEmployeesDrillResult | null>(null);
  const [employeesLoading, setEmployeesLoading] = useState<boolean>(false);
  const [activeDrillId, setActiveDrillId] = useState<string | null>(null);
  const [drillSearch, setDrillSearch] = useState<string>('');
  const [drillSexFilter, setDrillSexFilter] = useState<'all' | 'F' | 'H'>('all');
  const employeesPromiseRef = useRef<Promise<BdeseEmployeesDrillResult> | null>(null);

  const ensureEmployeesLoaded = useCallback(async () => {
    if (employeesCache) return employeesCache;
    if (employeesPromiseRef.current) return employeesPromiseRef.current;
    setEmployeesLoading(true);
    const p = fetchBdeseEmployees(monday)
      .then((res) => {
        setEmployeesCache(res);
        return res;
      })
      .finally(() => {
        setEmployeesLoading(false);
        employeesPromiseRef.current = null;
      });
    employeesPromiseRef.current = p;
    return p;
  }, [employeesCache, monday]);

  const openDetailModal = useCallback(
    (modal: DetailModalData) => {
      setDetailModal(modal);
      setActiveDrillId(modal.initialDrillId || null);
      setDrillSearch('');
      setDrillSexFilter('all');
      if (modal.initialDrillId) {
        void ensureEmployeesLoaded();
      }
    },
    [ensureEmployeesLoaded]
  );

  const closeDetailModal = useCallback(() => {
    setDetailModal(null);
    setActiveDrillId(null);
    setDrillSearch('');
    setDrillSexFilter('all');
  }, []);

  const toggleRowDrill = useCallback(
    (drillId: string) => {
      setDrillSearch('');
      setDrillSexFilter('all');
      setActiveDrillId((prev) => {
        const next = prev === drillId ? null : drillId;
        if (next) {
          void ensureEmployeesLoaded();
        }
        return next;
      });
    },
    [ensureEmployeesLoaded]
  );

  // Import Modal / Drawer state
  const [showImport, setShowImport] = useState<boolean>(false);
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [parsing, setParsing] = useState<boolean>(false);
  const [parseResult, setParseResult] = useState<BdeseParseResult | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  const [syncDetailBoards, setSyncDetailBoards] = useState<boolean>(true);
  const [syncRhAndBirthdays, setSyncRhAndBirthdays] = useState<boolean>(true);
  const [showAllQuals, setShowAllQuals] = useState<boolean>(false);
  const [importFeedback, setImportFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(
    async (force = false) => {
      if (!force) {
        try {
          const raw = sessionStorage.getItem(CACHE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.ts && Date.now() - parsed.ts < CACHE_TTL_MS && parsed?.data) {
              setData(parsed.data);
              setLoading(false);
              return;
            }
          }
        } catch {
          // ignore
        }
      }
      setLoading(true);
      setErrorMsg(null);
      if (force) {
        setEmployeesCache(null);
      }
      try {
        const res = await fetchBdeseData(monday);
        setData(res);
        try {
          sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data: res }));
        } catch {
          // ignore
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Impossible de charger les données BDESE depuis Monday.');
      } finally {
        setLoading(false);
      }
    },
    [monday]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>();
    data.monthly.forEach((m) => yrs.add(m.year));
    data.annual.forEach((a) => yrs.add(a.year));
    if (yrs.size === 0) yrs.add(new Date().getFullYear());
    return Array.from(yrs).sort((a, b) => b - a);
  }, [data]);

  useEffect(() => {
    if (availableYears.length > 0 && !availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[0]);
    }
  }, [availableYears, selectedYear]);

  useEffect(() => {
    setSelectedAbsMonth('all');
  }, [selectedYear]);

  const yearMonthly: BdeseMonthlyRecord[] = useMemo(
    () => data.monthly.filter((m) => m.year === selectedYear).sort((a, b) => a.month - b.month),
    [data.monthly, selectedYear]
  );

  const yearAnnual: BdeseAnnualRecord | undefined = useMemo(
    () => data.annual.find((a) => a.year === selectedYear),
    [data.annual, selectedYear]
  );

  const latestMonth = yearMonthly.length > 0 ? yearMonthly[yearMonthly.length - 1] : undefined;

  // Agrégats absentéisme
  const absSummary = useMemo(() => {
    const withRates = yearMonthly.filter((m) => m.tauxGlobal !== undefined && m.hTheo);
    const totalHTheo = withRates.reduce((s, m) => s + (m.hTheo || 0), 0);
    const totalAbsGlobal = yearMonthly.reduce((s, m) => s + (m.absGlobalH || 0), 0);
    const totalAbsSubi = yearMonthly.reduce((s, m) => s + (m.absSubiH || 0), 0);
    const avgGlobal =
      totalHTheo > 0
        ? (totalAbsGlobal / totalHTheo) * 100
        : withRates.length > 0
        ? withRates.reduce((s, m) => s + (m.tauxGlobal || 0), 0) / withRates.length
        : 0;
    const avgSubi =
      totalHTheo > 0
        ? (totalAbsSubi / totalHTheo) * 100
        : withRates.length > 0
        ? withRates.reduce((s, m) => s + (m.tauxSubi || 0), 0) / withRates.length
        : 0;

    const motifAcc = new Map<string, AbsenceMotifEntry>();
    const sourceMonths =
      selectedAbsMonth === 'all'
        ? yearMonthly
        : yearMonthly.filter((m) => m.month === selectedAbsMonth);

    const durations = { totalAbsences: 0, lt7: 0, lt42: 0, gt42: 0, gt6m: 0 };

    for (const m of sourceMonths) {
      for (const b of m.breakdown || []) {
        const cur = motifAcc.get(b.motif);
        if (cur) {
          cur.heures += b.heures;
          cur.jours += b.jours;
          cur.salaries = selectedAbsMonth === 'all' ? Math.max(cur.salaries, b.salaries) : cur.salaries + b.salaries;
          cur.nbAbsences = (cur.nbAbsences || 0) + (b.nbAbsences || 0);
          cur.lt7 = (cur.lt7 || 0) + (b.lt7 || 0);
          cur.lt42 = (cur.lt42 || 0) + (b.lt42 || 0);
          cur.gt42 = (cur.gt42 || 0) + (b.gt42 || 0);
          cur.gt6m = (cur.gt6m || 0) + (b.gt6m || 0);
        } else {
          motifAcc.set(b.motif, { ...b });
        }
        if (!isExcludedMotif(b.motif)) {
          durations.totalAbsences += b.nbAbsences || 0;
          durations.lt7 += b.lt7 || 0;
          durations.lt42 += b.lt42 || 0;
          durations.gt42 += b.gt42 || 0;
          durations.gt6m += b.gt6m || 0;
        }
      }
    }
    const motifs = Array.from(motifAcc.values()).sort((a, b) => b.heures - a.heures);

    return {
      totalHTheo,
      totalAbsGlobal,
      totalAbsSubi,
      avgGlobal,
      avgSubi,
      motifs,
      durations,
    };
  }, [yearMonthly, selectedAbsMonth]);

  // Ouvre la fiche complète d'un mois donné (au clic sur un graphique ou une ligne de tableau)
  const openMonthDetail = (m: BdeseMonthlyRecord) => {
    const topMotifs = (m.breakdown || []).slice(0, 4);
    setDetailModal({
      title: `Fiche mensuelle — ${m.name}`,
      value: `${fmtNum(m.effTotal)} salariés · ETP ${fmtNum(m.etp, 2)}`,
      accent: '#0F766E',
      sourceFile: `Export « Effectif mensuel » + « Stat. Absentéisme » (${m.name}) + Heures théoriques (Tableau des salariés)`,
      mondayBoardName: '📈 BDESE — Effectifs & Paie par Contrat',
      mondayBoardId: BDESE_CONTRACTS_BOARD_ID,
      formula: 'Agrégation mensuelle issue des tableaux détaillés privés de l’espace 📊 BDESE & RH.',
      rows: [
        { label: 'Effectif fin de mois (Total)', value: `${fmtNum(m.effTotal)} salariés`, highlight: true },
        {
          label: 'Dont CDI / CDD / Stagiaires',
          value: `${fmtNum(m.effCdi)} CDI · ${fmtNum(m.effCdd)} CDD${
            m.effCddr !== undefined || m.effCdds !== undefined
              ? ` (${fmtNum(m.effCddr ?? 0)} CDDR / ${fmtNum(m.effCdds ?? 0)} CDDS)`
              : ''
          } · ${fmtNum(m.effStage ?? 0)} stage`,
        },
        { label: 'ETP mensuel (export paie)', value: fmtNum(m.etp, 2), highlight: true },
        ...(m.nbBulletins ? [{ label: 'Bulletins de paie édités', value: fmtNum(m.nbBulletins) }] : []),
        ...(m.heuresComp !== undefined ? [{ label: 'Heures complémentaires (solde)', value: `${fmtNum(m.heuresComp, 1)} h` }] : []),
        { label: 'Mouvements CDI (Entrées / Sorties)', value: `+${fmtNum(m.inCdi ?? 0)} / -${fmtNum(m.outCdi ?? 0)}` },
        { label: 'Mouvements CDD (Entrées / Sorties)', value: `+${fmtNum(m.inCdd ?? 0)} / -${fmtNum(m.outCdd ?? 0)}` },
        { label: 'Turnover CDI du mois', value: fmtPct(m.turnoverCdi, 2) },
        { label: 'Heures théoriques du mois', value: m.hTheo ? `${fmtNum(m.hTheo, 0)} h` : '—' },
        { label: 'Absentéisme Global (hors CP & MOD)', value: `${fmtPct(m.tauxGlobal, 2)} (${fmtNum(m.absGlobalH, 0)} h)` },
        { label: 'Absentéisme Subi (MAL + AT + INJ)', value: `${fmtPct(m.tauxSubi, 2)} (${fmtNum(m.absSubiH, 0)} h)` },
        ...(m.handicapesCdi !== undefined
          ? [{ label: 'Handicapés CDI / Taux OETH', value: `${fmtNum(m.handicapesCdi)} (${fmtPct(m.tauxOeth, 2)})` }]
          : []),
        { label: 'Âge moyen / Rémunération moy. CDI', value: `${m.ageCdi ? `${fmtNum(m.ageCdi, 1)} ans` : '—'} · ${fmtEuro(m.remCdi)}` },
        ...topMotifs.map((bm) => ({
          label: `Motif : ${bm.motif}`,
          value: `${fmtNum(bm.heures, 1)} h (${fmtNum(bm.nbAbsences ?? bm.salaries)} ${bm.nbAbsences ? 'arrêts' : 'sal.'})`,
        })),
      ],
    });
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList || []);
    if (!arr.length) return;
    setParsing(true);
    setImportFeedback(null);
    try {
      const parsed = await parseBdeseFiles(arr);
      setParseResult(parsed);
      if (parsed.monthly.length === 0 && !parsed.annual) {
        setImportFeedback({
          type: 'err',
          text: 'Aucun fichier Excel BDESE reconnu (Tableau des salariés, Effectif mensuel ou Stat. Absentéisme).',
        });
      }
    } catch (err: any) {
      setImportFeedback({
        type: 'err',
        text: err?.message || 'Erreur lors de l’analyse des fichiers.',
      });
    } finally {
      setParsing(false);
    }
  };

  const handleSyncImportToMonday = async () => {
    if (!parseResult) return;
    setSyncing(true);
    setSyncProgress('Préparation de la synchronisation Monday…');
    setImportFeedback(null);
    try {
      const res = await upsertBdeseImport(monday, parseResult, data, {
        syncDetailBoards,
        syncRhAndBirthdays,
        onProgress: (step) => setSyncProgress(step),
      });
      const detailPart =
        res.detailRowsSynced > 0 ? ` + ${res.detailRowsSynced} lignes détaillées` : '';
      const rhBits: string[] = [];
      if (res.rhCascade) {
        if (res.rhCascade.salariesCreated > 0) rhBits.push(`+${res.rhCascade.salariesCreated} salarié(s)`);
        if (res.rhCascade.salariesExited > 0) rhBits.push(`${res.rhCascade.salariesExited} sortie(s)`);
        if (res.rhCascade.salariesReactivated > 0) rhBits.push(`${res.rhCascade.salariesReactivated} réactivé(s)`);
        const bCount = res.rhCascade.birthdaysCreated + res.rhCascade.birthdaysUpdated;
        if (bCount > 0) rhBits.push(`${bCount} anniversaire(s) MAJ`);
        if (res.rhCascade.birthdaysExited > 0) rhBits.push(`${res.rhCascade.birthdaysExited} anniv. sorti(s)`);
      }
      const rhPart = rhBits.length > 0 ? ` · Synchro RH & Anniversaires : ${rhBits.join(', ')}` : '';
      const warnPart =
        res.detailWarnings.length > 0 ? ` (${res.detailWarnings.join(' · ')})` : '';
      setImportFeedback({
        type: 'ok',
        text: `Synchronisation Monday terminée : ${res.monthsUpserted} mois mis à jour${
          res.annualUpserted ? ` + Synthèse annuelle BDESE ${parseResult.year}` : ''
        }${detailPart}${rhPart}.${warnPart}`,
      });
      setSelectedYear(parseResult.year);
      await loadData(true);
    } catch (err: any) {
      setImportFeedback({
        type: 'err',
        text: `Synchronisation refusée ou incomplète : ${
          err?.message || 'vérifiez vos droits d’écriture sur l’espace 📊 BDESE & RH.'
        }`,
      });
    } finally {
      setSyncing(false);
      setSyncProgress(null);
    }
  };

  const tabs: HubTabItem[] = [
    { id: 'effectifs', label: 'Effectifs', shortLabel: 'Effectifs', badge: yearMonthly.length ? `${yearMonthly.length} mois` : undefined },
    { id: 'mouvements', label: 'Mouvements & Turnover', shortLabel: 'Turnover' },
    { id: 'absenteisme', label: 'Absentéisme', shortLabel: 'Absences' },
    { id: 'doeth', label: 'DOETH & Seniors', shortLabel: 'DOETH' },
    { id: 'egalite', label: 'Égalité Pro (H/F)', shortLabel: 'Égalité H/F' },
  ];

  // =========================================================================
  // GRAPHIQUE 1 : EFFECTIFS MENSUELS + ETP (ZERO FLICKER + ZERO CHEVAUCHEMENT)
  // =========================================================================
  const renderEffectifsChart = () => {
    if (yearMonthly.length === 0) {
      return <div style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>Aucune donnée mensuelle pour {selectedYear}.</div>;
    }
    const W = 780;
    const H = 275;
    const padL = 44;
    const padR = 26;
    const padT = 30;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxVal = Math.max(
      10,
      ...yearMonthly.map((m) =>
        Math.max(
          effChartMode !== 'etp' ? Math.max(m.effTotal || 0, (m.effCdi || 0) + (m.effCdd || 0) + (m.effStage || 0)) : 0,
          effChartMode !== 'headcount' ? m.etp || 0 : 0
        )
      )
    );
    const yMax = Math.ceil((maxVal * 1.16) / 25) * 25;
    const stepX = plotW / Math.max(yearMonthly.length, 1);
    const barW = Math.min(36, stepX * 0.56);
    const yScale = (v: number) => padT + plotH - (v / yMax) * plotH;

    const showBars = effChartMode !== 'etp';
    const showEtp = effChartMode !== 'headcount';

    const etpPoints = showEtp
      ? yearMonthly
          .map((m, i) => {
            if (m.etp === undefined) return null;
            const cx = padL + stepX * i + stepX / 2;
            return `${cx},${yScale(m.etp)}`;
          })
          .filter(Boolean)
          .join(' ')
      : '';

    const hovered = hoveredEffIdx !== null ? yearMonthly[hoveredEffIdx] : null;

    return (
      <div>
        {/* Barre supérieure à hauteur FIXE : empêche tout saut / battement au survol */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            marginBottom: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
            {showBars && (
              <>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#1B4565' }} /> CDI
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#39A9DC' }} /> CDD
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#F59E0B' }} /> Stagiaires
                </span>
              </>
            )}
            {showEtp && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ width: '14px', height: '3px', borderRadius: '999px', backgroundColor: '#0F766E' }} /> ETP Mensuel
              </span>
            )}
          </div>

          {/* Sélecteur de série propre */}
          <div style={{ display: 'inline-flex', gap: '2px', padding: '3px', borderRadius: '9px', backgroundColor: '#F1F5F9', border: '1px solid #E2E8F0' }}>
            {(
              [
                { id: 'both' as const, label: 'Effectifs + ETP' },
                { id: 'headcount' as const, label: 'Effectifs seuls' },
                { id: 'etp' as const, label: 'ETP seul' },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEffChartMode(opt.id)}
                style={{
                  padding: '3px 9px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: effChartMode === opt.id ? '#1B4565' : 'transparent',
                  color: effChartMode === opt.id ? '#FFFFFF' : '#475569',
                  fontSize: '11px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Bandeau d'inspection à hauteur FIXE (0px shift au survol!) */}
        <div
          style={{
            minHeight: '34px',
            padding: '6px 12px',
            marginBottom: '8px',
            borderRadius: '10px',
            backgroundColor: hovered ? '#F0FDFA' : '#F8FBFE',
            border: `1px solid ${hovered ? '#99F6E4' : '#E2EEF6'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
            fontSize: '12px',
            color: hovered ? '#0F766E' : '#64748B',
            fontWeight: 700,
          }}
        >
          {hovered ? (
            <>
              <span>
                <strong>{hovered.name}</strong> : <strong>{fmtNum(hovered.effTotal)} salariés</strong> ({fmtNum(hovered.effCdi)} CDI · {fmtNum(hovered.effCdd)} CDD
                {hovered.effStage ? ` · ${fmtNum(hovered.effStage)} stage` : ''}) · <strong>ETP {fmtNum(hovered.etp, 2)}</strong>
              </span>
              <span style={{ fontSize: '11px', color: '#0F766E', fontWeight: 800 }}>Cliquez pour ouvrir la fiche complète ↗</span>
            </>
          ) : (
            <span>Survolez ou cliquez sur un mois pour inspecter le détail complet (source &amp; ventilation).</span>
          )}
        </div>

        <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            onMouseLeave={() => setHoveredEffIdx(null)}
            style={{ width: '100%', minWidth: '540px', height: 'auto', display: 'block', userSelect: 'none' }}
          >
            {/* Grille horizontale */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const val = Math.round(yMax * t);
              const y = yScale(val);
              return (
                <g key={t} style={{ pointerEvents: 'none' }}>
                  <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#E2EEF6" strokeDasharray="3 3" />
                  <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748B" fontWeight="700">
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Couche visuelle 1 : Colonnes + Barres empilées (pointerEvents: none) */}
            {yearMonthly.map((m, i) => {
              const cx = padL + stepX * i + stepX / 2;
              const x = cx - barW / 2;
              const cdi = m.effCdi || 0;
              const cdd = m.effCdd || 0;
              const stage = m.effStage || 0;
              const hCdi = (cdi / yMax) * plotH;
              const hCdd = (cdd / yMax) * plotH;
              const hStage = (stage / yMax) * plotH;
              const yCdi = padT + plotH - hCdi;
              const yCdd = yCdi - hCdd;
              const yStage = yCdd - hStage;
              const isHover = hoveredEffIdx === i;

              return (
                <g key={`bar-${m.month}`} style={{ pointerEvents: 'none' }}>
                  {isHover && (
                    <rect x={cx - stepX * 0.44} y={padT - 6} width={stepX * 0.88} height={plotH + 10} rx="8" fill="#EBF6FC" />
                  )}
                  {showBars && (
                    <>
                      <rect x={x} y={yCdi} width={barW} height={Math.max(0, hCdi)} rx="2" fill="#1B4565" opacity={isHover ? 1 : 0.92} />
                      <rect x={x} y={yCdd} width={barW} height={Math.max(0, hCdd)} fill="#39A9DC" opacity={isHover ? 1 : 0.94} />
                      {stage > 0 && (
                        <rect x={x} y={yStage} width={barW} height={Math.max(2, hStage)} rx="2" fill="#F59E0B" />
                      )}
                    </>
                  )}
                  <text x={cx} y={H - 12} textAnchor="middle" fontSize="10.5" fill={isHover ? '#0F766E' : '#475569'} fontWeight="800">
                    {monthShort(m.month)}
                  </text>
                </g>
              );
            })}

            {/* Couche visuelle 2 : Courbe ETP */}
            {etpPoints && (
              <g style={{ pointerEvents: 'none' }}>
                <polyline
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={etpPoints}
                />
                <polyline
                  fill="none"
                  stroke="#0F766E"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={etpPoints}
                />
                {yearMonthly.map((m, i) => {
                  if (m.etp === undefined) return null;
                  const cx = padL + stepX * i + stepX / 2;
                  const cy = yScale(m.etp);
                  const isHover = hoveredEffIdx === i;
                  return (
                    <circle
                      key={`etp-dot-${m.month}`}
                      cx={cx}
                      cy={cy}
                      r={isHover ? 5.5 : 4.2}
                      fill={isHover ? '#0F766E' : '#FFFFFF'}
                      stroke="#0F766E"
                      strokeWidth="2.4"
                    />
                  );
                })}
              </g>
            )}

            {/* Couche visuelle 3 : Étiquettes anti-collision (jamais masquées par les points verts!) */}
            {yearMonthly.map((m, i) => {
              const cx = padL + stepX * i + stepX / 2;
              const cdi = m.effCdi || 0;
              const cdd = m.effCdd || 0;
              const stage = m.effStage || 0;
              const yBarTop = yScale(cdi + cdd + stage);
              const yCdiTop = yScale(cdi);
              const yEtp = m.etp !== undefined ? yScale(m.etp) : null;

              if (effChartMode === 'etp') {
                if (yEtp === null) return null;
                return (
                  <text
                    key={`lbl-etp-${m.month}`}
                    x={cx}
                    y={yEtp - 10}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#0F766E"
                    fontWeight="900"
                    stroke="#FFFFFF"
                    strokeWidth="3.5"
                    paintOrder="stroke"
                    style={{ pointerEvents: 'none' }}
                  >
                    {fmtNum(m.etp, 1)}
                  </text>
                );
              }

              // Mode 'both' ou 'headcount' : si le point vert ETP est proche du haut de la barre, placer le total proprement DANS la barre sombre (texte blanc net)
              const dotNearTop = showEtp && yEtp !== null && Math.abs(yEtp - (yBarTop - 7)) < 18;
              const totalY = dotNearTop ? Math.min(padT + plotH - 10, yCdiTop + 18) : yBarTop - 8;
              const totalFill = dotNearTop ? '#FFFFFF' : '#1B4565';

              return (
                <g key={`lbl-${m.month}`} style={{ pointerEvents: 'none' }}>
                  <text
                    x={cx}
                    y={totalY}
                    textAnchor="middle"
                    fontSize="10"
                    fill={totalFill}
                    fontWeight="900"
                    stroke={dotNearTop ? 'none' : '#FFFFFF'}
                    strokeWidth={dotNearTop ? 0 : 3.5}
                    paintOrder="stroke"
                  >
                    {fmtNum(m.effTotal)}
                  </text>
                  {showEtp && yEtp !== null && hoveredEffIdx === i && (
                    <text
                      x={cx}
                      y={yEtp - 10}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill="#0F766E"
                      fontWeight="900"
                      stroke="#FFFFFF"
                      strokeWidth="4"
                      paintOrder="stroke"
                    >
                      ETP {fmtNum(m.etp, 1)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Couche interactive UNIQUE tout au-dessus : 1 zone hit-target propre par mois (zéro flicker!) */}
            {yearMonthly.map((m, i) => {
              const cx = padL + stepX * i + stepX / 2;
              return (
                <rect
                  key={`hit-eff-${m.month}`}
                  x={cx - stepX / 2}
                  y={0}
                  width={stepX}
                  height={H}
                  fill="transparent"
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredEffIdx(i)}
                  onClick={() => openMonthDetail(m)}
                />
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  // =========================================================================
  // GRAPHIQUE 2 : MOUVEMENTS & TURNOVER (ZERO FLICKER + ANTI-COLLISION LABELS)
  // =========================================================================
  const renderMouvementsChart = () => {
    if (yearMonthly.length === 0) {
      return <div style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>Aucune donnée mensuelle.</div>;
    }
    const W = 780;
    const H = 260;
    const padL = 38;
    const padR = 46;
    const padT = 30;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxMov = Math.max(5, ...yearMonthly.map((m) => Math.max(m.inCdi || 0, m.outCdi || 0)));
    const yMovMax = Math.ceil((maxMov * 1.25) / 5) * 5;
    const maxTurn = Math.max(4, ...yearMonthly.map((m) => m.turnoverCdi || 0));
    const yTurnMax = Math.ceil(maxTurn * 1.3);
    const stepX = plotW / Math.max(yearMonthly.length, 1);
    const barW = Math.min(16, stepX * 0.27);

    const yTurn = (v: number) => padT + plotH - (v / yTurnMax) * plotH;
    const turnPts = yearMonthly
      .map((m, i) => `${padL + stepX * i + stepX / 2},${yTurn(m.turnoverCdi || 0)}`)
      .join(' ');
    const hovered = hoveredMovIdx !== null ? yearMonthly[hoveredMovIdx] : null;

    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '8px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#10B981' }} /> Entrées CDI
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#EF4444' }} /> Sorties CDI
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '14px', height: '3px', borderRadius: '999px', backgroundColor: '#D97706' }} /> Turnover CDI (%)
          </span>
        </div>

        {/* Bandeau fixe anti-saut */}
        <div
          style={{
            minHeight: '34px',
            padding: '6px 12px',
            marginBottom: '8px',
            borderRadius: '10px',
            backgroundColor: hovered ? '#FFFBEB' : '#F8FBFE',
            border: `1px solid ${hovered ? '#FDE68A' : '#E2EEF6'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
            fontSize: '12px',
            color: hovered ? '#92400E' : '#64748B',
            fontWeight: 700,
          }}
        >
          {hovered ? (
            <>
              <span>
                <strong>{hovered.name}</strong> : <strong style={{ color: '#059669' }}>+{fmtNum(hovered.inCdi ?? 0)} entrées CDI</strong> ·{' '}
                <strong style={{ color: '#DC2626' }}>-{fmtNum(hovered.outCdi ?? 0)} sorties CDI</strong> ·{' '}
                <strong>Turnover {fmtPct(hovered.turnoverCdi, 2)}</strong> (CDD : +{fmtNum(hovered.inCdd ?? 0)} / -{fmtNum(hovered.outCdd ?? 0)})
              </span>
              <span style={{ fontSize: '11px', fontWeight: 800 }}>Cliquez pour la fiche du mois ↗</span>
            </>
          ) : (
            <span>Survolez ou cliquez sur un mois pour voir les entrées/sorties CDI &amp; CDD exactes.</span>
          )}
        </div>

        <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            onMouseLeave={() => setHoveredMovIdx(null)}
            style={{ width: '100%', minWidth: '540px', height: 'auto', display: 'block', userSelect: 'none' }}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padT + plotH * (1 - t);
              return (
                <g key={t} style={{ pointerEvents: 'none' }}>
                  <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#E2EEF6" strokeDasharray="3 3" />
                  <text x={padL - 7} y={y + 4} textAnchor="end" fontSize="10" fill="#64748B" fontWeight="700">
                    {Math.round(yMovMax * t)}
                  </text>
                  <text x={W - padR + 7} y={y + 4} textAnchor="start" fontSize="10" fill="#D97706" fontWeight="700">
                    {fmtNum(yTurnMax * t, 1)}%
                  </text>
                </g>
              );
            })}

            {yearMonthly.map((m, i) => {
              const cx = padL + stepX * i + stepX / 2;
              const hIn = ((m.inCdi || 0) / yMovMax) * plotH;
              const hOut = ((m.outCdi || 0) / yMovMax) * plotH;
              const isHover = hoveredMovIdx === i;
              return (
                <g key={`mov-bar-${m.month}`} style={{ pointerEvents: 'none' }}>
                  {isHover && (
                    <rect x={cx - stepX * 0.44} y={padT - 6} width={stepX * 0.88} height={plotH + 10} rx="8" fill="#FEF3C7" opacity="0.55" />
                  )}
                  <rect x={cx - barW - 1.5} y={padT + plotH - hIn} width={barW} height={Math.max(0, hIn)} rx="2.5" fill="#10B981" opacity={isHover ? 1 : 0.88} />
                  <rect x={cx + 1.5} y={padT + plotH - hOut} width={barW} height={Math.max(0, hOut)} rx="2.5" fill="#EF4444" opacity={isHover ? 1 : 0.88} />
                  <text x={cx} y={H - 12} textAnchor="middle" fontSize="10.5" fill={isHover ? '#B45309' : '#475569'} fontWeight="800">
                    {monthShort(m.month)}
                  </text>
                </g>
              );
            })}

            <g style={{ pointerEvents: 'none' }}>
              <polyline fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" points={turnPts} />
              <polyline fill="none" stroke="#D97706" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={turnPts} />
              {yearMonthly.map((m, i) => {
                const cx = padL + stepX * i + stepX / 2;
                const cy = yTurn(m.turnoverCdi || 0);
                const maxBarTop = padT + plotH - (Math.max(m.inCdi || 0, m.outCdi || 0) / yMovMax) * plotH;
                // Si le point est proche ou sous le haut d'une barre, remonter l'étiquette juste au-dessus de la barre/point avec halo blanc net
                const lblY = Math.min(cy - 10, maxBarTop - 6);
                const isHover = hoveredMovIdx === i;
                return (
                  <g key={`turn-${m.month}`}>
                    <circle cx={cx} cy={cy} r={isHover ? 5.2 : 4} fill={isHover ? '#D97706' : '#FFFFFF'} stroke="#D97706" strokeWidth="2.2" />
                    <text
                      x={cx}
                      y={Math.max(14, lblY)}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill="#92400E"
                      fontWeight="900"
                      stroke="#FFFFFF"
                      strokeWidth="4"
                      paintOrder="stroke"
                    >
                      {fmtNum(m.turnoverCdi, 1)}%
                    </text>
                  </g>
                );
              })}
            </g>

            {/* Zone hit-target unique tout au-dessus */}
            {yearMonthly.map((m, i) => {
              const cx = padL + stepX * i + stepX / 2;
              return (
                <rect
                  key={`hit-mov-${m.month}`}
                  x={cx - stepX / 2}
                  y={0}
                  width={stepX}
                  height={H}
                  fill="transparent"
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredMovIdx(i)}
                  onClick={() => openMonthDetail(m)}
                />
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  // =========================================================================
  // GRAPHIQUE 3 : ABSENTÉISME GLOBAL VS SUBI (ZERO FLICKER + ANTI-COLLISION)
  // =========================================================================
  const renderAbsenteismeChart = () => {
    if (yearMonthly.length === 0) {
      return <div style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>Aucune donnée d’absentéisme.</div>;
    }
    const W = 780;
    const H = 260;
    const padL = 42;
    const padR = 24;
    const padT = 28;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxPct = Math.max(5, ...yearMonthly.map((m) => Math.max(m.tauxGlobal || 0, m.tauxSubi || 0)));
    const yMax = Math.ceil((maxPct * 1.24) / 2) * 2;
    const stepX = plotW / Math.max(yearMonthly.length, 1);
    const yPos = (v: number) => padT + plotH - (v / yMax) * plotH;

    const globalPts = yearMonthly
      .map((m, i) => `${padL + stepX * i + stepX / 2},${yPos(m.tauxGlobal || 0)}`)
      .join(' ');
    const subiPts = yearMonthly
      .map((m, i) => `${padL + stepX * i + stepX / 2},${yPos(m.tauxSubi || 0)}`)
      .join(' ');
    const hovered = hoveredAbsIdx !== null ? yearMonthly[hoveredAbsIdx] : null;

    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '14px', height: '3px', borderRadius: '999px', backgroundColor: '#1B4565' }} /> Taux Global (hors CP &amp; MOD)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '14px', height: '3px', borderRadius: '999px', backgroundColor: '#DC2626' }} /> Taux Subi (MAL + AT + INJ)
            </span>
          </div>
        </div>

        {/* Bandeau fixe */}
        <div
          style={{
            minHeight: '34px',
            padding: '6px 12px',
            marginBottom: '8px',
            borderRadius: '10px',
            backgroundColor: hovered ? '#FEF2F2' : '#F8FBFE',
            border: `1px solid ${hovered ? '#FECACA' : '#E2EEF6'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
            fontSize: '12px',
            color: hovered ? '#991B1B' : '#64748B',
            fontWeight: 700,
          }}
        >
          {hovered ? (
            <>
              <span>
                <strong>{hovered.name}</strong> : Global <strong style={{ color: '#1B4565' }}>{fmtPct(hovered.tauxGlobal, 2)}</strong> ({fmtNum(hovered.absGlobalH, 0)} h) · Subi{' '}
                <strong style={{ color: '#DC2626' }}>{fmtPct(hovered.tauxSubi, 2)}</strong> ({fmtNum(hovered.absSubiH, 0)} h) / {fmtNum(hovered.hTheo, 0)} h théoriques
              </span>
              <span style={{ fontSize: '11px', fontWeight: 800 }}>Cliquez pour filtrer les motifs ci-dessous</span>
            </>
          ) : (
            <span>Survolez un mois ou cliquez dessus pour filtrer ses motifs d’absence ci-dessous.</span>
          )}
        </div>

        <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            onMouseLeave={() => setHoveredAbsIdx(null)}
            style={{ width: '100%', minWidth: '540px', height: 'auto', display: 'block', userSelect: 'none' }}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const val = yMax * t;
              const y = yPos(val);
              return (
                <g key={t} style={{ pointerEvents: 'none' }}>
                  <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#E2EEF6" strokeDasharray="3 3" />
                  <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748B" fontWeight="700">
                    {fmtNum(val, 0)}%
                  </text>
                </g>
              );
            })}

            {yearMonthly.map((m, i) => {
              const cx = padL + stepX * i + stepX / 2;
              const active = selectedAbsMonth === m.month;
              const isHover = hoveredAbsIdx === i;
              return (
                <g key={`abs-col-${m.month}`} style={{ pointerEvents: 'none' }}>
                  {(active || isHover) && (
                    <rect
                      x={cx - stepX * 0.44}
                      y={padT - 6}
                      width={stepX * 0.88}
                      height={plotH + 10}
                      rx="8"
                      fill={active ? '#FEE2E2' : '#F1F5F9'}
                      opacity="0.7"
                    />
                  )}
                  <text x={cx} y={H - 12} textAnchor="middle" fontSize="10.5" fill={active || isHover ? '#DC2626' : '#475569'} fontWeight="800">
                    {monthShort(m.month)}
                  </text>
                </g>
              );
            })}

            <g style={{ pointerEvents: 'none' }}>
              <polyline fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" points={globalPts} />
              <polyline fill="none" stroke="#1B4565" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" points={globalPts} />
              <polyline fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" points={subiPts} />
              <polyline fill="none" stroke="#DC2626" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" points={subiPts} />

              {yearMonthly.map((m, i) => {
                const cx = padL + stepX * i + stepX / 2;
                const yG = yPos(m.tauxGlobal || 0);
                const yS = yPos(m.tauxSubi || 0);
                const tooClose = Math.abs(yS - yG) < 18;
                const isHover = hoveredAbsIdx === i;
                return (
                  <g key={`abs-pt-${m.month}`}>
                    <circle cx={cx} cy={yG} r={isHover ? 5.2 : 4} fill={isHover ? '#1B4565' : '#FFFFFF'} stroke="#1B4565" strokeWidth="2.3" />
                    <text
                      x={cx}
                      y={yG - 9}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#1B4565"
                      fontWeight="900"
                      stroke="#FFFFFF"
                      strokeWidth="3.8"
                      paintOrder="stroke"
                    >
                      {fmtNum(m.tauxGlobal, 1)}%
                    </text>
                    <circle cx={cx} cy={yS} r={isHover ? 5.2 : 4} fill={isHover ? '#DC2626' : '#FFFFFF'} stroke="#DC2626" strokeWidth="2.3" />
                    <text
                      x={cx}
                      y={tooClose ? yS + 16 : yS + 14}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#DC2626"
                      fontWeight="900"
                      stroke="#FFFFFF"
                      strokeWidth="3.8"
                      paintOrder="stroke"
                    >
                      {fmtNum(m.tauxSubi, 1)}%
                    </text>
                  </g>
                );
              })}
            </g>

            {/* Zone hit-target unique tout au-dessus */}
            {yearMonthly.map((m, i) => {
              const cx = padL + stepX * i + stepX / 2;
              return (
                <rect
                  key={`hit-abs-${m.month}`}
                  x={cx - stepX / 2}
                  y={0}
                  width={stepX}
                  height={H}
                  fill="transparent"
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredAbsIdx(i)}
                  onClick={() => setSelectedAbsMonth(selectedAbsMonth === m.month ? 'all' : m.month)}
                />
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  return (
    <div style={{ padding: '4px 0 28px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* En-tête BDESE responsive */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0F3B4C 0%, #145369 55%, #0F766E 100%)',
          borderRadius: '18px',
          padding: '16px 18px',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '14px',
          flexWrap: 'wrap',
          boxShadow: '0 8px 26px rgba(15, 59, 76, 0.18)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 280px' }}>
          <div
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '13px',
              backgroundColor: 'rgba(255, 255, 255, 0.14)',
              border: '1px solid rgba(255, 255, 255, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <BarChart3 size={21} color="#5EEAD4" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '19px', fontWeight: 900, color: '#FFFFFF' }}>
                Hub BDESE &amp; Indicateurs Sociaux
              </h1>
            </div>
            <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: 'rgba(255, 255, 255, 0.84)' }}>
              Cliquez sur n’importe quel indicateur ou mois pour voir sa formule, sa ventilation et sa source Monday.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
          <FacilitySelect
            variant="dark"
            compact
            minWidth="126px"
            value={String(selectedYear)}
            onChange={(val) => setSelectedYear(Number(val))}
            options={availableYears.map((y) => ({ value: String(y), label: `Année ${y}` }))}
          />

          <button
            type="button"
            onClick={() => {
              setShowImport((v) => !v);
              setImportFeedback(null);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '34px',
              padding: '0 12px',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: '#F7AC37',
              color: '#1B4565',
              fontSize: '12px',
              fontWeight: 900,
              cursor: 'pointer',
              boxShadow: '0 3px 10px rgba(0,0,0,0.15)',
            }}
          >
            <Upload size={14} />
            <span>Importer Excel / ZIP</span>
          </button>

          <button
            type="button"
            onClick={() => exportBdeseToExcel(selectedYear, yearMonthly, yearAnnual)}
            disabled={yearMonthly.length === 0 && !yearAnnual}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '34px',
              padding: '0 11px',
              borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.28)',
              backgroundColor: 'rgba(255,255,255,0.14)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Download size={14} />
            <span>Export CSE</span>
          </button>

          <a
            href={`https://groupefacility.monday.com/workspaces/${BDESE_WORKSPACE_ID}`}
            target="_blank"
            rel="noopener noreferrer"
            title="Ouvrir l’espace privé 📊 BDESE & RH sur Monday"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '34px',
              padding: '0 10px',
              borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.24)',
              backgroundColor: 'rgba(255,255,255,0.10)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            <span>Monday</span>
            <ExternalLink size={12} />
          </a>

          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={loading}
            title="Actualiser depuis Monday"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.24)',
              backgroundColor: 'rgba(255,255,255,0.10)',
              color: '#FFFFFF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: loading ? 'wait' : 'pointer',
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Panneau d'import Excel / ZIP dépliable */}
      {showImport && (
        <div
          style={{
            backgroundColor: '#FFFFFF',
            border: '1.5px solid #99F6E4',
            borderRadius: '16px',
            padding: '18px 20px',
            boxShadow: '0 10px 30px rgba(15, 118, 110, 0.10)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <div>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15.5px', fontWeight: 900, color: '#1B4565', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileSpreadsheet size={18} color="#0F766E" />
                Import mensuel / annuel (Excel `.xlsx` ou archives `.zip`)
              </div>
              <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                Glissez-déposez le <strong>Tableau des salariés</strong>, les exports <strong>Effectif mensuel</strong> et/ou <strong>Stat. Absentéisme</strong> (fichiers individuels ou dossiers `.zip` complets).
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowImport(false)}
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                border: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
                color: '#64748B',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={15} />
            </button>
          </div>

          <div
            style={{
              padding: '11px 14px',
              borderRadius: '11px',
              backgroundColor: '#F8FBFE',
              border: '1px solid #D7EAF5',
              fontSize: '11.5px',
              color: '#334155',
              lineHeight: 1.5,
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
            }}
          >
            <div style={{ fontWeight: 900, color: '#1B4565', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Database size={14} color="#0F766E" />
              Formats reconnus automatiquement (exports paie bruts, détection souple par nom de colonne)
            </div>
            <div>
              • <strong>Tableau des salariés</strong> (<code>.xlsx</code>) : détection par en-têtes (<em>Nom, Sexe, Naissance, Qualification, Statut, Entrée, Sortie, Contrat, Durée, DOETH, Brut…</em>) — même si l’ordre des colonnes évolue.
            </div>
            <div>
              • <strong>Effectif mensuel</strong> &amp; <strong>Stat. Absentéisme</strong> (<code>.xlsx</code> unitaire ou <code>.zip</code> annuel) : nom de fichier contenant le mois (ex. <code>Décembre 2026</code>), lignes brutes Silae conservées.
            </div>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                marginTop: '4px',
                fontWeight: 800,
                color: '#0F766E',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={syncDetailBoards}
                onChange={(e) => setSyncDetailBoards(e.target.checked)}
                style={{ accentColor: '#0F766E', width: '14px', height: '14px' }}
              />
              Synchroniser aussi les archives détaillées (Contrats par mois &amp; Base Salariés RH — sans doublon)
            </label>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                marginTop: '2px',
                fontWeight: 800,
                color: '#1B4565',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={syncRhAndBirthdays}
                onChange={(e) => setSyncRhAndBirthdays(e.target.checked)}
                style={{ accentColor: '#39A9DC', width: '14px', height: '14px' }}
              />
              Mettre à jour en cascade l’Annuaire Salariés (entrées/sorties sans écraser tél./langue) + les Anniversaires (JJ/MM RGPD)
            </label>
          </div>

          {isViewerAccount && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '9px',
                padding: '10px 13px',
                borderRadius: '10px',
                backgroundColor: '#FFFBEB',
                border: '1px solid #FCD34D',
                fontSize: '12px',
                color: '#92400E',
                fontWeight: 700,
                lineHeight: 1.45,
              }}
            >
              <AlertTriangle size={16} color="#D97706" style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>
                <strong>Compte en mode Observateur (lecture seule) :</strong> vous pouvez prévisualiser vos fichiers Excel/ZIP ici, mais Monday bloquera l’enregistrement lors du clic sur « Synchroniser sur Monday ». Demandez à <strong>Laurent GUILLOU</strong> ou <strong>Christine GUILLOU</strong> de passer votre compte en rôle <strong>« Utilisateur »</strong> dans <em>Monday → Administration → Gestion des utilisateurs</em>.
              </span>
            </div>
          )}

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              void handleFilesSelected(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: `2px dashed ${dragActive ? '#0F766E' : '#CBD5E1'}`,
              backgroundColor: dragActive ? '#F0FDFA' : '#F8FBFE',
              borderRadius: '14px',
              padding: '22px 16px',
              textAlign: 'center',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xlsx,.xls,.zip"
              style={{ display: 'none' }}
              onChange={(e) => {
                if (e.target.files) void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            {parsing ? (
              <div style={{ color: '#0F766E', fontWeight: 800, fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                <Loader2 size={18} className="animate-spin" /> Analyse des fichiers Excel / ZIP en cours…
              </div>
            ) : (
              <>
                <Upload size={26} color="#0F766E" style={{ margin: '0 auto 6px' }} />
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#1B4565' }}>
                  Cliquez ou glissez vos fichiers `.xlsx` / `.zip` ici
                </div>
                <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '3px' }}>
                  Fusion incrémentale automatique : importer un seul mois (ex: Décembre 2026) complète sans écraser les autres mois.
                </div>
              </>
            )}
          </div>

          {parseResult && (
            <div
              style={{
                backgroundColor: '#F8FBFE',
                border: '1px solid #D7EAF5',
                borderRadius: '12px',
                padding: '14px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '13px', fontWeight: 900, color: '#1B4565' }}>
                    Aperçu détecté ({parseResult.detectedFiles.length} fichier(s)) — Exercice :
                  </div>
                  <FacilitySelect
                    compact
                    minWidth="112px"
                    value={String(parseResult.year)}
                    onChange={(val) => setParseResult((prev) => (prev ? retargetBdeseParseYear(prev, Number(val)) : prev))}
                    options={Array.from(
                      new Set([
                        ...availableYears,
                        parseResult.year,
                        new Date().getFullYear(),
                        new Date().getFullYear() + 1,
                        new Date().getFullYear() + 2,
                      ])
                    )
                      .sort((a, b) => b - a)
                      .map((y) => ({ value: String(y), label: `Année ${y}` }))}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleSyncImportToMonday()}
                  disabled={syncing || (parseResult.monthly.length === 0 && !parseResult.annual)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 16px',
                    borderRadius: '9px',
                    border: 'none',
                    backgroundColor: '#0F766E',
                    color: '#FFFFFF',
                    fontSize: '12.5px',
                    fontWeight: 900,
                    cursor: syncing ? 'wait' : 'pointer',
                  }}
                >
                  {syncing ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  <span>{syncing ? syncProgress || 'Synchronisation…' : 'Synchroniser sur Monday'}</span>
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ padding: '4px 9px', borderRadius: '8px', backgroundColor: '#E0F2FE', color: '#0369A1', fontSize: '11.5px', fontWeight: 800 }}>
                  {parseResult.monthly.length} mois calculé(s)
                </span>
                {parseResult.contracts.length > 0 && (
                  <span style={{ padding: '4px 9px', borderRadius: '8px', backgroundColor: '#F1F5F9', color: '#334155', fontSize: '11.5px', fontWeight: 800 }}>
                    {parseResult.contracts.length} lignes contrats
                  </span>
                )}
                {parseResult.absences.length > 0 && (
                  <span style={{ padding: '4px 9px', borderRadius: '8px', backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: '11.5px', fontWeight: 800 }}>
                    {parseResult.absences.length} lignes absences
                  </span>
                )}
                {parseResult.employees.length > 0 && (
                  <span style={{ padding: '4px 9px', borderRadius: '8px', backgroundColor: '#EDE9FE', color: '#6D28D9', fontSize: '11.5px', fontWeight: 800 }}>
                    {parseResult.employees.length} fiches salariés
                  </span>
                )}
                {parseResult.annual && (
                  <span style={{ padding: '4px 9px', borderRadius: '8px', backgroundColor: '#DCFCE7', color: '#15803D', fontSize: '11.5px', fontWeight: 800 }}>
                    Synthèse : {parseResult.annual.eff3112Total} actifs · ETP {fmtNum(parseResult.annual.etp3112Total, 2)} · DOETH {fmtNum(parseResult.annual.doeth, 2)} · Seniors {parseResult.annual.seniors50}
                  </span>
                )}
              </div>

              {parseResult.warnings.length > 0 && (
                <div style={{ fontSize: '11.5px', color: '#B45309', backgroundColor: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '8px', padding: '8px 10px' }}>
                  {parseResult.warnings.map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {importFeedback && (
            <div
              style={{
                padding: '10px 13px',
                borderRadius: '10px',
                backgroundColor: importFeedback.type === 'ok' ? '#ECFDF5' : '#FEF2F2',
                border: `1px solid ${importFeedback.type === 'ok' ? '#A7F3D0' : '#FECACA'}`,
                color: importFeedback.type === 'ok' ? '#047857' : '#DC2626',
                fontSize: '12px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              {importFeedback.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
              <span>{importFeedback.text}</span>
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#DC2626',
            fontSize: '12.5px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Barre d'onglets unifiée */}
      <HubTabBar
        tabs={tabs}
        activeId={activeTab}
        onSelect={(id) => setActiveTab(id as BdeseTab)}
        ariaLabel="Onglets Hub BDESE"
        style={{ marginBottom: 0 }}
      />

      {loading && yearMonthly.length === 0 && !yearAnnual ? (
        <div style={{ padding: '64px 0', textAlign: 'center', color: '#64748B', fontSize: '13.5px', fontWeight: 700 }}>
          <Loader2 size={28} className="animate-spin" style={{ margin: '0 auto 10px', color: '#0F766E' }} />
          Chargement des indicateurs BDESE {selectedYear}…
        </div>
      ) : (
        <>
          {/* ===================== ONGLET 1 : EFFECTIFS ===================== */}
          {activeTab === 'effectifs' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: '12px' }}>
                <KpiCard
                  label="Effectif au 31/12"
                  value={fmtNum(yearAnnual?.eff3112Total ?? latestMonth?.effTotal)}
                  badge={yearAnnual ? `${yearAnnual.eff3112Cdi} CDI · ${yearAnnual.eff3112Cdd} CDD` : undefined}
                  sub={latestMonth ? `Dernier mois (${latestMonth.name}) : ${fmtNum(latestMonth.effTotal)} sal.` : undefined}
                  icon={Users}
                  accent="#1B4565"
                  onClick={() =>
                    openDetailModal({
                      title: `Effectif au 31/12 — ${selectedYear}`,
                      value: `${fmtNum(yearAnnual?.eff3112Total ?? latestMonth?.effTotal)} salariés`,
                      accent: '#1B4565',
                      sourceFile: 'Tableau des salariés.xlsx (colonne Date de sortie vide + Type de contrat)',
                      mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                      mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                      formula: 'Nombre de salariés présents (sans date de sortie) au 31/12 de l’exercice.',
                      rows: [
                        {
                          label: 'Effectif total au 31/12',
                          value: fmtNum(yearAnnual?.eff3112Total),
                          highlight: true,
                          drill: { id: 'eff-all', predicate: (e) => e.isActive, sortBy: 'nameAsc' },
                        },
                        {
                          label: 'Dont CDI (01)',
                          value: fmtNum(yearAnnual?.eff3112Cdi),
                          drill: { id: 'eff-cdi', predicate: (e) => e.isActive && e.contrat.toUpperCase().startsWith('01'), sortBy: 'nameAsc' },
                        },
                        {
                          label: 'Dont CDD (02)',
                          value: fmtNum(yearAnnual?.eff3112Cdd),
                          drill: { id: 'eff-cdd', predicate: (e) => e.isActive && e.contrat.toUpperCase().startsWith('02'), sortBy: 'nameAsc' },
                        },
                        {
                          label: 'Ouvriers (07)',
                          value: fmtNum(yearAnnual?.ouvriers),
                          drill: { id: 'eff-ouv', predicate: (e) => e.isActive && e.statutConv.startsWith('07'), sortBy: 'nameAsc' },
                        },
                        {
                          label: 'Employés (06)',
                          value: fmtNum(yearAnnual?.employes),
                          drill: { id: 'eff-emp', predicate: (e) => e.isActive && e.statutConv.startsWith('06'), sortBy: 'nameAsc' },
                        },
                        {
                          label: 'Agents de maîtrise (05)',
                          value: fmtNum(yearAnnual?.agentsMaitrise),
                          drill: { id: 'eff-mait', predicate: (e) => e.isActive && e.statutConv.startsWith('05'), sortBy: 'nameAsc' },
                        },
                        ...(latestMonth ? [{ label: `Dernier export mensuel (${latestMonth.name})`, value: `${fmtNum(latestMonth.effTotal)} sal.` }] : []),
                      ],
                    })
                  }
                />
                <KpiCard
                  label="ETP au 31/12"
                  value={fmtNum(yearAnnual?.etp3112Total ?? latestMonth?.etp, 2)}
                  badge={yearAnnual ? `${fmtNum(yearAnnual.etp3112Cdi, 1)} CDI` : undefined}
                  sub={yearAnnual ? `CDD : ${fmtNum(yearAnnual.etp3112Cdd, 2)} ETP · Base 151,67 h` : undefined}
                  icon={Activity}
                  accent="#0F766E"
                  onClick={() =>
                    setDetailModal({
                      title: `Équivalent Temps Plein (ETP) au 31/12 — ${selectedYear}`,
                      value: `${fmtNum(yearAnnual?.etp3112Total ?? latestMonth?.etp, 2)} ETP`,
                      accent: '#0F766E',
                      sourceFile: 'Tableau des salariés.xlsx (Durée mensuelle col. N) · Courbe mensuelle issue des exports paie « Effectif mensuel »',
                      mondayBoardName: '📅 BDESE — Synthèse Annuelle',
                      mondayBoardId: BDESE_ANNUAL_BOARD_ID,
                      formula: '∑ min(1 ; Durée mensuelle contractuelle / 151,67 h) sur les salariés actifs au 31/12.',
                      rows: [
                        { label: 'ETP Total au 31/12', value: fmtNum(yearAnnual?.etp3112Total, 2), highlight: true },
                        { label: 'ETP CDI au 31/12', value: fmtNum(yearAnnual?.etp3112Cdi, 2) },
                        { label: 'ETP CDD au 31/12', value: fmtNum(yearAnnual?.etp3112Cdd, 2) },
                        ...(latestMonth ? [{ label: `ETP paie (${latestMonth.name})`, value: fmtNum(latestMonth.etp, 2) }] : []),
                      ],
                      footerNote: 'Note : l’ETP mensuel issu de la paie inclut les heures complémentaires/supplémentaires, ce qui peut le rendre ponctuellement supérieur à l’effectif physique de fin de mois.',
                    })
                  }
                />
                <KpiCard
                  label="Effectif Moyen Annuel"
                  value={fmtNum(yearAnnual?.effMoyTotal, 2)}
                  sub={
                    yearAnnual
                      ? `CDI : ${fmtNum(yearAnnual.effMoyCdi, 1)} · CDD : ${fmtNum(yearAnnual.effMoyCdd, 1)}`
                      : 'Importez le Tableau des salariés'
                  }
                  icon={Briefcase}
                  accent="#0284C7"
                  onClick={() =>
                    setDetailModal({
                      title: `Effectif Moyen Annuel — ${selectedYear}`,
                      value: fmtNum(yearAnnual?.effMoyTotal, 2),
                      accent: '#0284C7',
                      sourceFile: 'Tableau des salariés.xlsx (colonnes mensuelles Janvier→Décembre & prorata annuel)',
                      mondayBoardName: '📅 BDESE — Synthèse Annuelle',
                      mondayBoardId: BDESE_ANNUAL_BOARD_ID,
                      formula: 'Somme sur l’ensemble des salariés de leur prorata de présence sur 12 mois (mois présents / 12).',
                      rows: [
                        { label: 'Effectif moyen total', value: fmtNum(yearAnnual?.effMoyTotal, 2), highlight: true },
                        { label: 'Effectif moyen CDI', value: fmtNum(yearAnnual?.effMoyCdi, 2) },
                        { label: 'Effectif moyen CDD', value: fmtNum(yearAnnual?.effMoyCdd, 2) },
                        { label: 'Effectif moyen Temps Plein', value: fmtNum(yearAnnual?.effMoyTp, 2) },
                        { label: 'Effectif moyen Temps Partiel', value: fmtNum(yearAnnual?.effMoyPartiel, 2) },
                      ],
                    })
                  }
                />
                <KpiCard
                  label="Part Temps Partiel"
                  value={fmtPct(yearAnnual?.partTempsPartiel, 1)}
                  badge={yearAnnual ? `${fmtNum(yearAnnual.dureeMoyPartiel, 1)} h/sem` : undefined}
                  sub={
                    yearAnnual
                      ? `${yearAnnual.activePartielCount} partiels (${yearAnnual.partielF} F · ${yearAnnual.partielH} H)`
                      : undefined
                  }
                  icon={Scale}
                  accent="#D97706"
                  onClick={() =>
                    openDetailModal({
                      title: `Temps Plein vs Temps Partiel — ${selectedYear}`,
                      value: fmtPct(yearAnnual?.partTempsPartiel, 1),
                      accent: '#D97706',
                      sourceFile: 'Tableau des salariés.xlsx (colonne Durée mensuelle < 151,6 h + Sexe H/F)',
                      mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                      mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                      formula: '(Salariés actifs < 151,6 h/mois) ÷ Effectif total actif au 31/12 × 100.',
                      rows: [
                        {
                          label: 'Temps partiel au 31/12',
                          value: `${fmtNum(yearAnnual?.activePartielCount)} (${fmtPct(yearAnnual?.partTempsPartiel, 1)})`,
                          highlight: true,
                          drill: { id: 'tp-partiel', predicate: (e) => e.isActive && e.duree < 151.6, sortBy: 'nameAsc' },
                        },
                        {
                          label: 'Temps plein au 31/12',
                          value: fmtNum(yearAnnual?.activeTpCount),
                          drill: { id: 'tp-plein', predicate: (e) => e.isActive && e.duree >= 151.6, sortBy: 'nameAsc' },
                        },
                        { label: 'Durée hebdo moyenne temps partiel', value: `${fmtNum(yearAnnual?.dureeMoyPartiel, 1)} h/sem` },
                        { label: 'Temps partiel Femmes / Hommes', value: `${fmtNum(yearAnnual?.partielF)} F · ${fmtNum(yearAnnual?.partielH)} H` },
                      ],
                    })
                  }
                />
              </div>

              {/* Graphique Effectifs mensuels */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                  Évolution mensuelle des effectifs &amp; ETP — {selectedYear}
                </div>
                {renderEffectifsChart()}
              </div>

              {/* CSP + Temps Plein / Partiel */}
              {yearAnnual && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px' }}>
                  <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                      <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                        Catégories Socio-Professionnelles (au 31/12)
                      </div>
                      <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748B' }}>Cliquez une catégorie</span>
                    </div>
                    {[
                      { id: 'csp-07', code: '07', label: 'Ouvriers (07)', count: yearAnnual.ouvriers, color: '#1B4565' },
                      { id: 'csp-06', code: '06', label: 'Employés (06)', count: yearAnnual.employes, color: '#39A9DC' },
                      { id: 'csp-05', code: '05', label: 'Agents de maîtrise (05)', count: yearAnnual.agentsMaitrise, color: '#0F766E' },
                    ].map((row) => {
                      const pct = yearAnnual.eff3112Total > 0 ? (row.count / yearAnnual.eff3112Total) * 100 : 0;
                      return (
                        <button
                          key={row.label}
                          type="button"
                          onClick={() =>
                            openDetailModal({
                              title: `Catégories Socio-Professionnelles — ${selectedYear}`,
                              value: `${yearAnnual.eff3112Total} actifs au 31/12`,
                              accent: '#1B4565',
                              sourceFile: 'Tableau des salariés.xlsx (colonne Statut conventionnel sur actifs au 31/12)',
                              mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                              mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                              formula: 'Ventilation des salariés actifs au 31/12 par statut conventionnel (07 Ouvrier, 06 Employé, 05 Agent de maîtrise).',
                              initialDrillId: row.id,
                              rows: [
                                {
                                  label: 'Ouvriers (07)',
                                  value: `${yearAnnual.ouvriers} (${fmtPct(yearAnnual.eff3112Total > 0 ? (yearAnnual.ouvriers / yearAnnual.eff3112Total) * 100 : 0, 1)})`,
                                  highlight: row.id === 'csp-07',
                                  drill: { id: 'csp-07', predicate: (e) => e.isActive && e.statutConv.startsWith('07'), sortBy: 'nameAsc' },
                                },
                                {
                                  label: 'Employés (06)',
                                  value: `${yearAnnual.employes} (${fmtPct(yearAnnual.eff3112Total > 0 ? (yearAnnual.employes / yearAnnual.eff3112Total) * 100 : 0, 1)})`,
                                  highlight: row.id === 'csp-06',
                                  drill: { id: 'csp-06', predicate: (e) => e.isActive && e.statutConv.startsWith('06'), sortBy: 'nameAsc' },
                                },
                                {
                                  label: 'Agents de maîtrise (05)',
                                  value: `${yearAnnual.agentsMaitrise} (${fmtPct(yearAnnual.eff3112Total > 0 ? (yearAnnual.agentsMaitrise / yearAnnual.eff3112Total) * 100 : 0, 1)})`,
                                  highlight: row.id === 'csp-05',
                                  drill: { id: 'csp-05', predicate: (e) => e.isActive && e.statutConv.startsWith('05'), sortBy: 'nameAsc' },
                                },
                              ],
                            })
                          }
                          title={`Voir la liste des salariés : ${row.label}`}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            background: 'transparent',
                            border: 'none',
                            padding: '5px 6px',
                            margin: '0 -6px 7px -6px',
                            borderRadius: '10px',
                            cursor: 'pointer',
                            display: 'block',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 800, color: '#1E293B', marginBottom: '4px' }}>
                            <span>{row.label}</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              {row.count} ({fmtPct(pct, 1)}) <ChevronRight size={13} color="#94A3B8" />
                            </span>
                          </div>
                          <div style={{ height: '9px', borderRadius: '999px', backgroundColor: '#F1F5F9', overflow: 'hidden' }}>
                            <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', backgroundColor: row.color, borderRadius: '999px' }} />
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                      <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                        Répartition Temps Plein / Temps Partiel
                      </div>
                      <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748B' }}>Cliquez pour la liste</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
                      <button
                        type="button"
                        onClick={() =>
                          openDetailModal({
                            title: `Temps Plein vs Temps Partiel — ${selectedYear}`,
                            value: `${yearAnnual.activeTpCount} temps plein · ${yearAnnual.activePartielCount} partiels`,
                            accent: '#0369A1',
                            sourceFile: 'Tableau des salariés.xlsx (colonne Durée mensuelle ≥ 151,6 h vs < 151,6 h)',
                            mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                            mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                            formula: 'Salariés actifs au 31/12 ventilés selon la durée mensuelle contractuelle (seuil 151,6 h/mois).',
                            initialDrillId: 'tp-plein',
                            rows: [
                              {
                                label: 'Temps plein au 31/12 (≥ 151,6 h/m)',
                                value: `${fmtNum(yearAnnual.activeTpCount)}`,
                                highlight: true,
                                drill: { id: 'tp-plein', predicate: (e) => e.isActive && e.duree >= 151.6, sortBy: 'nameAsc' },
                              },
                              {
                                label: 'Temps partiel au 31/12 (< 151,6 h/m)',
                                value: `${fmtNum(yearAnnual.activePartielCount)} (${fmtPct(yearAnnual.partTempsPartiel, 1)})`,
                                drill: { id: 'tp-partiel', predicate: (e) => e.isActive && e.duree < 151.6, sortBy: 'nameAsc' },
                              },
                            ],
                          })
                        }
                        style={{ padding: '11px 12px', borderRadius: '11px', backgroundColor: '#F0F9FF', border: '1px solid #BAE6FD', textAlign: 'left', cursor: 'pointer' }}
                      >
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#0369A1', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>TEMPS PLEIN (31/12)</span>
                          <ChevronRight size={13} color="#0369A1" />
                        </div>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#1B4565', marginTop: '2px' }}>{yearAnnual.activeTpCount}</div>
                        <div style={{ fontSize: '11px', color: '#475569' }}>Eff. moy. annuel : {fmtNum(yearAnnual.effMoyTp, 1)}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openDetailModal({
                            title: `Temps Plein vs Temps Partiel — ${selectedYear}`,
                            value: `${yearAnnual.activePartielCount} temps partiel (${fmtPct(yearAnnual.partTempsPartiel, 1)})`,
                            accent: '#D97706',
                            sourceFile: 'Tableau des salariés.xlsx (colonne Durée mensuelle < 151,6 h)',
                            mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                            mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                            formula: 'Salariés actifs au 31/12 ventilés selon la durée mensuelle contractuelle (seuil 151,6 h/mois).',
                            initialDrillId: 'tp-partiel',
                            rows: [
                              {
                                label: 'Temps partiel au 31/12 (< 151,6 h/m)',
                                value: `${fmtNum(yearAnnual.activePartielCount)} (${fmtPct(yearAnnual.partTempsPartiel, 1)})`,
                                highlight: true,
                                drill: { id: 'tp-partiel', predicate: (e) => e.isActive && e.duree < 151.6, sortBy: 'nameAsc' },
                              },
                              {
                                label: 'Temps plein au 31/12 (≥ 151,6 h/m)',
                                value: `${fmtNum(yearAnnual.activeTpCount)}`,
                                drill: { id: 'tp-plein', predicate: (e) => e.isActive && e.duree >= 151.6, sortBy: 'nameAsc' },
                              },
                            ],
                          })
                        }
                        style={{ padding: '11px 12px', borderRadius: '11px', backgroundColor: '#FFFBEB', border: '1px solid #FDE68A', textAlign: 'left', cursor: 'pointer' }}
                      >
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#B45309', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>TEMPS PARTIEL (31/12)</span>
                          <ChevronRight size={13} color="#B45309" />
                        </div>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#1B4565', marginTop: '2px' }}>{yearAnnual.activePartielCount}</div>
                        <div style={{ fontSize: '11px', color: '#475569' }}>Eff. moy. annuel : {fmtNum(yearAnnual.effMoyPartiel, 1)}</div>
                      </button>
                    </div>
                    <div style={{ fontSize: '12px', color: '#475569', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                      <span>Durée moy. temps partiel : <strong>{fmtNum(yearAnnual.dureeMoyPartiel, 1)} h/sem</strong></span>
                      <span>Femmes : <strong>{yearAnnual.partielF}</strong> · Hommes : <strong>{yearAnnual.partielH}</strong></span>
                    </div>
                  </div>
                </div>
              )}

              {/* Pyramide des âges & Tranches d'ancienneté (H/F) — cliquables par tranche */}
              {yearAnnual &&
                ((yearAnnual.detail.agePyramid?.length || 0) > 0 || (yearAnnual.detail.seniorityBuckets?.length || 0) > 0) && (() => {
                  const openAgeModal = (initialTranche?: string) =>
                    openDetailModal({
                      title: `Pyramide des âges — ${selectedYear}`,
                      value: yearAnnual.ageMoyenActifs ? `Âge moyen ${fmtNum(yearAnnual.ageMoyenActifs, 1)} ans` : `${yearAnnual.eff3112Total} actifs`,
                      accent: '#1B4565',
                      sourceFile: 'Tableau des salariés.xlsx (Date de naissance des salariés actifs au 31/12)',
                      mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                      mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                      formula: 'Âge calculé au 31/12 de l’exercice par tranche et ventilé Femmes / Hommes. Cliquez une tranche pour afficher les salariés.',
                      initialDrillId: initialTranche ? `age-${initialTranche}` : undefined,
                      rows: (yearAnnual.detail.agePyramid || []).map((b) => ({
                        label: b.tranche,
                        value: `${b.total} (${fmtPct(b.pct, 1)}) · ${b.f} F / ${b.h} H`,
                        highlight: initialTranche ? b.tranche === initialTranche : b.tranche.includes('55'),
                        drill: {
                          id: `age-${b.tranche}`,
                          predicate: (e) => e.isActive && matchAgeTranche(b.tranche, e.age),
                          sortBy: 'ageAsc',
                        },
                      })),
                    });

                  const openSeniorityModal = (initialTranche?: string) =>
                    openDetailModal({
                      title: `Ancienneté des salariés — ${selectedYear}`,
                      value: yearAnnual.ancienneteMoyenne ? `Moyenne ${fmtNum(yearAnnual.ancienneteMoyenne, 1)} ans` : `${yearAnnual.eff3112Total} actifs`,
                      accent: '#0F766E',
                      sourceFile: 'Tableau des salariés.xlsx (Date d’entrée des salariés actifs au 31/12)',
                      mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                      mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                      formula: 'Ancienneté calculée entre la date d’entrée et le 31/12 de l’exercice. Cliquez une tranche pour afficher les salariés.',
                      initialDrillId: initialTranche ? `anc-${initialTranche}` : undefined,
                      rows: (yearAnnual.detail.seniorityBuckets || []).map((b) => ({
                        label: b.tranche,
                        value: `${b.total} (${fmtPct(b.pct, 1)}) · ${b.f} F / ${b.h} H`,
                        highlight: initialTranche ? b.tranche === initialTranche : b.tranche.includes('10 ans'),
                        drill: {
                          id: `anc-${b.tranche}`,
                          predicate: (e) => e.isActive && matchSeniorityTranche(b.tranche, e.anciennete),
                          sortBy: 'ancDesc',
                        },
                      })),
                    });

                  return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '14px' }}>
                    {(yearAnnual.detail.agePyramid?.length || 0) > 0 && (
                      <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                            Pyramide des âges (actifs au 31/12)
                          </div>
                          <button
                            type="button"
                            onClick={() => openAgeModal()}
                            style={{
                              padding: '3px 8px',
                              borderRadius: '999px',
                              border: '1px solid #CBD5E1',
                              backgroundColor: '#F8FBFE',
                              color: '#0F766E',
                              fontSize: '11px',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            {yearAnnual.ageMoyenActifs ? `Moy. ${fmtNum(yearAnnual.ageMoyenActifs, 1)} ans · Détail ↗` : 'Détail ↗'}
                          </button>
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600, marginBottom: '10px' }}>
                          Cliquez sur une tranche pour voir la liste détaillée des salariés
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {(yearAnnual.detail.agePyramid || []).map((b) => {
                            const maxBucket = Math.max(1, ...(yearAnnual.detail.agePyramid || []).map((x) => x.total));
                            const wTotal = (b.total / maxBucket) * 100;
                            const fShare = b.total > 0 ? (b.f / b.total) * 100 : 0;
                            const hShare = b.total > 0 ? (b.h / b.total) * 100 : 0;
                            return (
                              <button
                                key={b.tranche}
                                type="button"
                                onClick={() => openAgeModal(b.tranche)}
                                title={`Voir les ${b.total} salariés dans la tranche « ${b.tranche} »`}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  background: 'transparent',
                                  border: 'none',
                                  padding: '5px 7px',
                                  margin: '0 -7px',
                                  borderRadius: '10px',
                                  cursor: 'pointer',
                                  display: 'block',
                                  transition: 'background-color 0.14s ease',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.backgroundColor = '#F4F9FC';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.backgroundColor = 'transparent';
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, color: '#1E293B', marginBottom: '3px', gap: '6px' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                    <span>{b.tranche}</span>
                                    <ChevronRight size={12} color="#94A3B8" />
                                  </span>
                                  <span style={{ whiteSpace: 'nowrap' }}>
                                    <strong style={{ color: '#1B4565' }}>{b.total}</strong> ({fmtPct(b.pct, 1)}) ·{' '}
                                    <span style={{ color: '#DB2777' }}>{b.f} F</span> / <span style={{ color: '#0284C7' }}>{b.h} H</span>
                                  </span>
                                </div>
                                <div style={{ height: '9px', borderRadius: '999px', backgroundColor: '#F1F5F9', overflow: 'hidden' }}>
                                  <div style={{ width: `${Math.max(4, wTotal)}%`, height: '100%', display: 'flex', borderRadius: '999px', overflow: 'hidden' }}>
                                    <div style={{ width: `${fShare}%`, backgroundColor: '#EC4899', height: '100%' }} />
                                    <div style={{ width: `${hShare}%`, backgroundColor: '#0EA5E9', height: '100%' }} />
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {(yearAnnual.detail.seniorityBuckets?.length || 0) > 0 && (
                      <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                            Tranches d’ancienneté (actifs au 31/12)
                          </div>
                          <button
                            type="button"
                            onClick={() => openSeniorityModal()}
                            style={{
                              padding: '3px 8px',
                              borderRadius: '999px',
                              border: '1px solid #CBD5E1',
                              backgroundColor: '#F8FBFE',
                              color: '#0F766E',
                              fontSize: '11px',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            {yearAnnual.ancienneteMoyenne ? `Moy. ${fmtNum(yearAnnual.ancienneteMoyenne, 1)} ans · Détail ↗` : 'Détail ↗'}
                          </button>
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600, marginBottom: '10px' }}>
                          Cliquez sur une tranche pour voir la liste détaillée des salariés
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {(yearAnnual.detail.seniorityBuckets || []).map((b) => {
                            const maxBucket = Math.max(1, ...(yearAnnual.detail.seniorityBuckets || []).map((x) => x.total));
                            const wTotal = (b.total / maxBucket) * 100;
                            return (
                              <button
                                key={b.tranche}
                                type="button"
                                onClick={() => openSeniorityModal(b.tranche)}
                                title={`Voir les ${b.total} salariés dans la tranche « ${b.tranche} »`}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  background: 'transparent',
                                  border: 'none',
                                  padding: '5px 7px',
                                  margin: '0 -7px',
                                  borderRadius: '10px',
                                  cursor: 'pointer',
                                  display: 'block',
                                  transition: 'background-color 0.14s ease',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.backgroundColor = '#F0FDFA';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.backgroundColor = 'transparent';
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, color: '#1E293B', marginBottom: '3px', gap: '6px' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                    <span>{b.tranche}</span>
                                    <ChevronRight size={12} color="#94A3B8" />
                                  </span>
                                  <span style={{ whiteSpace: 'nowrap' }}>
                                    <strong style={{ color: '#0F766E' }}>{b.total}</strong> ({fmtPct(b.pct, 1)}) · {b.f} F / {b.h} H
                                  </span>
                                </div>
                                <div style={{ height: '9px', borderRadius: '999px', backgroundColor: '#F1F5F9', overflow: 'hidden' }}>
                                  <div style={{ width: `${Math.max(4, wTotal)}%`, height: '100%', backgroundColor: '#0F766E', borderRadius: '999px' }} />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })()}

              {/* Qualifications / Métiers */}
              {yearAnnual && (yearAnnual.detail.qualifications?.length || 0) > 0 && (
                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                    <div>
                      <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                        Répartition par qualification — {selectedYear}
                      </span>
                      <span style={{ marginLeft: '8px', fontSize: '11.5px', fontWeight: 700, color: '#64748B' }}>
                        {yearAnnual.detail.qualifications!.length} qualifications actives
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {yearAnnual.detail.qualifications!.length > 8 && (
                        <button
                          type="button"
                          onClick={() => setShowAllQuals((v) => !v)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            backgroundColor: '#F8FBFE',
                            color: '#1B4565',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {showAllQuals ? 'Réduire' : `Voir tout (${yearAnnual.detail.qualifications!.length})`}
                        </button>
                      )}
                      <a
                        href={`https://groupefacility.monday.com/boards/${BDESE_DEMO_BOARD_ID}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 800, color: '#0F766E', textDecoration: 'none' }}
                      >
                        Tableau Monday <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '8px' }}>
                    {(showAllQuals ? yearAnnual.detail.qualifications! : yearAnnual.detail.qualifications!.slice(0, 8)).map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() =>
                          openDetailModal({
                            title: `Qualification « ${q.label} » — ${selectedYear}`,
                            value: `${q.total} salarié${q.total > 1 ? 's' : ''} (${fmtPct(q.pct, 1)})`,
                            accent: '#0F766E',
                            sourceFile: 'Tableau des salariés.xlsx (colonne Qualification sur actifs au 31/12)',
                            mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                            mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                            formula: 'Salariés actifs au 31/12 rattachés à cette qualification.',
                            initialDrillId: `qual-${q.label}`,
                            rows: [
                              {
                                label: q.label,
                                value: `${q.total} (${fmtPct(q.pct, 1)}) · ${q.f} F / ${q.h} H`,
                                highlight: true,
                                drill: {
                                  id: `qual-${q.label}`,
                                  predicate: (e) =>
                                    e.isActive && (e.qualification || 'Non renseignée').toLowerCase() === q.label.toLowerCase(),
                                  sortBy: 'nameAsc',
                                },
                              },
                            ],
                          })
                        }
                        title={`Voir les ${q.total} salariés avec la qualification ${q.label}`}
                        style={{
                          padding: '9px 11px',
                          borderRadius: '10px',
                          backgroundColor: '#F8FBFE',
                          border: '1px solid #E2EEF6',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '2px',
                          textAlign: 'left',
                          cursor: 'pointer',
                          transition: 'border-color 0.14s ease, background-color 0.14s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = '#39A9DC';
                          e.currentTarget.style.backgroundColor = '#F0F9FF';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = '#E2EEF6';
                          e.currentTarget.style.backgroundColor = '#F8FBFE';
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%' }}>
                          <span style={{ fontSize: '12px', fontWeight: 900, color: '#1B4565', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {q.label}
                          </span>
                          <span style={{ fontSize: '11px', fontWeight: 900, color: '#0F766E', backgroundColor: '#CCFBF1', padding: '1px 6px', borderRadius: '999px', flexShrink: 0 }}>
                            {q.total}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700, display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                          <span>{fmtPct(q.pct, 1)} · {q.f} F / {q.h} H</span>
                          <ChevronRight size={12} color="#94A3B8" />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Tableau détaillé mensuel (lignes cliquables!) */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', overflow: 'hidden' }}>
                <div style={{ padding: '13px 18px', borderBottom: '1px solid #E2EEF6', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                    Tableau mensuel des effectifs — {selectedYear}
                  </span>
                  <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Cliquez une ligne pour voir la fiche complète du mois</span>
                </div>
                <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '660px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'right' }}>
                        <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 900 }}>Mois</th>
                        <th style={{ padding: '10px 11px', fontWeight: 900 }}>Total</th>
                        <th style={{ padding: '10px 11px', fontWeight: 900 }}>CDI</th>
                        <th style={{ padding: '10px 11px', fontWeight: 900 }}>CDD (R/S)</th>
                        <th style={{ padding: '10px 11px', fontWeight: 900 }}>Bulletins</th>
                        <th style={{ padding: '10px 11px', fontWeight: 900 }}>ETP</th>
                        <th style={{ padding: '10px 11px', fontWeight: 900 }}>Âge moy. CDI</th>
                        <th style={{ padding: '10px 14px', fontWeight: 900 }}>Rém. moy. CDI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yearMonthly.map((m, idx) => (
                        <tr
                          key={m.month}
                          onClick={() => openMonthDetail(m)}
                          style={{
                            backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FBFE',
                            borderTop: '1px solid #EEF4F8',
                            textAlign: 'right',
                            cursor: 'pointer',
                          }}
                        >
                          <td style={{ padding: '9px 14px', textAlign: 'left', fontWeight: 800, color: '#1B4565' }}>{m.name}</td>
                          <td style={{ padding: '9px 11px', fontWeight: 900, color: '#1B4565' }}>{fmtNum(m.effTotal)}</td>
                          <td style={{ padding: '9px 11px', color: '#334155' }}>{fmtNum(m.effCdi)}</td>
                          <td style={{ padding: '9px 11px', color: '#334155' }}>
                            {fmtNum(m.effCdd)}
                            {(m.effCddr !== undefined || m.effCdds !== undefined) && (
                              <span style={{ fontSize: '10.5px', color: '#64748B', marginLeft: '4px' }}>
                                ({fmtNum(m.effCddr ?? 0)}/{fmtNum(m.effCdds ?? 0)})
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '9px 11px', color: '#475569' }}>{m.nbBulletins ? fmtNum(m.nbBulletins) : '—'}</td>
                          <td style={{ padding: '9px 11px', fontWeight: 800, color: '#0F766E' }}>{fmtNum(m.etp, 2)}</td>
                          <td style={{ padding: '9px 11px', color: '#475569' }}>{m.ageCdi ? `${fmtNum(m.ageCdi, 1)} ans` : '—'}</td>
                          <td style={{ padding: '9px 14px', fontWeight: 700, color: '#1B4565' }}>{fmtEuro(m.remCdi)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===================== ONGLET 2 : MOUVEMENTS & TURNOVER ===================== */}
          {activeTab === 'mouvements' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {(() => {
                const inCdi = yearAnnual?.inCdiYear ?? yearMonthly.reduce((s, m) => s + (m.inCdi || 0), 0);
                const outCdi = yearAnnual?.outCdiYear ?? yearMonthly.reduce((s, m) => s + (m.outCdi || 0), 0);
                const inCdd = yearAnnual?.inCddYear ?? yearMonthly.reduce((s, m) => s + (m.inCdd || 0), 0);
                const outCdd = yearAnnual?.outCddYear ?? yearMonthly.reduce((s, m) => s + (m.outCdd || 0), 0);
                const soldeCdi = inCdi - outCdi;
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: '12px' }}>
                    <KpiCard
                      label="Turnover CDI Mensuel Moy."
                      value={fmtPct(yearAnnual?.turnoverAnnuel, 2)}
                      sub="Moyenne des taux mensuels CDI"
                      icon={TrendingUp}
                      accent="#D97706"
                      onClick={() =>
                        setDetailModal({
                          title: `Turnover CDI — ${selectedYear}`,
                          value: fmtPct(yearAnnual?.turnoverAnnuel, 2),
                          accent: '#D97706',
                          sourceFile: 'Archive « Effectif mensuel » (11 exports mensuels paie)',
                          mondayBoardName: '📊 BDESE — Suivi Mensuel',
                          mondayBoardId: BDESE_MONTHLY_BOARD_ID,
                          formula: 'Chaque mois : ((Entrées CDI + Sorties CDI) ÷ 2) ÷ Effectif moyen CDI × 100. Puis moyenne sur les mois importés.',
                          rows: yearMonthly.map((m) => ({
                            label: m.name,
                            value: `${fmtPct(m.turnoverCdi, 2)} (+${fmtNum(m.inCdi ?? 0)} / -${fmtNum(m.outCdi ?? 0)})`,
                          })),
                        })
                      }
                    />
                    <KpiCard
                      label="Entrées Annuelles"
                      value={fmtNum(inCdi + inCdd)}
                      badge={`${inCdi} CDI · ${inCdd} CDD`}
                      sub={
                        yearAnnual?.nbEmbauchesContrats
                          ? `${fmtNum(yearAnnual.nbEmbauchesContrats)} contrats embauches (base salariés)`
                          : `Cumul sur ${yearMonthly.length} mois (${selectedYear})`
                      }
                      icon={Users}
                      accent="#10B981"
                      onClick={() =>
                        setDetailModal({
                          title: `Entrées cumulées — ${selectedYear}`,
                          value: `${fmtNum(inCdi + inCdd)} entrées`,
                          accent: '#10B981',
                          sourceFile: 'Archive « Effectif mensuel » (colonne Entrées par type de contrat) + Base Salariés',
                          mondayBoardName: '📈 BDESE — Effectifs & Paie par Contrat',
                          mondayBoardId: BDESE_CONTRACTS_BOARD_ID,
                          formula: 'Somme des entrées CDI (01) et CDD (02) sur tous les mois de l’exercice.',
                          rows: [
                            { label: 'Total Entrées CDI', value: fmtNum(inCdi), highlight: true },
                            { label: 'Total Entrées CDD', value: fmtNum(inCdd), highlight: true },
                            ...(yearAnnual?.nbEmbauchesContrats
                              ? [{ label: 'Total contrats embauches (Tableau salariés)', value: fmtNum(yearAnnual.nbEmbauchesContrats) }]
                              : []),
                            ...yearMonthly.map((m) => ({
                              label: m.name,
                              value: `+${fmtNum(m.inCdi ?? 0)} CDI · +${fmtNum(m.inCdd ?? 0)} CDD`,
                            })),
                          ],
                        })
                      }
                    />
                    <KpiCard
                      label="Sorties Annuelles"
                      value={fmtNum(outCdi + outCdd)}
                      badge={`${outCdi} CDI · ${outCdd} CDD`}
                      sub={
                        yearAnnual?.nbStc
                          ? `${fmtNum(yearAnnual.nbStc)} STC édités sur l’exercice`
                          : `Cumul sur ${yearMonthly.length} mois (${selectedYear})`
                      }
                      icon={Users}
                      accent="#EF4444"
                      onClick={() =>
                        setDetailModal({
                          title: `Sorties cumulées — ${selectedYear}`,
                          value: `${fmtNum(outCdi + outCdd)} sorties`,
                          accent: '#EF4444',
                          sourceFile: 'Archive « Effectif mensuel » + Motifs de sortie du Tableau des salariés (col. L)',
                          mondayBoardName: '👥 BDESE — Démographie, Qualifications & Sorties',
                          mondayBoardId: BDESE_DEMO_BOARD_ID,
                          formula: 'Somme des sorties CDI (01) et CDD (02) sur tous les mois de l’exercice.',
                          rows: [
                            { label: 'Total Sorties CDI', value: fmtNum(outCdi), highlight: true },
                            { label: 'Total Sorties CDD', value: fmtNum(outCdd), highlight: true },
                            ...(yearAnnual?.nbStc ? [{ label: 'Soldes de Tout Compte (STC)', value: fmtNum(yearAnnual.nbStc) }] : []),
                            ...yearMonthly.map((m) => ({
                              label: m.name,
                              value: `-${fmtNum(m.outCdi ?? 0)} CDI · -${fmtNum(m.outCdd ?? 0)} CDD`,
                            })),
                          ],
                        })
                      }
                    />
                    <KpiCard
                      label="Solde Net CDI"
                      value={`${soldeCdi >= 0 ? '+' : ''}${soldeCdi}`}
                      sub={`Solde CDD : ${inCdd - outCdd >= 0 ? '+' : ''}${inCdd - outCdd}`}
                      icon={Activity}
                      accent={soldeCdi >= 0 ? '#0F766E' : '#DC2626'}
                      onClick={() =>
                        setDetailModal({
                          title: `Solde net des mouvements — ${selectedYear}`,
                          value: `${soldeCdi >= 0 ? '+' : ''}${soldeCdi} CDI`,
                          accent: soldeCdi >= 0 ? '#0F766E' : '#DC2626',
                          sourceFile: 'Archive « Effectif mensuel »',
                          mondayBoardName: '📅 BDESE — Synthèse Annuelle',
                          mondayBoardId: BDESE_ANNUAL_BOARD_ID,
                          formula: 'Total Entrées − Total Sorties sur les mois importés.',
                          rows: [
                            { label: 'Entrées CDI', value: `+${inCdi}` },
                            { label: 'Sorties CDI', value: `-${outCdi}` },
                            { label: 'Solde Net CDI', value: `${soldeCdi >= 0 ? '+' : ''}${soldeCdi}`, highlight: true },
                            { label: 'Solde Net CDD', value: `${inCdd - outCdd >= 0 ? '+' : ''}${inCdd - outCdd}` },
                          ],
                        })
                      }
                    />
                  </div>
                );
              })()}

              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                  Entrées / Sorties CDI &amp; Taux de Turnover mensuel — {selectedYear}
                </div>
                {renderMouvementsChart()}
              </div>

              {/* Motifs de sortie */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                  <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14.5px', fontWeight: 900, color: '#1B4565' }}>
                    Répartition des motifs de sortie — {selectedYear}
                  </div>
                  {yearAnnual && yearAnnual.detail.motifsSortie.length > 0 && (
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B' }}>
                      {yearAnnual.detail.motifsSortie.reduce((s, m) => s + m.count, 0)} sorties recensées (Tableau des salariés · col. Motif sortie)
                    </span>
                  )}
                </div>

                {!yearAnnual || yearAnnual.detail.motifsSortie.length === 0 ? (
                  <div style={{ fontSize: '12.5px', color: '#64748B', padding: '12px 0' }}>
                    Aucun motif de sortie importé pour {selectedYear}.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {(() => {
                      const total = yearAnnual.detail.motifsSortie.reduce((s, m) => s + m.count, 0) || 1;
                      return yearAnnual.detail.motifsSortie.map((entry) => {
                        const pct = (entry.count / total) * 100;
                        return (
                          <button
                            key={entry.motif}
                            type="button"
                            onClick={() =>
                              openDetailModal({
                                title: `Motifs de sortie — ${selectedYear}`,
                                value: `${total} sorties recensées`,
                                accent: '#1B4565',
                                sourceFile: 'Tableau des salariés.xlsx (Salariés avec date de sortie renseignée · col. Motif sortie)',
                                mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                                mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                                formula: 'Ventilation des salariés sortis sur l’exercice par motif. Cliquez un motif pour voir les salariés concernés.',
                                initialDrillId: `motif-${entry.motif}`,
                                rows: yearAnnual.detail.motifsSortie.map((m) => ({
                                  label: m.motif,
                                  value: `${m.count} (${fmtPct((m.count / total) * 100, 1)})`,
                                  highlight: m.motif === entry.motif,
                                  drill: {
                                    id: `motif-${m.motif}`,
                                    predicate: (e) =>
                                      !e.isActive && (e.motifSortie || 'Non renseigné').toLowerCase() === m.motif.toLowerCase(),
                                    sortBy: 'sortieDesc',
                                    showExitInfo: true,
                                  },
                                })),
                              })
                            }
                            title={`Voir les ${entry.count} sorties pour le motif « ${entry.motif} »`}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              background: 'transparent',
                              border: 'none',
                              padding: '5px 7px',
                              margin: '0 -7px',
                              borderRadius: '10px',
                              cursor: 'pointer',
                              display: 'block',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.backgroundColor = '#F4F9FC';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = 'transparent';
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 700, color: '#1E293B', marginBottom: '3px', gap: '8px' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <span>{entry.motif}</span>
                                <ChevronRight size={12} color="#94A3B8" />
                              </span>
                              <span style={{ fontWeight: 900, color: '#1B4565', whiteSpace: 'nowrap' }}>
                                {entry.count} ({fmtPct(pct, 1)})
                              </span>
                            </div>
                            <div style={{ height: '8px', borderRadius: '999px', backgroundColor: '#F1F5F9', overflow: 'hidden' }}>
                              <div
                                style={{
                                  width: `${Math.max(2, pct)}%`,
                                  height: '100%',
                                  borderRadius: '999px',
                                  backgroundColor: entry.motif === 'Non renseigné' ? '#94A3B8' : '#3989B7',
                                }}
                              />
                            </div>
                          </button>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== ONGLET 3 : ABSENTÉISME ===================== */}
          {activeTab === 'absenteisme' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: '12px' }}>
                <KpiCard
                  label="Taux Absentéisme Global"
                  value={fmtPct(absSummary.avgGlobal, 2)}
                  sub="Hors Congés Payés (CP) et Modulation (MOD)"
                  icon={HeartPulse}
                  accent="#1B4565"
                  onClick={() =>
                    setDetailModal({
                      title: `Taux d’Absentéisme Global — ${selectedYear}`,
                      value: fmtPct(absSummary.avgGlobal, 2),
                      accent: '#1B4565',
                      sourceFile: 'Archive « Stat. Absentéisme » (11 mois) + Heures théoriques (Tableau des salariés)',
                      mondayBoardName: '📊 BDESE — Suivi Mensuel',
                      mondayBoardId: BDESE_MONTHLY_BOARD_ID,
                      formula: '(Total heures d’absence − Congés Payés CP − Modulation MOD) ÷ Heures théoriques × 100.',
                      rows: [
                        { label: 'Heures d’absences globales (hors CP/MOD)', value: `${fmtNum(absSummary.totalAbsGlobal, 1)} h`, highlight: true },
                        { label: 'Heures théoriques cumulées', value: `${fmtNum(absSummary.totalHTheo, 1)} h`, highlight: true },
                        ...yearMonthly.map((m) => ({
                          label: m.name,
                          value: `${fmtPct(m.tauxGlobal, 2)} (${fmtNum(m.absGlobalH, 0)} h / ${fmtNum(m.hTheo, 0)} h)`,
                        })),
                      ],
                    })
                  }
                />
                <KpiCard
                  label="Taux Absentéisme Subi"
                  value={fmtPct(absSummary.avgSubi, 2)}
                  sub="Maladie (MAL) + AT + Injustifiée (INJ)"
                  icon={AlertTriangle}
                  accent="#DC2626"
                  onClick={() =>
                    setDetailModal({
                      title: `Taux d’Absentéisme Subi — ${selectedYear}`,
                      value: fmtPct(absSummary.avgSubi, 2),
                      accent: '#DC2626',
                      sourceFile: 'Archive « Stat. Absentéisme » (motifs MAL, AT, INJ / Non justifiée)',
                      mondayBoardName: '📊 BDESE — Suivi Mensuel',
                      mondayBoardId: BDESE_MONTHLY_BOARD_ID,
                      formula: '(Heures MAL + Heures AT + Heures INJ/Non justifiées) ÷ Heures théoriques × 100.',
                      rows: [
                        { label: 'Heures d’absences subies', value: `${fmtNum(absSummary.totalAbsSubi, 1)} h`, highlight: true },
                        { label: 'Heures théoriques cumulées', value: `${fmtNum(absSummary.totalHTheo, 1)} h` },
                        ...yearMonthly.map((m) => ({
                          label: m.name,
                          value: `${fmtPct(m.tauxSubi, 2)} (${fmtNum(m.absSubiH, 0)} h)`,
                        })),
                      ],
                    })
                  }
                />
                <KpiCard
                  label="Heures Abs. Globales"
                  value={`${fmtNum(absSummary.totalAbsGlobal, 0)} h`}
                  badge={`Subi : ${fmtNum(absSummary.totalAbsSubi, 0)} h`}
                  sub={`Cumul ${selectedYear} (${yearMonthly.length} mois)`}
                  icon={Activity}
                  accent="#D97706"
                  onClick={() =>
                    setDetailModal({
                      title: `Volume d’heures d’absences — ${selectedYear}`,
                      value: `${fmtNum(absSummary.totalAbsGlobal, 0)} h`,
                      accent: '#D97706',
                      sourceFile: 'Archive « Stat. Absentéisme » (colonne Nb heures abs.)',
                      mondayBoardName: '📊 BDESE — Suivi Mensuel',
                      mondayBoardId: BDESE_MONTHLY_BOARD_ID,
                      formula: 'Cumul des heures d’absence hors CP & MOD sur tous les mois importés.',
                      rows: absSummary.motifs.slice(0, 8).map((bm) => ({
                        label: bm.motif,
                        value: `${fmtNum(bm.heures, 1)} h (${fmtNum(bm.jours, 1)} j)`,
                        highlight: isSubiMotif(bm.motif),
                      })),
                    })
                  }
                />
                <KpiCard
                  label="Heures Théoriques"
                  value={`${fmtNum(absSummary.totalHTheo, 0)} h`}
                  sub="Présents mensuels × durée contractuelle"
                  icon={BarChart3}
                  accent="#0F766E"
                  onClick={() =>
                    setDetailModal({
                      title: `Heures théoriques travaillées — ${selectedYear}`,
                      value: `${fmtNum(absSummary.totalHTheo, 0)} h`,
                      accent: '#0F766E',
                      sourceFile: 'Tableau des salariés.xlsx (colonnes présence Janv→Déc × Durée mensuelle col. N)',
                      mondayBoardName: '📊 BDESE — Suivi Mensuel',
                      mondayBoardId: BDESE_MONTHLY_BOARD_ID,
                      formula: 'Pour chaque mois : somme de la durée mensuelle contractuelle de tous les salariés présents ce mois-là.',
                      rows: yearMonthly.map((m) => ({
                        label: m.name,
                        value: `${fmtNum(m.hTheo, 0)} h`,
                      })),
                    })
                  }
                />
              </div>

              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                  Évolution mensuelle du taux d’absentéisme — {selectedYear}
                </div>
                {renderAbsenteismeChart()}
              </div>

              {/* Répartition par durée d'arrêt (Micro-absentéisme vs Longue durée) */}
              {absSummary.durations.totalAbsences > 0 && (
                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                    <div>
                      <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14.5px', fontWeight: 900, color: '#1B4565' }}>
                        Durée des arrêts (hors CP &amp; MOD) —{' '}
                        {selectedAbsMonth === 'all'
                          ? `Cumul ${selectedYear}`
                          : yearMonthly.find((m) => m.month === selectedAbsMonth)?.name || ''}
                      </span>
                      <span style={{ marginLeft: '8px', fontSize: '11.5px', fontWeight: 800, color: '#64748B' }}>
                        {fmtNum(absSummary.durations.totalAbsences)} arrêts recensés
                      </span>
                    </div>
                    <a
                      href={`https://groupefacility.monday.com/boards/${BDESE_ABSENCES_BOARD_ID}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 800, color: '#0F766E', textDecoration: 'none' }}
                    >
                      Tableau Absentéisme Monday <ExternalLink size={12} />
                    </a>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                    {[
                      {
                        label: 'Micro-absentéisme (< 7 j)',
                        count: absSummary.durations.lt7,
                        color: '#D97706',
                        bg: '#FFFBEB',
                        border: '#FDE68A',
                      },
                      {
                        label: 'Arrêts courts (7 à 42 j)',
                        count: absSummary.durations.lt42,
                        color: '#0284C7',
                        bg: '#F0F9FF',
                        border: '#BAE6FD',
                      },
                      {
                        label: 'Longue durée (> 42 j)',
                        count: absSummary.durations.gt42,
                        color: '#DC2626',
                        bg: '#FEF2F2',
                        border: '#FECACA',
                      },
                      {
                        label: 'Très longue durée (> 6 mois)',
                        count: absSummary.durations.gt6m,
                        color: '#7F1D1D',
                        bg: '#FEF2F2',
                        border: '#FCA5A5',
                      },
                    ].map((box) => {
                      const pct =
                        absSummary.durations.totalAbsences > 0
                          ? (box.count / absSummary.durations.totalAbsences) * 100
                          : 0;
                      return (
                        <div
                          key={box.label}
                          style={{
                            padding: '11px 13px',
                            borderRadius: '12px',
                            backgroundColor: box.bg,
                            border: `1px solid ${box.border}`,
                            borderTop: `3px solid ${box.color}`,
                          }}
                        >
                          <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569' }}>{box.label}</div>
                          <div style={{ display: 'flex', alignItems: 'baseline', gap: '7px', marginTop: '4px' }}>
                            <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '21px', fontWeight: 900, color: box.color }}>
                              {fmtNum(box.count)}
                            </span>
                            <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B' }}>
                              ({fmtPct(pct, 1)})
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Détail des motifs */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                  <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14.5px', fontWeight: 900, color: '#1B4565' }}>
                    Détail par motif d’absence —{' '}
                    {selectedAbsMonth === 'all'
                      ? `Cumul ${selectedYear}`
                      : yearMonthly.find((m) => m.month === selectedAbsMonth)?.name || ''}
                  </div>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedAbsMonth('all')}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: selectedAbsMonth === 'all' ? '#1B4565' : '#FFFFFF',
                        color: selectedAbsMonth === 'all' ? '#FFFFFF' : '#475569',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      Cumul {selectedYear}
                    </button>
                    {yearMonthly.map((m) => (
                      <button
                        key={m.month}
                        type="button"
                        onClick={() => setSelectedAbsMonth(m.month)}
                        style={{
                          padding: '4px 9px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          backgroundColor: selectedAbsMonth === m.month ? '#DC2626' : '#FFFFFF',
                          color: selectedAbsMonth === m.month ? '#FFFFFF' : '#475569',
                          fontSize: '11px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {monthShort(m.month)}
                      </button>
                    ))}
                  </div>
                </div>

                {absSummary.motifs.length === 0 ? (
                  <div style={{ fontSize: '12.5px', color: '#64748B', padding: '12px 0' }}>
                    Aucun détail de motif enregistré pour cette sélection.
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '640px' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'right' }}>
                          <th style={{ padding: '9px 12px', textAlign: 'left', fontWeight: 900 }}>Motif d’absence</th>
                          <th style={{ padding: '9px 10px', textAlign: 'center', fontWeight: 900 }}>Catégorie</th>
                          <th style={{ padding: '9px 10px', fontWeight: 900 }}>Arrêts</th>
                          <th style={{ padding: '9px 10px', fontWeight: 900 }}>&lt; 7 j</th>
                          <th style={{ padding: '9px 10px', fontWeight: 900 }}>&gt; 42 j</th>
                          <th style={{ padding: '9px 10px', fontWeight: 900 }}>Heures</th>
                          <th style={{ padding: '9px 10px', fontWeight: 900 }}>Jours</th>
                          <th style={{ padding: '9px 12px', fontWeight: 900 }}>{selectedAbsMonth === 'all' ? 'Pic sal.' : 'Salariés'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {absSummary.motifs.map((entry, idx) => {
                          const subi = isSubiMotif(entry.motif);
                          const excl = isExcludedMotif(entry.motif);
                          return (
                            <tr key={entry.motif} style={{ backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FBFE', borderTop: '1px solid #EEF4F8', textAlign: 'right' }}>
                              <td style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 700, color: '#1E293B' }}>{entry.motif}</td>
                              <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                                <span
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: '999px',
                                    fontSize: '10.5px',
                                    fontWeight: 800,
                                    backgroundColor: subi ? '#FEF2F2' : excl ? '#F1F5F9' : '#EFF6FF',
                                    color: subi ? '#DC2626' : excl ? '#64748B' : '#1D4ED8',
                                  }}
                                >
                                  {subi ? 'Subi' : excl ? 'Hors taux (CP/MOD)' : 'Global'}
                                </span>
                              </td>
                              <td style={{ padding: '8px 10px', fontWeight: 700, color: '#334155' }}>
                                {entry.nbAbsences !== undefined ? fmtNum(entry.nbAbsences) : '—'}
                              </td>
                              <td style={{ padding: '8px 10px', color: '#B45309', fontWeight: entry.lt7 ? 700 : 400 }}>
                                {entry.lt7 !== undefined ? fmtNum(entry.lt7) : '—'}
                              </td>
                              <td style={{ padding: '8px 10px', color: entry.gt42 ? '#DC2626' : '#94A3B8', fontWeight: entry.gt42 ? 800 : 400 }}>
                                {entry.gt42 !== undefined ? fmtNum(entry.gt42) : '—'}
                              </td>
                              <td style={{ padding: '8px 10px', fontWeight: 800, color: '#1B4565' }}>{fmtNum(entry.heures, 1)} h</td>
                              <td style={{ padding: '8px 10px', color: '#475569' }}>{fmtNum(entry.jours, 1)} j</td>
                              <td style={{ padding: '8px 12px', color: '#64748B' }}>{fmtNum(entry.salaries)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== ONGLET 4 : DOETH & SENIORS ===================== */}
          {activeTab === 'doeth' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: '12px' }}>
                <KpiCard
                  label="Effectif DOETH (Handicap)"
                  value={fmtNum(yearAnnual?.doeth, 2)}
                  badge={
                    yearAnnual && yearAnnual.effMoyTotal > 0
                      ? `${fmtPct((yearAnnual.doeth / yearAnnual.effMoyTotal) * 100, 1)}`
                      : undefined
                  }
                  sub={
                    yearAnnual?.nbRqth
                      ? `${yearAnnual.nbRqth} salariés RQTH · Seuil légal 6 %`
                      : 'Unités bénéficiaires (seuil légal OETH : 6 %)'
                  }
                  icon={Award}
                  accent="#0F766E"
                  onClick={() =>
                    openDetailModal({
                      title: `Effectif DOETH (Obligation d’Emploi Travailleurs Handicapés) — ${selectedYear}`,
                      value: `${fmtNum(yearAnnual?.doeth, 2)} unités`,
                      accent: '#0F766E',
                      sourceFile: 'Tableau des salariés.xlsx (colonnes RQTH, DOETH, Majoration +50, TOTAL DOETH)',
                      mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                      mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                      formula: 'Somme des unités DOETH pondérées (prorata de présence + majoration âge ≥ 50 ans).',
                      rows: [
                        { label: 'Unités DOETH calculées', value: fmtNum(yearAnnual?.doeth, 2), highlight: true },
                        ...(yearAnnual?.nbRqth !== undefined
                          ? [
                              {
                                label: 'Salariés avec reconnaissance RQTH',
                                value: fmtNum(yearAnnual.nbRqth),
                                drill: {
                                  id: 'doeth-rqth',
                                  predicate: (e: BdeseEmployeeDrillItem) => e.hasRqth,
                                  sortBy: 'nameAsc' as const,
                                },
                              },
                            ]
                          : []),
                        { label: 'Effectif moyen annuel de référence', value: fmtNum(yearAnnual?.effMoyTotal, 2) },
                        {
                          label: 'Taux d’emploi estimé (objectif légal 6 %)',
                          value:
                            yearAnnual && yearAnnual.effMoyTotal > 0
                              ? fmtPct((yearAnnual.doeth / yearAnnual.effMoyTotal) * 100, 2)
                              : '—',
                          highlight: true,
                        },
                      ],
                    })
                  }
                />
                <KpiCard
                  label="Effectif Seniors (+50 ans)"
                  value={fmtNum(yearAnnual?.seniors50)}
                  badge={
                    yearAnnual && yearAnnual.eff3112Total > 0
                      ? `${fmtPct((yearAnnual.seniors50 / yearAnnual.eff3112Total) * 100, 1)} des actifs`
                      : undefined
                  }
                  sub="Salariés actifs ≥ 50 ans au 31/12"
                  icon={Users}
                  accent="#1B4565"
                  onClick={() =>
                    openDetailModal({
                      title: `Effectif Seniors (+50 ans) — ${selectedYear}`,
                      value: `${fmtNum(yearAnnual?.seniors50)} salariés`,
                      accent: '#1B4565',
                      sourceFile: 'Tableau des salariés.xlsx (colonne Majoration âge = 1,5 sur actifs au 31/12)',
                      mondayBoardName: '🔒 BDESE — Base Salariés (Source RH)',
                      mondayBoardId: BDESE_EMPLOYEES_BOARD_ID,
                      formula: 'Décompte des salariés présents au 31/12 âgés de 50 ans ou plus. Cliquez pour consulter la liste.',
                      initialDrillId: 'seniors-50',
                      rows: [
                        {
                          label: 'Seniors actifs (+50 ans)',
                          value: fmtNum(yearAnnual?.seniors50),
                          highlight: true,
                          drill: {
                            id: 'seniors-50',
                            predicate: (e) => e.isActive && (e.maj50 === 1.5 || e.age >= 50),
                            sortBy: 'ageDesc',
                          },
                        },
                        {
                          label: 'Effectif actif total au 31/12',
                          value: fmtNum(yearAnnual?.eff3112Total),
                          drill: { id: 'seniors-all', predicate: (e) => e.isActive, sortBy: 'ageDesc' },
                        },
                        {
                          label: 'Part dans l’effectif actif',
                          value:
                            yearAnnual && yearAnnual.eff3112Total > 0
                              ? fmtPct((yearAnnual.seniors50 / yearAnnual.eff3112Total) * 100, 1)
                              : '—',
                        },
                      ],
                    })
                  }
                />
                <KpiCard
                  label="Âge & Ancienneté Moy."
                  value={
                    yearAnnual?.ageMoyenActifs
                      ? `${fmtNum(yearAnnual.ageMoyenActifs, 1)} ans`
                      : latestMonth?.ageCdi
                      ? `${fmtNum(latestMonth.ageCdi, 1)} ans`
                      : '—'
                  }
                  badge={yearAnnual?.ancienneteMoyenne ? `Anc. ${fmtNum(yearAnnual.ancienneteMoyenne, 1)} ans` : undefined}
                  sub={latestMonth?.ageCdi ? `CDI mensuel (${latestMonth.name}) : ${fmtNum(latestMonth.ageCdi, 1)} ans` : undefined}
                  icon={Activity}
                  accent="#0284C7"
                  onClick={() =>
                    setDetailModal({
                      title: `Âge moyen & Ancienneté — ${selectedYear}`,
                      value: yearAnnual?.ageMoyenActifs ? `${fmtNum(yearAnnual.ageMoyenActifs, 1)} ans` : '—',
                      accent: '#0284C7',
                      sourceFile: 'Tableau des salariés.xlsx (actifs au 31/12) + Exports « Effectif mensuel » (ligne 01 CDI)',
                      mondayBoardName: '👥 BDESE — Démographie, Qualifications & Sorties',
                      mondayBoardId: BDESE_DEMO_BOARD_ID,
                      formula: 'Âge et ancienneté moyens sur actifs au 31/12 + relevé mensuel CDI paie.',
                      rows: [
                        ...(yearAnnual?.ageMoyenActifs ? [{ label: 'Âge moyen actifs au 31/12', value: `${fmtNum(yearAnnual.ageMoyenActifs, 1)} ans`, highlight: true }] : []),
                        ...(yearAnnual?.ancienneteMoyenne ? [{ label: 'Ancienneté moyenne actifs', value: `${fmtNum(yearAnnual.ancienneteMoyenne, 1)} ans`, highlight: true }] : []),
                        ...yearMonthly.map((m) => ({
                          label: `${m.name} (CDI)`,
                          value: m.ageCdi ? `${fmtNum(m.ageCdi, 1)} ans` : '—',
                        })),
                      ],
                    })
                  }
                />
                <KpiCard
                  label="Masse Salariale & Rém. CDI"
                  value={yearAnnual?.masseSalarialeBrute ? fmtEuro(yearAnnual.masseSalarialeBrute) : fmtEuro(latestMonth?.remCdi)}
                  badge={latestMonth?.remCdi ? `CDI ${fmtEuro(latestMonth.remCdi)}/m` : undefined}
                  sub={yearAnnual?.masseSalarialeBrute ? `Brut abattu annuel ${selectedYear}` : latestMonth ? `Relevé ${latestMonth.name}` : undefined}
                  icon={TrendingUp}
                  accent="#D97706"
                  onClick={() =>
                    setDetailModal({
                      title: `Masse Salariale & Rémunération CDI — ${selectedYear}`,
                      value: fmtEuro(yearAnnual?.masseSalarialeBrute ?? latestMonth?.remCdi),
                      accent: '#D97706',
                      sourceFile: 'Tableau des salariés.xlsx (Brut abattu annuel) + Archive « Effectif mensuel » (Rém. moy. CDI)',
                      mondayBoardName: '📈 BDESE — Effectifs & Paie par Contrat',
                      mondayBoardId: BDESE_CONTRACTS_BOARD_ID,
                      formula: 'Cumul du brut abattu annuel (225 salariés) et rémunération mensuelle moyenne CDI.',
                      rows: [
                        ...(yearAnnual?.masseSalarialeBrute
                          ? [{ label: `Masse salariale brute abattue ${selectedYear}`, value: fmtEuro(yearAnnual.masseSalarialeBrute), highlight: true }]
                          : []),
                        ...yearMonthly.map((m) => ({
                          label: `${m.name} (rém. moy. CDI)`,
                          value: fmtEuro(m.remCdi),
                        })),
                      ],
                    })
                  }
                />
              </div>

              {/* Jauge de conformité légale OETH (seuil 6 %) */}
              {yearAnnual && yearAnnual.effMoyTotal > 0 && (() => {
                const oethPct = (yearAnnual.doeth / yearAnnual.effMoyTotal) * 100;
                const compliant = oethPct >= 6;
                const delta = oethPct - 6;
                return (
                  <div
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: `1px solid ${compliant ? '#99F6E4' : '#FECACA'}`,
                      borderRadius: '14px',
                      padding: '14px 18px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Award size={16} color={compliant ? '#0F766E' : '#DC2626'} />
                        <span>Conformité Obligation d’Emploi (OETH) — Seuil légal 6 %</span>
                      </div>
                      <span
                        style={{
                          padding: '3px 10px',
                          borderRadius: '999px',
                          fontSize: '11.5px',
                          fontWeight: 900,
                          backgroundColor: compliant ? '#DCFCE7' : '#FEF2F2',
                          color: compliant ? '#15803D' : '#DC2626',
                        }}
                      >
                        {fmtPct(oethPct, 2)} ({delta >= 0 ? '+' : ''}{fmtNum(delta, 2)} pts vs seuil légal)
                      </span>
                    </div>
                    <div style={{ position: 'relative', height: '12px', borderRadius: '999px', backgroundColor: '#F1F5F9', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.min(100, (oethPct / 12) * 100)}%`,
                          height: '100%',
                          backgroundColor: compliant ? '#0F766E' : '#DC2626',
                          borderRadius: '999px',
                        }}
                      />
                      <div
                        title="Seuil légal 6 %"
                        style={{
                          position: 'absolute',
                          left: '50%',
                          top: 0,
                          bottom: 0,
                          width: '2px',
                          backgroundColor: '#1B4565',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: '#64748B', fontWeight: 700, flexWrap: 'wrap', gap: '6px' }}>
                      <span>0 %</span>
                      <span style={{ color: '#1B4565', fontWeight: 800 }}>Seuil légal : 6,0 %</span>
                      <span>12 %</span>
                    </div>
                  </div>
                );
              })()}

              {/* Historique mensuel Âge, OETH & Rémunération CDI */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', overflow: 'hidden' }}>
                <div style={{ padding: '14px 18px', borderBottom: '1px solid #E2EEF6', fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                  Évolution mensuelle OETH, Âge moyen &amp; Rémunération CDI — {selectedYear}
                </div>
                <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '560px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'right' }}>
                        <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 900 }}>Mois</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>Effectif CDI</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>Handicapés CDI</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>Taux OETH</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>Âge moyen CDI</th>
                        <th style={{ padding: '10px 14px', fontWeight: 900 }}>Rémunération moyenne CDI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yearMonthly.map((m, idx) => (
                        <tr
                          key={m.month}
                          onClick={() => openMonthDetail(m)}
                          style={{
                            backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FBFE',
                            borderTop: '1px solid #EEF4F8',
                            textAlign: 'right',
                            cursor: 'pointer',
                          }}
                        >
                          <td style={{ padding: '9px 14px', textAlign: 'left', fontWeight: 800, color: '#1B4565' }}>{m.name}</td>
                          <td style={{ padding: '9px 12px', color: '#334155' }}>{fmtNum(m.effCdi)}</td>
                          <td style={{ padding: '9px 12px', color: '#0F766E', fontWeight: 700 }}>
                            {m.handicapesCdi !== undefined ? fmtNum(m.handicapesCdi) : '—'}
                          </td>
                          <td style={{ padding: '9px 12px', fontWeight: 800, color: (m.tauxOeth || 0) >= 6 ? '#0F766E' : '#DC2626' }}>
                            {m.tauxOeth !== undefined ? fmtPct(m.tauxOeth, 2) : '—'}
                          </td>
                          <td style={{ padding: '9px 12px', fontWeight: 700, color: '#0284C7' }}>{m.ageCdi ? `${fmtNum(m.ageCdi, 1)} ans` : '—'}</td>
                          <td style={{ padding: '9px 14px', fontWeight: 800, color: '#1B4565' }}>{fmtEuro(m.remCdi)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ===================== ONGLET 5 : ÉGALITÉ PRO (H/F) ===================== */}
          {activeTab === 'egalite' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {!yearAnnual ? (
                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
                  Importez le Tableau des salariés pour calculer les indicateurs Égalité Professionnelle H/F de {selectedYear}.
                </div>
              ) : (
                (() => {
                  const eq = yearAnnual.detail.egalitePro;
                  const tot = eq.totalH + eq.totalF || 1;
                  const pctF = (eq.totalF / tot) * 100;
                  const pctH = (eq.totalH / tot) * 100;
                  const remDiffPct =
                    eq.remMensuelleEstH > 0
                      ? ((eq.remMensuelleEstF - eq.remMensuelleEstH) / eq.remMensuelleEstH) * 100
                      : 0;

                  const rowsHF = [
                    { label: 'Effectif Total au 31/12', h: eq.totalH, f: eq.totalF },
                    { label: 'Contrats CDI', h: eq.cdiH, f: eq.cdiF },
                    { label: 'Contrats CDD', h: eq.cddH, f: eq.cddF },
                    { label: 'Temps Plein (≥ 151,6 h)', h: eq.tempsPleinH, f: eq.tempsPleinF },
                    { label: 'Temps Partiel (< 151,6 h)', h: eq.tempsPartielH, f: eq.tempsPartielF },
                    { label: 'Ouvriers (07)', h: eq.ouvriersH, f: eq.ouvriersF },
                    { label: 'Employés (06)', h: eq.employesH, f: eq.employesF },
                    { label: 'Agents de Maîtrise (05)', h: eq.maitriseH, f: eq.maitriseF },
                  ];

                  return (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: '12px' }}>
                        <KpiCard
                          label="Femmes (au 31/12)"
                          value={fmtNum(eq.totalF)}
                          badge={fmtPct(pctF, 1)}
                          sub={`CDI : ${eq.cdiF} · CDD : ${eq.cddF}`}
                          icon={Users}
                          accent="#DB2777"
                          onClick={() =>
                            setDetailModal({
                              title: `Répartition Femmes au 31/12 — ${selectedYear}`,
                              value: `${eq.totalF} femmes (${fmtPct(pctF, 1)})`,
                              accent: '#DB2777',
                              sourceFile: 'Tableau des salariés.xlsx (colonne Sexe = F sur actifs au 31/12)',
                              mondayBoardName: '📅 BDESE — Synthèse Annuelle',
                              mondayBoardId: BDESE_ANNUAL_BOARD_ID,
                              formula: 'Décompte anonymisé par sexe, type de contrat, durée de travail et catégorie CSP.',
                              rows: [
                                { label: 'Total Femmes actives', value: `${eq.totalF} (${fmtPct(pctF, 1)})`, highlight: true },
                                { label: 'CDI / CDD', value: `${eq.cdiF} CDI · ${eq.cddF} CDD` },
                                { label: 'Temps plein / Temps partiel', value: `${eq.tempsPleinF} TP · ${eq.tempsPartielF} partiel` },
                                { label: 'Ouvriers / Employés / Maîtrise', value: `${eq.ouvriersF} · ${eq.employesF} · ${eq.maitriseF}` },
                              ],
                            })
                          }
                        />
                        <KpiCard
                          label="Hommes (au 31/12)"
                          value={fmtNum(eq.totalH)}
                          badge={fmtPct(pctH, 1)}
                          sub={`CDI : ${eq.cdiH} · CDD : ${eq.cddH}`}
                          icon={Users}
                          accent="#0284C7"
                          onClick={() =>
                            setDetailModal({
                              title: `Répartition Hommes au 31/12 — ${selectedYear}`,
                              value: `${eq.totalH} hommes (${fmtPct(pctH, 1)})`,
                              accent: '#0284C7',
                              sourceFile: 'Tableau des salariés.xlsx (colonne Sexe = H sur actifs au 31/12)',
                              mondayBoardName: '📅 BDESE — Synthèse Annuelle',
                              mondayBoardId: BDESE_ANNUAL_BOARD_ID,
                              formula: 'Décompte anonymisé par sexe, type de contrat, durée de travail et catégorie CSP.',
                              rows: [
                                { label: 'Total Hommes actifs', value: `${eq.totalH} (${fmtPct(pctH, 1)})`, highlight: true },
                                { label: 'CDI / CDD', value: `${eq.cdiH} CDI · ${eq.cddH} CDD` },
                                { label: 'Temps plein / Temps partiel', value: `${eq.tempsPleinH} TP · ${eq.tempsPartielH} partiel` },
                                { label: 'Ouvriers / Employés / Maîtrise', value: `${eq.ouvriersH} · ${eq.employesH} · ${eq.maitriseH}` },
                              ],
                            })
                          }
                        />
                        <KpiCard
                          label="Temps Partiel H / F"
                          value={`${eq.tempsPartielF} F / ${eq.tempsPartielH} H`}
                          sub={`Temps plein : ${eq.tempsPleinF} F / ${eq.tempsPleinH} H`}
                          icon={Scale}
                          accent="#7C3AED"
                          onClick={() =>
                            setDetailModal({
                              title: `Temps de travail H / F — ${selectedYear}`,
                              value: `${eq.tempsPartielF} F / ${eq.tempsPartielH} H (partiel)`,
                              accent: '#7C3AED',
                              sourceFile: 'Tableau des salariés.xlsx (Sexe + Durée mensuelle < ou ≥ 151,6 h)',
                              mondayBoardName: '📅 BDESE — Synthèse Annuelle',
                              mondayBoardId: BDESE_ANNUAL_BOARD_ID,
                              formula: 'Croisement temps plein (≥ 151,6 h/mois) et temps partiel (< 151,6 h/mois) par sexe.',
                              rows: [
                                { label: 'Temps partiel Femmes', value: fmtNum(eq.tempsPartielF), highlight: true },
                                { label: 'Temps partiel Hommes', value: fmtNum(eq.tempsPartielH), highlight: true },
                                { label: 'Temps plein Femmes', value: fmtNum(eq.tempsPleinF) },
                                { label: 'Temps plein Hommes', value: fmtNum(eq.tempsPleinH) },
                              ],
                            })
                          }
                        />
                        <KpiCard
                          label="Rém. Mensuelle Est. H / F"
                          value={`${fmtEuro(eq.remMensuelleEstF)} / ${fmtEuro(eq.remMensuelleEstH)}`}
                          badge={eq.remMensuelleEstH > 0 ? `Brut ${remDiffPct >= 0 ? '+' : ''}${fmtNum(remDiffPct, 1)} %` : undefined}
                          sub={
                            eq.remTpH && eq.remTpF
                              ? `Temps plein : ${fmtEuro(eq.remTpF)} F / ${fmtEuro(eq.remTpH)} H`
                              : 'Estimation proratisée (brut annuel / présence)'
                          }
                          icon={TrendingUp}
                          accent="#0F766E"
                          onClick={() =>
                            setDetailModal({
                              title: `Rémunération mensuelle estimée H / F — ${selectedYear}`,
                              value: `${fmtEuro(eq.remMensuelleEstF)} F · ${fmtEuro(eq.remMensuelleEstH)} H`,
                              accent: '#0F766E',
                              sourceFile: 'Tableau des salariés.xlsx (Brut annuel col. AH ÷ mois de présence)',
                              mondayBoardName: '👥 BDESE — Démographie, Qualifications & Sorties',
                              mondayBoardId: BDESE_DEMO_BOARD_ID,
                              formula: 'Moyenne par sexe du brut cumulé divisé par le nombre de mois de présence (avec ventilation temps plein / temps partiel).',
                              rows: [
                                { label: 'Global Femmes / Hommes (tous temps)', value: `${fmtEuro(eq.remMensuelleEstF)} F · ${fmtEuro(eq.remMensuelleEstH)} H (${remDiffPct >= 0 ? '+' : ''}${fmtNum(remDiffPct, 1)} %)`, highlight: true },
                                ...(eq.remTpH && eq.remTpF
                                  ? [
                                      {
                                        label: 'Temps Plein (≥ 151,6 h)',
                                        value: `${fmtEuro(eq.remTpF)} F · ${fmtEuro(eq.remTpH)} H (${eq.remTpF >= eq.remTpH ? '+' : ''}${fmtNum(((eq.remTpF - eq.remTpH) / eq.remTpH) * 100, 1)} %)`,
                                        highlight: true,
                                      },
                                    ]
                                  : []),
                                ...(eq.remPartielH && eq.remPartielF
                                  ? [
                                      {
                                        label: 'Temps Partiel (< 151,6 h)',
                                        value: `${fmtEuro(eq.remPartielF)} F · ${fmtEuro(eq.remPartielH)} H (${eq.remPartielF >= eq.remPartielH ? '+' : ''}${fmtNum(((eq.remPartielF - eq.remPartielH) / eq.remPartielH) * 100, 1)} %)`,
                                        highlight: true,
                                      },
                                    ]
                                  : []),
                                ...(eq.remOuvriersH && eq.remOuvriersF
                                  ? [{ label: 'Ouvriers (07)', value: `${fmtEuro(eq.remOuvriersF)} F · ${fmtEuro(eq.remOuvriersH)} H` }]
                                  : []),
                              ],
                              footerNote: 'À temps de travail égal, les rémunérations moyennes Femmes sont légèrement supérieures aux Hommes : l’écart brut global reflète la proportion plus forte de femmes à temps partiel.',
                            })
                          }
                        />
                      </div>

                      {/* Comparatif Rémunérations à Temps de Travail Égal (clé pour réunion CSE !) */}
                      {(eq.remTpH || eq.remPartielH) && (
                        <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                            <div>
                              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                                Égalité salariale à temps de travail comparable — {selectedYear}
                              </div>
                              <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>
                                L’écart brut global ({remDiffPct >= 0 ? '+' : ''}{fmtNum(remDiffPct, 1)} %) s’explique par un effet de structure ({fmtPct((eq.tempsPartielF / Math.max(1, eq.tempsPartielF + eq.tempsPartielH)) * 100, 0)} de femmes sur les temps partiels).
                              </div>
                            </div>
                            <a
                              href={`https://groupefacility.monday.com/boards/${BDESE_DEMO_BOARD_ID}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 800, color: '#0F766E', textDecoration: 'none' }}
                            >
                              Tableau Monday <ExternalLink size={12} />
                            </a>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                            {[
                              {
                                label: 'Temps Plein (≥ 151,6 h)',
                                f: eq.remTpF,
                                h: eq.remTpH,
                                counts: `${eq.tempsPleinF} F · ${eq.tempsPleinH} H`,
                              },
                              {
                                label: 'Temps Partiel (< 151,6 h)',
                                f: eq.remPartielF,
                                h: eq.remPartielH,
                                counts: `${eq.tempsPartielF} F · ${eq.tempsPartielH} H`,
                              },
                              {
                                label: 'Ouvriers (07)',
                                f: eq.remOuvriersF,
                                h: eq.remOuvriersH,
                                counts: `${eq.ouvriersF} F · ${eq.ouvriersH} H`,
                              },
                            ]
                              .filter((row) => row.f && row.h)
                              .map((row) => {
                                const gap = row.h && row.f ? ((row.f - row.h) / row.h) * 100 : 0;
                                const favorable = gap >= -2;
                                return (
                                  <div
                                    key={row.label}
                                    style={{
                                      padding: '12px 14px',
                                      borderRadius: '12px',
                                      backgroundColor: '#F8FBFE',
                                      border: '1px solid #D7EAF5',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '5px',
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                      <span style={{ fontSize: '12px', fontWeight: 900, color: '#1B4565' }}>{row.label}</span>
                                      <span
                                        style={{
                                          padding: '2px 7px',
                                          borderRadius: '999px',
                                          fontSize: '10.5px',
                                          fontWeight: 900,
                                          backgroundColor: favorable ? '#DCFCE7' : '#FEF3C7',
                                          color: favorable ? '#15803D' : '#B45309',
                                        }}
                                      >
                                        {gap >= 0 ? '+' : ''}{fmtNum(gap, 1)} %
                                      </span>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', fontSize: '13.5px', fontWeight: 900 }}>
                                      <span style={{ color: '#DB2777' }}>{fmtEuro(row.f)} F</span>
                                      <span style={{ color: '#94A3B8', fontSize: '11px' }}>vs</span>
                                      <span style={{ color: '#0284C7' }}>{fmtEuro(row.h)} H</span>
                                    </div>
                                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>{row.counts}</div>
                                  </div>
                                );
                              })}
                          </div>
                        </div>
                      )}

                      <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
                          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                            Comparatif Femmes / Hommes par statut &amp; contrat — {selectedYear}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '12px', fontWeight: 800 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#DB2777' }}>
                              <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#EC4899' }} /> Femmes
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#0284C7' }}>
                              <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#0EA5E9' }} /> Hommes
                            </span>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                          {rowsHF.map((r) => {
                            const sum = r.h + r.f;
                            const fShare = sum > 0 ? (r.f / sum) * 100 : 0;
                            const hShare = sum > 0 ? (r.h / sum) * 100 : 0;
                            return (
                              <div key={r.label}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 700, color: '#1E293B', marginBottom: '4px', gap: '8px', flexWrap: 'wrap' }}>
                                  <span>{r.label}</span>
                                  <span>
                                    <strong style={{ color: '#DB2777' }}>{r.f} F ({fmtPct(fShare, 1)})</strong>
                                    {' · '}
                                    <strong style={{ color: '#0284C7' }}>{r.h} H ({fmtPct(hShare, 1)})</strong>
                                  </span>
                                </div>
                                <div style={{ height: '10px', borderRadius: '999px', backgroundColor: '#F1F5F9', overflow: 'hidden', display: 'flex' }}>
                                  <div style={{ width: `${fShare}%`, backgroundColor: '#EC4899', height: '100%' }} />
                                  <div style={{ width: `${hShare}%`, backgroundColor: '#0EA5E9', height: '100%' }} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div
                        style={{
                          backgroundColor: '#F8FBFE',
                          border: '1px solid #D7EAF5',
                          borderRadius: '14px',
                          padding: '13px 16px',
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '10px',
                          fontSize: '12px',
                          color: '#475569',
                          lineHeight: 1.5,
                        }}
                      >
                        <Info size={16} color="#0284C7" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div>
                          <strong>Évolutif :</strong> dès qu’Océane finalisera les critères complémentaires de l’Index Égalité Professionnelle (augmentations individuelles, retours de congé maternité, 10 plus hautes rémunérations), ils pourront être branchés directement dans cet onglet.
                        </div>
                      </div>
                    </>
                  );
                })()
              )}
            </div>
          )}
        </>
      )}

      {/* ===================== MODALE DÉTAIL & PROVENANCE (PC & MOBILE) ===================== */}
      {detailModal && (
        <div
          onClick={closeDetailModal}
          className="modal-backdrop-in facility-modal-overlay"
          style={{
            backgroundColor: 'rgba(15, 23, 42, 0.56)',
            backdropFilter: 'blur(5px)',
            zIndex: 270,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="modal-spring-in"
            style={{
              width: detailModal.rows.some((r) => r.drill && r.drill.id === activeDrillId)
                ? 'min(96vw, 680px)'
                : 'min(95vw, 580px)',
              maxHeight: '89vh',
              backgroundColor: '#FFFFFF',
              borderRadius: '20px',
              border: '1px solid #D7EAF5',
              boxShadow: '0 24px 64px rgba(15, 23, 42, 0.30)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              transition: 'width 0.18s ease',
            }}
          >
            {/* Header modale */}
            <div
              style={{
                padding: '16px 20px',
                background: `linear-gradient(135deg, #1B4565 0%, ${detailModal.accent} 100%)`,
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '12px',
                flexShrink: 0,
              }}
            >
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, opacity: 0.85, textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                  Détail &amp; Provenance BDESE
                </div>
                <h3 style={{ margin: '3px 0 0 0', fontFamily: "'Ruda', sans-serif", fontSize: '16.5px', fontWeight: 900, color: '#FFFFFF' }}>
                  {detailModal.title}
                </h3>
                <div style={{ marginTop: '6px', display: 'inline-block', padding: '3px 10px', borderRadius: '999px', backgroundColor: 'rgba(255,255,255,0.2)', fontSize: '12.5px', fontWeight: 900 }}>
                  {detailModal.value}
                </div>
              </div>
              <button
                type="button"
                onClick={closeDetailModal}
                aria-label="Fermer"
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '9px',
                  border: 'none',
                  backgroundColor: 'rgba(255,255,255,0.16)',
                  color: '#FFFFFF',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Corps scrollable */}
            <div style={{ padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Provenance & Formule */}
              <div style={{ padding: '12px 14px', borderRadius: '12px', backgroundColor: '#F8FBFE', border: '1px solid #D7EAF5', display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '12px', color: '#334155' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                  <Database size={14} color="#0284C7" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <strong>Source des données :</strong> {detailModal.sourceFile}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                  <Info size={14} color="#0F766E" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <strong>Méthode de calcul :</strong> {detailModal.formula}
                  </div>
                </div>
              </div>

              {detailModal.rgpdNote && (
                <div style={{ padding: '9px 12px', borderRadius: '10px', backgroundColor: '#F0FDFA', border: '1px solid #99F6E4', color: '#115E59', fontSize: '11.5px', fontWeight: 700, display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                  <ShieldCheck size={15} color="#0F766E" style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span>{detailModal.rgpdNote}</span>
                </div>
              )}

              {/* Ventilation ligne par ligne (lignes cliquables avec drill-down salariés RH) */}
              <div style={{ border: '1px solid #E2EEF6', borderRadius: '12px', overflow: 'hidden' }}>
                {detailModal.rows.map((r, idx) => {
                  const hasDrill = Boolean(r.drill);
                  const isExpanded = Boolean(r.drill && activeDrillId === r.drill.id);

                  const yearEmployees = (employeesCache?.employees || []).filter((e) => e.year === selectedYear);
                  const matchedAll =
                    isExpanded && r.drill
                      ? yearEmployees.filter(r.drill.predicate).sort((a, b) => {
                          const mode = r.drill?.sortBy || 'nameAsc';
                          if (mode === 'ageAsc') return a.age - b.age || a.nom.localeCompare(b.nom, 'fr');
                          if (mode === 'ageDesc') return b.age - a.age || a.nom.localeCompare(b.nom, 'fr');
                          if (mode === 'ancDesc') return b.anciennete - a.anciennete || a.nom.localeCompare(b.nom, 'fr');
                          if (mode === 'sortieDesc') return (b.sortie || '').localeCompare(a.sortie || '') || a.nom.localeCompare(b.nom, 'fr');
                          return a.nom.localeCompare(b.nom, 'fr');
                        })
                      : [];
                  const qNorm = drillSearch.trim().toLowerCase();
                  const matchedFiltered = matchedAll.filter((e) => {
                    if (drillSexFilter !== 'all' && e.sexe !== drillSexFilter) return false;
                    if (!qNorm) return true;
                    return (
                      e.nom.toLowerCase().includes(qNorm) ||
                      e.qualification.toLowerCase().includes(qNorm) ||
                      e.contrat.toLowerCase().includes(qNorm) ||
                      e.motifSortie.toLowerCase().includes(qNorm)
                    );
                  });

                  return (
                    <div
                      key={`${r.label}-${idx}`}
                      style={{
                        borderTop: idx === 0 ? 'none' : '1px solid #EEF4F8',
                        backgroundColor: isExpanded
                          ? '#F0F9FF'
                          : r.highlight
                          ? '#F0F9FF'
                          : idx % 2 === 0
                          ? '#FFFFFF'
                          : '#F8FBFE',
                      }}
                    >
                      <div
                        role={hasDrill ? 'button' : undefined}
                        tabIndex={hasDrill ? 0 : undefined}
                        onClick={hasDrill && r.drill ? () => toggleRowDrill(r.drill!.id) : undefined}
                        onKeyDown={
                          hasDrill && r.drill
                            ? (ev) => {
                                if (ev.key === 'Enter' || ev.key === ' ') {
                                  ev.preventDefault();
                                  toggleRowDrill(r.drill!.id);
                                }
                              }
                            : undefined
                        }
                        title={hasDrill ? 'Cliquer pour afficher ou masquer les salariés de cette catégorie' : undefined}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '9px 13px',
                          fontSize: '12.5px',
                          cursor: hasDrill ? 'pointer' : 'default',
                          userSelect: hasDrill ? 'none' : 'auto',
                        }}
                      >
                        <span style={{ color: '#1E293B', fontWeight: r.highlight || isExpanded ? 800 : 600, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {hasDrill && (
                            <span
                              style={{
                                width: '18px',
                                height: '18px',
                                borderRadius: '6px',
                                backgroundColor: isExpanded ? '#0097D7' : '#EBF6FC',
                                color: isExpanded ? '#FFFFFF' : '#0369A1',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            </span>
                          )}
                          <span>{r.label}</span>
                        </span>
                        <span style={{ color: r.highlight || isExpanded ? detailModal.accent : '#1B4565', fontWeight: 900, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {r.value}
                        </span>
                      </div>

                      {/* Tiroir nominatif des salariés (accès protégé nativement par le tableau privé Monday RH) */}
                      {isExpanded && r.drill && (
                        <div
                          style={{
                            borderTop: '1px dashed #BAE6FD',
                            backgroundColor: '#FFFFFF',
                            padding: '10px 13px 12px 13px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                          }}
                        >
                          {employeesLoading ? (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '14px 8px', fontSize: '12px', color: '#475569', fontWeight: 700 }}>
                              <Loader2 size={15} className="animate-spin" color="#0097D7" />
                              <span>Chargement des fiches salariés RH…</span>
                            </div>
                          ) : employeesCache?.accessDenied ? (
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '10px 12px', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '12px', color: '#475569' }}>
                              <Lock size={14} color="#64748B" style={{ flexShrink: 0, marginTop: '2px' }} />
                              <span>
                                Détail nominatif réservé aux comptes RH / Direction abonnés au tableau privé{' '}
                                <strong>🔒 BDESE — Base Salariés (Source RH)</strong>.
                              </span>
                            </div>
                          ) : matchedAll.length === 0 ? (
                            <div style={{ padding: '10px 6px', fontSize: '12px', color: '#64748B', textAlign: 'center' }}>
                              Aucun salarié correspondant trouvé dans la base RH pour {selectedYear}.
                            </div>
                          ) : (
                            <>
                              {/* Mini barre de recherche + filtre F/H dès qu'il y a plusieurs personnes */}
                              {matchedAll.length > 6 && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <div style={{ position: 'relative', flex: '1 1 170px' }}>
                                    <Search size={12} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                                    <input
                                      type="text"
                                      value={drillSearch}
                                      onChange={(ev) => setDrillSearch(ev.target.value)}
                                      placeholder="Rechercher un nom, contrat, qualif…"
                                      style={{
                                        width: '100%',
                                        height: '30px',
                                        padding: '0 8px 0 26px',
                                        borderRadius: '8px',
                                        border: '1px solid #CBD5E1',
                                        fontSize: '11.5px',
                                        color: '#0F172A',
                                        boxSizing: 'border-box',
                                        outline: 'none',
                                      }}
                                    />
                                  </div>
                                  <div style={{ display: 'inline-flex', gap: '4px' }}>
                                    {(['all', 'F', 'H'] as const).map((sx) => {
                                      const act = drillSexFilter === sx;
                                      const cnt =
                                        sx === 'all'
                                          ? matchedAll.length
                                          : matchedAll.filter((e) => e.sexe === sx).length;
                                      return (
                                        <button
                                          key={sx}
                                          type="button"
                                          onClick={() => setDrillSexFilter(sx)}
                                          style={{
                                            height: '30px',
                                            padding: '0 9px',
                                            borderRadius: '8px',
                                            border: act ? '1px solid #0097D7' : '1px solid #E2E8F0',
                                            backgroundColor: act ? '#EBF6FC' : '#F8FAFC',
                                            color: act ? '#0B2D48' : '#64748B',
                                            fontSize: '11px',
                                            fontWeight: 800,
                                            cursor: 'pointer',
                                          }}
                                        >
                                          {sx === 'all' ? `Tous (${cnt})` : `${sx} (${cnt})`}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px', paddingRight: '2px' }}>
                                {matchedFiltered.map((emp) => {
                                  const isF = emp.sexe === 'F';
                                  const isCdiEmp = emp.contrat.toUpperCase().startsWith('01');
                                  return (
                                    <div
                                      key={emp.itemId}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '8px',
                                        padding: '8px 10px',
                                        borderRadius: '10px',
                                        border: '1px solid #E2EEF6',
                                        backgroundColor: '#F8FBFE',
                                        flexWrap: 'wrap',
                                      }}
                                    >
                                      <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                          <span style={{ fontSize: '12.5px', fontWeight: 900, color: '#0B2D48' }}>
                                            {emp.nom}
                                          </span>
                                          {emp.sexe && (
                                            <span
                                              style={{
                                                fontSize: '10px',
                                                fontWeight: 900,
                                                padding: '1px 6px',
                                                borderRadius: '999px',
                                                backgroundColor: isF ? '#FCE7F3' : '#E0F2FE',
                                                color: isF ? '#BE185D' : '#0369A1',
                                              }}
                                            >
                                              {emp.sexe}
                                            </span>
                                          )}
                                          <span
                                            style={{
                                              fontSize: '10px',
                                              fontWeight: 800,
                                              padding: '1px 6px',
                                              borderRadius: '999px',
                                              backgroundColor: isCdiEmp ? '#DCFCE7' : '#FEF3C7',
                                              color: isCdiEmp ? '#15803D' : '#B45309',
                                            }}
                                          >
                                            {shortContratLabel(emp.contrat)}
                                          </span>
                                          {emp.hasRqth && (
                                            <span
                                              style={{
                                                fontSize: '10px',
                                                fontWeight: 800,
                                                padding: '1px 6px',
                                                borderRadius: '999px',
                                                backgroundColor: '#CCFBF1',
                                                color: '#0F766E',
                                              }}
                                            >
                                              RQTH
                                            </span>
                                          )}
                                        </div>
                                        <div style={{ fontSize: '11px', color: '#475569', marginTop: '3px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                          {emp.age > 0 && (
                                            <span>
                                              <strong>{fmtNum(emp.age, 1)} ans</strong>
                                              {emp.dob ? ` (${fmtDateFr(emp.dob)})` : ''}
                                            </span>
                                          )}
                                          {emp.qualification && <span>· {emp.qualification}</span>}
                                          {emp.duree > 0 && <span>· {fmtNum(emp.duree, 1)} h/m</span>}
                                          {emp.entree && <span>· Entrée {fmtDateFr(emp.entree)}</span>}
                                          {emp.isActive && emp.anciennete > 0 && <span>({fmtNum(emp.anciennete, 1)} an{emp.anciennete >= 2 ? 's' : ''})</span>}
                                        </div>
                                        {r.drill?.showExitInfo && (emp.sortie || emp.motifSortie) && (
                                          <div style={{ fontSize: '11px', color: '#B45309', fontWeight: 700, marginTop: '2px' }}>
                                            Sortie le {fmtDateFr(emp.sortie)}
                                            {emp.motifSortie ? ` · ${emp.motifSortie}` : ''}
                                          </div>
                                        )}
                                      </div>

                                      <a
                                        href={`https://groupefacility.monday.com/boards/${BDESE_EMPLOYEES_BOARD_ID}/pulses/${emp.itemId}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title="Ouvrir la fiche salarié dans Monday"
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '4px',
                                          padding: '4px 8px',
                                          borderRadius: '7px',
                                          border: '1px solid #CBD5E1',
                                          backgroundColor: '#FFFFFF',
                                          color: '#1B4565',
                                          fontSize: '10.5px',
                                          fontWeight: 800,
                                          textDecoration: 'none',
                                          flexShrink: 0,
                                        }}
                                      >
                                        <span>Fiche</span>
                                        <ExternalLink size={10} />
                                      </a>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {detailModal.footerNote && (
                <div style={{ fontSize: '11.5px', color: '#64748B', lineHeight: 1.45 }}>
                  {detailModal.footerNote}
                </div>
              )}
            </div>

            {/* Footer avec lien tableau Monday */}
            <div
              style={{
                padding: '12px 20px',
                borderTop: '1px solid #E2EEF6',
                backgroundColor: '#F8FBFE',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                flexWrap: 'wrap',
                flexShrink: 0,
              }}
            >
              <a
                href={`https://groupefacility.monday.com/boards/${detailModal.mondayBoardId}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  fontWeight: 800,
                  color: '#0F766E',
                  textDecoration: 'none',
                }}
              >
                <span>Ouvrir « {detailModal.mondayBoardName} »</span>
                <ExternalLink size={13} />
              </a>
              <button
                type="button"
                onClick={closeDetailModal}
                style={{
                  padding: '7px 16px',
                  borderRadius: '9px',
                  border: 'none',
                  backgroundColor: '#1B4565',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
