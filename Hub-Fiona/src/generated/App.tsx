import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileCheck2,
  Filter,
  HardHat,
  HeartPulse,
  LayoutDashboard,
  Loader2,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { monday } from '@api/mondayApi';
import {
  BOARD_AT_ID,
  BOARD_PA_QSE_ID,
  archivePaQseItem,
  createPaQseSubitem,
  fetchQhseDashboard,
  updateAccidentArret,
  updatePaQseItem,
  updatePaQseStatus,
  updatePaQseSubitem,
  updatePaQseSubitemStatus,
  type AccidentItem,
  type PaQseItem,
  type PaQseSubitem,
  type QhseDashboardData,
} from '@generated/server/qhse';
import TroussesSection from '@generated/components/TroussesSection';
import PdpSection from '@generated/components/PdpSection';
import IndicateursQhseSection from '@generated/components/IndicateursQhseSection';
import { CreateAtModal, CreatePaQseModal } from '@generated/components/CreateQhseModals';
import CustomSelect from '@components/CustomSelect';

type TabKey = 'overview' | 'indicateurs' | 'animatrices' | 'accidents' | 'pa_qse' | 'pdp' | 'trousses';

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const openMondayItem = (itemId: string, boardId: string) => {
  try {
    monday.execute('openItemCard', { itemId: Number(itemId) });
  } catch {
    window.open(`https://groupefacility.monday.com/boards/${boardId}/pulses/${itemId}`, '_blank');
  }
};

