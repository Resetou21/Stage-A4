import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Activity,
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardPlus,
  Clock,
  ExternalLink,
  FileText,
  HeartPulse,
  Loader2,
  User,
  X,
} from 'lucide-react';
import CustomSelect from '@components/CustomSelect';
import {
  createAccidentItem,
  createPaQseItem,
  fetchQhseFormOptions,
  updateAccidentItem,
  type AccidentItem,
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
  { value: 'ATAA', label: 'ATAA', desc: 'Avec arrêt', activeCls: 'border-red-500 bg-red-50 text-red-700 ring-1 ring-red-200', dot: '#ef4444' },
  { value: 'ATSA', label: 'ATSA', desc: 'Sans arrêt', activeCls: 'border-purple-500 bg-purple-50 text-purple-700 ring-1 ring-purple-200', dot: '#9333ea' },
  { value: 'ATJ', label: 'ATJ', desc: 'Trajet', activeCls: 'border-orange-500 bg-orange-50 text-orange-700 ring-1 ring-orange-200', dot: '#f97316' },
  { value: 'SOIN BENIN', label: 'Soin bénin', desc: 'Léger', activeCls: 'border-emerald-500 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200', dot: '#10b981' },
  { value: "PRESQU'AT", label: "Presqu'AT", desc: 'Incident', activeCls: 'border-amber-500 bg-amber-50 text-amber-800 ring-1 ring-amber-200', dot: '#f59e0b' },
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

const FALLBACK_FACTEUR = ['Humain', 'Organisationnel', 'Technique', 'Environnement', 'ATJ', 'MP', 'REFUS'];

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

function calcDaysDiff(startIso: string, endIso?: string): number {
  if (!startIso || !/^\d{4}-\d{2}-\d{2}/.test(startIso)) return 0;
  const [y, m, d] = startIso.slice(0, 10).split('-').map(Number);
  const start = new Date(y, m - 1, d);
  let end: Date;
  if (endIso && /^\d{4}-\d{2}-\d{2}/.test(endIso)) {
    const [ey, em, ed] = endIso.slice(0, 10).split('-').map(Number);
    end = new Date(ey, em - 1, ed);
  } else {
    const now = new Date();
    end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  const diff = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff);
}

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

function normalizeTimeForInput(raw: string | null | undefined): string {
  if (!raw) return '';
  const m = String(raw).trim().match(/^(\d{1,2})\s*[hH:]\s*(\d{0,2})/);
  if (!m) return '';
  const hh = String(Math.min(23, Math.max(0, parseInt(m[1], 10)))).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, parseInt(m[2] || '0', 10)))).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function CreateAtModal({
  open,
  nextNumero,
  editAccident,
  onOpenMonday,
  onClose,
  onCreated,
}: {
  open: boolean;
  nextNumero: string;
  editAccident?: AccidentItem | null;
  onOpenMonday?: (itemId: string) => void;
  onClose: () => void;
  onCreated: () => void;
}) {
  const isEdit = Boolean(editAccident);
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
  const [statutArret, setStatutArret] = useState<"En cours d'arrêt" | 'Clôturé' | 'Sans arrêt'>("En cours d'arrêt");
  const [dateFinArret, setDateFinArret] = useState(todayIso);
  const [joursArretManual, setJoursArretManual] = useState<string>('');
  const [enqueteStatut, setEnqueteStatut] = useState('A faire');

  const salarieTags = useEditableTags('at_salaries', opts.salaries);
  const emploiTags = useEditableTags('at_emploi', opts.emploiLabels.length > 0 ? opts.emploiLabels : FALLBACK_EMPLOI);
  const siegeTags = useEditableTags('at_siege', opts.siegeLabels.length > 0 ? opts.siegeLabels : FALLBACK_SIEGE);
  const facteurTags = useEditableTags('at_facteur', opts.facteurLabels.length > 0 ? opts.facteurLabels : FALLBACK_FACTEUR);
  const categorieTags = useEditableTags('at_categorie', opts.categorieLabels.length > 0 ? opts.categorieLabels : FALLBACK_CATEGORIE);

  useEffect(() => {
    if (!open) return;
    const t = new Date().toISOString().slice(0, 10);
    if (editAccident) {
      setNumero(editAccident.numero || '');
      setDate(editAccident.date || t);
      setHeure(normalizeTimeForInput(editAccident.heure));
      setSalarie(editAccident.salarie || '');
      setEmploi(editAccident.emploi || '');
      setLieu(editAccident.lieu || '');
      setType((editAccident.type || 'ATAA').toUpperCase());
      setCirconstances(editAccident.name || '');
      setLesions(editAccident.lesions || '');
      setSiege(editAccident.siege || '');
      setFacteur(editAccident.facteur || '');
      setCategorie(editAccident.categorie || '');

      const stArret: "En cours d'arrêt" | 'Clôturé' | 'Sans arrêt' = editAccident.isArretEnCours
        ? "En cours d'arrêt"
        : editAccident.isArretCloture || editAccident.joursArretSaisi > 0
        ? 'Clôturé'
        : 'Sans arrêt';
      setStatutArret(stArret);
      setDateFinArret(editAccident.dateFinArret || editAccident.date || t);
      setJoursArretManual(stArret === 'Clôturé' && editAccident.joursArretSaisi > 0 ? String(editAccident.joursArretSaisi) : '');

      const enqLow = (editAccident.enqueteStatut || '').toLowerCase();
      setEnqueteStatut(enqLow === 'a faire' ? 'A faire' : enqLow === 'faite' ? 'Faite' : enqLow === 'nc' ? 'NC' : editAccident.enqueteStatut || 'NC');
    } else {
      setNumero(nextNumero);
      setDate(t);
      setHeure(`${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`);
      setDateFinArret(t);
      setCirconstances('');
      setSalarie('');
      setEmploi('Agent de service');
      setLieu('');
      setLesions('');
      setSiege('');
      setFacteur('Humain');
      setCategorie('');
      setType('ATAA');
      setStatutArret("En cours d'arrêt");
      setJoursArretManual('');
      setEnqueteStatut('A faire');
    }

    setLoadingOpts(true);
    fetchQhseFormOptions()
      .then(setOpts)
      .catch(() => {})
      .finally(() => setLoadingOpts(false));
  }, [open, nextNumero, editAccident]);

  const handleSelectType = (newType: string) => {
    setType(newType);
    if (!isEdit) {
      if (newType === 'ATAA' || newType === 'ATSA' || newType === 'ATJ') setEnqueteStatut('A faire');
      else setEnqueteStatut('NC');

      if (newType === 'ATAA') setStatutArret("En cours d'arrêt");
      else if (newType === 'ATSA' || newType === 'SOIN BENIN' || newType === "PRESQU'AT") setStatutArret('Sans arrêt');
    }
  };

  const autoDays = useMemo(() => {
    if (statutArret === 'Sans arrêt') return 0;
    if (statutArret === "En cours d'arrêt") return calcDaysDiff(date);
    return calcDaysDiff(date, dateFinArret);
  }, [statutArret, date, dateFinArret]);

  const effectiveDays =
    statutArret === 'Clôturé' && joursArretManual.trim() !== ''
      ? Math.max(0, Number(joursArretManual) || 0)
      : autoDays;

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
      if (editAccident) {
        await updateAccidentItem(editAccident.id, {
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
          joursArret: effectiveDays,
          statutArret,
          dateFinArret: statutArret === 'Clôturé' ? dateFinArret : undefined,
          enqueteStatut,
        });
        toast.success(`Fiche AT${numero ? ` N° ${numero}` : ''} mise à jour sur Monday !`);
      } else {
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
          joursArret: effectiveDays,
          statutArret,
          dateFinArret: statutArret === 'Clôturé' ? dateFinArret : undefined,
          enqueteStatut,
        });
        toast.success(`Événement N° ${numero} enregistré sur Monday !`);
      }
      onCreated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de l'enregistrement.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col"
      >
        {/* Header visuel */}
        <div
          className="flex items-center justify-between px-5 py-4 text-white shrink-0"
          style={{
            background: isEdit
              ? 'linear-gradient(135deg, #0B2D48 0%, #1B5580 65%, #0097D7 100%)'
              : 'linear-gradient(135deg, #7F1D1D 0%, #B91C1C 60%, #DC2626 100%)',
          }}
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 border border-white/25">
              <HeartPulse className="h-5 w-5 text-white" />
            </span>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-extrabold">
                  {isEdit ? 'Fiche Accident / Événement (AT / MP)' : 'Déclarer un Accident / Événement (AT / MP)'}
                </h3>
                {numero && (
                  <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-extrabold">
                    N° {numero}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/85 mt-0.5">
                {isEdit
                  ? `${salarie || 'Salarié'} · Consultez et modifiez directement la fiche sans quitter le Hub`
                  : 'Relié à la Liste des Salariés & Chantiers · Calcul automatique des jours d’arrêt'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Corps organisé en 3 sections visuelles */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {/* SECTION 1 : QUI & QUAND */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#0B2D48]">
              <User className="h-3.5 w-3.5 text-[#0097D7]" />
              <span>1. Identification &amp; Type d&apos;événement</span>
            </div>

            {/* Type AT en boutons visuels directs */}
            <div>
              <label className="block font-bold text-slate-700 mb-1.5">Type d&apos;événement *</label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {TYPE_AT_OPTIONS.map((t) => {
                  const active = type === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => handleSelectType(t.value)}
                      className={`rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer ${
                        active ? t.activeCls : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-extrabold text-[11.5px]">
                        <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: t.dot }} />
                        <span className="truncate">{t.label}</span>
                      </div>
                      <div className="text-[10px] opacity-75 mt-0.5">{t.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">N° Accident</label>
                <input
                  type="text"
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-extrabold text-[#0B2D48]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Date de l&apos;événement *</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Heure</label>
                <input
                  type="time"
                  value={heure}
                  onChange={(e) => setHeure(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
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
                  placeholder="Rechercher un salarié ou en ajouter..."
                  options={salarieTags.items.map((s) => ({ value: s, label: s }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Emploi / Poste</label>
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
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Lieu / Chantier</label>
              <CustomSelect
                value={lieu}
                onChange={setLieu}
                allowCreate
                searchable
                className="w-full"
                placeholder="Choisir un chantier ou saisir (ex : GROUPE FACILITY)..."
                options={[
                  { value: 'GROUPE FACILITY', label: 'GROUPE FACILITY' },
                  ...opts.chantiers.map((c) => ({ value: c.name, label: c.name })),
                ]}
              />
            </div>
          </div>

          {/* SECTION 2 : CIRCONSTANCES & ANALYSE */}
          <div className="rounded-2xl border border-sky-200/80 bg-sky-50/40 p-4 space-y-3">
            <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#0B2D48]">
              <FileText className="h-3.5 w-3.5 text-[#0097D7]" />
              <span>2. Circonstances &amp; Lésions</span>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Circonstances de l&apos;AT *</label>
              <textarea
                rows={2}
                value={circonstances}
                onChange={(e) => setCirconstances(e.target.value)}
                placeholder="Décrivez précisément ce qui s'est passé..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:border-[#0097D7] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nature des lésions</label>
                <input
                  type="text"
                  value={lesions}
                  onChange={(e) => setLesions(e.target.value)}
                  placeholder="Ex : Entorse cheville, coupure doigt..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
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
            </div>
          </div>

          {/* SECTION 3 : ARRÊT DE TRAVAIL & ENQUÊTE AT */}
          <div className="rounded-2xl border border-amber-200/90 bg-amber-50/45 p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#0B2D48]">
                <Activity className="h-3.5 w-3.5 text-amber-600" />
                <span>3. Suivi de l&apos;arrêt de travail &amp; Enquête AT</span>
              </div>
              {statutArret !== 'Sans arrêt' && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    statutArret === "En cours d'arrêt"
                      ? 'bg-amber-600 text-white'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  {statutArret === "En cours d'arrêt"
                    ? `Calcul auto : ${effectiveDays} j (évolutif chaque jour)`
                    : `Durée figée : ${effectiveDays} j`}
                </span>
              )}
            </div>

            {/* Sélecteur 3 états de l'arrêt */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    val: "En cours d'arrêt" as const,
                    label: "En cours d'arrêt",
                    sub: 'Calcul auto des jours',
                    cls: 'border-amber-500 bg-amber-100/80 text-amber-900 ring-1 ring-amber-300',
                  },
                  {
                    val: 'Clôturé' as const,
                    label: 'Arrêt clôturé',
                    sub: 'Date de reprise connue',
                    cls: 'border-emerald-500 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
                  },
                  {
                    val: 'Sans arrêt' as const,
                    label: 'Sans arrêt',
                    sub: '0 jour d’arrêt',
                    cls: 'border-slate-500 bg-slate-100 text-slate-800 ring-1 ring-slate-200',
                  },
                ]
              ).map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => {
                    setStatutArret(opt.val);
                    setJoursArretManual('');
                  }}
                  className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                    statutArret === opt.val ? opt.cls : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-extrabold text-[12px]">{opt.label}</div>
                  <div className="text-[10.5px] opacity-80">{opt.sub}</div>
                </button>
              ))}
            </div>

            {statutArret === "En cours d'arrêt" && (
              <div className="flex items-center gap-2 rounded-xl bg-white border border-amber-200 px-3 py-2 text-[11.5px] text-amber-900 font-semibold">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>
                  Tant que l&apos;arrêt reste <strong>En cours</strong>, le compteur se met à jour automatiquement chaque jour (actuellement{' '}
                  <strong>{effectiveDays} jour{effectiveDays > 1 ? 's' : ''}</strong>). Tu pourras le clôturer en 1 clic dès la reprise !
                </span>
              </div>
            )}

            {statutArret === 'Clôturé' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-emerald-600" /> Date de fin / reprise
                  </label>
                  <input
                    type="date"
                    value={dateFinArret}
                    onChange={(e) => {
                      setDateFinArret(e.target.value);
                      setJoursArretManual('');
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nombre de jours d&apos;arrêt</label>
                  <input
                    type="number"
                    min={0}
                    value={joursArretManual !== '' ? joursArretManual : String(autoDays)}
                    onChange={(e) => setJoursArretManual(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-extrabold text-[#0B2D48]"
                  />
                </div>
              </div>
            )}

            {/* Enquête AT en boutons larges (jamais tronqué !) */}
            <div>
              <label className="block font-bold text-slate-700 mb-1.5">Enquête AT</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: 'A faire', label: 'A faire', cls: 'border-amber-500 bg-amber-100 text-amber-900' },
                  { value: 'Faite', label: 'Faite', cls: 'border-emerald-500 bg-emerald-100 text-emerald-800' },
                  { value: 'NC', label: 'Non concerné (NC)', cls: 'border-slate-400 bg-slate-200 text-slate-800' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setEnqueteStatut(opt.value)}
                    className={`rounded-xl border py-2 px-2 text-center font-bold cursor-pointer ${
                      enqueteStatut === opt.value ? opt.cls : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5 shrink-0">
          <div>
            {isEdit && editAccident && onOpenMonday && (
              <button
                type="button"
                onClick={() => onOpenMonday(editAccident.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:border-sky-300 hover:text-[#0B2D48] cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Ouvrir sur Monday</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-5 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>{isEdit ? 'Enregistrer les modifications' : "Enregistrer l'événement"}</span>
            </button>
          </div>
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col"
      >
        <div
          className="flex items-center justify-between px-5 py-4 text-white shrink-0"
          style={{ background: 'linear-gradient(135deg, #0B2D48 0%, #1B5580 65%, #0097D7 100%)' }}
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 border border-white/25">
              <ClipboardPlus className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold">Nouvelle action — Plan d&apos;Action QSE</h3>
              <p className="text-[11px] text-white/80">Ajoutée directement dans « Plan d&apos;action en cours »</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Description / Action à mener *</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex : Vérifier la conformité des EPI sur site..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:bg-white focus:border-[#0097D7] focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Commentaires</label>
            <textarea
              rows={2}
              value={commentaires}
              onChange={(e) => setCommentaires(e.target.value)}
              placeholder="Détails complémentaires..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:bg-white focus:border-[#0097D7] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D48] px-5 py-2 text-xs font-bold text-white hover:bg-[#0B2D48]/90 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            <span>Créer l&apos;action</span>
          </button>
        </div>
      </div>
    </div>
  );
}
