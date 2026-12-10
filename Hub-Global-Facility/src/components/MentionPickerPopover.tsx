import React, { useEffect, useRef } from 'react';
import { AtSign, Bell, X } from 'lucide-react';
import { MondayDirectoryUser, buildMentionHtmlBody } from '../services/inboxService';

const AVATAR_PALETTE = [
  { bg: '#E0F2FE', fg: '#0369A1', border: '#BAE6FD' },
  { bg: '#EDE9FE', fg: '#6D28D9', border: '#DDD6FE' },
  { bg: '#FCE7F3', fg: '#BE185D', border: '#FBCFE8' },
  { bg: '#DCFCE7', fg: '#15803D', border: '#BBF7D0' },
  { bg: '#FEF3C7', fg: '#B45309', border: '#FDE68A' },
  { bg: '#FFEDD5', fg: '#C2410C', border: '#FED7AA' },
];

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getAvatarTone(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length];
}

function normSearch(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Retourne les collaborateurs correspondant au @fragment en fin de texte */
export function getMentionCandidates(
  value: string,
  users: MondayDirectoryUser[],
  limit = 6
): MondayDirectoryUser[] {
  const m = value.match(/(?:^|\s)@([^\s@]*)$/);
  if (!m) return [];
  const q = normSearch(m[1]);
  return users
    .filter((u) => !q || normSearch(u.name).includes(q) || normSearch(u.email).includes(q))
    .slice(0, limit);
}

/** Remplace le @fragment en fin de texte par `@Nom ` */
export function applyMentionToValue(value: string, user: MondayDirectoryUser): string {
  return value.replace(/(^|\s)@[^\s@]*$/, `$1@${user.name} `);
}

/** Retire un @Nom déjà saisi dans un champ */
export function removeMentionFromValue(value: string, user: MondayDirectoryUser): string {
  const safeName = user.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const first = user.name.trim().split(/\s+/)[0] || '';
  const safeFirst = first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let next = value.replace(new RegExp(`@${safeName}\\s?`, 'gi'), '');
  if (safeFirst.length >= 3) {
    next = next.replace(new RegExp(`@${safeFirst}(?![A-Za-zÀ-ÿ0-9_-])\\s?`, 'gi'), '');
  }
  return next.replace(/\s{2,}/g, ' ').trimStart();
}

function buildMentionSplitRegex(users: MondayDirectoryUser[]): RegExp {
  const knownNames = users
    .map((u) => u.name.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  // Inclut aussi les prénoms uniques (>= 3 lettres) pour surligner @Guillaume comme @Guillaume Daniel
  const firstCounts = new Map<string, string[]>();
  users.forEach((u) => {
    const f = u.name.trim().split(/\s+/)[0] || '';
    const k = normSearch(f);
    if (k.length >= 3) {
      const list = firstCounts.get(k) || [];
      list.push(f);
      firstCounts.set(k, list);
    }
  });
  const uniqueFirsts: string[] = [];
  firstCounts.forEach((arr) => {
    if (arr.length === 1) uniqueFirsts.push(arr[0]);
  });

  const tokens = Array.from(new Set([...knownNames, ...uniqueFirsts])).sort((a, b) => b.length - a.length);
  const escaped = tokens.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return escaped.length > 0
    ? new RegExp(`(@(?:${escaped.join('|')})(?![A-Za-zÀ-ÿ0-9_-])|@[A-Za-zÀ-ÿ0-9._-]{3,})`, 'gi')
    : /(@[A-Za-zÀ-ÿ0-9._-]{3,})/g;
}

/** Met en valeur les @Mentions en pilules bleues douces style Discord dans un texte affiché */
export function renderTextWithMentionPills(
  text: string,
  users: MondayDirectoryUser[]
): React.ReactNode {
  if (!text || !text.includes('@')) return text;
  const pattern = buildMentionSplitRegex(users);
  const parts = text.split(pattern);
  return parts.map((part, idx) => {
    if (part.startsWith('@') && part.length > 2) {
      return (
        <span
          key={idx}
          style={{
            display: 'inline',
            backgroundColor: 'rgba(57, 169, 220, 0.11)',
            color: '#1B4565',
            border: '1px solid rgba(57, 169, 220, 0.22)',
            fontWeight: 700,
            padding: '1px 5px',
            borderRadius: '6px',
            fontSize: '0.95em',
            lineHeight: 1.45,
          }}
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

interface MentionHighlightTextareaProps {
  value: string;
  onChange: (nextValue: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  users: MondayDirectoryUser[];
  placeholder?: string;
  rows?: number;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  minHeight?: string;
}

/**
 * Zone de saisie avec surlignage bleu style Discord EN DIRECT sous chaque @Mention pendant la frappe.
 * Le calque miroir possède exactement les mêmes métriques typographiques (zéro décalage de curseur).
 */
export const MentionHighlightTextarea: React.FC<MentionHighlightTextareaProps> = ({
  value,
  onChange,
  onKeyDown,
  users,
  placeholder,
  rows = 2,
  textareaRef,
  minHeight = '64px',
}) => {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const internalRef = useRef<HTMLTextAreaElement | null>(null);

  const assignRef = (el: HTMLTextAreaElement | null) => {
    internalRef.current = el;
    if (textareaRef) {
      (textareaRef as React.MutableRefObject<HTMLTextAreaElement | null>).current = el;
    }
  };

  // Auto-dimensionnement vertical contrôlé (pas de poignée de resize manuelle qui déforme la page)
  useEffect(() => {
    const el = internalRef.current;
    if (!el) return;
    const minPx = Number.parseInt(minHeight, 10) || 64;
    const maxPx = 200;
    el.style.height = 'auto';
    const nextH = Math.min(maxPx, Math.max(minPx, el.scrollHeight));
    el.style.height = `${nextH}px`;
    if (backdropRef.current) {
      backdropRef.current.scrollTop = el.scrollTop;
    }
  }, [value, minHeight]);

  const syncScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    if (backdropRef.current) {
      backdropRef.current.scrollTop = e.currentTarget.scrollTop;
      backdropRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const renderBackdropContent = () => {
    if (!value) {
      return <span style={{ color: '#94A3B8' }}>{placeholder || ''}</span>;
    }
    const pattern = buildMentionSplitRegex(users);
    const parts = value.split(pattern);
    return (
      <>
        {parts.map((part, idx) =>
          part.startsWith('@') && part.length > 2 ? (
            <mark
              key={idx}
              style={{
                backgroundColor: 'rgba(57, 169, 220, 0.14)',
                color: '#1B4565',
                borderRadius: '5px',
                boxShadow: '0 0 0 1px rgba(57, 169, 220, 0.22)',
                padding: 0,
                font: 'inherit',
              }}
            >
              {part}
            </mark>
          ) : (
            <React.Fragment key={idx}>{part}</React.Fragment>
          )
        )}
        {value.endsWith('\n') ? '\n ' : ''}
      </>
    );
  };

  const sharedTypography: React.CSSProperties = {
    fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    fontSize: '13.5px',
    fontWeight: 500,
    lineHeight: 1.55,
    letterSpacing: '0px',
    padding: '11px 14px',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    overflowWrap: 'break-word',
    boxSizing: 'border-box',
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        borderRadius: '12px',
        border: '1.5px solid #D5E6F2',
        backgroundColor: '#FFFFFF',
        overflow: 'hidden',
      }}
    >
      <div
        ref={backdropRef}
        aria-hidden="true"
        style={{
          ...sharedTypography,
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          color: '#0F172A',
          overflowY: 'auto',
          overflowX: 'hidden',
        }}
      >
        {renderBackdropContent()}
      </div>
      <textarea
        ref={assignRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={syncScroll}
        onKeyDown={onKeyDown}
        rows={rows}
        spellCheck={true}
        style={{
          ...sharedTypography,
          position: 'relative',
          zIndex: 1,
          display: 'block',
          width: '100%',
          minHeight,
          maxHeight: '200px',
          overflowY: 'auto',
          border: 'none',
          outline: 'none',
          resize: 'none',
          backgroundColor: 'transparent',
          color: 'transparent',
          WebkitTextFillColor: 'transparent',
          caretColor: '#0F172A',
        }}
      />
    </div>
  );
};

interface MentionPickerPopoverProps {
  candidates: MondayDirectoryUser[];
  activeIndex: number;
  onActiveIndexChange: (idx: number) => void;
  onSelect: (user: MondayDirectoryUser) => void;
  placement?: 'top' | 'bottom';
  maxWidth?: string;
}

export const MentionPickerPopover: React.FC<MentionPickerPopoverProps> = ({
  candidates,
  activeIndex,
  onActiveIndexChange,
  onSelect,
  placement = 'bottom',
  maxWidth = '340px',
}) => {
  if (candidates.length === 0) return null;
  const safeIndex = Math.min(Math.max(activeIndex, 0), candidates.length - 1);

  return (
    <div
      style={{
        position: 'absolute',
        ...(placement === 'top'
          ? { bottom: 'calc(100% + 6px)' }
          : { top: 'calc(100% + 6px)' }),
        left: 0,
        width: '100%',
        maxWidth,
        backgroundColor: '#FFFFFF',
        borderRadius: '14px',
        border: '1px solid #CFE3F0',
        boxShadow: '0 16px 38px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(27, 69, 101, 0.08)',
        overflow: 'hidden',
        zIndex: 60,
      }}
    >
      {/* En-tête discret du sélecteur */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '7px 12px',
          background: 'linear-gradient(90deg, #F4F9FC 0%, #EBF6FC 100%)',
          borderBottom: '1px solid #E2EEF6',
          fontSize: '10.5px',
          fontWeight: 800,
          color: '#1B4565',
          letterSpacing: '0.2px',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <AtSign size={12} color="#39A9DC" />
          Mentionner un collaborateur
        </span>
        <span style={{ fontSize: '10px', fontWeight: 600, color: '#64748B' }}>
          ↑↓ · Entrée
        </span>
      </div>

      {/* Liste des collaborateurs avec avatars */}
      <div
        style={{
          padding: '5px',
          maxHeight: '236px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
        }}
      >
        {candidates.map((u, idx) => {
          const tone = getAvatarTone(u.name);
          const isActive = idx === safeIndex;
          return (
            <button
              key={u.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(u);
              }}
              onMouseEnter={() => onActiveIndexChange(idx)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                width: '100%',
                padding: '7px 9px',
                borderRadius: '10px',
                border: isActive ? '1px solid #BAE6FD' : '1px solid transparent',
                backgroundColor: isActive ? '#EBF6FC' : 'transparent',
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'background-color 0.1s ease, border-color 0.1s ease',
              }}
            >
              <div
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '50%',
                  backgroundColor: tone.bg,
                  color: tone.fg,
                  border: `1px solid ${tone.border}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '11px',
                  fontWeight: 800,
                  flexShrink: 0,
                  letterSpacing: '0.3px',
                }}
              >
                {getInitials(u.name)}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 700,
                    color: '#0F172A',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    lineHeight: 1.25,
                  }}
                >
                  {u.name}
                </div>
                {u.email && (
                  <div
                    style={{
                      fontSize: '10.5px',
                      color: '#64748B',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      lineHeight: 1.25,
                    }}
                  >
                    {u.email}
                  </div>
                )}
              </div>
              {isActive && (
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    color: '#0284C7',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #BAE6FD',
                    borderRadius: '6px',
                    padding: '2px 6px',
                    flexShrink: 0,
                  }}
                >
                  @Tag
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface MentionedChipsBarProps {
  text: string;
  users: MondayDirectoryUser[];
  onRemove?: (user: MondayDirectoryUser) => void;
}

/** Affiche en direct les collègues reconnus qui seront notifiés */
export const MentionedChipsBar: React.FC<MentionedChipsBarProps> = ({
  text,
  users,
  onRemove,
}) => {
  if (!text || !text.includes('@') || users.length === 0) return null;
  const { mentioned } = buildMentionHtmlBody(text, users);
  if (mentioned.length === 0) return null;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '6px',
        marginTop: '6px',
      }}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '10.5px',
          fontWeight: 700,
          color: '#0369A1',
        }}
      >
        <Bell size={11} />
        <span>Sera notifié{mentioned.length > 1 ? 's' : ''} :</span>
      </span>
      {mentioned.map((u) => {
        const tone = getAvatarTone(u.name);
        return (
          <span
            key={u.id}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '2px 7px 2px 3px',
              borderRadius: '999px',
              backgroundColor: '#F0F9FF',
              border: '1px solid #BAE6FD',
              color: '#1B4565',
              fontSize: '11px',
              fontWeight: 700,
            }}
          >
            <span
              style={{
                width: '18px',
                height: '18px',
                borderRadius: '50%',
                backgroundColor: tone.bg,
                color: tone.fg,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '9px',
                fontWeight: 800,
              }}
            >
              {getInitials(u.name)}
            </span>
            <span>@{u.name}</span>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(u)}
                title={`Retirer @${u.name}`}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#64748B',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <X size={11} />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
};
