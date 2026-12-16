import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import frLocale from '@fullcalendar/core/locales/fr';
import monday, { clearErpApiCache } from './services/monday';
import type { Machine, PlanningItem, PlanningEventDetail } from './types';
import { InspectionForm } from './components/InspectionForm';
import { MaintenanceMatrix } from './components/MaintenanceMatrix';
import { IndicatorsActionPlan } from './components/IndicatorsActionPlan';
import { AtelierAlertsSection } from './components/AtelierAlertsSection';
import { CreateMachineModal } from './components/CreateMachineModal';
import { EditMachineModal } from './components/EditMachineModal';
import { DeleteMachineModal } from './components/DeleteMachineModal';
import { MobileAgendaCalendar } from './components/MobileAgendaCalendar';
import { isRealCleaningMachine } from './components/MachineSelect';
import { SearchableSelect } from './components/SearchableSelect';
import { FacilitySelect } from './components/FacilitySelect';
import {
  MONDAY_USER_IDS,
  downloadRevisiteIcs,
  isRevisiteSoundEnabled,
  playRevisiteChime,
  sendMondayNativeNotification,
  setRevisiteSoundEnabled,
} from './utils/revisiteAlarm';
import {
  fetchReferentielPoints,
  fetchRealisedControles,
  fetchRepairTickets,
  fetchMaintenanceAlerts,
  sendMaintenanceAlert,
  markMaintenanceAlertSeen,
  archiveMaintenanceAlert,
  setCachedMachineBoardColumnsMeta,
  extractMachineAffectations,
  reschedulePlanningEvent,
  updateMachineStatus,
  syncAllHubColumns,
  ReferentielPoint,
  RealisedControle,
  RepairTicket,
  MaintenanceAlertMessage,
  isTicketRepaired,
  isChristineInvoiceTicket,
  findMachineForTicket,
  reassignMachineNumber,
  parseMachineExitInfo,
  updateMachineRevisiteDate,
  extractMachineDescriptif,
} from './services/maintenanceApi';
import {
  ClipboardCheck,
  Calendar as CalendarIcon,
  LayoutGrid,
  BarChart3,
  X,
  Search,
  CheckCircle2,
  AlertTriangle,
  Monitor,
  Wrench,
  Clock,
  RotateCcw,
  Bell,
  BellRing,
  Users,
  Car,
  MapPin,
  Plus,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  DoorOpen,
} from 'lucide-react';

type KpiFilter = 'all' | 'service' | 'reparation' | 'verifier_sortie';

// Retourne la date d'aujourd'hui au format local YYYY-MM-DD
const getTodayStr = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Helper pour extraire la valeur texte (y compris Mirror / BoardRelation) d'une colonne Monday
const getColText = (
  item: { column_values?: Array<{ id: string; text?: string | null; display_value?: string | null; value?: string | null }> },
  colId: string
): string => {
  const col = item.column_values?.find((c) => c.id === colId);
  return (col?.text || col?.display_value || '').trim() || '—';
};

// Détermine de manière fiable si une machine est sortie du parc (soit dans le groupe "Machines sortie", soit statut "Sortie")
const isMachineExited = (m: Machine): boolean => {
  const grpId = (m.group?.id || '').toLowerCase();
  const grpTitle = (m.group?.title || '').toLowerCase();
  const statusText = getColText(m, 'color_mm8dremb').toLowerCase();
  return (
    grpId === 'group_mm91aq02' ||
    grpTitle.includes('sortie') ||
    statusText.includes('sortie') ||
    statusText.includes('hors')
  );
};

// Helper pour parser la timeline JSON {"from":"YYYY-MM-DD","to":"YYYY-MM-DD"}
const parseTimerange = (colValue?: string | null): { from: string; to: string } | null => {
  if (!colValue) return null;
  try {
    const parsed = JSON.parse(colValue);
    if (parsed && typeof parsed === 'object' && parsed.from && parsed.to) {
      return { from: parsed.from, to: parsed.to };
    }
  } catch {}
  return null;
};

