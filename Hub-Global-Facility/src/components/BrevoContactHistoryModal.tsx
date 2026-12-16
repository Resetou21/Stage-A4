import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  Flame,
  Link2,
  Mail,
  MailOpen,
  MousePointerClick,
  Paperclip,
  Phone,
  RefreshCw,
  Save,
  Send,
  SlidersHorizontal,
  Tag,
  UserCheck,
  X,
} from 'lucide-react';
import {
  BrevoContactHistoryPayload,
  BrevoContactMessageSummary,
  ContactOnboardingParams,
  fetchContactBrevoHistory,
} from '../services/prospectionCampaignService';

export interface BrevoContactModalInput {
  itemId: string;
  companyName: string;
  interlocuteur?: string;
  email: string;
  phone?: string;
  optOut?: boolean;
  isHot?: boolean;
  tags: string[];
  parcoursName?: string;
  contactedCommercial?: boolean;
  onboardingParams?: ContactOnboardingParams;
  fallbackHistory?: Array<{ event: string; date: string; subject?: string; tag?: string }>;
}

interface BrevoContactHistoryModalProps {
  contact: BrevoContactModalInput;
  onClose: () => void;
  onOpenMonday: (itemId: string) => void;
  onToggleContacted?: () => Promise<void> | void;
  onSaveOnboardingParams?: (params: ContactOnboardingParams) => Promise<void>;
}

function formatDateTimeFr(raw?: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getInitials(name: string): string {
  const parts = String(name || 'C')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || 'C').slice(0, 2).toUpperCase();
}

function statusPillStyle(kind: BrevoContactMessageSummary['statusKind']): { bg: string; color: string } {
  switch (kind) {
    case 'click':
      return { bg: '#DBEAFE', color: '#1D4ED8' };
    case 'open':
      return { bg: '#DCFCE7', color: '#047857' };
    case 'delivered':
      return { bg: '#E0F2FE', color: '#0369A1' };
    case 'bounce':
    case 'unsub':
      return { bg: '#FEE2E2', color: '#B91C1C' };
    default:
      return { bg: '#F1F5F9', color: '#475569' };
  }
}

function dotColor(kind: string): string {
  if (kind === 'open') return '#10B981';
  if (kind === 'click') return '#0097D7';
  if (kind === 'delivered') return '#6366F1';
  if (kind === 'bounce' || kind === 'unsub') return '#DC2626';
  return '#94A3B8';
}

function formatClickedLinkLabel(rawUrl: string): { label: string; isTracker: boolean } {
  const clean = String(rawUrl || '').trim();
  if (!clean) return { label: 'Ouvrir le lien', isTracker: false };
  try {
    const u = new URL(clean);
    const host = u.hostname.replace(/^www\./i, '');
    const isTracker =
      /sendibt\d*\.com$/i.test(host) ||
      /sib\.link$/i.test(host) ||
      (/brevo\.com$/i.test(host) && u.pathname.startsWith('/tr/')) ||
      u.pathname.startsWith('/tr/mr/') ||
      u.pathname.startsWith('/tr/cl/');
    if (isTracker) {
      return { label: 'Ouvrir le lien cliqué', isTracker: true };
    }
    const path = u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/$/, '') : '';
    const full = `${host}${path}`;
    return {
      label: full.length > 42 ? `${full.slice(0, 40)}…` : full,
      isTracker: false,
    };
  } catch {
    return {
      label: clean.length > 42 ? `${clean.slice(0, 40)}…` : clean,
      isTracker: false,
    };
  }
}

