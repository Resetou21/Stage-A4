import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HeartPulse,
  Info,
  Loader2,
  Lock,
  Printer,
  RefreshCw,
  Scale,
  ShieldCheck,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import HubTabBar, { HubTabItem } from './HubTabBar';
import {
  AbsenceMotifEntry,
  BdeseAnnualRecord,
  BdeseMonthlyRecord,
  BdeseParseResult,
  FRENCH_MONTHS,
  parseBdeseFiles,
} from '../services/bdeseParser';
import {
  BDESE_WORKSPACE_ID,
  BdeseLoadedData,
  exportBdeseToExcel,
  fetchBdeseData,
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

const CACHE_KEY = 'facility_bdese_hub_v1';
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
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
  badge?: string;
}) {
  return (
    <div
      style={{
        backgroundColor: '#FFFFFF',
        border: '1px solid #E2EEF6',
        borderRadius: '14px',
        padding: '15px 16px',
        boxShadow: '0 2px 10px rgba(27, 69, 101, 0.04)',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        position: 'relative',
        overflow: 'hidden',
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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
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
    </div>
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
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);

  // Import Modal / Drawer state
  const [showImport, setShowImport] = useState<boolean>(false);
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [parsing, setParsing] = useState<boolean>(false);
  const [parseResult, setParseResult] = useState<BdeseParseResult | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);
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

    // Cumul des motifs sur l'année ou le mois sélectionné
    const motifAcc = new Map<string, AbsenceMotifEntry>();
    const sourceMonths =
      selectedAbsMonth === 'all'
        ? yearMonthly
        : yearMonthly.filter((m) => m.month === selectedAbsMonth);

    for (const m of sourceMonths) {
      for (const b of m.breakdown || []) {
        const cur = motifAcc.get(b.motif);
        if (cur) {
          cur.heures += b.heures;
          cur.jours += b.jours;
          cur.salaries = selectedAbsMonth === 'all' ? Math.max(cur.salaries, b.salaries) : cur.salaries + b.salaries;
        } else {
          motifAcc.set(b.motif, { ...b });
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
    };
  }, [yearMonthly, selectedAbsMonth]);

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
    setImportFeedback(null);
    try {
      const res = await upsertBdeseImport(monday, parseResult, data);
      setImportFeedback({
        type: 'ok',
        text: `Synchronisation Monday terminée : ${res.monthsUpserted} mois mis à jour${
          res.annualUpserted ? ` + Synthèse annuelle BDESE ${parseResult.year}` : ''
        }.`,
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
    }
  };

  const tabs: HubTabItem[] = [
    { id: 'effectifs', label: 'Effectifs', shortLabel: 'Effectifs', badge: yearMonthly.length ? `${yearMonthly.length} mois` : undefined },
    { id: 'mouvements', label: 'Mouvements & Turnover', shortLabel: 'Turnover' },
    { id: 'absenteisme', label: 'Absentéisme', shortLabel: 'Absences' },
    { id: 'doeth', label: 'DOETH & Seniors', shortLabel: 'DOETH' },
    { id: 'egalite', label: 'Égalité Pro (H/F)', shortLabel: 'Égalité H/F' },
  ];

  // Rendu SVG Effectifs mensuels + ETP
  const renderEffectifsChart = () => {
    if (yearMonthly.length === 0) {
      return <div style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>Aucune donnée mensuelle pour {selectedYear}.</div>;
    }
    const W = 760;
    const H = 250;
    const padL = 42;
    const padR = 42;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxVal = Math.max(
      10,
      ...yearMonthly.map((m) => Math.max(m.effTotal || 0, (m.effCdi || 0) + (m.effCdd || 0) + (m.effStage || 0), m.etp || 0))
    );
    const yMax = Math.ceil((maxVal * 1.12) / 50) * 50;
    const stepX = plotW / Math.max(yearMonthly.length, 1);
    const barW = Math.min(34, stepX * 0.54);

    const yScale = (v: number) => padT + plotH - (v / yMax) * plotH;

    const etpPoints = yearMonthly
      .map((m, i) => {
        if (m.etp === undefined) return null;
        const cx = padL + stepX * i + stepX / 2;
        return `${cx},${yScale(m.etp)}`;
      })
      .filter(Boolean)
      .join(' ');

    const hovered = hoveredMonthIdx !== null ? yearMonthly[hoveredMonthIdx] : null;

    return (
      <div style={{ position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#1B4565' }} /> CDI
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#39A9DC' }} /> CDD
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#F59E0B' }} /> Stagiaires
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '14px', height: '3px', borderRadius: '999px', backgroundColor: '#0F766E' }} /> ETP Mensuel
            </span>
          </div>
          {hovered && (
            <div
              style={{
                padding: '4px 10px',
                borderRadius: '8px',
                backgroundColor: '#F0FDFA',
                border: '1px solid #99F6E4',
                fontSize: '11.5px',
                fontWeight: 800,
                color: '#0F766E',
              }}
            >
              {hovered.name} : {fmtNum(hovered.effTotal)} sal. ({fmtNum(hovered.effCdi)} CDI · {fmtNum(hovered.effCdd)} CDD) · ETP {fmtNum(hovered.etp, 2)}
            </div>
          )}
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = Math.round(yMax * t);
            const y = yScale(val);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#E2EEF6" strokeDasharray="3 3" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748B" fontWeight="700">
                  {val}
                </text>
              </g>
            );
          })}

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
            const isHover = hoveredMonthIdx === i;

            return (
              <g
                key={m.month}
                onMouseEnter={() => setHoveredMonthIdx(i)}
                onMouseLeave={() => setHoveredMonthIdx(null)}
                style={{ cursor: 'pointer' }}
              >
                {isHover && (
                  <rect x={cx - stepX * 0.42} y={padT} width={stepX * 0.84} height={plotH} rx="6" fill="#F0F9FF" />
                )}
                <rect x={x} y={yCdi} width={barW} height={Math.max(0, hCdi)} rx="2" fill="#1B4565" opacity={isHover ? 1 : 0.9} />
                <rect x={x} y={yCdd} width={barW} height={Math.max(0, hCdd)} fill="#39A9DC" opacity={isHover ? 1 : 0.92} />
                {stage > 0 && (
                  <rect x={x} y={yStage} width={barW} height={Math.max(2, hStage)} rx="2" fill="#F59E0B" />
                )}
                <text x={cx} y={yStage - 5} textAnchor="middle" fontSize="9.5" fill="#1B4565" fontWeight="800">
                  {fmtNum(m.effTotal)}
                </text>
                <text x={cx} y={H - 12} textAnchor="middle" fontSize="10.5" fill={isHover ? '#0F766E' : '#475569'} fontWeight="800">
                  {monthShort(m.month)}
                </text>
              </g>
            );
          })}

          {etpPoints && (
            <>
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
                return (
                  <g key={`etp-${m.month}`}>
                    <circle cx={cx} cy={cy} r="4.2" fill="#FFFFFF" stroke="#0F766E" strokeWidth="2.4" />
                  </g>
                );
              })}
            </>
          )}
        </svg>
      </div>
    );
  };

  // Rendu SVG Entrées / Sorties CDI + Turnover
  const renderMouvementsChart = () => {
    if (yearMonthly.length === 0) {
      return <div style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>Aucune donnée mensuelle.</div>;
    }
    const W = 760;
    const H = 240;
    const padL = 38;
    const padR = 44;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxMov = Math.max(5, ...yearMonthly.map((m) => Math.max(m.inCdi || 0, m.outCdi || 0)));
    const yMovMax = Math.ceil((maxMov * 1.2) / 5) * 5;
    const maxTurn = Math.max(4, ...yearMonthly.map((m) => m.turnoverCdi || 0));
    const yTurnMax = Math.ceil(maxTurn * 1.25);
    const stepX = plotW / Math.max(yearMonthly.length, 1);
    const barW = Math.min(16, stepX * 0.28);

    const yMov = (v: number) => padT + plotH - (v / yMovMax) * plotH;
    const yTurn = (v: number) => padT + plotH - (v / yTurnMax) * plotH;

    const turnPts = yearMonthly
      .map((m, i) => `${padL + stepX * i + stepX / 2},${yTurn(m.turnoverCdi || 0)}`)
      .join(' ');

    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '10px' }}>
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
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + plotH * (1 - t);
            return (
              <g key={t}>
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
            return (
              <g key={m.month}>
                <rect x={cx - barW - 1.5} y={padT + plotH - hIn} width={barW} height={Math.max(0, hIn)} rx="2.5" fill="#10B981" />
                <rect x={cx + 1.5} y={padT + plotH - hOut} width={barW} height={Math.max(0, hOut)} rx="2.5" fill="#EF4444" />
                <text x={cx} y={H - 12} textAnchor="middle" fontSize="10.5" fill="#475569" fontWeight="800">
                  {monthShort(m.month)}
                </text>
              </g>
            );
          })}

          <polyline fill="none" stroke="#D97706" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={turnPts} />
          {yearMonthly.map((m, i) => {
            const cx = padL + stepX * i + stepX / 2;
            const cy = yTurn(m.turnoverCdi || 0);
            return (
              <g key={`turn-${m.month}`}>
                <circle cx={cx} cy={cy} r="4" fill="#FFFFFF" stroke="#D97706" strokeWidth="2.2" />
                <text x={cx} y={cy - 8} textAnchor="middle" fontSize="9" fill="#B45309" fontWeight="800">
                  {fmtNum(m.turnoverCdi, 1)}%
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  // Rendu SVG Absentéisme mensuel Global vs Subi
  const renderAbsenteismeChart = () => {
    if (yearMonthly.length === 0) {
      return <div style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>Aucune donnée d’absentéisme.</div>;
    }
    const W = 760;
    const H = 240;
    const padL = 42;
    const padR = 24;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxPct = Math.max(5, ...yearMonthly.map((m) => Math.max(m.tauxGlobal || 0, m.tauxSubi || 0)));
    const yMax = Math.ceil((maxPct * 1.2) / 2) * 2;
    const stepX = plotW / Math.max(yearMonthly.length, 1);
    const yPos = (v: number) => padT + plotH - (v / yMax) * plotH;

    const globalPts = yearMonthly
      .map((m, i) => `${padL + stepX * i + stepX / 2},${yPos(m.tauxGlobal || 0)}`)
      .join(' ');
    const subiPts = yearMonthly
      .map((m, i) => `${padL + stepX * i + stepX / 2},${yPos(m.tauxSubi || 0)}`)
      .join(' ');

    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '14px', height: '3px', borderRadius: '999px', backgroundColor: '#1B4565' }} /> Taux Global (hors CP &amp; MOD)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '14px', height: '3px', borderRadius: '999px', backgroundColor: '#DC2626' }} /> Taux Subi (MAL + AT + INJ)
            </span>
          </div>
          <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>
            Cliquez sur un mois pour inspecter ses motifs détaillés ci-dessous
          </span>
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = yMax * t;
            const y = yPos(val);
            return (
              <g key={t}>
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
            return (
              <g
                key={m.month}
                onClick={() => setSelectedAbsMonth(active ? 'all' : m.month)}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={cx - stepX * 0.42}
                  y={padT}
                  width={stepX * 0.84}
                  height={plotH}
                  rx="6"
                  fill={active ? '#FEF2F2' : 'transparent'}
                />
                <text x={cx} y={H - 12} textAnchor="middle" fontSize="10.5" fill={active ? '#DC2626' : '#475569'} fontWeight="800">
                  {monthShort(m.month)}
                </text>
              </g>
            );
          })}

          <polyline fill="none" stroke="#1B4565" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" points={globalPts} />
          <polyline fill="none" stroke="#DC2626" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" points={subiPts} />

          {yearMonthly.map((m, i) => {
            const cx = padL + stepX * i + stepX / 2;
            const yG = yPos(m.tauxGlobal || 0);
            const yS = yPos(m.tauxSubi || 0);
            return (
              <g
                key={`abs-pt-${m.month}`}
                onClick={() => setSelectedAbsMonth(selectedAbsMonth === m.month ? 'all' : m.month)}
                style={{ cursor: 'pointer' }}
              >
                <circle cx={cx} cy={yG} r="4.2" fill="#FFFFFF" stroke="#1B4565" strokeWidth="2.3" />
                <text x={cx} y={yG - 8} textAnchor="middle" fontSize="9" fill="#1B4565" fontWeight="800">
                  {fmtNum(m.tauxGlobal, 1)}%
                </text>
                <circle cx={cx} cy={yS} r="4.2" fill="#FFFFFF" stroke="#DC2626" strokeWidth="2.3" />
                <text x={cx} y={yS + 14} textAnchor="middle" fontSize="9" fill="#DC2626" fontWeight="800">
                  {fmtNum(m.tauxSubi, 1)}%
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  return (
    <div style={{ padding: '4px 0 28px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* En-tête BDESE */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0F3B4C 0%, #145369 55%, #0F766E 100%)',
          borderRadius: '18px',
          padding: '18px 22px',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '14px',
          flexWrap: 'wrap',
          boxShadow: '0 8px 26px rgba(15, 59, 76, 0.18)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '13px',
              backgroundColor: 'rgba(255, 255, 255, 0.14)',
              border: '1px solid rgba(255, 255, 255, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <BarChart3 size={22} color="#5EEAD4" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '20px', fontWeight: 900, color: '#FFFFFF' }}>
                Hub BDESE &amp; Indicateurs Sociaux
              </h1>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 9px',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(94, 234, 212, 0.18)',
                  border: '1px solid rgba(94, 234, 212, 0.4)',
                  color: '#CCFBF1',
                  fontSize: '10.5px',
                  fontWeight: 800,
                }}
              >
                <Lock size={11} /> Espace privé · RGPD 100 % anonymisé
              </span>
            </div>
            <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: 'rgba(255, 255, 255, 0.84)' }}>
              Base de Données Économiques, Sociales et Environnementales · Effectifs, Turnover, Absentéisme, DOETH &amp; Égalité Pro
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Sélecteur année */}
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label="Année BDESE"
            style={{
              height: '34px',
              padding: '0 12px',
              borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.28)',
              backgroundColor: 'rgba(255,255,255,0.14)',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 800,
              cursor: 'pointer',
              outline: 'none',
            }}
          >
            {availableYears.map((y) => (
              <option key={y} value={y} style={{ color: '#1B4565' }}>
                Année {y}
              </option>
            ))}
          </select>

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
              padding: '0 13px',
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
              padding: '0 12px',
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
            <span>Export CSE (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            title="Imprimer ou enregistrer en PDF"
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
              cursor: 'pointer',
            }}
          >
            <Printer size={14} />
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
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 12px',
              borderRadius: '10px',
              backgroundColor: '#F0FDFA',
              border: '1px solid #CCFBF1',
              fontSize: '11.5px',
              color: '#115E59',
              fontWeight: 700,
            }}
          >
            <ShieldCheck size={16} color="#0F766E" style={{ flexShrink: 0 }} />
            <span>
              <strong>Garantie RGPD :</strong> tous les calculs sont effectués localement dans votre navigateur. Aucun nom de salarié, aucune date de naissance, aucune reconnaissance RQTH ni rémunération individuelle n’est envoyé sur Monday — seuls les indicateurs agrégés sont enregistrés.
            </span>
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
              padding: '24px 16px',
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
                <div style={{ fontSize: '13px', fontWeight: 900, color: '#1B4565' }}>
                  Aperçu détecté — Exercice {parseResult.year} ({parseResult.detectedFiles.length} fichier(s))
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
                  <span>Synchroniser sur Monday</span>
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ padding: '4px 9px', borderRadius: '8px', backgroundColor: '#E0F2FE', color: '#0369A1', fontSize: '11.5px', fontWeight: 800 }}>
                  {parseResult.monthly.length} mois calculé(s)
                </span>
                {parseResult.annual && (
                  <span style={{ padding: '4px 9px', borderRadius: '8px', backgroundColor: '#DCFCE7', color: '#15803D', fontSize: '11.5px', fontWeight: 800 }}>
                    Synthèse Annuelle : {parseResult.annual.eff3112Total} actifs · ETP {fmtNum(parseResult.annual.etp3112Total, 2)} · DOETH {fmtNum(parseResult.annual.doeth, 2)} · Seniors {parseResult.annual.seniors50}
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
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                <KpiCard
                  label="Effectif au 31/12"
                  value={fmtNum(yearAnnual?.eff3112Total ?? latestMonth?.effTotal)}
                  badge={yearAnnual ? `${yearAnnual.eff3112Cdi} CDI · ${yearAnnual.eff3112Cdd} CDD` : undefined}
                  sub={latestMonth ? `Dernier mois connu (${latestMonth.name}) : ${fmtNum(latestMonth.effTotal)} salariés` : undefined}
                  icon={Users}
                  accent="#1B4565"
                />
                <KpiCard
                  label="ETP au 31/12"
                  value={fmtNum(yearAnnual?.etp3112Total ?? latestMonth?.etp, 2)}
                  badge={yearAnnual ? `${fmtNum(yearAnnual.etp3112Cdi, 1)} CDI` : undefined}
                  sub={yearAnnual ? `CDD : ${fmtNum(yearAnnual.etp3112Cdd, 2)} ETP · Base 151,67 h/mois` : undefined}
                  icon={Activity}
                  accent="#0F766E"
                />
                <KpiCard
                  label="Effectif Moyen Annuel"
                  value={fmtNum(yearAnnual?.effMoyTotal, 2)}
                  sub={
                    yearAnnual
                      ? `CDI : ${fmtNum(yearAnnual.effMoyCdi, 1)} · CDD : ${fmtNum(yearAnnual.effMoyCdd, 1)} · TP : ${fmtNum(yearAnnual.effMoyTp, 1)}`
                      : 'Importez le Tableau des salariés pour le calcul annuel'
                  }
                  icon={Briefcase}
                  accent="#0284C7"
                />
                <KpiCard
                  label="Part Temps Partiel"
                  value={fmtPct(yearAnnual?.partTempsPartiel, 1)}
                  badge={yearAnnual ? `${fmtNum(yearAnnual.dureeMoyPartiel, 1)} h/sem` : undefined}
                  sub={
                    yearAnnual
                      ? `${yearAnnual.activePartielCount} partiels (${yearAnnual.partielF} F · ${yearAnnual.partielH} H) vs ${yearAnnual.activeTpCount} temps pleins`
                      : undefined
                  }
                  icon={Scale}
                  accent="#D97706"
                />
              </div>

              {/* Graphique Effectifs mensuels */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '18px 20px' }}>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565', marginBottom: '10px' }}>
                  Évolution mensuelle des effectifs &amp; ETP — {selectedYear}
                </div>
                {renderEffectifsChart()}
              </div>

              {/* CSP + Temps Plein / Partiel */}
              {yearAnnual && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '14px' }}>
                  <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                    <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565', marginBottom: '12px' }}>
                      Catégories Socio-Professionnelles (au 31/12)
                    </div>
                    {[
                      { label: 'Ouvriers (07)', count: yearAnnual.ouvriers, color: '#1B4565' },
                      { label: 'Employés (06)', count: yearAnnual.employes, color: '#39A9DC' },
                      { label: 'Agents de maîtrise (05)', count: yearAnnual.agentsMaitrise, color: '#0F766E' },
                    ].map((row) => {
                      const pct = yearAnnual.eff3112Total > 0 ? (row.count / yearAnnual.eff3112Total) * 100 : 0;
                      return (
                        <div key={row.label} style={{ marginBottom: '12px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 800, color: '#1E293B', marginBottom: '4px' }}>
                            <span>{row.label}</span>
                            <span>{row.count} ({fmtPct(pct, 1)})</span>
                          </div>
                          <div style={{ height: '9px', borderRadius: '999px', backgroundColor: '#F1F5F9', overflow: 'hidden' }}>
                            <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', backgroundColor: row.color, borderRadius: '999px' }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '16px 18px' }}>
                    <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565', marginBottom: '12px' }}>
                      Répartition Temps Plein / Temps Partiel
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
                      <div style={{ padding: '11px 12px', borderRadius: '11px', backgroundColor: '#F0F9FF', border: '1px solid #BAE6FD' }}>
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#0369A1' }}>TEMPS PLEIN (31/12)</div>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#1B4565', marginTop: '2px' }}>{yearAnnual.activeTpCount}</div>
                        <div style={{ fontSize: '11px', color: '#475569' }}>Eff. moy. annuel : {fmtNum(yearAnnual.effMoyTp, 1)}</div>
                      </div>
                      <div style={{ padding: '11px 12px', borderRadius: '11px', backgroundColor: '#FFFBEB', border: '1px solid #FDE68A' }}>
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#B45309' }}>TEMPS PARTIEL (31/12)</div>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#1B4565', marginTop: '2px' }}>{yearAnnual.activePartielCount}</div>
                        <div style={{ fontSize: '11px', color: '#475569' }}>Eff. moy. annuel : {fmtNum(yearAnnual.effMoyPartiel, 1)}</div>
                      </div>
                    </div>
                    <div style={{ fontSize: '12px', color: '#475569', display: 'flex', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                      <span>Durée moyenne temps partiel : <strong>{fmtNum(yearAnnual.dureeMoyPartiel, 1)} h/sem</strong></span>
                      <span>Femmes : <strong>{yearAnnual.partielF}</strong> · Hommes : <strong>{yearAnnual.partielH}</strong></span>
                    </div>
                  </div>
                </div>
              )}

              {/* Tableau détaillé mensuel */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', overflow: 'hidden' }}>
                <div style={{ padding: '14px 18px', borderBottom: '1px solid #E2EEF6', fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                  Tableau mensuel des effectifs — {selectedYear}
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'right' }}>
                        <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 900 }}>Mois</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>Total</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>CDI</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>CDD</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>Stagiaires</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>ETP</th>
                        <th style={{ padding: '10px 12px', fontWeight: 900 }}>Âge moy. CDI</th>
                        <th style={{ padding: '10px 14px', fontWeight: 900 }}>Rém. moy. CDI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yearMonthly.map((m, idx) => (
                        <tr key={m.month} style={{ backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FBFE', borderTop: '1px solid #EEF4F8', textAlign: 'right' }}>
                          <td style={{ padding: '9px 14px', textAlign: 'left', fontWeight: 800, color: '#1B4565' }}>{m.name}</td>
                          <td style={{ padding: '9px 12px', fontWeight: 900, color: '#1B4565' }}>{fmtNum(m.effTotal)}</td>
                          <td style={{ padding: '9px 12px', color: '#334155' }}>{fmtNum(m.effCdi)}</td>
                          <td style={{ padding: '9px 12px', color: '#334155' }}>{fmtNum(m.effCdd)}</td>
                          <td style={{ padding: '9px 12px', color: '#64748B' }}>{fmtNum(m.effStage ?? 0)}</td>
                          <td style={{ padding: '9px 12px', fontWeight: 800, color: '#0F766E' }}>{fmtNum(m.etp, 2)}</td>
                          <td style={{ padding: '9px 12px', color: '#475569' }}>{m.ageCdi ? `${fmtNum(m.ageCdi, 1)} ans` : '—'}</td>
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
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                    <KpiCard
                      label="Turnover CDI Mensuel Moy."
                      value={fmtPct(yearAnnual?.turnoverAnnuel, 2)}
                      sub="Moyenne des taux mensuels ((Entrées + Sorties) / 2) / Eff. CDI moyen"
                      icon={TrendingUp}
                      accent="#D97706"
                    />
                    <KpiCard
                      label="Entrées Annuelles"
                      value={fmtNum(inCdi + inCdd)}
                      badge={`${inCdi} CDI · ${inCdd} CDD`}
                      sub={`Cumul sur ${yearMonthly.length} mois (${selectedYear})`}
                      icon={Users}
                      accent="#10B981"
                    />
                    <KpiCard
                      label="Sorties Annuelles"
                      value={fmtNum(outCdi + outCdd)}
                      badge={`${outCdi} CDI · ${outCdd} CDD`}
                      sub={`Cumul sur ${yearMonthly.length} mois (${selectedYear})`}
                      icon={Users}
                      accent="#EF4444"
                    />
                    <KpiCard
                      label="Solde Net CDI"
                      value={`${soldeCdi >= 0 ? '+' : ''}${soldeCdi}`}
                      sub={`Solde CDD : ${inCdd - outCdd >= 0 ? '+' : ''}${inCdd - outCdd}`}
                      icon={Activity}
                      accent={soldeCdi >= 0 ? '#0F766E' : '#DC2626'}
                    />
                  </div>
                );
              })()}

              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '18px 20px' }}>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565', marginBottom: '10px' }}>
                  Entrées / Sorties CDI &amp; Taux de Turnover mensuel — {selectedYear}
                </div>
                {renderMouvementsChart()}
              </div>

              {/* Motifs de sortie */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '18px 20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                  <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14.5px', fontWeight: 900, color: '#1B4565' }}>
                    Répartition des motifs de sortie — {selectedYear}
                  </div>
                  {yearAnnual && yearAnnual.detail.motifsSortie.length > 0 && (
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B' }}>
                      {yearAnnual.detail.motifsSortie.reduce((s, m) => s + m.count, 0)} sorties recensées (colonne Motif sortie)
                    </span>
                  )}
                </div>

                {!yearAnnual || yearAnnual.detail.motifsSortie.length === 0 ? (
                  <div style={{ fontSize: '12.5px', color: '#64748B', padding: '12px 0' }}>
                    Aucun motif de sortie importé pour {selectedYear}.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {(() => {
                      const total = yearAnnual.detail.motifsSortie.reduce((s, m) => s + m.count, 0) || 1;
                      return yearAnnual.detail.motifsSortie.map((entry) => {
                        const pct = (entry.count / total) * 100;
                        return (
                          <div key={entry.motif}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 700, color: '#1E293B', marginBottom: '3px' }}>
                              <span>{entry.motif}</span>
                              <span style={{ fontWeight: 900, color: '#1B4565' }}>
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
                          </div>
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
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                <KpiCard
                  label="Taux Absentéisme Global"
                  value={fmtPct(absSummary.avgGlobal, 2)}
                  sub="Hors Congés Payés (CP) et Modulation (MOD)"
                  icon={HeartPulse}
                  accent="#1B4565"
                />
                <KpiCard
                  label="Taux Absentéisme Subi"
                  value={fmtPct(absSummary.avgSubi, 2)}
                  sub="Maladie (MAL) + Accident Travail (AT) + Abs. Injustifiée (INJ)"
                  icon={AlertTriangle}
                  accent="#DC2626"
                />
                <KpiCard
                  label="Heures Abs. Globales"
                  value={`${fmtNum(absSummary.totalAbsGlobal, 0)} h`}
                  badge={`Subi : ${fmtNum(absSummary.totalAbsSubi, 0)} h`}
                  sub={`Cumul ${selectedYear} (${yearMonthly.length} mois)`}
                  icon={Activity}
                  accent="#D97706"
                />
                <KpiCard
                  label="Heures Théoriques Cumulées"
                  value={`${fmtNum(absSummary.totalHTheo, 0)} h`}
                  sub="Calculé sur les présents de chaque mois × durée contractuelle"
                  icon={BarChart3}
                  accent="#0F766E"
                />
              </div>

              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '18px 20px' }}>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565', marginBottom: '10px' }}>
                  Évolution mensuelle du taux d’absentéisme — {selectedYear}
                </div>
                {renderAbsenteismeChart()}
              </div>

              {/* Détail des motifs */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '18px 20px' }}>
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
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'right' }}>
                          <th style={{ padding: '9px 12px', textAlign: 'left', fontWeight: 900 }}>Motif d’absence</th>
                          <th style={{ padding: '9px 12px', textAlign: 'center', fontWeight: 900 }}>Catégorie</th>
                          <th style={{ padding: '9px 12px', fontWeight: 900 }}>Heures</th>
                          <th style={{ padding: '9px 12px', fontWeight: 900 }}>Jours</th>
                          <th style={{ padding: '9px 12px', fontWeight: 900 }}>{selectedAbsMonth === 'all' ? 'Pic salariés' : 'Salariés'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {absSummary.motifs.map((entry, idx) => {
                          const subi = isSubiMotif(entry.motif);
                          const excl = isExcludedMotif(entry.motif);
                          return (
                            <tr key={entry.motif} style={{ backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FBFE', borderTop: '1px solid #EEF4F8', textAlign: 'right' }}>
                              <td style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 700, color: '#1E293B' }}>{entry.motif}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'center' }}>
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
                              <td style={{ padding: '8px 12px', fontWeight: 800, color: '#1B4565' }}>{fmtNum(entry.heures, 1)} h</td>
                              <td style={{ padding: '8px 12px', color: '#475569' }}>{fmtNum(entry.jours, 1)} j</td>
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
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                <KpiCard
                  label="Effectif DOETH (Handicap)"
                  value={fmtNum(yearAnnual?.doeth, 2)}
                  badge={
                    yearAnnual && yearAnnual.effMoyTotal > 0
                      ? `${fmtPct((yearAnnual.doeth / yearAnnual.effMoyTotal) * 100, 1)} de l'eff. moy.`
                      : undefined
                  }
                  sub="Unités bénéficiaires (seuil légal OETH : 6 %)"
                  icon={Award}
                  accent="#0F766E"
                />
                <KpiCard
                  label="Effectif Seniors (+50 ans)"
                  value={fmtNum(yearAnnual?.seniors50)}
                  badge={
                    yearAnnual && yearAnnual.eff3112Total > 0
                      ? `${fmtPct((yearAnnual.seniors50 / yearAnnual.eff3112Total) * 100, 1)} des actifs`
                      : undefined
                  }
                  sub="Salariés actifs âgés de 50 ans et plus au 31/12"
                  icon={Users}
                  accent="#1B4565"
                />
                <KpiCard
                  label="Âge Moyen CDI"
                  value={latestMonth?.ageCdi ? `${fmtNum(latestMonth.ageCdi, 1)} ans` : '—'}
                  sub={latestMonth ? `Relevé ${latestMonth.name}` : undefined}
                  icon={Activity}
                  accent="#0284C7"
                />
                <KpiCard
                  label="Rémunération Moy. CDI"
                  value={fmtEuro(latestMonth?.remCdi)}
                  sub={latestMonth ? `Brut moyen mensuel (${latestMonth.name})` : undefined}
                  icon={TrendingUp}
                  accent="#D97706"
                />
              </div>

              <div
                style={{
                  backgroundColor: '#F0FDFA',
                  border: '1px solid #99F6E4',
                  borderRadius: '14px',
                  padding: '14px 16px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  color: '#115E59',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                }}
              >
                <ShieldCheck size={18} color="#0F766E" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Confidentialité DOETH &amp; Données de santé (RGPD) :</strong> Conformément aux règles CSE et RGPD, les reconnaissances RQTH individuelles et dates de naissance ne sont jamais transmises ni stockées sur Monday. Le Hub affiche uniquement les totaux agrégés issus du Tableau des salariés.
                </div>
              </div>

              {/* Historique mensuel Âge & Rémunération CDI */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', overflow: 'hidden' }}>
                <div style={{ padding: '14px 18px', borderBottom: '1px solid #E2EEF6', fontFamily: "'Ruda', sans-serif", fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                  Évolution mensuelle Âge moyen &amp; Rémunération moyenne CDI — {selectedYear}
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'right' }}>
                        <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 900 }}>Mois</th>
                        <th style={{ padding: '10px 14px', fontWeight: 900 }}>Effectif CDI</th>
                        <th style={{ padding: '10px 14px', fontWeight: 900 }}>Âge moyen CDI</th>
                        <th style={{ padding: '10px 14px', fontWeight: 900 }}>Rémunération moyenne CDI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yearMonthly.map((m, idx) => (
                        <tr key={m.month} style={{ backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FBFE', borderTop: '1px solid #EEF4F8', textAlign: 'right' }}>
                          <td style={{ padding: '9px 14px', textAlign: 'left', fontWeight: 800, color: '#1B4565' }}>{m.name}</td>
                          <td style={{ padding: '9px 14px', color: '#334155' }}>{fmtNum(m.effCdi)}</td>
                          <td style={{ padding: '9px 14px', fontWeight: 700, color: '#0284C7' }}>{m.ageCdi ? `${fmtNum(m.ageCdi, 1)} ans` : '—'}</td>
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
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                        <KpiCard
                          label="Femmes (au 31/12)"
                          value={fmtNum(eq.totalF)}
                          badge={fmtPct(pctF, 1)}
                          sub={`CDI : ${eq.cdiF} · CDD : ${eq.cddF}`}
                          icon={Users}
                          accent="#DB2777"
                        />
                        <KpiCard
                          label="Hommes (au 31/12)"
                          value={fmtNum(eq.totalH)}
                          badge={fmtPct(pctH, 1)}
                          sub={`CDI : ${eq.cdiH} · CDD : ${eq.cddH}`}
                          icon={Users}
                          accent="#0284C7"
                        />
                        <KpiCard
                          label="Temps Partiel H / F"
                          value={`${eq.tempsPartielF} F / ${eq.tempsPartielH} H`}
                          sub={`Temps plein : ${eq.tempsPleinF} F / ${eq.tempsPleinH} H`}
                          icon={Scale}
                          accent="#7C3AED"
                        />
                        <KpiCard
                          label="Rém. Mensuelle Est. H / F"
                          value={`${fmtEuro(eq.remMensuelleEstF)} / ${fmtEuro(eq.remMensuelleEstH)}`}
                          badge={eq.remMensuelleEstH > 0 ? `Écart ${remDiffPct >= 0 ? '+' : ''}${fmtNum(remDiffPct, 1)} %` : undefined}
                          sub="Estimation proratisée (brut annuel / présence)"
                          icon={TrendingUp}
                          accent="#0F766E"
                        />
                      </div>

                      <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2EEF6', borderRadius: '16px', padding: '18px 20px' }}>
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
    </div>
  );
}
