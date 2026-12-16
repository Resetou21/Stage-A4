import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Building2,
  Calendar,
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Filter,
  History,
  List,
  Lock,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import { MondayDirectoryUser } from '../services/inboxService';
import {
  addDaysLocalIso,
  addPlanActionUpdate,
  archivePlanActionItem,
  BOARD_PLAN_ACTION_URL,
  canViewPlanActionItem,
  CORE_PLAN_ACTION_SERVICES,
  createOneOnOnePerson,
  createPlanActionItem,
  doesActionMatchPerson,
  exportPlanActionCsv,
  fetchPlanActionData,
  formatDateTimeFr,
  formatShortFrDate,
  formatWeekdayShortFr,
  getAvatarColor,
  getPriorityMeta,
  getServiceMeta,
  getStatusMeta,
  getTodayLocalIso,
  normStr,
  ONE_ON_ONE_FREQUENCIES,
  OneOnOnePerson,
  PLAN_ACTION_PRIORITIES,
  PLAN_ACTION_STATUSES,
  PlanActionInput,
  PlanActionItem,
  PlanActionPriority,
  PlanActionStatus,
  printPlanActionReport,
  ServiceMeta,
  suggestNextMeetingIso,
  updateOneOnOnePerson,
  updatePlanActionItem,
  uploadPlanActionFile,
} from '../services/planActionService';

interface PlanActionHubViewProps {
  monday: any;
  userId?: string;
  userName?: string;
  userEmail?: string;
  isAdmin?: boolean;
  isViewerAccount?: boolean;
}

type MainTab = 'one_on_one' | 'actions' | 'services';
type KpiQuickFilter = 'none' | 'overdue' | 'due_soon' | 'in_progress' | 'blocked' | 'done';
type StatusFilterMode = 'active' | 'all' | PlanActionStatus;

