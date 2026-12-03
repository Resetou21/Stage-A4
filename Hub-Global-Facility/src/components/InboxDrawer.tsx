import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  Bell,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ExternalLink,
  Info,
  ListChecks,
  ListFilter,
  Loader2,
  MessageSquareReply,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  InboxCategoryKey,
  InboxItem,
  InboxTab,
  InboxUserSettings,
  MondayDirectoryUser,
  fetchMondayUsers,
  formatRelativeDateFr,
  replyToMentionUpdate,
} from '../services/inboxService';
import {
  MentionPickerPopover,
  MentionedChipsBar,
  applyMentionToValue,
  getMentionCandidates,
  removeMentionFromValue,
} from './MentionPickerPopover';
import { UserHubPermissions } from '../services/permissionsService';

interface InboxDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  monday: any;
  items: InboxItem[];
  loading: boolean;
  settings: InboxUserSettings;
  permissions: UserHubPermissions;
  isAdmin: boolean;
  onUpdateSettings: (next: InboxUserSettings) => void;
  onRefresh: () => void;
  onNavigateView: (view: string, section?: string) => void;
  onOpenRoadmap: () => void;
}

const AVATAR_COLORS = [
  { bg: '#E0F2FE', fg: '#0369A1' },
  { bg: '#FCE7F3', fg: '#BE185D' },
  { bg: '#EDE9FE', fg: '#6D28D9' },
  { bg: '#FEF3C7', fg: '#B45309' },
  { bg: '#DCFCE7', fg: '#15803D' },
  { bg: '#FFEDD5', fg: '#C2410C' },
];

