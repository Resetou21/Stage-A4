import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Hash,
  Loader2,
  MessageSquare,
  MessageSquareReply,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {
  CUSTOM_CHANNEL_PALETTE,
  ChannelGroupId,
  INTERNAL_COMM_CATEGORIES,
  InternalCommChannel,
  InternalCommPost,
  addInternalCommReply,
  createInternalCommPost,
  fetchInternalCommPosts,
  getInternalCategoryTone,
  loadCustomChannels,
  readCachedCustomChannels,
  readCachedInternalPosts,
  saveCustomChannels,
} from '../services/internalCommService';
import {
  MondayDirectoryUser,
  fetchMondayUsers,
  formatRelativeDateFr,
} from '../services/inboxService';
import {
  MentionHighlightTextarea,
  MentionPickerPopover,
  MentionedChipsBar,
  applyMentionToValue,
  getMentionCandidates,
  removeMentionFromValue,
  renderTextWithMentionPills,
} from './MentionPickerPopover';

interface InternalCommHubViewProps {
  monday: any;
  currentUserName: string;
  onActivityPosted?: () => void;
  isAdmin?: boolean;
  isPublicForAll?: boolean;
  togglingPublic?: boolean;
  onTogglePublicForAll?: (nextPublic: boolean) => void;
}

const norm = (s?: string) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const AVATAR_TONES = [
  { bg: '#E0F2FE', fg: '#0369A1' },
  { bg: '#EDE9FE', fg: '#6D28D9' },
  { bg: '#DCFCE7', fg: '#15803D' },
  { bg: '#FEF3C7', fg: '#B45309' },
  { bg: '#FFEDD5', fg: '#C2410C' },
  { bg: '#FCE7F3', fg: '#BE185D' },
];

function getInitials(name: string): string {
  const parts = (name || 'GF').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getTone(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(h) % AVATAR_TONES.length];
}

const PAGE_SIZE = 15;

