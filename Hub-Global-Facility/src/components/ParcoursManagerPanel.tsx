import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  HelpCircle,
  Layers,
  Loader2,
  Mail,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import {
  BrevoTemplateInfo,
  createBrandedBrevoTemplate,
} from '../services/brevoCampaignService';
import {
  ContactCampaignMeta,
  ContactGroup,
  ParcoursStep,
  ProspectionCampaign,
  ProspectionParcours,
  StepCondition,
  StepDelayUnit,
  fetchContactGroupsRemote,
  fetchProspectionState,
  formatStepDelayBadge,
  readCachedProspectionState,
  saveParcoursRemote,
  stepDelayInDays,
} from '../services/prospectionCampaignService';

interface ParcoursManagerPanelProps {
  templates: BrevoTemplateInfo[];
  refreshingTemplates: boolean;
  onRefreshTemplates: () => Promise<void> | void;
  onNotify: (toast: { type: 'ok' | 'err'; text: string }) => void;
  onTestTemplateInContacts?: (templateId: number) => void;
  onParcoursCountChange?: (count: number) => void;
  onLaunchParcours?: (parcoursId: string, parcoursName: string) => void;
  onOpenCampaign?: (campaignId: string) => void;
}

const DELAY_UNIT_OPTIONS: FacilitySelectOption[] = [
  { value: 'days', label: 'Jour(s)' },
  { value: 'weeks', label: 'Semaine(s)' },
  { value: 'months', label: 'Mois' },
];

const CONDITION_OPTIONS: FacilitySelectOption[] = [
  { value: 'always', label: 'Toujours envoyer' },
  { value: 'if_not_opened', label: 'Si étape préc. non ouverte' },
  { value: 'if_not_clicked', label: 'Si étape préc. non cliquée' },
  { value: 'if_opened', label: 'Si étape préc. ouverte' },
];

const CONDITION_BADGE: Record<StepCondition, string | null> = {
  always: null,
  if_not_opened: 'Si non ouvert',
  if_not_clicked: 'Si non cliqué',
  if_opened: 'Si ouvert',
};

interface BrandedTemplatePreset {
  id: string;
  label: string;
  templateName: string;
  subject: string;
  tag: string;
  headline: string;
  bodyText: string;
  ctaLabel: string;
  ctaUrl: string;
}

const BRANDED_TEMPLATE_PRESETS: BrandedTemplatePreset[] = [
  {
    id: 'presentation',
    label: 'Présentation commerciale',
    templateName: 'Présentation Groupe Facility (HTML + CTA)',
    subject: 'Propreté & services associés pour votre établissement',
    tag: 'Prospection',
    headline: 'Un partenaire de proximité pour l’entretien de vos locaux',
    bodyText:
      'Implanté en Loire-Atlantique, Groupe Facility accompagne au quotidien les entreprises, commerces et établissements de santé pour la propreté de leurs locaux et la gestion de leurs consommables.\n\nNous serions ravis d’échanger 10 minutes avec vous pour découvrir vos besoins et vous présenter nos engagements qualité.',
    ctaLabel: 'Découvrir nos prestations',
    ctaUrl: 'https://www.groupefacility.fr',
  },
  {
    id: 'relance',
    label: 'Relance douce',
    templateName: 'Relance douce Groupe Facility (HTML + CTA)',
    subject: 'Suite à notre précédent message — Groupe Facility',
    tag: 'Relance',
    headline: 'Souhaitez-vous faire un point rapide sur vos locaux ?',
    bodyText:
      'Je me permets de revenir vers vous suite à notre précédent message.\n\nSi vous souhaitez comparer votre organisation actuelle ou obtenir un chiffrage clair et sans engagement, cliquez simplement sur le bouton ci-dessous.',
    ctaLabel: 'Demander un devis gratuit',
    ctaUrl: 'https://www.groupefacility.fr/contact',
  },
  {
    id: 'pharmacie',
    label: 'Santé / Pharmacie',
    templateName: 'Offre Hygiène & Pharmacies (HTML + CTA)',
    subject: 'Hygiène irréprochable & consommables pour votre officine',
    tag: 'Pharmacie',
    headline: 'Une propreté certifiée au service de votre officine',
    bodyText:
      'En pharmacie et milieu médical, la qualité d’accueil et le respect strict des protocoles d’hygiène font toute la différence auprès de vos patients.\n\nNos équipes formées et nos suivis qualité réguliers vous assurent des locaux impeccables tout au long de l’année.',
    ctaLabel: 'Découvrir notre offre Santé',
    ctaUrl: 'https://www.groupefacility.fr',
  },
];

