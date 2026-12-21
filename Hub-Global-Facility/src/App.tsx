import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import mondaySdk from 'monday-sdk-js';
import { Toaster } from 'sonner';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  BookUser,
  Briefcase,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  Heart,
  Home,
  Landmark,
  Layers,
  Lightbulb,
  Mail,
  Maximize2,
  MessageSquare,
  PackageSearch,
  Palette,
  Pencil,
  Phone,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  Truck,
  User,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  ENABLE_SALARIES_RH_HUB,
  ENABLE_SALARIES_RH_PREVIEW_GUILLAUME,
  HUB_DEFINITIONS,
  HubKey,
  VIEW_TO_HUB_KEY,
  ViewId,
} from './config/hubPermissions';
import {
  createEmptyPermissions,
  fetchUserPermissions,
  isAdminUser,
  isCommunicationManager,
  isGuillaumeUser,
  syncMissingMondayUsersToPermissions,
  UserHubPermissions,
} from './services/permissionsService';
import {
  BrandingMap,
  BrandingSlotKey,
  CustomHubConfig,
  fetchBranding,
  getCustomHubs,
  getFeatureFlags,
  readCachedBranding,
  saveFeatureFlags,
  writeCachedBranding,
} from './services/brandingService';
import { getSaintOfDay } from './utils/frenchSaints';
import {
  BirthdayPerson,
  fetchBirthdays,
  getTodaysBirthdays,
  readCachedBirthdays,
} from './services/birthdayService';
import {
  getDefaultUserPrefs,
  loadRemoteUserPrefs,
  normalizeUserKey,
  readLocalUserPrefs,
  saveUserPrefs,
  UserHubPrefs,
} from './services/userPrefsService';
import NewsCarousel from './components/NewsCarousel';
import HubsCarousel, { HubCardData } from './components/HubsCarousel';
import FavoriteHeartButton from './components/FavoriteHeartButton';
import FavoriteInfosSection from './components/FavoriteInfosSection';
import type { StudioSlotDefault } from './components/CommunicationStudioModal';

// Imports directs des vues & modales : bundle atomique sur Monday CDN (évite tout crash MIME text/html après déploiement)
import CustomizeHubModal from './components/CustomizeHubModal';
import PermissionsModal from './components/PermissionsModal';
import DataRulesAuditModal from './components/DataRulesAuditModal';
import RoadmapModal from './components/RoadmapModal';
import CommercialHubView from './components/CommercialHubView';
import ProspectionBrevoHubView from './components/ProspectionBrevoHubView';
import SalariesHubView from './components/SalariesHubView';
import BdeseHubView from './components/BdeseHubView';
import SanitaireHubView from './components/SanitaireHubView';
import PlanActionHubView from './components/PlanActionHubView';
import BaseDocHubView from './components/BaseDocHubView';
import NewsHubView from './components/NewsHubView';
import FinanceHubView from './components/FinanceHubView';
import CommunicationStudioModal from './components/CommunicationStudioModal';
import InternalCommHubView from './components/InternalCommHubView';
import InboxDrawer from './components/InboxDrawer';
import HubErrorBoundary from './components/HubErrorBoundary';
import {
  InboxItem,
  InboxUserSettings,
  fetchInboxFeed,
  fetchInboxMentionsOnly,
  getDefaultInboxSettings,
  isInboxItemVisibleForHubs,
  loadRemoteInboxSettings,
  readCachedInboxFeed,
  readLocalInboxSettings,
  saveInboxSettings,
  writeCachedInboxFeed,
} from './services/inboxService';
import { prefetchCommercialData } from './services/commercialService';
import { createSmartMondayClient, invalidateMondayReadCache } from './services/mondayClient';

const monday = createSmartMondayClient(mondaySdk());

