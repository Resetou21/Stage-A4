import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ExternalLink, Loader2, Search, X } from 'lucide-react';
import { monday } from '@api/mondayApi';
import {
  BOARD_AT_ID,
  BOARD_PA_QSE_ID,
  type AccidentItem,
  type PaQseItem,
} from '@generated/server/qhse';
import {
  BOARD_CHANTIERS_ID,
  fetchPdpChantiers,
  type PdpChantierItem,
} from '@generated/server/pdp';

const PALETTE = [
  '#3b82f6', // blue
  '#f59e0b', // amber
  '#9333ea', // purple
  '#ef4444', // red
  '#10b981', // emerald
  '#06b6d4', // cyan
  '#f97316', // orange
  '#ec4899', // pink
  '#6366f1', // indigo
  '#14b8a6', // teal
  '#84cc16', // lime
  '#64748b', // slate
];

const MONTHS_SHORT = ['Janv', 'Fév', 'Mars', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'];

const AT_TYPE_COLORS: Record<string, string> = {
  ATAA: '#3b82f6',
  'SOIN BENIN': '#10b981',
  ATSA: '#9333ea',
  ATJ: '#f59e0b',
  "PRESQU'AT": '#ef4444',
};

type DrilldownState =
  | {
      kind: 'pa';
      title: string;
      subtitle: string;
      accent?: string;
      items: PaQseItem[];
    }
  | {
      kind: 'accident';
      title: string;
      subtitle: string;
      accent?: string;
      items: AccidentItem[];
    }
  | {
      kind: 'pdp';
      title: string;
      subtitle: string;
      accent?: string;
      items: PdpChantierItem[];
    };

function fmtDateFr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function openMondayCard(itemId: string, boardId: string) {
  try {
    monday.execute('openItemCard', { itemId: Number(itemId) });
  } catch {
    window.open(`https://groupefacility.monday.com/boards/${boardId}/pulses/${itemId}`, '_blank', 'noopener,noreferrer');
  }
}

function groupCounts(values: string[], ignoreEmpty = true): Array<{ name: string; value: number; pct: number }> {
  const map = new Map<string, number>();
  let total = 0;
  for (const raw of values) {
    const k = (raw || '').trim();
    if (!k && ignoreEmpty) continue;
    const key = k || 'Non renseigné';
    map.set(key, (map.get(key) || 0) + 1);
    total++;
  }
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({
      name,
      value,
      pct: total > 0 ? Math.round((value / total) * 1000) / 10 : 0,
    }));
}

