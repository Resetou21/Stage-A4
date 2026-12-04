import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Loader2,
  Package,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  BOARD_TROUSSES_ID,
  archiveTrousse,
  attribuerTrousse,
  controlerTrousse,
  createTrousse,
  declarerUtilisationTrousse,
  fetchTrousses,
  restituerTrousse,
  type TrousseItem,
} from '@generated/server/trousses';
import CustomSelect from '@components/CustomSelect';

type ActionModalState =
  | null
  | { kind: 'create' }
  | { kind: 'attribuer'; item: TrousseItem }
  | { kind: 'utilisation'; item: TrousseItem }
  | { kind: 'controle'; item: TrousseItem }
  | { kind: 'restitution'; item: TrousseItem }
  | { kind: 'qr'; items: TrousseItem[] };

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const qrImgUrl = (targetUrl: string) =>
  `https://api.qrserver.com/v1/create-qr-code/?size=180x180&margin=6&data=${encodeURIComponent(targetUrl)}`;

function statutBadge(s: string) {
  const l = s.toLowerCase();
  if (l === 'stock') return 'bg-sky-100 text-sky-700 border-sky-200';
  if (l.includes('attribu')) return 'bg-emerald-100 text-emerald-700 border-emerald-200';
  if (l.includes('contrôl')) return 'bg-amber-100 text-amber-800 border-amber-200';
  if (l.includes('réappro') || l.includes('perdu') || l.includes('détérior'))
    return 'bg-red-100 text-red-700 border-red-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

export default function TroussesSection() {
  const [trousses, setTrousses] = useState<TrousseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statutFilter, setStatutFilter] = useState<string>('ALL');
  const [modal, setModal] = useState<ActionModalState>(null);
  const [submitting, setSubmitting] = useState(false);

  // Champs modales
  const todayIso = new Date().toISOString().slice(0, 10);
  const [newCount, setNewCount] = useState(1);
  const [newType, setNewType] = useState('Trousse Binôme (Véhicule)');
  const [newResp, setNewResp] = useState('Fiona');
  const [affecteInput, setAffecteInput] = useState('');
  const [dateInput, setDateInput] = useState(todayIso);
  const [commentInput, setCommentInput] = useState('');
  const [restitEtat, setRestitEtat] = useState<'Restituée' | 'Perdue' | 'Détériorée'>('Restituée');
  const [checkComplet, setCheckComplet] = useState(true);
  const [checkPeremption, setCheckPeremption] = useState(true);
  const [checkBonEtat, setCheckBonEtat] = useState(true);
  const [checkLisible, setCheckLisible] = useState(true);

  const load = async (force = false) => {
    try {
      setLoading(true);
      const list = await fetchTrousses(force);
      setTrousses(list);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur de chargement des trousses de secours.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, []);

  const kpis = useMemo(() => {
    const total = trousses.length;
    const stock = trousses.filter((t) => t.statut.toLowerCase() === 'stock').length;
    const attribuees = trousses.filter((t) => t.statut.toLowerCase().includes('attribu')).length;
    const perdues = trousses.filter(
      (t) => t.statut.toLowerCase().includes('perdu') || t.statut.toLowerCase().includes('détérior')
    ).length;
    const aControler = trousses.filter((t) => t.needsControlSoon).length;
    const aReappro = trousses.filter((t) => t.needsRestock).length;
    const tauxRestit = total > 0 ? Math.round(((total - perdues) / total) * 100) : 100;
    return { total, stock, attribuees, perdues, aControler, aReappro, tauxRestit };
  }, [trousses]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trousses.filter((t) => {
      if (statutFilter === 'CONTROL' && !t.needsControlSoon) return false;
      if (statutFilter === 'RESTOCK' && !t.needsRestock) return false;
      if (statutFilter !== 'ALL' && statutFilter !== 'CONTROL' && statutFilter !== 'RESTOCK') {
        if (t.statut.toLowerCase() !== statutFilter.toLowerCase()) return false;
      }
      if (!q) return true;
      return (
        t.numero.toLowerCase().includes(q) ||
        t.affecte.toLowerCase().includes(q) ||
        t.type.toLowerCase().includes(q) ||
        t.commentaire.toLowerCase().includes(q)
      );
    });
  }, [trousses, search, statutFilter]);

  const nextNumero = () => {
    let maxN = 0;
    for (const t of trousses) {
      const m = t.numero.match(/TS-(\d+)/i);
      if (m) maxN = Math.max(maxN, parseInt(m[1], 10));
    }
    return maxN + 1;
  };

  const handlePrintQrs = (items: TrousseItem[]) => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      toast.error('Autorisez les fenêtres pop-up pour imprimer les QR Codes.');
      return;
    }
    const cards = items
      .map(
        (t) => `
        <div class="card">
          <div class="brand">GROUPE FACILITY · QHSE</div>
          <img src="${qrImgUrl(t.qrUrl)}" alt="${t.numero}" />
          <div class="num">${t.numero}</div>
          <div class="sub">${t.type || 'Trousse de secours'}</div>
          <div class="hint">Scanner pour contrôle / utilisation</div>
        </div>
      `
      )
      .join('');
    win.document.write(`<!doctype html><html><head><title>QR Codes Trousses de secours</title><style>
      body{font-family:system-ui,sans-serif;padding:16px;margin:0;color:#0B2D48}
      .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
      .card{border:1.5px dashed #94a3b8;border-radius:12px;padding:12px;text-align:center;page-break-inside:avoid}
      .brand{font-size:10px;font-weight:800;letter-spacing:.08em;color:#0097D7;margin-bottom:6px}
      img{width:130px;height:130px;display:block;margin:0 auto}
      .num{font-size:18px;font-weight:900;margin-top:6px}
      .sub{font-size:10px;color:#475569;margin-top:2px}
      .hint{font-size:9px;color:#64748b;margin-top:4px}
      @media print{body{padding:0}}
    </style></head><body><div class="grid">${cards}</div><script>window.onload=()=>setTimeout(()=>window.print(),400);</script></body></html>`);
    win.document.close();
  };

  const handleSubmitModal = async () => {
    if (!modal) return;
    setSubmitting(true);
    try {
      if (modal.kind === 'create') {
        const start = nextNumero();
        const count = Math.max(1, Math.min(20, newCount));
        for (let i = 0; i < count; i++) {
          const num = `TS-${String(start + i).padStart(4, '0')}`;
          await createTrousse({ numero: num, type: newType, responsable: newResp });
        }
        toast.success(`${count} trousse${count > 1 ? 's' : ''} créée${count > 1 ? 's' : ''} !`);
      } else if (modal.kind === 'attribuer') {
        if (!affecteInput.trim()) {
          toast.error('Indiquez le salarié ou le véhicule.');
          setSubmitting(false);
          return;
        }
        await attribuerTrousse(modal.item, affecteInput.trim(), dateInput, commentInput.trim());
        toast.success(`${modal.item.numero} attribuée à ${affecteInput.trim()}`);
      } else if (modal.kind === 'utilisation') {
        if (!commentInput.trim()) {
          toast.error('Indiquez les consommables utilisés.');
          setSubmitting(false);
          return;
        }
        await declarerUtilisationTrousse(modal.item, dateInput, commentInput.trim());
        toast.success(`Utilisation enregistrée — ${modal.item.numero} passée en rouge (Fiona notifiée)`);
      } else if (modal.kind === 'controle') {
        await controlerTrousse(
          modal.item,
          dateInput,
          { complet: checkComplet, peremption: checkPeremption, bonEtat: checkBonEtat, lisible: checkLisible },
          commentInput.trim()
        );
        toast.success(`Contrôle enregistré pour ${modal.item.numero}`);
      } else if (modal.kind === 'restitution') {
        await restituerTrousse(modal.item, restitEtat, dateInput, commentInput.trim());
        toast.success(`Restitution (${restitEtat}) enregistrée pour ${modal.item.numero}`);
      }
      setModal(null);
      await load(true);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la sauvegarde.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveTrousse = async (t: TrousseItem) => {
    const ok = window.confirm(
      `Archiver la trousse ${t.numero} ? Elle disparaîtra de la liste active mais son historique restera conservé dans Monday.`
    );
    if (!ok) return;
    try {
      await archiveTrousse(t.id);
      toast.success(`Trousse ${t.numero} archivée.`);
      await load(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'archiver cette trousse.");
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-2">
        <Loader2 className="h-7 w-7 animate-spin text-[#0097D7]" />
        <p className="text-xs font-semibold text-slate-500">Chargement des trousses de secours...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 7 KPIs du cahier des charges */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <button
          type="button"
          onClick={() => setStatutFilter('ALL')}
          className="rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-xs hover:border-sky-300"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0B2D48] tabular-nums">{kpis.total}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('Stock')}
          className="rounded-2xl border border-sky-200 bg-sky-50/50 p-3.5 text-left shadow-xs hover:border-sky-400"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700">En stock</p>
          <p className="mt-1 text-2xl font-extrabold text-sky-700 tabular-nums">{kpis.stock}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('Attribuée')}
          className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 text-left shadow-xs hover:border-emerald-400"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Attribuées</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">{kpis.attribuees}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('CONTROL')}
          className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5 text-left shadow-xs hover:border-amber-400"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">À contrôler</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">{kpis.aControler}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('RESTOCK')}
          className="rounded-2xl border border-red-200 bg-red-50/60 p-3.5 text-left shadow-xs hover:border-red-400"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-red-700">À réappro.</p>
          <p className="mt-1 text-2xl font-extrabold text-red-600 tabular-nums">{kpis.aReappro}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('Perdue')}
          className="rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-xs hover:border-red-300"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Perdues / HS</p>
          <p className="mt-1 text-2xl font-extrabold text-red-600 tabular-nums">{kpis.perdues}</p>
        </button>
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Taux restit.</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-600 tabular-nums">{kpis.tauxRestit}%</p>
        </div>
      </div>

      {/* Barre d'actions & recherche */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher TS-0001, un salarié, un véhicule..."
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setNewCount(1);
              setModal({ kind: 'create' });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ajouter trousse(s)</span>
          </button>

          {trousses.length > 0 && (
            <button
              type="button"
              onClick={() => handlePrintQrs(filtered.length > 0 ? filtered : trousses)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5 text-[#0097D7]" />
              <span>Imprimer QR Codes</span>
            </button>
          )}

          <a
            href={`https://groupefacility.monday.com/boards/${BOARD_TROUSSES_ID}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <span>Tableau</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Tableau des trousses */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">N° Trousse &amp; Type</th>
                <th className="px-4 py-3">Affectation</th>
                <th className="px-4 py-3">Statut &amp; État</th>
                <th className="px-4 py-3">Contrôles</th>
                <th className="px-4 py-3 text-right">Actions QR / Suivi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">
                    <Package className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                    <p className="text-xs font-bold text-slate-600">Aucune trousse enregistrée</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Cliquez sur « Ajouter trousse(s) » pour générer vos premiers numéros TS-0001 et QR Codes.
                    </p>
                  </td>
                </tr>
              ) : (
                filtered.map((t) => (
                  <tr
                    key={t.id}
                    className={`transition-colors hover:bg-slate-50 ${
                      t.needsRestock ? 'bg-red-50/50' : t.needsControlSoon ? 'bg-amber-50/35' : ''
                    }`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-extrabold text-[#0B2D48]">{t.numero}</p>
                      <p className="text-[11px] text-slate-500">{t.type || '—'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-800">{t.affecte || 'En stock agence'}</p>
                      {t.dateAttribution && (
                        <p className="text-[11px] text-slate-500">Attribuée le {fmtDate(t.dateAttribution)}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statutBadge(t.statut)}`}>
                          {t.statut || 'Stock'}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            t.needsRestock
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {t.complete || 'Complète'}
                        </span>
                      </div>
                      {t.commentaire && (
                        <p className="mt-1 text-[11px] text-slate-500 line-clamp-1">{t.commentaire}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="text-[11px] text-slate-600">Dernier : {fmtDate(t.dernierControle)}</p>
                      <p
                        className={`text-[11px] font-bold ${
                          t.needsControlSoon ? 'text-amber-700' : 'text-slate-500'
                        }`}
                      >
                        Prochain : {fmtDate(t.prochainControle)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setAffecteInput(t.affecte);
                            setDateInput(todayIso);
                            setCommentInput('');
                            setModal({ kind: 'attribuer', item: t });
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-sky-50 hover:text-sky-700"
                          title="Attribuer à un salarié ou véhicule"
                        >
                          <UserCheck className="h-3.5 w-3.5 inline mr-0.5" />
                          Attribuer
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDateInput(todayIso);
                            setCommentInput('');
                            setModal({ kind: 'utilisation', item: t });
                          }}
                          className="rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100"
                          title="Déclarer une utilisation (passe en rouge + notif Fiona)"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 inline mr-0.5" />
                          Utilisée
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDateInput(todayIso);
                            setCommentInput('');
                            setCheckComplet(true);
                            setCheckPeremption(true);
                            setCheckBonEtat(true);
                            setCheckLisible(true);
                            setModal({ kind: 'controle', item: t });
                          }}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                          title="Contrôle annuel (4 points Oui/Non)"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5 inline mr-0.5" />
                          Contrôle
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDateInput(todayIso);
                            setCommentInput('');
                            setRestitEtat('Restituée');
                            setModal({ kind: 'restitution', item: t });
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                          title="Restitution / Perdue / Détériorée"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setModal({ kind: 'qr', items: [t] })}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-[#0B2D48] hover:bg-slate-100"
                          title="Afficher / Imprimer le QR Code"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleArchiveTrousse(t)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                          title="Archiver cette trousse"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODALE UNIFIÉE ACTIONS & QR CODE */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-extrabold text-[#0B2D48]">
                {modal.kind === 'create' && 'Créer de nouvelles trousses'}
                {modal.kind === 'attribuer' && `Attribuer ${modal.item.numero}`}
                {modal.kind === 'utilisation' && `Déclarer utilisation — ${modal.item.numero}`}
                {modal.kind === 'controle' && `Contrôle annuel — ${modal.item.numero}`}
                {modal.kind === 'restitution' && `Restitution — ${modal.item.numero}`}
                {modal.kind === 'qr' && `QR Code — ${modal.items[0]?.numero}`}
              </h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modal.kind === 'qr' ? (
              <div className="text-center space-y-3">
                <img
                  src={qrImgUrl(modal.items[0].qrUrl)}
                  alt={modal.items[0].numero}
                  className="mx-auto h-44 w-44 rounded-xl border border-slate-200 p-2"
                />
                <p className="text-base font-extrabold text-[#0B2D48]">{modal.items[0].numero}</p>
                <p className="text-xs text-slate-500">{modal.items[0].type}</p>
                <p className="text-[11px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5">
                  Scannez ce QR Code avec n&apos;importe quel smartphone
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handlePrintQrs(modal.items)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Imprimer l&apos;étiquette QR</span>
                  </button>
                  <a
                    href={modal.items[0].qrUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#0B2D48] hover:bg-slate-50"
                  >
                    <span>Tester le formulaire</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                {modal.kind === 'create' && (
                  <>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Nombre de trousses à créer (1 à 20)</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={newCount}
                        onChange={(e) => setNewCount(Number(e.target.value) || 1)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Prochain numéro : <span className="font-bold">TS-{String(nextNumero()).padStart(4, '0')}</span>
                      </p>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Type de trousse</label>
                      <CustomSelect
                        value={newType}
                        onChange={setNewType}
                        className="w-full"
                        options={[
                          { value: 'Trousse Binôme (Véhicule)', label: 'Trousse Binôme (Véhicule)', dotColor: '#0097D7' },
                          { value: 'Trousse Individuelle (Salarié)', label: 'Trousse Individuelle (Salarié)', dotColor: '#10b981' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Responsable</label>
                      <CustomSelect
                        value={newResp}
                        onChange={setNewResp}
                        className="w-full"
                        options={[
                          { value: 'Fiona', label: 'Fiona', dotColor: '#ec4899' },
                          { value: 'Natacha', label: 'Natacha', dotColor: '#f59e0b' },
                          { value: 'Ketty', label: 'Ketty', dotColor: '#10b981' },
                          { value: 'Emilie', label: 'Emilie', dotColor: '#3b82f6' },
                          { value: 'Laurent', label: 'Laurent', dotColor: '#0B2D48' },
                        ]}
                      />
                    </div>
                  </>
                )}

                {modal.kind === 'attribuer' && (
                  <>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Salarié ou Véhicule (plaque) *</label>
                      <input
                        type="text"
                        value={affecteInput}
                        onChange={(e) => setAffecteInput(e.target.value)}
                        placeholder="Ex : HB-360-PW ou Nom Prénom"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Date d&apos;attribution</label>
                      <input
                        type="date"
                        value={dateInput}
                        onChange={(e) => setDateInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Observations</label>
                      <textarea
                        rows={2}
                        value={commentInput}
                        onChange={(e) => setCommentInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                  </>
                )}

                {modal.kind === 'utilisation' && (
                  <>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Date d&apos;utilisation</label>
                      <input
                        type="date"
                        value={dateInput}
                        onChange={(e) => setDateInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Consommables utilisés *</label>
                      <textarea
                        rows={3}
                        value={commentInput}
                        onChange={(e) => setCommentInput(e.target.value)}
                        placeholder="Ex : 2 compresses stériles, 1 bande, désinfectant..."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                    <p className="rounded-lg bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700">
                      La trousse passera automatiquement en rouge (À réapprovisionner) et Fiona sera notifiée.
                    </p>
                  </>
                )}

                {modal.kind === 'controle' && (
                  <>
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                      {[
                        { label: 'Contenu complet', val: checkComplet, set: setCheckComplet },
                        { label: 'Dates de péremption conformes', val: checkPeremption, set: setCheckPeremption },
                        { label: 'Trousse en bon état', val: checkBonEtat, set: setCheckBonEtat },
                        { label: 'Identification lisible (N° / QR)', val: checkLisible, set: setCheckLisible },
                      ].map((row) => (
                        <div key={row.label} className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-700">{row.label}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => row.set(true)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border ${
                                row.val ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-500 border-slate-200'
                              }`}
                            >
                              Oui
                            </button>
                            <button
                              type="button"
                              onClick={() => row.set(false)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border ${
                                !row.val ? 'bg-red-600 text-white border-red-600' : 'bg-white text-slate-500 border-slate-200'
                              }`}
                            >
                              Non
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Date du contrôle</label>
                      <input
                        type="date"
                        value={dateInput}
                        onChange={(e) => setDateInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Commentaire (optionnel)</label>
                      <textarea
                        rows={2}
                        value={commentInput}
                        onChange={(e) => setCommentInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                  </>
                )}

                {modal.kind === 'restitution' && (
                  <>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">État lors de la restitution</label>
                      <CustomSelect
                        value={restitEtat}
                        onChange={(v) => setRestitEtat(v as any)}
                        className="w-full"
                        options={[
                          { value: 'Restituée', label: 'Restituée (retour en Stock)', dotColor: '#10b981' },
                          { value: 'Perdue', label: 'Perdue (alerte Fiona)', dotColor: '#ef4444' },
                          { value: 'Détériorée', label: 'Détériorée', dotColor: '#f59e0b' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Date</label>
                      <input
                        type="date"
                        value={dateInput}
                        onChange={(e) => setDateInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Commentaire</label>
                      <textarea
                        rows={2}
                        value={commentInput}
                        onChange={(e) => setCommentInput(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                  </>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    disabled={submitting}
                    className="rounded-xl border border-slate-200 px-3.5 py-2 font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSubmitModal()}
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-4 py-2 font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    <span>Enregistrer</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
