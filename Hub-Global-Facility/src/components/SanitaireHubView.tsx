import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  Snowflake,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import FacilitySelect from './FacilitySelect';
import {
  ANOMALY_STATUT_OPTIONS,
  BOARD_SANITAIRE_ANOMALIES_ID,
  BOARD_SANITAIRE_PASSAGES_ID,
  BOARD_SANITAIRE_SITES_ID,
  CRENEAU_OPTIONS,
  DAY_KEYS_ORDER,
  DEFAULT_FORM_CONFIG,
  DayKey,
  NameDisplayFormat,
  PASSAGES_JOUR_OPTIONS,
  SAISON_SITE_OPTIONS,
  SANITAIRE_BRIDGE_BASE,
  SECTEUR_OPTIONS,
  STATUT_SITE_OPTIONS,
  SanitaireAgentsConfig,
  SanitaireAnomaly,
  SanitaireDashboardData,
  SanitaireFormConfig,
  SanitaireSite,
  SanitaireTourConfig,
  TourDirection,
  buildFoCommu003Rows,
  createSanitaireSite,
  exportFoCommu003Excel,
  fetchSanitaireAgentsConfig,
  fetchSanitaireDashboardData,
  fetchSanitaireTourConfig,
  generateQrDataUrl,
  getTodayParisIso,
  isSiteActiveOnDay,
  parseJoursActifs,
  printFoCommu003Pdf,
  printQrCodesSheet,
  saveSanitaireAgentsConfig,
  saveSanitaireTourConfig,
  sendSanitaireEndOfTourReport,
  serializeJoursActifs,
  updateSanitaireAnomalyStatus,
  updateSanitaireSite,
} from '../services/sanitaireService';