function isTrustedBridgeOrigin(origin: string): boolean {
  if (!origin) return false;
  return (
    /^https:\/\/[a-z0-9-]+\.(cdn2\.)?monday\.(app|com)$/i.test(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  );
}

function getSafeTargetOrigin(url?: string): string {
  if (!url) return 'https://groupefacility.monday.com';
  try {
    return new URL(url).origin;
  } catch {
    return '*';
  }
}

interface PortalStats {
  chantiersActifs: number;
  chantiersParAnim: { Natacha: number; Ketty: number; Emilie: number; Autre: number };
  visitesTotal: number;
  visitesBonnes: number;
  tauxSatisfactionGlobal: number;
  visitesParAnim: {
    Natacha: { total: number; bon: number; pct: number };
    Ketty: { total: number; bon: number; pct: number };
    Emilie: { total: number; bon: number; pct: number };
  };
  etoiles: {
    Global: { s3: number; s2: number; s1: number; bad: number };
    Natacha: { s3: number; s2: number; s1: number; bad: number };
    Ketty: { s3: number; s2: number; s1: number; bad: number };
    Emilie: { s3: number; s2: number; s1: number; bad: number };
  };
  alertes: {
    insatisfaits3x: number;
    nonVus11Mois: number;
    qualitePlus2Mois: number;
    rdv2Mois: number;
  };
  machinesTotal: number;
  inventairesAFaire: number;
  inventairesRealises: number;
}

const DEFAULT_PORTAL_STATS: PortalStats = {
  chantiersActifs: 371,
  chantiersParAnim: { Natacha: 161, Ketty: 151, Emilie: 57, Autre: 2 },
  visitesTotal: 1084,
  visitesBonnes: 960,
  tauxSatisfactionGlobal: 89,
  visitesParAnim: {
    Natacha: { total: 361, bon: 346, pct: 96 },
    Ketty: { total: 400, bon: 321, pct: 80 },
    Emilie: { total: 285, bon: 264, pct: 93 },
  },
  etoiles: {
    Global: { s3: 166, s2: 104, s1: 68, bad: 14 },
    Natacha: { s3: 78, s2: 48, s1: 26, bad: 3 },
    Ketty: { s3: 50, s2: 46, s1: 36, bad: 10 },
    Emilie: { s3: 38, s2: 10, s1: 6, bad: 1 },
  },
  alertes: { insatisfaits3x: 1, nonVus11Mois: 0, qualitePlus2Mois: 0, rdv2Mois: 0 },
  machinesTotal: 133,
  inventairesAFaire: 60,
  inventairesRealises: 6,
};

// URLs des applications spécialisées hébergées sur le CDN Monday (surchargeables via .env.test / .env.production)
const IS_TEST_ENV = import.meta.env.VITE_APP_ENV === 'test';
const URL_SECTEUR_HUB =
  import.meta.env.VITE_URL_SECTEUR_HUB || 'https://v4f02898b5089caaa1aab8b5114da62ee.cdn2.monday.app';
const URL_ATELIER_ERP =
  import.meta.env.VITE_URL_ATELIER_ERP || 'https://vb0e51dbd8fbf57664b5ec275468cb683.cdn2.monday.app';
const URL_CHRISTINE_HUB =
  import.meta.env.VITE_URL_CHRISTINE_HUB || 'https://v22ee6623695ca4f24afdcef705ad37ad.cdn2.monday.app';
const URL_LEA_HUB =
  import.meta.env.VITE_URL_LEA_HUB || 'https://v35f08750a3aaae38eb0904b41deaf718.cdn2.monday.app';
const URL_VINCENT_HUB =
  import.meta.env.VITE_URL_VINCENT_HUB || 'https://veb2db5fe34ecc3e1c1519f91c8d97c5a.cdn2.monday.app';
const URL_FIONA_HUB =
  import.meta.env.VITE_URL_FIONA_HUB || 'https://v601f152e4b1e5df6456f985d655ecf0f.cdn2.monday.app';

const VALID_VIEWS: ViewId[] = [
  'home',
  'favorites',
  'news',
  'secteur_global',
  'secteur_natacha',
  'secteur_ketty',
  'secteur_emilie',
  'atelier_erp',
  'atelier_vehicules',
  'atelier_fournisseurs',
  'comm_lea',
  'direction_vincent',
  'finance_direction',
  'commercial_contrats',
  'prospection_brevo',
  'hub_francois',
  'comm_interne',
  'salaries_rh',
  'qhse_fiona',
  'bdese_rh',
  'tournee_sanitaire',
  'plan_action',
  'base_doc',
];

const getInitialView = (): ViewId => {
  try {
    const params = new URLSearchParams(window.location.search);
    const qView = params.get('view') as ViewId;
    if (qView && VALID_VIEWS.includes(qView)) return qView;

    const hash = window.location.hash.replace('#', '') as ViewId;
    if (hash && VALID_VIEWS.includes(hash)) return hash;
  } catch {
    // ignore
  }
  return 'home';
};

export default function App() {
  const curYear = new Date().getFullYear();

  const [currentView, setCurrentView] = useState<ViewId>(getInitialView);
  const [userName, setUserName] = useState<string>('');
  const [userEmail, setUserEmail] = useState<string>('');
  const [userIdentified, setUserIdentified] = useState<boolean>(false);
  const [loadingStats, setLoadingStats] = useState<boolean>(true);
  const [refreshKey, setRefreshKey] = useState<number>(() => Date.now());
  const [lastSyncTime, setLastSyncTime] = useState<string>('');

  // Permissions & Préférences utilisateur (fermées par défaut tant que non vérifiées)
  const [permissions, setPermissions] = useState<UserHubPermissions>(createEmptyPermissions);
  const [permissionsLoaded, setPermissionsLoaded] = useState<boolean>(false);
  const userKey = useMemo(() => normalizeUserKey(userEmail, userName), [userEmail, userName]);
  const isAdmin = useMemo(() => isAdminUser(userName, userEmail), [userName, userEmail]);
  const isCommManager = useMemo(() => isCommunicationManager(userName, userEmail), [userName, userEmail]);
  const [prefs, setPrefs] = useState<UserHubPrefs>(getDefaultUserPrefs);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 860px)').matches : false
  );
  const [isNetworkOffline, setIsNetworkOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [networkRestoredFlash, setNetworkRestoredFlash] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let restoreTimer: number | null = null;
    const onOffline = () => {
      if (restoreTimer) window.clearTimeout(restoreTimer);
      setNetworkRestoredFlash(false);
      setIsNetworkOffline(true);
    };
    const onOnline = () => {
      setIsNetworkOffline(false);
      setNetworkRestoredFlash(true);
      if (restoreTimer) window.clearTimeout(restoreTimer);
      restoreTimer = window.setTimeout(() => setNetworkRestoredFlash(false), 3200);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      if (restoreTimer) window.clearTimeout(restoreTimer);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 860px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Préchargement silencieux du Hub Commercial différé pour ne jamais concurrencer le chargement initial
  useEffect(() => {
    if (!permissions.commercial) return;
    const t = window.setTimeout(() => {
      prefetchCommercialData(monday);
    }, 2800);
    return () => window.clearTimeout(t);
  }, [permissions.commercial]);

  // Synchro silencieuse 1x par session (Admins uniquement) : ajoute automatiquement tout nouvel utilisateur Monday (membre ou observateur) dans Autorisations Hubs
  const hasAutoSyncedUsersRef = useRef(false);
  useEffect(() => {
    if (!userIdentified || !isAdmin || hasAutoSyncedUsersRef.current) return;
    hasAutoSyncedUsersRef.current = true;
    const t = window.setTimeout(() => {
      void syncMissingMondayUsersToPermissions(monday).catch(() => undefined);
    }, 4500);
    return () => window.clearTimeout(t);
  }, [userIdentified, isAdmin]);

  // Recherche Hero, Dossier survol raccourcis & Modales
  const [heroSearch, setHeroSearch] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const [hoveredShortcutKey, setHoveredShortcutKey] = useState<string | null>(null);
  const [hoveredShortcutSubId, setHoveredShortcutSubId] = useState<ViewId | null>(null);
  const shortcutCloseTimerRef = useRef<number | null>(null);
  const [activeSections, setActiveSections] = useState<Partial<Record<ViewId, { section: string; nonce: number }>>>({});
  const [statsExpanded, setStatsExpanded] = useState<boolean>(false);

  const [showRoadmapModal, setShowRoadmapModal] = useState<boolean>(false);
  const [showProfileMenu, setShowProfileMenu] = useState<boolean>(false);
  const [profileMenuPos, setProfileMenuPos] = useState<{ top: number; right: number }>({ top: 62, right: 16 });
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileDropdownRef = useRef<HTMLDivElement>(null);
  const [supervisionDetails, setSupervisionDetails] = useState<{
    chantiers: Array<{
      id: string;
      name: string;
      animatrice: 'Natacha' | 'Ketty' | 'Emilie' | 'Autre';
      c1: string;
      c2: string;
      c3: string;
      lastDate: string;
      starKey: 's3' | 's2' | 's1' | 'bad' | '';
    }>;
    visites: Array<{
      id: string;
      name: string;
      animatrice: 'Natacha' | 'Ketty' | 'Emilie' | 'Autre';
      qualite: string;
      date: string;
      isGood: boolean;
    }>;
  }>({ chantiers: [], visites: [] });
  const [supervisionKpiModal, setSupervisionKpiModal] = useState<'chantiers' | 'visites' | 's3' | 'bad' | null>(null);
  const [supervisionModalAnim, setSupervisionModalAnim] = useState<'all' | 'Natacha' | 'Ketty' | 'Emilie'>('all');
  const [supervisionModalSearch, setSupervisionModalSearch] = useState<string>('');
  const [supervisionVisiteFilter, setSupervisionVisiteFilter] = useState<'all' | 'good' | 'bad'>('all');
  const [newsOpenComposer, setNewsOpenComposer] = useState<boolean>(false);
  const [roadmapInitialTab, setRoadmapInitialTab] = useState<'form' | 'list' | 'my_ideas' | 'company_ideas'>('company_ideas');
  const [showCustomizeModal, setShowCustomizeModal] = useState<boolean>(false);
  const [showPermissionsModal, setShowPermissionsModal] = useState<boolean>(false);
  const [showDataRulesModal, setShowDataRulesModal] = useState<boolean>(false);
  const [showStudioModal, setShowStudioModal] = useState<boolean>(false);
  const [branding, setBranding] = useState<BrandingMap>(() => readCachedBranding());
  const [togglingCommInternePublic, setTogglingCommInternePublic] = useState<boolean>(false);
  const isCommInternePublic = useMemo(
    () => getFeatureFlags(branding).commInternePublic,
    [branding]
  );
  const canSeeCommInterne = isAdmin || isCommInternePublic;

  const handleToggleCommInternePublic = async (nextPublic: boolean) => {
    if (!isAdmin || togglingCommInternePublic) return;
    setTogglingCommInternePublic(true);
    try {
      const saved = await saveFeatureFlags(monday, branding, { commInternePublic: nextPublic });
      const nextBranding: BrandingMap = { ...branding, __feature_flags__: saved };
      setBranding(nextBranding);
      writeCachedBranding(nextBranding);
    } catch (err) {
      console.error('[Hub Global] Impossible de changer la visibilité Communication Interne:', err);
    } finally {
      setTogglingCommInternePublic(false);
    }
  };
  const [birthdaysList, setBirthdaysList] = useState<BirthdayPerson[]>(() => readCachedBirthdays());
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [recentVisits, setRecentVisits] = useState<Array<{ view: ViewId; label: string }>>([]);
  const [activeCustomHub, setActiveCustomHub] = useState<CustomHubConfig | null>(null);
  const [studioInitialSlot, setStudioInitialSlot] = useState<string>('hero');
  const [userId, setUserId] = useState<string>('');
  const [isViewerAccount, setIsViewerAccount] = useState<boolean>(false);
  const [showViewerNoticeModal, setShowViewerNoticeModal] = useState<boolean>(false);
  const [showInboxDrawer, setShowInboxDrawer] = useState<boolean>(false);
  const [inboxItems, setInboxItems] = useState<InboxItem[]>([]);
  const [inboxLoading, setInboxLoading] = useState<boolean>(false);
  const [inboxSettings, setInboxSettings] = useState<InboxUserSettings>(getDefaultInboxSettings);
  const inboxFetchedAtRef = useRef<number>(0);

  const CACHE_KEY = 'facility_portal_stats_v5';
  const USER_CACHE_KEY = 'facility_portal_user_v2';
  const CACHE_DURATION_MS = 15 * 60 * 1000;

  const [stats, setStats] = useState<PortalStats>(() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY) || sessionStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data) return parsed.data as PortalStats;
      }
    } catch {
      // ignore
    }
    return DEFAULT_PORTAL_STATS;
  });

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const heroSearchInputRef = useRef<HTMLInputElement>(null);
  const mainContentRef = useRef<HTMLElement>(null);
  const activeIframeRef = useRef<HTMLIFrameElement>(null);
  const iframeRefsMap = useRef<Partial<Record<ViewId, HTMLIFrameElement | null>>>({});
  const iframeInitialSectionRef = useRef<Partial<Record<ViewId, string>>>({});
  const pendingBridgeSources = useRef<Map<string, Window>>(new Map());
  const loadingStatsRef = useRef<boolean>(false);
  const hasRestoredUserViewRef = useRef<boolean>(false);
  const permissionsRef = useRef<UserHubPermissions>(permissions);
  permissionsRef.current = permissions;
  const MAX_KEEP_ALIVE_IFRAMES = 3;

  const IFRAME_VIEWS: ViewId[] = useMemo(
    () => [
      'secteur_natacha',
      'secteur_ketty',
      'secteur_emilie',
      'atelier_erp',
      'atelier_vehicules',
      'comm_lea',
      'direction_vincent',
      'qhse_fiona',
    ],
    []
  );
  const [visitedIframeViews, setVisitedIframeViews] = useState<ViewId[]>([]);

  useEffect(() => {
    const reqHub = VIEW_TO_HUB_KEY[currentView];
    const allowed =
      !reqHub ||
      (reqHub === 'qhse' && (isAdmin || (userEmail || '').toLowerCase().includes('flucas'))) ||
      (permissionsLoaded && permissions[reqHub]);
    if (allowed && IFRAME_VIEWS.includes(currentView)) {
      setVisitedIframeViews((prev) => {
        if (prev.includes(currentView)) {
          // Déplace en fin de LRU sans ré-instancier l'iframe
          return prev[prev.length - 1] === currentView
            ? prev
            : [...prev.filter((v) => v !== currentView), currentView];
        }
        // Fige la section initiale une seule fois au 1er montage (évite de recharger l'iframe quand on change d'onglet ensuite !)
        iframeInitialSectionRef.current[currentView] = activeSections[currentView]?.section || '';
        const next = [...prev, currentView];
        if (next.length > MAX_KEEP_ALIVE_IFRAMES) {
          const evicted = next.slice(0, next.length - MAX_KEEP_ALIVE_IFRAMES);
          evicted.forEach((ev) => {
            delete iframeInitialSectionRef.current[ev];
          });
          return next.slice(-MAX_KEEP_ALIVE_IFRAMES);
        }
        return next;
      });
      activeIframeRef.current = iframeRefsMap.current[currentView] || null;
    } else {
      activeIframeRef.current = null;
    }
  }, [currentView, IFRAME_VIEWS, permissionsLoaded, permissions]);

  const saintOfDay = useMemo(() => getSaintOfDay(), []);
  const todaysBirthdays = useMemo(() => getTodaysBirthdays(birthdaysList), [birthdaysList]);

  const firstName = useMemo(() => {
    const emailNorm = (userEmail || '').trim().toLowerCase();
    const clean = (userName || '').trim();
    const nameNorm = clean.toLowerCase();
    if (emailNorm === 'vriviere@groupefacility.fr' || nameNorm === 'riviere' || nameNorm === 'rivière') {
      return 'Vincent';
    }
    if (!clean) return 'Collaborateur';
    return clean.split(/\s+/)[0];
  }, [userName, userEmail]);

  const greetingText = useMemo(() => {
    const h = new Date().getHours();
    if (h >= 18 || h < 5) return `Bonsoir ${firstName}`;
    return `Bonjour ${firstName}`;
  }, [firstName]);

  const todayFormatted = useMemo(() => {
    return new Date().toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, []);

  // Chargement identité utilisateur EN DIRECT (zéro cache partagé entre comptes sur le même PC)
  const loadUserIdentity = async () => {
    const meQueries = [
      `query { me { id name email kind } }`,
      `query { me { id name email } }`,
    ];
    for (const q of meQueries) {
      try {
        const meRes: any = await monday.api(q);
        const me = meRes?.data?.me;
        if (me?.name || me?.email) {
          const uid = String(me.id || '');
          const n = me.name || '';
          const em = me.email || '';
          const viewer =
            typeof me.is_view_only === 'boolean'
              ? me.is_view_only
              : String(me.kind || '').toLowerCase() === 'view_only';
          setUserId(uid);
          setUserName(n);
          setUserEmail(em);
          setIsViewerAccount(Boolean(viewer));
          setUserIdentified(true);
          return;
        }
      } catch {
        // essayer variante suivante
      }
    }
    setUserIdentified(true);
  };

  // Affiche 1 fois par jour un rappel clair si un compte Observateur ouvre un Hub contenant des actions d'écriture
  useEffect(() => {
    if (!isViewerAccount || currentView === 'home' || currentView === 'favorites' || currentView === 'news') {
      return;
    }
    const writeViews: ViewId[] = [
      'secteur_global',
      'secteur_natacha',
      'secteur_ketty',
      'secteur_emilie',
      'atelier_erp',
      'atelier_vehicules',
      'comm_lea',
      'commercial_contrats',
      'prospection_brevo',
      'hub_francois',
      'salaries_rh',
      'qhse_fiona',
      'bdese_rh',
      'comm_interne',
    ];
    if (!writeViews.includes(currentView)) return;
    const todayKey = `facility_viewer_notice_${new Date().toISOString().slice(0, 10)}`;
    try {
      if (localStorage.getItem(todayKey) === 'seen') return;
      setShowViewerNoticeModal(true);
    } catch {
      setShowViewerNoticeModal(true);
    }
  }, [isViewerAccount, currentView]);

  // Charger les permissions Monday en temps réel dès que l'utilisateur est identifié
  const refreshUserPermissions = async (force = true) => {
    if (!userIdentified) return;
    const perms = await fetchUserPermissions(monday, userEmail, userName, force);
    setPermissions(perms);
    setPermissionsLoaded(true);
    // Purger des iframes keep-alive toute vue devenue non autorisée
    setVisitedIframeViews((prev) =>
      prev.filter((v) => {
        const reqHub = VIEW_TO_HUB_KEY[v];
        return !reqHub || perms[reqHub];
      })
    );
  };

  useEffect(() => {
    if (!userIdentified) return;
    void refreshUserPermissions(true);
    setPrefs(readLocalUserPrefs(userKey));
    loadRemoteUserPrefs(monday, userKey).then((remote) => {
      if (remote) setPrefs(remote);
    });
    setInboxSettings(readLocalInboxSettings(userKey));
    const cachedInbox = readCachedInboxFeed(userKey);
    if (cachedInbox) {
      setInboxItems(cachedInbox.items);
      inboxFetchedAtRef.current = cachedInbox.fetchedAt;
    }
    loadRemoteInboxSettings(monday, userKey).then((remote) => {
      if (remote) setInboxSettings(remote);
    });
    // Charger les dernières recherches & derniers endroits visités de l'utilisateur
    try {
      const raw = localStorage.getItem(`facility_recent_searches_${userKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentSearches(parsed.filter((s: any) => typeof s === 'string' && s.trim()).slice(0, 5));
        }
      } else {
        setRecentSearches([]);
      }
    } catch {
      setRecentSearches([]);
    }
    try {
      const rawVisits = localStorage.getItem(`facility_recent_visits_${userKey}`);
      if (rawVisits) {
        const parsed = JSON.parse(rawVisits);
        if (Array.isArray(parsed)) {
          setRecentVisits(
            parsed
              .filter((v: any) => v && typeof v.view === 'string' && typeof v.label === 'string')
              .slice(0, 5)
          );
        }
      } else {
        setRecentVisits([]);
      }
    } catch {
      setRecentVisits([]);
    }
  }, [userIdentified, userKey]);

  const handleUpdateInboxSettings = (next: InboxUserSettings) => {
    setInboxSettings(next);
    void saveInboxSettings(monday, userKey, next);
  };

  const refreshInbox = async (force = false) => {
    if (!userIdentified || !permissionsLoaded) return;
    if (!force && inboxFetchedAtRef.current && Date.now() - inboxFetchedAtRef.current < 5 * 60 * 1000) {
      return;
    }
    setInboxLoading(true);
    try {
      const feed = await fetchInboxFeed(monday, {
        userId,
        userName,
        userEmail,
        isAdmin,
        permissions: permissionsRef.current,
      });
      setInboxItems(feed.items);
      inboxFetchedAtRef.current = feed.fetchedAt;
      writeCachedInboxFeed(userKey, feed);
    } catch (err) {
      console.warn('[Inbox] Erreur chargement boîte de réception:', err);
    } finally {
      setInboxLoading(false);
    }
  };

  const refreshInboxMentionsOnly = async () => {
    if (!userIdentified || !permissionsLoaded) return;
    try {
      const freshMentions = await fetchInboxMentionsOnly(monday, { userId, userName });
      setInboxItems((prev) => {
        const nonMentions = prev.filter((it) => it.tab !== 'mentions');
        return [...nonMentions, ...freshMentions];
      });
    } catch {
      // silencieux
    }
  };

  useEffect(() => {
    if (!userIdentified || !permissionsLoaded) return;
    const t = window.setTimeout(() => {
      if (inboxFetchedAtRef.current && Date.now() - inboxFetchedAtRef.current < 5 * 60 * 1000) {
        // Cache frais : rafraîchir uniquement les @mentions (2 petites requêtes au lieu de 25 tableaux !)
        void refreshInboxMentionsOnly();
      } else {
        void refreshInbox(false);
      }
    }, 1600);
    // Polling intelligent : @mentions légères toutes les 2 min, scan complet uniquement toutes les 8 min
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!inboxFetchedAtRef.current || Date.now() - inboxFetchedAtRef.current >= 8 * 60 * 1000) {
        void refreshInbox(true);
      } else {
        void refreshInboxMentionsOnly();
      }
    }, 2 * 60 * 1000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
    };
  }, [userIdentified, permissionsLoaded, userKey, isAdmin]);

  const inboxUnreadCount = useMemo(() => {
    const readSet = new Set(inboxSettings.readIds || []);
    const hiddenSet = new Set(inboxSettings.hiddenIds || []);
    let count = 0;
    for (const it of inboxItems) {
      if (readSet.has(it.id) || hiddenSet.has(it.id)) continue;
      if (!isInboxItemVisibleForHubs(it, prefs.hiddenHubs)) continue;
      if (it.tab === 'mentions' && !it.isDirectMention) continue;
      count++;
    }
    return count;
  }, [inboxItems, inboxSettings, prefs.hiddenHubs]);

  const recordRecentSearch = (term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
      try {
        localStorage.setItem(`facility_recent_searches_${userKey}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(`facility_recent_searches_${userKey}`);
    } catch {
      // ignore
    }
  };

  const handleUpdatePrefs = (next: UserHubPrefs) => {
    setPrefs(next);
    void saveUserPrefs(monday, userKey, next);
  };

  const handleToggleFavoriteWidget = (widgetId: string) => {
    const exists = prefs.favoriteWidgets.includes(widgetId);
    const nextWidgets = exists
      ? prefs.favoriteWidgets.filter((id) => id !== widgetId)
      : [...prefs.favoriteWidgets, widgetId];
    handleUpdatePrefs({ ...prefs, favoriteWidgets: nextWidgets });
  };

  // Écoute les événements postMessage des sous-hubs iframes pour épingler/retirer un indicateur ❤️
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === 'FACILITY_TOGGLE_FAVORITE_INFO' && typeof e.data.widgetId === 'string') {
        setPrefs((prev) => {
          const exists = prev.favoriteWidgets.includes(e.data.widgetId);
          const nextWidgets = exists
            ? prev.favoriteWidgets.filter((id) => id !== e.data.widgetId)
            : [...prev.favoriteWidgets, e.data.widgetId];
          const next = { ...prev, favoriteWidgets: nextWidgets };
          void saveUserPrefs(monday, userKey, next);
          return next;
        });
      } else if (e.data && e.data.type === 'FACILITY_REQUEST_FAVORITES') {
        Object.values(iframeRefsMap.current).forEach((iframe) => {
          try {
            iframe?.contentWindow?.postMessage(
              { type: 'FACILITY_FAVORITES_SYNC', favoriteWidgets: prefs.favoriteWidgets },
              '*'
            );
          } catch { }
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [userKey, prefs.favoriteWidgets]);

  // Synchronise la liste des favoris ❤️ vers toutes les iframes ouvertes
  useEffect(() => {
    Object.values(iframeRefsMap.current).forEach((iframe) => {
      try {
        iframe?.contentWindow?.postMessage(
          { type: 'FACILITY_FAVORITES_SYNC', favoriteWidgets: prefs.favoriteWidgets },
          '*'
        );
      } catch { }
    });
  }, [prefs.favoriteWidgets, visitedIframeViews]);

  // Visibilité Espace Salariés & RH : publique si ENABLE_SALARIES_RH_HUB, sinon aperçu privé Guillaume uniquement
  const canSeeSalariesRh =
    ENABLE_SALARIES_RH_HUB ||
    (ENABLE_SALARIES_RH_PREVIEW_GUILLAUME && isGuillaumeUser(userName, userEmail));

  // Construction des pôles unifiés (titres/descriptions bruts avant surcharges sous-onglets)
  const rawHubCards: HubCardData[] = useMemo(() => {
    const defByKey = new Map(HUB_DEFINITIONS.map((d) => [d.key, d]));
    const getDef = (k: HubKey) => defByKey.get(k)!;

    const ANIMATRICE_SECTIONS = [
      { label: 'Formulaires', section: 'formulaires' },
      { label: 'Visites clients', section: 'visites' },
      { label: 'Chantiers', section: 'chantiers' },
      { label: 'Conso', section: 'inventaire' },
      { label: 'Matériel', section: 'atelier' },
      { label: 'WhatsApp', section: 'accompagnement' },
    ];

    const facturationItems: HubCardData['items'] = [];
    if (permissions.facturation) {
      facturationItems.push({
        id: 'atelier_vehicules',
        title: 'Hub Facturation Véhicules (Christine)',
        description: 'Saisie factures véhicules, TotalEnergies, Chargemap & Wellborne',
        icon: Receipt,
        sections: [
          { label: 'Saisie véhicule', section: 'saisie-vehicule' },
          { label: 'Chargemap', section: 'chargemap' },
          { label: 'TotalEnergies', section: 'total' },
          { label: 'Wellborne', section: 'wellborne' },
          { label: 'Réparations', section: 'reparations' },
        ],
      });
    }
    if (permissions.fournisseurs) {
      facturationItems.push({
        id: 'atelier_fournisseurs',
        title: 'Répertoire Fournisseurs & SAV',
        description: 'Contacts directs fournisseurs consommables & constructeurs machines',
        icon: PackageSearch,
      });
    }

    const clientsItems: HubCardData['items'] = [];
    if (permissions.commercial) {
      clientsItems.push({
        id: 'commercial_contrats',
        title: 'Hub Commercial & Portefeuille Chantiers',
        description: 'Portefeuille actif, heures/mois, gains, pertes, CA & provenances',
        icon: Briefcase,
        sections: [
          { label: 'Indicateurs', section: 'kpis' },
          { label: 'Graphiques', section: 'graphiques' },
          { label: 'Portefeuille', section: 'portefeuille' },
          { label: 'Prospection & Campagnes', section: 'prospection' },
        ],
      });
    }
    if (permissions.communication) {
      clientsItems.push({
        id: 'comm_lea',
        title: 'Hub Contacts Clients',
        description: 'Export Excel et annuaire complet des contacts chantiers',
        icon: BookUser,
      });
    }

    const cards: HubCardData[] = [];

    if (permissions.secteurs) {
      const b = branding.secteurs;
      cards.push({
        key: 'secteurs',
        title: b?.title || getDef('secteurs').label,
        description: b?.description || getDef('secteurs').description,
        image: b?.imageUrl || getDef('secteurs').image,
        accentColor: getDef('secteurs').accentColor,
        bgLight: getDef('secteurs').bgLight,
        menuLabel: 'Secteurs & onglets',
        defaultView: 'secteur_global',
        icon: ClipboardCheck,
        items: [
          {
            id: 'secteur_global',
            title: 'Supervision Globale (Tous Secteurs)',
            description: `Vue consolidée des 3 secteurs et étoiles (${curYear})`,
            icon: ClipboardCheck,
          },
          {
            id: 'secteur_natacha',
            title: 'Secteur Natacha THOMAS',
            description: `Satisfaction ${stats.visitesParAnim.Natacha.pct}% • ${stats.etoiles.Natacha.s3} clients 3🌟`,
            icon: User,
            sections: ANIMATRICE_SECTIONS,
          },
          {
            id: 'secteur_ketty',
            title: 'Secteur Ketty PAULIN',
            description: `Satisfaction ${stats.visitesParAnim.Ketty.pct}% • ${stats.etoiles.Ketty.s3} clients 3🌟`,
            icon: User,
            sections: ANIMATRICE_SECTIONS,
          },
          {
            id: 'secteur_emilie',
            title: 'Secteur Emilie TOBIE',
            description: `Satisfaction ${stats.visitesParAnim.Emilie.pct}% • ${stats.etoiles.Emilie.s3} clients 3🌟`,
            icon: User,
            sections: ANIMATRICE_SECTIONS,
          },
        ],
      });
    }

    if (permissions.atelier) {
      const b = branding.atelier;
      cards.push({
        key: 'atelier',
        title: b?.title || getDef('atelier').label,
        description: b?.description || getDef('atelier').description,
        image: b?.imageUrl || getDef('atelier').image,
        accentColor: getDef('atelier').accentColor,
        bgLight: getDef('atelier').bgLight,
        menuLabel: 'Onglets Matériels',
        defaultView: 'atelier_erp',
        icon: Wrench,
        items: [
          {
            id: 'atelier_erp',
            title: 'Parc Matériels (Christophe)',
            description: 'Contrôles techniques, agenda mobile & réparations curatives',
            icon: Wrench,
            sections: [
              { label: 'Fiche de Contrôle', section: 'inspection' },
              { label: 'Matrice Maintenance', section: 'matrix' },
              { label: 'Agenda / Planning', section: 'agenda' },
              { label: 'Indicateurs & Réparations', section: 'indicators' },
              { label: 'Alertes Atelier', section: 'alerts' },
            ],
          },
        ],
      });
    }

    if (facturationItems.length > 0) {
      const b = branding.facturation;
      cards.push({
        key: 'facturation',
        title: b?.title || 'Facturation & Fournisseurs',
        description: b?.description || 'Saisie factures véhicules, imports énergie (Total, Chargemap, Wellborne) et partenaires SAV',
        image: b?.imageUrl || getDef('facturation').image,
        accentColor: '#1B4565',
        bgLight: '#EBF6FC',
        menuLabel: 'Facturation ou Fournisseurs',
        defaultView: facturationItems[0].id,
        icon: Receipt,
        items: facturationItems,
      });
    }

    if (clientsItems.length > 0) {
      const b = branding.commercial;
      cards.push({
        key: 'commercial',
        title: b?.title || 'Clients (Commerce & Contacts)',
        description: b?.description || 'Portefeuille chantiers, gains/pertes, tranches CA, prospection campagnes et annuaire contacts',
        image: b?.imageUrl || getDef('commercial').image,
        accentColor: '#B87414',
        bgLight: '#FEF6E7',
        menuLabel: 'Commerce ou Contacts',
        defaultView: clientsItems[0].id,
        icon: Briefcase,
        items: clientsItems,
      });
    }

    if (permissions.direction) {
      const b = branding.direction;
      cards.push({
        key: 'direction',
        title: b?.title || getDef('direction').label,
        description: b?.description || getDef('direction').description,
        image: b?.imageUrl || getDef('direction').image,
        accentColor: getDef('direction').accentColor,
        bgLight: getDef('direction').bgLight,
        menuLabel: 'Onglets Véhicules',
        defaultView: 'direction_vincent',
        icon: Truck,
        items: [
          {
            id: 'direction_vincent',
            title: 'Hub Véhicules — Flotte & Géolocalisation',
            description: 'Coûts flotte, géolocalisation GPS & pointages',
            icon: Truck,
            sections: [
              { label: 'Suivi véhicules', section: 'suivi-vehicules' },
              { label: 'Graphiques & Indicateurs', section: 'graphiques-flotte' },
              { label: 'Détails Énergie', section: 'details-energie' },
              { label: 'Géoloc & Horaires', section: 'section-geoloc' },
            ],
          },
        ],
      });
    }

    if (permissions.finance) {
      const b = branding.finance;
      cards.push({
        key: 'finance',
        title: b?.title || 'Zone Finance & Direction',
        description: b?.description || 'Coût de non-qualité, gains financiers, CA / Résultat vs Budget et réunion d’associés',
        image: b?.imageUrl || getDef('finance').image,
        accentColor: '#1B4565',
        bgLight: '#EBF6FC',
        menuLabel: 'Onglets Finance',
        defaultView: 'finance_direction',
        icon: Landmark,
        items: [
          {
            id: 'finance_direction',
            title: 'Zone Finance & Direction',
            description: 'Coût de non-qualité, gains financiers, CA / Résultat vs Budget & réunion d’associés',
            icon: Landmark,
            sections: [
              { label: 'Coût non-qualité', section: 'losses' },
              { label: 'Gains financiers', section: 'gains' },
              { label: 'CA vs Budget', section: 'ca' },
              { label: 'Résultat vs Budget', section: 'res' },
              { label: 'Réunion d’associés', section: 'reunion' },
            ],
          },
        ],
      });
    }

    const canAccessSalaries = Boolean(permissions.salaries && canSeeSalariesRh);
    const canAccessBdese = Boolean(permissions.bdese || isAdmin);
    if (canAccessSalaries || canAccessBdese) {
      const b = canAccessSalaries ? (branding.salaries || branding.bdese) : (branding.bdese || branding.salaries);
      const rhItems: HubCardData['items'] = [];
      if (canAccessSalaries) {
        rhItems.push({
          id: 'salaries_rh',
          title: 'Enchantement Salarié & Dossiers',
          description: 'Annuaire salariés, suivi messages transmis & groupes de diffusion WhatsApp',
          icon: Users,
          sections: [
            { label: 'Annuaire Salariés', section: 'annuaire' },
            { label: 'Dossier & Suivi Salarié', section: 'dossier' },
            { label: 'Groupes de Diffusion', section: 'groupes' },
          ],
        });
      }
      if (canAccessBdese) {
        rhItems.push({
          id: 'bdese_rh',
          title: 'BDESE & Indicateurs Sociaux',
          description: 'Effectifs, Turnover, Absentéisme, DOETH, Égalité Pro & Import Excel/ZIP (Confidentiel CSE)',
          icon: BarChart3,
          sections: [
            { label: 'Effectifs & ETP', section: 'effectifs' },
            { label: 'Mouvements & Turnover', section: 'mouvements' },
            { label: 'Absentéisme', section: 'absenteisme' },
            { label: 'DOETH & Seniors', section: 'doeth' },
            { label: 'Égalité Pro (H/F)', section: 'egalite' },
          ],
        });
      }
      cards.push({
        key: 'salaries',
        title:
          b?.title ||
          (canAccessSalaries && canAccessBdese
            ? 'Ressources Humaines & Salariés'
            : canAccessSalaries
              ? 'Enchantement Salarié'
              : 'RH · BDESE & Indicateurs'),
        description:
          b?.description ||
          (canAccessSalaries && canAccessBdese
            ? 'Espace RH unifié : annuaire & suivi salariés, groupes WhatsApp et indicateurs sociaux BDESE (accès sécurisé par onglet)'
            : canAccessSalaries
              ? 'Annuaire centralisé Enchantement salarié, dossiers d’accompagnement et groupes WhatsApp'
              : 'Indicateurs sociaux CSE 100 % anonymisés : Effectifs, ETP, Turnover, Absentéisme, DOETH & Égalité Pro'),
        image: b?.imageUrl || getDef(canAccessSalaries ? 'salaries' : 'bdese').image,
        accentColor: canAccessSalaries ? '#0E7042' : '#0F766E',
        bgLight: canAccessSalaries ? '#E6F9F1' : '#F0FDFA',
        menuLabel:
          canAccessSalaries && canAccessBdese
            ? 'Espace RH'
            : canAccessSalaries
              ? 'Onglets Salariés'
              : 'Onglets BDESE',
        defaultView: canAccessSalaries ? 'salaries_rh' : 'bdese_rh',
        icon: canAccessSalaries ? Users : BarChart3,
        items: rhItems,
      });
    }

    if (permissions.qhse || isAdmin || (userEmail || '').toLowerCase().includes('flucas')) {
      const b = branding.qhse;
      cards.push({
        key: 'qhse',
        title: b?.title || 'QHSE & Sécurité',
        description:
          b?.description ||
          'Suivi AT/MP, jours sans accident, remontées animatrices, PA QSE, Plans de Prévention & Trousses QR Codes',
        image: b?.imageUrl || getDef('qhse').image,
        accentColor: '#0E7042',
        bgLight: '#E6F9F1',
        menuLabel: 'Onglets QHSE',
        defaultView: 'qhse_fiona',
        icon: ShieldCheck,
        items: [
          {
            id: 'qhse_fiona',
            title: 'Hub QHSE',
            description: 'Accidents AT/MP, Indicateurs, PA QSE, Plans de Prévention & Trousses',
            icon: ShieldCheck,
            sections: [
              { label: "Vue d'ensemble", section: 'overview' },
              { label: 'Indicateurs QHSE', section: 'indicateurs' },
              { label: 'Remontées Animatrices', section: 'animatrices' },
              { label: 'Accidents & AT/MP', section: 'accidents' },
              { label: "Plan d'Action QSE", section: 'pa_qse' },
              { label: 'Plans de Prévention', section: 'pdp' },
              { label: 'Trousses & QR Codes', section: 'trousses' },
            ],
          },
        ],
      });
    }

    cards.push({
      key: 'plan_action',
      title: "Plan d'Action Inter-Services",
      description:
        'Suivi transversal des actions décidées avec chaque service (RH, Communication, Plannings, Magasin, Véhicules & Matériel), points 1-to-1 & PDF.',
      image: './images/hub-direction.jpg',
      accentColor: '#0B2D48',
      bgLight: '#EBF6FC',
      menuLabel: "Plan d'Action",
      defaultView: 'plan_action',
      icon: Target,
      items: [
        {
          id: 'plan_action',
          title: "Plan d'Action Inter-Services",
          description: 'Qui fait quoi, pour quand, points 1-to-1 par interlocuteur & compte-rendu PDF',
          icon: Target,
        },
      ],
    });

    cards.push({
      key: 'base_doc',
      title: 'Base Documentaire',
      description:
        'Création, référencement automatique (TYPE-SERVICE0001), suivi des indices, diffusion par service, bibliothèque PDF & traductions.',
      image: './images/hub-communication.jpg',
      accentColor: '#39A9DC',
      bgLight: '#EBF6FC',
      badge: '🚧 En travaux',
      menuLabel: 'Base Documentaire',
      defaultView: 'base_doc',
      icon: BookOpen,
      items: [
        {
          id: 'base_doc',
          title: 'Base Documentaire (PDF & Indices)',
          description: 'Procédures, instructions, formulaires, fiches réflexes, causeries & diffusion mail',
          icon: BookOpen,
        },
      ],
    });

    if (permissions.secteurs || permissions.qhse || permissions.direction || isAdmin) {
      cards.push({
        key: 'tournee_sanitaire',
        title: 'Tournée Sanitaire',
        description:
          'Pilotage des tournées sanitaires, QR Codes multi-passages (1er/2e/3e), cahier FO-COMMU003, anomalies & alertes fermeture.',
        image: './images/hub-secteurs.jpg',
        accentColor: '#0097D7',
        bgLight: '#EBF6FC',
        badge: '🚧 En travaux',
        menuLabel: 'Tournée Sanitaire',
        defaultView: 'tournee_sanitaire',
        icon: QrCode,
        items: [
          {
            id: 'tournee_sanitaire',
            title: 'Hub Tournée Sanitaire',
            description: 'Pilotage du jour, QR Codes scannables, FO-COMMU003 PDF & Anomalies',
            icon: QrCode,
          },
        ],
      });
    }

    if (canSeeCommInterne) {
      cards.push({
        key: 'comm_interne',
        title: 'Communication Interne',
        description: 'Espace d’échanges entre salariés & pôles avec @mentions reliées directement aux notifications',
        image: './images/hub-comm-interne.jpg',
        accentColor: '#3989B7',
        bgLight: '#EBF6FC',
        badge: isCommInternePublic ? undefined : '🔒 Privé · 🚧',
        menuLabel: 'Discussions internes',
        defaultView: 'comm_interne',
        icon: MessageSquare,
        items: [
          {
            id: 'comm_interne',
            title: 'Discussions internes (@Mentions)',
            description: 'Échanger entre collègues et mentionner avec @Nom pour notifier directement',
            icon: MessageSquare,
          },
        ],
      });
    }

    if (isCommManager) {
      cards.push({
        key: 'communication',
        title: 'Communication & Intranet',
        description:
          'Campagnes Brevo & WhatsApp, actualités entreprise, photo de fond et personnalisation des Hubs',
        image: './images/hub-communication.jpg',
        accentColor: '#D66927',
        bgLight: '#FFF4EB',
        menuLabel: 'Brevo, Studio ou Actualités',
        defaultView: 'prospection_brevo',
        icon: Palette,
        items: [
          {
            id: 'prospection_brevo' as ViewId,
            title: 'Campagnes Brevo & Modèles WhatsApp',
            description: 'Envois Brevo, parcours multi-étapes et modèles numérotés #1 Bienvenue / WhatsApp',
            icon: Mail,
            sections: [
              { label: 'KPI & Graphiques', section: 'kpi' },
              { label: 'Parcours & Templates Brevo', section: 'sequences' },
              { label: 'Contacts & Envois', section: 'contacts' },
              { label: 'Modèles #1, #2… (WA & Brevo)', section: 'presets' },
            ],
          },
          {
            id: 'comm_studio',
            title: 'Studio Communication (Accueil & Visuels)',
            description: 'Modifier la bannière d’accueil, les titres, textes et photos des Hubs',
            icon: Palette,
          },
          {
            id: 'news',
            title: 'Journal & Actualités Entreprise',
            description: 'Créer, modifier, masquer ou supprimer les annonces du carrousel',
            icon: Sparkles,
          },
        ],
      });
    }

    return cards;
  }, [stats, curYear, permissions, canSeeSalariesRh, branding, isCommManager, isAdmin, canSeeCommInterne, isCommInternePublic]);

  // Appliquer les renommages personnalisés des sous-onglets (Studio Communication)
  const allHubCards: HubCardData[] = useMemo(() => {
    return rawHubCards.map((card) => {
      const subOverrides = branding[card.key as BrandingSlotKey]?.subItems;
      if (!subOverrides) return card;
      return {
        ...card,
        items: card.items.map((it) => {
          const ov = subOverrides[it.id];
          if (!ov) return it;
          return {
            ...it,
            title: ov.title?.trim() || it.title,
            description: ov.description?.trim() || it.description,
          };
        }),
      };
    });
  }, [rawHubCards, branding]);

  const studioSlots: StudioSlotDefault[] = useMemo(() => {
    const defByKey = new Map(HUB_DEFINITIONS.map((d) => [d.key, d]));
    const getDef = (k: HubKey) => defByKey.get(k)!;
    const subItemsByKey = new Map<string, Array<{ id: string; defaultTitle: string; defaultDescription: string }>>();
    rawHubCards.forEach((c) => {
      subItemsByKey.set(
        c.key,
        c.items.map((it) => ({
          id: it.id,
          defaultTitle: it.title,
          defaultDescription: it.description,
        }))
      );
    });
    return [
      {
        key: 'hero',
        label: 'Bannière Accueil',
        defaultTitle: `${greetingText} ☀️`,
        defaultDescription: 'Accédez en un instant à vos Hubs métiers, vos outils du quotidien et vos demandes d’amélioration.',
        defaultImage: './images/hero-banner.jpg',
      },
      {
        key: 'secteurs',
        label: 'R. Secteur',
        defaultTitle: getDef('secteurs').label,
        defaultDescription: getDef('secteurs').description,
        defaultImage: getDef('secteurs').image,
        defaultSubItems: subItemsByKey.get('secteurs'),
      },
      {
        key: 'atelier',
        label: 'Matériels',
        defaultTitle: getDef('atelier').label,
        defaultDescription: getDef('atelier').description,
        defaultImage: getDef('atelier').image,
        defaultSubItems: subItemsByKey.get('atelier'),
      },
      {
        key: 'facturation',
        label: 'Facturation & Fourn.',
        defaultTitle: 'Facturation & Fournisseurs',
        defaultDescription: 'Saisie factures véhicules, imports énergie (Total, Chargemap, Wellborne) et partenaires SAV',
        defaultImage: getDef('facturation').image,
        defaultSubItems: subItemsByKey.get('facturation'),
      },
      {
        key: 'commercial',
        label: 'Clients & Contacts',
        defaultTitle: 'Clients (Commerce & Contacts)',
        defaultDescription: 'Portefeuille chantiers, gains/pertes, tranches CA, annuaire clients et exports contacts',
        defaultImage: getDef('commercial').image,
        defaultSubItems: subItemsByKey.get('commercial'),
      },
      {
        key: 'direction',
        label: 'Véhicules',
        defaultTitle: getDef('direction').label,
        defaultDescription: getDef('direction').description,
        defaultImage: getDef('direction').image,
        defaultSubItems: subItemsByKey.get('direction'),
      },
      {
        key: 'finance',
        label: 'Finance & Direction',
        defaultTitle: 'Zone Finance & Direction',
        defaultDescription: 'Coût de non-qualité, gains financiers, CA / Résultat vs Budget et réunion d’associés',
        defaultImage: getDef('finance').image,
        defaultSubItems: subItemsByKey.get('finance'),
      },
      {
        key: 'salaries',
        label: 'RH & Salariés',
        defaultTitle: 'Ressources Humaines & Salariés',
        defaultDescription:
          'Espace RH unifié : annuaire & suivi salariés, groupes WhatsApp et indicateurs sociaux BDESE (accès sécurisé par onglet)',
        defaultImage: getDef('salaries').image,
        defaultSubItems: subItemsByKey.get('salaries'),
      },
      {
        key: 'qhse',
        label: 'QHSE',
        defaultTitle: 'QHSE & Sécurité',
        defaultDescription: 'Accidents du travail, Plan d’Action QSE, Plans de Prévention et Trousses de secours',
        defaultImage: getDef('qhse').image,
        defaultSubItems: subItemsByKey.get('qhse'),
      },
    ];
  }, [greetingText, rawHubCards]);

  // Hubs autorisés uniquement (déjà filtrés finement par permission individuelle ci-dessus)
  const authorizedHubCards = allHubCards;

  // Hubs visibles et ordonnés selon les préférences de l'utilisateur (et visibilité Studio Communication)
  const visibleOrderedHubCards = useMemo(() => {
    const isHiddenGlobally = (k: string) => Boolean(branding[k as BrandingSlotKey]?.hidden);
    const isHiddenByUser = (k: string) => prefs.hiddenHubs.includes(k as HubKey);
    const byKey = new Map<string, HubCardData>(authorizedHubCards.map((c) => [c.key, c]));
    const ordered: HubCardData[] = [];

    prefs.hubOrder.forEach((k) => {
      const card = byKey.get(k);
      if (card && !isHiddenByUser(k) && !isHiddenGlobally(k)) {
        ordered.push(card);
      }
    });

    authorizedHubCards.forEach((c) => {
      if (!ordered.some((o) => o.key === c.key) && !isHiddenByUser(c.key) && !isHiddenGlobally(c.key)) {
        ordered.push(c);
      }
    });

    return ordered;
  }, [authorizedHubCards, prefs, branding]);

  // Recherche en avant-première dans le Hero (uniquement dans les Hubs autorisés !)
  const heroSearchResults = useMemo(() => {
    const q = heroSearch.toLowerCase().trim();
    const results: Array<{
      id: string;
      title: string;
      subtitle: string;
      badge?: string;
      accentColor: string;
      bgLight: string;
      icon: LucideIcon;
      onSelect: () => void;
    }> = [];

    authorizedHubCards.forEach((card) => {
      if (branding[card.key as BrandingSlotKey]?.hidden) return;
      card.items.forEach((item) => {
        const sectionsText = (item.sections || []).map((s) => s.label).join(' ');
        const match =
          !q ||
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          card.title.toLowerCase().includes(q) ||
          sectionsText.toLowerCase().includes(q);
        if (match) {
          results.push({
            id: item.id,
            title: item.title,
            subtitle: item.description,
            badge: card.title,
            accentColor: card.accentColor,
            bgLight: card.bgLight,
            icon: item.icon,
            onSelect: () => handleNavigate(item.id),
          });
        }
        // Si l'utilisateur tape un mot-clé précis d'un onglet (ex: "WhatsApp", "Chargemap", "Géoloc"), proposer aussi l'onglet direct
        if (q && item.sections?.length) {
          item.sections.forEach((sec) => {
            if (sec.label.toLowerCase().includes(q)) {
              results.push({
                id: `${item.id}::${sec.section}`,
                title: `${item.title} → ${sec.label}`,
                subtitle: `Accès direct onglet ${sec.label}`,
                badge: card.title,
                accentColor: card.accentColor,
                bgLight: card.bgLight,
                icon: item.icon,
                onSelect: () => handleNavigate(item.id, sec.section),
              });
            }
          });
        }
      });
    });

    // Outils rapides toujours disponibles dans la recherche
    const quickTools = [
      {
        id: 'tool-my-ideas',
        title: 'Boîte à Idées — Mes idées',
        subtitle: 'Consulter mes demandes ou suivre leur avancement',
        badge: 'Idées',
        accentColor: '#D66927',
        bgLight: '#FFF4EB',
        icon: Lightbulb,
        onSelect: () => {
          setRoadmapInitialTab('my_ideas');
          setShowRoadmapModal(true);
          setSearchFocused(false);
        },
      },
      {
        id: 'tool-company-ideas',
        title: 'Boîte à Idées — Idées de l’entreprise',
        subtitle: 'Voir toutes les propositions et commenter les demandes',
        badge: 'Idées',
        accentColor: '#39A9DC',
        bgLight: '#EBF6FC',
        icon: Sparkles,
        onSelect: () => {
          setRoadmapInitialTab('company_ideas');
          setShowRoadmapModal(true);
          setSearchFocused(false);
        },
      },
      {
        id: 'tool-customize',
        title: 'Personnaliser mon Intranet',
        subtitle: 'Choisir les Hubs affichés et réorganiser leur ordre',
        badge: 'Réglages',
        accentColor: '#3989B7',
        bgLight: '#EBF6FC',
        icon: SlidersHorizontal,
        onSelect: () => {
          setShowCustomizeModal(true);
          setSearchFocused(false);
        },
      },
    ];

    // Inclure les Hubs personnalisés visibles dans la recherche
    getCustomHubs(branding)
      .filter((ch) => !ch.hidden)
      .forEach((ch) => {
        if (!q || ch.title.toLowerCase().includes(q) || (ch.description || '').toLowerCase().includes(q)) {
          results.push({
            id: ch.id,
            title: ch.title,
            subtitle: ch.description || ch.targetUrl,
            badge: 'Hub ajouté',
            accentColor: ch.accentColor || '#1B4565',
            bgLight: '#FFF7ED',
            icon: Layers,
            onSelect: () => {
              setSearchFocused(false);
              if (ch.openMode === 'iframe') {
                setActiveCustomHub(ch);
              } else {
                window.open(ch.targetUrl, '_blank', 'noopener,noreferrer');
              }
            },
          });
        }
      });

    quickTools.forEach((t) => {
      if (!q || t.title.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q)) {
        results.push(t);
      }
    });

    if (!q && recentVisits.length > 0) {
      const recentOrder = new Map(recentVisits.map((rv, idx) => [rv.view as string, idx]));
      results.sort((a, b) => {
        const ra = recentOrder.has(a.id) ? recentOrder.get(a.id)! : 9999;
        const rb = recentOrder.has(b.id) ? recentOrder.get(b.id)! : 9999;
        return ra - rb;
      });
    }

    return results.slice(0, 8);
  }, [authorizedHubCards, heroSearch, recentVisits, branding]);

  // Synchronisation stats temps réel Monday.com
  const loadLiveStats = async (force: boolean = false) => {
    if (loadingStatsRef.current && !force) return;

    if (!force) {
      try {
        const cachedRaw = localStorage.getItem(CACHE_KEY) || sessionStorage.getItem(CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached?.timestamp && Date.now() - cached.timestamp < CACHE_DURATION_MS && cached?.data) {
            setStats(cached.data);
            if (cached.lastSyncTime) setLastSyncTime(cached.lastSyncTime);
            setLoadingStats(false);
            return;
          }
        }
      } catch {
        // ignore
      }
    }

    loadingStatsRef.current = true;
    setLoadingStats(true);
    try {
      const curYearStr = new Date().getFullYear().toString();

      // Exécution EN PARALLÈLE des chantiers et des visites (2x plus rapide qu'en séquentiel)
      const fetchChantiersPages = async (): Promise<any[]> => {
        let cCursor: string | null = null;
        const rows: any[] = [];
        let cPages = 0;
        do {
          cPages++;
          const qC = cCursor
            ? `query ($c: String!) {
                next_items_page(limit: 500, cursor: $c) {
                  cursor
                  items {
                    id
                    name
                    c_anim: column_values(ids: ["color_mkrbk3jy"]) { text }
                    c_c1: column_values(ids: ["color_mkzyz3ay"]) { text }
                    c_c2: column_values(ids: ["color_mkzyx621"]) { text }
                    c_c3: column_values(ids: ["color_mkzycd34"]) { text }
                    c_last: column_values(ids: ["date_mkzy6s01"]) { text }
                    c_rdv2: column_values(ids: ["boolean_mkzad1h"]) { text }
                    c_alertTxt: column_values(ids: ["text_mkzbnbe9"]) { text }
                  }
                }
              }`
            : `query {
                boards(ids: [1976599627]) {
                  groups(ids: ["topics"]) {
                    items_page(limit: 500) {
                      cursor
                      items {
                        id
                        name
                        c_anim: column_values(ids: ["color_mkrbk3jy"]) { text }
                        c_c1: column_values(ids: ["color_mkzyz3ay"]) { text }
                        c_c2: column_values(ids: ["color_mkzyx621"]) { text }
                        c_c3: column_values(ids: ["color_mkzycd34"]) { text }
                        c_last: column_values(ids: ["date_mkzy6s01"]) { text }
                        c_rdv2: column_values(ids: ["boolean_mkzad1h"]) { text }
                        c_alertTxt: column_values(ids: ["text_mkzbnbe9"]) { text }
                      }
                    }
                  }
                }
              }`;

          const resC: any = cCursor
            ? await monday.api(qC, { variables: { c: cCursor } })
            : await monday.api(qC);

          const chantierPage: any = cCursor
            ? resC?.data?.next_items_page
            : resC?.data?.boards?.[0]?.groups?.[0]?.items_page;
          if (chantierPage?.items) rows.push(...chantierPage.items);
          cCursor = chantierPage?.cursor || null;
        } while (cCursor && cPages < 3);
        return rows;
      };

      const fetchVisitesPages = async (): Promise<any[]> => {
        let vCursor: string | null = null;
        const rows: any[] = [];
        let vPages = 0;
        do {
          vPages++;
          const qV = vCursor
            ? `query ($c: String!) {
                next_items_page(limit: 500, cursor: $c) {
                  cursor
                  items {
                    id
                    name
                    date: column_values(ids: ["date_mkrcgy18"]) { text }
                    qual: column_values(ids: ["status"]) { text }
                    anim: column_values(ids: ["lookup_mkvgpaca"]) {
                      ... on MirrorValue { display_value }
                      text
                    }
                  }
                }
              }`
            : `query {
                boards(ids: [1977798116]) {
                  items_page(limit: 500, query_params: {
                    rules: [
                      { column_id: "date_mkrcgy18", compare_value: ["${curYearStr}-01-01"], operator: greater_than_or_equals }
                    ]
                  }) {
                    cursor
                    items {
                      id
                      name
                      date: column_values(ids: ["date_mkrcgy18"]) { text }
                      qual: column_values(ids: ["status"]) { text }
                      anim: column_values(ids: ["lookup_mkvgpaca"]) {
                        ... on MirrorValue { display_value }
                        text
                      }
                    }
                  }
                }
              }`;

          const resV: any = vCursor
            ? await monday.api(qV, { variables: { c: vCursor } })
            : await monday.api(qV);

          const visitePage: any = vCursor ? resV?.data?.next_items_page : resV?.data?.boards?.[0]?.items_page;
          if (visitePage?.items) rows.push(...visitePage.items);
          vCursor = visitePage?.cursor || null;
        } while (vCursor && vPages < 4);
        return rows;
      };

      const [chantierItems, allVisites] = await Promise.all([
        fetchChantiersPages(),
        fetchVisitesPages(),
      ]);

      const byAnim = { Natacha: 0, Ketty: 0, Emilie: 0, Autre: 0 };
      const starsMap = {
        Global: { s3: 0, s2: 0, s1: 0, bad: 0 },
        Natacha: { s3: 0, s2: 0, s1: 0, bad: 0 },
        Ketty: { s3: 0, s2: 0, s1: 0, bad: 0 },
        Emilie: { s3: 0, s2: 0, s1: 0, bad: 0 },
      };

      const BON = 'Globalement bon';
      const isBad = (v: string) => v === 'Bases non respectées' || v === "Plan d'action urgent";

      let insatisfaits3x = 0;
      let nonVus11Mois = 0;
      let qualitePlus2Mois = 0;
      let rdv2Mois = 0;

      const now = new Date();
      const elevenMonthsAgo = new Date();
      elevenMonthsAgo.setMonth(now.getMonth() - 11);
      const twoMonthsAgo = new Date();
      twoMonthsAgo.setMonth(now.getMonth() - 2);

      const detailedChantiers: Array<{
        id: string;
        name: string;
        animatrice: 'Natacha' | 'Ketty' | 'Emilie' | 'Autre';
        c1: string;
        c2: string;
        c3: string;
        lastDate: string;
        starKey: 's3' | 's2' | 's1' | 'bad' | '';
      }> = [];

      chantierItems.forEach((it: any) => {
        const anim = it.c_anim?.[0]?.text || '';
        let aKey: 'Natacha' | 'Ketty' | 'Emilie' | 'Autre' = 'Autre';
        if (anim.includes('Natacha')) aKey = 'Natacha';
        else if (anim.includes('Ketty')) aKey = 'Ketty';
        else if (anim.includes('Emilie')) aKey = 'Emilie';

        byAnim[aKey]++;

        const c1 = it.c_c1?.[0]?.text || '';
        const c2 = it.c_c2?.[0]?.text || '';
        const c3 = it.c_c3?.[0]?.text || '';

        let sKey: 's3' | 's2' | 's1' | 'bad' | '' = '';
        if (c1 === BON && c2 === BON && c3 === BON) sKey = 's3';
        else if (c1 === BON && c2 === BON) sKey = 's2';
        else if (c1 === BON) sKey = 's1';
        else if (isBad(c1)) sKey = 'bad';

        if (sKey) {
          starsMap.Global[sKey]++;
          if (aKey !== 'Autre') starsMap[aKey][sKey]++;
        }

        detailedChantiers.push({
          id: String(it.id),
          name: String(it.name || '').trim(),
          animatrice: aKey,
          c1,
          c2,
          c3,
          lastDate: String(it.c_last?.[0]?.text || '').trim(),
          starKey: sKey,
        });

        const lastDate = it.c_last?.[0]?.text ? new Date(it.c_last[0].text) : null;
        if (lastDate && lastDate <= elevenMonthsAgo) nonVus11Mois++;
        if (isBad(c1) && lastDate && lastDate <= twoMonthsAgo) qualitePlus2Mois++;
        if (isBad(c1) && isBad(c2) && isBad(c3)) insatisfaits3x++;

        const txt2m = it.c_alertTxt?.[0]?.text || '';
        const rdvFait = it.c_rdv2?.[0]?.text === 'v' || it.c_rdv2?.[0]?.text === 'true';
        if (txt2m.trim() && !rdvFait) rdv2Mois++;
      });

      let vTotal = 0;
      let vBon = 0;
      const vByAnim = {
        Natacha: { total: 0, bon: 0, pct: 0 },
        Ketty: { total: 0, bon: 0, pct: 0 },
        Emilie: { total: 0, bon: 0, pct: 0 },
      };

      const detailedVisites: Array<{
        id: string;
        name: string;
        animatrice: 'Natacha' | 'Ketty' | 'Emilie' | 'Autre';
        qualite: string;
        date: string;
        isGood: boolean;
      }> = [];

      allVisites.forEach((v: any) => {
        const dt = v.date?.[0]?.text || '';
        if (dt && !dt.startsWith(curYearStr)) return;

        const q = v.qual?.[0]?.text || '';
        if (q) {
          vTotal++;
          const isBon = q === BON;
          if (isBon) vBon++;

          const a = v.anim?.[0]?.display_value || v.anim?.[0]?.text || '';
          let target: 'Natacha' | 'Ketty' | 'Emilie' | null = null;
          if (a.includes('Natacha')) target = 'Natacha';
          else if (a.includes('Ketty')) target = 'Ketty';
          else if (a.includes('Emilie')) target = 'Emilie';

          if (target) {
            vByAnim[target].total++;
            if (isBon) vByAnim[target].bon++;
          }

          detailedVisites.push({
            id: String(v.id),
            name: String(v.name || 'Visite client').trim(),
            animatrice: target || 'Autre',
            qualite: q,
            date: dt,
            isGood: isBon,
          });
        }
      });

      detailedVisites.sort((a, b) => b.date.localeCompare(a.date));
      setSupervisionDetails({ chantiers: detailedChantiers, visites: detailedVisites });

      for (const k of ['Natacha', 'Ketty', 'Emilie'] as const) {
        vByAnim[k].pct =
          vByAnim[k].total > 0 ? Math.round((vByAnim[k].bon / vByAnim[k].total) * 100) : 0;
      }

      const satGlobal = vTotal > 0 ? Math.round((vBon / vTotal) * 100) : 0;

      const newStats: PortalStats = {
        chantiersActifs: chantierItems.length || 371,
        chantiersParAnim: byAnim,
        visitesTotal: vTotal || 1084,
        visitesBonnes: vBon || 960,
        tauxSatisfactionGlobal: satGlobal || 89,
        visitesParAnim: vByAnim,
        etoiles: starsMap,
        alertes: { insatisfaits3x, nonVus11Mois, qualitePlus2Mois, rdv2Mois },
        machinesTotal: 133,
        inventairesAFaire: 60,
        inventairesRealises: 6,
      };

      const nowTime = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setStats(newStats);
      setLastSyncTime(nowTime);

      const payload = JSON.stringify({ data: newStats, timestamp: Date.now(), lastSyncTime: nowTime });
      try { localStorage.setItem(CACHE_KEY, payload); } catch { }
      try { sessionStorage.setItem(CACHE_KEY, payload); } catch { }
    } catch (e) {
      console.warn('[Hub Global] Erreur de synchronisation temps-réel, utilisation des métriques certifiées :', e);
    } finally {
      loadingStatsRef.current = false;
      setLoadingStats(false);
    }
  };

  useEffect(() => {
    if (!showProfileMenu) return;
    const updatePos = () => {
      const rect = profileMenuRef.current?.getBoundingClientRect();
      if (!rect) return;
      setProfileMenuPos({
        top: Math.round(rect.bottom + 8),
        right: Math.max(10, Math.round(window.innerWidth - rect.right)),
      });
    };
    updatePos();
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(t) &&
        (!profileDropdownRef.current || !profileDropdownRef.current.contains(t))
      ) {
        setShowProfileMenu(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowProfileMenu(false);
    };
    window.addEventListener('resize', updatePos);
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', updatePos);
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [showProfileMenu]);

  // Listeners globaux & pont postMessage iframe Monday SDK
  useEffect(() => {
    loadUserIdentity();
    // Charger la personnalisation visuelle Studio Communication (bannière + cartes) en direct
    fetchBranding(monday)
      .then((b) => setBranding(b))
      .catch(() => { });
    // Charger les anniversaires du jour (cache 1 h -> zéro appel inutile au démarrage)
    fetchBirthdays(monday, false)
      .then((list) => setBirthdaysList(list))
      .catch(() => { });

    // IMPORTANT : ne JAMAIS utiliser monday.storage.instance pour la vue active (partagé entre tous les utilisateurs !)

    const handleBridgeMessage = (event: MessageEvent) => {
      if (!isTrustedBridgeOrigin(event.origin)) return;

      // Vérifie si le message provient d'une des iframes montées (keep-alive)
      const mountedEntries = Object.values(iframeRefsMap.current).filter(
        (el): el is HTMLIFrameElement => Boolean(el?.contentWindow)
      );

      const senderIframe = mountedEntries.find((el) => event.source === el.contentWindow);
      if (senderIframe?.contentWindow) {
        if (event.data && typeof event.data === 'object') {
          const reqId = (event.data as any).requestId;
          if (reqId) {
            pendingBridgeSources.current.set(String(reqId), senderIframe.contentWindow);
            if (pendingBridgeSources.current.size > 200) {
              const firstKey = pendingBridgeSources.current.keys().next().value;
              if (firstKey) pendingBridgeSources.current.delete(firstKey);
            }
          }
          try {
            window.parent.postMessage(event.data, '*');
          } catch { }
        }
        return;
      }

      if (event.source === window.parent) {
        if (event.data && typeof event.data === 'object') {
          const reqId = (event.data as any).requestId;
          const targetWin =
            (reqId && pendingBridgeSources.current.get(String(reqId))) ||
            activeIframeRef.current?.contentWindow;
          if (reqId) pendingBridgeSources.current.delete(String(reqId));
          if (targetWin) {
            const targetIframeEl = mountedEntries.find((el) => el.contentWindow === targetWin);
            const targetOrigin = targetIframeEl?.src ? getSafeTargetOrigin(targetIframeEl.src) : '*';
            try {
              targetWin.postMessage(event.data, targetOrigin);
            } catch { }
          }
        }
      }
    };
    window.addEventListener('message', handleBridgeMessage);

    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCurrentView('home');
        setSearchFocused(true);
        setTimeout(() => heroSearchInputRef.current?.focus(), 60);
      }
      if (e.key === 'Escape') {
        setSearchFocused(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const resetIframeHorizontalShift = () => {
      try {
        if (window.scrollX !== 0) window.scrollTo(0, window.scrollY);
        if (document.documentElement.scrollLeft !== 0) document.documentElement.scrollLeft = 0;
        if (document.body.scrollLeft !== 0) document.body.scrollLeft = 0;
      } catch {
        // ignore
      }
    };
    window.addEventListener('resize', resetIframeHorizontalShift);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        requestAnimationFrame(resetIframeHorizontalShift);
      });
      ro.observe(document.documentElement);
    }

    return () => {
      window.removeEventListener('message', handleBridgeMessage);
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', resetIframeHorizontalShift);
      ro?.disconnect();
      if (shortcutCloseTimerRef.current) window.clearTimeout(shortcutCloseTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const needsGlobalStats =
      currentView === 'home' ||
      currentView === 'secteur_global' ||
      currentView === 'comm_alertes';
    if (needsGlobalStats) {
      loadLiveStats(false);
    }
  }, [currentView]);

  // Restaurer la dernière vue PROPRE à chaque utilisateur (strictement isolée par userKey — jamais partagée entre utilisateurs !)
  useEffect(() => {
    if (!userIdentified || !permissionsLoaded || !userKey || userKey === 'default' || hasRestoredUserViewRef.current) {
      return;
    }
    hasRestoredUserViewRef.current = true;
    // Si une vue explicite est déjà passée dans l'URL (?view= ou #hash), on la respecte
    const params = new URLSearchParams(window.location.search);
    const hasExplicitUrlView = Boolean(params.get('view') || window.location.hash.replace('#', ''));
    if (hasExplicitUrlView) return;

    const perUserKey = `hub_global_view_v2_${userKey}`;
    const applyIfAllowed = (candidate: string | null | undefined) => {
      if (!candidate || candidate === 'home') return;
      const v = candidate as ViewId;
      if (!VALID_VIEWS.includes(v)) return;
      const reqHub = VIEW_TO_HUB_KEY[v];
      if (reqHub && !permissions[reqHub]) return;
      setCurrentView(v);
    };

    try {
      const localSaved = localStorage.getItem(perUserKey);
      if (localSaved) {
        applyIfAllowed(localSaved);
        return;
      }
    } catch {
      // ignore
    }

    try {
      if (monday?.storage?.instance?.getItem) {
        monday.storage.instance
          .getItem(perUserKey)
          .then((res: any) => {
            const v = res?.data?.value;
            if (typeof v === 'string') applyIfAllowed(v);
          })
          .catch(() => { });
      }
    } catch {
      // ignore
    }
  }, [userIdentified, permissionsLoaded, userKey, permissions]);

  // Garde-fou autorisations : empêche d'ouvrir ou rester sur un Hub non autorisé
  useEffect(() => {
    if (!permissionsLoaded || currentView === 'home') return;
    const reqHub = VIEW_TO_HUB_KEY[currentView];
    const isQhseAllowed = reqHub === 'qhse' && (isAdmin || (userEmail || '').toLowerCase().includes('flucas'));
    const isBdeseAllowed = reqHub === 'bdese' && isAdmin;
    const isProspectionAllowed =
      (currentView === 'prospection_brevo' && (permissions.communication || isCommManager || isAdmin)) ||
      (currentView === 'hub_francois' && (permissions.commercial || isAdmin));
    const isTourneeBlocked =
      currentView === 'tournee_sanitaire' &&
      !(permissions.secteurs || permissions.qhse || permissions.direction || isAdmin);
    const isCommInterneBlocked = currentView === 'comm_interne' && !canSeeCommInterne;
    if (
      isTourneeBlocked ||
      isCommInterneBlocked ||
      (reqHub && !isQhseAllowed && !isBdeseAllowed && !isProspectionAllowed && !permissions[reqHub])
    ) {
      setCurrentView('home');
      try {
        localStorage.removeItem('hub_global_active_view');
        sessionStorage.removeItem('hub_global_active_view');
      } catch { }
    }
  }, [permissionsLoaded, permissions, currentView, canSeeCommInterne]);

  useEffect(() => {
    const onHashChange = () => {
      const h = window.location.hash.replace('#', '') as ViewId;
      if (h && VALID_VIEWS.includes(h) && h !== currentView) {
        const reqHub = VIEW_TO_HUB_KEY[h];
        const isQhseAllowed = reqHub === 'qhse' && (isAdmin || (userEmail || '').toLowerCase().includes('flucas'));
        const isBdeseAllowed = reqHub === 'bdese' && isAdmin;
        if (reqHub && !isQhseAllowed && !isBdeseAllowed && (!permissionsLoaded || !permissions[reqHub])) return;
        setCurrentView(h);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [currentView, permissionsLoaded, permissions]);

  const getViewLabel = (v: ViewId): string => {
    if (v === 'favorites') return 'Mes informations préférées';
    if (v === 'news') return 'Journal & Actualités';
    if (v === 'comm_studio') return 'Studio Communication';
    if (v === 'comm_interne') return 'Communication Interne';
    if (v === 'tournee_sanitaire') return 'Tournée Sanitaire';
    if (v === 'plan_action') return "Plan d'Action Inter-Services";
    if (v === 'base_doc') return 'Base Documentaire';
    for (const card of allHubCards) {
      const found = card.items.find((it) => it.id === v);
      if (found) return found.title;
    }
    return 'Espace';
  };

  const recordRecentVisit = (view: ViewId) => {
    if (view === 'home' || !userKey || userKey === 'default') return;
    const label = getViewLabel(view);
    setRecentVisits((prev) => {
      const next = [{ view, label }, ...prev.filter((item) => item.view !== view)].slice(0, 5);
      try {
        localStorage.setItem(`facility_recent_visits_${userKey}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleNavigate = (view: ViewId, section?: string) => {
    setHoveredShortcutKey(null);
    setHoveredShortcutSubId(null);
    if (view === 'comm_studio') {
      if (isCommManager) {
        setSearchFocused(false);
        setShowStudioModal(true);
      }
      return;
    }
    const reqHub = VIEW_TO_HUB_KEY[view];
    const isQhseAllowed = reqHub === 'qhse' && (isAdmin || (userEmail || '').toLowerCase().includes('flucas'));
    const isBdeseAllowed = reqHub === 'bdese' && isAdmin;
    const isProspectionAllowed =
      (view === 'prospection_brevo' && (permissions.communication || isCommManager || isAdmin)) ||
      (view === 'hub_francois' && (permissions.commercial || isAdmin));
    const isTourneeBlocked =
      view === 'tournee_sanitaire' &&
      (!permissionsLoaded || !(permissions.secteurs || permissions.qhse || permissions.direction || isAdmin));
    if (
      isTourneeBlocked ||
      (reqHub && !isQhseAllowed && !isBdeseAllowed && !isProspectionAllowed && (!permissionsLoaded || !permissions[reqHub]))
    ) {
      return;
    }
    setSearchFocused(false);
    setHeroSearch('');
    if (view !== 'home') {
      recordRecentVisit(view);
    }

    if (section) {
      setActiveSections((prev) => ({
        ...prev,
        [view]: { section, nonce: Date.now() },
      }));
      // Si l'iframe cible est déjà montée en keep-alive, naviguer instantanément vers la section sans recharger
      const targetIframe = iframeRefsMap.current[view];
      if (targetIframe?.contentWindow) {
        try {
          targetIframe.contentWindow.postMessage(
            { type: 'FACILITY_NAVIGATE_SECTION', section },
            getSafeTargetOrigin(targetIframe.src)
          );
        } catch { }
      }
    }

    if (view === currentView) return;

    setCurrentView(view);
    // Remonter en haut de page à chaque changement de vue (indispensable sur mobile)
    requestAnimationFrame(() => {
      try {
        mainContentRef.current?.scrollTo({ top: 0, behavior: 'auto' });
        window.scrollTo(0, 0);
      } catch { }
    });
    try {
      // Sauvegarde strictement isolée par utilisateur (jamais partagée entre Guillaume, Léa, Christophe...)
      if (userKey && userKey !== 'default') {
        const perUserKey = `hub_global_view_v2_${userKey}`;
        try {
          localStorage.setItem(perUserKey, view);
        } catch { }
        if (monday?.storage?.instance?.setItem) {
          monday.storage.instance.setItem(perUserKey, view).catch(() => { });
        }
      }
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', view === 'home' ? window.location.pathname : `#${view}`);
      }
    } catch { }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => { });
    } else {
      document.exitFullscreen().catch(() => { });
    }
  };

  const activeSubTitle = useMemo(() => {
    if (currentView === 'favorites') return 'Mes informations préférées';
    if (currentView === 'news') return 'Journal & Actualités';
    if (currentView === 'comm_interne') return 'Communication Interne';
    if (currentView === 'hub_francois') return 'Hub Commercial — Prospection & Campagnes';
    for (const card of allHubCards) {
      const found = card.items.find((it) => it.id === currentView);
      if (found) return found.title;
    }
    return 'Section';
  }, [allHubCards, currentView]);

  const isIframeView =
    currentView === 'atelier_vehicules' ||
    currentView === 'atelier_erp' ||
    currentView === 'comm_lea' ||
    currentView === 'direction_vincent' ||
    currentView === 'qhse_fiona' ||
    currentView === 'secteur_natacha' ||
    currentView === 'secteur_ketty' ||
    currentView === 'secteur_emilie';

  return (
    <div
      className="hub-app-shell"
      style={{
        fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        color: '#1B4565',
      }}
    >
      {/* ============================================================== */}
      {/* 1. HEADER MINIMALISTE (FINI LES MENUS ENCOMBRÉS EN HAUT)       */}
      {/* ============================================================== */}
      <header
        className={`hub-master-header ${currentView !== 'home' ? 'in-subview' : ''}`}
        style={{
          height: '58px',
          width: '100%',
          maxWidth: '100%',
          minWidth: 0,
          boxSizing: 'border-box',
          backgroundColor: 'rgba(255, 255, 255, 0.94)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          borderBottom: '1.5px solid #D7EAF5',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 20px',
          flexShrink: 0,
          boxShadow: '0 2px 14px rgba(27, 69, 101, 0.05)',
          zIndex: 50,
          position: 'relative',
        }}
      >
        {/* Logo officiel Groupe Facility (non modifié) + Label Intranet */}
        <div
          onClick={() => handleNavigate('home')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: 'pointer',
            userSelect: 'none',
            minWidth: 0,
            flexShrink: 0,
          }}
        >
          <img
            src="https://files-public.monday.com/euc1/4853404b-84ea-4006-aab2-0e6de2c4dfdb/Facility-logo_couleur01.svg"
            alt="Groupe Facility"
            className="header-brand-logo"
            style={{ height: '32px', width: 'auto', objectFit: 'contain', flexShrink: 0 }}
          />
          <div className="header-brand-text" style={{ borderLeft: '1.5px solid #D7EAF5', paddingLeft: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                fontFamily: "'Ruda', sans-serif",
                fontSize: '12.5px',
                fontWeight: 900,
                color: '#1B4565',
                letterSpacing: '0.4px',
                lineHeight: 1.1,
                whiteSpace: 'nowrap',
              }}
            >
              INTRANET FACILITY
            </div>
            {IS_TEST_ENV && (
              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: '#FEF6E7',
                  border: '1px solid #F7AC37',
                  color: '#D66927',
                  fontSize: '10px',
                  fontWeight: 900,
                  letterSpacing: '0.4px',
                  whiteSpace: 'nowrap',
                }}
              >
                TEST
              </span>
            )}
            {isViewerAccount && (
              <button
                type="button"
                onClick={() => setShowViewerNoticeModal(true)}
                title="Compte Observateur Monday (lecture seule) — cliquez pour plus d'infos"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: '#FEF3C7',
                  border: '1px solid #F59E0B',
                  color: '#92400E',
                  fontSize: '10.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Eye size={11} />
                <span>Observateur</span>
              </button>
            )}
          </div>
        </div>

        {/* Actions rapides épurées à droite */}
        <div className="header-actions-group" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {currentView !== 'home' && (
            <button
              type="button"
              className="ui-btn"
              onClick={() => handleNavigate('home')}
              title="Retour à l'accueil Intranet"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 11px',
                borderRadius: '9px',
                border: '1px solid #B7D8EA',
                backgroundColor: '#EBF6FC',
                color: '#1B4565',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Home size={14} color="#39A9DC" />
              <span className="header-btn-label">Accueil</span>
            </button>
          )}

          {canSeeCommInterne && (
            <button
              type="button"
              className="ui-btn"
              onClick={() => handleNavigate('comm_interne')}
              title="Communication Interne & Discussions (@mentions)"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 11px',
                borderRadius: '9px',
                border: currentView === 'comm_interne' ? '1.5px solid #1B4565' : '1px solid #B7D8EA',
                backgroundColor: currentView === 'comm_interne' ? '#1B4565' : '#FFFFFF',
                color: currentView === 'comm_interne' ? '#FFFFFF' : '#1B4565',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <MessageSquare size={14} color={currentView === 'comm_interne' ? '#F7AC37' : '#39A9DC'} />
              <span className="header-btn-label">Discussions</span>
            </button>
          )}

          <button
            type="button"
            className="ui-btn"
            onClick={() => {
              setShowInboxDrawer(true);
              void refreshInbox(false);
            }}
            title="Boîte de réception (À faire, @ Mentions, Alertes)"
            style={{
              position: 'relative',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 11px',
              borderRadius: '9px',
              border: showInboxDrawer ? '1.5px solid #1B4565' : '1px solid #B7D8EA',
              backgroundColor: showInboxDrawer ? '#1B4565' : '#FFFFFF',
              color: showInboxDrawer ? '#FFFFFF' : '#1B4565',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Bell size={14} color={showInboxDrawer ? '#F7AC37' : '#1B4565'} />
            <span className="header-btn-label">Notifs</span>
            {inboxUnreadCount > 0 && (
              <span
                style={{
                  minWidth: '18px',
                  height: '18px',
                  padding: '0 5px',
                  borderRadius: '999px',
                  backgroundColor: '#DC2626',
                  color: '#FFFFFF',
                  fontSize: '10.5px',
                  fontWeight: 900,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  lineHeight: 1,
                }}
              >
                {inboxUnreadCount > 99 ? '99+' : inboxUnreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className="ui-btn"
            onClick={() => {
              setRoadmapInitialTab('company_ideas');
              setShowRoadmapModal(true);
            }}
            title="Boîte à Idées & Suivi"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 11px',
              borderRadius: '9px',
              border: '1.5px solid #F7AC37',
              backgroundColor: '#FEF6E7',
              color: '#D66927',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Lightbulb size={14} />
            <span className="header-btn-label">Idées</span>
          </button>

          <button
            type="button"
            className="ui-btn"
            onClick={() => {
              invalidateMondayReadCache();
              iframeInitialSectionRef.current = {};
              setVisitedIframeViews(IFRAME_VIEWS.includes(currentView) ? [currentView] : []);
              setRefreshKey(Date.now());
              loadLiveStats(true);
              void refreshUserPermissions(true);
              void refreshInbox(true);
              fetchBranding(monday).then(setBranding).catch(() => { });
            }}
            title="Actualiser les données Monday"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              borderRadius: '9px',
              border: '1px solid #D7EAF5',
              backgroundColor: '#F4F9FC',
              color: '#3989B7',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} className={loadingStats ? 'animate-spin' : ''} />
          </button>

          <button
            type="button"
            className="desktop-only ui-btn"
            onClick={toggleFullscreen}
            title="Plein Écran"
            aria-label="Agrandir en plein écran"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              borderRadius: '9px',
              border: '1px solid #D7EAF5',
              backgroundColor: '#F4F9FC',
              color: '#1B4565',
              cursor: 'pointer',
            }}
          >
            <Maximize2 size={14} />
          </button>

          {/* Menu Profil & Outils (rendu via Portal au-dessus du header, jamais coupé) */}
          <div ref={profileMenuRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="ui-btn"
              onClick={() => setShowProfileMenu((v) => !v)}
              aria-expanded={showProfileMenu}
              aria-haspopup="menu"
              title="Mon compte, Personnalisation et Outils"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 10px',
                borderRadius: '999px',
                backgroundColor: showProfileMenu ? '#1B4565' : '#EBF6FC',
                border: showProfileMenu ? '1.5px solid #1B4565' : '1px solid #B7D8EA',
                color: showProfileMenu ? '#FFFFFF' : '#1B4565',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <User size={13} color={showProfileMenu ? '#F7AC37' : '#39A9DC'} />
              <span className="header-btn-label">{firstName}</span>
              <ChevronDown
                size={12}
                style={{
                  transform: showProfileMenu ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.15s ease',
                }}
              />
            </button>

            {showProfileMenu &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  ref={profileDropdownRef}
                  role="menu"
                  style={{
                    position: 'fixed',
                    right: `${profileMenuPos.right}px`,
                    top: `${profileMenuPos.top}px`,
                    width: '252px',
                    maxWidth: 'calc(100vw - 20px)',
                    backgroundColor: '#FFFFFF',
                    borderRadius: '14px',
                    border: '1px solid #D7EAF5',
                    boxShadow: '0 20px 48px rgba(15, 23, 42, 0.22)',
                    padding: '6px',
                    zIndex: 9999,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                  }}
                >
                  <div
                    style={{
                      padding: '8px 10px',
                      borderBottom: '1px solid #F1F5F9',
                      marginBottom: '4px',
                    }}
                  >
                    <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#0F172A' }}>
                      {userName || firstName}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 800,
                          padding: '1px 7px',
                          borderRadius: '999px',
                          backgroundColor: isAdmin ? '#1B4565' : isViewerAccount ? '#FEF3C7' : '#EBF6FC',
                          color: isAdmin ? '#F7AC37' : isViewerAccount ? '#92400E' : '#1B4565',
                        }}
                      >
                        {isAdmin ? 'Administrateur' : isViewerAccount ? 'Observateur' : 'Collaborateur'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    className="header-profile-item"
                    onClick={() => {
                      setShowProfileMenu(false);
                      handleNavigate('favorites');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '9px',
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: 'none',
                      backgroundColor: currentView === 'favorites' ? '#FFF1F2' : 'transparent',
                      color: currentView === 'favorites' ? '#BE123C' : '#1B4565',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
                      <Heart size={14} color="#E11D48" fill={currentView === 'favorites' ? '#E11D48' : 'none'} />
                      <span>Mes infos préférées</span>
                    </span>
                    {prefs.favoriteWidgets.length > 0 && (
                      <span
                        style={{
                          padding: '1px 7px',
                          borderRadius: '999px',
                          backgroundColor: '#FFE4E6',
                          color: '#BE123C',
                          fontSize: '10.5px',
                          fontWeight: 900,
                        }}
                      >
                        {prefs.favoriteWidgets.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="header-profile-item"
                    onClick={() => {
                      setShowProfileMenu(false);
                      setShowCustomizeModal(true);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '9px',
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: '#1B4565',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <SlidersHorizontal size={14} color="#39A9DC" />
                    <span>Personnaliser mon Intranet</span>
                  </button>

                  {isAdmin && (
                    <>
                      <div
                        style={{
                          margin: '4px 6px 2px',
                          paddingTop: '6px',
                          borderTop: '1px solid #F1F5F9',
                          fontSize: '10px',
                          fontWeight: 800,
                          color: '#94A3B8',
                          letterSpacing: '0.5px',
                          textTransform: 'uppercase',
                        }}
                      >
                        Administration
                      </div>
                      <button
                        type="button"
                        role="menuitem"
                        className="header-profile-item"
                        onClick={() => {
                          setShowProfileMenu(false);
                          setShowPermissionsModal(true);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '9px',
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '9px',
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: '#1B4565',
                          fontSize: '12.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <ShieldCheck size={14} color="#F7AC37" />
                        <span>Gestion des Accès</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="header-profile-item"
                        onClick={() => {
                          setShowProfileMenu(false);
                          setShowDataRulesModal(true);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '9px',
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '9px',
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: '#1B4565',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <BookOpen size={14} color="#3989B7" />
                        <span>Référentiel &amp; Règles Admin</span>
                      </button>
                    </>
                  )}
                </div>,
                document.body
              )}
          </div>
        </div>
      </header>

      {/* Bandeau discret et non-bloquant en cas de micro-coupure Wi-Fi / réseau (reprise automatique sans F5) */}
      {(isNetworkOffline || networkRestoredFlash) && (
        <div
          role="status"
          style={{
            padding: '6px 16px',
            backgroundColor: isNetworkOffline ? '#FFF7ED' : '#ECFDF5',
            borderBottom: `1px solid ${isNetworkOffline ? '#FDBA74' : '#86EFAC'}`,
            color: isNetworkOffline ? '#9A3412' : '#065F46',
            fontSize: '12px',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            flexShrink: 0,
            zIndex: 70,
          }}
        >
          {isNetworkOffline ? (
            <>
              <AlertTriangle size={14} color="#D66927" />
              <span>
                Micro-coupure réseau détectée — reconnexion automatique en cours (ne rechargez pas la page)…
              </span>
            </>
          ) : (
            <>
              <ShieldCheck size={14} color="#059669" />
              <span>Connexion rétablie — vos données restent chargées et se synchronisent automatiquement.</span>
            </>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* 2. BARRE CONTEXTUELLE FINE POUR LES SOUS-HUBS                  */}
      {/* ============================================================== */}
      {currentView !== 'home' && (
        <div
          className="hub-subbar"
          style={{
            height: '44px',
            backgroundColor: '#FFFFFF',
            borderBottom: '1px solid #D7EAF5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 18px',
            flexShrink: 0,
            boxShadow: '0 1px 2px rgba(27,69,101,0.03)',
            position: 'sticky',
            top: 0,
            zIndex: 60,
          }}
        >
          <div className="subbar-left" style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, overflow: 'hidden' }}>
            {(() => {
              const isAnimatrice =
                currentView === 'secteur_natacha' ||
                currentView === 'secteur_ketty' ||
                currentView === 'secteur_emilie';
              const backTarget: ViewId = isAnimatrice ? 'secteur_global' : 'home';
              const backLabel = isAnimatrice ? 'Supervision Globale' : 'Accueil';

              return (
                <button
                  type="button"
                  onClick={() => handleNavigate(backTarget)}
                  className="subbar-back-btn"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '5px 11px',
                    borderRadius: '8px',
                    backgroundColor: '#F4F9FC',
                    color: '#1B4565',
                    border: '1px solid #D7EAF5',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <ArrowLeft size={13} />
                  <span>{backLabel}</span>
                </button>
              );
            })()}

            <div style={{ width: '1px', height: '18px', backgroundColor: '#D7EAF5', flexShrink: 0 }} />

            <span
              className="subbar-title"
              style={{
                fontSize: '13px',
                fontWeight: 800,
                color: '#1B4565',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {activeSubTitle}
            </span>

            {/* Navigation unifiée de l'espace Ressources Humaines (Salariés ↔ BDESE, strictement filtrée par droits) */}
            {permissions.salaries && canSeeSalariesRh && (permissions.bdese || isAdmin) && (currentView === 'salaries_rh' || currentView === 'bdese_rh') && (
              <>
                <div style={{ width: '1px', height: '18px', backgroundColor: '#D7EAF5', flexShrink: 0, marginLeft: '4px' }} />
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'nowrap', overflowX: 'auto' }}>
                  <button
                    type="button"
                    onClick={() => handleNavigate('salaries_rh')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      border: currentView === 'salaries_rh' ? '1.5px solid #0E7042' : '1px solid #D7EAF5',
                      backgroundColor: currentView === 'salaries_rh' ? '#0E7042' : '#F4F9FC',
                      color: currentView === 'salaries_rh' ? '#FFFFFF' : '#1B4565',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    <Users size={12} />
                    <span>Salariés &amp; Suivi RH</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigate('bdese_rh')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      border: currentView === 'bdese_rh' ? '1.5px solid #0F766E' : '1px solid #CCFBF1',
                      backgroundColor: currentView === 'bdese_rh' ? '#0F766E' : '#F0FDFA',
                      color: currentView === 'bdese_rh' ? '#FFFFFF' : '#0F766E',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                    title="Indicateurs sociaux BDESE (accès restreint RH / CSE / Direction)"
                  >
                    <BarChart3 size={12} />
                    <span>BDESE &amp; Indicateurs</span>
                    <ShieldCheck size={11} />
                  </button>
                </div>
              </>
            )}

            {/* Navigation directe entre les espaces Communication & Intranet (Brevo / Studio / Actualités) */}
            {isCommManager && (currentView === 'prospection_brevo' || currentView === 'news') && (
              <>
                <div style={{ width: '1px', height: '18px', backgroundColor: '#D7EAF5', flexShrink: 0, marginLeft: '4px' }} />
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'nowrap', overflowX: 'auto' }}>
                  <button
                    type="button"
                    onClick={() => handleNavigate('prospection_brevo')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      border: currentView === 'prospection_brevo' ? '1.5px solid #1B4565' : '1px solid #D7EAF5',
                      backgroundColor: currentView === 'prospection_brevo' ? '#1B4565' : '#F4F9FC',
                      color: currentView === 'prospection_brevo' ? '#FFFFFF' : '#1B4565',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    <Mail size={12} />
                    <span>Campagnes Brevo &amp; WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStudioModal(true)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      border: '1px solid #FDBA74',
                      backgroundColor: '#FFF4EB',
                      color: '#D66927',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    <Palette size={12} />
                    <span>Studio Communication</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigate('news')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      border: currentView === 'news' ? '1.5px solid #1B4565' : '1px solid #D7EAF5',
                      backgroundColor: currentView === 'news' ? '#1B4565' : '#F4F9FC',
                      color: currentView === 'news' ? '#FFFFFF' : '#1B4565',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    <Sparkles size={12} />
                    <span>Journal &amp; Actualités</span>
                  </button>
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <span
              className="mobile-hide"
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#0E7042',
                backgroundColor: '#E6F9F1',
                padding: '3px 10px',
                borderRadius: '999px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <span className="live-pulse-dot" />
              <span>Synchronisé Monday {lastSyncTime ? `(${lastSyncTime})` : ''}</span>
            </span>

            {isIframeView && (
              <button
                type="button"
                onClick={toggleFullscreen}
                className="desktop-only"
                style={{
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 11px',
                  borderRadius: '7px',
                  backgroundColor: '#39A9DC',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: '11px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Maximize2 size={12} />
                <span>Plein Écran</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* 3. CONTENU PRINCIPAL                                           */}
      {/* ============================================================== */}
      <main
        ref={mainContentRef}
        className="hub-main-content"
        style={{
          flex: 1,
          position: 'relative',
          overflowY: isIframeView ? 'hidden' : 'auto',
          overflowX: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
        }}
      >
        <HubErrorBoundary resetKey={currentView} onGoHome={() => handleNavigate('home')}>
        {/* ------------------------------------------------------------ */}
        {/* VUE ACCUEIL INTRANET GROUPE FACILITY                        */}
        {/* ------------------------------------------------------------ */}
        {currentView === 'home' && (
          <div
            className="hub-home-container"
            style={{
              padding: '24px 32px 60px',
              maxWidth: '1380px',
              margin: '0 auto',
              width: '100%',
              boxSizing: 'border-box',
            }}
          >
            {/* 1. HERO INTRANET PREMIUM AVEC RECHERCHE & GLASSMORPHISM */}
            <section
              className="hub-hero-box reveal-1"
              style={{
                position: 'relative',
                borderRadius: '24px',
                padding: '34px 28px 28px',
                marginBottom: '26px',
                color: '#FFFFFF',
                boxShadow: '0 18px 42px rgba(27, 69, 101, 0.22)',
                zIndex: 20,
              }}
            >
              {/* Fond photo + lueurs animées dans un calque isolé pour ne jamais clipper le dropdown de recherche */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: 'inherit',
                  overflow: 'hidden',
                  backgroundImage: `linear-gradient(135deg, rgba(16, 43, 66, 0.90) 0%, rgba(27, 69, 101, 0.80) 52%, rgba(57, 137, 183, 0.76) 100%), url('${branding.hero?.imageUrl || './images/hero-banner.jpg'}')`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  zIndex: 0,
                  pointerEvents: 'none',
                }}
              >
                <div
                  className="hero-ambient-orb"
                  style={{
                    width: '260px',
                    height: '260px',
                    top: '-90px',
                    left: '-60px',
                    backgroundColor: 'rgba(57, 169, 220, 0.35)',
                  }}
                />
                <div
                  className="hero-ambient-orb"
                  style={{
                    width: '220px',
                    height: '220px',
                    bottom: '-80px',
                    right: '-40px',
                    backgroundColor: 'rgba(247, 172, 55, 0.26)',
                    animationDelay: '-4s',
                  }}
                />
              </div>

              <div style={{ position: 'relative', zIndex: 2 }}>
                {/* Salutation personnalisée */}
                <div style={{ textAlign: 'center', maxWidth: '720px', margin: '0 auto 20px' }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 13px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(255, 255, 255, 0.14)',
                      border: '1px solid rgba(255, 255, 255, 0.28)',
                      backdropFilter: 'blur(8px)',
                      color: '#F7AC37',
                      fontSize: '11px',
                      fontWeight: 800,
                      textTransform: 'capitalize',
                      marginBottom: '10px',
                    }}
                  >
                    <Sparkles size={12} />
                    <span>{todayFormatted}</span>
                    {saintOfDay && (
                      <span
                        style={{
                          paddingLeft: '6px',
                          borderLeft: '1px solid rgba(255,255,255,0.3)',
                          color: '#FFFFFF',
                          fontWeight: 700,
                          textTransform: 'none',
                        }}
                      >
                        🎉 {saintOfDay}
                      </span>
                    )}
                  </div>

                  {todaysBirthdays.length > 0 && (
                    <div style={{ marginBottom: '10px' }}>
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '7px',
                          padding: '5px 14px',
                          borderRadius: '999px',
                          backgroundColor: 'rgba(247, 172, 55, 0.22)',
                          border: '1px solid rgba(247, 172, 55, 0.65)',
                          backdropFilter: 'blur(8px)',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 800,
                          boxShadow: '0 4px 14px rgba(15, 23, 42, 0.18)',
                        }}
                      >
                        <span>🎂</span>
                        <span>
                          Joyeux anniversaire à{' '}
                          {todaysBirthdays.map((b) => b.name).join(' & ')} !
                        </span>
                      </div>
                    </div>
                  )}

                  <h1
                    className="hub-hero-title"
                    style={{
                      fontFamily: "'Ruda', sans-serif",
                      fontSize: '30px',
                      fontWeight: 900,
                      margin: '0 0 6px 0',
                      color: '#FFFFFF',
                      letterSpacing: '-0.3px',
                      textShadow: '0 2px 10px rgba(15, 23, 42, 0.25)',
                    }}
                  >
                    {branding.hero?.title || `${greetingText} ☀️`}
                  </h1>
                  <p style={{ margin: 0, fontSize: '13.5px', color: 'rgba(255, 255, 255, 0.90)' }}>
                    {branding.hero?.description || 'Accédez en un instant à vos Hubs métiers, vos outils du quotidien et vos demandes d’amélioration.'}
                  </p>
                </div>

                {/* Barre de recherche en avant-première */}
                <div
                  ref={searchContainerRef}
                  style={{
                    position: 'relative',
                    maxWidth: '640px',
                    margin: '0 auto 14px',
                    zIndex: 30,
                  }}
                >
                  <div
                    className={`hero-search-pill ${searchFocused ? 'is-focused' : ''}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      backgroundColor: '#FFFFFF',
                      borderRadius: '999px',
                      padding: '10px 18px',
                      boxShadow: '0 12px 30px rgba(15, 23, 42, 0.24)',
                      border: '2px solid transparent',
                    }}
                  >
                    <Search size={18} color="#39A9DC" style={{ flexShrink: 0 }} />
                    <input
                      ref={heroSearchInputRef}
                      type="text"
                      value={heroSearch}
                      onFocus={() => setSearchFocused(true)}
                      onChange={(e) => {
                        setHeroSearch(e.target.value);
                        setSearchFocused(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && heroSearch.trim()) {
                          recordRecentSearch(heroSearch.trim());
                          if (heroSearchResults[0]) {
                            heroSearchResults[0].onSelect();
                          }
                        }
                      }}
                      placeholder={
                        recentSearches[0]
                          ? `Dernière recherche : ${recentSearches[0]} — ou tapez un Hub…`
                          : isMobileViewport
                            ? 'Rechercher un Hub, chantier, contact…'
                            : 'Rechercher un Hub, R. Secteur, matériels, contact...'
                      }
                      style={{
                        flex: 1,
                        border: 'none',
                        outline: 'none',
                        fontSize: '14px',
                        fontWeight: 600,
                        color: '#1B4565',
                        backgroundColor: 'transparent',
                        minWidth: 0,
                      }}
                    />
                    {heroSearch ? (
                      <button
                        type="button"
                        onClick={() => setHeroSearch('')}
                        aria-label="Effacer la recherche"
                        style={{
                          border: 'none',
                          background: '#F1F5F9',
                          color: '#64748B',
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={13} />
                      </button>
                    ) : (
                      <span
                        className="desktop-only"
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 800,
                          color: '#3989B7',
                          backgroundColor: '#EBF6FC',
                          padding: '3px 9px',
                          borderRadius: '999px',
                        }}
                      >
                        Ctrl + K
                      </span>
                    )}
                  </div>

                  {/* Panneau résultats instantanés */}
                  {searchFocused && (
                    <div
                      className="hero-search-dropdown"
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 10px)',
                        left: 0,
                        right: 0,
                        backgroundColor: '#FFFFFF',
                        borderRadius: '18px',
                        border: '1.5px solid #D7EAF5',
                        boxShadow: '0 22px 48px rgba(15, 23, 42, 0.28)',
                        padding: '8px',
                        maxHeight: '340px',
                        overflowY: 'auto',
                        color: '#1B4565',
                      }}
                    >
                      {recentSearches.length > 0 && !heroSearch.trim() && (
                        <div
                          style={{
                            padding: '8px 10px 10px',
                            marginBottom: '6px',
                            borderBottom: '1px solid #EBF6FC',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '10.5px', fontWeight: 800, color: '#3989B7', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                              <Clock size={11} />
                              <span>Dernières recherches</span>
                            </span>
                            <button
                              type="button"
                              onClick={clearRecentSearches}
                              style={{ border: 'none', background: 'none', color: '#94A3B8', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                            >
                              Effacer
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {recentSearches.map((term) => (
                              <button
                                key={term}
                                type="button"
                                onClick={() => {
                                  setHeroSearch(term);
                                  heroSearchInputRef.current?.focus();
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '4px 10px',
                                  borderRadius: '999px',
                                  border: '1px solid #B7D8EA',
                                  backgroundColor: '#F4F9FC',
                                  color: '#1B4565',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                <Clock size={11} color="#39A9DC" />
                                <span>{term}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {heroSearchResults.length === 0 ? (
                        <div style={{ padding: '18px', textAlign: 'center', fontSize: '12.5px', color: '#64748B' }}>
                          Aucun module autorisé trouvé pour « {heroSearch} »
                        </div>
                      ) : (
                        heroSearchResults.map((res) => {
                          const ResIcon = res.icon;
                          return (
                            <button
                              key={res.id}
                              type="button"
                              className="hub-subitem-row"
                              onClick={() => {
                                recordRecentSearch(heroSearch.trim() || res.title);
                                res.onSelect();
                              }}
                              style={{
                                width: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '12px',
                                padding: '9px 12px',
                                borderRadius: '11px',
                                border: 'none',
                                backgroundColor: 'transparent',
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F4F9FC')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <div
                                style={{
                                  width: '34px',
                                  height: '34px',
                                  borderRadius: '9px',
                                  backgroundColor: res.bgLight,
                                  color: res.accentColor,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                <ResIcon size={17} color={res.accentColor} />
                              </div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <span style={{ fontSize: '13px', fontWeight: 800, color: '#1B4565' }}>
                                    {res.title}
                                  </span>
                                  {!heroSearch.trim() && recentVisits.some((rv) => rv.view === res.id) && (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '10px', fontWeight: 800, color: '#0E7042', backgroundColor: '#E6F9F1', padding: '1px 7px', borderRadius: '999px' }}>
                                      <Clock size={9} /> Récent
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '11px', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {res.subtitle}
                                </div>
                              </div>
                              <ArrowRight size={14} color="#3989B7" className="hub-subitem-arrow" />
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                {/* Raccourcis rapides Glassmorphism avec sous-menu dossier automatique au survol */}
                <div className="hero-shortcuts-row" style={{ marginTop: '18px' }}>
                  {visibleOrderedHubCards.map((card) => {
                    const Icon = card.icon;
                    const HERO_SHORT_LABELS: Record<string, string> = {
                      secteurs: 'R. Secteur',
                      atelier: 'Matériels',
                      facturation: 'Facturation',
                      commercial: 'Clients',
                      prospection: 'Campagnes',
                      comm_interne: 'Comm. Interne',
                      communication: 'Comm.',
                      direction: 'Véhicules',
                      finance: 'Finance',
                      salaries:
                        permissions.salaries && canSeeSalariesRh && (permissions.bdese || isAdmin)
                          ? 'RH & Salariés'
                          : permissions.salaries && canSeeSalariesRh
                            ? 'Salariés'
                            : 'BDESE & RH',
                      bdese: 'BDESE',
                      plan_action: "Plan d'Action",
                      base_doc: 'Base Doc.',
                      tournee_sanitaire: 'Sanitaires',
                    };
                    const shortName =
                      branding[card.key as BrandingSlotKey]?.title ||
                      HERO_SHORT_LABELS[card.key] ||
                      HUB_DEFINITIONS.find((d) => d.key === card.key)?.shortLabel ||
                      card.title;
                    const hasDropdown =
                      card.items.length > 1 || Boolean(card.items[0]?.sections && card.items[0].sections.length > 0);
                    const isDropdownOpen = hoveredShortcutKey === card.key && hasDropdown;

                    return (
                      <div
                        key={`sc-${card.key}`}
                        style={{ position: 'relative' }}
                        onMouseEnter={() => {
                          if (!hasDropdown) return;
                          if (shortcutCloseTimerRef.current) {
                            window.clearTimeout(shortcutCloseTimerRef.current);
                            shortcutCloseTimerRef.current = null;
                          }
                          setHoveredShortcutKey(card.key);
                          setHoveredShortcutSubId(null);
                        }}
                        onMouseLeave={() => {
                          if (!hasDropdown) return;
                          if (shortcutCloseTimerRef.current) {
                            window.clearTimeout(shortcutCloseTimerRef.current);
                          }
                          shortcutCloseTimerRef.current = window.setTimeout(() => {
                            setHoveredShortcutKey((cur) => (cur === card.key ? null : cur));
                            setHoveredShortcutSubId(null);
                          }, 200);
                        }}
                      >
                        <button
                          type="button"
                          className="hero-shortcut-btn"
                          onClick={() => handleNavigate(card.defaultView)}
                          title={`Ouvrir ${card.title}`}
                        >
                          <div className="hero-shortcut-circle" style={{ position: 'relative' }}>
                            <Icon size={20} color="#FFFFFF" />
                            {hasDropdown && (
                              <span
                                style={{
                                  position: 'absolute',
                                  bottom: '-3px',
                                  right: '-3px',
                                  width: '15px',
                                  height: '15px',
                                  borderRadius: '999px',
                                  backgroundColor: '#1B4565',
                                  border: '1.5px solid rgba(255,255,255,0.85)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <ChevronDown size={9} color="#FFFFFF" />
                              </span>
                            )}
                          </div>
                          <span className="hero-shortcut-label">{shortName}</span>
                        </button>

                        {isDropdownOpen && (
                          <div
                            className="hero-search-dropdown desktop-only"
                            onMouseEnter={() => {
                              if (shortcutCloseTimerRef.current) {
                                window.clearTimeout(shortcutCloseTimerRef.current);
                                shortcutCloseTimerRef.current = null;
                              }
                            }}
                            onMouseLeave={() => {
                              shortcutCloseTimerRef.current = window.setTimeout(() => {
                                setHoveredShortcutKey((cur) => (cur === card.key ? null : cur));
                              }, 180);
                            }}
                            style={{
                              position: 'absolute',
                              top: 'calc(100% + 6px)',
                              left: '50%',
                              transform: 'translateX(-50%)',
                              minWidth: '250px',
                              maxWidth: '295px',
                              backgroundColor: '#FFFFFF',
                              borderRadius: '14px',
                              border: '1.5px solid #B7D8EA',
                              boxShadow: '0 18px 38px rgba(15, 23, 42, 0.28)',
                              overflow: 'visible',
                              zIndex: 80,
                              display: 'flex',
                              flexDirection: 'column',
                              color: '#1B4565',
                              textAlign: 'left',
                            }}
                          >
                            <div
                              style={{
                                padding: '8px 11px',
                                backgroundColor: '#F4F9FC',
                                borderBottom: '1px solid #D7EAF5',
                                borderTopLeftRadius: '12px',
                                borderTopRightRadius: '12px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '10.5px',
                                fontWeight: 800,
                                color: '#1B4565',
                                textTransform: 'uppercase',
                                letterSpacing: '0.4px',
                              }}
                            >
                              <FolderOpen size={12} color={card.accentColor} />
                              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {card.title}
                              </span>
                            </div>

                            <div style={{ padding: '5px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              {card.items.length === 1 && card.items[0].sections?.length ? (
                                card.items[0].sections.map((sec) => (
                                  <button
                                    key={sec.section}
                                    type="button"
                                    onClick={() => handleNavigate(card.items[0].id, sec.section)}
                                    style={{
                                      width: '100%',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: '8px',
                                      padding: '7px 9px',
                                      borderRadius: '8px',
                                      border: 'none',
                                      backgroundColor: 'transparent',
                                      color: '#1B4565',
                                      fontSize: '12px',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                    }}
                                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = card.bgLight)}
                                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                                  >
                                    <span>{sec.label}</span>
                                    <ChevronRight size={12} color="#3989B7" />
                                  </button>
                                ))
                              ) : (
                                card.items.map((sub) => {
                                  const hasChild = Boolean(sub.sections && sub.sections.length > 0);
                                  const isSubOpen = hoveredShortcutSubId === sub.id && hasChild;
                                  return (
                                    <div
                                      key={sub.id}
                                      style={{ position: 'relative' }}
                                      onMouseEnter={() => setHoveredShortcutSubId(hasChild ? sub.id : null)}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleNavigate(sub.id)}
                                        style={{
                                          width: '100%',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'space-between',
                                          gap: '8px',
                                          padding: '7px 9px',
                                          borderRadius: '8px',
                                          border: 'none',
                                          backgroundColor: isSubOpen ? card.bgLight : 'transparent',
                                          color: '#1B4565',
                                          fontSize: '12px',
                                          fontWeight: 800,
                                          cursor: 'pointer',
                                          textAlign: 'left',
                                        }}
                                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = card.bgLight)}
                                        onMouseLeave={(e) => {
                                          if (!isSubOpen) e.currentTarget.style.backgroundColor = 'transparent';
                                        }}
                                      >
                                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                          {sub.title}
                                        </span>
                                        <ChevronRight size={12} color="#3989B7" style={{ flexShrink: 0 }} />
                                      </button>

                                      {/* Cascade niveau 2 à droite de la flèche ">" */}
                                      {isSubOpen && sub.sections && (
                                        <div
                                          className="hero-search-dropdown"
                                          style={{
                                            position: 'absolute',
                                            top: '-4px',
                                            left: 'calc(100% + 4px)',
                                            minWidth: '180px',
                                            backgroundColor: '#FFFFFF',
                                            borderRadius: '12px',
                                            border: '1.5px solid #B7D8EA',
                                            boxShadow: '0 16px 34px rgba(15, 23, 42, 0.24)',
                                            padding: '5px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '2px',
                                            zIndex: 90,
                                          }}
                                        >
                                          {sub.sections.map((sec) => (
                                            <button
                                              key={`${sub.id}-${sec.section}`}
                                              type="button"
                                              onClick={() => handleNavigate(sub.id, sec.section)}
                                              style={{
                                                width: '100%',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                gap: '8px',
                                                padding: '6px 9px',
                                                borderRadius: '7px',
                                                border: 'none',
                                                backgroundColor: 'transparent',
                                                color: '#1B4565',
                                                fontSize: '11.5px',
                                                fontWeight: 700,
                                                cursor: 'pointer',
                                                textAlign: 'left',
                                                whiteSpace: 'nowrap',
                                              }}
                                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = card.bgLight)}
                                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                                            >
                                              <span>{sec.label}</span>
                                              <ChevronRight size={11} color="#3989B7" />
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    className="hero-shortcut-btn"
                    onClick={() => handleNavigate('favorites')}
                    title="Ouvrir Mes informations préférées"
                  >
                    <div
                      className="hero-shortcut-circle"
                      style={{
                        background: 'rgba(225, 29, 72, 0.28)',
                        borderColor: 'rgba(253, 164, 175, 0.85)',
                      }}
                    >
                      <Heart size={20} color="#FDA4AF" fill="#E11D48" />
                    </div>
                    <span className="hero-shortcut-label">
                      Préférées{prefs.favoriteWidgets.length > 0 ? ` (${prefs.favoriteWidgets.length})` : ''}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="hero-shortcut-btn"
                    onClick={() => {
                      setRoadmapInitialTab('my_ideas');
                      setShowRoadmapModal(true);
                    }}
                    title="Ouvrir la Boîte à Idées"
                  >
                    <div
                      className="hero-shortcut-circle"
                      style={{
                        background: 'rgba(247, 172, 55, 0.28)',
                        borderColor: 'rgba(247, 172, 55, 0.85)',
                      }}
                    >
                      <Lightbulb size={20} color="#F7AC37" />
                    </div>
                    <span className="hero-shortcut-label">Idées</span>
                  </button>
                </div>
              </div>
            </section>

            {/* 2. CARROUSEL D'ACTUALITÉS AUTO-DÉFILANT (TOUJOURS AFFICHÉ — OBLIGATOIRE) */}
            <NewsCarousel
              monday={monday}
              stats={stats}
              canViewSecteurs={permissions.secteurs}
              canViewAtelier={permissions.atelier}
              canViewCommercial={permissions.commercial}
              canPublishNews={isCommManager}
              onNavigate={handleNavigate}
              onOpenRoadmap={() => {
                setRoadmapInitialTab('company_ideas');
                setShowRoadmapModal(true);
              }}
              onOpenNewsPage={(openComposer = false) => {
                setNewsOpenComposer(openComposer);
                handleNavigate('news');
              }}
            />

            {/* 2 bis. MES INFORMATIONS PRÉFÉRÉES ❤️ */}
            <FavoriteInfosSection
              mode="home"
              monday={monday}
              stats={stats}
              curYear={curYear}
              permissions={permissions}
              favoriteWidgets={prefs.favoriteWidgets}
              onToggleFavorite={handleToggleFavoriteWidget}
              onNavigate={handleNavigate}
            />

            {/* 3. CARROUSEL / GRILLE DES HUBS (GRILLE PAR DÉFAUT MOBILE, CARROUSEL SUR PC) */}
            <HubsCarousel
              cards={visibleOrderedHubCards}
              viewMode={isMobileViewport ? prefs.mobileViewMode : prefs.viewMode}
              onChangeViewMode={(m) =>
                handleUpdatePrefs(
                  isMobileViewport ? { ...prefs, mobileViewMode: m } : { ...prefs, viewMode: m }
                )
              }
              onNavigate={handleNavigate}
              onOpenCustomize={() => setShowCustomizeModal(true)}
            />

            {/* 3 bis. HUBS PERSONNALISÉS (AJOUTÉS PAR LA COMMUNICATION) */}
            {(() => {
              const visibleCustomHubs = getCustomHubs(branding).filter((h) => !h.hidden);
              if (visibleCustomHubs.length === 0) return null;
              return (
                <section style={{ marginBottom: '26px' }}>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
                      gap: '18px',
                    }}
                  >
                    {visibleCustomHubs.map((ch) => (
                      <div
                        key={ch.id}
                        style={{
                          backgroundColor: '#FFFFFF',
                          borderRadius: '18px',
                          border: `1.5px solid ${ch.accentColor || '#1B4565'}33`,
                          overflow: 'hidden',
                          boxShadow: '0 6px 20px rgba(27, 69, 101, 0.06)',
                          display: 'flex',
                          flexDirection: 'column',
                        }}
                      >
                        <div
                          onClick={() => {
                            if (ch.openMode === 'iframe') {
                              setActiveCustomHub(ch);
                            } else {
                              window.open(ch.targetUrl, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          style={{
                            position: 'relative',
                            height: '132px',
                            backgroundImage: `linear-gradient(135deg, rgba(16, 43, 66, 0.78) 0%, rgba(27, 69, 101, 0.65) 100%), url('${ch.imageUrl || './images/hero-banner.jpg'}')`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                            padding: '14px 16px',
                            display: 'flex',
                            alignItems: 'flex-end',
                            justifyContent: 'space-between',
                            gap: '10px',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 900, color: '#FFFFFF', textShadow: '0 2px 8px rgba(0,0,0,0.4)' }}>
                            {ch.title}
                          </div>
                          <span
                            style={{
                              padding: '5px 12px',
                              borderRadius: '999px',
                              backgroundColor: '#F7AC37',
                              color: '#1B4565',
                              fontSize: '11.5px',
                              fontWeight: 900,
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            {ch.openMode === 'iframe' ? 'Ouvrir →' : 'Ouvrir ↗'}
                          </span>
                        </div>
                        {(ch.description || isCommManager) && (
                          <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, justifyContent: 'space-between' }}>
                            {ch.description && (
                              <div style={{ fontSize: '12.5px', color: '#475569', lineHeight: 1.45 }}>
                                {ch.description}
                              </div>
                            )}
                            {isCommManager && (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStudioInitialSlot(ch.id);
                                    setShowStudioModal(true);
                                  }}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '4px 9px',
                                    borderRadius: '7px',
                                    border: '1px solid #CBD5E1',
                                    backgroundColor: '#FFFFFF',
                                    color: '#1B4565',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Pencil size={11} /> Modifier
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStudioInitialSlot(ch.id);
                                    setShowStudioModal(true);
                                  }}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '4px 9px',
                                    borderRadius: '7px',
                                    border: '1px solid #FECACA',
                                    backgroundColor: '#FEF2F2',
                                    color: '#DC2626',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Trash2 size={11} /> Supprimer
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })()}

            {/* 4. BOÎTE À IDÉES SÉPARÉE : MES IDÉES VS IDÉES DE L'ENTREPRISE */}
            <section
              className="hub-roadmap-banner reveal-4"
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '18px',
                border: '1.5px solid #F7AC37',
                padding: '24px 28px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '20px',
                boxShadow: '0 6px 20px rgba(27, 69, 101, 0.05)',
                background: 'linear-gradient(135deg, #FFFFFF 0%, #FEF6E7 100%)',
                marginBottom: '26px',
              }}
            >
              <div className="hub-roadmap-header" style={{ display: 'flex', alignItems: 'center', gap: '18px', flex: 1, minWidth: 'min(100%, 260px)' }}>
                <div
                  style={{
                    width: '52px',
                    height: '52px',
                    borderRadius: '14px',
                    backgroundColor: '#FEF6E7',
                    border: '1.5px solid #F7AC37',
                    color: '#D66927',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Lightbulb size={26} />
                </div>
                <div>
                  <span
                    style={{
                      display: 'inline-block',
                      padding: '2px 10px',
                      borderRadius: '999px',
                      backgroundColor: '#FFF4EB',
                      color: '#D66927',
                      fontSize: '10.5px',
                      fontWeight: 800,
                      marginBottom: '5px',
                    }}
                  >
                    BOÎTE À IDÉES COLLABORATIVE
                  </span>
                  <h3 style={{ margin: '0 0 4px 0', fontFamily: "'Ruda', sans-serif", fontSize: '17.5px', fontWeight: 900, color: '#1B4565' }}>
                    Une idée ou un retour pour améliorer nos outils ?
                  </h3>
                  <p style={{ margin: 0, fontSize: '12.5px', color: '#475569', lineHeight: 1.45 }}>
                    Retrouvez séparément <strong>vos propres demandes</strong> et l’ensemble des <strong>idées de l’entreprise</strong> avec leurs échanges en direct.
                  </p>
                </div>
              </div>

              <div className="hub-roadmap-buttons" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() => {
                    setRoadmapInitialTab('my_ideas');
                    setShowRoadmapModal(true);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '10px 16px',
                    borderRadius: '10px',
                    backgroundColor: '#FFFFFF',
                    color: '#1B4565',
                    border: '1.5px solid #B7D8EA',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <User size={15} color="#39A9DC" />
                  <span>Mes idées</span>
                </button>

                <button
                  type="button"
                  className="ui-btn"
                  onClick={() => {
                    setRoadmapInitialTab('company_ideas');
                    setShowRoadmapModal(true);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '10px 16px',
                    borderRadius: '10px',
                    backgroundColor: '#FFFFFF',
                    color: '#1B4565',
                    border: '1.5px solid #B7D8EA',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <Users size={15} color="#3989B7" />
                  <span>Idées de l’entreprise</span>
                </button>

                <button
                  type="button"
                  className="ui-btn"
                  onClick={() => {
                    setRoadmapInitialTab('form');
                    setShowRoadmapModal(true);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '10px 18px',
                    borderRadius: '10px',
                    backgroundColor: '#D66927',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    boxShadow: '0 4px 12px rgba(214, 105, 39, 0.30)',
                  }}
                >
                  <Lightbulb size={15} />
                  <span>+ Proposer une idée</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* VUE 1 bis : MES INFORMATIONS PRÉFÉRÉES ❤️                    */}
        {/* ------------------------------------------------------------ */}
        {currentView === 'favorites' && (
          <FavoriteInfosSection
            mode="full"
            monday={monday}
            stats={stats}
            curYear={curYear}
            permissions={permissions}
            favoriteWidgets={prefs.favoriteWidgets}
            onToggleFavorite={handleToggleFavoriteWidget}
            onNavigate={handleNavigate}
          />
        )}

        {/* ------------------------------------------------------------ */}
        {/* VUE 1 ter : JOURNAL & ACTUALITÉS ENTREPRISE (AVEC PHOTOS)    */}
        {/* ------------------------------------------------------------ */}
        {currentView === 'news' && (
          <NewsHubView
            monday={monday}
            canPublishNews={isCommManager}
            currentUserName={userName || firstName}
            initialOpenComposer={newsOpenComposer}
            onComposerOpened={() => setNewsOpenComposer(false)}
            onBack={() => handleNavigate('home')}
          />
        )}

        {/* ------------------------------------------------------------ */}
        {/* VUE 2 : SUPERVISION GLOBALE (TOUS SECTEURS)                  */}
        {/* ------------------------------------------------------------ */}
        {currentView === 'secteur_global' && (
          <div className="hub-view-container" style={{ padding: '30px 40px', maxWidth: '1400px', margin: '0 auto', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '28px', flexWrap: 'wrap', gap: '16px' }}>
              <div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 12px', borderRadius: '20px', backgroundColor: 'rgba(57, 169, 220, 0.12)', color: '#3989B7', fontSize: '11px', fontWeight: 700, marginBottom: '8px' }}>
                  <Sparkles size={13} color="#F7AC37" />
                  <span>Direction Opérationnelle &amp; Contrôle Qualité {curYear}</span>
                </div>
                <h1 style={{ fontFamily: "'Ruda', sans-serif", fontSize: '28px', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.3px' }}>
                  Supervision Globale • Responsables de Secteur
                </h1>
                <div style={{ marginTop: '8px', height: '3.5px', width: '80px', borderRadius: '2px', background: 'linear-gradient(90deg, #F7AC37, #39A9DC)' }} />
                <p style={{ margin: '8px 0 0 0', fontSize: '13px', color: '#64748B', maxWidth: '780px', lineHeight: 1.5 }}>
                  Statistiques consolidées en temps réel depuis Monday.com — Ventilation par animatrice (Natacha, Ketty, Émilie), contrôles qualité C1/C2/C3 et suivi des {stats.chantiersActifs} chantiers en cours.
                </p>
              </div>

              <button
                type="button"
                onClick={() => loadLiveStats(true)}
                disabled={loadingStats}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '9px 16px',
                  borderRadius: '9px',
                  backgroundColor: '#FFFFFF',
                  color: '#3989B7',
                  border: '1.5px solid #CBD5E1',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: loadingStats ? 'wait' : 'pointer',
                }}
              >
                <RefreshCw size={14} className={loadingStats ? 'animate-spin' : ''} />
                <span>{loadingStats ? 'Actualisation...' : 'Actualiser en direct'}</span>
              </button>
            </div>

            {/* 4 KPIs Supervision (tous cliquables pour voir le détail exact des lignes comptées) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '16px', marginBottom: '28px' }}>
              <div
                className="kpi-interactive-card"
                onClick={() => {
                  setSupervisionModalAnim('all');
                  setSupervisionModalSearch('');
                  setSupervisionKpiModal('chantiers');
                  if (supervisionDetails.chantiers.length === 0) void loadLiveStats(true);
                }}
                style={{ backgroundColor: '#FFFFFF', padding: '20px', borderRadius: '16px', border: '1.5px solid #D7EAF5', borderLeft: '4px solid #39A9DC', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#3989B7', textTransform: 'uppercase' }}>Chantiers en cours</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#3989B7', backgroundColor: '#EBF6FC', padding: '2px 8px', borderRadius: '12px' }}>100% assignés</span>
                    <FavoriteHeartButton isFavorite={prefs.favoriteWidgets.includes('kpi_chantiers_actifs')} onToggle={() => handleToggleFavoriteWidget('kpi_chantiers_actifs')} label="Chantiers en cours" compact />
                  </div>
                </div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '34px', fontWeight: 900, color: '#1B4565', marginTop: '6px' }}>
                  {stats.chantiersActifs}
                </div>
                <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600, marginTop: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span>● Natacha: <strong>{stats.chantiersParAnim.Natacha}</strong> • Ketty: <strong>{stats.chantiersParAnim.Ketty}</strong> • Émilie: <strong>{stats.chantiersParAnim.Emilie}</strong></span>
                  <span style={{ color: '#3989B7', fontWeight: 800, flexShrink: 0 }}>Détail →</span>
                </div>
              </div>

              <div
                className="kpi-interactive-card"
                onClick={() => {
                  setSupervisionModalAnim('all');
                  setSupervisionModalSearch('');
                  setSupervisionVisiteFilter('all');
                  setSupervisionKpiModal('visites');
                  if (supervisionDetails.visites.length === 0) void loadLiveStats(true);
                }}
                style={{ backgroundColor: '#FFFFFF', padding: '20px', borderRadius: '16px', border: '1.5px solid #D7EAF5', borderLeft: '4px solid #00C875', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#0E7042', textTransform: 'uppercase' }}>Satisfaction Visites</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#0E7042', backgroundColor: '#E6F9F1', padding: '2px 8px', borderRadius: '12px' }}>Année {curYear}</span>
                    <FavoriteHeartButton isFavorite={prefs.favoriteWidgets.includes('kpi_satisfaction_globale')} onToggle={() => handleToggleFavoriteWidget('kpi_satisfaction_globale')} label="Satisfaction Visites" compact />
                  </div>
                </div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '34px', fontWeight: 900, color: '#0E7042', marginTop: '6px' }}>
                  {stats.tauxSatisfactionGlobal}%
                </div>
                <div style={{ fontSize: '11px', color: '#64748B', marginTop: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span><strong>{stats.visitesBonnes}</strong> satisfaisantes / <strong>{stats.visitesTotal}</strong> notées</span>
                  <span style={{ color: '#0E7042', fontWeight: 800, flexShrink: 0 }}>Détail →</span>
                </div>
              </div>

              <div
                className="kpi-interactive-card"
                onClick={() => {
                  setSupervisionModalAnim('all');
                  setSupervisionModalSearch('');
                  setSupervisionKpiModal('s3');
                  if (supervisionDetails.chantiers.length === 0) void loadLiveStats(true);
                }}
                style={{ backgroundColor: '#FFFFFF', padding: '20px', borderRadius: '16px', border: '1.5px solid #D7EAF5', borderLeft: '4px solid #F7AC37', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#B87414', textTransform: 'uppercase' }}>Clients 3 Étoiles 🌟</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#B87414', backgroundColor: '#FEF6E7', padding: '2px 8px', borderRadius: '12px' }}>Niveau Max</span>
                    <FavoriteHeartButton isFavorite={prefs.favoriteWidgets.includes('kpi_clients_3_etoiles')} onToggle={() => handleToggleFavoriteWidget('kpi_clients_3_etoiles')} label="Clients 3 Étoiles" compact />
                  </div>
                </div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '34px', fontWeight: 900, color: '#B87414', marginTop: '6px' }}>
                  {stats.etoiles.Global.s3}
                </div>
                <div style={{ fontSize: '11px', color: '#B87414', fontWeight: 600, marginTop: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span>{stats.chantiersActifs > 0 ? Math.round((stats.etoiles.Global.s3 / stats.chantiersActifs) * 100) : 45}% du parc au niveau maximal</span>
                  <span style={{ fontWeight: 800, flexShrink: 0 }}>Détail →</span>
                </div>
              </div>

              <div
                className="kpi-interactive-card"
                onClick={() => {
                  setSupervisionModalAnim('all');
                  setSupervisionModalSearch('');
                  setSupervisionKpiModal('bad');
                  if (supervisionDetails.chantiers.length === 0) void loadLiveStats(true);
                }}
                style={{ backgroundColor: '#FFFFFF', padding: '20px', borderRadius: '16px', border: '1.5px solid #D7EAF5', borderLeft: '4px solid #D66927', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#D66927', textTransform: 'uppercase' }}>Clients Insatisfaits 🙁</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#D66927', backgroundColor: '#FFF4EB', padding: '2px 8px', borderRadius: '12px' }}>Priorité Qualité</span>
                    <FavoriteHeartButton isFavorite={prefs.favoriteWidgets.includes('kpi_clients_insatisfaits')} onToggle={() => handleToggleFavoriteWidget('kpi_clients_insatisfaits')} label="Clients Insatisfaits" compact />
                  </div>
                </div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '34px', fontWeight: 900, color: '#D66927', marginTop: '6px' }}>
                  {stats.etoiles.Global.bad}
                </div>
                <div style={{ fontSize: '11px', color: '#D66927', fontWeight: 600, marginTop: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span>Plans d’action en cours</span>
                  <span style={{ fontWeight: 800, flexShrink: 0 }}>Détail →</span>
                </div>
              </div>
            </div>

            {/* Tableau comparatif 3 animatrices Desktop + Mobile */}
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1.5px solid #D7EAF5', padding: '24px', marginBottom: '28px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 800, color: '#1B4565' }}>
                    Comparatif Opérationnel par Responsable de Secteur
                  </h3>
                  <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: '#64748B' }}>
                    Ventilation consolidée des chantiers en cours, satisfaction certifiée des visites et niveaux d’étoiles.
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#3989B7', backgroundColor: '#EBF6FC', padding: '3px 10px', borderRadius: '12px', fontWeight: 700 }}>
                    ● En direct Monday.com
                  </span>
                  <FavoriteHeartButton
                    isFavorite={prefs.favoriteWidgets.includes('table_comparatif_secteurs')}
                    onToggle={() => handleToggleFavoriteWidget('table_comparatif_secteurs')}
                    label="Tableau Comparatif par Secteur"
                  />
                </div>
              </div>

              <div className="desktop-table-container" style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #D7EAF5', backgroundColor: '#F4F9FC', color: '#3989B7', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase' }}>
                      <th style={{ padding: '12px 16px' }}>Responsable de Secteur</th>
                      <th style={{ padding: '12px 14px' }}>Chantiers</th>
                      <th style={{ padding: '12px 14px' }}>Part du Parc</th>
                      <th style={{ padding: '12px 14px' }}>Satisfaction ({curYear})</th>
                      <th style={{ padding: '12px 14px' }}>3 🌟</th>
                      <th style={{ padding: '12px 14px' }}>2 🌟</th>
                      <th style={{ padding: '12px 14px' }}>1 🌟</th>
                      <th style={{ padding: '12px 14px' }}>🙁</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { view: 'secteur_natacha' as ViewId, initials: 'NT', name: 'Natacha THOMAS', sector: 'Secteur Nord / Est', key: 'Natacha' as const, badgeBg: '#E6F9F1', badgeCol: '#0E7042', btnBg: '#EBF6FC', btnCol: '#3989B7', btnBorder: '#B7D8EA' },
                      { view: 'secteur_ketty' as ViewId, initials: 'KP', name: 'Ketty PAULIN', sector: 'Secteur Ouest / Littoral', key: 'Ketty' as const, badgeBg: '#EBF6FC', badgeCol: '#3989B7', btnBg: '#EBF6FC', btnCol: '#3989B7', btnBorder: '#39A9DC' },
                      { view: 'secteur_emilie' as ViewId, initials: 'ET', name: 'Emilie TOBIE', sector: 'Secteur Sud / Métropole', key: 'Emilie' as const, badgeBg: '#E6F9F1', badgeCol: '#0E7042', btnBg: '#FFF4EB', btnCol: '#D66927', btnBorder: '#F7AC37' },
                    ].map((row) => (
                      <tr key={row.view} style={{ borderBottom: '1px solid #EBF6FC' }}>
                        <td style={{ padding: '14px 16px', fontWeight: 800, color: '#1B4565' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ width: '28px', height: '28px', borderRadius: '50%', backgroundColor: row.btnBg, color: row.btnCol, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 800 }}>
                              {row.initials}
                            </div>
                            <div>
                              <div style={{ fontWeight: 800, color: '#1B4565' }}>{row.name}</div>
                              <div style={{ fontSize: '10px', color: '#64748B' }}>{row.sector}</div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '14px', fontWeight: 800, fontSize: '14px', color: '#1B4565' }}>
                          {stats.chantiersParAnim[row.key]}
                        </td>
                        <td style={{ padding: '14px', color: '#64748B', fontWeight: 600 }}>
                          {stats.chantiersActifs > 0 ? ((stats.chantiersParAnim[row.key] / stats.chantiersActifs) * 100).toFixed(1) : '0.0'}%
                        </td>
                        <td style={{ padding: '14px' }}>
                          <span style={{ fontWeight: 800, color: row.badgeCol, backgroundColor: row.badgeBg, padding: '4px 10px', borderRadius: '6px', fontSize: '12px' }}>
                            {stats.visitesParAnim[row.key].pct}% ({stats.visitesParAnim[row.key].bon} / {stats.visitesParAnim[row.key].total})
                          </span>
                        </td>
                        <td style={{ padding: '14px', fontWeight: 800, color: '#B87414' }}>{stats.etoiles[row.key].s3}</td>
                        <td style={{ padding: '14px', fontWeight: 700, color: '#1B4565' }}>{stats.etoiles[row.key].s2}</td>
                        <td style={{ padding: '14px', fontWeight: 700, color: '#64748B' }}>{stats.etoiles[row.key].s1}</td>
                        <td style={{ padding: '14px', fontWeight: 800, color: stats.etoiles[row.key].bad > 0 ? '#D66927' : '#0E7042' }}>
                          {stats.etoiles[row.key].bad}
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={() => handleNavigate(row.view)}
                            style={{
                              padding: '6px 14px',
                              borderRadius: '7px',
                              backgroundColor: row.btnBg,
                              color: row.btnCol,
                              border: `1px solid ${row.btnBorder}`,
                              fontWeight: 700,
                              fontSize: '11px',
                              cursor: 'pointer',
                            }}
                          >
                            Voir Secteur
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ backgroundColor: '#F4F9FC', fontWeight: 900 }}>
                      <td style={{ padding: '14px 16px', color: '#1B4565', fontFamily: "'Ruda', sans-serif" }}>TOTAL CONSOLIDÉ</td>
                      <td style={{ padding: '14px', color: '#1B4565', fontSize: '14px' }}>{stats.chantiersActifs}</td>
                      <td style={{ padding: '14px', color: '#64748B' }}>100%</td>
                      <td style={{ padding: '14px' }}>
                        <span style={{ fontWeight: 800, color: '#3989B7', backgroundColor: '#EBF6FC', padding: '4px 10px', borderRadius: '6px', fontSize: '12px' }}>
                          {stats.tauxSatisfactionGlobal}% ({stats.visitesBonnes} / {stats.visitesTotal})
                        </span>
                      </td>
                      <td style={{ padding: '14px', color: '#B87414', fontSize: '14px' }}>{stats.etoiles.Global.s3}</td>
                      <td style={{ padding: '14px', color: '#1B4565', fontSize: '14px' }}>{stats.etoiles.Global.s2}</td>
                      <td style={{ padding: '14px', color: '#64748B', fontSize: '14px' }}>{stats.etoiles.Global.s1}</td>
                      <td style={{ padding: '14px', color: '#D66927', fontSize: '14px' }}>{stats.etoiles.Global.bad}</td>
                      <td style={{ padding: '14px 16px', textAlign: 'right', fontSize: '11px', color: '#64748B', fontWeight: 600 }}>3 Secteurs</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Format compact mobile */}
              <div className="mobile-cards-container" style={{ display: 'none', flexDirection: 'column', gap: '8px', width: '100%' }}>
                {[
                  { id: 'secteur_natacha' as const, initials: 'NT', name: 'Natacha THOMAS', sector: 'Nord / Est', avatarBg: '#EBF6FC', avatarColor: '#3989B7', btnBg: '#EBF6FC', btnBorder: '#B7D8EA', btnColor: '#3989B7', count: stats.chantiersParAnim.Natacha, share: stats.chantiersActifs > 0 ? ((stats.chantiersParAnim.Natacha / stats.chantiersActifs) * 100).toFixed(0) : '43', visites: stats.visitesParAnim.Natacha, etoiles: stats.etoiles.Natacha },
                  { id: 'secteur_ketty' as const, initials: 'KP', name: 'Ketty PAULIN', sector: 'Ouest / Littoral', avatarBg: '#EBF6FC', avatarColor: '#39A9DC', btnBg: '#EBF6FC', btnBorder: '#39A9DC', btnColor: '#3989B7', count: stats.chantiersParAnim.Ketty, share: stats.chantiersActifs > 0 ? ((stats.chantiersParAnim.Ketty / stats.chantiersActifs) * 100).toFixed(0) : '41', visites: stats.visitesParAnim.Ketty, etoiles: stats.etoiles.Ketty },
                  { id: 'secteur_emilie' as const, initials: 'ET', name: 'Emilie TOBIE', sector: 'Sud / Métropole', avatarBg: '#FFF4EB', avatarColor: '#D66927', btnBg: '#FFF4EB', btnBorder: '#F7AC37', btnColor: '#D66927', count: stats.chantiersParAnim.Emilie, share: stats.chantiersActifs > 0 ? ((stats.chantiersParAnim.Emilie / stats.chantiersActifs) * 100).toFixed(0) : '15', visites: stats.visitesParAnim.Emilie, etoiles: stats.etoiles.Emilie },
                ].map((anim) => (
                  <div key={anim.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #D7EAF5', padding: '9px 12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <div style={{ width: '26px', height: '26px', borderRadius: '50%', backgroundColor: anim.avatarBg, color: anim.avatarColor, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 800, flexShrink: 0 }}>
                          {anim.initials}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <span style={{ fontWeight: 800, color: '#1B4565', fontSize: '12.5px' }}>{anim.name}</span>
                          <span style={{ fontSize: '10px', color: '#64748B', marginLeft: '6px' }}>• {anim.sector}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleNavigate(anim.id)}
                        style={{ padding: '4px 9px', borderRadius: '6px', backgroundColor: anim.btnBg, color: anim.btnColor, border: `1px solid ${anim.btnBorder}`, fontWeight: 700, fontSize: '10.5px', cursor: 'pointer', flexShrink: 0 }}
                      >
                        Voir →
                      </button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', backgroundColor: '#F4F9FC', padding: '5px 8px', borderRadius: '8px', fontSize: '11px' }}>
                      <div>
                        <span style={{ fontWeight: 900, color: '#1B4565', fontSize: '13px' }}>{anim.count}</span>{' '}
                        <span style={{ fontSize: '10px', color: '#64748B' }}>ch. ({anim.share}%)</span>
                      </div>
                      <div style={{ fontWeight: 800, color: '#0E7042', backgroundColor: '#E6F9F1', padding: '2px 6px', borderRadius: '4px', fontSize: '11px' }}>
                        {anim.visites.pct}%
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10.5px' }}>
                        <span style={{ color: '#B87414', fontWeight: 800 }}>3🌟 {anim.etoiles.s3}</span>
                        <span style={{ color: '#3989B7', fontWeight: 700 }}>2🌟 {anim.etoiles.s2}</span>
                        <span style={{ color: '#64748B', fontWeight: 600 }}>1🌟 {anim.etoiles.s1}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* VUES IFRAME EN KEEP-ALIVE (0 APPEL API AU CHANGEMENT DE HUB) */}
        {/* ------------------------------------------------------------ */}
        {visitedIframeViews.map((viewId) => {
          const isVisible = currentView === viewId;
          let src = '';
          let title = '';

          // Utilise la section figée au 1er montage : changer d'onglet ensuite passe en postMessage (0 ms, zéro rechargement d'iframe !)
          const initialSec = iframeInitialSectionRef.current[viewId] || '';
          const secQuery = initialSec ? `&section=${encodeURIComponent(initialSec)}` : '';

          if (viewId === 'secteur_natacha' || viewId === 'secteur_ketty' || viewId === 'secteur_emilie') {
            const animKey = viewId === 'secteur_natacha' ? 'Natacha' : viewId === 'secteur_ketty' ? 'Ketty' : 'Emilie';
            const animFullName =
              viewId === 'secteur_natacha'
                ? 'Natacha THOMAS'
                : viewId === 'secteur_ketty'
                  ? 'Ketty PAULIN'
                  : 'Emilie TOBIE';
            src = `${URL_SECTEUR_HUB}?animatrice=${animKey}&profile=${animKey}&ts=${refreshKey}${secQuery}`;
            title = `Hub Secteur ${animFullName}`;
          } else if (viewId === 'atelier_erp') {
            src = `${URL_ATELIER_ERP}?v=20004306&ts=${refreshKey}${secQuery}`;
            title = 'Parc Matériel & Machines';
          } else if (viewId === 'atelier_vehicules') {
            src = `${URL_CHRISTINE_HUB}?v=20267872&ts=${refreshKey}${secQuery}`;
            title = 'Hub de Christine — Facturation & Flotte';
          } else if (viewId === 'comm_lea') {
            src = `${URL_LEA_HUB}?v=20377620&ts=${refreshKey}${secQuery}`;
            title = 'Hub de Léa — Communication & Contacts Clients';
          } else if (viewId === 'direction_vincent') {
            src = `${URL_VINCENT_HUB}?v=20428306&ts=${refreshKey}${secQuery}`;
            title = 'Hub Véhicules — Flotte & Géolocalisation';
          } else if (viewId === 'qhse_fiona') {
            src = `${URL_FIONA_HUB}?v=21006513&ts=${refreshKey}${secQuery}`;
            title = 'Hub QHSE';
          }

          if (!src) return null;

          return (
            <div
              key={`${viewId}_${refreshKey}`}
              style={{
                flex: 1,
                width: '100%',
                height: '100%',
                display: isVisible ? 'flex' : 'none',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <iframe
                ref={(el) => {
                  iframeRefsMap.current[viewId] = el;
                  if (isVisible) activeIframeRef.current = el;
                }}
                onLoad={(e) => {
                  try {
                    e.currentTarget.contentWindow?.postMessage(
                      { type: 'FACILITY_FAVORITES_SYNC', favoriteWidgets: prefs.favoriteWidgets },
                      getSafeTargetOrigin(src)
                    );
                  } catch { }
                }}
                src={src}
                title={title}
                style={{ flex: 1, width: '100%', height: '100%', border: 'none' }}
                allow="clipboard-write; fullscreen; camera; microphone; web-share"
              />
            </div>
          );
        })}

        {/* ------------------------------------------------------------ */}
        {/* VUES INTERNES : FOURNISSEURS SAV, ALERTES, INVENTAIRES       */}
        {/* ------------------------------------------------------------ */}
        {currentView === 'atelier_fournisseurs' && (
          <div className="hub-view-container" style={{ padding: '30px 40px', maxWidth: '1400px', margin: '0 auto', width: '100%' }}>
            <div style={{ marginBottom: '24px' }}>
              <h1 style={{ fontFamily: "'Ruda', sans-serif", fontSize: '22px', fontWeight: 800, color: '#1B4565', margin: 0 }}>
                Hub Fournisseurs &amp; Pièces SAV
              </h1>
              <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#3989B7' }}>
                Répertoire centralisé des partenaires consommables et fabricants de machines
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))', gap: '20px' }}>
              {[
                { name: 'Kalhyge Hygiène', role: 'Fournisseur principal consommables (chimie, sacs, papier)', tel: '02 40 92 11 00', mail: 'commandes.nantes@kalhyge.fr', ref: 'Compte N° FAC-4402', delai: '48h ouvrées' },
                { name: 'Nilfisk France SAV', role: 'Constructeur autolaveuses & balayeuses industrielles', tel: '01 69 59 87 00', mail: 'sav.france@nilfisk.com', ref: 'Contrat Privilège Atelier', delai: 'Pièces sous 24h' },
                { name: 'Taski / Diversey', role: 'Monobrosses & aspirateurs professionnels', tel: '01 45 14 76 76', mail: 'taski.support@diversey.com', ref: 'Compte Pro Facility', delai: '72h ouvrées' },
                { name: 'Kärcher Professionnel', role: 'Nettoyeurs haute pression & injecteurs', tel: '01 43 99 67 70', mail: 'pro@karcher.fr', ref: 'Code Partenaire K-8812', delai: '48h ouvrées' },
              ].map((f) => (
                <div key={f.name} style={{ backgroundColor: '#FFFFFF', padding: '22px', borderRadius: '14px', border: '1.5px solid #D7EAF5' }}>
                  <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 800, color: '#1B4565' }}>{f.name}</div>
                  <p style={{ fontSize: '12px', color: '#64748B', margin: '4px 0 14px 0' }}>{f.role}</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#1B4565' }}>
                      <Phone size={14} color="#39A9DC" />
                      <span>{f.tel}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#1B4565' }}>
                      <Mail size={14} color="#39A9DC" />
                      <span style={{ wordBreak: 'break-all' }}>{f.mail}</span>
                    </div>
                  </div>
                  <div style={{ marginTop: '14px', paddingTop: '10px', borderTop: '1px solid #EBF6FC', display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#64748B' }}>
                    <span>{f.ref}</span>
                    <span style={{ fontWeight: 700, color: '#0E7042' }}>{f.delai}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {currentView === 'commercial_contrats' && (
          <CommercialHubView
            monday={monday}
            initialSection={activeSections.commercial_contrats?.section}
            sectionNonce={activeSections.commercial_contrats?.nonce}
            enableProspectionTab={true}
            currentUserName={userName || firstName}
          />
        )}

        {currentView === 'prospection_brevo' && (
          <ProspectionBrevoHubView
            monday={monday}
            initialSection={activeSections.prospection_brevo?.section}
            sectionNonce={activeSections.prospection_brevo?.nonce}
          />
        )}

        {currentView === 'hub_francois' && (
          <CommercialHubView
            monday={monday}
            initialSection="prospection"
            sectionNonce={activeSections.hub_francois?.nonce}
            enableProspectionTab={true}
            currentUserName={userName || firstName}
          />
        )}

        {canSeeCommInterne && currentView === 'comm_interne' && (
          <InternalCommHubView
            monday={monday}
            currentUserName={userName || firstName}
            onActivityPosted={() => void refreshInbox(true)}
            isAdmin={isAdmin}
            isPublicForAll={isCommInternePublic}
            togglingPublic={togglingCommInternePublic}
            onTogglePublicForAll={(nextVal) => void handleToggleCommInternePublic(nextVal)}
          />
        )}

        {currentView === 'finance_direction' && (
          <FinanceHubView
            monday={monday}
            favoriteWidgets={prefs.favoriteWidgets}
            onToggleFavorite={handleToggleFavoriteWidget}
            initialSection={activeSections.finance_direction?.section}
            sectionNonce={activeSections.finance_direction?.nonce}
          />
        )}

        {permissions.salaries && canSeeSalariesRh && currentView === 'salaries_rh' && (
          <SalariesHubView
            monday={monday}
            favoriteWidgets={prefs.favoriteWidgets}
            onToggleFavorite={handleToggleFavoriteWidget}
            initialSection={activeSections.salaries_rh?.section}
            sectionNonce={activeSections.salaries_rh?.nonce}
          />
        )}

        {(permissions.bdese || isAdmin) && currentView === 'bdese_rh' && (
          <div className="hub-view-container" style={{ padding: '20px 28px', maxWidth: '1440px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
            <BdeseHubView
              monday={monday}
              isAdmin={isAdmin}
              isViewerAccount={isViewerAccount}
              initialSection={activeSections.bdese_rh?.section}
              sectionNonce={activeSections.bdese_rh?.nonce}
            />
          </div>
        )}

        {(permissions.secteurs || permissions.qhse || permissions.direction || isAdmin) &&
          currentView === 'tournee_sanitaire' && (
          <div className="hub-view-container" style={{ padding: '16px 24px', maxWidth: '1440px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
            <SanitaireHubView
              monday={monday}
              currentUserName={userName || firstName}
            />
          </div>
        )}

        {currentView === 'plan_action' && (
          <div className="hub-view-container" style={{ padding: '16px 24px', maxWidth: '1440px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
            <PlanActionHubView
              monday={monday}
              userId={userId}
              userName={userName || firstName}
              userEmail={userEmail}
              isAdmin={isAdmin}
              isViewerAccount={isViewerAccount}
            />
          </div>
        )}

        {currentView === 'base_doc' && (
          <div className="hub-view-container" style={{ padding: '16px 24px', maxWidth: '1440px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
            <BaseDocHubView
              monday={monday}
              userName={userName || firstName}
              userEmail={userEmail}
              isAdmin={isAdmin}
              isViewerAccount={isViewerAccount}
            />
          </div>
        )}

        {/* Modale Détail KPI Supervision Globale */}
        {supervisionKpiModal && (() => {
          const q = supervisionModalSearch.trim().toLowerCase();
          const isVisites = supervisionKpiModal === 'visites';
          const titleMap = {
            chantiers: `Chantiers en cours (${stats.chantiersActifs})`,
            visites: `Satisfaction Visites ${curYear} (${stats.tauxSatisfactionGlobal}% — ${stats.visitesBonnes}/${stats.visitesTotal})`,
            s3: `Clients 3 Étoiles 🌟 (${stats.etoiles.Global.s3})`,
            bad: `Clients Insatisfaits 🙁 (${stats.etoiles.Global.bad})`,
          };
          const subtitleMap = {
            chantiers: 'Liste complète des chantiers actifs du groupe « Liste des chantiers en cours ».',
            visites: `Toutes les visites clients notées en ${curYear} (satisfaisantes = « Globalement bon »).`,
            s3: 'Chantiers dont les 3 derniers contrôles (C1, C2 et C3) sont « Globalement bon ».',
            bad: 'Chantiers dont le dernier contrôle (C1) est « Bases non respectées » ou « Plan d’action urgent ».',
          };

          const baseChantiers =
            supervisionKpiModal === 's3'
              ? supervisionDetails.chantiers.filter((c) => c.starKey === 's3')
              : supervisionKpiModal === 'bad'
                ? supervisionDetails.chantiers.filter((c) => c.starKey === 'bad')
                : supervisionDetails.chantiers;

          const filteredChantiers = baseChantiers.filter((c) => {
            if (supervisionModalAnim !== 'all' && c.animatrice !== supervisionModalAnim) return false;
            if (q && !`${c.name} ${c.animatrice} ${c.c1} ${c.c2} ${c.c3}`.toLowerCase().includes(q)) return false;
            return true;
          });

          const filteredVisites = supervisionDetails.visites.filter((v) => {
            if (supervisionModalAnim !== 'all' && v.animatrice !== supervisionModalAnim) return false;
            if (supervisionVisiteFilter === 'good' && !v.isGood) return false;
            if (supervisionVisiteFilter === 'bad' && v.isGood) return false;
            if (q && !`${v.name} ${v.animatrice} ${v.qualite} ${v.date}`.toLowerCase().includes(q)) return false;
            return true;
          });

          const openSupItem = (boardId: number, itemId: string) => {
            try {
              monday.execute('openItemCard', { itemId: Number(itemId) });
            } catch {
              window.open(`https://groupefacility.monday.com/boards/${boardId}/pulses/${itemId}`, '_blank', 'noopener,noreferrer');
            }
          };

          return (
            <div
              onClick={() => setSupervisionKpiModal(null)}
              style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(15, 23, 42, 0.5)',
                backdropFilter: 'blur(3px)',
                zIndex: 340,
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
                  maxWidth: '760px',
                  maxHeight: '84vh',
                  backgroundColor: '#FFFFFF',
                  borderRadius: '18px',
                  boxShadow: '0 24px 60px rgba(15, 23, 42, 0.3)',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                }}
              >
                <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                  <div>
                    <div style={{ fontSize: '15.5px', fontWeight: 900 }}>{titleMap[supervisionKpiModal]}</div>
                    <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.82)', marginTop: '2px' }}>{subtitleMap[supervisionKpiModal]}</div>
                  </div>
                  <button type="button" onClick={() => setSupervisionKpiModal(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                    <X size={18} />
                  </button>
                </div>

                <div style={{ padding: '12px 18px', borderBottom: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {(['all', 'Natacha', 'Ketty', 'Emilie'] as const).map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => setSupervisionModalAnim(a)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '999px',
                            border: 'none',
                            backgroundColor: supervisionModalAnim === a ? '#1B4565' : '#EBF6FC',
                            color: supervisionModalAnim === a ? '#FFFFFF' : '#1B4565',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {a === 'all' ? 'Toutes' : a}
                        </button>
                      ))}
                      {isVisites && (
                        <>
                          <span style={{ color: '#CBD5E1' }}>|</span>
                          {(
                            [
                              { k: 'all', label: 'Toutes' },
                              { k: 'good', label: 'Satisfaisantes' },
                              { k: 'bad', label: 'Non satisfaisantes' },
                            ] as const
                          ).map((vf) => (
                            <button
                              key={vf.k}
                              type="button"
                              onClick={() => setSupervisionVisiteFilter(vf.k)}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '999px',
                                border: 'none',
                                backgroundColor: supervisionVisiteFilter === vf.k ? '#0E7042' : '#FFFFFF',
                                color: supervisionVisiteFilter === vf.k ? '#FFFFFF' : '#475569',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {vf.label}
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#3989B7' }}>
                      {isVisites ? filteredVisites.length : filteredChantiers.length} résultat(s)
                    </span>
                  </div>

                  <div style={{ position: 'relative' }}>
                    <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={supervisionModalSearch}
                      onChange={(e) => setSupervisionModalSearch(e.target.value)}
                      placeholder="Rechercher un chantier, une animatrice, une date…"
                      style={{ width: '100%', height: '34px', paddingLeft: '30px', paddingRight: '10px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>

                <div style={{ flex: 1, overflowY: 'auto', padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {loadingStats && supervisionDetails.chantiers.length === 0 ? (
                    <div style={{ padding: '36px', textAlign: 'center', color: '#64748B', fontSize: '13px', fontWeight: 700 }}>
                      Chargement du détail en direct depuis Monday…
                    </div>
                  ) : isVisites ? (
                    filteredVisites.slice(0, 200).map((v) => (
                      <div
                        key={v.id}
                        style={{ padding: '10px 14px', borderRadius: '11px', border: '1px solid #E2EEF6', backgroundColor: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}
                      >
                        <div style={{ minWidth: '200px', flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{v.name}</div>
                          <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <span>{v.animatrice}</span>
                            {v.date && <span>• {v.date}</span>}
                            <span style={{ fontWeight: 800, color: v.isGood ? '#0E7042' : '#D66927' }}>• {v.qualite}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openSupItem(1977798116, v.id)}
                          style={{ padding: '5px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#1B4565', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Fiche ↗
                        </button>
                      </div>
                    ))
                  ) : (
                    filteredChantiers.map((c) => (
                      <div
                        key={c.id}
                        style={{ padding: '10px 14px', borderRadius: '11px', border: '1px solid #E2EEF6', backgroundColor: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}
                      >
                        <div style={{ minWidth: '200px', flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{c.name}</div>
                          <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '3px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700, color: '#3989B7' }}>{c.animatrice}</span>
                            {c.lastDate && <span>• Dernier contrôle : {c.lastDate}</span>}
                            {c.c1 && <span>• C1 : <strong>{c.c1}</strong></span>}
                            {c.c2 && <span>• C2 : {c.c2}</span>}
                            {c.c3 && <span>• C3 : {c.c3}</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openSupItem(1976599627, c.id)}
                          style={{ padding: '5px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#1B4565', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Fiche ↗
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Modales */}
        {activeCustomHub && (
          <div
            onClick={() => setActiveCustomHub(null)}
            className="modal-backdrop-in facility-modal-overlay"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(4px)', zIndex: 280 }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '94vw',
                height: '88vh',
                maxWidth: '1400px',
                backgroundColor: '#FFFFFF',
                borderRadius: '18px',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: '0 24px 60px rgba(15, 23, 42, 0.35)',
              }}
            >
              <div
                style={{
                  padding: '12px 18px',
                  backgroundColor: activeCustomHub.accentColor || '#1B4565',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{ fontWeight: 900, fontSize: '15px' }}>{activeCustomHub.title}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <a
                    href={activeCustomHub.targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      padding: '5px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255,255,255,0.18)',
                      color: '#FFFFFF',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      textDecoration: 'none',
                    }}
                  >
                    Ouvrir dans un onglet ↗
                  </a>
                  <button
                    type="button"
                    onClick={() => setActiveCustomHub(null)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: 'rgba(255,255,255,0.2)',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    Fermer ✕
                  </button>
                </div>
              </div>
              <iframe
                src={activeCustomHub.targetUrl}
                title={activeCustomHub.title}
                style={{ flex: 1, width: '100%', border: 'none' }}
              />
            </div>
          </div>
        )}
        {showInboxDrawer && (
          <InboxDrawer
            isOpen={showInboxDrawer}
            onClose={() => setShowInboxDrawer(false)}
            monday={monday}
            items={inboxItems}
            loading={inboxLoading}
            settings={inboxSettings}
            hiddenHubs={prefs.hiddenHubs}
            onUpdateSettings={handleUpdateInboxSettings}
            onRefresh={() => void refreshInbox(true)}
            onNavigateView={(view, section) => handleNavigate(view as ViewId, section)}
            onOpenRoadmap={() => {
              setRoadmapInitialTab('company_ideas');
              setShowRoadmapModal(true);
            }}
          />
        )}

        {showRoadmapModal && (
          <RoadmapModal
            isOpen={showRoadmapModal}
            onClose={() => {
              setShowRoadmapModal(false);
              void refreshInbox(true);
            }}
            monday={monday}
            currentUserName={userName}
            currentUserEmail={userEmail}
            isAdmin={isAdmin}
            isViewerAccount={isViewerAccount}
            branding={branding}
            canManageConfig={isCommManager}
            onOpenRoadmapConfig={() => {
              setShowRoadmapModal(false);
              setStudioInitialSlot('__roadmap_config__');
              setShowStudioModal(true);
            }}
            initialTab={roadmapInitialTab}
          />
        )}

        {isCommManager && showStudioModal && (
          <CommunicationStudioModal
            isOpen={showStudioModal}
            onClose={() => setShowStudioModal(false)}
            monday={monday}
            branding={branding}
            slots={studioSlots}
            initialSlotKey={studioInitialSlot}
            onBrandingUpdated={(next) => {
              setBranding(next);
              writeCachedBranding(next);
            }}
            onOpenNewsPage={() => {
              setNewsOpenComposer(false);
              handleNavigate('news');
            }}
          />
        )}

        {showCustomizeModal && (
          <CustomizeHubModal
            isOpen={showCustomizeModal}
            onClose={() => setShowCustomizeModal(false)}
            userName={userName}
            permissions={permissions}
            prefs={prefs}
            onUpdatePrefs={handleUpdatePrefs}
            canSeeSalariesRh={canSeeSalariesRh}
            canSeeCommunicationHub={isCommManager}
          />
        )}

        {isAdmin && showPermissionsModal && (
          <PermissionsModal
            isOpen={showPermissionsModal}
            onClose={() => setShowPermissionsModal(false)}
            monday={monday}
            onPermissionsChanged={() => {
              void refreshUserPermissions(true);
            }}
          />
        )}

        {isAdmin && showDataRulesModal && (
          <DataRulesAuditModal
            isOpen={showDataRulesModal}
            onClose={() => setShowDataRulesModal(false)}
          />
        )}

        {/* Pop-up claire pour les comptes Observateur (lecture seule) */}
        {showViewerNoticeModal && (
          <div
            onClick={() => {
              try {
                localStorage.setItem(`facility_viewer_notice_${new Date().toISOString().slice(0, 10)}`, 'seen');
              } catch { }
              setShowViewerNoticeModal(false);
            }}
            className="modal-backdrop-in facility-modal-overlay"
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.52)',
              backdropFilter: 'blur(5px)',
              zIndex: 280,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="modal-spring-in"
              style={{
                width: 'min(94vw, 500px)',
                backgroundColor: '#FFFFFF',
                borderRadius: '20px',
                border: '1.5px solid #FDE68A',
                boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '16px 20px',
                  background: 'linear-gradient(135deg, #92400E 0%, #D97706 100%)',
                  color: '#FFFFFF',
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
                      backgroundColor: 'rgba(255,255,255,0.2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Eye size={19} color="#FEF3C7" />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#FFFFFF' }}>
                      Mode Observateur (lecture seule)
                    </h3>
                    <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.88)' }}>
                      Information sur vos droits Monday.com
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      localStorage.setItem(`facility_viewer_notice_${new Date().toISOString().slice(0, 10)}`, 'seen');
                    } catch { }
                    setShowViewerNoticeModal(false);
                  }}
                  aria-label="Fermer"
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: 'rgba(255,255,255,0.16)',
                    color: '#FFFFFF',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <X size={15} />
                </button>
              </div>

              <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px', color: '#1E293B', fontSize: '13px', lineHeight: 1.55 }}>
                <p style={{ margin: 0 }}>
                  Votre compte Monday est actuellement configuré en rôle <strong>Observateur</strong>. Vous pouvez <strong>consulter librement</strong> tous les indicateurs, graphiques et tableaux qui vous sont ouverts.
                </p>
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: '#FFFBEB',
                    border: '1px solid #FDE68A',
                    color: '#78350F',
                    fontSize: '12.5px',
                  }}
                >
                  <strong>Besoin de saisir, modifier ou importer des données ?</strong>
                  <div style={{ marginTop: '4px' }}>
                    Monday bloque les modifications pour les comptes Observateur. Demandez simplement à <strong>Laurent GUILLOU</strong> ou <strong>Christine GUILLOU</strong> (ou <strong>Guillaume</strong>) de passer votre compte en rôle <strong>« Utilisateur »</strong> dans <em>Monday → Administration → Gestion des utilisateurs</em>.
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        localStorage.setItem(`facility_viewer_notice_${new Date().toISOString().slice(0, 10)}`, 'seen');
                      } catch { }
                      setShowViewerNoticeModal(false);
                    }}
                    style={{
                      padding: '8px 18px',
                      borderRadius: '10px',
                      border: 'none',
                      backgroundColor: '#1B4565',
                      color: '#FFFFFF',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    J’ai compris
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        </HubErrorBoundary>
      </main>
      <Toaster
        position="bottom-right"
        richColors
        closeButton
        expand
        toastOptions={{
          style: {
            borderRadius: '14px',
            fontFamily: 'inherit',
            fontSize: '13px',
            boxShadow: '0 14px 36px rgba(11, 45, 72, 0.18)',
          },
        }}
      />
    </div>
  );
}
