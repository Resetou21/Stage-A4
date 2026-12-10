import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Flame,
  Layers,
  Link2,
  Loader2,
  Mail,
  MailOpen,
  MousePointerClick,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import {
  BREVO_BOARD_ID,
  BrevoAccountMeta,
  BrevoBoardDataset,
  fetchBrevoBoardDataset,
  fetchBrevoMeta,
  formatInteractionFr,
  formatPhoneForWhatsApp,
  readCachedBrevoBoardDataset,
  readCachedBrevoMeta,
} from '../services/brevoCampaignService';
import {
  ContactCampaignMeta,
  EnrichedProspectionContact,
  ParcoursStep,
  ProspectionCampaign,
  ProspectionParcours,
  ProspectionStatePayload,
  buildEnrichedContact,
  computeStepCellPresentation,
  createProspectionContactFull,
  fetchProspectionState,
  formatStepDelayBadge,
  readCachedProspectionState,
  saveCampaignsRemote,
  toggleContactGoRemote,
  upsertContactsMetaRemote,
} from '../services/prospectionCampaignService';
import {
  NormalizedImportContact,
  ParsedSpreadsheetRaw,
  SpreadsheetColumnMapping,
  autoDetectColumnMapping,
  buildImportPreviewRows,
  downloadProspectionExcelTemplate,
  readContactsSpreadsheet,
} from '../utils/prospectionExcel';

interface ProspectionCampaignsViewProps {
  monday: any;
  currentUserName?: string;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function eventLabelFr(ev: string): string {
  const k = (ev || '').toLowerCase();
  if (k === 'opened' || k === 'unique_opened' || k === 'proxy_open') return 'E-mail ouvert';
  if (k === 'click' || k === 'clicks') return 'Lien cliqué';
  if (k === 'delivered') return 'Délivré';
  if (k === 'requests') return 'Envoyé';
  if (k === 'unsubscribed') return 'Désinscrit';
  if (k === 'hard_bounce' || k === 'hardbounces') return 'Adresse invalide';
  return ev || 'Événement';
}

export default function ProspectionCampaignsView({
  monday,
  currentUserName,
}: ProspectionCampaignsViewProps) {
  const initialBoardCache = useMemo(() => readCachedBrevoBoardDataset(BREVO_BOARD_ID), []);
  const initialStateCache = useMemo(() => readCachedProspectionState(), []);
  const initialMetaCache = useMemo(() => readCachedBrevoMeta(), []);

  const [boardData, setBoardData] = useState<BrevoBoardDataset | null>(initialBoardCache);
  const [brevoMeta, setBrevoMeta] = useState<BrevoAccountMeta | null>(initialMetaCache);
  const [state, setState] = useState<ProspectionStatePayload | null>(initialStateCache);

  const [loading, setLoading] = useState(() => !(initialBoardCache && initialStateCache));
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filtres & sélection de campagne
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    () => initialStateCache?.campaigns?.[0]?.id || 'ALL'
  );
  const [search, setSearch] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'any' | 'all'>('any');
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState('');
  const tagBtnRef = useRef<HTMLButtonElement | null>(null);
  const tagMenuRef = useRef<HTMLDivElement | null>(null);
  const [tagMenuCoords, setTagMenuCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const [quickFilter, setQuickFilter] = useState<'all' | 'hot' | 'go' | 'uncontacted'>('all');

  // Actions en cours par ligne
  const [busyGoIds, setBusyGoIds] = useState<Set<string>>(new Set());

  // Modales
  const [showNewCampaignModal, setShowNewCampaignModal] = useState(false);
  const [newCampName, setNewCampName] = useState('');
  const [newCampParcoursId, setNewCampParcoursId] = useState('');
  const [newCampDesc, setNewCampDesc] = useState('');
  const [savingCamp, setSavingCamp] = useState(false);

  const [showNewContactModal, setShowNewContactModal] = useState(false);
  const [ncCompany, setNcCompany] = useState('');
  const [ncContact, setNcContact] = useState('');
  const [ncEmail, setNcEmail] = useState('');
  const [ncPhone, setNcPhone] = useState('');
  const [ncNotes, setNcNotes] = useState('');
  const [ncParcoursId, setNcParcoursId] = useState('');
  const [ncStartGo, setNcStartGo] = useState(false);
  const [creatingContact, setCreatingContact] = useState(false);

  // Modale Import Excel / CSV
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importRaw, setImportRaw] = useState<ParsedSpreadsheetRaw | null>(null);
  const [importMapping, setImportMapping] = useState<SpreadsheetColumnMapping | null>(null);
  const [importCampaignId, setImportCampaignId] = useState<string>('');
  const [importParcoursId, setImportParcoursId] = useState<string>('');
  const [importSkipDuplicates, setImportSkipDuplicates] = useState(true);
  const [importStartGo, setImportStartGo] = useState(false);
  const [importingProgress, setImportingProgress] = useState<{ current: number; total: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Modale Détail Contact / Alerte Contact Chaud
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);

  // Mini-modale clic sur une cellule d'étape
  const [stepModalContext, setStepModalContext] = useState<{
    contact: EnrichedProspectionContact;
    step: ParcoursStep;
    stepIndex: number;
  } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const loadAll = useCallback(
    async (silent = false, forceRefresh = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [bd, st, bm] = await Promise.all([
          fetchBrevoBoardDataset(monday, BREVO_BOARD_ID),
          fetchProspectionState(forceRefresh),
          fetchBrevoMeta(forceRefresh),
        ]);
        setBoardData(bd);
        setState(st);
        setBrevoMeta(bm);
        setSelectedCampaignId((cur) => {
          if (cur !== 'ALL' && st.campaigns.some((c) => c.id === cur)) return cur;
          return st.campaigns[0]?.id || 'ALL';
        });
      } catch (err: any) {
        setToast({ type: 'err', text: err?.message || 'Impossible de charger les données de prospection.' });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [monday]
  );

  useEffect(() => {
    const hasWarmCache = Boolean(initialBoardCache && initialStateCache);
    void loadAll(hasWarmCache, false);
  }, [loadAll, initialBoardCache, initialStateCache]);

  // Positionnement portail + fermeture au clic extérieur du multi-select Tags
  useEffect(() => {
    if (!tagMenuOpen) return;
    const updatePos = () => {
      const rect = tagBtnRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuW = Math.max(270, Math.min(340, rect.width + 110));
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8));
      setTagMenuCoords({ top: rect.bottom + 6, left, width: menuW });
    };
    updatePos();
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (tagBtnRef.current?.contains(target) || tagMenuRef.current?.contains(target)) return;
      setTagMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTagMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [tagMenuOpen]);

  const parcoursList = state?.parcours || [];
  const campaignsList = state?.campaigns || [];
  const contactsMeta = state?.contacts || {};
  const insightsByEmail = state?.insights?.byEmail || {};
  const brevoTemplatesById = useMemo(
    () => new Map((brevoMeta?.templates || []).map((t) => [t.id, t])),
    [brevoMeta]
  );

  const parcoursById = useMemo(
    () => new Map(parcoursList.map((p) => [p.id, p])),
    [parcoursList]
  );
  const campaignsById = useMemo(
    () => new Map(campaignsList.map((c) => [c.id, c])),
    [campaignsList]
  );

  const activeCampaign = useMemo(
    () => (selectedCampaignId !== 'ALL' ? campaignsById.get(selectedCampaignId) || null : null),
    [selectedCampaignId, campaignsById]
  );

  const activeParcours: ProspectionParcours | null = useMemo(() => {
    if (activeCampaign) {
      return parcoursById.get(activeCampaign.parcoursId) || parcoursList[0] || null;
    }
    return parcoursList[0] || null;
  }, [activeCampaign, parcoursById, parcoursList]);

  // Colonnes dynamiques d'étapes (se met à jour automatiquement si la Communication ajoute/intercale une étape !)
  const displayedSteps: ParcoursStep[] = useMemo(() => {
    if (activeParcours) return activeParcours.steps;
    const longest = parcoursList.reduce<ParcoursStep[]>(
      (best, p) => (p.steps.length > best.length ? p.steps : best),
      []
    );
    return longest;
  }, [activeParcours, parcoursList]);

  // Enrichissement complet de toutes les lignes du tableau Monday
  const templateTagsById = useMemo(() => {
    const map: Record<number, string[]> = { ...(state?.insights?.templateTagsById || {}) };
    for (const t of brevoMeta?.templates || []) {
      if (t.tags && t.tags.length > 0 && !map[t.id]) {
        map[t.id] = t.tags;
      }
    }
    return map;
  }, [state?.insights?.templateTagsById, brevoMeta?.templates]);

