import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Building2,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  History,
  List,
  Lock,
  Mail,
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
  Target,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import { doesActionMatchSingleName, isValidMondayDate } from '../services/planActionUtils';
import {
  addDaysLocalIso,
  addPlanActionUpdate,
  archivePlanActionItem,
  BOARD_PLAN_ACTION_URL,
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
  isDueBeforeNextPoint,
  isOneOnOneFollowedByUser,
  normStr,
  ONE_ON_ONE_FREQUENCIES,
  OneOnOnePerson,
  PLAN_ACTION_PRIORITIES,
  PLAN_ACTION_STATUSES,
  PlanActionDirectoryUser,
  PlanActionInput,
  PlanActionItem,
  PlanActionPriority,
  PlanActionStatus,
  printPlanActionReport,
  sendPlanActionHubBell,
  sendPlanActionRecapEmail,
  ServiceMeta,
  sortActionsForOneOnOne,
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

type MainTab = 'one_on_one' | 'plan';
type PlanGroupMode = 'list' | 'service';
type KpiQuickFilter = 'none' | 'overdue' | 'in_progress' | 'blocked' | 'done';
type OneOnOneScope = 'all' | 'mine';

interface SelectedPersonChip {
  id?: string;
  name: string;
  photoThumb?: string;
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
  };
}

function PersonAvatar({
  name,
  photoThumb,
  size = 34,
  radius = 10,
}: {
  name: string;
  photoThumb?: string;
  size?: number;
  radius?: number | string;
}) {
  if (photoThumb) {
    return (
      <img
        src={photoThumb}
        alt={name}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: typeof radius === 'number' ? `${radius}px` : radius,
          objectFit: 'cover',
          flexShrink: 0,
          border: '1px solid rgba(11, 45, 72, 0.08)',
        }}
      />
    );
  }
  return (
    <div
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: typeof radius === 'number' ? `${radius}px` : radius,
        backgroundColor: getAvatarColor(name),
        color: '#FFFFFF',
        fontSize: `${Math.max(9, Math.round(size * 0.36))}px`,
        fontWeight: 800,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {getInitials(name)}
    </div>
  );
}