function DonutCard({
  title,
  data,
  colorMap,
  onSelectCategory,
  onSelectAll,
}: {
  title: string;
  data: Array<{ name: string; value: number; pct: number }>;
  colorMap?: Record<string, string>;
  onSelectCategory?: (name: string, color: string) => void;
  onSelectAll?: () => void;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-xs font-extrabold text-[#0B2D48]">{title}</h3>
        <button
          type="button"
          onClick={onSelectAll}
          disabled={!onSelectAll || total === 0}
          title="Afficher tous les dossiers de ce graphique"
          className="rounded-full bg-slate-100 hover:bg-[#E8F4FA] hover:text-[#0B2D48] px-2 py-0.5 text-[11px] font-extrabold text-slate-600 tabular-nums transition-colors cursor-pointer disabled:cursor-default"
        >
          {total}
        </button>
      </div>
      {data.length === 0 ? (
        <p className="py-12 text-center text-xs text-slate-400">Aucune donnée</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 flex-1">
          <div className="sm:col-span-6 h-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  startAngle={90}
                  endAngle={-270}
                  innerRadius={40}
                  outerRadius={68}
                  paddingAngle={1.5}
                  className="cursor-pointer outline-none"
                  onClick={(_entry: any, idx: number) => {
                    const item = data[idx];
                    if (item && onSelectCategory) {
                      const col = colorMap?.[item.name.toUpperCase()] || PALETTE[idx % PALETTE.length];
                      onSelectCategory(item.name, col);
                    }
                  }}
                >
                  {data.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={colorMap?.[entry.name.toUpperCase()] || PALETTE[idx % PALETTE.length]}
                      className="cursor-pointer hover:opacity-85 transition-opacity"
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: any, name: any) => [`${v} (${data.find((d) => d.name === name)?.pct ?? 0}%) — Cliquer`, name]}
                  contentStyle={{ fontSize: 11, borderRadius: 10 }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="sm:col-span-6 space-y-0.5">
            {data.map((d, idx) => {
              const col = colorMap?.[d.name.toUpperCase()] || PALETTE[idx % PALETTE.length];
              return (
                <button
                  key={d.name}
                  type="button"
                  onClick={() => onSelectCategory?.(d.name, col)}
                  title={`Voir les ${d.value} dossier(s) « ${d.name} »`}
                  className="w-full flex items-center justify-between gap-2 text-[11px] rounded-lg px-1.5 py-1 hover:bg-slate-50 transition-colors cursor-pointer text-left group"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: col }} />
                    <span className="truncate font-medium text-slate-700 group-hover:text-[#0B2D48] group-hover:font-bold" title={d.name}>
                      {d.name}
                    </span>
                  </span>
                  <span className="shrink-0 font-bold text-slate-900 tabular-nums">
                    {d.value} <span className="text-slate-400 font-normal">({d.pct}%)</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function StackedSingleBarCard({
  title,
  data,
  onSelectCategory,
  onSelectAll,
}: {
  title: string;
  data: Array<{ name: string; value: number; pct: number }>;
  onSelectCategory?: (name: string, color: string) => void;
  onSelectAll?: () => void;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-extrabold text-[#0B2D48]">{title}</h3>
          <button
            type="button"
            onClick={onSelectAll}
            disabled={!onSelectAll || total === 0}
            title="Voir toutes les actions de ce graphique"
            className="rounded-full bg-slate-100 hover:bg-[#E8F4FA] px-2 py-0.5 text-[11px] font-extrabold text-[#0B2D48] tabular-nums transition-colors cursor-pointer disabled:cursor-default"
          >
            {total}
          </button>
        </div>

        {/* Barre empilée horizontale cliquable */}
        <div className="flex h-7 w-full overflow-hidden rounded-lg bg-slate-100 mb-3">
          {data.map((d, idx) => {
            const col = PALETTE[idx % PALETTE.length];
            return (
              <button
                key={d.name}
                type="button"
                onClick={() => onSelectCategory?.(d.name, col)}
                title={`${d.name} : ${d.value} (${d.pct}%) — Cliquer pour voir les lignes`}
                style={{
                  width: `${Math.max(2, d.pct)}%`,
                  backgroundColor: col,
                }}
                className="flex items-center justify-center text-[10px] font-extrabold text-white transition-opacity hover:opacity-85 cursor-pointer"
              >
                {d.pct >= 12 ? d.value : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Légende détaillée cliquable */}
      <div className="space-y-0.5">
        {data.map((d, idx) => {
          const col = PALETTE[idx % PALETTE.length];
          return (
            <button
              key={d.name}
              type="button"
              onClick={() => onSelectCategory?.(d.name, col)}
              title={`Voir les ${d.value} action(s) « ${d.name} »`}
              className="w-full flex items-center justify-between text-[11px] rounded-lg px-1.5 py-1 hover:bg-slate-50 transition-colors cursor-pointer text-left group"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: col }} />
                <span className="truncate font-medium text-slate-700 group-hover:text-[#0B2D48] group-hover:font-bold">
                  {d.name}
                </span>
              </span>
              <span className="shrink-0 font-bold text-slate-900 tabular-nums">
                {d.value} <span className="text-slate-400 font-normal">({d.pct}%)</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BatteryCard({
  title,
  doneCount,
  inProgressCount,
  emptyCount,
  doneLabel = 'Fait',
  inProgressLabel = 'En cours',
  emptyLabel = 'Non défini',
  onSelectBucket,
}: {
  title: string;
  doneCount: number;
  inProgressCount: number;
  emptyCount: number;
  doneLabel?: string;
  inProgressLabel?: string;
  emptyLabel?: string;
  onSelectBucket?: (bucket: 'done' | 'prog' | 'empty' | 'all') => void;
}) {
  const total = Math.max(1, doneCount + inProgressCount + emptyCount);
  const donePct = Math.round((doneCount / total) * 1000) / 10;
  const progPct = Math.round((inProgressCount / total) * 1000) / 10;
  const empPct = Math.max(0, 100 - donePct - progPct);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between mb-2 gap-2">
        <h3 className="text-xs font-extrabold text-[#0B2D48]">{title}</h3>
        <button
          type="button"
          onClick={() => onSelectBucket?.('all')}
          title="Afficher tous les éléments"
          className="text-xs font-extrabold text-emerald-600 hover:underline tabular-nums cursor-pointer"
        >
          {donePct}% {doneLabel}
        </button>
      </div>
      <div className="flex h-7 w-full overflow-hidden rounded-lg bg-slate-100">
        {donePct > 0 && (
          <button
            type="button"
            onClick={() => onSelectBucket?.('done')}
            style={{ width: `${donePct}%` }}
            className="bg-emerald-500 hover:bg-emerald-600 flex items-center justify-center text-[10px] font-bold text-white transition-colors cursor-pointer"
            title={`${doneLabel} : ${doneCount} — Cliquer pour voir`}
          >
            {donePct >= 14 ? doneCount : ''}
          </button>
        )}
        {progPct > 0 && (
          <button
            type="button"
            onClick={() => onSelectBucket?.('prog')}
            style={{ width: `${progPct}%` }}
            className="bg-amber-400 hover:bg-amber-500 flex items-center justify-center text-[10px] font-bold text-white transition-colors cursor-pointer"
            title={`${inProgressLabel} : ${inProgressCount} — Cliquer pour voir`}
          >
            {progPct >= 14 ? inProgressCount : ''}
          </button>
        )}
        {empPct > 0 && (
          <button
            type="button"
            onClick={() => onSelectBucket?.('empty')}
            style={{ width: `${empPct}%` }}
            className="bg-slate-300 hover:bg-slate-400 flex items-center justify-center text-[10px] font-bold text-slate-700 transition-colors cursor-pointer"
            title={`${emptyLabel} : ${emptyCount} — Cliquer pour voir`}
          >
            {empPct >= 14 ? emptyCount : ''}
          </button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
        <button
          type="button"
          onClick={() => onSelectBucket?.('done')}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-emerald-50 hover:text-emerald-800 transition-colors cursor-pointer"
        >
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> {doneLabel} ({doneCount})
        </button>
        <button
          type="button"
          onClick={() => onSelectBucket?.('prog')}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-amber-50 hover:text-amber-800 transition-colors cursor-pointer"
        >
          <span className="h-2 w-2 rounded-full bg-amber-400" /> {inProgressLabel} ({inProgressCount})
        </button>
        {emptyCount > 0 && (
          <button
            type="button"
            onClick={() => onSelectBucket?.('empty')}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <span className="h-2 w-2 rounded-full bg-slate-300" /> {emptyLabel} ({emptyCount})
          </button>
        )}
      </div>
    </div>
  );
}

export default function IndicateursQhseSection({
  accidents,
  paItems,
  onSelectAccident,
}: {
  accidents: AccidentItem[];
  paItems: PaQseItem[];
  onSelectAccident?: (a: AccidentItem) => void;
}) {
  const [pdpItems, setPdpItems] = useState<PdpChantierItem[]>([]);
  const [loadingPdp, setLoadingPdp] = useState(true);
  const [drilldown, setDrilldown] = useState<DrilldownState | null>(null);
  const [modalSearch, setModalSearch] = useState('');
  const [paScope, setPaScope] = useState<'year' | 'all'>('year');
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    fetchPdpChantiers(false)
      .then((list) => setPdpItems(list))
      .catch(() => setPdpItems([]))
      .finally(() => setLoadingPdp(false));
  }, []);

  const openDrilldown = (next: DrilldownState) => {
    setModalSearch('');
    setDrilldown(next);
  };

  const paYearItems = useMemo(
    () => paItems.filter((p) => p.date && p.date.startsWith(String(currentYear))),
    [paItems, currentYear]
  );
  const scopedPaItems = paScope === 'year' ? paYearItems : paItems;

  // 1-3 : Sujets PA QSE par domaines / origine / pilotes (aligné sur 2026 comme Monday par défaut)
  const paByDomaine = useMemo(() => groupCounts(scopedPaItems.map((p) => p.domaine)), [scopedPaItems]);
  const paByOrigine = useMemo(() => groupCounts(scopedPaItems.map((p) => p.origine)), [scopedPaItems]);
  const paByPilote = useMemo(() => groupCounts(scopedPaItems.map((p) => p.pilote)), [scopedPaItems]);

  // 4 : Plan d'actions par mois (année courante)
  const paByMonth = useMemo(() => {
    const counts = Array(12).fill(0);
    for (const p of paItems) {
      if (p.date && p.date.startsWith(String(currentYear))) {
        const m = parseInt(p.date.slice(5, 7), 10) - 1;
        if (m >= 0 && m < 12) counts[m]++;
      }
    }
    return MONTHS_SHORT.map((mois, i) => ({ mois, actions: counts[i] }));
  }, [paItems, currentYear]);

  // 5 : Réalisation plans d'action (batterie)
  const paBattery = useMemo(() => {
    const done: PaQseItem[] = [];
    const prog: PaQseItem[] = [];
    const empty: PaQseItem[] = [];
    for (const p of paItems) {
      const s = p.statut.toLowerCase();
      if (p.isClosedGroup || s === 'fait') done.push(p);
      else if (s) prog.push(p);
      else empty.push(p);
    }
    return { done, prog, empty };
  }, [paItems]);

  // 6 : Plans de prévention (> 400 H, aligné au filtre exact du dashboard Monday de Fiona)
  const pdpBattery = useMemo(() => {
    const done: PdpChantierItem[] = [];
    const prog: PdpChantierItem[] = [];
    const empty: PdpChantierItem[] = [];
    for (const p of pdpItems) {
      if (p.pdpType !== '> 400 H') continue;
      const s = p.statutPdp.toLowerCase();
      if (s === 'fait') done.push(p);
      else if (s) prog.push(p);
      else empty.push(p);
    }
    return { done, prog, empty, all: [...done, ...prog, ...empty] };
  }, [pdpItems]);

  // 7-10 : Donuts AT (Sièges, Catégories, Facteurs, Types)
  const atBySiege = useMemo(() => groupCounts(accidents.map((a) => a.siege)), [accidents]);
  const atByCat = useMemo(() => groupCounts(accidents.map((a) => a.categorie)), [accidents]);
  const atByFacteur = useMemo(() => groupCounts(accidents.map((a) => a.facteur)), [accidents]);
  const atByType = useMemo(() => groupCounts(accidents.map((a) => a.type)), [accidents]);

  // 11 : Suivi évènements par mois (barres empilées par Type)
  const atMonthlyStacked = useMemo(() => {
    const rows = MONTHS_SHORT.map((mois) => ({
      mois,
      ATAA: 0,
      ATJ: 0,
      ATSA: 0,
      "PRESQU'AT": 0,
      'SOIN BENIN': 0,
    }));
    for (const a of accidents) {
      if (!a.date || !a.date.startsWith(String(currentYear))) continue;
      const m = parseInt(a.date.slice(5, 7), 10) - 1;
      if (m < 0 || m >= 12) continue;
      const t = a.type.toUpperCase();
      if (t === 'ATAA') rows[m].ATAA++;
      else if (t === 'ATJ') rows[m].ATJ++;
      else if (t === 'ATSA') rows[m].ATSA++;
      else if (t.includes('PRESQU')) rows[m]["PRESQU'AT"]++;
      else if (t.includes('BENIN')) rows[m]['SOIN BENIN']++;
    }
    return rows;
  }, [accidents, currentYear]);

  const openPaMonthDrilldown = (idx: number) => {
    const monthItems = paItems.filter((p) => {
      if (!p.date || !p.date.startsWith(String(currentYear))) return false;
      return parseInt(p.date.slice(5, 7), 10) - 1 === idx;
    });
    if (monthItems.length === 0) return;
    openDrilldown({
      kind: 'pa',
      title: `Plan d'actions — ${MONTHS_SHORT[idx]} ${currentYear}`,
      subtitle: 'Actions PA QSE enregistrées sur ce mois',
      accent: '#0097D7',
      items: monthItems,
    });
  };

  const openAtMonthDrilldown = (idx: number, onlyType?: string) => {
    const monthItems = accidents.filter((a) => {
      if (!a.date || !a.date.startsWith(String(currentYear))) return false;
      if (parseInt(a.date.slice(5, 7), 10) - 1 !== idx) return false;
      if (!onlyType) return true;
      const t = a.type.toUpperCase();
      if (onlyType === "PRESQU'AT") return t.includes('PRESQU');
      if (onlyType === 'SOIN BENIN') return t.includes('BENIN');
      return t === onlyType;
    });
    if (monthItems.length === 0) return;
    openDrilldown({
      kind: 'accident',
      title: `Événements — ${MONTHS_SHORT[idx]} ${currentYear}${onlyType ? ` (${onlyType})` : ''}`,
      subtitle: 'Accidents / événements recensés sur ce mois',
      accent: onlyType ? AT_TYPE_COLORS[onlyType] || '#0B2D48' : '#0B2D48',
      items: monthItems,
    });
  };

  const filteredModalItems = useMemo(() => {
    if (!drilldown) return [];
    const q = modalSearch.trim().toLowerCase();
    if (!q) return drilldown.items;
    if (drilldown.kind === 'pa') {
      return drilldown.items.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.chantier.toLowerCase().includes(q) ||
          p.pilote.toLowerCase().includes(q) ||
          p.origine.toLowerCase().includes(q) ||
          p.domaine.toLowerCase().includes(q) ||
          p.statut.toLowerCase().includes(q)
      );
    }
    if (drilldown.kind === 'accident') {
      return drilldown.items.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.salarie.toLowerCase().includes(q) ||
          a.lieu.toLowerCase().includes(q) ||
          a.type.toLowerCase().includes(q) ||
          a.siege.toLowerCase().includes(q) ||
          a.categorie.toLowerCase().includes(q) ||
          a.facteur.toLowerCase().includes(q) ||
          a.numero.toLowerCase().includes(q)
      );
    }
    return drilldown.items.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.animateur.toLowerCase().includes(q) ||
        p.statutPdp.toLowerCase().includes(q)
    );
  }, [drilldown, modalSearch]);

  return (
    <div className="space-y-5">
      {/* Barre discrète en haut */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-[#0B2D48]">
            Indicateurs QHSE — {currentYear}
          </h2>
          <p className="text-xs text-slate-500">
            Synthèse en direct des tableaux PA QSE, AT/MP et Plans de Prévention ·{' '}
            <span className="font-semibold text-[#0097D7]">Cliquez sur n&apos;importe quel graphique, barre ou légende pour voir les données sources</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setPaScope('year')}
              className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                paScope === 'year'
                  ? 'bg-white text-[#0B2D48] shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              PA {currentYear} ({paYearItems.length})
            </button>
            <button
              type="button"
              onClick={() => setPaScope('all')}
              className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                paScope === 'all'
                  ? 'bg-white text-[#0B2D48] shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Tout ({paItems.length})
            </button>
          </div>
          <a
            href="https://groupefacility.monday.com/overviews/11261913"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:text-[#0B2D48] hover:border-slate-300 transition-colors"
          >
            <span>Dashboard Monday détaillé</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Ligne 1 : Sujets par domaines / origine / pilotes */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <StackedSingleBarCard
          title="Sujets par domaines (PA QSE)"
          data={paByDomaine}
          onSelectAll={() =>
            openDrilldown({
              kind: 'pa',
              title: 'Sujets par domaines (PA QSE)',
              subtitle: paScope === 'year' ? `Toutes les actions renseignées en ${currentYear}` : 'Toutes les actions PA QSE renseignées',
              items: scopedPaItems.filter((p) => (p.domaine || '').trim() !== ''),
            })
          }
          onSelectCategory={(name, accent) =>
            openDrilldown({
              kind: 'pa',
              title: `Domaine — ${name}`,
              subtitle: `Sujets par domaines (PA QSE · ${paScope === 'year' ? currentYear : 'Tout'})`,
              accent,
              items: scopedPaItems.filter((p) => (p.domaine || '').trim() === name),
            })
          }
        />
        <StackedSingleBarCard
          title="Sujets par origine (PA QSE)"
          data={paByOrigine}
          onSelectAll={() =>
            openDrilldown({
              kind: 'pa',
              title: 'Sujets par origine (PA QSE)',
              subtitle: paScope === 'year' ? `Toutes les actions renseignées en ${currentYear}` : 'Toutes les actions PA QSE renseignées',
              items: scopedPaItems.filter((p) => (p.origine || '').trim() !== ''),
            })
          }
          onSelectCategory={(name, accent) =>
            openDrilldown({
              kind: 'pa',
              title: `Origine — ${name}`,
              subtitle: `Sujets par origine (PA QSE · ${paScope === 'year' ? currentYear : 'Tout'})`,
              accent,
              items: scopedPaItems.filter((p) => (p.origine || '').trim() === name),
            })
          }
        />
        <StackedSingleBarCard
          title="Sujets par pilotes (PA QSE)"
          data={paByPilote}
          onSelectAll={() =>
            openDrilldown({
              kind: 'pa',
              title: 'Sujets par pilotes (PA QSE)',
              subtitle: paScope === 'year' ? `Toutes les actions renseignées en ${currentYear}` : 'Toutes les actions PA QSE renseignées',
              items: scopedPaItems.filter((p) => (p.pilote || '').trim() !== ''),
            })
          }
          onSelectCategory={(name, accent) =>
            openDrilldown({
              kind: 'pa',
              title: `Pilote — ${name}`,
              subtitle: `Sujets par pilotes (PA QSE · ${paScope === 'year' ? currentYear : 'Tout'})`,
              accent,
              items: scopedPaItems.filter((p) => (p.pilote || '').trim() === name),
            })
          }
        />
      </div>

      {/* Ligne 2 : Plan d'actions par mois + Batteries (PA QSE & PDP) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-extrabold text-[#0B2D48]">
              Plan d&apos;actions par mois ({currentYear})
            </h3>
            <span className="text-[11px] text-slate-400">Cliquez un mois pour voir les actions</span>
          </div>
          <div className="h-52 cursor-pointer">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={paByMonth}
                margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
                onClick={(state: any) => {
                  const rawIdx = state?.activeTooltipIndex;
                  const idx = rawIdx !== undefined && rawIdx !== null ? Number(rawIdx) : NaN;
                  if (Number.isFinite(idx) && idx >= 0 && idx < paByMonth.length) {
                    openPaMonthDrilldown(idx);
                  }
                }}
              >
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="mois" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip
                  formatter={(v: any) => [`${v} action(s) — Cliquer pour ouvrir`, 'Actions']}
                  contentStyle={{ fontSize: 11, borderRadius: 10 }}
                />
                <Line
                  type="monotone"
                  dataKey="actions"
                  name="Actions"
                  stroke="#0097D7"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#0097D7', className: 'cursor-pointer' }}
                  activeDot={{
                    r: 6,
                    fill: '#0B2D48',
                    className: 'cursor-pointer',
                    onClick: (_e: any, payload: any) => {
                      const idx = Number(payload?.index);
                      if (Number.isFinite(idx)) openPaMonthDrilldown(idx);
                    },
                  }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between gap-4">
          <BatteryCard
            title="Réalisation plans d'action (PA QSE)"
            doneCount={paBattery.done.length}
            inProgressCount={paBattery.prog.length}
            emptyCount={paBattery.empty.length}
            onSelectBucket={(bucket) => {
              const map = {
                done: { label: 'Actions clôturées (Fait)', accent: '#10b981', items: paBattery.done },
                prog: { label: 'Actions En cours', accent: '#f59e0b', items: paBattery.prog },
                empty: { label: 'Actions sans statut (Non défini)', accent: '#64748b', items: paBattery.empty },
                all: { label: 'Toutes les actions PA QSE', accent: '#0B2D48', items: paItems },
              }[bucket];
              openDrilldown({
                kind: 'pa',
                title: map.label,
                subtitle: "Réalisation plans d'action (PA QSE)",
                accent: map.accent,
                items: map.items,
              });
            }}
          />
          {loadingPdp ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Chargement Plans de Prévention...
            </div>
          ) : (
            <BatteryCard
              title="Avancement Plans de prévention (> 400 H)"
              doneCount={pdpBattery.done.length}
              inProgressCount={pdpBattery.prog.length}
              emptyCount={pdpBattery.empty.length}
              inProgressLabel="En cours / En attente"
              onSelectBucket={(bucket) => {
                const map = {
                  done: { label: 'PDP > 400 H — Faits', accent: '#10b981', items: pdpBattery.done },
                  prog: { label: 'PDP > 400 H — En cours / En attente', accent: '#f59e0b', items: pdpBattery.prog },
                  empty: { label: 'PDP > 400 H — Statut non défini', accent: '#64748b', items: pdpBattery.empty },
                  all: { label: 'Tous les chantiers PDP (> 400 H)', accent: '#0B2D48', items: pdpBattery.all },
                }[bucket];
                openDrilldown({
                  kind: 'pdp',
                  title: map.label,
                  subtitle: 'Plans de prévention (> 400 H) · Tableau complet chantier',
                  accent: map.accent,
                  items: map.items,
                });
              }}
            />
          )}
        </div>
      </div>

      {/* Ligne 3 : Donuts AT (Sièges, Catégories, Facteurs, Types) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DonutCard
          title="AT par types d'accidents"
          data={atByType}
          colorMap={AT_TYPE_COLORS}
          onSelectAll={() =>
            openDrilldown({
              kind: 'accident',
              title: "Tous les événements — Types d'accidents",
              subtitle: 'Tableau SUIVI BENIN - AT - MP',
              items: accidents.filter((a) => (a.type || '').trim() !== ''),
            })
          }
          onSelectCategory={(name, accent) =>
            openDrilldown({
              kind: 'accident',
              title: `Type d'accident — ${name}`,
              subtitle: 'Accidents / événements correspondants',
              accent,
              items: accidents.filter((a) => (a.type || '').trim() === name),
            })
          }
        />
        <DonutCard
          title="AT par facteurs"
          data={atByFacteur}
          onSelectAll={() =>
            openDrilldown({
              kind: 'accident',
              title: 'Tous les événements — Facteurs',
              subtitle: 'Tableau SUIVI BENIN - AT - MP',
              items: accidents.filter((a) => (a.facteur || '').trim() !== ''),
            })
          }
          onSelectCategory={(name, accent) =>
            openDrilldown({
              kind: 'accident',
              title: `Facteur — ${name}`,
              subtitle: 'Accidents / événements correspondants',
              accent,
              items: accidents.filter((a) => (a.facteur || '').trim() === name),
            })
          }
        />
        <DonutCard
          title="AT par sièges des lésions"
          data={atBySiege}
          onSelectAll={() =>
            openDrilldown({
              kind: 'accident',
              title: 'Tous les événements — Sièges des lésions',
              subtitle: 'Tableau SUIVI BENIN - AT - MP',
              items: accidents.filter((a) => (a.siege || '').trim() !== ''),
            })
          }
          onSelectCategory={(name, accent) =>
            openDrilldown({
              kind: 'accident',
              title: `Siège des lésions — ${name}`,
              subtitle: 'Accidents / événements correspondants',
              accent,
              items: accidents.filter((a) => (a.siege || '').trim() === name),
            })
          }
        />
        <DonutCard
          title="AT par catégories"
          data={atByCat}
          onSelectAll={() =>
            openDrilldown({
              kind: 'accident',
              title: 'Tous les événements — Catégories',
              subtitle: 'Tableau SUIVI BENIN - AT - MP',
              items: accidents.filter((a) => (a.categorie || '').trim() !== ''),
            })
          }
          onSelectCategory={(name, accent) =>
            openDrilldown({
              kind: 'accident',
              title: `Catégorie — ${name}`,
              subtitle: 'Accidents / événements correspondants',
              accent,
              items: accidents.filter((a) => (a.categorie || '').trim() === name),
            })
          }
        />
      </div>

      {/* Ligne 4 : Suivi évènements par mois (barres empilées cliquables) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-extrabold text-[#0B2D48]">
            Suivi évènements par mois ({currentYear})
          </h3>
          <span className="text-[11px] text-slate-400">Cliquez sur un mois ou un segment pour voir le détail</span>
        </div>
        <div className="h-64 cursor-pointer">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={atMonthlyStacked}
              margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
              onClick={(state: any) => {
                const rawIdx = state?.activeTooltipIndex;
                const idx = rawIdx !== undefined && rawIdx !== null ? Number(rawIdx) : NaN;
                if (Number.isFinite(idx) && idx >= 0 && idx < atMonthlyStacked.length) {
                  openAtMonthDrilldown(idx);
                }
              }}
            >
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="mois" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={{ fontSize: 11, borderRadius: 10 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar
                dataKey="ATAA"
                stackId="a"
                fill={AT_TYPE_COLORS.ATAA}
                onClick={(_d: any, idx: number) => openAtMonthDrilldown(idx, 'ATAA')}
              />
              <Bar
                dataKey="ATJ"
                stackId="a"
                fill={AT_TYPE_COLORS.ATJ}
                onClick={(_d: any, idx: number) => openAtMonthDrilldown(idx, 'ATJ')}
              />
              <Bar
                dataKey="ATSA"
                stackId="a"
                fill={AT_TYPE_COLORS.ATSA}
                onClick={(_d: any, idx: number) => openAtMonthDrilldown(idx, 'ATSA')}
              />
              <Bar
                dataKey="PRESQU'AT"
                stackId="a"
                fill={AT_TYPE_COLORS["PRESQU'AT"]}
                onClick={(_d: any, idx: number) => openAtMonthDrilldown(idx, "PRESQU'AT")}
              />
              <Bar
                dataKey="SOIN BENIN"
                stackId="a"
                fill={AT_TYPE_COLORS['SOIN BENIN']}
                radius={[4, 4, 0, 0]}
                onClick={(_d: any, idx: number) => openAtMonthDrilldown(idx, 'SOIN BENIN')}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Modale unifiée de consultation des données sources pour TOUS les graphiques */}
      {drilldown && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
          onClick={() => setDrilldown(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* En-tête */}
            <div
              className="flex items-start justify-between gap-3 px-5 py-4 text-white shrink-0"
              style={{
                background: `linear-gradient(135deg, #0B2D48 0%, ${drilldown.accent || '#0097D7'} 100%)`,
              }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-extrabold">{drilldown.title}</h3>
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-extrabold tabular-nums">
                    {drilldown.items.length} élément{drilldown.items.length > 1 ? 's' : ''}
                  </span>
                </div>
                <p className="text-[11px] text-white/80 mt-0.5">{drilldown.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrilldown(null)}
                aria-label="Fermer"
                className="rounded-lg p-1.5 bg-white/15 text-white hover:bg-white/25 transition-colors cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Barre de recherche rapide si plus de 5 éléments */}
            {drilldown.items.length > 5 && (
              <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 shrink-0">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={modalSearch}
                    onChange={(e) => setModalSearch(e.target.value)}
                    placeholder="Filtrer dans cette liste (nom, chantier, pilote, statut...)"
                    className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0097D7] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Liste scrollable des fiches sources */}
            <div className="overflow-y-auto divide-y divide-slate-100 px-3 py-1.5 flex-1">
              {filteredModalItems.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  Aucun élément correspondant à cette recherche.
                </p>
              ) : drilldown.kind === 'pa' ? (
                (filteredModalItems as PaQseItem[]).map((p) => {
                  const stLow = p.statut.toLowerCase();
                  const isDone = p.isClosedGroup || stLow === 'fait';
                  const stClass = isDone
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : p.isNewAnimatricePoint
                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                    : stLow
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200';
                  return (
                    <div
                      key={p.id}
                      onClick={() => openMondayCard(p.id, BOARD_PA_QSE_ID)}
                      className="flex items-start justify-between gap-3 py-2.5 px-2.5 rounded-xl hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 leading-snug">{p.name}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{fmtDateFr(p.date)}</span>
                          {p.chantier && <span>· {p.chantier}</span>}
                          {p.pilote && <span>· Pilote : <strong className="text-slate-700">{p.pilote}</strong></span>}
                          {p.origine && <span>· {p.origine}</span>}
                          {p.domaine && <span>· {p.domaine}</span>}
                        </p>
                      </div>
                      <div className="shrink-0 flex items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${stClass}`}>
                          {p.statut || (isDone ? 'Fait' : 'Non défini')}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 text-slate-300" />
                      </div>
                    </div>
                  );
                })
              ) : drilldown.kind === 'accident' ? (
                (filteredModalItems as AccidentItem[]).map((a) => (
                  <div
                    key={a.id}
                    onClick={() => {
                      if (onSelectAccident) {
                        setDrilldown(null);
                        onSelectAccident(a);
                      } else {
                        openMondayCard(a.id, BOARD_AT_ID);
                      }
                    }}
                    className="flex items-start justify-between gap-3 py-2.5 px-2.5 rounded-xl hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 leading-snug">
                        {a.numero ? `#${a.numero} · ` : ''}
                        {a.salarie || '—'}{' '}
                        <span className="font-normal text-slate-600">— {a.name}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{fmtDateFr(a.date)}</span>
                        {a.lieu && <span>· {a.lieu}</span>}
                        {a.siege && <span>· Siège : {a.siege}</span>}
                        {a.facteur && <span>· Facteur : {a.facteur}</span>}
                        {a.categorie && <span>· {a.categorie}</span>}
                        {a.joursArret > 0 && (
                          <span className="font-bold text-rose-600">· {a.joursArret} j d&apos;arrêt</span>
                        )}
                      </p>
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: AT_TYPE_COLORS[a.type.toUpperCase()] || '#64748b' }}
                      >
                        {a.type || 'NC'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openMondayCard(a.id, BOARD_AT_ID);
                        }}
                        title="Ouvrir la fiche sur Monday"
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-[#0B2D48] cursor-pointer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                (filteredModalItems as PdpChantierItem[]).map((p) => {
                  const isDone = p.statutPdp.toLowerCase() === 'fait';
                  const stClass = isDone
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : p.isAnimatricePurple
                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                    : p.statutPdp
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200';
                  return (
                    <div
                      key={p.id}
                      onClick={() => openMondayCard(p.id, BOARD_CHANTIERS_ID)}
                      className="flex items-start justify-between gap-3 py-2.5 px-2.5 rounded-xl hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 leading-snug">{p.name}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {p.animateur && <span>Animatrice : <strong className="text-slate-700">{p.animateur}</strong></span>}
                          <span>· {p.heuresAn} h/an</span>
                          {p.pdpDate && (
                            <span className={p.isExpired ? 'font-bold text-rose-600' : ''}>
                              · PDP du {fmtDateFr(p.pdpDate)}{p.isExpired ? ' (expiré)' : ''}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="shrink-0 flex items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${stClass}`}>
                          {p.statutPdp || 'Non défini'}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 text-slate-300" />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Pied de modale avec lien direct tableau source Monday */}
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3 shrink-0">
              <a
                href={`https://groupefacility.monday.com/boards/${
                  drilldown.kind === 'pa'
                    ? BOARD_PA_QSE_ID
                    : drilldown.kind === 'accident'
                    ? BOARD_AT_ID
                    : BOARD_CHANTIERS_ID
                }`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0097D7] hover:text-[#0B2D48] transition-colors"
              >
                <span>
                  Ouvrir le tableau Monday (
                  {drilldown.kind === 'pa'
                    ? 'PA QSE'
                    : drilldown.kind === 'accident'
                    ? 'SUIVI BENIN - AT - MP'
                    : 'Tableau complet chantier'}
                  )
                </span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => setDrilldown(null)}
                className="rounded-lg bg-[#0B2D48] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#144369] transition-colors cursor-pointer"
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