  const allContacts: EnrichedProspectionContact[] = useMemo(() => {
    const rows = boardData?.rows || [];
    return rows.map((row) =>
      buildEnrichedContact(row, contactsMeta[row.id], parcoursById, campaignsById, insightsByEmail, templateTagsById)
    );
  }, [boardData, contactsMeta, parcoursById, campaignsById, insightsByEmail, templateTagsById]);

  // Contacts filtrés par la campagne sélectionnée (si une campagne précise est choisie, on inclut aussi les contacts rattachés à son parcours ou non encore affectés s'il n'y a qu'une campagne)
  const campaignScopedContacts = useMemo(() => {
    if (selectedCampaignId === 'ALL' || !activeCampaign) return allContacts;
    return allContacts.filter((c) => {
      if (c.campaignId === activeCampaign.id) return true;
      // Si un contact a été créé avant l'attribution de campagne, on l'affiche si son parcours correspond ou s'il n'a aucune campagne
      if (!c.campaignId && (!c.parcoursId || c.parcoursId === activeCampaign.parcoursId)) return true;
      return false;
    });
  }, [allContacts, selectedCampaignId, activeCampaign]);

  // Tous les contacts chauds (case verte >= 2 emails ouverts)
  const hotContactsAll = useMemo(
    () => campaignScopedContacts.filter((c) => c.isHot),
    [campaignScopedContacts]
  );
  const hotToContactNow = useMemo(
    () => hotContactsAll.filter((c) => !c.contactedCommercial),
    [hotContactsAll]
  );

