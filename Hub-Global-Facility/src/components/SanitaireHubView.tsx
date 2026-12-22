import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Lock,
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
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import FacilitySelect from './FacilitySelect';
import SanitaireRouteMap from './SanitaireRouteMap';
import {
  ANOMALY_STATUT_OPTIONS,
  BOARD_SANITAIRE_ANOMALIES_ID,
  BOARD_SANITAIRE_PASSAGES_ID,
  BOARD_SANITAIRE_SITES_ID,
  CRENEAU_OPTIONS,
  DAY_KEYS_ORDER,
  DEFAULT_FORM_CONFIG,
  DEFAULT_RESPONSABLE_TEAMS,
  DEFAULT_SUMMER_END_MMDD,
  DEFAULT_SUMMER_START_MMDD,
  DayKey,
  NameDisplayFormat,
  PASSAGES_JOUR_OPTIONS,
  ResponsableTeamConfig,
  SAISON_SITE_OPTIONS,
  SANITAIRE_BRIDGE_BASE,
  SECTEUR_OPTIONS,
  STATUT_SITE_OPTIONS,
  SeasonMode,
  SanitaireAgentsConfig,
  SanitaireDashboardData,
  SanitaireFormConfig,
  SanitaireSite,
  SanitaireTourConfig,
  SectorMarketConfig,
  TourDirection,
  TourOrderMode,
  buildFoCommu003Rows,
  createSanitaireSite,
  downloadSanitaireClientReportPdf,
  exportFoCommu003Excel,
  fetchSanitaireAgentsConfig,
  fetchSanitaireDashboardData,
  fetchSanitaireTourConfig,
  generateQrDataUrl,
  getSanitaireOrderModeForSector,
  getTodayParisIso,
  isSiteActiveOnDay,
  matchesSanitaireCreneau,
  parseJoursActifs,
  printQrCodesSheet,
  resolveSanitaireEffectiveSeason,
  saveSanitaireAgentsConfig,
  saveSanitaireTourConfig,
  sendSanitaireEndOfTourReport,
  serializeJoursActifs,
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
  const [pilotageViewMode, setPilotageViewMode] = useState<'parcours' | 'liste'>('parcours');
  const [creneauFilter, setCreneauFilter] = useState<'all' | 'Matin' | 'Après-midi'>('all');
  const [sendingReport, setSendingReport] = useState(false);
  const [savingLiveRouteSec, setSavingLiveRouteSec] = useState<string | null>(null);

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

  // Onglet Anomalies (consultation uniquement — pas de modification dans le Hub)
  const [anomTypeFilter, setAnomTypeFilter] = useState('ALL');
  const [anomStatusFilter, setAnomStatusFilter] = useState('ALL');
  const [photoLightbox, setPhotoLightbox] = useState<{ url: string; title: string } | null>(null);

  // Modale gestion des agents de la tournée (listes par Responsable de secteur : Équipe + Astreinte)
  const [agentsModalOpen, setAgentsModalOpen] = useState(false);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [agentsSaving, setAgentsSaving] = useState(false);
  const [agentsMode, setAgentsMode] = useState<'teams' | 'custom' | 'all_active'>('teams');
  const [agentsNameFormat, setAgentsNameFormat] = useState<NameDisplayFormat>('first_initial');
  const [agentsList, setAgentsList] = useState<string[]>([]);
  const [draftTeams, setDraftTeams] = useState<ResponsableTeamConfig[]>(() =>
    DEFAULT_RESPONSABLE_TEAMS.map((t) => ({ ...t, sectors: [...t.sectors], agents: [...t.agents], astreinte: [...t.astreinte] }))
  );
  const [activeTeamId, setActiveTeamId] = useState<string>('emilie-tobie');
  const [teamAddTarget, setTeamAddTarget] = useState<'agents' | 'astreinte'>('agents');
  const [newRespName, setNewRespName] = useState('');
  const [showAddRespBox, setShowAddRespBox] = useState(false);
  const [agentsAllowFreeText, setAgentsAllowFreeText] = useState(true);
  const [companyActiveAgents, setCompanyActiveAgents] = useState<string[]>([]);
  const [effectiveAgentsCount, setEffectiveAgentsCount] = useState<number | null>(null);
  const [pickCompanyAgent, setPickCompanyAgent] = useState('');
  const [customAgentInput, setCustomAgentInput] = useState('');
  const [agentsMetaInfo, setAgentsMetaInfo] = useState<SanitaireAgentsConfig | null>(null);

  // Configuration des tournées, mode libre/guidé, marchés & démarrage
  const [tourConfig, setTourConfig] = useState<SanitaireTourConfig | null>(null);
  const [todayDayInfo, setTodayDayInfo] = useState<{ dayKey: DayKey; dayLabel: string }>({
    dayKey: 'lun',
    dayLabel: 'Lundi',
  });
  const [toursModalOpen, setToursModalOpen] = useState(false);
  const [savingToursConfig, setSavingToursConfig] = useState(false);
  const [newSectorInput, setNewSectorInput] = useState('');
  const [showAddSectorBox, setShowAddSectorBox] = useState(false);
  const [toursSelectedSector, setToursSelectedSector] = useState<string>('Saint-Nazaire');
  const [toursSubTab, setToursSubTab] = useState<'planning' | 'demarrage'>('planning');
  const [toursPreviewDay, setToursPreviewDay] = useState<DayKey>('lun');
  const [draftCustomSectors, setDraftCustomSectors] = useState<string[]>([]);
  const [draftOrderMode, setDraftOrderMode] = useState<Record<string, TourOrderMode>>({});
  const [draftDayDirs, setDraftDayDirs] = useState<Record<string, Partial<Record<DayKey, TourDirection>>>>({});
  const [draftDayStarts, setDraftDayStarts] = useState<Record<string, Partial<Record<DayKey, string>>>>({});
  const [draftGeneralInstructions, setDraftGeneralInstructions] = useState<string>('');
  const [draftTrainingUrl, setDraftTrainingUrl] = useState<string>('');
  const [draftTrainingLabel, setDraftTrainingLabel] = useState<string>('🎓 Accès formation & mémo qualité');
  const [draftInternalReportEmails, setDraftInternalReportEmails] = useState<string>('');
  const [draftSeasonMode, setDraftSeasonMode] = useState<SeasonMode>('auto');
  const [draftSummerStart, setDraftSummerStart] = useState<string>(DEFAULT_SUMMER_START_MMDD);
  const [draftSummerEnd, setDraftSummerEnd] = useState<string>(DEFAULT_SUMMER_END_MMDD);
  const [draftMarketDays, setDraftMarketDays] = useState<Record<string, SectorMarketConfig>>({});
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const [top6ModalOpen, setTop6ModalOpen] = useState(false);
  const [top6TargetSector, setTop6TargetSector] = useState<string>('__DEFAULT__');
  const [draftDefaultTop6, setDraftDefaultTop6] = useState<string[]>([]);
  const [draftSectorTop6, setDraftSectorTop6] = useState<Record<string, string[]>>({});
  const [savingTop6, setSavingTop6] = useState(false);

  // Modale Personnalisation du formulaire QR mobile (Global + Par tournée + Par sanitaire)
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [formScope, setFormScope] = useState<'global' | 'sector' | 'site'>('global');
  const [formTargetSector, setFormTargetSector] = useState<string>('');
  const [formTargetSiteCode, setFormTargetSiteCode] = useState<string>('');
  const [draftFormConfig, setDraftFormConfig] = useState<SanitaireFormConfig>({ ...DEFAULT_FORM_CONFIG });
  const [draftSectorFormConfig, setDraftSectorFormConfig] = useState<Record<string, SanitaireFormConfig>>({});
  const [draftSiteFormConfig, setDraftSiteFormConfig] = useState<Record<string, SanitaireFormConfig>>({});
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
      setAgentsMode(payload.config.mode || 'teams');
      setAgentsNameFormat(payload.config.nameFormat || 'first_initial');
      setAgentsList(payload.config.agents || []);
      const loadedTeams =
        Array.isArray(payload.config.teams) && payload.config.teams.length > 0
          ? payload.config.teams.map((t) => ({
              ...t,
              sectors: [...(t.sectors || [])],
              agents: [...(t.agents || [])],
              astreinte: [...(t.astreinte || [])],
            }))
          : DEFAULT_RESPONSABLE_TEAMS.map((t) => ({
              ...t,
              sectors: [...t.sectors],
              agents: [...t.agents],
              astreinte: [...t.astreinte],
            }));
      setDraftTeams(loadedTeams);
      setActiveTeamId((prev) => (loadedTeams.some((t) => t.id === prev) ? prev : loadedTeams[0]?.id || 'emilie-tobie'));
      setAgentsAllowFreeText(payload.config.allowFreeText !== false);
      setCompanyActiveAgents(payload.companyActiveAgents || []);
      setEffectiveAgentsCount(payload.effectiveAgents.length);
    } catch (err: any) {
      showToast('err', err?.message || 'Impossible de charger la liste des agents tournée.');
    } finally {
      setAgentsLoading(false);
    }
  }, [showToast]);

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

  const openAgentsModal = () => {
    setAgentsModalOpen(true);
    void loadAgentsConfig();
  };

  const openToursModal = () => {
    setDraftCustomSectors(tourConfig?.customSectors || []);
    setDraftOrderMode(JSON.parse(JSON.stringify(tourConfig?.sectorOrderMode || {})));
    setDraftDayDirs(JSON.parse(JSON.stringify(tourConfig?.sectorDayDirections || {})));
    setDraftDayStarts(JSON.parse(JSON.stringify(tourConfig?.sectorDayStartCode || {})));
    setDraftGeneralInstructions(tourConfig?.generalInstructions || '');
    setDraftTrainingUrl(tourConfig?.trainingUrl || '');
    setDraftTrainingLabel(tourConfig?.trainingLabel || '🎓 Accès formation & mémo qualité');
    setDraftInternalReportEmails(tourConfig?.internalReportEmails || '');
    setDraftSeasonMode(tourConfig?.seasonMode || 'auto');
    setDraftSummerStart(tourConfig?.summerStartMmDd || DEFAULT_SUMMER_START_MMDD);
    setDraftSummerEnd(tourConfig?.summerEndMmDd || DEFAULT_SUMMER_END_MMDD);
    setDraftMarketDays(JSON.parse(JSON.stringify(tourConfig?.sectorMarketDays || {})));
    const firstSec = allSectors[0] || 'Saint-Nazaire';
    setToursSelectedSector(firstSec);
    setToursSubTab('planning');
    setToursPreviewDay(todayDayInfo.dayKey || 'lun');
    setShowAddSectorBox(false);
    setNewSectorInput('');
    setToursModalOpen(true);
    void loadTourConfig();
  };

  const cloneFormCfg = (src?: SanitaireFormConfig): SanitaireFormConfig => {
    const c = src || DEFAULT_FORM_CONFIG;
    return {
      anomalyOptions: [...(c.anomalyOptions || DEFAULT_FORM_CONFIG.anomalyOptions)],
      closureReasons: [...(c.closureReasons || DEFAULT_FORM_CONFIG.closureReasons)],
      showSdf: c.showSdf !== false,
      showTag: c.showTag !== false,
      showClosure: c.showClosure !== false,
      showPhoto: c.showPhoto !== false,
      showTop6: c.showTop6 !== false,
    };
  };

  const openFormConfigModal = (opts?: { scope?: 'global' | 'sector' | 'site'; sector?: string; siteCode?: string }) => {
    setDraftFormConfig(cloneFormCfg(tourConfig?.formConfig));
    const secMap: Record<string, SanitaireFormConfig> = {};
    for (const [k, v] of Object.entries(tourConfig?.sectorFormConfig || {})) {
      secMap[k] = cloneFormCfg(v);
    }
    const siteMap: Record<string, SanitaireFormConfig> = {};
    for (const [k, v] of Object.entries(tourConfig?.siteFormConfig || {})) {
      siteMap[k.toUpperCase()] = cloneFormCfg(v);
    }
    setDraftSectorFormConfig(secMap);
    setDraftSiteFormConfig(siteMap);
    setFormScope(opts?.scope || 'global');
    setFormTargetSector(opts?.sector || allSectors[0] || 'Saint-Nazaire');
    setFormTargetSiteCode((opts?.siteCode || data?.sites[0]?.code || '').toUpperCase());
    setNewAnomalyOpt('');
    setNewClosureOpt('');
    setFormModalOpen(true);
    void loadTourConfig();
  };

  // Config active dans l'éditeur Formulaire QR (selon la portée choisie : global / tournée / sanitaire)
  const formEditorTarget = useMemo(() => {
    if (formScope === 'global') {
      return {
        isCustomized: true,
        inheritedFrom: null as string | null,
        config: draftFormConfig,
        targetLabel: 'toutes les tournées (Modèle global)',
      };
    }
    if (formScope === 'sector') {
      const sec = formTargetSector || allSectors[0] || '';
      const own = sec ? draftSectorFormConfig[sec] : undefined;
      return {
        isCustomized: Boolean(own),
        inheritedFrom: 'Modèle global',
        config: own || draftFormConfig,
        targetLabel: sec ? `la tournée ${sec}` : 'cette tournée',
      };
    }
    const code = (formTargetSiteCode || '').toUpperCase();
    const siteObj = (data?.sites || []).find((s) => s.code === code);
    const own = code ? draftSiteFormConfig[code] : undefined;
    const secCfg = siteObj?.secteur ? draftSectorFormConfig[siteObj.secteur] : undefined;
    return {
      isCustomized: Boolean(own),
      inheritedFrom: secCfg ? `la tournée ${siteObj?.secteur}` : 'le Modèle global',
      config: own || secCfg || draftFormConfig,
      targetLabel: siteObj ? `${siteObj.code} — ${siteObj.name}` : code || 'ce sanitaire',
    };
  }, [formScope, formTargetSector, formTargetSiteCode, draftFormConfig, draftSectorFormConfig, draftSiteFormConfig, allSectors, data]);

  const updateActiveFormConfig = (updater: (prev: SanitaireFormConfig) => SanitaireFormConfig) => {
    if (formScope === 'global') {
      setDraftFormConfig((prev) => updater(prev));
      return;
    }
    if (formScope === 'sector') {
      const sec = formTargetSector || allSectors[0] || '';
      if (!sec) return;
      setDraftSectorFormConfig((prev) => ({
        ...prev,
        [sec]: updater(prev[sec] ? cloneFormCfg(prev[sec]) : cloneFormCfg(draftFormConfig)),
      }));
      return;
    }
    const code = (formTargetSiteCode || '').toUpperCase();
    if (!code) return;
    const siteObj = (data?.sites || []).find((s) => s.code === code);
    const base = (siteObj?.secteur && draftSectorFormConfig[siteObj.secteur]) || draftFormConfig;
    setDraftSiteFormConfig((prev) => ({
      ...prev,
      [code]: updater(prev[code] ? cloneFormCfg(prev[code]) : cloneFormCfg(base)),
    }));
  };

  const resetActiveFormOverride = () => {
    if (formScope === 'sector' && formTargetSector) {
      setDraftSectorFormConfig((prev) => {
        const next = { ...prev };
        delete next[formTargetSector];
        return next;
      });
    } else if (formScope === 'site' && formTargetSiteCode) {
      const code = formTargetSiteCode.toUpperCase();
      setDraftSiteFormConfig((prev) => {
        const next = { ...prev };
        delete next[code];
        return next;
      });
    }
  };

  const handleSaveFormConfig = async () => {
    if (draftFormConfig.anomalyOptions.length === 0) {
      showToast('err', 'Conservez au moins une anomalie dans le modèle global.');
      return;
    }
    for (const [sec, cfg] of Object.entries(draftSectorFormConfig)) {
      if (cfg.anomalyOptions.length === 0) {
        showToast('err', `Ajoutez au moins une anomalie pour la tournée ${sec}.`);
        return;
      }
    }
    for (const [code, cfg] of Object.entries(draftSiteFormConfig)) {
      if (cfg.anomalyOptions.length === 0) {
        showToast('err', `Ajoutez au moins une anomalie pour le sanitaire ${code}.`);
        return;
      }
    }
    setSavingFormConfig(true);
    try {
      const saved = await saveSanitaireTourConfig({
        formConfig: draftFormConfig,
        sectorFormConfig: draftSectorFormConfig,
        siteFormConfig: draftSiteFormConfig,
        updatedBy: currentUserName || 'Responsable de secteur',
      });
      setTourConfig(saved);
      const secCnt = Object.keys(draftSectorFormConfig).length;
      const siteCnt = Object.keys(draftSiteFormConfig).length;
      showToast(
        'ok',
        'Formulaire QR mobile enregistré',
        `Actif en direct sur les QR Codes${secCnt + siteCnt > 0 ? ` (${secCnt} tournée(s) · ${siteCnt} site(s) perso)` : ''}.`
      );
      setFormModalOpen(false);
    } catch (err: any) {
      showToast('err', 'Erreur lors de la sauvegarde du formulaire', err?.message);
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
    setToursSelectedSector(clean);
    setShowAddSectorBox(false);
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

  const toggleSectorMarketDay = (sec: string, dayKey: DayKey) => {
    setDraftMarketDays((prev) => {
      const cur = prev[sec] || { days: [], note: '' };
      const has = cur.days.includes(dayKey);
      const nextDays = has ? cur.days.filter((d) => d !== dayKey) : [...cur.days, dayKey];
      return {
        ...prev,
        [sec]: { ...cur, days: nextDays },
      };
    });
  };

  const setSectorMarketNote = (sec: string, note: string) => {
    setDraftMarketDays((prev) => {
      const cur = prev[sec] || { days: [], note: '' };
      return {
        ...prev,
        [sec]: { ...cur, note },
      };
    });
  };

  const setSectorOrderModeDraft = (sec: string, mode: TourOrderMode) => {
    setDraftOrderMode((prev) => ({ ...prev, [sec]: mode }));
  };

  const handleLiveRouteConfigPatch = async (
    sec: string,
    patch: {
      sectorOrderMode?: Record<string, TourOrderMode>;
      sectorDayDirections?: Record<string, Partial<Record<DayKey, TourDirection>>>;
      sectorDayStartCode?: Record<string, Partial<Record<DayKey, string>>>;
    },
    successMsg: string
  ) => {
    setSavingLiveRouteSec(sec);
    try {
      const saved = await saveSanitaireTourConfig({
        ...patch,
        updatedBy: currentUserName || 'Responsable de secteur',
      });
      setTourConfig(saved);
      showToast('ok', successMsg);
    } catch (err: any) {
      showToast('err', err?.message || 'Impossible de mettre à jour ce parcours.');
    } finally {
      setSavingLiveRouteSec(null);
    }
  };

  const handleLiveToggleOrderMode = (sec: string, nextMode: TourOrderMode) => {
    const nextMap: Record<string, TourOrderMode> = {
      ...(tourConfig?.sectorOrderMode || {}),
      [sec]: nextMode,
    };
    void handleLiveRouteConfigPatch(
      sec,
      { sectorOrderMode: nextMap },
      `${sec} passé en ${nextMode === 'free' ? 'Parcours libre' : 'Parcours guidé'}.`
    );
  };

  const handleLiveToggleTodayDirection = (sec: string) => {
    const dayKey = todayDayInfo.dayKey;
    const cur = tourConfig?.sectorDayDirections?.[sec]?.[dayKey] || 'normal';
    const nextDir: TourDirection = cur === 'normal' ? 'inverse' : 'normal';
    const nextDirs = {
      ...(tourConfig?.sectorDayDirections || {}),
      [sec]: {
        ...(tourConfig?.sectorDayDirections?.[sec] || {}),
        [dayKey]: nextDir,
      },
    };
    void handleLiveRouteConfigPatch(
      sec,
      { sectorDayDirections: nextDirs },
      `${sec} (${todayDayInfo.dayLabel}) : ${nextDir === 'inverse' ? 'Sens inversé' : 'Sens normal'}.`
    );
  };

  const handleLiveSelectTodayStartCode = (sec: string, code: string) => {
    const dayKey = todayDayInfo.dayKey;
    const clean = String(code || '').trim().toUpperCase();
    const nextStarts = {
      ...(tourConfig?.sectorDayStartCode || {}),
      [sec]: {
        ...(tourConfig?.sectorDayStartCode?.[sec] || {}),
        [dayKey]: clean,
      },
    };
    void handleLiveRouteConfigPatch(
      sec,
      { sectorDayStartCode: nextStarts },
      clean
        ? `${sec} (${todayDayInfo.dayLabel}) : départ défini sur ${clean}.`
        : `${sec} (${todayDayInfo.dayLabel}) : départ remis par défaut (#1).`
    );
  };

  const handleSaveToursConfig = async () => {
    setSavingToursConfig(true);
    try {
      const saved = await saveSanitaireTourConfig({
        customSectors: draftCustomSectors,
        seasonMode: draftSeasonMode,
        summerStartMmDd: draftSummerStart,
        summerEndMmDd: draftSummerEnd,
        sectorOrderMode: draftOrderMode,
        sectorDayDirections: draftDayDirs,
        sectorDayStartCode: draftDayStarts,
        generalInstructions: draftGeneralInstructions.trim(),
        trainingUrl: draftTrainingUrl.trim(),
        trainingLabel: draftTrainingLabel.trim() || '🎓 Accès formation & mémo qualité',
        internalReportEmails: draftInternalReportEmails.trim(),
        sectorMarketDays: draftMarketDays,
        updatedBy: currentUserName || 'Responsable de secteur',
      });
      setTourConfig(saved);
      showToast('ok', 'Parcours, saison, marchés & écran de démarrage enregistrés.');
      setToursModalOpen(false);
    } catch (err: any) {
      showToast('err', err?.message || 'Impossible d’enregistrer la configuration des tournées.');
    } finally {
      setSavingToursConfig(false);
    }
  };

  const handleMoveSiteOrder = async (
    sectorSites: SanitaireSite[],
    index: number,
    delta: -1 | 1,
    opts?: { activeStartCode?: string; onAdjustStartCode?: (newStartCode: string) => void }
  ) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= sectorSites.length) return;
    const a = sectorSites[index];
    const b = sectorSites[targetIdx];
    setReorderingId(a.id);
    try {
      // Si deux sanitaires partagent le même numéro d'ordre, on réindexe proprement tout le secteur
      if (a.ordre === b.ordre) {
        const reordered = [...sectorSites];
        reordered[index] = b;
        reordered[targetIdx] = a;
        await Promise.all(
          reordered.map((st, idx) => updateSanitaireSite(monday, st.id, { ordre: idx + 1 }))
        );
      } else {
        await Promise.all([
          updateSanitaireSite(monday, a.id, { ordre: b.ordre }),
          updateSanitaireSite(monday, b.id, { ordre: a.ordre }),
        ]);
      }

      // Si un départ personnalisé est actif et que l'étape #1 a changé de place, on recale le départ sur le nouveau #1
      if (opts?.activeStartCode && opts.onAdjustStartCode && (index === 0 || targetIdx === 0)) {
        const nextFirst = index === 0 ? b : a;
        opts.onAdjustStartCode(nextFirst.code);
      }

      showToast('ok', `Ordre mis à jour : ${a.name}`);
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

  const activeTeam = useMemo(
    () => draftTeams.find((t) => t.id === activeTeamId) || draftTeams[0] || null,
    [draftTeams, activeTeamId]
  );

  const updateActiveTeam = (updater: (t: ResponsableTeamConfig) => ResponsableTeamConfig) => {
    if (!activeTeam) return;
    setDraftTeams((prev) => prev.map((t) => (t.id === activeTeam.id ? updater(t) : t)));
  };

  const handleAddResponsableTeam = () => {
    const clean = newRespName.trim();
    if (!clean) return;
    const id =
      clean
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `resp-${Date.now()}`;
    const uniqId = draftTeams.some((t) => t.id === id) ? `${id}-${Date.now().toString().slice(-3)}` : id;
    const nextTeam: ResponsableTeamConfig = {
      id: uniqId,
      responsableName: clean,
      sectors: [],
      agents: [],
      astreinte: [],
    };
    setDraftTeams((prev) => [...prev, nextTeam]);
    setActiveTeamId(uniqId);
    setNewRespName('');
    setShowAddRespBox(false);
    setAgentsMode('teams');
  };

  const handleRemoveResponsableTeam = (id: string) => {
    if (draftTeams.length <= 1) return;
    const next = draftTeams.filter((t) => t.id !== id);
    setDraftTeams(next);
    if (activeTeamId === id) setActiveTeamId(next[0]?.id || '');
  };

  const handleToggleTeamSector = (sec: string) => {
    if (!activeTeam) return;
    setDraftTeams((prev) =>
      prev.map((t) => {
        if (t.id === activeTeam.id) {
          const has = t.sectors.includes(sec);
          return { ...t, sectors: has ? t.sectors.filter((s) => s !== sec) : [...t.sectors, sec] };
        }
        // Un secteur appartient à une seule responsable : on le retire des autres si on l'assigne ici
        if (!activeTeam.sectors.includes(sec)) {
          return { ...t, sectors: t.sectors.filter((s) => s !== sec) };
        }
        return t;
      })
    );
  };

  const handleAddMemberToActiveTeam = (rawVal: string) => {
    const val = rawVal.trim();
    if (!val || !activeTeam) return;
    updateActiveTeam((t) => {
      if (teamAddTarget === 'astreinte') {
        return {
          ...t,
          agents: t.agents.filter((x) => x !== val),
          astreinte: Array.from(new Set([...t.astreinte, val])),
        };
      }
      return {
        ...t,
        astreinte: t.astreinte.filter((x) => x !== val),
        agents: Array.from(new Set([...t.agents, val])),
      };
    });
  };

  const handleRemoveMemberFromActiveTeam = (name: string, bucket: 'agents' | 'astreinte') => {
    updateActiveTeam((t) => ({
      ...t,
      [bucket]: t[bucket].filter((x) => x !== name),
    }));
  };

  const handleAddAgentFromCompany = () => {
    const val = pickCompanyAgent.trim();
    if (!val) return;
    if (agentsMode === 'teams') {
      handleAddMemberToActiveTeam(val);
    } else {
      setAgentsList((prev) =>
        Array.from(new Set([...prev, val])).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
      );
    }
    setPickCompanyAgent('');
  };

  const handleAddCustomAgent = () => {
    const val = customAgentInput.trim();
    if (!val) return;
    if (agentsMode === 'teams') {
      handleAddMemberToActiveTeam(val);
    } else {
      setAgentsList((prev) =>
        Array.from(new Set([...prev, val])).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
      );
    }
    setCustomAgentInput('');
  };

  const handleSaveAgents = async () => {
    if (agentsMode === 'teams' && draftTeams.every((t) => t.agents.length === 0 && t.astreinte.length === 0)) {
      showToast('err', 'Ajoutez au moins un agent ou une personne d’astreinte dans une équipe.');
      return;
    }
    setAgentsSaving(true);
    try {
      const res = await saveSanitaireAgentsConfig({
        mode: agentsMode,
        nameFormat: agentsNameFormat,
        agents: agentsList,
        teams: draftTeams,
        allowFreeText: agentsAllowFreeText,
        updatedBy: currentUserName || 'Responsable de secteur',
      });
      setAgentsMetaInfo(res.config);
      setEffectiveAgentsCount(res.effectiveAgents.length);
      showToast(
        'ok',
        'Équipes par Responsable de secteur enregistrées',
        `Chaque secteur n’affiche désormais que sa propre équipe + astreinte sur le QR mobile.`
      );
      setAgentsModalOpen(false);
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur lors de la sauvegarde de la liste.');
    } finally {
      setAgentsSaving(false);
    }
  };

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

  const effectiveSeason = useMemo<'Hiver' | 'Été'>(
    () => resolveSanitaireEffectiveSeason(tourConfig, todayIso),
    [tourConfig, todayIso]
  );

  // Sites de la tournée du jour filtrés automatiquement par secteurs + saison auto + prévus aujourd'hui + sens & départ du jour
  const tourSites = useMemo(() => {
    if (!data) return [];
    let list = data.sites.filter((s) => selectedSectors.includes(s.secteur));
    list = list.filter((s) =>
      effectiveSeason === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement'
    );
    list = list.filter((s) => isSiteActiveOnDay(s, todayDayInfo.dayKey));
    list = list.filter((s) => matchesSanitaireCreneau(s.creneau, creneauFilter));

    const bySec = new Map<string, SanitaireSite[]>();
    for (const s of list) {
      const arr = bySec.get(s.secteur) || [];
      arr.push(s);
      bySec.set(s.secteur, arr);
    }
    const ordered: SanitaireSite[] = [];
    for (const [sec, arr] of bySec.entries()) {
      const secMode = getSanitaireOrderModeForSector(tourConfig?.sectorOrderMode, sec);
      let seq = [...arr].sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code));
      if (secMode !== 'free') {
        const todayDir = tourConfig?.sectorDayDirections?.[sec]?.[todayDayInfo.dayKey] || 'normal';
        if (todayDir === 'inverse') seq = seq.reverse();
        const startCode = (tourConfig?.sectorDayStartCode?.[sec]?.[todayDayInfo.dayKey] || '').toUpperCase();
        if (startCode) {
          const idx = seq.findIndex((x) => x.code === startCode);
          if (idx > 0) seq = [...seq.slice(idx), ...seq.slice(0, idx)];
        }
      }
      ordered.push(...seq);
    }
    return ordered;
  }, [data, selectedSectors, effectiveSeason, creneauFilter, todayDayInfo.dayKey, tourConfig]);

  const todayMarketAlerts = useMemo(() => {
    const map = tourConfig?.sectorMarketDays || {};
    return selectedSectors
      .filter((sec) => (map[sec]?.days || []).includes(todayDayInfo.dayKey))
      .map((sec) => ({ secteur: sec, note: map[sec]?.note || '' }));
  }, [selectedSectors, tourConfig, todayDayInfo.dayKey]);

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
        saison: effectiveSeason,
        creneau: creneauFilter === 'all' ? '' : creneauFilter,
        salarie: currentUserName || 'Responsable de secteur',
      });
      if (res.sentReports.length === 0) {
        showToast('err', 'Aucun rapport envoyé (vérifiez les e-mails clients des sanitaires).');
      } else {
        showToast(
          'ok',
          `${res.sentReports.length} rapport(s) + PDF envoyé(s) : ${res.sentReports
            .map(
              (r) =>
                `${r.secteur} ➔ ${r.toEmail}${r.ccEmails && r.ccEmails.length > 0 ? ` (CC : ${r.ccEmails.join(', ')})` : ''}`
            )
            .join(' · ')}`
        );
      }
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur lors de l’envoi du rapport.');
    } finally {
      setSendingReport(false);
    }
  };

  const handleDownloadClientPdf = async () => {
    if (selectedSectors.length === 0) {
      showToast('err', 'Sélectionnez au moins un secteur pour générer sa synthèse PDF.');
      return;
    }
    setDownloadingPdf(true);
    try {
      const files: string[] = [];
      for (const sec of selectedSectors) {
        const fname = await downloadSanitaireClientReportPdf({
          secteur: sec,
          saison: effectiveSeason,
          creneau: creneauFilter === 'all' ? '' : creneauFilter,
          salarie: currentUserName || 'Responsable de secteur',
        });
        files.push(fname);
      }
      showToast(
        'ok',
        files.length === 1
          ? `Synthèse PDF téléchargée : ${files[0]}`
          : `${files.length} synthèses PDF téléchargées (${selectedSectors.join(', ')})`
      );
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur lors de la génération du PDF client.');
    } finally {
      setDownloadingPdf(false);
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
    setFormStatut(site.statut === 'Actif' ? 'Actif' : 'En pause');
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
                    background: 'rgba(255,255,255,0.18)',
                    border: '1px solid rgba(255,255,255,0.32)',
                    color: '#FFFFFF',
                    fontSize: '10.5px',
                    fontWeight: 900,
                    padding: '2px 9px',
                    borderRadius: '999px',
                    letterSpacing: '0.04em',
                  }}
                >
                  PILOTAGE TERRAIN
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
          Chargement des tableaux Tournée Sanitaire...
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
                  <FacilitySelect
                    value={creneauFilter}
                    onChange={(v) => setCreneauFilter(v as 'all' | 'Matin' | 'Après-midi')}
                    compact
                    minWidth="155px"
                    options={[
                      { value: 'all', label: '🗓️ Toute la journée' },
                      { value: 'Matin', label: '🌅 Matin' },
                      { value: 'Après-midi', label: '🌇 Après-midi' },
                    ]}
                  />

                  <button
                    type="button"
                    onClick={() => void handleDownloadClientPdf()}
                    disabled={downloadingPdf || selectedSectors.length === 0}
                    title="Télécharger la synthèse officielle PDF client (0 e-mail envoyé)"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 13px',
                      borderRadius: '10px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: downloadingPdf ? 'wait' : 'pointer',
                      border: '1.5px solid #39A9DC',
                      background: '#FFFFFF',
                      color: '#1B4565',
                      opacity: selectedSectors.length === 0 ? 0.5 : 1,
                    }}
                  >
                    <Download size={14} />
                    {downloadingPdf
                      ? 'Génération PDF...'
                      : selectedSectors.length === 1
                        ? `PDF client (${selectedSectors[0]})`
                        : `PDF client (${selectedSectors.length})`}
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
                    {sendingReport
                      ? 'Envoi + PDF...'
                      : creneauFilter === 'all'
                        ? 'Envoyer rapport + PDF'
                        : `Envoyer rapport + PDF (${creneauFilter})`}
                  </button>
                </div>
              </div>

              {todayMarketAlerts.length > 0 && (
                <div
                  style={{
                    background: '#FFFBEB',
                    border: '1.5px solid #F59E0B',
                    borderRadius: '13px',
                    padding: '10px 14px',
                    marginBottom: '14px',
                    color: '#92400E',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <span style={{ fontWeight: 900 }}>🛍️ Jour de marché ({todayDayInfo.dayLabel}) :</span>
                  {todayMarketAlerts.map((m) => (
                    <span
                      key={m.secteur}
                      style={{
                        background: '#FEF3C7',
                        border: '1px solid #FCD34D',
                        borderRadius: '999px',
                        padding: '2px 10px',
                        fontSize: '12px',
                      }}
                    >
                      <strong>{m.secteur}</strong>
                      {m.note ? ` — ${m.note}` : ''}
                    </span>
                  ))}
                </div>
              )}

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
                  onClick={() => setActiveTab('anomalies')}
                  title="Voir les anomalies & fermetures en cours"
                  style={{
                    background: openAnomaliesCount > 0 ? '#FEF2F2' : '#FFFFFF',
                    border: `1px solid ${openAnomaliesCount > 0 ? '#FECACA' : '#E2E8F0'}`,
                    borderRadius: '15px',
                    padding: '14px 16px',
                    cursor: 'pointer',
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
                  <div style={{ fontSize: '12px', color: openAnomaliesCount > 0 ? '#B91C1C' : '#64748B', marginTop: '4px', fontWeight: 700 }}>
                    {openAnomaliesCount > 0 ? 'À suivre ou en cours · Voir ➔' : 'Aucune anomalie ouverte'}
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
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 800, color: '#0B2D48' }}>
                      Feuille de route — {todayDayInfo.dayLabel} ({tourSites.length} sanitaire{tourSites.length > 1 ? 's' : ''})
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>
                      Suivi en temps réel · Période <strong>{effectiveSeason}</strong>
                      {(!tourConfig?.seasonMode || tourConfig.seasonMode === 'auto') ? ' (auto)' : ' (forcée)'} · cliquez sur « Ajuster » pour modifier l’ordre ou le sens sur place
                    </div>
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      background: '#E2E8F0',
                      padding: '3px',
                      borderRadius: '10px',
                      gap: '3px',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setPilotageViewMode('parcours')}
                      style={{
                        padding: '6px 11px',
                        borderRadius: '8px',
                        border: 'none',
                        background: pilotageViewMode === 'parcours' ? '#FFFFFF' : 'transparent',
                        color: pilotageViewMode === 'parcours' ? '#0B2D48' : '#475569',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        boxShadow: pilotageViewMode === 'parcours' ? '0 1px 4px rgba(15,23,42,0.1)' : 'none',
                      }}
                    >
                      🗺️ Vue Parcours
                    </button>
                    <button
                      type="button"
                      onClick={() => setPilotageViewMode('liste')}
                      style={{
                        padding: '6px 11px',
                        borderRadius: '8px',
                        border: 'none',
                        background: pilotageViewMode === 'liste' ? '#FFFFFF' : 'transparent',
                        color: pilotageViewMode === 'liste' ? '#0B2D48' : '#475569',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        boxShadow: pilotageViewMode === 'liste' ? '0 1px 4px rgba(15,23,42,0.1)' : 'none',
                      }}
                    >
                      📋 Vue Liste
                    </button>
                  </div>
                </div>

                {pilotageViewMode === 'parcours' ? (
                  <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    {(() => {
                      const grouped = new Map<string, SanitaireSite[]>();
                      for (const st of tourSites) {
                        const arr = grouped.get(st.secteur) || [];
                        arr.push(st);
                        grouped.set(st.secteur, arr);
                      }
                      if (grouped.size === 0) {
                        return (
                          <div style={{ textAlign: 'center', padding: '26px 12px', color: '#64748B', fontSize: '13px', fontWeight: 700 }}>
                            Aucun sanitaire prévu pour cette sélection.
                          </div>
                        );
                      }
                      return Array.from(grouped.entries()).map(([sec, secList]) => {
                        const secMode = getSanitaireOrderModeForSector(tourConfig?.sectorOrderMode, sec);
                        const secDir = tourConfig?.sectorDayDirections?.[sec]?.[todayDayInfo.dayKey] || 'normal';
                        const secStart = tourConfig?.sectorDayStartCode?.[sec]?.[todayDayInfo.dayKey] || '';
                        const marketCfg = tourConfig?.sectorMarketDays?.[sec];
                        const secMarketToday = Boolean(marketCfg?.days?.includes(todayDayInfo.dayKey));
                        return (
                          <SanitaireRouteMap
                            key={sec}
                            secteur={sec}
                            sites={secList}
                            orderMode={secMode}
                            variant="live"
                            direction={secDir}
                            startCode={secStart}
                            dayLabel={todayDayInfo.dayLabel}
                            isMarketDay={secMarketToday}
                            marketNote={marketCfg?.note || ''}
                            mobileTestUrl={`${SANITAIRE_BRIDGE_BASE}/sanitaire?secteur=${encodeURIComponent(sec)}`}
                            onToggleOrderMode={(nextMode) => handleLiveToggleOrderMode(sec, nextMode)}
                            onToggleDirection={() => handleLiveToggleTodayDirection(sec)}
                            onSelectStartCode={(code) => handleLiveSelectTodayStartCode(sec, code)}
                            onMoveSite={(idx, delta) =>
                              void handleMoveSiteOrder(secList, idx, delta, {
                                activeStartCode: secStart,
                                onAdjustStartCode: (newCode) => handleLiveSelectTodayStartCode(sec, newCode),
                              })
                            }
                            reorderingId={reorderingId}
                            savingLiveConfig={savingLiveRouteSec === sec}
                            passagesByCode={todayPassagesByCode}
                            openAnomaliesByCode={openAnomaliesByCode}
                          />
                        );
                      });
                    })()}
                  </div>
                ) : (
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
                )}
              </div>
            </div>
          )}

          {/* ================================================================
              TAB 2 : SANITAIRES & QR CODES
             ================================================================ */}
          {activeTab === 'sanitaires' && (() => {
            const customFormCount =
              Object.keys(tourConfig?.sectorFormConfig || {}).length +
              Object.keys(tourConfig?.siteFormConfig || {}).length;
            return (
            <div>
              {/* Ligne 1 : Recherche, filtre secteur & actions principales */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  marginBottom: '10px',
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

              {/* Ligne 2 : Barre dédiée & ultra-lisible Réglages Responsable de Secteur */}
              <div
                style={{
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: '13px',
                  padding: '9px 12px',
                  marginBottom: '14px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: '11.5px', fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  ⚙️ Réglages Responsable de Secteur
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                  <button
                    type="button"
                    onClick={openToursModal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '9px',
                      border: '1px solid #C7D2FE',
                      background: '#FFFFFF',
                      color: '#1E1B4B',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <MapPin size={14} color="#4F46E5" />
                    Tournées, sens, marchés &amp; démarrage
                  </button>
                  <button
                    type="button"
                    onClick={openTop6Modal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '9px',
                      border: '1px solid #FDE68A',
                      background: '#FFFFFF',
                      color: '#92400E',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Star size={14} color="#D97706" />
                    Priorités client (Top 6)
                  </button>
                  <button
                    type="button"
                    onClick={() => openFormConfigModal()}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '9px',
                      border: '1px solid #E9D5FF',
                      background: '#FFFFFF',
                      color: '#6B21A8',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <SlidersHorizontal size={14} color="#7C3AED" />
                    <span>Formulaire QR mobile</span>
                    {customFormCount > 0 && (
                      <span style={{ fontSize: '10px', fontWeight: 900, padding: '1px 6px', borderRadius: '999px', background: '#F3E8FF', color: '#6B21A8' }}>
                        {customFormCount} perso
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={openAgentsModal}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '9px',
                      border: '1px solid #B7D8EA',
                      background: '#FFFFFF',
                      color: '#0B2D48',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Users size={14} color="#0097D7" />
                    Agents tournée{effectiveAgentsCount !== null ? ` (${effectiveAgentsCount})` : ''}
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
                  const hasSiteQrOverride = Boolean(tourConfig?.siteFormConfig?.[s.code.toUpperCase()]);
                  const hasSectorQrOverride = Boolean(tourConfig?.sectorFormConfig?.[s.secteur]);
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
                          {(hasSiteQrOverride || hasSectorQrOverride) && (
                            <button
                              type="button"
                              onClick={() =>
                                openFormConfigModal({
                                  scope: hasSiteQrOverride ? 'site' : 'sector',
                                  sector: s.secteur,
                                  siteCode: s.code,
                                })
                              }
                              title={
                                hasSiteQrOverride
                                  ? 'Formulaire QR personnalisé pour ce sanitaire (cliquer pour modifier)'
                                  : `Formulaire QR personnalisé pour la tournée ${s.secteur}`
                              }
                              style={{
                                fontSize: '10px',
                                fontWeight: 800,
                                padding: '1px 7px',
                                borderRadius: '999px',
                                background: '#F3E8FF',
                                color: '#6B21A8',
                                border: '1px solid #E9D5FF',
                                cursor: 'pointer',
                              }}
                            >
                              📝 {hasSiteQrOverride ? 'QR site' : 'QR tournée'}
                            </button>
                          )}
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
                      <div
                        style={{
                          display: 'inline-flex',
                          padding: '2px',
                          borderRadius: '10px',
                          background: '#F1F5F9',
                          border: '1px solid #E2E8F0',
                          gap: '2px',
                        }}
                      >
                        {STATUT_SITE_OPTIONS.map((st) => {
                          const effectiveStatut = s.statut === 'Actif' ? 'Actif' : 'En pause';
                          const act = effectiveStatut === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={isSavingStatut}
                              onClick={() => void handleQuickStatutToggle(s, st)}
                              style={{
                                fontSize: '11px',
                                fontWeight: 800,
                                padding: '4px 10px',
                                borderRadius: '8px',
                                cursor: isSavingStatut ? 'wait' : 'pointer',
                                transition: 'all 0.16s ease',
                                opacity: isSavingStatut && !act ? 0.55 : 1,
                                border: 'none',
                                background: act
                                  ? st === 'Actif'
                                    ? '#059669'
                                    : '#64748B'
                                  : 'transparent',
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
            );
          })()}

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
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      color: '#64748B',
                      background: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      borderRadius: '999px',
                      padding: '4px 10px',
                    }}
                  >
                    <Lock size={12} /> Consultation seule (suivi terrain)
                  </span>
                  <a
                    href={`https://groupefacility.monday.com/boards/${BOARD_SANITAIRE_ANOMALIES_ID}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: '12.5px', fontWeight: 700, color: '#0097D7', textDecoration: 'none' }}
                  >
                    Ouvrir le tableau Monday Anomalies ↗
                  </a>
                </div>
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
                        <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '5px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                          <span>
                            📅 Signalé le{' '}
                            <strong>
                              {/^\d{4}-\d{2}-\d{2}$/.test(a.date)
                                ? `${a.date.slice(8, 10)}/${a.date.slice(5, 7)}/${a.date.slice(0, 4)}`
                                : a.date || '—'}
                            </strong>
                            {a.heure ? ` à ${a.heure}` : ''} · Agent : <strong>{a.salarie || '—'}</strong>
                          </span>
                          {a.statut === 'Résolu' && a.resolvedAt && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '2px 8px',
                                borderRadius: '999px',
                                background: '#ECFDF5',
                                border: '1px solid #A7F3D0',
                                color: '#047857',
                                fontWeight: 800,
                                fontSize: '11px',
                              }}
                            >
                              ✅ Résolu le {a.resolvedAt}
                            </span>
                          )}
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
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '5px 11px',
                              borderRadius: '999px',
                              fontSize: '12px',
                              fontWeight: 800,
                              background:
                                a.statut === 'Résolu'
                                  ? '#ECFDF5'
                                  : a.statut === 'Client prévenu'
                                    ? '#EFF6FF'
                                    : a.statut === 'En cours'
                                      ? '#FFFBEB'
                                      : '#FEF2F2',
                              border: `1px solid ${
                                a.statut === 'Résolu'
                                  ? '#A7F3D0'
                                  : a.statut === 'Client prévenu'
                                    ? '#BFDBFE'
                                    : a.statut === 'En cours'
                                      ? '#FDE68A'
                                      : '#FECACA'
                              }`,
                              color:
                                a.statut === 'Résolu'
                                  ? '#047857'
                                  : a.statut === 'Client prévenu'
                                    ? '#1D4ED8'
                                    : a.statut === 'En cours'
                                      ? '#B45309'
                                      : '#B91C1C',
                            }}
                          >
                            {a.statut === 'Résolu' ? '✓ Résolu' : a.statut}
                          </span>
                          {a.statut === 'Résolu' && a.resolvedAt ? (
                            <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#059669' }}>
                              le {a.resolvedAt}
                            </span>
                          ) : a.statut !== 'Nouveau' && a.statusChangedAt ? (
                            <span style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748B' }}>
                              MàJ le {a.statusChangedAt}
                            </span>
                          ) : null}
                        </div>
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

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <div>
                {!creatingSite && editingSite && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = editingSite;
                      setEditingSite(null);
                      openFormConfigModal({ scope: 'site', sector: target.secteur, siteCode: target.code });
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '8px 11px',
                      borderRadius: '10px',
                      border: '1px solid #E9D5FF',
                      background: '#FAF5FF',
                      color: '#6B21A8',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <SlidersHorizontal size={13} />
                    Formulaire QR de ce site
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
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
                  👥 Équipes &amp; Astreintes par Responsable de secteur
                </h3>
                <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                  Chaque responsable définit sa propre liste (Équipe + Astreinte) : seul son personnel apparaît au scan QR de ses secteurs.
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
                {/* Sélecteur de Responsable de secteur */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px', alignItems: 'center' }}>
                  {draftTeams.map((team) => {
                    const isAct = activeTeam?.id === team.id;
                    return (
                      <button
                        key={team.id}
                        type="button"
                        onClick={() => {
                          setActiveTeamId(team.id);
                          setAgentsMode('teams');
                        }}
                        style={{
                          padding: '7px 12px',
                          borderRadius: '999px',
                          border: isAct ? '2px solid #0B2D48' : '1px solid #CBD5E1',
                          background: isAct ? '#0B2D48' : '#F8FAFC',
                          color: isAct ? '#FFFFFF' : '#334155',
                          fontSize: '12.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        👤 {team.responsableName} ({team.agents.length + team.astreinte.length})
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setShowAddRespBox((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '6px 11px',
                      borderRadius: '999px',
                      border: '1.5px dashed #0097D7',
                      background: showAddRespBox ? '#EBF6FC' : '#FFFFFF',
                      color: '#0097D7',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Plus size={13} /> Ajouter une responsable
                  </button>
                </div>

                {showAddRespBox && (
                  <div style={{ marginBottom: '12px', background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '12px', padding: '10px 12px' }}>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                      Nom de la Responsable de secteur
                    </label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        type="text"
                        value={newRespName}
                        onChange={(e) => setNewRespName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddResponsableTeam();
                          }
                        }}
                        placeholder="Ex : Natacha THOMAS, Ketty PAULIN..."
                        style={{ flex: 1, padding: '8px 11px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', outline: 'none', background: '#FFFFFF' }}
                      />
                      <button
                        type="button"
                        onClick={handleAddResponsableTeam}
                        disabled={!newRespName.trim()}
                        style={{
                          padding: '8px 14px',
                          borderRadius: '10px',
                          border: 'none',
                          background: newRespName.trim() ? '#0097D7' : '#CBD5E1',
                          color: '#FFFFFF',
                          fontSize: '12.5px',
                          fontWeight: 800,
                          cursor: newRespName.trim() ? 'pointer' : 'not-allowed',
                        }}
                      >
                        Créer
                      </button>
                    </div>
                  </div>
                )}

                {activeTeam && (
                  <>
                    {/* Secteurs rattachés à cette responsable */}
                    <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '10px 12px', marginBottom: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '7px', gap: '8px' }}>
                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#334155' }}>
                          📍 Secteurs gérés par {activeTeam.responsableName}
                        </span>
                        {draftTeams.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveResponsableTeam(activeTeam.id)}
                            style={{ fontSize: '11px', fontWeight: 800, color: '#DC2626', background: 'none', border: 'none', cursor: 'pointer' }}
                          >
                            Supprimer ce profil
                          </button>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {allSectorOptions.map((sec) => {
                          const assigned = activeTeam.sectors.includes(sec);
                          return (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => handleToggleTeamSector(sec)}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '999px',
                                fontSize: '11.5px',
                                fontWeight: 800,
                                cursor: 'pointer',
                                border: assigned ? '1.5px solid #0097D7' : '1px solid #CBD5E1',
                                background: assigned ? '#EBF6FC' : '#FFFFFF',
                                color: assigned ? '#0B2D48' : '#64748B',
                              }}
                            >
                              {assigned ? '✓ ' : ''}{sec}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Choix de la cible d'ajout (Équipe vs Astreinte) */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12px', fontWeight: 800, color: '#334155' }}>Ajouter dans :</span>
                      <button
                        type="button"
                        onClick={() => setTeamAddTarget('agents')}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '999px',
                          border: teamAddTarget === 'agents' ? '1.5px solid #0B2D48' : '1px solid #CBD5E1',
                          background: teamAddTarget === 'agents' ? '#0B2D48' : '#FFFFFF',
                          color: teamAddTarget === 'agents' ? '#FFFFFF' : '#475569',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        👷 Équipe ({activeTeam.agents.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setTeamAddTarget('astreinte')}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '999px',
                          border: teamAddTarget === 'astreinte' ? '1.5px solid #D97706' : '1px solid #CBD5E1',
                          background: teamAddTarget === 'astreinte' ? '#F59E0B' : '#FFFFFF',
                          color: teamAddTarget === 'astreinte' ? '#FFFFFF' : '#475569',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        🔔 Astreinte ({activeTeam.astreinte.length})
                      </button>
                    </div>

                    {/* Ajout depuis Liste des Salariés */}
                    <div style={{ marginBottom: '10px' }}>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                        Choisir depuis « 👥 Liste des Salariés » (En poste)
                      </label>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <div style={{ flex: 1 }}>
                          <FacilitySelect
                            value={pickCompanyAgent}
                            onChange={setPickCompanyAgent}
                            searchable
                            placeholder="Rechercher un prénom..."
                            options={companyActiveAgents
                              .filter((n) => !activeTeam.agents.includes(n) && !activeTeam.astreinte.includes(n))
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

                    {/* Ajout manuel */}
                    <div style={{ marginBottom: '12px' }}>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                        Ou saisir un prénom manuellement (saisonnier, remplaçant…)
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
                          placeholder="Ex : Eddy, Mourad, Vania..."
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

                    {/* Bloc Équipe titulaire */}
                    <div style={{ background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '12px', padding: '10px 12px', marginBottom: '10px' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 900, color: '#0B2D48', marginBottom: '7px' }}>
                        👷 Équipe titulaire — {activeTeam.responsableName} ({activeTeam.agents.length})
                      </div>
                      {activeTeam.agents.length === 0 ? (
                        <div style={{ fontSize: '12px', color: '#64748B', fontStyle: 'italic' }}>Aucun agent dans l’équipe.</div>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {activeTeam.agents.map((name) => (
                            <span
                              key={name}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '4px 10px',
                                borderRadius: '999px',
                                background: '#FFFFFF',
                                border: '1px solid #7DD3FC',
                                color: '#0B2D48',
                                fontSize: '12px',
                                fontWeight: 800,
                              }}
                            >
                              {name}
                              <button
                                type="button"
                                onClick={() => handleRemoveMemberFromActiveTeam(name, 'agents')}
                                style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                              >
                                <X size={13} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Bloc Astreinte */}
                    <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '12px', padding: '10px 12px', marginBottom: '12px' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 900, color: '#92400E', marginBottom: '7px' }}>
                        🔔 Astreinte — {activeTeam.responsableName} ({activeTeam.astreinte.length})
                      </div>
                      {activeTeam.astreinte.length === 0 ? (
                        <div style={{ fontSize: '12px', color: '#78350F', fontStyle: 'italic' }}>Aucune personne en astreinte.</div>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {activeTeam.astreinte.map((name) => (
                            <span
                              key={name}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '4px 10px',
                                borderRadius: '999px',
                                background: '#FFFFFF',
                                border: '1px solid #FCD34D',
                                color: '#92400E',
                                fontSize: '12px',
                                fontWeight: 800,
                              }}
                            >
                              {name}
                              <button
                                type="button"
                                onClick={() => handleRemoveMemberFromActiveTeam(name, 'astreinte')}
                                style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                              >
                                <X size={13} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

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

            {/* Barre de sélection de tournée (1 tournée à la fois = 10x plus lisible !) */}
            {(() => {
              const modalSectors = Array.from(new Set([...allSectors, ...draftCustomSectors]));
              const activeSec = modalSectors.includes(toursSelectedSector)
                ? toursSelectedSector
                : modalSectors[0] || '';
              const secSites = (data?.sites || [])
                .filter((s) => s.secteur === activeSec)
                .sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code));
              const isCustomSec = draftCustomSectors.includes(activeSec);

              return (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginBottom: '12px' }}>
                    {modalSectors.map((sec) => {
                      const act = sec === activeSec;
                      const cnt = (data?.sites || []).filter((s) => s.secteur === sec).length;
                      return (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setToursSelectedSector(sec)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '7px 12px',
                            borderRadius: '999px',
                            border: act ? '1.5px solid #0B2D48' : '1px solid #CBD5E1',
                            background: act ? '#0B2D48' : '#F8FAFC',
                            color: act ? '#FFFFFF' : '#334155',
                            fontSize: '12.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          <span>📍 {sec}</span>
                          <span
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 900,
                              padding: '1px 6px',
                              borderRadius: '999px',
                              background: act ? 'rgba(255,255,255,0.2)' : '#E2E8F0',
                              color: act ? '#FFFFFF' : '#475569',
                            }}
                          >
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setShowAddSectorBox((v) => !v)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '7px 11px',
                        borderRadius: '999px',
                        border: '1.5px dashed #0097D7',
                        background: showAddSectorBox ? '#EBF6FC' : '#FFFFFF',
                        color: '#0097D7',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <Plus size={13} /> Nouvelle tournée
                    </button>
                  </div>

                  {showAddSectorBox && (
                    <div style={{ marginBottom: '12px', background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '12px', padding: '11px 12px' }}>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                        Nom de la nouvelle tournée / commune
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
                          placeholder="Ex : Guérande, La Baule Été, Saint-Nazaire Après-midi..."
                          style={{ flex: 1, padding: '8px 11px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', outline: 'none', background: '#FFFFFF' }}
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
                          Créer
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Sous-onglets pour la tournée sélectionnée */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '12px', borderBottom: '1px solid #E2E8F0', paddingBottom: '10px' }}>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => setToursSubTab('planning')}
                        style={{
                          padding: '7px 12px',
                          borderRadius: '9px',
                          border: toursSubTab === 'planning' ? '1.5px solid #0097D7' : '1px solid #E2E8F0',
                          background: toursSubTab === 'planning' ? '#EBF6FC' : '#FFFFFF',
                          color: toursSubTab === 'planning' ? '#0B2D48' : '#64748B',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        🗺️ Parcours &amp; ordre ({secSites.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setToursSubTab('demarrage')}
                        style={{
                          padding: '7px 12px',
                          borderRadius: '9px',
                          border: toursSubTab === 'demarrage' ? '1.5px solid #0097D7' : '1px solid #E2E8F0',
                          background: toursSubTab === 'demarrage' ? '#EBF6FC' : '#FFFFFF',
                          color: toursSubTab === 'demarrage' ? '#0B2D48' : '#64748B',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        🚀 Démarrage, Formation &amp; Marchés
                      </button>
                    </div>
                    {isCustomSec && secSites.length === 0 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomSectorDraft(activeSec)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: '1px solid #FECACA',
                          background: '#FEF2F2',
                          color: '#B91C1C',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        Supprimer cette tournée vide
                      </button>
                    )}
                  </div>

                  {toursSubTab === 'planning' ? (() => {
                    const secOrderMode = getSanitaireOrderModeForSector(draftOrderMode, activeSec);
                    return (
                    <div style={{ marginBottom: '16px' }}>
                      {/* Choix ultra-visuel : Parcours libre (Saint-Nazaire) vs Parcours guidé (ordre défini) */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px', marginBottom: '14px' }}>
                        <button
                          type="button"
                          onClick={() => setSectorOrderModeDraft(activeSec, 'free')}
                          style={{
                            textAlign: 'left',
                            padding: '13px 14px',
                            borderRadius: '14px',
                            cursor: 'pointer',
                            border: secOrderMode === 'free' ? '2px solid #0097D7' : '1.5px solid #E2E8F0',
                            background: secOrderMode === 'free' ? '#EBF6FC' : '#FFFFFF',
                            boxShadow: secOrderMode === 'free' ? '0 4px 12px rgba(0,151,215,0.14)' : 'none',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                            <span style={{ fontSize: '14px', fontWeight: 900, color: '#0B2D48' }}>🔀 Parcours libre</span>
                            {secOrderMode === 'free' && (
                              <span style={{ fontSize: '10.5px', fontWeight: 900, padding: '2px 8px', borderRadius: '999px', background: '#0097D7', color: '#FFFFFF' }}>
                                Actif
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '12px', color: '#475569', marginTop: '5px', lineHeight: 1.4 }}>
                            L’agent choisit lui-même l’ordre de passage (idéal <strong>Saint-Nazaire</strong>). Aucun sens imposé sur son téléphone.
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSectorOrderModeDraft(activeSec, 'ordered')}
                          style={{
                            textAlign: 'left',
                            padding: '13px 14px',
                            borderRadius: '14px',
                            cursor: 'pointer',
                            border: secOrderMode === 'ordered' ? '2px solid #059669' : '1.5px solid #E2E8F0',
                            background: secOrderMode === 'ordered' ? '#ECFDF5' : '#FFFFFF',
                            boxShadow: secOrderMode === 'ordered' ? '0 4px 12px rgba(5,150,105,0.14)' : 'none',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                            <span style={{ fontSize: '14px', fontWeight: 900, color: '#0B2D48' }}>📍 Parcours guidé</span>
                            {secOrderMode === 'ordered' && (
                              <span style={{ fontSize: '10.5px', fontWeight: 900, padding: '2px 8px', borderRadius: '999px', background: '#059669', color: '#FFFFFF' }}>
                                Actif
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '12px', color: '#475569', marginTop: '5px', lineHeight: 1.4 }}>
                            L’appli suggère automatiquement le prochain sanitaire <strong>#1 ➔ #2 ➔ #3</strong> (sans jamais bloquer l’agent s’il choisit un autre ordre).
                          </div>
                        </button>
                      </div>

                      {secOrderMode === 'free' ? (
                        <SanitaireRouteMap
                          secteur={activeSec}
                          sites={secSites}
                          orderMode="free"
                          variant="config"
                          dayLabel={DAY_KEYS_ORDER.find((d) => d.key === toursPreviewDay)?.label || todayDayInfo.dayLabel}
                          isMarketDay={(draftMarketDays[activeSec]?.days || []).includes(toursPreviewDay)}
                          marketNote={draftMarketDays[activeSec]?.note || ''}
                          mobileTestUrl={`${SANITAIRE_BRIDGE_BASE}/sanitaire?secteur=${encodeURIComponent(activeSec)}`}
                        />
                      ) : (() => {
                        const prevDayInfo = DAY_KEYS_ORDER.find((d) => d.key === toursPreviewDay) || DAY_KEYS_ORDER[0];
                        const prevDir = draftDayDirs[activeSec]?.[toursPreviewDay] || 'normal';
                        const prevStart = (draftDayStarts[activeSec]?.[toursPreviewDay] || '').toUpperCase();
                        let previewOrdered = [...secSites].sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code));
                        if (prevDir === 'inverse') previewOrdered = previewOrdered.reverse();
                        if (prevStart) {
                          const stIdx = previewOrdered.findIndex((x) => x.code.toUpperCase() === prevStart);
                          if (stIdx > 0) previewOrdered = [...previewOrdered.slice(stIdx), ...previewOrdered.slice(0, stIdx)];
                        }
                        const isPrevMarket = (draftMarketDays[activeSec]?.days || []).includes(toursPreviewDay);
                        return (
                      <>
                      {/* Sélecteur de jour visuel au-dessus du tracé sinueux */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                          {DAY_KEYS_ORDER.map((d) => {
                            const isSel = d.key === toursPreviewDay;
                            const isInvDay = (draftDayDirs[activeSec]?.[d.key] || 'normal') === 'inverse';
                            const isMktDay = (draftMarketDays[activeSec]?.days || []).includes(d.key);
                            return (
                              <button
                                key={d.key}
                                type="button"
                                onClick={() => setToursPreviewDay(d.key)}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '999px',
                                  fontSize: '11.5px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                  border: isSel ? '2px solid #1B4565' : '1px solid #CBD5E1',
                                  background: isSel ? '#1B4565' : isInvDay ? '#FFFBEB' : '#FFFFFF',
                                  color: isSel ? '#FFFFFF' : isInvDay ? '#92400E' : '#334155',
                                }}
                              >
                                {d.short}{isInvDay ? ' ⬆️' : ''}{isMktDay ? ' 🛍️' : ''}
                              </button>
                            );
                          })}
                        </div>
                        {prevStart && (
                          <button
                            type="button"
                            onClick={() => setSectorDayStart(activeSec, toursPreviewDay, '')}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '8px',
                              border: '1px solid #FCD34D',
                              background: '#FFFBEB',
                              color: '#92400E',
                              fontSize: '11px',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            ↺ Départ par défaut ({prevDayInfo.short})
                          </button>
                        )}
                      </div>

                      {/* PARCOURS VISUEL SINUEUX INTERACTIF */}
                      <SanitaireRouteMap
                        secteur={activeSec}
                        sites={previewOrdered}
                        orderMode="ordered"
                        variant="config"
                        direction={prevDir}
                        startCode={prevStart}
                        dayLabel={prevDayInfo.label}
                        isMarketDay={isPrevMarket}
                        marketNote={draftMarketDays[activeSec]?.note || ''}
                        mobileTestUrl={`${SANITAIRE_BRIDGE_BASE}/sanitaire?secteur=${encodeURIComponent(activeSec)}`}
                        onToggleDirection={() => toggleSectorDayDir(activeSec, toursPreviewDay)}
                        onSelectStartCode={(code) => setSectorDayStart(activeSec, toursPreviewDay, code)}
                        onMoveSite={(idx, delta) =>
                          void handleMoveSiteOrder(previewOrdered, idx, delta, {
                            activeStartCode: prevStart,
                            onAdjustStartCode: (newCode) => setSectorDayStart(activeSec, toursPreviewDay, newCode),
                          })
                        }
                        reorderingId={reorderingId}
                      />
                      </>
                        );
                      })()}
                    </div>
                    );
                  })() : toursSubTab === 'demarrage' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '16px' }}>
                      {/* Bloc 1 : Jours de marché pour le secteur actif */}
                      <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '13px', padding: '13px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 900, color: '#92400E', marginBottom: '4px' }}>
                          🛍️ Jours de marché — {activeSec}
                        </div>
                        <div style={{ fontSize: '12px', color: '#78350F', marginBottom: '10px' }}>
                          Les jours cochés déclenchent automatiquement un bandeau d’alerte sur l’écran de démarrage et sur chaque QR Code du secteur <strong>{activeSec}</strong>.
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                          {DAY_KEYS_ORDER.map((d) => {
                            const active = (draftMarketDays[activeSec]?.days || []).includes(d.key);
                            return (
                              <button
                                key={d.key}
                                type="button"
                                onClick={() => toggleSectorMarketDay(activeSec, d.key)}
                                style={{
                                  padding: '6px 11px',
                                  borderRadius: '999px',
                                  border: active ? '1.5px solid #D97706' : '1px solid #E2E8F0',
                                  background: active ? '#F59E0B' : '#FFFFFF',
                                  color: active ? '#FFFFFF' : '#475569',
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                {active ? '✓ ' : ''}{d.short}
                              </button>
                            );
                          })}
                        </div>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#78350F', marginBottom: '4px' }}>
                          Consigne / horaire spécifique jour de marché ({activeSec})
                        </label>
                        <input
                          type="text"
                          value={draftMarketDays[activeSec]?.note || ''}
                          onChange={(e) => setSectorMarketNote(activeSec, e.target.value)}
                          placeholder="Ex : Marché des Halles — passer avant 8h30 puis repasser à 13h30"
                          style={{
                            width: '100%',
                            padding: '8px 11px',
                            borderRadius: '9px',
                            border: '1px solid #FCD34D',
                            background: '#FFFFFF',
                            fontSize: '12.5px',
                            outline: 'none',
                            boxSizing: 'border-box',
                          }}
                        />
                      </div>

                      {/* Bloc 2 : Écran Démarrage de tournée & Formation (commun) */}
                      <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '13px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 900, color: '#0B2D48', marginBottom: '4px' }}>
                          🚀 Écran « Démarrage de tournée » &amp; Accès Formation (tous secteurs)
                        </div>
                        <div style={{ fontSize: '12px', color: '#475569', marginBottom: '10px' }}>
                          Affiché en tête de l’appli mobile avant le 1er QR Code (avec le nombre de sanitaires et le bouton « C’est parti ! »).
                        </div>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                          Consignes générales de démarrage (EPI, matériel, sécurité…)
                        </label>
                        <textarea
                          rows={3}
                          value={draftGeneralInstructions}
                          onChange={(e) => setDraftGeneralInstructions(e.target.value)}
                          placeholder="Ex : Vérifier le plein papier/savon dans le véhicule avant départ. Porter les gants EPI. En cas de sanitaire fermé, appeler le 02 immédiatement."
                          style={{
                            width: '100%',
                            padding: '8px 11px',
                            borderRadius: '9px',
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            fontSize: '12.5px',
                            outline: 'none',
                            resize: 'vertical',
                            marginBottom: '10px',
                            boxSizing: 'border-box',
                          }}
                        />
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                              Intitulé du bouton formation
                            </label>
                            <input
                              type="text"
                              value={draftTrainingLabel}
                              onChange={(e) => setDraftTrainingLabel(e.target.value)}
                              placeholder="🎓 Accès formation & mémo qualité"
                              style={{
                                width: '100%',
                                padding: '8px 11px',
                                borderRadius: '9px',
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                fontSize: '12.5px',
                                outline: 'none',
                                boxSizing: 'border-box',
                              }}
                            />
                          </div>
                          <div>
                            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                              Lien support de formation (URL https://…)
                            </label>
                            <input
                              type="url"
                              value={draftTrainingUrl}
                              onChange={(e) => setDraftTrainingUrl(e.target.value)}
                              placeholder="https://... (PDF fiche réflexe, vidéo, Base Doc)"
                              style={{
                                width: '100%',
                                padding: '8px 11px',
                                borderRadius: '9px',
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                fontSize: '12.5px',
                                outline: 'none',
                                boxSizing: 'border-box',
                              }}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Bloc 3 : Copie interne automatique (CC) sur les synthèses PDF clients */}
                      <div style={{ background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '13px', padding: '13px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 900, color: '#1B4565', marginBottom: '4px' }}>
                          📧 Copie interne automatique des synthèses PDF clients (CC)
                        </div>
                        <div style={{ fontSize: '12px', color: '#3989B7', marginBottom: '8px' }}>
                          Adresse(s) interne(s) recevant automatiquement en copie (CC) le même e-mail + PDF que le client, sans consommer de crédit mail supplémentaire.
                        </div>
                        <input
                          type="text"
                          value={draftInternalReportEmails}
                          onChange={(e) => setDraftInternalReportEmails(e.target.value)}
                          placeholder="Ex : etobie@groupefacility.fr (séparer par virgule si plusieurs)"
                          style={{
                            width: '100%',
                            padding: '8px 11px',
                            borderRadius: '9px',
                            border: '1px solid #7DD3FC',
                            background: '#FFFFFF',
                            fontSize: '12.5px',
                            outline: 'none',
                            boxSizing: 'border-box',
                          }}
                        />
                      </div>

                      {/* Bloc 4 : Période Été / Hiver automatique selon calendrier */}
                      <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '13px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '4px' }}>
                          <div style={{ fontSize: '13px', fontWeight: 900, color: '#0B2D48' }}>
                            🗓️ Saison Été / Hiver (calcul automatique)
                          </div>
                          <span style={{ fontSize: '11px', fontWeight: 800, padding: '2px 9px', borderRadius: '999px', background: '#EBF6FC', color: '#1B4565' }}>
                            Actuelle : {resolveSanitaireEffectiveSeason({ seasonMode: draftSeasonMode, summerStartMmDd: draftSummerStart, summerEndMmDd: draftSummerEnd }, todayIso)}
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#475569', marginBottom: '10px' }}>
                          Active automatiquement les sanitaires « Été uniquement » (plages, estivaux…) aux dates choisies, sans aucun bouton à cliquer au quotidien.
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: draftSeasonMode === 'auto' ? '10px' : '0' }}>
                          {(
                            [
                              { id: 'auto', label: '✨ Automatique (calendrier)' },
                              { id: 'Été', label: '☀️ Forcer Été' },
                              { id: 'Hiver', label: '❄️ Forcer Hiver' },
                            ] as Array<{ id: SeasonMode; label: string }>
                          ).map((opt) => {
                            const act = draftSeasonMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setDraftSeasonMode(opt.id)}
                                style={{
                                  padding: '6px 11px',
                                  borderRadius: '9px',
                                  border: act ? '1.5px solid #0097D7' : '1px solid #CBD5E1',
                                  background: act ? '#EBF6FC' : '#FFFFFF',
                                  color: act ? '#0B2D48' : '#475569',
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        {draftSeasonMode === 'auto' && (() => {
                          const MONTHS_FR = [
                            { value: '01', label: 'Janvier' },
                            { value: '02', label: 'Février' },
                            { value: '03', label: 'Mars' },
                            { value: '04', label: 'Avril' },
                            { value: '05', label: 'Mai' },
                            { value: '06', label: 'Juin' },
                            { value: '07', label: 'Juillet' },
                            { value: '08', label: 'Août' },
                            { value: '09', label: 'Septembre' },
                            { value: '10', label: 'Octobre' },
                            { value: '11', label: 'Novembre' },
                            { value: '12', label: 'Décembre' },
                          ];
                          const MAX_DAYS_BY_MONTH: Record<string, number> = {
                            '01': 31, '02': 28, '03': 31, '04': 30, '05': 31, '06': 30,
                            '07': 31, '08': 31, '09': 30, '10': 31, '11': 30, '12': 31,
                          };
                          const makeDayOptions = (month: string) => {
                            const maxD = MAX_DAYS_BY_MONTH[month] || 31;
                            return Array.from({ length: maxD }, (_, i) => {
                              const v = String(i + 1).padStart(2, '0');
                              return { value: v, label: i === 0 ? '1er' : String(i + 1) };
                            });
                          };
                          const clampDay = (month: string, day: string) => {
                            const maxD = MAX_DAYS_BY_MONTH[month] || 31;
                            const n = Math.min(maxD, Math.max(1, Number(day) || 1));
                            return String(n).padStart(2, '0');
                          };
                          const [sMonthRaw, sDayRaw] = (draftSummerStart || '04-01').split('-');
                          const [eMonthRaw, eDayRaw] = (draftSummerEnd || '09-30').split('-');
                          const sMonth = sMonthRaw || '04';
                          const sDay = clampDay(sMonth, sDayRaw || '01');
                          const eMonth = eMonthRaw || '09';
                          const eDay = clampDay(eMonth, eDayRaw || '30');
                          return (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                              <div>
                                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                                  Début période Été
                                </label>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                  <FacilitySelect
                                    value={sDay}
                                    onChange={(d) => setDraftSummerStart(`${sMonth}-${clampDay(sMonth, d)}`)}
                                    options={makeDayOptions(sMonth)}
                                    compact
                                    usePortal
                                    minWidth="74px"
                                  />
                                  <div style={{ flex: 1 }}>
                                    <FacilitySelect
                                      value={sMonth}
                                      onChange={(m) => setDraftSummerStart(`${m}-${clampDay(m, sDay)}`)}
                                      options={MONTHS_FR}
                                      compact
                                      usePortal
                                      minWidth="100%"
                                    />
                                  </div>
                                </div>
                              </div>
                              <div>
                                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                                  Fin période Été
                                </label>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                  <FacilitySelect
                                    value={eDay}
                                    onChange={(d) => setDraftSummerEnd(`${eMonth}-${clampDay(eMonth, d)}`)}
                                    options={makeDayOptions(eMonth)}
                                    compact
                                    usePortal
                                    minWidth="74px"
                                  />
                                  <div style={{ flex: 1 }}>
                                    <FacilitySelect
                                      value={eMonth}
                                      onChange={(m) => setDraftSummerEnd(`${m}-${clampDay(m, eDay)}`)}
                                      options={MONTHS_FR}
                                      compact
                                      usePortal
                                      minWidth="100%"
                                    />
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  ) : null}
                </>
              );
            })()}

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
                {savingToursConfig ? 'Enregistrement...' : 'Enregistrer la configuration'}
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
                  Réglez le modèle global, puis ajustez uniquement une tournée ou un sanitaire si besoin.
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

            {/* Sélecteur de portée 3 niveaux (Global / Par tournée / Par sanitaire) */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
              {(
                [
                  { id: 'global' as const, label: '🌍 Modèle global', count: null },
                  { id: 'sector' as const, label: '📍 Par tournée', count: Object.keys(draftSectorFormConfig).length },
                  { id: 'site' as const, label: '🚽 Par sanitaire', count: Object.keys(draftSiteFormConfig).length },
                ]
              ).map((tab) => {
                const act = formScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setFormScope(tab.id);
                      if (tab.id === 'sector' && !formTargetSector) setFormTargetSector(allSectors[0] || '');
                      if (tab.id === 'site' && !formTargetSiteCode) setFormTargetSiteCode(data?.sites[0]?.code || '');
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 12px',
                      borderRadius: '999px',
                      border: act ? '1.5px solid #0B2D48' : '1px solid #CBD5E1',
                      background: act ? '#0B2D48' : '#F8FAFC',
                      color: act ? '#FFFFFF' : '#334155',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{tab.label}</span>
                    {tab.count !== null && tab.count > 0 && (
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 900,
                          padding: '1px 6px',
                          borderRadius: '999px',
                          background: act ? 'rgba(255,255,255,0.22)' : '#F3E8FF',
                          color: act ? '#FFFFFF' : '#6B21A8',
                        }}
                      >
                        {tab.count} perso
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Menu cible si Par tournée ou Par sanitaire */}
            {formScope === 'sector' && (
              <div style={{ marginBottom: '12px' }}>
                <FacilitySelect
                  value={formTargetSector}
                  onChange={setFormTargetSector}
                  usePortal
                  minWidth="100%"
                  options={allSectors.map((sec) => ({
                    value: sec,
                    label: `📍 ${sec}`,
                    badge: draftSectorFormConfig[sec] ? 'Perso' : 'Hérite global',
                  }))}
                />
              </div>
            )}
            {formScope === 'site' && (
              <div style={{ marginBottom: '12px' }}>
                <FacilitySelect
                  value={formTargetSiteCode}
                  onChange={setFormTargetSiteCode}
                  searchable
                  usePortal
                  minWidth="100%"
                  options={(data?.sites || []).map((st) => ({
                    value: st.code,
                    label: `${st.code} · ${st.name} (${st.secteur})`,
                    badge: draftSiteFormConfig[st.code.toUpperCase()]
                      ? 'Perso site'
                      : draftSectorFormConfig[st.secteur]
                        ? 'Perso tournée'
                        : 'Global',
                  }))}
                />
              </div>
            )}

            {/* État d'héritage / activation pour une tournée ou un sanitaire */}
            {formScope !== 'global' && !formEditorTarget.isCustomized ? (
              <div
                style={{
                  marginBottom: '14px',
                  background: '#F0F9FF',
                  border: '1px solid #BAE6FD',
                  borderRadius: '14px',
                  padding: '16px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '13.5px', fontWeight: 900, color: '#0B2D48' }}>
                  Hérite actuellement de « {formEditorTarget.inheritedFrom} »
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '4px', lineHeight: 1.45 }}>
                  Aucune maintenance à faire : tant que vous ne personnalisez pas <strong>{formEditorTarget.targetLabel}</strong>, toute modification du modèle {formScope === 'site' ? 'parent' : 'global'} s’applique automatiquement ici.
                </div>
                <button
                  type="button"
                  onClick={() => updateActiveFormConfig((prev) => ({ ...prev }))}
                  style={{
                    marginTop: '12px',
                    padding: '9px 15px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#7C3AED',
                    color: '#FFFFFF',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  ✨ Créer un formulaire spécifique pour {formEditorTarget.targetLabel}
                </button>
              </div>
            ) : (
              <>
                {formScope !== 'global' && (
                  <div
                    style={{
                      marginBottom: '12px',
                      padding: '9px 12px',
                      borderRadius: '11px',
                      background: '#FAF5FF',
                      border: '1px solid #E9D5FF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#6B21A8' }}>
                      ✨ Personnalisation active pour <strong>{formEditorTarget.targetLabel}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={resetActiveFormOverride}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '8px',
                        border: '1px solid #FED7AA',
                        background: '#FFF7ED',
                        color: '#C2410C',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      ↩️ Revenir à l’héritage
                    </button>
                  </div>
                )}

                {/* 1. Puces d'anomalies */}
                <div style={{ marginBottom: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '12px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                    1. Boutons « Anomalies constatées » ({formEditorTarget.config.anomalyOptions.length})
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                    {formEditorTarget.config.anomalyOptions.map((opt) => (
                      <span
                        key={opt}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '4px 10px',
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
                            updateActiveFormConfig((prev) => ({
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
                            updateActiveFormConfig((prev) => ({
                              ...prev,
                              anomalyOptions: Array.from(new Set([...prev.anomalyOptions, v])),
                            }));
                            setNewAnomalyOpt('');
                          }
                        }
                      }}
                      placeholder="Ex : Douche plage HS, Sable au sol, Distributeur savon..."
                      style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '12.5px', outline: 'none', background: '#FFFFFF' }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = newAnomalyOpt.trim();
                        if (!v) return;
                        updateActiveFormConfig((prev) => ({
                          ...prev,
                          anomalyOptions: Array.from(new Set([...prev.anomalyOptions, v])),
                        }));
                        setNewAnomalyOpt('');
                      }}
                      style={{ padding: '8px 12px', borderRadius: '9px', border: 'none', background: '#0097D7', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      + Ajouter
                    </button>
                  </div>
                </div>

                {/* 2. Motifs de fermeture */}
                <div style={{ marginBottom: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '12px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '6px' }}>
                    2. Motifs de fermeture ({formEditorTarget.config.closureReasons.length})
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                    {formEditorTarget.config.closureReasons.map((opt) => (
                      <span
                        key={opt}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '4px 10px',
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
                            updateActiveFormConfig((prev) => ({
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
                            updateActiveFormConfig((prev) => ({
                              ...prev,
                              closureReasons: Array.from(new Set([...prev.closureReasons, v])),
                            }));
                            setNewClosureOpt('');
                          }
                        }
                      }}
                      placeholder="Ex : Coupure d'eau, Inondation, Travaux mairie..."
                      style={{ flex: 1, padding: '8px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '12.5px', outline: 'none', background: '#FFFFFF' }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = newClosureOpt.trim();
                        if (!v) return;
                        updateActiveFormConfig((prev) => ({
                          ...prev,
                          closureReasons: Array.from(new Set([...prev.closureReasons, v])),
                        }));
                        setNewClosureOpt('');
                      }}
                      style={{ padding: '8px 12px', borderRadius: '9px', border: 'none', background: '#0097D7', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      + Ajouter
                    </button>
                  </div>
                </div>

                {/* 3. Blocs visibles sur le téléphone (interrupteurs modernes + aide claire) */}
                <div style={{ marginBottom: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '13px', padding: '12px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '8px' }}>
                    3. Sections visibles sur le téléphone de l’agent
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                    {(
                      [
                        { key: 'showTop6', label: '⭐ Priorités client (Top 6)', desc: 'Encart dépliable des points qualité attendus par le client' },
                        { key: 'showSdf', label: '👤 Présence SDF constatée', desc: 'Interrupteur pour signaler une présence SDF dans le suivi terrain' },
                        { key: 'showTag', label: '🎨 Bloc Tag / Graffiti (4 états)', desc: 'Pas de tag · Toujours présent · Nouveau tag · Tag enlevé' },
                        { key: 'showClosure', label: '🚨 Fermeture du sanitaire + Appel 02', desc: 'Déclenche l’alerte client immédiate et affiche le bouton d’appel 02' },
                        { key: 'showPhoto', label: '📷 Photo justificative (Caméra + Galerie)', desc: 'Permet de joindre une photo prise sur place ou depuis la galerie' },
                      ] as const
                    ).map((item) => {
                      const on = formEditorTarget.config[item.key];
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() =>
                            updateActiveFormConfig((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                          }
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px',
                            padding: '9px 11px',
                            borderRadius: '10px',
                            background: on ? '#FFFFFF' : '#F1F5F9',
                            border: on ? '1px solid #B7D8EA' : '1px solid #E2E8F0',
                            textAlign: 'left',
                            cursor: 'pointer',
                            opacity: on ? 1 : 0.72,
                          }}
                        >
                          <div>
                            <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#0B2D48' }}>{item.label}</div>
                            <div style={{ fontSize: '11px', color: '#64748B', marginTop: '1px' }}>{item.desc}</div>
                          </div>
                          <span
                            style={{
                              width: '40px',
                              height: '22px',
                              borderRadius: '999px',
                              background: on ? '#10B981' : '#CBD5E1',
                              position: 'relative',
                              flexShrink: 0,
                              transition: 'background 0.16s ease',
                            }}
                          >
                            <span
                              style={{
                                position: 'absolute',
                                top: '2px',
                                left: on ? '20px' : '2px',
                                width: '18px',
                                height: '18px',
                                borderRadius: '50%',
                                background: '#FFFFFF',
                                boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
                                transition: 'left 0.16s ease',
                              }}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Mini récapitulatif en direct */}
                <div style={{ marginBottom: '14px', fontSize: '11.5px', color: '#475569', background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '10px', padding: '8px 11px', fontWeight: 700 }}>
                  📱 Rendu sur le téléphone ({formEditorTarget.targetLabel}) :{' '}
                  <strong>{formEditorTarget.config.anomalyOptions.length} anomalies</strong> ·{' '}
                  <strong>{formEditorTarget.config.closureReasons.length} motifs fermeture</strong> ·{' '}
                  <strong>
                    {[
                      formEditorTarget.config.showTop6,
                      formEditorTarget.config.showSdf,
                      formEditorTarget.config.showTag,
                      formEditorTarget.config.showClosure,
                      formEditorTarget.config.showPhoto,
                    ].filter(Boolean).length}
                    /5 sections actives
                  </strong>
                </div>
              </>
            )}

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
