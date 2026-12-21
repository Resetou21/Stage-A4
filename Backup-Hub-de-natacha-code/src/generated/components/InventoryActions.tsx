import { useEffect, useMemo, useState } from 'react';
import {
  Info,
  Check,
  Clock,
  Package,
  FileEdit,
  Loader2,
  LayoutGrid,
  Table,
  ExternalLink,
  X,
  History,
  RotateCcw,
  Pencil,
  Calendar,
  CheckCircle2,
  Save,
  MessageSquarePlus,
  Send,
} from 'lucide-react';
import { normalize } from '@generated/lib/normalize';
import { toast } from 'sonner';
import {
  addInventoryActionNote,
  getInventoryActionNotes,
  getInventoryActions,
  markActionDone,
  markAvenantDemande,
  updateInventoryActionRecord,
  type ActionNoteEntry,
} from '@generated/server/inventory';
import { Dialog, DialogContent, DialogTitle, DialogClose } from '@components/ui/dialog';

type Actions = Awaited<ReturnType<typeof getInventoryActions>>;
type ActionRow = Actions['rows'][number];

function computePreviewFromQty(stockReel: number, contrat: number) {
  const stockMini = contrat > 0 ? Math.max(1, Math.round((contrat / 12) * 2)) : 0;
  const aRecuperer = stockMini > 0 && stockReel > stockMini ? Math.round(stockReel - stockMini) : 0;
  const mois = contrat > 0 && aRecuperer > 0 ? Math.round(((aRecuperer * 12) / contrat) * 10) / 10 : null;
  const cap = Math.round(contrat * 0.25);
  const avenant = aRecuperer > contrat * 0.25 ? cap : aRecuperer;
  return { stockMini, aRecuperer, mois, avenant };
}

