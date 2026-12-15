import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Filter,
  History,
  List,
  Lock,
  MessageSquarePlus,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  User,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import { MondayDirectoryUser } from '../services/inboxService';
import {
  addPlanActionUpdate,
  archivePlanActionItem,
  BOARD_PLAN_ACTION_URL,
  canViewPlanActionItem,
  createPlanActionItem,
  exportPlanActionCsv,
  fetchPlanActionData,
  formatDateTimeFr,
  formatShortFrDate,
  getPriorityMeta,
  getServiceMeta,
  PLAN_ACTION_PRIORITIES,
  PLAN_ACTION_SERVICES,
  PLAN_ACTION_STATUSES,
  PlanActionInput,
  PlanActionItem,
  PlanActionPriority,
  PlanActionServiceName,
  PlanActionStatus,
  printPlanActionReport,
  updatePlanActionItem,
} from '../services/planActionService';

interface PlanActionHubViewProps {
  monday: any;
  userId?: string;
  userName?: string;
  userEmail?: string;
  isAdmin?: boolean;
  isViewerAccount?: boolean;
}

type KpiQuickFilter = 'none' | 'overdue' | 'due_soon' | 'in_progress' | 'blocked' | 'done';
type StatusFilterMode = 'active' | 'all' | PlanActionStatus;
type ViewMode = 'list' | 'meeting';