// FullCalendar allDay end date est exclusive : on ajoute 1 jour à "to" (UTC)
const toFullCalendarEndDate = (toDateStr: string): string => {
  if (!toDateStr) return toDateStr;
  const parts = toDateStr.split('-').map(Number);
  if (parts.length !== 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    return toDateStr;
  }
  const [year, month, day] = parts;
  const d = new Date(Date.UTC(year, month - 1, day + 1));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dayStr = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dayStr}`;
};

// Formater une date YYYY-MM-DD en format français DD/MM/YYYY
const formatDateFR = (dStr?: string): string => {
  if (!dStr || dStr === '—') return '—';
  const parts = dStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dStr;
};

// Calcul du statut temporel dynamique d'une réservation
const getCalculatedStatus = (
  timerange: { from: string; to: string },
  rawStatus: string
): 'Prévue' | 'En cours' | "Se termine aujourd'hui" | 'Terminée' | null => {
  if (rawStatus.trim().toLowerCase() === 'annulée' || rawStatus.trim().toLowerCase() === 'annulee') {
    return null;
  }
  const today = getTodayStr();
  if (today < timerange.from) return 'Prévue';
  if (today === timerange.to) return "Se termine aujourd'hui";
  if (today >= timerange.from && today <= timerange.to) return 'En cours';
  return 'Terminée';
};

export const App = () => {
  // Chargement ultra-rapide instantané (0ms) depuis le cache local (SWR), puis rafraîchissement silencieux
  const [machines, setMachines] = useState<Machine[]>(() => {
    try {
      const raw = localStorage.getItem('parc_machines_cache_v2');
      if (raw) return JSON.parse(raw);
    } catch {}
    return [];
  });
  const [planningItems, setPlanningItems] = useState<PlanningItem[]>([]);

  // Navigation par onglets du Hub : Fiche de Contrôle par défaut (avec deep-link ?section= / ?tab= ou postMessage Hub Global)
  const [activeTab, setActiveTab] = useState<'inspection' | 'matrix' | 'agenda' | 'indicators' | 'alerts'>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const sec = (params.get('section') || params.get('tab') || '').trim();
      if (sec === 'inspection' || sec === 'matrix' || sec === 'agenda' || sec === 'indicators' || sec === 'alerts') {
        return sec;
      }
    } catch {}
    return 'inspection';
  });

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'FACILITY_NAVIGATE_SECTION' && typeof event.data.section === 'string') {
        const sec = event.data.section.trim();
        if (sec === 'inspection' || sec === 'matrix' || sec === 'agenda' || sec === 'indicators' || sec === 'alerts') {
          setActiveTab(sec);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const [machineColsMeta, setMachineColsMeta] = useState<Record<string, string>>({});
  const [affectationSearch, setAffectationSearch] = useState<string>('');
  const [maintenanceAlerts, setMaintenanceAlerts] = useState<MaintenanceAlertMessage[]>([]);

  // Défilement horizontal fluide des onglets sur smartphone
  const tabsNavRef = useRef<HTMLDivElement>(null);
  const [canScrollTabsLeft, setCanScrollTabsLeft] = useState(false);
  const [canScrollTabsRight, setCanScrollTabsRight] = useState(false);

  const checkTabsScroll = useCallback(() => {
    if (tabsNavRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = tabsNavRef.current;
      setCanScrollTabsLeft(scrollLeft > 6);
      setCanScrollTabsRight(scrollWidth - scrollLeft - clientWidth > 12);
    }
  }, []);

  useEffect(() => {
    checkTabsScroll();
    const timer = setTimeout(checkTabsScroll, 300);
    window.addEventListener('resize', checkTabsScroll);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', checkTabsScroll);
    };
  }, [checkTabsScroll]);

  const scrollTabs = (offset: number) => {
    if (tabsNavRef.current) {
      tabsNavRef.current.scrollBy({ left: offset, behavior: 'smooth' });
    }
  };

  // Filtre tuile KPI
  const [activeTile, setActiveTile] = useState<KpiFilter | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Filtre géographique par secteur / commune dans l'Agenda
  const [selectedSector, setSelectedSector] = useState<string>('all');

  // Réattribution de numéro d'une machine sortie / détruite
  const [reassigningData, setReassigningData] = useState<{ machine: Machine; number: string } | null>(null);
  const [replacementMachineId, setReplacementMachineId] = useState<string>('');
  const [isReassigning, setIsReassigning] = useState<boolean>(false);

  // Modals d'ajout, de modification et de suppression d'une machine au parc
  const [isCreateMachineModalOpen, setIsCreateMachineModalOpen] = useState<boolean>(false);
  const [editMachineModalState, setEditMachineModalState] = useState<{ open: boolean; machineId: string | null }>({
    open: false,
    machineId: null,
  });
  const [isDeleteMachineModalOpen, setIsDeleteMachineModalOpen] = useState<boolean>(false);

  const openEditMachineModal = useCallback((machineId?: string | null) => {
    setEditMachineModalState({ open: true, machineId: machineId || null });
  }, []);

  // Notifications
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Auto-dismiss du toaster de notification après 4.5 secondes
  useEffect(() => {
    if (!successMessage) return;
    const timer = setTimeout(() => {
      setSuccessMessage(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [successMessage]);

  // Référentiel points de contrôle, Contrôles réalisés & Réparations (initialisés instantanément depuis cache)
  const [referentielPoints, setReferentielPoints] = useState<ReferentielPoint[]>(() => {
    try {
      const raw = localStorage.getItem('parc_referentiel_cache_v1');
      if (raw) return JSON.parse(raw);
    } catch {}
    return [];
  });
  const [realisedControles, setRealisedControles] = useState<RealisedControle[]>(() => {
    try {
      const raw = localStorage.getItem('parc_controles_cache_v1');
      if (raw) return JSON.parse(raw);
    } catch {}
    return [];
  });
  const [repairTickets, setRepairTickets] = useState<RepairTicket[]>(() => {
    try {
      const raw = localStorage.getItem('parc_repairs_cache_v1');
      if (raw) return JSON.parse(raw);
    } catch {}
    return [];
  });

  // Machine pré-sélectionnée (ex: lancée depuis l'agenda ou les indicateurs)
  const [preSelectedMachineId, setPreSelectedMachineId] = useState<string>('');
  const [inspectionModalMachineId, setInspectionModalMachineId] = useState<string | null>(null);
  const [inspectionTargetTicketId, setInspectionTargetTicketId] = useState<string | null>(null);
  const [isRescheduling, setIsRescheduling] = useState<boolean>(false);
  const [updatingMachineId, setUpdatingMachineId] = useState<string | null>(null);

  // Modal d'événement sélectionné dans l'Agenda (Interactif)
  const [selectedEvent, setSelectedEvent] = useState<PlanningEventDetail | null>(null);

  // Détection mobile pour basculer automatiquement l'Agenda vers la vue mobile lisible
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 640px)').matches : false
  );
  const [agendaDisplayMode, setAgendaDisplayMode] = useState<'auto' | 'mobile' | 'desktop'>('auto');
  const [revisiteSoundOn, setRevisiteSoundOn] = useState<boolean>(() => isRevisiteSoundEnabled());
  const [dismissedRevisiteIds, setDismissedRevisiteIds] = useState<string[]>([]);
  const [revisiteBusyId, setRevisiteBusyId] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const chimePlayedRef = useRef<boolean>(false);

  // Identifier l'utilisateur connecté sur Monday (évite de pinguer Christophe quand Guillaume teste !)
  useEffect(() => {
    (monday as any)
      .api('query { me { id email name } }')
      .then((res: any) => {
        const uid = Number(res?.data?.me?.id);
        if (uid && !Number.isNaN(uid)) setCurrentUserId(uid);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 640px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const useMobileAgenda = agendaDisplayMode === 'mobile' || (agendaDisplayMode === 'auto' && isMobileViewport);

  // 1. Chargement des machines depuis Monday (+ colonnes meta en 1 seule requête combinée)
  const fetchMachines = useCallback(async (force: unknown = true) => {
    const boardId = '5106585240';
    const CACHE_TTL_MS = 5 * 60 * 1000;
    if (force === false) {
      try {
        const ts = Number(localStorage.getItem('parc_machines_cache_ts_v2') || '0');
        const raw = localStorage.getItem('parc_machines_cache_v2');
        const rawCols = localStorage.getItem('parc_machines_cols_v1');
        if (ts && Date.now() - ts < CACHE_TTL_MS && raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setMachines(parsed);
            if (rawCols) {
              const colsMap = JSON.parse(rawCols);
              setMachineColsMeta(colsMap);
              setCachedMachineBoardColumnsMeta(colsMap);
            }
            return;
          }
        }
      } catch {}
    }

    try {
      const query = `
        query GetMachines($boardId: [ID!]) {
          boards(ids: $boardId) {
            columns {
              id
              title
            }
            items_page(limit: 500) {
              items {
                id
                name
                group {
                  id
                  title
                }
                column_values {
                  id
                  text
                  value
                  ... on FormulaValue {
                    display_value
                  }
                  ... on MirrorValue {
                    display_value
                  }
                  ... on BoardRelationValue {
                    display_value
                  }
                }
              }
            }
          }
        }
      `;
      const response = await (monday as any).api(query, { variables: { boardId: [boardId] } });

      const board = response?.data?.boards?.[0];
      if (board?.items_page?.items) {
        setMachines(board.items_page.items);
        try {
          localStorage.setItem('parc_machines_cache_v2', JSON.stringify(board.items_page.items));
          localStorage.setItem('parc_machines_cache_ts_v2', String(Date.now()));
        } catch {}
      }
      if (board?.columns && board.columns.length > 0) {
        const map: Record<string, string> = {};
        for (const c of board.columns) map[c.id] = c.title;
        setMachineColsMeta(map);
        setCachedMachineBoardColumnsMeta(map);
        try {
          localStorage.setItem('parc_machines_cols_v1', JSON.stringify(map));
        } catch {}
      }
      if (response?.errors) {
        console.error('Erreur GraphQL machines:', response.errors[0]?.message);
      }
    } catch (err: any) {
      console.error('Erreur chargement machines:', err);
    }
  }, []);

  // 3. Chargement de l'agenda et planning existant
  const fetchPlanning = useCallback(async (force: unknown = true) => {
    const CACHE_TTL_MS = 5 * 60 * 1000;
    if (force === false) {
      try {
        const ts = Number(localStorage.getItem('parc_planning_cache_ts_v1') || '0');
        const raw = localStorage.getItem('parc_planning_cache_v1');
        if (ts && Date.now() - ts < CACHE_TTL_MS && raw) {
          setPlanningItems(JSON.parse(raw));
          return;
        }
      } catch {}
    }
    try {
      const query = `
        query GetPlanning($boardId: [ID!]) {
          boards(ids: $boardId) {
            items_page(limit: 500) {
              items {
                id
                name
                column_values {
                  id
                  text
                  value
                  ... on MirrorValue {
                    display_value
                  }
                  ... on BoardRelationValue {
                    display_value
                  }
                }
              }
            }
          }
        }
      `;
      const response = await (monday as any).api(query, { variables: { boardId: ['5106585296'] } });
      if (response?.data?.boards?.[0]?.items_page?.items) {
        setPlanningItems(response.data.boards[0].items_page.items);
        try {
          localStorage.setItem('parc_planning_cache_v1', JSON.stringify(response.data.boards[0].items_page.items));
          localStorage.setItem('parc_planning_cache_ts_v1', String(Date.now()));
        } catch {}
      }
    } catch (err) {
      console.error('Erreur chargement planning:', err);
    }
  }, []);

  // 4. Chargement des contrôles réalisés, du référentiel et des réparations (avec cache TTL intelligent)
  const loadMaintenanceData = useCallback(async (force: unknown = true) => {
    const DATA_TTL_MS = 5 * 60 * 1000; // 5 min pour contrôles & réparations
    const REF_TTL_MS = 24 * 60 * 60 * 1000; // 24h pour le référentiel statique des points de contrôle
    const ALERTS_TTL_MS = 60 * 1000; // 60s pour les alertes terrain temps réel
    const now = Date.now();
    const isForced = force !== false;

    let needRef = isForced;
    let needData = isForced;
    let needAlerts = isForced;

    if (!isForced) {
      try {
        const refTs = Number(localStorage.getItem('parc_referentiel_ts_v1') || '0');
        const rawRef = localStorage.getItem('parc_referentiel_cache_v1');
        needRef = !(refTs && now - refTs < REF_TTL_MS && rawRef && JSON.parse(rawRef).length > 0);

        const dataTs = Number(localStorage.getItem('parc_maintenance_ts_v1') || '0');
        const rawCtrls = localStorage.getItem('parc_controles_cache_v1');
        const rawRepairs = localStorage.getItem('parc_repairs_cache_v1');
        needData = !(dataTs && now - dataTs < DATA_TTL_MS && rawCtrls && rawRepairs);

        const alertsTs = Number(localStorage.getItem('parc_alerts_ts_v1') || '0');
        const rawAlerts = localStorage.getItem('parc_alerts_cache_v1');
        if (alertsTs && now - alertsTs < ALERTS_TTL_MS && rawAlerts) {
          setMaintenanceAlerts(JSON.parse(rawAlerts));
          needAlerts = false;
        } else {
          needAlerts = true;
        }
      } catch {
        needRef = true;
        needData = true;
        needAlerts = true;
      }
    }

    try {
      const [pts, ctrls, repairs, alerts] = await Promise.all([
        needRef ? fetchReferentielPoints() : Promise.resolve(null),
        needData ? fetchRealisedControles() : Promise.resolve(null),
        needData ? fetchRepairTickets() : Promise.resolve(null),
        needAlerts ? fetchMaintenanceAlerts() : Promise.resolve(null),
      ]);
      if (pts !== null) {
        setReferentielPoints(pts);
        try {
          localStorage.setItem('parc_referentiel_cache_v1', JSON.stringify(pts));
          localStorage.setItem('parc_referentiel_ts_v1', String(Date.now()));
        } catch {}
      }
      if (ctrls !== null) {
        setRealisedControles(ctrls);
        try {
          localStorage.setItem('parc_controles_cache_v1', JSON.stringify(ctrls));
          localStorage.setItem('parc_maintenance_ts_v1', String(Date.now()));
        } catch {}
      }
      if (repairs !== null) {
        setRepairTickets(repairs);
        try {
          localStorage.setItem('parc_repairs_cache_v1', JSON.stringify(repairs));
          localStorage.setItem('parc_maintenance_ts_v1', String(Date.now()));
        } catch {}
      }
      if (alerts !== null) {
        setMaintenanceAlerts(alerts);
        try {
          localStorage.setItem('parc_alerts_cache_v1', JSON.stringify(alerts));
          localStorage.setItem('parc_alerts_ts_v1', String(Date.now()));
        } catch {}
      }
    } catch (err) {
      console.error('Erreur chargement données maintenance:', err);
    }
  }, []);

  useEffect(() => {
    // Synchronisation des schémas de colonnes : 1 seule fois par 24h (évite 3-4 appels API à chaque ouverture)
    const SCHEMA_TTL_MS = 24 * 60 * 60 * 1000;
    let shouldSyncSchema = false;
    try {
      const schemaTs = Number(localStorage.getItem('parc_schema_synced_v1') || '0');
      if (!schemaTs || Date.now() - schemaTs > SCHEMA_TTL_MS) {
        shouldSyncSchema = true;
      }
    } catch {
      shouldSyncSchema = true;
    }

    const tasks: Array<Promise<unknown>> = [
      fetchMachines(false),
      fetchPlanning(false),
      loadMaintenanceData(false),
    ];
    if (shouldSyncSchema) {
      tasks.push(
        syncAllHubColumns().then(() => {
          try {
            localStorage.setItem('parc_schema_synced_v1', String(Date.now()));
          } catch {}
        })
      );
    }
    Promise.allSettled(tasks);
  }, [fetchMachines, fetchPlanning, loadMaintenanceData]);

  // Matériel réel de nettoyage uniquement (exclusion automatique des chargeurs, batteries, accessoires et "bis")
  const realMachines = useMemo(() => {
    return machines.filter((m) => isRealCleaningMachine(m, getColText));
  }, [machines]);

  // Liste des sites existants pour les sélecteurs (sans la valeur vide '—')
  const existingSitesList = useMemo(() => {
    const set = new Set<string>();
    for (const m of realMachines) {
      const s = getColText(m, 'dropdown_mm8d4vj2');
      if (s && s.trim() && s.trim() !== '—') set.add(s.trim());
    }
    if (!set.has('GROUPE FACILITY')) set.add('GROUPE FACILITY');
    if (!set.has('EPF')) set.add('EPF');
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [realMachines]);

  // Machines actives pour les contrôles, maintenances, créations et modifications (exclut toute machine du groupe "Machines sortie" ou statut "Sortie")
  const activeParcMachines = useMemo(() => {
    return realMachines.filter((m) => !isMachineExited(m));
  }, [realMachines]);

  // Machines ayant actuellement un ticket ouvert dans Réparation machines (5106693291)
  const openRepairMachineIds = useMemo(() => {
    const ids = new Set<string>();
    repairTickets.forEach((t) => {
      const isClosed = isTicketRepaired(t.status, t.groupTitle);
      if (!isClosed) {
        const matched = findMachineForTicket(t, realMachines);
        if (matched) {
          ids.add(String(matched.id));
        } else if (t.machineId) {
          ids.add(String(t.machineId));
        }
      }
    });
    return ids;
  }, [repairTickets, realMachines]);

  const hasOpenRepairTicket = useCallback(
    (m: Machine): boolean => {
      return openRepairMachineIds.has(String(m.id));
    },
    [openRepairMachineIds]
  );

  // Classifieur dynamique : reflète l'état réel opérationnel (groupe Monday + statut + réparations ouvertes)
  const getMachineKpiCategory = useCallback(
    (m: Machine): Exclude<KpiFilter, 'all'> => {
      // 1. Sortie du parc (groupe "Machines sortie" OU statut "Sortie" / "Hors")
      if (isMachineExited(m)) {
        return 'verifier_sortie';
      }
      const statusText = getColText(m, 'color_mm8dremb').toLowerCase();
      // 2. En réparation : soit statut Monday explicite, soit ticket curatif ouvert non clôturé
      if (
        statusText.includes('réparation') ||
        statusText.includes('reparation') ||
        statusText.includes('panne') ||
        hasOpenRepairTicket(m)
      ) {
        return 'reparation';
      }
      // 3. À vérifier
      if (statusText.includes('vérifier') || statusText.includes('verifier') || statusText.includes('remettre')) {
        return 'verifier_sortie';
      }
      // 4. En service
      if (statusText.includes('service')) {
        return 'service';
      }
      return 'verifier_sortie';
    },
    [hasOpenRepairTicket]
  );

  // Mise à jour en direct du statut d'une machine sur Monday (ex: Sortie -> En service, avec déplacement de groupe automatique)
  const handleChangeMachineStatus = async (machine: Machine, newStatus: string) => {
    setUpdatingMachineId(machine.id);
    const res = await updateMachineStatus(machine.id, newStatus);
    if (res.success) {
      const isNowExited = newStatus.toLowerCase().includes('sortie');
      setMachines((prev) =>
        prev.map((m) =>
          m.id === machine.id
            ? {
                ...m,
                group: isNowExited
                  ? { id: 'group_mm91aq02', title: 'Machines sortie' }
                  : { id: 'topics', title: "Liste des machines en cours d'utilisation" },
                column_values: m.column_values.map((c) =>
                  c.id === 'color_mm8dremb' ? { ...c, text: newStatus } : c
                ),
              }
            : m
        )
      );
      try {
        localStorage.removeItem('parc_machines_cache_v2');
        localStorage.removeItem('parc_machines_cache_ts_v2');
      } catch {}
      setSuccessMessage(
        isNowExited
          ? `"${machine.name}" déplacée dans « Machines sortie » sur Monday !`
          : `"${machine.name}" remise dans le parc actif (« ${newStatus} ») — désormais modifiable !`
      );
      fetchMachines();
    } else {
      toast.error(`Erreur mise à jour statut Monday : ${res.error || 'inconnue'}`);
    }
    setUpdatingMachineId(null);
  };

  // Réattribution d'un numéro d'une machine détruite/sortie vers une remplaçante
  const handleConfirmReassign = async () => {
    if (!reassigningData || !replacementMachineId) return;
    setIsReassigning(true);

    const targetMachine = realMachines.find((m) => String(m.id) === String(replacementMachineId));
    if (!targetMachine) {
      setIsReassigning(false);
      return;
    }

    const cleanTargetName = targetMachine.name.replace(/^\d{1,4}\s*[-–]\s*/, '').trim();
    const replacementNewName = `${reassigningData.number} - ${cleanTargetName}`;

    const res = await reassignMachineNumber(
      String(reassigningData.machine.id),
      String(targetMachine.id),
      reassigningData.number,
      replacementNewName
    );

    setIsReassigning(false);

    if (res.success) {
      setSuccessMessage(`✓ Le numéro Facility #${reassigningData.number} a été réattribué avec succès à ${replacementNewName} !`);
      setReassigningData(null);
      setReplacementMachineId('');
      fetchMachines();
    } else {
      toast.error(`Erreur lors de la réattribution : ${res.error || 'Erreur inconnue'}`);
    }
  };

  // Statistiques KPI du parc de vraies machines
  const stats = useMemo(() => {
    let service = 0;
    let reparation = 0;
    let verifier = 0;

    realMachines.forEach((m) => {
      const cat = getMachineKpiCategory(m);
      if (cat === 'service') service += 1;
      else if (cat === 'reparation') reparation += 1;
      else verifier += 1;
    });

    const parcActif = service + reparation;

    return {
      parcActif,
      total: realMachines.length,
      service,
      reparation,
      verifier,
    };
  }, [realMachines, getMachineKpiCategory]);

  // Filtrage des machines si une tuile KPI est cliquée
  const filteredMachines = useMemo(() => {
    if (!activeTile) return [];
    const q = searchTerm.trim().toLowerCase();
    return realMachines.filter((m) => {
      const name = m.name.toLowerCase();
      const type = getColText(m, 'color_mm8t2mn5').toLowerCase();
      const site = getColText(m, 'dropdown_mm8d4vj2').toLowerCase();
      const serial = getColText(m, 'dropdown_mm8dt337').toLowerCase();
      const matchSearch =
        !q || name.includes(q) || type.includes(q) || site.includes(q) || serial.includes(q);

      if (!matchSearch) return false;
      if (activeTile === 'all') return getMachineKpiCategory(m) !== 'verifier_sortie';
      return getMachineKpiCategory(m) === activeTile;
    });
  }, [realMachines, activeTile, searchTerm, getMachineKpiCategory]);

  // Événements du calendrier FullCalendar (Pastilles des passages + Planning existant)
  const calendarEvents = useMemo(() => {
    const events: any[] = [];

    // 1. Pastilles des contrôles réalisés (Fiche de contrôle)
    realisedControles.forEach((c) => {
      if (!c.date) return;
      const lower = (c.etatGeneral || '').toLowerCase();
      const isNC =
        lower.includes('nc') ||
        lower.includes('non conforme') ||
        lower.includes('rouge') ||
        lower.includes('arret') ||
        lower.includes('arrêt');
      const isMoyen =
        lower.includes('moyen') ||
        lower.includes('orange') ||
        lower.includes('usure') ||
        lower.includes('surveill');

      let dotBg = '#00C875';
      let dotBorder = '#0E7042';
      let symbol = '🟢';

      if (isNC) {
        dotBg = '#E2445C';
        dotBorder = '#961C2E';
        symbol = '🔴';
      } else if (isMoyen) {
        dotBg = '#F7AC37';
        dotBorder = '#D66927';
        symbol = '🟠';
      }

      // Nettoyage complet du titre pour supprimer "Contrôle : Contrôle -", "Contrôle -", etc.
      const rawName = c.machineName || c.name || '';
      const cleanMachineName = rawName
        .replace(/^contr[oô]le\s*[-:]*\s*/gi, '')
        .replace(/^contr[oô]le\s*[-:]*\s*/gi, '')
        .trim();

      const matchedMachineForEvent = realMachines.find(
        (m) =>
          (c.machineId && String(m.id) === String(c.machineId)) ||
          m.name.toLowerCase().trim() === cleanMachineName.toLowerCase().trim()
      );
      const eventSite = matchedMachineForEvent ? getColText(matchedMachineForEvent, 'dropdown_mm8d4vj2') : '—';

      events.push({
        id: `controle-${c.id}`,
        title: `${symbol} ${cleanMachineName}`,
        start: c.date,
        allDay: true,
        backgroundColor: dotBg,
        borderColor: dotBorder,
        textColor: '#FFFFFF',
        extendedProps: {
          isControleRealise: true,
          controleData: c,
          machine: cleanMachineName,
          site: eventSite,
          reservedBy: c.technicienName || 'Christophe',
          type: 'Contrôle Technique',
          status: `Résultat : ${c.etatGeneral}`,
          fromDate: c.date,
          toDate: c.date,
          isRecurring: false,
          isMachineInRepair: isNC,
        },
      });
    });

    // 2. Passages et réservations historiques
    planningItems.forEach((item) => {
      const timerangeCol = item.column_values?.find((c) => c.id === 'timerange_mm8gy9t0');
      const timerange = parseTimerange(timerangeCol?.value);
      if (!timerange) return;

      const site = getColText(item, 'dropdown_mm8dr9jz');
      const animateur = getColText(item, 'lookup_mm8d375q');
      const reservedByVal = getColText(item, 'text_mm8jd1am');
      const type = getColText(item, 'color_mm8jw038');
      const rawStatus = getColText(item, 'color_mm8j2n3q');

      const calculatedStatus = getCalculatedStatus(timerange, rawStatus);
      if (!calculatedStatus) return;

      let bgColor = '#39A9DC';
      let borderColor = '#2692C3';
      if (calculatedStatus === 'Terminée') {
        bgColor = '#94A3B8';
        borderColor = '#64748B';
      } else if (type.toLowerCase().includes('réparation')) {
        bgColor = '#E2445C';
        borderColor = '#961C2E';
      } else if (type.toLowerCase().includes('maintenance')) {
        bgColor = '#F7AC37';
        borderColor = '#D66927';
      }

      const cleanPlanningName = (item.name || '')
        .replace(/^contr[oô]le\s*[-:]*\s*/gi, '')
        .replace(/^contr[oô]le\s*[-:]*\s*/gi, '')
        .trim();

      events.push({
        id: item.id,
        title: `📅 ${cleanPlanningName}${site && site !== '—' ? ` • ${site}` : ''}`,
        start: timerange.from,
        end: toFullCalendarEndDate(timerange.to),
        allDay: true,
        backgroundColor: bgColor,
        borderColor: borderColor,
        textColor: '#FFFFFF',
        extendedProps: {
          machine: cleanPlanningName,
          site,
          animateur,
          reservedBy: reservedByVal,
          type,
          status: calculatedStatus,
          fromDate: timerange.from,
          toDate: timerange.to,
          isRecurring: false,
          isMachineInRepair: false,
        },
      });
    });

    // 3. Revisites techniques planifiées sur 6 mois (groupées par secteur)
    const processedRevisiteMachineIds = new Set<string>();

    realisedControles.forEach((c) => {
      if (!c.dateRevisite || !/^\d{4}-\d{2}-\d{2}/.test(c.dateRevisite.trim())) return;
      const cleanMachineName = (c.machineName || c.name || '')
        .replace(/^contr[oô]le\s*[-:]*\s*/gi, '')
        .trim();
      const matchedM = realMachines.find(
        (m) =>
          (c.machineId && String(m.id) === String(c.machineId)) ||
          m.name.toLowerCase().trim() === cleanMachineName.toLowerCase().trim()
      );
      const eventSite = matchedM ? getColText(matchedM, 'dropdown_mm8d4vj2') : '—';
      if (c.machineId) processedRevisiteMachineIds.add(String(c.machineId));

      events.push({
        id: `revisite-${c.id}`,
        title: `🔄 Revisite : ${cleanMachineName}${eventSite && eventSite !== '—' ? ` • ${eventSite}` : ''}`,
        start: c.dateRevisite.trim(),
        allDay: true,
        backgroundColor: '#8B5CF6',
        borderColor: '#6D28D9',
        textColor: '#FFFFFF',
        extendedProps: {
          isRevisite: true,
          machine: cleanMachineName,
          site: eventSite,
          reservedBy: c.technicienName || 'Christophe',
          type: 'Revisite Technique',
          status: 'À vérifier sur site',
          fromDate: c.dateRevisite.trim(),
          toDate: c.dateRevisite.trim(),
          isRecurring: false,
          isMachineInRepair: false,
        },
      });
    });

    // Revisites inscrites directement sur les colonnes machines (date_mm9195h2)
    realMachines.forEach((m) => {
      if (processedRevisiteMachineIds.has(String(m.id))) return;
      const dateRev = getColText(m, 'date_mm9195h2');
      if (!dateRev || !/^\d{4}-\d{2}-\d{2}/.test(dateRev.trim())) return;
      const cleanMachineName = m.name.replace(/^contr[oô]le\s*[-:]*\s*/gi, '').trim();
      const mSite = getColText(m, 'dropdown_mm8d4vj2') || '—';

      events.push({
        id: `revisite-m-${m.id}`,
        title: `🔄 Revisite : ${cleanMachineName}${mSite && mSite !== '—' ? ` • ${mSite}` : ''}`,
        start: dateRev.trim(),
        allDay: true,
        backgroundColor: '#8B5CF6',
        borderColor: '#6D28D9',
        textColor: '#FFFFFF',
        extendedProps: {
          isRevisite: true,
          machine: cleanMachineName,
          site: mSite,
          reservedBy: 'Christophe',
          type: 'Revisite Technique',
          status: 'À vérifier sur site',
          fromDate: dateRev.trim(),
          toDate: dateRev.trim(),
          isRecurring: false,
          isMachineInRepair: false,
        },
      });
    });

    // 4. Traçabilité des machines sorties du parc (marqueur sur la date de sortie dans l'Agenda)
    realMachines.forEach((m) => {
      const statusText = getColText(m, 'color_mm8dremb').toLowerCase();
      let exitInfo: ReturnType<typeof parseMachineExitInfo> = null;
      for (const cv of m.column_values || []) {
        const parsed = parseMachineExitInfo(cv.text || cv.display_value || '');
        if (parsed) {
          exitInfo = parsed;
          break;
        }
      }
      if (!exitInfo && !statusText.includes('sortie')) return;
      if (!exitInfo?.date) return;

      const mSite = getColText(m, 'dropdown_mm8d4vj2') || '—';
      events.push({
        id: `exit-${m.id}`,
        title: `🚪 Sortie : ${m.name} (${exitInfo.reason})`,
        start: exitInfo.date,
        allDay: true,
        backgroundColor: '#475569',
        borderColor: '#1E293B',
        textColor: '#FFFFFF',
        extendedProps: {
          isMachineExit: true,
          exitData: exitInfo,
          machine: m.name,
          site: mSite,
          reservedBy: exitInfo.author || 'Christophe',
          type: 'Sortie du parc',
          status: `Sortie — ${exitInfo.reason}`,
          fromDate: exitInfo.date,
          toDate: exitInfo.date,
          isRecurring: false,
          isMachineInRepair: false,
        },
      });
    });

    return events;
  }, [realisedControles, planningItems, realMachines]);

  // Helper traçabilité sortie pour une machine
  const getMachineExitData = useCallback((m: Machine) => {
    for (const cv of m.column_values || []) {
      const parsed = parseMachineExitInfo(cv.text || cv.display_value || '');
      if (parsed) return parsed;
    }
    return null;
  }, []);

  // Revisites techniques échues / aujourd'hui / dans les 3 prochains jours (Réveil Revisites)
  const dueRevisites = useMemo(() => {
    const todayStr = getTodayStr();
    const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const byMachine = new Map<
      string,
      { machineId: string; machineName: string; site: string; date: string; diffDays: number }
    >();

    // Dernière date de contrôle réalisée par machine (si contrôle déjà fait >= dateRevisite, on considère la revisite soldée)
    const latestCtrlByMachine = new Map<string, string>();
    for (const c of realisedControles) {
      if (!c.machineId || !c.date) continue;
      const prev = latestCtrlByMachine.get(String(c.machineId));
      if (!prev || c.date > prev) latestCtrlByMachine.set(String(c.machineId), c.date);
    }

    const consider = (machineId: string, machineName: string, site: string, dateStr: string) => {
      const clean = dateStr.trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return;
      if (dismissedRevisiteIds.includes(machineId)) return;
      const lastCtrl = latestCtrlByMachine.get(machineId);
      if (lastCtrl && lastCtrl >= clean) return;

      const targetMs = new Date(`${clean}T00:00:00`).getTime();
      const diffDays = Math.round((targetMs - todayMs) / DAY_MS);
      if (diffDays <= 3 && diffDays >= -45) {
        const existing = byMachine.get(machineId);
        if (!existing || clean > existing.date) {
          byMachine.set(machineId, { machineId, machineName, site, date: clean, diffDays });
        }
      }
    };

    for (const m of activeParcMachines) {
      const dateRev = getColText(m, 'date_mm9195h2');
      if (dateRev && dateRev !== '—') {
        consider(String(m.id), m.name, getColText(m, 'dropdown_mm8d4vj2'), dateRev);
      }
    }

    return Array.from(byMachine.values()).sort((a, b) => a.diffDays - b.diffDays);
  }, [activeParcMachines, realisedControles, dismissedRevisiteIds]);

  // Déclenchement automatique du carillon doux + notification Monday 1x/jour si revisite due aujourd'hui ou en retard
  // (Envoie uniquement à l'utilisateur connecté s'il s'agit de Christophe, ou en test manuel sur son propre compte)
  useEffect(() => {
    const urgentRevisites = dueRevisites.filter((r) => r.diffDays <= 0);
    if (urgentRevisites.length === 0) return;

    if (revisiteSoundOn && !chimePlayedRef.current) {
      chimePlayedRef.current = true;
      playRevisiteChime();
    }

    if (currentUserId === MONDAY_USER_IDS.CHRISTOPHE) {
      urgentRevisites.forEach((r) => {
        void sendMondayNativeNotification({
          userId: MONDAY_USER_IDS.CHRISTOPHE,
          targetItemId: r.machineId,
          dedupeKey: `rev_${r.machineId}_${r.date}`,
          text: `🔔 Rappel revisite technique : ${r.machineName}${r.site && r.site !== '—' ? ` (${r.site})` : ''} prévue le ${formatDateFR(r.date)}.`,
        });
      });
    }
  }, [dueRevisites, revisiteSoundOn, currentUserId]);

  // Secteurs / Communes disponibles pour regrouper les passages et tournées
  const availableSectors = useMemo(() => {
    const set = new Set<string>();
    realMachines.forEach((m) => {
      const s = getColText(m, 'dropdown_mm8d4vj2');
      if (s && s !== '—' && s !== 'Non affecté / Dépôt') set.add(s.trim());
    });
    planningItems.forEach((p) => {
      const s = getColText(p, 'dropdown_mm8dr9jz');
      if (s && s !== '—') set.add(s.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [realMachines, planningItems]);

  // Événements filtrés selon le secteur géographique choisi (Guérande, La Baule, etc.)
  const filteredCalendarEvents = useMemo(() => {
    if (selectedSector === 'all') return calendarEvents;
    const target = selectedSector.toLowerCase().trim();
    return calendarEvents.filter((ev) => {
      const site = (ev.extendedProps?.site || '').toLowerCase();
      const title = ev.title.toLowerCase();
      return site.includes(target) || title.includes(target);
    });
  }, [calendarEvents, selectedSector]);

  // Statistiques de la tournée pour le secteur choisi
  const sectorTourneeStats = useMemo(() => {
    const events = selectedSector === 'all' ? calendarEvents : filteredCalendarEvents;
    const totalInterventions = events.length;
    const revisitesCount = events.filter((e) => e.extendedProps?.isRevisite).length;
    const controlesCount = events.filter((e) => e.extendedProps?.isControleRealise).length;
    return { totalInterventions, revisitesCount, controlesCount };
  }, [calendarEvents, filteredCalendarEvents, selectedSector]);

  // Clic sur un événement du calendrier (Ouverture modal interactif)
  const handleEventClick = (info: any) => {
    const props = info.event.extendedProps;
    const cleanMachineName = (props.machine || info.event.title || '')
      .replace(/^contr[oô]le\s*[-:]*\s*/gi, '')
      .replace(/^contr[oô]le\s*[-:]*\s*/gi, '')
      .trim();

    // Trouver la machine correspondante dans realMachines
    const matched = realMachines.find((m) =>
      m.id === props.controleData?.machineId ||
      m.name.toLowerCase().trim() === cleanMachineName.toLowerCase().trim() ||
      cleanMachineName.toLowerCase().startsWith(m.name.toLowerCase().slice(0, 10)) ||
      m.name.toLowerCase().startsWith(cleanMachineName.toLowerCase().slice(0, 10))
    );

    setSelectedEvent({
      id: info.event.id,
      machine: cleanMachineName,
      site: props.site || '—',
      fromDate: props.fromDate || info.event.startStr,
      toDate: props.toDate || info.event.endStr || props.fromDate,
      reservedBy: props.reservedBy || '—',
      type: props.type || 'Contrôle',
      status: props.status || 'Effectué',
      isRecurring: Boolean(props.isRecurring),
      isMachineInRepair: Boolean(props.isMachineInRepair),
      isControleRealise: Boolean(props.isControleRealise),
      isRevisite: Boolean(props.isRevisite),
      isMachineExit: Boolean(props.isMachineExit),
      controleData: props.controleData,
      exitData: props.exitData,
      matchedMachineId: matched?.id,
    });
  };

  // Définition des 4 tuiles KPI avec badges officiels
  const kpiTiles = [
    {
      key: 'all' as const,
      number: '01',
      label: 'Parc actif',
      sublabel: `+ ${stats.verifier} sorties`,
      count: stats.parcActif,
      icon: <Monitor size={22} color="#39A9DC" />,
      color: '#39A9DC',
      borderActive: '#39A9DC',
      bgActive: '#EBF6FC',
    },
    {
      key: 'service' as const,
      number: '02',
      label: 'En service',
      sublabel: undefined,
      count: stats.service,
      icon: <CheckCircle2 size={22} color="#00C875" />,
      color: '#00C875',
      borderActive: '#00C875',
      bgActive: '#EDFBF4',
    },
    {
      key: 'reparation' as const,
      number: '03',
      label: 'En réparation',
      sublabel: undefined,
      count: stats.reparation,
      icon: <Wrench size={22} color="#E2445C" />,
      color: '#E2445C',
      borderActive: '#E2445C',
      bgActive: '#FDECEE',
    },
    {
      key: 'verifier_sortie' as const,
      number: '04',
      label: 'Machines sorties',
      sublabel: undefined,
      count: stats.verifier,
      icon: <AlertTriangle size={22} color="#F7AC37" />,
      color: '#F7AC37',
      borderActive: '#F7AC37',
      bgActive: '#FFF8EC',
    },
  ];

  return (
    <div
      className="facility-app-container"
      style={{
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        backgroundColor: '#F8FAFC',
        minHeight: '100vh',
        color: '#1B4565',
        boxSizing: 'border-box',
      }}
    >
      {/* ================= EN-TÊTE OFFICIEL GROUPE FACILITY ================= */}
      <div
        className="facility-header-card"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          marginBottom: '26px',
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2EEF5',
          boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
          {/* Logo officiel Groupe Facility (Non déformé) */}
          <div style={{ display: 'flex', alignItems: 'center', minWidth: '100px' }}>
            <img
              className="facility-header-logo"
              src="https://files-public.monday.com/euc1/4853404b-84ea-4006-aab2-0e6de2c4dfdb/Facility-logo_couleur01.svg"
              alt="Logo Groupe Facility"
              style={{
                height: '42px',
                width: 'auto',
                maxWidth: '150px',
                objectFit: 'contain',
              }}
            />
          </div>

          <div className="facility-header-divider" />

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h1
                className="facility-header-title"
                style={{
                  margin: 0,
                  fontWeight: 900,
                  fontFamily: "'Ruda', sans-serif",
                  color: '#1B4565',
                  letterSpacing: '-0.4px',
                }}
              >
                Parc Matériel & Machines
              </h1>
              <span
                style={{
                  backgroundColor: '#EBF6FC',
                  color: '#39A9DC',
                  fontFamily: "'Ruda', sans-serif",
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '6px',
                  letterSpacing: '0.5px',
                  whiteSpace: 'nowrap',
                }}
              >
                FACILITY {new Date().getFullYear()}
              </span>
            </div>
            <p
              className="facility-header-subtitle"
              style={{
                margin: '4px 0 0 0',
                fontSize: '13px',
                color: '#3989B7',
                fontWeight: 500,
                fontFamily: "'Plus Jakarta Sans', sans-serif",
                lineHeight: 1.35,
              }}
            >
              Fiche de contrôle terrain, maintenance préventive (12 mois) &amp; agenda des interventions
            </p>
          </div>
        </div>

        {/* Indicateur de date du jour */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div
            className="facility-header-date"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 14px',
              borderRadius: '10px',
              backgroundColor: '#F5F9FC',
              border: '1px solid #E2EEF5',
              fontSize: '13px',
              color: '#1B4565',
              fontWeight: 600,
            }}
          >
            <Clock size={16} color="#39A9DC" />
            <span>
              {new Date().toLocaleDateString('fr-FR', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </span>
          </div>
        </div>
      </div>

      {/* ================= BARRE DE NAVIGATION PAR ONGLETS DU HUB ================= */}
      <div className="facility-tabs-wrapper" style={{ position: 'relative', display: 'flex', alignItems: 'center', marginBottom: '22px' }}>
        {canScrollTabsLeft && (
          <div
            className="tabs-scroll-arrow left"
            style={{
              position: 'absolute',
              left: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 10,
              display: 'flex',
              alignItems: 'center',
              paddingRight: '12px',
              background: 'linear-gradient(to right, #F8FAFC 65%, transparent)',
            }}
          >
            <button
              type="button"
              onClick={() => scrollTabs(-140)}
              aria-label="Défiler vers la gauche"
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '50%',
                border: '1.5px solid #C8DCE8',
                backgroundColor: '#FFFFFF',
                color: '#1B4565',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
              }}
            >
              <ChevronLeft size={16} strokeWidth={2.5} />
            </button>
          </div>
        )}

        <div
          ref={tabsNavRef}
          onScroll={checkTabsScroll}
          className="facility-tabs-nav"
          style={{ flex: 1, margin: 0 }}
        >
          {/* Onglet 1 : Fiche de Contrôle (Terrain) - Prioritaire */}
          <button
            type="button"
            className="facility-tab-btn"
            onClick={() => setActiveTab('inspection')}
            style={{
              border: activeTab === 'inspection' ? '1.5px solid #39A9DC' : '1px solid #E2EEF5',
              backgroundColor: activeTab === 'inspection' ? '#39A9DC' : '#FFFFFF',
              color: activeTab === 'inspection' ? '#FFFFFF' : '#1B4565',
              boxShadow: activeTab === 'inspection' ? '0 4px 14px rgba(57, 169, 220, 0.3)' : 'none',
            }}
          >
            <ClipboardCheck size={19} />
            <span className="desktop-tab-label">Fiche de Contrôle (Terrain)</span>
            <span className="mobile-tab-label">Fiche Contrôle</span>
          </button>

          {/* Onglet 2 : Maintenance Préventive (12 Mois) */}
          <button
            type="button"
            className="facility-tab-btn"
            onClick={() => setActiveTab('matrix')}
            style={{
              border: activeTab === 'matrix' ? '1.5px solid #1B4565' : '1px solid #E2EEF5',
              backgroundColor: activeTab === 'matrix' ? '#1B4565' : '#FFFFFF',
              color: activeTab === 'matrix' ? '#FFFFFF' : '#1B4565',
              boxShadow: activeTab === 'matrix' ? '0 4px 14px rgba(27, 69, 101, 0.25)' : 'none',
            }}
          >
            <LayoutGrid size={19} />
            <span className="desktop-tab-label">Maintenance Préventive (12 Mois)</span>
            <span className="mobile-tab-label">Préventive (12M)</span>
          </button>

          {/* Onglet 3 : Historique des Passages (Agenda) */}
          <button
            type="button"
            className="facility-tab-btn"
            onClick={() => setActiveTab('agenda')}
            style={{
              border: activeTab === 'agenda' ? '1.5px solid #F7AC37' : '1px solid #E2EEF5',
              backgroundColor: activeTab === 'agenda' ? '#F7AC37' : '#FFFFFF',
              color: activeTab === 'agenda' ? '#FFFFFF' : '#1B4565',
              boxShadow: activeTab === 'agenda' ? '0 4px 14px rgba(247, 172, 55, 0.3)' : 'none',
            }}
          >
            <CalendarIcon size={19} />
            <span className="desktop-tab-label">Historique &amp; Agenda (Passages)</span>
            <span className="mobile-tab-label">Agenda Passages</span>
          </button>

          {/* Onglet 4 : Indicateurs & Plan d'action */}
          <button
            type="button"
            className="facility-tab-btn"
            onClick={() => setActiveTab('indicators')}
            style={{
              border: activeTab === 'indicators' ? '1.5px solid #00A389' : '1px solid #E2EEF5',
              backgroundColor: activeTab === 'indicators' ? '#00A389' : '#FFFFFF',
              color: activeTab === 'indicators' ? '#FFFFFF' : '#1B4565',
              boxShadow: activeTab === 'indicators' ? '0 4px 14px rgba(0, 163, 137, 0.3)' : 'none',
            }}
          >
            <BarChart3 size={19} />
            <span className="desktop-tab-label">Indicateurs &amp; Plan d'action</span>
            <span className="mobile-tab-label">Indicateurs</span>
            {(() => {
              const curatifCount = repairTickets.filter(
                (t) =>
                  !isTicketRepaired(t.status, t.groupTitle) &&
                  !(isChristineInvoiceTicket(t) && !t.machineId)
              ).length;
              return curatifCount > 0 ? (
                <span
                  style={{
                    backgroundColor: activeTab === 'indicators' ? '#FFFFFF' : '#E2445C',
                    color: activeTab === 'indicators' ? '#E2445C' : '#FFFFFF',
                    borderRadius: '10px',
                    padding: '2px 7px',
                    fontSize: '11px',
                    fontWeight: 800,
                    marginLeft: '4px',
                  }}
                >
                  {curatifCount}
                </span>
              ) : null;
            })()}
          </button>

          {/* Onglet 5 : Échanges, Alertes Secteur & Factures Christine */}
          {(() => {
            const unreadCount = maintenanceAlerts.filter((a) => !a.seen && a.direction === 'to_atelier').length;
            const pendingChristineCount = repairTickets.filter(
              (t) => isChristineInvoiceTicket(t) && !isTicketRepaired(t.status) && !t.machineId
            ).length;
            const totalBadge = unreadCount + pendingChristineCount;
            return (
              <button
                type="button"
                className="facility-tab-btn"
                onClick={() => setActiveTab('alerts')}
                style={{
                  border: activeTab === 'alerts' ? '1.5px solid #F7AC37' : '1px solid #E2EEF5',
                  backgroundColor: activeTab === 'alerts' ? '#F7AC37' : '#FFFFFF',
                  color: activeTab === 'alerts' ? '#FFFFFF' : '#1B4565',
                  boxShadow: activeTab === 'alerts' ? '0 4px 14px rgba(247, 172, 55, 0.3)' : 'none',
                }}
              >
                <Bell size={19} />
                <span className="desktop-tab-label">Alertes &amp; Factures</span>
                <span className="mobile-tab-label">Alertes</span>
                {totalBadge > 0 && (
                  <span
                    style={{
                      backgroundColor: activeTab === 'alerts' ? '#FFFFFF' : '#E2445C',
                      color: activeTab === 'alerts' ? '#E2445C' : '#FFFFFF',
                      borderRadius: '10px',
                      padding: '2px 7px',
                      fontSize: '11px',
                      fontWeight: 800,
                      marginLeft: '4px',
                    }}
                  >
                    {totalBadge}
                  </span>
                )}
              </button>
            );
          })()}

        </div>

        {canScrollTabsRight && (
          <div
            className="tabs-scroll-arrow right"
            style={{
              position: 'absolute',
              right: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 10,
              display: 'flex',
              alignItems: 'center',
              paddingLeft: '12px',
              background: 'linear-gradient(to left, #F8FAFC 65%, transparent)',
            }}
          >
            <button
              type="button"
              onClick={() => scrollTabs(140)}
              aria-label="Défiler vers la droite"
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '50%',
                border: '1.5px solid #C8DCE8',
                backgroundColor: '#FFFFFF',
                color: '#1B4565',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
              }}
            >
              <ChevronRight size={16} strokeWidth={2.5} />
            </button>
          </div>
        )}
      </div>

      {/* Barre d'actions Parc Machines (toujours accessible en 1 tap sur PC & Smartphone, jamais masquée par le scroll des onglets) */}
      <div className="erp-machine-actions-bar">
        <button
          type="button"
          className="erp-action-btn erp-action-btn-add"
          onClick={() => setIsCreateMachineModalOpen(true)}
          title="Ajouter une nouvelle machine directement sur le tableau Monday Liste des machines"
        >
          <Plus size={16} strokeWidth={2.8} />
          <span className="desktop-tab-label">Ajouter une machine</span>
          <span className="mobile-tab-label">Ajouter</span>
        </button>

        <button
          type="button"
          className="erp-action-btn erp-action-btn-edit"
          onClick={() => openEditMachineModal(null)}
          title="Modifier la légende, le N° de série, le site ou le descriptif d'une machine"
        >
          <Pencil size={15} strokeWidth={2.4} />
          <span className="desktop-tab-label">Modifier une machine</span>
          <span className="mobile-tab-label">Modifier</span>
        </button>

        <button
          type="button"
          className="erp-action-btn erp-action-btn-delete"
          onClick={() => setIsDeleteMachineModalOpen(true)}
          title="Déclarer une sortie ou archiver une machine du parc actif sur Monday"
        >
          <Trash2 size={15} strokeWidth={2.3} />
          <span className="desktop-tab-label">Sortie / Supprimer</span>
          <span className="mobile-tab-label">Sortie</span>
        </button>
      </div>

      {/* Bandeau Réveil Revisites Techniques (Aujourd'hui / En retard / J-3) + Sonnerie & Export Outlook */}
      {dueRevisites.length > 0 && (
        <div
          style={{
            margin: '12px 0 14px 0',
            padding: '14px 18px',
            borderRadius: '14px',
            background: 'linear-gradient(135deg, #F5F3FF 0%, #EDE9FE 100%)',
            border: '2px solid #8B5CF6',
            boxShadow: '0 6px 20px rgba(139, 92, 246, 0.16)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  backgroundColor: '#7C3AED',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <BellRing size={18} />
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 900, color: '#4C1D95', fontFamily: "'Ruda', sans-serif" }}>
                  ⏰ Réveil Revisites Techniques ({dueRevisites.length} à prévoir)
                </div>
                <div style={{ fontSize: '12px', color: '#5B21B6' }}>
                  Rappel automatique Monday + export alarme Outlook / téléphone (.ics)
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  const next = !revisiteSoundOn;
                  setRevisiteSoundOn(next);
                  setRevisiteSoundEnabled(next);
                  if (next) playRevisiteChime();
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 10px',
                  borderRadius: '9px',
                  border: '1px solid #C4B5FD',
                  backgroundColor: '#FFFFFF',
                  color: '#5B21B6',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {revisiteSoundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
                <span>{revisiteSoundOn ? 'Sonnerie activée' : 'Sonnerie coupée'}</span>
              </button>
              <button
                type="button"
                onClick={() => playRevisiteChime()}
                style={{
                  padding: '6px 10px',
                  borderRadius: '9px',
                  border: '1px solid #C4B5FD',
                  backgroundColor: '#FFFFFF',
                  color: '#5B21B6',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                🔔 Tester bip
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
            {dueRevisites.map((rev) => {
              const badgeLabel =
                rev.diffDays < 0
                  ? `En retard (${Math.abs(rev.diffDays)} j.)`
                  : rev.diffDays === 0
                  ? "Aujourd'hui"
                  : `Dans ${rev.diffDays} j.`;
              const badgeBg = rev.diffDays < 0 ? '#DC2626' : rev.diffDays === 0 ? '#D97706' : '#7C3AED';
              const busy = revisiteBusyId === rev.machineId;

              return (
                <div
                  key={rev.machineId}
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '10px',
                    border: '1px solid #DDD6FE',
                    padding: '9px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  <div style={{ minWidth: '180px', flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '13px', fontWeight: 800, color: '#1B4565' }}>{rev.machineName}</span>
                      <span
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 800,
                          color: '#FFFFFF',
                          backgroundColor: badgeBg,
                          padding: '2px 8px',
                          borderRadius: '999px',
                        }}
                      >
                        {badgeLabel} · {formatDateFR(rev.date)}
                      </span>
                    </div>
                    {rev.site && rev.site !== '—' && (
                      <div style={{ fontSize: '11.5px', color: '#57778E', marginTop: '2px' }}>📍 {rev.site}</div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setPreSelectedMachineId(rev.machineId);
                        setInspectionModalMachineId(rev.machineId);
                      }}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: '#39A9DC',
                        color: '#FFFFFF',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      📋 Contrôler
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        downloadRevisiteIcs({
                          machineName: rev.machineName,
                          site: rev.site,
                          date: rev.date,
                        })
                      }
                      style={{
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: '1px solid #C4B5FD',
                        backgroundColor: '#F5F3FF',
                        color: '#5B21B6',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      📅 Outlook (.ics)
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        const targetUid = currentUserId || MONDAY_USER_IDS.GUILLAUME;
                        const ok = await sendMondayNativeNotification({
                          userId: targetUid,
                          targetItemId: rev.machineId,
                          text: `🔔 Rappel revisite technique : ${rev.machineName}${rev.site && rev.site !== '—' ? ` (${rev.site})` : ''} prévue le ${formatDateFR(rev.date)}.`,
                        });
                        setSuccessMessage(
                          ok
                            ? `Notification Monday envoyée sur votre cloche (sans pinguer Christophe) !`
                            : `Impossible d'envoyer la notification Monday.`
                        );
                      }}
                      title="Tester l'envoi d'une notification dans votre cloche Monday"
                      style={{
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: '1px solid #BAE6FD',
                        backgroundColor: '#F0F9FF',
                        color: '#0369A1',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      🔔 Notif (moi)
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setRevisiteBusyId(rev.machineId);
                        const d = new Date(`${rev.date}T00:00:00`);
                        d.setDate(d.getDate() + 7);
                        const nextStr = d.toISOString().split('T')[0];
                        const r = await updateMachineRevisiteDate(rev.machineId, nextStr);
                        setRevisiteBusyId(null);
                        if (r.success) {
                          setSuccessMessage(`Revisite de "${rev.machineName}" reportée au ${formatDateFR(nextStr)} !`);
                          fetchMachines();
                        }
                      }}
                      style={{
                        padding: '6px 9px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#FFFFFF',
                        color: '#475569',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: busy ? 'wait' : 'pointer',
                      }}
                    >
                      +7 j.
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setRevisiteBusyId(rev.machineId);
                        const r = await updateMachineRevisiteDate(rev.machineId, null);
                        setRevisiteBusyId(null);
                        setDismissedRevisiteIds((prev) => [...prev, rev.machineId]);
                        if (r.success) {
                          setSuccessMessage(`Rappel revisite clôturé pour "${rev.machineName}".`);
                          fetchMachines();
                        }
                      }}
                      style={{
                        padding: '6px 9px',
                        borderRadius: '8px',
                        border: '1px solid #A7F3D0',
                        backgroundColor: '#ECFDF5',
                        color: '#047857',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: busy ? 'wait' : 'pointer',
                      }}
                    >
                      ✓ Fait
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Bannière d'alerte très visible lorsque des messages reçus des animatrices sont en attente */}
      {(() => {
        const unreadCount = maintenanceAlerts.filter((a) => !a.seen && a.direction === 'to_atelier').length;
        if (unreadCount === 0 || activeTab === 'alerts') return null;
        return (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 20px',
              borderRadius: '14px',
              backgroundColor: '#FFF8EC',
              border: '2px solid #F7AC37',
              margin: '14px 0 6px 0',
              boxShadow: '0 6px 18px rgba(247, 172, 55, 0.18)',
              gap: '16px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  backgroundColor: '#E2445C',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: '14px',
                  boxShadow: '0 3px 8px rgba(226, 68, 92, 0.3)',
                  flexShrink: 0,
                }}
              >
                {unreadCount}
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 900, color: '#B86114', fontFamily: "'Ruda', sans-serif" }}>
                  🔔 {unreadCount} nouveau{unreadCount > 1 ? 'x' : ''} signalement{unreadCount > 1 ? 's' : ''} / message{unreadCount > 1 ? 's' : ''} reçu{unreadCount > 1 ? 's' : ''} des Responsables de Secteur !
                </div>
                <div style={{ fontSize: '12.5px', color: '#854D0E', marginTop: '2px' }}>
                  Natacha, Ketty ou Émilie vous ont envoyé une consigne ou un problème matériel à traiter.
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('alerts')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 18px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: '#D66927',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 800,
                cursor: 'pointer',
                boxShadow: '0 3px 10px rgba(214, 105, 39, 0.3)',
                whiteSpace: 'nowrap',
              }}
            >
              <span>Consulter l'espace Alertes</span>
              <span>&rarr;</span>
            </button>
          </div>
        );
      })()}

      {/* Toast Notification Flottant (Pop-up moderne en bas à droite) */}
      {successMessage && (
        <div
          className="facility-toast-popup"
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 99999,
            backgroundColor: '#FFFFFF',
            border: '1.5px solid #00C875',
            borderRadius: '14px',
            padding: '14px 18px',
            minWidth: '320px',
            maxWidth: '480px',
            boxShadow: '0 12px 36px rgba(0, 200, 117, 0.22), 0 4px 14px rgba(27, 69, 101, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                backgroundColor: '#E6F8F0',
                border: '1px solid #A7F3D0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <CheckCircle2 size={20} color="#00C875" />
            </div>
            <div>
              <div
                style={{
                  fontSize: '13px',
                  fontWeight: 800,
                  color: '#0E7042',
                  fontFamily: "'Ruda', sans-serif",
                  letterSpacing: '0.2px',
                }}
              >
                Action enregistrée
              </div>
              <div
                style={{
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: '#1B4565',
                  marginTop: '2px',
                  lineHeight: 1.35,
                }}
              >
                {successMessage}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            title="Fermer la notification"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#F1F5F9',
              color: '#64748B',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '14px',
              fontWeight: 800,
              flexShrink: 0,
              transition: 'background 0.15s ease',
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* ================= ONGLET 1 (PRIORITAIRE) : FICHE DE CONTRÔLE TERRAIN ================= */}
      {activeTab === 'inspection' && (
        <InspectionForm
          machines={activeParcMachines}
          referentielPoints={referentielPoints}
          realisedControles={realisedControles}
          initialMachineId={preSelectedMachineId}
          onReferentielChanged={() => loadMaintenanceData(true)}
          onOpenCreateMachineModal={() => setIsCreateMachineModalOpen(true)}
          onEditMachine={(mId) => openEditMachineModal(mId)}
          onInspectionSuccess={(name, date, resolvedCount) => {
            loadMaintenanceData();
            fetchMachines();
            if (resolvedCount && resolvedCount > 0) {
              setSuccessMessage(`Contrôle validé et machine remise En service ! (${name} - ticket de réparation clôturé)`);
            } else {
              setSuccessMessage(`Contrôle validé avec succès pour ${name} (${date}) !`);
            }
          }}
        />
      )}

      {/* ================= ONGLET 2 : MAINTENANCE PRÉVENTIVE (12 MOIS) ================= */}
      {activeTab === 'matrix' && (
        <MaintenanceMatrix
          machines={activeParcMachines}
          onDataChanged={fetchMachines}
          onEditMachine={(mId) => openEditMachineModal(mId)}
        />
      )}

      {/* ================= ONGLET 3 : AGENDA (HISTORIQUE ET PARC) ================= */}
      {activeTab === 'agenda' && (
        <>
          {/* Section 01 : Parc de machines & Tuiles KPI */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '16px',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span
                style={{
                  backgroundColor: '#39A9DC',
                  color: '#FFFFFF',
                  fontFamily: "'Ruda', sans-serif",
                  fontSize: '12px',
                  fontWeight: 800,
                  padding: '3px 9px',
                  borderRadius: '6px',
                  letterSpacing: '0.5px',
                }}
              >
                01
              </span>
              <h2
                style={{
                  margin: 0,
                  fontSize: '18px',
                  fontWeight: 800,
                  fontFamily: "'Ruda', sans-serif",
                  color: '#1B4565',
                }}
              >
                Parc de machines
              </h2>
            </div>

            <span style={{ fontSize: '13px', color: '#3989B7', fontWeight: 600 }}>
              Cliquez sur une tuile pour filtrer les machines
            </span>
          </div>

          {/* Grille des 4 Tuiles KPI */}
          <div
            className="facility-kpi-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '16px',
              marginBottom: '24px',
            }}
          >
            {kpiTiles.map((tile) => {
              const isActive = activeTile === tile.key;
              return (
                <div
                  key={tile.key}
                  className="facility-kpi-tile"
                  onClick={() => setActiveTile(isActive ? null : tile.key)}
                  style={{
                    cursor: 'pointer',
                    backgroundColor: isActive ? tile.bgActive : '#FFFFFF',
                    border: isActive ? `2px solid ${tile.borderActive}` : '1px solid #E2EEF5',
                    borderRadius: '16px',
                    padding: '20px 22px',
                    boxShadow: isActive
                      ? `0 6px 18px rgba(27, 69, 101, 0.12)`
                      : '0 4px 14px rgba(27, 69, 101, 0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: '130px',
                    transition: 'all 0.18s ease',
                    userSelect: 'none',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '12px',
                        backgroundColor: isActive ? '#FFFFFF' : '#F5F9FC',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1px solid #E2EEF5',
                      }}
                    >
                      {tile.icon}
                    </div>
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 800,
                        fontFamily: "'Ruda', sans-serif",
                        color: isActive ? tile.color : '#6C8CA3',
                      }}
                    >
                      {tile.number}
                    </span>
                  </div>

                  <div style={{ marginTop: '12px' }}>
                    <div
                      style={{
                        fontSize: '34px',
                        fontWeight: 900,
                        fontFamily: "'Ruda', sans-serif",
                        color: tile.color,
                        lineHeight: 1,
                      }}
                    >
                      {tile.count}
                    </div>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 700,
                        fontFamily: "'Plus Jakarta Sans', sans-serif",
                        color: isActive ? '#1B4565' : '#3989B7',
                        marginTop: '8px',
                        display: 'flex',
                        alignItems: 'baseline',
                        gap: '6px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>{tile.label}</span>
                      {tile.sublabel && (
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 600,
                            color: '#8CA3B5',
                          }}
                        >
                          ({tile.sublabel})
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Liste déroulante des machines si une tuile KPI est cliquée */}
          {activeTile && (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '16px',
                padding: '20px',
                border: '1.5px solid #39A9DC',
                marginBottom: '24px',
                boxShadow: '0 6px 20px rgba(57, 169, 220, 0.1)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px', gap: '12px' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '15px', fontFamily: "'Ruda', sans-serif", color: '#1B4565' }}>
                    {activeTile === 'all'
                      ? `Machines du Parc Actif : ${filteredMachines.length} résultat(s)`
                      : activeTile === 'verifier_sortie'
                      ? `Machines Sorties du Parc : ${filteredMachines.length} résultat(s)`
                      : `Machines filtrées : ${filteredMachines.length} résultat(s)`}
                  </div>
                  {activeTile === 'all' && (
                    <div style={{ fontSize: '12px', color: '#57778E', marginTop: '3px' }}>
                      Ensemble des machines opérationnelles ou en réparation (hors matériels sortis du parc).
                    </div>
                  )}
                  {activeTile === 'verifier_sortie' && (
                    <div style={{ fontSize: '12px', color: '#57778E', marginTop: '3px' }}>
                      Matériels mis au rebut, détruits ou sortis de l'exploitation.
                    </div>
                  )}
                  {activeTile === 'reparation' && (
                    <div style={{ fontSize: '12px', color: '#57778E', marginTop: '3px' }}>
                      Machines ayant une panne signalée ou une réparation en cours dans le tableau Réparations.
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTile(null)}
                  style={{ background: 'none', border: 'none', color: '#3989B7', cursor: 'pointer', fontWeight: 800 }}
                >
                  Fermer ✕
                </button>
              </div>

              <div style={{ position: 'relative', marginBottom: '14px' }}>
                <Search size={16} color="#6C8CA3" style={{ position: 'absolute', left: '12px', top: '10px' }} />
                <input
                  type="text"
                  placeholder="Rechercher par nom, type, site ou N° de série..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px 8px 36px',
                    borderRadius: '8px',
                    border: '1px solid #C8DCE8',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                    fontFamily: 'inherit',
                    outline: 'none',
                  }}
                />
              </div>

              <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
                {filteredMachines.map((m) => {
                  const currentStatus = getColText(m, 'color_mm8dremb') || 'Non défini';
                  const isExited = isMachineExited(m);
                  const isInService =
                    !isExited &&
                    currentStatus.toLowerCase().includes('service') &&
                    !currentStatus.toLowerCase().includes('hors') &&
                    !currentStatus.toLowerCase().includes('remettre');
                  const isUpdating = updatingMachineId === m.id;
                  const openTicket = hasOpenRepairTicket(m);

                  return (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                        padding: '10px 12px',
                        borderBottom: '1px solid #F0F5F8',
                        fontSize: '13px',
                      }}
                    >
                      <div style={{ minWidth: '220px', flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                          <span style={{ fontWeight: 700, color: '#1B4565' }}>{m.name}</span>
                          <span style={{ color: '#3989B7', fontSize: '12px', fontWeight: 600 }}>
                            {getColText(m, 'color_mm8t2mn5')}
                          </span>
                          {getColText(m, 'dropdown_mm8d4vj2') !== '—' && (
                            <span style={{ fontSize: '11.5px', color: '#57778E' }}>
                              • 📍 {getColText(m, 'dropdown_mm8d4vj2')}
                            </span>
                          )}
                          {getColText(m, 'dropdown_mm8dt337') !== '—' && (
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                color: '#475569',
                                backgroundColor: '#F1F5F9',
                                padding: '1px 6px',
                                borderRadius: '5px',
                              }}
                            >
                              S/N {getColText(m, 'dropdown_mm8dt337')}
                            </span>
                          )}
                        </div>
                        {(() => {
                          const desc = extractMachineDescriptif(m).combinedDisplay;
                          if (!desc) return null;
                          return (
                            <div
                              style={{
                                fontSize: '11.5px',
                                color: '#64748B',
                                marginTop: '3px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                maxWidth: '520px',
                              }}
                              title={desc}
                            >
                              {desc}
                            </div>
                          );
                        })()}
                        {(() => {
                          const exitData = getMachineExitData(m);
                          if (!exitData) return null;
                          return (
                            <div
                              style={{
                                marginTop: '4px',
                                display: 'flex',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '6px',
                                fontSize: '11.5px',
                                color: '#475569',
                              }}
                            >
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 7px',
                                  borderRadius: '6px',
                                  backgroundColor: '#F1F5F9',
                                  border: '1px solid #CBD5E1',
                                  fontWeight: 800,
                                  color: '#1E293B',
                                }}
                              >
                                <DoorOpen size={11} /> Sortie le {formatDateFR(exitData.date)} · {exitData.reason}
                              </span>
                              <span>par {exitData.author}</span>
                              {exitData.comment && <span style={{ fontStyle: 'italic' }}>— {exitData.comment}</span>}
                            </div>
                          );
                        })()}
                        {openTicket && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('indicators')}
                            title="Voir / clôturer le ticket dans l'onglet Plan d'action"
                            style={{
                              marginLeft: '8px',
                              fontSize: '11px',
                              fontWeight: 700,
                              color: isInService ? '#D66927' : '#961C2E',
                              backgroundColor: isInService ? '#FFF8EC' : '#FDECEE',
                              border: isInService ? '1px solid #FDE2B8' : '1px solid #F5C6CB',
                              borderRadius: '6px',
                              padding: '2px 8px',
                              cursor: 'pointer',
                            }}
                          >
                            {isInService ? '⚠️ Ticket curatif ouvert (clôturer) ➔' : '🔧 Ticket réparation actif ➔'}
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        {!isExited && (
                          <button
                            type="button"
                            onClick={() => openEditMachineModal(String(m.id))}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '5px 10px',
                              borderRadius: '8px',
                              border: '1px solid #BAE6FD',
                              backgroundColor: '#F0F9FF',
                              color: '#0369A1',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                            title="Modifier la fiche de cette machine"
                          >
                            <Pencil size={12} />
                            Modifier
                          </button>
                        )}
                        {!isInService && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => handleChangeMachineStatus(m, 'En service')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '5px 10px',
                              borderRadius: '8px',
                              border: '1px solid #6EE7B7',
                              backgroundColor: '#ECFDF5',
                              color: '#047857',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              cursor: isUpdating ? 'wait' : 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <RotateCcw size={12} />
                            {isUpdating ? 'Mise à jour...' : 'Remettre en service'}
                          </button>
                        )}

                        {activeTile === 'verifier_sortie' && (() => {
                          const numMatch = m.name.match(/^(\d{1,4})\s*[-–]/);
                          const machineNumber = numMatch ? numMatch[1] : null;
                          if (!machineNumber) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                setReassigningData({ machine: m, number: machineNumber });
                                setReplacementMachineId('');
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '5px 10px',
                                borderRadius: '8px',
                                border: '1px solid #C8DCE8',
                                backgroundColor: '#F0F8FD',
                                color: '#1B4565',
                                fontSize: '11.5px',
                                fontWeight: 800,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                              title={`Réattribuer le numéro #${machineNumber} à une machine remplaçante`}
                            >
                              ♻️ Réattribuer N° #{machineNumber}
                            </button>
                          );
                        })()}

                        <FacilitySelect
                          ariaLabel={`Statut de ${m.name}`}
                          disabled={isUpdating}
                          compact
                          minWidth="135px"
                          value={['En service', 'À vérifier', 'En réparation', 'Sortie'].includes(currentStatus) ? currentStatus : ''}
                          placeholder={currentStatus || 'Statut'}
                          onChange={(val) => {
                            if (val) handleChangeMachineStatus(m, val);
                          }}
                          options={[
                            { value: 'En service', label: 'En service', dotColor: '#00C875' },
                            { value: 'À vérifier', label: 'À vérifier', dotColor: '#F7AC37' },
                            { value: 'En réparation', label: 'En réparation', dotColor: '#E2445C' },
                            { value: 'Sortie', label: 'Sortie', dotColor: '#64748B' },
                          ]}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Section 02 : Calendrier Mensuel (Lecture Seule) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              marginBottom: '16px',
            }}
          >
            <span
              style={{
                backgroundColor: '#39A9DC',
                color: '#FFFFFF',
                fontFamily: "'Ruda', sans-serif",
                fontSize: '12px',
                fontWeight: 800,
                padding: '3px 9px',
                borderRadius: '6px',
                letterSpacing: '0.5px',
              }}
            >
              02
            </span>
            <h2
              style={{
                margin: 0,
                fontSize: '18px',
                fontWeight: 800,
                fontFamily: "'Ruda', sans-serif",
                color: '#1B4565',
              }}
            >
              Agenda des passages &amp; interventions
            </h2>
          </div>

          <div
            className="calendar-card-container"
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E2EEF5',
              padding: '24px',
              boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
              maxWidth: '100%',
              overflowX: 'hidden',
            }}
          >
            {/* Légende épurée aux couleurs de la charte */}
            <div
              style={{
                display: 'flex',
                gap: '16px',
                flexWrap: 'wrap',
                marginBottom: '18px',
                fontSize: '12.5px',
                fontWeight: 700,
                color: '#3989B7',
                borderBottom: '1px solid #F0F5F8',
                paddingBottom: '14px',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                🟢 Contrôle Conforme
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                🟠 Contrôle Moyen
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                🔴 Contrôle Non Conforme
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#39A9DC' }} />
                Réservation / Chantier
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#94A3B8' }} />
                Intervention Terminée
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#8B5CF6' }} />
                🔄 Revisite Programmée (6 mois)
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#475569' }} />
                🚪 Sortie du parc
              </span>

              {/* Bascule rapide Vue Mobile (calendrier pastilles + cartes) / Grille PC */}
              <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: '4px' }}>
                <button
                  type="button"
                  onClick={() => setAgendaDisplayMode(useMobileAgenda ? 'desktop' : 'mobile')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '8px',
                    border: '1px solid #C8DCE8',
                    backgroundColor: '#F5F9FC',
                    color: '#1B4565',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {useMobileAgenda ? '🖥️ Voir grille PC' : '📱 Voir agenda tactile'}
                </button>
              </div>
            </div>

            {/* Barre de filtrage par secteur géographique (Guérande, La Baule, etc.) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                marginBottom: '16px',
                padding: '12px 16px',
                backgroundColor: '#F8FCFE',
                borderRadius: '12px',
                border: selectedSector !== 'all' ? '1.5px solid #39A9DC' : '1px solid #D2E9F6',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '13px',
                    fontWeight: 800,
                    fontFamily: "'Ruda', sans-serif",
                    color: '#1B4565',
                  }}
                >
                  <MapPin size={15} color="#39A9DC" />
                  Regrouper les tournées par secteur / ville :
                </span>

                <div style={{ flex: '1 1 240px', minWidth: 0, maxWidth: '100%' }}>
                  <SearchableSelect
                    value={selectedSector}
                    onChange={(val) => setSelectedSector(val)}
                    options={availableSectors}
                    allOptionValue="all"
                    allOptionLabel={`📍 Tous les secteurs (${availableSectors.length} villes/sites)`}
                    placeholder="Choisir un secteur..."
                    searchPlaceholder="Rechercher un secteur ou ville (ex: Donges, Leclerc)..."
                    width="100%"
                    minWidth="200px"
                  />
                </div>
              </div>

              {/* Résumé de la tournée par secteur */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {selectedSector !== 'all' ? (
                  <span
                    style={{
                      backgroundColor: '#EBF6FC',
                      color: '#1B4565',
                      border: '1px solid #39A9DC',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 800,
                      fontFamily: "'Ruda', sans-serif",
                    }}
                  >
                    🎯 Tournée {selectedSector} : {sectorTourneeStats.totalInterventions} passage(s)
                    {sectorTourneeStats.revisitesCount > 0 && ` dont ${sectorTourneeStats.revisitesCount} revisite(s)`}
                  </span>
                ) : (
                  <span style={{ fontSize: '12px', color: '#57778E', fontWeight: 600 }}>
                    {sectorTourneeStats.revisitesCount > 0
                      ? `🔄 ${sectorTourneeStats.revisitesCount} revisite(s) programmée(s) sur 6 mois`
                      : 'Regroupez vos vérifications par secteur pour optimiser vos trajets'}
                  </span>
                )}
              </div>
            </div>

            {useMobileAgenda ? (
              <MobileAgendaCalendar
                events={filteredCalendarEvents}
                onSelectEvent={(ev) =>
                  handleEventClick({
                    event: {
                      id: ev.id,
                      title: ev.title,
                      startStr: ev.start,
                      endStr: ev.extendedProps?.toDate || ev.start,
                      extendedProps: ev.extendedProps || {},
                    },
                  })
                }
              />
            ) : (
              <FullCalendar
                plugins={[dayGridPlugin]}
                initialView="dayGridMonth"
                locale={frLocale}
                headerToolbar={{
                  left: 'prev,next today',
                  center: 'title',
                  right: '',
                }}
                events={filteredCalendarEvents}
                eventClick={handleEventClick}
                height="auto"
                dayMaxEvents={3}
              />
            )}
          </div>

          {/* Section 03 : Affectations du Parc (Personne / Voiture / Site) */}
          {(() => {
            const affectations = extractMachineAffectations(realMachines, planningItems, machineColsMeta);
            const q = affectationSearch.trim().toLowerCase();
            const filteredAffectations = affectations.filter((a) => {
              if (!q) return true;
              return (
                a.machineName.toLowerCase().includes(q) ||
                a.site.toLowerCase().includes(q) ||
                a.personne.toLowerCase().includes(q) ||
                a.voiture.toLowerCase().includes(q) ||
                a.machineType.toLowerCase().includes(q)
              );
            });

            return (
              <div style={{ marginTop: '26px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '12px',
                    marginBottom: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span
                      style={{
                        backgroundColor: '#1B4565',
                        color: '#FFFFFF',
                        fontFamily: "'Ruda', sans-serif",
                        fontSize: '12px',
                        fontWeight: 800,
                        padding: '3px 9px',
                        borderRadius: '6px',
                      }}
                    >
                      03
                    </span>
                    <h2
                      style={{
                        margin: 0,
                        fontSize: '18px',
                        fontWeight: 800,
                        fontFamily: "'Ruda', sans-serif",
                        color: '#1B4565',
                      }}
                    >
                      Affectations Machines (Personne / Voiture / Site)
                    </h2>
                  </div>

                  <div style={{ position: 'relative', width: '320px', maxWidth: '100%' }}>
                    <Search size={15} color="#6C8CA3" style={{ position: 'absolute', left: '11px', top: '9px' }} />
                    <input
                      type="text"
                      value={affectationSearch}
                      onChange={(e) => setAffectationSearch(e.target.value)}
                      placeholder="Rechercher site, personne, voiture, machine..."
                      style={{
                        width: '100%',
                        padding: '7px 12px 7px 34px',
                        borderRadius: '10px',
                        border: '1px solid #C8DCE8',
                        fontSize: '12.5px',
                        boxSizing: 'border-box',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '16px',
                    border: '1px solid #E2EEF5',
                    boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ maxHeight: '360px', overflowY: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
                      <thead style={{ position: 'sticky', top: 0, backgroundColor: '#F5F9FC', zIndex: 1 }}>
                        <tr style={{ borderBottom: '1.5px solid #D2E9F6', color: '#1B4565' }}>
                          <th style={{ padding: '10px 14px', fontWeight: 800 }}>Machine</th>
                          <th style={{ padding: '10px 12px', fontWeight: 800 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              <MapPin size={13} color="#39A9DC" /> Site d&apos;affectation
                            </span>
                          </th>
                          <th style={{ padding: '10px 12px', fontWeight: 800 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              <Users size={13} color="#39A9DC" /> Personne / Resp.
                            </span>
                          </th>
                          <th style={{ padding: '10px 12px', fontWeight: 800 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                              <Car size={13} color="#39A9DC" /> Voiture / Véhicule
                            </span>
                          </th>
                          <th style={{ padding: '10px 12px', fontWeight: 800 }}>Statut</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredAffectations.map((a) => (
                          <tr key={a.machineId} style={{ borderBottom: '1px solid #F0F5F8' }}>
                            <td style={{ padding: '9px 14px', fontWeight: 700, color: '#1B4565' }}>
                              <div>{a.machineName}</div>
                              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500 }}>{a.machineType}</div>
                            </td>
                            <td style={{ padding: '9px 12px', color: '#1B4565', fontWeight: 600 }}>{a.site}</td>
                            <td style={{ padding: '9px 12px', color: a.personne === 'Non attribué' ? '#94A3B8' : '#3989B7', fontWeight: 700 }}>
                              {a.personne}
                            </td>
                            <td style={{ padding: '9px 12px', color: a.voiture === '—' ? '#94A3B8' : '#1B4565', fontWeight: 600 }}>
                              {a.voiture}
                            </td>
                            <td style={{ padding: '9px 12px' }}>
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: '8px',
                                  backgroundColor: a.status.toLowerCase().includes('répar') ? '#FEE2E2' : '#ECFDF5',
                                  color: a.status.toLowerCase().includes('répar') ? '#DC2626' : '#059669',
                                }}
                              >
                                {a.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}
        </>
      )}

      {/* ================= ONGLET 4 : INDICATEURS & PLAN D'ACTION ================= */}
      {activeTab === 'indicators' && (
        <IndicatorsActionPlan
          machines={realMachines}
          realisedControles={realisedControles}
          repairTickets={repairTickets}
          onRefreshData={async () => {
            await Promise.all([loadMaintenanceData(), fetchMachines()]);
          }}
          onOpenInspection={(mId, ticketId) => {
            setPreSelectedMachineId(mId);
            setInspectionModalMachineId(mId);
            setInspectionTargetTicketId(ticketId || null);
          }}
        />
      )}

      {/* ================= ONGLET 5 : ALERTES & ÉCHANGES SECTEUR ================= */}
      {activeTab === 'alerts' && (
        <AtelierAlertsSection
          alerts={maintenanceAlerts}
          machines={activeParcMachines}
          repairTickets={repairTickets}
          onRefresh={loadMaintenanceData}
          onMarkSeen={async (id) => {
            await markMaintenanceAlertSeen(id);
            await loadMaintenanceData();
          }}
          onArchive={async (id) => {
            const res = await archiveMaintenanceAlert(id);
            if (res.success) {
              setMaintenanceAlerts((prev) => prev.filter((item) => item.id !== id));
            } else {
              toast.error(`Erreur archivage alerte : ${res.error}`);
            }
          }}
          onSendAlert={sendMaintenanceAlert}
          getCol={getColText}
        />
      )}

      {/* Modal Détail du passage / événement (Interactif) */}
      {selectedEvent && (
        <div
          className="erp-modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(27, 69, 101, 0.45)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={() => setSelectedEvent(null)}
        >
          <div
            className="erp-modal-sheet"
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              padding: '24px',
              maxWidth: '520px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 10px 30px rgba(27, 69, 101, 0.2)',
              border: '1px solid #E2EEF5',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontSize: '18px',
                    fontWeight: 800,
                    fontFamily: "'Ruda', sans-serif",
                    color: '#1B4565',
                  }}
                >
                  {selectedEvent.machine}
                </h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#3989B7', fontWeight: 600 }}>
                  {selectedEvent.type} {selectedEvent.site && selectedEvent.site !== '—' ? `· Chantier : ${selectedEvent.site}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6C8CA3' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '13px', marginBottom: '16px' }}>
              <div style={{ padding: '12px', backgroundColor: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2EEF5' }}>
                <span style={{ color: '#3989B7', display: 'block', fontSize: '11px', fontWeight: 800, fontFamily: "'Ruda', sans-serif" }}>
                  DATE D'INTERVENTION
                </span>
                <span style={{ fontWeight: 700, color: '#1B4565', marginTop: '4px', display: 'block' }}>
                  {formatDateFR(selectedEvent.fromDate)}
                </span>
              </div>

              <div style={{ padding: '12px', backgroundColor: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2EEF5' }}>
                <span style={{ color: '#3989B7', display: 'block', fontSize: '11px', fontWeight: 800, fontFamily: "'Ruda', sans-serif" }}>
                  STATUT / RÉSULTAT
                </span>
                <span style={{ fontWeight: 700, color: '#1B4565', marginTop: '4px', display: 'block' }}>
                  {selectedEvent.status}
                </span>
              </div>
            </div>

            {/* Détails traçabilité si sortie du parc */}
            {selectedEvent.isMachineExit && selectedEvent.exitData && (
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: '12px',
                  padding: '14px',
                  border: '1.5px solid #CBD5E1',
                  fontSize: '12.5px',
                  marginBottom: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontWeight: 800, color: '#1E293B' }}>🚪 Traçabilité de sortie du parc</div>
                <div><b>Date de sortie :</b> {formatDateFR(selectedEvent.exitData.date)}</div>
                <div><b>Motif :</b> {selectedEvent.exitData.reason}</div>
                <div><b>Déclarée par :</b> {selectedEvent.exitData.author}</div>
                {selectedEvent.exitData.comment && (
                  <div><b>Précisions :</b> {selectedEvent.exitData.comment}</div>
                )}
              </div>
            )}

            {/* Détails complémentaires si contrôle réalisé */}
            {selectedEvent.isControleRealise && selectedEvent.controleData && (
              <div
                style={{
                  backgroundColor: '#F8FCFE',
                  borderRadius: '12px',
                  padding: '14px',
                  border: '1px solid #D2E9F6',
                  fontSize: '12.5px',
                  marginBottom: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div><b>Catégorie :</b> {selectedEvent.controleData.categorieIntervention || 'Contrôle simple'}</div>
                <div><b>Propreté :</b> {selectedEvent.controleData.proprete || 'Propre'} · <b>Entretien :</b> {selectedEvent.controleData.entretienRegulier || 'Entretenue'}</div>
                {selectedEvent.controleData.tempsPasse && (
                  <div><b>Temps passé :</b> {selectedEvent.controleData.tempsPasse} min</div>
                )}
                {selectedEvent.controleData.anomalies && (() => {
                  const statusLower = (selectedEvent.status || '').toLowerCase();
                  const isAlertBox = selectedEvent.isMachineInRepair || statusLower.includes('orange') || statusLower.includes('rouge') || statusLower.includes('non conforme') || statusLower.includes('nc');
                  return (
                    <div
                      style={{
                        marginTop: '4px',
                        padding: '10px 12px',
                        backgroundColor: isAlertBox ? '#FFF7F7' : '#EBF6FC',
                        borderRadius: '8px',
                        border: isAlertBox ? '1px solid #F5C6CB' : '1px solid #D2E9F6',
                        color: isAlertBox ? '#961C2E' : '#1B4565',
                        fontSize: '12px',
                        whiteSpace: 'pre-line',
                      }}
                    >
                      <b>{isAlertBox ? 'Remarques / Anomalies :' : 'Synthèse du contrôle :'}</b>
                      <br />
                      {selectedEvent.controleData.anomalies}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Actions interactives sur l'événement */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {/* 1. Lancer un contrôle pour cette machine */}
                <button
                  type="button"
                  onClick={() => {
                    if (selectedEvent.matchedMachineId) {
                      setInspectionModalMachineId(selectedEvent.matchedMachineId);
                      setSelectedEvent(null);
                    } else {
                      setActiveTab('inspection');
                      setSelectedEvent(null);
                    }
                  }}
                  style={{
                    backgroundColor: '#39A9DC',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '9px 16px',
                    fontSize: '13px',
                    fontWeight: 800,
                    fontFamily: "'Ruda', sans-serif",
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 2px 8px rgba(57, 169, 220, 0.25)',
                  }}
                >
                  <ClipboardCheck size={16} />
                  Lancer le contrôle
                </button>

                {/* Rappel Outlook (.ics) si revisite technique */}
                {selectedEvent.isRevisite && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadRevisiteIcs({
                        machineName: selectedEvent.machine,
                        site: selectedEvent.site,
                        date: selectedEvent.fromDate,
                      })
                    }
                    style={{
                      backgroundColor: '#F5F3FF',
                      color: '#5B21B6',
                      border: '1.5px solid #8B5CF6',
                      borderRadius: '10px',
                      padding: '9px 14px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      fontFamily: "'Ruda', sans-serif",
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <BellRing size={14} />
                    Rappel Outlook (.ics)
                  </button>
                )}

                {/* 2. Reporter au mois prochain (+1 mois) si passage prévisionnel au planning */}
                {!selectedEvent.isControleRealise && !selectedEvent.isMachineExit && !selectedEvent.isRevisite && (
                  <button
                    type="button"
                    disabled={isRescheduling}
                    onClick={async () => {
                      setIsRescheduling(true);
                      try {
                        const partsFrom = selectedEvent.fromDate.split('-').map(Number);
                        const fromD = new Date(partsFrom[0], partsFrom[1] - 1, partsFrom[2]);
                        fromD.setMonth(fromD.getMonth() + 1);
                        const nextFromStr = fromD.toISOString().split('T')[0];

                        const partsTo = selectedEvent.toDate.split('-').map(Number);
                        const toD = new Date(partsTo[0], partsTo[1] - 1, partsTo[2]);
                        toD.setMonth(toD.getMonth() + 1);
                        const nextToStr = toD.toISOString().split('T')[0];

                        const res = await reschedulePlanningEvent(selectedEvent.id, nextFromStr, nextToStr);
                        if (res.success) {
                          setSuccessMessage(`Passage pour "${selectedEvent.machine}" reporté avec succès au mois prochain (${formatDateFR(nextFromStr)}) !`);
                          fetchPlanning();
                          setSelectedEvent(null);
                        } else {
                          toast.error(`Erreur report Monday : ${res.error}`);
                        }
                      } catch (err: any) {
                        toast.error(`Erreur : ${err?.message}`);
                      } finally {
                        setIsRescheduling(false);
                      }
                    }}
                    style={{
                      backgroundColor: '#FAFCFD',
                      color: '#1B4565',
                      border: '1.5px solid #D2E9F6',
                      borderRadius: '10px',
                      padding: '9px 14px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      fontFamily: "'Ruda', sans-serif",
                      cursor: isRescheduling ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <CalendarIcon size={14} color="#F7AC37" />
                    {isRescheduling ? 'Report en cours...' : 'Reporter au mois prochain (+1 mois)'}
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                style={{
                  backgroundColor: '#F0F5F8',
                  color: '#57778E',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '9px 18px',
                  fontSize: '13px',
                  fontWeight: 800,
                  fontFamily: "'Ruda', sans-serif",
                  cursor: 'pointer',
                }}
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODALE OVERLAY : FICHE DE CONTRÔLE TECHNIQUE COMPLETE ================= */}
      {inspectionModalMachineId !== null && (
        <div
          className="erp-modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(27, 69, 101, 0.65)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '24px 16px 110px',
            overflowY: 'auto',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setInspectionModalMachineId(null);
            }
          }}
        >
          <div
            style={{
              backgroundColor: '#F8FAFC',
              borderRadius: '20px',
              maxWidth: '940px',
              width: '100%',
              margin: 'auto',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.4)',
              border: '1.5px solid #CBD5E1',
              padding: '24px 20px',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <InspectionForm
              machines={activeParcMachines}
              referentielPoints={referentielPoints}
              realisedControles={realisedControles}
              initialMachineId={inspectionModalMachineId}
              targetTicketId={inspectionTargetTicketId || undefined}
              onReferentielChanged={() => loadMaintenanceData(true)}
              isModal={true}
              onOpenCreateMachineModal={() => setIsCreateMachineModalOpen(true)}
              onEditMachine={(mId) => openEditMachineModal(mId)}
              onCloseModal={() => {
                setInspectionModalMachineId(null);
                setInspectionTargetTicketId(null);
              }}
              onInspectionSuccess={async (name, date, resolvedCount) => {
                setInspectionTargetTicketId(null);
                await Promise.all([loadMaintenanceData(), fetchMachines()]);
                if (resolvedCount && resolvedCount > 0) {
                  setSuccessMessage(`Contrôle validé et machine remise En service ! (${name} - ticket de réparation clôturé)`);
                } else {
                  setSuccessMessage(`Contrôle validé avec succès pour ${name} (${date}) !`);
                }
              }}
            />
          </div>
        </div>
      )}

      {/* Modal de Réattribution du Numéro Facility d'une machine détruite / sortie */}
      {reassigningData && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(27, 69, 101, 0.55)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '16px',
          }}
          onClick={() => setReassigningData(null)}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '540px',
              boxShadow: '0 10px 40px rgba(0, 0, 0, 0.25)',
              border: '1.5px solid #D2E9F6',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div
              style={{
                padding: '16px 20px',
                backgroundColor: '#F8FCFE',
                borderBottom: '1px solid #E2EEF5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span
                  style={{
                    backgroundColor: '#39A9DC',
                    color: '#FFFFFF',
                    borderRadius: '8px',
                    padding: '4px 10px',
                    fontSize: '13px',
                    fontWeight: 800,
                    fontFamily: "'Ruda', sans-serif",
                  }}
                >
                  N° {reassigningData.number}
                </span>
                <h3
                  style={{
                    margin: 0,
                    fontSize: '16px',
                    fontWeight: 800,
                    fontFamily: "'Ruda', sans-serif",
                    color: '#1B4565',
                  }}
                >
                  Réattribuer le Numéro Facility
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReassigningData(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ fontSize: '13px', color: '#57778E', lineHeight: 1.45 }}>
                La machine <b style={{ color: '#E2445C' }}>{reassigningData.machine.name}</b> est détruite ou sortie du parc. Vous pouvez rééditer son numéro <b>#{reassigningData.number}</b> pour le réattribuer à une machine remplaçante du parc actif.
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    color: '#1B4565',
                    fontFamily: "'Ruda', sans-serif",
                    marginBottom: '8px',
                  }}
                >
                  Choisir la machine remplaçante parmi le parc actif :
                </label>
                <FacilitySelect
                  value={replacementMachineId}
                  onChange={setReplacementMachineId}
                  searchable
                  fullWidth
                  placeholder={`-- Sélectionner la machine qui recevra le numéro #${reassigningData.number} --`}
                  options={activeParcMachines
                    .filter((m) => String(m.id) !== String(reassigningData.machine.id))
                    .map((m) => ({
                      value: String(m.id),
                      label: `${m.name} (${getColText(m, 'color_mm8t2mn5') || 'Machine'})`,
                    }))}
                />
              </div>

              {replacementMachineId && (
                <div
                  style={{
                    backgroundColor: '#E6F8F0',
                    border: '1px solid #00C875',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    fontSize: '12.5px',
                    color: '#0E7042',
                  }}
                >
                  <b>Aperçu de la réattribution :</b>
                  <div style={{ marginTop: '4px' }}>
                    ➜ Nouveau nom remplaçante : <b>{reassigningData.number} - {activeParcMachines.find((m) => String(m.id) === String(replacementMachineId))?.name.replace(/^\d{1,4}\s*[-–]\s*/, '').trim()}</b>
                  </div>
                  <div style={{ marginTop: '2px', color: '#57778E', fontSize: '11.5px' }}>
                    L&apos;ancienne ligne sortie sera archivée sous : [N°{reassigningData.number} REMPLACÉ] Sortie
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                padding: '14px 20px',
                backgroundColor: '#F8FCFE',
                borderTop: '1px solid #E2EEF5',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '10px',
              }}
            >
              <button
                type="button"
                onClick={() => setReassigningData(null)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#64748B',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={!replacementMachineId || isReassigning}
                onClick={handleConfirmReassign}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: !replacementMachineId || isReassigning ? '#94A3B8' : '#39A9DC',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 800,
                  cursor: !replacementMachineId || isReassigning ? 'not-allowed' : 'pointer',
                  boxShadow: '0 2px 8px rgba(57, 169, 220, 0.3)',
                }}
              >
                {isReassigning ? 'Réattribution en cours...' : `Valider l'attribution N° ${reassigningData.number}`}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal de création d'une nouvelle machine au parc */}
      {isCreateMachineModalOpen && (
        <CreateMachineModal
          existingMachines={activeParcMachines}
          existingSites={existingSitesList}
          onClose={() => setIsCreateMachineModalOpen(false)}
          onSuccess={async (newMachineName, appliedSite, supplierFallback) => {
            setSuccessMessage(
              `Machine "${newMachineName}" ajoutée avec succès${appliedSite ? ` (Site : ${appliedSite})` : ''} sur Monday !${supplierFallback ? ' (Fournisseur basculé dans le Descriptif : limite 40/40 atteinte)' : ''}`
            );
            clearErpApiCache();
            try {
              localStorage.removeItem('parc_machines_cache_v2');
              localStorage.removeItem('parc_machines_cache_ts_v2');
            } catch {}
            await fetchMachines();
          }}
        />
      )}

      {/* Modal de modification complète d'une machine (uniquement parc actif — hors machines sorties) */}
      {editMachineModalState.open && (
        <EditMachineModal
          machines={activeParcMachines}
          initialMachineId={editMachineModalState.machineId}
          existingSites={existingSitesList}
          getCol={getColText}
          onClose={() => setEditMachineModalState({ open: false, machineId: null })}
          onSuccess={async (updatedMachineName, supplierFallback) => {
            setSuccessMessage(
              `Fiche machine "${updatedMachineName}" mise à jour sur Monday !${supplierFallback ? ' (Fournisseur basculé dans le Descriptif : limite 40/40 atteinte)' : ''}`
            );
            clearErpApiCache();
            try {
              localStorage.removeItem('parc_machines_cache_v2');
              localStorage.removeItem('parc_machines_cache_ts_v2');
            } catch {}
            await fetchMachines();
          }}
        />
      )}

      {/* Modal de sortie / archivage d'une machine du parc */}
      {isDeleteMachineModalOpen && (
        <DeleteMachineModal
          machines={activeParcMachines}
          repairTickets={repairTickets}
          realisedControles={realisedControles}
          getCol={getColText}
          onClose={() => setIsDeleteMachineModalOpen(false)}
          onSuccess={async (targetMachineId, targetMachineName, archivedTicketIds, archivedControlIds, mode, exitMeta) => {
            if (mode === 'exit') {
              const exitTag = exitMeta
                ? `[SORTIE|${exitMeta.date}|${exitMeta.reason}|${exitMeta.author}] ${exitMeta.comment || ''}`.trim()
                : '';
              setMachines((prev) =>
                prev.map((m) =>
                  String(m.id) === targetMachineId
                    ? {
                        ...m,
                        group: { id: 'group_mm91aq02', title: 'Machines sortie' },
                        column_values: [
                          ...m.column_values.map((c) =>
                            c.id === 'color_mm8dremb' ? { ...c, text: 'Sortie' } : c
                          ),
                          ...(exitTag ? [{ id: '_local_exit_trace', text: exitTag }] : []),
                        ],
                      }
                    : m
                )
              );
            } else {
              setMachines((prev) => prev.filter((m) => String(m.id) !== targetMachineId));
            }
            if (archivedTicketIds.length > 0) {
              const idSet = new Set(archivedTicketIds);
              setRepairTickets((prev) => prev.filter((t) => !idSet.has(String(t.id))));
            }
            if (archivedControlIds.length > 0) {
              const ctrlSet = new Set(archivedControlIds);
              setRealisedControles((prev) => prev.filter((c) => !ctrlSet.has(String(c.id))));
            }
            clearErpApiCache();
            try {
              localStorage.removeItem('parc_machines_cache_v2');
              localStorage.removeItem('parc_machines_cache_ts_v2');
              localStorage.removeItem('parc_repairs_cache_v1');
              localStorage.removeItem('parc_repairs_cache_ts_v1');
              localStorage.removeItem('parc_controles_cache_v1');
              localStorage.removeItem('parc_controles_cache_ts_v1');
            } catch {}
            const extras = [
              archivedTicketIds.length > 0 ? `${archivedTicketIds.length} ticket(s)` : '',
              archivedControlIds.length > 0 ? `${archivedControlIds.length} contrôle(s)` : '',
            ]
              .filter(Boolean)
              .join(' · ');
            setSuccessMessage(
              mode === 'exit'
                ? `🚪 "${targetMachineName}" déclarée sortie du parc (${exitMeta?.reason || 'Sortie'}) et tracée dans l'Agenda !`
                : `Machine "${targetMachineName}" retirée du parc et archivée sur Monday${extras ? ` (${extras} archivé(s))` : ''} !`
            );
            await Promise.all([fetchMachines(), loadMaintenanceData()]);
          }}
        />
      )}
    </div>
  );
};

export default App;
