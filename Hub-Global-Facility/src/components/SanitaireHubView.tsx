import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Mail,
  Pencil,
  Phone,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Sun,
  Snowflake,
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
  PASSAGES_JOUR_OPTIONS,
  SAISON_SITE_OPTIONS,
  SANITAIRE_BRIDGE_BASE,
  SECTEUR_OPTIONS,
  STATUT_SITE_OPTIONS,
  SanitaireAgentsConfig,
  SanitaireAnomaly,
  SanitaireDashboardData,
  SanitaireSite,
  buildFoCommu003Rows,
  createSanitaireSite,
  exportFoCommu003Excel,
  fetchSanitaireAgentsConfig,
  fetchSanitaireDashboardData,
  generateQrDataUrl,
  getTodayParisIso,
  printFoCommu003Pdf,
  printQrCodesSheet,
  saveSanitaireAgentsConfig,
  sendSanitaireEndOfTourReport,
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
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [activeTab, setActiveTab] = useState<SanitaireTab>('pilotage');

  // Filtres Pilotage du jour
  const [selectedSectors, setSelectedSectors] = useState<string[]>([]);
  const [saisonMode, setSaisonMode] = useState<'Hiver' | 'Été'>('Hiver');
  const [directionMode, setDirectionMode] = useState<'normal' | 'inverse'>('normal');
  const [sendingReport, setSendingReport] = useState(false);

  // Filtres Sanitaires & QR
  const [siteSearch, setSiteSearch] = useState('');
  const [siteSectorFilter, setSiteSectorFilter] = useState('ALL');
  const [qrPreviewSite, setQrPreviewSite] = useState<SanitaireSite | null>(null);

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

  // Modale gestion des agents de la tournée (liste Prénoms/Noms du select QR mobile)
  const [agentsModalOpen, setAgentsModalOpen] = useState(false);
  const [agentsLoading, setAgentsLoading] = useState(false);
  const [agentsSaving, setAgentsSaving] = useState(false);
  const [agentsMode, setAgentsMode] = useState<'custom' | 'all_active'>('all_active');
  const [agentsList, setAgentsList] = useState<string[]>([]);
  const [agentsAllowFreeText, setAgentsAllowFreeText] = useState(true);
  const [companyActiveAgents, setCompanyActiveAgents] = useState<string[]>([]);
  const [effectiveAgentsCount, setEffectiveAgentsCount] = useState<number | null>(null);
  const [pickCompanyAgent, setPickCompanyAgent] = useState('');
  const [customAgentInput, setCustomAgentInput] = useState('');
  const [agentsMetaInfo, setAgentsMetaInfo] = useState<SanitaireAgentsConfig | null>(null);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 4500);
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

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const loadAgentsConfig = useCallback(async () => {
    setAgentsLoading(true);
    try {
      const payload = await fetchSanitaireAgentsConfig();
      setAgentsMetaInfo(payload.config);
      setAgentsMode(payload.config.mode);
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
    () => Array.from(new Set((data?.sites || []).map((s) => s.secteur))),
    [data]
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

  // Sites de la tournée du jour filtrés par secteurs + saison + sens
  const tourSites = useMemo(() => {
    if (!data) return [];
    let list = data.sites.filter((s) => selectedSectors.includes(s.secteur));
    list = list.filter((s) =>
      saisonMode === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement'
    );
    if (directionMode === 'inverse') list = [...list].reverse();
    return list;
  }, [data, selectedSectors, saisonMode, directionMode]);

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
          tel02: formTel02,
          emailClient: formEmailClient,
          consigne: formConsigne,
        });
        showToast('ok', `Sanitaire ${formCode.toUpperCase()} créé avec son QR Code !`);
      } else if (editingSite) {
        await updateSanitaireSite(monday, editingSite.id, {
          name: formName,
          secteur: formSecteur,
          ordre: Number(formOrdre) || 1,
          statut: formStatut,
          saison: formSaison,
          passagesJourLabel: formPassagesJour,
          creneau: formCreneau,
          tel02: formTel02,
          emailClient: formEmailClient,
          consigne: formConsigne,
        });
        showToast('ok', `Sanitaire ${editingSite.code} mis à jour.`);
      }
      setCreatingSite(false);
      setEditingSite(null);
      await loadData(true);
    } catch (err: any) {
      showToast('err', err?.message || 'Impossible de sauvegarder le sanitaire.');
    } finally {
      setSavingSite(false);
    }
  };

  const handleQuickStatutToggle = async (site: SanitaireSite, nextStatut: string) => {
    try {
      await updateSanitaireSite(monday, site.id, { statut: nextStatut });
      showToast('ok', `${site.name} passé en « ${nextStatut} »`);
      await loadData(true);
    } catch (err: any) {
      showToast('err', err?.message || 'Erreur mise à jour statut.');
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

      {/* TOAST */}
      {toast && (
        <div
          style={{
            marginBottom: '12px',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: toast.kind === 'ok' ? '#ECFDF5' : '#FEF2F2',
            color: toast.kind === 'ok' ? '#047857' : '#B91C1C',
            border: `1px solid ${toast.kind === 'ok' ? '#A7F3D0' : '#FECACA'}`,
          }}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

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
                {filteredSites.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '16px',
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '10px',
                    }}
                  >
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

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', paddingTop: '8px', borderTop: '1px solid #F1F5F9', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {STATUT_SITE_OPTIONS.map((st) => {
                          const act = s.statut === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => void handleQuickStatutToggle(s, st)}
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 800,
                                padding: '4px 7px',
                                borderRadius: '8px',
                                cursor: 'pointer',
                                border: act ? 'none' : '1px solid #E2E8F0',
                                background: act
                                  ? st === 'Actif'
                                    ? '#059669'
                                    : st === 'En travaux'
                                      ? '#D97706'
                                      : '#64748B'
                                  : '#F8FAFC',
                                color: act ? '#FFFFFF' : '#64748B',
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
                ))}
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
                  options={SECTEUR_OPTIONS.map((x) => ({ value: x, label: x }))}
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