function normLow(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function emptyDraft(defaultOwner: string, defaultService?: PlanActionServiceName): PlanActionInput {
  return {
    name: '',
    service: defaultService || 'Parc véhicules',
    statut: 'À faire',
    priorite: 'Normale',
    responsableIds: [],
    pilote: '',
    demandeur: defaultOwner,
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
  const [boardSubscribers, setBoardSubscribers] = useState<MondayDirectoryUser[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<MondayDirectoryUser[]>([]);

  // Filtres & vue
  const [selectedService, setSelectedService] = useState<string>('ALL');
  const [kpiFilter, setKpiFilter] = useState<KpiQuickFilter>('none');
  const [statusFilter, setStatusFilter] = useState<StatusFilterMode>('active');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  // Animations / états optimistes
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [justSavedId, setJustSavedId] = useState<string | null>(null);

  // Modale Création / Détail & Historique
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PlanActionItem | null>(null);
  const [draft, setDraft] = useState<PlanActionInput>(() => emptyDraft(userName));
  const [submittingModal, setSubmittingModal] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  // Ajout de note de séance (Update Monday) dans la modale
  const [newUpdateText, setNewUpdateText] = useState('');
  const [sendingUpdate, setSendingUpdate] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setErrorMsg('');
      try {
        const res = await fetchPlanActionData(monday);
        setAccessDenied(res.accessDenied);
        setAllItems(res.items);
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

  // 1. Filtrage confidentialité (les actions 🔒 ne sont visibles que par Direction/Admin/Pilote/Demandeur)
  const visibleItems = useMemo(() => {
    const viewer = { userId, userName, userEmail, isAdmin };
    return allItems.filter((item) => canViewPlanActionItem(item, viewer));
  }, [allItems, userId, userName, userEmail, isAdmin]);

  // 2. KPI globaux (sur les actions visibles)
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

  // 3. Compteurs par service (ouverts & retards)
  const serviceStats = useMemo(() => {
    const map = new Map<string, { open: number; overdue: number; total: number }>();
    for (const s of PLAN_ACTION_SERVICES) {
      map.set(s.value, { open: 0, overdue: 0, total: 0 });
    }
    for (const it of visibleItems) {
      const cur = map.get(it.service) || { open: 0, overdue: 0, total: 0 };
      cur.total++;
      if (!it.isDone) cur.open++;
      if (it.isOverdue) cur.overdue++;
      map.set(it.service, cur);
    }
    return map;
  }, [visibleItems]);

  // 4. Liste des pilotes disponibles pour le filtre
  const ownerOptions: FacilitySelectOption[] = useMemo(() => {
    const set = new Set<string>();
    for (const it of visibleItems) {
      if (it.displayOwner && it.displayOwner !== 'Non attribué') {
        set.add(it.displayOwner);
      }
    }
    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
    return [
      { value: 'ALL', label: 'Tous les pilotes' },
      { value: 'MINE', label: '⭐ Mes actions uniquement' },
      ...sorted.map((name) => ({ value: name, label: name })),
    ];
  }, [visibleItems]);

  // 5. Liste des utilisateurs Monday assignables dans le formulaire
  const assignableUsers = useMemo(() => {
    const map = new Map<string, MondayDirectoryUser>();
    // Les abonnés du tableau en premier (100% éligibles Monday)
    for (const u of boardSubscribers) map.set(u.id, u);
    for (const u of directoryUsers) {
      if (!map.has(u.id)) map.set(u.id, u);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [boardSubscribers, directoryUsers]);

  const subscriberIdsSet = useMemo(
    () => new Set(boardSubscribers.map((u) => u.id)),
    [boardSubscribers]
  );

  const assignableUserOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: '', label: 'Aucun compte Monday (pilote texte libre)' },
      ...assignableUsers.map((u) => ({
        value: u.id,
        label: u.name,
        badge: subscriberIdsSet.has(u.id) ? 'Abonné' : undefined,
      })),
    ],
    [assignableUsers, subscriberIdsSet]
  );

  const serviceOptions: FacilitySelectOption[] = useMemo(
    () =>
      PLAN_ACTION_SERVICES.map((s) => ({
        value: s.value,
        label: `${s.emoji} ${s.value}`,
      })),
    []
  );

  const statusFormOptions: FacilitySelectOption[] = useMemo(
    () => PLAN_ACTION_STATUSES.map((s) => ({ value: s.value, label: s.value })),
    []
  );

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

  const priorityFormOptions: FacilitySelectOption[] = useMemo(
    () => PLAN_ACTION_PRIORITIES.map((p) => ({ value: p.value, label: p.value })),
    []
  );

  const priorityFilterOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: 'ALL', label: 'Toutes priorités' },
      ...PLAN_ACTION_PRIORITIES.map((p) => ({ value: p.value, label: p.value })),
    ],
    []
  );

  // 6. Filtrage final des actions affichées
  const filteredItems = useMemo(() => {
    const q = normLow(searchQuery);
    const myNorm = normLow(userName);
    const myFirst = myNorm.split(/\s+/)[0] || '';

    return visibleItems.filter((item) => {
      if (selectedService !== 'ALL' && item.service !== selectedService) return false;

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
        const ownerNorm = normLow(`${item.displayOwner} ${item.pilote} ${item.responsableNames}`);
        const matchName = Boolean(
          (myNorm.length >= 3 && ownerNorm.includes(myNorm)) ||
            (myFirst.length >= 4 && ownerNorm.includes(myFirst))
        );
        if (!matchId && !matchName) return false;
      } else if (ownerFilter !== 'ALL') {
        if (item.displayOwner !== ownerFilter) return false;
      }

      if (q) {
        const hay = normLow(
          `${item.name} ${item.service} ${item.displayOwner} ${item.pilote} ${item.demandeur} ${item.avancement} ${item.updates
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

  // 7. Regroupement par service pour le Mode Point 1-to-1
  const groupedByService = useMemo(() => {
    const groups: Array<{
      meta: ReturnType<typeof getServiceMeta>;
      items: PlanActionItem[];
      overdueCount: number;
    }> = [];
    for (const s of PLAN_ACTION_SERVICES) {
      const list = filteredItems.filter((it) => it.service === s.value);
      if (list.length > 0) {
        groups.push({
          meta: s,
          items: list,
          overdueCount: list.filter((it) => it.isOverdue).length,
        });
      }
    }
    return groups;
  }, [filteredItems]);

  // Handlers modale
  const openCreateModal = (presetService?: PlanActionServiceName) => {
    if (isViewerAccount) {
      toast.error('Compte observateur Monday : lecture seule.');
      return;
    }
    const defaultSrv =
      presetService ||
      (selectedService !== 'ALL' ? (selectedService as PlanActionServiceName) : 'Parc véhicules');
    setEditingItem(null);
    setDraft(emptyDraft(userName || 'Direction', defaultSrv));
    setNewUpdateText('');
    setConfirmArchive(false);
    setModalOpen(true);
  };

  const openEditModal = (item: PlanActionItem) => {
    setEditingItem(item);
    setDraft({
      name: item.name,
      service: item.service,
      statut: item.statut,
      priorite: item.priorite,
      responsableIds: item.responsableIds,
      pilote: item.pilote || item.responsableNames,
      demandeur: item.demandeur,
      echeance: item.echeance,
      avancement: item.avancement,
      confidentiel: item.confidentiel,
    });
    setNewUpdateText('');
    setConfirmArchive(false);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingItem(null);
    setConfirmArchive(false);
    setNewUpdateText('');
  };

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
            }
          : it
      )
    );

    try {
      await updatePlanActionItem(monday, item.id, { statut: nextStatus }, item.groupId);
      setJustSavedId(item.id);
      window.setTimeout(() => setJustSavedId((cur) => (cur === item.id ? null : cur)), 1400);
      toast.success(`« ${item.name.slice(0, 48)} » passé en « ${nextStatus} »`);
    } catch (err: any) {
      setAllItems(prevItems);
      toast.error(err?.message || 'Erreur lors de la mise à jour du statut.');
    } finally {
      setSavingItemId(null);
    }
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

    setSubmittingModal(true);
    try {
      if (editingItem) {
        await updatePlanActionItem(monday, editingItem.id, draft, editingItem.groupId);
        toast.success('Action mise à jour sur Monday');
      } else {
        await createPlanActionItem(monday, draft, assignableUsers);
        toast.success(`Action ajoutée au service ${draft.service}`);
      }
      closeModal();
      await loadData(true);
    } catch (err: any) {
      toast.error(err?.message || "Impossible d'enregistrer l'action.");
    } finally {
      setSubmittingModal(false);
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
      toast.success('Point d’avancement ajouté à l’historique Monday');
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

  const handleToggleKpi = (target: KpiQuickFilter) => {
    setKpiFilter((prev) => (prev === target ? 'none' : target));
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

  const handlePrintReport = () => {
    const scopeLabel =
      selectedService === 'ALL'
        ? 'Tous les services'
        : `Service ${selectedService}`;
    const ownerLabel =
      ownerFilter === 'MINE'
        ? ` · Mes actions (${userName})`
        : ownerFilter !== 'ALL'
          ? ` · Pilote : ${ownerFilter}`
          : '';
    printPlanActionReport(
      `Plan d'Action Inter-Services — ${scopeLabel}`,
      `${filteredItems.length} action${filteredItems.length > 1 ? 's' : ''} affichée${filteredItems.length > 1 ? 's' : ''}${ownerLabel}`,
      filteredItems
    );
  };

  const renderDueBadge = (item: PlanActionItem) => {
    if (item.isDone) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '3px 9px',
            borderRadius: '999px',
            fontSize: '11.5px',
            fontWeight: 700,
            backgroundColor: '#ECFDF5',
            color: '#047857',
            border: '1px solid #A7F3D0',
          }}
        >
          <CheckCircle2 size={12} />
          Clôturée {item.dateCloture ? `le ${formatShortFrDate(item.dateCloture)}` : ''}
        </span>
      );
    }
    if (!item.echeance) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '3px 9px',
            borderRadius: '999px',
            fontSize: '11.5px',
            fontWeight: 600,
            backgroundColor: '#F8FAFC',
            color: '#64748B',
            border: '1px solid #E2E8F0',
          }}
        >
          <Calendar size={12} /> Sans échéance
        </span>
      );
    }
    if (item.isOverdue && item.daysUntilDue !== null) {
      const late = Math.abs(item.daysUntilDue);
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '3px 9px',
            borderRadius: '999px',
            fontSize: '11.5px',
            fontWeight: 800,
            backgroundColor: '#FEF2F2',
            color: '#B91C1C',
            border: '1px solid #FECACA',
          }}
        >
          <AlertTriangle size={12} />
          Retard {late} j ({formatShortFrDate(item.echeance)})
        </span>
      );
    }
    if (item.daysUntilDue !== null && item.daysUntilDue <= 3) {
      const txt =
        item.daysUntilDue === 0
          ? "Aujourd'hui"
          : item.daysUntilDue === 1
            ? 'Demain'
            : `Dans ${item.daysUntilDue} j`;
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '3px 9px',
            borderRadius: '999px',
            fontSize: '11.5px',
            fontWeight: 700,
            backgroundColor: '#FFF7ED',
            color: '#C2410C',
            border: '1px solid #FED7AA',
          }}
        >
          <Clock size={12} /> {txt} ({formatShortFrDate(item.echeance)})
        </span>
      );
    }
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          padding: '3px 9px',
          borderRadius: '999px',
          fontSize: '11.5px',
          fontWeight: 600,
          backgroundColor: '#F0F9FF',
          color: '#0369A1',
          border: '1px solid #BAE6FD',
        }}
      >
        <Calendar size={12} /> {formatShortFrDate(item.echeance)}
      </span>
    );
  };

  const renderActionCard = (item: PlanActionItem, compactServiceBadge = false) => {
    const srvMeta = getServiceMeta(item.service);
    const prMeta = getPriorityMeta(item.priorite);
    const lastUpdate = item.updates[0];
    const isJustSaved = justSavedId === item.id;
    const isBusy = savingItemId === item.id;

    return (
      <div
        key={item.id}
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '14px',
          border: isJustSaved
            ? '1.5px solid #10B981'
            : item.isOverdue
              ? '1.5px solid #FCA5A5'
              : '1px solid #E2E8F0',
          borderLeft: `4px solid ${item.isOverdue ? '#DC2626' : item.isDone ? '#10B981' : srvMeta.color}`,
          padding: '14px 16px',
          boxShadow: isJustSaved
            ? '0 0 0 3px rgba(16, 185, 129, 0.16)'
            : '0 2px 8px rgba(11, 45, 72, 0.04)',
          transition: 'all 0.2s ease',
          opacity: item.isDone ? 0.86 : 1,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          {/* Contenu principal cliquable */}
          <div
            onClick={() => openEditModal(item)}
            style={{ flex: '1 1 360px', minWidth: 0, cursor: 'pointer' }}
          >
            {/* Badges ligne du haut */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginBottom: '7px' }}>
              {!compactServiceBadge && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2.5px 9px',
                    borderRadius: '999px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    backgroundColor: srvMeta.bg,
                    color: srvMeta.color,
                    border: `1px solid ${srvMeta.border}`,
                  }}
                >
                  {srvMeta.emoji} {item.service}
                </span>
              )}
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '2.5px 8px',
                  borderRadius: '999px',
                  fontSize: '11px',
                  fontWeight: 700,
                  backgroundColor: prMeta.bg,
                  color: prMeta.color,
                  border: `1px solid ${prMeta.border}`,
                }}
              >
                {item.priorite}
              </span>
              {renderDueBadge(item)}
              {item.confidentiel && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '2.5px 8px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: '#FAF5FF',
                    color: '#7E22CE',
                    border: '1px solid #E9D5FF',
                  }}
                >
                  <Lock size={11} /> Confidentiel
                </span>
              )}
            </div>

            {/* Titre de l'action */}
            <div
              style={{
                fontSize: '15px',
                fontWeight: 800,
                color: item.isDone ? '#475569' : '#0B2D48',
                textDecoration: item.isDone ? 'line-through' : 'none',
                lineHeight: 1.35,
                marginBottom: '6px',
              }}
            >
              {item.name}
            </div>

            {/* Avancement / Contexte */}
            {item.avancement && (
              <div
                style={{
                  fontSize: '13px',
                  color: '#475569',
                  lineHeight: 1.45,
                  marginBottom: '8px',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {item.avancement}
              </div>
            )}

            {/* Métadonnées pilote + dernier échange */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '12px',
                fontSize: '12px',
                color: '#64748B',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: '#0B2D48' }}>
                <User size={13} color="#0097D7" />
                {item.displayOwner}
              </span>
              {item.demandeur && (
                <span>
                  Demandé par <strong style={{ color: '#334155' }}>{item.demandeur}</strong>
                </span>
              )}
              {item.updates.length > 0 && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    backgroundColor: '#EBF6FC',
                    color: '#0369A1',
                    fontWeight: 700,
                  }}
                >
                  <History size={11} />
                  {item.updates.length} note{item.updates.length > 1 ? 's' : ''}
                </span>
              )}
            </div>

            {lastUpdate && (
              <div
                style={{
                  marginTop: '8px',
                  padding: '7px 10px',
                  borderRadius: '9px',
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  fontSize: '12px',
                  color: '#334155',
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '6px',
                }}
              >
                <span style={{ fontWeight: 700, color: '#0369A1', flexShrink: 0 }}>
                  💬 {lastUpdate.creatorName} ({formatShortFrDate(lastUpdate.createdAt)}) :
                </span>
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {lastUpdate.textBody}
                </span>
              </div>
            )}
          </div>

          {/* Contrôles rapides à droite : changement de statut en 1 clic + ouvrir historique */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: '8px',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', justifyContent: 'flex-end' }}>
              {PLAN_ACTION_STATUSES.map((st) => {
                const active = item.statut === st.value;
                return (
                  <button
                    key={st.value}
                    type="button"
                    disabled={isBusy || isViewerAccount}
                    onClick={() => void handleQuickStatusChange(item, st.value)}
                    title={`Passer en « ${st.value} »`}
                    style={{
                      padding: '5px 9px',
                      borderRadius: '8px',
                      fontSize: '11.5px',
                      fontWeight: active ? 800 : 600,
                      cursor: isViewerAccount ? 'not-allowed' : 'pointer',
                      border: active ? `1.5px solid ${st.dot}` : '1px solid #E2E8F0',
                      backgroundColor: active ? st.bg : '#FFFFFF',
                      color: active ? st.color : '#64748B',
                      transition: 'all 0.15s ease',
                      opacity: isBusy && !active ? 0.6 : 1,
                    }}
                  >
                    {st.shortLabel}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => openEditModal(item)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#F8FAFC',
                  color: '#0B2D48',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <MessageSquarePlus size={13} color="#0097D7" />
                Détails &amp; Historique
              </button>
            </div>
          </div>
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
        <RefreshCw size={28} color="#0097D7" className="spin" style={{ marginBottom: '12px' }} />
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
          maxWidth: '640px',
          margin: '24px auto',
          textAlign: 'center',
          boxShadow: '0 8px 24px rgba(11, 45, 72, 0.06)',
        }}
      >
        <div
          style={{
            width: '54px',
            height: '54px',
            borderRadius: '14px',
            backgroundColor: '#EBF6FC',
            color: '#0B2D48',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '14px',
          }}
        >
          <Lock size={26} />
        </div>
        <h2 style={{ margin: '0 0 8px', fontSize: '19px', fontWeight: 800, color: '#0B2D48' }}>
          Accès géré par abonnement Monday
        </h2>
        <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: '#475569', lineHeight: 1.55 }}>
          Ce tableau <strong>🎯 Plan d’Action Inter-Services</strong> est actuellement en espace privé de test.
          Demandez à Guillaume de vous abonner au tableau Monday pour consulter et suivre les actions inter-services.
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* En-tête Groupe Facility */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0B2D48 0%, #154C79 65%, #0077B6 100%)',
          borderRadius: '18px',
          padding: '20px 24px',
          color: '#FFFFFF',
          boxShadow: '0 10px 28px rgba(11, 45, 72, 0.16)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                backgroundColor: 'rgba(255,255,255,0.14)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Target size={22} color="#7DD3FC" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: '21px',
                    fontWeight: 800,
                    letterSpacing: '-0.01em',
                    color: '#FFFFFF',
                  }}
                >
                  Plan d’Action Inter-Services
                </h1>
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 800,
                    backgroundColor: '#F59E0B',
                    color: '#0B2D48',
                  }}
                >
                  TEST
                </span>
              </div>
              <div style={{ fontSize: '13px', color: 'rgba(255,255,255,0.82)', marginTop: '3px' }}>
                Qui fait quoi, pour quand et où en est chaque action · RH, Communication, Plannings, Magasin, Véhicules &amp; Matériel
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={handlePrintReport}
            title="Ouvrir une feuille A4 prête pour vos points physiques (PDF)"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 13px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.28)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Printer size={14} /> Compte-rendu PDF
          </button>

          <button
            type="button"
            onClick={() => exportPlanActionCsv(filteredItems)}
            title="Exporter la sélection en CSV (Excel)"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 11px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.28)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Download size={14} /> CSV
          </button>

          <a
            href={BOARD_PLAN_ACTION_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 11px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.28)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '12.5px',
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
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 11px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.28)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
          </button>

          <button
            type="button"
            disabled={isViewerAccount}
            onClick={() => openCreateModal()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: isViewerAccount ? '#64748B' : '#00A8E8',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 800,
              cursor: isViewerAccount ? 'not-allowed' : 'pointer',
              boxShadow: '0 4px 12px rgba(0, 168, 232, 0.35)',
            }}
          >
            <Plus size={16} /> Nouvelle action
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#991B1B',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          ⚠️ {errorMsg}
        </div>
      )}

      {/* 5 Cartes KPI cliquables */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
          gap: '10px',
        }}
      >
        {[
          {
            key: 'overdue' as KpiQuickFilter,
            label: 'En retard',
            value: kpis.overdue,
            color: '#DC2626',
            bg: '#FEF2F2',
            border: '#FECACA',
            icon: AlertTriangle,
          },
          {
            key: 'due_soon' as KpiQuickFilter,
            label: 'Échéance ≤ 7 j',
            value: kpis.dueSoon,
            color: '#D97706',
            bg: '#FFFBEB',
            border: '#FDE68A',
            icon: Clock,
          },
          {
            key: 'in_progress' as KpiQuickFilter,
            label: 'En cours',
            value: kpis.inProgress,
            color: '#0284C7',
            bg: '#F0F9FF',
            border: '#BAE6FD',
            icon: PlayCircle,
          },
          {
            key: 'blocked' as KpiQuickFilter,
            label: 'En attente / Bloqué',
            value: kpis.blocked,
            color: '#B45309',
            bg: '#FEF3C7',
            border: '#FCD34D',
            icon: PauseCircle,
          },
          {
            key: 'done' as KpiQuickFilter,
            label: 'Terminées',
            value: kpis.done,
            color: '#059669',
            bg: '#ECFDF5',
            border: '#A7F3D0',
            icon: CheckCircle2,
          },
        ].map((card) => {
          const active = kpiFilter === card.key;
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => handleToggleKpi(card.key)}
              style={{
                textAlign: 'left',
                padding: '13px 15px',
                borderRadius: '14px',
                border: active ? `2px solid ${card.color}` : '1px solid #E2E8F0',
                backgroundColor: active ? card.bg : '#FFFFFF',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                boxShadow: active
                  ? `0 6px 16px ${card.color}22`
                  : '0 2px 6px rgba(11, 45, 72, 0.04)',
                transition: 'all 0.16s ease',
              }}
            >
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  {card.label}
                </div>
                <div
                  style={{
                    fontSize: '24px',
                    fontWeight: 900,
                    color: card.value > 0 || active ? card.color : '#0B2D48',
                    lineHeight: 1.15,
                    marginTop: '3px',
                  }}
                >
                  {card.value}
                </div>
              </div>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '11px',
                  backgroundColor: card.bg,
                  border: `1px solid ${card.border}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Icon size={19} color={card.color} />
              </div>
            </button>
          );
        })}
      </div>

      {/* Pilules Services (idéal pour les points 1-to-1) */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          boxShadow: '0 2px 8px rgba(11, 45, 72, 0.03)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px' }}>
          <button
            type="button"
            onClick={() => setSelectedService('ALL')}
            style={{
              padding: '7px 13px',
              borderRadius: '999px',
              fontSize: '12.5px',
              fontWeight: 800,
              cursor: 'pointer',
              border: selectedService === 'ALL' ? '1.5px solid #0B2D48' : '1px solid #CBD5E1',
              backgroundColor: selectedService === 'ALL' ? '#0B2D48' : '#F8FAFC',
              color: selectedService === 'ALL' ? '#FFFFFF' : '#334155',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            Tous les services
            <span
              style={{
                padding: '1px 7px',
                borderRadius: '999px',
                fontSize: '11px',
                backgroundColor: selectedService === 'ALL' ? 'rgba(255,255,255,0.2)' : '#E2E8F0',
                color: selectedService === 'ALL' ? '#FFFFFF' : '#0B2D48',
              }}
            >
              {kpis.active}
            </span>
          </button>

          {PLAN_ACTION_SERVICES.map((srv) => {
            const st = serviceStats.get(srv.value) || { open: 0, overdue: 0, total: 0 };
            const active = selectedService === srv.value;
            return (
              <button
                key={srv.value}
                type="button"
                onClick={() => setSelectedService(active ? 'ALL' : srv.value)}
                style={{
                  padding: '7px 12px',
                  borderRadius: '999px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: active ? `1.5px solid ${srv.color}` : '1px solid #E2E8F0',
                  backgroundColor: active ? srv.bg : '#FFFFFF',
                  color: active ? srv.color : '#334155',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease',
                }}
              >
                <span>{srv.emoji}</span>
                <span>{srv.shortLabel}</span>
                <span
                  style={{
                    padding: '1px 6px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 800,
                    backgroundColor: active ? srv.color : '#F1F5F9',
                    color: active ? '#FFFFFF' : '#475569',
                  }}
                >
                  {st.open}
                </span>
                {st.overdue > 0 && (
                  <span
                    title={`${st.overdue} action(s) en retard`}
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      backgroundColor: '#DC2626',
                      display: 'inline-block',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Barre de recherche, filtres FacilitySelect & bascule Liste / Point 1-to-1 */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px',
            paddingTop: '10px',
            borderTop: '1px solid #F1F5F9',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: '190px' }}>
            <Search
              size={15}
              color="#64748B"
              style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher une action, pilote, mot-clé..."
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '8px 30px 8px 34px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                fontSize: '13px',
                color: '#0B2D48',
                outline: 'none',
                backgroundColor: '#F8FAFC',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{
                  position: 'absolute',
                  right: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  color: '#64748B',
                  padding: '2px',
                }}
              >
                <X size={14} />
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
            icon={<Users size={14} color="#0097D7" />}
          />

          <FacilitySelect
            value={kpiFilter !== 'none' ? 'all' : statusFilter}
            options={statusFilterOptions}
            onChange={(val) => {
              setKpiFilter('none');
              setStatusFilter(val as StatusFilterMode);
            }}
            compact
            minWidth="160px"
            icon={<Filter size={14} color="#0097D7" />}
          />

          <FacilitySelect
            value={priorityFilter}
            options={priorityFilterOptions}
            onChange={setPriorityFilter}
            compact
            minWidth="145px"
          />

          {/* Bascule Vue Liste vs Mode Point Physique 1-to-1 */}
          <div
            style={{
              display: 'inline-flex',
              padding: '3px',
              borderRadius: '10px',
              backgroundColor: '#F1F5F9',
              border: '1px solid #E2E8F0',
              marginLeft: 'auto',
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '7px',
                border: 'none',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                backgroundColor: viewMode === 'list' ? '#0B2D48' : 'transparent',
                color: viewMode === 'list' ? '#FFFFFF' : '#475569',
              }}
            >
              <List size={14} /> Liste
            </button>
            <button
              type="button"
              onClick={() => setViewMode('meeting')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '7px',
                border: 'none',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                backgroundColor: viewMode === 'meeting' ? '#0B2D48' : 'transparent',
                color: viewMode === 'meeting' ? '#FFFFFF' : '#475569',
              }}
            >
              <Sparkles size={14} /> Point 1-to-1
            </button>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              style={{
                padding: '7px 10px',
                borderRadius: '9px',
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

      {/* Résultats */}
      {filteredItems.length === 0 ? (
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
          <Target size={32} color="#94A3B8" style={{ marginBottom: '10px' }} />
          <div style={{ fontSize: '15px', fontWeight: 800, color: '#0B2D48', marginBottom: '4px' }}>
            Aucune action ne correspond à ces filtres
          </div>
          <div style={{ fontSize: '13px', marginBottom: '14px' }}>
            Essayez de réinitialiser les filtres ou créez une nouvelle action pour ce service.
          </div>
          <div style={{ display: 'inline-flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#F8FAFC',
                  color: '#0B2D48',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Afficher les actions actives
              </button>
            )}
            {!isViewerAccount && (
              <button
                type="button"
                onClick={() => openCreateModal()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#0097D7',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Plus size={15} /> Nouvelle action
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'list' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {filteredItems.map((item) => renderActionCard(item, false))}
        </div>
      ) : (
        /* Mode Point Physique 1-to-1 : regroupé par service */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {groupedByService.map(({ meta, items, overdueCount }) => (
            <div
              key={meta.value}
              style={{
                backgroundColor: '#F8FAFC',
                borderRadius: '16px',
                border: `1px solid ${meta.border}`,
                padding: '14px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  marginBottom: '12px',
                  paddingBottom: '10px',
                  borderBottom: `1px solid ${meta.border}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '18px' }}>{meta.emoji}</span>
                  <span style={{ fontSize: '16px', fontWeight: 900, color: meta.color }}>
                    {meta.value}
                  </span>
                  <span
                    style={{
                      padding: '2px 9px',
                      borderRadius: '999px',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      backgroundColor: '#FFFFFF',
                      color: meta.color,
                      border: `1px solid ${meta.border}`,
                    }}
                  >
                    {items.length} action{items.length > 1 ? 's' : ''}
                  </span>
                  {overdueCount > 0 && (
                    <span
                      style={{
                        padding: '2px 9px',
                        borderRadius: '999px',
                        fontSize: '11.5px',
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

                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() =>
                      printPlanActionReport(
                        `Point ${meta.value} — Plan d'Action`,
                        `${items.length} action(s) à passer en revue`,
                        items
                      )
                    }
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      color: '#0B2D48',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <Printer size={13} /> Fiche {meta.shortLabel}
                  </button>
                  {!isViewerAccount && (
                    <button
                      type="button"
                      onClick={() => openCreateModal(meta.value)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: meta.color,
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <Plus size={13} /> Ajouter
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                {items.map((item) => renderActionCard(item, true))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pied de page informatif sur les accès */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '10px 14px',
          borderRadius: '12px',
          backgroundColor: '#F8FAFC',
          border: '1px solid #E2E8F0',
          fontSize: '12px',
          color: '#64748B',
        }}
      >
        <span>
          👥 <strong>{boardSubscribers.length}</strong> abonné{boardSubscribers.length > 1 ? 's' : ''} au tableau Monday ·{' '}
          Les actions marquées <strong>🔒 Confidentiel</strong> ne s’affichent que pour la Direction, l’Admin et le Pilote concerné.
        </span>
        {isViewerAccount && (
          <span style={{ color: '#B45309', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <ShieldAlert size={13} /> Mode observateur (lecture seule)
          </span>
        )}
      </div>

      {/* Modale Création / Détail & Historique des points */}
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
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '20px',
              width: '100%',
              maxWidth: editingItem ? '960px' : '640px',
              maxHeight: '90vh',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 24px 60px rgba(11, 45, 72, 0.28)',
            }}
          >
            {/* Header modale */}
            <div
              style={{
                background: 'linear-gradient(135deg, #0B2D48 0%, #154C79 100%)',
                color: '#FFFFFF',
                padding: '16px 22px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#7DD3FC', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {editingItem ? `Fiche Action · ${editingItem.service}` : 'Nouvelle action inter-services'}
                </div>
                <div
                  style={{
                    fontSize: '17px',
                    fontWeight: 800,
                    marginTop: '2px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {editingItem ? editingItem.name : 'Créer une action suivie'}
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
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
                <X size={18} />
              </button>
            </div>

            {/* Corps scrollable : 2 colonnes si édition (Formulaire + Historique Monday) */}
            <div
              style={{
                overflowY: 'auto',
                padding: '20px 22px',
                display: 'grid',
                gridTemplateColumns: editingItem ? 'repeat(auto-fit, minmax(320px, 1fr))' : '1fr',
                gap: '20px',
              }}
            >
              {/* Colonne Formulaire */}
              <form
                id="plan-action-form"
                onSubmit={handleSubmitModal}
                style={{ display: 'flex', flexDirection: 'column', gap: '13px' }}
              >
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                    Intitulé de l’action *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isViewerAccount}
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    placeholder="Ex : Caler les remplacements de Noël sur Saint-Nazaire"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1.5px solid #CBD5E1',
                      fontSize: '13.5px',
                      fontWeight: 600,
                      color: '#0B2D48',
                    }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                      Service concerné
                    </label>
                    <FacilitySelect
                      value={draft.service}
                      options={serviceOptions}
                      disabled={isViewerAccount}
                      onChange={(val) =>
                        setDraft((d) => ({ ...d, service: val as PlanActionServiceName }))
                      }
                      minWidth="100%"
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                      Statut
                    </label>
                    <FacilitySelect
                      value={draft.statut}
                      options={statusFormOptions}
                      disabled={isViewerAccount}
                      onChange={(val) =>
                        setDraft((d) => ({ ...d, statut: val as PlanActionStatus }))
                      }
                      minWidth="100%"
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                      Priorité
                    </label>
                    <FacilitySelect
                      value={draft.priorite}
                      options={priorityFormOptions}
                      disabled={isViewerAccount}
                      onChange={(val) =>
                        setDraft((d) => ({ ...d, priorite: val as PlanActionPriority }))
                      }
                      minWidth="100%"
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                      Échéance
                    </label>
                    <input
                      type="date"
                      disabled={isViewerAccount}
                      value={draft.echeance}
                      onChange={(e) => setDraft((d) => ({ ...d, echeance: e.target.value }))}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '9px 11px',
                        borderRadius: '10px',
                        border: '1.5px solid #CBD5E1',
                        fontSize: '13px',
                        color: '#0B2D48',
                        backgroundColor: '#FFFFFF',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                    Responsable Monday (optionnel — déclenche une notif)
                  </label>
                  <FacilitySelect
                    value={draft.responsableIds?.[0] || ''}
                    options={assignableUserOptions}
                    searchable
                    disabled={isViewerAccount}
                    onChange={(val) => {
                      const found = assignableUsers.find((u) => u.id === val);
                      setDraft((d) => ({
                        ...d,
                        responsableIds: val ? [val] : [],
                        pilote: found ? found.name : d.pilote,
                      }));
                    }}
                    minWidth="100%"
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                      Pilote affiché (nom)
                    </label>
                    <input
                      type="text"
                      disabled={isViewerAccount}
                      value={draft.pilote}
                      onChange={(e) => setDraft((d) => ({ ...d, pilote: e.target.value }))}
                      placeholder="Ex : Émilie TOBIE, Christophe..."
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
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                      Demandeur
                    </label>
                    <input
                      type="text"
                      disabled={isViewerAccount}
                      value={draft.demandeur}
                      onChange={(e) => setDraft((d) => ({ ...d, demandeur: e.target.value }))}
                      placeholder="Ex : Vincent RIVIÈRE"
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
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '5px' }}>
                    Avancement / Contexte / Décision
                  </label>
                  <textarea
                    rows={3}
                    disabled={isViewerAccount}
                    value={draft.avancement}
                    onChange={(e) => setDraft((d) => ({ ...d, avancement: e.target.value }))}
                    placeholder="Résumé de ce qui a été décidé, point de blocage ou prochaine étape..."
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1.5px solid #CBD5E1',
                      fontSize: '13px',
                      color: '#0B2D48',
                      resize: 'vertical',
                      fontFamily: 'inherit',
                    }}
                  />
                </div>

                {/* Interrupteur Confidentiel */}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    backgroundColor: draft.confidentiel ? '#FAF5FF' : '#F8FAFC',
                    border: draft.confidentiel ? '1.5px solid #C084FC' : '1px solid #E2E8F0',
                    cursor: isViewerAccount ? 'not-allowed' : 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Lock size={16} color={draft.confidentiel ? '#7E22CE' : '#64748B'} />
                    <div>
                      <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#0B2D48' }}>
                        Action confidentielle (ex : sujet RH / Direction)
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                        Masquée aux autres services dans le Hub (visible Direction, Admin &amp; Pilote)
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isViewerAccount}
                    checked={draft.confidentiel}
                    onChange={(e) => setDraft((d) => ({ ...d, confidentiel: e.target.checked }))}
                    style={{ width: '18px', height: '18px', accentColor: '#7E22CE', cursor: 'pointer' }}
                  />
                </label>
              </form>

              {/* Colonne Historique des points (uniquement en mode édition) */}
              {editingItem && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    backgroundColor: '#F8FAFC',
                    borderRadius: '14px',
                    border: '1px solid #E2E8F0',
                    padding: '14px',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontWeight: 800, fontSize: '14px', color: '#0B2D48' }}>
                      <History size={16} color="#0097D7" />
                      Historique des points ({editingItem.updates.length})
                    </div>
                    <a
                      href={`${BOARD_PLAN_ACTION_URL}/pulses/${editingItem.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: '#0097D7',
                        textDecoration: 'none',
                      }}
                    >
                      Fiche Monday <ExternalLink size={12} />
                    </a>
                  </div>

                  {/* Saisie rapide d'une note de point */}
                  {!isViewerAccount && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                      <textarea
                        rows={2}
                        value={newUpdateText}
                        onChange={(e) => setNewUpdateText(e.target.value)}
                        placeholder="Noter un point d'avancement pendant la réunion (enregistré dans Monday)..."
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '9px 11px',
                          borderRadius: '10px',
                          border: '1.5px solid #CBD5E1',
                          fontSize: '12.5px',
                          color: '#0B2D48',
                          backgroundColor: '#FFFFFF',
                          resize: 'vertical',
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
                          gap: '6px',
                          padding: '7px 12px',
                          borderRadius: '9px',
                          border: 'none',
                          backgroundColor:
                            sendingUpdate || !newUpdateText.trim() ? '#94A3B8' : '#0097D7',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor:
                            sendingUpdate || !newUpdateText.trim() ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <Send size={13} />
                        {sendingUpdate ? 'Envoi…' : 'Ajouter à l’historique'}
                      </button>
                    </div>
                  )}

                  {/* Fil chronologique */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      maxHeight: '300px',
                      overflowY: 'auto',
                      paddingRight: '2px',
                    }}
                  >
                    {editingItem.updates.length === 0 ? (
                      <div
                        style={{
                          padding: '22px 12px',
                          textAlign: 'center',
                          fontSize: '12.5px',
                          color: '#64748B',
                          border: '1px dashed #CBD5E1',
                          borderRadius: '10px',
                          backgroundColor: '#FFFFFF',
                        }}
                      >
                        Aucun point d’avancement enregistré pour le moment.
                        <br />
                        Utilisez le champ ci-dessus lors de vos points physiques pour garder l’historique !
                      </div>
                    ) : (
                      editingItem.updates.map((u) => (
                        <div
                          key={u.id}
                          style={{
                            backgroundColor: '#FFFFFF',
                            borderRadius: '10px',
                            border: '1px solid #E2E8F0',
                            padding: '10px 12px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              marginBottom: '5px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                              <span
                                style={{
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '50%',
                                  backgroundColor: '#0B2D48',
                                  color: '#FFFFFF',
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {getInitials(u.creatorName)}
                              </span>
                              <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#0B2D48' }}>
                                {u.creatorName}
                              </span>
                            </div>
                            <span style={{ fontSize: '11px', color: '#64748B' }}>
                              {formatDateTimeFr(u.createdAt)}
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: '12.5px',
                              color: '#334155',
                              lineHeight: 1.45,
                              whiteSpace: 'pre-wrap',
                            }}
                          >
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
                padding: '14px 22px',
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
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#B91C1C' }}>
                        Archiver cette action ?
                      </span>
                      <button
                        type="button"
                        disabled={submittingModal}
                        onClick={() => void handleArchiveItem()}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: '#DC2626',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Oui, archiver
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmArchive(false)}
                        style={{
                          padding: '6px 9px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          backgroundColor: '#FFFFFF',
                          color: '#475569',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmArchive(true)}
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
                      <Archive size={13} /> Archiver
                    </button>
                  )
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={closeModal}
                  style={{
                    padding: '9px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#475569',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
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
                      padding: '9px 18px',
                      borderRadius: '10px',
                      border: 'none',
                      backgroundColor: '#0B2D48',
                      color: '#FFFFFF',
                      fontSize: '13px',
                      fontWeight: 800,
                      cursor: submittingModal ? 'wait' : 'pointer',
                    }}
                  >
                    <Check size={15} />
                    {submittingModal
                      ? 'Enregistrement…'
                      : editingItem
                        ? 'Enregistrer'
                        : 'Créer l’action'}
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
