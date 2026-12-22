import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  BarChart3,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Filter,
  Flame,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  MousePointerClick,
  Pencil,
  Phone,
  PieChart,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import HubTabBar from './HubTabBar';
import ParcoursManagerPanel from './ParcoursManagerPanel';
import BrevoCampaignsGroupsPanel from './BrevoCampaignsGroupsPanel';
import BrevoContactHistoryModal from './BrevoContactHistoryModal';
import BrevoEmailPreviewModal from './BrevoEmailPreviewModal';
import WhatsAppSendModal from './WhatsAppSendModal';
import {
  fetchProspectionState,
  readCachedProspectionState,
  upsertContactsMetaRemote,
} from '../services/prospectionCampaignService';
import {
  BREVO_BOARD_ID,
  BrevoAccountMeta,
  BrevoBoardDataset,
  BrevoContactRow,
  CampaignMessagePreset,
  HeatCriteria,
  LeadHeatLevel,
  PresetChannel,
  computeLeadHeat,
  createBrevoContactRow,
  fetchBrevoBoardDataset,
  fetchBrevoMeta,
  formatInteractionFr,
  formatPhoneForWhatsApp,
  loadCampaignPresets,
  loadHeatCriteria,
  loadRemoteCampaignPresets,
  renderPresetTextForContact,
  saveHeatCriteria,
  saveRemoteCampaignPresets,
  triggerBrevoSendOnMonday,
  updateBrevoContactRow,
} from '../services/brevoCampaignService';

interface ProspectionBrevoHubViewProps {
  monday: any;
  initialSection?: string;
  sectionNonce?: number;
}

type MainTab = 'campaigns' | 'groups' | 'sequences' | 'contacts' | 'kpi' | 'presets';
type ContactFilter = 'all' | 'hot' | 'warm' | 'ready' | 'sent' | 'error' | 'stopped';

