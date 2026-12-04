import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, ClipboardPlus, HeartPulse, Loader2, X } from 'lucide-react';
import CustomSelect from '@components/CustomSelect';
import {
  createAccidentItem,
  createPaQseItem,
  fetchQhseFormOptions,
  type QhseFormOptions,
} from '@generated/server/qhse';

const FALLBACK_EMPLOI = [
  'Agent de service',
  'Assistante animatrice de secteur',
  'Animatrice de secteur',
  "Chef d'équipe vitrerie",
  'Agent vitrerie',
  'Service support',
  'Agent TE',
];

const TYPE_AT_OPTIONS = [
  { value: 'ATAA', label: 'ATAA (avec arrêt)', dotColor: '#ef4444' },
  { value: 'ATSA', label: 'ATSA (sans arrêt)', dotColor: '#9333ea' },
  { value: 'SOIN BENIN', label: 'SOIN BENIN', dotColor: '#10b981' },
  { value: "PRESQU'AT", label: "PRESQU'AT", dotColor: '#f59e0b' },
  { value: 'ATJ', label: 'ATJ (trajet)', dotColor: '#f97316' },
];

const FALLBACK_SIEGE = [
  'Membres inférieur',
  'Membres supérieurs',
  'Tronc',
  'Mains',
  'Pieds',
  'Tête',
  'Yeux',
  'Sièges internes',
  'Localisation multiples',
  'Aucun',
  'oeil',
];

const FALLBACK_FACTEUR = [
  'Humain',
  'Organisationnel',
  'Technique',
  'Environnement',
  'ATJ',
  'MP',
  'REFUS',
];

const FALLBACK_CATEGORIE = [
  'Maladresse',
  'Négligence',
  'Inattention',
  'Imprudence',
  'Autre',
  'RPS',
  'Manquement à une obligation',
  'Mauvaise manipulation',
  'Précipitation',
  'Non port des EPI',
  "Mauvais choix d'EPI",
  'EPI endommagé',
  'Manque de formation',
  'Co-activité',
  'Manque de communication',
  'Aléas',
  'Mode dégradé',
  'Equipement non adapté',
  "Manque d'équipement",
  'Equipement dégradé',
  'EPI à disposition non adaptés',
  'Stockage',
  'Problème véhicule',
  'Produits chimiques',
  'Posture contraignante',
  'Manutention',
  'Gestes répétitifs',
  'Poste non rangé',
  'Ambiances physiques',
  'Zone de travail endommagée',
  'Circulation escalier',
  'Circulation endommagées',
  'ATJ',
  'REFUS',
  'MP',
];

const FALLBACK_DOMAINE = ['Sécurité', 'Qualité', 'Environnement'];
const FALLBACK_ORIGINE = ['Remontée terrain', 'visite animatrice', 'Suivi AT', 'Audit', 'Demande client', 'CSSCT', 'Demande GIST'];
const FALLBACK_PILOTE = ['Fiona', 'Natacha', 'Ketty', 'Emilie', 'Animatrices', 'Laurent', 'Léa'];

const EMPTY_OPTS: QhseFormOptions = {
  salaries: [],
  chantiers: [],
  emploiLabels: [],
  siegeLabels: [],
  facteurLabels: [],
  categorieLabels: [],
  domaineLabels: [],
  origineLabels: [],
  piloteLabels: [],
};

