import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCheck,
  ChevronDown,
  ExternalLink,
  Eye,
  Info,
  LayoutGrid,
  Loader2,
  MessageSquare,
  MessageSquareReply,
  RefreshCw,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { HubKey } from '../config/hubPermissions';
import {
  InboxItem,
  InboxTab,
  InboxUserSettings,
  MondayDirectoryUser,
  fetchMondayUsers,
  formatRelativeDateFr,
  isInboxItemVisibleForHubs,
  replyToMentionUpdate,
} from '../services/inboxService';
import {
  MentionPickerPopover,
  MentionedChipsBar,
  applyMentionToValue,
  getMentionCandidates,
  removeMentionFromValue,
} from './MentionPickerPopover';

interface InboxDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  monday: any;
  items: InboxItem[];
  loading: boolean;
  settings: InboxUserSettings;
  hiddenHubs: HubKey[];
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

function EmptyInboxIllustration() {
  return (
    <svg width="132" height="114" viewBox="0 0 142 122" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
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
    </svg>
  );
}

export default function InboxDrawer({
  isOpen,
  onClose,
  monday,
  items,
  loading,
  settings,
  hiddenHubs,
  onUpdateSettings,
  onRefresh,
  onNavigateView,
  onOpenRoadmap,
}: InboxDrawerProps) {
  const [activeTab, setActiveTab] = useState<InboxTab>('alerts');
  const [mentionScope, setMentionScope] = useState<'direct' | 'internal'>('direct');
  const [todoAuthorFilter, setTodoAuthorFilter] = useState<string>('all');
  const [authorDropdownOpen, setAuthorDropdownOpen] = useState(false);
  const [authorSearch, setAuthorSearch] = useState('');
  const [showHiddenList, setShowHiddenList] = useState(false);
  const [expandedAlertIds, setExpandedAlertIds] = useState<Record<string, boolean>>({});

  // Réponse inline aux @mentions Monday + auto-complétion @Collaborateur
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyMentionIdx, setReplyMentionIdx] = useState(0);
  const [sendingReply, setSendingReply] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<Record<string, string>>({});
  const [directoryUsers, setDirectoryUsers] = useState<MondayDirectoryUser[]>([]);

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

  const readSet = useMemo(() => new Set(settings.readIds || []), [settings.readIds]);
  const hiddenSet = useMemo(() => new Set(settings.hiddenIds || []), [settings.hiddenIds]);

  // Filtre automatique selon les Hubs affichés (si l'utilisateur cache R. Secteur, aucune alerte R. Secteur ne s'affiche)
  const hubVisibleItems = useMemo(() => {
    return items.filter((it) => isInboxItemVisibleForHubs(it, hiddenHubs));
  }, [items, hiddenHubs]);

  const visibleItems = useMemo(() => {
    return hubVisibleItems.filter((it) => !hiddenSet.has(it.id));
  }, [hubVisibleItems, hiddenSet]);

  const hiddenItemsForActiveTab = useMemo(() => {
    return hubVisibleItems.filter((it) => it.tab === activeTab && hiddenSet.has(it.id));
  }, [hubVisibleItems, activeTab, hiddenSet]);

  useEffect(() => {
    if (hiddenItemsForActiveTab.length === 0 && showHiddenList) {
      setShowHiddenList(false);
    }
  }, [hiddenItemsForActiveTab.length, showHiddenList]);

  // Compteurs non-lus par onglet (sur @ Mentions : uniquement les @mentions directes)
  const unreadCounts = useMemo(() => {
    const counts: Record<InboxTab, number> = { todo: 0, mentions: 0, alerts: 0 };
    for (const it of visibleItems) {
      if (readSet.has(it.id)) continue;
      if (it.tab === 'mentions' && !it.isDirectMention) continue;
      counts[it.tab]++;
    }
    return counts;
  }, [visibleItems, readSet]);

  const directMentionsCount = useMemo(
    () => visibleItems.filter((it) => it.tab === 'mentions' && it.isDirectMention).length,
    [visibleItems]
  );

  const internalDiscussionsCount = useMemo(
    () => visibleItems.filter((it) => it.tab === 'mentions' && it.isInternalDiscussion).length,
    [visibleItems]
  );

  const todoAuthorOptions = useMemo(() => {
    const counts = new Map<string, number>();
    let total = 0;
    for (const it of visibleItems) {
      if (it.tab !== 'todo') continue;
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
  }, [visibleItems]);

  const visibleTabItems = useMemo(() => {
    return visibleItems.filter((it) => {
      if (it.tab !== activeTab) return false;
      if (activeTab === 'mentions') {
        if (mentionScope === 'direct' && !it.isDirectMention) return false;
        if (mentionScope === 'internal' && !it.isInternalDiscussion) return false;
      }
      if (activeTab === 'todo' && todoAuthorFilter !== 'all') {
        const key = (it.author || '').trim() || '__none__';
        if (key !== todoAuthorFilter) return false;
      }
      return true;
    });
  }, [visibleItems, activeTab, mentionScope, todoAuthorFilter]);

  const markRead = (id: string, isRead = true) => {
    const next = new Set(settings.readIds || []);
    if (isRead) next.add(id);
    else next.delete(id);
    onUpdateSettings({ readIds: Array.from(next), hiddenIds: settings.hiddenIds || [] });
  };

  const toggleHidden = (id: string, hide = true) => {
    const nextHidden = new Set(settings.hiddenIds || []);
    if (hide) nextHidden.add(id);
    else nextHidden.delete(id);
    onUpdateSettings({ readIds: settings.readIds || [], hiddenIds: Array.from(nextHidden) });
  };

  const markAllReadInActiveTab = () => {
    const next = new Set(settings.readIds || []);
    visibleTabItems.forEach((it) => {
      if (it.tab === 'mentions' && !it.isDirectMention) return;
      next.add(it.id);
    });
    onUpdateSettings({ readIds: Array.from(next), hiddenIds: settings.hiddenIds || [] });
  };

  const unhideAllInActiveTab = () => {
    const toRestore = new Set(hiddenItemsForActiveTab.map((it) => it.id));
    const nextHidden = (settings.hiddenIds || []).filter((id) => !toRestore.has(id));
    onUpdateSettings({ readIds: settings.readIds || [], hiddenIds: nextHidden });
    setShowHiddenList(false);
  };

  const openMondayBoard = (boardId?: string) => {
    if (!boardId) return;
    window.open(`https://groupefacility.monday.com/boards/${boardId}`, '_blank', 'noopener,noreferrer');
  };

  const openMondayItem = (itemId?: string, boardId?: string) => {
    if (!itemId) {
      openMondayBoard(boardId);
      return;
    }
    try {
      monday.execute('openItemCard', { itemId: Number(itemId) });
    } catch {
      const url = boardId
        ? `https://groupefacility.monday.com/boards/${boardId}/pulses/${itemId}`
        : `https://groupefacility.monday.com/pulses/${itemId}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleOpenInHub = (item: InboxItem) => {
    markRead(item.id, true);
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
      openMondayItem(item.mondayItemId, item.mondayBoardId);
      return;
    }
    if (item.mondayBoardId || item.sourceBoardId) {
      openMondayBoard(item.mondayBoardId || item.sourceBoardId);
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
          width: '460px',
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

        {/* HEADER ÉPURÉ */}
        <div
          style={{
            padding: '16px 20px 12px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexShrink: 0,
          }}
        >
          <h2
            style={{
              margin: 0,
              fontFamily: "'Ruda', sans-serif",
              fontSize: '19px',
              fontWeight: 900,
              color: '#0F172A',
              letterSpacing: '-0.3px',
            }}
          >
            Boîte de réception
          </h2>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {unreadCounts[activeTab] > 0 && (
              <button
                type="button"
                onClick={markAllReadInActiveTab}
                title="Tout marquer comme lu dans cet onglet"
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '9px',
                  border: '1px solid #E2E8F0',
                  backgroundColor: '#F8FAFC',
                  color: '#1B4565',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <CheckCheck size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              title="Actualiser"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '9px',
                border: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
                color: '#1B4565',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: loading ? 'wait' : 'pointer',
              }}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la boîte de réception"
              style={{
                width: '32px',
                height: '32px',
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
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 3 ONGLETS : À FAIRE | @ MENTIONS | ALERTES */}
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
                    padding: '10px 6px 12px 6px',
                    border: 'none',
                    borderBottom: isActive ? '2.5px solid #1B4565' : '2.5px solid transparent',
                    backgroundColor: 'transparent',
                    color: isActive ? '#0F172A' : '#64748B',
                    fontSize: '12.5px',
                    fontWeight: isActive ? 800 : 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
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

            {/* Filtre Demandé par sur À faire */}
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

                        {filteredOpts.map((opt) => {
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
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Sous-onglets @ Mentions : Mes @mentions | Discussions internes (plus de Mention d'équipe !) */}
            {activeTab === 'mentions' && (
              <div
                style={{
                  padding: '10px 18px 6px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  flexWrap: 'wrap',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setMentionScope('direct')}
                    style={{
                      padding: '5px 11px',
                      borderRadius: '999px',
                      border: mentionScope === 'direct' ? '1px solid #1B4565' : '1px solid #E2E8F0',
                      backgroundColor: mentionScope === 'direct' ? '#1B4565' : '#F8FAFC',
                      color: mentionScope === 'direct' ? '#FFFFFF' : '#475569',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    Mes @mentions ({directMentionsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMentionScope('internal')}
                    style={{
                      padding: '5px 11px',
                      borderRadius: '999px',
                      border: mentionScope === 'internal' ? '1px solid #1B4565' : '1px solid #E2E8F0',
                      backgroundColor: mentionScope === 'internal' ? '#1B4565' : '#F8FAFC',
                      color: mentionScope === 'internal' ? '#FFFFFF' : '#475569',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    Discussions internes ({internalDiscussionsCount})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateView('comm_interne');
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 9px',
                    borderRadius: '8px',
                    border: '1px solid #B7D8EA',
                    backgroundColor: '#EBF6FC',
                    color: '#1B4565',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <MessageSquare size={11} />
                  <span>Écrire →</span>
                </button>
              </div>
            )}

            {/* Barre Format Fiches Tableaux sur l'onglet Alertes */}
            {activeTab === 'alerts' && (
              <div
                style={{
                  padding: '9px 18px 8px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  flexWrap: 'wrap',
                  flexShrink: 0,
                  borderBottom: '1px solid #F1F5F9',
                  backgroundColor: '#FAFCFE',
                }}
              >
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                  {visibleTabItems.length} alerte{visibleTabItems.length > 1 ? 's' : ''} sur vos tableaux concernés
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateView('alertes_globales');
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '5px 10px',
                    borderRadius: '8px',
                    border: '1px solid #B7D8EA',
                    backgroundColor: '#EBF6FC',
                    color: '#1B4565',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <LayoutGrid size={12} color="#39A9DC" />
                  <span>Format Fiches Tableaux →</span>
                </button>
              </div>
            )}

            {/* LISTE DES NOTIFICATIONS */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px 24px 16px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {loading && items.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', color: '#64748B', padding: '48px 16px' }}>
                  <Loader2 size={24} className="animate-spin" color="#39A9DC" />
                  <span style={{ fontSize: '12.5px', fontWeight: 700 }}>Synchronisation de votre boîte de réception…</span>
                </div>
              ) : visibleTabItems.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '48px 20px', gap: '10px' }}>
                  <EmptyInboxIllustration />
                  <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                    Vous êtes à jour !
                  </div>
                  <p style={{ margin: 0, fontSize: '12.5px', color: '#64748B', maxWidth: '280px', lineHeight: 1.5 }}>
                    {activeTab === 'mentions' && mentionScope === 'internal'
                      ? 'Aucune discussion interne publiée pour le moment.'
                      : activeTab === 'mentions'
                        ? 'Aucune nouvelle @mention personnelle pour le moment.'
                        : 'Rien à signaler dans cet onglet pour vos Hubs affichés.'}
                  </p>
                  {activeTab === 'mentions' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateView('comm_interne');
                      }}
                      style={{
                        marginTop: '4px',
                        padding: '7px 14px',
                        borderRadius: '9px',
                        border: 'none',
                        backgroundColor: '#1B4565',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      Ouvrir Communication Interne →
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

                  const isAlertCard = item.tab === 'alerts';

                  return (
                    <div
                      key={item.id}
                      style={{
                        borderRadius: '13px',
                        border: isRead ? '1px solid #E2E8F0' : '1px solid #B7D8EA',
                        borderLeft: isAlertCard ? `4px solid ${sevDotColor}` : undefined,
                        backgroundColor: isRead ? '#FFFFFF' : '#F6FBFE',
                        padding: '12px 14px',
                        transition: 'border-color 0.15s ease, background-color 0.15s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div
                        onClick={() => handleOpenInHub(item)}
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

                        {/* Contenu principal — PLUS DE BADGE CHIFFRÉ SUR LES CARTES D'ALERTE */}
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
                                maxWidth: '240px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {item.hubLabel}
                            </span>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                              {item.createdAt && !isAlertCard && (
                                <span style={{ fontSize: '10.5px', color: '#94A3B8', fontWeight: 600, whiteSpace: 'nowrap', marginRight: '2px' }}>
                                  {formatRelativeDateFr(item.createdAt)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  markRead(item.id, !isRead);
                                }}
                                title={isRead ? 'Marquer comme non lu' : 'Marquer comme lu'}
                                aria-label={isRead ? 'Marquer comme non lu' : 'Marquer comme lu'}
                                style={{
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '7px',
                                  border: isRead ? '1px solid #BAE6FD' : '1px solid #E2E8F0',
                                  backgroundColor: isRead ? '#EBF6FC' : '#FFFFFF',
                                  color: isRead ? '#0284C7' : '#64748B',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  padding: 0,
                                }}
                              >
                                <Check size={12} strokeWidth={2.6} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleHidden(item.id, true);
                                }}
                                title="Archiver / Retirer de la boîte (réversible)"
                                aria-label="Archiver cette notification"
                                style={{
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '7px',
                                  border: '1px solid #E2E8F0',
                                  backgroundColor: '#FFFFFF',
                                  color: '#64748B',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  padding: 0,
                                }}
                              >
                                <Archive size={12} />
                              </button>
                            </div>
                          </div>

                          <div
                            style={{
                              fontSize: '13px',
                              fontWeight: isRead ? 700 : 800,
                              color: '#0F172A',
                              lineHeight: 1.35,
                            }}
                          >
                            {item.title}
                          </div>

                          {isAlertCard ? (
                            item.sourceBoardName ? (
                              <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px', fontWeight: 600 }}>
                                {item.sourceBoardName}
                              </div>
                            ) : null
                          ) : item.tab === 'todo' && item.isDirectAssignment && !item.author ? (
                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '5px' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '2px 9px',
                                  borderRadius: '999px',
                                  backgroundColor: '#FEF3C7',
                                  color: '#92400E',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                }}
                              >
                                Assigné à vous
                              </span>
                              {item.sourceBoardName && (
                                <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>
                                  {item.sourceBoardName}
                                </span>
                              )}
                            </div>
                          ) : item.tab === 'todo' && item.author ? (
                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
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

                          {/* Aperçu Fiche dépliable directement dans l'espace Alertes */}
                          {isAlertCard && Array.isArray(item.details) && item.details.length > 0 && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              style={{ marginTop: '7px' }}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAlertIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                                }
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '3px 8px',
                                  borderRadius: '7px',
                                  border: '1px solid #D7EAF5',
                                  backgroundColor: expandedAlertIds[item.id] ? '#EBF6FC' : '#FFFFFF',
                                  color: '#1B4565',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                <span>
                                  {expandedAlertIds[item.id]
                                    ? 'Masquer la fiche'
                                    : `Voir la fiche (${item.details.length} ligne${item.details.length > 1 ? 's' : ''})`}
                                </span>
                                <ChevronDown
                                  size={12}
                                  style={{
                                    transform: expandedAlertIds[item.id] ? 'rotate(180deg)' : 'rotate(0deg)',
                                    transition: 'transform 0.15s ease',
                                  }}
                                />
                              </button>

                              {expandedAlertIds[item.id] && (
                                <div
                                  style={{
                                    marginTop: '6px',
                                    borderRadius: '10px',
                                    border: '1px solid #D7EAF5',
                                    backgroundColor: '#FFFFFF',
                                    maxHeight: '190px',
                                    overflowY: 'auto',
                                  }}
                                >
                                  {item.details.slice(0, 15).map((det, dIdx) => (
                                    <div
                                      key={`${item.id}_det_${det.id}_${dIdx}`}
                                      onClick={() => openMondayItem(det.mondayItemId, det.mondayBoardId || item.sourceBoardId)}
                                      style={{
                                        padding: '6px 9px',
                                        borderTop: dIdx > 0 ? '1px solid #F1F5F9' : 'none',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '8px',
                                        cursor: det.mondayItemId ? 'pointer' : 'default',
                                      }}
                                    >
                                      <div style={{ minWidth: 0, flex: 1 }}>
                                        <div
                                          style={{
                                            fontSize: '11.5px',
                                            fontWeight: 700,
                                            color: '#0F172A',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          {det.title}
                                        </div>
                                        {(det.person || det.meta) && (
                                          <div
                                            style={{
                                              fontSize: '10px',
                                              color: '#64748B',
                                              overflow: 'hidden',
                                              textOverflow: 'ellipsis',
                                              whiteSpace: 'nowrap',
                                            }}
                                          >
                                            {[det.person, det.meta && det.meta !== det.person ? det.meta : '']
                                              .filter(Boolean)
                                              .join(' · ')}
                                          </div>
                                        )}
                                      </div>
                                      {det.badge && (
                                        <span
                                          style={{
                                            fontSize: '10px',
                                            fontWeight: 800,
                                            color: '#1B4565',
                                            backgroundColor: '#EBF6FC',
                                            padding: '2px 6px',
                                            borderRadius: '999px',
                                            whiteSpace: 'nowrap',
                                            flexShrink: 0,
                                          }}
                                        >
                                          {det.badge}
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                  {item.details.length > 15 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onClose();
                                        onNavigateView('alertes_globales');
                                      }}
                                      style={{
                                        width: '100%',
                                        padding: '6px 9px',
                                        border: 'none',
                                        borderTop: '1px solid #E2EFF7',
                                        backgroundColor: '#F8FBFD',
                                        color: '#1B4565',
                                        fontSize: '11px',
                                        fontWeight: 800,
                                        cursor: 'pointer',
                                        textAlign: 'center',
                                      }}
                                    >
                                      + {item.details.length - 15} autres — Ouvrir en Format Fiches Tableaux →
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Barre d'actions épurée : Hub dédié, ou ouverture directe de la fiche / du tableau Monday */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingLeft: '42px', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {item.targetView ? (
                            <button
                              type="button"
                              onClick={() => handleOpenInHub(item)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '5px 10px',
                                borderRadius: '8px',
                                border: '1px solid #B7D8EA',
                                backgroundColor: '#EBF6FC',
                                color: '#1B4565',
                                fontSize: '11px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              <span>
                                {item.isInternalDiscussion ? 'Ouvrir la discussion →' : 'Ouvrir dans le Hub →'}
                              </span>
                            </button>
                          ) : (item.mondayItemId || item.mondayBoardId || item.sourceBoardId) ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenInHub(item)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 10px',
                                  borderRadius: '8px',
                                  border: '1px solid #B7D8EA',
                                  backgroundColor: '#EBF6FC',
                                  color: '#1B4565',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                <span>
                                  {item.mondayItemId ? 'Ouvrir la fiche Monday' : 'Ouvrir le tableau Monday'}
                                </span>
                                <ExternalLink size={11} />
                              </button>
                              {item.mondayItemId && (item.mondayBoardId || item.sourceBoardId) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    markRead(item.id, true);
                                    openMondayBoard(item.mondayBoardId || item.sourceBoardId);
                                  }}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '4px 8px',
                                    borderRadius: '7px',
                                    border: '1px solid #E2E8F0',
                                    backgroundColor: '#FFFFFF',
                                    color: '#475569',
                                    fontSize: '10.5px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <span>Tableau</span>
                                  <ExternalLink size={10} />
                                </button>
                              )}
                            </>
                          ) : null}
                          {item.tab === 'mentions' && item.mondayUpdateId && !item.isInternalDiscussion && (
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
                                padding: '4px 8px',
                                borderRadius: '7px',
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
                          {item.targetView && item.mondayItemId && !isAlertCard && !item.isInternalDiscussion && (
                            <button
                              type="button"
                              onClick={() => {
                                markRead(item.id, true);
                                openMondayItem(item.mondayItemId, item.mondayBoardId);
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '4px 8px',
                                borderRadius: '7px',
                                border: '1px solid #E2E8F0',
                                backgroundColor: '#FFFFFF',
                                color: '#475569',
                                fontSize: '10.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <span>Monday</span>
                              <ExternalLink size={10} />
                            </button>
                          )}
                        </div>
                      </div>

                      {replyFeedback[item.id] && (
                        <div style={{ paddingLeft: '42px', fontSize: '11px', fontWeight: 700, color: '#0E7042' }}>
                          {replyFeedback[item.id]}
                        </div>
                      )}

                      {replyOpenId === item.id && (
                        <div style={{ paddingLeft: '42px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div style={{ position: 'relative' }}>
                            <MentionPickerPopover
                              candidates={replyMentionSuggestions}
                              activeIndex={replyMentionIdx}
                              onActiveIndexChange={setReplyMentionIdx}
                              onSelect={insertReplyMention}
                              placement="bottom"
                            />
                            <textarea
                              value={replyText}
                              onChange={(e) => {
                                setReplyText(e.target.value);
                                setReplyMentionIdx(0);
                              }}
                              onKeyDown={(e) => {
                                if (replyMentionSuggestions.length > 0) {
                                  if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    setReplyMentionIdx((i) => (i + 1) % replyMentionSuggestions.length);
                                    return;
                                  }
                                  if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    setReplyMentionIdx((i) => (i - 1 + replyMentionSuggestions.length) % replyMentionSuggestions.length);
                                    return;
                                  }
                                  if (e.key === 'Enter' || e.key === 'Tab') {
                                    e.preventDefault();
                                    insertReplyMention(replyMentionSuggestions[replyMentionIdx] || replyMentionSuggestions[0]);
                                    return;
                                  }
                                }
                              }}
                              rows={2}
                              placeholder="Répondre dans le fil Monday… (tapez @ pour mentionner)"
                              style={{
                                width: '100%',
                                padding: '7px 9px',
                                borderRadius: '8px',
                                border: '1px solid #CBD5E1',
                                fontSize: '12px',
                                fontFamily: 'inherit',
                                outline: 'none',
                                boxSizing: 'border-box',
                              }}
                            />
                          </div>
                          <MentionedChipsBar
                            text={replyText}
                            users={directoryUsers}
                            onRemove={(u) => setReplyText((prev) => removeMentionFromValue(prev, u))}
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => setReplyOpenId(null)}
                              style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#64748B', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              disabled={sendingReply || !replyText.trim()}
                              onClick={() => void handleSendReply(item)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 10px', borderRadius: '7px', border: 'none', backgroundColor: '#1B4565', color: '#FFFFFF', fontSize: '11px', fontWeight: 800, cursor: 'pointer', opacity: sendingReply || !replyText.trim() ? 0.55 : 1 }}
                            >
                              <Send size={11} />
                              <span>{sendingReply ? 'Envoi…' : 'Envoyer'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {/* Pied discret pour réafficher en 1 clic les éléments masqués de cet onglet */}
              {hiddenItemsForActiveTab.length > 0 && (
                <div
                  style={{
                    marginTop: '6px',
                    padding: '9px 12px',
                    borderRadius: '11px',
                    border: '1px dashed #CBD5E1',
                    backgroundColor: '#F8FAFC',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 700, color: '#64748B' }}>
                      <Archive size={12} />
                      <span>
                        {hiddenItemsForActiveTab.length} notification{hiddenItemsForActiveTab.length > 1 ? 's' : ''} archivée{hiddenItemsForActiveTab.length > 1 ? 's' : ''}
                      </span>
                    </span>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                      <button
                        type="button"
                        onClick={() => setShowHiddenList((v) => !v)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#1B4565',
                          fontSize: '11px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        {showHiddenList ? 'Replier' : 'Voir'}
                      </button>
                      <button
                        type="button"
                        onClick={unhideAllInActiveTab}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          border: 'none',
                          background: 'transparent',
                          color: '#0097D7',
                          fontSize: '11px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        <Eye size={11} />
                        <span>Tout réafficher</span>
                      </button>
                    </div>
                  </div>

                  {showHiddenList && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', paddingTop: '4px', borderTop: '1px solid #E2E8F0' }}>
                      {hiddenItemsForActiveTab.map((h) => (
                        <div
                          key={h.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '6px 8px',
                            borderRadius: '8px',
                            backgroundColor: '#FFFFFF',
                            border: '1px solid #E2E8F0',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#334155', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {h.title}
                            </div>
                            <div style={{ fontSize: '10px', color: '#94A3B8', fontWeight: 600 }}>
                              {h.hubLabel}{h.sourceBoardName ? ` · ${h.sourceBoardName}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleHidden(h.id, false)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '4px 8px',
                              borderRadius: '7px',
                              border: '1px solid #B7D8EA',
                              backgroundColor: '#EBF6FC',
                              color: '#1B4565',
                              fontSize: '10.5px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            <Eye size={11} />
                            <span>Réafficher</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
      </aside>
    </div>
  );
}