export default function InventoryActions({
  firstName,
  onChanged,
  onAvenantDemandeChanged,
  onReload,
  search = '',
  preloaded = null,
}: {
  firstName: string;
  onChanged?: (doneId?: string) => void;
  onAvenantDemandeChanged?: (rowId: string, demande: boolean) => void;
  onReload?: () => void;
  search?: string;
  preloaded?: Actions | null;
}) {
  const [data, setData] = useState<Actions | null>(preloaded);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [busyDemandeIds, setBusyDemandeIds] = useState<Set<string>>(new Set());
  const [demandeOverrides, setDemandeOverrides] = useState<Record<string, boolean>>({});
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(!preloaded);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [sectionTab, setSectionTab] = useState<'todo' | 'history'>('todo');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'all' | 'À récupérer' | 'Avenant'>('all');
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null);
  const [notesByItemId, setNotesByItemId] = useState<Record<string, ActionNoteEntry[]>>({});
  const [notesLoading, setNotesLoading] = useState(false);
  const [modalNoteDraft, setModalNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [expandedHistoryNotesIds, setExpandedHistoryNotesIds] = useState<Set<string>>(new Set());

  // Modale d'édition simple (historique ou correction directe)
  const [editingRow, setEditingRow] = useState<ActionRow | null>(null);
  const [editDone, setEditDone] = useState<boolean>(true);
  const [editAvenantDemande, setEditAvenantDemande] = useState<boolean>(false);
  const [editQuantities, setEditQuantities] = useState<Record<string, string>>({});
  const [editNoteDraft, setEditNoteDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const isAvenantDemande = (r: ActionRow) =>
    demandeOverrides[r.id] !== undefined ? demandeOverrides[r.id] : Boolean(r.avenantDemande);

  const getNotesForRow = (r: ActionRow): ActionNoteEntry[] => {
    const all = notesByItemId[r.itemId] || [];
    return all.filter((n) => n.actionType === r.type || n.actionType === 'Général');
  };

  const appendNoteLocally = (entry: ActionNoteEntry) => {
    setNotesByItemId((prev) => {
      const existing = prev[entry.itemId] || [];
      return {
        ...prev,
        [entry.itemId]: [entry, ...existing.filter((n) => n.id !== entry.id)],
      };
    });
  };

  const openEditModal = (r: ActionRow) => {
    setEditingRow(r);
    setEditDone(Boolean(r.done));
    setEditAvenantDemande(isAvenantDemande(r));
    setEditNoteDraft('');
    const initQty: Record<string, string> = {};
    for (const v of r.values) {
      if (v.invKey) {
        initQty[v.invKey] = String(v.stockReel ?? 0);
      }
    }
    setEditQuantities(initQty);
  };

  const handleAddNoteForSelected = async (r: ActionRow) => {
    const clean = modalNoteDraft.trim();
    if (!clean || savingNote) return;
    setSavingNote(true);
    try {
      const created = await addInventoryActionNote({
        data: { itemId: r.itemId, type: r.type, text: clean },
      });
      if (created) appendNoteLocally(created);
      setModalNoteDraft('');
      toast.success(`Action entreprise enregistrée pour ${r.chantier}`);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || "Impossible d'enregistrer l'action entreprise.");
    } finally {
      setSavingNote(false);
    }
  };

  const refreshFromServer = async () => {
    try {
      const fresh = await getInventoryActions({ data: { firstName } });
      if (fresh) {
        setCompletedIds(new Set());
        setCheckedIds(new Set());
        setData(fresh);
      }
    } catch (err) {
      console.warn('Erreur rafraîchissement actions inventaire:', err);
    }
    onReload?.();
  };

  const handleSaveEdit = async () => {
    if (!editingRow || savingEdit) return;
    setSavingEdit(true);
    try {
      const quantities: Record<string, number> = {};
      for (const [k, rawVal] of Object.entries(editQuantities)) {
        const cleaned = rawVal.replace(',', '.').trim();
        if (cleaned !== '') {
          const parsed = Number(cleaned);
          if (Number.isFinite(parsed) && parsed >= 0) {
            quantities[k] = parsed;
          }
        }
      }

      const res = await updateInventoryActionRecord({
        data: {
          itemId: editingRow.itemId,
          itemIds: editingRow.itemIds,
          type: editingRow.type,
          done: editDone,
          avenantDemande: editingRow.type === 'Avenant' ? editAvenantDemande : undefined,
          quantities: Object.keys(quantities).length > 0 ? quantities : undefined,
          actionNote: editNoteDraft.trim() || undefined,
        },
      });
      if (res?.createdNote) {
        appendNoteLocally(res.createdNote);
      }

      toast.success(
        editDone
          ? `Modifications enregistrées pour ${editingRow.chantier}`
          : `${editingRow.chantier} remis dans « À traiter »`
      );
      setEditNoteDraft('');
      setEditingRow(null);
      await refreshFromServer();
    } catch (e) {
      console.error(e);
      toast.error("Erreur lors de l'enregistrement des modifications.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRevertToTodo = async (r: ActionRow) => {
    if (busyIds.has(r.id)) return;
    setBusyIds((s) => new Set(s).add(r.id));
    try {
      await markActionDone({ data: { itemId: r.itemId, itemIds: r.itemIds, type: r.type, done: false } });
      toast.success(`Action « ${r.type} » remise dans « À traiter » pour ${r.chantier}`);
      await refreshFromServer();
    } catch (e) {
      console.error(e);
      toast.error("Impossible d'annuler la validation.");
    } finally {
      setBusyIds((s) => {
        const next = new Set(s);
        next.delete(r.id);
        return next;
      });
    }
  };

  const toggleAvenantDemande = async (r: ActionRow) => {
    if (busyDemandeIds.has(r.id)) return;
    const nextVal = !isAvenantDemande(r);
    setBusyDemandeIds((s) => new Set(s).add(r.id));
    setDemandeOverrides((prev) => ({ ...prev, [r.id]: nextVal }));

    try {
      await markAvenantDemande({ data: { itemId: r.itemId, itemIds: r.itemIds, demande: nextVal } });
      onAvenantDemandeChanged?.(r.id, nextVal);
      setData((d) =>
        d
          ? {
              ...d,
              rows: d.rows.map((x) => (x.id === r.id ? { ...x, avenantDemande: nextVal } : x)),
            }
          : d
      );
      toast.success(
        nextVal
          ? `Avenant marqué comme demandé (en cours) pour ${r.chantier}`
          : `Statut « Avenant demandé » retiré pour ${r.chantier}`
      );
    } catch (e) {
      console.error(e);
      setDemandeOverrides((prev) => ({ ...prev, [r.id]: !nextVal }));
      toast.error("Échec de la mise à jour « Avenant demandé »");
    } finally {
      setBusyDemandeIds((s) => {
        const next = new Set(s);
        next.delete(r.id);
        return next;
      });
    }
  };

  const markDone = async (r: ActionRow, actionNote?: string): Promise<boolean> => {
    if (busyIds.has(r.id)) return false;
    const prev = data;
    setBusyIds((s) => new Set(s).add(r.id));
    setCheckedIds((s) => new Set(s).add(r.id));
    setCompletedIds((s) => new Set(s).add(r.id));

    // Suppression optimiste + ajout immédiat dans l'historique des faits
    setTimeout(() => {
      setData((d) => {
        if (!d) return d;
        const remaining = d.rows.filter((x) => x.id !== r.id);
        const doneCopy: ActionRow = { ...r, id: `${r.id}-done`, done: true };
        const nextHistory = [
          doneCopy,
          ...(d.historyRows || []).filter((h) => !(h.itemId === r.itemId && h.type === r.type)),
        ];
        return {
          ...d,
          count: remaining.length,
          rows: remaining,
          historyRows: nextHistory,
        };
      });
    }, 150);

    try {
      const res = await markActionDone({
        data: {
          itemId: r.itemId,
          itemIds: r.itemIds,
          type: r.type,
          done: true,
          actionNote: actionNote?.trim() || undefined,
        },
      });
      if (res?.createdNote) {
        appendNoteLocally(res.createdNote);
      }
      onChanged?.(r.id);
      toast.success(`Action « ${r.type} » enregistrée pour ${r.chantier}`);
      return true;
    } catch (e) {
      console.error(e);
      setData(prev);
      setCheckedIds((s) => {
        const next = new Set(s);
        next.delete(r.id);
        return next;
      });
      setCompletedIds((s) => {
        const next = new Set(s);
        next.delete(r.id);
        return next;
      });
      toast.error("Échec de l'enregistrement");
      return false;
    } finally {
      setBusyIds((s) => {
        const next = new Set(s);
        next.delete(r.id);
        return next;
      });
    }
  };

  useEffect(() => {
    if (preloaded) {
      const remainingRows = preloaded.rows.filter((x) => !completedIds.has(x.id));
      setData({
        ...preloaded,
        rows: remainingRows,
        count: remainingRows.length,
        historyRows: preloaded.historyRows || [],
      });
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    getInventoryActions({ data: { firstName } })
      .then((r) => {
        if (active && r) {
          const remainingRows = r.rows.filter((x) => !completedIds.has(x.id));
          setData({
            ...r,
            rows: remainingRows,
            count: remainingRows.length,
            historyRows: r.historyRows || [],
          });
        }
      })
      .catch((e) => {
        console.error(e);
        if (active) setError('Impossible de charger les actions.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [firstName, preloaded]);

  // Chargement léger de l'historique des « Actions entreprises » (Monday Updates) pour toutes les fiches visibles
  const allActionItemIdsKey = useMemo(() => {
    const ids = new Set<string>();
    for (const r of data?.rows || []) ids.add(r.itemId);
    for (const r of data?.historyRows || []) ids.add(r.itemId);
    return Array.from(ids).sort().join(',');
  }, [data?.rows, data?.historyRows]);

  useEffect(() => {
    if (!allActionItemIdsKey) return;
    let active = true;
    setNotesLoading(true);
    getInventoryActionNotes({ data: { itemIds: allActionItemIdsKey.split(',') } })
      .then((map) => {
        if (active && map) {
          setNotesByItemId((prev) => ({ ...prev, ...map }));
        }
      })
      .catch((err) => {
        console.warn('Impossible de charger les actions entreprises:', err);
      })
      .finally(() => {
        if (active) setNotesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [allActionItemIdsKey]);

  useEffect(() => {
    setModalNoteDraft('');
  }, [selectedActionId]);

  const filteredRows = useMemo(() => {
    return (data?.rows || [])
      .filter((r) => !completedIds.has(r.id))
      .filter((r) => normalize(r.chantier).includes(normalize(search)))
      .sort((a, b) => (a.type === b.type ? 0 : a.type === 'À récupérer' ? -1 : 1));
  }, [data?.rows, completedIds, search]);

  const filteredHistoryRows = useMemo(() => {
    return (data?.historyRows || [])
      .filter((r) => (historyTypeFilter === 'all' ? true : r.type === historyTypeFilter))
      .filter((r) => normalize(r.chantier).includes(normalize(search)));
  }, [data?.historyRows, historyTypeFilter, search]);

  const totalHistoryCount = (data?.historyRows || []).length;
  const historyRecupCount = (data?.historyRows || []).filter((r) => r.type === 'À récupérer').length;
  const historyAvenantCount = (data?.historyRows || []).filter((r) => r.type === 'Avenant').length;

  const selectedAction = useMemo(() => {
    return (
      filteredRows.find((r) => r.id === selectedActionId) ??
      (data?.historyRows || []).find((r) => r.id === selectedActionId) ??
      null
    );
  }, [filteredRows, data?.historyRows, selectedActionId]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (loading) {
    return (
      <div className="space-y-3" aria-label="Chargement">
        {['a', 'b', 'c'].map((k) => (
          <div key={k} className="h-24 animate-pulse rounded-2xl bg-muted/60 border border-border" />
        ))}
      </div>
    );
  }
  if (!data || (data.rows.length === 0 && totalHistoryCount === 0)) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-muted/20 p-8 text-center text-sm text-muted-foreground">
        Aucune action en attente ni d&apos;historique d&apos;avenants ou de récupérations pour ce secteur.
      </div>
    );
  }

  const totalRefs = filteredRows.reduce((sum, r) => sum + r.values.length, 0);
  const avenantsDemandesCount = filteredRows.filter((r) => r.type === 'Avenant' && isAvenantDemande(r)).length;

  return (
    <div className="space-y-4">
      {/* Barre de navigation principale : À traiter vs Historique des faits */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
        <div className="inline-flex items-center gap-1 bg-muted p-1 rounded-xl self-start shadow-2xs">
          <button
            type="button"
            onClick={() => setSectionTab('todo')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              sectionTab === 'todo'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Clock className="h-3.5 w-3.5 text-amber-600" />
            <span>À traiter</span>
            <span
              className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-black tabular-nums ${
                sectionTab === 'todo' ? 'bg-primary/15 text-primary' : 'bg-background text-muted-foreground'
              }`}
            >
              {filteredRows.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSectionTab('history')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              sectionTab === 'history'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <History className="h-3.5 w-3.5 text-emerald-600" />
            <span>Historique faits</span>
            <span
              className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-black tabular-nums ${
                sectionTab === 'history' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-background text-muted-foreground'
              }`}
            >
              {totalHistoryCount}
            </span>
          </button>
        </div>

        {/* Contrôles secondaires selon l'onglet actif */}
        {sectionTab === 'todo' ? (
          <div className="inline-flex items-center gap-1 bg-muted p-1 rounded-xl self-start sm:self-auto shrink-0 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5 text-primary" />
              <span>Fiches</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Table className="h-3.5 w-3.5" />
              <span>Tableau ({data.columns.length} col.)</span>
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1 bg-muted p-1 rounded-xl self-start sm:self-auto shrink-0 shadow-2xs flex-wrap">
            <button
              type="button"
              onClick={() => setHistoryTypeFilter('all')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                historyTypeFilter === 'all' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Tous ({totalHistoryCount})
            </button>
            <button
              type="button"
              onClick={() => setHistoryTypeFilter('À récupérer')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                historyTypeFilter === 'À récupérer' ? 'bg-card text-emerald-700 dark:text-emerald-300 shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Package className="h-3 w-3" />
              <span>Récupérations ({historyRecupCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setHistoryTypeFilter('Avenant')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                historyTypeFilter === 'Avenant' ? 'bg-card text-blue-700 dark:text-blue-300 shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <FileEdit className="h-3 w-3" />
              <span>Avenants ({historyAvenantCount})</span>
            </button>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* ONGLET 1 : ACTIONS À TRAITER                                       */}
      {/* ================================================================= */}
      {sectionTab === 'todo' && (
        <>
          {filteredRows.length === 0 ? (
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-6 text-center space-y-2.5">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-extrabold text-foreground">
                {search.trim() ? 'Aucune action en attente ne correspond à cette recherche' : 'Toutes les actions sont traitées !'}
              </p>
              {totalHistoryCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSectionTab('history')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-card border border-border px-4 py-2 text-xs font-bold text-primary hover:bg-muted transition cursor-pointer shadow-2xs"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>Voir l&apos;historique des {totalHistoryCount} action{totalHistoryCount > 1 ? 's' : ''} faite{totalHistoryCount > 1 ? 's' : ''} →</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap px-1">
                <span className="bg-primary/10 text-primary font-bold px-2.5 py-0.5 rounded-full text-[11px]">
                  {totalRefs} référence{totalRefs > 1 ? 's' : ''} concernée{totalRefs > 1 ? 's' : ''}
                </span>
                {avenantsDemandesCount > 0 && (
                  <span className="inline-flex items-center gap-1 bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-300/70 font-bold px-2.5 py-0.5 rounded-full text-[11px]">
                    <Clock className="h-3 w-3" />
                    <span>{avenantsDemandesCount} avenant{avenantsDemandesCount > 1 ? 's' : ''} demandé{avenantsDemandesCount > 1 ? 's' : ''} en cours</span>
                  </span>
                )}
              </div>

              {viewMode === 'cards' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {filteredRows.map((r) => {
                    const isRecup = r.type === 'À récupérer';
                    const isBusy = busyIds.has(r.id);
                    const isBusyDemande = busyDemandeIds.has(r.id);
                    const isChecked = checkedIds.has(r.id);
                    const demande = !isRecup && isAvenantDemande(r);

                    return (
                      <div
                        key={r.id}
                        onClick={() => setSelectedActionId(r.id)}
                        className={`group rounded-2xl border-2 transition-all p-4 sm:p-4.5 bg-card hover:bg-muted/20 cursor-pointer shadow-xs flex flex-col justify-between gap-3 ${
                          isRecup
                            ? 'border-emerald-500/30 hover:border-emerald-500/70'
                            : demande
                              ? 'border-amber-500/50 hover:border-amber-500/80'
                              : 'border-blue-500/30 hover:border-blue-500/70'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`flex h-11 w-11 items-center justify-center rounded-xl font-bold shrink-0 shadow-xs ${
                                isRecup
                                  ? 'bg-emerald-500/15 text-emerald-600'
                                  : demande
                                    ? 'bg-amber-500/15 text-amber-600'
                                    : 'bg-blue-500/15 text-blue-600'
                              }`}
                            >
                              {isRecup ? <Package className="h-5 w-5" /> : <FileEdit className="h-5 w-5" />}
                            </div>
                            <div className="min-w-0">
                              <h4 className="font-extrabold text-base text-foreground tracking-tight truncate group-hover:text-primary transition-colors">
                                {r.chantier}
                              </h4>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-bold ${
                                    isRecup
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-blue-600 dark:text-blue-400'
                                  }`}
                                >
                                  <span>{isRecup ? 'À récupérer sur site' : 'Avenant de diminution'}</span>
                                </span>
                                {demande && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300 border border-amber-300/70">
                                    <Clock className="h-2.5 w-2.5" />
                                    <span>Avenant demandé • En cours</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-muted border border-border px-2 text-xs font-extrabold text-foreground tabular-nums shrink-0">
                            {r.values.length} réf.
                          </span>
                        </div>

                        <div className="space-y-1.5 pt-1">
                          {r.values.map((v) => (
                            <div
                              key={v.name}
                              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-muted/40 border border-border/80 text-xs hover:bg-muted/60 transition-colors"
                            >
                              <span className="font-extrabold text-foreground truncate mr-2" title={v.name}>
                                {v.name}
                              </span>
                              <span className="font-black text-primary font-mono text-xs shrink-0 bg-card px-2.5 py-1 rounded-lg border border-border shadow-2xs">
                                {v.value}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Zone Action entreprise (aperçu concret + accès rapide) */}
                        {(() => {
                          const rowNotes = getNotesForRow(r);
                          const latestNote = rowNotes[0];
                          return latestNote ? (
                            <div className="rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 font-extrabold text-[11px] text-primary">
                                  <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
                                  <span>Action entreprise</span>
                                </span>
                                <span className="text-[10.5px] font-semibold text-muted-foreground shrink-0">
                                  {latestNote.dateFormatted}
                                  {rowNotes.length > 1 ? ` · ${rowNotes.length} notes` : ''}
                                </span>
                              </div>
                              <p className="text-foreground/90 leading-snug line-clamp-2 break-words whitespace-pre-line">
                                {latestNote.text}
                              </p>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedActionId(r.id);
                              }}
                              className="w-full flex items-center justify-between gap-2 rounded-xl border border-dashed border-border hover:border-primary/50 bg-muted/20 hover:bg-primary/5 px-3 py-2 text-[11.5px] font-semibold text-muted-foreground hover:text-primary transition cursor-pointer text-left"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
                                <span>Noter une action entreprise…</span>
                              </span>
                              <span className="text-[10.5px] font-bold opacity-80">+ Ajouter</span>
                            </button>
                          );
                        })()}

                        <div className="flex items-center justify-between gap-2 flex-wrap pt-2.5 border-t border-border/60 text-xs">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditModal(r);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-primary transition cursor-pointer"
                            title="Corriger une quantité saisie par erreur"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Corriger</span>
                          </button>

                          <div className="flex items-center gap-2 flex-wrap">
                            {!isRecup && (
                              <label
                                onClick={(e) => e.stopPropagation()}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl font-bold text-xs transition-all border cursor-pointer select-none ${
                                  demande
                                    ? 'bg-amber-100 border-amber-400 text-amber-900 dark:bg-amber-900/40 dark:border-amber-600 dark:text-amber-200'
                                    : 'bg-muted/50 hover:bg-muted border-border text-muted-foreground hover:text-foreground'
                                }`}
                                title="Cocher lorsque la demande d'avenant est envoyée et en cours de traitement"
                              >
                                {isBusyDemande ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
                                ) : (
                                  <input
                                    type="checkbox"
                                    checked={demande}
                                    disabled={isBusyDemande}
                                    onChange={() => void toggleAvenantDemande(r)}
                                    className="h-3.5 w-3.5 rounded accent-amber-600 cursor-pointer"
                                  />
                                )}
                                <span>Avenant demandé</span>
                              </label>
                            )}

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void markDone(r);
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-xs transition-all shadow-2xs cursor-pointer ${
                                isChecked
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-primary/10 hover:bg-primary/20 text-primary'
                              }`}
                            >
                              {isBusy ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  <span>En cours...</span>
                                </>
                              ) : isChecked ? (
                                <>
                                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                                  <span>Fait !</span>
                                </>
                              ) : (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Marquer fait</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-[var(--radius-md)] border border-border shadow-sm">
                  <table className="w-full min-w-max text-center text-sm">
                    <thead className="bg-muted/70 text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Réalisé (Réf.)</th>
                        <th className="px-3 py-2 font-semibold text-left">Site (Cliquer = Fiche)</th>
                        <th className="px-3 py-2 font-semibold">Type</th>
                        <th className="px-3 py-2 font-semibold text-left">Action entreprise</th>
                        {data.columns.map((c) => (
                          <th key={c} className="px-3 py-2 font-semibold">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((r) => (
                        <tr key={r.id} className="border-t border-border hover:bg-muted/30">
                          <td className="px-3 py-2.5">
                            <div className="flex items-center justify-center gap-2">
                              <input
                                type="checkbox"
                                checked={checkedIds.has(r.id)}
                                disabled={busyIds.has(r.id)}
                                onChange={(e) => {
                                  if (e.target.checked) void markDone(r);
                                }}
                                aria-label={`Marquer ${r.type} réalisé pour ${r.chantier}`}
                                className="h-5 w-5 cursor-pointer accent-[hsl(var(--primary))]"
                              />
                              <span
                                className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/10 px-1.5 text-[11px] font-bold text-primary tabular-nums"
                                title={`${r.values.length} référence(s) concernée(s)`}
                              >
                                {r.values.length}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-left">
                            <button
                              type="button"
                              onClick={() => setSelectedActionId(r.id)}
                              className="hover:text-primary hover:underline font-bold text-left inline-flex items-center gap-1.5 cursor-pointer text-foreground"
                              title="Ouvrir la fiche de cette action en pop-up"
                            >
                              <span>{r.chantier}</span>
                              <ExternalLink className="h-3 w-3 text-muted-foreground opacity-60 hover:opacity-100" />
                            </button>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-col items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-bold cursor-help transition-opacity hover:opacity-90 ${
                                  r.type === 'Avenant'
                                    ? 'text-blue-600 dark:text-blue-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                                title={
                                  r.type === 'Avenant'
                                    ? 'Avenant de diminution à faire (Attention : le nombre indiqué est le nombre annuel = revoir contrat)'
                                    : 'À récupérer sur site'
                                }
                              >
                                <span>{r.type}</span>
                                <Info className="h-3.5 w-3.5 opacity-80 shrink-0" />
                              </span>
                              {r.type === 'Avenant' && (
                                <label className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={isAvenantDemande(r)}
                                    disabled={busyDemandeIds.has(r.id)}
                                    onChange={() => void toggleAvenantDemande(r)}
                                    className="h-3.5 w-3.5 rounded accent-amber-600 cursor-pointer"
                                  />
                                  <span>Demandé</span>
                                </label>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-left max-w-[230px]">
                            {(() => {
                              const rowNotes = getNotesForRow(r);
                              const latest = rowNotes[0];
                              return (
                                <button
                                  type="button"
                                  onClick={() => setSelectedActionId(r.id)}
                                  className="text-left w-full group cursor-pointer"
                                  title={latest ? latest.text : 'Renseigner une action entreprise'}
                                >
                                  {latest ? (
                                    <div className="text-xs text-foreground line-clamp-2 break-words group-hover:text-primary transition-colors">
                                      <span className="font-semibold">{latest.text}</span>
                                      {rowNotes.length > 1 && (
                                        <span className="ml-1.5 inline-block rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                                          +{rowNotes.length - 1}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground group-hover:text-primary">
                                      <MessageSquarePlus className="h-3 w-3" />
                                      <span>Noter…</span>
                                    </span>
                                  )}
                                </button>
                              );
                            })()}
                          </td>
                          {data.columns.map((c) => (
                            <td key={c} className="px-3 py-2.5 tabular-nums">
                              {r.values.find((v) => v.name === c)?.value ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* ONGLET 2 : HISTORIQUE DES AVENANTS & RÉCUPÉRATIONS FAITES          */}
      {/* ================================================================= */}
      {sectionTab === 'history' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground flex items-center justify-between gap-2 flex-wrap">
            <span className="flex items-center gap-2">
              <Info className="h-4 w-4 text-primary shrink-0" />
              <span>
                Retrouvez toutes les récupérations et avenants déjà validés. En cas d&apos;erreur de coche ou de quantité, cliquez sur <strong>Modifier</strong> ou <strong>Remettre à faire</strong>.
              </span>
            </span>
          </div>

          {filteredHistoryRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-muted/20 p-8 text-center text-xs text-muted-foreground">
              Aucune action réalisée trouvée avec ces filtres.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredHistoryRows.map((r) => {
                const isRecup = r.type === 'À récupérer';
                const isBusy = busyIds.has(r.id);

                return (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-border bg-card p-4 shadow-2xs flex flex-col justify-between gap-3 hover:border-primary/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`flex h-10 w-10 items-center justify-center rounded-xl shrink-0 ${
                            isRecup ? 'bg-emerald-500/15 text-emerald-600' : 'bg-blue-500/15 text-blue-600'
                          }`}
                        >
                          {isRecup ? <Package className="h-5 w-5" /> : <FileEdit className="h-5 w-5" />}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-extrabold text-sm sm:text-base text-foreground truncate">
                            {r.chantier}
                          </h4>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold border ${
                                isRecup
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                  : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25'
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>{isRecup ? 'Récupération faite' : 'Avenant réalisé'}</span>
                            </span>
                            {r.dateFormatted && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
                                <Calendar className="h-3 w-3" />
                                <span>{r.dateFormatted}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-muted border border-border px-2 text-[11px] font-bold text-muted-foreground tabular-nums shrink-0">
                        {r.values.length} réf.
                      </span>
                    </div>

                    {/* Liste compacte des produits validés */}
                    <div className="space-y-1.5">
                      {r.values.map((v) => (
                        <div
                          key={v.name}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-muted/35 border border-border/70 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-foreground truncate block" title={v.productName || v.name}>
                              {v.productName || v.name}
                            </span>
                            {typeof v.stockReel === 'number' && (
                              <span className="text-[10.5px] text-muted-foreground">
                                Relevé : {v.stockReel} u.{v.contrat > 0 ? ` · Contrat : ${v.contrat}/an` : ''}
                              </span>
                            )}
                          </div>
                          <span className="font-black text-primary font-mono text-xs shrink-0 bg-card px-2.5 py-1 rounded-lg border border-border">
                            {v.value}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Historique concret des actions entreprises */}
                    {(() => {
                      const rowNotes = getNotesForRow(r);
                      const isExpanded = expandedHistoryNotesIds.has(r.id);
                      const visibleNotes = isExpanded ? rowNotes : rowNotes.slice(0, 1);

                      return (
                        <div className="rounded-xl border border-border/80 bg-muted/20 p-3 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-extrabold text-[11px] text-foreground">
                              <MessageSquarePlus className="h-3.5 w-3.5 text-primary" />
                              <span>
                                Action entreprise{rowNotes.length > 0 ? ` (${rowNotes.length})` : ''}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedActionId(r.id)}
                              className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                            >
                              {rowNotes.length > 0 ? '+ Compléter' : '+ Renseigner'}
                            </button>
                          </div>

                          {rowNotes.length === 0 ? (
                            <p className="text-[11px] text-muted-foreground italic">
                              {notesLoading ? 'Chargement de l’historique…' : 'Aucune action concrète renseignée pour le moment.'}
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {visibleNotes.map((n) => (
                                <div key={n.id} className="rounded-lg bg-card border border-border/70 px-2.5 py-2 space-y-0.5">
                                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground font-semibold">
                                    <span className="truncate">{n.authorName}</span>
                                    <span className="shrink-0">{n.dateFormatted}</span>
                                  </div>
                                  <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap break-words">
                                    {n.text}
                                  </p>
                                </div>
                              ))}
                              {rowNotes.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedHistoryNotesIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(r.id)) next.delete(r.id);
                                      else next.add(r.id);
                                      return next;
                                    })
                                  }
                                  className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                                >
                                  {isExpanded
                                    ? 'Masquer les notes précédentes'
                                    : `Voir tout l’historique (${rowNotes.length} entrées)`}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Actions simples de correction */}
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-2.5 border-t border-border/60">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRevertToTodo(r)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 transition cursor-pointer disabled:opacity-50"
                        title="Annuler la validation par erreur et remettre dans « À traiter »"
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                        <span>Remettre à faire</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(r)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/60 hover:bg-muted px-3 py-1.5 text-xs font-bold text-foreground transition cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5 text-primary" />
                        <span>Modifier</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* 3. MODALE POP-UP DÉDIÉE : FICHE D'ACTION DU SITE SÉLECTIONNÉ       */}
      {/* ================================================================= */}
      <Dialog open={!!selectedAction} onOpenChange={(open) => !open && setSelectedActionId(null)}>
        <DialogContent className="max-w-xl w-full p-0 overflow-hidden flex flex-col max-h-[85vh]">
          <div className="p-4 sm:p-5 border-b border-border bg-card/95 flex items-center justify-between gap-3 shrink-0 pr-12">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`h-11 w-11 rounded-xl flex items-center justify-center font-bold shrink-0 ${
                  selectedAction?.type === 'À récupérer'
                    ? 'bg-emerald-500/15 text-emerald-600'
                    : 'bg-blue-500/15 text-blue-600'
                }`}
              >
                {selectedAction?.type === 'À récupérer' ? (
                  <Package className="h-5 w-5" />
                ) : (
                  <FileEdit className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <DialogTitle className="font-extrabold text-base sm:text-lg text-foreground truncate">
                  {selectedAction?.chantier}
                </DialogTitle>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold ${
                      selectedAction?.type === 'À récupérer'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-blue-600 dark:text-blue-400'
                    }`}
                  >
                    <span>
                      {selectedAction?.type === 'À récupérer'
                        ? 'À récupérer sur site'
                        : 'Avenant de diminution'}
                    </span>
                  </span>
                  <span className="text-[11px] text-muted-foreground font-semibold">
                    • {selectedAction?.values.length} référence(s) {selectedAction?.done ? 'validée(s)' : 'à traiter'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {selectedAction && (
            <div className="p-4 sm:p-6 flex-1 overflow-y-auto space-y-4 text-xs pb-24 sm:pb-8">
              <div className="p-3 rounded-xl border border-border/80 bg-card flex items-start gap-2.5 text-xs text-foreground shadow-2xs">
                <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                <div className="leading-relaxed">
                  {selectedAction.type === 'À récupérer' ? (
                    <span>
                      <strong className="text-foreground font-black">Stock en surplus à récupérer sur site :</strong> Le chiffre entre parenthèses
                      indique à combien de mois de consommation correspond ce stock.
                    </span>
                  ) : (
                    <span>
                      <strong className="text-foreground font-black">Avenant de diminution à établir :</strong> Le nombre indiqué correspond à la diminution
                      annuelle recommandée pour réviser le contrat avec le client.
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Détail des références concernées :
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedAction;
                      setSelectedActionId(null);
                      openEditModal(target);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Corriger une quantité</span>
                  </button>
                </div>

                <div className="divide-y divide-border/60 rounded-xl border border-border bg-card overflow-hidden shadow-2xs">
                  {selectedAction.values.map((v) => (
                    <div
                      key={v.name}
                      className="p-3.5 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-extrabold text-sm text-foreground truncate" title={v.name}>
                          {v.name}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {selectedAction.type === 'À récupérer'
                            ? 'Quantité physique à récupérer sur le site'
                            : 'Diminution annuelle du contrat recommandée'}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="inline-block font-black text-primary font-mono text-sm bg-muted/60 px-3 py-1 rounded-xl border border-border shadow-2xs">
                          {v.value}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Zone dédiée : Action entreprise & Historique concret */}
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-foreground">
                    <MessageSquarePlus className="h-4 w-4 text-primary" />
                    <span>Action entreprise (historique concret)</span>
                  </div>
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {getNotesForRow(selectedAction).length} entrée{getNotesForRow(selectedAction).length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={modalNoteDraft}
                    onChange={(e) => setModalNoteDraft(e.target.value)}
                    placeholder={
                      selectedAction.type === 'À récupérer'
                        ? 'Décrivez concrètement ce qui a été fait (ex : 4 cartons PH 300M récupérés sur site et ramenés au dépôt, relance agent, stock transféré sur le chantier X…)'
                        : 'Décrivez concrètement ce qui a été fait (ex : demande d’avenant envoyée à Samira, appel client effectué, avenant signé avec effet au 01/01…)'
                    }
                    className="w-full rounded-xl border border-input bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 resize-y"
                  />
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] text-muted-foreground">
                      {!selectedAction.done
                        ? 'Astuce : enregistré automatiquement aussi si vous cliquez directement sur « Valider cette action ».'
                        : 'Enregistré directement dans l’historique Monday de cet inventaire.'}
                    </span>
                    <button
                      type="button"
                      disabled={savingNote || !modalNoteDraft.trim()}
                      onClick={() => void handleAddNoteForSelected(selectedAction)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground px-3.5 py-2 text-xs font-bold shadow-2xs transition cursor-pointer disabled:opacity-50"
                    >
                      {savingNote ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                      <span>Enregistrer la note</span>
                    </button>
                  </div>
                </div>

                {(() => {
                  const rowNotes = getNotesForRow(selectedAction);
                  if (rowNotes.length === 0) {
                    return (
                      <div className="rounded-lg border border-dashed border-border bg-card/60 px-3 py-2.5 text-[11px] text-muted-foreground text-center">
                        {notesLoading ? 'Chargement de l’historique…' : 'Aucune action entreprise encore enregistrée pour ce chantier.'}
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
                      {rowNotes.map((n) => (
                        <div key={n.id} className="rounded-xl border border-border bg-card p-2.5 space-y-1 shadow-2xs">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground font-semibold">
                            <span className="font-bold text-foreground truncate">{n.authorName}</span>
                            <span className="shrink-0">{n.dateFormatted}</span>
                          </div>
                          <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap break-words">
                            {n.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {selectedAction && (
            <div className="p-3.5 sm:p-4 border-t border-border bg-card/95 flex items-center justify-between gap-2.5 flex-wrap shrink-0">
              <DialogClose asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/60 hover:bg-muted text-foreground px-4 py-2.5 text-xs font-bold transition cursor-pointer"
                >
                  <X className="h-4 w-4" />
                  <span>Fermer</span>
                </button>
              </DialogClose>

              {!selectedAction.done && (
                <div className="flex items-center gap-2 flex-wrap">
                  {selectedAction.type === 'Avenant' && (
                    <label
                      className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition cursor-pointer select-none ${
                        isAvenantDemande(selectedAction)
                          ? 'bg-amber-100 border-amber-400 text-amber-900 dark:bg-amber-900/40 dark:border-amber-600 dark:text-amber-200'
                          : 'bg-muted/50 hover:bg-muted border-border text-foreground'
                      }`}
                    >
                      {busyDemandeIds.has(selectedAction.id) ? (
                        <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                      ) : (
                        <input
                          type="checkbox"
                          checked={isAvenantDemande(selectedAction)}
                          disabled={busyDemandeIds.has(selectedAction.id)}
                          onChange={() => void toggleAvenantDemande(selectedAction)}
                          className="h-4 w-4 rounded accent-amber-600 cursor-pointer"
                        />
                      )}
                      <span>Avenant demandé (en cours)</span>
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={busyIds.has(selectedAction.id)}
                    onClick={async () => {
                      const action = selectedAction;
                      const pendingNote = modalNoteDraft.trim();
                      const ok = await markDone(action, pendingNote || undefined);
                      if (ok) {
                        setModalNoteDraft('');
                        setSelectedActionId(null);
                      }
                    }}
                    className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-bold shadow-sm transition cursor-pointer disabled:opacity-60 ${
                      selectedAction.type === 'À récupérer'
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20'
                        : 'bg-primary hover:bg-primary/95 text-primary-foreground'
                    }`}
                  >
                    {busyIds.has(selectedAction.id) ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Enregistrement...</span>
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4 stroke-[3]" />
                        <span>Valider cette action</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ================================================================= */}
      {/* 4. MODALE DE MODIFICATION SIMPLIFIÉE (CORRECTION D'ERREUR)         */}
      {/* ================================================================= */}
      <Dialog open={!!editingRow} onOpenChange={(open) => !open && !savingEdit && setEditingRow(null)}>
        <DialogContent className="max-w-lg w-full p-0 overflow-hidden flex flex-col max-h-[85vh]">
          <div className="p-4 sm:p-5 border-b border-border bg-card flex items-center gap-3 pr-12 shrink-0">
            <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Pencil className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="font-extrabold text-base text-foreground truncate">
                Modifier — {editingRow?.chantier}
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {editingRow?.type === 'À récupérer' ? 'Récupération sur site' : 'Avenant de diminution'}
                {editingRow?.dateFormatted ? ` • Inventaire du ${editingRow.dateFormatted}` : ''}
              </p>
            </div>
          </div>

          {editingRow && (
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs flex-1">
              {/* Bloc 1 : Statut de réalisation */}
              <div className="rounded-xl border border-border bg-muted/25 p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Statut de l&apos;action
                </div>

                <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 cursor-pointer select-none">
                  <div>
                    <div className="font-bold text-foreground">
                      {editingRow.type === 'À récupérer' ? 'Récupération réalisée' : 'Avenant réalisé'}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Décochez pour remettre cette action dans « À traiter ».
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={editDone}
                    onChange={(e) => setEditDone(e.target.checked)}
                    className="h-4.5 w-4.5 accent-emerald-600 cursor-pointer"
                  />
                </label>

                {editingRow.type === 'Avenant' && (
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 cursor-pointer select-none">
                    <div>
                      <div className="font-bold text-foreground">Avenant demandé (en cours)</div>
                      <div className="text-[11px] text-muted-foreground">
                        Indique que la demande d&apos;avenant a été transmise.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={editAvenantDemande}
                      onChange={(e) => setEditAvenantDemande(e.target.checked)}
                      className="h-4.5 w-4.5 accent-amber-600 cursor-pointer"
                    />
                  </label>
                )}
              </div>

              {/* Bloc 1 bis : Action entreprise concrète */}
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    <span>Action entreprise (ajout à l&apos;historique)</span>
                  </div>
                  {getNotesForRow(editingRow).length > 0 && (
                    <span className="text-[10.5px] font-semibold text-muted-foreground">
                      {getNotesForRow(editingRow).length} déjà notée(s)
                    </span>
                  )}
                </div>
                <textarea
                  rows={3}
                  value={editNoteDraft}
                  onChange={(e) => setEditNoteDraft(e.target.value)}
                  placeholder="Notez concrètement ce qui a été réalisé ou décidé pour ce site…"
                  className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 resize-y"
                />
                {getNotesForRow(editingRow).slice(0, 2).map((n) => (
                  <div key={n.id} className="rounded-lg bg-card/80 border border-border/70 px-2.5 py-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground font-semibold">
                      <span>{n.authorName}</span>
                      <span>{n.dateFormatted}</span>
                    </div>
                    <p className="text-foreground whitespace-pre-wrap break-words mt-0.5">{n.text}</p>
                  </div>
                ))}
              </div>

              {/* Bloc 2 : Corriger les quantités inventoriées si erreur de saisie */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Corriger les quantités relevées (optionnel)
                </div>

                <div className="space-y-2">
                  {editingRow.values.map((v) => {
                    const invKey = v.invKey;
                    const rawQty = invKey ? editQuantities[invKey] ?? String(v.stockReel ?? 0) : '';
                    const parsedQty = Number(rawQty.replace(',', '.'));
                    const validQty = Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : v.stockReel ?? 0;
                    const preview = computePreviewFromQty(validQty, v.contrat || 0);

                    return (
                      <div
                        key={v.name}
                        className="rounded-xl border border-border bg-card p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-extrabold text-foreground text-xs">{v.productName || v.name}</div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            Contrat : <strong>{v.contrat || 0}</strong>/an · Stock mini : <strong>{preview.stockMini}</strong>
                            {' → '}
                            {editingRow.type === 'À récupérer' ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                À récupérer : {preview.aRecuperer}{preview.mois ? ` (${preview.mois} mois)` : ''}
                              </span>
                            ) : (
                              <span className="text-blue-700 dark:text-blue-400 font-bold">
                                Avenant : {preview.avenant}
                              </span>
                            )}
                          </div>
                        </div>

                        {invKey && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[11px] font-semibold text-muted-foreground">Stock compté :</span>
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={rawQty}
                              onChange={(e) =>
                                setEditQuantities((prev) => ({
                                  ...prev,
                                  [invKey]: e.target.value,
                                }))
                              }
                              className="w-20 h-9 rounded-lg border border-input bg-background px-2.5 text-center text-sm font-extrabold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="p-3.5 sm:p-4 border-t border-border bg-card flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => setEditingRow(null)}
              className="rounded-xl border border-border bg-muted/60 hover:bg-muted px-4 py-2 text-xs font-bold text-foreground transition cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => void handleSaveEdit()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-primary/95 px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm transition cursor-pointer disabled:opacity-60"
            >
              {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>Enregistrer</span>
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