function renderClickedLinkButton(rawUrl: string) {
  const { label, isTracker } = formatClickedLinkLabel(rawUrl);
  return (
    <div style={{ marginTop: '5px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
      <a
        href={rawUrl}
        target="_blank"
        rel="noopener noreferrer"
        title={rawUrl}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 10px',
          borderRadius: '8px',
          backgroundColor: '#EBF6FC',
          border: '1px solid #BAE6FD',
          color: '#0B2D48',
          fontSize: '11.5px',
          fontWeight: 800,
          textDecoration: 'none',
          maxWidth: '100%',
        }}
      >
        <Link2 size={12} color="#0097D7" style={{ flexShrink: 0 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
        <ExternalLink size={11} color="#0097D7" style={{ flexShrink: 0 }} />
      </a>
      {isTracker && (
        <span style={{ fontSize: '10.5px', color: '#94A3B8', fontWeight: 600 }}>
          Lien tracké Brevo
        </span>
      )}
    </div>
  );
}

export default function BrevoContactHistoryModal({
  contact,
  onClose,
  onOpenMonday,
  onToggleContacted,
  onSaveOnboardingParams,
}: BrevoContactHistoryModalProps) {
  const [history, setHistory] = useState<BrevoContactHistoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'messages' | 'timeline'>('messages');
  const [timelineFilter, setTimelineFilter] = useState<'all' | 'open' | 'click' | 'send'>('all');
  const [expandedMsgId, setExpandedMsgId] = useState<string | null>(null);

  // Éditeur optionnel de personnalisation Email n° 1 (Onboarding Léa)
  const [showOnboardingEditor, setShowOnboardingEditor] = useState(false);
  const [savingParams, setSavingParams] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [ob, setOb] = useState<ContactOnboardingParams>(() => ({
    animateurNom: contact.onboardingParams?.animateurNom || '',
    animateurTel: contact.onboardingParams?.animateurTel || '',
    animateurPhoto: contact.onboardingParams?.animateurPhoto || '',
    agentsJoursHoraires: contact.onboardingParams?.agentsJoursHoraires || '',
    contratResume: contact.onboardingParams?.contratResume || '',
    cahierChargesUrl: contact.onboardingParams?.cahierChargesUrl || '',
    cahierChargesNom: contact.onboardingParams?.cahierChargesNom || '',
  }));

  const sortedMessages = React.useMemo(() => {
    const list = [...(history?.messages || [])];
    list.sort((a, b) =>
      (b.sentAt || b.lastEventAt || '').localeCompare(a.sentAt || a.lastEventAt || '')
    );
    return list;
  }, [history]);

  const mergedTags = React.useMemo(() => {
    const set = new Set<string>(contact.tags || []);
    (history?.messages || []).forEach((m) => (m.tags || []).forEach((t) => t && set.add(t)));
    return Array.from(set);
  }, [contact.tags, history]);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    const res = await fetchContactBrevoHistory(contact.email);
    setHistory(res);
    if (res?.messages && res.messages.length > 0) {
      const sorted = [...res.messages].sort((a, b) =>
        (b.sentAt || b.lastEventAt || '').localeCompare(a.sentAt || a.lastEventAt || '')
      );
      setExpandedMsgId(sorted[0].messageId);
    }
    setLoading(false);
  }, [contact.email]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleSaveOb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveOnboardingParams) return;
    setSavingParams(true);
    setSavedNotice(false);
    try {
      await onSaveOnboardingParams(ob);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSavingParams(false);
    }
  };

  const isUnsub = Boolean(contact.optOut || history?.isUnsubscribed);
  const displayName = contact.interlocuteur || contact.companyName || contact.email;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(3px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '14px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '980px',
          maxHeight: '90vh',
          backgroundColor: '#F8FAFC',
          borderRadius: '20px',
          overflow: 'hidden',
          boxShadow: '0 25px 65px rgba(11, 45, 72, 0.32)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* HEADER STYLE BREVO / GROUPE FACILITY */}
        <div
          style={{
            background: 'linear-gradient(135deg, #0B2D48 0%, #154C75 60%, #0097D7 100%)',
            color: '#FFFFFF',
            padding: '15px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255,255,255,0.18)',
                border: '1.5px solid rgba(255,255,255,0.38)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                fontSize: '15px',
                flexShrink: 0,
              }}
            >
              {getInitials(displayName)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 900, letterSpacing: '-0.01em' }}>
                  {contact.companyName}
                </h2>
                {contact.isHot && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      backgroundColor: '#10B981',
                      color: '#FFFFFF',
                      fontSize: '10.5px',
                      fontWeight: 900,
                      padding: '2px 8px',
                      borderRadius: '999px',
                    }}
                  >
                    <Flame size={11} /> CONTACT CHAUD
                  </span>
                )}
              </div>
              <div style={{ fontSize: '12px', opacity: 0.88, marginTop: '2px' }}>
                {contact.interlocuteur ? `${contact.interlocuteur} · ` : ''}
                {contact.email || 'E-mail non renseigné'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={loading}
              title="Actualiser l'historique Brevo"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '7px 11px',
                borderRadius: '10px',
                border: '1px solid rgba(255,255,255,0.3)',
                background: 'rgba(255,255,255,0.14)',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Actualiser
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'rgba(255,255,255,0.18)',
                border: 'none',
                borderRadius: '10px',
                padding: '7px',
                color: '#FFFFFF',
                cursor: 'pointer',
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* CORPS 2 COLONNES FAÇON FICHE CONTACT BREVO */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 18px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '16px',
            alignItems: 'start',
          }}
        >
          {/* COLONNE GAUCHE : PRÉFÉRENCES + INFOS + PERSONNALISATION EMAIL 1 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '340px', width: '100%', position: 'sticky', top: 0, alignSelf: 'start' }}>
            {/* Préférences / Statut */}
            <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '14px' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: '#64748B', marginBottom: '8px' }}>
                Préférences e-mail
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginBottom: '8px' }}>
                {isUnsub ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12.5px', fontWeight: 800, color: '#B91C1C' }}>
                    <AlertCircle size={15} /> Désinscrit (Opt-out)
                  </span>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12.5px', fontWeight: 800, color: '#047857' }}>
                    <CheckCircle2 size={15} /> Abonné · Actif
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 8px', borderRadius: '999px', backgroundColor: '#F1F5F9', color: '#334155' }}>
                  E-mails transactionnels
                </span>
                {contact.parcoursName && (
                  <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 8px', borderRadius: '999px', backgroundColor: '#E0F2FE', color: '#0369A1' }}>
                    {contact.parcoursName}
                  </span>
                )}
              </div>
            </div>

            {/* Informations Contact */}
            <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: '#64748B' }}>
                Informations
              </div>
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase' }}>Entreprise / Site</div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#0B2D48', marginTop: '2px' }}>{contact.companyName || '—'}</div>
              </div>
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase' }}>Interlocuteur</div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', marginTop: '2px' }}>{contact.interlocuteur || '—'}</div>
              </div>
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase' }}>E-mail</div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0097D7', marginTop: '2px', wordBreak: 'break-all', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Mail size={13} /> {contact.email || '—'}
                </div>
              </div>
              {contact.phone && (
                <div>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase' }}>Téléphone</div>
                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Phone size={13} /> {contact.phone}
                  </div>
                </div>
              )}
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', marginBottom: '4px' }}>
                  Tags / Affinités Brevo
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                  {mergedTags.length === 0 ? (
                    <span style={{ fontSize: '12px', color: '#94A3B8' }}>Aucun tag</span>
                  ) : (
                    mergedTags.map((t) => (
                      <span
                        key={t}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                          fontSize: '11px',
                          fontWeight: 800,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          backgroundColor: '#E0F2FE',
                          color: '#0369A1',
                        }}
                      >
                        <Tag size={10} /> {t}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Personnalisation Email n° 1 (Onboarding Léa + Pièce jointe Cahier des charges) */}
            {onSaveOnboardingParams && (
              <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #BAE6FD', borderRadius: '14px', overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => setShowOnboardingEditor((v) => !v)}
                  style={{
                    width: '100%',
                    padding: '12px 14px',
                    background: '#F0F9FF',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    color: '#0B2D48',
                    fontSize: '12px',
                    fontWeight: 800,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <SlidersHorizontal size={14} color="#0097D7" />
                    Infos Email n° 1 &amp; Cahier des charges
                  </span>
                  {showOnboardingEditor ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>

                {showOnboardingEditor && (
                  <form onSubmit={handleSaveOb} style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                        Responsable de secteur (ANIMATEUR_NOM)
                      </label>
                      <input
                        type="text"
                        value={ob.animateurNom || ''}
                        onChange={(e) => setOb((p) => ({ ...p, animateurNom: e.target.value }))}
                        placeholder="Ex : Natacha THOMAS"
                        style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', boxSizing: 'border-box' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                        Tél. Responsable (ANIMATEUR_TEL)
                      </label>
                      <input
                        type="text"
                        value={ob.animateurTel || ''}
                        onChange={(e) => setOb((p) => ({ ...p, animateurTel: e.target.value }))}
                        placeholder="Ex : 06 XX XX XX XX"
                        style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', boxSizing: 'border-box' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                        Photo Responsable URL (ANIMATEUR_PHOTO)
                      </label>
                      <input
                        type="url"
                        value={ob.animateurPhoto || ''}
                        onChange={(e) => setOb((p) => ({ ...p, animateurPhoto: e.target.value }))}
                        placeholder="https://..."
                        style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', boxSizing: 'border-box' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                        Agents, jours &amp; horaires (AGENTS_JOURS_HORAIRES)
                      </label>
                      <textarea
                        rows={2}
                        value={ob.agentsJoursHoraires || ''}
                        onChange={(e) => setOb((p) => ({ ...p, agentsJoursHoraires: e.target.value }))}
                        placeholder="Ex : Marie D. — Lun / Mer / Ven de 6h00 à 8h00"
                        style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', boxSizing: 'border-box', fontFamily: 'inherit' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                        Rappel contrat &amp; fréquences (CONTRAT_RESUME)
                      </label>
                      <textarea
                        rows={2}
                        value={ob.contratResume || ''}
                        onChange={(e) => setOb((p) => ({ ...p, contratResume: e.target.value }))}
                        placeholder="Ex : 3 passages/semaine — bureaux, sanitaires, salle de pause"
                        style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', boxSizing: 'border-box', fontFamily: 'inherit' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                        <Paperclip size={11} /> Cahier des charges PDF (URL publique ou déposé dans Monday)
                      </label>
                      <input
                        type="url"
                        value={ob.cahierChargesUrl || ''}
                        onChange={(e) => setOb((p) => ({ ...p, cahierChargesUrl: e.target.value }))}
                        placeholder="Optionnel si déjà joint dans la fiche Monday"
                        style={{ width: '100%', padding: '7px 9px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px', boxSizing: 'border-box' }}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingParams}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '8px 12px',
                        borderRadius: '9px',
                        border: 'none',
                        backgroundColor: '#0B2D48',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <Save size={13} />
                      {savingParams ? 'Enregistrement...' : savedNotice ? 'Enregistré ✓' : 'Enregistrer pour l’Email n° 1'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* COLONNE DROITE : 4 KPIs BREVO + TIMELINE CHRONOLOGIQUE & RÉCAP EMAILS */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', gridColumn: 'span 1', minWidth: 0 }}>
            {/* 4 KPIs façon Brevo (Envoyé / Délivré % / Ouvertures uniques % / Clics uniques %) */}
            <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '14px 16px' }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0B2D48', marginBottom: '10px' }}>
                Campagnes &amp; E-mails Brevo
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '10px' }}>
                <div>
                  <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Envoyé</div>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#0B2D48', marginTop: '2px' }}>
                    {loading ? '…' : history?.sentCount ?? 0}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Délivré</div>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#0B2D48', marginTop: '2px' }}>
                    {loading ? '…' : `${history?.deliveredRate ?? 0}%`}
                    {!loading && <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B', marginLeft: '4px' }}>({history?.deliveredCount ?? 0})</span>}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Ouvertures uniques</div>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#047857', marginTop: '2px' }}>
                    {loading ? '…' : `${history?.uniqueOpenedRate ?? 0}%`}
                    {!loading && <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B', marginLeft: '4px' }}>({history?.uniqueOpenedCount ?? 0})</span>}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Clics uniques</div>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#0097D7', marginTop: '2px' }}>
                    {loading ? '…' : `${history?.uniqueClickedRate ?? 0}%`}
                    {!loading && <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B', marginLeft: '4px' }}>({history?.uniqueClickedCount ?? 0})</span>}
                  </div>
                </div>
              </div>
            </div>

            {/* Sous-onglets Par e-mail envoyé (défaut) / Fil chronologique brut */}
            <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '14px 16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', borderBottom: '1px solid #F1F5F9', paddingBottom: '10px', marginBottom: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setSubTab('messages')}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '9px',
                      border: subTab === 'messages' ? '1px solid #B7D8EA' : '1px solid transparent',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      backgroundColor: subTab === 'messages' ? '#EBF6FC' : 'transparent',
                      color: subTab === 'messages' ? '#0B2D48' : '#64748B',
                    }}
                  >
                    ✉️ Par e-mail envoyé ({history?.messages.length ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('timeline')}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '9px',
                      border: subTab === 'timeline' ? '1px solid #B7D8EA' : '1px solid transparent',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      backgroundColor: subTab === 'timeline' ? '#EBF6FC' : 'transparent',
                      color: subTab === 'timeline' ? '#0B2D48' : '#64748B',
                    }}
                  >
                    🕒 Fil chronologique ({history?.timeline.length ?? 0})
                  </button>
                </div>
                {!loading && history && (
                  <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>
                    {history.totalOpens} ouverture(s) · {history.totalClicks} clic(s) au total
                  </span>
                )}
              </div>

              {loading ? (
                <div style={{ padding: '28px 12px', textAlign: 'center', fontSize: '12.5px', color: '#64748B', fontWeight: 700 }}>
                  Chargement de l’historique Brevo en direct...
                </div>
              ) : subTab === 'messages' ? (
                sortedMessages.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {sortedMessages.map((m) => {
                      const pill = statusPillStyle(m.statusKind);
                      const isOpen = expandedMsgId === m.messageId;
                      const msgEvents = (history?.timeline || []).filter((ev) => ev.messageId === m.messageId);
                      return (
                        <div
                          key={m.messageId}
                          style={{
                            border: isOpen ? '1.5px solid #B7D8EA' : '1px solid #E2E8F0',
                            borderRadius: '13px',
                            padding: '12px 14px',
                            backgroundColor: isOpen ? '#FFFFFF' : '#F8FAFC',
                            boxShadow: isOpen ? '0 4px 14px rgba(11, 45, 72, 0.06)' : 'none',
                            transition: 'all 0.16s ease',
                          }}
                        >
                          <div
                            onClick={() => setExpandedMsgId(isOpen ? null : m.messageId)}
                            style={{ cursor: 'pointer' }}
                            title={isOpen ? 'Cliquer pour replier' : 'Cliquer pour voir le détail des ouvertures et clics'}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: '13.5px', fontWeight: 900, color: '#0B2D48', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <span>{m.subject}</span>
                                  {m.tags.map((t) => (
                                    <span
                                      key={t}
                                      style={{
                                        fontSize: '10px',
                                        fontWeight: 800,
                                        color: '#0369A1',
                                        backgroundColor: '#E0F2FE',
                                        padding: '1px 7px',
                                        borderRadius: '999px',
                                      }}
                                    >
                                      #{t}
                                    </span>
                                  ))}
                                </div>
                                <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                                  <span><strong>De :</strong> {m.from || 'GROUPE FACILITY'}</span>
                                  <span style={{ color: '#94A3B8' }}>➔</span>
                                  <span><strong>À :</strong> <span style={{ color: '#0097D7', fontWeight: 700 }}>{contact.email}</span></span>
                                </div>
                              </div>
                              <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 10px', borderRadius: '999px', backgroundColor: pill.bg, color: pill.color, flexShrink: 0 }}>
                                {m.statusLabel}
                              </span>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '8px', fontSize: '12px', color: '#475569', flexWrap: 'wrap' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', color: '#64748B' }}>
                                <Send size={11} /> Envoyé le <strong>{formatDateTimeFr(m.sentAt)}</strong>
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <MailOpen size={13} color="#047857" /> Ouvertures : <strong>{m.openCount}</strong>
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <MousePointerClick size={13} color="#0097D7" /> Clics : <strong>{m.clickCount}</strong>
                              </span>
                            </div>

                            <div
                              style={{
                                marginTop: '9px',
                                color: '#0097D7',
                                fontSize: '11.5px',
                                fontWeight: 800,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              {isOpen
                                ? 'Masquer le détail de cet e-mail'
                                : `Voir l’historique de cet e-mail (${msgEvents.length} événement${msgEvents.length > 1 ? 's' : ''})`}
                              {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </div>
                          </div>

                          {isOpen && (
                            <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px dashed #CBD5E1' }}>
                              {msgEvents.length > 0 ? (
                                <div style={{ position: 'relative', paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                  <div
                                    style={{
                                      position: 'absolute',
                                      left: '5px',
                                      top: '6px',
                                      bottom: '6px',
                                      width: '2px',
                                      backgroundColor: '#E2E8F0',
                                    }}
                                  />
                                  {msgEvents.map((ev, eIdx) => (
                                    <div key={`${ev.messageId}_${eIdx}`} style={{ position: 'relative', fontSize: '12px' }}>
                                      <span
                                        style={{
                                          position: 'absolute',
                                          left: '-17px',
                                          top: '4px',
                                          width: '9px',
                                          height: '9px',
                                          borderRadius: '50%',
                                          backgroundColor: dotColor(ev.kind),
                                          border: '2px solid #FFFFFF',
                                          boxShadow: '0 0 0 1px #CBD5E1',
                                        }}
                                      />
                                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                                        <span style={{ fontWeight: 800, color: '#0B2D48' }}>{ev.labelFr}</span>
                                        <span style={{ fontSize: '11px', color: '#64748B', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                          <Clock size={10} /> {formatDateTimeFr(ev.date)}
                                        </span>
                                      </div>
                                      {ev.link && renderClickedLinkButton(ev.link)}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div style={{ fontSize: '12px', color: '#64748B' }}>
                                  Dernière activité : {formatDateTimeFr(m.lastEventAt)}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '12.5px', color: '#64748B' }}>
                    Aucun e-mail envoyé trouvé pour <strong>{contact.email || 'ce contact'}</strong> pour le moment.
                  </div>
                )
              ) : history && history.timeline.length > 0 ? (
                <>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '12px' }}>
                    {(
                      [
                        { id: 'all', label: 'Tous' },
                        { id: 'click', label: 'Clics' },
                        { id: 'open', label: 'Ouvertures' },
                        { id: 'send', label: 'Envois & Délivrés' },
                      ] as const
                    ).map((f) => {
                      const act = timelineFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setTimelineFilter(f.id)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '999px',
                            border: act ? '1px solid #0097D7' : '1px solid #E2E8F0',
                            backgroundColor: act ? '#EBF6FC' : '#F8FAFC',
                            color: act ? '#0B2D48' : '#64748B',
                            fontSize: '11px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ position: 'relative', paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div
                      style={{
                        position: 'absolute',
                        left: '6px',
                        top: '8px',
                        bottom: '8px',
                        width: '2px',
                        backgroundColor: '#E2E8F0',
                      }}
                    />
                    {history.timeline
                      .filter((ev) => {
                        if (timelineFilter === 'all') return true;
                        if (timelineFilter === 'open') return ev.kind === 'open';
                        if (timelineFilter === 'click') return ev.kind === 'click';
                        return ev.kind === 'sent' || ev.kind === 'delivered';
                      })
                      .map((ev, idx) => (
                        <div key={`${ev.messageId}_${idx}`} style={{ position: 'relative' }}>
                          <span
                            style={{
                              position: 'absolute',
                              left: '-19px',
                              top: '4px',
                              width: '10px',
                              height: '10px',
                              borderRadius: '50%',
                              backgroundColor: dotColor(ev.kind),
                              border: '2px solid #FFFFFF',
                              boxShadow: '0 0 0 1px #CBD5E1',
                            }}
                          />
                          <div style={{ fontSize: '13px', fontWeight: 800, color: '#0B2D48' }}>
                            {ev.labelFr}
                          </div>
                          <div style={{ fontSize: '12px', color: '#334155', marginTop: '2px' }}>
                            <strong>Objet :</strong> {ev.subject}
                            {ev.tag && (
                              <span style={{ marginLeft: '6px', fontSize: '10.5px', fontWeight: 800, color: '#0369A1', backgroundColor: '#E0F2FE', padding: '1px 6px', borderRadius: '999px' }}>
                                #{ev.tag}
                              </span>
                            )}
                          </div>
                          {ev.link && renderClickedLinkButton(ev.link)}
                          <div style={{ fontSize: '11px', color: '#64748B', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            <Clock size={10} />
                            <span>{formatDateTimeFr(ev.date)}</span>
                            {ev.from && <span>· De : {ev.from}</span>}
                            <span>➔ À : {contact.email}</span>
                          </div>
                        </div>
                      ))}
                  </div>
                </>
              ) : (
                <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '12.5px', color: '#64748B' }}>
                  Aucun événement Brevo enregistré pour <strong>{contact.email || 'ce contact'}</strong> pour le moment.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* FOOTER ACTIONS */}
        <div
          style={{
            padding: '12px 18px',
            backgroundColor: '#FFFFFF',
            borderTop: '1px solid #E2E8F0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {onToggleContacted && (
              <button
                type="button"
                onClick={() => void onToggleContacted()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: contact.contactedCommercial ? '#64748B' : '#10B981',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <UserCheck size={14} />
                {contact.contactedCommercial ? 'Déjà marqué contacté' : 'Marquer comme contacté'}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenMonday(contact.itemId)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '10px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#FFFFFF',
              color: '#0B2D48',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <FileText size={13} />
            Ouvrir la fiche Monday
            <ExternalLink size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