function LocalQrImg({
  url,
  size = 130,
  alt,
  style,
  onClick,
}: {
  url: string;
  size?: number;
  alt: string;
  style?: React.CSSProperties;
  onClick?: () => void;
}) {
  const [src, setSrc] = useState<string>('');
  useEffect(() => {
    let alive = true;
    generateQrDataUrl(url, size * 2)
      .then((d) => {
        if (alive) setSrc(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [url, size]);
  if (!src) {
    return (
      <div
        onClick={onClick}
        style={{
          ...style,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#F8FAFC',
          color: '#94A3B8',
          fontSize: '10px',
          fontWeight: 700,
        }}
      >
        QR...
      </div>
    );
  }
  return <img src={src} alt={alt} style={style} onClick={onClick} />;
}

interface SanitaireHubViewProps {
  monday: any;
  currentUserName?: string;
}

type SanitaireTab = 'pilotage' | 'sanitaires' | 'cahier' | 'anomalies';

export default function SanitaireHubView({ monday, currentUserName }: SanitaireHubViewProps) {
  const [data, setData] = useState<SanitaireDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingStatutSiteId, setUpdatingStatutSiteId] = useState<string | null>(null);
  const [justSavedSiteId, setJustSavedSiteId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<SanitaireTab>('pilotage');

  // Filtres Pilotage du jour
  const [selectedSectors, setSelectedSectors] = useState<string[]>([]);
  const [saisonMode, setSaisonMode] = useState<'Hiver' | 'Été'>('Hiver');
  const [directionMode, setDirectionMode] = useState<'normal' | 'inverse'>('normal');
  const [onlyScheduledToday, setOnlyScheduledToday] = useState<boolean>(true);
  const [sendingReport, setSendingReport] = useState(false);

  // Filtres Sanitaires & QR
  const [siteSearch, setSiteSearch] = useState('');
  const [siteSectorFilter, setSiteSectorFilter] = useState('ALL');
  const [qrPreviewSite, setQrPreviewSite] = useState<SanitaireSite | null>(null);
  const [togglingDayKey, setTogglingDayKey] = useState<string | null>(null);

  // Modale Création / Édition Sanitaire
  const [editingSite, setEditingSite] = useState<SanitaireSite | null>(null);
  const [creatingSite, setCreatingSite] = useState(false);
  const [savingSite, setSavingSite] = useState(false);
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formSecteur, setFormSecteur] = useState('Saint-Nazaire');
  const [formOrdre, setFormOrdre] = useState('1');
  const [formStatut, setFormStatut] = useState('Actif');
  const [formSaison, setFormSaison] = useState("Toute l'année");
  const [formPassagesJour, setFormPassagesJour] = useState('1 passage');
  const [formCreneau, setFormCreneau] = useState('Matin');
  const [formJoursActifs, setFormJoursActifs] = useState<DayKey[]>(DAY_KEYS_ORDER.map((d) => d.key));
  const [formTel02, setFormTel02] = useState('02 40 00 40 00');
  const [formEmailClient, setFormEmailClient] = useState('guillaume.daniel@viacesi.fr');
  const [formConsigne, setFormConsigne] = useState('');

  // Onglet Cahier FO-COMMU003
  const todayIso = useMemo(() => getTodayParisIso(), []);
  const [foSiteCode, setFoSiteCode] = useState<string>('');
  const [foMonth, setFoMonth] = useState<string>(todayIso.slice(0, 7));

  // Onglet Anomalies
  const [anomTypeFilter, setAnomTypeFilter] = useState('ALL');
  const [anomStatusFilter, setAnomStatusFilter] = useState('ALL');
  const [updatingAnomId, setUpdatingAnomId] = useState<string | null>(null);
  const [photoLightbox, setPhotoLightbox] = useState<{ url: string; title: string } | null>(null);

  // Modale gestion des agents de la tournée (liste Prénoms du select QR mobile)
  const [agentsModalOpen, setAgentsModalOpen] = useState(false);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [agentsSaving, setAgentsSaving] = useState(false);
  const [agentsMode, setAgentsMode] = useState<'custom' | 'all_active'>('all_active');
  const [agentsNameFormat, setAgentsNameFormat] = useState<NameDisplayFormat>('first_initial');
  const [agentsList, setAgentsList] = useState<string[]>([]);
  const [agentsAllowFreeText, setAgentsAllowFreeText] = useState(true);
  const [companyActiveAgents, setCompanyActiveAgents] = useState<string[]>([]);
  const [effectiveAgentsCount, setEffectiveAgentsCount] = useState<number | null>(null);
  const [pickCompanyAgent, setPickCompanyAgent] = useState('');
  const [customAgentInput, setCustomAgentInput] = useState('');
  const [agentsMetaInfo, setAgentsMetaInfo] = useState<SanitaireAgentsConfig | null>(null);

  // Configuration des tournées, sens par jour (Lun..Dim) & Top 6 priorités par client
  const [tourConfig, setTourConfig] = useState<SanitaireTourConfig | null>(null);
  const [todayDayInfo, setTodayDayInfo] = useState<{ dayKey: DayKey; dayLabel: string }>({
    dayKey: 'lun',
    dayLabel: 'Lundi',
  });
  const [toursModalOpen, setToursModalOpen] = useState(false);
  const [savingToursConfig, setSavingToursConfig] = useState(false);
  const [newSectorInput, setNewSectorInput] = useState('');
  const [draftCustomSectors, setDraftCustomSectors] = useState<string[]>([]);
  const [draftDayDirs, setDraftDayDirs] = useState<Record<string, Partial<Record<DayKey, TourDirection>>>>({});
  const [draftDayStarts, setDraftDayStarts] = useState<Record<string, Partial<Record<DayKey, string>>>>({});
  const [reorderSector, setReorderSector] = useState<string>('Saint-Nazaire');
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  const [top6ModalOpen, setTop6ModalOpen] = useState(false);
  const [top6TargetSector, setTop6TargetSector] = useState<string>('__DEFAULT__');
  const [draftDefaultTop6, setDraftDefaultTop6] = useState<string[]>([]);
  const [draftSectorTop6, setDraftSectorTop6] = useState<Record<string, string[]>>({});
  const [savingTop6, setSavingTop6] = useState(false);

  // Modale Personnalisation du formulaire QR mobile (pour Émilie / Responsables de secteur)
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [draftFormConfig, setDraftFormConfig] = useState<SanitaireFormConfig>({ ...DEFAULT_FORM_CONFIG });
  const [newAnomalyOpt, setNewAnomalyOpt] = useState('');
  const [newClosureOpt, setNewClosureOpt] = useState('');
  const [savingFormConfig, setSavingFormConfig] = useState(false);

  const flashSavedSite = useCallback((siteId: string) => {
    setJustSavedSiteId(siteId);
    window.setTimeout(() => {
      setJustSavedSiteId((cur) => (cur === siteId ? null : cur));
    }, 1800);
  }, []);

  const showToast = useCallback((kind: 'ok' | 'err', title: string, description?: string) => {
    if (kind === 'ok') {
      toast.success(title, { description, duration: 3600 });
    } else {
      toast.error(title, { description, duration: 4800 });
    }
  }, []);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const res = await fetchSanitaireDashboardData(monday);
        setData(res);
        setSelectedSectors((prev) => {
          if (prev.length > 0) return prev;
          return Array.from(new Set(res.sites.map((s) => s.secteur)));
        });
        setFoSiteCode((prev) => prev || res.sites[0]?.code || '');
      } catch (err: any) {
        setError(err?.message || 'Impossible de charger les tableaux de test Tournée Sanitaire.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [monday]
  );

  const loadTourConfig = useCallback(async () => {
    try {
      const payload = await fetchSanitaireTourConfig();
      setTourConfig(payload.config);
      setTodayDayInfo(payload.today);
    } catch {
      // ignore if bridge momentarily unavailable
    }
  }, []);

  useEffect(() => {
    void loadData(false);
    void loadTourConfig();
  }, [loadData, loadTourConfig]);

  const loadAgentsConfig = useCallback(async () => {
    setAgentsLoading(true);
    try {
      const payload = await fetchSanitaireAgentsConfig();
      setAgentsMetaInfo(payload.config);
      setAgentsMode(payload.config.mode);
      setAgentsNameFormat(payload.config.nameFormat || 'first_initial');
      setAgentsList(payload.config.agents || []);
      setAgentsAllowFreeText(payload.config.allowFreeText !== false);
      setCompanyActiveAgents(payload.companyActiveAgents || []);
      setEffectiveAgentsCount(payload.effectiveAgents.length);
    } catch (err: any) {
      showToast('err', err?.message || 'Impossible de charger la liste des agents tournée.');
    } finally {
      setAgentsLoading(false);
    }
  }, [showToast]);

  const openAgentsModal = () => {
    setAgentsModalOpen(true);
    void loadAgentsConfig();
  };

  const openToursModal = () => {
    setDraftCustomSectors(tourConfig?.customSectors || []);
    setDraftDayDirs(JSON.parse(JSON.stringify(tourConfig?.sectorDayDirections || {})));
    setDraftDayStarts(JSON.parse(JSON.stringify(tourConfig?.sectorDayStartCode || {})));
    const firstSec = allSectors[0] || 'Saint-Nazaire';
    setReorderSector(firstSec);
    setNewSectorInput('');
    setToursModalOpen(true);
    void loadTourConfig();
  };

  const openFormConfigModal = () => {
    const cur = tourConfig?.formConfig || DEFAULT_FORM_CONFIG;
    setDraftFormConfig({
      anomalyOptions: [...(cur.anomalyOptions || DEFAULT_FORM_CONFIG.anomalyOptions)],
      closureReasons: [...(cur.closureReasons || DEFAULT_FORM_CONFIG.closureReasons)],
      showSdf: cur.showSdf !== false,
      showTag: cur.showTag !== false,
      showClosure: cur.showClosure !== false,
      showPhoto: cur.showPhoto !== false,
      showTop6: cur.showTop6 !== false,
    });
    setNewAnomalyOpt('');
    setNewClosureOpt('');
    setFormModalOpen(true);
    void loadTourConfig();
  };

  const handleSaveFormConfig = async () => {
    if (draftFormConfig.anomalyOptions.length === 0) {
      showToast('err', 'Conservez au moins une anomalie dans la liste.');
      return;
    }
    setSavingFormConfig(true);
    try {
      const saved = await saveSanitaireTourConfig({
        formConfig: draftFormConfig,
        updatedBy: currentUserName || 'Responsable de secteur',
      });
      setTourConfig(saved);
      showToast('ok', 'Formulaire QR mobile personnalisé et actif immédiatement.');
      setFormModalOpen(false);
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur lors de la sauvegarde du formulaire.');
    } finally {
      setSavingFormConfig(false);
    }
  };

  const setSectorDayStart = (sec: string, dayKey: DayKey, code: string) => {
    setDraftDayStarts((prev) => ({
      ...prev,
      [sec]: {
        ...(prev[sec] || {}),
        [dayKey]: code,
      },
    }));
  };

  const handleQuickToggleSiteDay = async (site: SanitaireSite, dayKey: DayKey) => {
    const cur = parseJoursActifs(site.joursActifs);
    const has = cur.includes(dayKey);
    if (has && cur.length <= 1) {
      showToast('err', 'Un sanitaire doit avoir au moins 1 jour actif (sinon passez-le en « En pause »).');
      return;
    }
    const nextDays = has ? cur.filter((d) => d !== dayKey) : [...cur, dayKey];
    const serialized = serializeJoursActifs(nextDays);
    const key = `${site.id}:${dayKey}`;
    setTogglingDayKey(key);
    try {
      await updateSanitaireSite(monday, site.id, { joursActifs: serialized });
      setData((prev) =>
        prev
          ? {
              ...prev,
              sites: prev.sites.map((x) => (x.id === site.id ? { ...x, joursActifs: serialized } : x)),
            }
          : prev
      );
      flashSavedSite(site.id);
      showToast('ok', 'Planning hebdomadaire mis à jour', `${site.name} ➔ ${serialized.replace(/,/g, ' · ')}`);
    } catch (err: any) {
      showToast('err', 'Impossible de modifier les jours actifs', err?.message);
    } finally {
      setTogglingDayKey(null);
    }
  };

  const handleAddSectorDraft = () => {
    const clean = newSectorInput.trim();
    if (!clean) return;
    if (!allSectorOptions.includes(clean)) {
      setDraftCustomSectors((prev) => Array.from(new Set([...prev, clean])));
    }
    setNewSectorInput('');
  };

  const handleRemoveCustomSectorDraft = (sec: string) => {
    setDraftCustomSectors((prev) => prev.filter((x) => x !== sec));
  };

  const toggleSectorDayDir = (sec: string, dayKey: DayKey) => {
    setDraftDayDirs((prev) => {
      const cur = prev[sec]?.[dayKey] || 'normal';
      const next: TourDirection = cur === 'normal' ? 'inverse' : 'normal';
      return {
        ...prev,
        [sec]: {
          ...(prev[sec] || {}),
          [dayKey]: next,
        },
      };
    });
  };

  const handleSaveToursConfig = async () => {
    setSavingToursConfig(true);
    try {
      const saved = await saveSanitaireTourConfig({
        customSectors: draftCustomSectors,
        sectorDayDirections: draftDayDirs,
        sectorDayStartCode: draftDayStarts,
        updatedBy: currentUserName || 'Responsable de secteur',
      });
      setTourConfig(saved);
      showToast('ok', 'Tournées, sens et points de départ par jour enregistrés (actifs sur mobile).');
      setToursModalOpen(false);
    } catch (err: any) {
      showToast('err', err?.message || 'Impossible d’enregistrer la configuration des tournées.');
    } finally {
      setSavingToursConfig(false);
    }
  };

  const handleMoveSiteOrder = async (sectorSites: SanitaireSite[], index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= sectorSites.length) return;
    const a = sectorSites[index];
    const b = sectorSites[targetIdx];
    const ordA = b.ordre === a.ordre ? index + 1 + delta : b.ordre;
    const ordB = b.ordre === a.ordre ? index + 1 : a.ordre;
    setReorderingId(a.id);
    try {
      await Promise.all([
        updateSanitaireSite(monday, a.id, { ordre: ordA }),
        updateSanitaireSite(monday, b.id, { ordre: ordB }),
      ]);
      showToast('ok', `Ordre mis à jour : ${a.name} ➔ #${ordA}`);
      await loadData(true);
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur lors du réordonnancement.');
    } finally {
      setReorderingId(null);
    }
  };

  const openTop6Modal = () => {
    setDraftDefaultTop6(
      tourConfig?.defaultTop6 && tourConfig.defaultTop6.length > 0
        ? [...tourConfig.defaultTop6]
        : [
            '1. Cuvette, abattant, urinoir & chasse d’eau propres et fonctionnels',
            '2. Lavabo, robinetterie, miroir & sèche-mains impeccables',
            '3. Consommables réapprovisionnés (papier toilette, savon, sacs)',
            '4. Sols balayés, lavés et sans flaques (sécurité glissade)',
            '5. Poubelles vidées, parois & poignées désinfectées (zéro odeur)',
            '6. Sécurité & accès vérifiés (éclairage, serrure PMR, zéro tag / dégradation)',
          ]
    );
    setDraftSectorTop6(JSON.parse(JSON.stringify(tourConfig?.sectorTop6 || {})));
    setTop6TargetSector('__DEFAULT__');
    setTop6ModalOpen(true);
    void loadTourConfig();
  };

  const currentTop6Items = useMemo(() => {
    if (top6TargetSector === '__DEFAULT__') return draftDefaultTop6;
    return draftSectorTop6[top6TargetSector] || draftDefaultTop6;
  }, [top6TargetSector, draftDefaultTop6, draftSectorTop6]);

  const setCurrentTop6Items = (nextItems: string[]) => {
    if (top6TargetSector === '__DEFAULT__') {
      setDraftDefaultTop6(nextItems);
    } else {
      setDraftSectorTop6((prev) => ({ ...prev, [top6TargetSector]: nextItems }));
    }
  };

  const handleSaveTop6 = async () => {
    const cleanDefault = draftDefaultTop6.map((s) => s.trim()).filter(Boolean);
    if (cleanDefault.length === 0) {
      showToast('err', 'Ajoutez au moins une priorité dans le modèle général.');
      return;
    }
    const cleanSectorMap: Record<string, string[]> = {};
    for (const [k, arr] of Object.entries(draftSectorTop6)) {
      const cleaned = arr.map((s) => s.trim()).filter(Boolean);
      if (cleaned.length > 0) cleanSectorMap[k] = cleaned;
    }
    setSavingTop6(true);
    try {
      const saved = await saveSanitaireTourConfig({
        defaultTop6: cleanDefault,
        sectorTop6: cleanSectorMap,
        updatedBy: currentUserName || 'Responsable de secteur',
      });
      setTourConfig(saved);
      showToast('ok', 'Priorités client enregistrées (visibles instantanément au scan QR).');
      setTop6ModalOpen(false);
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur lors de la sauvegarde des priorités.');
    } finally {
      setSavingTop6(false);
    }
  };

  const handleAddAgentFromCompany = () => {
    const val = pickCompanyAgent.trim();
    if (!val) return;
    setAgentsList((prev) =>
      Array.from(new Set([...prev, val])).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
    );
    setPickCompanyAgent('');
    if (agentsMode === 'all_active') setAgentsMode('custom');
  };

  const handleAddCustomAgent = () => {
    const val = customAgentInput.trim();
    if (!val) return;
    setAgentsList((prev) =>
      Array.from(new Set([...prev, val])).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
    );
    setCustomAgentInput('');
    if (agentsMode === 'all_active') setAgentsMode('custom');
  };

  const handleRemoveAgent = (name: string) => {
    setAgentsList((prev) => prev.filter((x) => x !== name));
  };

  const handleSaveAgents = async () => {
    if (agentsMode === 'custom' && agentsList.length === 0) {
      showToast('err', 'Ajoutez au moins un agent ou choisissez « Tous les salariés en poste ».');
      return;
    }
    setAgentsSaving(true);
    try {
      const res = await saveSanitaireAgentsConfig({
        mode: agentsMode,
        nameFormat: agentsNameFormat,
        agents: agentsList,
        allowFreeText: agentsAllowFreeText,
        updatedBy: currentUserName || 'Animatrice / Admin',
      });
      setAgentsMetaInfo(res.config);
      setEffectiveAgentsCount(res.effectiveAgents.length);
      showToast(
        'ok',
        `Liste des agents QR mise à jour (${res.effectiveAgents.length} prénom(s) affiché(s) dans le select mobile).`
      );
      setAgentsModalOpen(false);
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur lors de la sauvegarde de la liste.');
    } finally {
      setAgentsSaving(false);
    }
  };

  const allSectors = useMemo(
    () =>
      Array.from(
        new Set([
          ...(data?.sites || []).map((s) => s.secteur),
          ...(tourConfig?.customSectors || []),
        ])
      ),
    [data, tourConfig]
  );

  const allSectorOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...SECTEUR_OPTIONS,
          ...(data?.sites || []).map((s) => s.secteur),
          ...(tourConfig?.customSectors || []),
          ...draftCustomSectors,
        ])
      ),
    [data, tourConfig, draftCustomSectors]
  );

  const todayPassages = useMemo(
    () => (data?.passages || []).filter((p) => p.date === todayIso),
    [data, todayIso]
  );

  const todayPassagesByCode = useMemo(() => {
    const map = new Map<string, typeof todayPassages>();
    for (const p of todayPassages) {
      const arr = map.get(p.code) || [];
      arr.push(p);
      map.set(p.code, arr);
    }
    return map;
  }, [todayPassages]);

  // Sites de la tournée du jour filtrés par secteurs + saison + jours actifs + sens & point de départ du jour
  const tourSites = useMemo(() => {
    if (!data) return [];
    let list = data.sites.filter((s) => selectedSectors.includes(s.secteur));
    list = list.filter((s) =>
      saisonMode === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement'
    );
    if (onlyScheduledToday) {
      list = list.filter((s) => isSiteActiveOnDay(s, todayDayInfo.dayKey));
    }

    const bySec = new Map<string, SanitaireSite[]>();
    for (const s of list) {
      const arr = bySec.get(s.secteur) || [];
      arr.push(s);
      bySec.set(s.secteur, arr);
    }
    const ordered: SanitaireSite[] = [];
    for (const [sec, arr] of bySec.entries()) {
      let seq = [...arr].sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code));
      if (directionMode === 'inverse') seq = seq.reverse();
      const startCode = (tourConfig?.sectorDayStartCode?.[sec]?.[todayDayInfo.dayKey] || '').toUpperCase();
      if (startCode) {
        const idx = seq.findIndex((x) => x.code === startCode);
        if (idx > 0) seq = [...seq.slice(idx), ...seq.slice(0, idx)];
      }
      ordered.push(...seq);
    }
    return ordered;
  }, [data, selectedSectors, saisonMode, directionMode, onlyScheduledToday, todayDayInfo.dayKey, tourConfig]);

  const tourActiveSites = useMemo(() => tourSites.filter((s) => s.statut === 'Actif'), [tourSites]);
  const tourDoneSites = useMemo(
    () => tourActiveSites.filter((s) => (todayPassagesByCode.get(s.code) || []).length > 0),
    [tourActiveSites, todayPassagesByCode]
  );
  const tourMissingSites = useMemo(
    () => tourActiveSites.filter((s) => (todayPassagesByCode.get(s.code) || []).length === 0),
    [tourActiveSites, todayPassagesByCode]
  );
  const openAnomaliesCount = useMemo(
    () => (data?.anomalies || []).filter((a) => a.statut !== 'Résolu').length,
    [data]
  );

  const openAnomaliesByCode = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of data?.anomalies || []) {
      if (a.statut !== 'Résolu') {
        map.set(a.code, (map.get(a.code) || 0) + 1);
      }
    }
    return map;
  }, [data]);

  const toggleSector = (sec: string) => {
    setSelectedSectors((prev) =>
      prev.includes(sec) ? prev.filter((x) => x !== sec) : [...prev, sec]
    );
  };

  const handleSendTourReport = async () => {
    if (selectedSectors.length === 0) {
      showToast('err', 'Sélectionnez au moins un secteur.');
      return;
    }
    setSendingReport(true);
    try {
      const res = await sendSanitaireEndOfTourReport({
        secteurs: selectedSectors,
        saison: saisonMode,
        salarie: currentUserName || 'Guillaume (TEST)',
      });
      if (res.sentReports.length === 0) {
        showToast('err', 'Aucun rapport envoyé (vérifiez les e-mails clients des sanitaires).');
      } else {
        showToast(
          'ok',
          `${res.sentReports.length} rapport(s) envoyé(s) : ${res.sentReports
            .map((r) => `${r.secteur} ➔ ${r.toEmail}`)
            .join(', ')}`
        );
      }
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur lors de l’envoi du rapport.');
    } finally {
      setSendingReport(false);
    }
  };

  // Ouverture création / édition d'un sanitaire
  const openCreateModal = () => {
    const existingNums = (data?.sites || [])
      .map((s) => Number((s.code.match(/(\d+)/) || [])[1] || 0))
      .filter((n) => n > 0);
    const nextNum = (existingNums.length > 0 ? Math.max(...existingNums) : 0) + 1;
    setEditingSite(null);
    setFormCode(`SAN-${String(nextNum).padStart(3, '0')}`);
    setFormName('');
    setFormSecteur('Saint-Nazaire');
    setFormOrdre(String(nextNum));
    setFormStatut('Actif');
    setFormSaison("Toute l'année");
    setFormPassagesJour('1 passage');
    setFormCreneau('Matin');
    setFormJoursActifs(DAY_KEYS_ORDER.map((d) => d.key));
    setFormTel02('02 40 00 40 00');
    setFormEmailClient('guillaume.daniel@viacesi.fr');
    setFormConsigne('');
    setCreatingSite(true);
  };

  const openEditModal = (site: SanitaireSite) => {
    setCreatingSite(false);
    setEditingSite(site);
    setFormCode(site.code);
    setFormName(site.name);
    setFormSecteur(site.secteur);
    setFormOrdre(String(site.ordre));
    setFormStatut(site.statut);
    setFormSaison(site.saison);
    setFormPassagesJour(site.passagesJourLabel);
    setFormCreneau(site.creneau);
    setFormJoursActifs(parseJoursActifs(site.joursActifs));
    setFormTel02(site.tel02);
    setFormEmailClient(site.emailClient);
    setFormConsigne(site.consigne);
  };

  const handleSaveSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formCode.trim()) {
      showToast('err', 'Le nom et le code du sanitaire sont obligatoires.');
      return;
    }
    setSavingSite(true);
    try {
      const joursStr = serializeJoursActifs(formJoursActifs);
      if (creatingSite) {
        await createSanitaireSite(monday, {
          code: formCode,
          name: formName,
          secteur: formSecteur,
          ordre: Number(formOrdre) || 1,
          statut: formStatut,
          saison: formSaison,
          passagesJourLabel: formPassagesJour,
          creneau: formCreneau,
          joursActifs: joursStr,
          tel02: formTel02,
          emailClient: formEmailClient,
          consigne: formConsigne,
        });
        showToast('ok', 'Sanitaire créé avec son QR Code', `${formCode.toUpperCase()} · ${formName.trim()} (${formSecteur})`);
      } else if (editingSite) {
        const editedId = editingSite.id;
        await updateSanitaireSite(monday, editedId, {
          name: formName,
          secteur: formSecteur,
          ordre: Number(formOrdre) || 1,
          statut: formStatut,
          saison: formSaison,
          passagesJourLabel: formPassagesJour,
          creneau: formCreneau,
          joursActifs: joursStr,
          tel02: formTel02,
          emailClient: formEmailClient,
          consigne: formConsigne,
        });
        flashSavedSite(editedId);
        showToast('ok', 'Sanitaire mis à jour', `${editingSite.code} · ${formName.trim()} synchronisé avec Monday & QR`);
      }
      setCreatingSite(false);
      setEditingSite(null);
      await loadData(true);
    } catch (err: any) {
      showToast('err', 'Impossible de sauvegarder le sanitaire', err?.message);
    } finally {
      setSavingSite(false);
    }
  };

  const handleQuickStatutToggle = async (site: SanitaireSite, nextStatut: string) => {
    if (site.statut === nextStatut || updatingStatutSiteId === site.id) return;
    setUpdatingStatutSiteId(site.id);
    // Mise à jour optimiste immédiate pour une sensation ultra-fluide
    const prevStatut = site.statut;
    setData((prev) =>
      prev
        ? {
            ...prev,
            sites: prev.sites.map((x) => (x.id === site.id ? { ...x, statut: nextStatut } : x)),
          }
        : prev
    );
    try {
      await updateSanitaireSite(monday, site.id, { statut: nextStatut });
      flashSavedSite(site.id);
      showToast('ok', `Statut passé en « ${nextStatut} »`, `${site.name} (${site.code})`);
    } catch (err: any) {
      // Rollback propre en cas d'erreur Monday
      setData((prev) =>
        prev
          ? {
              ...prev,
              sites: prev.sites.map((x) => (x.id === site.id ? { ...x, statut: prevStatut } : x)),
            }
          : prev
      );
      showToast('err', 'Erreur mise à jour statut', err?.message);
    } finally {
      setUpdatingStatutSiteId(null);
    }
  };

  const handleAnomalyStatutChange = async (anom: SanitaireAnomaly, nextStatut: string) => {
    setUpdatingAnomId(anom.id);
    try {
      await updateSanitaireAnomalyStatus(monday, anom.id, nextStatut);
      showToast('ok', `Incident passé en « ${nextStatut} »`);
      await loadData(true);
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur mise à jour incident.');
    } finally {
      setUpdatingAnomId(null);
    }
  };

  const filteredSites = useMemo(() => {
    if (!data) return [];
    const q = siteSearch.trim().toLowerCase();
    return data.sites.filter((s) => {
      if (siteSectorFilter !== 'ALL' && s.secteur !== siteSectorFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.secteur.toLowerCase().includes(q) ||
        s.consigne.toLowerCase().includes(q)
      );
    });
  }, [data, siteSearch, siteSectorFilter]);

  // Options de mois pour FO-COMMU003 (mois courant + mois présents dans l'historique)
  const foMonthOptions = useMemo(() => {
    const set = new Set<string>([todayIso.slice(0, 7)]);
    for (const p of data?.passages || []) {
      if (p.date && p.date.length >= 7) set.add(p.date.slice(0, 7));
    }
    return Array.from(set)
      .sort((a, b) => b.localeCompare(a))
      .map((ym) => {
        const [y, m] = ym.split('-');
        const lbl = new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('fr-FR', {
          month: 'long',
          year: 'numeric',
        });
        return { value: ym, label: lbl.charAt(0).toUpperCase() + lbl.slice(1) };
      });
  }, [data, todayIso]);

  const foSelectedSite = useMemo(
    () => (data?.sites || []).find((s) => s.code === foSiteCode) || data?.sites[0] || null,
    [data, foSiteCode]
  );

  const foRows = useMemo(() => {
    if (!data || !foSelectedSite) return [];
    return buildFoCommu003Rows(data.passages, foSelectedSite.code, foMonth);
  }, [data, foSelectedSite, foMonth]);

  const filteredAnomalies = useMemo(() => {
    return (data?.anomalies || []).filter((a) => {
      if (anomTypeFilter !== 'ALL' && a.type !== anomTypeFilter) return false;
      if (anomStatusFilter !== 'ALL' && a.statut !== anomStatusFilter) return false;
      return true;
    });
  }, [data, anomTypeFilter, anomStatusFilter]);

  const pctDone =
    tourActiveSites.length > 0
      ? Math.round((tourDoneSites.length / tourActiveSites.length) * 100)
      : 0;

  return (
    <div style={{ padding: '16px', maxWidth: '1380px', margin: '0 auto' }}>
      {/* HEADER PRINCIPAL */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0B2D48 0%, #114A70 55%, #0097D7 100%)',
          borderRadius: '18px',
          padding: '18px 20px',
          color: '#FFFFFF',
          boxShadow: '0 8px 24px rgba(11, 45, 72, 0.18)',
          marginBottom: '16px',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '13px',
                background: 'rgba(255,255,255,0.16)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <QrCode size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 900, letterSpacing: '-0.02em' }}>
                  Hub Tournée Sanitaire
                </h2>
                <span
                  style={{
                    background: '#F59E0B',
                    color: '#0B2D48',
                    fontSize: '10.5px',
                    fontWeight: 900,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    letterSpacing: '0.04em',
                  }}
                >
                  ESPACE TEST GUILLAUME
                </span>
              </div>
              <p style={{ margin: '3px 0 0', fontSize: '12.5px', opacity: 0.88 }}>
                Pilotage temps réel, QR Codes multi-passages (1er / 2e / 3e), cahier mensuel FO-COMMU003 &amp; anomalies.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <a
              href={`${SANITAIRE_BRIDGE_BASE}/sanitaire`}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: '#F59E0B',
                color: '#0B2D48',
                fontWeight: 800,
                fontSize: '12.5px',
                padding: '8px 13px',
                borderRadius: '11px',
                textDecoration: 'none',
              }}
            >
              <Smartphone size={15} />
              Ouvrir l’appli Mobile QR
              <ExternalLink size={13} />
            </a>
            <a
              href={`https://groupefacility.monday.com/boards/${BOARD_SANITAIRE_SITES_ID}`}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: 'rgba(255,255,255,0.14)',
                border: '1px solid rgba(255,255,255,0.28)',
                color: '#fff',
                fontWeight: 700,
                fontSize: '12.5px',
                padding: '8px 12px',
                borderRadius: '11px',
                textDecoration: 'none',
              }}
            >
              Tableaux Monday
              <ExternalLink size={13} />
            </a>
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: 'rgba(255,255,255,0.16)',
                border: '1px solid rgba(255,255,255,0.28)',
                color: '#fff',
                fontWeight: 700,
                fontSize: '12.5px',
                padding: '8px 12px',
                borderRadius: '11px',
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              Actualiser
            </button>
          </div>
        </div>
      </div>

      {/* Animations micro-interactions & modales */}
      <style>{`
        @keyframes sanCardSavedPulse {
          0% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.45); transform: scale(1); }
          45% { box-shadow: 0 0 0 6px rgba(16, 185, 129, 0.16); transform: scale(1.008); }
          100% { box-shadow: 0 4px 16px rgba(16, 185, 129, 0.14); transform: scale(1); }
        }
        @keyframes sanBadgePop {
          0% { opacity: 0; transform: translateY(-6px) scale(0.88); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        .san-site-card {
          transition: border-color 0.22s ease, box-shadow 0.22s ease, transform 0.18s ease;
        }
        .san-site-card:hover {
          box-shadow: 0 8px 22px rgba(11, 45, 72, 0.08);
          transform: translateY(-1px);
        }
        .san-site-card.just-saved {
          border-color: #10B981 !important;
          animation: sanCardSavedPulse 0.65s ease-out forwards;
        }
      `}</style>

      {/* ONGLETS */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '16px',
          borderBottom: '1px solid #E2E8F0',
          paddingBottom: '10px',
        }}
      >
        {(
          [
            { id: 'pilotage', label: 'Pilotage du jour', icon: Sparkles, count: `${tourDoneSites.length}/${tourActiveSites.length}` },
            { id: 'sanitaires', label: 'Sanitaires & QR Codes', icon: QrCode, count: String(data?.sites.length || 0) },
            { id: 'cahier', label: 'Cahier FO-COMMU003', icon: ClipboardList, count: 'Mensuel' },
            { id: 'anomalies', label: 'Anomalies & Fermetures', icon: ShieldAlert, count: String(openAnomaliesCount) },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const isAct = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '9px 14px',
                borderRadius: '12px',
                fontSize: '13px',
                fontWeight: 800,
                cursor: 'pointer',
                border: isAct ? '1.5px solid #0097D7' : '1px solid #E2E8F0',
                background: isAct ? '#EBF6FC' : '#FFFFFF',
                color: isAct ? '#0B2D48' : '#475569',
              }}
            >
              <Icon size={15} />
              <span>{t.label}</span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '1px 7px',
                  borderRadius: '999px',
                  background: t.id === 'anomalies' && openAnomaliesCount > 0 ? '#FEE2E2' : isAct ? '#0097D7' : '#F1F5F9',
                  color: t.id === 'anomalies' && openAnomaliesCount > 0 ? '#B91C1C' : isAct ? '#FFFFFF' : '#475569',
                }}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '56px 20px', color: '#64748B', fontWeight: 700 }}>
          Chargement des tableaux Tournée Sanitaire (TEST)...
        </div>
      ) : error ? (
        <div
          style={{
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            borderRadius: '14px',
            padding: '18px',
            color: '#991B1B',
            fontWeight: 700,
          }}
        >
          {error}
        </div>
      ) : (
        <>
          {/* ================================================================
              TAB 1 : PILOTAGE DU JOUR
             ================================================================ */}
          {activeTab === 'pilotage' && (
            <div>
              {/* Barre de contrôle tournée */}
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '16px',
                  padding: '14px 16px',
                  marginBottom: '14px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px' }}>
                  <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                    Secteurs :
                  </span>
                  {allSectors.map((sec) => {
                    const active = selectedSectors.includes(sec);
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => toggleSector(sec)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '999px',
                          fontSize: '12.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          border: active ? '1.5px solid #0B2D48' : '1px solid #CBD5E1',
                          background: active ? '#0B2D48' : '#F8FAFC',
                          color: active ? '#FFFFFF' : '#475569',
                        }}
                      >
                        {active ? '✓ ' : ''}{sec}
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setOnlyScheduledToday((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '10px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      border: onlyScheduledToday ? '1.5px solid #0097D7' : '1px solid #CBD5E1',
                      background: onlyScheduledToday ? '#EBF6FC' : '#F8FAFC',
                      color: '#0B2D48',
                    }}
                  >
                    <Calendar size={14} />
                    {onlyScheduledToday ? `Prévus ${todayDayInfo.dayLabel}` : 'Toute la semaine'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSaisonMode((s) => (s === 'Hiver' ? 'Été' : 'Hiver'))}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '10px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      border: '1px solid #CBD5E1',
                      background: saisonMode === 'Été' ? '#FFFBEB' : '#F0F9FF',
                      color: saisonMode === 'Été' ? '#B45309' : '#0369A1',
                    }}
                  >
                    {saisonMode === 'Été' ? <Sun size={14} /> : <Snowflake size={14} />}
                    Saison : {saisonMode}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDirectionMode((d) => (d === 'normal' ? 'inverse' : 'normal'))}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '10px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      border: '1px solid #CBD5E1',
                      background: '#F8FAFC',
                      color: '#0B2D48',
                    }}
                  >
                    <ArrowDownUp size={14} />
                    Sens : {directionMode === 'normal' ? 'Normal (1 ➔ Fin)' : 'Inversé (Fin ➔ 1)'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSendTourReport()}
                    disabled={sendingReport}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      borderRadius: '10px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      border: 'none',
                      background: 'linear-gradient(135deg, #0B2D48, #0097D7)',
                      color: '#FFFFFF',
                    }}
                  >
                    <Send size={14} />
                    {sendingReport ? 'Envoi...' : 'Envoyer rapport client (TEST)'}
                  </button>
                </div>
              </div>

              {/* 4 KPI */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: '12px',
                  marginBottom: '14px',
                }}
              >
                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '15px', padding: '14px 16px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                    Avancement aujourd’hui
                  </div>
                  <div style={{ fontSize: '26px', fontWeight: 900, color: '#0B2D48', marginTop: '4px' }}>
                    {tourDoneSites.length} / {tourActiveSites.length}
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#059669', marginLeft: '8px' }}>
                      {pctDone}%
                    </span>
                  </div>
                  <div style={{ height: '7px', background: '#E2E8F0', borderRadius: '999px', marginTop: '8px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${pctDone}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, #0097D7, #10B981)',
                        borderRadius: '999px',
                      }}
                    />
                  </div>
                </div>

                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '15px', padding: '14px 16px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                    Passages scannés (jour)
                  </div>
                  <div style={{ fontSize: '26px', fontWeight: 900, color: '#0097D7', marginTop: '4px' }}>
                    {todayPassages.length}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B', marginTop: '4px' }}>
                    Alimente FO-COMMU003 en direct
                  </div>
                </div>

                <div
                  style={{
                    background: tourMissingSites.length > 0 ? '#FFFBEB' : '#ECFDF5',
                    border: `1px solid ${tourMissingSites.length > 0 ? '#FDE68A' : '#A7F3D0'}`,
                    borderRadius: '15px',
                    padding: '14px 16px',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                    Restants / Oublis potentiels
                  </div>
                  <div
                    style={{
                      fontSize: '26px',
                      fontWeight: 900,
                      color: tourMissingSites.length > 0 ? '#B45309' : '#047857',
                      marginTop: '4px',
                    }}
                  >
                    {tourMissingSites.length}
                  </div>
                  <div style={{ fontSize: '12px', color: '#475569', marginTop: '4px' }}>
                    {tourMissingSites.length === 0 ? 'Tournée 100 % complète !' : 'Sites actifs pas encore scannés'}
                  </div>
                </div>

                <div
                  style={{
                    background: openAnomaliesCount > 0 ? '#FEF2F2' : '#FFFFFF',
                    border: `1px solid ${openAnomaliesCount > 0 ? '#FECACA' : '#E2E8F0'}`,
                    borderRadius: '15px',
                    padding: '14px 16px',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                    Anomalies / Fermetures ouvertes
                  </div>
                  <div
                    style={{
                      fontSize: '26px',
                      fontWeight: 900,
                      color: openAnomaliesCount > 0 ? '#DC2626' : '#0B2D48',
                      marginTop: '4px',
                    }}
                  >
                    {openAnomaliesCount}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B', marginTop: '4px' }}>
                    Tableau {BOARD_SANITAIRE_ANOMALIES_ID}
                  </div>
                </div>
              </div>

              {/* Liste des sanitaires de la tournée du jour */}
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '16px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '12px 16px',
                    background: '#F8FAFC',
                    borderBottom: '1px solid #E2E8F0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#0B2D48' }}>
                    Feuille de route du jour ({tourSites.length} sanitaires affichés)
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B' }}>
                    Cliquez sur « Tester QR » pour simuler un scan terrain (1er / 2e / 3e passage)
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {tourSites.map((s) => {
                    const passes = todayPassagesByCode.get(s.code) || [];
                    const isPaused = s.statut !== 'Actif';
                    const isDone = passes.length > 0;
                    return (
                      <div
                        key={s.id}
                        style={{
                          padding: '12px 16px',
                          borderBottom: '1px solid #F1F5F9',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          background: isPaused ? '#F8FAFC' : isDone ? '#F0FDF4' : '#FFFFFF',
                          opacity: isPaused ? 0.72 : 1,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: '240px', flex: 1 }}>
                          <div
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '9px',
                              background: isPaused ? '#E2E8F0' : isDone ? '#DCFCE7' : '#EBF6FC',
                              color: isPaused ? '#64748B' : isDone ? '#047857' : '#0B2D48',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 900,
                              fontSize: '12px',
                              flexShrink: 0,
                              marginTop: '2px',
                            }}
                          >
                            {isDone ? <CheckCircle2 size={16} /> : isPaused ? <Wrench size={14} /> : s.ordre}
                          </div>
                          <div>
                            <div style={{ fontSize: '14px', fontWeight: 800, color: '#0B2D48', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                              <span>{s.name}</span>
                              <span style={{ fontSize: '11px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: '#E0F2FE', color: '#0369A1' }}>
                                {s.secteur}
                              </span>
                              <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>{s.code}</span>
                              {s.saison !== "Toute l'année" && (
                                <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: '#FEF3C7', color: '#B45309' }}>
                                  {s.saison}
                                </span>
                              )}
                              {isPaused && (
                                <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: '#FEE2E2', color: '#B91C1C' }}>
                                  {s.statut}
                                </span>
                              )}
                              {(openAnomaliesByCode.get(s.code) || 0) > 0 && (
                                <span
                                  onClick={() => setActiveTab('anomalies')}
                                  style={{
                                    fontSize: '10.5px',
                                    fontWeight: 800,
                                    padding: '2px 7px',
                                    borderRadius: '999px',
                                    background: '#FEF3C7',
                                    color: '#B45309',
                                    cursor: 'pointer',
                                  }}
                                >
                                  ⚠️ {openAnomaliesByCode.get(s.code)} suivi(s) ouvert(s)
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '12px', color: '#64748B', marginTop: '3px', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                              <span>Prévu : <strong>{s.passagesJourLabel}/j</strong> ({s.creneau})</span>
                              {s.dernierPassage && <span>Dernier : <strong>{s.dernierPassage}</strong></span>}
                            </div>
                            {s.consigne && (
                              <div style={{ fontSize: '12px', color: '#B45309', fontWeight: 700, marginTop: '3px' }}>
                                📌 Consigne Émilie : {s.consigne}
                              </div>
                            )}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                          {passes.map((p) => (
                            <span
                              key={p.id}
                              style={{
                                fontSize: '11.5px',
                                fontWeight: 800,
                                padding: '4px 9px',
                                borderRadius: '999px',
                                background: p.resultat === 'Fermé' ? '#FEE2E2' : p.resultat === 'RAS' ? '#DCFCE7' : '#FEF3C7',
                                color: p.resultat === 'Fermé' ? '#B91C1C' : p.resultat === 'RAS' ? '#047857' : '#B45309',
                              }}
                            >
                              P{p.passageNum} · {p.heure} · {p.resultat}
                            </span>
                          ))}

                          <button
                            type="button"
                            onClick={() => setQrPreviewSite(s)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '6px 10px',
                              borderRadius: '9px',
                              border: '1px solid #CBD5E1',
                              background: '#FFFFFF',
                              color: '#0B2D48',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <QrCode size={14} />
                            QR
                          </button>

                          <a
                            href={s.qrUrl}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '6px 11px',
                              borderRadius: '9px',
                              background: '#0097D7',
                              color: '#FFFFFF',
                              fontSize: '12px',
                              fontWeight: 800,
                              textDecoration: 'none',
                            }}
                          >
                            <Smartphone size={13} />
                            Tester QR
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              TAB 2 : SANITAIRES & QR CODES
             ================================================================ */}
          {activeTab === 'sanitaires' && (
            <div>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  marginBottom: '14px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', flex: 1 }}>
                  <div style={{ position: 'relative', minWidth: '220px', flex: '1 1 240px', maxWidth: '340px' }}>
                    <Search
                      size={15}
                      style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }}
                    />
                    <input
                      type="text"
                      value={siteSearch}
                      onChange={(e) => setSiteSearch(e.target.value)}
                      placeholder="Rechercher un sanitaire, code..."
                      style={{
                        width: '100%',
                        padding: '8px 12px 8px 34px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '13px',
                        outline: 'none',
                      }}
                    />
                  </div>
                  <FacilitySelect
                    value={siteSectorFilter}
                    onChange={setSiteSectorFilter}
                    options={[
                      { value: 'ALL', label: 'Tous les secteurs' },
                      ...allSectors.map((sec) => ({ value: sec, label: sec })),
                    ]}
                    minWidth="180px"
                  />
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={openToursModal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 13px',
                      borderRadius: '10px',
                      border: '1.5px solid #C7D2FE',
                      background: '#EEF2FF',
                      color: '#1E1B4B',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <MapPin size={15} />
                    Tournées &amp; Sens
                  </button>
                  <button
                    type="button"
                    onClick={openTop6Modal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 13px',
                      borderRadius: '10px',
                      border: '1.5px solid #FDE68A',
                      background: '#FFFBEB',
                      color: '#92400E',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Star size={15} />
                    Priorités client
                  </button>
                  <button
                    type="button"
                    onClick={openFormConfigModal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 13px',
                      borderRadius: '10px',
                      border: '1.5px solid #E9D5FF',
                      background: '#FAF5FF',
                      color: '#6B21A8',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <SlidersHorizontal size={15} />
                    Formulaire QR
                  </button>
                  <button
                    type="button"
                    onClick={openAgentsModal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 13px',
                      borderRadius: '10px',
                      border: '1.5px solid #B7D8EA',
                      background: '#EBF6FC',
                      color: '#0B2D48',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Users size={15} />
                    Agents tournée{effectiveAgentsCount !== null ? ` (${effectiveAgentsCount})` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => void printQrCodesSheet(filteredSites)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 13px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      color: '#0B2D48',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Printer size={15} />
                    Imprimer planche QR ({filteredSites.length})
                  </button>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      borderRadius: '10px',
                      border: 'none',
                      background: 'linear-gradient(135deg, #0B2D48, #0097D7)',
                      color: '#FFFFFF',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Plus size={15} />
                    Ajouter un sanitaire
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
                  gap: '12px',
                }}
              >
                {filteredSites.map((s) => {
                  const isSaved = justSavedSiteId === s.id;
                  const isSavingStatut = updatingStatutSiteId === s.id;
                  return (
                  <div
                    key={s.id}
                    className={`san-site-card${isSaved ? ' just-saved' : ''}`}
                    style={{
                      position: 'relative',
                      background: '#FFFFFF',
                      border: '1.5px solid #E2E8F0',
                      borderRadius: '16px',
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '10px',
                    }}
                  >
                    {isSaved && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '10px',
                          right: '10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 8px',
                          borderRadius: '999px',
                          background: '#ECFDF5',
                          border: '1px solid #6EE7B7',
                          color: '#047857',
                          fontSize: '10.5px',
                          fontWeight: 900,
                          animation: 'sanBadgePop 0.22s ease-out',
                          pointerEvents: 'none',
                        }}
                      >
                        <CheckCircle2 size={12} /> Enregistré
                      </span>
                    )}
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                      <LocalQrImg
                        url={s.qrUrl}
                        size={130}
                        alt={`QR ${s.code}`}
                        onClick={() => setQrPreviewSite(s)}
                        style={{
                          width: '82px',
                          height: '82px',
                          borderRadius: '10px',
                          border: '1px solid #E2E8F0',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '11px', fontWeight: 900, color: '#0097D7' }}>{s.code}</span>
                          <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '1px 7px', borderRadius: '999px', background: '#E0F2FE', color: '#0369A1' }}>
                            {s.secteur} · #{s.ordre}
                          </span>
                        </div>
                        <div style={{ fontSize: '14px', fontWeight: 800, color: '#0B2D48', marginTop: '3px', lineHeight: 1.25 }}>
                          {s.name}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '5px' }}>
                          {s.passagesJourLabel}/j · {s.creneau} · {s.saison}
                        </div>
                        {s.tel02 && (
                          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Phone size={11} /> {s.tel02}
                          </div>
                        )}
                      </div>
                    </div>

                    {s.consigne && (
                      <div style={{ fontSize: '11.5px', background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', borderRadius: '9px', padding: '6px 9px', fontWeight: 700 }}>
                        📌 {s.consigne}
                      </div>
                    )}

                    {/* Planning hebdomadaire cliquable L M M J V S D (filtrage auto chaque matin) */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                      <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                        Jours :
                      </span>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                        {DAY_KEYS_ORDER.map((d) => {
                          const activeDays = parseJoursActifs(s.joursActifs);
                          const isOn = activeDays.includes(d.key);
                          const busy = togglingDayKey === `${s.id}:${d.key}`;
                          return (
                            <button
                              key={d.key}
                              type="button"
                              title={`${d.label} : ${isOn ? 'Actif (cliquer pour retirer)' : 'Repos (cliquer pour activer)'}`}
                              disabled={busy}
                              onClick={() => void handleQuickToggleSiteDay(s, d.key)}
                              style={{
                                width: '25px',
                                height: '24px',
                                borderRadius: '7px',
                                border: isOn ? '1px solid #0097D7' : '1px solid #E2E8F0',
                                background: isOn ? '#EBF6FC' : '#F8FAFC',
                                color: isOn ? '#0B2D48' : '#94A3B8',
                                fontSize: '11px',
                                fontWeight: 900,
                                cursor: busy ? 'wait' : 'pointer',
                                opacity: busy ? 0.5 : 1,
                              }}
                            >
                              {d.letter}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', paddingTop: '8px', borderTop: '1px solid #F1F5F9', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {STATUT_SITE_OPTIONS.map((st) => {
                          const act = s.statut === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={isSavingStatut}
                              onClick={() => void handleQuickStatutToggle(s, st)}
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 800,
                                padding: '4px 8px',
                                borderRadius: '8px',
                                cursor: isSavingStatut ? 'wait' : 'pointer',
                                transition: 'all 0.16s ease',
                                opacity: isSavingStatut && !act ? 0.55 : 1,
                                border: act ? 'none' : '1px solid #E2E8F0',
                                background: act
                                  ? st === 'Actif'
                                    ? '#059669'
                                    : st === 'En travaux'
                                      ? '#D97706'
                                      : '#64748B'
                                  : '#F8FAFC',
                                color: act ? '#FFFFFF' : '#64748B',
                                boxShadow: act ? '0 2px 6px rgba(15,23,42,0.14)' : 'none',
                              }}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>

                      <div style={{ display: 'flex', gap: '5px' }}>
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '5px 9px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#0B2D48',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Pencil size={12} /> Modifier
                        </button>
                        <a
                          href={s.qrUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '5px 9px',
                            borderRadius: '8px',
                            background: '#0097D7',
                            color: '#FFFFFF',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            textDecoration: 'none',
                          }}
                        >
                          Ouvrir
                        </a>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================================================================
              TAB 3 : CAHIER DE LIAISON FO-COMMU003 (POINTAGE MENSUEL 1..31)
             ================================================================ */}
          {activeTab === 'cahier' && (
            <div>
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '16px',
                  padding: '14px 16px',
                  marginBottom: '14px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                  <FacilitySelect
                    value={foSelectedSite?.code || ''}
                    onChange={setFoSiteCode}
                    searchable
                    options={(data?.sites || []).map((s) => ({
                      value: s.code,
                      label: `${s.name} (${s.secteur})`,
                      badge: s.code,
                    }))}
                    minWidth="280px"
                  />
                  <FacilitySelect
                    value={foMonth}
                    onChange={setFoMonth}
                    icon={<Calendar size={14} />}
                    options={foMonthOptions}
                    minWidth="180px"
                  />
                </div>

                {foSelectedSite && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => printFoCommu003Pdf(foSelectedSite, foMonth, foRows)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 13px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#F59E0B',
                        color: '#0B2D48',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <Printer size={15} />
                      Imprimer / PDF FO-COMMU003
                    </button>
                    <button
                      type="button"
                      onClick={() => exportFoCommu003Excel(foSelectedSite, foMonth, foRows)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 13px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#047857',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <FileSpreadsheet size={15} />
                      Export Excel
                    </button>
                  </div>
                )}
              </div>

              {/* Réplique visuelle fidèle du tableau papier FO-COMMU003 */}
              <div
                style={{
                  background: '#FFFFFF',
                  border: '2px solid #F59E0B',
                  borderRadius: '14px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '12px 16px',
                    background: '#FFFBEB',
                    borderBottom: '1px solid #FDE68A',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  <div style={{ fontSize: '15px', fontWeight: 900, color: '#0B2D48' }}>
                    Cahier de liaison sanitaires — Pointage mensuel ({foSelectedSite?.name || '—'})
                  </div>
                  <a
                    href={`https://groupefacility.monday.com/boards/${BOARD_SANITAIRE_PASSAGES_ID}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: '12px', fontWeight: 700, color: '#0097D7', textDecoration: 'none' }}
                  >
                    Source Monday ({BOARD_SANITAIRE_PASSAGES_ID}) ↗
                  </a>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '720px' }}>
                    <thead>
                      <tr style={{ background: '#F59E0B', color: '#FFFFFF' }}>
                        <th style={{ padding: '8px 10px', textAlign: 'center', width: '54px', borderRight: '1px solid #D97706' }}>Jours</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left', borderRight: '1px solid #D97706' }}>Nom - Prénom</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left', borderRight: '1px solid #D97706' }}>Heures</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left', borderRight: '1px solid #D97706' }}>1er passage</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left', borderRight: '1px solid #D97706' }}>2e passage</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left', borderRight: '1px solid #D97706' }}>3e passage</th>
                        <th style={{ padding: '8px 10px', textAlign: 'left' }}>Commentaires</th>
                      </tr>
                    </thead>
                    <tbody>
                      {foRows.map((r) => {
                        const hasData = Boolean(r.pass1 || r.pass2 || r.pass3);
                        return (
                          <tr
                            key={r.day}
                            style={{
                              background: hasData ? '#F0FDF4' : r.day % 2 === 0 ? '#FFFFFF' : '#FFFDF7',
                              borderBottom: '1px solid #FDE68A',
                            }}
                          >
                            <td style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 800, color: '#0B2D48', borderRight: '1px solid #FDE68A' }}>
                              {r.day}
                            </td>
                            <td style={{ padding: '6px 10px', fontWeight: hasData ? 700 : 400, borderRight: '1px solid #FDE68A' }}>
                              {r.salarie}
                            </td>
                            <td style={{ padding: '6px 10px', borderRight: '1px solid #FDE68A' }}>{r.heures}</td>
                            <td style={{ padding: '6px 10px', borderRight: '1px solid #FDE68A', fontWeight: r.pass1 ? 700 : 400, color: r.pass1.includes('Fermé') ? '#B91C1C' : '#047857' }}>
                              {r.pass1}
                            </td>
                            <td style={{ padding: '6px 10px', borderRight: '1px solid #FDE68A', fontWeight: r.pass2 ? 700 : 400, color: r.pass2.includes('Fermé') ? '#B91C1C' : '#0369A1' }}>
                              {r.pass2}
                            </td>
                            <td style={{ padding: '6px 10px', borderRight: '1px solid #FDE68A', fontWeight: r.pass3 ? 700 : 400, color: r.pass3.includes('Fermé') ? '#B91C1C' : '#7E22CE' }}>
                              {r.pass3}
                            </td>
                            <td style={{ padding: '6px 10px', color: '#334155' }}>{r.commentaires}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div
                  style={{
                    padding: '8px 16px',
                    background: '#F8FAFC',
                    fontSize: '11.5px',
                    color: '#64748B',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>FO-COMMU003 Cahier de liaison sanitaires</span>
                  <strong>GROUPE FACILITY</strong>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              TAB 4 : ANOMALIES & FERMETURES
             ================================================================ */}
          {activeTab === 'anomalies' && (
            <div>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  marginBottom: '14px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <FacilitySelect
                    value={anomTypeFilter}
                    onChange={setAnomTypeFilter}
                    options={[
                      { value: 'ALL', label: 'Tous les types' },
                      { value: 'Fermeture', label: '🚨 Fermeture' },
                      { value: 'Anomalie', label: '⚠️ Anomalie' },
                      { value: 'Tag', label: '🎨 Tag' },
                      { value: 'Présence SDF', label: '👤 Présence SDF' },
                    ]}
                    minWidth="180px"
                  />
                  <FacilitySelect
                    value={anomStatusFilter}
                    onChange={setAnomStatusFilter}
                    options={[
                      { value: 'ALL', label: 'Tous les statuts' },
                      ...ANOMALY_STATUT_OPTIONS.map((st) => ({ value: st, label: st })),
                    ]}
                    minWidth="170px"
                  />
                </div>
                <a
                  href={`https://groupefacility.monday.com/boards/${BOARD_SANITAIRE_ANOMALIES_ID}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: '12.5px', fontWeight: 700, color: '#0097D7', textDecoration: 'none' }}
                >
                  Ouvrir le tableau Monday Anomalies ↗
                </a>
              </div>

              {filteredAnomalies.length === 0 ? (
                <div
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '16px',
                    padding: '38px 20px',
                    textAlign: 'center',
                    color: '#64748B',
                  }}
                >
                  <CheckCircle2 size={32} style={{ color: '#10B981', margin: '0 auto 8px' }} />
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#0B2D48' }}>
                    Aucune anomalie ou fermeture enregistrée
                  </div>
                  <div style={{ fontSize: '12.5px', marginTop: '4px' }}>
                    Dès qu’un salarié signale une anomalie, un tag, une présence SDF ou une fermeture depuis un QR Code, elle apparaît ici en direct.
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {filteredAnomalies.map((a) => (
                    <div
                      key={a.id}
                      style={{
                        background: '#FFFFFF',
                        border: `1px solid ${a.type === 'Fermeture' && a.statut !== 'Résolu' ? '#FCA5A5' : '#E2E8F0'}`,
                        borderRadius: '14px',
                        padding: '14px 16px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: '240px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 900,
                              padding: '3px 9px',
                              borderRadius: '999px',
                              background:
                                a.type === 'Fermeture'
                                  ? '#FEE2E2'
                                  : a.type === 'Tag'
                                    ? '#F3E8FF'
                                    : a.type === 'Présence SDF'
                                      ? '#DBEAFE'
                                      : '#FEF3C7',
                              color:
                                a.type === 'Fermeture'
                                  ? '#B91C1C'
                                  : a.type === 'Tag'
                                    ? '#7E22CE'
                                    : a.type === 'Présence SDF'
                                      ? '#1D4ED8'
                                      : '#B45309',
                            }}
                          >
                            {a.type}
                          </span>
                          <span style={{ fontSize: '14px', fontWeight: 800, color: '#0B2D48' }}>
                            {a.sanitaire}
                          </span>
                          <span style={{ fontSize: '11.5px', color: '#64748B', fontWeight: 700 }}>
                            {a.secteur} · {a.code}
                          </span>
                        </div>
                        <div style={{ fontSize: '13px', color: '#0F172A', marginTop: '5px', fontWeight: 600 }}>
                          {a.detail}
                        </div>
                        {a.commentaire && (
                          <div style={{ fontSize: '12px', color: '#475569', marginTop: '3px' }}>
                            Note : {a.commentaire}
                          </div>
                        )}
                        <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '5px' }}>
                          📅 {a.date} à {a.heure} · Agent : <strong>{a.salarie || '—'}</strong>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        {a.photoUrl && (
                          <img
                            src={a.photoUrl}
                            alt="Preuve"
                            onClick={() => setPhotoLightbox({ url: a.photoUrl, title: `${a.type} — ${a.sanitaire}` })}
                            style={{
                              width: '56px',
                              height: '56px',
                              objectFit: 'cover',
                              borderRadius: '10px',
                              border: '1px solid #CBD5E1',
                              cursor: 'pointer',
                            }}
                          />
                        )}
                        <FacilitySelect
                          value={a.statut}
                          disabled={updatingAnomId === a.id}
                          onChange={(val) => void handleAnomalyStatutChange(a, val)}
                          options={ANOMALY_STATUT_OPTIONS.map((st) => ({ value: st, label: st }))}
                          minWidth="150px"
                          compact
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ================================================================
          MODALE APERÇU QR CODE (SCANNABLE DIRECT SUR L'ÉCRAN!)
         ================================================================ */}
      {qrPreviewSite && (
        <div
          onClick={() => setQrPreviewSite(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '22px',
              maxWidth: '380px',
              width: '100%',
              textAlign: 'center',
              boxShadow: '0 20px 50px rgba(0,0,0,0.28)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: 900, color: '#0097D7' }}>
                {qrPreviewSite.secteur} · {qrPreviewSite.code}
              </span>
              <button
                type="button"
                onClick={() => setQrPreviewSite(null)}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '8px', padding: '5px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 900, color: '#0B2D48' }}>
              {qrPreviewSite.name}
            </h3>
            <LocalQrImg
              url={qrPreviewSite.qrUrl}
              size={260}
              alt={`QR ${qrPreviewSite.code}`}
              style={{ width: '230px', height: '230px', margin: '0 auto 10px', display: 'block', borderRadius: '12px', border: '2px solid #0B2D48', padding: '6px' }}
            />
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#047857', marginBottom: '12px' }}>
              Scanne avec ton téléphone (aucun compte Monday requis) pour tester le 1er / 2e / 3e passage auto !
            </div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
              <a
                href={qrPreviewSite.qrUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '10px',
                  borderRadius: '11px',
                  background: '#0097D7',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 800,
                  textDecoration: 'none',
                }}
              >
                <ExternalLink size={14} /> Ouvrir la page
              </a>
              <button
                type="button"
                onClick={() => void printQrCodesSheet([qrPreviewSite])}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '10px 14px',
                  borderRadius: '11px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#0B2D48',
                  fontSize: '13px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Printer size={14} /> Imprimer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          MODALE CRÉATION / ÉDITION SANITAIRE
         ================================================================ */}
      {(creatingSite || editingSite) && (
        <div
          onClick={() => {
            setCreatingSite(false);
            setEditingSite(null);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveSite}
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '20px',
              maxWidth: '540px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(0,0,0,0.28)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 900, color: '#0B2D48' }}>
                {creatingSite ? 'Ajouter un sanitaire (TEST)' : `Modifier ${editingSite?.code}`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCreatingSite(false);
                  setEditingSite(null);
                }}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '8px', padding: '5px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px', marginBottom: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Code QR *
                </label>
                <input
                  type="text"
                  value={formCode}
                  disabled={!creatingSite}
                  onChange={(e) => setFormCode(e.target.value)}
                  required
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', background: creatingSite ? '#fff' : '#F1F5F9' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Nom du sanitaire *
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ex : PORNICHET — Plage Bonne Source"
                  required
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Secteur / Client
                </label>
                <FacilitySelect
                  value={formSecteur}
                  onChange={setFormSecteur}
                  searchable
                  options={allSectorOptions.map((x) => ({ value: x, label: x }))}
                  minWidth="100%"
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Ordre de passage
                </label>
                <input
                  type="number"
                  min={1}
                  value={formOrdre}
                  onChange={(e) => setFormOrdre(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Statut site
                </label>
                <FacilitySelect
                  value={formStatut}
                  onChange={setFormStatut}
                  options={STATUT_SITE_OPTIONS.map((x) => ({ value: x, label: x }))}
                  minWidth="100%"
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Saison
                </label>
                <FacilitySelect
                  value={formSaison}
                  onChange={setFormSaison}
                  options={SAISON_SITE_OPTIONS.map((x) => ({ value: x, label: x }))}
                  minWidth="100%"
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Passages / jour
                </label>
                <FacilitySelect
                  value={formPassagesJour}
                  onChange={setFormPassagesJour}
                  options={PASSAGES_JOUR_OPTIONS.map((x) => ({ value: x, label: x }))}
                  minWidth="100%"
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Créneau
                </label>
                <FacilitySelect
                  value={formCreneau}
                  onChange={setFormCreneau}
                  options={CRENEAU_OPTIONS.map((x) => ({ value: x, label: x }))}
                  minWidth="100%"
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  Tél. astreinte client (02)
                </label>
                <input
                  type="text"
                  value={formTel02}
                  onChange={(e) => setFormTel02(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  E-mail alertes / rapport
                </label>
                <input
                  type="email"
                  value={formEmailClient}
                  onChange={(e) => setFormEmailClient(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
                />
              </div>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                Jours de passage prévus (filtrage automatique chaque matin)
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '5px' }}>
                {DAY_KEYS_ORDER.map((d) => {
                  const isOn = formJoursActifs.includes(d.key);
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() =>
                        setFormJoursActifs((prev) =>
                          prev.includes(d.key)
                            ? prev.length > 1
                              ? prev.filter((x) => x !== d.key)
                              : prev
                            : [...prev, d.key]
                        )
                      }
                      style={{
                        padding: '7px 4px',
                        borderRadius: '9px',
                        border: isOn ? '1.5px solid #0097D7' : '1px solid #CBD5E1',
                        background: isOn ? '#EBF6FC' : '#F8FAFC',
                        color: isOn ? '#0B2D48' : '#94A3B8',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {d.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                Consigne Émilie (affichée au salarié lors du scan)
              </label>
              <input
                type="text"
                value={formConsigne}
                onChange={(e) => setFormConsigne(e.target.value)}
                placeholder="Ex : Faire avant 10h00 (tournoi boulodrome)"
                style={{ width: '100%', padding: '8px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  setCreatingSite(false);
                  setEditingSite(null);
                }}
                style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingSite}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #0B2D48, #0097D7)',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {savingSite ? 'Enregistrement...' : creatingSite ? 'Créer + générer QR' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================
          MODALE GESTION DES AGENTS DE LA TOURNÉE (LISTE SELECT QR MOBILE)
         ================================================================ */}
      {agentsModalOpen && (
        <div
          onClick={() => setAgentsModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '20px',
              maxWidth: '580px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(0,0,0,0.28)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 900, color: '#0B2D48' }}>
                  👥 Agents affichés dans le QR Code mobile
                </h3>
                <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                  QR Code en local technique : choisissez la liste de prénoms proposée au scan.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAgentsModalOpen(false)}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '8px', padding: '5px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {agentsLoading ? (
              <div style={{ textAlign: 'center', padding: '32px 12px', color: '#64748B', fontWeight: 700 }}>
                Chargement de l’annuaire salariés...
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '14px' }}>
                  <button
                    type="button"
                    onClick={() => setAgentsMode('custom')}
                    style={{
                      textAlign: 'left',
                      padding: '11px 12px',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      border: agentsMode === 'custom' ? '2px solid #0097D7' : '1.5px solid #E2E8F0',
                      background: agentsMode === 'custom' ? '#EBF6FC' : '#F8FAFC',
                    }}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 900, color: '#0B2D48' }}>
                      🎯 Équipe tournée dédiée
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '2px' }}>
                      Liste courte uniquement des agents sanitaires ({agentsList.length})
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAgentsMode('all_active')}
                    style={{
                      textAlign: 'left',
                      padding: '11px 12px',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      border: agentsMode === 'all_active' ? '2px solid #0097D7' : '1.5px solid #E2E8F0',
                      background: agentsMode === 'all_active' ? '#EBF6FC' : '#F8FAFC',
                    }}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 900, color: '#0B2D48' }}>
                      🏢 Tous les salariés en poste
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '2px' }}>
                      Synchronisé avec Liste des Salariés ({companyActiveAgents.length})
                    </div>
                  </button>
                </div>

                {/* Format d'affichage RGPD dans le select mobile */}
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                    Format d’affichage dans le QR Code mobile
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '7px' }}>
                    {(
                      [
                        { id: 'first_initial', title: '🔒 Prénom + Initiale', sub: 'Ex : Emilie T. (RGPD)' },
                        { id: 'first_only', title: '✨ Prénom seul', sub: 'Ex : Emilie (init. si doublon)' },
                        { id: 'full', title: '📋 Prénom + NOM', sub: 'Ex : Emilie TOBIE' },
                      ] as const
                    ).map((opt) => {
                      const act = agentsNameFormat === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAgentsNameFormat(opt.id)}
                          style={{
                            textAlign: 'left',
                            padding: '8px 9px',
                            borderRadius: '10px',
                            cursor: 'pointer',
                            border: act ? '2px solid #0097D7' : '1.5px solid #E2E8F0',
                            background: act ? '#EBF6FC' : '#F8FAFC',
                          }}
                        >
                          <div style={{ fontSize: '11.5px', fontWeight: 900, color: '#0B2D48' }}>{opt.title}</div>
                          <div style={{ fontSize: '10.5px', color: '#64748B', marginTop: '2px' }}>{opt.sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Ajout depuis Liste des Salariés */}
                <div style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                    Ajouter depuis « 👥 Liste des Salariés » (En poste)
                  </label>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <div style={{ flex: 1 }}>
                      <FacilitySelect
                        value={pickCompanyAgent}
                        onChange={setPickCompanyAgent}
                        searchable
                        placeholder="Rechercher un prénom..."
                        options={companyActiveAgents
                          .filter((n) => !agentsList.includes(n))
                          .map((n) => ({ value: n, label: n }))}
                        minWidth="100%"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleAddAgentFromCompany}
                      disabled={!pickCompanyAgent}
                      style={{
                        padding: '9px 14px',
                        borderRadius: '10px',
                        border: 'none',
                        background: pickCompanyAgent ? '#0097D7' : '#CBD5E1',
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        cursor: pickCompanyAgent ? 'pointer' : 'not-allowed',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      + Ajouter
                    </button>
                  </div>
                </div>

                {/* Ajout libre (remplaçant / saisonnier) */}
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                    Ou ajouter manuellement (saisonnier, intérimaire, prénom court)
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      value={customAgentInput}
                      onChange={(e) => setCustomAgentInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomAgent();
                        }
                      }}
                      placeholder="Ex : Marie D. ou Prénom Nom"
                      style={{
                        flex: 1,
                        padding: '8px 11px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        fontSize: '13px',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomAgent}
                      disabled={!customAgentInput.trim()}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#0B2D48',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        cursor: customAgentInput.trim() ? 'pointer' : 'not-allowed',
                      }}
                    >
                      + Ajouter
                    </button>
                  </div>
                </div>

                {/* Liste actuelle de l'équipe dédiée */}
                <div
                  style={{
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    borderRadius: '12px',
                    padding: '10px 12px',
                    marginBottom: '12px',
                  }}
                >
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '8px' }}>
                    {agentsMode === 'custom'
                      ? `Agents sélectionnés pour le QR mobile (${agentsList.length})`
                      : `Ajouts personnalisés en plus des ${companyActiveAgents.length} salariés actifs (${agentsList.length})`}
                  </div>
                  {agentsList.length === 0 ? (
                    <div style={{ fontSize: '12px', color: '#94A3B8', fontStyle: 'italic' }}>
                      {agentsMode === 'custom'
                        ? 'Aucun agent ajouté : sélectionnez des prénoms ci-dessus.'
                        : 'Aucun ajout manuel (tous les salariés en poste apparaissent déjà dans le select).'}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {agentsList.map((name) => (
                        <span
                          key={name}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 9px',
                            borderRadius: '999px',
                            background: '#FFFFFF',
                            border: '1px solid #B7D8EA',
                            color: '#0B2D48',
                            fontSize: '12px',
                            fontWeight: 700,
                          }}
                        >
                          {name}
                          <button
                            type="button"
                            onClick={() => handleRemoveAgent(name)}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: '#DC2626',
                              cursor: 'pointer',
                              padding: 0,
                              display: 'inline-flex',
                            }}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Option saisie libre remplaçant */}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    color: '#334155',
                    marginBottom: '14px',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={agentsAllowFreeText}
                    onChange={(e) => setAgentsAllowFreeText(e.target.checked)}
                    style={{ width: '16px', height: '16px', accentColor: '#0097D7' }}
                  />
                  Proposer « ✏️ Autre personne (remplaçant) » en bas du select mobile
                </label>

                {agentsMetaInfo?.updatedAt && (
                  <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '12px' }}>
                    Dernière mise à jour : {new Date(agentsMetaInfo.updatedAt).toLocaleString('fr-FR')}
                    {agentsMetaInfo.updatedBy ? ` par ${agentsMetaInfo.updatedBy}` : ''}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setAgentsModalOpen(false)}
                    style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveAgents()}
                    disabled={agentsSaving}
                    style={{
                      padding: '9px 16px',
                      borderRadius: '10px',
                      border: 'none',
                      background: 'linear-gradient(135deg, #0B2D48, #0097D7)',
                      color: '#fff',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {agentsSaving ? 'Enregistrement...' : 'Enregistrer la liste'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================================================================
          MODALE GESTION DES TOURNÉES, SENS PAR JOUR & ORDRE DES SANITAIRES
         ================================================================ */}
      {toursModalOpen && (
        <div
          onClick={() => setToursModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '20px',
              maxWidth: '720px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(0,0,0,0.28)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 900, color: '#0B2D48' }}>
                  🗺️ Gestion des tournées, sens par jour &amp; ordre
                </h3>
                <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                  Créez de nouvelles tournées, définissez le sens (Normal / Inversé) jour par jour et réordonnez les sanitaires.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setToursModalOpen(false)}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '8px', padding: '5px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {/* 1. Ajouter une nouvelle tournée / secteur */}
            <div style={{ marginBottom: '16px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '12px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                1. Ajouter une nouvelle tournée / secteur
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  value={newSectorInput}
                  onChange={(e) => setNewSectorInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSectorDraft();
                    }
                  }}
                  placeholder="Ex : Guérande, Saint-Nazaire Après-midi, Pornichet Été..."
                  style={{ flex: 1, padding: '8px 11px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', outline: 'none' }}
                />
                <button
                  type="button"
                  onClick={handleAddSectorDraft}
                  disabled={!newSectorInput.trim()}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: newSectorInput.trim() ? '#0097D7' : '#CBD5E1',
                    color: '#FFFFFF',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: newSectorInput.trim() ? 'pointer' : 'not-allowed',
                    whiteSpace: 'nowrap',
                  }}
                >
                  + Ajouter tournée
                </button>
              </div>
              {draftCustomSectors.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                  {draftCustomSectors.map((sec) => (
                    <span
                      key={sec}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '3px 9px',
                        borderRadius: '999px',
                        background: '#EEF2FF',
                        border: '1px solid #C7D2FE',
                        color: '#1E1B4B',
                        fontSize: '11.5px',
                        fontWeight: 800,
                      }}
                    >
                      {sec}
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomSectorDraft(sec)}
                        style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Sens de tournée par jour de la semaine (Lun..Dim) */}
            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                2. Sens automatique par jour de la semaine (aujourd’hui : {todayDayInfo.dayLabel})
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B', marginBottom: '8px' }}>
                Cliquez sur un jour pour basculer entre <strong>⬇️ Normal (1 ➔ Fin)</strong> et <strong>⬆️ Inversé (Fin ➔ 1)</strong>. Le QR mobile s’adapte automatiquement chaque matin.
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {Array.from(new Set([...allSectors, ...draftCustomSectors])).map((sec) => (
                  <div
                    key={sec}
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '12px',
                      padding: '10px 12px',
                    }}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 800, color: '#0B2D48', marginBottom: '7px' }}>{sec}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '5px' }}>
                      {DAY_KEYS_ORDER.map((d) => {
                        const dir = draftDayDirs[sec]?.[d.key] || 'normal';
                        const isInv = dir === 'inverse';
                        const isToday = d.key === todayDayInfo.dayKey;
                        return (
                          <button
                            key={d.key}
                            type="button"
                            onClick={() => toggleSectorDayDir(sec, d.key)}
                            style={{
                              padding: '6px 4px',
                              borderRadius: '9px',
                              cursor: 'pointer',
                              border: isToday ? '2px solid #0097D7' : '1px solid #CBD5E1',
                              background: isInv ? '#FEF3C7' : '#F0FDF4',
                              color: isInv ? '#92400E' : '#065F46',
                              fontSize: '11px',
                              fontWeight: 800,
                              textAlign: 'center',
                            }}
                          >
                            <div>{d.short}</div>
                            <div style={{ fontSize: '10px', marginTop: '2px' }}>{isInv ? '⬆️ Inv.' : '⬇️ Norm.'}</div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Point de départ (Début de boucle) optionnel par jour — comme chez Laurent */}
                    {(() => {
                      const secSites = (data?.sites || [])
                        .filter((s) => s.secteur === sec)
                        .sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code));
                      if (secSites.length < 2) return null;
                      return (
                        <div style={{ marginTop: '9px', paddingTop: '8px', borderTop: '1px dashed #E2E8F0' }}>
                          <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569', marginBottom: '6px' }}>
                            🏁 Sanitaire de départ (optionnel — fait démarrer la boucle à ce sanitaire) :
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '6px' }}>
                            {DAY_KEYS_ORDER.map((d) => (
                              <div key={d.key} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                <span style={{ fontSize: '11px', fontWeight: 800, color: d.key === todayDayInfo.dayKey ? '#0097D7' : '#64748B', minWidth: '28px' }}>
                                  {d.short}
                                </span>
                                <div style={{ flex: 1 }}>
                                  <FacilitySelect
                                    value={draftDayStarts[sec]?.[d.key] || ''}
                                    onChange={(val) => setSectorDayStart(sec, d.key, val)}
                                    compact
                                    minWidth="100%"
                                    options={[
                                      { value: '', label: 'Par défaut (#1)' },
                                      ...secSites.map((st) => ({
                                        value: st.code,
                                        label: `#${st.ordre} ${st.name}`,
                                      })),
                                    ]}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>
            </div>

            {/* 3. Réordonner les sanitaires d'une tournée (met à jour la colonne Ordre dans Monday) */}
            <div style={{ marginBottom: '16px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48' }}>
                  3. Ordre de passage des sanitaires (sauvegarde directe dans Monday)
                </div>
                <FacilitySelect
                  value={reorderSector}
                  onChange={setReorderSector}
                  options={allSectors.map((s) => ({ value: s, label: s }))}
                  minWidth="180px"
                  compact
                />
              </div>
              {(() => {
                const secSites = (data?.sites || [])
                  .filter((s) => s.secteur === reorderSector)
                  .sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code));
                if (secSites.length === 0) {
                  return <div style={{ fontSize: '12px', color: '#94A3B8', fontStyle: 'italic' }}>Aucun sanitaire dans cette tournée pour le moment.</div>;
                }
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '210px', overflowY: 'auto' }}>
                    {secSites.map((st, idx) => (
                      <div
                        key={st.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          background: '#FFFFFF',
                          border: '1px solid #E2E8F0',
                          borderRadius: '9px',
                          padding: '6px 10px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <span style={{ fontSize: '11.5px', fontWeight: 900, color: '#0097D7', minWidth: '24px' }}>#{st.ordre}</span>
                          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0B2D48', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {st.name}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                          <button
                            type="button"
                            disabled={idx === 0 || reorderingId !== null}
                            onClick={() => void handleMoveSiteOrder(secSites, idx, -1)}
                            style={{
                              padding: '4px 6px',
                              borderRadius: '7px',
                              border: '1px solid #CBD5E1',
                              background: idx === 0 ? '#F1F5F9' : '#FFFFFF',
                              color: idx === 0 ? '#94A3B8' : '#0B2D48',
                              cursor: idx === 0 ? 'not-allowed' : 'pointer',
                            }}
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === secSites.length - 1 || reorderingId !== null}
                            onClick={() => void handleMoveSiteOrder(secSites, idx, 1)}
                            style={{
                              padding: '4px 6px',
                              borderRadius: '7px',
                              border: '1px solid #CBD5E1',
                              background: idx === secSites.length - 1 ? '#F1F5F9' : '#FFFFFF',
                              color: idx === secSites.length - 1 ? '#94A3B8' : '#0B2D48',
                              cursor: idx === secSites.length - 1 ? 'not-allowed' : 'pointer',
                            }}
                          >
                            <ArrowDown size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setToursModalOpen(false)}
                style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => void handleSaveToursConfig()}
                disabled={savingToursConfig}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #0B2D48, #0097D7)',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {savingToursConfig ? 'Enregistrement...' : 'Enregistrer tournées & sens'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          MODALE TOP 6 PRIORITÉS CLIENT (ÉDITABLE PAR RESPONSABLE DE SECTEUR)
         ================================================================ */}
      {top6ModalOpen && (
        <div
          onClick={() => setTop6ModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '20px',
              maxWidth: '620px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(0,0,0,0.28)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 900, color: '#0B2D48' }}>
                  ⭐ Priorités client (Top 6 par secteur / client)
                </h3>
                <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                  Définies par les Responsables de Secteur : affichées aux agents lors de chaque scan QR Code.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTop6ModalOpen(false)}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '8px', padding: '5px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                Client / Tournée à personnaliser
              </label>
              <FacilitySelect
                value={top6TargetSector}
                onChange={setTop6TargetSector}
                options={[
                  { value: '__DEFAULT__', label: '🌍 Modèle général (tous les secteurs par défaut)' },
                  ...allSectorOptions.map((sec) => ({
                    value: sec,
                    label: sec,
                    badge: draftSectorTop6[sec]?.length ? 'Personnalisé' : undefined,
                  })),
                ]}
                minWidth="100%"
              />
            </div>

            {top6TargetSector !== '__DEFAULT__' && !draftSectorTop6[top6TargetSector] && (
              <div style={{ fontSize: '12px', background: '#F0F9FF', border: '1px solid #BAE6FD', color: '#0C4A6E', borderRadius: '10px', padding: '8px 10px', marginBottom: '10px', fontWeight: 700 }}>
                Ce secteur utilise actuellement le modèle général. Modifiez un point ci-dessous pour créer une liste spécifique à <strong>{top6TargetSector}</strong>.
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', marginBottom: '12px' }}>
              {currentTop6Items.map((line, idx) => (
                <div key={idx} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <input
                    type="text"
                    value={line}
                    onChange={(e) => {
                      const next = [...currentTop6Items];
                      next[idx] = e.target.value;
                      setCurrentTop6Items(next);
                    }}
                    placeholder={`Priorité ${idx + 1}...`}
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      fontSize: '13px',
                      outline: 'none',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setCurrentTop6Items(currentTop6Items.filter((_, i) => i !== idx))}
                    style={{
                      padding: '8px',
                      borderRadius: '9px',
                      border: '1px solid #FECACA',
                      background: '#FEF2F2',
                      color: '#B91C1C',
                      cursor: 'pointer',
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
              <button
                type="button"
                onClick={() => setCurrentTop6Items([...currentTop6Items, `${currentTop6Items.length + 1}. `])}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 12px',
                  borderRadius: '9px',
                  border: '1px solid #CBD5E1',
                  background: '#F8FAFC',
                  color: '#0B2D48',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Plus size={14} /> Ajouter une priorité
              </button>

              {top6TargetSector !== '__DEFAULT__' && draftSectorTop6[top6TargetSector] && (
                <button
                  type="button"
                  onClick={() =>
                    setDraftSectorTop6((prev) => {
                      const copy = { ...prev };
                      delete copy[top6TargetSector];
                      return copy;
                    })
                  }
                  style={{
                    padding: '7px 11px',
                    borderRadius: '9px',
                    border: '1px solid #FED7AA',
                    background: '#FFF7ED',
                    color: '#C2410C',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Revenir au modèle général
                </button>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setTop6ModalOpen(false)}
                style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleSaveTop6()}
                disabled={savingTop6}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #0B2D48, #0097D7)',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {savingTop6 ? 'Enregistrement...' : 'Enregistrer les priorités'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          MODALE PERSONNALISATION DU FORMULAIRE QR MOBILE (POUR ÉMILIE)
         ================================================================ */}
      {formModalOpen && (
        <div
          onClick={() => setFormModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '20px',
              maxWidth: '620px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(0,0,0,0.28)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 900, color: '#0B2D48' }}>
                  📝 Personnaliser le formulaire QR mobile
                </h3>
                <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                  Émilie &amp; les Responsables de Secteur peuvent ajuster les boutons et blocs sans toucher au code.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '8px', padding: '5px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {/* 1. Puces d'anomalies */}
            <div style={{ marginBottom: '14px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '12px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                1. Boutons « Anomalies constatées » ({draftFormConfig.anomalyOptions.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                {draftFormConfig.anomalyOptions.map((opt) => (
                  <span
                    key={opt}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 9px',
                      borderRadius: '999px',
                      background: '#FFFFFF',
                      border: '1px solid #CBD5E1',
                      color: '#0B2D48',
                      fontSize: '12px',
                      fontWeight: 700,
                    }}
                  >
                    {opt}
                    <button
                      type="button"
                      onClick={() =>
                        setDraftFormConfig((prev) => ({
                          ...prev,
                          anomalyOptions: prev.anomalyOptions.filter((x) => x !== opt),
                        }))
                      }
                      style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: '7px' }}>
                <input
                  type="text"
                  value={newAnomalyOpt}
                  onChange={(e) => setNewAnomalyOpt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const v = newAnomalyOpt.trim();
                      if (v) {
                        setDraftFormConfig((prev) => ({
                          ...prev,
                          anomalyOptions: Array.from(new Set([...prev.anomalyOptions, v])),
                        }));
                        setNewAnomalyOpt('');
                      }
                    }
                  }}
                  placeholder="Ex : Distributeur savon, Serrure PMR, Sèche-mains..."
                  style={{ flex: 1, padding: '7px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '12.5px', outline: 'none' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = newAnomalyOpt.trim();
                    if (!v) return;
                    setDraftFormConfig((prev) => ({
                      ...prev,
                      anomalyOptions: Array.from(new Set([...prev.anomalyOptions, v])),
                    }));
                    setNewAnomalyOpt('');
                  }}
                  style={{ padding: '7px 12px', borderRadius: '9px', border: 'none', background: '#0097D7', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                >
                  + Ajouter
                </button>
              </div>
            </div>

            {/* 2. Motifs de fermeture */}
            <div style={{ marginBottom: '14px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '12px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                2. Motifs de fermeture ({draftFormConfig.closureReasons.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                {draftFormConfig.closureReasons.map((opt) => (
                  <span
                    key={opt}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 9px',
                      borderRadius: '999px',
                      background: '#FEF2F2',
                      border: '1px solid #FECACA',
                      color: '#991B1B',
                      fontSize: '12px',
                      fontWeight: 700,
                    }}
                  >
                    {opt}
                    <button
                      type="button"
                      onClick={() =>
                        setDraftFormConfig((prev) => ({
                          ...prev,
                          closureReasons: prev.closureReasons.filter((x) => x !== opt),
                        }))
                      }
                      style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: '7px' }}>
                <input
                  type="text"
                  value={newClosureOpt}
                  onChange={(e) => setNewClosureOpt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const v = newClosureOpt.trim();
                      if (v) {
                        setDraftFormConfig((prev) => ({
                          ...prev,
                          closureReasons: Array.from(new Set([...prev.closureReasons, v])),
                        }));
                        setNewClosureOpt('');
                      }
                    }
                  }}
                  placeholder="Ex : Coupure d'eau, Inondation, Travaux mairie..."
                  style={{ flex: 1, padding: '7px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '12.5px', outline: 'none' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = newClosureOpt.trim();
                    if (!v) return;
                    setDraftFormConfig((prev) => ({
                      ...prev,
                      closureReasons: Array.from(new Set([...prev.closureReasons, v])),
                    }));
                    setNewClosureOpt('');
                  }}
                  style={{ padding: '7px 12px', borderRadius: '9px', border: 'none', background: '#0097D7', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                >
                  + Ajouter
                </button>
              </div>
            </div>

            {/* 3. Blocs visibles sur le formulaire mobile */}
            <div style={{ marginBottom: '14px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '12px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '8px' }}>
                3. Sections affichées sur le téléphone de l’agent
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
                {(
                  [
                    { key: 'showTop6', label: '⭐ Top 6 priorités client' },
                    { key: 'showSdf', label: '👤 Interrupteur Présence SDF' },
                    { key: 'showTag', label: '🎨 Bloc Tag / Graffiti (4 états)' },
                    { key: 'showClosure', label: '🚨 Bloc Fermeture + Appel 02' },
                    { key: 'showPhoto', label: '📷 Photo justificative' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '7px',
                      padding: '7px 9px',
                      borderRadius: '9px',
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#0B2D48',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={draftFormConfig[item.key]}
                      onChange={(e) =>
                        setDraftFormConfig((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      style={{ width: '15px', height: '15px', accentColor: '#0097D7' }}
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleSaveFormConfig()}
                disabled={savingFormConfig}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #0B2D48, #0097D7)',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {savingFormConfig ? 'Enregistrement...' : 'Enregistrer le formulaire'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX PHOTO */}
      {photoLightbox && (
        <div
          onClick={() => setPhotoLightbox(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.8)',
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div style={{ color: '#fff', fontWeight: 800, marginBottom: '10px' }}>{photoLightbox.title}</div>
          <img
            src={photoLightbox.url}
            alt={photoLightbox.title}
            style={{ maxWidth: '92vw', maxHeight: '80vh', borderRadius: '14px', boxShadow: '0 20px 50px rgba(0,0,0,0.4)' }}
          />
        </div>
      )}
    </div>
  );
}
