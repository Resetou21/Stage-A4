import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ClipboardPlus, ExternalLink, Loader2, Pencil, Plus, Save, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  createVisitPlanAction,
  getSinglePlanAction,
  getVisitDetails,
  getVisitsDashboard,
  updatePlanActionStatus,
  updatePlanActionText,
  updateVisitDetails,
  type VisitDetailData,
} from '@generated/server/visits';
import { monday } from '@api/BoardSDK';
import { cn } from '@lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog';

type Dash = Awaited<ReturnType<typeof getVisitsDashboard>>;
type Visit = Dash['recent'][number];
type Plan = Dash['plansOpen'][number];

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

const qualTone = (q: string | null) =>
  q === 'Globalement bon' ? 'bg-primary/15 text-primary'
    : q === "Plan d'action urgent" ? 'bg-destructive/15 text-destructive'
    : q ? 'bg-[hsl(var(--brand-orange))]/15 text-foreground' : 'text-muted-foreground';

const Skel = () => <div className="space-y-2">{['a', 'b', 'c'].map((k) => <div key={k} className="h-8 animate-pulse rounded bg-muted" />)}</div>;
const Empty = ({ text }: { text: string }) => <p className="py-6 text-center text-sm text-muted-foreground">{text}</p>;

const ACTION_CATEGORIES = ['Finitions', 'Matériel', 'Consommables', 'Produits', 'Documents', 'Salariés'] as const;
const QUALITE_OPTIONS = ['Globalement bon', 'Bases non respectées', "Plan d'action urgent"] as const;
const POINTS_REMONTES_OPTIONS = [
  'Aspiration des sols',
  'Lavage des sols',
  'Finitions',
  'Vidage des corbeilles',
  'Remplissage des distributeurs hygiène',
  'Nettoyage lavabos',
  'Nettoyage des sanitaires',
  "Toiles d'araignées présentes",
  'Trâces sur les portes',
  'Dépoussiérage mobilier',
  'Nettoyage des vestiaires',
  'Nettoyage des douches',
] as const;
const CONSTATS_OPTIONS = ['Prestations non réalisées', 'Travaux chez le client', 'Sols encrassés'] as const;

const LOCAL_DOC_FIELDS = [
  { key: 'propreteLocal', label: 'Propreté du local', options: ['Oui', 'Non', 'Binôme'] },
  { key: 'rangementMateriel', label: 'Rangement du matériel', options: ['Oui', 'Non', 'Binôme'] },
  { key: 'propreteMateriel', label: 'Propreté du matériel', options: ['Oui', 'Non'] },
  { key: 'affichageCahierCharges', label: 'Affichage cahier des charges', options: ['Oui', 'Non', 'Binôme'] },
  { key: 'cahierLiaisonPresent', label: 'Cahier de liaison présent', options: ['Oui', 'Non', 'Pas besoin'] },
  { key: 'cahierLiaisonComplete', label: 'Cahier de liaison complété', options: ['Oui', 'Non'] },
  { key: 'planningFinition', label: 'Planning finition', options: ['Oui', 'Non'] },
] as const;

type LocalDocKey = (typeof LOCAL_DOC_FIELDS)[number]['key'];

export interface VisitChangePatch {
  id: string;
  date?: string | null;
  qualite?: string | null;
  actionAdded?: boolean;
}

