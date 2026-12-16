import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Calendar,
  Car,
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
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  BOARD_TROUSSES_ID,
  BOARD_TROUSSES_LOG_ID,
  archiveTrousse,
  attribuerTrousse,
  createTrousse,
  fetchLastControleForTrousse,
  fetchTrousseAssignmentOptions,
  fetchTrousses,
  restituerTrousse,
  type TrousseAssignmentOptions,
  type TrousseControleLog,
  type TrousseItem,
} from '@generated/server/trousses';
import CustomSelect from '@components/CustomSelect';

type AssignMode = 'vehicule' | 'salarie' | 'binome';

type ActionModalState =
  | null
  | { kind: 'create' }
  | { kind: 'attribuer'; item: TrousseItem }
  | { kind: 'controle_detail'; item: TrousseItem }
  | { kind: 'restitution'; item: TrousseItem }
  | { kind: 'qr'; items: TrousseItem[] };

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const fmtShortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }) : 'Jamais';

const trousseQrCache = new Map<string, string>();
async function generateTrousseQrDataUrl(targetUrl: string, size = 240): Promise<string> {
  const key = `${size}|${targetUrl}`;
  const cached = trousseQrCache.get(key);
  if (cached) return cached;
  const dataUrl = await QRCode.toDataURL(targetUrl, {
    width: size,
    margin: 2,
    color: { dark: '#0B2D48', light: '#FFFFFF' },
    errorCorrectionLevel: 'M',
  });
  trousseQrCache.set(key, dataUrl);
  return dataUrl;
}

function TrousseQrImg({ url, alt, className }: { url: string; alt: string; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true;
    generateTrousseQrDataUrl(url, 320).then((d) => active && setSrc(d)).catch(() => {});
    return () => { active = false; };
  }, [url]);
  if (!src) return <div className={className} />;
  return <img src={src} alt={alt} className={className} />;
}

function statutBadge(s: string) {
  const l = s.toLowerCase();
  if (l === 'stock') return 'bg-sky-100 text-sky-700 border-sky-200';
  if (l.includes('attribu')) return 'bg-emerald-100 text-emerald-700 border-emerald-200';
  if (l.includes('contrôl')) return 'bg-amber-100 text-amber-800 border-amber-200';
  if (l.includes('réappro') || l.includes('perdu') || l.includes('détérior'))
    return 'bg-red-100 text-red-700 border-red-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function defaultAssignModeForType(type: string): AssignMode {
  const l = (type || '').toLowerCase();
  if (l.includes('salari') || l.includes('individ')) return 'salarie';
  if (l.includes('véhic') || l.includes('vehic') || l.includes('bin')) return 'vehicule';
  return 'vehicule';
}