export default function InternalCommHubView({
  monday,
  currentUserName,
  onActivityPosted,
  isAdmin = false,
  isPublicForAll = false,
  togglingPublic = false,
  onTogglePublicForAll,
}: InternalCommHubViewProps) {
  const [posts, setPosts] = useState<InternalCommPost[]>(() => readCachedInternalPosts());
  const [customChannels, setCustomChannels] = useState<InternalCommChannel[]>(() => readCachedCustomChannels());
  const [loading, setLoading] = useState<boolean>(() => readCachedInternalPosts().length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [directoryUsers, setDirectoryUsers] = useState<MondayDirectoryUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Navigation serveur style Discord
  const [viewScope, setViewScope] = useState<'all' | 'mine' | 'channel'>('all');
  const [activeChannelId, setActiveChannelId] = useState<string>('Général');
  const [search, setSearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);
  const [openGroups, setOpenGroups] = useState<Record<ChannelGroupId, boolean>>({
    general: true,
    poles: true,
    custom: true,
  });

  // Création d'un nouveau canal personnalisé (style serveur Discord)
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [newChanName, setNewChanName] = useState('');
  const [newChanDesc, setNewChanDesc] = useState('');
  const [newChanGroup, setNewChanGroup] = useState<ChannelGroupId>('custom');
  const [newChanColorIdx, setNewChanColorIdx] = useState(0);

  // Compositeur épuré
  const [showTitleInput, setShowTitleInput] = useState(false);
  const [title, setTitle] = useState('');
  const [targetChannelId, setTargetChannelId] = useState<string>('Général');
  const [channelMenuOpen, setChannelMenuOpen] = useState(false);
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false);
  const [mentionMenuQuery, setMentionMenuQuery] = useState('');
  const [message, setMessage] = useState('');
  const [mentionIdx, setMentionIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const channelMenuRef = useRef<HTMLDivElement | null>(null);
  const mentionMenuRef = useRef<HTMLDivElement | null>(null);

  // Fils de réponses (repliés par défaut) + réponses à une réponse (parentUpdateId)
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<{ updateId: string; author: string } | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyMentionIdx, setReplyMentionIdx] = useState(0);
  const [sendingReply, setSendingReply] = useState(false);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(posts.length === 0);
    setRefreshing(true);
    setError(null);
    try {
      const [fetchedPosts, users, remoteChannels] = await Promise.all([
        fetchInternalCommPosts(monday),
        fetchMondayUsers(monday),
        loadCustomChannels(monday),
      ]);
      setPosts(fetchedPosts);
      setDirectoryUsers(users);
      setCustomChannels(remoteChannels);
    } catch (err: any) {
      setError(err?.message || 'Impossible de charger les discussions internes.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (channelMenuRef.current && !channelMenuRef.current.contains(target)) {
        setChannelMenuOpen(false);
      }
      if (mentionMenuRef.current && !mentionMenuRef.current.contains(target)) {
        setMentionMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // Fusionne les canaux natifs + personnalisés + éventuels canaux détectés dans les messages existants
  const allChannels = useMemo<InternalCommChannel[]>(() => {
    const map = new Map<string, InternalCommChannel>();
    INTERNAL_COMM_CATEGORIES.forEach((c) => map.set(norm(c.id), c));
    customChannels.forEach((c) => {
      const k = norm(c.id);
      if (!map.has(k)) map.set(k, { ...c, isCustom: true });
    });
    posts.forEach((p) => {
      const raw = (p.category || '').trim();
      const k = norm(raw);
      if (raw && !map.has(k)) {
        const pal = CUSTOM_CHANNEL_PALETTE[map.size % CUSTOM_CHANNEL_PALETTE.length];
        map.set(k, {
          id: raw,
          label: raw,
          description: 'Canal de discussion',
          group: 'custom',
          bg: pal.bg,
          color: pal.color,
          border: pal.border,
          isCustom: true,
        });
      }
    });
    return Array.from(map.values());
  }, [customChannels, posts]);

  const channelsByGroup = useMemo(() => {
    const groups: Record<ChannelGroupId, InternalCommChannel[]> = {
      general: [],
      poles: [],
      custom: [],
    };
    allChannels.forEach((c) => {
      groups[c.group || 'custom'].push(c);
    });
    return groups;
  }, [allChannels]);

  const activeChannelObj = useMemo(
    () => allChannels.find((c) => c.id === activeChannelId) || allChannels[0],
    [allChannels, activeChannelId]
  );

  const myNameNorm = norm(currentUserName);
  const myFirst = myNameNorm.split(/\s+/)[0] || '';
  const myTone = getTone(currentUserName || 'GF');

  const isUserMentionedInPost = (post: InternalCommPost): boolean => {
    if (!myFirst) return false;
    const allReplyBodies = post.replies.flatMap((r) => [
      r.body,
      ...(r.subReplies || []).map((sr) => sr.body),
    ]);
    const hay = norm(
      [post.title, post.message, post.mentionedNames.join(' '), ...allReplyBodies].join(' ')
    );
    return (
      (myNameNorm.length >= 3 && hay.includes(myNameNorm)) ||
      (myFirst.length >= 3 &&
        (hay.includes(`@${myFirst}`) || post.mentionedNames.some((n) => norm(n).includes(myFirst))))
    );
  };

  const myMentionCount = useMemo(
    () => posts.filter((p) => isUserMentionedInPost(p)).length,
    [posts, currentUserName]
  );

  const countByChannel = useMemo(() => {
    const map = new Map<string, number>();
    posts.forEach((p) => {
      const k = norm(p.category || 'Général');
      map.set(k, (map.get(k) || 0) + 1);
    });
    return map;
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = norm(search);
    return posts.filter((p) => {
      if (viewScope === 'mine' && !isUserMentionedInPost(p)) return false;
      if (viewScope === 'channel' && norm(p.category || 'Général') !== norm(activeChannelId)) return false;
      if (!q) return true;
      const blob = norm(
        `${p.title} ${p.message} ${p.author} ${p.category} ${p.mentionedNames.join(' ')} ${p.replies
          .map((r) => `${r.author} ${r.body}`)
          .join(' ')}`
      );
      return blob.includes(q);
    });
  }, [posts, viewScope, activeChannelId, search, currentUserName]);

  const displayedPosts = useMemo(
    () => filteredPosts.slice(0, visibleLimit),
    [filteredPosts, visibleLimit]
  );

  const composerSuggestions = useMemo(
    () => getMentionCandidates(message, directoryUsers, 6),
    [message, directoryUsers]
  );

  const replySuggestions = useMemo(
    () => getMentionCandidates(replyText, directoryUsers, 6),
    [replyText, directoryUsers]
  );

  const filteredQuickMentionUsers = useMemo(() => {
    const q = norm(mentionMenuQuery);
    if (!q) return directoryUsers;
    return directoryUsers.filter((u) => norm(`${u.name} ${u.email}`).includes(q));
  }, [directoryUsers, mentionMenuQuery]);

  const selectChannel = (chanId: string) => {
    setViewScope('channel');
    setActiveChannelId(chanId);
    setTargetChannelId(chanId);
    setVisibleLimit(PAGE_SIZE);
  };

  const insertComposerMention = (u: MondayDirectoryUser) => {
    setMessage((prev) => applyMentionToValue(prev, u));
    setMentionIdx(0);
    composerTextareaRef.current?.focus();
  };

  const appendQuickMention = (u: MondayDirectoryUser) => {
    setMessage((prev) => {
      const trimmed = prev.trimEnd();
      if (trimmed.toLowerCase().includes(`@${u.name.toLowerCase()}`)) return prev;
      return trimmed ? `${trimmed} @${u.name} ` : `@${u.name} `;
    });
    setMentionMenuOpen(false);
    setMentionMenuQuery('');
    composerTextareaRef.current?.focus();
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newChanName.trim().replace(/^#+\s*/, '');
    if (cleanName.length < 2) return;
    if (allChannels.some((c) => norm(c.id) === norm(cleanName))) {
      selectChannel(allChannels.find((c) => norm(c.id) === norm(cleanName))!.id);
      setShowCreateChannel(false);
      setNewChanName('');
      setNewChanDesc('');
      return;
    }
    const pal = CUSTOM_CHANNEL_PALETTE[newChanColorIdx % CUSTOM_CHANNEL_PALETTE.length];
    const created: InternalCommChannel = {
      id: cleanName,
      label: cleanName,
      description: newChanDesc.trim() || `Discussions d’équipe #${cleanName}`,
      group: newChanGroup,
      bg: pal.bg,
      color: pal.color,
      border: pal.border,
      isCustom: true,
    };
    const next = [...customChannels, created];
    setCustomChannels(next);
    await saveCustomChannels(monday, next);
    setShowCreateChannel(false);
    setNewChanName('');
    setNewChanDesc('');
    setOpenGroups((g) => ({ ...g, [newChanGroup]: true }));
    selectChannel(created.id);
    setToast(`Canal #${created.label} créé pour toute l’équipe !`);
  };

  const handleDeleteCustomChannel = async (chanId: string) => {
    const next = customChannels.filter((c) => c.id !== chanId);
    setCustomChannels(next);
    await saveCustomChannels(monday, next);
    if (activeChannelId === chanId) {
      setViewScope('all');
      setTargetChannelId('Général');
    }
    setToast(`Canal #${chanId} retiré de la liste.`);
  };

  const handlePublish = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!message.trim() && !title.trim()) return;
    setSubmitting(true);
    setError(null);
    const chosenChannel = viewScope === 'channel' ? activeChannelId : targetChannelId;
    try {
      const created = await createInternalCommPost(monday, {
        title: title.trim() || message.trim().slice(0, 72),
        message: message.trim() || title.trim(),
        author: currentUserName || 'Collaborateur',
        category: chosenChannel || 'Général',
        directoryUsers,
      });
      setPosts((prev) => [created, ...prev]);
      setTitle('');
      setMessage('');
      setShowTitleInput(false);
      setToast(
        created.mentionedNames.length > 0
          ? `Publié dans #${created.category} · Notification envoyée à ${created.mentionedNames.join(', ')}.`
          : `Publié dans #${created.category}.`
      );
      onActivityPosted?.();
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de la publication.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (post: InternalCommPost) => {
    if (!replyText.trim()) return;
    setSendingReply(true);
    try {
      const parentId = replyTarget?.updateId;
      const reply = await addInternalCommReply(monday, {
        post,
        replyText,
        author: currentUserName || 'Collaborateur',
        directoryUsers,
        parentUpdateId: parentId,
      });
      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== post.id) return p;
          if (parentId) {
            return {
              ...p,
              replies: p.replies.map((r) =>
                r.id === parentId
                  ? { ...r, subReplies: [...(r.subReplies || []), reply] }
                  : r
              ),
            };
          }
          return { ...p, replies: [...p.replies, reply] };
        })
      );
      setExpandedThreads((prev) => ({ ...prev, [post.id]: true }));
      setReplyText('');
      setReplyTarget(null);
      setReplyOpenId(null);
      setToast('Réponse publiée !');
      onActivityPosted?.();
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de la réponse.');
    } finally {
      setSendingReply(false);
    }
  };

  const currentHeaderTitle =
    viewScope === 'all'
      ? 'Tous les échanges'
      : viewScope === 'mine'
        ? 'Mes @mentions'
        : `# ${activeChannelObj?.label || activeChannelId}`;

  const currentHeaderDesc =
    viewScope === 'all'
      ? 'Vue consolidée de tous les canaux internes'
      : viewScope === 'mine'
        ? 'Uniquement les messages et réponses qui vous concernent'
        : activeChannelObj?.description || 'Fil de discussion du canal';

  const composerChannelObj = getInternalCategoryTone(
    viewScope === 'channel' ? activeChannelId : targetChannelId,
    customChannels
  );

  const GROUP_SECTIONS: Array<{ id: ChannelGroupId; label: string; allowAdd?: boolean }> = [
    { id: 'general', label: 'Discussions générales' },
    { id: 'poles', label: 'Canaux par pôle' },
    { id: 'custom', label: 'Canaux d’équipe', allowAdd: true },
  ];

  return (
    <div
      className="hub-view-container"
      style={{
        padding: '16px 24px 56px',
        maxWidth: '1340px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* BANDEAU COMPACT & GIGA CLEAN (plus de bouton Tableau Monday !) */}
      <div
        style={{
          borderRadius: '16px',
          padding: '14px 20px',
          marginBottom: '16px',
          background: 'linear-gradient(125deg, #0E2F49 0%, #1B4565 55%, #2B7AA8 100%)',
          color: '#FFFFFF',
          boxShadow: '0 8px 22px rgba(14, 47, 73, 0.12)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '12px',
              backgroundColor: 'rgba(255,255,255,0.14)',
              border: '1px solid rgba(255,255,255,0.26)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <MessageSquare size={20} color="#F7AC37" />
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '18px', fontWeight: 900, color: '#FFFFFF' }}>
              Communication Interne
            </h1>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'rgba(255,255,255,0.82)' }}>
              Espace d’échanges par canaux · Tapez <strong>@</strong> pour notifier un collègue
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {isAdmin && onTogglePublicForAll && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 12px',
                borderRadius: '10px',
                backgroundColor: isPublicForAll ? 'rgba(16, 185, 129, 0.22)' : 'rgba(247, 172, 55, 0.22)',
                border: `1.5px solid ${isPublicForAll ? 'rgba(110, 231, 183, 0.6)' : 'rgba(247, 172, 55, 0.65)'}`,
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 800,
                cursor: togglingPublic ? 'wait' : 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={isPublicForAll}
                disabled={togglingPublic}
                onChange={(e) => onTogglePublicForAll(e.target.checked)}
                style={{ width: '15px', height: '15px', accentColor: '#10B981', cursor: 'pointer' }}
              />
              <span>
                {isPublicForAll
                  ? 'Visible par toute l’entreprise'
                  : '🔒 Visible uniquement par Laurent / Direction (cocher pour ouvrir à tous)'}
              </span>
            </label>
          )}
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 13px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: '#F7AC37',
              color: '#1B4565',
              fontSize: '12px',
              fontWeight: 900,
              cursor: refreshing ? 'wait' : 'pointer',
            }}
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {/* BARRE MOBILE DE CANAUX (affichée uniquement sur < 860px pour rester giga clean sur téléphone) */}
      <div className="icomm-mobile-channels hub-tabbar-scroll">
        <button
          type="button"
          onClick={() => {
            setViewScope('all');
            setVisibleLimit(PAGE_SIZE);
          }}
          style={{
            flexShrink: 0,
            padding: '6px 11px',
            borderRadius: '999px',
            border: viewScope === 'all' ? '1px solid #1B4565' : '1px solid #D7EAF5',
            backgroundColor: viewScope === 'all' ? '#1B4565' : '#FFFFFF',
            color: viewScope === 'all' ? '#FFFFFF' : '#1B4565',
            fontSize: '12px',
            fontWeight: 800,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          Tous ({posts.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setViewScope('mine');
            setVisibleLimit(PAGE_SIZE);
          }}
          style={{
            flexShrink: 0,
            padding: '6px 11px',
            borderRadius: '999px',
            border: viewScope === 'mine' ? '1px solid #0097D7' : '1px solid #BAE6FD',
            backgroundColor: viewScope === 'mine' ? '#0097D7' : '#F0F9FF',
            color: viewScope === 'mine' ? '#FFFFFF' : '#0369A1',
            fontSize: '12px',
            fontWeight: 800,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          @ Mentions{myMentionCount > 0 ? ` (${myMentionCount})` : ''}
        </button>
        {allChannels.map((c) => {
          const active = viewScope === 'channel' && norm(activeChannelId) === norm(c.id);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => selectChannel(c.id)}
              style={{
                flexShrink: 0,
                padding: '6px 11px',
                borderRadius: '999px',
                border: active ? `1.5px solid ${c.color}` : '1px solid #E2E8F0',
                backgroundColor: active ? c.bg : '#FFFFFF',
                color: active ? c.color : '#334155',
                fontSize: '12px',
                fontWeight: active ? 800 : 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              # {c.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            setNewChanGroup('custom');
            setShowCreateChannel(true);
          }}
          title="Créer un canal"
          style={{
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '6px 10px',
            borderRadius: '999px',
            border: '1px dashed #93C5FD',
            backgroundColor: '#F8FBFE',
            color: '#0369A1',
            fontSize: '12px',
            fontWeight: 800,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <Plus size={12} />
          <span>Canal</span>
        </button>
      </div>

      {/* TOAST & ERREURS */}
      {toast && (
        <div
          style={{
            marginBottom: '12px',
            padding: '10px 14px',
            borderRadius: '12px',
            backgroundColor: '#ECFDF5',
            border: '1px solid #6EE7B7',
            color: '#065F46',
            fontSize: '12px',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
            <CheckCircle2 size={15} color="#059669" />
            {toast}
          </span>
          <button type="button" onClick={() => setToast(null)} style={{ border: 'none', background: 'none', color: '#065F46', cursor: 'pointer' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div
          style={{
            marginBottom: '12px',
            padding: '10px 14px',
            borderRadius: '12px',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#991B1B',
            fontSize: '12px',
            fontWeight: 700,
          }}
        >
          {error}
        </div>
      )}

      {/* LAYOUT SERVEUR DISCORD : SIDEBAR CANAUX (GAUCHE) + CANAL ACTIF (DROITE) */}
      <div className="icomm-layout">
        {/* SIDEBAR SERVEUR CANAUX */}
        <aside className="icomm-sidebar">
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #D7EAF5',
              padding: '12px',
              boxShadow: '0 4px 16px rgba(27, 69, 101, 0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            {/* Vues globales */}
            <button
              type="button"
              onClick={() => {
                setViewScope('all');
                setVisibleLimit(PAGE_SIZE);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: viewScope === 'all' ? '#1B4565' : 'transparent',
                color: viewScope === 'all' ? '#FFFFFF' : '#1E293B',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <MessageSquare size={14} color={viewScope === 'all' ? '#F7AC37' : '#39A9DC'} />
                Tous les échanges
              </span>
              {posts.length > 0 && (
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 800,
                    padding: '1px 7px',
                    borderRadius: '999px',
                    backgroundColor: viewScope === 'all' ? 'rgba(255,255,255,0.2)' : '#F1F5F9',
                    color: viewScope === 'all' ? '#FFFFFF' : '#64748B',
                  }}
                >
                  {posts.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setViewScope('mine');
                setVisibleLimit(PAGE_SIZE);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: viewScope === 'mine' ? '#0097D7' : myMentionCount > 0 ? '#F0F9FF' : 'transparent',
                color: viewScope === 'mine' ? '#FFFFFF' : myMentionCount > 0 ? '#0369A1' : '#1E293B',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <AtSign size={14} color={viewScope === 'mine' ? '#FFFFFF' : '#0097D7'} />
                Mes @mentions
              </span>
              {myMentionCount > 0 && (
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 900,
                    padding: '1px 7px',
                    borderRadius: '999px',
                    backgroundColor: viewScope === 'mine' ? 'rgba(255,255,255,0.24)' : '#0097D7',
                    color: '#FFFFFF',
                  }}
                >
                  {myMentionCount}
                </span>
              )}
            </button>

            {/* Catégories de canaux repliables style Discord */}
            {GROUP_SECTIONS.map((grp) => {
              const list = channelsByGroup[grp.id];
              const isOpen = openGroups[grp.id];
              return (
                <div key={grp.id} style={{ marginTop: '10px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '4px 6px',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenGroups((prev) => ({ ...prev, [grp.id]: !prev[grp.id] }))}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        fontSize: '10px',
                        fontWeight: 900,
                        color: '#64748B',
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                        cursor: 'pointer',
                      }}
                    >
                      {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                      <span>{grp.label}</span>
                    </button>
                    {grp.allowAdd && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewChanGroup('custom');
                          setShowCreateChannel(true);
                        }}
                        title="Créer un canal"
                        style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: '#EBF6FC',
                          color: '#0097D7',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <Plus size={12} />
                      </button>
                    )}
                  </div>

                  {isOpen && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
                      {list.length === 0 && grp.id === 'custom' ? (
                        <div style={{ padding: '4px 8px', fontSize: '11px', color: '#94A3B8', fontStyle: 'italic' }}>
                          Cliquez sur + pour créer un canal
                        </div>
                      ) : (
                        list.map((c) => {
                          const active = viewScope === 'channel' && norm(activeChannelId) === norm(c.id);
                          const cnt = countByChannel.get(norm(c.id)) || 0;
                          return (
                            <div
                              key={c.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '2px',
                                borderRadius: '9px',
                                backgroundColor: active ? c.bg : 'transparent',
                                border: active ? `1px solid ${c.border}` : '1px solid transparent',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => selectChannel(c.id)}
                                style={{
                                  flex: 1,
                                  minWidth: 0,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '6px',
                                  padding: '7px 9px',
                                  border: 'none',
                                  background: 'transparent',
                                  color: active ? c.color : '#334155',
                                  fontSize: '12.5px',
                                  fontWeight: active ? 800 : 600,
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                  <Hash size={13} color={c.color} style={{ flexShrink: 0, opacity: active ? 1 : 0.75 }} />
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {c.label}
                                  </span>
                                </span>
                                {cnt > 0 && (
                                  <span
                                    style={{
                                      fontSize: '10px',
                                      fontWeight: 800,
                                      padding: '1px 6px',
                                      borderRadius: '999px',
                                      backgroundColor: active ? '#FFFFFF' : '#F1F5F9',
                                      color: active ? c.color : '#64748B',
                                      flexShrink: 0,
                                    }}
                                  >
                                    {cnt}
                                  </span>
                                )}
                              </button>
                              {c.isCustom && cnt === 0 && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCustomChannel(c.id)}
                                  title={`Retirer #${c.label}`}
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#94A3B8',
                                    padding: '4px 6px',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                  }}
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* ZONE PRINCIPALE DU CANAL ACTIF */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
          {/* EN-TÊTE DU CANAL + RECHERCHE COMPACTE */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #D7EAF5',
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '15px', fontWeight: 900, color: '#0F172A' }}>
                {currentHeaderTitle}
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '1px' }}>
                {currentHeaderDesc}
              </div>
            </div>

            <div style={{ position: 'relative', width: '240px', maxWidth: '100%', flex: '0 1 240px' }}>
              <Search size={13} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher dans ce fil…"
                style={{
                  width: '100%',
                  height: '34px',
                  paddingLeft: '30px',
                  paddingRight: search ? '26px' : '10px',
                  borderRadius: '10px',
                  border: '1px solid #D7EAF5',
                  backgroundColor: '#F8FBFE',
                  fontSize: '12px',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  style={{
                    position: 'absolute',
                    right: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'none',
                    color: '#94A3B8',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {/* COMPOSITEUR ÉPURÉ STYLE DISCORD (surlignage bleu live sous @Mention !) */}
          <form
            onSubmit={handlePublish}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #CFE3F0',
              padding: '14px 16px',
              boxShadow: '0 4px 18px rgba(27, 69, 101, 0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            {showTitleInput && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Objet court (optionnel)…"
                  autoFocus
                  style={{
                    flex: 1,
                    height: '34px',
                    padding: '0 12px',
                    borderRadius: '10px',
                    border: '1px solid #D7EAF5',
                    backgroundColor: '#F8FBFE',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    color: '#0F172A',
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setTitle('');
                    setShowTitleInput(false);
                  }}
                  style={{ border: 'none', background: 'none', color: '#94A3B8', cursor: 'pointer' }}
                  title="Masquer l'objet"
                >
                  <X size={15} />
                </button>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              <div
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '50%',
                  backgroundColor: myTone.bg,
                  color: myTone.fg,
                  fontSize: '11.5px',
                  fontWeight: 900,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: '3px',
                }}
              >
                {getInitials(currentUserName || 'GF')}
              </div>

              <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                <MentionPickerPopover
                  candidates={composerSuggestions}
                  activeIndex={mentionIdx}
                  onActiveIndexChange={setMentionIdx}
                  onSelect={insertComposerMention}
                  placement="bottom"
                />
                <MentionHighlightTextarea
                  textareaRef={composerTextareaRef}
                  value={message}
                  onChange={(v) => {
                    setMessage(v);
                    setMentionIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (composerSuggestions.length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setMentionIdx((i) => (i + 1) % composerSuggestions.length);
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setMentionIdx((i) => (i - 1 + composerSuggestions.length) % composerSuggestions.length);
                      } else if (e.key === 'Enter' || e.key === 'Tab') {
                        e.preventDefault();
                        insertComposerMention(composerSuggestions[mentionIdx] || composerSuggestions[0]);
                      }
                    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handlePublish();
                    }
                  }}
                  users={directoryUsers}
                  rows={2}
                  minHeight="72px"
                  placeholder={`Écrire dans #${composerChannelObj.id}… (tapez @ pour mentionner un collègue)`}
                />
              </div>
            </div>

            <MentionedChipsBar
              text={message}
              users={directoryUsers}
              onRemove={(u) => setMessage((prev) => removeMentionFromValue(prev, u))}
            />

            {/* Barre d'outils minimaliste du compositeur */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', paddingLeft: '44px' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {/* Bouton @ Mention rapide (remplace l'énorme bloc 18 personnes de la sidebar !) */}
                <div ref={mentionMenuRef} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setMentionMenuOpen((v) => !v);
                      setChannelMenuOpen(false);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '5px 10px',
                      borderRadius: '8px',
                      border: mentionMenuOpen ? '1px solid #0097D7' : '1px solid #E2E8F0',
                      backgroundColor: mentionMenuOpen ? '#EBF6FC' : '#F8FAFC',
                      color: mentionMenuOpen ? '#0369A1' : '#334155',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <AtSign size={13} color="#0097D7" />
                    <span>Mentionner</span>
                  </button>

                  {mentionMenuOpen && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 6px)',
                        left: 0,
                        width: '250px',
                        backgroundColor: '#FFFFFF',
                        borderRadius: '12px',
                        border: '1px solid #CFE3F0',
                        boxShadow: '0 14px 32px rgba(15, 23, 42, 0.14)',
                        padding: '6px',
                        zIndex: 55,
                      }}
                    >
                      <input
                        type="text"
                        autoFocus
                        value={mentionMenuQuery}
                        onChange={(e) => setMentionMenuQuery(e.target.value)}
                        placeholder="Chercher un collègue…"
                        style={{
                          width: '100%',
                          height: '30px',
                          padding: '0 9px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          fontSize: '11.5px',
                          outline: 'none',
                          boxSizing: 'border-box',
                          marginBottom: '5px',
                        }}
                      />
                      <div style={{ maxHeight: '210px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        {filteredQuickMentionUsers.map((u) => {
                          const t = getTone(u.name);
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => appendQuickMention(u)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '6px 8px',
                                borderRadius: '8px',
                                border: 'none',
                                backgroundColor: 'transparent',
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F0F9FF')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <span style={{ width: '22px', height: '22px', borderRadius: '50%', backgroundColor: t.bg, color: t.fg, fontSize: '9.5px', fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                {getInitials(u.name)}
                              </span>
                              <span style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {u.name}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Bouton + Objet optionnel */}
                {!showTitleInput && (
                  <button
                    type="button"
                    onClick={() => setShowTitleInput(true)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '5px 9px',
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      backgroundColor: '#F8FAFC',
                      color: '#475569',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <Type size={12} />
                    <span>Objet</span>
                  </button>
                )}

                {/* Sélecteur custom de canal cible (zéro <select> natif) */}
                {viewScope !== 'channel' && (
                  <div ref={channelMenuRef} style={{ position: 'relative' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setChannelMenuOpen((v) => !v);
                        setMentionMenuOpen(false);
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '5px 10px',
                        borderRadius: '8px',
                        border: `1px solid ${composerChannelObj.border}`,
                        backgroundColor: composerChannelObj.bg,
                        color: composerChannelObj.color,
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <Hash size={12} />
                      <span>{composerChannelObj.id}</span>
                      <ChevronDown size={11} />
                    </button>

                    {channelMenuOpen && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 6px)',
                          left: 0,
                          width: '215px',
                          maxHeight: '260px',
                          overflowY: 'auto',
                          backgroundColor: '#FFFFFF',
                          borderRadius: '12px',
                          border: '1px solid #CFE3F0',
                          boxShadow: '0 14px 32px rgba(15, 23, 42, 0.14)',
                          padding: '5px',
                          zIndex: 55,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '2px',
                        }}
                      >
                        {allChannels.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setTargetChannelId(c.id);
                              setChannelMenuOpen(false);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '6px 9px',
                              borderRadius: '8px',
                              border: 'none',
                              backgroundColor: targetChannelId === c.id ? c.bg : 'transparent',
                              color: targetChannelId === c.id ? c.color : '#334155',
                              fontSize: '12px',
                              fontWeight: targetChannelId === c.id ? 800 : 600,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <Hash size={12} color={c.color} />
                            <span>{c.label}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || (!message.trim() && !title.trim())}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  height: '34px',
                  padding: '0 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #1B4565 0%, #0097D7 100%)',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 900,
                  cursor: submitting || (!message.trim() && !title.trim()) ? 'not-allowed' : 'pointer',
                  opacity: submitting || (!message.trim() && !title.trim()) ? 0.5 : 1,
                }}
              >
                {submitting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                <span>Publier</span>
              </button>
            </div>
          </form>

          {/* FIL DES MESSAGES GIGA CLEAN */}
          {loading ? (
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1px solid #D7EAF5', padding: '44px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
              <Loader2 size={22} className="animate-spin" style={{ margin: '0 auto 8px', color: '#0097D7' }} />
              Chargement du canal…
            </div>
          ) : displayedPosts.length === 0 ? (
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1.5px dashed #CFE3F0', padding: '40px 20px', textAlign: 'center', color: '#64748B', fontSize: '12.5px' }}>
              <Hash size={24} color="#94A3B8" style={{ margin: '0 auto 6px' }} />
              <div style={{ fontWeight: 800, color: '#1B4565', marginBottom: '3px' }}>
                Aucun message dans {currentHeaderTitle}
              </div>
              Lancez la discussion ci-dessus et tapez <strong>@</strong> pour mentionner un collègue.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {displayedPosts.map((post) => {
                const authorTone = getTone(post.author);
                const catTone = getInternalCategoryTone(post.category, customChannels);
                const mentionedMe = isUserMentionedInPost(post);
                const isReplying = replyOpenId === post.id;
                const isThreadExpanded = Boolean(expandedThreads[post.id]) || isReplying;

                const totalReplyCount = post.replies.reduce(
                  (acc, r) => acc + 1 + (r.subReplies?.length || 0),
                  0
                );

                return (
                  <article
                    key={post.id}
                    style={{
                      backgroundColor: mentionedMe ? '#F8FBFE' : '#FFFFFF',
                      borderRadius: '14px',
                      border: mentionedMe ? '1px solid #D5E8F5' : '1px solid #E5EFF6',
                      borderLeft: mentionedMe ? '3px solid #39A9DC' : `3px solid ${catTone.border}`,
                      padding: '14px 16px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '9px',
                    }}
                  >
                    {/* En-tête minimaliste du message */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '50%',
                            backgroundColor: authorTone.bg,
                            color: authorTone.fg,
                            fontSize: '11px',
                            fontWeight: 900,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {getInitials(post.author)}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                          <span style={{ fontSize: '13px', fontWeight: 900, color: '#0F172A' }}>
                            {post.author}
                          </span>
                          {viewScope !== 'channel' && (
                            <button
                              type="button"
                              onClick={() => selectChannel(post.category || 'Général')}
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 800,
                                padding: '1px 7px',
                                borderRadius: '999px',
                                backgroundColor: catTone.bg,
                                color: catTone.color,
                                border: `1px solid ${catTone.border}`,
                                cursor: 'pointer',
                              }}
                            >
                              #{post.category}
                            </button>
                          )}
                          {mentionedMe && (
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                padding: '1px 7px',
                                borderRadius: '999px',
                                backgroundColor: '#EFF7FC',
                                color: '#1B4565',
                                border: '1px solid #D5E8F5',
                              }}
                            >
                              @ Mentionné
                            </span>
                          )}
                        </div>
                      </div>

                      <span style={{ fontSize: '11px', color: '#94A3B8', fontWeight: 600 }}>
                        {formatRelativeDateFr(post.createdAt || post.date)}
                      </span>
                    </div>

                    {/* Corps du message (avec pilules bleues style Discord) */}
                    <div style={{ paddingLeft: '41px' }}>
                      {post.title && post.title !== post.message && (
                        <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#1B4565', marginBottom: '3px' }}>
                          {post.title}
                        </div>
                      )}
                      <div style={{ fontSize: '13px', color: '#1E293B', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
                        {renderTextWithMentionPills(post.message || post.title, directoryUsers)}
                      </div>
                    </div>

                    {/* Pied compact : fil de réponses repliable + répondre */}
                    <div style={{ paddingLeft: '41px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      {totalReplyCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedThreads((prev) => ({ ...prev, [post.id]: !isThreadExpanded }))
                          }
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 9px',
                            borderRadius: '8px',
                            border: '1px solid #DCEAF4',
                            backgroundColor: '#F6FAFD',
                            color: '#1B4565',
                            fontSize: '11px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          <MessageSquare size={11} color="#39A9DC" />
                          <span>
                            {totalReplyCount} réponse{totalReplyCount > 1 ? 's' : ''} · {isThreadExpanded ? 'Masquer' : 'Voir le fil'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setReplyTarget(null);
                          setReplyOpenId(isReplying && !replyTarget ? null : post.id);
                          setReplyText('');
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '4px 8px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: isReplying && !replyTarget ? '#EBF6FC' : 'transparent',
                          color: isReplying && !replyTarget ? '#0369A1' : '#64748B',
                          fontSize: '11px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        <MessageSquareReply size={12} />
                        <span>Répondre</span>
                      </button>
                    </div>

                    {/* Réponses & réponses de réponses (Updates + Replies natives Monday) */}
                    {isThreadExpanded && post.replies.length > 0 && (
                      <div
                        style={{
                          marginLeft: '41px',
                          paddingLeft: '12px',
                          borderLeft: '2px solid #E2EEF6',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '7px',
                        }}
                      >
                        {post.replies.map((r) => {
                          const rt = getTone(r.author);
                          const replyMentionsMe =
                            Boolean(myFirst && myFirst.length >= 3 && norm(r.body).includes(`@${myFirst}`));
                          const subs = r.subReplies || [];
                          return (
                            <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                              <div
                                style={{
                                  padding: '8px 11px',
                                  borderRadius: '10px',
                                  backgroundColor: replyMentionsMe ? '#F8FBFE' : '#FAFBFD',
                                  border: replyMentionsMe ? '1px solid #D5E8F5' : '1px solid #E8F0F6',
                                  borderLeft: replyMentionsMe ? '2.5px solid #39A9DC' : undefined,
                                  fontSize: '12.5px',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '2px' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 800, color: '#0F172A', fontSize: '12px' }}>
                                    <span style={{ width: '18px', height: '18px', borderRadius: '50%', backgroundColor: rt.bg, color: rt.fg, fontSize: '8.5px', fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                      {getInitials(r.author)}
                                    </span>
                                    {r.author}
                                  </span>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '10.5px', color: '#94A3B8' }}>
                                      {formatRelativeDateFr(r.createdAt)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyOpenId(post.id);
                                        setReplyTarget({ updateId: r.id, author: r.author });
                                        setExpandedThreads((prev) => ({ ...prev, [post.id]: true }));
                                        setReplyText('');
                                      }}
                                      style={{
                                        border: 'none',
                                        background: 'transparent',
                                        color: '#64748B',
                                        fontSize: '10.5px',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                        padding: 0,
                                      }}
                                      title={`Répondre directement à ${r.author}`}
                                    >
                                      Répondre
                                    </button>
                                  </div>
                                </div>
                                <div style={{ color: '#334155', lineHeight: 1.48, whiteSpace: 'pre-wrap' }}>
                                  {renderTextWithMentionPills(r.body, directoryUsers)}
                                </div>
                              </div>

                              {/* Réponses de réponse (niveau 2 natif Monday parent_id) */}
                              {subs.length > 0 && (
                                <div
                                  style={{
                                    marginLeft: '18px',
                                    paddingLeft: '10px',
                                    borderLeft: '2px solid #E5EFF6',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                  }}
                                >
                                  {subs.map((sr) => {
                                    const srt = getTone(sr.author);
                                    const srMentionsMe =
                                      Boolean(myFirst && myFirst.length >= 3 && norm(sr.body).includes(`@${myFirst}`));
                                    return (
                                      <div
                                        key={sr.id}
                                        style={{
                                          padding: '6px 10px',
                                          borderRadius: '9px',
                                          backgroundColor: srMentionsMe ? '#F8FBFE' : '#FFFFFF',
                                          border: srMentionsMe ? '1px solid #D5E8F5' : '1px solid #EDF2F7',
                                          borderLeft: srMentionsMe ? '2.5px solid #39A9DC' : undefined,
                                          fontSize: '12px',
                                        }}
                                      >
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '2px' }}>
                                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 800, color: '#0F172A', fontSize: '11.5px' }}>
                                            <span style={{ width: '16px', height: '16px', borderRadius: '50%', backgroundColor: srt.bg, color: srt.fg, fontSize: '8px', fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                              {getInitials(sr.author)}
                                            </span>
                                            {sr.author}
                                          </span>
                                          <span style={{ fontSize: '10px', color: '#94A3B8' }}>
                                            {formatRelativeDateFr(sr.createdAt)}
                                          </span>
                                        </div>
                                        <div style={{ color: '#475569', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                                          {renderTextWithMentionPills(sr.body, directoryUsers)}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Zone réponse rapide avec surlignage bleu doux + cible réponse de réponse */}
                    {isReplying && (
                      <div
                        style={{
                          marginLeft: '41px',
                          position: 'relative',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '7px',
                          backgroundColor: '#F8FBFE',
                          padding: '10px',
                          borderRadius: '12px',
                          border: '1px solid #D5E6F2',
                        }}
                      >
                        {replyTarget && (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: '#1B4565', fontWeight: 700, padding: '0 2px' }}>
                            <span>↳ En réponse au commentaire de <strong>{replyTarget.author}</strong></span>
                            <button
                              type="button"
                              onClick={() => setReplyTarget(null)}
                              style={{ border: 'none', background: 'transparent', color: '#64748B', fontSize: '11px', cursor: 'pointer', padding: 0 }}
                            >
                              Répondre au message principal
                            </button>
                          </div>
                        )}
                        <MentionPickerPopover
                          candidates={replySuggestions}
                          activeIndex={replyMentionIdx}
                          onActiveIndexChange={setReplyMentionIdx}
                          onSelect={(u) => {
                            setReplyText((prev) => applyMentionToValue(prev, u));
                            setReplyMentionIdx(0);
                          }}
                          placement="top"
                        />
                        <MentionHighlightTextarea
                          value={replyText}
                          onChange={(v) => {
                            setReplyText(v);
                            setReplyMentionIdx(0);
                          }}
                          onKeyDown={(e) => {
                            if (replySuggestions.length > 0) {
                              if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                setReplyMentionIdx((i) => (i + 1) % replySuggestions.length);
                              } else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                setReplyMentionIdx((i) => (i - 1 + replySuggestions.length) % replySuggestions.length);
                              } else if (e.key === 'Enter' || e.key === 'Tab') {
                                e.preventDefault();
                                const u = replySuggestions[replyMentionIdx] || replySuggestions[0];
                                setReplyText((prev) => applyMentionToValue(prev, u));
                                setReplyMentionIdx(0);
                              }
                            } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                              e.preventDefault();
                              void handleSendReply(post);
                            }
                          }}
                          users={directoryUsers}
                          rows={2}
                          minHeight="58px"
                          placeholder="Écrire une réponse… (tapez @ pour mentionner)"
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyOpenId(null);
                              setReplyTarget(null);
                            }}
                            style={{ padding: '5px 10px', borderRadius: '8px', border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#64748B', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            disabled={sendingReply || !replyText.trim()}
                            onClick={() => void handleSendReply(post)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '5px 12px',
                              borderRadius: '8px',
                              border: 'none',
                              backgroundColor: '#1B4565',
                              color: '#FFFFFF',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              cursor: sendingReply || !replyText.trim() ? 'not-allowed' : 'pointer',
                              opacity: sendingReply || !replyText.trim() ? 0.5 : 1,
                            }}
                          >
                            {sendingReply ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                            <span>Envoyer</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}

              {/* Pagination douce pour éviter de surcharger la page */}
              {filteredPosts.length > visibleLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
                  style={{
                    alignSelf: 'center',
                    marginTop: '4px',
                    padding: '8px 18px',
                    borderRadius: '999px',
                    border: '1px solid #CFE3F0',
                    backgroundColor: '#FFFFFF',
                    color: '#1B4565',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Afficher les messages plus anciens ({filteredPosts.length - visibleLimit} restants)
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* MODALE CRÉATION DE CANAL (STYLE SERVEUR DISCORD) */}
      {showCreateChannel && (
        <div
          className="facility-modal-overlay"
          onClick={() => setShowCreateChannel(false)}
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.42)', backdropFilter: 'blur(2px)', zIndex: 310 }}
        >
          <form
            onSubmit={handleCreateChannel}
            onClick={(e) => e.stopPropagation()}
            className="modal-spring-in"
            style={{
              width: '440px',
              maxWidth: '100%',
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              border: '1px solid #CFE3F0',
              boxShadow: '0 22px 54px rgba(15, 23, 42, 0.24)',
              padding: '20px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 900, color: '#1B4565', display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                <Hash size={17} color="#0097D7" />
                Créer un canal de discussion
              </h2>
              <button type="button" onClick={() => setShowCreateChannel(false)} style={{ border: 'none', background: 'none', color: '#64748B', cursor: 'pointer' }}>
                <X size={17} />
              </button>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                Nom du canal *
              </label>
              <div style={{ position: 'relative' }}>
                <Hash size={14} color="#0097D7" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  autoFocus
                  required
                  value={newChanName}
                  onChange={(e) => setNewChanName(e.target.value)}
                  placeholder="Ex : Projet QR Code, Astuces Monday, Accueil…"
                  style={{
                    width: '100%',
                    height: '38px',
                    paddingLeft: '30px',
                    paddingRight: '12px',
                    borderRadius: '10px',
                    border: '1.5px solid #CFE3F0',
                    fontSize: '13px',
                    fontWeight: 700,
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '5px' }}>
                Description courte (optionnel)
              </label>
              <input
                type="text"
                value={newChanDesc}
                onChange={(e) => setNewChanDesc(e.target.value)}
                placeholder="À quoi sert ce canal ?"
                style={{
                  width: '100%',
                  height: '36px',
                  padding: '0 12px',
                  borderRadius: '10px',
                  border: '1px solid #D7EAF5',
                  fontSize: '12.5px',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                Catégorie dans le menu
              </label>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {(
                  [
                    ['general', 'Discussions générales'],
                    ['poles', 'Canaux par pôle'],
                    ['custom', 'Canaux d’équipe'],
                  ] as const
                ).map(([gid, glabel]) => (
                  <button
                    key={gid}
                    type="button"
                    onClick={() => setNewChanGroup(gid)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '999px',
                      border: newChanGroup === gid ? '1.5px solid #0097D7' : '1px solid #E2E8F0',
                      backgroundColor: newChanGroup === gid ? '#EBF6FC' : '#F8FAFC',
                      color: newChanGroup === gid ? '#0369A1' : '#475569',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {glabel}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                Couleur du #
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {CUSTOM_CHANNEL_PALETTE.map((pal, idx) => (
                  <button
                    key={pal.name}
                    type="button"
                    onClick={() => setNewChanColorIdx(idx)}
                    title={pal.name}
                    style={{
                      width: '26px',
                      height: '26px',
                      borderRadius: '50%',
                      backgroundColor: pal.color,
                      border: newChanColorIdx === idx ? '3px solid #0F172A' : '2px solid #FFFFFF',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.16)',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
              <button
                type="button"
                onClick={() => setShowCreateChannel(false)}
                style={{ padding: '8px 14px', borderRadius: '10px', border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#64748B', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={newChanName.trim().length < 2}
                style={{
                  padding: '8px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#1B4565',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 900,
                  cursor: newChanName.trim().length < 2 ? 'not-allowed' : 'pointer',
                  opacity: newChanName.trim().length < 2 ? 0.5 : 1,
                }}
              >
                Créer le canal
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