  // Synthèse des tags d'affinité (tags templates Brevo + tags parcours + tags détectés sur les contacts)
  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    const knownTags = new Set<string>();
    parcoursList.forEach((p) => {
      if (p.sectorTag) knownTags.add(p.sectorTag);
    });
    (state?.insights?.templateTags || []).forEach((t) => {
      if (t) knownTags.add(t);
    });
    Object.values(templateTagsById).forEach((arr) => arr.forEach((t) => t && knownTags.add(t)));
    knownTags.forEach((t) => map.set(t, 0));
    campaignScopedContacts.forEach((c) => {
      c.tags.forEach((t) => map.set(t, (map.get(t) || 0) + 1));
    });
    return Array.from(map.entries())
      .filter(([tag, count]) => count > 0 || knownTags.has(tag))
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'fr'));
  }, [campaignScopedContacts, parcoursList, state?.insights?.templateTags, templateTagsById]);

  const filteredTagOptions = useMemo(() => {
    const q = tagSearch.trim().toLowerCase();
    if (!q) return tagCounts;
    return tagCounts.filter((tc) => tc.tag.toLowerCase().includes(q));
  }, [tagCounts, tagSearch]);

  const toggleTagSelection = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  // Filtrage final du tableau
  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaignScopedContacts
      .filter((c) => {
        if (quickFilter === 'hot' && !c.isHot) return false;
        if (quickFilter === 'go' && !c.goActive) return false;
        if (quickFilter === 'uncontacted' && c.contactedCommercial) return false;
        if (selectedTags.length > 0) {
          const ok =
            tagMatchMode === 'all'
              ? selectedTags.every((t) => c.tags.includes(t))
              : selectedTags.some((t) => c.tags.includes(t));
          if (!ok) return false;
        }
        if (q) {
          const hay = `${c.company} ${c.contactName} ${c.email} ${c.phone} ${c.parcours?.name || ''} ${c.tags.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          Number(b.isHot) - Number(a.isHot) ||
          b.distinctEmailsOpened - a.distinctEmailsOpened ||
          Number(b.goActive) - Number(a.goActive) ||
          a.company.localeCompare(b.company, 'fr')
      );
  }, [campaignScopedContacts, quickFilter, selectedTags, tagMatchMode, search]);

  // KPIs
  const kpis = useMemo(() => {
    const total = campaignScopedContacts.length;
    const goCount = campaignScopedContacts.filter((c) => c.goActive).length;
    const hotCount = hotContactsAll.length;
    const contactedCount = campaignScopedContacts.filter((c) => c.contactedCommercial).length;
    const totalSent = campaignScopedContacts.reduce((acc, c) => acc + c.sentStepsCount, 0);
    const totalOpened = campaignScopedContacts.reduce((acc, c) => acc + c.distinctEmailsOpened, 0);
    return { total, goCount, hotCount, contactedCount, totalSent, totalOpened };
  }, [campaignScopedContacts, hotContactsAll]);

  const selectedContactDetail = useMemo(
    () => (selectedContactId ? allContacts.find((c) => c.row.id === selectedContactId) || null : null),
    [selectedContactId, allContacts]
  );

  // ---- ACTIONS ----
  const patchLocalContactMeta = (meta: ContactCampaignMeta) => {
    setState((prev) =>
      prev
        ? {
            ...prev,
            contacts: {
              ...prev.contacts,
              [meta.itemId]: meta,
            },
          }
        : prev
    );
  };

  const handleToggleGo = async (c: EnrichedProspectionContact) => {
    if (c.row.optOut) {
      setToast({ type: 'err', text: `${c.company} est désinscrit automatiquement par Brevo.` });
      return;
    }
    if (!c.email) {
      setToast({ type: 'err', text: `Ajoutez d'abord une adresse e-mail sur « ${c.company} ».` });
      return;
    }
    const targetParcoursId = c.parcoursId || activeParcours?.id;
    const targetCampaignId = c.campaignId || activeCampaign?.id;
    const nextActive = !c.goActive;

    setBusyGoIds((prev) => new Set(prev).add(c.row.id));
    try {
      const res = await toggleContactGoRemote(c.row.id, {
        boardId: BREVO_BOARD_ID,
        active: nextActive,
        campaignId: targetCampaignId,
        parcoursId: targetParcoursId,
        company: c.company,
        contactName: c.contactName,
        email: c.email,
        phone: c.phone,
      });
      if (res.contact) patchLocalContactMeta(res.contact);
      if (res.error) {
        setToast({ type: 'err', text: res.error });
      } else if (nextActive) {
        setToast({
          type: 'ok',
          text: res.sentStep
            ? `Go activé pour ${c.company} — Étape 1 envoyée automatiquement via Brevo !`
            : `Go activé pour ${c.company} — les prochaines étapes partiront automatiquement selon le parcours.`,
        });
      } else {
        setToast({ type: 'ok', text: `Séquence mise en pause pour ${c.company}.` });
      }
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || "Erreur lors de l'activation du Go." });
    } finally {
      setBusyGoIds((prev) => {
        const next = new Set(prev);
        next.delete(c.row.id);
        return next;
      });
    }
  };

  const handleToggleContacted = async (c: EnrichedProspectionContact) => {
    const nextVal = !c.contactedCommercial;
    try {
      const [saved] = await upsertContactsMetaRemote([
        {
          itemId: c.row.id,
          boardId: BREVO_BOARD_ID,
          campaignId: c.campaignId || activeCampaign?.id,
          parcoursId: c.parcoursId || activeParcours?.id,
          company: c.company,
          contactName: c.contactName,
          email: c.email,
          phone: c.phone,
          contactedCommercial: nextVal,
          contactedAt: nextVal ? new Date().toISOString() : undefined,
          contactedBy: nextVal ? currentUserName || 'Commercial' : undefined,
        },
      ]);
      if (saved) patchLocalContactMeta(saved);
      setToast({
        type: 'ok',
        text: nextVal ? `« ${c.company} » marqué comme contacté.` : `Statut contacté retiré pour « ${c.company} ».`,
      });
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Erreur lors de la mise à jour.' });
    }
  };

  const handleChangeContactParcours = async (c: EnrichedProspectionContact, nextParcoursId: string) => {
    try {
      const [saved] = await upsertContactsMetaRemote([
        {
          itemId: c.row.id,
          boardId: BREVO_BOARD_ID,
          campaignId: c.campaignId || activeCampaign?.id,
          parcoursId: nextParcoursId,
          company: c.company,
          contactName: c.contactName,
          email: c.email,
          phone: c.phone,
        },
      ]);
      if (saved) patchLocalContactMeta(saved);
      setToast({ type: 'ok', text: `Parcours mis à jour pour ${c.company}.` });
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Impossible de modifier le parcours.' });
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCampName.trim()) return;
    setSavingCamp(true);
    try {
      const targetParcours = newCampParcoursId || parcoursList[0]?.id || 'parcours_pharmacie';
      const created: ProspectionCampaign = {
        id: `camp_${Date.now().toString(36)}`,
        name: newCampName.trim(),
        parcoursId: targetParcours,
        description: newCampDesc.trim(),
        active: true,
        createdAt: new Date().toISOString(),
      };
      const saved = await saveCampaignsRemote([...campaignsList, created]);
      setState((prev) => (prev ? { ...prev, campaigns: saved } : prev));
      setSelectedCampaignId(created.id);
      setShowNewCampaignModal(false);
      setNewCampName('');
      setNewCampDesc('');
      setToast({ type: 'ok', text: `Campagne « ${created.name} » créée !` });
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Impossible de créer la campagne.' });
    } finally {
      setSavingCamp(false);
    }
  };

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!boardData?.schema) return;
    setCreatingContact(true);
    try {
      const targetParcoursId = ncParcoursId || activeParcours?.id;
      const targetParcours = targetParcoursId ? parcoursById.get(targetParcoursId) : undefined;
      const firstTplId = targetParcours?.steps.find((s) => s.active && s.templateId)?.templateId ?? null;

      const res = await createProspectionContactFull(monday, boardData.schema, {
        company: ncCompany,
        contactName: ncContact,
        email: ncEmail,
        phone: ncPhone,
        notes: ncNotes,
        campaignId: activeCampaign?.id,
        parcoursId: targetParcoursId,
        firstTemplateId: firstTplId,
        startGoNow: ncStartGo,
      });

      setShowNewContactModal(false);
      setNcCompany('');
      setNcContact('');
      setNcEmail('');
      setNcPhone('');
      setNcNotes('');
      setNcStartGo(false);

      setToast({
        type: 'ok',
        text: ncStartGo
          ? `Contact « ${res.meta.company} » ajouté et Go activé (Étape 1 déclenchée) !`
          : `Contact « ${res.meta.company} » ajouté au tableau !`,
      });
      await loadAll(true);
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Impossible de créer le contact.' });
    } finally {
      setCreatingContact(false);
    }
  };

  // ---- IMPORT EXCEL / CSV ----
  const existingEmailsLower = useMemo(
    () => new Set(allContacts.map((c) => c.email.trim().toLowerCase()).filter(Boolean)),
    [allContacts]
  );

  const importPreviewRows: NormalizedImportContact[] = useMemo(() => {
    if (!importRaw || !importMapping) return [];
    return buildImportPreviewRows(importRaw.rows, importMapping, existingEmailsLower);
  }, [importRaw, importMapping, existingEmailsLower]);

  const importReadyRows = useMemo(() => {
    return importPreviewRows.filter((r) => {
      if (!r.validEmail) return false;
      if (importSkipDuplicates && (r.duplicateInBoard || r.duplicateInFile)) return false;
      return true;
    });
  }, [importPreviewRows, importSkipDuplicates]);

  const handleSpreadsheetSelected = async (file: File) => {
    setImportError(null);
    try {
      const raw = await readContactsSpreadsheet(file);
      if (raw.rows.length === 0) {
        setImportError('Aucune ligne de contact détectée dans ce fichier.');
        return;
      }
      setImportRaw(raw);
      setImportMapping(autoDetectColumnMapping(raw.headers));
      setImportCampaignId(activeCampaign?.id || campaignsList[0]?.id || '');
      setImportParcoursId(activeParcours?.id || parcoursList[0]?.id || '');
    } catch (err: any) {
      setImportError(err?.message || 'Impossible de lire ce fichier Excel/CSV.');
    }
  };

  const handleExecuteImport = async () => {
    if (!boardData?.schema || importReadyRows.length === 0) return;
    setImportingProgress({ current: 0, total: importReadyRows.length });
    setImportError(null);

    let okCount = 0;
    let errCount = 0;

    for (let i = 0; i < importReadyRows.length; i++) {
      const row = importReadyRows[i];
      setImportingProgress({ current: i + 1, total: importReadyRows.length });

      // Si une colonne "Parcours" est fournie dans l'Excel, tente une correspondance par nom
      let resolvedParcoursId = importParcoursId || activeParcours?.id;
      if (row.parcoursHint) {
        const hintLow = row.parcoursHint.toLowerCase();
        const found = parcoursList.find(
          (p) =>
            p.name.toLowerCase().includes(hintLow) ||
            hintLow.includes(p.name.toLowerCase()) ||
            (p.sectorTag && hintLow.includes(p.sectorTag.toLowerCase()))
        );
        if (found) resolvedParcoursId = found.id;
      }
      const pObj = resolvedParcoursId ? parcoursById.get(resolvedParcoursId) : undefined;
      const firstTplId = pObj?.steps.find((s) => s.active && s.templateId)?.templateId ?? null;

      try {
        await createProspectionContactFull(monday, boardData.schema, {
          company: row.company,
          contactName: row.contactName,
          email: row.email,
          phone: row.phone,
          notes: row.notes,
          campaignId: importCampaignId || activeCampaign?.id,
          parcoursId: resolvedParcoursId,
          firstTemplateId: firstTplId,
          startGoNow: importStartGo,
        });
        okCount++;
      } catch {
        errCount++;
      }
      if (i < importReadyRows.length - 1) {
        await new Promise((r) => window.setTimeout(r, 180));
      }
    }

    setImportingProgress(null);
    setShowImportModal(false);
    setImportRaw(null);
    setImportMapping(null);

    setToast({
      type: errCount === 0 ? 'ok' : 'err',
      text:
        errCount === 0
          ? `${okCount} contact${okCount > 1 ? 's' : ''} importé${okCount > 1 ? 's' : ''} depuis Excel !${importStartGo ? ' (Go activé)' : ''}`
          : `${okCount} importé(s), ${errCount} erreur(s).`,
    });
    await loadAll(true);
  };

  const openMondayCard = (itemId: string) => {
    try {
      monday.execute('openItemCard', { itemId: Number(itemId) });
    } catch {
      window.open(`https://groupefacility.monday.com/boards/${BREVO_BOARD_ID}/pulses/${itemId}`, '_blank', 'noopener,noreferrer');
    }
  };

  // Options selects
  const campaignOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: 'ALL', label: 'Toutes les campagnes', badge: String(allContacts.length) },
      ...campaignsList.map((c) => {
        const pName = parcoursById.get(c.parcoursId)?.name;
        return {
          value: c.id,
          label: `Campagne « ${c.name} »${pName ? ` · ${pName}` : ''}`,
        };
      }),
    ],
    [campaignsList, parcoursById, allContacts.length]
  );

  const parcoursOptions: FacilitySelectOption[] = useMemo(
    () =>
      parcoursList.map((p) => ({
        value: p.id,
        label: p.name,
        badge: `${p.steps.length} ét.`,
      })),
    [parcoursList]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
      {/* ================================================================= */}
      {/* 1. BARRE COMPACTE : CAMPAGNE + ACTIONS ESSENTIELLES               */}
      {/* ================================================================= */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          border: '1.5px solid #D7EAF5',
          padding: '13px 16px',
          boxShadow: '0 4px 14px rgba(27, 69, 101, 0.04)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 280px' }}>
          <div style={{ minWidth: '230px', flex: '0 1 320px' }}>
            <FacilitySelect
              value={selectedCampaignId}
              options={campaignOptions}
              onChange={setSelectedCampaignId}
              icon={<Sparkles size={13} color="#F7AC37" />}
              placeholder="Choisir une campagne…"
              minWidth="100%"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setNewCampParcoursId(parcoursList[0]?.id || '');
              setShowNewCampaignModal(true);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '34px',
              padding: '0 11px',
              borderRadius: '9px',
              border: '1px dashed #93C5FD',
              backgroundColor: '#FFFFFF',
              color: '#1B4565',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Plus size={13} />
            <span>Nouvelle campagne</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              setNcParcoursId(activeParcours?.id || parcoursList[0]?.id || '');
              setShowNewContactModal(true);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '34px',
              padding: '0 13px',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: '#1B4565',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Plus size={14} />
            <span>Nouveau contact</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setShowImportModal(true);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '34px',
              padding: '0 13px',
              borderRadius: '9px',
              border: '1px solid #059669',
              backgroundColor: '#ECFDF5',
              color: '#065F46',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <FileSpreadsheet size={14} />
            <span>Importer Excel</span>
          </button>

          <button
            type="button"
            onClick={() => void loadAll(true, true)}
            disabled={refreshing}
            title="Synchroniser les lectures & clics Brevo"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '34px',
              padding: '0 11px',
              borderRadius: '9px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#FFFFFF',
              color: '#475569',
              fontSize: '12px',
              fontWeight: 700,
              cursor: refreshing ? 'wait' : 'pointer',
            }}
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* 2. TABLEAU PROSPECTS ÉPURÉ (MULTI-SELECT TAGS + ENVELOPPES)       */}
      {/* ================================================================= */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          border: '1.5px solid #D7EAF5',
          overflow: 'hidden',
          boxShadow: '0 6px 20px rgba(27, 69, 101, 0.04)',
        }}
      >
        {/* Barre filtres + multi-select Tags Brevo + légende */}
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid #E2EEF6',
            backgroundColor: '#F8FBFE',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 320px' }}>
              <div style={{ position: 'relative', flex: '1 1 190px', maxWidth: '260px' }}>
                <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher prospect, e-mail, tag…"
                  style={{
                    width: '100%',
                    height: '33px',
                    paddingLeft: '30px',
                    paddingRight: '10px',
                    borderRadius: '9px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    fontSize: '12px',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ display: 'inline-flex', gap: '3px', backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '9px', padding: '3px', flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'all' as const, label: `Tous (${kpis.total})` },
                    { id: 'hot' as const, label: `Chauds (${kpis.hotCount})` },
                    { id: 'go' as const, label: `Go actifs (${kpis.goCount})` },
                    { id: 'uncontacted' as const, label: `À appeler (${Math.max(0, kpis.total - kpis.contactedCount)})` },
                  ]
                ).map((f) => {
                  const isActive = quickFilter === f.id;
                  const isHotHighlight = f.id === 'hot' && hotToContactNow.length > 0 && !isActive;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setQuickFilter(f.id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 9px',
                        borderRadius: '6px',
                        border: isHotHighlight ? '1px solid #6EE7B7' : 'none',
                        backgroundColor: isActive
                          ? f.id === 'hot'
                            ? '#059669'
                            : '#1B4565'
                          : isHotHighlight
                            ? '#ECFDF5'
                            : 'transparent',
                        color: isActive ? '#FFFFFF' : isHotHighlight ? '#047857' : '#475569',
                        fontSize: '11px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {f.id === 'hot' && kpis.hotCount > 0 && (
                        <Flame size={11} color={isActive ? '#FFFFFF' : '#10B981'} />
                      )}
                      <span>{f.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Multi-select Tags Brevo (propre & scalable jusqu'à 100+ tags) */}
              <button
                ref={tagBtnRef}
                type="button"
                onClick={() => setTagMenuOpen((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  height: '33px',
                  padding: '0 11px',
                  borderRadius: '9px',
                  border: selectedTags.length > 0 ? '1.5px solid #0097D7' : '1px solid #CBD5E1',
                  backgroundColor: selectedTags.length > 0 ? '#E0F2FE' : '#FFFFFF',
                  color: selectedTags.length > 0 ? '#0369A1' : '#1B4565',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Tag size={13} color={selectedTags.length > 0 ? '#0284C7' : '#39A9DC'} />
                <span>
                  {selectedTags.length === 0
                    ? 'Tags Brevo'
                    : selectedTags.length === 1
                      ? `#${selectedTags[0]}`
                      : `Tags (${selectedTags.length})`}
                </span>
                <ChevronDown
                  size={13}
                  style={{
                    transform: tagMenuOpen ? 'rotate(180deg)' : 'none',
                    transition: 'transform 0.15s ease',
                  }}
                />
              </button>

              {selectedTags.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedTags([])}
                  title="Effacer les tags sélectionnés"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    height: '28px',
                    padding: '0 8px',
                    borderRadius: '7px',
                    border: '1px solid #BAE6FD',
                    backgroundColor: '#F0F9FF',
                    color: '#0369A1',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <X size={11} /> Réinitialiser
                </button>
              )}
            </div>

            {/* Légende ultra-claire */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '11px', fontWeight: 700, color: '#64748B' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ display: 'inline-flex', padding: '2px 4px', borderRadius: '6px', backgroundColor: '#F1F5F9', border: '1px solid #CBD5E1', color: '#64748B' }}>
                  <Mail size={11} />
                </span>
                Envoyé
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ display: 'inline-flex', padding: '2px 4px', borderRadius: '6px', backgroundColor: '#DCFCE7', border: '1px solid #34D399', color: '#047857' }}>
                  <MailOpen size={11} />
                </span>
                Ouvert
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ display: 'inline-block', width: '11px', height: '11px', borderRadius: '3px', backgroundColor: '#10B981' }} />
                Chaud (≥ 2 ouv.)
              </span>
            </div>
          </div>

          {/* Pastilles des tags activement filtrés uniquement (0 bruit quand aucun tag coché) */}
          {selectedTags.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>
                Filtre actif ({tagMatchMode === 'all' ? 'tous' : 'au moins un'}) :
              </span>
              {selectedTags.map((t) => (
                <span
                  key={t}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    backgroundColor: '#E0F2FE',
                    border: '1px solid #7DD3FC',
                    color: '#0369A1',
                    fontSize: '11px',
                    fontWeight: 800,
                  }}
                >
                  #{t}
                  <button
                    type="button"
                    onClick={() => toggleTagSelection(t)}
                    style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: '#0369A1', display: 'inline-flex' }}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Dropdown portail du Multi-select Tags Brevo */}
          {tagMenuOpen &&
            tagMenuCoords &&
            createPortal(
              <div
                ref={tagMenuRef}
                style={{
                  position: 'fixed',
                  top: `${tagMenuCoords.top}px`,
                  left: `${tagMenuCoords.left}px`,
                  width: `${tagMenuCoords.width}px`,
                  backgroundColor: '#FFFFFF',
                  borderRadius: '13px',
                  border: '1.5px solid #B7D8EA',
                  boxShadow: '0 18px 40px rgba(15, 23, 42, 0.22)',
                  zIndex: 9999,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div style={{ padding: '9px 10px', borderBottom: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={12} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={tagSearch}
                      onChange={(e) => setTagSearch(e.target.value)}
                      placeholder="Chercher un tag Brevo…"
                      autoFocus
                      style={{
                        width: '100%',
                        height: '30px',
                        paddingLeft: '26px',
                        paddingRight: '8px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        fontSize: '12px',
                        outline: 'none',
                        boxSizing: 'border-box',
                        backgroundColor: '#FFFFFF',
                      }}
                    />
                  </div>
                  {selectedTags.length >= 2 && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: '#475569' }}>
                      <span style={{ fontWeight: 700 }}>Combinaison :</span>
                      <div style={{ display: 'inline-flex', gap: '3px', backgroundColor: '#E2E8F0', padding: '2px', borderRadius: '7px' }}>
                        <button
                          type="button"
                          onClick={() => setTagMatchMode('any')}
                          style={{
                            border: 'none',
                            borderRadius: '5px',
                            padding: '2px 7px',
                            fontSize: '10.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            backgroundColor: tagMatchMode === 'any' ? '#1B4565' : 'transparent',
                            color: tagMatchMode === 'any' ? '#FFFFFF' : '#475569',
                          }}
                        >
                          Au moins un
                        </button>
                        <button
                          type="button"
                          onClick={() => setTagMatchMode('all')}
                          style={{
                            border: 'none',
                            borderRadius: '5px',
                            padding: '2px 7px',
                            fontSize: '10.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            backgroundColor: tagMatchMode === 'all' ? '#1B4565' : 'transparent',
                            color: tagMatchMode === 'all' ? '#FFFFFF' : '#475569',
                          }}
                        >
                          Tous
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ maxHeight: '230px', overflowY: 'auto', padding: '6px' }}>
                  {filteredTagOptions.length === 0 ? (
                    <div style={{ padding: '14px 10px', textAlign: 'center', fontSize: '12px', color: '#64748B' }}>
                      Aucun tag trouvé.
                    </div>
                  ) : (
                    filteredTagOptions.map((tc) => {
                      const checked = selectedTags.includes(tc.tag);
                      return (
                        <button
                          key={tc.tag}
                          type="button"
                          onClick={() => toggleTagSelection(tc.tag)}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '7px 9px',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: checked ? '#EBF6FC' : 'transparent',
                            color: checked ? '#0369A1' : '#1E293B',
                            fontSize: '12px',
                            fontWeight: checked ? 800 : 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <span
                              style={{
                                width: '16px',
                                height: '16px',
                                borderRadius: '5px',
                                border: checked ? '1.5px solid #0284C7' : '1.5px solid #CBD5E1',
                                backgroundColor: checked ? '#0284C7' : '#FFFFFF',
                                color: '#FFFFFF',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {checked && <Check size={11} strokeWidth={3} />}
                            </span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              #{tc.tag}
                            </span>
                          </span>
                          <span
                            style={{
                              padding: '1px 7px',
                              borderRadius: '999px',
                              backgroundColor: checked ? '#BAE6FD' : '#F1F5F9',
                              color: checked ? '#0369A1' : '#64748B',
                              fontSize: '10.5px',
                              fontWeight: 800,
                              flexShrink: 0,
                            }}
                          >
                            {tc.count}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                <div
                  style={{
                    padding: '8px 10px',
                    borderTop: '1px solid #E2EEF6',
                    backgroundColor: '#F8FBFE',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    fontSize: '10.5px',
                    color: '#64748B',
                  }}
                >
                  <span style={{ lineHeight: 1.35 }}>
                    Tags lus depuis Brevo (<em>Templates → Tag</em>) &amp; parcours.
                  </span>
                  {selectedTags.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTags([])}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#DC2626',
                        fontSize: '11px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      Effacer
                    </button>
                  )}
                </div>
              </div>,
              document.body
            )}
        </div>

        {loading ? (
          <div style={{ padding: '44px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
            <Loader2 size={22} className="animate-spin" style={{ margin: '0 auto 8px', color: '#0097D7' }} />
            Synchronisation des prospects et lectures Brevo…
          </div>
        ) : filteredContacts.length === 0 ? (
          <div style={{ padding: '42px 20px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
            Aucun contact dans cette vue. Cliquez sur <strong>+ Nouveau contact</strong> ou <strong>Importer Excel</strong> pour démarrer.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
              <thead>
                <tr style={{ backgroundColor: '#F4F9FC', borderBottom: '1.5px solid #D7EAF5', color: '#1B4565', fontSize: '11px', fontWeight: 900, textTransform: 'uppercase' }}>
                  <th style={{ padding: '11px 14px', textAlign: 'left', minWidth: '230px' }}>Prospect / Contact</th>
                  <th style={{ padding: '11px 10px', textAlign: 'left', minWidth: '205px' }}>Parcours choisi</th>
                  <th style={{ padding: '11px 8px', textAlign: 'center', width: '78px' }}>Go</th>
                  <th style={{ padding: '11px 12px', textAlign: 'left', minWidth: '210px', borderLeft: '1px solid #E2EEF6' }}>
                    Suivi des e-mails (étapes)
                  </th>
                  <th style={{ padding: '11px 10px', textAlign: 'center', minWidth: '100px', borderLeft: '1px solid #E2EEF6' }}>
                    Chaud
                  </th>
                  <th style={{ padding: '11px 12px', textAlign: 'center', minWidth: '110px', borderLeft: '1px solid #E2EEF6' }}>
                    Suivi
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredContacts.map((c) => {
                  const rowSteps = c.parcours?.steps || activeParcours?.steps || [];
                  const isBusyGo = busyGoIds.has(c.row.id);

                  return (
                    <tr
                      key={c.row.id}
                      style={{
                        borderBottom: '1px solid #EDF4F8',
                        backgroundColor: c.row.optOut ? '#FEF2F2' : c.isHot ? '#F4FDF7' : '#FFFFFF',
                        transition: 'background-color 0.12s ease',
                      }}
                    >
                      {/* Prospect + Contact + E-mail + Tags compacts */}
                      <td
                        onClick={() => setSelectedContactId(c.row.id)}
                        style={{ padding: '10px 14px', cursor: 'pointer' }}
                      >
                        <div style={{ fontWeight: 800, color: '#0B2D48', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span>{c.company || '—'}</span>
                          {c.row.optOut && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                fontSize: '9.5px',
                                fontWeight: 800,
                                padding: '1px 6px',
                                borderRadius: '999px',
                                backgroundColor: '#FEE2E2',
                                color: '#B91C1C',
                              }}
                            >
                              <Ban size={9} /> Désinscrit
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {c.contactName && <span style={{ fontWeight: 700 }}>{c.contactName}</span>}
                          {c.contactName && c.email && <span style={{ color: '#CBD5E1' }}>·</span>}
                          <span style={{ color: '#64748B', wordBreak: 'break-all' }}>{c.email || 'Pas d’e-mail'}</span>
                          {c.phone && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#64748B' }}>
                              · <Phone size={10} /> {c.phone}
                            </span>
                          )}
                        </div>
                        {c.tags.length > 0 && (
                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
                            {c.tags.slice(0, 3).map((t) => (
                              <span
                                key={t}
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '0 6px',
                                  borderRadius: '999px',
                                  backgroundColor: '#EBF6FC',
                                  color: '#0369A1',
                                }}
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      {/* Sélecteur Parcours avec FacilitySelect custom (zéro <select> natif) */}
                      <td style={{ padding: '9px 10px' }}>
                        <FacilitySelect
                          value={c.parcoursId || activeParcours?.id || ''}
                          options={parcoursOptions}
                          onChange={(val) => void handleChangeContactParcours(c, val)}
                          disabled={c.row.optOut}
                          compact
                          usePortal
                          minWidth="185px"
                          placeholder="Choisir un parcours…"
                        />
                      </td>

                      {/* Interrupteur GO (seul bouton d'action d'envoi pour le commercial) */}
                      <td style={{ padding: '9px 8px', textAlign: 'center' }}>
                        <button
                          type="button"
                          disabled={isBusyGo || c.row.optOut || !c.email}
                          onClick={() => void handleToggleGo(c)}
                          title={
                            c.row.optOut
                              ? 'Contact désinscrit'
                              : c.goActive
                                ? 'Envoi automatique actif (selon le parcours défini par la Communication) — cliquer pour mettre en pause'
                                : 'Activer Go pour lancer automatiquement ce parcours'
                          }
                          style={{
                            height: '30px',
                            padding: '0 10px',
                            borderRadius: '999px',
                            border: c.goActive ? '1.5px solid #059669' : '1.5px solid #CBD5E1',
                            backgroundColor: c.goActive ? '#10B981' : '#FFFFFF',
                            color: c.goActive ? '#FFFFFF' : '#64748B',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                            fontSize: '11px',
                            fontWeight: 900,
                            cursor: isBusyGo || c.row.optOut || !c.email ? 'not-allowed' : 'pointer',
                            opacity: c.row.optOut || !c.email ? 0.45 : 1,
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {isBusyGo ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : c.goActive ? (
                            <>
                              <Check size={12} strokeWidth={3} />
                              <span>Go</span>
                            </>
                          ) : (
                            <>
                              <Play size={10} />
                              <span>Go</span>
                            </>
                          )}
                        </button>
                      </td>

                      {/* STEPPER DYNAMIQUE D'ENVELOPPES PROPRE AU PARCOURS DE CETTE LIGNE (2, 4, 6 étapes...) */}
                      <td style={{ padding: '9px 12px', borderLeft: '1px solid #F1F5F9' }}>
                        {c.row.optOut ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 700, color: '#B91C1C' }}>
                            <Ban size={12} /> Envois stoppés automatiquement
                          </span>
                        ) : rowSteps.length === 0 ? (
                          <span style={{ fontSize: '11px', color: '#94A3B8' }}>Aucune étape configurée</span>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            {rowSteps.map((step, idx) => {
                              const cell = computeStepCellPresentation(c.meta, step, idx, rowSteps, c.row.optOut);
                              const isOpenedOrClicked = cell.visual === 'opened' || cell.visual === 'clicked';
                              const isSent = cell.visual === 'sent';
                              const isScheduled = cell.visual === 'scheduled';
                              const isSkippedInserted = cell.visual === 'skipped_inserted' || cell.visual === 'skipped';

                              return (
                                <React.Fragment key={step.id}>
                                  {idx > 0 && (
                                    <span style={{ width: '8px', height: '1.5px', backgroundColor: isOpenedOrClicked ? '#86EFAC' : '#E2E8F0', flexShrink: 0 }} />
                                  )}
                                  <button
                                    type="button"
                                    title={`Étape ${idx + 1} (${step.label}) — ${cell.tooltip}`}
                                    onClick={() => setStepModalContext({ contact: c, step, stepIndex: idx })}
                                    style={{
                                      height: '30px',
                                      minWidth: isScheduled ? '52px' : '40px',
                                      padding: '0 7px',
                                      borderRadius: '8px',
                                      border:
                                        cell.visual === 'clicked'
                                          ? '1.5px solid #059669'
                                          : cell.visual === 'opened'
                                            ? '1.5px solid #34D399'
                                            : isSent
                                              ? '1.5px solid #CBD5E1'
                                              : isScheduled
                                                ? '1px dashed #38BDF8'
                                                : '1px dashed #E2E8F0',
                                      backgroundColor:
                                        cell.visual === 'clicked'
                                          ? '#10B981'
                                          : cell.visual === 'opened'
                                            ? '#DCFCE7'
                                            : isSent
                                              ? '#F1F5F9'
                                              : isScheduled
                                                ? '#F0F9FF'
                                                : '#FFFFFF',
                                      color:
                                        cell.visual === 'clicked'
                                          ? '#FFFFFF'
                                          : cell.visual === 'opened'
                                            ? '#047857'
                                            : isSent
                                              ? '#64748B'
                                              : isScheduled
                                                ? '#0369A1'
                                                : '#94A3B8',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: '3px',
                                      cursor: 'pointer',
                                      fontSize: '10.5px',
                                      fontWeight: 800,
                                    }}
                                  >
                                    {cell.visual === 'clicked' ? (
                                      <>
                                        <MailOpen size={13} />
                                        <MousePointerClick size={10} />
                                      </>
                                    ) : cell.visual === 'opened' ? (
                                      <>
                                        <MailOpen size={13} />
                                        <span>{idx + 1}</span>
                                      </>
                                    ) : isSent ? (
                                      <>
                                        <Mail size={13} />
                                        <span>{idx + 1}</span>
                                      </>
                                    ) : isScheduled ? (
                                      <>
                                        <Clock size={10} />
                                        <span>{cell.scheduledDateLabel}</span>
                                      </>
                                    ) : isSkippedInserted ? (
                                      <span style={{ opacity: 0.6 }}>—</span>
                                    ) : (
                                      <span style={{ opacity: 0.7 }}>{idx + 1}</span>
                                    )}
                                  </button>
                                </React.Fragment>
                              );
                            })}
                          </div>
                        )}
                      </td>

                      {/* CASE CHAUD (CASE VERTE SI >= 2 E-MAILS OUVERTS) */}
                      <td
                        onClick={() => setSelectedContactId(c.row.id)}
                        style={{ padding: '9px 8px', textAlign: 'center', borderLeft: '1px solid #F1F5F9', cursor: 'pointer' }}
                      >
                        {c.isHot ? (
                          <span
                            title="Contact chaud : ≥ 2 e-mails ouverts ! Cliquer pour ouvrir la fiche complète (historique & tags)."
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              padding: '5px 10px',
                              borderRadius: '9px',
                              backgroundColor: '#10B981',
                              color: '#FFFFFF',
                              fontSize: '11px',
                              fontWeight: 900,
                              boxShadow: '0 2px 8px rgba(16, 185, 129, 0.25)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <Flame size={12} />
                            <span>Chaud ({c.distinctEmailsOpened})</span>
                          </span>
                        ) : c.distinctEmailsOpened === 1 ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              padding: '3px 8px',
                              borderRadius: '8px',
                              backgroundColor: '#FEF3C7',
                              color: '#92400E',
                              fontSize: '10.5px',
                              fontWeight: 800,
                            }}
                          >
                            1/2 ouv.
                          </span>
                        ) : (
                          <span style={{ color: '#CBD5E1', fontSize: '12px' }}>—</span>
                        )}
                      </td>

                      {/* CASE CONTACTÉ (SUIVI COMMERCIAL) */}
                      <td style={{ padding: '9px 10px', textAlign: 'center', borderLeft: '1px solid #F1F5F9' }}>
                        <button
                          type="button"
                          onClick={() => void handleToggleContacted(c)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '5px 10px',
                            borderRadius: '8px',
                            border: c.contactedCommercial ? '1.5px solid #059669' : '1px solid #CBD5E1',
                            backgroundColor: c.contactedCommercial ? '#DCFCE7' : '#FFFFFF',
                            color: c.contactedCommercial ? '#065F46' : '#64748B',
                            fontSize: '11px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {c.contactedCommercial ? <CheckCircle2 size={12} /> : <UserCheck size={12} />}
                          <span>{c.contactedCommercial ? 'Contacté' : 'À appeler'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODALE 1 : DÉTAIL LECTURE SEULE D'UNE ENVELOPPE D'ÉTAPE           */}
      {/* ================================================================= */}
      {stepModalContext && (() => {
        const { contact, step, stepIndex } = stepModalContext;
        const rowSteps = contact.parcours?.steps || activeParcours?.steps || [];
        const cell = computeStepCellPresentation(contact.meta, step, stepIndex, rowSteps, contact.row.optOut);
        const tpl = step.templateId ? brevoTemplatesById.get(step.templateId) : null;

        return (
          <div
            onClick={() => setStepModalContext(null)}
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.45)',
              backdropFilter: 'blur(3px)',
              zIndex: 360,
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
                maxWidth: '460px',
                backgroundColor: '#FFFFFF',
                borderRadius: '18px',
                overflow: 'hidden',
                boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
              }}
            >
              <div
                style={{
                  padding: '15px 18px',
                  backgroundColor: cell.visual === 'opened' || cell.visual === 'clicked' ? '#059669' : '#1B4565',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ fontSize: '11px', fontWeight: 800, opacity: 0.85, textTransform: 'uppercase' }}>
                    Étape {stepIndex + 1} · {formatStepDelayBadge(step, stepIndex)}
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 900, marginTop: '2px' }}>
                    {step.label} — {contact.company}
                  </div>
                </div>
                <button type="button" onClick={() => setStepModalContext(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12.5px' }}>
                <div style={{ padding: '11px 13px', borderRadius: '11px', backgroundColor: '#F8FBFE', border: '1px solid #E2EEF6' }}>
                  <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Template Brevo (paramétré par la Communication)</div>
                  <div style={{ fontWeight: 800, color: '#1B4565', marginTop: '3px' }}>
                    {tpl
                      ? `#${tpl.id} — ${tpl.name}${tpl.subject ? ` (${tpl.subject})` : ''}`
                      : step.templateId
                        ? `Template Brevo #${step.templateId}`
                        : 'Aucun template associé (à configurer dans le Hub Communication)'}
                  </div>
                </div>

                <div style={{ padding: '11px 13px', borderRadius: '11px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <div>
                    <strong>Statut :</strong> {cell.tooltip}
                  </div>
                  {cell.state?.sentAt && (
                    <div style={{ color: '#475569' }}>
                      Envoyé le : <strong>{formatShortDate(cell.state.sentAt)}</strong>
                    </div>
                  )}
                  {cell.state?.openedAt && (
                    <div style={{ color: '#047857' }}>
                      Ouvert le : <strong>{formatShortDate(cell.state.openedAt)}</strong> ({cell.state.openCount} lecture{cell.state.openCount > 1 ? 's' : ''})
                    </div>
                  )}
                  {cell.state?.clickedAt && (
                    <div style={{ color: '#0369A1' }}>
                      Cliqué le : <strong>{formatShortDate(cell.state.clickedAt)}</strong> ({cell.state.clickCount} clic{cell.state.clickCount > 1 ? 's' : ''})
                    </div>
                  )}
                  {cell.state?.lastLink && (
                    <a
                      href={cell.state.lastLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#0097D7', fontWeight: 800, textDecoration: 'none', marginTop: '3px' }}
                    >
                      <Link2 size={12} /> Voir le lien cliqué
                    </a>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setStepModalContext(null)}
                    style={{ height: '36px', padding: '0 14px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Fermer
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const cid = contact.row.id;
                      setStepModalContext(null);
                      setSelectedContactId(cid);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      height: '36px',
                      padding: '0 14px',
                      borderRadius: '9px',
                      border: 'none',
                      backgroundColor: '#1B4565',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Voir fiche &amp; historique complet →</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================================================================= */}
      {/* MODALE 2 : FICHE ALERTE CONTACT CHAUD + HISTORIQUE + TAGS         */}
      {/* ================================================================= */}
      {selectedContactDetail && (
        <div
          onClick={() => setSelectedContactId(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            backdropFilter: 'blur(3px)',
            zIndex: 360,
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
              maxWidth: '660px',
              maxHeight: '88vh',
              backgroundColor: '#FFFFFF',
              borderRadius: '20px',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)',
            }}
          >
            <div
              style={{
                padding: '18px 22px',
                backgroundColor: selectedContactDetail.isHot ? '#059669' : '#1B4565',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, opacity: 0.9, textTransform: 'uppercase' }}>
                  {selectedContactDetail.isHot
                    ? `🔥 ALERTE CONTACT CHAUD (${selectedContactDetail.distinctEmailsOpened} E-MAILS OUVERTS)`
                    : 'FICHE PROSPECT & SUIVI PARCOURS'}
                </div>
                <h2 style={{ margin: '3px 0 0', fontSize: '18px', fontWeight: 900 }}>
                  {selectedContactDetail.company}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedContactId(null)}
                style={{ background: 'rgba(255,255,255,0.18)', border: 'none', borderRadius: '10px', padding: '6px', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '20px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Coordonnées contact */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px', fontSize: '12.5px' }}>
                <div style={{ backgroundColor: '#F8FAFC', padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Interlocuteur</div>
                  <div style={{ fontWeight: 800, color: '#0B2D48', marginTop: '2px' }}>{selectedContactDetail.contactName || '—'}</div>
                </div>
                <div style={{ backgroundColor: '#F8FAFC', padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>E-mail</div>
                  <a href={`mailto:${selectedContactDetail.email}`} style={{ fontWeight: 800, color: '#0097D7', marginTop: '2px', display: 'block', wordBreak: 'break-all', textDecoration: 'none' }}>
                    {selectedContactDetail.email || '—'}
                  </a>
                </div>
                <div style={{ backgroundColor: '#F8FAFC', padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Téléphone</div>
                  {selectedContactDetail.phone ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                      <a href={`tel:${selectedContactDetail.phone}`} style={{ fontWeight: 800, color: '#0B2D48', textDecoration: 'none' }}>
                        {selectedContactDetail.phone}
                      </a>
                      <a
                        href={`https://wa.me/${formatPhoneForWhatsApp(selectedContactDetail.phone)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontSize: '10.5px', fontWeight: 800, color: '#059669', textDecoration: 'none' }}
                      >
                        WhatsApp ↗
                      </a>
                    </div>
                  ) : (
                    <div style={{ color: '#94A3B8', marginTop: '2px' }}>Non renseigné</div>
                  )}
                </div>
                <div style={{ backgroundColor: '#F0FDF4', padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#047857', textTransform: 'uppercase' }}>Engagement</div>
                  <div style={{ fontWeight: 900, color: '#065F46', marginTop: '2px' }}>
                    {selectedContactDetail.distinctEmailsOpened} e-mail(s) ouvert(s) · {selectedContactDetail.totalClicks} clic(s)
                  </div>
                </div>
              </div>

              {/* Synthèse des tags */}
              <div>
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565', marginBottom: '6px' }}>
                  Synthèse des tags &amp; affinités
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {selectedContactDetail.parcours && (
                    <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FEF3C7', color: '#92400E' }}>
                      Parcours : {selectedContactDetail.parcours.name}
                    </span>
                  )}
                  {selectedContactDetail.tags.length === 0 ? (
                    <span style={{ fontSize: '12px', color: '#94A3B8' }}>Aucun tag Brevo enregistré.</span>
                  ) : (
                    selectedContactDetail.tags.map((t) => (
                      <span
                        key={t}
                        style={{
                          fontSize: '11px',
                          fontWeight: 800,
                          padding: '3px 9px',
                          borderRadius: '999px',
                          backgroundColor: '#E0F2FE',
                          color: '#0369A1',
                        }}
                      >
                        #{t}
                      </span>
                    ))
                  )}
                </div>
              </div>

              {/* Historique des lectures & interactions e-mails */}
              <div>
                <h3 style={{ margin: '0 0 8px', fontSize: '13.5px', fontWeight: 900, color: '#1B4565' }}>
                  Historique de lecture des e-mails
                </h3>
                {!selectedContactDetail.insight || selectedContactDetail.insight.history.length === 0 ? (
                  <div style={{ padding: '14px', borderRadius: '12px', backgroundColor: '#F8FAFC', color: '#64748B', fontSize: '12px' }}>
                    Aucun événement détaillé retourné par Brevo pour cette adresse.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {selectedContactDetail.insight.history.map((h, idx) => {
                      const evLow = h.event.toLowerCase();
                      const isOpen = evLow.includes('open');
                      const isClick = evLow.includes('click');
                      return (
                        <div
                          key={idx}
                          style={{
                            padding: '9px 12px',
                            borderRadius: '11px',
                            border: isOpen || isClick ? '1px solid #86EFAC' : '1px solid #E2E8F0',
                            backgroundColor: isClick ? '#EFF6FF' : isOpen ? '#F0FDF4' : '#FFFFFF',
                            fontSize: '12px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div>
                            <strong style={{ color: isOpen ? '#047857' : isClick ? '#0369A1' : '#0B2D48' }}>
                              {eventLabelFr(h.event)}
                            </strong>
                            {h.subject && <span style={{ color: '#475569' }}> — Objet : « {h.subject} »</span>}
                            {h.tag && (
                              <span style={{ marginLeft: '6px', fontSize: '10.5px', fontWeight: 800, color: '#0369A1' }}>
                                #{h.tag}
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: '11px', color: '#64748B', whiteSpace: 'nowrap' }}>
                            {formatInteractionFr(h.date)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '8px', borderTop: '1px solid #E2EEF6' }}>
                <button
                  type="button"
                  onClick={() => void handleToggleContacted(selectedContactDetail)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    backgroundColor: selectedContactDetail.contactedCommercial ? '#64748B' : '#10B981',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <UserCheck size={14} />
                  <span>{selectedContactDetail.contactedCommercial ? 'Déjà marqué contacté' : 'Marquer comme contacté'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => openMondayCard(selectedContactDetail.row.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#1B4565',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <span>Fiche Monday</span>
                  <ExternalLink size={13} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALE 3 : NOUVELLE CAMPAGNE                                      */}
      {/* ================================================================= */}
      {showNewCampaignModal && (
        <div
          onClick={() => setShowNewCampaignModal(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(3px)', zIndex: 360, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateCampaign}
            style={{ width: '100%', maxWidth: '460px', backgroundColor: '#FFFFFF', borderRadius: '18px', overflow: 'visible', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)' }}
          >
            <div style={{ padding: '15px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', borderRadius: '18px 18px 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '15px', fontWeight: 900 }}>Créer une campagne de prospection</span>
              <button type="button" onClick={() => setShowNewCampaignModal(false)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Nom de la campagne *
                </label>
                <input
                  type="text"
                  required
                  value={newCampName}
                  onChange={(e) => setNewCampName(e.target.value)}
                  placeholder="Ex : Pharmacie Nord-Loire"
                  style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Parcours associé (défini dans le Hub Communication) *
                </label>
                <FacilitySelect
                  value={newCampParcoursId || parcoursList[0]?.id || ''}
                  options={parcoursOptions}
                  onChange={setNewCampParcoursId}
                  minWidth="100%"
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Description (optionnel)
                </label>
                <input
                  type="text"
                  value={newCampDesc}
                  onChange={(e) => setNewCampDesc(e.target.value)}
                  placeholder="Secteur géographique, objectif…"
                  style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <button type="button" onClick={() => setShowNewCampaignModal(false)} style={{ height: '36px', padding: '0 14px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                  Annuler
                </button>
                <button type="submit" disabled={savingCamp} style={{ height: '36px', padding: '0 16px', borderRadius: '9px', border: 'none', backgroundColor: '#1B4565', color: '#FFFFFF', fontSize: '12px', fontWeight: 800, cursor: savingCamp ? 'wait' : 'pointer' }}>
                  {savingCamp ? 'Création…' : 'Créer la campagne'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALE 4 : NOUVEAU CONTACT MANUEL                                 */}
      {/* ================================================================= */}
      {showNewContactModal && (
        <div
          onClick={() => setShowNewContactModal(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(3px)', zIndex: 360, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateContact}
            style={{ width: '100%', maxWidth: '500px', backgroundColor: '#FFFFFF', borderRadius: '18px', overflow: 'visible', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)' }}
          >
            <div style={{ padding: '15px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', borderRadius: '18px 18px 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '15px', fontWeight: 900 }}>Ajouter un nouveau prospect</span>
              <button type="button" onClick={() => setShowNewContactModal(false)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Entreprise / Prospect *
                  </label>
                  <input
                    type="text"
                    required
                    value={ncCompany}
                    onChange={(e) => setNcCompany(e.target.value)}
                    placeholder="Ex : Pharmacie du Centre"
                    style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Nom du contact
                  </label>
                  <input
                    type="text"
                    value={ncContact}
                    onChange={(e) => setNcContact(e.target.value)}
                    placeholder="Ex : Dr Sophie Martin"
                    style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Adresse e-mail *
                  </label>
                  <input
                    type="email"
                    required
                    value={ncEmail}
                    onChange={(e) => setNcEmail(e.target.value)}
                    placeholder="contact@pharmacie.fr"
                    style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Téléphone
                  </label>
                  <input
                    type="tel"
                    value={ncPhone}
                    onChange={(e) => setNcPhone(e.target.value)}
                    placeholder="02 40 12 34 56"
                    style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Parcours associé
                </label>
                <FacilitySelect
                  value={ncParcoursId || activeParcours?.id || ''}
                  options={parcoursOptions}
                  onChange={setNcParcoursId}
                  minWidth="100%"
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Notes / Ville (optionnel)
                </label>
                <input
                  type="text"
                  value={ncNotes}
                  onChange={(e) => setNcNotes(e.target.value)}
                  placeholder="Nantes Nord, horaires…"
                  style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 700, color: '#065F46', backgroundColor: '#ECFDF5', padding: '9px 12px', borderRadius: '10px', cursor: 'pointer' }}>
                <input type="checkbox" checked={ncStartGo} onChange={(e) => setNcStartGo(e.target.checked)} />
                <span>Activer « Go » tout de suite (envoie l’étape 1 immédiatement)</span>
              </label>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <button type="button" onClick={() => setShowNewContactModal(false)} style={{ height: '36px', padding: '0 14px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                  Annuler
                </button>
                <button type="submit" disabled={creatingContact} style={{ height: '36px', padding: '0 16px', borderRadius: '9px', border: 'none', backgroundColor: '#1B4565', color: '#FFFFFF', fontSize: '12px', fontWeight: 800, cursor: creatingContact ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  {creatingContact ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  <span>{ncStartGo ? 'Ajouter & lancer Go' : 'Ajouter le contact'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALE 5 : IMPORT EXCEL / CSV INTELLIGENT                         */}
      {/* ================================================================= */}
      {showImportModal && (
        <div
          onClick={() => !importingProgress && setShowImportModal(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)', zIndex: 360, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '760px',
              maxHeight: '88vh',
              backgroundColor: '#FFFFFF',
              borderRadius: '20px',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.32)',
            }}
          >
            <div style={{ padding: '16px 22px', backgroundColor: '#065F46', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 900 }}>
                <FileSpreadsheet size={18} />
                <span>Importer une liste de contacts (Excel .xlsx / .csv)</span>
              </div>
              {!importingProgress && (
                <button type="button" onClick={() => setShowImportModal(false)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                  <X size={18} />
                </button>
              )}
            </div>

            <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {importError && (
                <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: '12px', fontWeight: 700 }}>
                  {importError}
                </div>
              )}

              {/* Zone sélection fichier + modèle téléchargeable */}
              <div
                style={{
                  border: '2px dashed #86EFAC',
                  borderRadius: '14px',
                  backgroundColor: '#F0FDF4',
                  padding: '18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#065F46' }}>
                    {importRaw ? `Fichier chargé : ${importRaw.fileName} (${importRaw.rows.length} lignes)` : 'Choisissez votre fichier Excel (.xlsx, .xls) ou .csv'}
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#047857', marginTop: '2px' }}>
                    Détection automatique des colonnes : Entreprise, Nom contact, E-mail, Téléphone, Parcours, Notes.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => downloadProspectionExcelTemplate(activeParcours?.name || 'Parcours Pharmacie')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      height: '34px',
                      padding: '0 12px',
                      borderRadius: '9px',
                      border: '1px solid #86EFAC',
                      backgroundColor: '#FFFFFF',
                      color: '#065F46',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Download size={13} /> Modèle Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      height: '34px',
                      padding: '0 14px',
                      borderRadius: '9px',
                      border: 'none',
                      backgroundColor: '#059669',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Upload size={13} /> {importRaw ? 'Changer de fichier' : 'Sélectionner un fichier'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,.ods"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleSpreadsheetSelected(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              {/* Correspondance des colonnes + Campagne / Parcours cible */}
              {importRaw && importMapping && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', backgroundColor: '#F8FBFE', padding: '12px 14px', borderRadius: '12px', border: '1px solid #E2EEF6' }}>
                    {(
                      [
                        { key: 'companyCol' as const, label: 'Colonne Entreprise / Prospect' },
                        { key: 'contactCol' as const, label: 'Colonne Nom Contact' },
                        { key: 'emailCol' as const, label: 'Colonne E-mail *' },
                        { key: 'phoneCol' as const, label: 'Colonne Téléphone' },
                        { key: 'parcoursCol' as const, label: 'Colonne Parcours (optionnel)' },
                        { key: 'notesCol' as const, label: 'Colonne Notes / Ville' },
                      ]
                    ).map((f) => (
                      <div key={f.key}>
                        <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                          {f.label}
                        </label>
                        <select
                          value={importMapping[f.key]}
                          onChange={(e) => setImportMapping({ ...importMapping, [f.key]: e.target.value })}
                          style={{ width: '100%', height: '32px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '11.5px', padding: '0 6px' }}
                        >
                          <option value="">— Ignorer —</option>
                          {importRaw.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                        Campagne de destination
                      </label>
                      <select
                        value={importCampaignId}
                        onChange={(e) => {
                          setImportCampaignId(e.target.value);
                          const c = campaignsById.get(e.target.value);
                          if (c) setImportParcoursId(c.parcoursId);
                        }}
                        style={{ width: '100%', height: '36px', borderRadius: '9px', border: '1px solid #CBD5E1', padding: '0 8px', fontSize: '12.5px' }}
                      >
                        {campaignsList.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                        Parcours par défaut
                      </label>
                      <select
                        value={importParcoursId}
                        onChange={(e) => setImportParcoursId(e.target.value)}
                        style={{ width: '100%', height: '36px', borderRadius: '9px', border: '1px solid #CBD5E1', padding: '0 8px', fontSize: '12.5px' }}
                      >
                        {parcoursList.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.steps.length} étapes)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={importSkipDuplicates} onChange={(e) => setImportSkipDuplicates(e.target.checked)} />
                      <span>Ignorer les doublons d’e-mail déjà présents</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: '#065F46' }}>
                      <input type="checkbox" checked={importStartGo} onChange={(e) => setImportStartGo(e.target.checked)} />
                      <span>Activer « Go » dès l’import (envoi étape 1 immédiat)</span>
                    </label>
                  </div>

                  {/* Aperçu 10 premières lignes */}
                  <div style={{ border: '1px solid #E2E8F0', borderRadius: '11px', overflow: 'hidden' }}>
                    <div style={{ padding: '8px 12px', backgroundColor: '#F8FAFC', fontSize: '11.5px', fontWeight: 800, color: '#1B4565', display: 'flex', justifyContent: 'space-between' }}>
                      <span>Aperçu ({importReadyRows.length} prêt(s) à importer sur {importPreviewRows.length} ligne(s))</span>
                      {importPreviewRows.some((r) => !r.validEmail) && (
                        <span style={{ color: '#DC2626' }}>
                          {importPreviewRows.filter((r) => !r.validEmail).length} e-mail(s) invalide(s) ignoré(s)
                        </span>
                      )}
                    </div>
                    <div style={{ maxHeight: '190px', overflowY: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                        <thead>
                          <tr style={{ backgroundColor: '#F1F5F9', textAlign: 'left', color: '#64748B' }}>
                            <th style={{ padding: '6px 10px' }}>Entreprise</th>
                            <th style={{ padding: '6px 10px' }}>Contact</th>
                            <th style={{ padding: '6px 10px' }}>E-mail</th>
                            <th style={{ padding: '6px 10px' }}>Tél.</th>
                            <th style={{ padding: '6px 10px' }}>Statut</th>
                          </tr>
                        </thead>
                        <tbody>
                          {importPreviewRows.slice(0, 25).map((r) => (
                            <tr key={r.rowIndex} style={{ borderTop: '1px solid #F1F5F9' }}>
                              <td style={{ padding: '6px 10px', fontWeight: 700 }}>{r.company}</td>
                              <td style={{ padding: '6px 10px' }}>{r.contactName || '—'}</td>
                              <td style={{ padding: '6px 10px' }}>{r.email || '—'}</td>
                              <td style={{ padding: '6px 10px' }}>{r.phone || '—'}</td>
                              <td style={{ padding: '6px 10px', fontWeight: 800 }}>
                                {!r.validEmail ? (
                                  <span style={{ color: '#DC2626' }}>E-mail invalide</span>
                                ) : r.duplicateInBoard || r.duplicateInFile ? (
                                  <span style={{ color: '#D97706' }}>Doublon</span>
                                ) : (
                                  <span style={{ color: '#059669' }}>Prêt ✓</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              {importingProgress && (
                <div style={{ padding: '12px 14px', borderRadius: '10px', backgroundColor: '#EFF6FF', color: '#1B4565', fontSize: '12.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Loader2 size={15} className="animate-spin" />
                  <span>
                    Importation en cours : {importingProgress.current} / {importingProgress.total}…
                  </span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px' }}>
                <button
                  type="button"
                  disabled={Boolean(importingProgress)}
                  onClick={() => setShowImportModal(false)}
                  style={{ height: '36px', padding: '0 14px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={Boolean(importingProgress) || importReadyRows.length === 0}
                  onClick={() => void handleExecuteImport()}
                  style={{
                    height: '36px',
                    padding: '0 16px',
                    borderRadius: '9px',
                    border: 'none',
                    backgroundColor: '#059669',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: importingProgress || importReadyRows.length === 0 ? 'not-allowed' : 'pointer',
                    opacity: importingProgress || importReadyRows.length === 0 ? 0.55 : 1,
                  }}
                >
                  Importer {importReadyRows.length} contact{importReadyRows.length > 1 ? 's' : ''}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TOASTER */}
      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '16px',
            zIndex: 430,
            maxWidth: 'min(420px, calc(100vw - 32px))',
            backgroundColor: toast.type === 'ok' ? '#1B4565' : '#991B1B',
            color: '#FFFFFF',
            borderRadius: '14px',
            padding: '12px 16px',
            boxShadow: '0 14px 36px rgba(15, 23, 42, 0.28)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '12.5px',
            fontWeight: 700,
          }}
        >
          {toast.type === 'ok' ? <CheckCircle2 size={16} color="#4ADE80" style={{ flexShrink: 0 }} /> : <AlertCircle size={16} color="#FCA5A5" style={{ flexShrink: 0 }} />}
          <span style={{ flex: 1, lineHeight: 1.35 }}>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