function getInitials(name?: string): string {
  const parts = (name || 'GF').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getAvatarColor(name?: string) {
  let hash = 0;
  const s = name || '';
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function highlightMentions(text: string): React.ReactNode {
  const parts = text.split(/(@[A-Za-zÀ-ÿ0-9._-]+(?:\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ-]+)?)/g);
  return parts.map((part, idx) =>
    part.startsWith('@') && part.length > 2 ? (
      <span
        key={idx}
        style={{
          backgroundColor: '#EBF6FC',
          color: '#1B4565',
          fontWeight: 700,
          padding: '0 4px',
          borderRadius: '4px',
        }}
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function PennylaneEmptyIllustration() {
  return (
    <svg width="142" height="122" viewBox="0 0 142 122" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="71" cy="70" r="44" fill="#E6F9F1" />
      <circle cx="96" cy="40" r="10" fill="#B7EBD2" />
      <path d="M40 94L55 56L84 78L40 94Z" fill="#FFFFFF" stroke="#1B4565" strokeWidth="2.4" strokeLinejoin="round" />
      <ellipse cx="69.5" cy="67" rx="18" ry="7.5" transform="rotate(37 69.5 67)" fill="#FFFFFF" stroke="#1B4565" strokeWidth="2.4" />
      <path d="M48 74L68 85" stroke="#1B4565" strokeWidth="2" strokeLinecap="round" />
      <path d="M53 63L74 75" stroke="#39A9DC" strokeWidth="2" strokeLinecap="round" />
      <path d="M84 44C88 35 95 31 102 32" stroke="#1B4565" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M77 38C76 29 80 22 86 18" stroke="#00C875" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M92 56C99 54 106 56 111 61" stroke="#F7AC37" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="64" y="22" width="6" height="6" rx="1.5" transform="rotate(20 64 22)" fill="#39A9DC" />
      <circle cx="105" cy="46" r="3.5" fill="#D66927" />
      <circle cx="52" cy="40" r="3" fill="#F7AC37" />
      <rect x="93" y="22" width="5" height="5" rx="1.5" transform="rotate(-18 93 22)" fill="#1B4565" />
    </svg>
  );
}

function ToggleSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      style={{
        width: '38px',
        height: '22px',
        borderRadius: '999px',
        border: 'none',
        backgroundColor: checked ? '#1B4565' : '#CBD5E1',
        padding: '2px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: checked ? 'flex-end' : 'flex-start',
        cursor: 'pointer',
        transition: 'background-color 0.15s ease',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          width: '18px',
          height: '18px',
          borderRadius: '50%',
          backgroundColor: '#FFFFFF',
          boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
        }}
      />
    </button>
  );
}

export default function InboxDrawer({
  isOpen,
  onClose,
  monday,
  items,
  loading,
  settings,
  permissions,
  isAdmin,
  onUpdateSettings,
  onRefresh,
  onNavigateView,
  onOpenRoadmap,
}: InboxDrawerProps) {
  const [activeTab, setActiveTab] = useState<InboxTab>('todo');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [mentionScope, setMentionScope] = useState<'direct' | 'all'>('direct');
  const [todoAuthorFilter, setTodoAuthorFilter] = useState<string>('all');
  const [authorDropdownOpen, setAuthorDropdownOpen] = useState(false);
  const [authorSearch, setAuthorSearch] = useState('');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);

  // Réponse inline aux @mentions + auto-complétion @Collaborateur + accordéons d'alertes
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyMentionIdx, setReplyMentionIdx] = useState(0);
  const [sendingReply, setSendingReply] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<Record<string, string>>({});
  const [expandedAlertIds, setExpandedAlertIds] = useState<Record<string, boolean>>({});
  const [directoryUsers, setDirectoryUsers] = useState<MondayDirectoryUser[]>([]);

  const moreMenuRef = useRef<HTMLDivElement>(null);
  const authorMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!authorDropdownOpen) return;
    const onClickOut = (e: MouseEvent) => {
      if (authorMenuRef.current && !authorMenuRef.current.contains(e.target as Node)) {
        setAuthorDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOut);
    return () => document.removeEventListener('mousedown', onClickOut);
  }, [authorDropdownOpen]);

  useEffect(() => {
    if (!isOpen) return;
    fetchMondayUsers(monday).then(setDirectoryUsers).catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, monday]);

  useEffect(() => {
    if (!showMoreMenu) return;
    const onClickOut = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', onClickOut);
    return () => document.removeEventListener('mousedown', onClickOut);
  }, [showMoreMenu]);

  const readSet = useMemo(() => new Set(settings.readIds || []), [settings.readIds]);

  // Filtrer les items selon les préférences utilisateur (roue crantée ⚙️)
  const enabledItems = useMemo(() => {
    return items.filter((it) => {
      if (it.tab === 'todo' && !settings.enableTodo) return false;
      if (it.tab === 'mentions' && !settings.enableMentions) return false;
      if (it.tab === 'alerts' && !settings.enableAlerts) return false;
      if (it.tab === 'news' && !settings.enableNews) return false;
      if (settings.hubFilters && settings.hubFilters[it.category] === false) return false;
      return true;
    });
  }, [items, settings]);

  // Compteurs non-lus par onglet (sur @mentions, on compte uniquement les @mentions directes dans la pastille rouge !)
  const unreadCounts = useMemo(() => {
    const counts: Record<InboxTab, number> = { todo: 0, mentions: 0, alerts: 0, news: 0 };
    for (const it of enabledItems) {
      if (readSet.has(it.id)) continue;
      if (it.tab === 'mentions' && !it.isDirectMention) continue;
      counts[it.tab]++;
    }
    return counts;
  }, [enabledItems, readSet]);

  const directMentionsCount = useMemo(
    () => enabledItems.filter((it) => it.tab === 'mentions' && it.isDirectMention).length,
    [enabledItems]
  );
  const allMentionsCount = useMemo(
    () => enabledItems.filter((it) => it.tab === 'mentions').length,
    [enabledItems]
  );

  const todoAuthorOptions = useMemo(() => {
    const counts = new Map<string, number>();
    let total = 0;
    for (const it of enabledItems) {
      if (it.tab !== 'todo') continue;
      if (onlyUnread && readSet.has(it.id)) continue;
      total++;
      const key = (it.author || '').trim() || '__none__';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const list = Array.from(counts.entries())
      .map(([key, count]) => ({
        key,
        label: key === '__none__' ? 'Autres' : key,
        count,
      }))
      .sort((a, b) => {
        if (a.key === '__none__') return 1;
        if (b.key === '__none__') return -1;
        return b.count - a.count || a.label.localeCompare(b.label, 'fr');
      });
    return { total, list };
  }, [enabledItems, onlyUnread, readSet]);

  const visibleTabItems = useMemo(() => {
    return enabledItems.filter((it) => {
      if (it.tab !== activeTab) return false;
      if (activeTab === 'mentions' && mentionScope === 'direct' && !it.isDirectMention) return false;
      if (activeTab === 'todo' && todoAuthorFilter !== 'all') {
        const key = (it.author || '').trim() || '__none__';
        if (key !== todoAuthorFilter) return false;
      }
      if (onlyUnread && readSet.has(it.id)) return false;
      return true;
    });
  }, [enabledItems, activeTab, mentionScope, todoAuthorFilter, onlyUnread, readSet]);

  const totalTabItemsIncludingRead = useMemo(() => {
    return enabledItems.filter((it) => {
      if (it.tab !== activeTab) return false;
      if (activeTab === 'mentions' && mentionScope === 'direct' && !it.isDirectMention) return false;
      return true;
    }).length;
  }, [enabledItems, activeTab, mentionScope]);

  const markRead = (id: string, isRead = true) => {
    const next = new Set(settings.readIds);
    if (isRead) next.add(id);
    else next.delete(id);
    onUpdateSettings({ ...settings, readIds: Array.from(next) });
  };

  const markAllRead = (scope: 'tab' | 'all') => {
    const next = new Set(settings.readIds);
    enabledItems.forEach((it) => {
      if (scope === 'all' || it.tab === activeTab) next.add(it.id);
    });
    onUpdateSettings({ ...settings, readIds: Array.from(next) });
    setShowMoreMenu(false);
  };

  const resetAllUnread = () => {
    onUpdateSettings({ ...settings, readIds: [] });
    setShowMoreMenu(false);
  };

  const openMondayItem = (item: InboxItem) => {
    if (!item.mondayItemId) return;
    try {
      monday.execute('openItemCard', { itemId: Number(item.mondayItemId) });
    } catch {
      const url = item.mondayBoardId
        ? `https://groupefacility.monday.com/boards/${item.mondayBoardId}/pulses/${item.mondayItemId}`
        : `https://groupefacility.monday.com/pulses/${item.mondayItemId}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleItemClick = (item: InboxItem) => {
    markRead(item.id, true);
    if (item.tab === 'mentions') {
      if (item.targetView === 'roadmap') {
        onClose();
        onOpenRoadmap();
        return;
      }
      openMondayItem(item);
      return;
    }
    if (item.targetView === 'roadmap') {
      onClose();
      onOpenRoadmap();
      return;
    }
    if (item.targetView) {
      onClose();
      onNavigateView(item.targetView, item.targetSection);
      return;
    }
    if (item.mondayItemId) {
      openMondayItem(item);
    }
  };

  const handleSendReply = async (item: InboxItem) => {
    if (!item.mondayUpdateId || !replyText.trim()) return;
    setSendingReply(true);
    try {
      await replyToMentionUpdate(monday, item.mondayUpdateId, item.mondayItemId || '', replyText, directoryUsers);
      markRead(item.id, true);
      setReplyFeedback((prev) => ({ ...prev, [item.id]: 'Réponse publiée sur Monday ✓' }));
      setReplyText('');
      setReplyOpenId(null);
    } catch (err: any) {
      setReplyFeedback((prev) => ({
        ...prev,
        [item.id]: err?.message || 'Erreur lors de l’envoi.',
      }));
    } finally {
      setSendingReply(false);
    }
  };

  const replyMentionSuggestions = useMemo(
    () => getMentionCandidates(replyText, directoryUsers, 6),
    [replyText, directoryUsers]
  );

  const insertReplyMention = (u: MondayDirectoryUser) => {
    setReplyText((prev) => applyMentionToValue(prev, u));
    setReplyMentionIdx(0);
  };

  if (!isOpen) return null;

  const tabs: Array<{ key: InboxTab; label: string; badge: number }> = [
    { key: 'todo', label: 'À faire', badge: unreadCounts.todo },
    { key: 'mentions', label: '@ Mentions', badge: unreadCounts.mentions },
    { key: 'alerts', label: 'Alertes', badge: unreadCounts.alerts },
    { key: 'news', label: 'Nouveautés', badge: unreadCounts.news },
  ];

  const availableHubPrefs: Array<{ key: InboxCategoryKey; label: string; desc: string }> = [
    ...(permissions.secteurs
      ? [{ key: 'secteurs' as InboxCategoryKey, label: 'R. Secteur & Animatrices', desc: 'Fin de contrat J-15, contrôles qualité, 11 mois, inventaires, stocks & avenants' }]
      : []),
    ...(permissions.qhse || isAdmin
      ? [{ key: 'qhse' as InboxCategoryKey, label: 'QHSE & Sécurité', desc: 'Enquêtes AT, arrêts > 30 j, PA QSE & sous-tâches, PDP > 400 H, trousses' }]
      : []),
    ...(permissions.atelier
      ? [{ key: 'atelier' as InboxCategoryKey, label: 'Matériels & Atelier (ERP)', desc: 'Machines en panne / réparation & maintenances préventives du mois' }]
      : []),
    ...(permissions.direction
      ? [{ key: 'direction' as InboxCategoryKey, label: 'Véhicules & Géolocalisation', desc: 'Alertes géolocalisation (hors horaires, week-end) de la dernière semaine' }]
      : []),
    { key: 'roadmap', label: 'Boîte à Idées & Évolutions', desc: 'Demandes ouvertes / bloquées et nouveautés livrées sur vos Hubs' },
    { key: 'news', label: 'Actualités Entreprise', desc: 'Publications du journal interne Groupe Facility' },
  ];

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.34)',
        backdropFilter: 'blur(2px)',
        zIndex: 290,
        display: 'flex',
        justifyContent: 'flex-end',
      }}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '472px',
          maxWidth: '100vw',
          height: '100vh',
          backgroundColor: '#FFFFFF',
          boxShadow: '-12px 0 42px rgba(15, 23, 42, 0.16)',
          display: 'flex',
          flexDirection: 'column',
          animation: 'inboxSlideIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <style>{`
          @keyframes inboxSlideIn {
            from { transform: translateX(36px); opacity: 0.6; }
            to { transform: translateX(0); opacity: 1; }
          }
        `}</style>

        {/* HEADER STYLE PENNYLANE */}
        <div
          style={{
            padding: '18px 22px 12px 22px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {showPrefs && (
              <button
                type="button"
                onClick={() => setShowPrefs(false)}
                title="Retour à la boîte de réception"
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
                <ChevronLeft size={16} />
              </button>
            )}
            <h2
              style={{
                margin: 0,
                fontFamily: "'Ruda', sans-serif",
                fontSize: '20px',
                fontWeight: 900,
                color: '#0F172A',
                letterSpacing: '-0.3px',
              }}
            >
              {showPrefs ? 'Préférences notifications' : 'Boîte de réception'}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setShowPrefs((v) => !v)}
              title="Personnaliser mes alertes et notifications"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '9px',
                border: showPrefs ? '1.5px solid #1B4565' : '1px solid transparent',
                backgroundColor: showPrefs ? '#EBF6FC' : 'transparent',
                color: '#1B4565',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Settings size={18} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la boîte de réception"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '9px',
                border: '1.5px solid #1B4565',
                backgroundColor: '#FFFFFF',
                color: '#1B4565',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        {showPrefs ? (
          /* VUE PRÉFÉRENCES (ROUE CRANTÉE ⚙️) */
          <div style={{ flex: 1, overflowY: 'auto', padding: '10px 22px 24px 22px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <p style={{ margin: 0, fontSize: '12.5px', color: '#64748B', lineHeight: 1.5 }}>
              Choisissez les onglets et les Hubs dont vous souhaitez recevoir les alertes. Ces réglages sont personnels et enregistrés automatiquement.
            </p>

            {/* Catégories principales */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Onglets actifs
              </div>
              {[
                { key: 'enableTodo' as const, label: 'À faire', desc: 'Actions et tâches qui vous concernent directement', icon: ListChecks },
                { key: 'enableMentions' as const, label: '@ Mentions', desc: 'Quand un collègue vous mentionne dans un fil Monday', icon: AtSign },
                { key: 'enableAlerts' as const, label: 'Alertes', desc: 'Alertes importantes issues de vos Hubs autorisés', icon: AlertTriangle },
                { key: 'enableNews' as const, label: 'Nouveautés', desc: 'Actualités entreprise et évolutions livrées sur vos Hubs', icon: Sparkles },
              ].map((row) => {
                const Icon = row.icon;
                return (
                  <div
                    key={row.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      padding: '11px 13px',
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      backgroundColor: '#F8FAFC',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                      <Icon size={16} color="#1B4565" style={{ marginTop: '2px', flexShrink: 0 }} />
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{row.label}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748B' }}>{row.desc}</div>
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={settings[row.key]}
                      onChange={(val) => onUpdateSettings({ ...settings, [row.key]: val })}
                    />
                  </div>
                );
              })}
            </div>

            {/* Sources par Hub autorisé */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Filtrer par Hub autorisé
              </div>
              {availableHubPrefs.map((h) => (
                <div
                  key={h.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '10px 13px',
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    backgroundColor: '#FFFFFF',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#0F172A' }}>{h.label}</div>
                    <div style={{ fontSize: '11px', color: '#64748B' }}>{h.desc}</div>
                  </div>
                  <ToggleSwitch
                    checked={settings.hubFilters[h.key] !== false}
                    onChange={(val) =>
                      onUpdateSettings({
                        ...settings,
                        hubFilters: { ...settings.hubFilters, [h.key]: val },
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* BARRE FILTRE NON LUES & PLUS D'ACTIONS */}
            <div
              style={{
                padding: '4px 22px 14px 22px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setOnlyUnread((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: onlyUnread ? '1.5px solid #1B4565' : '1px solid #CBD5E1',
                  backgroundColor: onlyUnread ? '#EBF6FC' : '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <ListFilter size={14} color="#1B4565" />
                <span>{onlyUnread ? 'Non lues uniquement' : 'Non lues & lues'}</span>
              </button>

              <div ref={moreMenuRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setShowMoreMenu((v) => !v)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '6px 8px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: showMoreMenu ? '#F1F5F9' : 'transparent',
                    color: '#1B4565',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <span>Plus d’actions</span>
                  <ChevronDown size={14} />
                </button>

                {showMoreMenu && (
                  <div
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: 'calc(100% + 4px)',
                      minWidth: '215px',
                      backgroundColor: '#FFFFFF',
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      boxShadow: '0 14px 34px rgba(15, 23, 42, 0.16)',
                      padding: '5px',
                      zIndex: 20,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => markAllRead('tab')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: '#0F172A',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <Check size={14} color="#1B4565" />
                      <span>Marquer cet onglet comme lu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => markAllRead('all')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: '#0F172A',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <CheckCheck size={14} color="#10B981" />
                      <span>Tout marquer comme lu</span>
                    </button>
                    <button
                      type="button"
                      onClick={resetAllUnread}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: '#64748B',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <Bell size={14} />
                      <span>Réinitialiser les lues</span>
                    </button>
                    <div style={{ height: '1px', backgroundColor: '#F1F5F9', margin: '3px 0' }} />
                    <button
                      type="button"
                      onClick={() => {
                        setShowMoreMenu(false);
                        onRefresh();
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <RefreshCw size={14} />
                      <span>Actualiser maintenant</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* 4 ONGLETS HORIZONTAUX FAÇON PENNYLANE */}
            <div
              style={{
                display: 'flex',
                alignItems: 'stretch',
                borderBottom: '1px solid #E2E8F0',
                padding: '0 10px',
                flexShrink: 0,
              }}
            >
              {tabs.map((t) => {
                const isActive = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setActiveTab(t.key)}
                    style={{
                      flex: 1,
                      padding: '10px 4px 12px 4px',
                      border: 'none',
                      borderBottom: isActive ? '2.5px solid #1B4565' : '2.5px solid transparent',
                      backgroundColor: 'transparent',
                      color: isActive ? '#0F172A' : '#64748B',
                      fontSize: '12px',
                      fontWeight: isActive ? 800 : 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                      whiteSpace: 'nowrap',
                      transition: 'color 0.15s ease',
                    }}
                  >
                    <span>{t.label}</span>
                    {t.badge > 0 && (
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
                        {t.badge > 99 ? '99+' : t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Filtre compact 1 ligne « Demandé par... » avec recherche sur l'onglet À faire */}
            {activeTab === 'todo' && todoAuthorOptions.list.length > 1 && (() => {
              const selectedOpt = todoAuthorOptions.list.find((o) => o.key === todoAuthorFilter);
              const qNorm = authorSearch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
              const filteredOpts = todoAuthorOptions.list.filter((o) => {
                if (!qNorm) return true;
                return o.label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(qNorm);
              });
              const isFiltered = Boolean(selectedOpt);
              return (
                <div
                  ref={authorMenuRef}
                  style={{
                    padding: '9px 18px 8px 18px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexShrink: 0,
                    borderBottom: '1px solid #F1F5F9',
                    position: 'relative',
                  }}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthorDropdownOpen((v) => !v);
                        setAuthorSearch('');
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '5px 11px',
                        borderRadius: '999px',
                        border: isFiltered ? '1.5px solid #1B4565' : '1px solid #CBD5E1',
                        backgroundColor: isFiltered ? '#1B4565' : '#FFFFFF',
                        color: isFiltered ? '#FFFFFF' : '#1E293B',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        maxWidth: '300px',
                      }}
                    >
                      <Users size={13} color={isFiltered ? '#93C5FD' : '#39A9DC'} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {isFiltered
                          ? `${selectedOpt!.label} (${selectedOpt!.count})`
                          : `Demandé par : Tous (${todoAuthorOptions.total})`}
                      </span>
                      <ChevronDown size={13} style={{ flexShrink: 0, opacity: 0.85 }} />
                    </button>

                    {isFiltered && (
                      <button
                        type="button"
                        onClick={() => {
                          setTodoAuthorFilter('all');
                          setAuthorDropdownOpen(false);
                        }}
                        title="Afficher toutes les demandes"
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          border: '1px solid #CBD5E1',
                          backgroundColor: '#F8FAFC',
                          color: '#475569',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {visibleTabItems.length} tâche{visibleTabItems.length > 1 ? 's' : ''}
                  </span>

                  {authorDropdownOpen && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 2px)',
                        left: '18px',
                        width: '300px',
                        maxWidth: 'calc(100% - 36px)',
                        backgroundColor: '#FFFFFF',
                        borderRadius: '12px',
                        border: '1px solid #CFE3F0',
                        boxShadow: '0 14px 34px rgba(15, 23, 42, 0.16)',
                        overflow: 'hidden',
                        zIndex: 45,
                      }}
                    >
                      <div style={{ padding: '8px', borderBottom: '1px solid #F1F5F9', position: 'relative' }}>
                        <Search
                          size={13}
                          color="#64748B"
                          style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                        />
                        <input
                          type="text"
                          autoFocus
                          value={authorSearch}
                          onChange={(e) => setAuthorSearch(e.target.value)}
                          placeholder="Rechercher un demandeur..."
                          style={{
                            width: '100%',
                            height: '32px',
                            paddingLeft: '28px',
                            paddingRight: '10px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            fontSize: '12px',
                            outline: 'none',
                            boxSizing: 'border-box',
                          }}
                        />
                      </div>

                      <div style={{ maxHeight: '240px', overflowY: 'auto', padding: '5px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        {!qNorm && (
                          <button
                            type="button"
                            onClick={() => {
                              setTodoAuthorFilter('all');
                              setAuthorDropdownOpen(false);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '7px 9px',
                              borderRadius: '8px',
                              border: 'none',
                              backgroundColor: todoAuthorFilter === 'all' ? '#EBF6FC' : 'transparent',
                              color: '#0F172A',
                              fontSize: '12px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <span>Tous les demandeurs</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#64748B', fontSize: '11px' }}>
                              <span>{todoAuthorOptions.total}</span>
                              {todoAuthorFilter === 'all' && <Check size={13} color="#0284C7" strokeWidth={3} />}
                            </span>
                          </button>
                        )}

                        {filteredOpts.length === 0 ? (
                          <div style={{ padding: '12px', fontSize: '11.5px', color: '#64748B', textAlign: 'center' }}>
                            Aucun résultat
                          </div>
                        ) : (
                          filteredOpts.map((opt) => {
                            const isActive = todoAuthorFilter === opt.key;
                            const tone = opt.key === '__none__' ? { bg: '#F1F5F9', fg: '#475569' } : getAvatarColor(opt.label);
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => {
                                  setTodoAuthorFilter(opt.key);
                                  setAuthorDropdownOpen(false);
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  padding: '6px 9px',
                                  borderRadius: '8px',
                                  border: 'none',
                                  backgroundColor: isActive ? '#EBF6FC' : 'transparent',
                                  color: '#0F172A',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                <span
                                  style={{
                                    width: '22px',
                                    height: '22px',
                                    borderRadius: '50%',
                                    backgroundColor: tone.bg,
                                    color: tone.fg,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontSize: '9.5px',
                                    fontWeight: 800,
                                    flexShrink: 0,
                                  }}
                                >
                                  {opt.key === '__none__' ? '?' : getInitials(opt.label)}
                                </span>
                                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {opt.label}
                                </span>
                                <span style={{ fontSize: '11px', fontWeight: 800, color: '#64748B' }}>
                                  {opt.count}
                                </span>
                                {isActive && <Check size={13} color="#0284C7" strokeWidth={3} />}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Sous-filtre optionnel sur @ Mentions */}
            {activeTab === 'mentions' && (
              <div
                style={{
                  padding: '10px 22px 6px 22px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  flexShrink: 0,
                }}
              >
                <button
                  type="button"
                  onClick={() => setMentionScope('direct')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '999px',
                    border: mentionScope === 'direct' ? '1px solid #1B4565' : '1px solid #E2E8F0',
                    backgroundColor: mentionScope === 'direct' ? '#1B4565' : '#F8FAFC',
                    color: mentionScope === 'direct' ? '#FFFFFF' : '#475569',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Mes @mentions ({directMentionsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setMentionScope('all')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '999px',
                    border: mentionScope === 'all' ? '1px solid #1B4565' : '1px solid #E2E8F0',
                    backgroundColor: mentionScope === 'all' ? '#1B4565' : '#F8FAFC',
                    color: mentionScope === 'all' ? '#FFFFFF' : '#475569',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Discussions équipe ({allMentionsCount})
                </button>
              </div>
            )}

            {/* LISTE DES NOTIFICATIONS */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px 24px 16px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {loading && items.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', color: '#64748B', padding: '48px 16px' }}>
                  <Loader2 size={24} className="animate-spin" color="#39A9DC" />
                  <span style={{ fontSize: '12.5px', fontWeight: 700 }}>Synchronisation de votre boîte de réception…</span>
                </div>
              ) : visibleTabItems.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '48px 20px', gap: '10px' }}>
                  <PennylaneEmptyIllustration />
                  <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                    Vous êtes à jour !
                  </div>
                  <p style={{ margin: 0, fontSize: '12.5px', color: '#64748B', maxWidth: '280px', lineHeight: 1.5 }}>
                    {onlyUnread && totalTabItemsIncludingRead > 0
                      ? `Aucune notification non lue ici (${totalTabItemsIncludingRead} déjà lue${totalTabItemsIncludingRead > 1 ? 's' : ''}).`
                      : activeTab === 'mentions' && mentionScope === 'direct' && allMentionsCount > 0
                        ? 'Aucune nouvelle @mention personnelle pour le moment.'
                        : 'Rien à signaler dans cet onglet pour le moment.'}
                  </p>
                  {onlyUnread && totalTabItemsIncludingRead > 0 && (
                    <button
                      type="button"
                      onClick={() => setOnlyUnread(false)}
                      style={{
                        marginTop: '6px',
                        padding: '6px 13px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        backgroundColor: '#FFFFFF',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Afficher aussi les lues
                    </button>
                  )}
                </div>
              ) : (
                visibleTabItems.map((item) => {
                  const isRead = readSet.has(item.id);
                  const av = getAvatarColor(item.author || item.hubLabel);
                  const sevDotColor =
                    item.severity === 'critical'
                      ? '#DC2626'
                      : item.severity === 'warning'
                        ? '#D66927'
                        : item.severity === 'success'
                          ? '#10B981'
                          : '#0097D7';

                  const hasDetails = Array.isArray(item.details) && item.details.length > 0;
                  const isDetailsOpen = Boolean(expandedAlertIds[item.id]);

                  return (
                    <div
                      key={item.id}
                      style={{
                        borderRadius: '13px',
                        border: isRead ? '1px solid #E2E8F0' : '1px solid #B7D8EA',
                        borderLeft: hasDetails ? `4px solid ${sevDotColor}` : undefined,
                        backgroundColor: isRead ? '#FFFFFF' : '#F6FBFE',
                        padding: '12px 13px',
                        transition: 'border-color 0.15s ease, background-color 0.15s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div
                        onClick={() => {
                          if (hasDetails) {
                            setExpandedAlertIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                            if (!isRead) markRead(item.id, true);
                          } else {
                            handleItemClick(item);
                          }
                        }}
                        style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer' }}
                      >
                        {/* Avatar ou icône */}
                        {item.tab === 'mentions' ? (
                          <div
                            style={{
                              width: '34px',
                              height: '34px',
                              borderRadius: '50%',
                              backgroundColor: av.bg,
                              color: av.fg,
                              fontSize: '11.5px',
                              fontWeight: 900,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              position: 'relative',
                            }}
                          >
                            {getInitials(item.author)}
                            {!isRead && (
                              <span
                                style={{
                                  position: 'absolute',
                                  top: '-1px',
                                  right: '-1px',
                                  width: '9px',
                                  height: '9px',
                                  borderRadius: '50%',
                                  backgroundColor: '#DC2626',
                                  border: '2px solid #FFFFFF',
                                }}
                              />
                            )}
                          </div>
                        ) : (
                          <div
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '10px',
                              backgroundColor: `${sevDotColor}18`,
                              color: sevDotColor,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              position: 'relative',
                            }}
                          >
                            {item.severity === 'critical' || item.severity === 'warning' ? (
                              <AlertTriangle size={15} />
                            ) : item.tab === 'news' ? (
                              <Sparkles size={15} />
                            ) : (
                              <Info size={15} />
                            )}
                            {!isRead && (
                              <span
                                style={{
                                  position: 'absolute',
                                  top: '-2px',
                                  right: '-2px',
                                  width: '8px',
                                  height: '8px',
                                  borderRadius: '50%',
                                  backgroundColor: sevDotColor,
                                  border: '1.5px solid #FFFFFF',
                                }}
                              />
                            )}
                          </div>
                        )}

                        {/* Contenu principal */}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '3px' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 7px',
                                borderRadius: '6px',
                                backgroundColor: '#EBF6FC',
                                color: '#1B4565',
                                fontSize: '10px',
                                fontWeight: 800,
                                maxWidth: '210px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {item.hubLabel}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              {typeof item.count === 'number' && item.count > 0 && (
                                <span
                                  style={{
                                    minWidth: '22px',
                                    height: '20px',
                                    padding: '0 7px',
                                    borderRadius: '999px',
                                    backgroundColor: `${sevDotColor}18`,
                                    color: sevDotColor,
                                    fontSize: '11px',
                                    fontWeight: 900,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  {item.count}
                                </span>
                              )}
                              {hasDetails && (
                                <span style={{ color: '#64748B', display: 'inline-flex', alignItems: 'center' }}>
                                  {isDetailsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                                </span>
                              )}
                              {item.createdAt && !hasDetails && (
                                <span style={{ fontSize: '10.5px', color: '#94A3B8', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                  {formatRelativeDateFr(item.createdAt)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div
                            style={{
                              fontSize: '12.5px',
                              fontWeight: isRead ? 700 : 800,
                              color: '#0F172A',
                              lineHeight: 1.35,
                            }}
                          >
                            {item.title}
                          </div>

                          {item.tab === 'todo' && item.author ? (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '6px',
                                marginTop: '6px',
                              }}
                            >
                              {(() => {
                                const tone = getAvatarColor(item.author);
                                return (
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '5px',
                                      padding: '2px 9px 2px 4px',
                                      borderRadius: '999px',
                                      backgroundColor: tone.bg,
                                      color: tone.fg,
                                      fontSize: '11.5px',
                                      fontWeight: 800,
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: '18px',
                                        height: '18px',
                                        borderRadius: '50%',
                                        backgroundColor: '#FFFFFF',
                                        color: tone.fg,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '9px',
                                        fontWeight: 900,
                                      }}
                                    >
                                      {getInitials(item.author)}
                                    </span>
                                    <span>Demandé par {item.author}</span>
                                  </span>
                                );
                              })()}
                              {item.subtitle && item.subtitle.includes('·') && (
                                <span
                                  style={{
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    color: item.severity === 'critical' ? '#B91C1C' : '#475569',
                                    backgroundColor: item.severity === 'critical' ? '#FEE2E2' : '#F1F5F9',
                                    padding: '2px 8px',
                                    borderRadius: '999px',
                                  }}
                                >
                                  {item.subtitle.split('·').slice(1).join('·').trim()}
                                </span>
                              )}
                            </div>
                          ) : item.subtitle ? (
                            <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '2px', fontWeight: 600 }}>
                              {item.subtitle}
                            </div>
                          ) : null}

                          {item.body && (
                            <div
                              style={{
                                fontSize: '11.5px',
                                color: '#334155',
                                marginTop: '5px',
                                padding: '7px 9px',
                                borderRadius: '8px',
                                backgroundColor: isRead ? '#F8FAFC' : '#FFFFFF',
                                border: '1px solid #E2E8F0',
                                lineHeight: 1.45,
                              }}
                            >
                              {item.tab === 'mentions' ? highlightMentions(item.body) : item.body}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Liste détaillée dépliable (style accordéon Alertes & Rappels) */}
                      {hasDetails && isDetailsOpen && item.details && (
                        <div
                          style={{
                            borderRadius: '10px',
                            border: '1px solid #E2E8F0',
                            backgroundColor: '#FFFFFF',
                            maxHeight: '220px',
                            overflowY: 'auto',
                            display: 'flex',
                            flexDirection: 'column',
                          }}
                        >
                          {item.details.map((det, idx) => (
                            <div
                              key={`${det.id}-${idx}`}
                              onClick={() => {
                                if (det.mondayItemId) {
                                  try {
                                    monday.execute('openItemCard', { itemId: Number(det.mondayItemId) });
                                  } catch {
                                    if (det.mondayBoardId) {
                                      window.open(`https://groupefacility.monday.com/boards/${det.mondayBoardId}/pulses/${det.mondayItemId}`, '_blank', 'noopener,noreferrer');
                                    }
                                  }
                                }
                              }}
                              style={{
                                padding: '8px 10px',
                                borderTop: idx > 0 ? '1px solid #F1F5F9' : 'none',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '8px',
                                cursor: det.mondayItemId ? 'pointer' : 'default',
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {det.title}
                                </div>
                                {det.meta && (
                                  <div style={{ fontSize: '10.5px', color: '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {det.meta}
                                  </div>
                                )}
                              </div>
                              {det.badge && (
                                <span
                                  style={{
                                    padding: '2px 7px',
                                    borderRadius: '6px',
                                    backgroundColor: '#F1F5F9',
                                    color: '#334155',
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    whiteSpace: 'nowrap',
                                    flexShrink: 0,
                                  }}
                                >
                                  {det.badge}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Barre d'actions discrète */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingLeft: hasDetails ? '2px' : '42px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {hasDetails && item.targetView && (
                            <button
                              type="button"
                              onClick={() => handleItemClick(item)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 9px',
                                borderRadius: '6px',
                                border: '1px solid #B7D8EA',
                                backgroundColor: '#EBF6FC',
                                color: '#1B4565',
                                fontSize: '10.5px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              <span>Ouvrir dans le Hub →</span>
                            </button>
                          )}
                          {item.tab === 'mentions' && item.mondayUpdateId && (
                            <button
                              type="button"
                              onClick={() => {
                                setReplyOpenId((cur) => (cur === item.id ? null : item.id));
                                setReplyText('');
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 8px',
                                borderRadius: '6px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
                                color: '#1B4565',
                                fontSize: '10.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <MessageSquareReply size={11} />
                              <span>Répondre</span>
                            </button>
                          )}
                          {item.mondayItemId && (
                            <button
                              type="button"
                              onClick={() => {
                                markRead(item.id, true);
                                openMondayItem(item);
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 8px',
                                borderRadius: '6px',
                                border: '1px solid #E2E8F0',
                                backgroundColor: '#FFFFFF',
                                color: '#475569',
                                fontSize: '10.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <span>Ouvrir</span>
                              <ExternalLink size={10} />
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => markRead(item.id, !isRead)}
                          style={{
                            border: 'none',
                            backgroundColor: 'transparent',
                            color: '#64748B',
                            fontSize: '10.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            padding: '2px 4px',
                          }}
                        >
                          {isRead ? 'Marquer non lu' : 'Marquer lu ✓'}
                        </button>
                      </div>

                      {replyFeedback[item.id] && (
                        <div style={{ paddingLeft: '42px', fontSize: '11px', fontWeight: 700, color: '#0E7042' }}>
                          {replyFeedback[item.id]}
                        </div>
                      )}

                      {/* Zone de réponse inline directe vers Monday avec auto-complétion @Collaborateur */}
                      {replyOpenId === item.id && (
                        <div style={{ paddingLeft: '42px', marginTop: '2px' }}>
                          <div style={{ position: 'relative' }}>
                            <MentionPickerPopover
                              candidates={replyMentionSuggestions}
                              activeIndex={replyMentionIdx}
                              onActiveIndexChange={setReplyMentionIdx}
                              onSelect={insertReplyMention}
                              placement="top"
                              maxWidth="340px"
                            />
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <input
                                type="text"
                                value={replyText}
                                onChange={(e) => {
                                  setReplyText(e.target.value);
                                  setReplyMentionIdx(0);
                                }}
                                onKeyDown={(e) => {
                                  if (replyMentionSuggestions.length > 0) {
                                    if (e.key === 'ArrowDown') {
                                      e.preventDefault();
                                      setReplyMentionIdx((p) => (p + 1) % replyMentionSuggestions.length);
                                      return;
                                    }
                                    if (e.key === 'ArrowUp') {
                                      e.preventDefault();
                                      setReplyMentionIdx((p) => (p - 1 + replyMentionSuggestions.length) % replyMentionSuggestions.length);
                                      return;
                                    }
                                    if (e.key === 'Enter' || e.key === 'Tab') {
                                      e.preventDefault();
                                      const picked = replyMentionSuggestions[Math.min(replyMentionIdx, replyMentionSuggestions.length - 1)];
                                      if (picked) insertReplyMention(picked);
                                      return;
                                    }
                                  }
                                  if (e.key === 'Enter' && replyMentionSuggestions.length === 0) {
                                    e.preventDefault();
                                    void handleSendReply(item);
                                  }
                                }}
                                placeholder="Répondre… (tapez @ pour mentionner)"
                                style={{
                                  flex: 1,
                                  padding: '6px 10px',
                                  borderRadius: '8px',
                                  border: '1.5px solid #39A9DC',
                                  fontSize: '12px',
                                  outline: 'none',
                                }}
                              />
                              <button
                                type="button"
                              disabled={sendingReply || !replyText.trim()}
                              onClick={() => void handleSendReply(item)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '6px 10px',
                                borderRadius: '8px',
                                border: 'none',
                                backgroundColor: '#1B4565',
                                color: '#FFFFFF',
                                fontSize: '11px',
                                fontWeight: 800,
                                cursor: sendingReply ? 'wait' : 'pointer',
                                opacity: !replyText.trim() ? 0.5 : 1,
                              }}
                            >
                                {sendingReply ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                              </button>
                            </div>
                          </div>
                          <MentionedChipsBar
                            text={replyText}
                            users={directoryUsers}
                            onRemove={(u) => setReplyText((prev) => removeMentionFromValue(prev, u))}
                          />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
