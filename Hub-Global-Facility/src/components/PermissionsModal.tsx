import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Briefcase,
  BookUser,
  Check,
  ClipboardCheck,
  ExternalLink,
  Landmark,
  Link2,
  Loader2,
  PackageSearch,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  UserPlus,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  HUB_DEFINITIONS,
  HubKey,
  PERMISSIONS_BOARD_URL,
} from '../config/hubPermissions';
import {
  addPermissionUserRow,
  archivePermissionUserRow,
  fetchAllPermissionsRows,
  MondayAccountUser,
  PermissionRow,
  syncMissingMondayUsersToPermissions,
  updatePermissionCell,
} from '../services/permissionsService';
import {
  AccessSyncSummary,
  syncAllAllowedHubsForUser,
  syncHubToggleToMonday,
} from '../services/mondayAccessSyncService';

interface PermissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  monday: any;
  onPermissionsChanged: () => void;
}

const PERMISSION_COLUMN_META: Record<
  HubKey,
  { short: string; title: string; subtitle: string; icon: LucideIcon; color: string }
> = {
  secteurs: { short: 'Secteurs', title: 'R. Secteur', subtitle: 'Animatrices', icon: ClipboardCheck, color: '#3989B7' },
  atelier: { short: 'Matériels', title: 'Matériels', subtitle: 'Parc · Christophe', icon: Wrench, color: '#0284C7' },
  facturation: { short: 'Factur.', title: 'Fact. Véhicules', subtitle: 'Énergie · Christine', icon: Receipt, color: '#1B4565' },
  fournisseurs: { short: 'Fourn.', title: 'Fournisseurs', subtitle: 'SAV & Partenaires', icon: PackageSearch, color: '#475569' },
  communication: { short: 'Contacts', title: 'Contacts Clients', subtitle: 'Annuaire · Léa', icon: BookUser, color: '#D66927' },
  direction: { short: 'Véhicules', title: 'Véhicules', subtitle: 'Flotte & GPS · Vincent', icon: Truck, color: '#1B4565' },
  commercial: { short: 'Commerc.', title: 'Commercial', subtitle: 'Portefeuille & Prospection', icon: Briefcase, color: '#B87414' },
  finance: { short: 'Finance', title: 'Finance', subtitle: 'Direction & Budget', icon: Landmark, color: '#7C3AED' },
  salaries: { short: 'Salariés', title: 'Salariés', subtitle: 'Enchantement RH', icon: Users, color: '#0E7042' },
  qhse: { short: 'QHSE', title: 'QHSE', subtitle: 'Sécurité · Fiona', icon: ShieldCheck, color: '#059669' },
  bdese: { short: 'BDESE', title: 'BDESE & RH', subtitle: 'CSE · Océane', icon: BarChart3, color: '#0F766E' },
};

const AVATAR_PALETTE = [
  { bg: '#E0F2FE', fg: '#0369A1' },
  { bg: '#DCFCE7', fg: '#15803D' },
  { bg: '#FEF3C7', fg: '#B45309' },
  { bg: '#EDE9FE', fg: '#6D28D9' },
  { bg: '#FCE7F3', fg: '#BE185D' },
  { bg: '#FFEDD5', fg: '#C2410C' },
];

function getAvatarStyle(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length];
}