export default function TroussesSection() {
  const [trousses, setTrousses] = useState<TrousseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statutFilter, setStatutFilter] = useState<string>('ALL');
  const [modal, setModal] = useState<ActionModalState>(null);
  const [submitting, setSubmitting] = useState(false);

  // Options Véhicules & Salariés pour la modale d'attribution intelligente
  const [assignOpts, setAssignOpts] = useState<TrousseAssignmentOptions>({ vehicules: [], salaries: [] });
  const [loadingOpts, setLoadingOpts] = useState(false);
  const [assignMode, setAssignMode] = useState<AssignMode>('vehicule');
  const [binomeA, setBinomeA] = useState('');
  const [binomeB, setBinomeB] = useState('');

  // Détail du dernier contrôle chargé à la demande
  const [lastCtrlLog, setLastCtrlLog] = useState<TrousseControleLog | null>(null);
  const [loadingLastCtrl, setLoadingLastCtrl] = useState(false);

  // Champs modales
  const todayIso = new Date().toISOString().slice(0, 10);
  const [newCount, setNewCount] = useState(1);
  const [newType, setNewType] = useState('Trousse Binôme (Véhicule)');
  const [affecteInput, setAffecteInput] = useState('');
  const [dateInput, setDateInput] = useState(todayIso);
  const [commentInput, setCommentInput] = useState('');
  const [restitEtat, setRestitEtat] = useState<'Restituée' | 'Perdue' | 'Détériorée'>('Restituée');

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

  const ensureAssignOptions = async () => {
    if (assignOpts.vehicules.length > 0 || assignOpts.salaries.length > 0) return;
    setLoadingOpts(true);
    try {
      const opts = await fetchTrousseAssignmentOptions();
      setAssignOpts(opts);
    } finally {
      setLoadingOpts(false);
    }
  };

  const openAttribuerModal = (t: TrousseItem) => {
    const mode = defaultAssignModeForType(t.type);
    setAssignMode(mode);
    setAffecteInput(t.affecte || '');
    setBinomeA('');
    setBinomeB('');
    setDateInput(todayIso);
    setCommentInput('');
    setModal({ kind: 'attribuer', item: t });
    void ensureAssignOptions();
  };

  const openControleDetailModal = async (t: TrousseItem) => {
    setLastCtrlLog(null);
    setModal({ kind: 'controle_detail', item: t });
    setLoadingLastCtrl(true);
    try {
      const log = await fetchLastControleForTrousse(t.numero);
      setLastCtrlLog(log);
    } finally {
      setLoadingLastCtrl(false);
    }
  };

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

  const handlePrintQrs = async (items: TrousseItem[]) => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      toast.error('Autorisez les fenêtres pop-up pour imprimer les QR Codes.');
      return;
    }
    const qrUrls = await Promise.all(items.map((t) => generateTrousseQrDataUrl(t.qrUrl, 260)));
    const cards = items
      .map(
        (t, idx) => `
        <div class="card">
          <div class="brand">GROUPE FACILITY</div>
          <img src="${qrUrls[idx]}" alt="${t.numero}" />
          <div class="num">${t.numero}</div>
          <div class="sub">${t.type || 'Trousse de secours'}</div>
          <div class="hint">Scanner pour contrôle / utilisation</div>
        </div>
      `
      )
      .join('');
    win.document.write(`<!doctype html><html><head><title>QR Codes Trousses de secours</title><style>
      *{box-sizing:border-box;color:#000 !important;background:#fff !important}
      body{font-family:system-ui,sans-serif;padding:16px;margin:0;color:#000;background:#fff}
      .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
      .card{border:1px dashed #000;border-radius:10px;padding:12px;text-align:center;page-break-inside:avoid;background:#fff}
      .brand{font-size:10px;font-weight:800;letter-spacing:.08em;color:#000;margin-bottom:6px}
      img{width:130px;height:130px;display:block;margin:0 auto;filter:grayscale(100%) contrast(120%)}
      .num{font-size:18px;font-weight:900;margin-top:6px;color:#000}
      .sub{font-size:10px;color:#000;margin-top:2px}
      .hint{font-size:9px;color:#000;margin-top:4px}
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
          await createTrousse({ numero: num, type: newType });
        }
        toast.success(`${count} trousse${count > 1 ? 's' : ''} créée${count > 1 ? 's' : ''} !`);
      } else if (modal.kind === 'attribuer') {
        let finalTarget = affecteInput.trim();
        if (assignMode === 'binome') {
          const pair = [binomeA.trim(), binomeB.trim()].filter(Boolean).join(' & ');
          if (pair) finalTarget = `Binôme : ${pair}`;
        }
        if (!finalTarget) {
          toast.error(
            assignMode === 'vehicule'
              ? 'Sélectionnez ou saisissez un véhicule.'
              : assignMode === 'salarie'
              ? 'Sélectionnez ou saisissez un salarié.'
              : 'Sélectionnez les membres du binôme ou saisissez un nom d’équipe.'
          );
          setSubmitting(false);
          return;
        }
        await attribuerTrousse(modal.item, finalTarget, dateInput, commentInput.trim());
        toast.success(`${modal.item.numero} attribuée à ${finalTarget}`);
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

  const handleArchiveTrousse = (t: TrousseItem) => {
    toast.warning(`Archiver la trousse ${t.numero} ?`, {
      description: 'Elle disparaîtra de la liste active mais son historique restera conservé dans Monday.',
      duration: 10000,
      action: {
        label: 'Archiver',
        onClick: async () => {
          try {
            await archiveTrousse(t.id);
            toast.success(`Trousse ${t.numero} archivée.`);
            await load(true);
          } catch (err: any) {
            toast.error(err?.message || "Impossible d'archiver cette trousse.");
          }
        },
      },
      cancel: {
        label: 'Annuler',
        onClick: () => {},
      },
    });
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
      {/* 7 KPIs cliquables */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <button
          type="button"
          onClick={() => setStatutFilter('ALL')}
          className={`rounded-2xl border bg-white p-3.5 text-left shadow-xs transition-all cursor-pointer ${
            statutFilter === 'ALL' ? 'border-[#0B2D48] ring-1 ring-[#0B2D48]/15' : 'border-slate-200 hover:border-sky-300'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0B2D48] tabular-nums">{kpis.total}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('Stock')}
          className={`rounded-2xl border bg-sky-50/50 p-3.5 text-left shadow-xs transition-all cursor-pointer ${
            statutFilter === 'Stock' ? 'border-sky-500 ring-1 ring-sky-300' : 'border-sky-200 hover:border-sky-400'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700">En stock</p>
          <p className="mt-1 text-2xl font-extrabold text-sky-700 tabular-nums">{kpis.stock}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('Attribuée')}
          className={`rounded-2xl border bg-emerald-50/50 p-3.5 text-left shadow-xs transition-all cursor-pointer ${
            statutFilter === 'Attribuée' ? 'border-emerald-500 ring-1 ring-emerald-300' : 'border-emerald-200 hover:border-emerald-400'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Attribuées</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">{kpis.attribuees}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('CONTROL')}
          className={`rounded-2xl border bg-amber-50/60 p-3.5 text-left shadow-xs transition-all cursor-pointer ${
            statutFilter === 'CONTROL' ? 'border-amber-500 ring-1 ring-amber-300' : 'border-amber-200 hover:border-amber-400'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">À contrôler</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">{kpis.aControler}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('RESTOCK')}
          className={`rounded-2xl border bg-red-50/60 p-3.5 text-left shadow-xs transition-all cursor-pointer ${
            statutFilter === 'RESTOCK' ? 'border-red-500 ring-1 ring-red-300' : 'border-red-200 hover:border-red-400'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-red-700">À réappro.</p>
          <p className="mt-1 text-2xl font-extrabold text-red-600 tabular-nums">{kpis.aReappro}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatutFilter('Perdue')}
          className={`rounded-2xl border bg-white p-3.5 text-left shadow-xs transition-all cursor-pointer ${
            statutFilter === 'Perdue' ? 'border-red-400 ring-1 ring-red-200' : 'border-slate-200 hover:border-red-300'
          }`}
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ajouter trousse(s)</span>
          </button>

          {trousses.length > 0 && (
            <button
              type="button"
              onClick={() => handlePrintQrs(filtered.length > 0 ? filtered : trousses)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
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

      {/* Tableau allégé & lisible (colonne Contrôles & bouton Utilisée retirés, badge Contrôle cliquable) */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">N° Trousse &amp; Type</th>
                <th className="px-4 py-3">Affectation</th>
                <th className="px-4 py-3">Statut &amp; État</th>
                <th className="px-4 py-3 text-right">Actions &amp; Suivi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center">
                    <Package className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                    <p className="text-xs font-bold text-slate-600">Aucune trousse enregistrée</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Cliquez sur « Ajouter trousse(s) » pour générer vos premiers numéros TS-0001 et QR Codes.
                    </p>
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const isVeh = (t.type || '').toLowerCase().includes('véhic') || (t.type || '').toLowerCase().includes('bin');
                  return (
                    <tr
                      key={t.id}
                      className={`transition-colors hover:bg-slate-50 ${
                        t.needsRestock ? 'bg-red-50/50' : t.needsControlSoon ? 'bg-amber-50/35' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                              isVeh ? 'bg-sky-50 text-sky-600' : 'bg-emerald-50 text-emerald-600'
                            }`}
                          >
                            {isVeh ? <Car className="h-4 w-4" /> : <User className="h-4 w-4" />}
                          </span>
                          <div>
                            <p className="font-extrabold text-[#0B2D48]">{t.numero}</p>
                            <p className="text-[11px] text-slate-500">{t.type || '—'}</p>
                          </div>
                        </div>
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
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openAttribuerModal(t)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
                            title={isVeh ? 'Attribuer à un véhicule ou binôme' : 'Attribuer à un salarié'}
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>Attribuer</span>
                          </button>

                          {/* Badge Contrôle cliquable : affiche la fiche du dernier contrôle */}
                          <button
                            type="button"
                            onClick={() => void openControleDetailModal(t)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                              t.needsControlSoon
                                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                            title={`Voir le détail du dernier contrôle (${fmtDate(t.dernierControle)})`}
                          >
                            {t.needsControlSoon ? (
                              <AlertTriangle className="h-3.5 w-3.5" />
                            ) : (
                              <ClipboardCheck className="h-3.5 w-3.5" />
                            )}
                            <span>{t.needsControlSoon ? 'À contrôler' : `Contrôle · ${fmtShortDate(t.dernierControle)}`}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setDateInput(todayIso);
                              setCommentInput('');
                              setRestitEtat('Restituée');
                              setModal({ kind: 'restitution', item: t });
                            }}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Restitution / Perdue / Détériorée"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setModal({ kind: 'qr', items: [t] })}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-[#0B2D48] hover:bg-sky-50 hover:border-sky-200 cursor-pointer"
                            title="Afficher / Imprimer le QR Code"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveTrousse(t)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            title="Archiver cette trousse"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODALE UNIFIÉE (DESIGN SOIGNÉ GROUPE FACILITY) */}
      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => setModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col"
          >
            {/* Header coloré */}
            <div
              className="flex items-center justify-between px-5 py-4 text-white shrink-0"
              style={{
                background:
                  modal.kind === 'controle_detail'
                    ? 'linear-gradient(135deg, #065F46 0%, #059669 100%)'
                    : 'linear-gradient(135deg, #0B2D48 0%, #1B5580 65%, #0097D7 100%)',
              }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 border border-white/25">
                  {modal.kind === 'create' && <Plus className="h-4 w-4" />}
                  {modal.kind === 'attribuer' && <UserCheck className="h-4 w-4" />}
                  {modal.kind === 'controle_detail' && <ClipboardCheck className="h-4 w-4" />}
                  {modal.kind === 'restitution' && <RotateCcw className="h-4 w-4" />}
                  {modal.kind === 'qr' && <QrCode className="h-4 w-4" />}
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold truncate">
                    {modal.kind === 'create' && 'Créer de nouvelles trousses'}
                    {modal.kind === 'attribuer' && `Attribuer ${modal.item.numero}`}
                    {modal.kind === 'controle_detail' && `Dernier contrôle — ${modal.item.numero}`}
                    {modal.kind === 'restitution' && `Restitution — ${modal.item.numero}`}
                    {modal.kind === 'qr' && `QR Code — ${modal.items[0]?.numero}`}
                  </h3>
                  <p className="text-[11px] text-white/80 truncate">
                    {modal.kind === 'attribuer' && `${modal.item.type || 'Trousse'} · relié au Parc Véhicules & Salariés`}
                    {modal.kind === 'controle_detail' && `${modal.item.affecte || 'En stock agence'} · ${modal.item.type}`}
                    {modal.kind === 'create' && 'Numérotation TS-XXXX et QR Code générés automatiquement'}
                    {modal.kind === 'restitution' && 'Retour en stock ou déclaration de perte / détérioration'}
                    {modal.kind === 'qr' && 'Scan smartphone RGPD (sans liste nominative)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-lg p-1.5 bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Corps scrollable */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {modal.kind === 'qr' && (
                <div className="text-center space-y-3">
                  <TrousseQrImg
                    url={modal.items[0].qrUrl}
                    alt={modal.items[0].numero}
                    className="mx-auto h-44 w-44 rounded-2xl border border-slate-200 p-2.5 shadow-xs"
                  />
                  <div>
                    <p className="text-lg font-extrabold text-[#0B2D48]">{modal.items[0].numero}</p>
                    <p className="text-xs text-slate-500 font-semibold">{modal.items[0].type}</p>
                  </div>
                  <p className="text-[11px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                    Scannez ce QR Code avec n&apos;importe quel smartphone pour consulter la fiche, déclarer une utilisation ou valider le contrôle annuel.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handlePrintQrs(modal.items)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 cursor-pointer"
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
                      <span>Tester la page QR</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              )}

              {modal.kind === 'controle_detail' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                        <Calendar className="h-3 w-3 text-emerald-600" /> Dernier contrôle
                      </p>
                      <p className="mt-1 text-sm font-extrabold text-[#0B2D48]">{fmtDate(modal.item.dernierControle)}</p>
                    </div>
                    <div
                      className={`rounded-xl border p-3 ${
                        modal.item.needsControlSoon ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                        <Calendar className="h-3 w-3 text-amber-600" /> Prochain contrôle
                      </p>
                      <p className={`mt-1 text-sm font-extrabold ${modal.item.needsControlSoon ? 'text-amber-800' : 'text-[#0B2D48]'}`}>
                        {fmtDate(modal.item.prochainControle)}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        4 points de vérification
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          modal.item.needsRestock
                            ? 'bg-red-100 text-red-700 border-red-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {modal.item.complete || 'Complète'}
                      </span>
                    </div>

                    {loadingLastCtrl ? (
                      <div className="flex items-center gap-2 py-4 justify-center text-slate-500">
                        <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                        <span>Chargement du dernier rapport...</span>
                      </div>
                    ) : lastCtrlLog ? (
                      <div className="space-y-1.5 pt-1">
                        {[
                          { label: 'Contenu complet', val: lastCtrlLog.contenuComplet },
                          { label: 'Dates de péremption conformes', val: lastCtrlLog.peremptionConforme },
                          { label: 'Trousse en bon état', val: lastCtrlLog.bonEtat },
                          { label: 'Identification / QR lisible', val: lastCtrlLog.idLisible },
                        ].map((pt) => {
                          const ok = pt.val.toLowerCase() === 'oui';
                          return (
                            <div
                              key={pt.label}
                              className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 border border-slate-100"
                            >
                              <span className="font-semibold text-slate-700">{pt.label}</span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                  ok ? 'bg-emerald-100 text-emerald-800' : pt.val ? 'bg-red-100 text-red-700' : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                {pt.val || '—'}
                              </span>
                            </div>
                          );
                        })}
                        {lastCtrlLog.commentaire && (
                          <div className="mt-2 rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-[11.5px] text-sky-900">
                            <strong>Observation :</strong> {lastCtrlLog.commentaire}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="py-3 text-center text-slate-500 text-[11.5px]">
                        <ShieldCheck className="h-6 w-6 text-emerald-500 mx-auto mb-1" />
                        Contrôle initial enregistré le <strong>{fmtDate(modal.item.dernierControle)}</strong>.
                        {modal.item.commentaire && (
                          <p className="mt-1.5 text-slate-600">Note : {modal.item.commentaire}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {modal.item.derniereUtilisation && (
                    <div className="rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5 text-[11.5px] text-red-800 font-semibold">
                      Dernière utilisation signalée le <strong>{fmtDate(modal.item.derniereUtilisation)}</strong>
                      {modal.item.commentaire ? ` — ${modal.item.commentaire}` : ''}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <a
                      href={`https://groupefacility.monday.com/boards/${BOARD_TROUSSES_LOG_ID}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11.5px] font-bold text-emerald-700 hover:underline"
                    >
                      <span>Historique complet Monday</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <div className="flex items-center gap-2">
                      <a
                        href={modal.item.qrUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11.5px] font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        <span>Page QR</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setModal(null)}
                        className="rounded-xl bg-[#0B2D48] px-4 py-1.5 text-[11.5px] font-bold text-white hover:bg-[#0B2D48]/90 cursor-pointer"
                      >
                        Fermer
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {modal.kind === 'create' && (
                <>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1.5">Type de trousse *</label>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { val: 'Trousse Binôme (Véhicule)', label: 'Binôme / Véhicule', icon: Car },
                          { val: 'Trousse Individuelle (Salarié)', label: 'Individuelle / Salarié', icon: User },
                        ].map((opt) => {
                          const Icon = opt.icon;
                          const active = newType === opt.val;
                          return (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() => setNewType(opt.val)}
                              className={`flex items-center gap-2 rounded-xl border p-2.5 text-left font-bold transition-all cursor-pointer ${
                                active
                                  ? 'border-[#0097D7] bg-sky-50 text-[#0B2D48] ring-1 ring-[#0097D7]/30'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <Icon className={`h-4 w-4 ${active ? 'text-[#0097D7]' : 'text-slate-400'}`} />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Nombre de trousses à créer (1 à 20)</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={newCount}
                        onChange={(e) => setNewCount(Number(e.target.value) || 1)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-extrabold text-[#0B2D48]"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Prochain numéro généré : <span className="font-extrabold text-[#0B2D48]">TS-{String(nextNumero()).padStart(4, '0')}</span>
                      </p>
                    </div>
                  </div>
                </>
              )}

              {modal.kind === 'attribuer' && (
                <>
                  {/* Mode d'affectation adapté automatiquement au type de la trousse */}
                  <div>
                    <label className="block font-bold text-slate-700 mb-1.5">Type d&apos;affectation</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'vehicule' as const, label: 'Véhicule', icon: Car },
                          { id: 'salarie' as const, label: 'Salarié', icon: User },
                          { id: 'binome' as const, label: 'Équipe / Binôme', icon: Users },
                        ]
                      ).map((m) => {
                        const Icon = m.icon;
                        const active = assignMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setAssignMode(m.id);
                              setAffecteInput('');
                            }}
                            className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 font-bold transition-all cursor-pointer ${
                              active
                                ? 'border-[#0097D7] bg-sky-50 text-[#0B2D48] ring-1 ring-[#0097D7]/30'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#0097D7]' : 'text-slate-400'}`} />
                            <span>{m.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                    {assignMode === 'vehicule' && (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Véhicule (Parc véhicules Monday) *{' '}
                          {loadingOpts && <span className="font-normal text-slate-400">(chargement...)</span>}
                        </label>
                        <CustomSelect
                          value={affecteInput}
                          onChange={setAffecteInput}
                          searchable
                          allowCreate
                          className="w-full"
                          placeholder="Rechercher une plaque ou un modèle (ex : HB-360-PW)..."
                          options={assignOpts.vehicules.map((v) => ({ value: v.value, label: v.label }))}
                        />
                        {!loadingOpts && assignOpts.vehicules.length > 0 && (
                          <p className="mt-1 text-[10.5px] text-slate-500">
                            {assignOpts.vehicules.length} véhicules chargés depuis « ❎Suivi du parc véhicules ».
                          </p>
                        )}
                      </div>
                    )}

                    {assignMode === 'salarie' && (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Salarié * {loadingOpts && <span className="font-normal text-slate-400">(chargement...)</span>}
                        </label>
                        <CustomSelect
                          value={affecteInput}
                          onChange={setAffecteInput}
                          searchable
                          allowCreate
                          className="w-full"
                          placeholder="Rechercher un salarié..."
                          options={assignOpts.salaries}
                        />
                      </div>
                    )}

                    {assignMode === 'binome' && (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Salarié 1</label>
                            <CustomSelect
                              value={binomeA}
                              onChange={setBinomeA}
                              searchable
                              allowCreate
                              className="w-full"
                              placeholder="Choisir le 1er salarié..."
                              options={assignOpts.salaries}
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 mb-1">Salarié 2 (optionnel)</label>
                            <CustomSelect
                              value={binomeB}
                              onChange={setBinomeB}
                              searchable
                              allowCreate
                              className="w-full"
                              placeholder="Choisir le 2e salarié..."
                              options={assignOpts.salaries}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Ou libellé d&apos;équipe libre</label>
                          <input
                            type="text"
                            value={affecteInput}
                            onChange={(e) => setAffecteInput(e.target.value)}
                            placeholder="Ex : Équipe Vitrerie Nord"
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                          />
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Date d&apos;attribution</label>
                        <input
                          type="date"
                          value={dateInput}
                          onChange={(e) => setDateInput(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Observations</label>
                        <input
                          type="text"
                          value={commentInput}
                          onChange={(e) => setCommentInput(e.target.value)}
                          placeholder="Optionnel..."
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}

              {modal.kind === 'restitution' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1.5">État lors de la restitution</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { val: 'Restituée' as const, activeCls: 'border-emerald-500 bg-emerald-50 text-emerald-800' },
                          { val: 'Perdue' as const, activeCls: 'border-red-500 bg-red-50 text-red-700' },
                          { val: 'Détériorée' as const, activeCls: 'border-amber-500 bg-amber-50 text-amber-800' },
                        ]
                      ).map((st) => (
                        <button
                          key={st.val}
                          type="button"
                          onClick={() => setRestitEtat(st.val)}
                          className={`rounded-xl border py-2 font-bold text-center cursor-pointer ${
                            restitEtat === st.val ? st.activeCls : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {st.val}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Date</label>
                    <input
                      type="date"
                      value={dateInput}
                      onChange={(e) => setDateInput(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Commentaire</label>
                    <textarea
                      rows={2}
                      value={commentInput}
                      onChange={(e) => setCommentInput(e.target.value)}
                      placeholder="Précisions éventuelles..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                    />
                  </div>
                </div>
              )}

              {modal.kind !== 'qr' && modal.kind !== 'controle_detail' && (
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    disabled={submitting}
                    className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSubmitModal()}
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-4 py-2 font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    <span>Enregistrer</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
