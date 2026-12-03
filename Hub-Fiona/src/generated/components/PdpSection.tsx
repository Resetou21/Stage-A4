import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  FileCheck2,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { monday } from '@api/mondayApi';
import CustomSelect from '@components/CustomSelect';
import {
  BOARD_CHANTIERS_ID,
  PDP_STATUT_OPTIONS,
  fetchPdpChantiers,
  updatePdpStatut,
  type PdpChantierItem,
} from '@generated/server/pdp';

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const openChantier = (id: string) => {
  try {
    monday.execute('openItemCard', { itemId: Number(id) });
  } catch {
    window.open(`https://groupefacility.monday.com/boards/${BOARD_CHANTIERS_ID}/pulses/${id}`, '_blank');
  }
};

function pdpStatutStyle(s: string) {
  const l = s.toLowerCase();
  if (l === 'fait') return 'bg-emerald-100 text-emerald-700 border-emerald-200';
  if (l.includes('animatrice')) return 'bg-purple-100 text-purple-800 border-purple-300';
  if (l.includes('bloqu')) return 'bg-red-100 text-red-700 border-red-200';
  if (l.includes('signature') || l.includes('envoyer') || l.includes('mail'))
    return 'bg-sky-100 text-sky-700 border-sky-200';
  if (l) return 'bg-amber-100 text-amber-800 border-amber-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

export default function PdpSection() {
  const [items, setItems] = useState<PdpChantierItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [quickFilter, setQuickFilter] = useState<'ALL' | 'OPEN' | 'ANIM' | 'DONE' | 'EXPIRED'>('OPEN');
  const [animFilter, setAnimFilter] = useState('ALL');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const load = async (force = false) => {
    try {
      setLoading(true);
      const list = await fetchPdpChantiers(force);
      setItems(list);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur chargement des Plans de Prévention.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, []);

  const kpis = useMemo(() => {
    const total = items.length;
    const done = items.filter((i) => i.statutPdp.toLowerCase() === 'fait').length;
    const open = total - done;
    const anim = items.filter((i) => i.isAnimatricePurple).length;
    const expired = items.filter((i) => i.isExpired).length;
    return { total, done, open, anim, expired };
  }, [items]);

  const animatrices = useMemo(() => {
    const s = new Set<string>();
    items.forEach((i) => {
      if (i.animateur) s.add(i.animateur);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      const isDone = i.statutPdp.toLowerCase() === 'fait';
      if (quickFilter === 'OPEN' && isDone) return false;
      if (quickFilter === 'DONE' && !isDone) return false;
      if (quickFilter === 'ANIM' && !i.isAnimatricePurple) return false;
      if (quickFilter === 'EXPIRED' && !i.isExpired) return false;
      if (animFilter !== 'ALL' && i.animateur !== animFilter) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        i.animateur.toLowerCase().includes(q) ||
        i.pdpType.toLowerCase().includes(q) ||
        i.statutPdp.toLowerCase().includes(q)
      );
    });
  }, [items, search, quickFilter, animFilter]);

  const handleStatusChange = async (item: PdpChantierItem, next: string) => {
    setUpdatingId(item.id);
    try {
      await updatePdpStatut(item.id, next);
      setItems((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? { ...x, statutPdp: next, isAnimatricePurple: next.toLowerCase().includes('animatrice') }
            : x
        )
      );
      toast.success(`PDP ${item.name} ➔ ${next}`);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur mise à jour statut PDP');
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-2">
        <Loader2 className="h-7 w-7 animate-spin text-[#0097D7]" />
        <p className="text-xs font-semibold text-slate-500">Chargement des Plans de Prévention...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <button
          type="button"
          onClick={() => setQuickFilter('ALL')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition-all ${
            quickFilter === 'ALL' ? 'border-[#0B2D48] bg-slate-50' : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Chantiers PDP</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0B2D48] tabular-nums">{kpis.total}</p>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter('OPEN')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition-all ${
            quickFilter === 'OPEN' ? 'border-amber-400 bg-amber-50' : 'border-amber-200 bg-amber-50/40 hover:border-amber-300'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">En cours / À suivre</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">{kpis.open}</p>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter('ANIM')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition-all ${
            quickFilter === 'ANIM' ? 'border-purple-500 bg-purple-100/70' : 'border-purple-200 bg-purple-50/50 hover:border-purple-400'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wider text-purple-800">À voir animatrice</p>
            <Sparkles className="h-3.5 w-3.5 text-purple-600" />
          </div>
          <p className="mt-1 text-2xl font-extrabold text-purple-700 tabular-nums">{kpis.anim}</p>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter('EXPIRED')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition-all ${
            quickFilter === 'EXPIRED' ? 'border-red-400 bg-red-50' : 'border-red-200 bg-red-50/40 hover:border-red-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wider text-red-700">À renouveler (&gt;1 an)</p>
            <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
          </div>
          <p className="mt-1 text-2xl font-extrabold text-red-600 tabular-nums">{kpis.expired}</p>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter('DONE')}
          className={`rounded-2xl border p-4 text-left shadow-xs transition-all ${
            quickFilter === 'DONE' ? 'border-emerald-400 bg-emerald-50' : 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Conformes (Fait)</p>
            <FileCheck2 className="h-3.5 w-3.5 text-emerald-600" />
          </div>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">{kpis.done}</p>
        </button>
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un chantier, une animatrice, un statut PDP..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs font-medium focus:border-[#0097D7] focus:bg-white focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <CustomSelect
          value={animFilter}
          onChange={setAnimFilter}
          options={[
            { value: 'ALL', label: 'Toutes animatrices' },
            ...animatrices.map((a) => ({ value: a, label: a })),
          ]}
        />

        <a
          href={`https://groupefacility.monday.com/boards/${BOARD_CHANTIERS_ID}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          <span>Tableau Chantiers</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {/* Tableau */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Chantier</th>
                <th className="px-4 py-3">Animatrice</th>
                <th className="px-4 py-3">Critère PDP</th>
                <th className="px-4 py-3">Date &amp; Visite</th>
                <th className="px-4 py-3">Statut PDP ⛑️</th>
                <th className="px-4 py-3 text-right">Fiche</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Aucun chantier PDP ne correspond à vos filtres.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr
                    key={item.id}
                    className={`transition-colors hover:bg-slate-50 ${
                      item.isAnimatricePurple ? 'bg-purple-50/40' : item.isExpired ? 'bg-red-50/30' : ''
                    }`}
                  >
                    <td
                      onClick={() => openChantier(item.id)}
                      className="px-4 py-3 font-bold text-slate-900 cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        {item.isAnimatricePurple && (
                          <span className="inline-block h-2 w-2 rounded-full bg-purple-600 shrink-0" />
                        )}
                        <span>{item.name}</span>
                      </div>
                      {item.heuresAn >= 400 && (
                        <p className="text-[10px] font-semibold text-slate-500 mt-0.5">{item.heuresAn} h / an</p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-700">
                      {item.animateur || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {item.pdpType || (item.heuresAn >= 400 ? '> 400 H' : '—')}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <p className="inline-flex items-center gap-1 font-semibold text-slate-700 tabular-nums">
                        <Calendar className="h-3 w-3 text-[#0097D7]" />
                        {fmtDate(item.pdpDate)}
                      </p>
                      {item.isExpired && (
                        <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.2 text-[10px] font-bold text-red-700">
                          &gt; 1 an
                        </span>
                      )}
                      {item.visiteFaite && (
                        <p className="text-[10px] text-slate-500 mt-0.5">Visite : {item.visiteFaite}</p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <CustomSelect
                        variant="pill"
                        value={item.statutPdp || ''}
                        disabled={updatingId === item.id}
                        placeholder="—"
                        pillClassName={pdpStatutStyle(item.statutPdp)}
                        onChange={(val) => {
                          if (val) void handleStatusChange(item, val);
                        }}
                        options={PDP_STATUT_OPTIONS.map((opt) => ({
                          value: opt,
                          label: opt,
                          dotColor:
                            opt === 'Fait'
                              ? '#10b981'
                              : opt.toLowerCase().includes('animatrice')
                              ? '#9333ea'
                              : opt === 'Bloqué'
                              ? '#ef4444'
                              : '#f59e0b',
                        }))}
                      />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openChantier(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        <span>Ouvrir</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