function getInitials(name: string): string {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function PermissionsModal({
  isOpen,
  onClose,
  monday,
  onPermissionsChanged,
}: PermissionsModalProps) {
  const [rows, setRows] = useState<PermissionRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'unconfigured' | 'viewers' | 'members'>('all');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [autoSyncMonday, setAutoSyncMonday] = useState<boolean>(true);
  const [allowAutoRemove, setAllowAutoRemove] = useState<boolean>(true);
  const [syncingUserId, setSyncingUserId] = useState<string | null>(null);
  const [syncingDirectory, setSyncingDirectory] = useState<boolean>(false);
  const [mondayUsersByEmail, setMondayUsersByEmail] = useState<Map<string, MondayAccountUser>>(new Map());
  const [hasRoleInfo, setHasRoleInfo] = useState<boolean>(false);
  const [missingUsersReadScope, setMissingUsersReadScope] = useState<boolean>(false);
  const [freshlyAddedIds, setFreshlyAddedIds] = useState<Set<string>>(new Set());
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<{
    type: 'ok' | 'warn';
    text: string;
    missingScopes?: string[];
  } | null>(null);

  const formatSyncFeedback = (userName: string, summary: AccessSyncSummary) => {
    if (!summary.userFound) {
      return {
        type: 'warn' as const,
        text: `Droits Hub enregistrés, mais aucun compte Monday actif trouvé pour « ${userName} » (sync tableaux ignorée).`,
      };
    }
    const parts: string[] = [];
    if (summary.addedWorkspaces.length > 0) parts.push(`+${summary.addedWorkspaces.length} espace(s)`);
    if (summary.addedBoards.length > 0) parts.push(`+${summary.addedBoards.length} tableau(x)`);
    if (summary.removedWorkspaces.length > 0) parts.push(`-${summary.removedWorkspaces.length} espace(s) fermé(s)`);
    if (summary.removedBoards.length > 0) parts.push(`-${summary.removedBoards.length} tableau(x)`);
    if (summary.protectedSharedCount > 0) parts.push(`${summary.protectedSharedCount} partagé(s) protégé(s)`);
    if (summary.skippedOwnerCount > 0) parts.push(`${summary.skippedOwnerCount} propriétaire(s) conservé(s)`);

    if (summary.missingScopes.length > 0) {
      return {
        type: 'warn' as const,
        text: `Droits Hub enregistrés pour ${summary.mondayUserName || userName}. Vérifiez les scopes OAuth dans Monday Developers :`,
        missingScopes: summary.missingScopes,
      };
    }
    if (summary.errors.length > 0) {
      return {
        type: 'warn' as const,
        text: `Sync partielle (${summary.mondayUserName || userName})${parts.length ? ` : ${parts.join(' · ')}` : ''} — Erreurs : ${summary.errors.slice(0, 3).join(' | ')}`,
      };
    }
    const boardDetail =
      summary.addedBoards.length > 0 ? ` (${summary.addedBoards.join(', ')})` : '';
    return {
      type: 'ok' as const,
      text: `Sync Monday OK (${summary.mondayUserName || userName}) : ${parts.length ? parts.join(' · ') : 'accès déjà à jour'}${boardDetail}.`,
    };
  };

  const duplicateEmails = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach((r) => {
      const em = r.email.toLowerCase().trim();
      if (!em) return;
      counts.set(em, (counts.get(em) || 0) + 1);
    });
    const dupes = new Set<string>();
    counts.forEach((count, em) => {
      if (count > 1) dupes.add(em);
    });
    return dupes;
  }, [rows]);

  const loadRows = async (force = false) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchAllPermissionsRows(monday, force);
      setRows(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de charger les autorisations depuis Monday.');
    } finally {
      setLoading(false);
    }
  };

  const runMondayDirectorySync = async (silentIfNone = false) => {
    setSyncingDirectory(true);
    setErrorMsg(null);
    try {
      const res = await syncMissingMondayUsersToPermissions(monday);
      setRows(res.rows);
      setHasRoleInfo(res.hasRoleInfo);
      setMissingUsersReadScope(res.missingUsersReadScope);
      const map = new Map<string, MondayAccountUser>();
      res.mondayUsers.forEach((u) => {
        if (u.email) map.set(u.email.toLowerCase().trim(), u);
      });
      setMondayUsersByEmail(map);
      if (res.added.length > 0) {
        setFreshlyAddedIds(new Set(res.added.map((a) => a.itemId)));
        setSyncNotice({
          type: 'ok',
          text: `${res.added.length} nouveau(x) compte(s) Monday ajouté(s) automatiquement (${res.added.map((a) => a.userName).join(', ')}) — cochez leurs Hubs ci-dessous.`,
        });
        onPermissionsChanged();
      } else if (!silentIfNone) {
        setSyncNotice({
          type: 'ok',
          text: `Tous les comptes Monday (${res.mondayUsers.length}) sont déjà présents dans le tableau d’autorisations.`,
        });
      }
    } catch (err: any) {
      if (!silentIfNone) {
        setErrorMsg(err?.message || 'Synchronisation des comptes Monday impossible.');
      }
    } finally {
      setSyncingDirectory(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      void runMondayDirectorySync(true).finally(() => setLoading(false));
    }
  }, [isOpen]);

  const counts = useMemo(() => {
    let unconfigured = 0;
    let viewers = 0;
    let members = 0;
    rows.forEach((r) => {
      const activeCount = Object.values(r.permissions).filter(Boolean).length;
      if (activeCount === 0) unconfigured++;
      const acc = r.email ? mondayUsersByEmail.get(r.email.toLowerCase().trim()) : undefined;
      if (acc?.isViewOnly) viewers++;
      else members++;
    });
    return { total: rows.length, unconfigured, viewers, members };
  }, [rows, mondayUsersByEmail]);

  const filteredRows = useMemo(() => {
    const q = search.toLowerCase().trim();
    return rows
      .filter((r) => {
        if (q && !r.userName.toLowerCase().includes(q) && !r.email.toLowerCase().includes(q)) {
          return false;
        }
        const activeCount = Object.values(r.permissions).filter(Boolean).length;
        const acc = r.email ? mondayUsersByEmail.get(r.email.toLowerCase().trim()) : undefined;
        if (roleFilter === 'unconfigured' && activeCount > 0) return false;
        if (roleFilter === 'viewers' && !acc?.isViewOnly) return false;
        if (roleFilter === 'members' && acc?.isViewOnly) return false;
        return true;
      })
      .sort((a, b) => {
        // Remonte les comptes "À configurer" (0 Hub) en haut quand on filtre ou qu'ils viennent d'être ajoutés
        const aFresh = freshlyAddedIds.has(a.itemId) ? 0 : 1;
        const bFresh = freshlyAddedIds.has(b.itemId) ? 0 : 1;
        if (aFresh !== bFresh) return aFresh - bFresh;
        return a.userName.localeCompare(b.userName, 'fr');
      });
  }, [rows, search, roleFilter, mondayUsersByEmail, freshlyAddedIds]);

  const handleToggle = async (row: PermissionRow, hubKey: HubKey) => {
    const nextVal = !row.permissions[hubKey];
    const nextPerms = { ...row.permissions, [hubKey]: nextVal };
    const cellKey = `${row.itemId}:${hubKey}`;
    setSavingKey(cellKey);
    setErrorMsg(null);
    setSyncNotice(null);

    setRows((prev) =>
      prev.map((r) => (r.itemId === row.itemId ? { ...r, permissions: nextPerms } : r))
    );

    try {
      await updatePermissionCell(monday, row.itemId, hubKey, nextVal);
      onPermissionsChanged();

      if (autoSyncMonday) {
        const syncRes = await syncHubToggleToMonday(monday, {
          userName: row.userName,
          email: row.email,
          toggledHub: hubKey,
          nextEnabled: nextVal,
          updatedPermissions: nextPerms,
          allowRemovals: allowAutoRemove,
        });
        const feedback = formatSyncFeedback(row.userName, syncRes);
        const acc = row.email ? mondayUsersByEmail.get(row.email.toLowerCase().trim()) : undefined;
        const writeHubs: HubKey[] = ['secteurs', 'atelier', 'facturation', 'communication', 'commercial', 'salaries', 'qhse', 'bdese'];
        if (nextVal && acc?.isViewOnly && writeHubs.includes(hubKey)) {
          setSyncNotice({
            type: 'warn',
            text: `${feedback.text} — 👁️ ${row.userName} est « Observateur » (lecture seule) sur Monday : s’il/elle doit saisir ou importer des données, passez son rôle en « Utilisateur » via Rôles Monday.`,
            missingScopes: feedback.missingScopes,
          });
        } else {
          setSyncNotice(feedback);
        }
      }
    } catch (err: any) {
      setRows((prev) =>
        prev.map((r) =>
          r.itemId === row.itemId
            ? { ...r, permissions: { ...r.permissions, [hubKey]: !nextVal } }
            : r
        )
      );
      setErrorMsg(err?.message || 'Erreur lors de la mise à jour Monday.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSyncRowAll = async (row: PermissionRow) => {
    setSyncingUserId(row.itemId);
    setSyncNotice(null);
    setErrorMsg(null);
    try {
      const syncRes = await syncAllAllowedHubsForUser(monday, {
        userName: row.userName,
        email: row.email,
        permissions: row.permissions,
      });
      setSyncNotice(formatSyncFeedback(row.userName, syncRes));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors de la synchronisation Monday.');
    } finally {
      setSyncingUserId(null);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    const cleanEmail = newEmail.toLowerCase().trim();
    if (cleanEmail) {
      const existing = rows.find((r) => r.email.toLowerCase().trim() === cleanEmail);
      if (existing) {
        setErrorMsg(
          `L’adresse « ${newEmail.trim()} » existe déjà pour ${existing.userName}. Modifiez directement sa ligne ci-dessous.`
        );
        setSearch(cleanEmail);
        setHighlightedItemId(existing.itemId);
        window.setTimeout(() => setHighlightedItemId(null), 4000);
        return;
      }
    }

    setAdding(true);
    setErrorMsg(null);
    try {
      const created = await addPermissionUserRow(monday, newName, newEmail, false);
      if (created) {
        setRows((prev) => [...prev, created]);
        setFreshlyAddedIds((prev) => new Set(prev).add(created.itemId));
        setNewName('');
        setNewEmail('');
        setShowManualAdd(false);
        onPermissionsChanged();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible d’ajouter ce collaborateur.');
    } finally {
      setAdding(false);
    }
  };

  const handleArchiveUser = async (row: PermissionRow) => {
    setDeletingId(row.itemId);
    setErrorMsg(null);
    try {
      await archivePermissionUserRow(monday, row.itemId);
      setRows((prev) => prev.filter((r) => r.itemId !== row.itemId));
      setConfirmDeleteId(null);
      onPermissionsChanged();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de retirer ce collaborateur.');
    } finally {
      setDeletingId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="modal-backdrop-in facility-modal-overlay"
      style={{
        backgroundColor: 'rgba(15, 23, 42, 0.58)',
        backdropFilter: 'blur(6px)',
        zIndex: 260,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-spring-in"
        style={{
          width: 'min(97vw, 1340px)',
          maxWidth: '100%',
          maxHeight: '92vh',
          backgroundColor: '#FFFFFF',
          borderRadius: '20px',
          border: '1px solid #D7EAF5',
          boxShadow: '0 24px 64px rgba(15, 23, 42, 0.30)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header épuré */}
        <div
          style={{
            padding: '16px 22px',
            background: 'linear-gradient(135deg, #1B4565 0%, #24618E 65%, #3989B7 100%)',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '11px',
                backgroundColor: 'rgba(247, 172, 55, 0.22)',
                border: '1px solid rgba(247, 172, 55, 0.55)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <ShieldCheck size={20} color="#F7AC37" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 900, color: '#FFFFFF' }}>
                  Accès &amp; Autorisations des Hubs
                </h2>
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(255,255,255,0.16)',
                    fontSize: '11px',
                    fontWeight: 800,
                  }}
                >
                  {counts.total} comptes
                </span>
                {counts.unconfigured > 0 && (
                  <button
                    type="button"
                    onClick={() => setRoleFilter(roleFilter === 'unconfigured' ? 'all' : 'unconfigured')}
                    style={{
                      padding: '2px 9px',
                      borderRadius: '999px',
                      border: '1px solid rgba(254, 243, 199, 0.7)',
                      backgroundColor: '#F7AC37',
                      color: '#1B4565',
                      fontSize: '11px',
                      fontWeight: 900,
                      cursor: 'pointer',
                    }}
                  >
                    {counts.unconfigured} à configurer
                  </button>
                )}
              </div>
              <p style={{ margin: '2px 0 0 0', fontSize: '11.5px', color: 'rgba(255,255,255,0.82)' }}>
                Les nouveaux comptes Monday (membres &amp; observateurs) sont détectés automatiquement · Activez chaque Hub d’un clic.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <button
              type="button"
              onClick={() => void runMondayDirectorySync(false)}
              disabled={syncingDirectory || loading}
              title="Importer automatiquement tout nouvel utilisateur Monday (membre ou observateur)"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '9px',
                border: '1px solid rgba(255,255,255,0.28)',
                backgroundColor: 'rgba(255,255,255,0.14)',
                color: '#FFFFFF',
                fontSize: '11.5px',
                fontWeight: 800,
                cursor: syncingDirectory ? 'wait' : 'pointer',
              }}
            >
              {syncingDirectory ? <Loader2 size={13} className="animate-spin" /> : <UserPlus size={13} />}
              <span>Sync comptes Monday</span>
            </button>

            <a
              href="https://groupefacility.monday.com/admin/users"
              target="_blank"
              rel="noopener noreferrer"
              title="Basculer un compte Observateur en Utilisateur dans l'administration Monday"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '9px',
                border: '1px solid rgba(254, 243, 199, 0.35)',
                backgroundColor: 'rgba(247, 172, 55, 0.18)',
                color: '#FEF3C7',
                fontSize: '11.5px',
                fontWeight: 800,
                textDecoration: 'none',
              }}
            >
              <span>Rôles Monday</span>
              <ExternalLink size={12} />
            </a>

            <a
              href={PERMISSIONS_BOARD_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="Ouvrir le tableau source Autorisations Hubs sur Monday"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '9px',
                backgroundColor: 'rgba(255,255,255,0.10)',
                color: '#FFFFFF',
                fontSize: '11.5px',
                fontWeight: 700,
                textDecoration: 'none',
              }}
            >
              <span>Monday</span>
              <ExternalLink size={12} />
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '9px',
                border: 'none',
                backgroundColor: 'rgba(255,255,255,0.14)',
                color: '#FFFFFF',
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

        {/* Barre filtres + options sync */}
        <div
          style={{
            padding: '10px 20px',
            backgroundColor: '#F8FBFE',
            borderBottom: '1px solid #E2EEF6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 320px' }}>
            <div style={{ position: 'relative', flex: '1 1 180px', maxWidth: '250px' }}>
              <Search size={13} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher nom ou e-mail…"
                style={{
                  width: '100%',
                  height: '32px',
                  padding: '0 10px 0 30px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '12px',
                  backgroundColor: '#FFFFFF',
                  color: '#1B4565',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div
              style={{
                display: 'inline-flex',
                gap: '2px',
                padding: '3px',
                borderRadius: '9px',
                backgroundColor: '#FFFFFF',
                border: '1px solid #D7EAF5',
              }}
            >
              {(
                [
                  { id: 'all' as const, label: `Tous (${counts.total})` },
                  { id: 'unconfigured' as const, label: `À configurer (${counts.unconfigured})` },
                  { id: 'viewers' as const, label: hasRoleInfo ? `Observateurs (${counts.viewers})` : 'Observateurs (—)' },
                  { id: 'members' as const, label: hasRoleInfo ? `Membres (${counts.members})` : 'Membres (—)' },
                ]
              ).map((tab) => {
                const active = roleFilter === tab.id;
                const highlightPending = tab.id === 'unconfigured' && counts.unconfigured > 0 && !active;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRoleFilter(tab.id)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: active ? '#1B4565' : highlightPending ? '#EFF6FF' : 'transparent',
                      color: active ? '#FFFFFF' : highlightPending ? '#1D4ED8' : '#475569',
                      fontSize: '11px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <label
              title="Abonner/désabonner automatiquement le collaborateur sur les tableaux Monday liés à chaque Hub"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 9px',
                borderRadius: '8px',
                border: autoSyncMonday ? '1px solid #6EE7B7' : '1px solid #CBD5E1',
                backgroundColor: autoSyncMonday ? '#ECFDF5' : '#FFFFFF',
                color: autoSyncMonday ? '#047857' : '#64748B',
                fontSize: '11px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={autoSyncMonday}
                onChange={(e) => setAutoSyncMonday(e.target.checked)}
                style={{ accentColor: '#059669' }}
              />
              <Link2 size={12} />
              <span>Sync tableaux Monday</span>
            </label>

            {autoSyncMonday && (
              <label
                title="Si décoché : mode ajouts seuls (ne retire jamais un abonnement existant)"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#64748B',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={allowAutoRemove}
                  onChange={(e) => setAllowAutoRemove(e.target.checked)}
                  style={{ accentColor: '#1B4565' }}
                />
                <span>Retirer si OFF</span>
              </label>
            )}

            <button
              type="button"
              onClick={() => loadRows(true)}
              disabled={loading}
              title="Actualiser"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                backgroundColor: '#FFFFFF',
                color: '#3989B7',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: loading ? 'wait' : 'pointer',
              }}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {missingUsersReadScope && !hasRoleInfo && (
          <div
            style={{
              padding: '8px 20px',
              backgroundColor: '#FFFBEB',
              color: '#92400E',
              borderBottom: '1px solid #FDE68A',
              fontSize: '11.5px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <AlertTriangle size={14} />
            <span>
              Détection des rôles Observateur / Membre indisponible : activez le scope OAuth{' '}
              <code style={{ padding: '1px 6px', borderRadius: '5px', backgroundColor: '#FEF3C7', fontWeight: 900 }}>
                users:read
              </code>{' '}
              dans Monday Developers → OAuth &amp; Permissions.
            </span>
          </div>
        )}

        {syncNotice && (
          <div
            style={{
              padding: '8px 20px',
              backgroundColor: syncNotice.type === 'ok' ? '#ECFDF5' : '#FFFBEB',
              color: syncNotice.type === 'ok' ? '#047857' : '#92400E',
              borderBottom: `1px solid ${syncNotice.type === 'ok' ? '#A7F3D0' : '#FDE68A'}`,
              fontSize: '11.5px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
              {syncNotice.type === 'ok' ? <Check size={14} /> : <AlertTriangle size={14} />}
              <span>{syncNotice.text}</span>
              {syncNotice.missingScopes && syncNotice.missingScopes.length > 0 && (
                <code style={{ padding: '2px 7px', borderRadius: '6px', backgroundColor: '#FEF3C7', color: '#78350F', fontWeight: 900 }}>
                  {syncNotice.missingScopes.join(' · ')}
                </code>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              style={{ border: 'none', backgroundColor: 'transparent', color: 'inherit', cursor: 'pointer', fontWeight: 900 }}
            >
              ✕
            </button>
          </div>
        )}

        {errorMsg && (
          <div style={{ padding: '9px 20px', backgroundColor: '#FEF2F2', color: '#DC2626', fontSize: '12px', fontWeight: 700, borderBottom: '1px solid #FECACA' }}>
            {errorMsg}
          </div>
        )}

        {/* Matrice moderne à interrupteurs (0 scroll horizontal sur PC) */}
        <div style={{ flex: 1, overflow: 'auto', padding: '0' }}>
          {loading && rows.length === 0 ? (
            <div style={{ padding: '48px 0', textAlign: 'center', color: '#64748B', fontSize: '13px', fontWeight: 700 }}>
              <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px', color: '#39A9DC' }} />
              Synchronisation des comptes et autorisations…
            </div>
          ) : filteredRows.length === 0 ? (
            <div style={{ padding: '44px 20px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
              Aucun collaborateur dans ce filtre.
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '12px', tableLayout: 'auto' }}>
              <thead style={{ position: 'sticky', top: 0, zIndex: 12 }}>
                <tr style={{ backgroundColor: '#F4F9FC' }}>
                  <th
                    style={{
                      position: 'sticky',
                      left: 0,
                      zIndex: 15,
                      padding: '11px 16px',
                      textAlign: 'left',
                      color: '#1B4565',
                      fontWeight: 900,
                      fontSize: '11px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.3px',
                      minWidth: '220px',
                      backgroundColor: '#F4F9FC',
                      borderBottom: '1.5px solid #D7EAF5',
                      borderRight: '1px solid #E2EEF6',
                    }}
                  >
                    Collaborateur
                  </th>
                  {HUB_DEFINITIONS.map((h) => {
                    const meta = PERMISSION_COLUMN_META[h.key];
                    const ColIcon = meta.icon;
                    return (
                      <th
                        key={h.key}
                        title={`${meta.title} (${meta.subtitle}) — ${h.description}`}
                        style={{
                          padding: '9px 4px',
                          textAlign: 'center',
                          width: '74px',
                          minWidth: '66px',
                          backgroundColor: '#F4F9FC',
                          borderBottom: '1.5px solid #D7EAF5',
                          verticalAlign: 'middle',
                          cursor: 'help',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                          <span
                            style={{
                              width: '24px',
                              height: '24px',
                              borderRadius: '7px',
                              backgroundColor: '#FFFFFF',
                              border: '1px solid #D7EAF5',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <ColIcon size={12} color={meta.color} />
                          </span>
                          <span style={{ color: '#1B4565', fontWeight: 800, fontSize: '10.5px', lineHeight: 1.1, whiteSpace: 'nowrap' }}>
                            {meta.short}
                          </span>
                        </div>
                      </th>
                    );
                  })}
                  <th
                    style={{
                      padding: '10px 10px',
                      textAlign: 'center',
                      color: '#64748B',
                      fontWeight: 800,
                      fontSize: '10.5px',
                      textTransform: 'uppercase',
                      width: '78px',
                      backgroundColor: '#F4F9FC',
                      borderBottom: '1.5px solid #D7EAF5',
                      borderLeft: '1px solid #E2EEF6',
                    }}
                  >
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const rowEmailLow = row.email.toLowerCase().trim();
                  const isDupe = Boolean(rowEmailLow && duplicateEmails.has(rowEmailLow));
                  const isHighlighted = highlightedItemId === row.itemId;
                  const mondayAccount = rowEmailLow ? mondayUsersByEmail.get(rowEmailLow) : undefined;
                  const activeHubCount = Object.values(row.permissions).filter(Boolean).length;
                  const isFresh = freshlyAddedIds.has(row.itemId);
                  const isHovered = hoveredRowId === row.itemId;
                  const av = getAvatarStyle(row.userName);

                  const rowBg = isHighlighted || isFresh
                    ? '#FEF9EC'
                    : isDupe
                      ? '#FFF7ED'
                      : isHovered
                        ? '#F8FBFE'
                        : '#FFFFFF';

                  return (
                    <tr
                      key={row.itemId}
                      onMouseEnter={() => setHoveredRowId(row.itemId)}
                      onMouseLeave={() => setHoveredRowId((cur) => (cur === row.itemId ? null : cur))}
                      style={{ backgroundColor: rowBg, transition: 'background-color 0.12s ease' }}
                    >
                      <td
                        style={{
                          position: 'sticky',
                          left: 0,
                          zIndex: 5,
                          padding: '9px 14px',
                          backgroundColor: rowBg,
                          borderBottom: '1px solid #EDF4F8',
                          borderRight: '1px solid #E2EEF6',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '10px',
                              backgroundColor: av.bg,
                              color: av.fg,
                              fontSize: '11.5px',
                              fontWeight: 900,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            {getInitials(row.userName)}
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 800, color: '#0F2942', fontSize: '12.5px', lineHeight: 1.2 }}>
                                {row.userName}
                              </span>
                              {mondayAccount?.isAdmin && (
                                <span
                                  style={{
                                    fontSize: '9px',
                                    fontWeight: 900,
                                    padding: '1px 5px',
                                    borderRadius: '5px',
                                    backgroundColor: '#EBF6FC',
                                    color: '#1B4565',
                                  }}
                                >
                                  Admin
                                </span>
                              )}
                              {mondayAccount?.isViewOnly && (
                                <span
                                  title="Observateur Monday (lecture seule) : consulte les Hubs activés sans modifier les tableaux."
                                  style={{
                                    fontSize: '9px',
                                    fontWeight: 800,
                                    padding: '1px 5px',
                                    borderRadius: '5px',
                                    backgroundColor: '#FEF3C7',
                                    color: '#92400E',
                                    border: '1px solid #FDE68A',
                                  }}
                                >
                                  Observateur
                                </span>
                              )}
                              {mondayAccount?.isPending && (
                                <span
                                  style={{
                                    fontSize: '9px',
                                    fontWeight: 800,
                                    padding: '1px 5px',
                                    borderRadius: '5px',
                                    backgroundColor: '#F1F5F9',
                                    color: '#64748B',
                                  }}
                                >
                                  En attente
                                </span>
                              )}
                              {activeHubCount === 0 && (
                                <span
                                  style={{
                                    fontSize: '9px',
                                    fontWeight: 800,
                                    padding: '1px 6px',
                                    borderRadius: '5px',
                                    backgroundColor: '#DBEAFE',
                                    color: '#1D4ED8',
                                  }}
                                >
                                  À configurer
                                </span>
                              )}
                              {isDupe && (
                                <span
                                  title="Doublon d’adresse e-mail sur Monday"
                                  style={{
                                    fontSize: '9px',
                                    fontWeight: 800,
                                    padding: '1px 5px',
                                    borderRadius: '5px',
                                    backgroundColor: '#FFEDD5',
                                    color: '#C2410C',
                                  }}
                                >
                                  Doublon
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                              <span
                                style={{
                                  fontSize: '10.5px',
                                  color: '#64748B',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  maxWidth: '175px',
                                }}
                                title={row.email}
                              >
                                {row.email || '—'}
                              </span>
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  color: activeHubCount > 0 ? '#0E7042' : '#94A3B8',
                                  flexShrink: 0,
                                }}
                              >
                                · {activeHubCount}/{HUB_DEFINITIONS.length}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {HUB_DEFINITIONS.map((h) => {
                        const active = row.permissions[h.key];
                        const busy = savingKey === `${row.itemId}:${h.key}`;
                        const meta = PERMISSION_COLUMN_META[h.key];
                        return (
                          <td
                            key={h.key}
                            style={{
                              padding: '8px 4px',
                              textAlign: 'center',
                              borderBottom: '1px solid #EDF4F8',
                            }}
                          >
                            <button
                              type="button"
                              role="switch"
                              aria-checked={active}
                              disabled={busy}
                              onClick={() => handleToggle(row, h.key)}
                              title={`${row.userName} — ${meta.title} : ${active ? 'Autorisé (cliquer pour couper)' : 'Masqué (cliquer pour autoriser)'}`}
                              style={{
                                position: 'relative',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '36px',
                                height: '20px',
                                borderRadius: '999px',
                                border: 'none',
                                padding: 0,
                                backgroundColor: active ? '#10B981' : '#CBD5E1',
                                cursor: busy ? 'wait' : 'pointer',
                                transition: 'background-color 0.16s ease',
                                opacity: busy ? 0.65 : 1,
                              }}
                            >
                              {busy ? (
                                <Loader2 size={11} color="#FFFFFF" className="animate-spin" />
                              ) : (
                                <span
                                  style={{
                                    position: 'absolute',
                                    top: '2px',
                                    left: active ? '18px' : '2px',
                                    width: '16px',
                                    height: '16px',
                                    borderRadius: '999px',
                                    backgroundColor: '#FFFFFF',
                                    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.25)',
                                    transition: 'left 0.16s ease',
                                  }}
                                />
                              )}
                            </button>
                          </td>
                        );
                      })}

                      <td
                        style={{
                          padding: '8px 8px',
                          textAlign: 'center',
                          borderBottom: '1px solid #EDF4F8',
                          borderLeft: '1px solid #E2EEF6',
                        }}
                      >
                        {confirmDeleteId === row.itemId ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <button
                              type="button"
                              disabled={deletingId === row.itemId}
                              onClick={() => handleArchiveUser(row)}
                              style={{
                                padding: '3px 7px',
                                borderRadius: '6px',
                                border: 'none',
                                backgroundColor: '#DC2626',
                                color: '#FFFFFF',
                                fontSize: '10px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              {deletingId === row.itemId ? '…' : 'Oui'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              style={{
                                padding: '3px 6px',
                                borderRadius: '6px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
                                color: '#475569',
                                fontSize: '10px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              Non
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <button
                              type="button"
                              disabled={syncingUserId === row.itemId}
                              onClick={() => void handleSyncRowAll(row)}
                              title={`Synchroniser les accès tableaux Monday de ${row.userName} pour tous ses Hubs actifs`}
                              style={{
                                width: '28px',
                                height: '28px',
                                borderRadius: '7px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
                                color: '#1B4565',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: syncingUserId === row.itemId ? 'wait' : 'pointer',
                              }}
                            >
                              {syncingUserId === row.itemId ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(row.itemId)}
                              title={`Retirer ${row.userName}`}
                              style={{
                                width: '28px',
                                height: '28px',
                                borderRadius: '7px',
                                border: '1px solid #FECACA',
                                backgroundColor: '#FEF2F2',
                                color: '#DC2626',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer compact : ajout manuel discret si besoin */}
        <div
          style={{
            padding: '10px 20px',
            backgroundColor: '#F8FBFE',
            borderTop: '1px solid #E2EEF6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          {showManualAdd ? (
            <form
              onSubmit={handleAddUser}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', width: '100%' }}
            >
              <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#1B4565', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <UserPlus size={14} color="#39A9DC" />
                Ajout manuel :
              </span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nom Prénom"
                autoFocus
                style={{
                  height: '32px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '12px',
                  backgroundColor: '#FFFFFF',
                  minWidth: '150px',
                }}
              />
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="email@groupefacility.fr"
                style={{
                  height: '32px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '12px',
                  backgroundColor: '#FFFFFF',
                  flex: 1,
                  minWidth: '190px',
                }}
              />
              <button
                type="submit"
                disabled={adding || !newName.trim()}
                style={{
                  height: '32px',
                  padding: '0 14px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#1B4565',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: adding || !newName.trim() ? 'not-allowed' : 'pointer',
                  opacity: adding || !newName.trim() ? 0.6 : 1,
                }}
              >
                {adding ? 'Ajout…' : 'Ajouter'}
              </button>
              <button
                type="button"
                onClick={() => setShowManualAdd(false)}
                style={{
                  height: '32px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#64748B',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Annuler
              </button>
            </form>
          ) : (
            <>
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>
                <strong style={{ color: '#10B981' }}>● Vert</strong> = Hub visible · <strong style={{ color: '#94A3B8' }}>● Gris</strong> = Hub masqué · Survol d’un titre = détail du Hub
              </div>
              <button
                type="button"
                onClick={() => setShowManualAdd(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 11px',
                  borderRadius: '8px',
                  border: '1px dashed #93C5FD',
                  backgroundColor: '#FFFFFF',
                  color: '#1B4565',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <UserPlus size={12} />
                <span>Ajouter manuellement</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
