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
import { ExternalLink, Loader2, X } from 'lucide-react';
import { monday } from '@api/mondayApi';
import { BOARD_AT_ID, type AccidentItem, type PaQseItem } from '@generated/server/qhse';
import { fetchPdpChantiers, type PdpChantierItem } from '@generated/server/pdp';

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
}: {
  title: string;
  data: Array<{ name: string; value: number; pct: number }>;
  colorMap?: Record<string, string>;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-extrabold text-[#0B2D48]">{title}</h3>
        <span className="text-[11px] font-bold text-slate-400 tabular-nums">{total}</span>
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
                >
                  {data.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={colorMap?.[entry.name.toUpperCase()] || PALETTE[idx % PALETTE.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: any, name: any) => [`${v} (${data.find((d) => d.name === name)?.pct ?? 0}%)`, name]}
                  contentStyle={{ fontSize: 11, borderRadius: 10 }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="sm:col-span-6 space-y-1.5">
            {data.map((d, idx) => (
              <div key={d.name} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: colorMap?.[d.name.toUpperCase()] || PALETTE[idx % PALETTE.length] }}
                  />
                  <span className="truncate font-medium text-slate-700" title={d.name}>
                    {d.name}
                  </span>
                </span>
                <span className="shrink-0 font-bold text-slate-900 tabular-nums">{d.pct}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StackedSingleBarCard({
  title,
  data,
}: {
  title: string;
  data: Array<{ name: string; value: number; pct: number }>;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-extrabold text-[#0B2D48]">{title}</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-extrabold text-[#0B2D48] tabular-nums">
            {total}
          </span>
        </div>

        {/* Barre empilée horizontale */}
        <div className="flex h-7 w-full overflow-hidden rounded-lg bg-slate-100 mb-3">
          {data.map((d, idx) => (
            <div
              key={d.name}
              title={`${d.name} : ${d.value} (${d.pct}%)`}
              style={{
                width: `${Math.max(2, d.pct)}%`,
                backgroundColor: PALETTE[idx % PALETTE.length],
              }}
              className="flex items-center justify-center text-[10px] font-extrabold text-white transition-all"
            >
              {d.pct >= 12 ? d.value : ''}
            </div>
          ))}
        </div>
      </div>

      {/* Légende détaillée (sans scrollbar) */}
      <div className="space-y-1">
        {data.map((d, idx) => (
          <div key={d.name} className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 min-w-0">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
              />
              <span className="truncate font-medium text-slate-700">{d.name}</span>
            </span>
            <span className="shrink-0 font-bold text-slate-900 tabular-nums">
              {d.value} <span className="text-slate-400 font-normal">({d.pct}%)</span>
            </span>
          </div>
        ))}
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
}: {
  title: string;
  doneCount: number;
  inProgressCount: number;
  emptyCount: number;
  doneLabel?: string;
  inProgressLabel?: string;
  emptyLabel?: string;
}) {
  const total = Math.max(1, doneCount + inProgressCount + emptyCount);
  const donePct = Math.round((doneCount / total) * 1000) / 10;
  const progPct = Math.round((inProgressCount / total) * 1000) / 10;
  const empPct = Math.max(0, 100 - donePct - progPct);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-extrabold text-[#0B2D48]">{title}</h3>
        <span className="text-xs font-extrabold text-emerald-600 tabular-nums">{donePct}% {doneLabel}</span>
      </div>
      <div className="flex h-7 w-full overflow-hidden rounded-lg bg-slate-100">
        {donePct > 0 && (
          <div
            style={{ width: `${donePct}%` }}
            className="bg-emerald-500 flex items-center justify-center text-[10px] font-bold text-white"
            title={`${doneLabel} : ${doneCount}`}
          >
            {donePct >= 14 ? doneCount : ''}
          </div>
        )}
        {progPct > 0 && (
          <div
            style={{ width: `${progPct}%` }}
            className="bg-amber-400 flex items-center justify-center text-[10px] font-bold text-white"
            title={`${inProgressLabel} : ${inProgressCount}`}
          >
            {progPct >= 14 ? inProgressCount : ''}
          </div>
        )}
        {empPct > 0 && (
          <div
            style={{ width: `${empPct}%` }}
            className="bg-slate-300 flex items-center justify-center text-[10px] font-bold text-slate-700"
            title={`${emptyLabel} : ${emptyCount}`}
          >
            {empPct >= 14 ? emptyCount : ''}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> {doneLabel} ({doneCount})
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-amber-400" /> {inProgressLabel} ({inProgressCount})
        </span>
        {emptyCount > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-slate-300" /> {emptyLabel} ({emptyCount})
          </span>
        )}
      </div>
    </div>
  );
}

export default function IndicateursQhseSection({
  accidents,
  paItems,
}: {
  accidents: AccidentItem[];
  paItems: PaQseItem[];
}) {
  const [pdpItems, setPdpItems] = useState<PdpChantierItem[]>([]);
  const [loadingPdp, setLoadingPdp] = useState(true);
  const [selectedAtMonth, setSelectedAtMonth] = useState<number | null>(null);
  const [paScope, setPaScope] = useState<'year' | 'all'>('year');
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    fetchPdpChantiers(false)
      .then((list) => setPdpItems(list))
      .catch(() => setPdpItems([]))
      .finally(() => setLoadingPdp(false));
  }, []);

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
    let done = 0;
    let prog = 0;
    let empty = 0;
    for (const p of paItems) {
      const s = p.statut.toLowerCase();
      if (p.isClosedGroup || s === 'fait') done++;
      else if (s) prog++;
      else empty++;
    }
    return { done, prog, empty };
  }, [paItems]);

  // 6 : Plans de prévention (> 400 H, aligné au filtre exact du dashboard Monday de Fiona)
  const pdpBattery = useMemo(() => {
    let done = 0;
    let prog = 0;
    let empty = 0;
    for (const p of pdpItems) {
      if (p.pdpType !== '> 400 H') continue;
      const s = p.statutPdp.toLowerCase();
      if (s === 'fait') done++;
      else if (s) prog++;
      else empty++;
    }
    return { done, prog, empty };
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

  return (
    <div className="space-y-5">
      {/* Barre discrète en haut */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-[#0B2D48]">
            Indicateurs QHSE — {currentYear}
          </h2>
          <p className="text-xs text-slate-500">
            Synthèse complète en direct des tableaux PA QSE, AT/MP et Plans de Prévention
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
        <StackedSingleBarCard title="Sujets par domaines (PA QSE)" data={paByDomaine} />
        <StackedSingleBarCard title="Sujets par origine (PA QSE)" data={paByOrigine} />
        <StackedSingleBarCard title="Sujets par pilotes (PA QSE)" data={paByPilote} />
      </div>

      {/* Ligne 2 : Plan d'actions par mois + Batteries (PA QSE & PDP) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <h3 className="text-xs font-extrabold text-[#0B2D48] mb-3">
            Plan d&apos;actions par mois ({currentYear})
          </h3>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={paByMonth} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="mois" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ fontSize: 11, borderRadius: 10 }} />
                <Line
                  type="monotone"
                  dataKey="actions"
                  name="Actions"
                  stroke="#0097D7"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#0097D7' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between gap-4">
          <BatteryCard
            title="Réalisation plans d'action (PA QSE)"
            doneCount={paBattery.done}
            inProgressCount={paBattery.prog}
            emptyCount={paBattery.empty}
          />
          {loadingPdp ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Chargement Plans de Prévention...
            </div>
          ) : (
            <BatteryCard
              title="Avancement Plans de prévention (> 400 H)"
              doneCount={pdpBattery.done}
              inProgressCount={pdpBattery.prog}
              emptyCount={pdpBattery.empty}
              inProgressLabel="En cours / En attente"
            />
          )}
        </div>
      </div>

      {/* Ligne 3 : Donuts AT (Sièges, Catégories, Facteurs, Types) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DonutCard title="AT par types d'accidents" data={atByType} colorMap={AT_TYPE_COLORS} />
        <DonutCard title="AT par facteurs" data={atByFacteur} />
        <DonutCard title="AT par sièges des lésions" data={atBySiege} />
        <DonutCard title="AT par catégories" data={atByCat} />
      </div>

      {/* Ligne 4 : Suivi évènements par mois (barres empilées cliquables) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-extrabold text-[#0B2D48]">
            Suivi évènements par mois ({currentYear})
          </h3>
          <span className="text-[11px] text-slate-400">Cliquez sur un mois pour voir le détail</span>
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
                  const row = atMonthlyStacked[idx];
                  const sum = row ? row.ATAA + row.ATJ + row.ATSA + row["PRESQU'AT"] + row['SOIN BENIN'] : 0;
                  if (sum > 0) setSelectedAtMonth(idx);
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
                onClick={(_d: any, idx: number) => setSelectedAtMonth(idx)}
              />
              <Bar
                dataKey="ATJ"
                stackId="a"
                fill={AT_TYPE_COLORS.ATJ}
                onClick={(_d: any, idx: number) => setSelectedAtMonth(idx)}
              />
              <Bar
                dataKey="ATSA"
                stackId="a"
                fill={AT_TYPE_COLORS.ATSA}
                onClick={(_d: any, idx: number) => setSelectedAtMonth(idx)}
              />
              <Bar
                dataKey="PRESQU'AT"
                stackId="a"
                fill={AT_TYPE_COLORS["PRESQU'AT"]}
                onClick={(_d: any, idx: number) => setSelectedAtMonth(idx)}
              />
              <Bar
                dataKey="SOIN BENIN"
                stackId="a"
                fill={AT_TYPE_COLORS['SOIN BENIN']}
                radius={[4, 4, 0, 0]}
                onClick={(_d: any, idx: number) => setSelectedAtMonth(idx)}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Modale soft : détail des événements d'un mois cliqué */}
      {selectedAtMonth !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setSelectedAtMonth(null)}
        >
          <div
            className="w-full max-w-xl max-h-[80vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
              <h3 className="text-sm font-extrabold text-[#0B2D48]">
                Événements — {MONTHS_SHORT[selectedAtMonth]} {currentYear}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedAtMonth(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {accidents
                .filter((a) => {
                  if (!a.date || !a.date.startsWith(String(currentYear))) return false;
                  return parseInt(a.date.slice(5, 7), 10) - 1 === selectedAtMonth;
                })
                .map((a) => (
                  <div
                    key={a.id}
                    onClick={() => {
                      try {
                        monday.execute('openItemCard', { itemId: Number(a.id) });
                      } catch {
                        window.open(`https://groupefacility.monday.com/boards/${BOARD_AT_ID}/pulses/${a.id}`, '_blank');
                      }
                    }}
                    className="flex items-center justify-between gap-3 py-2.5 cursor-pointer hover:bg-slate-50 rounded-lg px-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900">
                        {a.salarie || '—'} · <span className="font-normal text-slate-600">{a.name}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {a.date ? new Date(a.date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                        {a.lieu ? ` · ${a.lieu}` : ''}
                      </p>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                      style={{ backgroundColor: AT_TYPE_COLORS[a.type.toUpperCase()] || '#64748b' }}
                    >
                      {a.type || 'NC'}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