export default function VisitsTable({
  visits,
  dateLabel = 'Date',
  qualLabel = 'Qualité',
  emptyText = 'Aucune visite.',
  editable = false,
  onVisitChanged,
}: {
  visits: Visit[] | null;
  dateLabel?: string;
  qualLabel?: string;
  emptyText?: string;
  editable?: boolean;
  onVisitChanged?: (patch: VisitChangePatch) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedVisit, setSelectedVisit] = useState<Visit | null>(null);
  const [detail, setDetail] = useState<VisitDetailData | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Champs édition fiche visite (pré-remplis avec la 1re saisie)
  const [editDate, setEditDate] = useState('');
  const [editQualite, setEditQualite] = useState('');
  const [editCommentClient, setEditCommentClient] = useState('');
  const [editObserve, setEditObserve] = useState('');
  const [editInfoEmail, setEditInfoEmail] = useState('');
  const [editPointsRemontes, setEditPointsRemontes] = useState<string[]>([]);
  const [editConstats, setEditConstats] = useState<string[]>([]);
  const [editLocalDoc, setEditLocalDoc] = useState<Record<LocalDocKey, string>>({
    propreteLocal: '',
    rangementMateriel: '',
    propreteMateriel: '',
    affichageCahierCharges: '',
    cahierLiaisonPresent: '',
    cahierLiaisonComplete: '',
    planningFinition: '',
  });
  const [showLocalDocChecks, setShowLocalDocChecks] = useState(false);
  const [showPointsSection, setShowPointsSection] = useState(false);
  const [savingVisit, setSavingVisit] = useState(false);

  // Formulaire ajout action à mener
  const [newActionText, setNewActionText] = useState('');
  const [newActionCat, setNewActionCat] = useState<string>('Finitions');
  const [newActionStatut, setNewActionStatut] = useState<'En cours' | 'Non commencé'>('En cours');
  const [newActionComm, setNewActionComm] = useState('');
  const [creatingAction, setCreatingAction] = useState(false);

  const openVisitEditor = async (v: Visit) => {
    setSelectedVisit(v);
    setDetail(null);
    setEditDate(v.date ? v.date.slice(0, 10) : '');
    setEditQualite(v.qualite || '');
    setEditCommentClient('');
    setEditObserve('');
    setEditInfoEmail('');
    setEditPointsRemontes([]);
    setEditConstats([]);
    setEditLocalDoc({
      propreteLocal: '',
      rangementMateriel: '',
      propreteMateriel: '',
      affichageCahierCharges: '',
      cahierLiaisonPresent: '',
      cahierLiaisonComplete: '',
      planningFinition: '',
    });
    setShowLocalDocChecks(false);
    setShowPointsSection(false);
    setNewActionText('');
    setNewActionComm('');
    setNewActionStatut('En cours');
    setLoadingDetail(true);
    try {
      const d = await getVisitDetails({ data: { visitId: v.id } });
      if (d) {
        setDetail(d);
        setEditDate(d.date ? d.date.slice(0, 10) : '');
        setEditQualite(d.qualite || '');
        setEditCommentClient(d.commentaireClient || '');
        setEditObserve(d.observeNonRemonte || '');
        setEditInfoEmail(d.infoEmail || '');
        setEditPointsRemontes(d.pointsRemontes || []);
        setEditConstats(d.constatsNonRemontes || []);
        const localDocValues: Record<LocalDocKey, string> = {
          propreteLocal: d.propreteLocal || '',
          rangementMateriel: d.rangementMateriel || '',
          propreteMateriel: d.propreteMateriel || '',
          affichageCahierCharges: d.affichageCahierCharges || '',
          cahierLiaisonPresent: d.cahierLiaisonPresent || '',
          cahierLiaisonComplete: d.cahierLiaisonComplete || '',
          planningFinition: d.planningFinition || '',
        };
        setEditLocalDoc(localDocValues);
        setShowLocalDocChecks(Object.values(localDocValues).some(Boolean));
        setShowPointsSection((d.pointsRemontes || []).length > 0 || (d.constatsNonRemontes || []).length > 0);
      }
    } catch (err) {
      console.error('Erreur chargement détail visite:', err);
      toast.error('Impossible de charger le détail complet de la visite.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSaveVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit) return;
    setSavingVisit(true);
    try {
      await updateVisitDetails({
        data: {
          visitId: selectedVisit.id,
          date: editDate || null,
          qualite: editQualite || null,
          commentaireClient: editCommentClient,
          observeNonRemonte: editObserve,
          infoEmail: editInfoEmail,
          pointsRemontes: editPointsRemontes,
          constatsNonRemontes: editConstats,
          ...editLocalDoc,
        },
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              date: editDate || null,
              qualite: editQualite || null,
              commentaireClient: editCommentClient,
              observeNonRemonte: editObserve,
              infoEmail: editInfoEmail,
              pointsRemontes: editPointsRemontes,
              constatsNonRemontes: editConstats,
              ...editLocalDoc,
            }
          : prev
      );
      setSelectedVisit((prev) => (prev ? { ...prev, date: editDate || null, qualite: editQualite || null } : prev));
      onVisitChanged?.({ id: selectedVisit.id, date: editDate || null, qualite: editQualite || null });
      toast.success('Fiche visite mise à jour sur Monday');
    } catch (err) {
      console.error(err);
      toast.error("Erreur lors de l'enregistrement de la fiche visite.");
    } finally {
      setSavingVisit(false);
    }
  };

  const handleCreateAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit) return;
    const trimmed = newActionText.trim();
    if (trimmed.length < 2) {
      toast.error("Saisissez le libellé de l'action à mener.");
      return;
    }
    setCreatingAction(true);
    try {
      const created = await createVisitPlanAction({
        data: {
          visitId: selectedVisit.id,
          action: trimmed,
          categorie: newActionCat,
          statut: newActionStatut,
          commentaire: newActionComm.trim() || undefined,
        },
      });
      setDetail((prev) => (prev ? { ...prev, actions: [...prev.actions, created] } : prev));
      setNewActionText('');
      setNewActionComm('');
      onVisitChanged?.({ id: selectedVisit.id, actionAdded: true });
      toast.success('Action à mener ajoutée au plan d’actions');
    } catch (err) {
      console.error(err);
      toast.error("Impossible d'ajouter cette action sur Monday.");
    } finally {
      setCreatingAction(false);
    }
  };

  const handleInlineSubStatus = async (subId: string, nextStatut: string) => {
    const prevActions = detail?.actions || [];
    setDetail((cur) =>
      cur
        ? { ...cur, actions: cur.actions.map((a) => (a.id === subId ? { ...a, statut: nextStatut } : a)) }
        : cur
    );
    try {
      await updatePlanActionStatus({ data: { subitemId: subId, statut: nextStatut } });
      onVisitChanged?.({ id: selectedVisit?.id || '', actionAdded: true });
      toast.success(`Statut mis à jour : ${nextStatut}`);
    } catch {
      setDetail((cur) => (cur ? { ...cur, actions: prevActions } : cur));
      toast.error('Échec de la mise à jour du statut');
    }
  };

  const handleInlineSubText = async (subId: string, nextText: string) => {
    const prevActions = detail?.actions || [];
    setDetail((cur) =>
      cur
        ? { ...cur, actions: cur.actions.map((a) => (a.id === subId ? { ...a, action: nextText } : a)) }
        : cur
    );
    try {
      await updatePlanActionText({ data: { subitemId: subId, action: nextText } });
      onVisitChanged?.({ id: selectedVisit?.id || '', actionAdded: true });
      toast.success('Action mise à jour');
    } catch {
      setDetail((cur) => (cur ? { ...cur, actions: prevActions } : cur));
      toast.error("Échec de l'enregistrement");
    }
  };

  if (!visits) return <Skel />;
  if (visits.length === 0) return <Empty text={emptyText} />;

  const q = query.trim().toLowerCase();
  const filtered = q
    ? visits.filter((v) =>
        (v.chantier || '').toLowerCase().includes(q) ||
        (v.qualite || '').toLowerCase().includes(q) ||
        fmt(v.date).toLowerCase().includes(q)
      )
    : visits;

  return (
    <div className="space-y-2">
      {visits.length > 5 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un chantier, une date ou une note..."
            className="w-full rounded-full border border-border bg-background py-1.5 pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              title="Effacer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
      <div className="max-h-80 overflow-auto rounded-[var(--radius-sm)] border border-border">
        <table className="w-full min-w-[440px] text-sm">
          <thead className="sticky top-0 bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Chantier</th>
              <th className="px-3 py-2">{dateLabel}</th>
              <th className="px-3 py-2">{qualLabel}</th>
              {editable && <th className="px-3 py-2 text-right">Fiche &amp; Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={editable ? 4 : 3} className="px-3 py-6 text-center text-xs text-muted-foreground">
                  Aucun résultat pour « {query} »
                </td>
              </tr>
            ) : (
              filtered.map((v) => (
                <tr
                  key={v.id}
                  onClick={editable ? () => void openVisitEditor(v) : undefined}
                  className={cn(editable && 'cursor-pointer transition-colors hover:bg-primary/5')}
                >
                  <td className="px-3 py-2 font-medium">{v.chantier}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmt(v.date)}</td>
                  <td className="px-3 py-2">
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', qualTone(v.qualite))}>
                      {v.qualite ?? '—'}
                    </span>
                  </td>
                  {editable && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openVisitEditor(v);
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary transition-colors hover:bg-primary hover:text-primary-foreground cursor-pointer"
                        title="Modifier la fiche visite ou ajouter une action à mener"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Modifier / + Action</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modale complète : Modifier la fiche visite & Ajouter une action à mener */}
      {editable && (
        <Dialog open={selectedVisit !== null} onOpenChange={(o) => { if (!o) setSelectedVisit(null); }}>
          <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
            {selectedVisit && (
              <>
                <DialogHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2 pr-6">
                    <div>
                      <DialogTitle className="text-lg font-extrabold text-primary">
                        {detail?.chantier || selectedVisit.chantier}
                      </DialogTitle>
                      <DialogDescription className="mt-0.5">
                        Visite du {fmt(detail?.date ?? selectedVisit.date)} — modifiez la fiche ou ajoutez une action à mener directement sur Monday.
                      </DialogDescription>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          monday.execute('openItemCard', { itemId: Number(selectedVisit.id) });
                        } catch {
                          window.open(
                            `https://groupefacility.monday.com/boards/1977798116/pulses/${selectedVisit.id}`,
                            '_blank',
                            'noopener,noreferrer'
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                    >
                      <span>Fiche Monday</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                </DialogHeader>

                {loadingDetail ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin text-primary" />
                    <span>Chargement de la fiche visite et des actions…</span>
                  </div>
                ) : (
                  <div className="space-y-5 pt-1">
                    {/* BLOC 1 (EN PREMIER) : MODIFIER LA FICHE VISITE (pré-remplie avec toute la 1re saisie) */}
                    <form onSubmit={(e) => void handleSaveVisit(e)} className="rounded-xl border border-border bg-card p-4 space-y-3.5">
                      <h4 className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
                        <Pencil className="h-3.5 w-3.5 text-primary" />
                        <span>Modifier la fiche visite</span>
                      </h4>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-bold text-muted-foreground">Date de la visite</label>
                          <input
                            type="date"
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                            className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-bold text-muted-foreground">Qualité de la prestation</label>
                          <div className="flex flex-wrap gap-1.5">
                            {QUALITE_OPTIONS.map((opt) => {
                              const active = editQualite === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => setEditQualite(opt)}
                                  className={cn(
                                    'rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer',
                                    active
                                      ? opt === 'Globalement bon'
                                        ? 'border-primary bg-primary text-primary-foreground'
                                        : opt === "Plan d'action urgent"
                                          ? 'border-destructive bg-destructive text-white'
                                          : 'border-amber-500 bg-amber-500 text-white'
                                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                                  )}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-bold text-muted-foreground">Commentaire clients</label>
                        <textarea
                          rows={2}
                          value={editCommentClient}
                          onChange={(e) => setEditCommentClient(e.target.value)}
                          placeholder="Retours du client lors de la visite..."
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-bold text-muted-foreground">Ce que j&apos;ai vu et non remonté des équipes</label>
                        <textarea
                          rows={2}
                          value={editObserve}
                          onChange={(e) => setEditObserve(e.target.value)}
                          placeholder="Points observés sur le chantier..."
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-bold text-muted-foreground">Informations à intégrer à l&apos;email client</label>
                        <textarea
                          rows={2}
                          value={editInfoEmail}
                          onChange={(e) => setEditInfoEmail(e.target.value)}
                          placeholder="Éléments complémentaires pour l'email..."
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                      </div>

                      {/* Contrôle local & documentation (ouvert automatiquement si déjà saisi lors de la 1re visite) */}
                      <div className="rounded-lg border border-border/80 bg-muted/25 p-2.5">
                        <button
                          type="button"
                          onClick={() => setShowLocalDocChecks((v) => !v)}
                          className="flex w-full items-center justify-between text-xs font-extrabold text-foreground cursor-pointer"
                        >
                          <span>
                            Contrôle local &amp; documentation
                            {Object.values(editLocalDoc).filter(Boolean).length > 0
                              ? ` (${Object.values(editLocalDoc).filter(Boolean).length} renseigné${Object.values(editLocalDoc).filter(Boolean).length > 1 ? 's' : ''})`
                              : ''}
                          </span>
                          <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', showLocalDocChecks && 'rotate-180')} />
                        </button>
                        {showLocalDocChecks && (
                          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {LOCAL_DOC_FIELDS.map((field) => {
                              const curVal = editLocalDoc[field.key];
                              return (
                                <div key={field.key} className="flex flex-col gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-2">
                                  <span className="text-[11px] font-bold text-muted-foreground">{field.label}</span>
                                  <div className="flex flex-wrap gap-1">
                                    {field.options.map((opt) => {
                                      const active = curVal === opt;
                                      return (
                                        <button
                                          key={opt}
                                          type="button"
                                          onClick={() =>
                                            setEditLocalDoc((prev) => ({
                                              ...prev,
                                              [field.key]: active ? '' : opt,
                                            }))
                                          }
                                          className={cn(
                                            'rounded-full border px-2 py-0.5 text-[10.5px] font-bold transition-colors cursor-pointer',
                                            active
                                              ? opt === 'Oui'
                                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                                : opt === 'Non'
                                                  ? 'border-destructive bg-destructive text-white'
                                                  : 'border-primary bg-primary text-primary-foreground'
                                              : 'border-border bg-background text-muted-foreground hover:bg-muted'
                                          )}
                                        >
                                          {opt}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Points remontés & constats (ouvert automatiquement si déjà saisi lors de la 1re visite) */}
                      <div className="rounded-lg border border-border/80 bg-muted/25 p-2.5">
                        <button
                          type="button"
                          onClick={() => setShowPointsSection((v) => !v)}
                          className="flex w-full items-center justify-between text-xs font-extrabold text-foreground cursor-pointer"
                        >
                          <span>
                            Points remontés &amp; constats
                            {editPointsRemontes.length + editConstats.length > 0
                              ? ` (${editPointsRemontes.length + editConstats.length})`
                              : ''}
                          </span>
                          <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', showPointsSection && 'rotate-180')} />
                        </button>
                        {showPointsSection && (
                          <div className="mt-2.5 space-y-2.5">
                            <div>
                              <span className="mb-1 block text-[11px] font-bold text-muted-foreground">Points remontés lors de la visite</span>
                              <div className="flex flex-wrap gap-1.5">
                                {POINTS_REMONTES_OPTIONS.map((pt) => {
                                  const active = editPointsRemontes.includes(pt);
                                  return (
                                    <button
                                      key={pt}
                                      type="button"
                                      onClick={() =>
                                        setEditPointsRemontes((prev) =>
                                          active ? prev.filter((x) => x !== pt) : [...prev, pt]
                                        )
                                      }
                                      className={cn(
                                        'rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold transition-colors cursor-pointer',
                                        active
                                          ? 'border-primary bg-primary text-primary-foreground'
                                          : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground'
                                      )}
                                    >
                                      {pt}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                            <div>
                              <span className="mb-1 block text-[11px] font-bold text-muted-foreground">Constats non remontés</span>
                              <div className="flex flex-wrap gap-1.5">
                                {CONSTATS_OPTIONS.map((cs) => {
                                  const active = editConstats.includes(cs);
                                  return (
                                    <button
                                      key={cs}
                                      type="button"
                                      onClick={() =>
                                        setEditConstats((prev) =>
                                          active ? prev.filter((x) => x !== cs) : [...prev, cs]
                                        )
                                      }
                                      className={cn(
                                        'rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold transition-colors cursor-pointer',
                                        active
                                          ? 'border-amber-500 bg-amber-500 text-white'
                                          : 'border-border bg-card text-muted-foreground hover:bg-muted'
                                      )}
                                    >
                                      {cs}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="submit"
                          disabled={savingVisit}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
                        >
                          {savingVisit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                          <span>{savingVisit ? 'Enregistrement…' : 'Enregistrer la fiche'}</span>
                        </button>
                      </div>
                    </form>

                    {/* BLOC 2 (EN SECOND) : ACTIONS À MENER (AJOUT + SUIVI DIRECT) */}
                    <div className="rounded-xl border border-primary/20 bg-primary/[0.03] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
                          <ClipboardPlus className="h-4 w-4 text-primary" />
                          <span>Actions à mener ({detail?.actions.length ?? 0})</span>
                        </h4>
                      </div>

                      {detail && detail.actions.length > 0 ? (
                        <div className="space-y-2">
                          {detail.actions.map((act) => (
                            <div
                              key={act.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <EditableActionText
                                  actionId={act.id}
                                  initialText={act.action}
                                  onSave={(id, txt) => void handleInlineSubText(id, txt)}
                                  onOpenCard={(id) => {
                                    try {
                                      monday.execute('openItemCard', { itemId: Number(id) });
                                    } catch {}
                                  }}
                                />
                                {(act.categorie || act.commentaire) && (
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                    {act.categorie && (
                                      <span className="rounded-full bg-muted px-2 py-0.5 font-semibold text-foreground/80">
                                        {act.categorie}
                                      </span>
                                    )}
                                    {act.commentaire && <span>{act.commentaire}</span>}
                                  </div>
                                )}
                              </div>
                              <StatutBadge
                                statut={act.statut}
                                onChange={(next) => void handleInlineSubStatus(act.id, next)}
                              />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground italic">
                          Aucune action à mener enregistrée sur cette visite pour le moment.
                        </p>
                      )}

                      {/* Formulaire rapide d'ajout d'une action à mener */}
                      <form onSubmit={(e) => void handleCreateAction(e)} className="space-y-2.5 rounded-lg border border-dashed border-primary/35 bg-card p-3">
                        <p className="text-xs font-extrabold text-primary">+ Ajouter une action à mener</p>
                        <input
                          type="text"
                          value={newActionText}
                          onChange={(e) => setNewActionText(e.target.value)}
                          placeholder="Décrivez l'action à mener (ex : reprendre les plinthes du couloir, remplacer distributeur...)"
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                          required
                        />
                        <div className="space-y-1.5">
                          <span className="block text-[11px] font-bold text-muted-foreground">Catégorie</span>
                          <div className="flex flex-wrap gap-1.5">
                            {ACTION_CATEGORIES.map((cat) => {
                              const active = newActionCat === cat;
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => setNewActionCat(cat)}
                                  className={cn(
                                    'rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer',
                                    active
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                                  )}
                                >
                                  {cat}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <span className="mb-1 block text-[11px] font-bold text-muted-foreground">Statut initial</span>
                            <div className="flex items-center gap-1.5">
                              {(['En cours', 'Non commencé'] as const).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => setNewActionStatut(st)}
                                  className={cn(
                                    'rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer',
                                    newActionStatut === st
                                      ? 'border-amber-500 bg-amber-500/15 text-amber-700'
                                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                                  )}
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div>
                            <span className="mb-1 block text-[11px] font-bold text-muted-foreground">Commentaire (optionnel)</span>
                            <input
                              type="text"
                              value={newActionComm}
                              onChange={(e) => setNewActionComm(e.target.value)}
                              placeholder="Précision utile..."
                              className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => setSelectedVisit(null)}
                            className="rounded-lg border border-border bg-background px-3.5 py-1.5 text-xs font-bold text-muted-foreground hover:bg-muted cursor-pointer"
                          >
                            Fermer
                          </button>
                          <button
                            type="submit"
                            disabled={creatingAction || newActionText.trim().length < 2}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
                          >
                            {creatingAction ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                            <span>{creatingAction ? 'Ajout en cours…' : "Ajouter l'action à mener"}</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function StatutBadge({
  statut,
  onChange,
  disabled = false,
}: {
  statut: string | null;
  onChange?: (next: string) => void;
  disabled?: boolean;
}) {
  const s = (statut || '').trim().toLowerCase();
  let style = 'bg-muted text-foreground border-border';
  let label = statut || 'Non commencé';

  if (s === 'en cours') {
    style = 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
    label = 'En cours';
  } else if (s === 'bloqué' || s === 'bloque') {
    style = 'bg-destructive/15 text-destructive border-destructive/30';
    label = 'Bloqué';
  } else if (s === 'fait') {
    style = 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    label = 'Fait';
  } else if (s === 'abandonné' || s === 'abandonne') {
    style = 'bg-muted text-muted-foreground line-through border-border';
    label = 'Abandonné';
  } else if (s.includes('non') || s === 'à faire' || !s) {
    style = 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30';
    label = 'Non commencé';
  }

  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left: number }>({ left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const updatePos = () => {
      const btn = btnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = 165;
      const left = Math.max(8, Math.min(rect.left, vw - w - 8));
      const openUp = vh - rect.bottom < 190 && rect.top > 190;
      setMenuPos(openUp ? { bottom: vh - rect.top + 6, left } : { top: rect.bottom + 6, left });
    };
    updatePos();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [open]);

  if (!onChange) {
    return (
      <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap', style)}>
        {label}
      </span>
    );
  }

  const STATUS_OPTIONS = [
    { value: 'Non commencé', label: 'Non commencé', dot: '#0EA5E9' },
    { value: 'En cours', label: 'En cours', dot: '#F59E0B' },
    { value: 'Bloqué', label: 'Bloqué', dot: '#EF4444' },
    { value: 'Fait', label: 'Fait', dot: '#10B981' },
    { value: 'Abandonné', label: 'Abandonné', dot: '#94A3B8' },
  ];

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={cn(
          'inline-flex items-center gap-1 cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap transition-colors shadow-sm focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50',
          style
        )}
        title="Cliquer pour changer le statut"
      >
        <span>{label}</span>
        <ChevronDown className={cn('h-3 w-3 transition-transform', open && 'rotate-180')} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              left: menuPos.left,
              top: menuPos.top,
              bottom: menuPos.bottom,
              width: 165,
              zIndex: 99999,
            }}
            className="rounded-xl border border-border bg-popover p-1 shadow-lg"
          >
            {STATUS_OPTIONS.map((opt) => {
              const selected = opt.value === label;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (opt.value !== label) onChange(opt.value);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold transition-colors hover:bg-muted',
                    selected ? 'bg-primary/10 text-primary' : 'text-foreground'
                  )}
                >
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: opt.dot }} />
                    <span>{opt.label}</span>
                  </span>
                  {selected && <Check className="h-3.5 w-3.5 text-primary" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

function EditableActionText({
  actionId,
  initialText,
  onSave,
  onOpenCard,
}: {
  actionId: string;
  initialText: string;
  onSave: (actId: string, newText: string) => void;
  onOpenCard: (actId: string) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [val, setVal] = useState(initialText);

  useEffect(() => {
    setVal(initialText);
  }, [initialText]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = val.trim();
    if (trimmed && trimmed !== initialText) {
      onSave(actionId, trimmed);
    }
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setVal(initialText);
      setIsEditing(false);
    }
  };

  if (isEditing) {
    return (
      <form onSubmit={handleSubmit} className="flex items-center gap-1 w-full min-w-[260px] max-w-md py-0.5">
        <input
          type="text"
          value={val}
          autoFocus
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={handleKeyDown}
          className="flex-1 rounded border border-primary bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary shadow-sm"
          placeholder="Saisir l'action à mener..."
        />
        <button
          type="submit"
          className="h-6 w-6 inline-flex items-center justify-center rounded bg-primary text-primary-foreground hover:opacity-90 shrink-0 transition-opacity shadow-sm"
          title="Valider (Entrée)"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setVal(initialText);
            setIsEditing(false);
          }}
          className="h-6 w-6 inline-flex items-center justify-center rounded bg-muted text-muted-foreground hover:bg-muted/80 shrink-0 transition-colors"
          title="Annuler (Échap)"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </form>
    );
  }

  return (
    <div className="group/act flex items-center gap-1.5 flex-1 min-w-0">
      <button
        type="button"
        onClick={() => setIsEditing(true)}
        className="text-left hover:text-primary transition-colors inline-flex items-center gap-1.5 group-hover/act:underline text-xs leading-relaxed"
        title="Cliquer pour modifier directement l'action à mener"
      >
        <span className={cn(!initialText && 'italic text-muted-foreground')}>
          {initialText || '— Définir l\'action —'}
        </span>
        <Pencil className="h-3 w-3 opacity-40 group-hover/act:opacity-100 transition-opacity text-primary shrink-0" />
      </button>

      <button
        type="button"
        onClick={() => onOpenCard(actionId)}
        className="opacity-0 group-hover/act:opacity-60 hover:!opacity-100 p-0.5 text-muted-foreground hover:text-foreground transition-all shrink-0"
        title="Ouvrir la fiche sur Monday"
      >
        <ExternalLink className="h-3 w-3" />
      </button>
    </div>
  );
}

export function PlansTable({ plans }: { plans: Plan[] | null }) {
  const [localPlans, setLocalPlans] = useState<Plan[] | null>(plans);

  useEffect(() => {
    setLocalPlans(plans);
  }, [plans]);

  if (!localPlans) return <Skel />;
  if (localPlans.length === 0) return <Empty text="Aucun plan d'actions en cours." />;

  const refreshSingleAction = async (actId: string) => {
    try {
      const res = await getSinglePlanAction({ data: { subitemId: actId } });
      if (!res) return;
      const isCompleted = (res.statut || '').toLowerCase() === 'fait' || (res.statut || '').toLowerCase().includes('abandonn');

      setLocalPlans((cur) => {
        if (!cur) return cur;
        return cur
          .map((p) => {
            const remainingActions = p.actions.filter((a) => a.id !== actId || !isCompleted);
            const updatedActions = remainingActions.map((a) => (a.id === actId ? { ...a, statut: res.statut, action: res.action } : a));
            return {
              ...p,
              action: updatedActions.map((a) => a.action).filter(Boolean).join(' • '),
              actions: updatedActions,
            };
          })
          .filter((p) => p.actions.length > 0);
      });
    } catch (e) {
      console.warn('Erreur rafraîchissement sous-élément:', e);
    }
  };

  const handleOpenCard = (actId: string) => {
    try {
      const p = monday.execute('openItemCard', { itemId: actId });
      if (p && typeof (p as any).then === 'function') {
        (p as Promise<any>).then(() => void refreshSingleAction(actId)).catch(() => {});
      }
    } catch (e) {
      console.error(e);
    }

    // Détection immédiate dès que l'animatrice ferme la fiche ou revient sur le Hub
    const onReturn = () => {
      void refreshSingleAction(actId);
      window.removeEventListener('focus', onReturn);
    };
    window.addEventListener('focus', onReturn);

    // Vérifications ciblées après 2s, 5s et 8s pour capter la saisie en direct
    setTimeout(() => void refreshSingleAction(actId), 2000);
    setTimeout(() => void refreshSingleAction(actId), 5000);
    setTimeout(() => void refreshSingleAction(actId), 8000);
  };

  const handleActionTextChange = async (actId: string, newText: string) => {
    const prev = localPlans;

    setLocalPlans((cur) => {
      if (!cur) return cur;
      return cur.map((p) => {
        const updatedActions = p.actions.map((a) => (a.id === actId ? { ...a, action: newText } : a));
        return {
          ...p,
          action: p.actions.length === 1 ? newText : updatedActions.map((o) => o.action).filter(Boolean).join(' • '),
          actions: updatedActions,
        };
      });
    });

    toast.promise(updatePlanActionText({ data: { subitemId: actId, action: newText } }), {
      loading: 'Enregistrement de l\'action...',
      success: 'Action à mener mise à jour',
      error: () => {
        setLocalPlans(prev);
        return 'Échec de l\'enregistrement';
      },
    });
  };

  const handleStatusChange = async (actId: string, newStatut: string) => {
    const prev = localPlans;
    const isCompleted = newStatut.toLowerCase() === 'fait' || newStatut.toLowerCase().includes('abandonn');

    setLocalPlans((cur) => {
      if (!cur) return cur;
      return cur
        .map((p) => {
          const remainingActions = p.actions.filter((a) => a.id !== actId || !isCompleted);
          const updatedActions = remainingActions.map((a) => (a.id === actId ? { ...a, statut: newStatut } : a));
          return {
            ...p,
            actions: updatedActions,
          };
        })
        .filter((p) => p.actions.length > 0);
    });

    toast.promise(updatePlanActionStatus({ data: { subitemId: actId, statut: newStatut } }), {
      loading: 'Mise à jour...',
      success: `Statut mis à jour : ${newStatut}`,
      error: () => {
        setLocalPlans(prev);
        return 'Échec de la mise à jour';
      },
    });
  };

  // Grouper comme dans Monday : Visites clients d'abord, puis Visites datant de plus de 1 an
  const groupOrder = ['Visites clients', 'Visites datant de plus de 1 an'];
  const distinctGroups = Array.from(new Set(localPlans.map((p) => p.groupTitle || 'Visites clients')));
  distinctGroups.sort((a, b) => {
    const ia = groupOrder.indexOf(a);
    const ib = groupOrder.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  return (
    <div className="max-h-[30rem] overflow-auto rounded-[var(--radius-sm)] border border-border">
      <table className="w-full min-w-[680px] text-sm">
        <thead className="sticky top-0 z-10 bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground shadow-sm">
          <tr>
            <th className="px-3 py-2">Chantier</th>
            <th className="px-3 py-2">Action à mener</th>
            <th className="px-3 py-2">Catégorie</th>
            <th className="px-3 py-2">Statut</th>
            <th className="px-3 py-2">Visite</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {distinctGroups.map((gName) => {
            const groupPlans = localPlans.filter((p) => (p.groupTitle || 'Visites clients') === gName);
            // Trier par date chronologique comme sur Monday
            groupPlans.sort((a, b) => {
              const da = a.dateVisite ? new Date(a.dateVisite).getTime() : 0;
              const db = b.dateVisite ? new Date(b.dateVisite).getTime() : 0;
              return da - db;
            });
            const totalActions = groupPlans.reduce((sum, p) => sum + (p.actions?.length || 1), 0);
            const isOld = gName.toLowerCase().includes('plus de 1 an');
            return (
              <React.Fragment key={gName}>
                <tr className="bg-muted/70">
                  <td colSpan={5} className="px-3 py-2 font-bold text-xs uppercase tracking-wider text-muted-foreground">
                    <span className="flex items-center gap-2">
                      <span className={cn('h-2.5 w-2.5 rounded-full', isOld ? 'bg-[hsl(var(--brand-orange))]' : 'bg-primary')} />
                      {gName}
                      <span className="rounded-full bg-background px-2 py-0.5 text-[11px] font-semibold text-foreground">
                        {groupPlans.length} {groupPlans.length > 1 ? 'chantiers' : 'chantier'}
                        {totalActions > groupPlans.length ? ` (${totalActions} actions)` : ''}
                      </span>
                    </span>
                  </td>
                </tr>
                {groupPlans.map((p) => {
                  const hasMultiple = (p.actions?.length || 0) > 1;
                  if (!hasMultiple) {
                    const firstAct = p.actions?.[0];
                    const actId = firstAct?.id || p.id;
                    return (
                      <tr key={p.id} className="hover:bg-muted/30">
                        <td className="px-3 py-2 font-medium">{p.chantier}</td>
                        <td className="px-3 py-2">
                          <EditableActionText
                            actionId={actId}
                            initialText={firstAct?.action || p.action || ''}
                            onSave={handleActionTextChange}
                            onOpenCard={handleOpenCard}
                          />
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{firstAct?.categorie || p.categorie || '—'}</td>
                        <td className="px-3 py-2">
                          <StatutBadge statut={firstAct?.statut ?? p.statut} onChange={(s) => handleStatusChange(actId, s)} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">
                          {fmt(p.dateVisite)}
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={p.id} className="hover:bg-muted/30 bg-muted/10">
                      <td className="px-3 py-2 font-medium align-top">
                        <div>{p.chantier}</div>
                        <span className="inline-block mt-0.5 text-[11px] font-semibold text-primary">
                          {p.actions.length} actions
                        </span>
                      </td>
                      <td className="px-3 py-1.5 align-top">
                        <div className="space-y-2">
                          {p.actions.map((act) => (
                            <div key={act.id} className="flex items-center gap-1.5 text-xs">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[hsl(var(--brand-orange))]" />
                              <EditableActionText
                                actionId={act.id}
                                initialText={act.action || ''}
                                onSave={handleActionTextChange}
                                onOpenCard={handleOpenCard}
                              />
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-muted-foreground align-top">
                        <div className="space-y-2">
                          {p.actions.map((act) => (
                            <div key={act.id} className="text-xs">
                              {act.categorie || '—'}
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-1.5 align-top">
                        <div className="space-y-2">
                          {p.actions.map((act) => (
                            <div key={act.id}>
                              <StatutBadge statut={act.statut} onChange={(s) => handleStatusChange(act.id, s)} />
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground align-top">
                        {fmt(p.dateVisite)}
                      </td>
                    </tr>
                  );
                })}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