interface SelectedPersonChip {
  id?: string; // Monday user ID si compte Monday lié
  name: string;
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/[\s/]+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function emptyDraft(defaultDemandeur: string, defaultService = 'Parc véhicules'): PlanActionInput {
  return {
    name: '',
    service: defaultService,
    statut: 'À faire',
    priorite: 'Normale',
    responsableIds: [],
    pilote: '',
    demandeur: defaultDemandeur,
    echeance: '',
    avancement: '',
    confidentiel: false,
  };
}

export default function PlanActionHubView({
  monday,
  userId = '',
  userName = '',
  userEmail = '',
  isAdmin = false,
  isViewerAccount = false,
}: PlanActionHubViewProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [allItems, setAllItems] = useState<PlanActionItem[]>([]);
  const [peopleMeetings, setPeopleMeetings] = useState<OneOnOnePerson[]>([]);
  const [availableServices, setAvailableServices] = useState<ServiceMeta[]>(CORE_PLAN_ACTION_SERVICES);
  const [boardSubscribers, setBoardSubscribers] = useState<MondayDirectoryUser[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<MondayDirectoryUser[]>([]);

  // Navigation & Filtres
  const [activeTab, setActiveTab] = useState<MainTab>('one_on_one');
  const [selectedService, setSelectedService] = useState<string>('ALL');
  const [kpiFilter, setKpiFilter] = useState<KpiQuickFilter>('none');
  const [statusFilter, setStatusFilter] = useState<StatusFilterMode>('active');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Onglet Points 1-to-1
  const [selectedPersonId, setSelectedPersonId] = useState<string>('');
  const [personSearchQuery, setPersonSearchQuery] = useState<string>('');
  const [personNotesDraft, setPersonNotesDraft] = useState<string>('');
  const [notesSaveStatus, setNotesSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [savingPersonMeta, setSavingPersonMeta] = useState(false);
  const [showPersonHistory, setShowPersonHistory] = useState(false);
  const [personShowDone, setPersonShowDone] = useState(false);
  const [uploadingPersonFile, setUploadingPersonFile] = useState(false);

  // Ajout express (1 ligne, sans modale)
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDue, setQuickDue] = useState('');
  const [quickService, setQuickService] = useState('Parc véhicules');
  const [quickOwnerKey, setQuickOwnerKey] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);

  // Ajout / Édition / Archivage d'une personne 1-to-1
  const [addPersonOpen, setAddPersonOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<OneOnOnePerson | null>(null);
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonMondayId, setNewPersonMondayId] = useState('');
  const [newPersonService, setNewPersonService] = useState('Plannings');
  const [newPersonFreq, setNewPersonFreq] = useState('Hebdomadaire');
  const [newPersonNextDate, setNewPersonNextDate] = useState(() => addDaysLocalIso(7));
  const [addingPersonCustomService, setAddingPersonCustomService] = useState(false);
  const [personCustomServiceInput, setPersonCustomServiceInput] = useState('');
  const [confirmArchivePerson, setConfirmArchivePerson] = useState(false);
  const [creatingPerson, setCreatingPerson] = useState(false);

  // États optimistes & archivage rapide sur les cartes
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [justSavedId, setJustSavedId] = useState<string | null>(null);
  const [inlineArchiveId, setInlineArchiveId] = useState<string | null>(null);

  // Modale Création / Édition d'action (épurée!)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PlanActionItem | null>(null);
  const [draft, setDraft] = useState<PlanActionInput>(() => emptyDraft(userName));
  const [selectedPeople, setSelectedPeople] = useState<SelectedPersonChip[]>([]);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [peoplePickerOpen, setPeoplePickerOpen] = useState(false);
  const [addingCustomService, setAddingCustomService] = useState(false);
  const [customServiceInput, setCustomServiceInput] = useState('');
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [uploadingModalFile, setUploadingModalFile] = useState(false);
  const [submittingModal, setSubmittingModal] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [newUpdateText, setNewUpdateText] = useState('');
  const [sendingUpdate, setSendingUpdate] = useState(false);

  const modalFileInputRef = useRef<HTMLInputElement>(null);
  const personFileInputRef = useRef<HTMLInputElement>(null);
  const notesDebounceRef = useRef<number | null>(null);
  const lastSavedNotesRef = useRef<string>('');

  const loadData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setErrorMsg('');
      try {
        const res = await fetchPlanActionData(monday);
        setAccessDenied(res.accessDenied);
        setAllItems(res.items);
        setPeopleMeetings(res.peopleMeetings);
        setAvailableServices(res.availableServices);
        setBoardSubscribers(res.boardSubscribers);
        setDirectoryUsers(res.directoryUsers);
      } catch (err: any) {
        setErrorMsg(err?.message || "Impossible de charger le Plan d'Action Inter-Services.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [monday]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Sélection automatique du premier interlocuteur 1-to-1
  useEffect(() => {
    if (peopleMeetings.length === 0) return;
    if (!selectedPersonId || !peopleMeetings.some((p) => p.id === selectedPersonId)) {
      setSelectedPersonId(peopleMeetings[0].id);
    }
  }, [peopleMeetings, selectedPersonId]);

  const selectedPerson = useMemo(
    () => peopleMeetings.find((p) => p.id === selectedPersonId) || null,
    [peopleMeetings, selectedPersonId]
  );

  useEffect(() => {
    const baseNotes = selectedPerson?.notes || '';
    setPersonNotesDraft(baseNotes);
    lastSavedNotesRef.current = baseNotes.trim();
    setNotesSaveStatus('idle');
    setShowPersonHistory(false);
    if (notesDebounceRef.current) {
      window.clearTimeout(notesDebounceRef.current);
      notesDebounceRef.current = null;
    }
  }, [selectedPerson?.id, selectedPerson?.notes]);

  useEffect(() => {
    return () => {
      if (notesDebounceRef.current) window.clearTimeout(notesDebounceRef.current);
    };
  }, []);

  // 1. Filtrage confidentialité
  const visibleItems = useMemo(() => {
    const viewer = { userId, userName, userEmail, isAdmin };
    return allItems.filter((item) => canViewPlanActionItem(item, viewer));
  }, [allItems, userId, userName, userEmail, isAdmin]);

  // 2. KPI globaux
  const kpis = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    let inProgress = 0;
    let blocked = 0;
    let done = 0;
    let active = 0;
    for (const it of visibleItems) {
      if (it.isDone) {
        done++;
      } else {
        active++;
        if (it.isOverdue) overdue++;
        if (it.isDueSoon) dueSoon++;
        if (it.statut === 'En cours') inProgress++;
        if (it.isBlocked) blocked++;
      }
    }
    return { overdue, dueSoon, inProgress, blocked, done, active };
  }, [visibleItems]);

  // 3. Compteurs par service (dynamiques!)
  const serviceStats = useMemo(() => {
    const map = new Map<string, { open: number; overdue: number; total: number }>();
    for (const s of availableServices) {
      map.set(normStr(s.value), { open: 0, overdue: 0, total: 0 });
    }
    for (const it of visibleItems) {
      const k = normStr(it.service);
      const cur = map.get(k) || { open: 0, overdue: 0, total: 0 };
      cur.total++;
      if (!it.isDone) cur.open++;
      if (it.isOverdue) cur.overdue++;
      map.set(k, cur);
    }
    return map;
  }, [visibleItems, availableServices]);

  // 4. Utilisateurs Monday assignables (abonnés en premier)
  const subscriberIdsSet = useMemo(
    () => new Set(boardSubscribers.map((u) => u.id)),
    [boardSubscribers]
  );

  const assignableUsers = useMemo(() => {
    const map = new Map<string, MondayDirectoryUser>();
    for (const u of boardSubscribers) map.set(u.id, u);
    for (const u of directoryUsers) {
      if (!map.has(u.id)) map.set(u.id, u);
    }
    return Array.from(map.values()).sort((a, b) => {
      const aSub = subscriberIdsSet.has(a.id) ? 0 : 1;
      const bSub = subscriberIdsSet.has(b.id) ? 0 : 1;
      if (aSub !== bSub) return aSub - bSub;
      return a.name.localeCompare(b.name, 'fr');
    });
  }, [boardSubscribers, directoryUsers, subscriberIdsSet]);

  const filteredDirectoryForPicker = useMemo(() => {
    const q = normStr(peopleSearch);
    const chosenIds = new Set(selectedPeople.map((p) => p.id).filter(Boolean));
    const chosenNames = new Set(selectedPeople.map((p) => normStr(p.name)));
    return assignableUsers.filter((u) => {
      if (chosenIds.has(u.id) || chosenNames.has(normStr(u.name))) return false;
      if (!q) return true;
      return normStr(`${u.name} ${u.email}`).includes(q);
    });
  }, [assignableUsers, peopleSearch, selectedPeople]);

  // 5. Options FacilitySelect
  const ownerOptions: FacilitySelectOption[] = useMemo(() => {
    const set = new Set<string>();
    for (const it of visibleItems) {
      for (const tok of it.ownerTokens) set.add(tok);
    }
    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
    return [
      { value: 'ALL', label: 'Toutes les personnes' },
      { value: 'MINE', label: '⭐ Mes actions uniquement' },
      ...sorted.map((name) => ({ value: name, label: name })),
    ];
  }, [visibleItems]);

  const statusFilterOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: 'active', label: `Actives (${kpis.active})` },
      { value: 'all', label: `Toutes (${visibleItems.length})` },
      { value: 'À faire', label: 'À faire' },
      { value: 'En cours', label: 'En cours' },
      { value: 'En attente / Bloqué', label: 'En attente / Bloqué' },
      { value: 'Fait', label: `Terminées (${kpis.done})` },
    ],
    [kpis.active, kpis.done, visibleItems.length]
  );

  const statusSelectOptions: FacilitySelectOption[] = useMemo(
    () => PLAN_ACTION_STATUSES.map((s) => ({ value: s.value, label: s.value })),
    []
  );

  const priorityFilterOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: 'ALL', label: 'Toutes priorités' },
      ...PLAN_ACTION_PRIORITIES.map((p) => ({ value: p.value, label: p.value })),
    ],
    []
  );

  const serviceSelectOptions: FacilitySelectOption[] = useMemo(
    () => availableServices.map((s) => ({ value: s.value, label: `${s.emoji} ${s.value}` })),
    [availableServices]
  );

  const frequencySelectOptions: FacilitySelectOption[] = useMemo(
    () => ONE_ON_ONE_FREQUENCIES.map((f) => ({ value: f, label: f })),
    []
  );

  const mondayUserSelectOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: '', label: 'Nom libre (hors Monday ou non relié)' },
      ...assignableUsers.map((u) => ({
        value: u.id,
        label: u.name,
        badge: subscriberIdsSet.has(u.id) ? 'Abonné' : undefined,
      })),
    ],
    [assignableUsers, subscriberIdsSet]
  );

  // Options personne pour la barre d'ajout express globale (interlocuteurs 1-to-1 + comptes Monday)
  const quickOwnerOptions: FacilitySelectOption[] = useMemo(() => {
    const opts: FacilitySelectOption[] = [{ value: '', label: 'Personne (opt.)' }];
    const seen = new Set<string>();
    for (const p of peopleMeetings) {
      const key = `p:${p.id}`;
      seen.add(normStr(p.name));
      opts.push({ value: key, label: p.name, badge: getServiceMeta(p.service).shortLabel });
    }
    for (const u of assignableUsers) {
      if (seen.has(normStr(u.name))) continue;
      seen.add(normStr(u.name));
      opts.push({ value: `u:${u.id}`, label: u.name });
    }
    return opts;
  }, [peopleMeetings, assignableUsers]);

  // Interlocuteurs filtrés dans la colonne de gauche
  const filteredPeopleMeetings = useMemo(() => {
    const q = normStr(personSearchQuery);
    if (!q) return peopleMeetings;
    return peopleMeetings.filter((p) =>
      normStr(`${p.name} ${p.service} ${p.frequence}`).includes(q)
    );
  }, [peopleMeetings, personSearchQuery]);

  // 6. Actions filtrées pour les onglets "Toutes les actions" & "Par service"
  const filteredItems = useMemo(() => {
    const q = normStr(searchQuery);
    const myNorm = normStr(userName);
    const myFirst = myNorm.split(/\s+/)[0] || '';

    return visibleItems.filter((item) => {
      if (selectedService !== 'ALL' && normStr(item.service) !== normStr(selectedService)) {
        return false;
      }

      if (kpiFilter === 'overdue') {
        if (!item.isOverdue) return false;
      } else if (kpiFilter === 'due_soon') {
        if (!item.isDueSoon) return false;
      } else if (kpiFilter === 'in_progress') {
        if (item.statut !== 'En cours') return false;
      } else if (kpiFilter === 'blocked') {
        if (!item.isBlocked) return false;
      } else if (kpiFilter === 'done') {
        if (!item.isDone) return false;
      } else {
        if (statusFilter === 'active' && item.isDone) return false;
        if (
          statusFilter !== 'active' &&
          statusFilter !== 'all' &&
          item.statut !== statusFilter
        ) {
          return false;
        }
      }

      if (priorityFilter !== 'ALL' && item.priorite !== priorityFilter) return false;

      if (ownerFilter === 'MINE') {
        const matchId = Boolean(userId && item.responsableIds.includes(String(userId)));
        const ownerNorm = normStr(`${item.displayOwner} ${item.pilote} ${item.responsableNames}`);
        const matchName = Boolean(
          (myNorm.length >= 3 && ownerNorm.includes(myNorm)) ||
            (myFirst.length >= 4 && ownerNorm.includes(myFirst))
        );
        if (!matchId && !matchName) return false;
      } else if (ownerFilter !== 'ALL') {
        const target = normStr(ownerFilter);
        if (!item.ownerTokens.some((t) => normStr(t) === target)) return false;
      }

      if (q) {
        const hay = normStr(
          `${item.name} ${item.service} ${item.displayOwner} ${item.demandeur} ${item.avancement} ${item.attachments
            .map((a) => a.name)
            .join(' ')} ${item.updates
            .slice(0, 3)
            .map((u) => u.textBody)
            .join(' ')}`
        );
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    visibleItems,
    selectedService,
    kpiFilter,
    statusFilter,
    priorityFilter,
    ownerFilter,
    searchQuery,
    userId,
    userName,
  ]);

  // 7. Regroupement dynamique par service
  const groupedByService = useMemo(() => {
    const map = new Map<string, { meta: ServiceMeta; items: PlanActionItem[]; overdueCount: number }>();
    for (const s of availableServices) {
      map.set(normStr(s.value), { meta: s, items: [], overdueCount: 0 });
    }
    for (const it of filteredItems) {
      const k = normStr(it.service);
      if (!map.has(k)) {
        map.set(k, { meta: getServiceMeta(it.service), items: [], overdueCount: 0 });
      }
      const entry = map.get(k)!;
      entry.items.push(it);
      if (it.isOverdue) entry.overdueCount++;
    }
    return Array.from(map.values()).filter((g) => g.items.length > 0);
  }, [filteredItems, availableServices]);

  // 8. Actions de la personne sélectionnée en 1-to-1
  const selectedPersonActions = useMemo(() => {
    if (!selectedPerson) return [];
    const matched = visibleItems.filter((it) => doesActionMatchPerson(it, selectedPerson));
    return personShowDone ? matched : matched.filter((it) => !it.isDone);
  }, [selectedPerson, visibleItems, personShowDone]);

  const personActionCounts = useMemo(() => {
    const map = new Map<string, { open: number; overdue: number }>();
    for (const p of peopleMeetings) {
      let open = 0;
      let overdue = 0;
      for (const it of visibleItems) {
        if (!doesActionMatchPerson(it, p)) continue;
        if (!it.isDone) open++;
        if (it.isOverdue) overdue++;
      }
      map.set(p.id, { open, overdue });
    }
    return map;
  }, [peopleMeetings, visibleItems]);

  // Helper pour enregistrer un nouveau service dynamiquement en local
  const ensureServiceInState = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setAvailableServices((prev) => {
      if (prev.some((s) => normStr(s.value) === normStr(clean))) return prev;
      return [...prev, getServiceMeta(clean)];
    });
  };

  // --- Handlers Modale Action ---
  const openCreateModal = (preset?: {
    service?: string;
    person?: OneOnOnePerson;
    title?: string;
    echeance?: string;
  }) => {
    if (isViewerAccount) {
      toast.error('Compte observateur Monday : lecture seule.');
      return;
    }
    const srv =
      preset?.service ||
      preset?.person?.service ||
      (selectedService !== 'ALL' ? selectedService : availableServices[0]?.value || 'Parc véhicules');

    const initialChips: SelectedPersonChip[] = [];
    if (preset?.person) {
      if (preset.person.personIds.length > 0) {
        preset.person.personIds.forEach((pid) => {
          const u = assignableUsers.find((x) => x.id === pid);
          initialChips.push({ id: pid, name: u?.name || preset.person!.name });
        });
      } else {
        initialChips.push({ name: preset.person.name });
      }
    }

    setEditingItem(null);
    setDraft({
      ...emptyDraft(userName || 'Direction', srv),
      name: preset?.title || '',
      echeance: preset?.echeance || '',
    });
    setSelectedPeople(initialChips);
    setPeopleSearch('');
    setPeoplePickerOpen(false);
    setAddingCustomService(false);
    setCustomServiceInput('');
    setQueuedFiles([]);
    setNewUpdateText('');
    setConfirmArchive(false);
    setModalOpen(true);
  };

  const openEditModal = (item: PlanActionItem) => {
    const chips: SelectedPersonChip[] = [];
    const usedNames = new Set<string>();

    item.responsableIds.forEach((rid) => {
      const u = assignableUsers.find((x) => x.id === rid);
      const label = u?.name || item.responsableNames || 'Utilisateur Monday';
      chips.push({ id: rid, name: label });
      usedNames.add(normStr(label));
    });

    item.ownerTokens.forEach((tok) => {
      if (!usedNames.has(normStr(tok))) {
        chips.push({ name: tok });
        usedNames.add(normStr(tok));
      }
    });

    setEditingItem(item);
    setDraft({
      name: item.name,
      service: item.service,
      statut: item.statut,
      priorite: item.priorite,
      responsableIds: item.responsableIds,
      pilote: item.pilote,
      demandeur: item.demandeur,
      echeance: item.echeance,
      avancement: item.avancement,
      confidentiel: item.confidentiel,
    });
    setSelectedPeople(chips);
    setPeopleSearch('');
    setPeoplePickerOpen(false);
    setAddingCustomService(false);
    setCustomServiceInput('');
    setQueuedFiles([]);
    setNewUpdateText('');
    setConfirmArchive(false);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingItem(null);
    setQueuedFiles([]);
    setPeoplePickerOpen(false);
    setAddingCustomService(false);
    setConfirmArchive(false);
    setNewUpdateText('');
  };

  const addPersonChip = (chip: SelectedPersonChip) => {
    const cleanName = chip.name.trim();
    if (!cleanName) return;
    setSelectedPeople((prev) => {
      if (chip.id && prev.some((p) => p.id === chip.id)) return prev;
      if (prev.some((p) => normStr(p.name) === normStr(cleanName))) return prev;
      return [...prev, { ...chip, name: cleanName }];
    });
    setPeopleSearch('');
  };

  const removePersonChip = (idx: number) => {
    setSelectedPeople((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCreateCustomService = () => {
    const clean = customServiceInput.trim();
    if (!clean) return;
    ensureServiceInState(clean);
    setDraft((d) => ({ ...d, service: clean }));
    setCustomServiceInput('');
    setAddingCustomService(false);
    toast.success(`Service « ${clean} » prêt — sera ajouté automatiquement sur Monday`);
  };

  const handleModalFilePick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);

    // En édition d'une action existante : upload direct vers Monday !
    if (editingItem) {
      if (isViewerAccount) {
        toast.error('Compte observateur Monday : lecture seule.');
        return;
      }
      setUploadingModalFile(true);
      let okCount = 0;
      const added: PlanActionItem['attachments'] = [];
      for (const f of picked) {
        const uploaded = await uploadPlanActionFile(monday, editingItem.id, f);
        if (uploaded) {
          okCount++;
          added.push(uploaded);
        } else {
          toast.error(`Impossible d'envoyer « ${f.name} » sur Monday.`);
        }
      }
      if (okCount > 0) {
        const nextItem: PlanActionItem = {
          ...editingItem,
          attachments: [...editingItem.attachments, ...added],
        };
        setEditingItem(nextItem);
        setAllItems((prev) => prev.map((it) => (it.id === editingItem.id ? nextItem : it)));
        toast.success(`${okCount} fichier${okCount > 1 ? 's' : ''} joint${okCount > 1 ? 's' : ''} sur Monday`);
      }
      setUploadingModalFile(false);
      return;
    }

    // En création : file d'attente envoyée juste après la création de l'item
    setQueuedFiles((prev) => [...prev, ...picked]);
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewerAccount) {
      toast.error('Compte observateur Monday : lecture seule.');
      return;
    }
    if (!draft.name.trim()) {
      toast.error("Indiquez l'intitulé de l'action.");
      return;
    }

    // Si l'utilisateur a tapé un nom dans le champ personnes sans appuyer sur Entrée, on l'inclut !
    const finalPeople = [...selectedPeople];
    const leftover = peopleSearch.trim();
    if (leftover && !finalPeople.some((p) => normStr(p.name) === normStr(leftover))) {
      const exactUser = assignableUsers.find((u) => normStr(u.name) === normStr(leftover));
      finalPeople.push(exactUser ? { id: exactUser.id, name: exactUser.name } : { name: leftover });
    }

    const responsableIds = finalPeople.map((p) => p.id).filter(Boolean) as string[];
    const piloteText = finalPeople.map((p) => p.name).join(', ');
    const payload: PlanActionInput = {
      ...draft,
      responsableIds,
      pilote: piloteText,
      demandeur: draft.demandeur || userName || 'Direction',
    };

    ensureServiceInState(payload.service);
    setSubmittingModal(true);
    try {
      if (editingItem) {
        await updatePlanActionItem(monday, editingItem.id, payload, editingItem.groupId);
        toast.success('Action enregistrée sur Monday');
      } else {
        const res = await createPlanActionItem(monday, payload, assignableUsers, queuedFiles);
        if (res.failedFiles.length > 0) {
          toast.warning(
            `Action créée, mais échec d'envoi pour : ${res.failedFiles.join(', ')}`
          );
        } else if (res.uploadedCount > 0) {
          toast.success(
            `Action créée avec ${res.uploadedCount} pièce${res.uploadedCount > 1 ? 's' : ''} jointe${res.uploadedCount > 1 ? 's' : ''} !`
          );
        } else {
          toast.success(`Action ajoutée (${payload.service})`);
        }
      }
      closeModal();
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'enregistrer l'action.");
    } finally {
      setSubmittingModal(false);
    }
  };

  // --- Ajout express (1 ligne, zéro modale!) ---
  const handleQuickAdd = async (forPerson?: OneOnOnePerson) => {
    if (isViewerAccount) {
      toast.error('Compte observateur Monday : lecture seule.');
      return;
    }
    const cleanTitle = quickTitle.trim();
    if (!cleanTitle || quickSubmitting) return;

    let resolvedIds: string[] = [];
    let resolvedName = '';
    let resolvedService =
      selectedService !== 'ALL' ? selectedService : quickService;

    if (forPerson) {
      resolvedIds = forPerson.personIds || [];
      resolvedName = forPerson.name;
      resolvedService = forPerson.service;
    } else if (quickOwnerKey.startsWith('p:')) {
      const pid = quickOwnerKey.slice(2);
      const foundP = peopleMeetings.find((p) => p.id === pid);
      if (foundP) {
        resolvedIds = foundP.personIds || [];
        resolvedName = foundP.name;
        if (selectedService === 'ALL') resolvedService = foundP.service;
      }
    } else if (quickOwnerKey.startsWith('u:')) {
      const uid = quickOwnerKey.slice(2);
      const foundU = assignableUsers.find((u) => u.id === uid);
      if (foundU) {
        resolvedIds = [foundU.id];
        resolvedName = foundU.name;
      }
    }

    const payload: PlanActionInput = {
      name: cleanTitle,
      service: resolvedService,
      statut: 'À faire',
      priorite: 'Normale',
      responsableIds: resolvedIds,
      pilote: resolvedName,
      demandeur: userName || 'Direction',
      echeance: quickDue,
      avancement: '',
      confidentiel: false,
    };

    setQuickSubmitting(true);
    try {
      await createPlanActionItem(monday, payload, assignableUsers);
      setQuickTitle('');
      setQuickDue('');
      toast.success(
        resolvedName
          ? `Action ajoutée pour ${resolvedName}`
          : `Action ajoutée dans ${resolvedService}`
      );
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'ajouter l'action.");
    } finally {
      setQuickSubmitting(false);
    }
  };

  const handleInlineArchiveItem = async (item: PlanActionItem) => {
    if (isViewerAccount || savingItemId === item.id) return;
    setSavingItemId(item.id);
    try {
      await archivePlanActionItem(monday, item.id);
      setAllItems((prev) => prev.filter((it) => it.id !== item.id));
      setInlineArchiveId(null);
      toast.success(`« ${item.name.slice(0, 40)} » archivée (récupérable dans les archives Monday)`);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'archiver cette action.");
    } finally {
      setSavingItemId(null);
    }
  };

  // --- Handlers Statut rapide sur les cartes ---
  const handleQuickStatusChange = async (item: PlanActionItem, nextStatus: PlanActionStatus) => {
    if (isViewerAccount) {
      toast.error('Compte observateur Monday : lecture seule.');
      return;
    }
    if (item.statut === nextStatus || savingItemId === item.id) return;

    const prevItems = allItems;
    const isNowDone = nextStatus === 'Fait';
    setSavingItemId(item.id);
    setAllItems((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              statut: nextStatus,
              isDone: isNowDone,
              isBlocked: nextStatus === 'En attente / Bloqué',
              isOverdue: !isNowDone && it.daysUntilDue !== null && it.daysUntilDue < 0,
              isDueSoon:
                !isNowDone && it.daysUntilDue !== null && it.daysUntilDue >= 0 && it.daysUntilDue <= 7,
              dateCloture: isNowDone ? getTodayLocalIso() : '',
            }
          : it
      )
    );

    try {
      await updatePlanActionItem(monday, item.id, { statut: nextStatus }, item.groupId);
      setJustSavedId(item.id);
      window.setTimeout(() => setJustSavedId((cur) => (cur === item.id ? null : cur)), 1300);
      toast.success(`« ${item.name.slice(0, 44)} » → ${nextStatus}`);
    } catch (err: any) {
      setAllItems(prevItems);
      toast.error(err?.message || 'Erreur lors de la mise à jour du statut.');
    } finally {
      setSavingItemId(null);
    }
  };

  const handleAddMeetingNote = async () => {
    if (!editingItem || !newUpdateText.trim() || sendingUpdate) return;
    if (isViewerAccount) {
      toast.error('Compte observateur Monday : lecture seule.');
      return;
    }
    setSendingUpdate(true);
    try {
      const created = await addPlanActionUpdate(monday, editingItem.id, newUpdateText);
      const updatedItem: PlanActionItem = {
        ...editingItem,
        updates: [created, ...editingItem.updates],
      };
      setEditingItem(updatedItem);
      setAllItems((prev) => prev.map((it) => (it.id === editingItem.id ? updatedItem : it)));
      setNewUpdateText('');
      toast.success('Note ajoutée à l’historique Monday');
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'enregistrer le commentaire.");
    } finally {
      setSendingUpdate(false);
    }
  };

  const handleArchiveItem = async () => {
    if (!editingItem || isViewerAccount) return;
    setSubmittingModal(true);
    try {
      await archivePlanActionItem(monday, editingItem.id);
      toast.success('Action archivée sur Monday');
      closeModal();
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'archiver l'action.");
    } finally {
      setSubmittingModal(false);
    }
  };

  // --- Handlers Points 1-to-1 (auto-sauvegarde silencieuse des notes + édition/archivage) ---
  const flushPersonNotes = useCallback(
    async (person: OneOnOnePerson | null, text: string) => {
      if (!person || isViewerAccount) return;
      const trimmed = text.trim();
      if (trimmed === lastSavedNotesRef.current) return;
      setNotesSaveStatus('saving');
      try {
        await updateOneOnOnePerson(monday, person.id, { notes: trimmed });
        lastSavedNotesRef.current = trimmed;
        setPeopleMeetings((prev) =>
          prev.map((p) => (p.id === person.id ? { ...p, notes: trimmed } : p))
        );
        setNotesSaveStatus('saved');
      } catch (err: any) {
        setNotesSaveStatus('idle');
        toast.error(err?.message || 'Erreur lors de la sauvegarde automatique des notes.');
      }
    },
    [monday, isViewerAccount]
  );

  const handlePersonNotesChange = (val: string) => {
    setPersonNotesDraft(val);
    setNotesSaveStatus('idle');
    if (notesDebounceRef.current) window.clearTimeout(notesDebounceRef.current);
    if (!selectedPerson || isViewerAccount) return;
    const snapPerson = selectedPerson;
    notesDebounceRef.current = window.setTimeout(() => {
      void flushPersonNotes(snapPerson, val);
    }, 1200);
  };

  const handleSelectPerson = (nextPersonId: string) => {
    if (nextPersonId === selectedPersonId) return;
    if (notesDebounceRef.current) {
      window.clearTimeout(notesDebounceRef.current);
      notesDebounceRef.current = null;
    }
    if (selectedPerson && personNotesDraft.trim() !== lastSavedNotesRef.current) {
      void flushPersonNotes(selectedPerson, personNotesDraft);
    }
    setSelectedPersonId(nextPersonId);
  };

  const openAddPersonModal = () => {
    setEditingPerson(null);
    setNewPersonName('');
    setNewPersonMondayId('');
    setNewPersonService(availableServices[0]?.value || 'Plannings');
    setNewPersonFreq('Hebdomadaire');
    setNewPersonNextDate(addDaysLocalIso(7));
    setAddingPersonCustomService(false);
    setPersonCustomServiceInput('');
    setConfirmArchivePerson(false);
    setAddPersonOpen(true);
  };

  const openEditPersonModal = (person: OneOnOnePerson) => {
    setEditingPerson(person);
    setNewPersonName(person.name);
    setNewPersonMondayId(person.personIds[0] || '');
    setNewPersonService(person.service || 'Direction / Autre');
    setNewPersonFreq(
      ONE_ON_ONE_FREQUENCIES.find((f) =>
        normStr(person.frequence).includes(normStr(f).slice(0, 5))
      ) || 'Hebdomadaire'
    );
    setNewPersonNextDate(person.prochainPoint || '');
    setAddingPersonCustomService(false);
    setPersonCustomServiceInput('');
    setConfirmArchivePerson(false);
    setAddPersonOpen(true);
  };

  const handleCreatePersonCustomService = () => {
    const clean = personCustomServiceInput.trim();
    if (!clean) return;
    ensureServiceInState(clean);
    setNewPersonService(clean);
    setPersonCustomServiceInput('');
    setAddingPersonCustomService(false);
    toast.success(`Service « ${clean} » sélectionné`);
  };

  const handleArchivePerson = async () => {
    if (!editingPerson || isViewerAccount) return;
    setCreatingPerson(true);
    try {
      await archivePlanActionItem(monday, editingPerson.id);
      toast.success(`${editingPerson.name} archivé de vos points 1-to-1`);
      setAddPersonOpen(false);
      setEditingPerson(null);
      setConfirmArchivePerson(false);
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'archiver cet interlocuteur.");
    } finally {
      setCreatingPerson(false);
    }
  };

  const handleSavePersonPatch = async (
    person: OneOnOnePerson,
    patch: { prochainPoint?: string; frequence?: string; notes?: string; service?: string },
    successMsg?: string
  ) => {
    if (isViewerAccount) {
      toast.error('Compte observateur Monday : lecture seule.');
      return;
    }
    setSavingPersonMeta(true);
    try {
      await updateOneOnOnePerson(monday, person.id, patch);
      if (patch.notes !== undefined) {
        lastSavedNotesRef.current = patch.notes.trim();
        setNotesSaveStatus('saved');
      }
      setPeopleMeetings((prev) =>
        prev.map((p) => {
          if (p.id !== person.id) return p;
          const nextDate = patch.prochainPoint !== undefined ? patch.prochainPoint : p.prochainPoint;
          return {
            ...p,
            ...patch,
            prochainPoint: nextDate,
          };
        })
      );
      if (successMsg) toast.success(successMsg);
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la sauvegarde du point 1-to-1.');
    } finally {
      setSavingPersonMeta(false);
    }
  };

  const handleCompleteOneOnOne = async (person: OneOnOnePerson) => {
    if (isViewerAccount) {
      toast.error('Compte observateur Monday : lecture seule.');
      return;
    }
    setSavingPersonMeta(true);
    try {
      const todayIso = getTodayLocalIso();
      const suggestedNext = suggestNextMeetingIso(person.frequence);
      const memoClean = personNotesDraft.trim();

      // 1. Archive le mémo du jour dans l'historique Monday (Updates) pour ne jamais rien perdre !
      const summaryLine = `✅ Point 1-to-1 effectué le ${formatShortFrDate(todayIso)}${
        memoClean ? `\n\n${memoClean}` : ' (aucune note saisie)'
      }`;
      await addPlanActionUpdate(monday, person.id, summaryLine);

      // 2. Met à jour la date du dernier point, le mémo et décale automatiquement le prochain point
      await updateOneOnOnePerson(monday, person.id, {
        dernierPoint: todayIso,
        prochainPoint: suggestedNext || person.prochainPoint,
        notes: memoClean,
      });

      toast.success(
        suggestedNext
          ? `Point validé ! Prochain point planifié le ${formatShortFrDate(suggestedNext)}`
          : 'Point validé et archivé dans l’historique !'
      );
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || 'Impossible de valider le point.');
    } finally {
      setSavingPersonMeta(false);
    }
  };

  const handlePersonFilePick = async (files: FileList | null) => {
    if (!files || files.length === 0 || !selectedPerson || isViewerAccount) return;
    setUploadingPersonFile(true);
    let okCount = 0;
    for (const f of Array.from(files)) {
      const up = await uploadPlanActionFile(monday, selectedPerson.id, f);
      if (up) okCount++;
      else toast.error(`Impossible d'envoyer « ${f.name} »`);
    }
    if (okCount > 0) {
      toast.success(`${okCount} document${okCount > 1 ? 's' : ''} joint${okCount > 1 ? 's' : ''} au point de ${selectedPerson.name}`);
      await loadData(true);
    }
    setUploadingPersonFile(false);
  };

  const handleCreatePerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewerAccount) return;
    const cleanName = newPersonName.trim();
    if (!cleanName) {
      toast.error('Indiquez le nom de la personne.');
      return;
    }
    setCreatingPerson(true);
    try {
      ensureServiceInState(newPersonService);
      if (editingPerson) {
        await updateOneOnOnePerson(monday, editingPerson.id, {
          name: cleanName,
          service: newPersonService,
          personIds: newPersonMondayId ? [newPersonMondayId] : [],
          frequence: newPersonFreq,
          prochainPoint: newPersonNextDate,
        });
        toast.success(`Fiche de ${cleanName} mise à jour`);
        setAddPersonOpen(false);
        setEditingPerson(null);
        await loadData(true);
      } else {
        const newId = await createOneOnOnePerson(monday, {
          name: cleanName,
          service: newPersonService,
          personIds: newPersonMondayId ? [newPersonMondayId] : [],
          frequence: newPersonFreq,
          prochainPoint: newPersonNextDate,
          notes: '',
        });
        toast.success(`${cleanName} ajouté à vos points 1-to-1`);
        setAddPersonOpen(false);
        setNewPersonName('');
        setNewPersonMondayId('');
        await loadData(true);
        if (newId) setSelectedPersonId(newId);
      }
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'enregistrer cet interlocuteur.");
    } finally {
      setCreatingPerson(false);
    }
  };

  const handleToggleKpi = (target: KpiQuickFilter) => {
    const next = kpiFilter === target ? 'none' : target;
    setKpiFilter(next);
    if (next !== 'none' && activeTab === 'one_on_one') {
      setActiveTab('actions');
    }
  };

  const resetFilters = () => {
    setSelectedService('ALL');
    setKpiFilter('none');
    setStatusFilter('active');
    setPriorityFilter('ALL');
    setOwnerFilter('ALL');
    setSearchQuery('');
  };

  const hasActiveFilters =
    selectedService !== 'ALL' ||
    kpiFilter !== 'none' ||
    statusFilter !== 'active' ||
    priorityFilter !== 'ALL' ||
    ownerFilter !== 'ALL' ||
    searchQuery.trim().length > 0;

  // --- Rendu d'une carte action épurée ---
  const renderActionRow = (item: PlanActionItem, hideServiceBadge = false) => {
    const srvMeta = getServiceMeta(item.service);
    const prMeta = getPriorityMeta(item.priorite);
    const stMeta = getStatusMeta(item.statut);
    const isJustSaved = justSavedId === item.id;
    const isBusy = savingItemId === item.id;

    return (
      <div
        key={item.id}
        className="pa-action-row"
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '13px',
          border: isJustSaved
            ? '1.5px solid #10B981'
            : item.isOverdue
              ? '1.5px solid #FCA5A5'
              : '1px solid #E2E8F0',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '12px',
          boxShadow: isJustSaved
            ? '0 0 0 3px rgba(16, 185, 129, 0.15)'
            : '0 1px 4px rgba(11, 45, 72, 0.03)',
          opacity: item.isDone ? 0.78 : 1,
          transition: 'all 0.18s ease',
        }}
      >
        {/* Case ronde 1 clic pour marquer Fait / Réouvrir */}
        <button
          type="button"
          disabled={isBusy || isViewerAccount}
          onClick={() =>
            void handleQuickStatusChange(item, item.isDone ? 'À faire' : 'Fait')
          }
          title={item.isDone ? 'Réouvrir cette action' : 'Marquer comme terminée'}
          style={{
            width: '22px',
            height: '22px',
            marginTop: '2px',
            borderRadius: '50%',
            border: item.isDone ? '2px solid #10B981' : '2px solid #CBD5E1',
            backgroundColor: item.isDone ? '#10B981' : '#FFFFFF',
            color: '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: isViewerAccount ? 'not-allowed' : 'pointer',
            flexShrink: 0,
            transition: 'all 0.15s ease',
          }}
        >
          {item.isDone && <Check size={13} strokeWidth={3} />}
        </button>

        {/* Corps cliquable */}
        <div
          onClick={() => openEditModal(item)}
          style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
            <span
              style={{
                fontSize: '14.5px',
                fontWeight: 800,
                color: item.isDone ? '#64748B' : '#0B2D48',
                textDecoration: item.isDone ? 'line-through' : 'none',
                lineHeight: 1.3,
              }}
            >
              {item.name}
            </span>
            {item.confidentiel && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  padding: '1.5px 7px',
                  borderRadius: '999px',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  backgroundColor: '#FAF5FF',
                  color: '#7E22CE',
                  border: '1px solid #E9D5FF',
                }}
              >
                <Lock size={10} /> Privé
              </span>
            )}
          </div>

          {item.avancement && (
            <div
              style={{
                fontSize: '12.5px',
                color: '#475569',
                lineHeight: 1.4,
                marginBottom: '7px',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {item.avancement}
            </div>
          )}

          {/* Ligne méta épurée : Avatars personnes + Service + Échéance + Priorité + PDF + Notes */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px', fontSize: '11.5px' }}>
            {/* Avatars multi-personnes (style Monday) */}
            {item.ownerTokens.length > 0 && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '2px 8px 2px 3px',
                  borderRadius: '999px',
                  backgroundColor: '#F1F5F9',
                  color: '#0B2D48',
                  fontWeight: 700,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                  {item.ownerTokens.slice(0, 3).map((tok, i) => (
                    <span
                      key={tok}
                      title={tok}
                      style={{
                        width: '19px',
                        height: '19px',
                        borderRadius: '50%',
                        backgroundColor: getAvatarColor(tok),
                        color: '#FFFFFF',
                        fontSize: '9px',
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1.5px solid #FFFFFF',
                        marginLeft: i > 0 ? '-6px' : 0,
                      }}
                    >
                      {getInitials(tok)}
                    </span>
                  ))}
                </span>
                <span>{item.ownerTokens.slice(0, 2).join(', ')}{item.ownerTokens.length > 2 ? ` +${item.ownerTokens.length - 2}` : ''}</span>
              </span>
            )}

            {!hideServiceBadge && (
              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: '999px',
                  fontWeight: 700,
                  backgroundColor: srvMeta.bg,
                  color: srvMeta.color,
                  border: `1px solid ${srvMeta.border}`,
                }}
              >
                {srvMeta.emoji} {item.service}
              </span>
            )}

            {item.priorite !== 'Normale' && (
              <span
                style={{
                  padding: '2px 7px',
                  borderRadius: '999px',
                  fontWeight: 700,
                  backgroundColor: prMeta.bg,
                  color: prMeta.color,
                  border: `1px solid ${prMeta.border}`,
                }}
              >
                {item.priorite}
              </span>
            )}

            {item.echeance && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  fontWeight: item.isOverdue ? 800 : 600,
                  backgroundColor: item.isOverdue
                    ? '#FEF2F2'
                    : item.isDueSoon
                      ? '#FFF7ED'
                      : '#F8FAFC',
                  color: item.isOverdue
                    ? '#B91C1C'
                    : item.isDueSoon
                      ? '#C2410C'
                      : '#475569',
                  border: `1px solid ${
                    item.isOverdue ? '#FECACA' : item.isDueSoon ? '#FED7AA' : '#E2E8F0'
                  }`,
                }}
              >
                <Calendar size={11} />
                {item.isOverdue && item.daysUntilDue !== null
                  ? `Retard ${Math.abs(item.daysUntilDue)} j`
                  : formatShortFrDate(item.echeance)}
              </span>
            )}

            {/* Pièces jointes PDF cliquables directement ! */}
            {item.attachments.map((att) => (
              <a
                key={att.id}
                href={att.url || '#'}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                title={`Ouvrir ${att.name}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: '#ECFDF5',
                  color: '#047857',
                  border: '1px solid #A7F3D0',
                  fontWeight: 700,
                  textDecoration: 'none',
                  maxWidth: '180px',
                }}
              >
                <Paperclip size={11} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {att.name}
                </span>
              </a>
            ))}

            {item.updates.length > 0 && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  color: '#0369A1',
                  fontWeight: 700,
                }}
              >
                <MessageSquare size={11} /> {item.updates.length}
              </span>
            )}
          </div>
        </div>

        {/* Sélecteur de statut compact + archivage rapide sécurisé à droite */}
        <div
          className="pa-action-controls"
          style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ minWidth: '126px' }}>
            <FacilitySelect
              value={item.statut}
              options={statusSelectOptions}
              disabled={isBusy || isViewerAccount}
              compact
              minWidth="126px"
              onChange={(val) => void handleQuickStatusChange(item, val as PlanActionStatus)}
              icon={
                <span
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: stMeta.dot,
                    display: 'inline-block',
                  }}
                />
              }
            />
          </div>

          {!isViewerAccount &&
            (inlineArchiveId === item.id ? (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 6px',
                  borderRadius: '8px',
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                }}
              >
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleInlineArchiveItem(item)}
                  style={{
                    padding: '3px 7px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#DC2626',
                    color: '#FFFFFF',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Archiver
                </button>
                <button
                  type="button"
                  onClick={() => setInlineArchiveId(null)}
                  style={{
                    padding: '3px 5px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: '#64748B',
                    fontSize: '11px',
                    cursor: 'pointer',
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                title="Archiver ce plan d'action"
                onClick={() => setInlineArchiveId(item.id)}
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  border: '1px solid #E2E8F0',
                  backgroundColor: '#FFFFFF',
                  color: '#94A3B8',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Archive size={13} />
              </button>
            ))}
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '18px',
          border: '1px solid #E2E8F0',
          padding: '48px 24px',
          textAlign: 'center',
          color: '#475569',
        }}
      >
        <RefreshCw size={26} color="#0097D7" className="spin" style={{ marginBottom: '10px' }} />
        <div style={{ fontWeight: 700, fontSize: '15px', color: '#0B2D48' }}>
          Chargement du Plan d’Action Inter-Services…
        </div>
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '18px',
          border: '1px solid #CBD5E1',
          padding: '40px 28px',
          maxWidth: '600px',
          margin: '24px auto',
          textAlign: 'center',
          boxShadow: '0 8px 24px rgba(11, 45, 72, 0.06)',
        }}
      >
        <div
          style={{
            width: '52px',
            height: '52px',
            borderRadius: '14px',
            backgroundColor: '#EBF6FC',
            color: '#0B2D48',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '12px',
          }}
        >
          <Lock size={24} />
        </div>
        <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 800, color: '#0B2D48' }}>
          Accès géré par abonnement Monday
        </h2>
        <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: '#475569', lineHeight: 1.55 }}>
          Ce tableau <strong>🎯 Plan d’Action Inter-Services</strong> est en accès privé. Demandez à Guillaume
          de vous abonner au tableau Monday pour consulter et suivre les actions.
        </p>
        <button
          type="button"
          onClick={() => void loadData(false)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '9px 16px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: '#0B2D48',
            color: '#FFFFFF',
            fontWeight: 700,
            fontSize: '13px',
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={14} /> Vérifier mon accès
        </button>
      </div>
    );
  }

  const personNotesDirty = selectedPerson && personNotesDraft.trim() !== (selectedPerson.notes || '').trim();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <style>{`
        .pa-split-layout { display: grid; grid-template-columns: 295px minmax(0, 1fr); gap: 14px; align-items: start; }
        .pa-action-row { flex-wrap: nowrap; }
        @media (max-width: 860px) {
          .pa-split-layout { grid-template-columns: 1fr; }
        }
        @media (max-width: 640px) {
          .pa-action-row { flex-wrap: wrap; }
          .pa-action-controls { width: 100%; justify-content: flex-end; padding-left: 34px; }
        }
      `}</style>
      {/* En-tête compact & épuré */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0B2D48 0%, #154C79 70%, #0077B6 100%)',
          borderRadius: '16px',
          padding: '14px 20px',
          color: '#FFFFFF',
          boxShadow: '0 8px 22px rgba(11, 45, 72, 0.14)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0 }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '11px',
              backgroundColor: 'rgba(255,255,255,0.14)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Target size={20} color="#7DD3FC" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: '18.5px', fontWeight: 800, color: '#FFFFFF' }}>
                Plan d’Action &amp; Points 1-to-1
              </h1>
              <span
                style={{
                  padding: '2px 7px',
                  borderRadius: '999px',
                  fontSize: '10.5px',
                  fontWeight: 800,
                  backgroundColor: '#F59E0B',
                  color: '#0B2D48',
                }}
              >
                TEST
              </span>
            </div>
            <div style={{ fontSize: '12.5px', color: 'rgba(255,255,255,0.8)' }}>
              Suivi par interlocuteur, notes de séance, PDF et actions inter-services synchronisées sur Monday
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px' }}>
          <button
            type="button"
            onClick={() =>
              activeTab === 'one_on_one' && selectedPerson
                ? printPlanActionReport(
                    `Point 1-to-1 — ${selectedPerson.name}`,
                    `${selectedPerson.service} · ${selectedPerson.frequence}${
                      selectedPerson.prochainPoint
                        ? ` · Prochain point : ${formatShortFrDate(selectedPerson.prochainPoint)}`
                        : ''
                    }`,
                    selectedPersonActions,
                    personNotesDraft
                  )
                : printPlanActionReport(
                    `Plan d'Action Inter-Services${selectedService !== 'ALL' ? ` — ${selectedService}` : ''}`,
                    `${filteredItems.length} action(s)`,
                    filteredItems
                  )
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 11px',
              borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.26)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Printer size={14} /> PDF
          </button>

          <button
            type="button"
            onClick={() => exportPlanActionCsv(filteredItems)}
            title="Exporter en CSV"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 10px',
              borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.26)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Download size={14} />
          </button>

          <a
            href={BOARD_PLAN_ACTION_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="Ouvrir le tableau Monday"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 10px',
              borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.26)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            <ExternalLink size={14} /> Monday
          </a>

          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            title="Rafraîchir"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '7px 9px',
              borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.26)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
          </button>

          <button
            type="button"
            disabled={isViewerAccount}
            onClick={() =>
              openCreateModal(
                activeTab === 'one_on_one' && selectedPerson
                  ? { person: selectedPerson }
                  : undefined
              )
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: isViewerAccount ? '#64748B' : '#00A8E8',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 800,
              cursor: isViewerAccount ? 'not-allowed' : 'pointer',
              boxShadow: '0 4px 12px rgba(0, 168, 232, 0.35)',
            }}
          >
            <Plus size={15} /> Nouvelle action
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '10px',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#991B1B',
            fontSize: '12.5px',
            fontWeight: 600,
          }}
        >
          ⚠️ {errorMsg}
        </div>
      )}

      {/* Barre unifiée : 3 Onglets clairs à gauche + KPI compacts cliquables à droite */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #E2E8F0',
          padding: '8px 12px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          boxShadow: '0 2px 6px rgba(11, 45, 72, 0.03)',
        }}
      >
        <div style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '4px', padding: '3px', borderRadius: '11px', backgroundColor: '#F1F5F9' }}>
          {[
            { id: 'one_on_one' as MainTab, label: 'Points 1-to-1', count: peopleMeetings.length, icon: Users },
            { id: 'actions' as MainTab, label: 'Toutes les actions', count: kpis.active, icon: List },
            { id: 'services' as MainTab, label: 'Par service', count: availableServices.length, icon: Building2 },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 13px',
                  borderRadius: '8px',
                  border: 'none',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  backgroundColor: active ? '#0B2D48' : 'transparent',
                  color: active ? '#FFFFFF' : '#475569',
                  transition: 'all 0.15s ease',
                }}
              >
                <Icon size={14} />
                <span>{t.label}</span>
                <span
                  style={{
                    padding: '1px 6px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    backgroundColor: active ? 'rgba(255,255,255,0.2)' : '#E2E8F0',
                    color: active ? '#FFFFFF' : '#334155',
                  }}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* KPI compacts cliquables (1 ligne fine au lieu de 5 grosses cartes!) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
          {[
            { key: 'overdue' as KpiQuickFilter, label: 'En retard', val: kpis.overdue, color: '#DC2626', bg: '#FEF2F2', border: '#FECACA' },
            { key: 'due_soon' as KpiQuickFilter, label: '≤ 7 j', val: kpis.dueSoon, color: '#D97706', bg: '#FFFBEB', border: '#FDE68A' },
            { key: 'in_progress' as KpiQuickFilter, label: 'En cours', val: kpis.inProgress, color: '#0284C7', bg: '#F0F9FF', border: '#BAE6FD' },
            { key: 'blocked' as KpiQuickFilter, label: 'Bloquées', val: kpis.blocked, color: '#B45309', bg: '#FEF3C7', border: '#FCD34D' },
            { key: 'done' as KpiQuickFilter, label: 'Faites', val: kpis.done, color: '#059669', bg: '#ECFDF5', border: '#A7F3D0' },
          ].map((k) => {
            const active = kpiFilter === k.key;
            return (
              <button
                key={k.key}
                type="button"
                onClick={() => handleToggleKpi(k.key)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 10px',
                  borderRadius: '999px',
                  border: active ? `1.5px solid ${k.color}` : `1px solid ${k.border}`,
                  backgroundColor: active ? k.color : k.bg,
                  color: active ? '#FFFFFF' : k.color,
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <span>{k.val}</span>
                <span style={{ fontWeight: 600, opacity: 0.92 }}>{k.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =================================================================== */}
      {/* ONGLET 1 : MES POINTS 1-TO-1 (PAR PERSONNE — CŒUR DE LA DEMANDE!)   */}
      {/* =================================================================== */}
      {activeTab === 'one_on_one' && (
        <div className="pa-split-layout">
          {/* Colonne gauche : Carnet des interlocuteurs (100% largeur sur mobile) */}
          <div
            style={{
              width: '100%',
              boxSizing: 'border-box',
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E2E8F0',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              boxShadow: '0 2px 8px rgba(11, 45, 72, 0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px 6px', borderBottom: '1px solid #F1F5F9' }}>
              <span style={{ fontSize: '13px', fontWeight: 800, color: '#0B2D48' }}>
                Mes interlocuteurs ({peopleMeetings.length})
              </span>
              {!isViewerAccount && (
                <button
                  type="button"
                  onClick={openAddPersonModal}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '5px 9px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: '#EBF6FC',
                    color: '#0B2D48',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <UserPlus size={13} color="#0097D7" /> Ajouter
                </button>
              )}
            </div>

            {peopleMeetings.length >= 4 && (
              <div style={{ position: 'relative' }}>
                <Search size={13} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  value={personSearchQuery}
                  onChange={(e) => setPersonSearchQuery(e.target.value)}
                  placeholder="Filtrer une personne…"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '6px 26px 6px 28px',
                    borderRadius: '9px',
                    border: '1px solid #E2E8F0',
                    backgroundColor: '#F8FAFC',
                    fontSize: '12px',
                    color: '#0B2D48',
                  }}
                />
                {personSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setPersonSearchQuery('')}
                    style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', color: '#94A3B8', cursor: 'pointer' }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            )}

            {filteredPeopleMeetings.length === 0 ? (
              <div style={{ padding: '22px 10px', textAlign: 'center', fontSize: '12.5px', color: '#64748B' }}>
                {peopleMeetings.length === 0
                  ? 'Ajoutez les personnes avec qui vous faites des points réguliers.'
                  : 'Aucun interlocuteur trouvé.'}
              </div>
            ) : (
              filteredPeopleMeetings.map((p) => {
                const active = selectedPerson?.id === p.id;
                const counts = personActionCounts.get(p.id) || { open: 0, overdue: 0 };
                const srv = getServiceMeta(p.service);
                const isToday = p.daysUntilNext === 0;
                const isLate = p.daysUntilNext !== null && p.daysUntilNext < 0;
                const isTomorrow = p.daysUntilNext === 1;
                const dateBadgeText = isToday
                  ? "Aujourd'hui"
                  : isLate
                    ? `Dépassé (${Math.abs(p.daysUntilNext!)} j)`
                    : isTomorrow
                      ? 'Demain'
                      : formatWeekdayShortFr(p.prochainPoint);

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPerson(p.id)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 11px',
                      borderRadius: '12px',
                      border: active ? '1.5px solid #0097D7' : '1px solid #F1F5F9',
                      backgroundColor: active ? '#F0F9FF' : '#FFFFFF',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      transition: 'all 0.14s ease',
                    }}
                  >
                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '11px',
                        backgroundColor: getAvatarColor(p.name),
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {getInitials(p.name)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '13.5px',
                          fontWeight: 800,
                          color: '#0B2D48',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {p.name}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '4px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            color: srv.color,
                            backgroundColor: srv.bg,
                            padding: '1.5px 6px',
                            borderRadius: '999px',
                          }}
                        >
                          {srv.shortLabel}
                        </span>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 800,
                            padding: '1.5px 6px',
                            borderRadius: '999px',
                            backgroundColor: isLate
                              ? '#FEF2F2'
                              : isToday
                                ? '#FFF7ED'
                                : '#F1F5F9',
                            color: isLate
                              ? '#B91C1C'
                              : isToday
                                ? '#C2410C'
                                : '#475569',
                            border: isLate
                              ? '1px solid #FECACA'
                              : isToday
                                ? '1px solid #FED7AA'
                                : '1px solid transparent',
                          }}
                        >
                          {isToday ? '🔥 ' : isLate ? '⚠️ ' : '📅 '}
                          {dateBadgeText}
                        </span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px', flexShrink: 0 }}>
                      <span
                        title={`${counts.open} action(s) ouverte(s)`}
                        style={{
                          padding: '2px 7px',
                          borderRadius: '999px',
                          fontSize: '11px',
                          fontWeight: 800,
                          backgroundColor: counts.overdue > 0 ? '#FEF2F2' : '#F1F5F9',
                          color: counts.overdue > 0 ? '#B91C1C' : '#334155',
                        }}
                      >
                        {counts.open}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Colonne droite : Espace de point physique de l'interlocuteur sélectionné */}
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {!selectedPerson ? (
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '16px',
                  border: '1px dashed #CBD5E1',
                  padding: '44px 20px',
                  textAlign: 'center',
                  color: '#64748B',
                }}
              >
                Sélectionnez ou ajoutez une personne à gauche pour préparer votre point.
              </div>
            ) : (
              <>
                {/* Carte Cockpit du Point (date, fréquence, validation, notes + PDF) */}
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '16px',
                    border: '1px solid #E2E8F0',
                    padding: '16px 18px',
                    boxShadow: '0 2px 10px rgba(11, 45, 72, 0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                  }}
                >
                  {/* En-tête de la personne */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div
                        style={{
                          width: '44px',
                          height: '44px',
                          borderRadius: '13px',
                          backgroundColor: getAvatarColor(selectedPerson.name),
                          color: '#FFFFFF',
                          fontSize: '15px',
                          fontWeight: 900,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {getInitials(selectedPerson.name)}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 900, color: '#0B2D48' }}>
                            {selectedPerson.name}
                          </h2>
                          <span
                            style={{
                              padding: '2px 9px',
                              borderRadius: '999px',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              backgroundColor: getServiceMeta(selectedPerson.service).bg,
                              color: getServiceMeta(selectedPerson.service).color,
                              border: `1px solid ${getServiceMeta(selectedPerson.service).border}`,
                            }}
                          >
                            {getServiceMeta(selectedPerson.service).emoji} {selectedPerson.service}
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                          {selectedPerson.dernierPoint
                            ? `Dernier point effectué le ${formatShortFrDate(selectedPerson.dernierPoint)}`
                            : 'Aucun point encore clôturé'}
                        </div>
                      </div>
                    </div>

                    {!isViewerAccount && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => openEditPersonModal(selectedPerson)}
                          title="Modifier ou archiver cet interlocuteur"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '8px 11px',
                            borderRadius: '10px',
                            border: '1px solid #CBD5E1',
                            backgroundColor: '#F8FAFC',
                            color: '#0B2D48',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Pencil size={13} color="#0097D7" /> Modifier
                        </button>
                        <button
                          type="button"
                          disabled={savingPersonMeta}
                          onClick={() => void handleCompleteOneOnOne(selectedPerson)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 14px',
                            borderRadius: '10px',
                            border: 'none',
                            backgroundColor: '#059669',
                            color: '#FFFFFF',
                            fontSize: '12.5px',
                            fontWeight: 800,
                            cursor: savingPersonMeta ? 'wait' : 'pointer',
                            boxShadow: '0 4px 10px rgba(5, 150, 105, 0.25)',
                          }}
                        >
                          <CalendarCheck2 size={15} /> Clôturer le point d’aujourd’hui
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Planification du prochain point (éditable en 1 clic) */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        📅 Prochain point prévu
                      </div>
                      <input
                        type="date"
                        disabled={isViewerAccount || savingPersonMeta}
                        value={selectedPerson.prochainPoint}
                        onChange={(e) =>
                          void handleSavePersonPatch(
                            selectedPerson,
                            { prochainPoint: e.target.value },
                            `Prochain point fixé au ${formatShortFrDate(e.target.value)}`
                          )
                        }
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '7px 10px',
                          borderRadius: '9px',
                          border: selectedPerson.isMeetingDue ? '1.5px solid #F59E0B' : '1px solid #CBD5E1',
                          backgroundColor: '#FFFFFF',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          color: '#0B2D48',
                        }}
                      />
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        🔁 Rythme des points
                      </div>
                      <FacilitySelect
                        value={
                          ONE_ON_ONE_FREQUENCIES.find((f) =>
                            normStr(selectedPerson.frequence).includes(normStr(f).slice(0, 5))
                          ) || 'Hebdomadaire'
                        }
                        options={frequencySelectOptions}
                        disabled={isViewerAccount || savingPersonMeta}
                        compact
                        minWidth="100%"
                        onChange={(val) =>
                          void handleSavePersonPatch(
                            selectedPerson,
                            { frequence: val },
                            `Rythme mis à jour : ${val}`
                          )
                        }
                      />
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        📎 Docs du point ({selectedPerson.attachments.length})
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <input
                          ref={personFileInputRef}
                          type="file"
                          multiple
                          accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.doc,.docx"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            void handlePersonFilePick(e.target.files);
                            e.target.value = '';
                          }}
                        />
                        {!isViewerAccount && (
                          <button
                            type="button"
                            disabled={uploadingPersonFile}
                            onClick={() => personFileInputRef.current?.click()}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '7px 10px',
                              borderRadius: '9px',
                              border: '1px dashed #0097D7',
                              backgroundColor: '#F0F9FF',
                              color: '#0369A1',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <Upload size={13} />
                            {uploadingPersonFile ? 'Envoi…' : 'Joindre PDF'}
                          </button>
                        )}
                        {selectedPerson.attachments.map((att) => (
                          <a
                            key={att.id}
                            href={att.url || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '5px 8px',
                              borderRadius: '8px',
                              backgroundColor: '#ECFDF5',
                              color: '#047857',
                              border: '1px solid #A7F3D0',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              textDecoration: 'none',
                              maxWidth: '150px',
                            }}
                          >
                            <FileText size={12} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {att.name}
                            </span>
                          </a>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Bloc-notes persistant avec sauvegarde automatique ! */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#0B2D48' }}>
                        📝 Ce que j’ai noté pour ce point
                      </span>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        {notesSaveStatus === 'saving' && (
                          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0097D7' }}>
                            Enregistrement auto…
                          </span>
                        )}
                        {notesSaveStatus === 'saved' && !personNotesDirty && (
                          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#059669', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <Check size={12} /> Enregistré sur Monday
                          </span>
                        )}
                        {personNotesDirty && !isViewerAccount && notesSaveStatus !== 'saving' && (
                          <button
                            type="button"
                            disabled={savingPersonMeta}
                            onClick={() => void flushPersonNotes(selectedPerson, personNotesDraft)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '4px 9px',
                              borderRadius: '8px',
                              border: 'none',
                              backgroundColor: '#0B2D48',
                              color: '#FFFFFF',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <Save size={11} /> Enregistrer
                          </button>
                        )}
                      </div>
                    </div>
                    <textarea
                      rows={3}
                      disabled={isViewerAccount}
                      value={personNotesDraft}
                      onChange={(e) => handlePersonNotesChange(e.target.value)}
                      onBlur={() => {
                        if (notesDebounceRef.current) {
                          window.clearTimeout(notesDebounceRef.current);
                          notesDebounceRef.current = null;
                        }
                        void flushPersonNotes(selectedPerson, personNotesDraft);
                      }}
                      placeholder={`Notez vos sujets à aborder avec ${selectedPerson.name} (sauvegarde automatique sur Monday)…`}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '10px 12px',
                        borderRadius: '11px',
                        border: personNotesDirty ? '1.5px solid #0097D7' : '1px solid #E2E8F0',
                        backgroundColor: '#FCFDFE',
                        fontSize: '13px',
                        color: '#1E293B',
                        lineHeight: 1.5,
                        resize: 'vertical',
                        fontFamily: 'inherit',
                      }}
                    />

                    {/* Historique pliable des points précédents */}
                    {selectedPerson.updates.length > 0 && (
                      <div style={{ marginTop: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setShowPersonHistory((v) => !v)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            border: 'none',
                            background: 'transparent',
                            color: '#0369A1',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          {showPersonHistory ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          Historique des anciens points ({selectedPerson.updates.length})
                        </button>
                        {showPersonHistory && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px', maxHeight: '200px', overflowY: 'auto' }}>
                            {selectedPerson.updates.map((u) => (
                              <div
                                key={u.id}
                                style={{
                                  padding: '8px 11px',
                                  borderRadius: '9px',
                                  backgroundColor: '#F8FAFC',
                                  border: '1px solid #E2E8F0',
                                  fontSize: '12px',
                                  color: '#334155',
                                  whiteSpace: 'pre-wrap',
                                }}
                              >
                                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '3px' }}>
                                  {u.creatorName} · {formatDateTimeFr(u.createdAt)}
                                </div>
                                {u.textBody}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* ⚡ Barre d'ajout express d'action pour cette personne (1 ligne, zéro modale!) */}
                {!isViewerAccount && (
                  <div
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '14px',
                      border: '1.5px solid #BAE6FD',
                      padding: '10px 12px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '8px',
                      boxShadow: '0 3px 10px rgba(0, 151, 215, 0.08)',
                    }}
                  >
                    <Sparkles size={16} color="#0097D7" style={{ flexShrink: 0 }} />
                    <input
                      type="text"
                      value={quickTitle}
                      onChange={(e) => setQuickTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleQuickAdd(selectedPerson);
                        }
                      }}
                      placeholder={`Ajout rapide pour ${selectedPerson.name} (Entrée pour créer)…`}
                      style={{
                        flex: '1 1 220px',
                        minWidth: '170px',
                        border: 'none',
                        outline: 'none',
                        fontSize: '13.5px',
                        fontWeight: 600,
                        color: '#0B2D48',
                        backgroundColor: 'transparent',
                      }}
                    />
                    <input
                      type="date"
                      value={quickDue}
                      onChange={(e) => setQuickDue(e.target.value)}
                      title="Échéance (optionnelle)"
                      style={{
                        padding: '6px 9px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        fontSize: '12px',
                        color: '#334155',
                      }}
                    />
                    <button
                      type="button"
                      disabled={quickSubmitting || !quickTitle.trim()}
                      onClick={() => void handleQuickAdd(selectedPerson)}
                      style={{
                        padding: '7px 13px',
                        borderRadius: '9px',
                        border: 'none',
                        backgroundColor: quickSubmitting || !quickTitle.trim() ? '#94A3B8' : '#0B2D48',
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        cursor: quickSubmitting || !quickTitle.trim() ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {quickSubmitting ? '…' : '+ Ajouter'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openCreateModal({
                          person: selectedPerson,
                          title: quickTitle,
                          echeance: quickDue,
                        })
                      }
                      title="Ouvrir avec PDF, description & multi-personnes"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '7px 10px',
                        borderRadius: '9px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        color: '#0B2D48',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <Paperclip size={13} color="#0097D7" /> + PDF / Détails
                    </button>
                  </div>
                )}

                {/* Liste des actions de cette personne */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
                    <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#0B2D48' }}>
                      Actions de {selectedPerson.name} ({selectedPersonActions.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setPersonShowDone((v) => !v)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#0097D7',
                        cursor: 'pointer',
                      }}
                    >
                      {personShowDone ? 'Masquer les terminées' : 'Afficher aussi les terminées'}
                    </button>
                  </div>

                  {selectedPersonActions.length === 0 ? (
                    <div
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '14px',
                        border: '1px dashed #CBD5E1',
                        padding: '28px 16px',
                        textAlign: 'center',
                        fontSize: '13px',
                        color: '#64748B',
                      }}
                    >
                      Aucune action {personShowDone ? '' : 'ouverte '}pour {selectedPerson.name}. Utilisez la barre ci-dessus pour en ajouter une en 2 secondes !
                    </div>
                  ) : (
                    selectedPersonActions.map((it) => renderActionRow(it, false))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* ONGLETS 2 & 3 : TOUTES LES ACTIONS / PAR SERVICE                    */}
      {/* =================================================================== */}
      {activeTab !== 'one_on_one' && (
        <>
          {/* Pilules Services (100% dynamiques depuis Monday!) + Recherche & Filtres */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '11px 13px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setSelectedService('ALL')}
                style={{
                  padding: '6px 12px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  border: selectedService === 'ALL' ? '1.5px solid #0B2D48' : '1px solid #CBD5E1',
                  backgroundColor: selectedService === 'ALL' ? '#0B2D48' : '#F8FAFC',
                  color: selectedService === 'ALL' ? '#FFFFFF' : '#334155',
                }}
              >
                Tous ({kpis.active})
              </button>

              {availableServices.map((srv) => {
                const st = serviceStats.get(normStr(srv.value)) || { open: 0, overdue: 0, total: 0 };
                const active = normStr(selectedService) === normStr(srv.value);
                return (
                  <button
                    key={srv.value}
                    type="button"
                    onClick={() => setSelectedService(active ? 'ALL' : srv.value)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: active ? `1.5px solid ${srv.color}` : '1px solid #E2E8F0',
                      backgroundColor: active ? srv.bg : '#FFFFFF',
                      color: active ? srv.color : '#334155',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <span>{srv.emoji}</span>
                    <span>{srv.shortLabel}</span>
                    <span
                      style={{
                        padding: '0.5px 6px',
                        borderRadius: '999px',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        backgroundColor: active ? srv.color : '#F1F5F9',
                        color: active ? '#FFFFFF' : '#475569',
                      }}
                    >
                      {st.open}
                    </span>
                    {st.overdue > 0 && (
                      <span
                        style={{
                          width: '7px',
                          height: '7px',
                          borderRadius: '50%',
                          backgroundColor: '#DC2626',
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', paddingTop: '8px', borderTop: '1px solid #F1F5F9' }}>
              <div style={{ position: 'relative', flex: '1 1 210px', minWidth: '180px' }}>
                <Search
                  size={14}
                  color="#64748B"
                  style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher une action, personne, PDF…"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '7px 28px 7px 31px',
                    borderRadius: '9px',
                    border: '1px solid #CBD5E1',
                    fontSize: '12.5px',
                    color: '#0B2D48',
                    backgroundColor: '#F8FAFC',
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    style={{
                      position: 'absolute',
                      right: '7px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      color: '#64748B',
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <FacilitySelect
                value={ownerFilter}
                options={ownerOptions}
                onChange={setOwnerFilter}
                searchable
                compact
                minWidth="170px"
                icon={<Users size={13} color="#0097D7" />}
              />

              <FacilitySelect
                value={kpiFilter !== 'none' ? 'all' : statusFilter}
                options={statusFilterOptions}
                onChange={(val) => {
                  setKpiFilter('none');
                  setStatusFilter(val as StatusFilterMode);
                }}
                compact
                minWidth="148px"
                icon={<Filter size={13} color="#0097D7" />}
              />

              <FacilitySelect
                value={priorityFilter}
                options={priorityFilterOptions}
                onChange={setPriorityFilter}
                compact
                minWidth="138px"
              />

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#475569',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Réinitialiser
                </button>
              )}
            </div>
          </div>

          {/* ⚡ Barre d'ajout express globale (1 ligne) */}
          {!isViewerAccount && (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '13px',
                border: '1.5px solid #BAE6FD',
                padding: '9px 12px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Plus size={16} color="#0097D7" />
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleQuickAdd();
                  }
                }}
                placeholder="Ajout rapide d'une action (Entrée pour créer)…"
                style={{
                  flex: '1 1 220px',
                  minWidth: '170px',
                  border: 'none',
                  outline: 'none',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  color: '#0B2D48',
                  backgroundColor: 'transparent',
                }}
              />
              <FacilitySelect
                value={quickOwnerKey}
                options={quickOwnerOptions}
                searchable
                onChange={(val) => {
                  setQuickOwnerKey(val);
                  if (val.startsWith('p:')) {
                    const fp = peopleMeetings.find((p) => p.id === val.slice(2));
                    if (fp && selectedService === 'ALL') setQuickService(fp.service);
                  }
                }}
                compact
                minWidth="165px"
                icon={<Users size={13} color="#0097D7" />}
              />
              {selectedService === 'ALL' && (
                <FacilitySelect
                  value={quickService}
                  options={serviceSelectOptions}
                  onChange={setQuickService}
                  compact
                  minWidth="150px"
                />
              )}
              <input
                type="date"
                value={quickDue}
                onChange={(e) => setQuickDue(e.target.value)}
                style={{
                  padding: '6px 9px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '12px',
                  color: '#334155',
                }}
              />
              <button
                type="button"
                disabled={quickSubmitting || !quickTitle.trim()}
                onClick={() => void handleQuickAdd()}
                style={{
                  padding: '7px 13px',
                  borderRadius: '9px',
                  border: 'none',
                  backgroundColor: quickSubmitting || !quickTitle.trim() ? '#94A3B8' : '#0B2D48',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: quickSubmitting || !quickTitle.trim() ? 'not-allowed' : 'pointer',
                }}
              >
                Ajouter
              </button>
            </div>
          )}

          {/* Contenu Actions ou Par Service */}
          {filteredItems.length === 0 ? (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '14px',
                border: '1px dashed #CBD5E1',
                padding: '38px 20px',
                textAlign: 'center',
                color: '#64748B',
              }}
            >
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                Aucune action dans cette vue
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  style={{
                    padding: '7px 13px',
                    borderRadius: '9px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#F8FAFC',
                    color: '#0B2D48',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Réinitialiser les filtres
                </button>
              )}
            </div>
          ) : activeTab === 'actions' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {filteredItems.map((it) => renderActionRow(it, false))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {groupedByService.map(({ meta, items, overdueCount }) => (
                <div
                  key={meta.value}
                  style={{
                    backgroundColor: '#F8FAFC',
                    borderRadius: '15px',
                    border: `1px solid ${meta.border}`,
                    padding: '12px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      marginBottom: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '16px' }}>{meta.emoji}</span>
                      <span style={{ fontSize: '15px', fontWeight: 900, color: meta.color }}>
                        {meta.value}
                      </span>
                      <span
                        style={{
                          padding: '1.5px 8px',
                          borderRadius: '999px',
                          fontSize: '11px',
                          fontWeight: 800,
                          backgroundColor: '#FFFFFF',
                          color: meta.color,
                          border: `1px solid ${meta.border}`,
                        }}
                      >
                        {items.length}
                      </span>
                      {overdueCount > 0 && (
                        <span
                          style={{
                            padding: '1.5px 8px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 800,
                            backgroundColor: '#FEF2F2',
                            color: '#B91C1C',
                            border: '1px solid #FECACA',
                          }}
                        >
                          🔴 {overdueCount} en retard
                        </span>
                      )}
                    </div>
                    {!isViewerAccount && (
                      <button
                        type="button"
                        onClick={() => openCreateModal({ service: meta.value })}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: meta.color,
                          color: '#FFFFFF',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Plus size={13} /> Ajouter
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {items.map((it) => renderActionRow(it, true))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Pied de page discret */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '8px 12px',
          borderRadius: '10px',
          backgroundColor: '#F8FAFC',
          border: '1px solid #E2E8F0',
          fontSize: '11.5px',
          color: '#64748B',
        }}
      >
        <span>
          👥 <strong>{boardSubscribers.length}</strong> abonné{boardSubscribers.length > 1 ? 's' : ''} au tableau Monday ·{' '}
          Les nouveaux services ajoutés sur Monday ou ici se synchronisent automatiquement.
        </span>
        {isViewerAccount && (
          <span style={{ color: '#B45309', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <ShieldAlert size={13} /> Mode observateur (lecture seule)
          </span>
        )}
      </div>

      {/* =================================================================== */}
      {/* MODALE 1 : AJOUTER UN INTERLOCUTEUR 1-TO-1                          */}
      {/* =================================================================== */}
      {addPersonOpen && (
        <div
          onClick={() => setAddPersonOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(11, 45, 72, 0.5)',
            backdropFilter: 'blur(3px)',
            zIndex: 9910,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              width: '100%',
              maxWidth: '460px',
              overflow: 'hidden',
              boxShadow: '0 22px 54px rgba(11, 45, 72, 0.25)',
            }}
          >
            <div
              style={{
                background: 'linear-gradient(135deg, #0B2D48 0%, #154C79 100%)',
                color: '#FFFFFF',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ fontSize: '15.5px', fontWeight: 800 }}>
                {editingPerson
                  ? `Modifier — ${editingPerson.name}`
                  : 'Ajouter une personne à mes points 1-to-1'}
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddPersonOpen(false);
                  setEditingPerson(null);
                  setConfirmArchivePerson(false);
                }}
                style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreatePerson} style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '4px' }}>
                  Choisir un compte Monday (optionnel)
                </label>
                <FacilitySelect
                  value={newPersonMondayId}
                  options={mondayUserSelectOptions}
                  searchable
                  minWidth="100%"
                  onChange={(uid) => {
                    setNewPersonMondayId(uid);
                    const found = assignableUsers.find((u) => u.id === uid);
                    if (found && !newPersonName.trim()) setNewPersonName(found.name);
                  }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '4px' }}>
                  Nom affiché *
                </label>
                <input
                  type="text"
                  required
                  value={newPersonName}
                  onChange={(e) => setNewPersonName(e.target.value)}
                  placeholder="Ex : Natacha THOMAS, Christophe…"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '9px 11px',
                    borderRadius: '10px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0B2D48',
                  }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48' }}>
                      Service
                    </label>
                    {!addingPersonCustomService && (
                      <button
                        type="button"
                        onClick={() => setAddingPersonCustomService(true)}
                        style={{ border: 'none', background: 'transparent', color: '#0097D7', fontSize: '11px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                      >
                        + Nouveau
                      </button>
                    )}
                  </div>
                  <FacilitySelect
                    value={newPersonService}
                    options={serviceSelectOptions}
                    minWidth="100%"
                    onChange={setNewPersonService}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '4px' }}>
                    Rythme
                  </label>
                  <FacilitySelect
                    value={newPersonFreq}
                    options={frequencySelectOptions}
                    minWidth="100%"
                    onChange={setNewPersonFreq}
                  />
                </div>
              </div>
              {addingPersonCustomService && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    value={personCustomServiceInput}
                    onChange={(e) => setPersonCustomServiceInput(e.target.value)}
                    placeholder="Nouveau service (ex : QHSE, Commercial…)"
                    style={{ flex: 1, padding: '7px 10px', borderRadius: '8px', border: '1.5px solid #0097D7', fontSize: '12.5px', color: '#0B2D48' }}
                  />
                  <button
                    type="button"
                    onClick={handleCreatePersonCustomService}
                    style={{ padding: '7px 11px', borderRadius: '8px', border: 'none', backgroundColor: '#0097D7', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    OK
                  </button>
                </div>
              )}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '4px' }}>
                  Date du prochain point
                </label>
                <input
                  type="date"
                  value={newPersonNextDate}
                  onChange={(e) => setNewPersonNextDate(e.target.value)}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0B2D48',
                  }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '6px', flexWrap: 'wrap' }}>
                <div>
                  {editingPerson &&
                    (confirmArchivePerson ? (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#B91C1C' }}>Archiver ?</span>
                        <button
                          type="button"
                          disabled={creatingPerson}
                          onClick={() => void handleArchivePerson()}
                          style={{ padding: '5px 9px', borderRadius: '7px', border: 'none', backgroundColor: '#DC2626', color: '#FFFFFF', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Oui
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmArchivePerson(false)}
                          style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '11.5px', cursor: 'pointer' }}
                        >
                          Non
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmArchivePerson(true)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #FECACA', backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        <Archive size={13} /> Archiver
                      </button>
                    ))}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setAddPersonOpen(false);
                      setEditingPerson(null);
                      setConfirmArchivePerson(false);
                    }}
                    style={{
                      padding: '8px 13px',
                      borderRadius: '9px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      color: '#475569',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={creatingPerson}
                    style={{
                      padding: '8px 16px',
                      borderRadius: '9px',
                      border: 'none',
                      backgroundColor: '#0B2D48',
                      color: '#FFFFFF',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: creatingPerson ? 'wait' : 'pointer',
                    }}
                  >
                    {creatingPerson ? 'Enregistrement…' : editingPerson ? 'Enregistrer' : 'Ajouter'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODALE 2 : CRÉER / ÉDITER UNE ACTION (ÉPURÉE, MULTI-PERSONNES, PDF) */}
      {/* =================================================================== */}
      {modalOpen && (
        <div
          onClick={closeModal}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(11, 45, 72, 0.52)',
            backdropFilter: 'blur(3px)',
            zIndex: 9900,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '14px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '20px',
              width: '100%',
              maxWidth: editingItem ? '940px' : '600px',
              maxHeight: '92vh',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 24px 60px rgba(11, 45, 72, 0.28)',
            }}
          >
            {/* Header épuré */}
            <div
              style={{
                background: 'linear-gradient(135deg, #0B2D48 0%, #154C79 100%)',
                color: '#FFFFFF',
                padding: '14px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#7DD3FC', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {editingItem ? `Fiche Action · ${editingItem.service}` : 'Nouvelle action'}
                </div>
                <div style={{ fontSize: '16.5px', fontWeight: 800, marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {editingItem ? editingItem.name : 'Ajouter une action en quelques secondes'}
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '9px',
                  border: '1px solid rgba(255,255,255,0.22)',
                  backgroundColor: 'rgba(255,255,255,0.1)',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <X size={17} />
              </button>
            </div>

            {/* Corps */}
            <div
              style={{
                overflowY: 'auto',
                padding: '18px 20px',
                display: 'grid',
                gridTemplateColumns: editingItem ? 'repeat(auto-fit, minmax(310px, 1fr))' : '1fr',
                gap: '18px',
              }}
            >
              <form
                id="plan-action-form"
                onSubmit={handleSubmitModal}
                style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                {/* 1. Titre */}
                <div>
                  <input
                    type="text"
                    required
                    autoFocus={!editingItem}
                    disabled={isViewerAccount}
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    placeholder="Quelle est l’action à mener ? *"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '10px 13px',
                      borderRadius: '11px',
                      border: '1.5px solid #CBD5E1',
                      fontSize: '14.5px',
                      fontWeight: 700,
                      color: '#0B2D48',
                    }}
                  />
                </div>

                {/* 2. Personne(s) concernée(s) — UN SEUL sélecteur multi-avatars style Monday ! */}
                <div style={{ position: 'relative' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>
                    Personne(s) concernée(s) — multi-sélection synchronisée Monday
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 9px',
                      borderRadius: '11px',
                      border: peoplePickerOpen ? '1.5px solid #0097D7' : '1.5px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      minHeight: '40px',
                    }}
                    onClick={() => !isViewerAccount && setPeoplePickerOpen(true)}
                  >
                    {selectedPeople.map((p, idx) => (
                      <span
                        key={`${p.id || p.name}_${idx}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '3px 8px 3px 4px',
                          borderRadius: '999px',
                          backgroundColor: '#EBF6FC',
                          border: '1px solid #BAE6FD',
                          color: '#0B2D48',
                          fontSize: '12px',
                          fontWeight: 700,
                        }}
                      >
                        <span
                          style={{
                            width: '19px',
                            height: '19px',
                            borderRadius: '50%',
                            backgroundColor: getAvatarColor(p.name),
                            color: '#FFFFFF',
                            fontSize: '9px',
                            fontWeight: 800,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {getInitials(p.name)}
                        </span>
                        <span>{p.name}</span>
                        {!isViewerAccount && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removePersonChip(idx);
                            }}
                            style={{ border: 'none', background: 'transparent', color: '#64748B', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </span>
                    ))}
                    {!isViewerAccount && (
                      <input
                        type="text"
                        value={peopleSearch}
                        onFocus={() => setPeoplePickerOpen(true)}
                        onChange={(e) => {
                          setPeopleSearch(e.target.value);
                          setPeoplePickerOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && peopleSearch.trim()) {
                            e.preventDefault();
                            const firstMatch = filteredDirectoryForPicker[0];
                            if (firstMatch && normStr(firstMatch.name).includes(normStr(peopleSearch))) {
                              addPersonChip({ id: firstMatch.id, name: firstMatch.name });
                            } else {
                              addPersonChip({ name: peopleSearch.trim() });
                            }
                          }
                        }}
                        placeholder={selectedPeople.length ? '+ Ajouter quelqu’un…' : 'Choisir ou taper un nom…'}
                        style={{
                          flex: '1 1 130px',
                          border: 'none',
                          outline: 'none',
                          fontSize: '12.5px',
                          color: '#0B2D48',
                          minWidth: '110px',
                        }}
                      />
                    )}
                  </div>

                  {/* Liste déroulante cliquable des collaborateurs Monday */}
                  {peoplePickerOpen && !isViewerAccount && (
                    <div
                      style={{
                        marginTop: '4px',
                        borderRadius: '11px',
                        border: '1px solid #BAE6FD',
                        backgroundColor: '#FFFFFF',
                        boxShadow: '0 10px 26px rgba(11, 45, 72, 0.14)',
                        maxHeight: '165px',
                        overflowY: 'auto',
                        padding: '5px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '3px 7px 5px', fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>
                        <span>Comptes Monday (cliquez pour ajouter)</span>
                        <button
                          type="button"
                          onClick={() => setPeoplePickerOpen(false)}
                          style={{ border: 'none', background: 'transparent', color: '#0097D7', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}
                        >
                          Fermer
                        </button>
                      </div>
                      {filteredDirectoryForPicker.slice(0, 12).map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => addPersonChip({ id: u.id, name: u.name })}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '6px 8px',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: 'transparent',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12.5px', fontWeight: 700, color: '#0B2D48' }}>
                            <span
                              style={{
                                width: '22px',
                                height: '22px',
                                borderRadius: '50%',
                                backgroundColor: getAvatarColor(u.name),
                                color: '#FFFFFF',
                                fontSize: '10px',
                                fontWeight: 800,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {getInitials(u.name)}
                            </span>
                            {u.name}
                          </span>
                          {subscriberIdsSet.has(u.id) && (
                            <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', backgroundColor: '#ECFDF5', color: '#047857' }}>
                              Abonné
                            </span>
                          )}
                        </button>
                      ))}
                      {peopleSearch.trim() && (
                        <button
                          type="button"
                          onClick={() => addPersonChip({ name: peopleSearch.trim() })}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '7px 8px',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: '#F0F9FF',
                            color: '#0369A1',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            marginTop: '3px',
                          }}
                        >
                          + Ajouter « {peopleSearch.trim()} » (nom libre)
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* 3. Service (pilules cliquables 1 clic + création à la volée!) */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
                    <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569' }}>
                      Service concerné
                    </label>
                    {!isViewerAccount && !addingCustomService && (
                      <button
                        type="button"
                        onClick={() => setAddingCustomService(true)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#0097D7',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        + Nouveau service
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {availableServices.map((srv) => {
                      const active = normStr(draft.service) === normStr(srv.value);
                      return (
                        <button
                          key={srv.value}
                          type="button"
                          disabled={isViewerAccount}
                          onClick={() => setDraft((d) => ({ ...d, service: srv.value }))}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '999px',
                            fontSize: '12px',
                            fontWeight: active ? 800 : 600,
                            cursor: isViewerAccount ? 'not-allowed' : 'pointer',
                            border: active ? `1.5px solid ${srv.color}` : '1px solid #E2E8F0',
                            backgroundColor: active ? srv.bg : '#FFFFFF',
                            color: active ? srv.color : '#475569',
                          }}
                        >
                          {srv.emoji} {srv.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  {addingCustomService && (
                    <div style={{ display: 'flex', gap: '6px', marginTop: '7px' }}>
                      <input
                        type="text"
                        value={customServiceInput}
                        onChange={(e) => setCustomServiceInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateCustomService();
                          }
                        }}
                        placeholder="Ex : QHSE, Commercial, Comptabilité…"
                        style={{
                          flex: 1,
                          padding: '6px 10px',
                          borderRadius: '8px',
                          border: '1.5px solid #0097D7',
                          fontSize: '12.5px',
                          color: '#0B2D48',
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleCreateCustomService}
                        style={{
                          padding: '6px 11px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: '#0097D7',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Ajouter
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingCustomService(false)}
                        style={{
                          padding: '6px 8px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          backgroundColor: '#FFFFFF',
                          color: '#64748B',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  )}
                </div>

                {/* 4. Échéance (+ raccourcis 1 clic) & Priorité (pilules) */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569' }}>Échéance</label>
                      {!isViewerAccount && (
                        <div style={{ display: 'inline-flex', gap: '4px' }}>
                          {[
                            { lbl: 'Demain', d: 1 },
                            { lbl: '+7 j', d: 7 },
                            { lbl: '+15 j', d: 15 },
                          ].map((q) => (
                            <button
                              key={q.lbl}
                              type="button"
                              onClick={() => setDraft((d) => ({ ...d, echeance: addDaysLocalIso(q.d) }))}
                              style={{
                                padding: '1px 6px',
                                borderRadius: '6px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#F8FAFC',
                                color: '#0B2D48',
                                fontSize: '10.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {q.lbl}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <input
                      type="date"
                      disabled={isViewerAccount}
                      value={draft.echeance}
                      onChange={(e) => setDraft((d) => ({ ...d, echeance: e.target.value }))}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: '1.5px solid #CBD5E1',
                        fontSize: '12.5px',
                        color: '#0B2D48',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>
                      Priorité
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
                      {PLAN_ACTION_PRIORITIES.map((pr) => {
                        const active = draft.priorite === pr.value;
                        return (
                          <button
                            key={pr.value}
                            type="button"
                            disabled={isViewerAccount}
                            onClick={() => setDraft((d) => ({ ...d, priorite: pr.value as PlanActionPriority }))}
                            style={{
                              padding: '8px 4px',
                              borderRadius: '9px',
                              fontSize: '11.5px',
                              fontWeight: active ? 800 : 600,
                              cursor: isViewerAccount ? 'not-allowed' : 'pointer',
                              border: active ? `1.5px solid ${pr.color}` : '1px solid #E2E8F0',
                              backgroundColor: active ? pr.bg : '#FFFFFF',
                              color: active ? pr.color : '#64748B',
                            }}
                          >
                            {pr.value}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 5. Description / Notes */}
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>
                    Description / Contexte
                  </label>
                  <textarea
                    rows={3}
                    disabled={isViewerAccount}
                    value={draft.avancement}
                    onChange={(e) => setDraft((d) => ({ ...d, avancement: e.target.value }))}
                    placeholder="Détails, décisions prises, point de blocage…"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '9px 11px',
                      borderRadius: '10px',
                      border: '1.5px solid #CBD5E1',
                      fontSize: '13px',
                      color: '#0B2D48',
                      resize: 'vertical',
                      fontFamily: 'inherit',
                    }}
                  />
                </div>

                {/* 6. Pièces jointes PDF / Fichiers (synchronisé colonne file_mma2qth9 Monday!) */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
                    <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569' }}>
                      📎 Pièces jointes (PDF, devis, photos, Excel)
                    </label>
                    {!isViewerAccount && (
                      <button
                        type="button"
                        disabled={uploadingModalFile}
                        onClick={() => modalFileInputRef.current?.click()}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '4px 10px',
                          borderRadius: '8px',
                          border: '1px dashed #0097D7',
                          backgroundColor: '#F0F9FF',
                          color: '#0369A1',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Upload size={12} />
                        {uploadingModalFile ? 'Envoi sur Monday…' : 'Joindre un fichier'}
                      </button>
                    )}
                    <input
                      ref={modalFileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.doc,.docx"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        void handleModalFilePick(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </div>

                  {/* Fichiers déjà enregistrés sur Monday (mode édition) + en file d'attente (création) */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {editingItem?.attachments.map((att) => (
                      <a
                        key={att.id}
                        href={att.url || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '5px 10px',
                          borderRadius: '9px',
                          backgroundColor: '#ECFDF5',
                          border: '1px solid #A7F3D0',
                          color: '#047857',
                          fontSize: '12px',
                          fontWeight: 700,
                          textDecoration: 'none',
                        }}
                      >
                        <FileText size={13} />
                        <span>{att.name}</span>
                        <ExternalLink size={11} />
                      </a>
                    ))}

                    {queuedFiles.map((f, idx) => (
                      <span
                        key={`${f.name}_${idx}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '5px 9px',
                          borderRadius: '9px',
                          backgroundColor: '#F0F9FF',
                          border: '1px solid #BAE6FD',
                          color: '#0369A1',
                          fontSize: '12px',
                          fontWeight: 700,
                        }}
                      >
                        <Paperclip size={12} />
                        <span>{f.name}</span>
                        <button
                          type="button"
                          onClick={() => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))}
                          style={{ border: 'none', background: 'transparent', color: '#64748B', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}

                    {(!editingItem || editingItem.attachments.length === 0) && queuedFiles.length === 0 && (
                      <span style={{ fontSize: '11.5px', color: '#94A3B8' }}>
                        Aucun fichier joint — cliquez sur « Joindre un fichier » pour ajouter un PDF.
                      </span>
                    )}
                  </div>
                </div>

                {/* 7. Ligne discrète : Statut (en édition) + Confidentiel */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', paddingTop: '4px' }}>
                  {editingItem && (
                    <div style={{ minWidth: '170px' }}>
                      <FacilitySelect
                        value={draft.statut}
                        options={statusSelectOptions}
                        disabled={isViewerAccount}
                        compact
                        minWidth="170px"
                        onChange={(val) => setDraft((d) => ({ ...d, statut: val as PlanActionStatus }))}
                      />
                    </div>
                  )}

                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '7px',
                      padding: '6px 11px',
                      borderRadius: '999px',
                      backgroundColor: draft.confidentiel ? '#FAF5FF' : '#F8FAFC',
                      border: draft.confidentiel ? '1px solid #C084FC' : '1px solid #E2E8F0',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: draft.confidentiel ? '#7E22CE' : '#475569',
                      cursor: isViewerAccount ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      disabled={isViewerAccount}
                      checked={draft.confidentiel}
                      onChange={(e) => setDraft((d) => ({ ...d, confidentiel: e.target.checked }))}
                      style={{ accentColor: '#7E22CE' }}
                    />
                    <Lock size={13} /> Confidentiel (Direction / Pilote)
                  </label>
                </div>
              </form>

              {/* Colonne Historique (mode édition uniquement) */}
              {editingItem && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    backgroundColor: '#F8FAFC',
                    borderRadius: '14px',
                    border: '1px solid #E2E8F0',
                    padding: '13px',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '13.5px', color: '#0B2D48' }}>
                      <History size={15} color="#0097D7" />
                      Historique &amp; commentaires ({editingItem.updates.length})
                    </div>
                    <a
                      href={`${BOARD_PLAN_ACTION_URL}/pulses/${editingItem.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#0097D7', textDecoration: 'none' }}
                    >
                      Monday <ExternalLink size={11} />
                    </a>
                  </div>

                  {!isViewerAccount && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <textarea
                        rows={2}
                        value={newUpdateText}
                        onChange={(e) => setNewUpdateText(e.target.value)}
                        placeholder="Noter une avancée pendant le point (enregistré sur Monday)…"
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '8px 10px',
                          borderRadius: '9px',
                          border: '1.5px solid #CBD5E1',
                          fontSize: '12.5px',
                          color: '#0B2D48',
                          backgroundColor: '#FFFFFF',
                          fontFamily: 'inherit',
                        }}
                      />
                      <button
                        type="button"
                        disabled={sendingUpdate || !newUpdateText.trim()}
                        onClick={() => void handleAddMeetingNote()}
                        style={{
                          alignSelf: 'flex-end',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '6px 11px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: sendingUpdate || !newUpdateText.trim() ? '#94A3B8' : '#0097D7',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: sendingUpdate || !newUpdateText.trim() ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <Send size={12} /> {sendingUpdate ? 'Envoi…' : 'Publier'}
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', maxHeight: '290px', overflowY: 'auto' }}>
                    {editingItem.updates.length === 0 ? (
                      <div style={{ padding: '20px 10px', textAlign: 'center', fontSize: '12px', color: '#64748B', border: '1px dashed #CBD5E1', borderRadius: '9px', backgroundColor: '#FFFFFF' }}>
                        Aucun commentaire pour l’instant.
                      </div>
                    ) : (
                      editingItem.updates.map((u) => (
                        <div key={u.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '9px', border: '1px solid #E2E8F0', padding: '9px 11px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48' }}>{u.creatorName}</span>
                            <span style={{ fontSize: '10.5px', color: '#64748B' }}>{formatDateTimeFr(u.createdAt)}</span>
                          </div>
                          <div style={{ fontSize: '12.5px', color: '#334155', whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>
                            {u.textBody}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Footer modale */}
            <div
              style={{
                padding: '12px 20px',
                borderTop: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div>
                {editingItem && !isViewerAccount && (
                  confirmArchive ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#B91C1C' }}>Archiver ?</span>
                      <button
                        type="button"
                        disabled={submittingModal}
                        onClick={() => void handleArchiveItem()}
                        style={{ padding: '5px 10px', borderRadius: '7px', border: 'none', backgroundColor: '#DC2626', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Oui
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmArchive(false)}
                        style={{ padding: '5px 9px', borderRadius: '7px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', cursor: 'pointer' }}
                      >
                        Non
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmArchive(true)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 10px', borderRadius: '8px', border: '1px solid #FECACA', backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      <Archive size={13} /> Archiver
                    </button>
                  )
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={closeModal}
                  style={{ padding: '8px 13px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Fermer
                </button>
                {!isViewerAccount && (
                  <button
                    type="submit"
                    form="plan-action-form"
                    disabled={submittingModal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 17px',
                      borderRadius: '9px',
                      border: 'none',
                      backgroundColor: '#0B2D48',
                      color: '#FFFFFF',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: submittingModal ? 'wait' : 'pointer',
                    }}
                  >
                    <Check size={15} />
                    {submittingModal ? 'Enregistrement…' : editingItem ? 'Enregistrer' : 'Créer l’action'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