function createImmutableStepId(): string {
  return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const DEFAULT_PARCOURS_FOLDERS = [
  'Onboarding & Clients',
  'Prospection Secteurs',
  'Campagnes Ponctuelles',
  'Fidélisation & Interlocuteurs',
];

function inferParcoursFolder(p: ProspectionParcours): string {
  if (p.folder && p.folder.trim()) return p.folder.trim();
  const hay = `${p.name} ${p.sectorTag}`.toLowerCase();
  if (hay.includes('bienvenue') || hay.includes('onboarding') || hay.includes('client')) {
    return 'Onboarding & Clients';
  }
  if (hay.includes('voeu') || hay.includes('vœu') || hay.includes('ponctuel') || hay.includes('actualit')) {
    return 'Campagnes Ponctuelles';
  }
  if (hay.includes('interlocuteur') || hay.includes('fidel') || hay.includes('fidél')) {
    return 'Fidélisation & Interlocuteurs';
  }
  return 'Prospection Secteurs';
}

function formatDateFrShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export default function ParcoursManagerPanel({
  templates,
  refreshingTemplates,
  onRefreshTemplates,
  onNotify,
  onTestTemplateInContacts,
  onParcoursCountChange,
  onLaunchParcours,
  onOpenCampaign,
}: ParcoursManagerPanelProps) {
  const initialCache = useMemo(() => readCachedProspectionState(), []);
  const [parcoursList, setParcoursList] = useState<ProspectionParcours[]>(() => initialCache?.parcours || []);
  const [campaigns, setCampaigns] = useState<ProspectionCampaign[]>(() => initialCache?.campaigns || []);
  const [groups, setGroups] = useState<ContactGroup[]>(() => initialCache?.groups || []);
  const [contactsMeta, setContactsMeta] = useState<Record<string, ContactCampaignMeta>>(
    () => initialCache?.contacts || {}
  );
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [selectedParcoursId, setSelectedParcoursId] = useState<string>(() => initialCache?.parcours?.[0]?.id || '');
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [parcoursSearch, setParcoursSearch] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [customFolders, setCustomFolders] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('facility_parcours_custom_folders_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()) : [];
    } catch {
      return [];
    }
  });
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderInput, setNewFolderInput] = useState('');
  const [draggingParcoursId, setDraggingParcoursId] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [templateSearch, setTemplateSearch] = useState('');
  const [showBrandedCreator, setShowBrandedCreator] = useState(false);
  const [creatingBranded, setCreatingBranded] = useState(false);
  const [tplName, setTplName] = useState(BRANDED_TEMPLATE_PRESETS[0].templateName);
  const [tplSubject, setTplSubject] = useState(BRANDED_TEMPLATE_PRESETS[0].subject);
  const [tplTag, setTplTag] = useState(BRANDED_TEMPLATE_PRESETS[0].tag);
  const [tplHeadline, setTplHeadline] = useState(BRANDED_TEMPLATE_PRESETS[0].headline);
  const [tplBody, setTplBody] = useState(BRANDED_TEMPLATE_PRESETS[0].bodyText);
  const [tplCtaLabel, setTplCtaLabel] = useState(BRANDED_TEMPLATE_PRESETS[0].ctaLabel);
  const [tplCtaUrl, setTplCtaUrl] = useState(BRANDED_TEMPLATE_PRESETS[0].ctaUrl);
  const [tplSigName, setTplSigName] = useState('L’équipe Groupe Facility');
  const [tplSigRole, setTplSigRole] = useState('Propreté & Services associés · Loire-Atlantique');
  const [showHelpTip, setShowHelpTip] = useState(false);
  const [loading, setLoading] = useState(() => !initialCache?.parcours?.length);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const applyBrandedPreset = (preset: BrandedTemplatePreset) => {
    setTplName(preset.templateName);
    setTplSubject(preset.subject);
    setTplTag(preset.tag);
    setTplHeadline(preset.headline);
    setTplBody(preset.bodyText);
    setTplCtaLabel(preset.ctaLabel);
    setTplCtaUrl(preset.ctaUrl);
  };

  const handleCreateBrandedTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplSubject.trim() || !tplBody.trim()) {
      onNotify({ type: 'err', text: 'Renseignez le nom, l’objet et le texte du template.' });
      return;
    }
    setCreatingBranded(true);
    try {
      const created = await createBrandedBrevoTemplate({
        templateName: tplName.trim(),
        subject: tplSubject.trim(),
        tag: tplTag.trim(),
        headline: tplHeadline.trim() || tplSubject.trim(),
        bodyText: tplBody.trim(),
        ctaLabel: tplCtaLabel.trim() || 'Découvrir nos prestations',
        ctaUrl: tplCtaUrl.trim() || 'https://www.groupefacility.fr',
        signatureName: tplSigName.trim() || undefined,
        signatureRole: tplSigRole.trim() || undefined,
      });
      setShowBrandedCreator(false);
      setTemplateSearch('');
      await onRefreshTemplates();
      onNotify({
        type: 'ok',
        text: `Template HTML #${created.id} « ${created.name} » créé et activé sur Brevo !`,
      });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Impossible de créer le template sur Brevo.' });
    } finally {
      setCreatingBranded(false);
    }
  };

  const loadState = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [state, grpRes] = await Promise.all([
        fetchProspectionState(false),
        fetchContactGroupsRemote(false).catch(() => null),
      ]);
      const list = state.parcours || [];
      setParcoursList(list);
      setCampaigns(state.campaigns || []);
      if (grpRes?.groups) setGroups(grpRes.groups);
      else if (state.groups) setGroups(state.groups);
      setContactsMeta(state.contacts || {});
      onParcoursCountChange?.(list.length);
      setSelectedParcoursId((prev) =>
        prev && list.some((p) => p.id === prev) ? prev : list[0]?.id || ''
      );
      setDirty(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadState(Boolean(initialCache?.parcours?.length));
  }, [initialCache]);

  const activeTemplates = useMemo(() => templates.filter((t) => t.isActive), [templates]);
  const inactiveTemplates = useMemo(() => templates.filter((t) => !t.isActive), [templates]);
  const templateMap = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);

  const templateOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: '', label: '— Choisir un template Brevo —' },
      ...activeTemplates.map((t) => ({
        value: String(t.id),
        label: `#${t.id} · ${t.name}${t.subject ? ` — ${t.subject}` : ''}`,
        badge: t.tags && t.tags.length > 0 ? t.tags.map((tg) => `#${tg}`).join(' ') : undefined,
      })),
    ],
    [activeTemplates]
  );

  const selectedParcours = useMemo(
    () => parcoursList.find((p) => p.id === selectedParcoursId) || parcoursList[0] || null,
    [parcoursList, selectedParcoursId]
  );

  const parcoursByFolder = useMemo(() => {
    const q = parcoursSearch.trim().toLowerCase();
    const grouped = new Map<string, ProspectionParcours[]>();
    if (!q) {
      customFolders.forEach((f) => {
        if (f.trim() && !grouped.has(f.trim())) grouped.set(f.trim(), []);
      });
    }
    for (const p of parcoursList) {
      const folder = inferParcoursFolder(p);
      if (q) {
        const hay = `${p.name} ${p.sectorTag} ${folder} ${p.steps.map((s) => s.label).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const arr = grouped.get(folder) || [];
      arr.push(p);
      grouped.set(folder, arr);
    }
    return Array.from(grouped.entries()).sort((a, b) => a[0].localeCompare(b[0], 'fr'));
  }, [parcoursList, parcoursSearch, customFolders]);

  const handleCreateCustomFolder = () => {
    const clean = newFolderInput.trim();
    if (!clean) return;
    const nextFolders = Array.from(new Set([...customFolders, clean]));
    setCustomFolders(nextFolders);
    try {
      localStorage.setItem('facility_parcours_custom_folders_v1', JSON.stringify(nextFolders));
    } catch {
      // ignore
    }
    setNewFolderInput('');
    setShowNewFolderInput(false);
    setCollapsedFolders((prev) => ({ ...prev, [clean]: false }));
    onNotify({ type: 'ok', text: `Dossier « ${clean} » créé ! Glissez-y un parcours ou cliquez sur « + ».` });
  };

  const moveParcoursToFolder = (parcoursId: string, targetFolder: string) => {
    const target = parcoursList.find((p) => p.id === parcoursId);
    if (!target) return;
    if (inferParcoursFolder(target) === targetFolder) return;
    const next = parcoursList.map((p) =>
      p.id === parcoursId ? { ...p, folder: targetFolder, updatedAt: new Date().toISOString() } : p
    );
    setCollapsedFolders((prev) => ({ ...prev, [targetFolder]: false }));
    void persistParcours(next, `« ${target.name} » rangé dans le dossier « ${targetFolder} ».`);
  };

  const filteredTemplatesModal = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.subject || '').toLowerCase().includes(q) ||
        (t.tags || []).some((tg) => tg.toLowerCase().includes(q)) ||
        String(t.id).includes(q)
    );
  }, [templates, templateSearch]);

  const persistParcours = async (next: ProspectionParcours[], toastText?: string) => {
    setParcoursList(next);
    onParcoursCountChange?.(next.length);
    setDirty(true);
    setSaving(true);
    try {
      const saved = await saveParcoursRemote(next);
      setParcoursList(saved);
      onParcoursCountChange?.(saved.length);
      setDirty(false);
      if (toastText) onNotify({ type: 'ok', text: toastText });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Erreur lors de la synchronisation des parcours.' });
    } finally {
      setSaving(false);
    }
  };

  const updateLocal = (next: ProspectionParcours[]) => {
    setParcoursList(next);
    setDirty(true);
  };

  const handleSaveManual = async () => {
    await persistParcours(
      parcoursList,
      'Parcours synchronisés avec l’espace Prospection Commerciale.'
    );
  };

  const addParcours = (targetFolder?: string) => {
    const firstTpl = activeTemplates[0]?.id ?? null;
    const newId = `parcours_${Date.now().toString(36)}`;
    const firstStepId = createImmutableStepId();
    const newP: ProspectionParcours = {
      id: newId,
      name: 'Nouveau Parcours',
      folder: targetFolder || undefined,
      sectorTag: '',
      description: '',
      active: true,
      updatedAt: new Date().toISOString(),
      steps: [
        {
          id: firstStepId,
          label: 'Premier contact',
          templateId: firstTpl,
          delayValue: 0,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
          note: '',
        },
        {
          id: createImmutableStepId(),
          label: 'Relance',
          templateId: activeTemplates[1]?.id ?? null,
          delayValue: 7,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
          note: '',
        },
      ],
    };
    setSelectedParcoursId(newId);
    setEditingStepId(firstStepId);
    void persistParcours([...parcoursList, newP], 'Nouveau parcours créé et partagé avec les commerciaux.');
  };

  const addOnboardingClientPreset = () => {
    const newId = `parcours_onboarding_${Date.now().toString(36)}`;
    const s1 = createImmutableStepId();
    const newP: ProspectionParcours = {
      id: newId,
      name: 'Bienvenue Nouveau Client (6 emails · J0→J+45)',
      sectorTag: 'Onboarding',
      description: 'Séquence complète d’intégration nouveau client : J0 Bienvenue + PJ Cahier des charges, J+7 Nos salariés d’abord, J+14 Continuité 99,83 %, J+21 Transparence éco, J+30 Environnement, J+45 Bilan 6 semaines.',
      active: true,
      updatedAt: new Date().toISOString(),
      steps: [
        {
          id: s1,
          label: 'Email 1 — Bienvenue : tout pour bien démarrer',
          templateId: null,
          delayValue: 0,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
          note: 'Infos personnalisées ({{ params.ANIMATEUR_NOM }}, {{ params.ANIMATEUR_TEL }}, {{ params.AGENTS_JOURS_HORAIRES }}, {{ params.CONTRAT_RESUME }}) + Cahier des charges PDF joint automatiquement.',
        },
        {
          id: createImmutableStepId(),
          label: 'Email 2 (J+7) — Notre ADN : nos salariés d’abord',
          templateId: null,
          delayValue: 7,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
          note: 'Lien article : https://www.groupefacility.fr/actualites/nos-salaries-dabord-pourquoi-cest-une-bonne-nouvelle-pour-nos-clients',
        },
        {
          id: createImmutableStepId(),
          label: 'Email 3 (J+14) — Continuité & qualité (99,83 %)',
          templateId: null,
          delayValue: 7,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
          note: 'Système d’astreinte, 99,83 % de prestations réalisées, proximité et passages du responsable de secteur.',
        },
        {
          id: createImmutableStepId(),
          label: 'Email 4 (J+21) — La transparence économique',
          templateId: null,
          delayValue: 7,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
          note: 'Revalorisations calées sur indices officiels + avoir pour fermetures annuelles.',
        },
        {
          id: createImmutableStepId(),
          label: 'Email 5 (J+30) — L’environnement (sacs poubelle)',
          templateId: null,
          delayValue: 9,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
          note: 'Flotte électrique, tournées proches domicile, démarche réduction sacs poubelle sur son site.',
        },
        {
          id: createImmutableStepId(),
          label: 'Email 6 (J+45) — Territoire & bilan 6 semaines',
          templateId: null,
          delayValue: 15,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
          note: 'Re-Pare, Semaine Positive, collecte ASC + invitation bilan 6 semaines avec le responsable de secteur.',
        },
      ],
    };
    setSelectedParcoursId(newId);
    setEditingStepId(s1);
    void persistParcours([...parcoursList, newP], 'Parcours « Bienvenue Nouveau Client (6 emails J0→J+45) » créé ! Associez vos 6 templates Brevo.');
  };

  // Analyse d'impact complète avant toute suppression de parcours (protection contre la casse des séquences en cours)
  const deleteImpact = useMemo(() => {
    if (!deleteTargetId) return null;
    const parcours = parcoursList.find((p) => p.id === deleteTargetId);
    if (!parcours) return null;

    const linkedCamps = campaigns.filter((c) => c.parcoursId === parcours.id);
    const linkedCampIds = new Set(linkedCamps.map((c) => c.id));
    const activeSteps = parcours.steps.filter((s) => s.active && s.templateId != null);
    const totalActiveSteps = activeSteps.length;

    const inProgressContacts: Array<{
      itemId: string;
      label: string;
      email: string;
      sentCount: number;
      totalSteps: number;
    }> = [];
    let historicalContactsCount = 0;

    for (const c of Object.values(contactsMeta)) {
      const usesThisParcours =
        c.parcoursId === parcours.id || (c.campaignId ? linkedCampIds.has(c.campaignId) : false);
      if (!usesThisParcours) continue;

      const states = c.stepStates || {};
      const processedCount = activeSteps.filter((st) => Boolean(states[st.id])).length;
      const anyStepSent = Object.keys(states).length > 0;
      if (anyStepSent) historicalContactsCount++;

      // Un contact est "en cours de progression" si son Go est actif et qu'il reste au moins une étape active à envoyer
      // (ou si le parcours n'a pas encore toutes ses étapes envoyées)
      const isInProgress = Boolean(c.goActive) && (totalActiveSteps === 0 || processedCount < totalActiveSteps);
      if (isInProgress) {
        inProgressContacts.push({
          itemId: c.itemId,
          label: c.company || c.contactName || c.email || `Contact #${c.itemId}`,
          email: c.email || '',
          sentCount: processedCount,
          totalSteps: totalActiveSteps,
        });
      }
    }

    return {
      parcours,
      linkedCampaigns: linkedCamps,
      inProgressContacts,
      historicalContactsCount,
      isBlocked: inProgressContacts.length > 0,
    };
  }, [deleteTargetId, parcoursList, campaigns, contactsMeta]);

  const requestDeleteParcours = (id: string) => {
    if (parcoursList.length <= 1) {
      onNotify({ type: 'err', text: 'Conservez au moins un parcours actif.' });
      return;
    }
    setDeleteTargetId(id);
  };

  const confirmDeleteParcours = () => {
    if (!deleteImpact || deleteImpact.isBlocked) return;
    const id = deleteImpact.parcours.id;
    const name = deleteImpact.parcours.name;
    const next = parcoursList.filter((p) => p.id !== id);
    setDeleteTargetId(null);
    setSelectedParcoursId(next[0]?.id || '');
    setEditingStepId(null);
    void persistParcours(next, `Parcours « ${name} » supprimé.`);
  };

  const insertStepAt = (parcoursId: string, insertIndex: number) => {
    const newStepId = createImmutableStepId();
    const newStep: ParcoursStep = {
      id: newStepId,
      label: insertIndex === 0 ? 'Premier contact' : `Étape ${insertIndex + 1}`,
      templateId: null,
      delayValue: insertIndex === 0 ? 0 : 7,
      delayUnit: 'days',
      condition: 'always',
      active: true,
      retroactive: false,
      note: '',
    };
    const next = parcoursList.map((p) => {
      if (p.id !== parcoursId) return p;
      const steps = [...p.steps];
      steps.splice(insertIndex, 0, newStep);
      return { ...p, steps };
    });
    updateLocal(next);
    setEditingStepId(newStepId);
  };

  const moveStep = (parcoursId: string, idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    const next = parcoursList.map((p) => {
      if (p.id !== parcoursId) return p;
      if (targetIdx < 0 || targetIdx >= p.steps.length) return p;
      const steps = [...p.steps];
      const [moved] = steps.splice(idx, 1);
      steps.splice(targetIdx, 0, moved);
      return { ...p, steps };
    });
    updateLocal(next);
  };

  const updateStepField = <K extends keyof ParcoursStep>(
    parcoursId: string,
    stepId: string,
    field: K,
    value: ParcoursStep[K]
  ) => {
    updateLocal(
      parcoursList.map((p) =>
        p.id === parcoursId
          ? {
              ...p,
              steps: p.steps.map((st) => (st.id === stepId ? { ...st, [field]: value } : st)),
            }
          : p
      )
    );
  };

  const removeStep = (parcoursId: string, stepId: string) => {
    if (editingStepId === stepId) setEditingStepId(null);
    updateLocal(
      parcoursList.map((p) =>
        p.id === parcoursId ? { ...p, steps: p.steps.filter((st) => st.id !== stepId) } : p
      )
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', width: '100%' }}>
      {/* ================================================================= */}
      {/* 1. BARRE SUPÉRIEURE ÉPURÉE                                         */}
      {/* ================================================================= */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          border: '1.5px solid #DCEBF5',
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          boxShadow: '0 4px 14px rgba(27, 69, 101, 0.04)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '11px',
              backgroundColor: '#EBF6FC',
              color: '#0097D7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Layers size={18} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
                Parcours E-mail Brevo
              </h3>
              <button
                type="button"
                onClick={() => setShowHelpTip((v) => !v)}
                title="Comment fonctionnent les parcours entre Communication et Commerciaux ?"
                style={{
                  width: '22px',
                  height: '22px',
                  borderRadius: '999px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: showHelpTip ? '#1B4565' : '#F8FAFC',
                  color: showHelpTip ? '#FFFFFF' : '#64748B',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                <HelpCircle size={13} />
              </button>
            </div>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748B' }}>
              Créez vos séquences ici — tous les commerciaux peuvent ensuite les lancer en 1 clic sur « Go ».
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setShowTemplatesModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '36px',
              padding: '0 13px',
              borderRadius: '10px',
              border: '1px solid #B7D8EA',
              backgroundColor: '#F8FBFE',
              color: '#1B4565',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Mail size={14} color="#0097D7" />
            <span>Templates Brevo</span>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 900,
                padding: '1px 7px',
                borderRadius: '999px',
                backgroundColor: '#DCFCE7',
                color: '#166534',
              }}
            >
              {activeTemplates.length}
            </span>
          </button>

          <button
            type="button"
            onClick={addOnboardingClientPreset}
            title="Créer en 1 clic la séquence 6 emails Nouveaux Clients (J0, J+7, J+14, J+21, J+30, J+45)"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '36px',
              padding: '0 13px',
              borderRadius: '10px',
              border: '1px solid #A7F3D0',
              backgroundColor: '#ECFDF5',
              color: '#047857',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Sparkles size={14} />
            <span>Modèle 6 emails Client</span>
          </button>

          <button
            type="button"
            onClick={() => addParcours()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '36px',
              padding: '0 13px',
              borderRadius: '10px',
              border: '1px solid #BAE6FD',
              backgroundColor: '#F0F9FF',
              color: '#0369A1',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Plus size={14} />
            <span>Nouveau parcours</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveManual()}
            disabled={saving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '36px',
              padding: '0 15px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: dirty ? '#059669' : '#1B4565',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 800,
              cursor: saving ? 'wait' : 'pointer',
              boxShadow: dirty ? '0 6px 14px rgba(5, 150, 105, 0.25)' : 'none',
            }}
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : dirty ? <Save size={14} /> : <Check size={14} />}
            <span>{saving ? 'Enregistrement…' : dirty ? 'Enregistrer' : 'Synchronisé'}</span>
          </button>
        </div>
      </div>

      {/* Alerte douce si des templates Brevo sont encore inactifs (ex: Vœux 2027) */}
      {inactiveTemplates.length > 0 && (
        <div
          style={{
            backgroundColor: '#FFFBEB',
            border: '1px solid #F7AC37',
            borderRadius: '14px',
            padding: '10px 15px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            fontSize: '12px',
            color: '#9A4312',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <AlertCircle size={15} color="#D66927" style={{ flexShrink: 0 }} />
            <span>
              <strong>
                {inactiveTemplates.length} template{inactiveTemplates.length > 1 ? 's' : ''} Brevo encore inactif{inactiveTemplates.length > 1 ? 's' : ''} :
              </strong>{' '}
              {inactiveTemplates.slice(0, 3).map((t) => `#${t.id} « ${t.name} »`).join(', ')}
              {inactiveTemplates.length > 3 ? ` (+${inactiveTemplates.length - 3})` : ''}. Dans Brevo, cliquez sur{' '}
              <strong>« Enregistrer et activer »</strong> (cela n’envoie aucun mail) puis sur <strong>Actualiser</strong> pour l’utiliser ici.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onRefreshTemplates()}
            disabled={refreshingTemplates}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 11px',
              borderRadius: '8px',
              border: '1px solid #F7AC37',
              backgroundColor: '#FFFFFF',
              color: '#9A4312',
              fontSize: '11.5px',
              fontWeight: 800,
              cursor: refreshingTemplates ? 'wait' : 'pointer',
              flexShrink: 0,
            }}
          >
            <RefreshCw size={12} className={refreshingTemplates ? 'animate-spin' : ''} /> Actualiser Brevo
          </button>
        </div>
      )}

      {/* Aide contextuelle pliable (masquée par défaut pour garder l'écran ultra propre) */}
      {showHelpTip && (
        <div
          style={{
            backgroundColor: '#F0F9FF',
            border: '1px solid #BAE6FD',
            borderRadius: '14px',
            padding: '13px 16px',
            fontSize: '12px',
            color: '#0C4A6E',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
            lineHeight: 1.5,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div>
              <strong>1. Communication :</strong> Créez vos templates dans Brevo, puis assemblez ici vos parcours (ex : <em>Parcours Pharmacie</em> : J+0 → +7j → +14j).
            </div>
            <div>
              <strong>2. Équipe Commerciale :</strong> Chaque commercial (François et ses collègues) choisit le parcours adapté à sa campagne ou à son client, suit les ouvertures/clics étape par étape en temps réel, et appuie sur <strong>Go</strong> pour déclencher l’envoi automatique.
            </div>
            <div style={{ color: '#0369A1', fontSize: '11.5px' }}>
              Astuce : intercaler ou déplacer une étape ne casse jamais les envois déjà faits aux contacts en cours.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowHelpTip(false)}
            style={{ border: 'none', background: 'transparent', color: '#0369A1', cursor: 'pointer', padding: '2px' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. VUE MASTER-DETAIL : SÉLECTEUR DE PARCOURS + TIMELINE VISUELLE  */}
      {/* ================================================================= */}
      {loading ? (
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #DCEBF5',
            padding: '44px',
            textAlign: 'center',
            color: '#64748B',
            fontSize: '13px',
          }}
        >
          <Loader2 size={22} className="animate-spin" style={{ margin: '0 auto 8px', color: '#0097D7' }} />
          Chargement des parcours…
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
            gap: '16px',
            alignItems: 'start',
          }}
          className="parcours-master-detail"
        >
          <style>{`
            @media (min-width: 900px) {
              .parcours-master-detail {
                grid-template-columns: 270px minmax(0, 1fr) !important;
              }
            }
          `}</style>

          {/* COLONNE GAUCHE : Arborescence par dossiers (prête pour 20+ parcours) */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              border: '1.5px solid #DCEBF5',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', padding: '2px 4px 2px' }}>
              <span style={{ fontSize: '11px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#3989B7' }}>
                Vos parcours ({parcoursList.length})
              </span>
              <button
                type="button"
                onClick={() => setShowNewFolderInput((v) => !v)}
                title="Créer un nouveau dossier pour classer vos parcours"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  borderRadius: '7px',
                  border: '1px solid #C6DCEB',
                  backgroundColor: showNewFolderInput ? '#1B4565' : '#F4F9FC',
                  color: showNewFolderInput ? '#FFFFFF' : '#1B4565',
                  fontSize: '10.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <FolderPlus size={12} /> Dossier
              </button>
            </div>

            {showNewFolderInput && (
              <div style={{ display: 'flex', gap: '5px' }}>
                <input
                  type="text"
                  autoFocus
                  value={newFolderInput}
                  onChange={(e) => setNewFolderInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCreateCustomFolder();
                    } else if (e.key === 'Escape') {
                      setShowNewFolderInput(false);
                    }
                  }}
                  placeholder="Nom du dossier…"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: '30px',
                    padding: '0 9px',
                    borderRadius: '8px',
                    border: '1.5px solid #39A9DC',
                    fontSize: '11.5px',
                    color: '#1B4565',
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  onClick={handleCreateCustomFolder}
                  disabled={!newFolderInput.trim()}
                  style={{
                    height: '30px',
                    padding: '0 9px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: newFolderInput.trim() ? '#39A9DC' : '#CBD5E1',
                    color: '#FFFFFF',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: newFolderInput.trim() ? 'pointer' : 'not-allowed',
                  }}
                >
                  <Check size={13} />
                </button>
              </div>
            )}

            <div style={{ position: 'relative' }}>
              <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <input
                type="text"
                value={parcoursSearch}
                onChange={(e) => setParcoursSearch(e.target.value)}
                placeholder="Filtrer un parcours ou dossier…"
                style={{
                  width: '100%',
                  height: '32px',
                  padding: '0 10px 0 30px',
                  borderRadius: '9px',
                  border: '1px solid #D9EAF4',
                  backgroundColor: '#F8FBFE',
                  fontSize: '12px',
                  color: '#1B4565',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ fontSize: '10.5px', color: '#64748B', padding: '0 3px' }}>
              Astuce : glissez-déposez un parcours dans un dossier pour le classer.
            </div>

            {parcoursByFolder.length === 0 ? (
              <div style={{ fontSize: '12px', color: '#64748B', padding: '12px 6px', textAlign: 'center' }}>
                Aucun parcours ne correspond à « {parcoursSearch} ».
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '620px', overflowY: 'auto' }}>
                {parcoursByFolder.map(([folderName, items]) => {
                  const isCollapsed = Boolean(collapsedFolders[folderName]) && !parcoursSearch.trim();
                  const isDropTarget = dragOverFolder === folderName;
                  return (
                    <div
                      key={folderName}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverFolder !== folderName) setDragOverFolder(folderName);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setDragOverFolder((cur) => (cur === folderName ? null : cur));
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const droppedId = e.dataTransfer.getData('text/plain') || draggingParcoursId;
                        setDragOverFolder(null);
                        setDraggingParcoursId(null);
                        if (droppedId) moveParcoursToFolder(droppedId, folderName);
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '5px',
                        padding: isDropTarget ? '4px' : '0',
                        borderRadius: '11px',
                        border: isDropTarget ? '2px dashed #39A9DC' : '2px solid transparent',
                        backgroundColor: isDropTarget ? '#EBF6FC' : 'transparent',
                        transition: 'all 0.14s ease',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '4px',
                          width: '100%',
                          padding: '5px 7px',
                          borderRadius: '9px',
                          backgroundColor: isDropTarget ? '#D6EFFA' : '#F4F9FC',
                          color: '#1B4565',
                          boxSizing: 'border-box',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedFolders((prev) => ({ ...prev, [folderName]: !prev[folderName] }))
                          }
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            minWidth: 0,
                            flex: 1,
                            border: 'none',
                            background: 'transparent',
                            color: '#1B4565',
                            cursor: 'pointer',
                            padding: '1px 0',
                            textAlign: 'left',
                          }}
                        >
                          {isCollapsed ? <ChevronRight size={13} color="#3989B7" /> : <ChevronDown size={13} color="#3989B7" />}
                          {isCollapsed ? <Folder size={13} color="#39A9DC" /> : <FolderOpen size={13} color="#39A9DC" />}
                          <span style={{ fontSize: '11.5px', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {folderName}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            addParcours(folderName);
                          }}
                          title={`Créer un parcours dans « ${folderName} »`}
                          style={{
                            width: '20px',
                            height: '20px',
                            borderRadius: '6px',
                            border: 'none',
                            backgroundColor: 'transparent',
                            color: '#3989B7',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          <Plus size={12} />
                        </button>
                        <span style={{ fontSize: '10px', fontWeight: 800, color: '#3989B7', backgroundColor: '#E6F4FB', padding: '1px 6px', borderRadius: '999px', flexShrink: 0 }}>
                          {items.length}
                        </span>
                      </div>

                      {!isCollapsed && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', paddingLeft: '8px', borderLeft: '2px solid #E2EEF6', marginLeft: '11px' }}>
                          {items.length === 0 ? (
                            <div style={{ fontSize: '11px', color: '#94A3B8', fontStyle: 'italic', padding: '6px 8px' }}>
                              Déposez un parcours ici…
                            </div>
                          ) : items.map((p) => {
                            const isSelected = selectedParcours?.id === p.id;
                            const isDragging = draggingParcoursId === p.id;
                            const missingCount = p.steps.filter(
                              (st) => !st.templateId || !activeTemplates.some((t) => t.id === st.templateId)
                            ).length;
                            const linkedCount = campaigns.filter((c) => c.parcoursId === p.id).length;

                            return (
                              <button
                                key={p.id}
                                type="button"
                                draggable
                                onDragStart={(e) => {
                                  setDraggingParcoursId(p.id);
                                  e.dataTransfer.setData('text/plain', p.id);
                                  e.dataTransfer.effectAllowed = 'move';
                                }}
                                onDragEnd={() => {
                                  setDraggingParcoursId(null);
                                  setDragOverFolder(null);
                                }}
                                onClick={() => {
                                  setSelectedParcoursId(p.id);
                                  setEditingStepId(null);
                                }}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  padding: '9px 10px',
                                  borderRadius: '11px',
                                  border: isSelected ? '2px solid #39A9DC' : '1px solid #E2EEF6',
                                  backgroundColor: isSelected ? '#F0F9FF' : '#FFFFFF',
                                  cursor: 'grab',
                                  opacity: isDragging ? 0.5 : 1,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '5px',
                                  transition: 'all 0.15s ease',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '5px' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                                    <GripVertical size={12} color="#94A3B8" style={{ flexShrink: 0 }} />
                                    <span
                                      style={{
                                        fontSize: '12.5px',
                                        fontWeight: 900,
                                        color: '#1B4565',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {p.name}
                                    </span>
                                  </span>
                                  <span
                                    style={{
                                      fontSize: '10px',
                                      fontWeight: 800,
                                      padding: '2px 6px',
                                      borderRadius: '999px',
                                      backgroundColor: isSelected ? '#1B4565' : '#F1F5F9',
                                      color: isSelected ? '#FFFFFF' : '#475569',
                                      flexShrink: 0,
                                    }}
                                  >
                                    {p.steps.length} ét.
                                  </span>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                  {missingCount === 0 ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '10px', fontWeight: 800, color: '#047857' }}>
                                      <CheckCircle2 size={10} /> Prêt
                                    </span>
                                  ) : (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '10px', fontWeight: 800, color: '#D66927' }}>
                                      <AlertCircle size={10} /> {missingCount} à lier
                                    </span>
                                  )}
                                  {linkedCount > 0 && (
                                    <span style={{ fontSize: '10px', color: '#3989B7', fontWeight: 700 }}>
                                      · {linkedCount} camp.
                                    </span>
                                  )}
                                  <span style={{ fontSize: '10px', color: '#64748B', marginLeft: 'auto' }}>
                                    MAJ {formatDateFrShort(p.updatedAt)}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* COLONNE DROITE : Timeline visuelle du parcours sélectionné */}
          {selectedParcours && (() => {
            const linkedCampaigns = campaigns.filter((c) => c.parcoursId === selectedParcours.id);
            let cumulativeDays = 0;

            return (
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '18px',
                  border: '1.5px solid #DCEBF5',
                  padding: '20px 22px',
                  boxShadow: '0 6px 20px rgba(27, 69, 101, 0.04)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}
              >
                {/* En-tête épuré du parcours sélectionné */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    paddingBottom: '14px',
                    borderBottom: '1px solid #EBF3F9',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1, minWidth: '220px' }}>
                    <input
                      type="text"
                      value={selectedParcours.name}
                      onChange={(e) =>
                        updateLocal(
                          parcoursList.map((p) =>
                            p.id === selectedParcours.id ? { ...p, name: e.target.value } : p
                          )
                        )
                      }
                      placeholder="Nom du parcours"
                      style={{
                        fontFamily: "'Ruda', sans-serif",
                        fontSize: '17px',
                        fontWeight: 900,
                        color: '#1B4565',
                        border: '1px solid transparent',
                        borderBottom: '1.5px dashed #CFE3F0',
                        borderRadius: '8px',
                        padding: '4px 8px',
                        backgroundColor: 'transparent',
                        minWidth: '180px',
                        flex: '1 1 200px',
                        maxWidth: '320px',
                        outline: 'none',
                      }}
                    />

                    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                      <Tag size={12} color="#0369A1" style={{ position: 'absolute', left: '10px', pointerEvents: 'none' }} />
                      <input
                        type="text"
                        value={selectedParcours.sectorTag}
                        onChange={(e) =>
                          updateLocal(
                            parcoursList.map((p) =>
                              p.id === selectedParcours.id ? { ...p, sectorTag: e.target.value } : p
                            )
                          )
                        }
                        placeholder="Tag secteur"
                        title="Tag secteur ajouté automatiquement sur Brevo"
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 800,
                          color: '#0369A1',
                          backgroundColor: '#E0F2FE',
                          border: '1px solid #BAE6FD',
                          borderRadius: '999px',
                          padding: '4px 10px 4px 26px',
                          width: '135px',
                          outline: 'none',
                        }}
                      />
                    </div>

                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '4px 9px',
                        borderRadius: '999px',
                        backgroundColor: '#F4F9FC',
                        border: '1px solid #D9EAF4',
                        color: '#3989B7',
                      }}
                    >
                      <Clock size={11} /> MAJ le {formatDateFrShort(selectedParcours.updatedAt)}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    {onLaunchParcours && (
                      <button
                        type="button"
                        onClick={() => onLaunchParcours(selectedParcours.id, selectedParcours.name)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          height: '34px',
                          padding: '0 14px',
                          borderRadius: '10px',
                          border: 'none',
                          backgroundColor: '#059669',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          boxShadow: '0 4px 12px rgba(5, 150, 105, 0.22)',
                        }}
                      >
                        <Play size={12} fill="#FFFFFF" /> Lancer sur un groupe
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => requestDeleteParcours(selectedParcours.id)}
                      title="Supprimer ce parcours (vérification de sécurité)"
                      style={{
                        width: '32px',
                        height: '32px',
                      borderRadius: '9px',
                      border: '1px solid #FEE2E2',
                      backgroundColor: '#FEF2F2',
                      color: '#DC2626',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Bandeau visuel : Groupes & Campagnes liés à ce parcours */}
                <div
                  style={{
                    backgroundColor: '#F4F9FC',
                    border: '1px solid #DCEBF5',
                    borderRadius: '12px',
                    padding: '10px 13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: 1, minWidth: '220px' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 900, color: '#1B4565', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <Users size={13} color="#39A9DC" /> Groupes &amp; Campagnes liés :
                    </span>
                    {linkedCampaigns.length === 0 ? (
                      <span style={{ fontSize: '11.5px', color: '#4E7694' }}>
                        Modèle réutilisable (non encore lancé) — cliquez sur <strong>« Lancer sur un groupe »</strong> pour associer un groupe de contacts et suivre ses stats.
                      </span>
                    ) : (
                      linkedCampaigns.map((camp) => {
                        const groupNames = (camp.groupIds || [])
                          .map((gid) => groups.find((g) => g.id === gid)?.name || gid)
                          .filter(Boolean);
                        const stLabel =
                          camp.status === 'completed' ? 'Terminée' : camp.status === 'running' ? 'En cours' : 'Brouillon';
                        return (
                          <button
                            key={camp.id}
                            type="button"
                            onClick={() => onOpenCampaign?.(camp.id)}
                            title="Ouvrir le rapport 5 onglets de cette campagne"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '5px 10px',
                              borderRadius: '999px',
                              border: '1px solid #B4DDF0',
                              backgroundColor: '#FFFFFF',
                              color: '#1B4565',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              cursor: onOpenCampaign ? 'pointer' : 'default',
                            }}
                          >
                            <span>{camp.name}</span>
                            {groupNames.length > 0 && (
                              <span style={{ color: '#3989B7', fontWeight: 700 }}>
                                → {groupNames.join(', ')}
                              </span>
                            )}
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 800,
                                padding: '1px 7px',
                                borderRadius: '999px',
                                backgroundColor:
                                  camp.status === 'completed'
                                    ? '#DCFCE7'
                                    : camp.status === 'running'
                                      ? '#E6F4FB'
                                      : '#FEF3DF',
                                color:
                                  camp.status === 'completed'
                                    ? '#047857'
                                    : camp.status === 'running'
                                      ? '#1B4565'
                                      : '#9A4312',
                              }}
                            >
                              {stLabel}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Point de départ visuel : Clic "Go" par un commercial */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingLeft: '4px' }}>
                  <div
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '999px',
                      backgroundColor: '#059669',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      boxShadow: '0 3px 10px rgba(5, 150, 105, 0.25)',
                    }}
                  >
                    <Play size={12} fill="#FFFFFF" />
                  </div>
                  <span style={{ fontSize: '12px', fontWeight: 800, color: '#065F46' }}>
                    Déclencheur : lancement de campagne ou clic « Go » — si vous intercalez un e-mail, seuls les contacts pas encore arrivés à ce stade (et les nouveaux) le reçoivent
                  </span>
                </div>

                {/* Timeline verticale des étapes */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0px', position: 'relative' }}>
                  {selectedParcours.steps.map((step, idx) => {
                    cumulativeDays += stepDelayInDays(step.delayValue, step.delayUnit);
                    const tpl = step.templateId ? templateMap.get(step.templateId) : null;
                    const validTpl = Boolean(tpl && tpl.isActive);
                    const isEditing = editingStepId === step.id;
                    const condBadge = idx > 0 ? CONDITION_BADGE[step.condition] : null;
                    const delayText = formatStepDelayBadge(step, idx);

                    return (
                      <React.Fragment key={step.id}>
                        {/* Connecteur vertical + discret bouton "+" pour intercaler */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            paddingLeft: '17px',
                            height: idx === 0 ? '14px' : '24px',
                          }}
                        >
                          <div style={{ width: '2px', height: '100%', backgroundColor: '#CFE3F0', position: 'relative' }}>
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => insertStepAt(selectedParcours.id, idx)}
                                title={`Intercaler une étape entre ${idx} et ${idx + 1}`}
                                style={{
                                  position: 'absolute',
                                  top: '50%',
                                  left: '50%',
                                  transform: 'translate(-50%, -50%)',
                                  width: '20px',
                                  height: '20px',
                                  borderRadius: '999px',
                                  border: '1px solid #93C5FD',
                                  backgroundColor: '#FFFFFF',
                                  color: '#0369A1',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  padding: 0,
                                  boxShadow: '0 1px 4px rgba(2, 132, 199, 0.12)',
                                }}
                              >
                                <Plus size={11} />
                              </button>
                            )}
                          </div>
                          {idx > 0 && (
                            <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', marginLeft: '6px' }}>
                              {delayText}
                            </span>
                          )}
                        </div>

                        {/* Carte d'étape : Compacte par défaut, Édition au clic */}
                        <div
                          style={{
                            borderRadius: '14px',
                            border: isEditing
                              ? '2px solid #0097D7'
                              : validTpl
                                ? '1px solid #DCEBF5'
                                : '1px dashed #CBD5E1',
                            backgroundColor: isEditing
                              ? '#F8FBFE'
                              : '#FFFFFF',
                            transition: 'all 0.15s ease',
                            overflow: 'visible',
                          }}
                        >
                          {/* Bandeau résumé cliquable */}
                          <div
                            onClick={() => setEditingStepId(isEditing ? null : step.id)}
                            style={{
                              padding: '12px 14px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                              flexWrap: 'wrap',
                              cursor: 'pointer',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 240px' }}>
                              <span
                                style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '9px',
                                  backgroundColor: isEditing ? '#0097D7' : '#1B4565',
                                  color: '#FFFFFF',
                                  fontSize: '12px',
                                  fontWeight: 900,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {idx + 1}
                              </span>

                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '13.5px', fontWeight: 900, color: '#0F172A' }}>
                                    {step.label || `Étape ${idx + 1}`}
                                  </span>
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      fontSize: '10.5px',
                                      fontWeight: 800,
                                      padding: '2px 7px',
                                      borderRadius: '6px',
                                      backgroundColor: '#E0F2FE',
                                      color: '#0369A1',
                                    }}
                                  >
                                    <Clock size={10} />
                                    {idx === 0 && step.delayValue === 0 ? 'J+0 (Immédiat)' : `~J+${cumulativeDays}`}
                                  </span>
                                  {condBadge && (
                                    <span
                                      style={{
                                        fontSize: '10.5px',
                                        fontWeight: 800,
                                        padding: '2px 7px',
                                        borderRadius: '6px',
                                        backgroundColor: '#F3E8FF',
                                        color: '#6B21A8',
                                      }}
                                    >
                                      {condBadge}
                                    </span>
                                  )}
                                </div>

                                <div style={{ marginTop: '3px', fontSize: '11.5px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                  {validTpl && tpl ? (
                                    <span style={{ color: '#475569', fontWeight: 600 }}>
                                      <strong style={{ color: '#3989B7' }}>#{tpl.id}</strong> · {tpl.name}
                                    </span>
                                  ) : (
                                    <span style={{ color: '#D66927', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                      <AlertCircle size={12} /> Cliquer pour choisir un template Brevo
                                    </span>
                                  )}
                                  <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 600 }}>
                                    · MAJ mail : {formatDateFrShort(step.updatedAt || selectedParcours.updatedAt)}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Actions discrètes à droite */}
                            <div
                              onClick={(e) => e.stopPropagation()}
                              style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}
                            >
                              <button
                                type="button"
                                onClick={() => setEditingStepId(isEditing ? null : step.id)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '5px 10px',
                                  borderRadius: '8px',
                                  border: isEditing ? '1px solid #0097D7' : '1px solid #E2E8F0',
                                  backgroundColor: isEditing ? '#E0F2FE' : '#F8FAFC',
                                  color: isEditing ? '#0369A1' : '#334155',
                                  fontSize: '11.5px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                {isEditing ? <ChevronUp size={12} /> : <Pencil size={11} />}
                                <span>{isEditing ? 'Fermer' : 'Modifier'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveStep(selectedParcours.id, idx, -1)}
                                title="Monter"
                                style={{
                                  width: '26px',
                                  height: '26px',
                                  borderRadius: '7px',
                                  border: '1px solid #E2E8F0',
                                  backgroundColor: '#FFFFFF',
                                  color: '#475569',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: idx === 0 ? 'not-allowed' : 'pointer',
                                  opacity: idx === 0 ? 0.35 : 1,
                                }}
                              >
                                <ArrowUp size={12} />
                              </button>
                              <button
                                type="button"
                                disabled={idx === selectedParcours.steps.length - 1}
                                onClick={() => moveStep(selectedParcours.id, idx, 1)}
                                title="Descendre"
                                style={{
                                  width: '26px',
                                  height: '26px',
                                  borderRadius: '7px',
                                  border: '1px solid #E2E8F0',
                                  backgroundColor: '#FFFFFF',
                                  color: '#475569',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: idx === selectedParcours.steps.length - 1 ? 'not-allowed' : 'pointer',
                                  opacity: idx === selectedParcours.steps.length - 1 ? 0.35 : 1,
                                }}
                              >
                                <ArrowDown size={12} />
                              </button>

                              {selectedParcours.steps.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeStep(selectedParcours.id, step.id)}
                                  title="Supprimer cette étape"
                                  style={{
                                    width: '26px',
                                    height: '26px',
                                    borderRadius: '7px',
                                    border: '1px solid #FEE2E2',
                                    backgroundColor: '#FFFFFF',
                                    color: '#DC2626',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Panneau d'édition déplié (UNIQUEMENT pour l'étape sélectionnée) */}
                          {isEditing && (
                            <div
                              style={{
                                padding: '14px 16px',
                                borderTop: '1px solid #DCEBF5',
                                backgroundColor: '#FFFFFF',
                                borderRadius: '0 0 12px 12px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '12px',
                              }}
                            >
                              {/* Ligne 1 : Nom + Template Brevo */}
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                                <div>
                                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>
                                    Nom de l’étape
                                  </label>
                                  <input
                                    type="text"
                                    value={step.label}
                                    onChange={(e) => updateStepField(selectedParcours.id, step.id, 'label', e.target.value)}
                                    placeholder={`Étape ${idx + 1}`}
                                    style={{
                                      width: '100%',
                                      height: '36px',
                                      padding: '0 11px',
                                      borderRadius: '9px',
                                      border: '1px solid #CBD5E1',
                                      backgroundColor: '#FFFFFF',
                                      fontSize: '12.5px',
                                      fontWeight: 700,
                                      color: '#0F172A',
                                      boxSizing: 'border-box',
                                    }}
                                  />
                                </div>

                                <div>
                                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>
                                    Template e-mail Brevo
                                  </label>
                                  <FacilitySelect
                                    value={validTpl ? String(step.templateId) : ''}
                                    options={templateOptions}
                                    onChange={(val) =>
                                      updateStepField(
                                        selectedParcours.id,
                                        step.id,
                                        'templateId',
                                        val ? Number.parseInt(val, 10) : null
                                      )
                                    }
                                    searchable
                                    icon={<Mail size={13} color="#0097D7" />}
                                    placeholder="Choisir un template…"
                                    minWidth="100%"
                                  />
                                </div>
                              </div>

                              {/* Ligne 2 : Délai + Condition */}
                              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
                                <div>
                                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>
                                    {idx === 0 ? 'Délai après le clic « Go »' : 'Délai après l’étape précédente'}
                                  </label>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                    <input
                                      type="number"
                                      min={0}
                                      max={365}
                                      value={step.delayValue}
                                      onChange={(e) =>
                                        updateStepField(
                                          selectedParcours.id,
                                          step.id,
                                          'delayValue',
                                          Math.max(0, Number.parseInt(e.target.value, 10) || 0)
                                        )
                                      }
                                      style={{
                                        width: '62px',
                                        height: '36px',
                                        borderRadius: '9px',
                                        border: '1px solid #CBD5E1',
                                        textAlign: 'center',
                                        fontWeight: 900,
                                        fontSize: '13px',
                                        color: '#1B4565',
                                      }}
                                    />
                                    <FacilitySelect
                                      value={step.delayUnit}
                                      options={DELAY_UNIT_OPTIONS}
                                      onChange={(val) =>
                                        updateStepField(selectedParcours.id, step.id, 'delayUnit', val as StepDelayUnit)
                                      }
                                      minWidth="115px"
                                    />
                                  </div>
                                </div>

                                {idx > 0 && (
                                  <div style={{ flex: '1 1 200px' }}>
                                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>
                                      Condition d’envoi
                                    </label>
                                    <FacilitySelect
                                      value={step.condition}
                                      options={CONDITION_OPTIONS}
                                      onChange={(val) =>
                                        updateStepField(selectedParcours.id, step.id, 'condition', val as StepCondition)
                                      }
                                      minWidth="200px"
                                    />
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}

                  {/* Bouton Ajouter étape en fin de timeline */}
                  <div style={{ paddingLeft: '17px', paddingTop: '10px' }}>
                    <button
                      type="button"
                      onClick={() => insertStepAt(selectedParcours.id, selectedParcours.steps.length)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 14px',
                        borderRadius: '10px',
                        border: '1.5px dashed #93C5FD',
                        backgroundColor: '#F8FBFE',
                        color: '#0369A1',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <Plus size={14} />
                      <span>Ajouter une étape {selectedParcours.steps.length + 1}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* ================================================================= */}
      {/* 3. MODALE PROPRE : CATALOGUE TEMPLATES BREVO LIVE                  */}
      {/* ================================================================= */}
      {showTemplatesModal && (
        <div
          onClick={() => setShowTemplatesModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '820px',
              maxHeight: '85vh',
              backgroundColor: '#FFFFFF',
              borderRadius: '20px',
              border: '1px solid #DCEBF5',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid #E2EEF6',
                backgroundColor: '#F8FBFE',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
                    Templates Brevo ({activeTemplates.length} actifs / {templates.length})
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748B' }}>
                    Tout template activé sur Brevo apparaît automatiquement ici pour vos parcours.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTemplatesModal(false)}
                  title="Fermer"
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '9px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#475569',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <X size={16} />
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setShowBrandedCreator((v) => !v)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '7px 13px',
                    borderRadius: '9px',
                    border: 'none',
                    backgroundColor: showBrandedCreator ? '#0F2940' : '#1B4565',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <Sparkles size={13} />
                  <span>{showBrandedCreator ? 'Fermer l’assistant' : '+ Modèle HTML Facility'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onRefreshTemplates()}
                  disabled={refreshingTemplates}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '7px 11px',
                    borderRadius: '9px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#1B4565',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: refreshingTemplates ? 'wait' : 'pointer',
                  }}
                >
                  <RefreshCw size={13} className={refreshingTemplates ? 'animate-spin' : ''} />
                  <span>Actualiser</span>
                </button>
                <a
                  href="https://app.brevo.com/templates/email"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '7px 12px',
                    borderRadius: '9px',
                    border: '1px solid #BAE6FD',
                    backgroundColor: '#F0F9FF',
                    color: '#0369A1',
                    fontSize: '12px',
                    fontWeight: 800,
                    textDecoration: 'none',
                  }}
                >
                  <span>Éditeur Brevo</span>
                  <ExternalLink size={12} />
                </a>
              </div>
            </div>

            {/* ASSISTANT CRÉATION MODÈLE HTML AUX COULEURS GROUPE FACILITY (EN-TÊTE LOGO + CTA TRACKÉ) */}
            {showBrandedCreator && (
              <form
                onSubmit={handleCreateBrandedTemplate}
                style={{
                  padding: '14px 20px',
                  borderBottom: '1px solid #DCEBF5',
                  backgroundColor: '#F4F9FC',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  maxHeight: '52vh',
                  overflowY: 'auto',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 900, color: '#1B4565' }}>
                      Créer un modèle HTML Groupe Facility (prêt pour Outlook &amp; suivi au clic)
                    </div>
                    <div style={{ fontSize: '11px', color: '#475569' }}>
                      Inclut automatiquement le bandeau logo Facility, la personnalisation prénom, un bouton CTA 100 % tracké même si les images sont bloquées, et le lien RGPD.
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    {BRANDED_TEMPLATE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyBrandedPreset(preset)}
                        style={{
                          padding: '4px 9px',
                          borderRadius: '999px',
                          border: '1px solid #B7D8EA',
                          backgroundColor: '#FFFFFF',
                          color: '#1B4565',
                          fontSize: '11px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        Modèle : {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                      Nom dans Brevo *
                    </label>
                    <input
                      type="text"
                      required
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      style={{ width: '100%', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                      Objet de l’e-mail *
                    </label>
                    <input
                      type="text"
                      required
                      value={tplSubject}
                      onChange={(e) => setTplSubject(e.target.value)}
                      style={{ width: '100%', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                      Tag Brevo (pour filtrage François)
                    </label>
                    <input
                      type="text"
                      value={tplTag}
                      onChange={(e) => setTplTag(e.target.value)}
                      placeholder="Ex : Pharmacie, Prospection, Tertiaire"
                      style={{ width: '100%', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                    Titre d’accroche dans l’e-mail
                  </label>
                  <input
                    type="text"
                    value={tplHeadline}
                    onChange={(e) => setTplHeadline(e.target.value)}
                    style={{ width: '100%', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                    Texte du message * (précédé automatiquement de « Bonjour [Interlocuteur], »)
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={tplBody}
                    onChange={(e) => setTplBody(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                      Texte du bouton CTA (tracké au clic)
                    </label>
                    <input
                      type="text"
                      value={tplCtaLabel}
                      onChange={(e) => setTplCtaLabel(e.target.value)}
                      placeholder="Découvrir nos prestations"
                      style={{ width: '100%', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                      Lien du bouton CTA (https://…)
                    </label>
                    <input
                      type="url"
                      value={tplCtaUrl}
                      onChange={(e) => setTplCtaUrl(e.target.value)}
                      placeholder="https://www.groupefacility.fr"
                      style={{ width: '100%', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                      Signature
                    </label>
                    <input
                      type="text"
                      value={tplSigName}
                      onChange={(e) => setTplSigName(e.target.value)}
                      style={{ width: '100%', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                      Sous-titre signature
                    </label>
                    <input
                      type="text"
                      value={tplSigRole}
                      onChange={(e) => setTplSigRole(e.target.value)}
                      style={{ width: '100%', height: '32px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowBrandedCreator(false)}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      color: '#475569',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={creatingBranded}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: '#1B4565',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: creatingBranded ? 'wait' : 'pointer',
                      opacity: creatingBranded ? 0.75 : 1,
                    }}
                  >
                    {creatingBranded ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} color="#38BDF8" />}
                    <span>{creatingBranded ? 'Création sur Brevo…' : 'Créer & activer sur Brevo'}</span>
                  </button>
                </div>
              </form>
            )}

            <div style={{ padding: '12px 20px', borderBottom: '1px solid #F1F5F9' }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder="Rechercher un template par nom, objet, tag ou n°…"
                  style={{
                    width: '100%',
                    height: '36px',
                    paddingLeft: '34px',
                    paddingRight: '12px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    fontSize: '12.5px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div style={{ padding: '16px 20px', overflowY: 'auto', flex: 1 }}>
              {filteredTemplatesModal.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '28px', color: '#64748B', fontSize: '13px' }}>
                  Aucun template trouvé.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))', gap: '10px' }}>
                  {filteredTemplatesModal.map((tpl) => {
                    const usedIn = parcoursList
                      .filter((p) => p.steps.some((st) => st.templateId === tpl.id))
                      .map((p) => p.name);
                    return (
                      <div
                        key={tpl.id}
                        style={{
                          padding: '12px 13px',
                          borderRadius: '12px',
                          border: tpl.isActive ? '1px solid #CFE3F0' : '1px dashed #CBD5E1',
                          backgroundColor: tpl.isActive ? '#FBFDFF' : '#F8FAFC',
                          opacity: tpl.isActive ? 1 : 0.72,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 900,
                              padding: '2px 7px',
                              borderRadius: '6px',
                              backgroundColor: tpl.isActive ? '#1B4565' : '#94A3B8',
                              color: '#FFFFFF',
                            }}
                          >
                            #{tpl.id}
                          </span>
                          <span
                            style={{
                              fontSize: '10px',
                              fontWeight: 800,
                              padding: '2px 7px',
                              borderRadius: '999px',
                              backgroundColor: tpl.isActive ? '#DCFCE7' : '#F1F5F9',
                              color: tpl.isActive ? '#166534' : '#64748B',
                            }}
                          >
                            {tpl.isActive ? 'Actif' : 'Brouillon'}
                          </span>
                        </div>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{tpl.name}</div>
                        <div style={{ fontSize: '11.5px', color: '#475569' }}>
                          Objet : <strong>{tpl.subject || '—'}</strong>
                        </div>
                        {tpl.tags && tpl.tags.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {tpl.tags.map((tg) => (
                              <span
                                key={tg}
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  padding: '1px 7px',
                                  borderRadius: '999px',
                                  backgroundColor: '#EBF6FC',
                                  color: '#0369A1',
                                  border: '1px solid #BAE6FD',
                                }}
                              >
                                #{tg}
                              </span>
                            ))}
                          </div>
                        )}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '10.5px', color: '#64748B' }}>
                            {usedIn.length > 0 ? `Dans : ${usedIn.join(', ')}` : 'Non assigné'}
                          </span>
                          {tpl.isActive && onTestTemplateInContacts && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowTemplatesModal(false);
                                onTestTemplateInContacts(tpl.id);
                              }}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: '#0097D7',
                                fontSize: '11px',
                                fontWeight: 800,
                                cursor: 'pointer',
                                padding: 0,
                              }}
                            >
                              Tester →
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODALE DE VALIDATION & GARDE ANTI-CASSE SUPPRESSION PARCOURS */}
      {deleteImpact && (
        <div
          onClick={() => setDeleteTargetId(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.54)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 9999,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '500px',
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              border: deleteImpact.isBlocked ? '1.5px solid #FECACA' : '1.5px solid #D7EAF5',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.25)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                padding: '16px 20px',
                backgroundColor: deleteImpact.isBlocked ? '#FEF2F2' : '#FFF7ED',
                borderBottom: deleteImpact.isBlocked ? '1px solid #FECACA' : '1px solid #FED7AA',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: deleteImpact.isBlocked ? '#FEE2E2' : '#FFEDD5',
                    color: deleteImpact.isBlocked ? '#DC2626' : '#C2410C',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <ShieldAlert size={18} />
                </div>
                <div>
                  <div style={{ fontSize: '14.5px', fontWeight: 900, color: '#0F172A' }}>
                    {deleteImpact.isBlocked
                      ? 'Suppression bloquée — Parcours en cours'
                      : `Supprimer « ${deleteImpact.parcours.name} » ?`}
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>
                    Vérification des séquences actives &amp; campagnes rattachées
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTargetId(null)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#64748B',
                  cursor: 'pointer',
                  padding: '4px',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {deleteImpact.isBlocked ? (
                <>
                  <div
                    style={{
                      fontSize: '12.5px',
                      color: '#991B1B',
                      backgroundColor: '#FEF2F2',
                      border: '1px solid #FECACA',
                      borderRadius: '11px',
                      padding: '10px 12px',
                      lineHeight: 1.5,
                    }}
                  >
                    <strong>
                      {deleteImpact.inProgressContacts.length} contact
                      {deleteImpact.inProgressContacts.length > 1 ? 's sont' : ' est'} actuellement en cours de
                      progression (Go = ON)
                    </strong>{' '}
                    sur ce parcours. Pour ne rien casser, mettez d’abord leur <strong>Go</strong> en pause dans
                    l’onglet <strong>Contacts &amp; Envois</strong> (ou attendez la fin de leur séquence).
                  </div>
                  <div
                    style={{
                      maxHeight: '170px',
                      overflowY: 'auto',
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                    }}
                  >
                    {deleteImpact.inProgressContacts.map((c, idx) => (
                      <div
                        key={c.itemId}
                        style={{
                          padding: '8px 11px',
                          borderTop: idx > 0 ? '1px solid #F1F5F9' : 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          fontSize: '12px',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, color: '#0F172A' }}>{c.label}</div>
                          {c.email && <div style={{ fontSize: '11px', color: '#64748B' }}>{c.email}</div>}
                        </div>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: '#FEF3C7',
                            color: '#92400E',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {c.sentCount}/{c.totalSteps} étape{c.totalSteps > 1 ? 's' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div
                    style={{
                      fontSize: '12.5px',
                      color: '#065F46',
                      backgroundColor: '#ECFDF5',
                      border: '1px solid #A7F3D0',
                      borderRadius: '11px',
                      padding: '10px 12px',
                      lineHeight: 1.5,
                    }}
                  >
                    ✅ <strong>Aucun contact en cours de progression (Go = ON)</strong> sur ce parcours. La suppression
                    ne cassera aucune relance automatique en cours.
                  </div>

                  {deleteImpact.linkedCampaigns.length > 0 && (
                    <div
                      style={{
                        fontSize: '12px',
                        color: '#92400E',
                        backgroundColor: '#FFFBEB',
                        border: '1px solid #FDE68A',
                        borderRadius: '10px',
                        padding: '9px 12px',
                        lineHeight: 1.45,
                      }}
                    >
                      ⚠️ <strong>{deleteImpact.linkedCampaigns.length} campagne(s)</strong> pointent vers ce parcours :{' '}
                      <strong>{deleteImpact.linkedCampaigns.map((c) => c.name).join(', ')}</strong>. Pensez à leur
                      associer un autre parcours si vous les réutilisez.
                    </div>
                  )}

                  {deleteImpact.historicalContactsCount > 0 && (
                    <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                      ℹ️ L’historique des e-mails déjà envoyés ({deleteImpact.historicalContactsCount} contact
                      {deleteImpact.historicalContactsCount > 1 ? 's' : ''}) reste conservé dans Brevo et Monday.
                    </div>
                  )}
                </>
              )}
            </div>

            <div
              style={{
                padding: '12px 20px',
                backgroundColor: '#F8FAFC',
                borderTop: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
              }}
            >
              <button
                type="button"
                onClick={() => setDeleteTargetId(null)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '9px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#475569',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {deleteImpact.isBlocked ? 'Fermer' : 'Annuler'}
              </button>
              {!deleteImpact.isBlocked && (
                <button
                  type="button"
                  onClick={confirmDeleteParcours}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '9px',
                    border: 'none',
                    backgroundColor: '#DC2626',
                    color: '#FFFFFF',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Confirmer la suppression
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