function useEditableTags(storageKey: string, baseList: string[]) {
  const [added, setAdded] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`qhse_tags_add_${storageKey}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`qhse_tags_del_${storageKey}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const hiddenSet = new Set(hidden.map((x) => x.toLowerCase()));
  const merged = Array.from(new Set([...baseList, ...added])).filter((x) => !hiddenSet.has(x.toLowerCase()));

  const addTag = (label: string) => {
    const clean = label.trim();
    if (!clean) return;
    const nextHidden = hidden.filter((h) => h.toLowerCase() !== clean.toLowerCase());
    setHidden(nextHidden);
    try { localStorage.setItem(`qhse_tags_del_${storageKey}`, JSON.stringify(nextHidden)); } catch {}
    if (!added.some((a) => a.toLowerCase() === clean.toLowerCase())) {
      const nextAdded = [...added, clean];
      setAdded(nextAdded);
      try { localStorage.setItem(`qhse_tags_add_${storageKey}`, JSON.stringify(nextAdded)); } catch {}
    }
  };

  const deleteTag = (label: string) => {
    const nextAdded = added.filter((a) => a.toLowerCase() !== label.toLowerCase());
    setAdded(nextAdded);
    try { localStorage.setItem(`qhse_tags_add_${storageKey}`, JSON.stringify(nextAdded)); } catch {}
    if (!hidden.some((h) => h.toLowerCase() === label.toLowerCase())) {
      const nextHidden = [...hidden, label];
      setHidden(nextHidden);
      try { localStorage.setItem(`qhse_tags_del_${storageKey}`, JSON.stringify(nextHidden)); } catch {}
    }
  };

  return { items: merged, addTag, deleteTag };
}