function normStr(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export default function ProspectionBrevoHubView({
  monday,
  initialSection,
  sectionNonce,
}: ProspectionBrevoHubViewProps) {
  const [activeTab, setActiveTab] = useState<MainTab>(() =>
    initialSection === 'contacts' ||
    initialSection === 'sequences' ||
    initialSection === 'presets' ||
    initialSection === 'kpi' ||
    initialSection === 'groups' ||
    initialSection === 'campaigns'
      ? initialSection
      : 'campaigns'
  );

  useEffect(() => {
    if (
      initialSection === 'campaigns' ||
      initialSection === 'groups' ||
      initialSection === 'kpi' ||
      initialSection === 'contacts' ||
      initialSection === 'sequences' ||
      initialSection === 'presets'
    ) {
      setActiveTab(initialSection);
    }
  }, [initialSection, sectionNonce]);

  const [presets, setPresets] = useState<CampaignMessagePreset[]>(() => loadCampaignPresets());
  const [presetChannelFilter, setPresetChannelFilter] = useState<'all' | PresetChannel>('all');
  const [presetTargetContactId, setPresetTargetContactId] = useState<string>('');
  const [presetWaPhone, setPresetWaPhone] = useState<string>('');
  const [sendingPresetId, setSendingPresetId] = useState<string | null>(null);
  const [editingPreset, setEditingPreset] = useState<CampaignMessagePreset | null>(null);
  const [isCreatingPreset, setIsCreatingPreset] = useState<boolean>(false);
  const [previewTemplateId, setPreviewTemplateId] = useState<number | null>(null);
  const [waModalState, setWaModalState] = useState<{
    open: boolean;
    phone: string;
    recipientName: string;
    message: string;
  }>({ open: false, phone: '', recipientName: '', message: '' });

  useEffect(() => {
    loadRemoteCampaignPresets(monday).then((remote) => {
      if (remote && remote.length > 0) setPresets(remote);
    });
  }, [monday]);

  const updatePresets = (next: CampaignMessagePreset[]) => {
    const sorted = [...next].sort((a, b) => a.numero - b.numero);
    setPresets(sorted);
    void saveRemoteCampaignPresets(monday, sorted);
  };

  const openNewPresetModal = () => {
    const maxNum = presets.reduce((m, p) => Math.max(m, p.numero), 0);
    setIsCreatingPreset(true);
    setEditingPreset({
      id: `preset_${Date.now()}`,
      numero: maxNum + 1,
      title: '',
      channel: 'whatsapp',
      brevoTemplateId: activeTemplates[0]?.id ?? null,
      text: 'Bonjour {{prenom}}, ',
    });
  };

  const saveEditingPreset = () => {
    if (!editingPreset) return;
    const cleaned: CampaignMessagePreset = {
      ...editingPreset,
      numero: Math.max(1, Math.min(99, Number(editingPreset.numero) || 1)),
      title: editingPreset.title.trim() || `Modèle #${editingPreset.numero}`,
      text: editingPreset.text.trim(),
    };
    if (isCreatingPreset) {
      updatePresets([...presets, cleaned]);
      setToast({ type: 'ok', text: `Modèle #${cleaned.numero} (${cleaned.title}) créé et partagé avec l’équipe !` });
    } else {
      updatePresets(presets.map((p) => (p.id === cleaned.id ? cleaned : p)));
      setToast({ type: 'ok', text: `Modèle #${cleaned.numero} (${cleaned.title}) mis à jour !` });
    }
    setEditingPreset(null);
    setIsCreatingPreset(false);
  };

  const handleSendBrevoPreset = async (preset: CampaignMessagePreset) => {
    if (!preset.brevoTemplateId) {
      setToast({ type: 'err', text: `Associez d'abord un template Brevo au modèle #${preset.numero}.` });
      return;
    }
    const target = rows.find((r) => r.id === presetTargetContactId);
    if (!target) {
      // Pré-sélectionne ce template et bascule sur Contacts & Envois
      setSelectedTemplateId(String(preset.brevoTemplateId));
      setActiveTab('contacts');
      setToast({ type: 'ok', text: `Template #${preset.brevoTemplateId} sélectionné — choisissez un contact à envoyer.` });
      return;
    }
    if (!dataset) return;
    if (!target.email) {
      setToast({ type: 'err', text: `Le contact « ${target.interlocuteur || target.name} » n’a pas d’adresse e-mail.` });
      return;
    }
    if (target.optOut) {
      setToast({ type: 'err', text: `Envoi bloqué : ${target.interlocuteur || target.email} est désinscrit.` });
      return;
    }
    setSendingPresetId(preset.id);
    try {
      await triggerBrevoSendOnMonday(monday, dataset.schema, target.id, preset.brevoTemplateId);
      setToast({
        type: 'ok',
        text: `Modèle #${preset.numero} (${preset.title}) envoyé via Brevo à ${target.interlocuteur || target.email} !`,
      });
      window.setTimeout(() => void loadAll(true), 2500);
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || "Erreur lors de l'envoi Brevo." });
    } finally {
      setSendingPresetId(null);
    }
  };

  const [dataset, setDataset] = useState<BrevoBoardDataset | null>(null);
  const [meta, setMeta] = useState<BrevoAccountMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pendingLaunchParcours, setPendingLaunchParcours] = useState<{ id: string; name: string } | null>(null);
  const [pendingOpenCampaignId, setPendingOpenCampaignId] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Modale Paramètres (critères prospects chauds + synchro)
  const [showSettings, setShowSettings] = useState(false);
  const [heatCriteria, setHeatCriteria] = useState<HeatCriteria>(() => loadHeatCriteria());

  // Onglet Contacts & Envois
  const [historyContactRow, setHistoryContactRow] = useState<BrevoContactRow | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [contactFilter, setContactFilter] = useState<ContactFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());
  const [busyRowIds, setBusyRowIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);

  // Fiche Contact Pop-up (clic sur une ligne)
  const [editingRow, setEditingRow] = useState<BrevoContactRow | null>(null);
  const [editInterlocuteur, setEditInterlocuteur] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editTemplateId, setEditTemplateId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Création d'un nouveau contact depuis le Hub
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactTemplateId, setNewContactTemplateId] = useState('');
  const [newContactSendNow, setNewContactSendNow] = useState(false);
  const [creatingContact, setCreatingContact] = useState(false);
  const [parcoursCount, setParcoursCount] = useState<number>(
    () => readCachedProspectionState()?.parcours?.length || 0
  );
  const [campaignsCount, setCampaignsCount] = useState<number>(
    () => readCachedProspectionState()?.campaigns?.length || 0
  );
  const [groupsCount, setGroupsCount] = useState<number>(
    () => readCachedProspectionState()?.groups?.length || 1
  );

  const loadAll = async (silent = false, retryAttempt = 0) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [boardRes, metaRes, prospRes] = await Promise.all([
        fetchBrevoBoardDataset(monday, BREVO_BOARD_ID),
        fetchBrevoMeta(silent),
        fetchProspectionState(false, true).catch(() => null),
      ]);
      setDataset(boardRes);
      setMeta(metaRes);
      if (prospRes && Array.isArray(prospRes.parcours)) {
        setParcoursCount(prospRes.parcours.length);
      }
      if (prospRes && Array.isArray(prospRes.campaigns)) {
        setCampaignsCount(prospRes.campaigns.length);
      }
      if (prospRes && Array.isArray(prospRes.groups)) {
        setGroupsCount(prospRes.groups.length);
      }

      if (metaRes.templates.length > 0 && !selectedTemplateId) {
        const firstActive = metaRes.templates.find((t) => t.isActive) || metaRes.templates[0];
        if (firstActive) setSelectedTemplateId(String(firstActive.id));
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      // Micro-coupure Wi-Fi / bascule réseau (ERR_NETWORK_CHANGED) : jusqu'à 2 reprises automatiques silencieuses
      if (retryAttempt < 2 && /failed to fetch|network|load failed/i.test(msg)) {
        const nextDelay = retryAttempt === 0 ? 800 : 2200;
        window.setTimeout(() => {
          void loadAll(true, retryAttempt + 1);
        }, nextDelay);
        return;
      }
      setError(msg || 'Impossible de charger les données de campagne.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadAll(false);
  }, []);

  // Reprise automatique sans F5 dès que le réseau revient après une micro-coupure
  useEffect(() => {
    const onOnline = () => {
      if (error || !dataset) {
        void loadAll(true, 0);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [error, dataset]);

  const rows = dataset?.rows || [];

  const enrichedRows = useMemo(() => {
    return rows.map((row) => ({
      row,
      heat: computeLeadHeat(row, heatCriteria),
    }));
  }, [rows, heatCriteria]);

  const kpis = useMemo(() => {
    let withEmail = 0;
    let sent = 0;
    let opened = 0;
    let clicked = 0;
    let hot = 0;
    let warm = 0;
    let cold = 0;
    let stopped = 0;
    let totalClicks = 0;
    let errors = 0;

    for (const { row, heat } of enrichedRows) {
      const se = normStr(row.statutEnvoi);
      const st = normStr(row.statutTracking);
      if (row.email) withEmail++;
      if (se === 'envoye') sent++;
      if (se === 'erreur') errors++;
      if (st === 'ouvert' || st === 'clique' || row.nbClics > 0) opened++;
      if (st === 'clique' || row.nbClics > 0) clicked++;
      totalClicks += row.nbClics || 0;

      if (heat.level === 'hot') hot++;
      else if (heat.level === 'warm') warm++;
      else if (heat.level === 'stopped') stopped++;
      else cold++;
    }

    const openRate = sent > 0 ? Math.round((opened / sent) * 100) : 0;
    const clickRate = sent > 0 ? Math.round((clicked / sent) * 100) : 0;
    return { withEmail, sent, opened, clicked, hot, warm, cold, stopped, totalClicks, errors, openRate, clickRate };
  }, [enrichedRows]);

  // Données graphiques : performance par template Brevo
  const templateStats = useMemo(() => {
    const byTpl = new Map<number, { id: number; name: string; sent: number; clicks: number; hot: number }>();
    const nameMap = new Map((meta?.templates || []).map((t) => [t.id, t.name]));

    for (const { row, heat } of enrichedRows) {
      if (!row.templateId) continue;
      const cur = byTpl.get(row.templateId) || {
        id: row.templateId,
        name: nameMap.get(row.templateId) || `Template #${row.templateId}`,
        sent: 0,
        clicks: 0,
        hot: 0,
      };
      if (normStr(row.statutEnvoi) === 'envoye') cur.sent++;
      cur.clicks += row.nbClics || 0;
      if (heat.level === 'hot') cur.hot++;
      byTpl.set(row.templateId, cur);
    }

    return Array.from(byTpl.values()).sort((a, b) => b.clicks - a.clicks || b.sent - a.sent);
  }, [enrichedRows, meta]);

  // Données graphiques : Donut SVG température contacts
  const donutSegments = useMemo(() => {
    const total = Math.max(1, rows.length);
    const items = [
      { key: 'hot', label: 'Très chauds', value: kpis.hot, color: '#EA580C' },
      { key: 'warm', label: 'Tièdes / Ouverts', value: kpis.warm, color: '#39A9DC' },
      { key: 'cold', label: 'En attente / À contacter', value: kpis.cold, color: '#CBD5E1' },
      { key: 'stopped', label: 'Désinscrits / Bloqués', value: kpis.stopped, color: '#EF4444' },
    ];
    const radius = 52;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    return {
      radius,
      circumference,
      total: rows.length,
      items: items.map((it) => {
        const pct = it.value / total;
        const dash = pct * circumference;
        const seg = { ...it, pct: Math.round(pct * 100), dash, offset };
        offset += dash;
        return seg;
      }),
    };
  }, [rows.length, kpis]);

  const priorityLeads = useMemo(() => {
    return enrichedRows
      .filter((x) => x.heat.level === 'hot' || x.heat.level === 'warm')
      .sort((a, b) => {
        const rank = (l: LeadHeatLevel) => (l === 'hot' ? 0 : 1);
        if (rank(a.heat.level) !== rank(b.heat.level)) return rank(a.heat.level) - rank(b.heat.level);
        if (b.row.nbClics !== a.row.nbClics) return b.row.nbClics - a.row.nbClics;
        return b.row.dateDerniereInteraction.localeCompare(a.row.dateDerniereInteraction);
      });
  }, [enrichedRows]);

  const activeTemplates = useMemo(
    () => (meta?.templates || []).filter((t) => t.isActive),
    [meta]
  );

  const liveTemplateOptions: FacilitySelectOption[] = useMemo(() => {
    return activeTemplates.map((t) => ({
      value: String(t.id),
      label: `#${t.id} — ${t.name}${t.subject ? ` · ${t.subject}` : ''}`,
    }));
  }, [activeTemplates]);

  const filterSelectOptions: FacilitySelectOption[] = useMemo(
    () => [
      { value: 'all', label: 'Tous les contacts', badge: String(rows.length) },
      { value: 'hot', label: '🔥 Très chauds', badge: String(kpis.hot) },
      { value: 'warm', label: '🟠 Tièdes / Ouverts', badge: String(kpis.warm) },
      { value: 'ready', label: 'Prêts à envoyer' },
      { value: 'sent', label: 'Envoyés', badge: String(kpis.sent) },
      { value: 'error', label: 'Erreurs', badge: String(kpis.errors) },
      { value: 'stopped', label: '⛔ Désinscrits / Bloqués', badge: String(kpis.stopped) },
    ],
    [rows.length, kpis]
  );

  const effectiveTemplateId = useMemo(() => {
    const raw = selectedTemplateId || liveTemplateOptions[0]?.value || '';
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [selectedTemplateId, liveTemplateOptions]);

  const filteredContacts = useMemo(() => {
    const q = normStr(search);
    return enrichedRows.filter(({ row, heat }) => {
      const se = normStr(row.statutEnvoi);
      if (contactFilter === 'hot' && heat.level !== 'hot') return false;
      if (contactFilter === 'warm' && heat.level !== 'warm') return false;
      if (contactFilter === 'ready' && (!row.email || row.optOut || se === 'envoye')) return false;
      if (contactFilter === 'sent' && se !== 'envoye') return false;
      if (contactFilter === 'error' && se !== 'erreur') return false;
      if (contactFilter === 'stopped' && heat.level !== 'stopped') return false;

      if (q) {
        const hay = normStr(`${row.name} ${row.interlocuteur} ${row.email} ${row.site}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRows, contactFilter, search]);

  const eligibleVisible = useMemo(
    () => filteredContacts.filter(({ row }) => Boolean(row.email) && !row.optOut),
    [filteredContacts]
  );

  const toggleRow = (id: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllEligible = () => {
    if (eligibleVisible.length === 0) return;
    const allChecked = eligibleVisible.every(({ row }) => selectedRowIds.has(row.id));
    if (allChecked) setSelectedRowIds(new Set());
    else setSelectedRowIds(new Set(eligibleVisible.map(({ row }) => row.id)));
  };

  const handleSendOne = async (row: BrevoContactRow) => {
    if (!dataset) return;
    if (!row.email) {
      setToast({ type: 'err', text: `Ajoutez d'abord une adresse e-mail sur « ${row.name} ».` });
      return;
    }
    if (row.optOut) {
      setToast({ type: 'err', text: `Envoi bloqué : ce contact est désinscrit.` });
      return;
    }
    const tpl = row.templateId || effectiveTemplateId;
    if (!tpl) {
      setToast({ type: 'err', text: 'Choisissez d’abord un template Brevo.' });
      return;
    }

    setBusyRowIds((p) => new Set(p).add(row.id));
    setToast(null);
    try {
      await triggerBrevoSendOnMonday(monday, dataset.schema, row.id, tpl);
      setToast({ type: 'ok', text: `Mail déclenché pour ${row.interlocuteur || row.email} (Template #${tpl}).` });
      window.setTimeout(() => void loadAll(true), 2500);
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || "Erreur d'envoi." });
    } finally {
      setBusyRowIds((p) => {
        const n = new Set(p);
        n.delete(row.id);
        return n;
      });
    }
  };

  const handleSendBatch = async () => {
    if (!dataset || !effectiveTemplateId) return;
    const targets = rows.filter((r) => selectedRowIds.has(r.id) && Boolean(r.email) && !r.optOut);
    if (targets.length === 0) return;

    setToast(null);
    setBatchProgress({ current: 0, total: targets.length });
    let ok = 0;
    let ko = 0;

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      setBatchProgress({ current: i + 1, total: targets.length });
      setBusyRowIds((p) => new Set(p).add(t.id));
      try {
        await triggerBrevoSendOnMonday(monday, dataset.schema, t.id, effectiveTemplateId);
        ok++;
      } catch {
        ko++;
      } finally {
        setBusyRowIds((p) => {
          const n = new Set(p);
          n.delete(t.id);
          return n;
        });
      }
      if (i < targets.length - 1) await new Promise((r) => window.setTimeout(r, 250));
    }

    setBatchProgress(null);
    setSelectedRowIds(new Set());
    setToast({
      type: ko === 0 ? 'ok' : 'err',
      text: ko === 0 ? `${ok} mail${ok > 1 ? 's' : ''} envoyé${ok > 1 ? 's' : ''} (Template #${effectiveTemplateId}).` : `${ok} envoyé(s), ${ko} erreur(s).`,
    });
    window.setTimeout(() => void loadAll(true), 2600);
  };

  const openEdit = (row: BrevoContactRow) => {
    setEditingRow(row);
    setEditInterlocuteur(row.interlocuteur);
    setEditEmail(row.email);
    setEditTemplateId(row.templateId ? String(row.templateId) : '');
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow || !dataset) return;
    setSavingEdit(true);
    try {
      await updateBrevoContactRow(monday, dataset.schema, editingRow.id, {
        interlocuteur: editInterlocuteur,
        email: editEmail,
        templateId: editTemplateId ? Number.parseInt(editTemplateId, 10) : null,
      });
      setEditingRow(null);
      setToast({ type: 'ok', text: 'Contact mis à jour.' });
      await loadAll(true);
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Erreur lors de la mise à jour.' });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dataset) return;
    setCreatingContact(true);
    try {
      const tpl = newContactTemplateId
        ? Number.parseInt(newContactTemplateId, 10)
        : newContactSendNow
          ? effectiveTemplateId
          : null;
      if (newContactSendNow && !tpl) {
        setToast({ type: 'err', text: 'Choisissez un template Brevo pour envoyer immédiatement.' });
        setCreatingContact(false);
        return;
      }
      await createBrevoContactRow(monday, dataset.schema, {
        interlocuteur: newContactName,
        email: newContactEmail,
        templateId: tpl,
        sendNow: newContactSendNow,
      });
      setShowCreateModal(false);
      setNewContactName('');
      setNewContactEmail('');
      setNewContactTemplateId('');
      setNewContactSendNow(false);
      setToast({
        type: 'ok',
        text: newContactSendNow
          ? `Contact ajouté et mail déclenché (Template #${tpl}).`
          : `Contact « ${newContactName.trim()} » ajouté.`,
      });
      if (newContactSendNow) {
        window.setTimeout(() => void loadAll(true), 2500);
      } else {
        await loadAll(true);
      }
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Erreur lors de la création du contact.' });
    } finally {
      setCreatingContact(false);
    }
  };

  const openMondayCard = (itemId: string) => {
    try {
      monday.execute('openItemCard', { itemId: Number(itemId) });
    } catch {
      window.open(`https://groupefacility.monday.com/boards/${BREVO_BOARD_ID}/pulses/${itemId}`, '_blank', 'noopener,noreferrer');
    }
  };

  const renderHeatBadge = (level: LeadHeatLevel, label: string) => {
    if (level === 'hot') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FFF7ED', border: '1px solid #FDBA74', color: '#C2410C', fontSize: '11px', fontWeight: 800 }}>
          <Flame size={12} color="#EA580C" /> {label}
        </span>
      );
    }
    if (level === 'warm') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 9px', borderRadius: '999px', backgroundColor: '#E0F2FE', color: '#0369A1', fontSize: '11px', fontWeight: 800 }}>
          <Eye size={12} /> {label}
        </span>
      );
    }
    if (level === 'stopped') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FEE2E2', color: '#B91C1C', fontSize: '11px', fontWeight: 800 }}>
          <Ban size={12} /> {label}
        </span>
      );
    }
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 9px', borderRadius: '999px', backgroundColor: '#F1F5F9', color: '#64748B', fontSize: '11px', fontWeight: 700 }}>
        {label}
      </span>
    );
  };

  const renderEnvoiStatus = (val: string) => {
    const n = normStr(val);
    if (n === 'envoye') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#15803D', fontSize: '11.5px', fontWeight: 800 }}>
          <CheckCircle2 size={13} /> Envoyé
        </span>
      );
    }
    if (n === 'a envoyer') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#B45309', fontSize: '11.5px', fontWeight: 800 }}>
          <Clock size={13} /> En cours…
        </span>
      );
    }
    if (n === 'erreur') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#DC2626', fontSize: '11.5px', fontWeight: 800 }}>
          <AlertCircle size={13} /> Erreur
        </span>
      );
    }
    return <span style={{ color: '#94A3B8', fontSize: '11.5px', fontWeight: 600 }}>Prêt</span>;
  };

  const funnelSteps = [
    { label: 'Contacts avec e-mail', value: kpis.withEmail, max: Math.max(1, kpis.withEmail), pct: 100, color: '#1B4565' },
    {
      label: 'Mails envoyés',
      value: kpis.sent,
      max: Math.max(1, kpis.withEmail),
      pct: kpis.withEmail > 0 ? Math.round((kpis.sent / kpis.withEmail) * 100) : 0,
      color: '#3989B7',
    },
    {
      label: 'Mails ouverts',
      value: kpis.opened,
      max: Math.max(1, kpis.sent || kpis.withEmail),
      pct: kpis.openRate,
      color: '#39A9DC',
    },
    {
      label: 'Liens cliqués (Prospects chauds)',
      value: kpis.clicked,
      max: Math.max(1, kpis.sent || kpis.withEmail),
      pct: kpis.clickRate,
      color: '#EA580C',
    },
  ];

  return (
    <div
      className="hub-view-container"
      style={{
        width: '100%',
        maxWidth: '1380px',
        margin: '0 auto',
        padding: '24px 32px 60px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
      }}
    >
      {/* HEADER ÉPURÉ : LARGEUR FIXE 100 % IDENTIQUE SUR TOUS LES ONGLETS */}
      <div
        style={{
          width: '100%',
          boxSizing: 'border-box',
          background: 'linear-gradient(125deg, #1B4565 0%, #27648E 58%, #39A9DC 100%)',
          borderRadius: '18px',
          padding: '18px 24px',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
          boxShadow: '0 10px 26px rgba(27, 69, 101, 0.14)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              backgroundColor: 'rgba(247, 172, 55, 0.22)',
              border: '1.5px solid rgba(247, 172, 55, 0.65)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Mail size={21} color="#F7AC37" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '19.5px', fontWeight: 900, color: '#FFFFFF' }}>
                Campagnes &amp; Prospection
              </h1>
              {meta?.ok && meta.creditsRemaining !== null && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11px',
                    fontWeight: 800,
                    padding: '2px 9px',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(255,255,255,0.16)',
                    border: '1px solid rgba(255,255,255,0.28)',
                    color: '#FEF6E7',
                  }}
                >
                  <Sparkles size={11} color="#F7AC37" />
                  {new Intl.NumberFormat('fr-FR').format(meta.creditsRemaining)} mails restants
                </span>
              )}
            </div>
            <p style={{ margin: '2px 0 0 0', fontSize: '12.5px', color: 'rgba(255,255,255,0.85)' }}>
              Suivi des clics Brevo, détection des prospects chauds et relances sur mesure.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowSettings(true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '10px',
            backgroundColor: 'rgba(255,255,255,0.16)',
            border: '1px solid rgba(255,255,255,0.32)',
            color: '#FFFFFF',
            fontSize: '12.5px',
            fontWeight: 800,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <Settings size={14} />
          <span>Paramètres</span>
        </button>
      </div>

      {/* Barre d'onglets unifiée Groupe Facility (style Hub QHSE & Hub R. Secteur) */}
      <HubTabBar
        ariaLabel="Navigation Campagnes & Prospection"
        activeId={activeTab}
        tabs={[
          {
            id: 'campaigns',
            label: 'Campagnes & Résultats',
            shortLabel: 'Campagnes',
            badge: campaignsCount || undefined,
            badgeBg: '#E6F4FB',
            badgeColor: '#1B4565',
            badgeBorder: '#B4DDF0',
          },
          {
            id: 'groups',
            label: 'Groupes & Clients Live',
            shortLabel: 'Groupes',
            badge: groupsCount || undefined,
            badgeBg: '#DCFCE7',
            badgeColor: '#047857',
            badgeBorder: '#A7F3D0',
          },
          {
            id: 'sequences',
            label: 'Parcours & Templates Brevo',
            shortLabel: 'Parcours',
            badge: parcoursCount || undefined,
            badgeBg: '#E0F2FE',
            badgeColor: '#0369A1',
            badgeBorder: '#BAE6FD',
          },
          {
            id: 'contacts',
            label: 'Contacts & Envois',
            shortLabel: 'Contacts',
            badge: rows.length || undefined,
          },
          {
            id: 'kpi',
            label: 'KPI & Graphiques',
            shortLabel: 'KPI',
            badge: kpis.hot > 0 ? kpis.hot : undefined,
            badgeBg: '#FEF3C7',
            badgeColor: '#B45309',
            badgeBorder: '#FDE68A',
          },
          {
            id: 'presets',
            label: 'Modèles #1, #2… (WA & Brevo)',
            shortLabel: 'Modèles',
            badge: presets.length || undefined,
          },
        ]}
        onSelect={(id) => setActiveTab(id as MainTab)}
        style={{ marginBottom: 0 }}
      />

      {error && (activeTab === 'contacts' || activeTab === 'kpi' || activeTab === 'presets') && (
        <div
          style={{
            backgroundColor: '#FEF2F2',
            border: '1px solid #FECACA',
            borderRadius: '12px',
            padding: '11px 14px',
            color: '#991B1B',
            fontSize: '12.5px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <span>Micro-coupure réseau détectée ({error}).</span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              onClick={() => void loadAll(true, 1)}
              style={{
                padding: '5px 10px',
                borderRadius: '8px',
                border: '1px solid #FCA5A5',
                backgroundColor: '#FFFFFF',
                color: '#991B1B',
                fontSize: '11.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              Réessayer
            </button>
            <button
              type="button"
              onClick={() => setError(null)}
              style={{ border: 'none', background: 'transparent', color: '#991B1B', cursor: 'pointer', padding: '2px' }}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '16px', padding: '56px', textAlign: 'center', color: '#64748B', fontSize: '13px', fontWeight: 700 }}>
          <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 10px auto', color: '#39A9DC' }} />
          Chargement des données Brevo…
        </div>
      ) : (
        <>
          {/* ============================================================== */}
          {/* ONGLET 1 : KPI, GRAPHIQUES & PROSPECTS CHAUDS                  */}
          {/* ============================================================== */}
          {activeTab === 'kpi' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
              {/* 4 CARTES KPI EN GRILLE RESPONSIVE */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', width: '100%' }}>
                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '16px', padding: '18px 20px' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Mails envoyés</div>
                  <div style={{ fontSize: '30px', fontWeight: 900, color: '#1B4565', marginTop: '6px', lineHeight: 1 }}>{kpis.sent}</div>
                  <div style={{ fontSize: '12px', color: '#64748B', marginTop: '6px' }}>sur {rows.length} contact{rows.length > 1 ? 's' : ''}</div>
                </div>

                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '16px', padding: '18px 20px' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Ouvertures</div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '6px' }}>
                    <span style={{ fontSize: '30px', fontWeight: 900, color: '#0369A1', lineHeight: 1 }}>{kpis.opened}</span>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#0284C7', backgroundColor: '#E0F2FE', padding: '2px 8px', borderRadius: '999px' }}>
                      {kpis.openRate} %
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B', marginTop: '6px' }}>Taux d'ouverture</div>
                </div>

                <div style={{ backgroundColor: '#FFFFFF', border: '1.5px solid #FDBA74', borderRadius: '16px', padding: '18px 20px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#C2410C', textTransform: 'uppercase' }}>Prospects chauds</span>
                    <Flame size={16} color="#EA580C" />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '6px' }}>
                    <span style={{ fontSize: '30px', fontWeight: 900, color: '#C2410C', lineHeight: 1 }}>{kpis.hot}</span>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#166534', backgroundColor: '#DCFCE7', padding: '2px 8px', borderRadius: '999px' }}>
                      {kpis.totalClicks} clic{kpis.totalClicks > 1 ? 's' : ''}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#9A3412', marginTop: '6px', fontWeight: 600 }}>
                    ≥ {heatCriteria.hotMinClicks} clics ou &lt; {heatCriteria.hotRecentHours}h
                  </div>
                </div>

                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '16px', padding: '18px 20px' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Désinscrits / Bloqués</div>
                  <div style={{ fontSize: '30px', fontWeight: 900, color: kpis.stopped > 0 ? '#DC2626' : '#0F172A', marginTop: '6px', lineHeight: 1 }}>
                    {kpis.stopped}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B', marginTop: '6px' }}>Ne reçoivent plus de mails</div>
                </div>
              </div>

              {/* 2 GRAPHIQUES PROPRES & RESPONSIVES */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '14px', width: '100%' }}>
                {/* GRAPHIQUE 1 : ENTONNOIR DE PERFORMANCE */}
                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '16px', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                      <TrendingUp size={15} color="#39A9DC" />
                      <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                        Entonnoir de performance
                      </h3>
                    </div>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>
                      Taux de clic : {kpis.clickRate} %
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
                    {funnelSteps.map((step) => {
                      const widthPct = step.value > 0 ? Math.max(8, Math.round((step.value / step.max) * 100)) : 0;
                      return (
                        <div key={step.label} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                            <span style={{ fontWeight: 700, color: '#334155' }}>{step.label}</span>
                            <span style={{ fontWeight: 800, color: '#1B4565' }}>
                              {step.value}{' '}
                              <span style={{ fontWeight: 600, color: '#64748B', fontSize: '11px' }}>({step.pct} %)</span>
                            </span>
                          </div>
                          <div style={{ width: '100%', height: '10px', borderRadius: '999px', backgroundColor: '#EEF5FA', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${widthPct}%`,
                                height: '100%',
                                borderRadius: '999px',
                                backgroundColor: step.color,
                                transition: 'width 0.35s ease',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* GRAPHIQUE 2 : RÉPARTITION CHALEUR (DONUT SVG) & CLICS PAR TEMPLATE */}
                <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '16px', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <PieChart size={15} color="#EA580C" />
                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 900, color: '#1B4565' }}>
                      Température des contacts
                    </h3>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
                    <svg width="128" height="128" viewBox="0 0 128 128" style={{ flexShrink: 0 }}>
                      <circle cx="64" cy="64" r={donutSegments.radius} fill="none" stroke="#F1F5F9" strokeWidth="14" />
                      {donutSegments.items.map((seg) =>
                        seg.value > 0 ? (
                          <circle
                            key={seg.key}
                            cx="64"
                            cy="64"
                            r={donutSegments.radius}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="14"
                            strokeDasharray={`${seg.dash} ${donutSegments.circumference - seg.dash}`}
                            strokeDashoffset={-seg.offset}
                            transform="rotate(-90 64 64)"
                          />
                        ) : null
                      )}
                      <text x="64" y="61" textAnchor="middle" fontSize="22" fontWeight="900" fill="#1B4565">
                        {donutSegments.total}
                      </text>
                      <text x="64" y="77" textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748B">
                        contacts
                      </text>
                    </svg>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minWidth: '160px' }}>
                      {donutSegments.items.map((seg) => (
                        <div key={seg.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', color: '#334155', fontWeight: 700 }}>
                            <span style={{ width: '9px', height: '9px', borderRadius: '999px', backgroundColor: seg.color, flexShrink: 0 }} />
                            <span>{seg.label}</span>
                          </span>
                          <span style={{ fontWeight: 800, color: '#1B4565' }}>
                            {seg.value} <span style={{ fontWeight: 600, color: '#94A3B8', fontSize: '11px' }}>({seg.pct}%)</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {templateStats.length > 0 && (
                    <div style={{ borderTop: '1px solid #EEF5FA', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                        Performance par template
                      </div>
                      {templateStats.slice(0, 4).map((t) => (
                        <div key={t.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', gap: '8px' }}>
                          <span style={{ color: '#1B4565', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            #{t.id} · {t.name}
                          </span>
                          <span style={{ flexShrink: 0, fontSize: '11.5px', fontWeight: 800, color: '#166534' }}>
                            {t.sent} env. · {t.clicks} clic{t.clicks > 1 ? 's' : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* LISTE PROPRE DES PROSPECTS CHAUDS */}
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '16px', padding: '20px 22px', width: '100%', boxSizing: 'border-box' }}>
                <div style={{ marginBottom: '14px' }}>
                  <h2 style={{ margin: 0, fontSize: '15.5px', fontWeight: 900, color: '#1B4565' }}>
                    Clients &amp; Prospects chauds à contacter ({priorityLeads.length})
                  </h2>
                  <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: '#64748B' }}>
                    Triés automatiquement par intérêt (règle active : ≥ {heatCriteria.hotMinClicks} clics ou clic &lt; {heatCriteria.hotRecentHours}h — modifiable dans Paramètres).
                  </p>
                </div>

                {priorityLeads.length === 0 ? (
                  <div style={{ padding: '32px 16px', textAlign: 'center', color: '#64748B', fontSize: '13px', backgroundColor: '#F8FBFE', borderRadius: '12px' }}>
                    Aucun prospect n'a encore cliqué ou ouvert de mail.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {priorityLeads.map(({ row, heat }) => (
                      <div
                        key={row.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '12px',
                          padding: '14px 16px',
                          borderRadius: '13px',
                          border: heat.level === 'hot' ? '1px solid #FDBA74' : '1px solid #E2EEF6',
                          backgroundColor: heat.level === 'hot' ? '#FFFBF7' : '#FFFFFF',
                        }}
                      >
                        <div
                          onClick={() => {
                            if (row.email) setHistoryContactRow(row);
                          }}
                          title={row.email ? "Cliquer pour ouvrir l'historique complet Brevo" : undefined}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            minWidth: '200px',
                            flex: 1,
                            cursor: row.email ? 'pointer' : 'default',
                          }}
                        >
                          {renderHeatBadge(heat.level, heat.label)}
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A' }}>
                              {row.interlocuteur || row.name}
                            </div>
                            <div style={{ fontSize: '11.5px', color: '#64748B', wordBreak: 'break-all' }}>{row.email}</div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12.5px', fontWeight: 800, color: '#166534' }}>
                              <MousePointerClick size={13} />
                              <span>{row.nbClics} clic{row.nbClics > 1 ? 's' : ''}</span>
                            </div>
                            <div style={{ fontSize: '11px', color: '#64748B' }}>
                              {formatInteractionFr(row.dateDerniereInteraction)}
                            </div>
                          </div>

                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            {row.email && (
                              <button
                                type="button"
                                onClick={() => setHistoryContactRow(row)}
                                title="Voir les e-mails envoyés, ouvertures et clics Brevo"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '6px 11px',
                                  borderRadius: '8px',
                                  border: '1px solid #B7D8EA',
                                  backgroundColor: '#EBF6FC',
                                  color: '#0B2D48',
                                  fontSize: '11.5px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                <Clock size={12} color="#0097D7" />
                                <span>Historique Brevo</span>
                              </button>
                            )}
                            {row.dernierLienClique && (
                              <a
                                href={row.dernierLienClique}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '6px 11px',
                                  borderRadius: '8px',
                                  backgroundColor: '#EBF6FC',
                                  color: '#0369A1',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  textDecoration: 'none',
                                }}
                              >
                                <Link2 size={12} />
                                <span>Lien cliqué</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => openMondayCard(row.id)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '6px 11px',
                                borderRadius: '8px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
                                color: '#1B4565',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <span>Fiche</span>
                              <ExternalLink size={11} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* ONGLET 2 : CONTACTS & ENVOIS                                   */}
          {/* ============================================================== */}
          {activeTab === 'contacts' && (
            <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #D7EAF5', borderRadius: '16px', overflow: 'hidden', width: '100%', boxSizing: 'border-box' }}>
              <div
                style={{
                  padding: '14px 18px',
                  borderBottom: '1px solid #E2EEF6',
                  backgroundColor: '#F8FBFE',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
                  <FacilitySelect
                    value={selectedTemplateId || liveTemplateOptions[0]?.value || ''}
                    options={liveTemplateOptions.length > 0 ? liveTemplateOptions : [{ value: '', label: 'Aucun template Brevo trouvé' }]}
                    onChange={(val) => setSelectedTemplateId(val)}
                    searchable
                    icon={<Mail size={13} color="#39A9DC" />}
                    placeholder="Template Brevo…"
                    minWidth="230px"
                  />

                  {(() => {
                    const tplNum = Number(selectedTemplateId || liveTemplateOptions[0]?.value || 0);
                    if (!Number.isFinite(tplNum) || tplNum <= 0) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => setPreviewTemplateId(tplNum)}
                        title="Voir l'aperçu visuel de cet e-mail (Ordinateur / Mobile)"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          height: '34px',
                          padding: '0 12px',
                          borderRadius: '10px',
                          border: '1px solid #39A9DC',
                          backgroundColor: '#EBF6FC',
                          color: '#1B4565',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Eye size={13} color="#39A9DC" /> Aperçu
                      </button>
                    );
                  })()}

                  <FacilitySelect
                    value={contactFilter}
                    options={filterSelectOptions}
                    onChange={(val) => setContactFilter(val as ContactFilter)}
                    icon={<Filter size={13} color="#39A9DC" />}
                    minWidth="185px"
                  />

                  <div style={{ position: 'relative', flex: '1 1 180px', maxWidth: '260px' }}>
                    <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Rechercher..."
                      style={{
                        width: '100%',
                        height: '34px',
                        paddingLeft: '30px',
                        paddingRight: '10px',
                        borderRadius: '10px',
                        border: '1px solid #B7D8EA',
                        backgroundColor: '#FFFFFF',
                        fontSize: '12px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {selectedRowIds.size > 0 && (
                    <button
                      type="button"
                      onClick={handleSendBatch}
                      disabled={Boolean(batchProgress)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        height: '36px',
                        padding: '0 16px',
                        borderRadius: '10px',
                        border: 'none',
                        backgroundColor: '#1B4565',
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        cursor: batchProgress ? 'wait' : 'pointer',
                      }}
                    >
                      {batchProgress ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          <span>Envoi {batchProgress.current}/{batchProgress.total}…</span>
                        </>
                      ) : (
                        <>
                          <Send size={13} color="#F7AC37" />
                          <span>Envoyer à la sélection ({selectedRowIds.size})</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setNewContactTemplateId(selectedTemplateId || '');
                      setNewContactSendNow(false);
                      setShowCreateModal(true);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      height: '36px',
                      padding: '0 14px',
                      borderRadius: '10px',
                      border: 'none',
                      backgroundColor: '#1B4565',
                      color: '#FFFFFF',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Plus size={14} color="#F7AC37" />
                    <span>Nouveau contact</span>
                  </button>
                </div>
              </div>

              {filteredContacts.length === 0 ? (
                <div style={{ padding: '42px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
                  Aucun contact ne correspond à ce filtre.
                </div>
              ) : (
                <div style={{ overflowX: 'auto', width: '100%' }}>
                  <table style={{ width: '100%', minWidth: '680px', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F8FAFC', color: '#64748B', textAlign: 'left', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                        <th style={{ padding: '12px 14px', width: '34px' }}>
                          <input
                            type="checkbox"
                            checked={eligibleVisible.length > 0 && eligibleVisible.every(({ row }) => selectedRowIds.has(row.id))}
                            onChange={toggleAllEligible}
                          />
                        </th>
                        <th style={{ padding: '12px 12px' }}>Contact</th>
                        <th style={{ padding: '12px 12px' }}>Chaleur</th>
                        <th style={{ padding: '12px 12px' }}>Clics &amp; dernière action</th>
                        <th style={{ padding: '12px 12px' }}>Envoi</th>
                        <th style={{ padding: '12px 14px', textAlign: 'right' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredContacts.map(({ row, heat }) => {
                        const isBusy = busyRowIds.has(row.id);
                        const canSend = Boolean(row.email) && !row.optOut;
                        const checked = selectedRowIds.has(row.id);
                        return (
                          <tr
                            key={row.id}
                            onClick={() => (row.email ? setHistoryContactRow(row) : openEdit(row))}
                            title={row.email ? "Cliquer pour voir l'historique des e-mails Brevo de ce contact" : "Cliquer pour compléter la fiche contact"}
                            style={{
                              borderTop: '1px solid #EEF5FA',
                              backgroundColor: checked ? '#F0F9FF' : '#FFFFFF',
                              cursor: 'pointer',
                              transition: 'background-color 0.12s ease',
                            }}
                          >
                            <td style={{ padding: '12px 14px' }} onClick={(e) => e.stopPropagation()}>
                              <input type="checkbox" disabled={!canSend} checked={checked} onChange={() => toggleRow(row.id)} />
                            </td>
                            <td style={{ padding: '12px 12px' }}>
                              <div style={{ fontWeight: 800, color: '#0F172A' }}>
                                {row.interlocuteur || row.name}
                              </div>
                              <div style={{ fontSize: '11.5px', color: row.email ? '#64748B' : '#DC2626', marginTop: '2px' }}>
                                {row.email || 'E-mail manquant'}
                              </div>
                            </td>
                            <td style={{ padding: '12px 12px' }}>
                              {renderHeatBadge(heat.level, heat.label)}
                            </td>
                            <td style={{ padding: '12px 12px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 800, color: row.nbClics > 0 ? '#166534' : '#94A3B8' }}>
                                  {row.nbClics > 0 ? `${row.nbClics} clic${row.nbClics > 1 ? 's' : ''}` : '—'}
                                </span>
                                {row.dateDerniereInteraction && (
                                  <span style={{ fontSize: '11px', color: '#64748B' }}>
                                    {formatInteractionFr(row.dateDerniereInteraction)}
                                  </span>
                                )}
                                {row.dernierLienClique && (
                                  <a
                                    href={row.dernierLienClique}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={row.dernierLienClique}
                                    style={{ color: '#0284C7', display: 'inline-flex', alignItems: 'center' }}
                                  >
                                    <Link2 size={13} />
                                  </a>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: '12px 12px' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  {renderEnvoiStatus(row.statutEnvoi)}
                                  {row.templateId && (
                                    <span
                                      title={`Template Brevo #${row.templateId}`}
                                      style={{
                                        fontSize: '10.5px',
                                        fontWeight: 800,
                                        padding: '2px 7px',
                                        borderRadius: '6px',
                                        backgroundColor: '#EBF6FC',
                                        color: '#1B4565',
                                        maxWidth: '150px',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      #{row.templateId}
                                      {meta?.templates.find((t) => t.id === row.templateId)?.name
                                        ? ` · ${meta.templates.find((t) => t.id === row.templateId)!.name}`
                                        : ''}
                                    </span>
                                  )}
                                </div>
                                {row.dateEnvoi && (
                                  <span style={{ fontSize: '11px', color: '#64748B' }}>
                                    Envoyé le {formatInteractionFr(row.dateEnvoi)}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                <button
                                  type="button"
                                  disabled={!row.email}
                                  onClick={() => setHistoryContactRow(row)}
                                  title="Voir l'historique complet Brevo (par e-mail envoyé, ouvertures, clics) & infos Email 1"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '6px 10px',
                                    borderRadius: '8px',
                                    border: '1px solid #B7D8EA',
                                    backgroundColor: '#EBF6FC',
                                    color: '#0B2D48',
                                    fontSize: '11.5px',
                                    fontWeight: 800,
                                    cursor: row.email ? 'pointer' : 'not-allowed',
                                    opacity: row.email ? 1 : 0.5,
                                  }}
                                >
                                  <Clock size={12} color="#0097D7" />
                                  <span>Historique Brevo</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEdit(row)}
                                  title="Modifier le contact (interlocuteur, e-mail, template)"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    backgroundColor: '#FFFFFF',
                                    color: '#475569',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  disabled={!canSend || isBusy}
                                  onClick={() => void handleSendOne(row)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '6px 12px',
                                    borderRadius: '8px',
                                    border: 'none',
                                    backgroundColor: canSend ? '#39A9DC' : '#E2E8F0',
                                    color: canSend ? '#FFFFFF' : '#94A3B8',
                                    fontSize: '11.5px',
                                    fontWeight: 800,
                                    cursor: canSend && !isBusy ? 'pointer' : 'not-allowed',
                                  }}
                                >
                                  {isBusy ? <Loader2 size={12} className="animate-spin" /> : <Send size={11} />}
                                  <span>Envoyer</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* ONGLET 0 : CAMPAGNES & RÉSULTATS FAÇON BREVO / GROUPES LIVE    */}
          {/* ============================================================== */}
          {(activeTab === 'campaigns' || activeTab === 'groups') && (
            <BrevoCampaignsGroupsPanel
              mode={activeTab}
              templates={meta?.templates || []}
              onNotify={(t) => setToast(t)}
              onSwitchToCampaigns={() => setActiveTab('campaigns')}
              onCampaignsCountChange={(count) => setCampaignsCount(count)}
              onGroupsCountChange={(count) => setGroupsCount(count)}
              initialLaunchParcours={pendingLaunchParcours}
              onConsumedLaunchParcours={() => setPendingLaunchParcours(null)}
              initialOpenCampaignId={pendingOpenCampaignId}
              onConsumedOpenCampaignId={() => setPendingOpenCampaignId(null)}
              onOpenContactHistory={(c) =>
                setHistoryContactRow({
                  id: c.id,
                  name: c.companyName,
                  interlocuteur: c.interlocuteur,
                  email: c.email,
                  templateId: null,
                  go: false,
                  statutEnvoi: '',
                  statutTracking: '',
                  dateEnvoi: '',
                  derniereInteraction: '',
                  nbClics: c.isHot ? 1 : 0,
                  dernierLien: '',
                  optOut: c.optOut,
                  heat: c.isHot ? 'hot' : 'cold',
                  openCount: 0,
                  distinctOpenedCount: 0,
                  clickCount: c.isHot ? 1 : 0,
                  brevoTags: [],
                  brevoHistory: [],
                } as any)
              }
            />
          )}

          {/* ============================================================== */}
          {/* ONGLET 3 : PARCOURS MULTI-ÉTAPES & TEMPLATES BREVO LIVE        */}
          {/* ============================================================== */}
          {activeTab === 'sequences' && (
            <ParcoursManagerPanel
              templates={meta?.templates || []}
              refreshingTemplates={refreshing}
              onRefreshTemplates={() => loadAll(true)}
              onNotify={(t) => setToast(t)}
              onParcoursCountChange={(n) => setParcoursCount(n)}
              onLaunchParcours={(parcoursId, parcoursName) => {
                setPendingLaunchParcours({ id: parcoursId, name: parcoursName });
                setActiveTab('campaigns');
              }}
              onOpenCampaign={(campId) => {
                setPendingOpenCampaignId(campId);
                setActiveTab('campaigns');
              }}
              onTestTemplateInContacts={(tplId) => {
                setSelectedTemplateId(String(tplId));
                setActiveTab('contacts');
              }}
            />
          )}

          {/* ONGLET 4 : BIBLIOTHÈQUE PREMIUM DE MODÈLES NUMÉROTÉS WHATSAPP & BREVO */}
          {activeTab === 'presets' && (() => {
            const targetContact = rows.find((r) => r.id === presetTargetContactId) || null;
            const filteredPresets = presets.filter((p) =>
              presetChannelFilter === 'all' ? true : p.channel === presetChannelFilter
            );
            const waPhoneFormatted = formatPhoneForWhatsApp(presetWaPhone);
            const contactOptions: FacilitySelectOption[] = [
              { value: '', label: 'Aucun destinataire sélectionné (aperçu générique)' },
              ...rows.map((r) => ({
                value: r.id,
                label: `${r.interlocuteur || r.name}${r.email ? ` · ${r.email}` : ''}`,
              })),
            ];

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* En-tête + filtres canal + bouton Nouveau modèle */}
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '18px',
                    border: '1.5px solid #D7EAF5',
                    padding: '18px 20px',
                    boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                    <div>
                      <h3 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
                        Bibliothèque de Modèles Numérotés
                      </h3>
                      <p style={{ margin: '3px 0 0', fontSize: '12px', color: '#64748B' }}>
                        Choisissez un destinataire pour personnaliser automatiquement les messages WhatsApp et envoyer vos templates Brevo en 1 clic.
                      </p>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div
                        style={{
                          display: 'inline-flex',
                          backgroundColor: '#F4F9FC',
                          border: '1px solid #D7EAF5',
                          borderRadius: '10px',
                          padding: '3px',
                          gap: '2px',
                        }}
                      >
                        {(
                          [
                            { id: 'all' as const, label: `Tous (${presets.length})` },
                            { id: 'whatsapp' as const, label: `WhatsApp (${presets.filter((p) => p.channel === 'whatsapp').length})` },
                            { id: 'brevo' as const, label: `Brevo (${presets.filter((p) => p.channel === 'brevo').length})` },
                          ]
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setPresetChannelFilter(f.id)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '7px',
                              border: 'none',
                              backgroundColor: presetChannelFilter === f.id ? '#1B4565' : 'transparent',
                              color: presetChannelFilter === f.id ? '#FFFFFF' : '#475569',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={openNewPresetModal}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '8px 14px',
                          borderRadius: '10px',
                          border: 'none',
                          backgroundColor: '#1B4565',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        <Plus size={14} /> Nouveau modèle
                      </button>
                    </div>
                  </div>

                  {/* Barre Destinataire en direct (personnalise {{prenom}} et active l'envoi réel Brevo / WhatsApp) */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                      padding: '11px 14px',
                      borderRadius: '12px',
                      backgroundColor: '#F8FBFD',
                      border: '1px solid #E2EFF7',
                    }}
                  >
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565', whiteSpace: 'nowrap' }}>
                      Destinataire :
                    </span>
                    <div style={{ flex: '1 1 250px', minWidth: '210px' }}>
                      <FacilitySelect
                        value={presetTargetContactId}
                        onChange={setPresetTargetContactId}
                        options={contactOptions}
                        searchable
                        placeholder="Choisir un contact / prospect..."
                      />
                    </div>
                    <div style={{ position: 'relative', flex: '0 1 210px', minWidth: '170px' }}>
                      <Phone size={13} color="#10B981" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                      <input
                        type="tel"
                        value={presetWaPhone}
                        onChange={(e) => setPresetWaPhone(e.target.value)}
                        placeholder="Tél. WhatsApp (ex: 06...)"
                        style={{
                          width: '100%',
                          height: '36px',
                          paddingLeft: '30px',
                          paddingRight: '10px',
                          borderRadius: '10px',
                          border: '1px solid #CBD5E1',
                          backgroundColor: '#FFFFFF',
                          fontSize: '12px',
                          color: '#1B4565',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Grille des cartes Modèles (design soigné, lecture + utilisation directe) */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 330px), 1fr))', gap: '16px' }}>
                  {filteredPresets.map((preset) => {
                    const isWa = preset.channel === 'whatsapp';
                    const accent = isWa ? '#10B981' : '#0097D7';
                    const linkedTpl = !isWa && preset.brevoTemplateId
                      ? activeTemplates.find((t) => t.id === preset.brevoTemplateId) ||
                        (meta?.templates || []).find((t) => t.id === preset.brevoTemplateId)
                      : null;
                    const renderedText = renderPresetTextForContact(preset.text, targetContact);
                    const waUrl = `https://wa.me/${waPhoneFormatted}?text=${encodeURIComponent(renderedText)}`;
                    const isSending = sendingPresetId === preset.id;

                    return (
                      <div
                        key={preset.id}
                        style={{
                          backgroundColor: '#FFFFFF',
                          borderRadius: '18px',
                          border: '1.5px solid #D7EAF5',
                          borderTop: `4px solid ${accent}`,
                          padding: '18px',
                          boxShadow: '0 6px 20px rgba(27, 69, 101, 0.05)',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: '14px',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                          {/* En-tête carte : #N + Titre + Canal + Modifier/Supprimer */}
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                              <span
                                style={{
                                  minWidth: '34px',
                                  height: '34px',
                                  padding: '0 8px',
                                  borderRadius: '10px',
                                  backgroundColor: isWa ? '#DCFCE7' : '#E0F2FE',
                                  color: isWa ? '#065F46' : '#0369A1',
                                  fontFamily: "'Ruda', sans-serif",
                                  fontSize: '14px',
                                  fontWeight: 900,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                #{preset.numero}
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: '14.5px', fontWeight: 900, color: '#1B4565', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {preset.title}
                                </div>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    marginTop: '3px',
                                    fontSize: '10.5px',
                                    fontWeight: 800,
                                    color: isWa ? '#065F46' : '#0369A1',
                                  }}
                                >
                                  {isWa ? <MessageCircle size={11} /> : <Mail size={11} />}
                                  <span>{isWa ? 'Message WhatsApp' : 'Template E-mail Brevo'}</span>
                                </span>
                              </div>
                            </div>

                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsCreatingPreset(false);
                                  setEditingPreset({ ...preset });
                                }}
                                title="Modifier ce modèle"
                                style={{
                                  width: '30px',
                                  height: '30px',
                                  borderRadius: '8px',
                                  border: '1px solid #E2E8F0',
                                  backgroundColor: '#F8FAFC',
                                  color: '#1B4565',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                }}
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  updatePresets(presets.filter((p) => p.id !== preset.id));
                                  setToast({ type: 'ok', text: `Modèle #${preset.numero} supprimé.` });
                                }}
                                title="Supprimer ce modèle"
                                style={{
                                  width: '30px',
                                  height: '30px',
                                  borderRadius: '8px',
                                  border: '1px solid #FEE2E2',
                                  backgroundColor: '#FEF2F2',
                                  color: '#DC2626',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>

                          {/* Aperçu propre du contenu */}
                          {isWa ? (
                            <div
                              style={{
                                backgroundColor: '#F0FDF4',
                                border: '1px solid #BBF7D0',
                                borderRadius: '12px',
                                padding: '12px 14px',
                                fontSize: '12.5px',
                                color: '#14532D',
                                lineHeight: 1.55,
                                whiteSpace: 'pre-wrap',
                                minHeight: '78px',
                              }}
                            >
                              {renderedText || 'Aucun texte défini — cliquez sur Modifier.'}
                            </div>
                          ) : (
                            <div
                              style={{
                                backgroundColor: '#F4F9FC',
                                border: '1px solid #CFE3F0',
                                borderRadius: '12px',
                                padding: '12px 14px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '6px',
                                minHeight: '78px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span
                                  style={{
                                    fontSize: '11px',
                                    fontWeight: 900,
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    backgroundColor: '#1B4565',
                                    color: '#FFFFFF',
                                  }}
                                >
                                  {preset.brevoTemplateId ? `Brevo #${preset.brevoTemplateId}` : 'Aucun template lié'}
                                </span>
                                {linkedTpl && (
                                  <span style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565' }}>
                                    {linkedTpl.name}
                                  </span>
                                )}
                              </div>
                              {linkedTpl?.subject && (
                                <div style={{ fontSize: '11.5px', color: '#3989B7', fontWeight: 700 }}>
                                  Objet : {linkedTpl.subject}
                                </div>
                              )}
                              {preset.text && (
                                <div style={{ fontSize: '11.5px', color: '#475569', lineHeight: 1.45 }}>
                                  {preset.text}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Actions réelles en 1 clic */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingTop: '10px', borderTop: '1px dashed #E2EFF7' }}>
                          {isWa ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(renderedText);
                                  setToast({ type: 'ok', text: `Message #${preset.numero} copié dans le presse-papiers !` });
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '7px 12px',
                                  borderRadius: '9px',
                                  border: '1px solid #CBD5E1',
                                  backgroundColor: '#FFFFFF',
                                  color: '#1B4565',
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                <Copy size={13} />
                                <span>Copier</span>
                              </button>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Secours gratuit : ouvrir dans WhatsApp (wa.me)"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    color: '#64748B',
                                    textDecoration: 'none',
                                  }}
                                >
                                  <ExternalLink size={11} />
                                  <span>wa.me</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setWaModalState({
                                      open: true,
                                      phone: presetWaPhone || '',
                                      recipientName: targetContact?.interlocuteur || targetContact?.name || '',
                                      message: renderedText,
                                    })
                                  }
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '7px 14px',
                                    borderRadius: '9px',
                                    border: 'none',
                                    backgroundColor: '#0E7042',
                                    color: '#FFFFFF',
                                    fontSize: '12px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Send size={13} />
                                  <span>{waPhoneFormatted ? 'Envoyer via WhatsApp API' : 'Envoyer WhatsApp'}</span>
                                </button>
                              </div>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (preset.brevoTemplateId) setSelectedTemplateId(String(preset.brevoTemplateId));
                                  setActiveTab('contacts');
                                }}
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
                                  cursor: 'pointer',
                                }}
                              >
                                <span>Envoi groupé</span>
                              </button>
                              <button
                                type="button"
                                disabled={isSending || !preset.brevoTemplateId}
                                onClick={() => void handleSendBrevoPreset(preset)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  padding: '7px 14px',
                                  borderRadius: '9px',
                                  border: 'none',
                                  backgroundColor: '#0097D7',
                                  color: '#FFFFFF',
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  cursor: isSending || !preset.brevoTemplateId ? 'not-allowed' : 'pointer',
                                  opacity: isSending || !preset.brevoTemplateId ? 0.55 : 1,
                                }}
                              >
                                {isSending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                                <span>
                                  {targetContact
                                    ? `Envoyer à ${(targetContact.interlocuteur || targetContact.name).split(/\s+/)[0]} →`
                                    : 'Envoyer via Brevo →'}
                                </span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* MODALE CRÉATION / ÉDITION D'UN MODÈLE */}
                {editingPreset && (
                  <div
                    onClick={() => setEditingPreset(null)}
                    style={{
                      position: 'fixed',
                      inset: 0,
                      backgroundColor: 'rgba(15, 23, 42, 0.5)',
                      backdropFilter: 'blur(3px)',
                      zIndex: 350,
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
                        maxWidth: '520px',
                        backgroundColor: '#FFFFFF',
                        borderRadius: '18px',
                        boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                      }}
                    >
                      <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontSize: '15px', fontWeight: 900 }}>
                          {isCreatingPreset ? 'Créer un modèle numéroté' : `Modifier le modèle #${editingPreset.numero}`}
                        </div>
                        <button type="button" onClick={() => setEditingPreset(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                          <X size={18} />
                        </button>
                      </div>

                      <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        <div style={{ display: 'flex', gap: '10px' }}>
                          <div style={{ width: '88px' }}>
                            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>Numéro</label>
                            <input
                              type="number"
                              min={1}
                              max={99}
                              value={editingPreset.numero}
                              onChange={(e) => setEditingPreset({ ...editingPreset, numero: Math.max(1, Number(e.target.value) || 1) })}
                              style={{ width: '100%', padding: '8px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 900, color: '#1B4565', boxSizing: 'border-box' }}
                            />
                          </div>
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>Nom du modèle</label>
                            <input
                              type="text"
                              value={editingPreset.title}
                              onChange={(e) => setEditingPreset({ ...editingPreset, title: e.target.value })}
                              placeholder="Ex : Bienvenue, Relance Devis…"
                              style={{ width: '100%', padding: '8px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 700, color: '#0F172A', boxSizing: 'border-box' }}
                            />
                          </div>
                        </div>

                        <div>
                          <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>Canal</label>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            {(['whatsapp', 'brevo'] as PresetChannel[]).map((ch) => (
                              <button
                                key={ch}
                                type="button"
                                onClick={() => setEditingPreset({ ...editingPreset, channel: ch })}
                                style={{
                                  flex: 1,
                                  padding: '8px 12px',
                                  borderRadius: '10px',
                                  border: '1.5px solid',
                                  borderColor: editingPreset.channel === ch ? (ch === 'whatsapp' ? '#10B981' : '#0097D7') : '#E2E8F0',
                                  backgroundColor: editingPreset.channel === ch ? (ch === 'whatsapp' ? '#DCFCE7' : '#E0F2FE') : '#FFFFFF',
                                  color: editingPreset.channel === ch ? (ch === 'whatsapp' ? '#065F46' : '#0369A1') : '#64748B',
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                {ch === 'whatsapp' ? '💬 Message WhatsApp' : '✉️ Template Brevo'}
                              </button>
                            ))}
                          </div>
                        </div>

                        {editingPreset.channel === 'brevo' && (
                          <div>
                            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#475569', marginBottom: '5px' }}>Template Brevo associé</label>
                            <FacilitySelect
                              value={editingPreset.brevoTemplateId ? String(editingPreset.brevoTemplateId) : ''}
                              onChange={(val) => setEditingPreset({ ...editingPreset, brevoTemplateId: val ? Number(val) : null })}
                              options={activeTemplates.map((t) => ({
                                value: String(t.id),
                                label: `#${t.id} — ${t.name}${t.subject ? ` (${t.subject})` : ''}`,
                              }))}
                              placeholder="Choisir un template Brevo..."
                            />
                          </div>
                        )}

                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px' }}>
                            <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569' }}>
                              {editingPreset.channel === 'whatsapp' ? 'Message WhatsApp' : 'Note / description interne'}
                            </label>
                            {editingPreset.channel === 'whatsapp' && (
                              <div style={{ display: 'inline-flex', gap: '4px' }}>
                                {['{{prenom}}', '{{nom}}', '{{entreprise}}'].map((v) => (
                                  <button
                                    key={v}
                                    type="button"
                                    onClick={() => setEditingPreset({ ...editingPreset, text: `${editingPreset.text}${v}` })}
                                    style={{
                                      padding: '2px 6px',
                                      borderRadius: '6px',
                                      border: '1px solid #BAE6FD',
                                      backgroundColor: '#EBF6FC',
                                      color: '#1B4565',
                                      fontSize: '10px',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    +{v}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <textarea
                            value={editingPreset.text}
                            onChange={(e) => setEditingPreset({ ...editingPreset, text: e.target.value })}
                            rows={4}
                            placeholder={
                              editingPreset.channel === 'whatsapp'
                                ? 'Bonjour {{prenom}}, bienvenue chez Groupe Facility !'
                                : 'Description de l’usage de ce template Brevo…'
                            }
                            style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '12.5px', fontFamily: 'inherit', boxSizing: 'border-box' }}
                          />
                        </div>
                      </div>

                      <div style={{ padding: '12px 20px', borderTop: '1px solid #E2EFF7', backgroundColor: '#F8FBFD', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setEditingPreset(null)}
                          style={{ padding: '8px 14px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          onClick={saveEditingPreset}
                          style={{ padding: '8px 16px', borderRadius: '9px', border: 'none', backgroundColor: '#1B4565', color: '#FFFFFF', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                        >
                          Enregistrer le modèle
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </>
      )}

      {/* MODALE PARAMÈTRES ÉPURÉE (CRITÈRES + SYNCHRO) */}
      {showSettings && (
        <div
          onClick={() => setShowSettings(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.45)',
            backdropFilter: 'blur(3px)',
            zIndex: 320,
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
              maxWidth: '470px',
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 900 }}>
                <Settings size={16} color="#F7AC37" />
                <span>Paramètres Campagnes &amp; Prospects chauds</span>
              </div>
              <button type="button" onClick={() => setShowSettings(false)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '12px', fontWeight: 900, color: '#1B4565', textTransform: 'uppercase' }}>
                  🔥 Critères « Prospect très chaud »
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                      Minimum de clics
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={heatCriteria.hotMinClicks}
                      onChange={(e) => {
                        const next = { ...heatCriteria, hotMinClicks: Math.max(1, Number(e.target.value) || 1) };
                        setHeatCriteria(next);
                        saveHeatCriteria(next);
                      }}
                      style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 800, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                      Ou 1 clic récent sous (heures)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={heatCriteria.hotRecentHours}
                      onChange={(e) => {
                        const next = { ...heatCriteria, hotRecentHours: Math.max(1, Number(e.target.value) || 24) };
                        setHeatCriteria(next);
                        saveHeatCriteria(next);
                      }}
                      style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 800, boxSizing: 'border-box' }}
                    />
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={heatCriteria.warmOnOpen}
                    onChange={(e) => {
                      const next = { ...heatCriteria, warmOnOpen: e.target.checked };
                      setHeatCriteria(next);
                      saveHeatCriteria(next);
                    }}
                  />
                  <span>Classer un mail « Ouvert » (sans clic) en Tiède</span>
                </label>
              </div>

              <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: 0 }} />

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '12px', fontWeight: 900, color: '#1B4565', textTransform: 'uppercase' }}>
                  Synchronisation
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() => void loadAll(true)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      height: '34px',
                      padding: '0 12px',
                      borderRadius: '9px',
                      border: '1px solid #B7D8EA',
                      backgroundColor: '#F0F9FF',
                      color: '#1B4565',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: refreshing ? 'wait' : 'pointer',
                    }}
                  >
                    <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
                    <span>Actualiser données &amp; templates Brevo</span>
                  </button>
                  <a
                    href={`https://groupefacility.monday.com/boards/${BREVO_BOARD_ID}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      height: '34px',
                      padding: '0 12px',
                      borderRadius: '9px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      color: '#334155',
                      fontSize: '12px',
                      fontWeight: 700,
                      textDecoration: 'none',
                    }}
                  >
                    <span>Ouvrir le tableau Monday</span>
                    <ExternalLink size={12} />
                  </a>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  style={{ height: '36px', padding: '0 16px', borderRadius: '9px', border: 'none', backgroundColor: '#1B4565', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, cursor: 'pointer' }}
                >
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* POP-UP FICHE CONTACT COMPLÈTE (STYLE TABLEAU CHANTIER / ANIMATRICES) */}
      {editingRow && (() => {
        const contactHeat = computeLeadHeat(editingRow, heatCriteria);
        return (
          <div
            onClick={() => setEditingRow(null)}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(3px)', zIndex: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={saveEdit}
              style={{ width: '100%', maxWidth: '480px', backgroundColor: '#FFFFFF', borderRadius: '18px', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)', overflow: 'visible' }}
            >
              <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', borderRadius: '18px 18px 0 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <span style={{ fontSize: '15px', fontWeight: 900, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {editingRow.interlocuteur || editingRow.name}
                  </span>
                  {renderHeatBadge(contactHeat.level, contactHeat.label)}
                </div>
                <button type="button" onClick={() => setEditingRow(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer', flexShrink: 0 }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Résumé suivi temps réel */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px', padding: '12px', borderRadius: '12px', backgroundColor: '#F8FBFE', border: '1px solid #E2EEF6' }}>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Statut d’envoi</div>
                    <div style={{ marginTop: '3px' }}>{renderEnvoiStatus(editingRow.statutEnvoi)}</div>
                    {editingRow.dateEnvoi && (
                      <div style={{ fontSize: '10.5px', color: '#64748B', marginTop: '2px' }}>
                        {formatInteractionFr(editingRow.dateEnvoi)}
                      </div>
                    )}
                  </div>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Engagement</div>
                    <div style={{ fontSize: '13px', fontWeight: 900, color: editingRow.nbClics > 0 ? '#166534' : '#64748B', marginTop: '3px' }}>
                      {editingRow.nbClics > 0 ? `${editingRow.nbClics} clic${editingRow.nbClics > 1 ? 's' : ''}` : 'Aucun clic'}
                    </div>
                    {editingRow.dateDerniereInteraction && (
                      <div style={{ fontSize: '10.5px', color: '#64748B', marginTop: '2px' }}>
                        {formatInteractionFr(editingRow.dateDerniereInteraction)}
                      </div>
                    )}
                  </div>
                  {editingRow.dernierLienClique && (
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      <a
                        href={editingRow.dernierLienClique}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 10px', borderRadius: '8px', backgroundColor: '#EBF6FC', color: '#0369A1', fontSize: '11.5px', fontWeight: 800, textDecoration: 'none' }}
                      >
                        <Link2 size={12} />
                        <span>Voir le lien cliqué</span>
                      </a>
                    </div>
                  )}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>Interlocuteur</label>
                  <input type="text" value={editInterlocuteur} onChange={(e) => setEditInterlocuteur(e.target.value)} style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }} />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>Adresse e-mail</label>
                  <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }} />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>Template Brevo attribué à ce contact</label>
                  <FacilitySelect
                    value={editTemplateId}
                    options={[
                      { value: '', label: 'Par défaut (celui sélectionné en haut)' },
                      ...liveTemplateOptions,
                    ]}
                    onChange={(val) => setEditTemplateId(val)}
                    searchable
                    minWidth="100%"
                  />
                </div>

                {editingRow.optOut && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      backgroundColor: '#FEF2F2',
                      border: '1px solid #FECACA',
                      color: '#B91C1C',
                      fontSize: '12px',
                      fontWeight: 700,
                    }}
                  >
                    <Ban size={15} style={{ flexShrink: 0 }} />
                    <span>Contact désinscrit automatiquement via Brevo — les envois sont bloqués.</span>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    {editingRow.email && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = editingRow;
                          setEditingRow(null);
                          setHistoryContactRow(target);
                        }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #B7D8EA', backgroundColor: '#EBF6FC', color: '#0B2D48', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                      >
                        <Clock size={11} color="#0097D7" />
                        <span>Historique Brevo</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openMondayCard(editingRow.id)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', color: '#475569', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      <span>Fiche Monday</span>
                      <ExternalLink size={11} />
                    </button>
                  </div>

                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <button type="button" onClick={() => setEditingRow(null)} style={{ height: '36px', padding: '0 14px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                      Annuler
                    </button>
                    <button type="submit" disabled={savingEdit} style={{ height: '36px', padding: '0 16px', borderRadius: '9px', border: 'none', backgroundColor: '#1B4565', color: '#FFFFFF', fontSize: '12px', fontWeight: 800, cursor: savingEdit ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      {savingEdit ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                      <span>Enregistrer</span>
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* MODALE CRÉATION NOUVEAU CONTACT */}
      {showCreateModal && (
        <div
          onClick={() => setShowCreateModal(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(3px)', zIndex: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateContact}
            style={{ width: '100%', maxWidth: '450px', backgroundColor: '#FFFFFF', borderRadius: '18px', boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)', overflow: 'visible' }}
          >
            <div style={{ padding: '16px 20px', backgroundColor: '#1B4565', color: '#FFFFFF', borderRadius: '18px 18px 0 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 900 }}>
                <Plus size={16} color="#F7AC37" />
                <span>Ajouter un contact</span>
              </div>
              <button type="button" onClick={() => setShowCreateModal(false)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Nom / Interlocuteur *
                </label>
                <input
                  type="text"
                  required
                  value={newContactName}
                  onChange={(e) => setNewContactName(e.target.value)}
                  placeholder="Ex : Marie Dupont"
                  style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Adresse e-mail *
                </label>
                <input
                  type="email"
                  required
                  value={newContactEmail}
                  onChange={(e) => setNewContactEmail(e.target.value)}
                  placeholder="marie.dupont@entreprise.fr"
                  style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '9px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Template Brevo à attribuer
                </label>
                <FacilitySelect
                  value={newContactTemplateId}
                  options={[
                    { value: '', label: 'Par défaut (celui sélectionné en haut)' },
                    ...liveTemplateOptions,
                  ]}
                  onChange={(val) => setNewContactTemplateId(val)}
                  searchable
                  minWidth="100%"
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 700, color: '#1B4565', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={newContactSendNow}
                  onChange={(e) => setNewContactSendNow(e.target.checked)}
                />
                <span>Envoyer l’e-mail immédiatement après la création</span>
              </label>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  style={{ height: '36px', padding: '0 14px', borderRadius: '9px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={creatingContact}
                  style={{ height: '36px', padding: '0 16px', borderRadius: '9px', border: 'none', backgroundColor: '#1B4565', color: '#FFFFFF', fontSize: '12px', fontWeight: 800, cursor: creatingContact ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  {creatingContact ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  <span>{newContactSendNow ? 'Ajouter et envoyer' : 'Ajouter le contact'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* TOASTER FLOTTANT BAS-DROITE (RESPONSIVE PC & MOBILE) */}
      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '16px',
            left: 'auto',
            zIndex: 420,
            maxWidth: 'min(380px, calc(100vw - 32px))',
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
            border: toast.type === 'ok' ? '1px solid rgba(57, 169, 220, 0.45)' : '1px solid rgba(254, 202, 202, 0.4)',
          }}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 size={16} color="#4ADE80" style={{ flexShrink: 0 }} />
          ) : (
            <AlertCircle size={16} color="#FCA5A5" style={{ flexShrink: 0 }} />
          )}
          <span style={{ flex: 1, lineHeight: 1.35 }}>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ border: 'none', background: 'transparent', color: 'rgba(255,255,255,0.75)', cursor: 'pointer', padding: '2px', display: 'inline-flex' }}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {/* Fiche Contact & Historique façon Brevo (depuis Contacts & Envois) */}
      {historyContactRow && (
        <BrevoContactHistoryModal
          contact={{
            itemId: historyContactRow.id,
            companyName: historyContactRow.name,
            interlocuteur: historyContactRow.interlocuteur,
            email: historyContactRow.email,
            optOut: historyContactRow.optOut,
            isHot: historyContactRow.nbClics > 0,
            tags: [],
          }}
          onClose={() => setHistoryContactRow(null)}
          onOpenMonday={(itemId) => {
            try {
              monday.execute('openItemCard', { itemId: Number(itemId) });
            } catch {
              window.open(`https://groupefacility.monday.com/boards/${BREVO_BOARD_ID}/pulses/${itemId}`, '_blank');
            }
          }}
          onSaveOnboardingParams={async (onboardingParams) => {
            await upsertContactsMetaRemote([
              {
                itemId: historyContactRow.id,
                boardId: String(BREVO_BOARD_ID),
                onboardingParams,
              },
            ]);
            setToast({ type: 'ok', text: 'Infos Email n° 1 enregistrées pour ce contact !' });
          }}
        />
      )}
      <BrevoEmailPreviewModal
        templateId={previewTemplateId}
        contextLabel="Contacts & Envois"
        onClose={() => setPreviewTemplateId(null)}
      />
      <WhatsAppSendModal
        open={waModalState.open}
        onClose={() => setWaModalState((prev) => ({ ...prev, open: false }))}
        initialPhone={waModalState.phone}
        initialRecipientName={waModalState.recipientName}
        initialMessage={waModalState.message}
        onSent={(res) => {
          setToast({
            type: 'ok',
            text: res.dryRun
              ? `Simulation WhatsApp DRY_RUN réussie (${res.messageId}).`
              : `Message WhatsApp envoyé vers +${res.to} !`,
          });
        }}
      />
    </div>
  );
}