function priorityStyle(p: string) {
  const s = p.toUpperCase();
  if (s.includes('URGENT')) return 'bg-red-100 text-red-700 border-red-200';
  if (s.includes('HAUTE')) return 'bg-purple-100 text-purple-800 border-purple-200';
  if (s.includes('MOYEN')) return 'bg-indigo-100 text-indigo-700 border-indigo-200';
  if (s.includes('LONG')) return 'bg-sky-100 text-sky-700 border-sky-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function statusStyle(s: string, isPurple = false) {
  if (isPurple) return 'bg-purple-100 text-purple-800 border-purple-300';
  const l = s.toLowerCase();
  if (l === 'fait' || l === 'faite') return 'bg-emerald-100 text-emerald-700 border-emerald-200';
  if (l === 'en cours' || l === 'a faire') return 'bg-amber-100 text-amber-800 border-amber-200';
  if (l.includes('bloqu')) return 'bg-red-100 text-red-700 border-red-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function typeAtStyle(t: string) {
  const u = t.toUpperCase();
  if (u === 'ATAA') return 'bg-red-100 text-red-700 border-red-200';
  if (u === 'ATSA' || u === 'ATJ') return 'bg-orange-100 text-orange-800 border-orange-200';
  if (u.includes('PRESQU')) return 'bg-amber-100 text-amber-800 border-amber-200';
  if (u.includes('BENIN')) return 'bg-sky-100 text-sky-700 border-sky-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

export default function App() {
  const [data, setData] = useState<QhseDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [createAtOpen, setCreateAtOpen] = useState(false);
  const [selectedAt, setSelectedAt] = useState<AccidentItem | null>(null);
  const [createPaOpen, setCreatePaOpen] = useState(false);

  // Filtres onglet Remontées Animatrices
  const [animSearch, setAnimSearch] = useState('');
  const [animMode, setAnimMode] = useState<'visites' | 'all'>('visites');
  const [animOnlyOpen, setAnimOnlyOpen] = useState(true);

  // Filtres onglet Accidents
  const [atSearch, setAtSearch] = useState('');
  const [atTypeFilter, setAtTypeFilter] = useState<string>('ALL');
  const [atOnlyEnCours, setAtOnlyEnCours] = useState(false);
  const [atOnlyOver30, setAtOnlyOver30] = useState(false);
  const [atOnlyEnquete, setAtOnlyEnquete] = useState(false);
  const [atAlertsExpanded, setAtAlertsExpanded] = useState(true);

  // Modale suivi / clôture d'arrêt de travail
  const [arretModalAt, setArretModalAt] = useState<AccidentItem | null>(null);
  const [arretStatutDraft, setArretStatutDraft] = useState<"En cours d'arrêt" | 'Clôturé' | 'Sans arrêt'>('Clôturé');
  const [arretDateFinDraft, setArretDateFinDraft] = useState(new Date().toISOString().slice(0, 10));
  const [arretDaysDraft, setArretDaysDraft] = useState<string>('');
  const [savingArret, setSavingArret] = useState(false);

  // Filtres onglet PA QSE
  const [paSearch, setPaSearch] = useState('');
  const [paStateFilter, setPaStateFilter] = useState<'open' | 'closed' | 'all'>('open');
  const [paDomaineFilter, setPaDomaineFilter] = useState<string>('ALL');
  const [paPiloteFilter, setPaPiloteFilter] = useState<string>('ALL');

  const loadData = async (force = false) => {
    try {
      if (force) setRefreshing(true);
      else setLoading(true);
      setError(null);
      const res = await fetchQhseDashboard(force);
      setData(res);
      if (force) toast.success('Données QHSE actualisées');
    } catch (err: any) {
      console.error('Erreur chargement QHSE:', err);
      setError(err?.message || 'Impossible de charger les tableaux QHSE Monday.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  // Support navigation directe depuis le Hub Global (?section=...)
  useEffect(() => {
    const applySection = (sec: string) => {
      const clean = sec.replace(/^#/, '').trim().toLowerCase();
      if (clean === 'overview' || clean === 'accueil') setActiveTab('overview');
      else if (clean === 'indicateurs' || clean === 'dashboard' || clean === 'graphiques') setActiveTab('indicateurs');
      else if (clean === 'animatrices' || clean === 'remontees') setActiveTab('animatrices');
      else if (clean === 'accidents' || clean === 'at') setActiveTab('accidents');
      else if (clean === 'pa_qse' || clean === 'actions') setActiveTab('pa_qse');
      else if (clean === 'pdp' || clean === 'prevention') setActiveTab('pdp');
      else if (clean === 'trousses' || clean === 'pharmacie') setActiveTab('trousses');
    };
    try {
      const p = new URLSearchParams(window.location.search).get('section');
      if (p) applySection(p);
    } catch {}
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'FACILITY_NAVIGATE_SECTION' && typeof e.data.section === 'string') {
        applySection(e.data.section);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const openArretModal = (a: AccidentItem, defaultStatut?: "En cours d'arrêt" | 'Clôturé' | 'Sans arrêt') => {
    const today = new Date().toISOString().slice(0, 10);
    setArretModalAt(a);
    setArretStatutDraft(
      defaultStatut ||
        (a.isArretEnCours ? 'Clôturé' : a.isArretCloture ? 'Clôturé' : "En cours d'arrêt")
    );
    setArretDateFinDraft(a.dateFinArret || today);
    setArretDaysDraft(a.isArretCloture && a.joursArret > 0 ? String(a.joursArret) : '');
  };

  const handleSaveArretModal = async () => {
    if (!arretModalAt) return;
    setSavingArret(true);
    try {
      await updateAccidentArret({
        itemId: arretModalAt.id,
        statutArret: arretStatutDraft,
        dateAccident: arretModalAt.date,
        dateFinArret: arretStatutDraft === 'Clôturé' ? arretDateFinDraft : null,
        joursArretOverride:
          arretStatutDraft === 'Clôturé' && arretDaysDraft.trim() !== ''
            ? Math.max(0, Number(arretDaysDraft) || 0)
            : undefined,
      });
      toast.success(
        arretStatutDraft === 'Clôturé'
          ? `Arrêt clôturé pour ${arretModalAt.salarie || 'le salarié'} !`
          : `Suivi d'arrêt mis à jour : ${arretStatutDraft}`
      );
      setArretModalAt(null);
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de la mise à jour de l'arrêt.");
    } finally {
      setSavingArret(false);
    }
  };

  const handleStatusChange = async (item: PaQseItem, nextLabel: string) => {
    setUpdatingId(item.id);
    try {
      await updatePaQseStatus(item.id, nextLabel);
      setData((prev) => {
        if (!prev) return prev;
        const patch = (arr: PaQseItem[]) =>
          arr.map((p) =>
            p.id === item.id
              ? { ...p, statut: nextLabel, isPurpleStatus: false, isNewAnimatricePoint: false }
              : p
          );
        const nextPa = patch(prev.paItems);
        return {
          ...prev,
          paItems: nextPa,
          animatricesActions: patch(prev.animatricesActions),
          visitesAnimatricesActions: patch(prev.visitesAnimatricesActions),
          newAnimatricesCount: nextPa.filter((p) => p.isNewAnimatricePoint).length,
        };
      });
      toast.success(`Statut mis à jour : ${nextLabel}`);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la mise à jour du statut');
    } finally {
      setUpdatingId(null);
    }
  };

  // Listes filtrées
  const filteredAnimatrices = useMemo(() => {
    if (!data) return [];
    const base = animMode === 'visites' ? data.visitesAnimatricesActions : data.animatricesActions;
    const q = animSearch.trim().toLowerCase();
    return base.filter((p) => {
      if (animOnlyOpen && (p.isClosedGroup || p.statut.toLowerCase() === 'fait')) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.chantier.toLowerCase().includes(q) ||
        p.pilote.toLowerCase().includes(q) ||
        p.commentaires.toLowerCase().includes(q) ||
        p.domaine.toLowerCase().includes(q)
      );
    });
  }, [data, animMode, animOnlyOpen, animSearch]);

  const filteredAccidents = useMemo(() => {
    if (!data) return [];
    const q = atSearch.trim().toLowerCase();
    return data.accidents.filter((a) => {
      if (atTypeFilter !== 'ALL' && a.type.toUpperCase() !== atTypeFilter) return false;
      if (atOnlyEnCours && !a.isArretEnCours) return false;
      if (atOnlyOver30 && a.joursArret <= 30) return false;
      if (atOnlyEnquete && a.enqueteStatut.toLowerCase() !== 'a faire') return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.salarie.toLowerCase().includes(q) ||
        a.lieu.toLowerCase().includes(q) ||
        a.type.toLowerCase().includes(q) ||
        a.facteur.toLowerCase().includes(q) ||
        a.lesions.toLowerCase().includes(q)
      );
    });
  }, [data, atSearch, atTypeFilter, atOnlyEnCours, atOnlyOver30, atOnlyEnquete]);

  const filteredPa = useMemo(() => {
    if (!data) return [];
    const q = paSearch.trim().toLowerCase();
    return data.paItems
      .filter((p) => {
        const isDone = p.isClosedGroup || p.statut.toLowerCase() === 'fait';
        if (paStateFilter === 'open' && isDone) return false;
        if (paStateFilter === 'closed' && !isDone) return false;
        if (paDomaineFilter !== 'ALL' && p.domaine !== paDomaineFilter) return false;
        if (paPiloteFilter !== 'ALL' && p.pilote !== paPiloteFilter) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.chantier.toLowerCase().includes(q) ||
          p.pilote.toLowerCase().includes(q) ||
          p.origine.toLowerCase().includes(q) ||
          p.commentaires.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Remonte les nouveaux points animatrices (violets non pris en charge) tout en haut
        if (a.isNewAnimatricePoint !== b.isNewAnimatricePoint) {
          return a.isNewAnimatricePoint ? -1 : 1;
        }
        return (b.date || '').localeCompare(a.date || '');
      });
  }, [data, paSearch, paStateFilter, paDomaineFilter, paPiloteFilter]);

  const openPaCount = useMemo(
    () => (data?.paItems || []).filter((p) => !p.isClosedGroup && p.statut.toLowerCase() !== 'fait').length,
    [data]
  );

  const openAnimCount = useMemo(
    () =>
      (data?.visitesAnimatricesActions || []).filter((p) => !p.isClosedGroup && p.statut.toLowerCase() !== 'fait')
        .length,
    [data]
  );

  const pilotesList = useMemo(() => {
    const set = new Set<string>();
    (data?.paItems || []).forEach((p) => {
      if (p.pilote) set.add(p.pilote);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [data]);

  const tabs: Array<{ key: TabKey; label: string; icon: any; badge?: number; badgeTone?: string }> = [
    { key: 'overview', label: "Vue d'ensemble", icon: LayoutDashboard },
    { key: 'indicateurs', label: 'Indicateurs', icon: BarChart3 },
    {
      key: 'animatrices',
      label: 'Remontées Animatrices',
      icon: Sparkles,
      badge: openAnimCount,
      badgeTone: 'bg-purple-100 text-purple-800 border border-purple-200',
    },
    {
      key: 'accidents',
      label: 'Accidents & AT/MP',
      icon: HeartPulse,
      badge: data?.accidentAlerts.length || undefined,
      badgeTone: 'bg-red-100 text-red-700 border border-red-200',
    },
    {
      key: 'pa_qse',
      label: "Plan d'Action QSE",
      icon: ClipboardCheck,
      badge: openPaCount,
      badgeTone: data?.newAnimatricesCount
        ? 'bg-purple-100 text-purple-800 border border-purple-200'
        : 'bg-sky-100 text-sky-700 border border-sky-200',
    },
    {
      key: 'pdp',
      label: 'Plans de Prévention',
      icon: FileCheck2,
    },
    {
      key: 'trousses',
      label: 'Trousses & QR Codes',
      icon: Package,
    },
  ];

  const tabNavRef = useRef<HTMLElement>(null);
  const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [canScrollTabsLeft, setCanScrollTabsLeft] = useState(false);
  const [canScrollTabsRight, setCanScrollTabsRight] = useState(false);

  const checkTabScroll = useCallback(() => {
    const el = tabNavRef.current;
    if (!el) return;
    setCanScrollTabsLeft(el.scrollLeft > 6);
    setCanScrollTabsRight(el.scrollWidth - el.scrollLeft - el.clientWidth > 10);
  }, []);

  useEffect(() => {
    checkTabScroll();
    const t = window.setTimeout(checkTabScroll, 220);
    window.addEventListener('resize', checkTabScroll);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', checkTabScroll);
    };
  }, [checkTabScroll]);

  useEffect(() => {
    const btn = tabBtnRefs.current[activeTab];
    const nav = tabNavRef.current;
    if (btn && nav && nav.scrollWidth > nav.clientWidth + 4) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    const t = window.setTimeout(checkTabScroll, 220);
    return () => window.clearTimeout(t);
  }, [activeTab, checkTabScroll]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Toaster position="bottom-right" richColors />

      {/* Header sticky */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B2D48] to-[#0097D7] text-white shadow-sm">
              <HardHat className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-extrabold tracking-tight text-[#0B2D48] sm:text-lg">
                  Hub QHSE
                </h1>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-800 border border-amber-300">
                  TEST
                </span>
              </div>
              <p className="truncate text-xs font-medium text-slate-500">
                Suivi Sécurité, Accidents AT/MP &amp; Plan d&apos;Action QSE
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-[#0B2D48] hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RotateCcw className={`h-3.5 w-3.5 text-[#0097D7] ${refreshing ? 'animate-spin' : ''}`} />
              <span>Actualiser</span>
            </button>
          </div>
        </div>

        {/* Navigation onglets unifiée (défilement horizontal tactile fluide sur téléphone) */}
        <div className="mx-auto max-w-6xl px-3 sm:px-6 border-t border-slate-100">
          <div className="relative flex items-center">
            {canScrollTabsLeft && (
              <div className="pointer-events-none absolute left-0 inset-y-0 z-10 flex items-center pr-4 bg-gradient-to-r from-white via-white/95 to-transparent">
                <button
                  type="button"
                  onClick={() => tabNavRef.current?.scrollBy({ left: -160, behavior: 'smooth' })}
                  aria-label="Onglets précédents"
                  className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-full border border-sky-200 bg-sky-50 text-[#0B2D48] hover:bg-sky-100 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <nav
              ref={tabNavRef}
              onScroll={checkTabScroll}
              aria-label="Navigation Hub QHSE"
              className="flex flex-nowrap items-center gap-x-5 overflow-x-auto no-scrollbar py-0.5 flex-1 min-w-0"
            >
              {tabs.map((t) => {
                const active = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    ref={(el) => {
                      tabBtnRefs.current[t.key] = el;
                    }}
                    type="button"
                    onClick={() => setActiveTab(t.key)}
                    className={`relative shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? 'text-[#0097D7]'
                        : 'text-[#0B2D48]/80 hover:text-[#0097D7]'
                    }`}
                  >
                    <span>{t.label}</span>
                    {typeof t.badge === 'number' && t.badge > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                          t.badgeTone || 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                    {active && (
                      <span className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full bg-[#0097D7]" />
                    )}
                  </button>
                );
              })}
            </nav>
            {canScrollTabsRight && (
              <div className="pointer-events-none absolute right-0 inset-y-0 z-10 flex items-center pl-4 bg-gradient-to-l from-white via-white/95 to-transparent">
                <button
                  type="button"
                  onClick={() => tabNavRef.current?.scrollBy({ left: 160, behavior: 'smooth' })}
                  aria-label="Onglets suivants"
                  className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-full border border-sky-200 bg-sky-50 text-[#0B2D48] hover:bg-sky-100 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 pb-20 sm:px-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-[#0097D7]" />
            <p className="text-sm font-semibold text-slate-500">Chargement des tableaux QHSE...</p>
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
            <AlertTriangle className="mx-auto h-8 w-8 text-red-600 mb-2" />
            <p className="text-sm font-bold text-red-800">{error}</p>
            <p className="mt-1 text-xs text-red-600">
              Vérifiez que l&apos;application a accès à « Tous les espaces de travail » et aux tableaux privés QHSE.
            </p>
            <button
              type="button"
              onClick={() => void loadData(true)}
              className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
            >
              Réessayer
            </button>
          </div>
        ) : data ? (
          <>
            {/* VUE D'ENSEMBLE */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                {/* KPI Row */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {/* Jours sans accident (ATAA/ATSA/ATJ) */}
                  <div
                    onClick={() => setActiveTab('accidents')}
                    className="cursor-pointer rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-600 to-teal-700 p-5 text-white shadow-sm transition-transform hover:-translate-y-0.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-100">
                        Jours sans accident (AT)
                      </span>
                      <ShieldCheck className="h-5 w-5 text-emerald-200" />
                    </div>
                    <p className="mt-2 text-4xl font-extrabold tabular-nums">
                      {data.daysSinceLastAT !== null ? `${data.daysSinceLastAT} j` : '—'}
                    </p>
                    <p className="mt-2 text-[11px] text-emerald-100 truncate">
                      {data.lastAT
                        ? `Dernier ${data.lastAT.type} : ${fmtDate(data.lastAT.date)}`
                        : 'Aucun AT enregistré'}
                    </p>
                    {data.lastEvent && data.lastEvent.id !== data.lastAT?.id && (
                      <p className="mt-0.5 text-[10px] text-emerald-200/90 truncate">
                        Dernier soin/événement : {fmtDate(data.lastEvent.date)} ({data.daysSinceLastEvent} j)
                      </p>
                    )}
                  </div>

                  {/* Alerte > 30 jours d'arrêt */}
                  <div
                    onClick={() => {
                      setAtOnlyOver30(data.over30DaysAlerts.length > 0);
                      setActiveTab('accidents');
                    }}
                    className={`cursor-pointer rounded-2xl border p-5 shadow-xs transition-all hover:shadow-md ${
                      data.over30DaysAlerts.length > 0
                        ? 'border-red-300 bg-red-50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Arrêts &gt; 30 jours
                      </span>
                      <AlertTriangle
                        className={`h-5 w-5 ${data.over30DaysAlerts.length > 0 ? 'text-red-600' : 'text-emerald-500'}`}
                      />
                    </div>
                    <p
                      className={`mt-2 text-4xl font-extrabold tabular-nums ${
                        data.over30DaysAlerts.length > 0 ? 'text-red-600' : 'text-emerald-600'
                      }`}
                    >
                      {data.over30DaysAlerts.length}
                    </p>
                    <p className="mt-2 text-xs font-medium text-slate-500">
                      {data.over30DaysAlerts.length > 0
                        ? 'Alerte active — suivi prioritaire'
                        : 'Aucun arrêt > 30 jours en cours'}
                    </p>
                  </div>

                  {/* Remontées Animatrices (violet) */}
                  <div
                    onClick={() => setActiveTab('animatrices')}
                    className="cursor-pointer rounded-2xl border border-purple-200 bg-purple-50/70 p-5 shadow-xs transition-all hover:border-purple-400 hover:shadow-md"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-purple-800">
                        Remontées Animatrices
                      </span>
                      <Sparkles className="h-5 w-5 text-purple-600" />
                    </div>
                    <p className="mt-2 text-4xl font-extrabold tabular-nums text-purple-700">{openAnimCount}</p>
                    <p className="mt-2 text-xs font-medium text-purple-700/80">
                      en cours · {data.visitesAnimatricesActions.length} au total (visites / violet)
                    </p>
                  </div>

                  {/* Plan d'action QSE + Enquêtes */}
                  <div
                    onClick={() => setActiveTab('pa_qse')}
                    className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-all hover:border-sky-300 hover:shadow-md"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Actions PA QSE
                      </span>
                      <ClipboardCheck className="h-5 w-5 text-[#0097D7]" />
                    </div>
                    <p className="mt-2 text-4xl font-extrabold tabular-nums text-[#0B2D48]">{openPaCount}</p>
                    <p className="mt-2 text-xs font-medium text-slate-500">
                      en cours · {data.enquetesAFaire.length} enquête(s) AT à faire
                    </p>
                  </div>
                </div>

                {/* Bloc mis en avant : Remontées Animatrices (cellules violettes / visites animatrices) */}
                <section className="rounded-2xl border border-purple-200 bg-white p-5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
                        <Users className="h-4 w-4" />
                      </span>
                      <div>
                        <h2 className="text-sm font-extrabold text-[#0B2D48]">
                          Remontées Animatrices en cours (PA QSE)
                        </h2>
                        <p className="text-xs text-slate-500">
                          Actions issues des visites animatrices et statuts violets à traiter
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('animatrices')}
                      className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-1.5 text-xs font-bold text-purple-800 hover:bg-purple-100 transition-colors"
                    >
                      Tout voir ({data.visitesAnimatricesActions.length}) →
                    </button>
                  </div>

                  {openAnimCount === 0 ? (
                    <p className="py-6 text-center text-xs font-medium text-slate-500">
                      Toutes les remontées animatrices sont clôturées !
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.visitesAnimatricesActions
                        .filter((p) => !p.isClosedGroup && p.statut.toLowerCase() !== 'fait')
                        .slice(0, 6)
                        .map((p) => (
                          <div
                            key={p.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3 hover:bg-purple-50/40 rounded-lg px-2 transition-colors"
                          >
                            <div
                              onClick={() => openMondayItem(p.id, BOARD_PA_QSE_ID)}
                              className="min-w-0 flex-1 cursor-pointer"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-block h-2 w-2 rounded-full bg-purple-600 shrink-0" />
                                <p className="text-sm font-bold text-slate-900 truncate">{p.name}</p>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                {p.chantier && <span className="font-semibold text-slate-700">{p.chantier}</span>}
                                {p.pilote && (
                                  <span className="rounded bg-purple-100/80 px-1.5 py-0.5 text-[11px] font-bold text-purple-800">
                                    Pilote : {p.pilote}
                                  </span>
                                )}
                                {p.date && (
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="h-3 w-3" />
                                    {fmtDate(p.date)}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {p.priorite && (
                                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${priorityStyle(p.priorite)}`}>
                                  {p.priorite}
                                </span>
                              )}
                              <button
                                type="button"
                                disabled={updatingId === p.id}
                                onClick={() => void handleStatusChange(p, 'Fait')}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                                title="Marquer comme Fait sur Monday"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Fait</span>
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </section>

                {/* Derniers événements AT/MP + Enquêtes à faire */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-extrabold text-[#0B2D48]">Derniers événements AT / Soins</h3>
                      <button
                        type="button"
                        onClick={() => setActiveTab('accidents')}
                        className="text-xs font-bold text-[#0097D7] hover:underline"
                      >
                        Voir tout ({data.accidents.length})
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {data.accidents.slice(0, 5).map((a) => (
                        <div
                          key={a.id}
                          onClick={() => setSelectedAt(a)}
                          className="flex items-center justify-between gap-3 py-2.5 cursor-pointer hover:bg-slate-50 rounded-lg px-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {a.salarie || '—'} · <span className="font-normal text-slate-600">{a.name}</span>
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {fmtDate(a.date)} {a.lieu ? `· ${a.lieu}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {a.joursArret > 0 && (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                                  a.joursArret > 30 ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {a.joursArret} j
                              </span>
                            )}
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${typeAtStyle(a.type)}`}>
                              {a.type || 'NC'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-extrabold text-[#0B2D48]">
                        Enquêtes AT à faire ({data.enquetesAFaire.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setAtOnlyEnquete(true);
                          setActiveTab('accidents');
                        }}
                        className="text-xs font-bold text-[#0097D7] hover:underline"
                      >
                        Filtrer
                      </button>
                    </div>
                    {data.enquetesAFaire.length === 0 ? (
                      <p className="py-8 text-center text-xs font-medium text-emerald-700">
                        Aucune enquête AT en attente.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {data.enquetesAFaire.map((a) => (
                          <div
                            key={a.id}
                            onClick={() => setSelectedAt(a)}
                            className="flex items-center justify-between gap-3 py-2.5 cursor-pointer hover:bg-amber-50/40 rounded-lg px-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 truncate">{a.salarie || a.name}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {fmtDate(a.date)} · {a.name}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              À faire
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            )}

            {/* ONGLET REMONTÉES ANIMATRICES (VIOLET) */}
            {activeTab === 'animatrices' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-purple-200 bg-white p-4 shadow-xs">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={animSearch}
                      onChange={(e) => setAnimSearch(e.target.value)}
                      placeholder="Rechercher une action, un chantier, une animatrice..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs font-medium focus:border-purple-400 focus:bg-white focus:outline-none"
                    />
                    {animSearch && (
                      <button
                        type="button"
                        onClick={() => setAnimSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAnimMode('visites')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold border transition-colors ${
                        animMode === 'visites'
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-purple-50'
                      }`}
                    >
                      Visites animatrices / Violet ({data.visitesAnimatricesActions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnimMode('all')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold border transition-colors ${
                        animMode === 'all'
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-purple-50'
                      }`}
                    >
                      Toutes actions animatrices ({data.animatricesActions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnimOnlyOpen((v) => !v)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold border transition-colors ${
                        animOnlyOpen
                          ? 'bg-[#0B2D48] text-white border-[#0B2D48]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      En cours uniquement
                    </button>
                  </div>
                </div>

                <PaQseTable
                  items={filteredAnimatrices}
                  updatingId={updatingId}
                  onStatusChange={handleStatusChange}
                  onSubitemMutated={(parentId, updater) => {
                    setData((prev) =>
                      prev
                        ? {
                            ...prev,
                            paItems: prev.paItems.map((it) =>
                              it.id === parentId ? { ...it, subitems: updater(it.subitems || []) } : it
                            ),
                            visitesAnimatricesActions: prev.visitesAnimatricesActions.map((it) =>
                              it.id === parentId ? { ...it, subitems: updater(it.subitems || []) } : it
                            ),
                            animatricesActions: prev.animatricesActions.map((it) =>
                              it.id === parentId ? { ...it, subitems: updater(it.subitems || []) } : it
                            ),
                          }
                        : prev
                    );
                  }}
                  onItemUpdated={(itemId, patch) => {
                    const applyPatch = (list: PaQseItem[]) =>
                      list.map((it) => (it.id === itemId ? { ...it, ...patch } : it));
                    setData((prev) =>
                      prev
                        ? {
                            ...prev,
                            paItems: applyPatch(prev.paItems),
                            visitesAnimatricesActions: applyPatch(prev.visitesAnimatricesActions),
                            animatricesActions: applyPatch(prev.animatricesActions),
                          }
                        : prev
                    );
                  }}
                  onItemArchived={(itemId) => {
                    const removeIt = (list: PaQseItem[]) => list.filter((it) => it.id !== itemId);
                    setData((prev) =>
                      prev
                        ? {
                            ...prev,
                            paItems: removeIt(prev.paItems),
                            visitesAnimatricesActions: removeIt(prev.visitesAnimatricesActions),
                            animatricesActions: removeIt(prev.animatricesActions),
                          }
                        : prev
                    );
                  }}
                  highlightPurple
                />
              </div>
            )}

            {/* ONGLET ACCIDENTS & AT/MP */}
            {activeTab === 'accidents' && (
              <div className="space-y-4">
                {/* Alertes individuelles par accident — uniquement dans cet onglet, design sobre & repliable */}
                {data.accidentAlerts.length > 0 && (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                    <button
                      type="button"
                      onClick={() => setAtAlertsExpanded((v) => !v)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 border border-red-100">
                          <ShieldAlert className="h-4 w-4" />
                        </span>
                        <span className="text-xs font-extrabold text-[#0B2D48]">
                          Points de vigilance Accidents
                        </span>
                        <span className="rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[10.5px] font-extrabold text-red-700">
                          {data.accidentAlerts.length} dossier{data.accidentAlerts.length > 1 ? 's' : ''}
                        </span>
                        {data.arretsEnCours.length > 0 && (
                          <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
                            {data.arretsEnCours.length} arrêt{data.arretsEnCours.length > 1 ? 's' : ''} en cours
                          </span>
                        )}
                        {data.enquetesAFaire.length > 0 && (
                          <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10.5px] font-bold text-slate-700">
                            {data.enquetesAFaire.length} enquête{data.enquetesAFaire.length > 1 ? 's' : ''} à faire
                          </span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                        <span>{atAlertsExpanded ? 'Masquer' : 'Afficher'}</span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform duration-200 ${
                            atAlertsExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </span>
                    </button>

                    {atAlertsExpanded && (
                      <div className="divide-y divide-slate-100 border-t border-slate-100">
                        {data.accidentAlerts.map((a) => {
                          const isCritical = a.joursArret > 30;
                          const isEnquete = a.enqueteStatut.toLowerCase() === 'a faire';
                          const dotColor = isCritical
                            ? 'bg-red-500'
                            : a.isArretEnCours || isEnquete
                            ? 'bg-amber-500'
                            : 'bg-sky-500';

                          return (
                            <div
                              key={a.id}
                              onClick={() => setSelectedAt(a)}
                              className="group flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50/90 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {a.numero && (
                                      <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                                        #{a.numero}
                                      </span>
                                    )}
                                    <span className="truncate text-xs font-extrabold text-slate-900">
                                      {a.salarie || 'Salarié non renseigné'}
                                    </span>
                                    <span className={`rounded-full border px-1.5 py-0.2 text-[9.5px] font-bold ${typeAtStyle(a.type)}`}>
                                      {a.type || 'AT'}
                                    </span>
                                    <span className="text-[11px] text-slate-400 hidden sm:inline">·</span>
                                    <span className="truncate text-[11px] text-slate-500">
                                      {fmtDate(a.date)}
                                      {a.lieu ? ` · ${a.lieu}` : ''}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {a.isArretEnCours ? (
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold tabular-nums ${
                                      isCritical
                                        ? 'bg-red-600 text-white'
                                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                                    }`}
                                  >
                                    <Clock className="h-3 w-3" />
                                    Arrêt en cours · {a.joursArret} j
                                  </span>
                                ) : isCritical ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-[10.5px] font-extrabold text-red-700 tabular-nums">
                                    <AlertTriangle className="h-3 w-3" />
                                    {a.joursArret} j d&apos;arrêt
                                  </span>
                                ) : null}

                                {isEnquete && (
                                  <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800">
                                    Enquête AT à faire
                                  </span>
                                )}

                                {!a.isArretEnCours && !isCritical && !isEnquete && (
                                  <span className="rounded-full bg-sky-50 border border-sky-200 px-2.5 py-0.5 text-[10.5px] font-bold text-sky-700">
                                    Récent (&lt; 30 j)
                                  </span>
                                )}

                                {a.isArretEnCours && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openArretModal(a, 'Clôturé');
                                    }}
                                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                                  >
                                    Clôturer
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openMondayItem(a.id, BOARD_AT_ID);
                                  }}
                                  title="Ouvrir directement dans Monday"
                                  className="rounded-md p-1 text-slate-300 hover:bg-sky-50 hover:text-[#0097D7] transition-colors cursor-pointer"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={atSearch}
                      onChange={(e) => setAtSearch(e.target.value)}
                      placeholder="Rechercher un salarié, un chantier, une circonstance..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs font-medium focus:border-[#0097D7] focus:bg-white focus:outline-none"
                    />
                    {atSearch && (
                      <button
                        type="button"
                        onClick={() => setAtSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <CustomSelect
                    value={atTypeFilter}
                    onChange={setAtTypeFilter}
                    options={[
                      { value: 'ALL', label: 'Tous les types' },
                      { value: 'ATAA', label: 'ATAA (avec arrêt)', dotColor: '#ef4444' },
                      { value: 'ATSA', label: 'ATSA (sans arrêt)', dotColor: '#9333ea' },
                      { value: 'SOIN BENIN', label: 'Soin bénin', dotColor: '#10b981' },
                      { value: "PRESQU'AT", label: "Presqu'AT", dotColor: '#f59e0b' },
                      { value: 'ATJ', label: 'ATJ (trajet)', dotColor: '#f97316' },
                    ]}
                  />

                  <button
                    type="button"
                    onClick={() => setAtOnlyEnCours((v) => !v)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                      atOnlyEnCours
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                    }`}
                  >
                    En cours d&apos;arrêt ({data.arretsEnCours.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setAtOnlyOver30((v) => !v)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                      atOnlyOver30
                        ? 'bg-red-600 text-white border-red-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-red-50'
                    }`}
                  >
                    &gt; 30 jours d&apos;arrêt ({data.over30DaysAlerts.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setAtOnlyEnquete((v) => !v)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                      atOnlyEnquete
                        ? 'bg-amber-500 text-white border-amber-500'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                    }`}
                  >
                    Enquête à faire ({data.enquetesAFaire.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setCreateAtOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Déclarer un AT</span>
                  </button>
                </div>

                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-3">Date</th>
                          <th className="px-4 py-3">Salarié &amp; Lieu</th>
                          <th className="px-4 py-3">Type</th>
                          <th className="px-4 py-3">Circonstances &amp; Lésions</th>
                          <th className="px-4 py-3 text-center">Jours arrêt</th>
                          <th className="px-4 py-3">Enquête</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredAccidents.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                              Aucun événement ne correspond à vos filtres.
                            </td>
                          </tr>
                        ) : (
                          filteredAccidents.map((a: AccidentItem) => (
                            <tr
                              key={a.id}
                              onClick={() => setSelectedAt(a)}
                              className={`cursor-pointer transition-colors hover:bg-sky-50/50 ${
                                a.joursArret > 30 ? 'bg-red-50/50' : ''
                              }`}
                            >
                              <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-700 tabular-nums">
                                {fmtDate(a.date)}
                              </td>
                              <td className="px-4 py-3">
                                <p className="font-bold text-slate-900">{a.salarie || '—'}</p>
                                <p className="text-[11px] text-slate-500">{a.lieu || a.emploi || '—'}</p>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3">
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${typeAtStyle(a.type)}`}>
                                  {a.type || '—'}
                                </span>
                              </td>
                              <td className="px-4 py-3 max-w-md">
                                <p className="font-medium text-slate-800 line-clamp-2">{a.name}</p>
                                {(a.lesions || a.facteur) && (
                                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                    {[a.lesions, a.facteur].filter(Boolean).join(' · ')}
                                  </p>
                                )}
                              </td>
                              <td
                                className="whitespace-nowrap px-4 py-3 text-center tabular-nums"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex flex-col items-center gap-1">
                                  {a.isArretEnCours ? (
                                    <>
                                      <span
                                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                                          a.joursArret > 30
                                            ? 'bg-red-600 text-white'
                                            : 'bg-amber-100 text-amber-900 border border-amber-300'
                                        }`}
                                        title="Calculé automatiquement depuis la date d'accident jusqu'à aujourd'hui"
                                      >
                                        <Clock className="h-3 w-3" />
                                        En cours · {a.joursArret} j
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => openArretModal(a, 'Clôturé')}
                                        className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                      >
                                        Clôturer l&apos;arrêt
                                      </button>
                                    </>
                                  ) : a.isArretCloture ? (
                                    <button
                                      type="button"
                                      onClick={() => openArretModal(a, 'Clôturé')}
                                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                      title={a.dateFinArret ? `Clôturé le ${fmtDate(a.dateFinArret)}` : 'Clôturé'}
                                    >
                                      <CheckCircle2 className="h-3 w-3" />
                                      Clôturé · {a.joursArret} j
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openArretModal(a, a.type.toUpperCase() === 'ATAA' ? "En cours d'arrêt" : 'Clôturé')}
                                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold cursor-pointer ${
                                        a.joursArret > 30
                                          ? 'bg-red-600 text-white'
                                          : a.joursArret > 0
                                          ? 'bg-slate-100 text-slate-700 hover:bg-amber-50'
                                          : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                                      }`}
                                      title="Cliquez pour passer en En cours d'arrêt ou Clôturé"
                                    >
                                      {a.joursArret > 30 && <AlertTriangle className="h-3 w-3" />}
                                      {a.joursArret > 0 ? `${a.joursArret} j` : '0 · Suivre'}
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusStyle(
                                    a.enqueteStatut,
                                    a.isPurple
                                  )}`}
                                >
                                  {a.enqueteStatut || '—'}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ONGLET PLAN D'ACTION QSE */}
            {activeTab === 'pa_qse' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={paSearch}
                      onChange={(e) => setPaSearch(e.target.value)}
                      placeholder="Rechercher une action, un chantier, une origine..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs font-medium focus:border-[#0097D7] focus:bg-white focus:outline-none"
                    />
                    {paSearch && (
                      <button
                        type="button"
                        onClick={() => setPaSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 text-slate-500">
                    <Filter className="h-3.5 w-3.5" />
                  </div>

                  <CustomSelect
                    value={paStateFilter}
                    onChange={(v) => setPaStateFilter(v as any)}
                    options={[
                      { value: 'open', label: `En cours (${openPaCount})`, dotColor: '#f59e0b' },
                      { value: 'closed', label: 'Clôturées', dotColor: '#10b981' },
                      { value: 'all', label: `Toutes (${data.paItems.length})` },
                    ]}
                  />

                  <CustomSelect
                    value={paDomaineFilter}
                    onChange={setPaDomaineFilter}
                    options={[
                      { value: 'ALL', label: 'Tous domaines' },
                      { value: 'Qualité', label: 'Qualité', dotColor: '#f59e0b' },
                      { value: 'Sécurité', label: 'Sécurité', dotColor: '#9333ea' },
                      { value: 'Environnement', label: 'Environnement', dotColor: '#3b82f6' },
                    ]}
                  />

                  <CustomSelect
                    value={paPiloteFilter}
                    onChange={setPaPiloteFilter}
                    options={[
                      { value: 'ALL', label: 'Tous pilotes' },
                      ...pilotesList.map((pil) => ({ value: pil, label: pil })),
                    ]}
                  />

                  <button
                    type="button"
                    onClick={() => setCreatePaOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Nouvelle action</span>
                  </button>
                </div>

                <PaQseTable
                  items={filteredPa}
                  updatingId={updatingId}
                  onStatusChange={handleStatusChange}
                  onSubitemMutated={(parentId, updater) => {
                    setData((prev) =>
                      prev
                        ? {
                            ...prev,
                            paItems: prev.paItems.map((it) =>
                              it.id === parentId ? { ...it, subitems: updater(it.subitems || []) } : it
                            ),
                            visitesAnimatricesActions: prev.visitesAnimatricesActions.map((it) =>
                              it.id === parentId ? { ...it, subitems: updater(it.subitems || []) } : it
                            ),
                            animatricesActions: prev.animatricesActions.map((it) =>
                              it.id === parentId ? { ...it, subitems: updater(it.subitems || []) } : it
                            ),
                          }
                        : prev
                    );
                  }}
                  onItemUpdated={(itemId, patch) => {
                    const applyPatch = (list: PaQseItem[]) =>
                      list.map((it) => (it.id === itemId ? { ...it, ...patch } : it));
                    setData((prev) =>
                      prev
                        ? {
                            ...prev,
                            paItems: applyPatch(prev.paItems),
                            visitesAnimatricesActions: applyPatch(prev.visitesAnimatricesActions),
                            animatricesActions: applyPatch(prev.animatricesActions),
                          }
                        : prev
                    );
                  }}
                  onItemArchived={(itemId) => {
                    const removeIt = (list: PaQseItem[]) => list.filter((it) => it.id !== itemId);
                    setData((prev) =>
                      prev
                        ? {
                            ...prev,
                            paItems: removeIt(prev.paItems),
                            visitesAnimatricesActions: removeIt(prev.visitesAnimatricesActions),
                            animatricesActions: removeIt(prev.animatricesActions),
                          }
                        : prev
                    );
                  }}
                />
              </div>
            )}

            {/* ONGLET INDICATEURS QHSE (11 graphiques complets) */}
            {activeTab === 'indicateurs' && (
              <IndicateursQhseSection
                accidents={data.accidents}
                paItems={data.paItems}
                onSelectAccident={(a) => setSelectedAt(a)}
              />
            )}

            {/* ONGLET PLANS DE PRÉVENTION (PDP) */}
            {activeTab === 'pdp' && <PdpSection />}

            {/* ONGLET TROUSSES DE SECOURS & QR CODES */}
            {activeTab === 'trousses' && <TroussesSection />}
          </>
        ) : null}
      </main>

      {/* Modales intelligentes de déclaration / modification AT/MP et création PA QSE */}
      <CreateAtModal
        open={createAtOpen || Boolean(selectedAt)}
        editAccident={selectedAt}
        onOpenMonday={(itemId) => openMondayItem(itemId, BOARD_AT_ID)}
        nextNumero={String(
          (data?.accidents || []).reduce((max, a) => {
            const n = parseInt(a.numero, 10);
            return Number.isFinite(n) && n > max ? n : max;
          }, data?.accidents.length || 0) + 1
        )}
        onClose={() => {
          setCreateAtOpen(false);
          setSelectedAt(null);
        }}
        onCreated={() => void loadData(true)}
      />
      <CreatePaQseModal
        open={createPaOpen}
        onClose={() => setCreatePaOpen(false)}
        onCreated={() => void loadData(true)}
      />

      {/* Modale rapide de gestion / clôture d'un arrêt de travail */}
      {arretModalAt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => setArretModalAt(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div
              className="flex items-center justify-between px-5 py-4 text-white"
              style={{ background: 'linear-gradient(135deg, #0B2D48 0%, #0F766E 100%)' }}
            >
              <div>
                <h3 className="text-sm font-extrabold">Suivi d&apos;arrêt de travail</h3>
                <p className="text-[11px] text-white/80">
                  {arretModalAt.salarie || 'Salarié'} · {arretModalAt.type} du {fmtDate(arretModalAt.date)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArretModalAt(null)}
                className="rounded-lg p-1.5 bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Statut de l&apos;arrêt</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { val: "En cours d'arrêt" as const, label: 'En cours', cls: 'border-amber-500 bg-amber-50 text-amber-900' },
                      { val: 'Clôturé' as const, label: 'Clôturé', cls: 'border-emerald-500 bg-emerald-50 text-emerald-800' },
                      { val: 'Sans arrêt' as const, label: 'Sans arrêt', cls: 'border-slate-500 bg-slate-100 text-slate-800' },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setArretStatutDraft(opt.val)}
                      className={`rounded-xl border py-2.5 font-extrabold cursor-pointer ${
                        arretStatutDraft === opt.val ? opt.cls : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {arretStatutDraft === "En cours d'arrêt" && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-[11.5px] text-amber-900 font-semibold">
                  En mode <strong>En cours d&apos;arrêt</strong>, le nombre de jours est calculé automatiquement chaque jour depuis le{' '}
                  <strong>{fmtDate(arretModalAt.date)}</strong>.
                </div>
              )}

              {arretStatutDraft === 'Clôturé' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Date de reprise / fin</label>
                    <input
                      type="date"
                      value={arretDateFinDraft}
                      onChange={(e) => {
                        setArretDateFinDraft(e.target.value);
                        setArretDaysDraft('');
                      }}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Jours d&apos;arrêt (auto si vide)</label>
                    <input
                      type="number"
                      min={0}
                      placeholder="Auto"
                      value={arretDaysDraft}
                      onChange={(e) => setArretDaysDraft(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-extrabold"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setArretModalAt(null)}
                  disabled={savingArret}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveArretModal()}
                  disabled={savingArret}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-4 py-2 font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-50 cursor-pointer"
                >
                  {savingArret ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>Enregistrer</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const SUBITEM_PILOTES = [
  'Fiona',
  'Emilie',
  'Natacha',
  'Ketty',
  'Animatrices',
  'Laurent',
  'Stéphanie',
  'François',
  'CSE',
];

function subitemStatusStyle(st: string) {
  const s = st.toLowerCase();
  if (s === 'fait') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (s.includes('cours')) return 'bg-amber-50 text-amber-800 border-amber-200';
  if (s.includes('bloqu')) return 'bg-red-50 text-red-700 border-red-200';
  if (s.includes('attente')) return 'bg-sky-50 text-sky-700 border-sky-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function PaQseTable({
  items,
  updatingId,
  onStatusChange,
  onSubitemMutated,
  onItemUpdated,
  onItemArchived,
  highlightPurple = false,
}: {
  items: PaQseItem[];
  updatingId: string | null;
  onStatusChange: (item: PaQseItem, nextLabel: string) => void;
  onSubitemMutated?: (parentId: string, updater: (prev: PaQseSubitem[]) => PaQseSubitem[]) => void;
  onItemUpdated?: (itemId: string, patch: Partial<PaQseItem>) => void;
  onItemArchived?: (itemId: string) => void;
  highlightPurple?: boolean;
}) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [newSubName, setNewSubName] = useState<Record<string, string>>({});
  const [newSubPilote, setNewSubPilote] = useState<Record<string, string>>({});
  const [newSubStatut, setNewSubStatut] = useState<Record<string, string>>({});
  const [savingSubFor, setSavingSubFor] = useState<string | null>(null);
  const [updatingSubId, setUpdatingSubId] = useState<string | null>(null);

  // Édition & archivage sous-élément
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editSubName, setEditSubName] = useState('');
  const [editSubPilote, setEditSubPilote] = useState('');
  const [confirmArchiveSubId, setConfirmArchiveSubId] = useState<string | null>(null);

  // Édition & archivage élément parent PA QSE
  const [editingParent, setEditingParent] = useState<PaQseItem | null>(null);
  const [editParentName, setEditParentName] = useState('');
  const [editParentPilote, setEditParentPilote] = useState('');
  const [editParentPriorite, setEditParentPriorite] = useState('');
  const [editParentDomaine, setEditParentDomaine] = useState('');
  const [editParentComm, setEditParentComm] = useState('');
  const [savingParent, setSavingParent] = useState(false);
  const [confirmArchiveParentId, setConfirmArchiveParentId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const openEditParent = (p: PaQseItem) => {
    setEditingParent(p);
    setEditParentName(p.name);
    setEditParentPilote(p.pilote);
    setEditParentPriorite(p.priorite);
    setEditParentDomaine(p.domaine);
    setEditParentComm(p.commentaires);
  };

  const handleSaveParent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingParent || !editParentName.trim()) return;
    setSavingParent(true);
    try {
      await updatePaQseItem(editingParent.id, {
        name: editParentName.trim(),
        pilote: editParentPilote,
        priorite: editParentPriorite,
        domaine: editParentDomaine,
        commentaires: editParentComm,
      });
      onItemUpdated?.(editingParent.id, {
        name: editParentName.trim(),
        pilote: editParentPilote,
        priorite: editParentPriorite,
        domaine: editParentDomaine,
        commentaires: editParentComm,
      });
      toast.success('Action modifiée sur Monday !');
      setEditingParent(null);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la modification.');
    } finally {
      setSavingParent(false);
    }
  };

  const handleArchiveParent = async (p: PaQseItem) => {
    setArchivingId(p.id);
    try {
      await archivePaQseItem(p.id);
      onItemArchived?.(p.id);
      setConfirmArchiveParentId(null);
      toast.success(`Action « ${p.name} » archivée (récupérable dans les archives Monday).`);
    } catch (err: any) {
      toast.error(err?.message || 'Impossible d’archiver cette action.');
    } finally {
      setArchivingId(null);
    }
  };

  const handleSaveSubEdit = async (parentId: string, sub: PaQseSubitem) => {
    if (!editSubName.trim()) return;
    setUpdatingSubId(sub.id);
    try {
      await updatePaQseSubitem(sub.id, { name: editSubName.trim(), pilote: editSubPilote });
      onSubitemMutated?.(parentId, (prev) =>
        prev.map((s) => (s.id === sub.id ? { ...s, name: editSubName.trim(), pilote: editSubPilote } : s))
      );
      setEditingSubId(null);
      toast.success('Sous-élément modifié !');
    } catch (err: any) {
      toast.error(err?.message || 'Impossible de modifier le sous-élément.');
    } finally {
      setUpdatingSubId(null);
    }
  };

  const handleArchiveSub = async (parentId: string, sub: PaQseSubitem) => {
    setUpdatingSubId(sub.id);
    try {
      await archivePaQseItem(sub.id);
      onSubitemMutated?.(parentId, (prev) => prev.filter((s) => s.id !== sub.id));
      setConfirmArchiveSubId(null);
      toast.success(`Sous-élément « ${sub.name} » archivé.`);
    } catch (err: any) {
      toast.error(err?.message || 'Impossible d’archiver ce sous-élément.');
    } finally {
      setUpdatingSubId(null);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAddSubitem = async (parent: PaQseItem) => {
    const name = (newSubName[parent.id] || '').trim();
    if (!name) return;
    setSavingSubFor(parent.id);
    try {
      const pilote = newSubPilote[parent.id] || '';
      const statut = newSubStatut[parent.id] || 'En attente';
      const created = await createPaQseSubitem(parent.id, name, pilote, statut);
      onSubitemMutated?.(parent.id, (prev) => [...prev, created]);
      setNewSubName((prev) => ({ ...prev, [parent.id]: '' }));
      toast.success(`Sous-élément « ${created.name} » ajouté !`);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la création du sous-élément.');
    } finally {
      setSavingSubFor(null);
    }
  };

  const handleSubStatusChange = async (parentId: string, sub: PaQseSubitem, nextLabel: string) => {
    setUpdatingSubId(sub.id);
    try {
      await updatePaQseSubitemStatus(sub.id, nextLabel);
      onSubitemMutated?.(parentId, (prev) =>
        prev.map((s) => (s.id === sub.id ? { ...s, statut: nextLabel } : s))
      );
      toast.success(`Statut mis à jour : ${nextLabel}`);
    } catch (err: any) {
      toast.error(err?.message || 'Impossible de modifier le statut du sous-élément.');
    } finally {
      setUpdatingSubId(null);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3">Action / Description</th>
              <th className="px-4 py-3">Chantier &amp; Origine</th>
              <th className="px-4 py-3">Pilote</th>
              <th className="px-4 py-3">Priorité</th>
              <th className="px-4 py-3">Statut</th>
              <th className="px-4 py-3 text-right">Monday</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  Aucune action trouvée.
                </td>
              </tr>
            ) : (
              items.map((p) => {
                // VIOLET UNIQUEMENT tant que le nouveau point animatrice/terrain n'est pas encore passé en En cours / Fait / Bloqué
                const isNewPurple = p.isNewAnimatricePoint;
                const subs = p.subitems || [];
                const isExpanded = Boolean(expandedIds[p.id]);
                const doneCount = subs.filter((s) => s.statut.toLowerCase() === 'fait').length;
                const inProgressCount = subs.filter((s) => s.statut.toLowerCase().includes('cours')).length;
                return (
                  <Fragment key={p.id}>
                    <tr
                      className={`transition-colors ${
                        isNewPurple
                          ? highlightPurple
                            ? 'bg-purple-100/75 hover:bg-purple-100 border-l-4 border-l-purple-600'
                            : 'bg-purple-50/90 hover:bg-purple-100/75 border-l-4 border-l-purple-600'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-3 max-w-md">
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => toggleExpand(p.id)}
                            title={isExpanded ? 'Replier les sous-éléments' : 'Voir / ajouter des sous-éléments'}
                            className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
                          >
                            {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          </button>
                          {isNewPurple && (
                            <span
                              className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-purple-600 ring-2 ring-purple-200"
                              title="Nouveau point animatrice non encore pris en charge"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => toggleExpand(p.id)}
                                className={`text-left font-bold hover:text-[#0097D7] cursor-pointer ${
                                  isNewPurple ? 'text-purple-950' : 'text-slate-900'
                                }`}
                              >
                                {p.name}
                              </button>
                              {isNewPurple && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-purple-600 px-2 py-0.5 text-[9.5px] font-extrabold text-white">
                                  Nouveau · Animatrice
                                </span>
                              )}
                              {subs.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(p.id)}
                                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-sky-100 hover:text-sky-800 cursor-pointer"
                                >
                                  <span>{subs.length} sous-él.</span>
                                  {doneCount > 0 && <span className="text-emerald-600">({doneCount}/{subs.length} fait)</span>}
                                </button>
                              )}
                            </div>
                            {subs.length > 0 && (
                              <div className="mt-1.5 flex h-1.5 w-32 overflow-hidden rounded-full bg-slate-200">
                                {doneCount > 0 && (
                                  <div
                                    className="bg-emerald-500"
                                    style={{ width: `${(doneCount / subs.length) * 100}%` }}
                                  />
                                )}
                                {inProgressCount > 0 && (
                                  <div
                                    className="bg-amber-400"
                                    style={{ width: `${(inProgressCount / subs.length) * 100}%` }}
                                  />
                                )}
                              </div>
                            )}
                            {p.commentaires && (
                              <p className="mt-1 text-[11px] text-slate-500 line-clamp-2">{p.commentaires}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800">{p.chantier || '—'}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          {p.origine && (
                            <span
                              className={`rounded px-1.5 py-0.2 text-[10px] font-bold ${
                                p.isVisiteAnimatrice
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {p.origine}
                            </span>
                          )}
                          {p.domaine && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.2 text-[10px] font-semibold text-sky-700">
                              {p.domaine}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-700">{p.pilote || '—'}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {p.priorite ? (
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${priorityStyle(p.priorite)}`}>
                            {p.priorite}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <CustomSelect
                            variant="pill"
                            value={p.statut || ''}
                            disabled={updatingId === p.id}
                            placeholder={isNewPurple ? 'Nouveau (À voir)' : '—'}
                            pillClassName={statusStyle(p.statut, isNewPurple)}
                            onChange={(val) => {
                              if (val) void onStatusChange(p, val);
                            }}
                            options={[
                              { value: 'En cours', label: 'En cours', dotColor: '#f59e0b' },
                              { value: 'Fait', label: 'Fait', dotColor: '#10b981' },
                              { value: 'Bloqué', label: 'Bloqué', dotColor: '#ef4444' },
                            ]}
                          />
                          {isNewPurple && (
                            <button
                              type="button"
                              disabled={updatingId === p.id}
                              onClick={() => void onStatusChange(p, 'En cours')}
                              title="Prendre en charge (passe en En cours et retire le violet)"
                              className="rounded-lg bg-purple-600 px-2 py-1 text-[10px] font-extrabold text-white hover:bg-purple-700 cursor-pointer"
                            >
                              Vu → En cours
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Modifier cette action"
                            onClick={() => openEditParent(p)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {confirmArchiveParentId === p.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={archivingId === p.id}
                                onClick={() => void handleArchiveParent(p)}
                                className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-red-700 cursor-pointer"
                              >
                                {archivingId === p.id ? '…' : 'Archiver'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmArchiveParentId(null)}
                                className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-semibold text-slate-600 cursor-pointer"
                              >
                                Non
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              title="Archiver cette action"
                              onClick={() => setConfirmArchiveParentId(p.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Ouvrir dans Monday"
                            onClick={() => openMondayItem(p.id, BOARD_PA_QSE_ID)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={6} className="px-6 py-3">
                          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                                Sous-éléments ({subs.length})
                              </span>
                            </div>

                            {subs.length === 0 ? (
                              <p className="text-[11px] text-slate-400 italic">
                                Aucun sous-élément pour cette action.
                              </p>
                            ) : (
                              <div className="divide-y divide-slate-100">
                                {subs.map((sub) => {
                                  const isEditingSub = editingSubId === sub.id;
                                  return (
                                    <div
                                      key={sub.id}
                                      className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                                    >
                                      {isEditingSub ? (
                                        <div className="flex flex-wrap items-center gap-2 flex-1">
                                          <input
                                            type="text"
                                            value={editSubName}
                                            onChange={(e) => setEditSubName(e.target.value)}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') {
                                                e.preventDefault();
                                                void handleSaveSubEdit(p.id, sub);
                                              }
                                              if (e.key === 'Escape') setEditingSubId(null);
                                            }}
                                            className="flex-1 min-w-[180px] rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs focus:outline-none"
                                          />
                                          <CustomSelect
                                            value={editSubPilote}
                                            onChange={setEditSubPilote}
                                            placeholder="Pilote"
                                            options={[
                                              { value: '', label: 'Sans pilote' },
                                              ...SUBITEM_PILOTES.map((pil) => ({ value: pil, label: pil })),
                                            ]}
                                          />
                                          <button
                                            type="button"
                                            disabled={updatingSubId === sub.id}
                                            onClick={() => void handleSaveSubEdit(p.id, sub)}
                                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                            title="Enregistrer"
                                          >
                                            <Check className="h-3.5 w-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setEditingSubId(null)}
                                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 cursor-pointer"
                                            title="Annuler"
                                          >
                                            <X className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      ) : (
                                        <>
                                          <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <span className="h-1.5 w-1.5 rounded-full bg-sky-500 shrink-0" />
                                            <span className="font-semibold text-slate-800">{sub.name}</span>
                                          </div>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            {sub.pilote && (
                                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                                {sub.pilote}
                                              </span>
                                            )}
                                            <CustomSelect
                                              variant="pill"
                                              value={sub.statut || ''}
                                              disabled={updatingSubId === sub.id}
                                              placeholder="Statut"
                                              pillClassName={subitemStatusStyle(sub.statut)}
                                              onChange={(val) => {
                                                if (val) void handleSubStatusChange(p.id, sub, val);
                                              }}
                                              options={[
                                                { value: 'En attente', label: 'En attente', dotColor: '#38bdf8' },
                                                { value: 'En cours', label: 'En cours', dotColor: '#f59e0b' },
                                                { value: 'Fait', label: 'Fait', dotColor: '#10b981' },
                                                { value: 'Bloqué', label: 'Bloqué', dotColor: '#ef4444' },
                                              ]}
                                            />
                                            <button
                                              type="button"
                                              title="Modifier le sous-élément"
                                              onClick={() => {
                                                setEditingSubId(sub.id);
                                                setEditSubName(sub.name);
                                                setEditSubPilote(sub.pilote || '');
                                                setConfirmArchiveSubId(null);
                                              }}
                                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
                                            >
                                              <Pencil className="h-3 w-3" />
                                            </button>
                                            {confirmArchiveSubId === sub.id ? (
                                              <div className="inline-flex items-center gap-1">
                                                <button
                                                  type="button"
                                                  disabled={updatingSubId === sub.id}
                                                  onClick={() => void handleArchiveSub(p.id, sub)}
                                                  className="rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-red-700 cursor-pointer"
                                                >
                                                  Oui
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => setConfirmArchiveSubId(null)}
                                                  className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 cursor-pointer"
                                                >
                                                  Non
                                                </button>
                                              </div>
                                            ) : (
                                              <button
                                                type="button"
                                                title="Archiver ce sous-élément"
                                                onClick={() => setConfirmArchiveSubId(sub.id)}
                                                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                              >
                                                <Trash2 className="h-3 w-3" />
                                              </button>
                                            )}
                                          </div>
                                        </>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Formulaire d'ajout de sous-élément */}
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                              <input
                                type="text"
                                value={newSubName[p.id] || ''}
                                onChange={(e) =>
                                  setNewSubName((prev) => ({ ...prev, [p.id]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleAddSubitem(p);
                                  }
                                }}
                                placeholder="+ Ajouter un sous-élément..."
                                className="flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs focus:border-[#0097D7] focus:bg-white focus:outline-none"
                              />
                              <CustomSelect
                                value={newSubPilote[p.id] || ''}
                                onChange={(v) => setNewSubPilote((prev) => ({ ...prev, [p.id]: v }))}
                                placeholder="Pilote"
                                options={[
                                  { value: '', label: 'Sans pilote' },
                                  ...SUBITEM_PILOTES.map((pil) => ({ value: pil, label: pil })),
                                ]}
                              />
                              <CustomSelect
                                value={newSubStatut[p.id] || 'En attente'}
                                onChange={(v) => setNewSubStatut((prev) => ({ ...prev, [p.id]: v }))}
                                options={[
                                  { value: 'En attente', label: 'En attente', dotColor: '#38bdf8' },
                                  { value: 'En cours', label: 'En cours', dotColor: '#f59e0b' },
                                  { value: 'Fait', label: 'Fait', dotColor: '#10b981' },
                                  { value: 'Bloqué', label: 'Bloqué', dotColor: '#ef4444' },
                                ]}
                              />
                              <button
                                type="button"
                                disabled={savingSubFor === p.id || !(newSubName[p.id] || '').trim()}
                                onClick={() => void handleAddSubitem(p)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#0B2D48] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-40 cursor-pointer"
                              >
                                {savingSubFor === p.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Plus className="h-3.5 w-3.5" />
                                )}
                                <span>Ajouter</span>
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modale d'édition d'une action PA QSE */}
      {editingParent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
          onClick={() => setEditingParent(null)}
        >
          <form
            onSubmit={handleSaveParent}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-[#0B2D48]">Modifier l&apos;action PA QSE</h3>
              <button
                type="button"
                onClick={() => setEditingParent(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Description / Action *</label>
                <input
                  type="text"
                  required
                  value={editParentName}
                  onChange={(e) => setEditParentName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium focus:border-[#0097D7] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Pilote</label>
                  <CustomSelect
                    value={editParentPilote}
                    onChange={setEditParentPilote}
                    placeholder="Pilote"
                    options={[
                      { value: '', label: 'Sans pilote' },
                      ...SUBITEM_PILOTES.map((pil) => ({ value: pil, label: pil })),
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Priorité</label>
                  <CustomSelect
                    value={editParentPriorite}
                    onChange={setEditParentPriorite}
                    placeholder="Priorité"
                    options={[
                      { value: '', label: '—' },
                      { value: 'URGENT ⚠️', label: 'URGENT ⚠️', dotColor: '#ef4444' },
                      { value: 'HAUTE', label: 'HAUTE', dotColor: '#9333ea' },
                      { value: 'MOYEN TERME', label: 'MOYEN TERME', dotColor: '#3b82f6' },
                      { value: 'LONG TERME', label: 'LONG TERME', dotColor: '#06b6d4' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Domaine</label>
                  <CustomSelect
                    value={editParentDomaine}
                    onChange={setEditParentDomaine}
                    placeholder="Domaine"
                    options={[
                      { value: '', label: '—' },
                      { value: 'Sécurité', label: 'Sécurité', dotColor: '#9333ea' },
                      { value: 'Qualité', label: 'Qualité', dotColor: '#f59e0b' },
                      { value: 'Environnement', label: 'Environnement', dotColor: '#3b82f6' },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Commentaires</label>
                <textarea
                  rows={3}
                  value={editParentComm}
                  onChange={(e) => setEditParentComm(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium focus:border-[#0097D7] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setEditingParent(null)}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingParent || !editParentName.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-40 cursor-pointer"
              >
                {savingParent ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>Enregistrer</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