export default function PlanActionHubView({
  monday,
  userId = '',
  userName = '',
  userEmail = '',
  isViewerAccount = false,
}: PlanActionHubViewProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [allItems, setAllItems] = useState<PlanActionItem[]>([]);
  const [peopleMeetings, setPeopleMeetings] = useState<OneOnOnePerson[]>([]);
  const [availableServices, setAvailableServices] = useState<ServiceMeta[]>(CORE_PLAN_ACTION_SERVICES);
  const [boardSubscribers, setBoardSubscribers] = useState<PlanActionDirectoryUser[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<PlanActionDirectoryUser[]>([]);

  // Navigation épurée : 2 onglets seulement !
  const [activeTab, setActiveTab] = useState<MainTab>('one_on_one');
  const [planGroupMode, setPlanGroupMode] = useState<PlanGroupMode>('list');
  const [selectedService, setSelectedService] = useState<string>('ALL');
  const [kpiFilter, setKpiFilter] = useState<KpiQuickFilter>('none');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [planDoneOpen, setPlanDoneOpen] = useState(false);

  // Onglet Points 1-to-1
  const [oneOnOneScope, setOneOnOneScope] = useState<OneOnOneScope>('all');
  const [selectedPersonId, setSelectedPersonId] = useState<string>('');
  const [personSearchQuery, setPersonSearchQuery] = useState<string>('');
  const [personNotesDraft, setPersonNotesDraft] = useState<string>('');
  const [notesSaveStatus, setNotesSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [savingPersonMeta, setSavingPersonMeta] = useState(false);
  const [showPersonHistory, setShowPersonHistory] = useState(false);
  const [personDoneOpen, setPersonDoneOpen] = useState(false);
  const [uploadingPersonFile, setUploadingPersonFile] = useState(false);
  const [personNextDateDraft, setPersonNextDateDraft] = useState('');

  // Ajout express (1 ligne, zéro modale)
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDue, setQuickDue] = useState('');
  const [quickService, setQuickService] = useState('Parc véhicules');
  const [quickOwnerKey, setQuickOwnerKey] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);

  // Modale Personne / Groupe 1-to-1 (Ajout / Modification / Archivage)
  const [addPersonOpen, setAddPersonOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<OneOnOnePerson | null>(null);
  const [newPersonIsGroup, setNewPersonIsGroup] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonMondayId, setNewPersonMondayId] = useState('');
  const [newPersonEmail, setNewPersonEmail] = useState('');
  const [newGroupMembers, setNewGroupMembers] = useState<string[]>([]);
  const [newGroupMemberSearch, setNewGroupMemberSearch] = useState('');
  const [newPersonService, setNewPersonService] = useState('Plannings');
  const [newPersonFreq, setNewPersonFreq] = useState('Hebdomadaire');
  const [newPersonNextDate, setNewPersonNextDate] = useState(() => addDaysLocalIso(7));
  const [addingPersonCustomService, setAddingPersonCustomService] = useState(false);
  const [personCustomServiceInput, setPersonCustomServiceInput] = useState('');
  const [confirmArchivePerson, setConfirmArchivePerson] = useState(false);
  const [confirmDeleteHeaderPersonId, setConfirmDeleteHeaderPersonId] = useState<string | null>(null);
  const [deletingPersonId, setDeletingPersonId] = useState<string | null>(null);
  const [creatingPerson, setCreatingPerson] = useState(false);

  // Filtres & attribution rapide dans un Groupe multi-personnes
  const [groupMemberFilter, setGroupMemberFilter] = useState<string>('ALL');
  const [includeMemberSoloActions, setIncludeMemberSoloActions] = useState(false);
  const [groupQuickAssignees, setGroupQuickAssignees] = useState<string[]>([]);

  // Modale d'envoi du récapitulatif par e-mail (+ notif cloche Hub si abonné)
  const [recapModalOpen, setRecapModalOpen] = useState(false);
  const [recapRecipients, setRecapRecipients] = useState<Array<{ email: string; name: string }>>([]);
  const [recapSearch, setRecapSearch] = useState('');
  const [recapPickerOpen, setRecapPickerOpen] = useState(false);
  const recapPickerRef = useRef<HTMLDivElement | null>(null);
  const peoplePickerRef = useRef<HTMLDivElement | null>(null);
  const [recapIntro, setRecapIntro] = useState('');
  const [recapIncludeNotes, setRecapIncludeNotes] = useState(true);
  const [recapIncludeDone, setRecapIncludeDone] = useState(false);
  const [recapIncludeAttachments, setRecapIncludeAttachments] = useState(true);
  const [recapCopyMe, setRecapCopyMe] = useState(true);
  const [recapSaveCustomEmail, setRecapSaveCustomEmail] = useState(true);
  const [recapSendEmail, setRecapSendEmail] = useState(true);
  const [recapAlsoHubBell, setRecapAlsoHubBell] = useState(true);
  const [sendingRecap, setSendingRecap] = useState(false);
  const [lastClosedRecap, setLastClosedRecap] = useState<{
    personId: string;
    dateFr: string;
    nextDateFr: string;
    donePeriodCount: number;
    doneTotalCount: number;
    doneTitles: string[];
    openCount: number;
    overdueCount: number;
  } | null>(null);

  // États optimistes & archivage rapide sur les cartes
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [justSavedId, setJustSavedId] = useState<string | null>(null);
  const [inlineArchiveId, setInlineArchiveId] = useState<string | null>(null);

  // Modale Création / Édition d'action (épurée, sans Confidentiel)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PlanActionItem | null>(null);
  const [modalPresetNextDate, setModalPresetNextDate] = useState<string>('');
  const [draft, setDraft] = useState<PlanActionInput>(() => emptyDraft(userName));
  const [selectedPeople, setSelectedPeople] = useState<SelectedPersonChip[]>([]);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [peoplePickerOpen, setPeoplePickerOpen] = useState(false);

  useEffect(() => {
    if (!recapPickerOpen && !peoplePickerOpen) return;
    const onDocMouseDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (recapPickerOpen && recapPickerRef.current && target && !recapPickerRef.current.contains(target)) {
        setRecapPickerOpen(false);
      }
      if (peoplePickerOpen && peoplePickerRef.current && target && !peoplePickerRef.current.contains(target)) {
        setPeoplePickerOpen(false);
      }
    };
    const onDocKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (recapPickerOpen) setRecapPickerOpen(false);
        if (peoplePickerOpen) setPeoplePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onDocKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [recapPickerOpen, peoplePickerOpen]);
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
        setErrorMsg(err?.message || "Impossible de charger le Plan d'Action.");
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

  // Annuaire Monday live (abonnés en tête + tous les collaborateurs actifs avec photos)
  const subscriberIdsSet = useMemo(
    () => new Set(boardSubscribers.map((u) => u.id)),
    [boardSubscribers]
  );

  const assignableUsers = useMemo(() => {
    const map = new Map<string, PlanActionDirectoryUser>();
    for (const u of directoryUsers) map.set(u.id, u);
    for (const u of boardSubscribers) {
      if (!map.has(u.id)) map.set(u.id, u);
      else if (u.photoThumb && !map.get(u.id)!.photoThumb) {
        map.set(u.id, { ...map.get(u.id)!, photoThumb: u.photoThumb });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const aSub = subscriberIdsSet.has(a.id) ? 0 : 1;
      const bSub = subscriberIdsSet.has(b.id) ? 0 : 1;
      if (aSub !== bSub) return aSub - bSub;
      return a.name.localeCompare(b.name, 'fr');
    });
  }, [boardSubscribers, directoryUsers, subscriberIdsSet]);

  const photoByNormName = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of assignableUsers) {
      if (!u.photoThumb) continue;
      map.set(normStr(u.name), u.photoThumb);
      if (u.rawMondayName) map.set(normStr(u.rawMondayName), u.photoThumb);
      const first = normStr(u.name).split(/\s+/)[0];
      if (first && first.length >= 4 && !map.has(first)) map.set(first, u.photoThumb);
    }
    return map;
  }, [assignableUsers]);

  const getPhotoForName = useCallback(
    (name: string, ids: string[] = []): string | undefined => {
      for (const id of ids) {
        const u = assignableUsers.find((x) => x.id === id);
        if (u?.photoThumb) return u.photoThumb;
      }
      const n = normStr(name);
      if (photoByNormName.has(n)) return photoByNormName.get(n);
      const first = n.split(/\s+/)[0];
      return first ? photoByNormName.get(first) : undefined;
    },
    [assignableUsers, photoByNormName]
  );

  // Comptage « Mes points » vs « Tous »
  const myOneOnOneCount = useMemo(
    () => peopleMeetings.filter((p) => isOneOnOneFollowedByUser(p, userName)).length,
    [peopleMeetings, userName]
  );

  const filteredPeopleMeetings = useMemo(() => {
    const q = normStr(personSearchQuery);
    return peopleMeetings.filter((p) => {
      if (oneOnOneScope === 'mine' && !isOneOnOneFollowedByUser(p, userName)) return false;
      if (q && !normStr(`${p.name} ${p.service} ${p.frequence}`).includes(q)) return false;
      return true;
    });
  }, [peopleMeetings, oneOnOneScope, userName, personSearchQuery]);

  useEffect(() => {
    if (filteredPeopleMeetings.length === 0) {
      if (selectedPersonId) setSelectedPersonId('');
      return;
    }
    if (!selectedPersonId || !filteredPeopleMeetings.some((p) => p.id === selectedPersonId)) {
      setSelectedPersonId(filteredPeopleMeetings[0].id);
    }
  }, [filteredPeopleMeetings, selectedPersonId]);

  const selectedPerson = useMemo(
    () => peopleMeetings.find((p) => p.id === selectedPersonId) || null,
    [peopleMeetings, selectedPersonId]
  );

  useEffect(() => {
    const baseNotes = selectedPerson?.notes || '';
    setPersonNotesDraft(baseNotes);
    setPersonNextDateDraft(selectedPerson?.prochainPoint || '');
    lastSavedNotesRef.current = baseNotes.trim();
    setNotesSaveStatus('idle');
    setShowPersonHistory(false);
    setPersonDoneOpen(false);
    setGroupMemberFilter('ALL');
    setIncludeMemberSoloActions(false);
    setGroupQuickAssignees([]);
    if (notesDebounceRef.current) {
      window.clearTimeout(notesDebounceRef.current);
      notesDebounceRef.current = null;
    }
  }, [selectedPerson?.id, selectedPerson?.notes, selectedPerson?.prochainPoint]);

  useEffect(() => {
    return () => {
      if (notesDebounceRef.current) window.clearTimeout(notesDebounceRef.current);
    };
  }, []);

  // KPI globaux sobres
  const kpis = useMemo(() => {
    let overdue = 0;
    let inProgress = 0;
    let blocked = 0;
    let done = 0;
    let active = 0;
    for (const it of allItems) {
      if (it.isDone) {
        done++;
      } else {
        active++;
        if (it.isOverdue) overdue++;
        if (it.statut === 'En cours') inProgress++;
        if (it.isBlocked) blocked++;
      }
    }
    return { overdue, inProgress, blocked, done, active };
  }, [allItems]);

  const serviceStats = useMemo(() => {
    const map = new Map<string, { open: number; overdue: number }>();
    for (const s of availableServices) map.set(normStr(s.value), { open: 0, overdue: 0 });
    for (const it of allItems) {
      const k = normStr(it.service);
      const cur = map.get(k) || { open: 0, overdue: 0 };
      if (!it.isDone) cur.open++;
      if (it.isOverdue) cur.overdue++;
      map.set(k, cur);
    }
    return map;
  }, [allItems, availableServices]);

  const filteredDirectoryForPicker = useMemo(() => {
    const q = normStr(peopleSearch);
    const chosenIds = new Set(selectedPeople.map((p) => p.id).filter(Boolean));
    const chosenNames = new Set(selectedPeople.map((p) => normStr(p.name)));
    return assignableUsers.filter((u) => {
      if (chosenIds.has(u.id) || chosenNames.has(normStr(u.name))) return false;
      if (!q) return true;
      return normStr(`${u.name} ${u.email} ${u.title || ''}`).includes(q);
    });
  }, [assignableUsers, peopleSearch, selectedPeople]);

  // Options FacilitySelect
  const ownerOptions: FacilitySelectOption[] = useMemo(() => {
    const set = new Set<string>();
    for (const it of allItems) {
      for (const tok of it.ownerTokens) set.add(tok);
    }
    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
    return [
      { value: 'ALL', label: 'Toutes les personnes' },
      { value: 'MINE', label: '⭐ Mes actions' },
      ...sorted.map((name) => ({ value: name, label: name })),
    ];
  }, [allItems]);

  const statusSelectOptions: FacilitySelectOption[] = useMemo(
    () => PLAN_ACTION_STATUSES.map((s) => ({ value: s.value, label: s.value })),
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
      { value: '', label: 'Nom libre (hors Monday)' },
      ...assignableUsers.map((u) => ({
        value: u.id,
        label: u.name,
        badge: u.title ? u.title.slice(0, 18) : subscriberIdsSet.has(u.id) ? 'Abonné' : undefined,
      })),
    ],
    [assignableUsers, subscriberIdsSet]
  );

  const quickOwnerOptions: FacilitySelectOption[] = useMemo(() => {
    const opts: FacilitySelectOption[] = [{ value: '', label: 'Qui ? (optionnel)' }];
    const seen = new Set<string>();
    for (const p of peopleMeetings) {
      seen.add(normStr(p.name));
      opts.push({ value: `p:${p.id}`, label: p.name, badge: getServiceMeta(p.service).shortLabel });
    }
    for (const u of assignableUsers) {
      if (seen.has(normStr(u.name))) continue;
      seen.add(normStr(u.name));
      opts.push({ value: `u:${u.id}`, label: u.name });
    }
    return opts;
  }, [peopleMeetings, assignableUsers]);

  // Actions filtrées pour l'onglet Plan d'Action (séparées proprement : Ouvertes + Terminées!)
  const { planOpenItems, planDoneItems } = useMemo(() => {
    const q = normStr(searchQuery);
    const myNorm = normStr(userName);
    const myFirst = myNorm.split(/\s+/)[0] || '';

    const matching = allItems.filter((item) => {
      if (selectedService !== 'ALL' && normStr(item.service) !== normStr(selectedService)) {
        return false;
      }
      if (kpiFilter === 'overdue' && !item.isOverdue) return false;
      if (kpiFilter === 'in_progress' && item.statut !== 'En cours') return false;
      if (kpiFilter === 'blocked' && !item.isBlocked) return false;
      if (kpiFilter === 'done' && !item.isDone) return false;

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
          `${item.name} ${item.service} ${item.displayOwner} ${item.avancement} ${item.attachments
            .map((a) => a.name)
            .join(' ')}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return {
      planOpenItems: matching.filter((it) => !it.isDone),
      planDoneItems: matching.filter((it) => it.isDone),
    };
  }, [allItems, selectedService, kpiFilter, ownerFilter, searchQuery, userId, userName]);

  const groupedByService = useMemo(() => {
    const map = new Map<string, { meta: ServiceMeta; items: PlanActionItem[]; overdueCount: number }>();
    for (const s of availableServices) {
      map.set(normStr(s.value), { meta: s, items: [], overdueCount: 0 });
    }
    for (const it of planOpenItems) {
      const k = normStr(it.service);
      if (!map.has(k)) map.set(k, { meta: getServiceMeta(it.service), items: [], overdueCount: 0 });
      const entry = map.get(k)!;
      entry.items.push(it);
      if (it.isOverdue) entry.overdueCount++;
    }
    return Array.from(map.values()).filter((g) => g.items.length > 0);
  }, [planOpenItems, availableServices]);

  // Actions de l'interlocuteur ou du groupe sélectionné (triées en fonction du prochain point ! + bloc Terminées)
  const { personAllGroupActions, personOpenActions, personDoneActions } = useMemo(() => {
    if (!selectedPerson) {
      return {
        personAllGroupActions: [] as PlanActionItem[],
        personOpenActions: [] as PlanActionItem[],
        personDoneActions: [] as PlanActionItem[],
      };
    }
    const baseMatched = allItems.filter((it) =>
      doesActionMatchPerson(it, selectedPerson, {
        includeGroupMembers: selectedPerson.isGroup && includeMemberSoloActions,
      })
    );
    const filteredByMember =
      selectedPerson.isGroup && groupMemberFilter !== 'ALL'
        ? baseMatched.filter((it) =>
            groupMemberFilter === '__GROUP_ONLY__'
              ? doesActionMatchSingleName(it, selectedPerson.name) ||
                !selectedPerson.memberNames.some((m) => doesActionMatchSingleName(it, m))
              : doesActionMatchSingleName(it, groupMemberFilter)
          )
        : baseMatched;
    const open = sortActionsForOneOnOne(
      filteredByMember.filter((it) => !it.isDone),
      selectedPerson.prochainPoint
    );
    const done = filteredByMember.filter((it) => it.isDone);
    return { personAllGroupActions: baseMatched, personOpenActions: open, personDoneActions: done };
  }, [selectedPerson, allItems, includeMemberSoloActions, groupMemberFilter]);

  const personActionCounts = useMemo(() => {
    const map = new Map<string, { open: number; overdue: number }>();
    for (const p of peopleMeetings) {
      let open = 0;
      let overdue = 0;
      for (const it of allItems) {
        if (!doesActionMatchPerson(it, p)) continue;
        if (!it.isDone) open++;
        if (it.isOverdue) overdue++;
      }
      map.set(p.id, { open, overdue });
    }
    return map;
  }, [peopleMeetings, allItems]);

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
      if (preset.person.isGroup) {
        const seedNames =
          groupQuickAssignees.length > 0 ? groupQuickAssignees : [preset.person.name];
        for (const nm of seedNames) {
          const matchedU = assignableUsers.find((u) => normStr(u.name) === normStr(nm));
          initialChips.push({
            id: matchedU?.id,
            name: matchedU?.name || nm,
            photoThumb: matchedU?.photoThumb || getPhotoForName(nm),
          });
        }
      } else {
        const photo = getPhotoForName(preset.person.name, preset.person.personIds);
        if (preset.person.personIds.length > 0) {
          preset.person.personIds.forEach((pid) => {
            const u = assignableUsers.find((x) => x.id === pid);
            initialChips.push({
              id: pid,
              name: u?.name || preset.person!.name,
              photoThumb: u?.photoThumb || photo,
            });
          });
        } else {
          const matchedU = assignableUsers.find((u) => normStr(u.name) === normStr(preset.person!.name));
          initialChips.push({
            id: matchedU?.id,
            name: preset.person.name,
            photoThumb: matchedU?.photoThumb || photo,
          });
        }
      }
    }

    setEditingItem(null);
    setModalPresetNextDate(preset?.person?.prochainPoint || '');
    setDraft({
      ...emptyDraft(userName || 'Direction', srv),
      name: preset?.title || '',
      echeance: preset?.echeance || '',
      groupTag: preset?.person?.isGroup ? preset.person.name : '',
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
      const label = u?.name || item.responsableNames || 'Collaborateur';
      chips.push({ id: rid, name: label, photoThumb: u?.photoThumb });
      usedNames.add(normStr(label));
    });

    item.ownerTokens.forEach((tok) => {
      if (!usedNames.has(normStr(tok))) {
        const u = assignableUsers.find((x) => normStr(x.name) === normStr(tok));
        chips.push({ id: u?.id, name: tok, photoThumb: u?.photoThumb });
        usedNames.add(normStr(tok));
      }
    });

    setEditingItem(item);
    setModalPresetNextDate(activeTab === 'one_on_one' && selectedPerson ? selectedPerson.prochainPoint : '');
    setDraft({
      name: item.name,
      service: item.service,
      statut: item.statut,
      priorite: item.priorite,
      responsableIds: item.responsableIds,
      pilote: item.pilote,
      demandeur: item.demandeur,
      groupTag: item.groupTag,
      echeance: item.echeance,
      avancement: item.avancement,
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
    toast.success(`Service « ${clean} » prêt`);
  };

  const handleModalFilePick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);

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
        toast.success(`${okCount} fichier${okCount > 1 ? 's' : ''} joint${okCount > 1 ? 's' : ''}`);
      }
      setUploadingModalFile(false);
      return;
    }

    setQueuedFiles((prev) => [...prev, ...picked]);
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewerAccount) return;
    if (!draft.name.trim()) {
      toast.error("Indiquez l'intitulé de l'action.");
      return;
    }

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
        await updatePlanActionItem(
          monday,
          editingItem.id,
          payload,
          editingItem.groupId,
          subscriberIdsSet
        );
        toast.success('Action enregistrée');
      } else {
        const res = await createPlanActionItem(
          monday,
          payload,
          assignableUsers,
          queuedFiles,
          subscriberIdsSet
        );
        if (res.failedFiles.length > 0) {
          toast.warning(`Action créée, mais échec fichier : ${res.failedFiles.join(', ')}`);
        } else {
          toast.success(
            res.uploadedCount > 0
              ? `Action créée avec ${res.uploadedCount} pièce(s) jointe(s)`
              : res.wasSplit
                ? `Action ajoutée (${payload.service}) · texte long rangé en Description`
                : `Action ajoutée (${payload.service})`
          );
        }
        if (quickTitle.trim() && quickTitle.trim() === draft.name.trim()) {
          setQuickTitle('');
          setQuickDue('');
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

  // --- Ajout express (1 ligne) ---
  const handleQuickAdd = async (forPerson?: OneOnOnePerson) => {
    if (isViewerAccount) return;
    const cleanTitle = quickTitle.trim();
    if (!cleanTitle || quickSubmitting) return;

    let resolvedIds: string[] = [];
    let resolvedName = '';
    let resolvedService = selectedService !== 'ALL' ? selectedService : quickService;
    let resolvedGroupTag = '';

    if (forPerson) {
      resolvedService = forPerson.service;
      if (forPerson.isGroup) {
        resolvedGroupTag = forPerson.name;
        const chosenNames =
          groupQuickAssignees.length > 0 ? groupQuickAssignees : [forPerson.name];
        resolvedName = chosenNames.join(', ');
        resolvedIds = chosenNames
          .map((nm) => assignableUsers.find((u) => normStr(u.name) === normStr(nm))?.id)
          .filter((id): id is string => Boolean(id));
      } else {
        resolvedIds = forPerson.personIds || [];
        resolvedName = forPerson.name;
      }
    } else if (quickOwnerKey.startsWith('p:')) {
      const foundP = peopleMeetings.find((p) => p.id === quickOwnerKey.slice(2));
      if (foundP) {
        resolvedIds = foundP.personIds || [];
        resolvedName = foundP.name;
        if (foundP.isGroup) resolvedGroupTag = foundP.name;
        if (selectedService === 'ALL') resolvedService = foundP.service;
      }
    } else if (quickOwnerKey.startsWith('u:')) {
      const foundU = assignableUsers.find((u) => u.id === quickOwnerKey.slice(2));
      if (foundU) {
        resolvedIds = [foundU.id];
        resolvedName = foundU.name;
      }
    }

    setQuickSubmitting(true);
    try {
      const created = await createPlanActionItem(
        monday,
        {
          name: cleanTitle,
          service: resolvedService,
          statut: 'À faire',
          priorite: 'Normale',
          responsableIds: resolvedIds,
          pilote: resolvedName,
          demandeur: userName || 'Direction',
          groupTag: resolvedGroupTag || undefined,
          echeance: quickDue,
          avancement: '',
        },
        assignableUsers,
        [],
        subscriberIdsSet
      );
      setQuickTitle('');
      setQuickDue('');
      const baseToast = resolvedName
        ? `Action ajoutée pour ${resolvedName}`
        : `Action ajoutée (${resolvedService})`;
      toast.success(created.wasSplit ? `${baseToast} · détail rangé en Description` : baseToast);
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'ajouter l'action.");
    } finally {
      setQuickSubmitting(false);
    }
  };

  const handleQuickStatusChange = async (item: PlanActionItem, nextStatus: PlanActionStatus) => {
    if (isViewerAccount || item.statut === nextStatus || savingItemId === item.id) return;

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
      await updatePlanActionItem(monday, item.id, { statut: nextStatus }, item.groupId, subscriberIdsSet);
      setJustSavedId(item.id);
      window.setTimeout(() => setJustSavedId((cur) => (cur === item.id ? null : cur)), 1200);
      toast.success(
        isNowDone
          ? `« ${item.name.slice(0, 38)} » rangée dans ✅ Terminées`
          : `« ${item.name.slice(0, 38)} » → ${nextStatus}`
      );
    } catch (err: any) {
      setAllItems(prevItems);
      toast.error(err?.message || 'Erreur lors de la mise à jour du statut.');
    } finally {
      setSavingItemId(null);
    }
  };

  const handleInlineArchiveItem = async (item: PlanActionItem) => {
    if (isViewerAccount || savingItemId === item.id) return;
    setSavingItemId(item.id);
    try {
      await archivePlanActionItem(monday, item.id);
      setAllItems((prev) => prev.filter((it) => it.id !== item.id));
      setInlineArchiveId(null);
      toast.success(`Action archivée (récupérable dans les archives Monday)`);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'archiver cette action.");
    } finally {
      setSavingItemId(null);
    }
  };

  const handleAddMeetingNote = async () => {
    if (!editingItem || !newUpdateText.trim() || sendingUpdate || isViewerAccount) return;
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
      toast.success('Note ajoutée à l’historique');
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

  // --- Handlers Points 1-to-1 ---
  const flushPersonNotes = useCallback(
    async (person: OneOnOnePerson | null, text: string) => {
      if (!person || isViewerAccount) return;
      const trimmed = text.trim();
      if (trimmed === lastSavedNotesRef.current) return;
      setNotesSaveStatus('saving');
      try {
        await updateOneOnOnePerson(monday, person.id, { notes: trimmed }, subscriberIdsSet);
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
    [monday, isViewerAccount, subscriberIdsSet]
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

  const handleToggleGroupActionMember = async (
    item: PlanActionItem,
    group: OneOnOnePerson,
    memberName: string
  ) => {
    if (isViewerAccount || savingItemId === item.id) return;
    const isWholeGroup = memberName === '__GROUP__';
    let nextNames: string[];
    if (isWholeGroup) {
      nextNames = [group.name];
    } else {
      const currentMembers = group.memberNames.filter((m) => doesActionMatchSingleName(item, m));
      const hasMember = currentMembers.some((m) => normStr(m) === normStr(memberName));
      nextNames = hasMember
        ? currentMembers.filter((m) => normStr(m) !== normStr(memberName))
        : [...currentMembers, memberName];
      if (nextNames.length === 0) nextNames = [group.name];
    }

    const nextIds = nextNames
      .map((nm) => assignableUsers.find((u) => normStr(u.name) === normStr(nm))?.id)
      .filter((id): id is string => Boolean(id));
    const nextPilote = nextNames.join(', ');

    const prevItems = allItems;
    setSavingItemId(item.id);
    setAllItems((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              pilote: nextPilote,
              responsableIds: nextIds,
              ownerTokens: nextNames,
              displayOwner: nextPilote,
              groupTag: it.groupTag || group.name,
            }
          : it
      )
    );

    try {
      await updatePlanActionItem(
        monday,
        item.id,
        {
          pilote: nextPilote,
          responsableIds: nextIds,
          demandeur: item.demandeur || userName || 'Direction',
          groupTag: item.groupTag || group.name,
        },
        item.groupId,
        subscriberIdsSet
      );
      setJustSavedId(item.id);
      window.setTimeout(() => setJustSavedId((cur) => (cur === item.id ? null : cur)), 1100);
      toast.success(`Attribué à : ${nextPilote}`);
    } catch (err: any) {
      setAllItems(prevItems);
      toast.error(err?.message || "Impossible de modifier l'attribution.");
    } finally {
      setSavingItemId(null);
    }
  };

  const openAddPersonModal = (asGroup = false) => {
    setEditingPerson(null);
    setNewPersonIsGroup(asGroup);
    setNewPersonName('');
    setNewPersonMondayId('');
    setNewPersonEmail('');
    setNewGroupMembers([]);
    setNewGroupMemberSearch('');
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
    setNewPersonIsGroup(Boolean(person.isGroup));
    setNewPersonName(person.name);
    const guessedU =
      (person.personIds[0] ? assignableUsers.find((u) => u.id === person.personIds[0]) : undefined) ||
      assignableUsers.find((u) => normStr(u.name) === normStr(person.name));
    setNewPersonMondayId(person.personIds[0] || guessedU?.id || '');
    setNewPersonEmail(person.customEmail || guessedU?.email || '');
    setNewGroupMembers(person.memberNames || []);
    setNewGroupMemberSearch('');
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
    toast.success(`Service « ${clean} » prêt`);
  };

  const handleSavePersonPatch = async (
    person: OneOnOnePerson,
    patch: { prochainPoint?: string; frequence?: string; notes?: string; service?: string },
    successMsg?: string
  ) => {
    if (isViewerAccount) return;
    setSavingPersonMeta(true);
    try {
      const safePatch =
        patch.frequence !== undefined
          ? {
              ...patch,
              ...(person.isGroup ? { memberNames: person.memberNames } : {}),
              ...(person.customEmail ? { customEmail: person.customEmail } : {}),
            }
          : patch;
      await updateOneOnOnePerson(monday, person.id, safePatch, subscriberIdsSet);
      if (patch.notes !== undefined) {
        lastSavedNotesRef.current = patch.notes.trim();
        setNotesSaveStatus('saved');
      }
      if (successMsg) toast.success(successMsg);
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la sauvegarde.');
    } finally {
      setSavingPersonMeta(false);
    }
  };

  const openRecapModal = (person: OneOnOnePerson) => {
    const initial: Array<{ email: string; name: string }> = [];
    const seen = new Set<string>();
    const addByNameOrId = (nm: string, id?: string) => {
      const matched =
        (id ? assignableUsers.find((u) => u.id === id) : undefined) ||
        assignableUsers.find((u) => normStr(u.name) === normStr(nm)) ||
        assignableUsers.find(
          (u) => normStr(u.name).includes(normStr(nm)) || normStr(nm).includes(normStr(u.name))
        );
      if (matched?.email && matched.email.includes('@')) {
        const low = matched.email.trim().toLowerCase();
        if (!seen.has(low)) {
          seen.add(low);
          initial.push({ email: low, name: matched.name });
        }
        return;
      }
      // Fallback : si ce membre hors Monday possède une fiche 1-to-1 avec un e-mail mémorisé
      const savedCard = peopleMeetings.find(
        (p) => !p.isGroup && p.customEmail && normStr(p.name) === normStr(nm)
      );
      if (savedCard?.customEmail) {
        const low = savedCard.customEmail.trim().toLowerCase();
        if (!seen.has(low)) {
          seen.add(low);
          initial.push({ email: low, name: savedCard.name });
        }
      }
    };

    if (person.isGroup) {
      person.memberNames.forEach((m) => addByNameOrId(m));
    } else if (person.customEmail && person.customEmail.includes('@')) {
      const low = person.customEmail.trim().toLowerCase();
      seen.add(low);
      initial.push({ email: low, name: person.name });
    } else {
      addByNameOrId(person.name, person.personIds[0]);
    }

    setRecapRecipients(initial);
    setRecapSearch('');
    setRecapPickerOpen(false);
    setRecapIntro(
      person.isGroup
        ? `Bonjour à tous,\n\nVoici le récapitulatif de notre point « ${person.name} » et les actions en cours.`
        : `Bonjour ${(person.name.split(/\s+/)[0] || '').trim()},\n\nVoici le récapitulatif de notre point et tes actions en cours.`
    );
    setRecapIncludeNotes(Boolean(personNotesDraft.trim()));
    setRecapIncludeDone(false);
    setRecapIncludeAttachments(true);
    setRecapCopyMe(false);
    setRecapSaveCustomEmail(true);
    setRecapSendEmail(true);
    setRecapAlsoHubBell(true);
    setRecapModalOpen(true);
  };

  const handleSendRecap = async () => {
    if (!selectedPerson || sendingRecap) return;
    if (!recapSendEmail && !recapAlsoHubBell) {
      toast.error('Cochez au moins un canal : E-mail et/ou Notification Hub.');
      return;
    }

    const selfEm = (userEmail || '').trim().toLowerCase();
    const typedEmail = recapSearch.trim().toLowerCase();
    const hasValidTypedEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedEmail);
    const effectiveRecipients =
      hasValidTypedEmail && !recapRecipients.some((r) => r.email.toLowerCase() === typedEmail)
        ? [...recapRecipients, { email: typedEmail, name: selectedPerson.isGroup ? typedEmail : selectedPerson.name }]
        : recapRecipients;

    const baseEmails = effectiveRecipients.map((r) => r.email.toLowerCase());

    const alreadyHasSelf = Boolean(selfEm && baseEmails.includes(selfEm));
    const finalEmails = Array.from(
      new Set([
        ...baseEmails,
        ...(recapSendEmail && recapCopyMe && !alreadyHasSelf && selfEm.includes('@')
          ? [selfEm]
          : []),
      ])
    );

    if (finalEmails.length === 0) {
      toast.error('Ajoutez au moins un destinataire avec une adresse e-mail valide.');
      return;
    }

    // Détection d'un nouvel e-mail hors Monday à mémoriser sur la fiche 1-to-1
    const linkedMondayEmail = !selectedPerson.isGroup
      ? (
          (selectedPerson.personIds[0]
            ? assignableUsers.find((u) => u.id === selectedPerson.personIds[0])
            : undefined) ||
          assignableUsers.find((u) => normStr(u.name) === normStr(selectedPerson.name))
        )?.email
          ?.trim()
          .toLowerCase() || ''
      : '';
    const candidateCustomEmail =
      !selectedPerson.isGroup && !linkedMondayEmail
        ? baseEmails.find(
            (em) =>
              em !== selectedPerson.customEmail.toLowerCase() &&
              (em !== selfEm || normStr(selectedPerson.name) === normStr(userName))
          ) || ''
        : '';

    // Abonnés au tableau privé éligibles à la notification Hub & Monday (inclut soi-même si explicitement destinataire)
    const recipientSet = new Set(baseEmails);
    const bellTargets = recapAlsoHubBell
      ? boardSubscribers.filter((u) => Boolean(u.email && recipientSet.has(u.email.toLowerCase())))
      : [];

    if (!recapSendEmail && bellTargets.length === 0) {
      toast.error(
        'Aucun destinataire sélectionné n’est abonné au tableau privé Monday : cochez « Envoyer par e-mail » ou ajoutez la personne au tableau.'
      );
      return;
    }

    setSendingRecap(true);
    try {
      let emailRes: Awaited<ReturnType<typeof sendPlanActionRecapEmail>> | null = null;
      if (recapSendEmail) {
        emailRes = await sendPlanActionRecapEmail({
          targetName: selectedPerson.name,
          isGroup: selectedPerson.isGroup,
          memberNames: selectedPerson.memberNames,
          service: selectedPerson.service,
          frequence: selectedPerson.frequence,
          prochainPoint: selectedPerson.prochainPoint,
          senderName: userName || 'Direction Groupe Facility',
          senderEmail: selfEm || undefined,
          introMessage: recapIntro.trim(),
          meetingNotes: recapIncludeNotes ? personNotesDraft.trim() : '',
          openActions: personOpenActions,
          doneActions: recapIncludeDone ? personDoneActions.slice(0, 15) : [],
          pointAttachments: selectedPerson.attachments || [],
          includeAttachments: recapIncludeAttachments,
          recipients: finalEmails,
        });
      }

      // Notification Hub Global (@mention dans Updates) + Cloche Monday.com
      let bellCount = 0;
      if (recapAlsoHubBell && bellTargets.length > 0 && (!recapSendEmail || emailRes?.status === 'sent')) {
        bellCount = await sendPlanActionHubBell(
          monday,
          selectedPerson.id,
          bellTargets,
          `Récapitulatif « ${selectedPerson.name} » (${personOpenActions.length} action${personOpenActions.length > 1 ? 's' : ''} en cours)${
            selectedPerson.prochainPoint ? ` · Prochain point le ${formatShortFrDate(selectedPerson.prochainPoint)}` : ''
          }`
        );
      }

      // Mémorisation automatique de l'adresse e-mail sur la fiche 1-to-1 si demandé
      let savedEmailOnCard = false;
      const sendSucceeded = !recapSendEmail ? bellCount > 0 : emailRes?.status === 'sent';
      if (sendSucceeded && recapSaveCustomEmail && candidateCustomEmail && !isViewerAccount) {
        try {
          await updateOneOnOnePerson(
            monday,
            selectedPerson.id,
            {
              frequence: selectedPerson.frequence,
              customEmail: candidateCustomEmail,
            },
            subscriberIdsSet
          );
          savedEmailOnCard = true;
        } catch (saveErr) {
          console.warn('[PlanAction] Impossible de mémoriser customEmail:', saveErr);
        }
      }

      if (!recapSendEmail) {
        if (bellCount > 0) {
          toast.success(
            `🔔 Notification Hub & Monday envoyée à ${bellCount} abonné(s) (aucun e-mail envoyé).`
          );
          setRecapModalOpen(false);
          await loadData(true);
        } else {
          toast.error('Impossible d’envoyer la notification Hub.');
        }
      } else if (emailRes?.status === 'sent') {
        toast.success(
          `${emailRes.message}${bellCount > 0 ? ` + 🔔 ${bellCount} notif(s) Hub & Monday` : ''}${
            savedEmailOnCard ? ` · 💾 E-mail mémorisé sur la fiche` : ''
          }`
        );
        setRecapModalOpen(false);
        if (bellCount > 0 || savedEmailOnCard) await loadData(true);
      } else if (emailRes?.status === 'bridge_not_deployed') {
        toast.warning(emailRes.message);
      } else {
        toast.error(emailRes?.message || 'Échec de l’envoi.');
      }
    } finally {
      setSendingRecap(false);
    }
  };

  const handleCompleteOneOnOne = async (person: OneOnOnePerson) => {
    if (isViewerAccount) return;
    setSavingPersonMeta(true);
    try {
      const todayIso = getTodayLocalIso();
      const suggestedNext = suggestNextMeetingIso(person.frequence);
      const memoClean = personNotesDraft.trim();

      // Calcul automatique du bilan d'actions sur la période
      const lastPointIso = (person.dernierPoint || '').slice(0, 10);
      const doneSinceLast = lastPointIso
        ? personDoneActions.filter((a) => (a.dateCloture || a.updatedAt.slice(0, 10)) >= lastPointIso)
        : personDoneActions;
      const overdueCount = personOpenActions.filter((a) => a.isOverdue).length;
      const blockedCount = personOpenActions.filter((a) => a.isBlocked).length;

      const openExtra = [
        overdueCount > 0 ? `${overdueCount} en retard` : '',
        blockedCount > 0 ? `${blockedCount} bloquée(s)` : '',
      ]
        .filter(Boolean)
        .join(', ');

      const lines: string[] = [
        `✅ Point effectué le ${formatShortFrDate(todayIso)}`,
        `📊 Bilan : ${doneSinceLast.length} action(s) terminée(s) sur cette période (${personDoneActions.length} au total) · ${personOpenActions.length} encore en cours${openExtra ? ` (${openExtra})` : ''}`,
      ];
      if (doneSinceLast.length > 0) {
        lines.push(
          `✔ Terminées :\n${doneSinceLast
            .slice(0, 12)
            .map((a) => `• ${a.name}`)
            .join('\n')}`
        );
      }
      if (memoClean) {
        lines.push(`📝 Notes du point :\n${memoClean}`);
      }

      const summaryLine = lines.join('\n\n');
      await addPlanActionUpdate(monday, person.id, summaryLine);

      await updateOneOnOnePerson(
        monday,
        person.id,
        {
          dernierPoint: todayIso,
          prochainPoint: suggestedNext || person.prochainPoint,
          notes: memoClean,
        },
        subscriberIdsSet
      );

      lastSavedNotesRef.current = memoClean;
      setNotesSaveStatus('saved');
      setLastClosedRecap({
        personId: person.id,
        dateFr: formatShortFrDate(todayIso),
        nextDateFr: suggestedNext ? formatShortFrDate(suggestedNext) : '',
        donePeriodCount: doneSinceLast.length,
        doneTotalCount: personDoneActions.length,
        doneTitles: doneSinceLast.slice(0, 6).map((a) => a.name),
        openCount: personOpenActions.length,
        overdueCount,
      });
      toast.success(
        `Point clôturé : ${doneSinceLast.length} terminée(s), ${personOpenActions.length} en cours${
          suggestedNext ? ` · Prochain point le ${formatShortFrDate(suggestedNext)}` : ''
        }`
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
      toast.success(`${okCount} document(s) ajouté(s)`);
      await loadData(true);
    }
    setUploadingPersonFile(false);
  };

  const handleCreateOrEditPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewerAccount) return;
    const cleanName = newPersonName.trim();
    if (!cleanName) {
      toast.error(newPersonIsGroup ? 'Indiquez le nom du groupe.' : 'Indiquez le nom de la personne.');
      return;
    }
    if (newPersonIsGroup && newGroupMembers.length === 0) {
      toast.error('Ajoutez au moins un membre dans ce groupe.');
      return;
    }
    const cleanEmail = newPersonEmail.trim().toLowerCase();
    if (!newPersonIsGroup && cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error('Adresse e-mail invalide.');
      return;
    }
    setCreatingPerson(true);
    try {
      ensureServiceInState(newPersonService);
      const resolvedMemberIds = newPersonIsGroup
        ? newGroupMembers
            .map((nm) => assignableUsers.find((u) => normStr(u.name) === normStr(nm))?.id)
            .filter((id): id is string => Boolean(id))
        : newPersonMondayId
          ? [newPersonMondayId]
          : [];
      const resolvedMemberNames = newPersonIsGroup ? newGroupMembers : [];
      const matchedMondayEmail =
        !newPersonIsGroup && newPersonMondayId
          ? assignableUsers.find((u) => u.id === newPersonMondayId)?.email?.trim().toLowerCase() || ''
          : '';
      const resolvedCustomEmail = newPersonIsGroup
        ? ''
        : cleanEmail && cleanEmail !== matchedMondayEmail
          ? cleanEmail
          : '';

      if (editingPerson) {
        await updateOneOnOnePerson(
          monday,
          editingPerson.id,
          {
            name: cleanName,
            service: newPersonService,
            personIds: resolvedMemberIds,
            memberNames: resolvedMemberNames,
            customEmail: resolvedCustomEmail,
            frequence: newPersonFreq,
            prochainPoint: newPersonNextDate,
          },
          subscriberIdsSet
        );
        toast.success(`Fiche de ${cleanName} mise à jour`);
        setAddPersonOpen(false);
        setEditingPerson(null);
        await loadData(true);
      } else {
        const newId = await createOneOnOnePerson(
          monday,
          {
            name: cleanName,
            service: newPersonService,
            personIds: resolvedMemberIds,
            memberNames: resolvedMemberNames,
            customEmail: resolvedCustomEmail,
            frequence: newPersonFreq,
            suiviPar: userName || 'Direction',
            prochainPoint: newPersonNextDate,
            notes: '',
          },
          subscriberIdsSet
        );
        toast.success(
          newPersonIsGroup
            ? `Groupe « ${cleanName} » (${resolvedMemberNames.length} membres) ajouté`
            : `${cleanName} ajouté à vos points 1-to-1`
        );
        setAddPersonOpen(false);
        await loadData(true);
        if (newId) setSelectedPersonId(newId);
      }
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'enregistrer cet interlocuteur.");
    } finally {
      setCreatingPerson(false);
    }
  };

  const handleArchivePerson = async () => {
    if (!editingPerson || isViewerAccount) return;
    setCreatingPerson(true);
    try {
      const removedId = editingPerson.id;
      const removedName = editingPerson.name;
      await archivePlanActionItem(monday, removedId);
      setPeopleMeetings((prev) => prev.filter((p) => p.id !== removedId));
      setSelectedPersonId((cur) => (cur === removedId ? '' : cur));
      toast.success(`Interlocuteur « ${removedName} » supprimé (récupérable dans les archives Monday)`);
      setAddPersonOpen(false);
      setEditingPerson(null);
      setConfirmArchivePerson(false);
      setConfirmDeleteHeaderPersonId(null);
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible de supprimer cet interlocuteur.");
    } finally {
      setCreatingPerson(false);
    }
  };

  const handleDeletePersonDirect = async (person: OneOnOnePerson) => {
    if (!person || isViewerAccount) return;
    setDeletingPersonId(person.id);
    try {
      await archivePlanActionItem(monday, person.id);
      setPeopleMeetings((prev) => prev.filter((p) => p.id !== person.id));
      setSelectedPersonId((cur) => (cur === person.id ? '' : cur));
      setConfirmDeleteHeaderPersonId(null);
      toast.success(`Interlocuteur « ${person.name} » supprimé (récupérable dans les archives Monday)`);
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible de supprimer cet interlocuteur.");
    } finally {
      setDeletingPersonId(null);
    }
  };

  const handleToggleKpi = (target: KpiQuickFilter) => {
    const next = kpiFilter === target ? 'none' : target;
    setKpiFilter(next);
    if (next === 'done') setPlanDoneOpen(true);
    if (next !== 'none' && activeTab === 'one_on_one') setActiveTab('plan');
  };

  const resetFilters = () => {
    setSelectedService('ALL');
    setKpiFilter('none');
    setOwnerFilter('ALL');
    setSearchQuery('');
  };

  const hasActiveFilters =
    selectedService !== 'ALL' ||
    kpiFilter !== 'none' ||
    ownerFilter !== 'ALL' ||
    searchQuery.trim().length > 0;

  // --- Rendu d'une carte action sobre, aérée & lisible ---
  const renderActionRow = (
    item: PlanActionItem,
    opts?: {
      hideServiceBadge?: boolean;
      hideSingleOwner?: boolean;
      nextPointIso?: string;
      activeGroup?: OneOnOnePerson | null;
    }
  ) => {
    const srvMeta = getServiceMeta(item.service);
    const prMeta = getPriorityMeta(item.priorite);
    const stMeta = getStatusMeta(item.statut);
    const isJustSaved = justSavedId === item.id;
    const isBusy = savingItemId === item.id;
    const beforeNextPoint =
      !item.isDone && Boolean(opts?.nextPointIso && isDueBeforeNextPoint(item, opts.nextPointIso));
    const showOwners =
      item.ownerTokens.length > 0 && !(opts?.hideSingleOwner && item.ownerTokens.length === 1);

    // Mise en forme visuelle propre :
    // 1) Si le titre est au format "Titre court : longue explication" sans description séparée, on les hiérarchise visuellement.
    // 2) Si un texte >240 car. sans ":" a été rangé en entier dans avancement, on évite de répéter deux fois le début sur la carte.
    let displayTitle = item.name;
    let displayDesc = item.avancement;
    if (!displayDesc && displayTitle.length > 95) {
      const colonIdx = displayTitle.indexOf(':');
      if (colonIdx >= 8 && colonIdx <= 115) {
        displayTitle = displayTitle.slice(0, colonIdx).trim();
        displayDesc = displayTitle ? item.name.slice(colonIdx + 1).trim() : '';
      }
    } else if (displayDesc && displayTitle.endsWith('…')) {
      const prefix = displayTitle.slice(0, -1).trim();
      if (prefix.length >= 30 && displayDesc.startsWith(prefix)) {
        const rest = displayDesc.slice(prefix.length).trim();
        displayDesc = rest ? `…${rest}` : '';
      }
    }

    return (
      <div
        key={item.id}
        className="pa-action-row"
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '12px',
          border: isJustSaved
            ? '1.5px solid #10B981'
            : item.isOverdue
              ? '1.5px solid #FCA5A5'
              : beforeNextPoint
                ? '1.5px solid #93C5FD'
                : '1px solid #E2E8F0',
          padding: '11px 14px',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '12px',
          boxShadow: isJustSaved
            ? '0 0 0 3px rgba(16, 185, 129, 0.14)'
            : '0 1px 3px rgba(11, 45, 72, 0.03)',
          opacity: item.isDone ? 0.72 : 1,
          transition: 'all 0.16s ease',
        }}
      >
        {/* Case ronde 1 clic pour cocher Fait / Réouvrir */}
        <button
          type="button"
          disabled={isBusy || isViewerAccount}
          onClick={() => void handleQuickStatusChange(item, item.isDone ? 'À faire' : 'Fait')}
          title={item.isDone ? 'Réouvrir cette action' : 'Marquer comme terminée'}
          style={{
            width: '21px',
            height: '21px',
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
          }}
        >
          {item.isDone && <Check size={12} strokeWidth={3} />}
        </button>

        {/* Contenu principal cliquable */}
        <div
          onClick={() => openEditModal(item)}
          style={{ flex: 1, minWidth: 0, overflow: 'hidden', cursor: 'pointer' }}
        >
          <div
            style={{
              fontSize: '14px',
              fontWeight: 800,
              color: item.isDone ? '#64748B' : '#0B2D48',
              textDecoration: item.isDone ? 'line-through' : 'none',
              lineHeight: 1.38,
              overflowWrap: 'anywhere',
              wordBreak: 'break-word',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {displayTitle}
          </div>

          {displayDesc && !item.isDone && (
            <div
              style={{
                fontSize: '12.5px',
                color: '#475569',
                lineHeight: 1.45,
                marginTop: '4px',
                whiteSpace: 'pre-line',
                overflowWrap: 'anywhere',
                wordBreak: 'break-word',
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {displayDesc}
            </div>
          )}

          {/* Méta-infos essentielles uniquement (pas de surcharge visuelle) */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '6px', fontSize: '11.5px' }}>
            {item.isOverdue && item.daysUntilDue !== null && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  fontWeight: 800,
                  backgroundColor: '#FEF2F2',
                  color: '#B91C1C',
                  border: '1px solid #FECACA',
                }}
              >
                Retard {Math.abs(item.daysUntilDue)} j
              </span>
            )}

            {beforeNextPoint && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  fontWeight: 800,
                  backgroundColor: '#EFF6FF',
                  color: '#1D4ED8',
                  border: '1px solid #BFDBFE',
                }}
              >
                🎯 Avant le prochain point ({formatShortFrDate(item.echeance)})
              </span>
            )}

            {item.isDone && item.dateCloture ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: '#ECFDF5',
                  border: '1px solid #A7F3D0',
                  color: '#047857',
                  fontWeight: 700,
                }}
              >
                <Calendar size={11} />
                Fait le {formatShortFrDate(item.dateCloture)}
              </span>
            ) : !item.isOverdue && !beforeNextPoint && item.echeance ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  color: '#64748B',
                  fontWeight: 600,
                }}
              >
                <Calendar size={11} />
                {formatShortFrDate(item.echeance)}
              </span>
            ) : null}

            {showOwners && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '1.5px 8px 1.5px 3px',
                  borderRadius: '999px',
                  backgroundColor: '#F1F5F9',
                  color: '#0B2D48',
                  fontWeight: 700,
                }}
              >
                <PersonAvatar
                  name={item.ownerTokens[0]}
                  photoThumb={getPhotoForName(item.ownerTokens[0], item.responsableIds)}
                  size={18}
                  radius="50%"
                />
                <span>
                  {item.ownerTokens.slice(0, 2).join(', ')}
                  {item.ownerTokens.length > 2 ? ` +${item.ownerTokens.length - 2}` : ''}
                </span>
              </span>
            )}

            {!opts?.hideServiceBadge && (
              <span
                style={{
                  padding: '1.5px 8px',
                  borderRadius: '999px',
                  fontWeight: 700,
                  backgroundColor: srvMeta.bg,
                  color: srvMeta.color,
                }}
              >
                {srvMeta.emoji} {srvMeta.shortLabel}
              </span>
            )}

            {item.groupTag && (!opts?.activeGroup || normStr(opts.activeGroup.name) !== normStr(item.groupTag)) && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  padding: '1.5px 8px',
                  borderRadius: '999px',
                  fontWeight: 700,
                  backgroundColor: '#EEF2FF',
                  color: '#4338CA',
                  border: '1px solid #C7D2FE',
                }}
              >
                👥 {item.groupTag}
              </span>
            )}

            {!item.isDone && (item.priorite === 'Urgente' || item.priorite === 'Haute') && (
              <span
                style={{
                  padding: '1.5px 7px',
                  borderRadius: '999px',
                  fontWeight: 700,
                  backgroundColor: prMeta.bg,
                  color: prMeta.color,
                }}
              >
                {item.priorite}
              </span>
            )}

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
                  padding: '1.5px 8px',
                  borderRadius: '999px',
                  backgroundColor: '#ECFDF5',
                  color: '#047857',
                  fontWeight: 700,
                  textDecoration: 'none',
                  maxWidth: '175px',
                }}
              >
                <Paperclip size={11} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {att.name}
                </span>
              </a>
            ))}

            {item.updates.length > 0 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#0369A1', fontWeight: 700 }}>
                <MessageSquare size={11} /> {item.updates.length}
              </span>
            )}
          </div>

          {/* Attribution rapide 1-clic entre les membres quand on est dans un Groupe multi-personnes */}
          {opts?.activeGroup?.isGroup && !isViewerAccount && !item.isDone && (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '5px',
                marginTop: '7px',
                paddingTop: '6px',
                borderTop: '1px dashed #E2E8F0',
              }}
            >
              <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B' }}>Pour :</span>
              {opts.activeGroup.memberNames.map((member) => {
                const assigned = doesActionMatchSingleName(item, member);
                const shortName = member.split(/\s+/)[0] || member;
                return (
                  <button
                    key={member}
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleGroupActionMember(item, opts.activeGroup!, member)}
                    title={assigned ? `Retirer ${member}` : `Attribuer cette action à ${member}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      border: assigned ? '1.5px solid #0097D7' : '1px solid #CBD5E1',
                      backgroundColor: assigned ? '#EBF6FC' : '#FFFFFF',
                      color: assigned ? '#0B2D48' : '#64748B',
                      fontSize: '11px',
                      fontWeight: assigned ? 800 : 600,
                      cursor: isBusy ? 'wait' : 'pointer',
                    }}
                  >
                    {assigned && <Check size={10} color="#0097D7" strokeWidth={3} />}
                    <span>{shortName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Statut + Archivage rapide */}
        <div
          className="pa-action-controls"
          style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ minWidth: '124px' }}>
            <FacilitySelect
              value={item.statut}
              options={statusSelectOptions}
              disabled={isBusy || isViewerAccount}
              compact
              minWidth="124px"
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
                  style={{ border: 'none', background: 'transparent', color: '#64748B', cursor: 'pointer', padding: '2px' }}
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                title="Archiver cette action"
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

  const renderDoneSection = (
    doneItems: PlanActionItem[],
    isOpen: boolean,
    onToggle: () => void,
    hideSingleOwner = false
  ) => {
    if (doneItems.length === 0) return null;
    return (
      <div
        style={{
          marginTop: '6px',
          backgroundColor: '#F8FAFC',
          borderRadius: '13px',
          border: '1px solid #E2E8F0',
          padding: '10px 12px',
        }}
      >
        <button
          type="button"
          onClick={onToggle}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            padding: '2px 0',
            color: '#047857',
            fontSize: '12.5px',
            fontWeight: 800,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            <CheckCircle2 size={14} />
            Terminées ({doneItems.length})
          </span>
          <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>
            {isOpen ? 'Replier' : 'Cliquer pour revoir ou réouvrir'}
          </span>
        </button>

        {isOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', marginTop: '10px' }}>
            {doneItems.map((it) => renderActionRow(it, { hideSingleOwner }))}
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          padding: '48px 24px',
          textAlign: 'center',
          color: '#475569',
        }}
      >
        <RefreshCw size={24} color="#0097D7" className="spin" style={{ marginBottom: '10px' }} />
        <div style={{ fontWeight: 700, fontSize: '14.5px', color: '#0B2D48' }}>
          Chargement du Plan d’Action…
        </div>
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #CBD5E1',
          padding: '38px 26px',
          maxWidth: '580px',
          margin: '24px auto',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '13px',
            backgroundColor: '#EBF6FC',
            color: '#0B2D48',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '12px',
          }}
        >
          <Lock size={22} />
        </div>
        <h2 style={{ margin: '0 0 8px', fontSize: '17.5px', fontWeight: 800, color: '#0B2D48' }}>
          Accès géré par abonnement Monday
        </h2>
        <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#475569', lineHeight: 1.55 }}>
          Demandez à Guillaume de vous abonner au tableau Monday <strong>🎯 Plan d’Action Inter-Services</strong>.
        </p>
        <button
          type="button"
          onClick={() => void loadData(false)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 15px',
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
        .pa-split-layout { display: grid; grid-template-columns: 285px minmax(0, 1fr); gap: 14px; align-items: start; }
        .pa-action-row { flex-wrap: nowrap; }
        @media (max-width: 860px) {
          .pa-split-layout { grid-template-columns: 1fr; }
        }
        @media (max-width: 640px) {
          .pa-action-row { flex-wrap: wrap; }
          .pa-action-controls { width: 100%; justify-content: flex-end; padding-left: 33px; }
        }
      `}</style>

      {/* En-tête sobre et clair */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0B2D48 0%, #154C79 75%, #0077B6 100%)',
          borderRadius: '15px',
          padding: '13px 18px',
          color: '#FFFFFF',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '10px',
              backgroundColor: 'rgba(255,255,255,0.14)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Target size={19} color="#7DD3FC" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h1 style={{ margin: 0, fontSize: '17.5px', fontWeight: 800, color: '#FFFFFF' }}>
                Plan d’Action &amp; Points 1-to-1
              </h1>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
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
                    [...personOpenActions, ...personDoneActions],
                    personNotesDraft
                  )
                : printPlanActionReport(
                    `Plan d'Action${selectedService !== 'ALL' ? ` — ${selectedService}` : ''}`,
                    `${planOpenItems.length} action(s) ouverte(s)`,
                    planOpenItems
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
            onClick={() => exportPlanActionCsv([...planOpenItems, ...planDoneItems])}
            title="Exporter CSV"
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
            <Download size={14} />
          </button>

          <a
            href={BOARD_PLAN_ACTION_URL}
            target="_blank"
            rel="noopener noreferrer"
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
            title="Actualiser"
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
            }}
          >
            <Plus size={15} /> Nouvelle action
          </button>
        </div>
      </div>

      {errorMsg && (
        <div style={{ padding: '10px 14px', borderRadius: '10px', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '12.5px', fontWeight: 600 }}>
          ⚠️ {errorMsg}
        </div>
      )}

      {/* Barre unique épurée : 2 onglets seulement + 4 compteurs sobres */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '13px',
          border: '1px solid #E2E8F0',
          padding: '7px 11px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'inline-flex', gap: '4px', padding: '3px', borderRadius: '10px', backgroundColor: '#F1F5F9' }}>
          {[
            { id: 'one_on_one' as MainTab, label: 'Points 1-to-1', count: peopleMeetings.length, icon: Users },
            { id: 'plan' as MainTab, label: "Plan d'Action", count: kpis.active, icon: List },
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
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  backgroundColor: active ? '#0B2D48' : 'transparent',
                  color: active ? '#FFFFFF' : '#475569',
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

        {/* 4 compteurs calmes & cliquables */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
          {[
            { key: 'overdue' as KpiQuickFilter, label: 'En retard', val: kpis.overdue, activeBg: '#DC2626', accent: kpis.overdue > 0 ? '#B91C1C' : '#64748B' },
            { key: 'in_progress' as KpiQuickFilter, label: 'En cours', val: kpis.inProgress, activeBg: '#0284C7', accent: '#0369A1' },
            { key: 'blocked' as KpiQuickFilter, label: 'Bloquées', val: kpis.blocked, activeBg: '#D97706', accent: kpis.blocked > 0 ? '#B45309' : '#64748B' },
            { key: 'done' as KpiQuickFilter, label: 'Terminées', val: kpis.done, activeBg: '#059669', accent: '#047857' },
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
                  border: active ? `1.5px solid ${k.activeBg}` : '1px solid #E2E8F0',
                  backgroundColor: active ? k.activeBg : '#F8FAFC',
                  color: active ? '#FFFFFF' : k.accent,
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <strong style={{ fontWeight: 900 }}>{k.val}</strong>
                <span>{k.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =================================================================== */}
      {/* ONGLET 1 : POINTS 1-TO-1 (ZEN, LISIBLE, PAR INTERLOCUTEUR)          */}
      {/* =================================================================== */}
      {activeTab === 'one_on_one' && (
        <div className="pa-split-layout">
          {/* Colonne gauche : Carnet des interlocuteurs */}
          <div
            style={{
              width: '100%',
              boxSizing: 'border-box',
              backgroundColor: '#FFFFFF',
              borderRadius: '15px',
              border: '1px solid #E2E8F0',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              <span style={{ fontSize: '13px', fontWeight: 800, color: '#0B2D48' }}>
                Interlocuteurs &amp; Groupes
              </span>
              {!isViewerAccount && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => openAddPersonModal(false)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                      padding: '6px 8px',
                      borderRadius: '9px',
                      border: '1px solid #BAE6FD',
                      backgroundColor: '#F0F9FF',
                      color: '#0B2D48',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <UserPlus size={13} color="#0097D7" /> + 1-to-1
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddPersonModal(true)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                      padding: '6px 8px',
                      borderRadius: '9px',
                      border: '1px solid #C7D2FE',
                      backgroundColor: '#EEF2FF',
                      color: '#3730A3',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Users size={13} color="#4338CA" /> + Groupe
                  </button>
                </div>
              )}
            </div>

            {/* Bascule Mes points / Tous (pratique dès que plusieurs personnes utilisent le Hub) */}
            {peopleMeetings.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', padding: '3px', borderRadius: '9px', backgroundColor: '#F1F5F9' }}>
                {[
                  { id: 'all' as OneOnOneScope, label: `Tous (${peopleMeetings.length})` },
                  { id: 'mine' as OneOnOneScope, label: `Mes points (${myOneOnOneCount})` },
                ].map((sc) => {
                  const act = oneOnOneScope === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setOneOnOneScope(sc.id)}
                      style={{
                        padding: '5px 6px',
                        borderRadius: '7px',
                        border: 'none',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        backgroundColor: act ? '#FFFFFF' : 'transparent',
                        color: act ? '#0B2D48' : '#64748B',
                        boxShadow: act ? '0 1px 3px rgba(11, 45, 72, 0.08)' : 'none',
                      }}
                    >
                      {sc.label}
                    </button>
                  );
                })}
              </div>
            )}

            {peopleMeetings.length >= 4 && (
              <div style={{ position: 'relative' }}>
                <Search size={13} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  value={personSearchQuery}
                  onChange={(e) => setPersonSearchQuery(e.target.value)}
                  placeholder="Filtrer…"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '6px 24px 6px 27px',
                    borderRadius: '8px',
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
              <div style={{ padding: '20px 10px', textAlign: 'center', fontSize: '12.5px', color: '#64748B' }}>
                {oneOnOneScope === 'mine'
                  ? 'Aucun point créé à votre nom — cliquez sur « + 1-to-1 » ou « + Groupe », ou passez sur « Tous ».'
                  : 'Ajoutez vos interlocuteurs (1-to-1) ou vos groupes / réunions.'}
              </div>
            ) : (
              (() => {
                const groupsList = filteredPeopleMeetings.filter((x) => x.isGroup);
                const soloList = filteredPeopleMeetings.filter((x) => !x.isGroup);
                const renderRowBtn = (p: OneOnOnePerson) => {
                  const active = selectedPerson?.id === p.id;
                  const counts = personActionCounts.get(p.id) || { open: 0, overdue: 0 };
                  const isToday = p.daysUntilNext === 0;
                  const isLate = p.daysUntilNext !== null && p.daysUntilNext < 0;
                  const isTomorrow = p.daysUntilNext === 1;
                  const dateLabel = isToday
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
                        padding: '9px 10px',
                        borderRadius: '11px',
                        border: active
                          ? `1.5px solid ${p.isGroup ? '#4338CA' : '#0097D7'}`
                          : '1px solid transparent',
                        backgroundColor: active ? (p.isGroup ? '#EEF2FF' : '#F0F9FF') : '#FFFFFF',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        width: '100%',
                      }}
                    >
                      {p.isGroup ? (
                        <div
                          style={{
                            width: '34px',
                            height: '34px',
                            borderRadius: '10px',
                            background: 'linear-gradient(135deg, #4338CA 0%, #0097D7 100%)',
                            color: '#FFFFFF',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Users size={16} />
                        </div>
                      ) : (
                        <PersonAvatar
                          name={p.name}
                          photoThumb={getPhotoForName(p.name, p.personIds)}
                          size={34}
                          radius={10}
                        />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: '#0B2D48', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {p.name}
                        </div>
                        <div style={{ fontSize: '11px', marginTop: '2px', fontWeight: isToday || isLate ? 800 : 600, color: isLate ? '#B91C1C' : isToday ? '#C2410C' : '#64748B' }}>
                          {p.isGroup ? `${p.memberNames.length} membres · ` : ''}{isToday ? '🔥 ' : isLate ? '⚠️ ' : ''}{dateLabel}
                        </div>
                      </div>
                      {counts.open > 0 && (
                        <span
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
                      )}
                    </button>
                  );
                };

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {groupsList.length > 0 && (
                      <>
                        <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#4338CA', textTransform: 'uppercase', letterSpacing: '0.04em', padding: '4px 4px 2px' }}>
                          👥 Groupes &amp; Réunions ({groupsList.length})
                        </div>
                        {groupsList.map(renderRowBtn)}
                      </>
                    )}
                    {soloList.length > 0 && (
                      <>
                        {groupsList.length > 0 && (
                          <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', padding: '8px 4px 2px', borderTop: '1px solid #F1F5F9', marginTop: '4px' }}>
                            👤 Points 1-to-1 ({soloList.length})
                          </div>
                        )}
                        {soloList.map(renderRowBtn)}
                      </>
                    )}
                  </div>
                );
              })()
            )}
          </div>

          {/* Colonne droite : Fiche de séance de l'interlocuteur */}
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {!selectedPerson ? (
              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '15px', border: '1px dashed #CBD5E1', padding: '40px 20px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
                Sélectionnez ou ajoutez une personne à gauche pour préparer votre point.
              </div>
            ) : (
              <>
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '15px',
                    border: '1px solid #E2E8F0',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '13px',
                  }}
                >
                  {/* En-tête de la personne */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
                      {selectedPerson.isGroup ? (
                        <div
                          style={{
                            width: '42px',
                            height: '42px',
                            borderRadius: '12px',
                            background: 'linear-gradient(135deg, #4338CA 0%, #0097D7 100%)',
                            color: '#FFFFFF',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Users size={21} />
                        </div>
                      ) : (
                        <PersonAvatar
                          name={selectedPerson.name}
                          photoThumb={getPhotoForName(selectedPerson.name, selectedPerson.personIds)}
                          size={42}
                          radius={12}
                        />
                      )}
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 900, color: '#0B2D48' }}>
                            {selectedPerson.name}
                          </h2>
                          {selectedPerson.isGroup && (
                            <span
                              style={{
                                padding: '2px 8px',
                                borderRadius: '999px',
                                fontSize: '11px',
                                fontWeight: 800,
                                backgroundColor: '#EEF2FF',
                                color: '#4338CA',
                                border: '1px solid #C7D2FE',
                              }}
                            >
                              👥 Groupe ({selectedPerson.memberNames.length})
                            </span>
                          )}
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: '999px',
                              fontSize: '11px',
                              fontWeight: 700,
                              backgroundColor: getServiceMeta(selectedPerson.service).bg,
                              color: getServiceMeta(selectedPerson.service).color,
                            }}
                          >
                            {getServiceMeta(selectedPerson.service).emoji} {selectedPerson.service}
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                          {selectedPerson.dernierPoint
                            ? `Dernier point le ${formatShortFrDate(selectedPerson.dernierPoint)}`
                            : 'Aucun point encore clôturé'}
                          {selectedPerson.suiviPar ? ` · Suivi par ${selectedPerson.suiviPar}` : ''}
                          {!selectedPerson.isGroup && selectedPerson.customEmail ? ` · 📧 ${selectedPerson.customEmail}` : ''}
                        </div>
                        {selectedPerson.isGroup && selectedPerson.memberNames.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '6px' }}>
                            {selectedPerson.memberNames.map((m) => (
                              <span
                                key={m}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 8px 2px 3px',
                                  borderRadius: '999px',
                                  backgroundColor: '#F1F5F9',
                                  color: '#0B2D48',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                }}
                              >
                                <PersonAvatar name={m} photoThumb={getPhotoForName(m)} size={16} radius="50%" />
                                <span>{m}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {!isViewerAccount && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                        {confirmDeleteHeaderPersonId === selectedPerson.id ? (
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '5px 10px',
                              borderRadius: '9px',
                              border: '1.5px solid #FECACA',
                              backgroundColor: '#FEF2F2',
                              flexWrap: 'wrap',
                            }}
                          >
                            <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#B91C1C' }}>
                              Supprimer « {selectedPerson.name} » ?
                              {personOpenActions.length > 0 && (
                                <span style={{ fontWeight: 600, color: '#7F1D1D' }}>
                                  {' '}
                                  ({personOpenActions.length} action{personOpenActions.length > 1 ? 's' : ''} conservée{personOpenActions.length > 1 ? 's' : ''})
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              disabled={deletingPersonId === selectedPerson.id}
                              onClick={() => void handleDeletePersonDirect(selectedPerson)}
                              style={{
                                padding: '4px 9px',
                                borderRadius: '7px',
                                border: 'none',
                                backgroundColor: '#DC2626',
                                color: '#FFFFFF',
                                fontSize: '11.5px',
                                fontWeight: 800,
                                cursor: deletingPersonId === selectedPerson.id ? 'wait' : 'pointer',
                              }}
                            >
                              {deletingPersonId === selectedPerson.id ? 'Suppression…' : 'Confirmer'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingPersonId === selectedPerson.id}
                              onClick={() => setConfirmDeleteHeaderPersonId(null)}
                              style={{
                                padding: '4px 8px',
                                borderRadius: '7px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
                                color: '#475569',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteHeaderPersonId(null);
                                openRecapModal(selectedPerson);
                              }}
                              title="Envoyer le récapitulatif des actions par e-mail (et notification Hub)"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '7px 11px',
                                borderRadius: '9px',
                                border: '1px solid #BAE6FD',
                                backgroundColor: '#F0F9FF',
                                color: '#0369A1',
                                fontSize: '12px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              <Mail size={13} color="#0097D7" /> Envoyer récap
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteHeaderPersonId(null);
                                openEditPersonModal(selectedPerson);
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '7px 11px',
                                borderRadius: '9px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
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
                              onClick={() => setConfirmDeleteHeaderPersonId(selectedPerson.id)}
                              title="Supprimer cet interlocuteur de la liste (archivé dans Monday)"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '7px 11px',
                                borderRadius: '9px',
                                border: '1px solid #FECACA',
                                backgroundColor: '#FEF2F2',
                                color: '#B91C1C',
                                fontSize: '12px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <Trash2 size={13} /> Supprimer
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={savingPersonMeta}
                          onClick={() => void handleCompleteOneOnOne(selectedPerson)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '7px 13px',
                            borderRadius: '9px',
                            border: 'none',
                            backgroundColor: '#059669',
                            color: '#FFFFFF',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: savingPersonMeta ? 'wait' : 'pointer',
                          }}
                        >
                          <CalendarCheck2 size={14} /> Clôturer le point
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Bandeau bilan immédiat après clôture + bouton 1 clic Envoyer récap */}
                  {lastClosedRecap && lastClosedRecap.personId === selectedPerson.id && (
                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: '12px',
                        backgroundColor: '#ECFDF5',
                        border: '1.5px solid #6EE7B7',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 900, color: '#065F46' }}>
                            ✅ Point du {lastClosedRecap.dateFr} clôturé et archivé dans « Anciens points »
                            {lastClosedRecap.nextDateFr ? ` · Prochain point le ${lastClosedRecap.nextDateFr}` : ''}
                          </div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: '#047857', marginTop: '3px' }}>
                            📊 Bilan : <strong>{lastClosedRecap.donePeriodCount} action(s) terminée(s)</strong> sur cette période ({lastClosedRecap.doneTotalCount} au total) ·{' '}
                            <strong>{lastClosedRecap.openCount} encore en cours</strong>
                            {lastClosedRecap.overdueCount > 0 ? ` (dont ${lastClosedRecap.overdueCount} en retard)` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              openRecapModal(selectedPerson);
                              if (lastClosedRecap.donePeriodCount > 0) setRecapIncludeDone(true);
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '7px 12px',
                              borderRadius: '9px',
                              border: 'none',
                              backgroundColor: '#0097D7',
                              color: '#FFFFFF',
                              fontSize: '12px',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            <Mail size={13} /> Envoyer le récap par mail
                          </button>
                          <button
                            type="button"
                            onClick={() => setLastClosedRecap(null)}
                            title="Fermer ce bilan"
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '7px',
                              border: '1px solid #A7F3D0',
                              backgroundColor: '#FFFFFF',
                              color: '#047857',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                      {lastClosedRecap.doneTitles.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                          {lastClosedRecap.doneTitles.map((t, idx) => (
                            <span
                              key={`${t}-${idx}`}
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: '999px',
                                backgroundColor: '#FFFFFF',
                                border: '1px solid #A7F3D0',
                                color: '#065F46',
                              }}
                            >
                              ✔ {t.length > 60 ? `${t.slice(0, 60)}…` : t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Bandeau date + rythme + PDF sobre */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '11px',
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>
                        Prochain point
                      </div>
                      <input
                        type="date"
                        disabled={isViewerAccount || savingPersonMeta}
                        value={personNextDateDraft}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPersonNextDateDraft(val);
                          if (!val) {
                            if (selectedPerson.prochainPoint) {
                              void handleSavePersonPatch(
                                selectedPerson,
                                { prochainPoint: '' },
                                'Date du prochain point effacée'
                              );
                            }
                            return;
                          }
                          if (isValidMondayDate(val) && val !== selectedPerson.prochainPoint) {
                            void handleSavePersonPatch(
                              selectedPerson,
                              { prochainPoint: val },
                              `Prochain point fixé au ${formatShortFrDate(val)}`
                            );
                          }
                        }}
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '6px 9px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          backgroundColor: '#FFFFFF',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          color: '#0B2D48',
                        }}
                      />
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>
                        Rythme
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
                          void handleSavePersonPatch(selectedPerson, { frequence: val }, `Rythme : ${val}`)
                        }
                      />
                    </div>

                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>
                        Documents du point ({selectedPerson.attachments.length})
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
                              padding: '6px 10px',
                              borderRadius: '8px',
                              border: '1px dashed #0097D7',
                              backgroundColor: '#FFFFFF',
                              color: '#0369A1',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <Upload size={12} /> {uploadingPersonFile ? 'Envoi…' : 'Joindre PDF'}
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
                              fontSize: '11.5px',
                              fontWeight: 700,
                              textDecoration: 'none',
                              maxWidth: '140px',
                            }}
                          >
                            <FileText size={11} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {att.name}
                            </span>
                          </a>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Notes auto-sauvegardées */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
                      <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#0B2D48' }}>
                        📝 Notes du point
                      </span>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        {notesSaveStatus === 'saving' && (
                          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0097D7' }}>Enregistrement…</span>
                        )}
                        {notesSaveStatus === 'saved' && !personNotesDirty && (
                          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#059669', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <Check size={12} /> Enregistré
                          </span>
                        )}
                        {personNotesDirty && !isViewerAccount && notesSaveStatus !== 'saving' && (
                          <button
                            type="button"
                            onClick={() => void flushPersonNotes(selectedPerson, personNotesDraft)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              borderRadius: '7px',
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
                      placeholder={`Notes & sujets à aborder avec ${selectedPerson.name} (sauvegarde automatique)…`}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '9px 11px',
                        borderRadius: '10px',
                        border: personNotesDraft.length > 1950 ? '1.5px solid #D97706' : personNotesDirty ? '1.5px solid #0097D7' : '1px solid #E2E8F0',
                        backgroundColor: '#FCFDFE',
                        fontSize: '13px',
                        color: '#1E293B',
                        lineHeight: 1.5,
                        resize: 'vertical',
                        fontFamily: 'inherit',
                      }}
                    />
                    {personNotesDraft.length > 1500 && (
                      <div style={{ marginTop: '4px', fontSize: '11.5px', fontWeight: 600, color: personNotesDraft.length > 1950 ? '#B45309' : '#64748B' }}>
                        {personNotesDraft.length > 1950
                          ? `⚠️ ${personNotesDraft.length} / 1 950 car. (plafond Monday sur la zone Notes) : cliquez sur « Clôturer le point » pour archiver l'intégralité dans l'historique illimité.`
                          : `${personNotesDraft.length} / 1 950 caractères`}
                      </div>
                    )}

                    {selectedPerson.updates.length > 0 && (
                      <div style={{ marginTop: '7px' }}>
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
                          Anciens points ({selectedPerson.updates.length})
                        </button>
                        {showPersonHistory && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '7px', maxHeight: '190px', overflowY: 'auto' }}>
                            {selectedPerson.updates.map((u) => (
                              <div key={u.id} style={{ padding: '8px 10px', borderRadius: '9px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '12px', color: '#334155', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '2px' }}>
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

                {/* Ajout express 1 ligne pour cette personne */}
                {!isViewerAccount && (
                  <div
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '13px',
                      border: '1.5px solid #BAE6FD',
                      padding: '8px 11px',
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
                          void handleQuickAdd(selectedPerson);
                        }
                      }}
                      placeholder={`Ajouter une action pour ${selectedPerson.name} (Entrée)…`}
                      style={{
                        flex: '1 1 200px',
                        minWidth: '160px',
                        border: 'none',
                        outline: 'none',
                        fontSize: '13px',
                        fontWeight: 600,
                        color: '#0B2D48',
                        backgroundColor: 'transparent',
                      }}
                    />
                    <input
                      type="date"
                      value={quickDue}
                      onChange={(e) => setQuickDue(e.target.value)}
                      style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', color: '#334155' }}
                    />
                    <button
                      type="button"
                      disabled={quickSubmitting || !quickTitle.trim()}
                      onClick={() => void handleQuickAdd(selectedPerson)}
                      style={{
                        padding: '7px 12px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: quickSubmitting || !quickTitle.trim() ? '#94A3B8' : '#0B2D48',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: quickSubmitting || !quickTitle.trim() ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Ajouter
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateModal({ person: selectedPerson, title: quickTitle, echeance: quickDue })}
                      title="Ouvrir la fiche complète (Description, Priorité, Pièces jointes PDF)"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '7px 10px',
                        borderRadius: '8px',
                        border: '1px solid #BAE6FD',
                        backgroundColor: '#F0F9FF',
                        color: '#0369A1',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <FileText size={13} color="#0097D7" /> + Description / PDF
                    </button>
                    {selectedPerson.isGroup && selectedPerson.memberNames.length > 0 && (
                      <div
                        style={{
                          flexBasis: '100%',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          gap: '5px',
                          paddingTop: '6px',
                          borderTop: '1px dashed #E2E8F0',
                        }}
                      >
                        <span style={{ fontSize: '11px', fontWeight: 800, color: '#475569' }}>
                          Attribuer cette action à :
                        </span>
                        <button
                          type="button"
                          onClick={() => setGroupQuickAssignees([])}
                          style={{
                            padding: '3px 9px',
                            borderRadius: '999px',
                            border: groupQuickAssignees.length === 0 ? '1.5px solid #4338CA' : '1px solid #CBD5E1',
                            backgroundColor: groupQuickAssignees.length === 0 ? '#EEF2FF' : '#FFFFFF',
                            color: groupQuickAssignees.length === 0 ? '#4338CA' : '#64748B',
                            fontSize: '11px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          👥 Tout le groupe
                        </button>
                        {selectedPerson.memberNames.map((member) => {
                          const picked = groupQuickAssignees.includes(member);
                          return (
                            <button
                              key={member}
                              type="button"
                              onClick={() =>
                                setGroupQuickAssignees((prev) =>
                                  prev.includes(member) ? prev.filter((x) => x !== member) : [...prev, member]
                                )
                              }
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 9px',
                                borderRadius: '999px',
                                border: picked ? '1.5px solid #0097D7' : '1px solid #CBD5E1',
                                backgroundColor: picked ? '#EBF6FC' : '#FFFFFF',
                                color: picked ? '#0B2D48' : '#475569',
                                fontSize: '11px',
                                fontWeight: picked ? 800 : 600,
                                cursor: 'pointer',
                              }}
                            >
                              {picked && <Check size={10} color="#0097D7" strokeWidth={3} />}
                              <span>{member}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {quickTitle.trim().length > 220 && (
                      <div style={{ flexBasis: '100%', fontSize: '11.5px', fontWeight: 600, color: '#0369A1', paddingLeft: '24px' }}>
                        ℹ️ Texte long ({quickTitle.trim().length} car.) : pas de limite — le titre court et tout le détail seront automatiquement enregistrés sans aucune perte.
                      </div>
                    )}
                  </div>
                )}

                {/* Barre de filtre par membre quand on consulte un Groupe */}
                {selectedPerson.isGroup && selectedPerson.memberNames.length > 0 && (
                  <div
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      padding: '8px 11px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '5px' }}>
                      <button
                        type="button"
                        onClick={() => setGroupMemberFilter('ALL')}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '999px',
                          border: groupMemberFilter === 'ALL' ? '1.5px solid #0B2D48' : '1px solid #CBD5E1',
                          backgroundColor: groupMemberFilter === 'ALL' ? '#0B2D48' : '#F8FAFC',
                          color: groupMemberFilter === 'ALL' ? '#FFFFFF' : '#334155',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        Tous ({personAllGroupActions.filter((a) => !a.isDone).length})
                      </button>
                      {selectedPerson.memberNames.map((member) => {
                        const active = groupMemberFilter === member;
                        const cnt = personAllGroupActions.filter(
                          (a) => !a.isDone && doesActionMatchSingleName(a, member)
                        ).length;
                        return (
                          <button
                            key={member}
                            type="button"
                            onClick={() => setGroupMemberFilter(active ? 'ALL' : member)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '999px',
                              border: active ? '1.5px solid #0097D7' : '1px solid #E2E8F0',
                              backgroundColor: active ? '#EBF6FC' : '#FFFFFF',
                              color: active ? '#0B2D48' : '#475569',
                              fontSize: '11.5px',
                              fontWeight: active ? 800 : 700,
                              cursor: 'pointer',
                            }}
                          >
                            {member.split(/\s+/)[0]} ({cnt})
                          </button>
                        );
                      })}
                    </div>

                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: '#475569',
                        cursor: 'pointer',
                        userSelect: 'none',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={includeMemberSoloActions}
                        onChange={(e) => setIncludeMemberSoloActions(e.target.checked)}
                        style={{ accentColor: '#0097D7', cursor: 'pointer' }}
                      />
                      <span>+ Actions hors groupe des membres</span>
                    </label>
                  </div>
                )}

                {/* Actions ouvertes (triées en fonction du prochain point) + Bloc Terminées pliable */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0B2D48' }}>
                      Actions en cours ({personOpenActions.length})
                    </span>
                    {selectedPerson.prochainPoint && (
                      <span style={{ fontSize: '11.5px', color: '#64748B' }}>
                        Triées par urgence puis avant le point du {formatShortFrDate(selectedPerson.prochainPoint)}
                      </span>
                    )}
                  </div>

                  {personOpenActions.length === 0 ? (
                    <div style={{ backgroundColor: '#FFFFFF', borderRadius: '13px', border: '1px dashed #CBD5E1', padding: '24px 16px', textAlign: 'center', fontSize: '13px', color: '#64748B' }}>
                      Aucune action ouverte pour {selectedPerson.name}.
                    </div>
                  ) : (
                    personOpenActions.map((it) =>
                      renderActionRow(it, {
                        hideSingleOwner: !selectedPerson.isGroup,
                        nextPointIso: selectedPerson.prochainPoint,
                        activeGroup: selectedPerson.isGroup ? selectedPerson : null,
                      })
                    )
                  )}

                  {renderDoneSection(
                    personDoneActions,
                    personDoneOpen,
                    () => setPersonDoneOpen((v) => !v),
                    true
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* ONGLET 2 : PLAN D'ACTION GLOBAL (LISTE OU GROUPÉ PAR SERVICE)       */}
      {/* =================================================================== */}
      {activeTab === 'plan' && (
        <>
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            {/* Pilules services dynamiques */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setSelectedService('ALL')}
                style={{
                  padding: '5px 11px',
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
                const st = serviceStats.get(normStr(srv.value)) || { open: 0, overdue: 0 };
                const active = normStr(selectedService) === normStr(srv.value);
                return (
                  <button
                    key={srv.value}
                    type="button"
                    onClick={() => setSelectedService(active ? 'ALL' : srv.value)}
                    style={{
                      padding: '5px 10px',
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
                    <span style={{ fontSize: '10.5px', fontWeight: 800, opacity: 0.75 }}>{st.open}</span>
                    {st.overdue > 0 && (
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#DC2626' }} />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Recherche + Personne + Bascule Liste / Par service */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', paddingTop: '8px', borderTop: '1px solid #F1F5F9' }}>
              <div style={{ position: 'relative', flex: '1 1 200px', minWidth: '170px' }}>
                <Search size={14} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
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
                    style={{ position: 'absolute', right: '7px', top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748B' }}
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
                minWidth="175px"
                icon={<Users size={13} color="#0097D7" />}
              />

              <div style={{ display: 'inline-flex', padding: '3px', borderRadius: '9px', backgroundColor: '#F1F5F9', marginLeft: 'auto' }}>
                {[
                  { id: 'list' as PlanGroupMode, label: 'Liste', icon: List },
                  { id: 'service' as PlanGroupMode, label: 'Par service', icon: Building2 },
                ].map((m) => {
                  const Icon = m.icon;
                  const act = planGroupMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPlanGroupMode(m.id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '5px 10px',
                        borderRadius: '7px',
                        border: 'none',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        backgroundColor: act ? '#FFFFFF' : 'transparent',
                        color: act ? '#0B2D48' : '#64748B',
                        boxShadow: act ? '0 1px 2px rgba(11, 45, 72, 0.08)' : 'none',
                      }}
                    >
                      <Icon size={13} /> {m.label}
                    </button>
                  );
                })}
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Réinitialiser
                </button>
              )}
            </div>
          </div>

          {/* Barre d'ajout express globale (avec sélecteur de personne!) */}
          {!isViewerAccount && (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '13px',
                border: '1.5px solid #BAE6FD',
                padding: '8px 11px',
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
                placeholder="Ajout rapide d'une action (Entrée)…"
                style={{
                  flex: '1 1 200px',
                  minWidth: '160px',
                  border: 'none',
                  outline: 'none',
                  fontSize: '13px',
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
                minWidth="160px"
                icon={<Users size={13} color="#0097D7" />}
              />
              {selectedService === 'ALL' && (
                <FacilitySelect
                  value={quickService}
                  options={serviceSelectOptions}
                  onChange={setQuickService}
                  compact
                  minWidth="145px"
                />
              )}
              <input
                type="date"
                value={quickDue}
                onChange={(e) => setQuickDue(e.target.value)}
                style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', color: '#334155' }}
              />
              <button
                type="button"
                disabled={quickSubmitting || !quickTitle.trim()}
                onClick={() => void handleQuickAdd()}
                style={{
                  padding: '7px 13px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: quickSubmitting || !quickTitle.trim() ? '#94A3B8' : '#0B2D48',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: quickSubmitting || !quickTitle.trim() ? 'not-allowed' : 'pointer',
                }}
              >
                Ajouter
              </button>
              <button
                type="button"
                onClick={() => {
                  const foundP = quickOwnerKey.startsWith('p:')
                    ? peopleMeetings.find((p) => p.id === quickOwnerKey.slice(2))
                    : undefined;
                  openCreateModal({
                    person: foundP,
                    service: selectedService !== 'ALL' ? selectedService : foundP?.service || quickService,
                    title: quickTitle,
                    echeance: quickDue,
                  });
                }}
                title="Ouvrir la fiche complète (Description, Priorité, Pièces jointes PDF)"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: '1px solid #BAE6FD',
                  backgroundColor: '#F0F9FF',
                  color: '#0369A1',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <FileText size={13} color="#0097D7" /> + Description / PDF
              </button>
              {quickTitle.trim().length > 220 && (
                <div style={{ flexBasis: '100%', fontSize: '11.5px', fontWeight: 600, color: '#0369A1', paddingLeft: '24px' }}>
                  ℹ️ Texte long ({quickTitle.trim().length} car.) : pas de limite — le titre court et tout le détail seront automatiquement enregistrés sans aucune perte.
                </div>
              )}
            </div>
          )}

          {/* Liste des actions ouvertes (ou groupées par service) + Bloc Terminées toujours accessible */}
          {kpiFilter !== 'done' && (
            planOpenItems.length === 0 ? (
              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px dashed #CBD5E1', padding: '32px 20px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
                Aucune action ouverte ne correspond à ces filtres.
              </div>
            ) : planGroupMode === 'list' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {planOpenItems.map((it) => renderActionRow(it))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '13px' }}>
                {groupedByService.map(({ meta, items, overdueCount }) => (
                  <div
                    key={meta.value}
                    style={{
                      backgroundColor: '#F8FAFC',
                      borderRadius: '14px',
                      border: `1px solid ${meta.border}`,
                      padding: '11px 12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '9px', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                        <span>{meta.emoji}</span>
                        <span style={{ fontSize: '14.5px', fontWeight: 900, color: meta.color }}>{meta.value}</span>
                        <span style={{ padding: '1px 7px', borderRadius: '999px', fontSize: '11px', fontWeight: 800, backgroundColor: '#FFFFFF', color: meta.color }}>
                          {items.length}
                        </span>
                        {overdueCount > 0 && (
                          <span style={{ padding: '1px 7px', borderRadius: '999px', fontSize: '11px', fontWeight: 800, backgroundColor: '#FEF2F2', color: '#B91C1C' }}>
                            {overdueCount} en retard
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
                            padding: '5px 9px',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: meta.color,
                            color: '#FFFFFF',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Plus size={12} /> Ajouter
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                      {items.map((it) => renderActionRow(it, { hideServiceBadge: true }))}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {renderDoneSection(
            planDoneItems,
            kpiFilter === 'done' || planDoneOpen,
            () => {
              if (kpiFilter === 'done') setKpiFilter('none');
              else setPlanDoneOpen((v) => !v);
            }
          )}
        </>
      )}

      {isViewerAccount && (
        <div style={{ padding: '8px 12px', borderRadius: '10px', backgroundColor: '#FFFBEB', border: '1px solid #FDE68A', fontSize: '12px', color: '#92400E', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <ShieldAlert size={14} /> Mode observateur Monday (lecture seule)
        </div>
      )}

      {/* =================================================================== */}
      {/* MODALE 1 : AJOUTER / MODIFIER UN INTERLOCUTEUR 1-TO-1               */}
      {/* =================================================================== */}
      {addPersonOpen && (
        <div
          onClick={() => {
            setAddPersonOpen(false);
            setEditingPerson(null);
            setConfirmArchivePerson(false);
          }}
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
              maxWidth: '640px',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 24px 60px rgba(11, 45, 72, 0.28)',
            }}
          >
            <div
              style={{
                background: newPersonIsGroup
                  ? 'linear-gradient(135deg, #312E81 0%, #154C79 65%, #0097D7 100%)'
                  : 'linear-gradient(135deg, #0B2D48 0%, #154C79 100%)',
                color: '#FFFFFF',
                padding: '15px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexShrink: 0,
              }}
            >
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#BAE6FD', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {newPersonIsGroup ? 'Réunion multi-personnes' : 'Point individuel 1-to-1'}
                </div>
                <div style={{ fontSize: '16px', fontWeight: 800, marginTop: '2px' }}>
                  {editingPerson
                    ? `Modifier — ${editingPerson.name}`
                    : newPersonIsGroup
                      ? 'Créer un groupe / réunion'
                      : 'Ajouter un interlocuteur 1-to-1'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddPersonOpen(false);
                  setEditingPerson(null);
                  setConfirmArchivePerson(false);
                }}
                style={{ width: '32px', height: '32px', borderRadius: '9px', border: '1px solid rgba(255,255,255,0.22)', backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={17} />
              </button>
            </div>

            <form
              id="plan-person-form"
              onSubmit={handleCreateOrEditPerson}
              style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '15px', overflowY: 'auto', flex: 1 }}
            >
              {/* Bascule claire 1 personne / Groupe multi-personnes */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                {[
                  {
                    isGrp: false,
                    title: '👤 1 personne (1-to-1)',
                    sub: 'Suivi individuel classique',
                    accent: '#0097D7',
                    bg: '#F0F9FF',
                  },
                  {
                    isGrp: true,
                    title: '👥 Groupe / Réunion',
                    sub: 'Plusieurs personnes + attribution par membre',
                    accent: '#4338CA',
                    bg: '#EEF2FF',
                  },
                ].map((opt) => {
                  const act = newPersonIsGroup === opt.isGrp;
                  return (
                    <button
                      key={String(opt.isGrp)}
                      type="button"
                      onClick={() => setNewPersonIsGroup(opt.isGrp)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: '11px',
                        border: act ? `2px solid ${opt.accent}` : '1.5px solid #E2E8F0',
                        backgroundColor: act ? opt.bg : '#FFFFFF',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#0B2D48' }}>{opt.title}</div>
                      <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px' }}>{opt.sub}</div>
                    </button>
                  );
                })}
              </div>

              {/* ÉTAPE 1 : Nom (ou choix du collaborateur en mode 1-to-1) */}
              {!newPersonIsGroup ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                        1. Collaborateur Monday ({assignableUsers.length} comptes)
                      </label>
                      <FacilitySelect
                        value={newPersonMondayId}
                        options={mondayUserSelectOptions}
                        searchable
                        minWidth="100%"
                        onChange={(uid) => {
                          setNewPersonMondayId(uid);
                          const found = assignableUsers.find((u) => u.id === uid);
                          if (found) {
                            setNewPersonName(found.name);
                            if (found.email) setNewPersonEmail(found.email);
                          }
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                        Nom affiché *
                      </label>
                      <input
                        type="text"
                        required
                        value={newPersonName}
                        onChange={(e) => setNewPersonName(e.target.value)}
                        placeholder="Ex : Stéphanie MOREAU, Natacha Thomas…"
                        style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '13px', fontWeight: 600, color: '#0B2D48' }}
                      />
                    </div>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                      📧 Adresse e-mail (pour les récapitulatifs — utile si hors Monday)
                    </label>
                    <input
                      type="email"
                      value={newPersonEmail}
                      onChange={(e) => setNewPersonEmail(e.target.value)}
                      placeholder="Ex : smoreau@groupefacility.fr"
                      style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '13px', fontWeight: 600, color: '#0B2D48' }}
                    />
                    <div style={{ fontSize: '11px', color: '#64748B', marginTop: '4px' }}>
                      {newPersonMondayId
                        ? 'Synchronisée avec le compte Monday (modifiable si vous souhaitez utiliser une autre adresse).'
                        : 'Mémorisée sur la fiche pour pré-remplir automatiquement l’envoi des récapitulatifs.'}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                      1. Nom du groupe / de la réunion *
                    </label>
                    <input
                      type="text"
                      required
                      value={newPersonName}
                      onChange={(e) => setNewPersonName(e.target.value)}
                      placeholder="Ex : CODIR Direction, Équipe Responsables de Secteur, Point Atelier…"
                      style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '13.5px', fontWeight: 700, color: '#0B2D48' }}
                    />
                  </div>

                  {/* ÉTAPE 2 : Membres du groupe (grille 2 colonnes claire avec avatars + cases à cocher) */}
                  <div style={{ backgroundColor: '#F8FAFC', border: '1.5px solid #E2E8F0', borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48' }}>
                        2. Membres du groupe{' '}
                        <span style={{ color: '#4338CA' }}>({newGroupMembers.length} sélectionné{newGroupMembers.length > 1 ? 's' : ''})</span>
                      </span>
                      <div style={{ position: 'relative', minWidth: '210px', flex: '0 1 250px' }}>
                        <Search size={13} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                        <input
                          type="text"
                          value={newGroupMemberSearch}
                          onChange={(e) => setNewGroupMemberSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newGroupMemberSearch.trim()) {
                              e.preventDefault();
                              const val = newGroupMemberSearch.trim();
                              if (!newGroupMembers.some((m) => normStr(m) === normStr(val))) {
                                setNewGroupMembers((prev) => [...prev, val]);
                              }
                              setNewGroupMemberSearch('');
                            }
                          }}
                          placeholder="Filtrer ou taper un nom + Entrée…"
                          style={{ width: '100%', boxSizing: 'border-box', padding: '6px 9px 6px 28px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', color: '#0B2D48' }}
                        />
                      </div>
                    </div>

                    {newGroupMembers.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', paddingBottom: '6px', borderBottom: '1px dashed #CBD5E1' }}>
                        {newGroupMembers.map((m) => (
                          <span
                            key={m}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '3px 9px 3px 4px',
                              borderRadius: '999px',
                              backgroundColor: '#EEF2FF',
                              border: '1px solid #A5B4FC',
                              color: '#312E81',
                              fontSize: '11.5px',
                              fontWeight: 800,
                            }}
                          >
                            <PersonAvatar name={m} photoThumb={getPhotoForName(m)} size={18} radius="50%" />
                            <span>{m}</span>
                            <button
                              type="button"
                              onClick={() => setNewGroupMembers((prev) => prev.filter((x) => x !== m))}
                              style={{ border: 'none', background: 'transparent', color: '#6366F1', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '6px', maxHeight: '175px', overflowY: 'auto', paddingRight: '2px' }}>
                      {assignableUsers
                        .filter((u) => {
                          const q = normStr(newGroupMemberSearch);
                          return !q || normStr(`${u.name} ${u.email}`).includes(q);
                        })
                        .map((u) => {
                          const picked = newGroupMembers.some((m) => normStr(m) === normStr(u.name));
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() =>
                                setNewGroupMembers((prev) =>
                                  picked
                                    ? prev.filter((x) => normStr(x) !== normStr(u.name))
                                    : [...prev, u.name]
                                )
                              }
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '7px 9px',
                                borderRadius: '10px',
                                border: picked ? '1.5px solid #0097D7' : '1px solid #E2E8F0',
                                backgroundColor: picked ? '#EBF6FC' : '#FFFFFF',
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <span
                                style={{
                                  width: '16px',
                                  height: '16px',
                                  borderRadius: '4px',
                                  border: picked ? '1.5px solid #0097D7' : '1.5px solid #94A3B8',
                                  backgroundColor: picked ? '#0097D7' : '#FFFFFF',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {picked && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                              </span>
                              <PersonAvatar name={u.name} photoThumb={u.photoThumb} size={24} radius="50%" />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '12px', fontWeight: 700, color: '#0B2D48', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {u.name}
                                </div>
                                {u.email && (
                                  <div style={{ fontSize: '10.5px', color: '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {u.email}
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                    </div>

                    {newGroupMemberSearch.trim() &&
                      !assignableUsers.some((u) => normStr(u.name) === normStr(newGroupMemberSearch)) && (
                        <button
                          type="button"
                          onClick={() => {
                            const val = newGroupMemberSearch.trim();
                            if (!newGroupMembers.some((m) => normStr(m) === normStr(val))) {
                              setNewGroupMembers((prev) => [...prev, val]);
                            }
                            setNewGroupMemberSearch('');
                          }}
                          style={{ alignSelf: 'flex-start', padding: '5px 10px', borderRadius: '8px', border: '1px solid #BAE6FD', backgroundColor: '#F0F9FF', color: '#0369A1', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          + Ajouter « {newGroupMemberSearch.trim()} » (hors Monday)
                        </button>
                      )}
                  </div>
                </>
              )}

              {/* ÉTAPE 3 : Service (pilules visibles directement — zéro chevauchement !) */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48' }}>
                    {newPersonIsGroup ? '3. Service / Pôle concerné' : '2. Service / Pôle concerné'}
                  </label>
                  {!addingPersonCustomService && (
                    <button
                      type="button"
                      onClick={() => setAddingPersonCustomService(true)}
                      style={{ border: 'none', background: 'transparent', color: '#0097D7', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                    >
                      + Autre service
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {availableServices.map((srv) => {
                    const active = normStr(newPersonService) === normStr(srv.value);
                    return (
                      <button
                        key={srv.value}
                        type="button"
                        onClick={() => setNewPersonService(srv.value)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '6px 10px',
                          borderRadius: '999px',
                          border: active ? `1.5px solid ${srv.color}` : '1px solid #E2E8F0',
                          backgroundColor: active ? srv.bg : '#FFFFFF',
                          color: active ? srv.color : '#475569',
                          fontSize: '12px',
                          fontWeight: active ? 800 : 600,
                          cursor: 'pointer',
                        }}
                      >
                        <span>{srv.emoji}</span>
                        <span>{srv.value}</span>
                      </button>
                    );
                  })}
                </div>
                {addingPersonCustomService && (
                  <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                    <input
                      type="text"
                      value={personCustomServiceInput}
                      onChange={(e) => setPersonCustomServiceInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreatePersonCustomService();
                        }
                      }}
                      placeholder="Nom du nouveau service…"
                      style={{ flex: 1, padding: '7px 10px', borderRadius: '8px', border: '1.5px solid #0097D7', fontSize: '12.5px', color: '#0B2D48' }}
                    />
                    <button type="button" onClick={handleCreatePersonCustomService} style={{ padding: '7px 12px', borderRadius: '8px', border: 'none', backgroundColor: '#0097D7', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                      Ajouter
                    </button>
                  </div>
                )}
              </div>

              {/* ÉTAPE 4 : Rythme & Prochain point */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                    Rythme des points
                  </label>
                  <FacilitySelect value={newPersonFreq} options={frequencySelectOptions} minWidth="100%" onChange={setNewPersonFreq} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                    Date du prochain point
                  </label>
                  <input
                    type="date"
                    value={newPersonNextDate}
                    onChange={(e) => setNewPersonNextDate(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '13px', color: '#0B2D48' }}
                  />
                </div>
              </div>
            </form>

            {/* Pied de modale fixe */}
            <div style={{ padding: '12px 20px', borderTop: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flexShrink: 0 }}>
              <div>
                {editingPerson &&
                  (confirmArchivePerson ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#B91C1C' }}>Supprimer ?</span>
                      <button type="button" disabled={creatingPerson} onClick={() => void handleArchivePerson()} style={{ padding: '5px 9px', borderRadius: '7px', border: 'none', backgroundColor: '#DC2626', color: '#FFFFFF', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}>
                        Oui
                      </button>
                      <button type="button" onClick={() => setConfirmArchivePerson(false)} style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '11.5px', cursor: 'pointer' }}>
                        Non
                      </button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setConfirmArchivePerson(true)} title="Supprimer de la liste (archivé dans Monday)" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #FECACA', backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                      <Trash2 size={13} /> Supprimer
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
                  style={{ padding: '8px 14px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Annuler
                </button>
                <button type="submit" form="plan-person-form" disabled={creatingPerson} style={{ padding: '8px 18px', borderRadius: '9px', border: 'none', backgroundColor: newPersonIsGroup ? '#4338CA' : '#0B2D48', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, cursor: creatingPerson ? 'wait' : 'pointer' }}>
                  {creatingPerson
                    ? 'Enregistrement…'
                    : editingPerson
                      ? 'Enregistrer'
                      : newPersonIsGroup
                        ? 'Créer le groupe'
                        : 'Ajouter'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODALE 2 : CRÉER / ÉDITER UNE ACTION (ÉPURÉE, SANS CONFIDENTIEL)    */}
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
              borderRadius: '18px',
              width: '100%',
              maxWidth: editingItem ? '920px' : '580px',
              maxHeight: '92vh',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 24px 60px rgba(11, 45, 72, 0.28)',
            }}
          >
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
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#7DD3FC', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {editingItem ? `Fiche Action · ${editingItem.service}` : 'Nouvelle action'}
                </div>
                <div style={{ fontSize: '16px', fontWeight: 800, marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {editingItem ? editingItem.name : 'Ajouter une action'}
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                style={{ width: '32px', height: '32px', borderRadius: '9px', border: '1px solid rgba(255,255,255,0.22)', backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              >
                <X size={17} />
              </button>
            </div>

            <div
              style={{
                overflowY: 'auto',
                padding: '18px 20px',
                display: 'grid',
                gridTemplateColumns: editingItem ? 'repeat(auto-fit, minmax(300px, 1fr))' : '1fr',
                gap: '18px',
              }}
            >
              <form id="plan-action-form" onSubmit={handleSubmitModal} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <textarea
                    rows={draft.name.length > 75 ? 2 : 1}
                    required
                    autoFocus={!editingItem}
                    disabled={isViewerAccount}
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value.replace(/\r?\n/g, ' ') }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const form = e.currentTarget.form;
                        if (form) form.requestSubmit();
                      }
                    }}
                    placeholder="Quelle est l’action à mener ? *"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '10px 13px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '14px', fontWeight: 700, color: '#0B2D48', lineHeight: 1.4, resize: 'vertical', fontFamily: 'inherit', overflowWrap: 'anywhere' }}
                  />
                  {draft.name.trim().length > 220 && (
                    <div style={{ marginTop: '4px', fontSize: '11.5px', fontWeight: 600, color: '#0369A1' }}>
                      ℹ️ Titre long ({draft.name.trim().length} car.) : la suite sera automatiquement placée dans Description à l’enregistrement (limite Monday : 255 car.).
                    </div>
                  )}
                </div>

                {/* Personne(s) concernée(s) — annuaire Monday en direct */}
                <div ref={peoplePickerRef} style={{ position: 'relative' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>
                    Personne(s) concernée(s)
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 9px',
                      borderRadius: '10px',
                      border: peoplePickerOpen ? '1.5px solid #0097D7' : '1.5px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      minHeight: '38px',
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
                          padding: '2.5px 8px 2.5px 3px',
                          borderRadius: '999px',
                          backgroundColor: '#EBF6FC',
                          border: '1px solid #BAE6FD',
                          color: '#0B2D48',
                          fontSize: '12px',
                          fontWeight: 700,
                        }}
                      >
                        <PersonAvatar name={p.name} photoThumb={p.photoThumb} size={19} radius="50%" />
                        <span>{p.name}</span>
                        {!isViewerAccount && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); removePersonChip(idx); }} style={{ border: 'none', background: 'transparent', color: '#64748B', cursor: 'pointer', padding: 0, display: 'inline-flex' }}>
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
                              addPersonChip({ id: firstMatch.id, name: firstMatch.name, photoThumb: firstMatch.photoThumb });
                            } else {
                              addPersonChip({ name: peopleSearch.trim() });
                            }
                          }
                        }}
                        placeholder={selectedPeople.length ? '+ Ajouter…' : 'Choisir un collaborateur Monday ou taper un nom…'}
                        style={{ flex: '1 1 130px', border: 'none', outline: 'none', fontSize: '12.5px', color: '#0B2D48', minWidth: '110px' }}
                      />
                    )}
                  </div>

                  {peoplePickerOpen && !isViewerAccount && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 4px)',
                        left: 0,
                        right: 0,
                        zIndex: 45,
                        borderRadius: '10px',
                        border: '1px solid #BAE6FD',
                        backgroundColor: '#FFFFFF',
                        boxShadow: '0 12px 28px rgba(11, 45, 72, 0.18)',
                        maxHeight: '185px',
                        overflowY: 'auto',
                        padding: '5px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 7px 5px', fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>
                        <span>Collaborateurs Monday ({filteredDirectoryForPicker.length})</span>
                        <button type="button" onClick={() => setPeoplePickerOpen(false)} style={{ border: 'none', background: 'transparent', color: '#0097D7', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}>
                          Fermer
                        </button>
                      </div>
                      {filteredDirectoryForPicker.slice(0, 15).map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            addPersonChip({ id: u.id, name: u.name, photoThumb: u.photoThumb });
                            setPeoplePickerOpen(false);
                          }}
                          style={{ width: '100%', textAlign: 'left', padding: '5px 8px', borderRadius: '8px', border: 'none', backgroundColor: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12.5px', fontWeight: 700, color: '#0B2D48' }}>
                            <PersonAvatar name={u.name} photoThumb={u.photoThumb} size={22} radius="50%" />
                            <span>{u.name}</span>
                          </span>
                          {u.title && <span style={{ fontSize: '10.5px', color: '#64748B' }}>{u.title}</span>}
                        </button>
                      ))}
                      {peopleSearch.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            addPersonChip({ name: peopleSearch.trim() });
                            setPeoplePickerOpen(false);
                          }}
                          style={{ width: '100%', textAlign: 'left', padding: '7px 8px', borderRadius: '8px', border: 'none', backgroundColor: '#F0F9FF', color: '#0369A1', fontSize: '12px', fontWeight: 700, cursor: 'pointer', marginTop: '3px' }}
                        >
                          + Ajouter « {peopleSearch.trim()} » (hors Monday)
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Service */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
                    <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569' }}>Service</label>
                    {!isViewerAccount && !addingCustomService && (
                      <button type="button" onClick={() => setAddingCustomService(true)} style={{ border: 'none', background: 'transparent', color: '#0097D7', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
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
                        placeholder="Ex : QHSE, Commercial…"
                        style={{ flex: 1, padding: '6px 10px', borderRadius: '8px', border: '1.5px solid #0097D7', fontSize: '12.5px', color: '#0B2D48' }}
                      />
                      <button type="button" onClick={handleCreateCustomService} style={{ padding: '6px 11px', borderRadius: '8px', border: 'none', backgroundColor: '#0097D7', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                        Ajouter
                      </button>
                    </div>
                  )}
                </div>

                {/* Échéance (+ raccourci Prochain point!) & Priorité */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px', gap: '4px', flexWrap: 'wrap' }}>
                      <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569' }}>Échéance</label>
                      {!isViewerAccount && (
                        <div style={{ display: 'inline-flex', gap: '4px', flexWrap: 'wrap' }}>
                          {modalPresetNextDate && (
                            <button
                              type="button"
                              onClick={() => setDraft((d) => ({ ...d, echeance: modalPresetNextDate }))}
                              style={{ padding: '1px 6px', borderRadius: '6px', border: '1px solid #93C5FD', backgroundColor: '#EFF6FF', color: '#1D4ED8', fontSize: '10.5px', fontWeight: 800, cursor: 'pointer' }}
                            >
                              Prochain point
                            </button>
                          )}
                          {[
                            { lbl: 'Demain', d: 1 },
                            { lbl: '+7 j', d: 7 },
                          ].map((q) => (
                            <button
                              key={q.lbl}
                              type="button"
                              onClick={() => setDraft((d) => ({ ...d, echeance: addDaysLocalIso(q.d) }))}
                              style={{ padding: '1px 6px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0B2D48', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}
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
                      style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '12.5px', color: '#0B2D48' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>Priorité</label>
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

                {/* Description */}
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>
                    Description / Notes
                  </label>
                  <textarea
                    rows={3}
                    disabled={isViewerAccount}
                    value={draft.avancement}
                    onChange={(e) => setDraft((d) => ({ ...d, avancement: e.target.value }))}
                    placeholder="Détails, décision, point de blocage…"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '13px', color: '#0B2D48', resize: 'vertical', fontFamily: 'inherit' }}
                  />
                  {draft.avancement.length > 1500 && (
                    <div style={{ marginTop: '4px', fontSize: '11.5px', fontWeight: 600, color: '#0369A1' }}>
                      {draft.avancement.length > 1950
                        ? `ℹ️ ${draft.avancement.length} car. : l'intégralité du texte sera aussi archivée automatiquement dans l'Historique (aucune coupure).`
                        : `${draft.avancement.length} / 1 950 caractères`}
                    </div>
                  )}
                </div>

                {/* Pièces jointes PDF */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
                    <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569' }}>
                      📎 Pièces jointes (PDF, devis, photos)
                    </label>
                    {!isViewerAccount && (
                      <button
                        type="button"
                        disabled={uploadingModalFile}
                        onClick={() => modalFileInputRef.current?.click()}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px', borderRadius: '8px', border: '1px dashed #0097D7', backgroundColor: '#F0F9FF', color: '#0369A1', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        <Upload size={12} /> {uploadingModalFile ? 'Envoi…' : 'Joindre un fichier'}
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

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {editingItem?.attachments.map((att) => (
                      <a key={att.id} href={att.url || '#'} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', borderRadius: '9px', backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', color: '#047857', fontSize: '12px', fontWeight: 700, textDecoration: 'none' }}>
                        <FileText size={12} /> {att.name} <ExternalLink size={11} />
                      </a>
                    ))}
                    {queuedFiles.map((f, idx) => (
                      <span key={`${f.name}_${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 9px', borderRadius: '9px', backgroundColor: '#F0F9FF', border: '1px solid #BAE6FD', color: '#0369A1', fontSize: '12px', fontWeight: 700 }}>
                        <Paperclip size={12} /> {f.name}
                        <button type="button" onClick={() => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))} style={{ border: 'none', background: 'transparent', color: '#64748B', cursor: 'pointer', padding: 0 }}>
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {editingItem && (
                  <div style={{ maxWidth: '200px' }}>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>Statut</label>
                    <FacilitySelect
                      value={draft.statut}
                      options={statusSelectOptions}
                      disabled={isViewerAccount}
                      compact
                      minWidth="180px"
                      onChange={(val) => setDraft((d) => ({ ...d, statut: val as PlanActionStatus }))}
                    />
                  </div>
                )}
              </form>

              {editingItem && (
                <div style={{ display: 'flex', flexDirection: 'column', backgroundColor: '#F8FAFC', borderRadius: '13px', border: '1px solid #E2E8F0', padding: '13px', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '13px', color: '#0B2D48' }}>
                      <History size={15} color="#0097D7" /> Historique ({editingItem.updates.length})
                    </div>
                    <a href={`${BOARD_PLAN_ACTION_URL}/pulses/${editingItem.id}`} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#0097D7', textDecoration: 'none' }}>
                      Monday <ExternalLink size={11} />
                    </a>
                  </div>

                  {!isViewerAccount && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <textarea
                        rows={2}
                        value={newUpdateText}
                        onChange={(e) => setNewUpdateText(e.target.value)}
                        placeholder="Ajouter une note d’avancement…"
                        style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '9px', border: '1.5px solid #CBD5E1', fontSize: '12.5px', color: '#0B2D48', backgroundColor: '#FFFFFF', fontFamily: 'inherit' }}
                      />
                      <button
                        type="button"
                        disabled={sendingUpdate || !newUpdateText.trim()}
                        onClick={() => void handleAddMeetingNote()}
                        style={{ alignSelf: 'flex-end', display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 11px', borderRadius: '8px', border: 'none', backgroundColor: sendingUpdate || !newUpdateText.trim() ? '#94A3B8' : '#0097D7', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: sendingUpdate || !newUpdateText.trim() ? 'not-allowed' : 'pointer' }}
                      >
                        <Send size={12} /> {sendingUpdate ? 'Envoi…' : 'Publier'}
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', maxHeight: '280px', overflowY: 'auto' }}>
                    {editingItem.updates.length === 0 ? (
                      <div style={{ padding: '18px 10px', textAlign: 'center', fontSize: '12px', color: '#64748B', border: '1px dashed #CBD5E1', borderRadius: '9px', backgroundColor: '#FFFFFF' }}>
                        Aucun commentaire pour l’instant.
                      </div>
                    ) : (
                      editingItem.updates.map((u) => (
                        <div key={u.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '9px', border: '1px solid #E2E8F0', padding: '9px 11px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48' }}>{u.creatorName}</span>
                            <span style={{ fontSize: '10.5px', color: '#64748B' }}>{formatDateTimeFr(u.createdAt)}</span>
                          </div>
                          <div style={{ fontSize: '12.5px', color: '#334155', whiteSpace: 'pre-wrap', lineHeight: 1.4, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{u.textBody}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div style={{ padding: '12px 20px', borderTop: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <div>
                {editingItem && !isViewerAccount && (
                  confirmArchive ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#B91C1C' }}>Archiver ?</span>
                      <button type="button" disabled={submittingModal} onClick={() => void handleArchiveItem()} style={{ padding: '5px 10px', borderRadius: '7px', border: 'none', backgroundColor: '#DC2626', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                        Oui
                      </button>
                      <button type="button" onClick={() => setConfirmArchive(false)} style={{ padding: '5px 9px', borderRadius: '7px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', cursor: 'pointer' }}>
                        Non
                      </button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setConfirmArchive(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 10px', borderRadius: '8px', border: '1px solid #FECACA', backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                      <Archive size={13} /> Archiver
                    </button>
                  )
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" onClick={closeModal} style={{ padding: '8px 13px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}>
                  Fermer
                </button>
                {!isViewerAccount && (
                  <button type="submit" form="plan-action-form" disabled={submittingModal} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '9px', border: 'none', backgroundColor: '#0B2D48', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, cursor: submittingModal ? 'wait' : 'pointer' }}>
                    <Check size={15} /> {submittingModal ? 'Enregistrement…' : editingItem ? 'Enregistrer' : 'Créer l’action'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* =================================================================== */}
      {/* MODALE 3 : ENVOYER LE RÉCAPITULATIF PAR E-MAIL (+ NOTIF HUB)        */}
      {/* =================================================================== */}
      {recapModalOpen && selectedPerson && (
        <div
          onClick={() => !sendingRecap && setRecapModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(11, 45, 72, 0.52)',
            backdropFilter: 'blur(3px)',
            zIndex: 9920,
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
              maxWidth: '600px',
              maxHeight: '90vh',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 24px 60px rgba(11, 45, 72, 0.28)',
            }}
          >
            <div
              style={{
                background: 'linear-gradient(135deg, #0B2D48 0%, #154C79 65%, #0097D7 100%)',
                color: '#FFFFFF',
                padding: '15px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#BAE6FD', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Envoi récapitulatif · {selectedPerson.isGroup ? 'Groupe' : 'Point 1-to-1'}
                </div>
                <div style={{ fontSize: '16px', fontWeight: 800, marginTop: '2px' }}>
                  📧 {selectedPerson.name}
                </div>
              </div>
              <button
                type="button"
                disabled={sendingRecap}
                onClick={() => setRecapModalOpen(false)}
                style={{ width: '32px', height: '32px', borderRadius: '9px', border: '1px solid rgba(255,255,255,0.22)', backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={17} />
              </button>
            </div>

            <div style={{ padding: '18px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Destinataires à puces propres (exactement comme Personne(s) concernée(s)) */}
              {(() => {
                const selfLow = (userEmail || '').trim().toLowerCase();
                const typedEmail = recapSearch.trim().toLowerCase();
                const hasTypedValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedEmail);
                const previewEmails = Array.from(
                  new Set([
                    ...recapRecipients.map((r) => r.email.toLowerCase()),
                    ...(hasTypedValid ? [typedEmail] : []),
                  ])
                );
                const linkedMondayEmail = !selectedPerson.isGroup
                  ? (
                      (selectedPerson.personIds[0]
                        ? assignableUsers.find((u) => u.id === selectedPerson.personIds[0])
                        : undefined) ||
                      assignableUsers.find((u) => normStr(u.name) === normStr(selectedPerson.name))
                    )?.email
                      ?.trim()
                      .toLowerCase() || ''
                  : '';
                const candidateToMemorize =
                  !selectedPerson.isGroup && !linkedMondayEmail && !isViewerAccount
                    ? previewEmails.find(
                        (em) =>
                          em !== selectedPerson.customEmail.toLowerCase() &&
                          (em !== selfLow || normStr(selectedPerson.name) === normStr(userName))
                      ) || ''
                    : '';

                return (
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <label style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48' }}>
                        Destinataire(s) ({recapRecipients.length})
                      </label>
                    </div>

                    <div ref={recapPickerRef} style={{ position: 'relative' }}>
                      <div
                        onClick={() => setRecapPickerOpen(true)}
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 9px',
                          borderRadius: '10px',
                          border: recapPickerOpen ? '1.5px solid #0097D7' : '1.5px solid #CBD5E1',
                          backgroundColor: '#FFFFFF',
                          minHeight: '40px',
                          cursor: 'text',
                        }}
                      >
                        {recapRecipients.map((r) => (
                          <span
                            key={r.email}
                            title={r.email}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '2.5px 8px 2.5px 4px',
                              borderRadius: '999px',
                              backgroundColor: '#EBF6FC',
                              border: '1px solid #BAE6FD',
                              color: '#0B2D48',
                              fontSize: '12px',
                              fontWeight: 700,
                            }}
                          >
                            <PersonAvatar name={r.name} photoThumb={getPhotoForName(r.name)} size={19} radius="50%" />
                            <span>{r.name}</span>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setRecapRecipients((prev) => prev.filter((x) => x.email !== r.email));
                              }}
                              style={{ border: 'none', background: 'transparent', color: '#64748B', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                        <input
                          type="text"
                          value={recapSearch}
                          onFocus={() => setRecapPickerOpen(true)}
                          onChange={(e) => {
                            setRecapSearch(e.target.value);
                            setRecapPickerOpen(true);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && recapSearch.trim()) {
                              e.preventDefault();
                              const clean = recapSearch.trim().toLowerCase();
                              const found = assignableUsers.find(
                                (u) =>
                                  u.email &&
                                  (normStr(u.name).includes(normStr(recapSearch)) ||
                                    u.email.toLowerCase().includes(clean)) &&
                                  !recapRecipients.some((r) => r.email === u.email.toLowerCase())
                              );
                              if (found && !clean.includes('@')) {
                                setRecapRecipients((prev) => [
                                  ...prev,
                                  { email: found.email.toLowerCase(), name: found.name },
                                ]);
                                setRecapSearch('');
                              } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
                                if (!recapRecipients.some((r) => r.email === clean)) {
                                  const chipLabel =
                                    !selectedPerson.isGroup && recapRecipients.length === 0
                                      ? selectedPerson.name
                                      : clean;
                                  setRecapRecipients((prev) => [...prev, { email: clean, name: chipLabel }]);
                                }
                                setRecapSearch('');
                              }
                            }
                          }}
                          placeholder={recapRecipients.length ? '+ Ajouter…' : 'Choisir un collaborateur ou saisir un e-mail…'}
                          style={{ flex: '1 1 130px', minWidth: '110px', border: 'none', outline: 'none', fontSize: '12.5px', color: '#0B2D48' }}
                        />
                      </div>

                      {recapPickerOpen && (
                        <div
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            left: 0,
                            right: 0,
                            zIndex: 45,
                            borderRadius: '10px',
                            border: '1px solid #BAE6FD',
                            backgroundColor: '#FFFFFF',
                            boxShadow: '0 12px 28px rgba(11, 45, 72, 0.18)',
                            maxHeight: '190px',
                            overflowY: 'auto',
                            padding: '5px',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 7px 5px', fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>
                            <span>Collaborateurs Monday avec e-mail</span>
                            <button type="button" onClick={() => setRecapPickerOpen(false)} style={{ border: 'none', background: 'transparent', color: '#0097D7', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}>
                              Fermer
                            </button>
                          </div>
                          {assignableUsers
                            .filter((u) => {
                              if (!u.email || !u.email.includes('@')) return false;
                              if (recapRecipients.some((r) => r.email === u.email.toLowerCase())) return false;
                              const q = normStr(recapSearch);
                              return !q || normStr(`${u.name} ${u.email}`).includes(q);
                            })
                            .slice(0, 15)
                            .map((u) => (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => {
                                  setRecapRecipients((prev) => [
                                    ...prev,
                                    { email: u.email.toLowerCase(), name: u.name },
                                  ]);
                                  setRecapSearch('');
                                  setRecapPickerOpen(false);
                                }}
                                style={{ width: '100%', textAlign: 'left', padding: '5px 8px', borderRadius: '8px', border: 'none', backgroundColor: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12.5px', fontWeight: 700, color: '#0B2D48' }}>
                                  <PersonAvatar name={u.name} photoThumb={u.photoThumb} size={22} radius="50%" />
                                  <span>{u.name}</span>
                                </span>
                                <span style={{ fontSize: '11px', color: '#64748B' }}>{u.email}</span>
                              </button>
                            ))}
                          {hasTypedValid &&
                            !recapRecipients.some((r) => r.email === typedEmail) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const chipLabel =
                                    !selectedPerson.isGroup && recapRecipients.length === 0
                                      ? selectedPerson.name
                                      : typedEmail;
                                  setRecapRecipients((prev) => [...prev, { email: typedEmail, name: chipLabel }]);
                                  setRecapSearch('');
                                  setRecapPickerOpen(false);
                                }}
                                style={{ width: '100%', textAlign: 'left', padding: '7px 8px', borderRadius: '8px', border: 'none', backgroundColor: '#F0F9FF', color: '#0369A1', fontSize: '12px', fontWeight: 700, cursor: 'pointer', marginTop: '3px' }}
                              >
                                + Ajouter « {typedEmail} » (hors Monday)
                              </button>
                            )}
                        </div>
                      )}

                      {candidateToMemorize && (
                        <label
                          style={{
                            marginTop: '7px',
                            padding: '7px 10px',
                            borderRadius: '9px',
                            backgroundColor: '#F0F9FF',
                            border: '1px solid #BAE6FD',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            fontSize: '12px',
                            fontWeight: 700,
                            color: '#0369A1',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={recapSaveCustomEmail}
                            onChange={(e) => setRecapSaveCustomEmail(e.target.checked)}
                            style={{ accentColor: '#0097D7' }}
                          />
                          <span>
                            💾 Mémoriser <strong>{candidateToMemorize}</strong> sur la fiche de{' '}
                            <strong>{selectedPerson.name}</strong> pour les prochains envois
                          </span>
                        </label>
                      )}

                      {recapRecipients.length === 0 && !hasTypedValid && (
                        <div style={{ marginTop: '5px', fontSize: '11.5px', color: '#B45309', fontWeight: 600 }}>
                          ℹ️ Aucune adresse e-mail détectée pour « {selectedPerson.name} » (hors Monday) — saisissez son adresse ci-dessus + Entrée (elle pourra être mémorisée automatiquement sur sa fiche).
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Message d'introduction */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '4px' }}>
                  Petit mot d’accompagnement (optionnel)
                </label>
                <textarea
                  rows={3}
                  value={recapIntro}
                  onChange={(e) => setRecapIntro(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 11px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '12.5px', color: '#0B2D48', fontFamily: 'inherit', resize: 'vertical' }}
                />
              </div>

              {/* Options de contenu & canaux */}
              <div style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '11px 13px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Contenu inclus dans le mail
                </div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0B2D48' }}>
                  ✅ Actions en cours ({personOpenActions.length})
                  {selectedPerson.prochainPoint ? ` · Prochain point le ${formatShortFrDate(selectedPerson.prochainPoint)}` : ''}
                </div>
                {personNotesDraft.trim() && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#0B2D48', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={recapIncludeNotes}
                      onChange={(e) => setRecapIncludeNotes(e.target.checked)}
                      style={{ accentColor: '#0097D7' }}
                    />
                    <span>Inclure les « Notes du point » (décocher si notes privées)</span>
                  </label>
                )}
                {personDoneActions.length > 0 && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#0B2D48', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={recapIncludeDone}
                      onChange={(e) => setRecapIncludeDone(e.target.checked)}
                      style={{ accentColor: '#0097D7' }}
                    />
                    <span>Inclure aussi les actions terminées ({personDoneActions.length})</span>
                  </label>
                )}
                {(() => {
                  const allFilesMap = new Map<string, string>();
                  (selectedPerson.attachments || []).forEach((f) => {
                    if (f.url) allFilesMap.set(f.id || f.name, f.name);
                  });
                  personOpenActions.forEach((a) =>
                    (a.attachments || []).forEach((f) => {
                      if (f.url) allFilesMap.set(f.id || f.name, f.name);
                    })
                  );
                  if (recapIncludeDone) {
                    personDoneActions.slice(0, 15).forEach((a) =>
                      (a.attachments || []).forEach((f) => {
                        if (f.url) allFilesMap.set(f.id || f.name, f.name);
                      })
                    );
                  }
                  const fileNames = Array.from(allFilesMap.values());
                  if (fileNames.length === 0) return null;
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 700, color: '#047857', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={recapIncludeAttachments}
                          onChange={(e) => setRecapIncludeAttachments(e.target.checked)}
                          style={{ accentColor: '#047857' }}
                        />
                        <span>📎 Joindre les PDF du point et des actions en pièce jointe ({fileNames.length})</span>
                      </label>
                      {recapIncludeAttachments && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', paddingLeft: '22px' }}>
                          {fileNames.slice(0, 6).map((nm, idx) => (
                            <span
                              key={`${nm}-${idx}`}
                              style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46' }}
                            >
                              📄 {nm}
                            </span>
                          ))}
                          {fileNames.length > 6 && (
                            <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>
                              +{fileNames.length - 6} autre(s) (max 6 pièces jointes / mail)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {/* Canaux d'envoi indépendants : E-mail et/ou Notification Hub & Monday */}
                {(() => {
                  const selfLow = (userEmail || '').trim().toLowerCase();
                  const typedLow = recapSearch.trim().toLowerCase();
                  const activeEmails = Array.from(
                    new Set([
                      ...recapRecipients.map((r) => r.email.toLowerCase()),
                      ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedLow) ? [typedLow] : []),
                    ])
                  );
                  const alreadyContainsSelf = Boolean(selfLow && activeEmails.includes(selfLow));
                  const activeSet = new Set(activeEmails);
                  const eligibleHubUsers = boardSubscribers.filter((u) =>
                    Boolean(u.email && activeSet.has(u.email.toLowerCase()))
                  );
                  return (
                    <div style={{ marginTop: '4px', paddingTop: '8px', borderTop: '1px dashed #CBD5E1', display: 'flex', flexDirection: 'column', gap: '7px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Canaux d’envoi
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 700, color: '#0B2D48', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={recapSendEmail}
                          onChange={(e) => setRecapSendEmail(e.target.checked)}
                          style={{ accentColor: '#0097D7' }}
                        />
                        <span>📧 Envoyer par e-mail (Brevo + pièces jointes PDF)</span>
                      </label>
                      {recapSendEmail && !alreadyContainsSelf && selfLow.includes('@') && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingLeft: '22px', fontSize: '12px', fontWeight: 600, color: '#475569', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={recapCopyMe}
                            onChange={(e) => setRecapCopyMe(e.target.checked)}
                            style={{ accentColor: '#0097D7' }}
                          />
                          <span>M’envoyer aussi une copie ({userEmail})</span>
                        </label>
                      )}
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12.5px', fontWeight: 700, color: '#0369A1', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={recapAlsoHubBell}
                          onChange={(e) => setRecapAlsoHubBell(e.target.checked)}
                          style={{ accentColor: '#0097D7', marginTop: '2px' }}
                        />
                        <span>
                          🔔 Envoyer une notification Hub (Notifs) &amp; Monday
                          <div style={{ fontSize: '11px', fontWeight: 600, color: eligibleHubUsers.length > 0 ? '#047857' : '#B45309', marginTop: '1px' }}>
                            {eligibleHubUsers.length > 0
                              ? `✓ Abonné(s) notifié(s) : ${eligibleHubUsers.map((u) => u.name).join(', ')}`
                              : 'ℹ️ Aucun destinataire sélectionné n’est abonné au tableau privé (seul l’e-mail partira).'}
                          </div>
                        </span>
                      </label>
                    </div>
                  );
                })()}
              </div>
            </div>

            <div style={{ padding: '12px 20px', borderTop: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() =>
                  printPlanActionReport(
                    `${selectedPerson.isGroup ? 'Réunion' : 'Point 1-to-1'} — ${selectedPerson.name}`,
                    `${selectedPerson.service} · ${selectedPerson.frequence}`,
                    recapIncludeDone ? [...personOpenActions, ...personDoneActions] : personOpenActions,
                    recapIncludeNotes ? personNotesDraft : ''
                  )
                }
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '7px 11px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#0B2D48', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                <Printer size={13} /> Aperçu / PDF
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  disabled={sendingRecap}
                  onClick={() => setRecapModalOpen(false)}
                  style={{ padding: '8px 13px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={sendingRecap || (!recapSendEmail && !recapAlsoHubBell)}
                  onClick={() => void handleSendRecap()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '9px', border: 'none', backgroundColor: '#0097D7', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, cursor: sendingRecap ? 'wait' : !recapSendEmail && !recapAlsoHubBell ? 'not-allowed' : 'pointer', opacity: !recapSendEmail && !recapAlsoHubBell ? 0.5 : 1 }}
                >
                  <Send size={13} />{' '}
                  {sendingRecap
                    ? 'Envoi en cours…'
                    : recapSendEmail && recapAlsoHubBell
                      ? 'Envoyer (Mail + Hub)'
                      : recapSendEmail
                        ? 'Envoyer par mail'
                        : 'Envoyer notif Hub'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