export function CreateAtModal({
  open,
  nextNumero,
  onClose,
  onCreated,
}: {
  open: boolean;
  nextNumero: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [opts, setOpts] = useState<QhseFormOptions>(EMPTY_OPTS);
  const [loadingOpts, setLoadingOpts] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const [numero, setNumero] = useState(nextNumero);
  const [date, setDate] = useState(todayIso);
  const [heure, setHeure] = useState(nowTime);
  const [salarie, setSalarie] = useState('');
  const [emploi, setEmploi] = useState('Agent de service');
  const [lieu, setLieu] = useState('');
  const [type, setType] = useState('ATAA');
  const [circonstances, setCirconstances] = useState('');
  const [lesions, setLesions] = useState('');
  const [siege, setSiege] = useState('');
  const [facteur, setFacteur] = useState('Humain');
  const [categorie, setCategorie] = useState('');
  const [joursArret, setJoursArret] = useState(0);
  const [enqueteStatut, setEnqueteStatut] = useState('A faire');

  const salarieTags = useEditableTags('at_salaries', opts.salaries);
  const emploiTags = useEditableTags('at_emploi', opts.emploiLabels.length > 0 ? opts.emploiLabels : FALLBACK_EMPLOI);
  const siegeTags = useEditableTags('at_siege', opts.siegeLabels.length > 0 ? opts.siegeLabels : FALLBACK_SIEGE);
  const facteurTags = useEditableTags('at_facteur', opts.facteurLabels.length > 0 ? opts.facteurLabels : FALLBACK_FACTEUR);
  const categorieTags = useEditableTags('at_categorie', opts.categorieLabels.length > 0 ? opts.categorieLabels : FALLBACK_CATEGORIE);

  useEffect(() => {
    if (!open) return;
    setNumero(nextNumero);
    setDate(new Date().toISOString().slice(0, 10));
    setCirconstances('');
    setSalarie('');
    setLieu('');
    setLesions('');
    setJoursArret(0);
    setLoadingOpts(true);
    fetchQhseFormOptions()
      .then(setOpts)
      .catch(() => {})
      .finally(() => setLoadingOpts(false));
  }, [open, nextNumero]);

  // Enquête AT auto : "A faire" si ATAA / ATSA / ATJ, sinon "NC"
  useEffect(() => {
    if (type === 'ATAA' || type === 'ATSA' || type === 'ATJ') setEnqueteStatut('A faire');
    else setEnqueteStatut('NC');
  }, [type]);

  if (!open) return null;

  const handleSubmit = async () => {
    if (!circonstances.trim()) {
      toast.error("Décrivez les circonstances de l'accident.");
      return;
    }
    if (!salarie.trim()) {
      toast.error('Sélectionnez ou saisissez le nom du salarié.');
      return;
    }
    const formattedHeure = /^\d{2}:\d{2}$/.test(heure) ? heure.replace(':', 'h') : heure;
    setSubmitting(true);
    try {
      await createAccidentItem({
        circonstances,
        numero,
        date,
        heure: formattedHeure,
        salarie,
        emploi,
        lieu,
        type,
        lesions,
        siege,
        facteur,
        categorie,
        joursArret,
        enqueteStatut,
      });
      toast.success(`Événement N° ${numero} enregistré sur Monday !`);
      onCreated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de l'enregistrement.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-red-50 text-red-600">
              <HeartPulse className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-[#0B2D48]">Déclarer un Accident / Événement (AT / MP)</h3>
              <p className="text-[11px] text-slate-500">
                N° {numero} généré automatiquement · relié à Liste des Salariés &amp; Chantiers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">N° Accident (auto)</label>
            <input
              type="text"
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-extrabold text-[#0B2D48]"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Date *</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Heure</label>
            <input
              type="time"
              value={heure}
              onChange={(e) => setHeure(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">
              Salarié concerné * {loadingOpts && <span className="text-slate-400 font-normal">(chargement...)</span>}
            </label>
            <CustomSelect
              value={salarie}
              onChange={setSalarie}
              allowCreate
              searchable
              onCreateOption={salarieTags.addTag}
              onDeleteOption={salarieTags.deleteTag}
              className="w-full"
              placeholder="Rechercher un salarié ou en ajouter un..."
              options={salarieTags.items.map((s) => ({ value: s, label: s }))}
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Type *</label>
            <CustomSelect
              value={type}
              onChange={setType}
              className="w-full"
              options={TYPE_AT_OPTIONS}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">Lieu / Chantier</label>
            <CustomSelect
              value={lieu}
              onChange={setLieu}
              allowCreate
              searchable
              className="w-full"
              placeholder="Choisir un chantier ou saisir (ex: GROUPE FACILITY)..."
              options={[
                { value: 'GROUPE FACILITY', label: 'GROUPE FACILITY' },
                ...opts.chantiers.map((c) => ({ value: c.name, label: c.name })),
              ]}
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Emploi</label>
            <CustomSelect
              value={emploi}
              onChange={setEmploi}
              allowCreate
              searchable
              onCreateOption={emploiTags.addTag}
              onDeleteOption={emploiTags.deleteTag}
              className="w-full"
              options={emploiTags.items.map((e) => ({ value: e, label: e }))}
            />
          </div>

          <div className="sm:col-span-3">
            <label className="block font-bold text-slate-700 mb-1">Circonstances de l&apos;AT *</label>
            <textarea
              rows={2}
              value={circonstances}
              onChange={(e) => setCirconstances(e.target.value)}
              placeholder="Décrivez précisément ce qui s'est passé..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">Nature des lésions</label>
            <input
              type="text"
              value={lesions}
              onChange={(e) => setLesions(e.target.value)}
              placeholder="Ex : Entorse cheville, coupure doigt, choc coude..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Siège des lésions</label>
            <CustomSelect
              value={siege}
              onChange={setSiege}
              allowCreate
              searchable
              onCreateOption={siegeTags.addTag}
              onDeleteOption={siegeTags.deleteTag}
              className="w-full"
              placeholder="Choisir ou ajouter..."
              options={siegeTags.items.map((s) => ({ value: s, label: s }))}
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Facteur</label>
            <CustomSelect
              value={facteur}
              onChange={setFacteur}
              allowCreate
              searchable
              onCreateOption={facteurTags.addTag}
              onDeleteOption={facteurTags.deleteTag}
              className="w-full"
              options={facteurTags.items.map((f) => ({ value: f, label: f }))}
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Catégorie</label>
            <CustomSelect
              value={categorie}
              onChange={setCategorie}
              allowCreate
              searchable
              onCreateOption={categorieTags.addTag}
              onDeleteOption={categorieTags.deleteTag}
              className="w-full"
              placeholder="Choisir ou ajouter..."
              options={categorieTags.items.map((c) => ({ value: c, label: c }))}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Jours arrêt</label>
              <input
                type="number"
                min={0}
                value={joursArret}
                onChange={(e) => setJoursArret(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Enquête AT</label>
              <CustomSelect
                value={enqueteStatut}
                onChange={setEnqueteStatut}
                className="w-full"
                options={[
                  { value: 'A faire', label: 'A faire', dotColor: '#f59e0b' },
                  { value: 'Faite', label: 'Faite', dotColor: '#10b981' },
                  { value: 'NC', label: 'NC', dotColor: '#94a3b8' },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            <span>Enregistrer l&apos;événement</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function CreatePaQseModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [opts, setOpts] = useState<QhseFormOptions>(EMPTY_OPTS);
  const [submitting, setSubmitting] = useState(false);

  const [description, setDescription] = useState('');
  const [domaine, setDomaine] = useState('Sécurité');
  const [origine, setOrigine] = useState('Remontée terrain');
  const [priorite, setPriorite] = useState('MOYEN TERME');
  const [pilote, setPilote] = useState('Fiona');
  const [chantierId, setChantierId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [commentaires, setCommentaires] = useState('');

  const domaineTags = useEditableTags('pa_domaine', opts.domaineLabels.length > 0 ? opts.domaineLabels : FALLBACK_DOMAINE);
  const origineTags = useEditableTags('pa_origine', opts.origineLabels.length > 0 ? opts.origineLabels : FALLBACK_ORIGINE);
  const piloteTags = useEditableTags('pa_pilote', opts.piloteLabels.length > 0 ? opts.piloteLabels : FALLBACK_PILOTE);

  useEffect(() => {
    if (!open) return;
    setDescription('');
    setCommentaires('');
    setChantierId('');
    setDate(new Date().toISOString().slice(0, 10));
    fetchQhseFormOptions()
      .then(setOpts)
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const handleSubmit = async () => {
    if (!description.trim()) {
      toast.error("Indiquez la description de l'action QSE.");
      return;
    }
    setSubmitting(true);
    try {
      await createPaQseItem({
        description,
        domaine,
        origine,
        priorite,
        pilote,
        chantierId: chantierId || undefined,
        date,
        commentaires,
      });
      toast.success('Action PA QSE créée sur Monday !');
      onCreated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de la création de l'action.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-50 text-[#0097D7]">
              <ClipboardPlus className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-[#0B2D48]">Nouvelle action — Plan d&apos;Action QSE</h3>
              <p className="text-[11px] text-slate-500">Ajoutée directement dans « Plan d&apos;action en cours »</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Description / Action à mener *</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex : Vérifier la conformité des EPI sur site..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Domaine</label>
              <CustomSelect
                value={domaine}
                onChange={setDomaine}
                allowCreate
                searchable
                onCreateOption={domaineTags.addTag}
                onDeleteOption={domaineTags.deleteTag}
                className="w-full"
                options={domaineTags.items.map((d) => ({ value: d, label: d }))}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Origine</label>
              <CustomSelect
                value={origine}
                onChange={setOrigine}
                allowCreate
                searchable
                onCreateOption={origineTags.addTag}
                onDeleteOption={origineTags.deleteTag}
                className="w-full"
                options={origineTags.items.map((o) => ({ value: o, label: o }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Priorité</label>
              <CustomSelect
                value={priorite}
                onChange={setPriorite}
                className="w-full"
                options={[
                  { value: 'URGENT ⚠️️', label: 'URGENT ⚠️', dotColor: '#ef4444' },
                  { value: 'HAUTE', label: 'HAUTE', dotColor: '#7e22ce' },
                  { value: 'MOYEN TERME', label: 'MOYEN TERME', dotColor: '#6366f1' },
                  { value: 'LONG TERME', label: 'LONG TERME', dotColor: '#0ea5e9' },
                ]}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Pilote</label>
              <CustomSelect
                value={pilote}
                onChange={setPilote}
                allowCreate
                searchable
                onCreateOption={piloteTags.addTag}
                onDeleteOption={piloteTags.deleteTag}
                className="w-full"
                options={piloteTags.items.map((p) => ({ value: p, label: p }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Chantier lié (optionnel)</label>
              <CustomSelect
                value={chantierId}
                onChange={setChantierId}
                searchable
                className="w-full"
                placeholder="Aucun chantier lié"
                options={[
                  { value: '', label: 'Aucun chantier lié' },
                  ...opts.chantiers.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Commentaires</label>
            <textarea
              rows={2}
              value={commentaires}
              onChange={(e) => setCommentaires(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            <span>Créer l&apos;action</span>
          </button>
        </div>
      </div>
    </div>
  );
}
