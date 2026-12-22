import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  FlaskConical,
  Loader2,
  MessageCircle,
  Phone,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import FacilitySelect from './FacilitySelect';
import { formatPhoneForWhatsApp } from '../services/brevoCampaignService';
import {
  WHATSAPP_TEMPLATE_OPTIONS,
  WhatsAppRecipientStatus,
  WhatsAppSendResult,
  WhatsAppSendType,
  buildWaMeFallbackUrl,
  fetchWhatsAppRecipientStatus,
  formatRemainingWindowFr,
  formatWhatsAppErrorFr,
  sendWhatsAppViaBridge,
} from '../services/whatsappClientService';

export interface WhatsAppSendModalProps {
  open: boolean;
  onClose: () => void;
  initialPhone?: string;
  initialRecipientName?: string;
  initialMessage?: string;
  boardId?: string;
  itemId?: string;
  onSent?: (result: WhatsAppSendResult) => void;
}

function formatDateTimeFr(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function WhatsAppSendModal({
  open,
  onClose,
  initialPhone = '',
  initialRecipientName = '',
  initialMessage = '',
  boardId,
  itemId,
  onSent,
}: WhatsAppSendModalProps) {
  const [phoneInput, setPhoneInput] = useState(initialPhone);
  const [recipientName, setRecipientName] = useState(initialRecipientName);
  const [mode, setMode] = useState<WhatsAppSendType>('template');
  const [freeText, setFreeText] = useState(initialMessage);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('hello_world__en_US');
  const [customTemplateName, setCustomTemplateName] = useState('');
  const [customLanguageCode, setCustomLanguageCode] = useState('fr');

  const [status, setStatus] = useState<WhatsAppRecipientStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<{ title: string; detail: string; tone: 'danger' | 'warning' } | null>(
    null
  );

  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<{ title: string; detail: string; tone: 'danger' | 'warning' } | null>(
    null
  );
  const [sendSuccess, setSendSuccess] = useState<WhatsAppSendResult | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // Réinitialise l'état à chaque ouverture
  useEffect(() => {
    if (!open) return;
    setPhoneInput(initialPhone || '');
    setRecipientName(initialRecipientName || '');
    setFreeText(initialMessage || '');
    setSelectedTemplateId('hello_world__en_US');
    setCustomTemplateName('');
    setCustomLanguageCode('fr');
    setStatus(null);
    setStatusError(null);
    setSendError(null);
    setSendSuccess(null);
    setCopiedId(false);
  }, [open, initialPhone, initialRecipientName, initialMessage]);

  // Fermeture touche Échap
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, sending, onClose]);

  const normalizedPhone = useMemo(() => formatPhoneForWhatsApp(phoneInput), [phoneInput]);

  const refreshStatus = useCallback(async (raw: string) => {
    const clean = formatPhoneForWhatsApp(raw);
    if (!clean || clean.length < 10) {
      setStatus(null);
      setStatusError(null);
      setStatusLoading(false);
      return;
    }
    setStatusLoading(true);
    setStatusError(null);
    try {
      const st = await fetchWhatsAppRecipientStatus(clean);
      setStatus(st);
      setMode(st.windowOpen ? 'text' : 'template');
    } catch (err) {
      setStatus(null);
      setStatusError(formatWhatsAppErrorFr(err));
    } finally {
      setStatusLoading(false);
    }
  }, []);

  // Vérification automatique debounced dès qu'un numéro valide est saisi
  useEffect(() => {
    if (!open) return;
    if (!normalizedPhone || normalizedPhone.length < 10) {
      setStatus(null);
      setStatusError(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void refreshStatus(normalizedPhone);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [open, normalizedPhone, refreshStatus]);

  const selectedTemplateMeta = useMemo(
    () => WHATSAPP_TEMPLATE_OPTIONS.find((t) => t.id === selectedTemplateId) || WHATSAPP_TEMPLATE_OPTIONS[0],
    [selectedTemplateId]
  );

  const effectiveTemplateName = selectedTemplateMeta.isCustom
    ? customTemplateName.trim()
    : selectedTemplateMeta.name;
  const effectiveLanguageCode = selectedTemplateMeta.isCustom
    ? customLanguageCode.trim() || 'fr'
    : selectedTemplateMeta.languageCode;

  const isBlockedStop = Boolean(status?.optedOut);
  const isBlockedAllowlist = Boolean(status && status.allowlistActive && !status.allowedByAllowlist);
  const windowOpen = Boolean(status?.windowOpen);
  const phoneReady = Boolean(normalizedPhone && (status ? status.validPhone : normalizedPhone.length >= 10));

  const canSubmit =
    !sending &&
    !statusLoading &&
    phoneReady &&
    !isBlockedStop &&
    !isBlockedAllowlist &&
    (mode === 'text' ? windowOpen && freeText.trim().length > 0 : Boolean(effectiveTemplateName));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSending(true);
    setSendError(null);
    setSendSuccess(null);

    try {
      const result = await sendWhatsAppViaBridge({
        to: normalizedPhone,
        type: mode,
        ...(mode === 'text'
          ? { text: freeText.trim() }
          : { templateName: effectiveTemplateName, languageCode: effectiveLanguageCode }),
        ...(boardId ? { boardId } : {}),
        ...(itemId ? { itemId } : {}),
      });
      setSendSuccess(result);
      onSent?.(result);
    } catch (err) {
      setSendError(formatWhatsAppErrorFr(err));
      // Si la fenêtre vient de fermer entre-temps (422), rafraîchir le statut
      if ((err as any)?.statusCode === 422 || (err as any)?.statusCode === 409) {
        void refreshStatus(normalizedPhone);
      }
    } finally {
      setSending(false);
    }
  };

  const fallbackWaUrl = useMemo(
    () => buildWaMeFallbackUrl(phoneInput, freeText),
    [phoneInput, freeText]
  );

  if (!open) return null;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Envoyer un message WhatsApp"
      onClick={() => !sending && onClose()}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        backgroundColor: 'rgba(11, 45, 72, 0.56)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px',
        fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
      }}
    >
      <style>{`
        @media (max-width: 540px) {
          .gf-wa-modal-card {
            border-radius: 16px !important;
            max-height: 94vh !important;
          }
          .gf-wa-modal-header {
            padding: 14px 16px !important;
          }
          .gf-wa-modal-body {
            padding: 14px 16px !important;
          }
          .gf-wa-modal-footer {
            padding: 12px 16px !important;
            flex-direction: column-reverse !important;
            align-items: stretch !important;
          }
          .gf-wa-modal-footer-actions {
            width: 100% !important;
            justify-content: stretch !important;
          }
          .gf-wa-modal-footer-actions button {
            flex: 1 1 auto !important;
            justify-content: center !important;
          }
          .gf-wa-mode-grid {
            grid-template-columns: 1fr !important;
          }
          .gf-wa-custom-tpl-grid {
            grid-template-columns: 1fr !important;
          }
          .gf-wa-phone-row {
            flex-direction: column !important;
            align-items: stretch !important;
          }
        }
      `}</style>

      <form
        className="gf-wa-modal-card"
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '590px',
          maxHeight: '92vh',
          backgroundColor: '#FFFFFF',
          borderRadius: '20px',
          boxShadow: '0 24px 64px rgba(11, 45, 72, 0.28)',
          border: '1px solid #D7EAF5',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* En-tête Groupe Facility + WhatsApp */}
        <div
          className="gf-wa-modal-header"
          style={{
            background: 'linear-gradient(135deg, #1B4565 0%, #165B6B 55%, #0E7042 100%)',
            padding: '16px 20px',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0 }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                backgroundColor: 'rgba(255,255,255,0.18)',
                border: '1px solid rgba(255,255,255,0.32)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <MessageCircle size={20} color="#FFFFFF" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                <h2
                  style={{
                    margin: 0,
                    fontFamily: "'Ruda', sans-serif",
                    fontSize: '16.5px',
                    fontWeight: 900,
                    color: '#FFFFFF',
                  }}
                >
                  Envoyer via WhatsApp Cloud API
                </h2>
                {status?.dryRun && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(247, 172, 55, 0.26)',
                      border: '1px solid rgba(247, 172, 55, 0.7)',
                      color: '#FEF6E7',
                      fontSize: '10.5px',
                      fontWeight: 800,
                    }}
                  >
                    <FlaskConical size={11} /> DRY RUN
                  </span>
                )}
              </div>
              <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.85)', marginTop: '2px' }}>
                {recipientName ? `Destinataire : ${recipientName}` : 'Envoi sécurisé via Bridge Groupe Facility'}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="Fermer"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.25)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: sending ? 'not-allowed' : 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Corps scrollable */}
        <div
          className="gf-wa-modal-body"
          style={{
            padding: '18px 20px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            flex: 1,
          }}
        >
          {/* Champ Destinataire */}
          <div
            style={{
              backgroundColor: '#F8FBFD',
              border: '1px solid #D7EAF5',
              borderRadius: '14px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <label
                htmlFor="gf-wa-phone-input"
                style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565' }}
              >
                Numéro WhatsApp destinataire *
              </label>
              {normalizedPhone && (
                <span style={{ fontSize: '11px', fontFamily: 'monospace', fontWeight: 700, color: '#3989B7' }}>
                  Format API : +{normalizedPhone}
                </span>
              )}
            </div>

            <div className="gf-wa-phone-row" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Phone
                  size={14}
                  color="#0E7042"
                  style={{
                    position: 'absolute',
                    left: '11px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  id="gf-wa-phone-input"
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    setSendError(null);
                    setSendSuccess(null);
                  }}
                  placeholder="Ex : 06 48 84 91 41 ou 33648849141"
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    height: '38px',
                    paddingLeft: '34px',
                    paddingRight: '12px',
                    borderRadius: '10px',
                    border: '1.5px solid #CFE3F0',
                    backgroundColor: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: '#1B4565',
                    outline: 'none',
                  }}
                />
              </div>

              <button
                type="button"
                disabled={statusLoading || !normalizedPhone || normalizedPhone.length < 10}
                onClick={() => void refreshStatus(phoneInput)}
                title="Vérifier la fenêtre de 24 h et le statut STOP"
                style={{
                  height: '38px',
                  padding: '0 12px',
                  borderRadius: '10px',
                  border: '1px solid #CFE3F0',
                  backgroundColor: '#FFFFFF',
                  color: '#1B4565',
                  fontSize: '12px',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: statusLoading ? 'wait' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <RefreshCw size={13} className={statusLoading ? 'animate-spin' : ''} />
                <span>Statut 24h</span>
              </button>
            </div>
          </div>

          {/* Bandeau statut en direct (Fenêtre 24h / STOP / Allowlist) */}
          {statusLoading && (
            <div
              style={{
                padding: '11px 14px',
                borderRadius: '12px',
                backgroundColor: '#F4F9FC',
                border: '1px solid #D7EAF5',
                color: '#3989B7',
                fontSize: '12px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Loader2 size={15} className="animate-spin" />
              <span>Vérification de la fenêtre 24 h et du statut opt-out auprès du Bridge...</span>
            </div>
          )}

          {!statusLoading && statusError && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '12px',
                backgroundColor: '#FEF2F2',
                border: '1.5px solid #FECACA',
                color: '#991B1B',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '9px',
              }}
            >
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div style={{ fontSize: '12px', lineHeight: 1.45 }}>
                <div style={{ fontWeight: 900 }}>{statusError.title}</div>
                <div style={{ marginTop: '2px' }}>{statusError.detail}</div>
              </div>
            </div>
          )}

          {!statusLoading && status && (
            <>
              {isBlockedStop ? (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: '#FEF2F2',
                    border: '1.5px solid #FCA5A5',
                    color: '#991B1B',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '9px',
                  }}
                >
                  <Ban size={17} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <div style={{ fontSize: '12px', lineHeight: 1.45 }}>
                    <div style={{ fontWeight: 900 }}>Envoi bloqué — Destinataire désinscrit (STOP)</div>
                    <div style={{ marginTop: '2px' }}>
                      Ce numéro a demandé l’arrêt des messages WhatsApp
                      {status.optedOutAt ? ` le ${formatDateTimeFr(status.optedOutAt)}` : ''}. Aucun envoi API n’est autorisé.
                    </div>
                  </div>
                </div>
              ) : isBlockedAllowlist ? (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: '#FFFBEB',
                    border: '1.5px solid #FCD34D',
                    color: '#92400E',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '9px',
                  }}
                >
                  <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <div style={{ fontSize: '12px', lineHeight: 1.45 }}>
                    <div style={{ fontWeight: 900 }}>Mode test sécurisé — Numéro hors liste blanche</div>
                    <div style={{ marginTop: '2px' }}>
                      Le Bridge limite actuellement les envois aux numéros déclarés dans{' '}
                      <code style={{ fontWeight: 800 }}>WHATSAPP_ALLOWED_RECIPIENTS</code> afin de ne contacter aucun salarié réel pendant les tests.
                    </div>
                  </div>
                </div>
              ) : !status.validPhone ? (
                <div
                  style={{
                    padding: '11px 14px',
                    borderRadius: '12px',
                    backgroundColor: '#FFF7ED',
                    border: '1px solid #FDBA74',
                    color: '#9A3412',
                    fontSize: '12px',
                    fontWeight: 700,
                  }}
                >
                  Format de numéro invalide (attendu : 06/07 à 10 chiffres ou format international E.164).
                </div>
              ) : windowOpen ? (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: '#ECFDF5',
                    border: '1.5px solid #6EE7B7',
                    color: '#065F46',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '9px',
                  }}
                >
                  <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <div style={{ fontSize: '12px', lineHeight: 1.45 }}>
                    <div style={{ fontWeight: 900 }}>
                      Fenêtre libre de 24 h ouverte ({formatRemainingWindowFr(status.remainingMinutes)} restantes)
                    </div>
                    <div style={{ marginTop: '2px' }}>
                      Dernière réponse reçue le <strong>{formatDateTimeFr(status.lastInboundAt)}</strong> — vous pouvez rédiger un message libre directement.
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: '#FEF9EE',
                    border: '1.5px solid #FDE68A',
                    color: '#92400E',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '9px',
                  }}
                >
                  <Clock size={17} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <div style={{ fontSize: '12px', lineHeight: 1.45 }}>
                    <div style={{ fontWeight: 900 }}>Fenêtre de 24 h fermée — Modèle d’amorce requis</div>
                    <div style={{ marginTop: '2px' }}>
                      Meta impose d’envoyer d’abord un <strong>modèle (template) approuvé</strong>. Dès que le destinataire y répond sur WhatsApp, la saisie libre se débloque automatiquement pendant 24 h.
                    </div>
                  </div>
                </div>
              )}

              {status.allowlistActive && status.allowedByAllowlist && !isBlockedStop && (
                <div
                  style={{
                    padding: '7px 11px',
                    borderRadius: '9px',
                    backgroundColor: '#EBF6FC',
                    border: '1px solid #BAE6FD',
                    color: '#0369A1',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <ShieldCheck size={14} />
                  <span>Garde-fou actif : ce numéro fait bien partie de la liste blanche de test autorisée.</span>
                </div>
              )}
            </>
          )}

          {/* Sélecteur de mode : Texte libre vs Template d'amorce */}
          {!isBlockedStop && !isBlockedAllowlist && (
            <>
              <div
                className="gf-wa-mode-grid"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '8px',
                }}
              >
                <button
                  type="button"
                  disabled={!windowOpen}
                  onClick={() => {
                    setMode('text');
                    setSendError(null);
                  }}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: `1.5px solid ${mode === 'text' ? '#0E7042' : '#D7EAF5'}`,
                    backgroundColor: !windowOpen
                      ? '#F8FAFC'
                      : mode === 'text'
                        ? '#ECFDF5'
                        : '#FFFFFF',
                    color: !windowOpen ? '#94A3B8' : mode === 'text' ? '#065F46' : '#1B4565',
                    textAlign: 'left',
                    cursor: windowOpen ? 'pointer' : 'not-allowed',
                    opacity: windowOpen ? 1 : 0.72,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  <span style={{ fontSize: '12.5px', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <MessageCircle size={13} /> Message libre (24 h)
                  </span>
                  <span style={{ fontSize: '11px', fontWeight: 600 }}>
                    {windowOpen ? 'Disponible maintenant' : 'Réponse du destinataire requise'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMode('template');
                    setSendError(null);
                  }}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: `1.5px solid ${mode === 'template' ? '#3989B7' : '#D7EAF5'}`,
                    backgroundColor: mode === 'template' ? '#EBF6FC' : '#FFFFFF',
                    color: '#1B4565',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  <span style={{ fontSize: '12.5px', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <FileText size={13} /> Modèle d’amorce (Template)
                  </span>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#3989B7' }}>
                    Toujours autorisé (ouvre les 24 h)
                  </span>
                </button>
              </div>

              {mode === 'text' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <label htmlFor="gf-wa-free-text" style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565' }}>
                      Message WhatsApp *
                    </label>
                    <span style={{ fontSize: '11px', color: freeText.length > 3800 ? '#DC2626' : '#64748B' }}>
                      {freeText.length} / 4 096 car.
                    </span>
                  </div>
                  <textarea
                    id="gf-wa-free-text"
                    rows={5}
                    maxLength={4096}
                    value={freeText}
                    onChange={(e) => {
                      setFreeText(e.target.value);
                      setSendError(null);
                    }}
                    placeholder="Rédigez votre message libre pour le salarié ou le contact..."
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '11px 13px',
                      borderRadius: '12px',
                      border: '1.5px solid #CFE3F0',
                      backgroundColor: '#FFFFFF',
                      fontSize: '13px',
                      color: '#1B4565',
                      lineHeight: 1.5,
                      resize: 'vertical',
                      outline: 'none',
                      fontFamily: 'inherit',
                    }}
                  />
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565', marginBottom: '5px' }}>
                      Modèle Meta à envoyer *
                    </div>
                    <FacilitySelect
                      value={selectedTemplateId}
                      onChange={(val) => {
                        setSelectedTemplateId(val);
                        setSendError(null);
                      }}
                      options={WHATSAPP_TEMPLATE_OPTIONS.map((t) => ({
                        value: t.id,
                        label: t.label,
                      }))}
                    />
                    <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '6px', lineHeight: 1.45 }}>
                      {selectedTemplateMeta.description}
                    </div>
                  </div>

                  {selectedTemplateMeta.isCustom && (
                    <div
                      className="gf-wa-custom-tpl-grid"
                      style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: '8px' }}
                    >
                      <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#1B4565' }}>
                        Nom exact du template Meta
                        <input
                          type="text"
                          value={customTemplateName}
                          onChange={(e) => setCustomTemplateName(e.target.value)}
                          placeholder="ex. accueil_salarie_facility"
                          style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            marginTop: '4px',
                            height: '36px',
                            padding: '0 10px',
                            borderRadius: '9px',
                            border: '1.5px solid #CFE3F0',
                            fontSize: '12.5px',
                            color: '#1B4565',
                          }}
                        />
                      </label>
                      <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#1B4565' }}>
                        Code langue
                        <input
                          type="text"
                          value={customLanguageCode}
                          onChange={(e) => setCustomLanguageCode(e.target.value)}
                          placeholder="fr"
                          style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            marginTop: '4px',
                            height: '36px',
                            padding: '0 10px',
                            borderRadius: '9px',
                            border: '1.5px solid #CFE3F0',
                            fontSize: '12.5px',
                            color: '#1B4565',
                          }}
                        />
                      </label>
                    </div>
                  )}

                  {freeText.trim().length > 0 && (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '11px',
                        backgroundColor: '#F8FBFD',
                        border: '1px dashed #B7D8EA',
                        fontSize: '11.5px',
                        color: '#475569',
                        lineHeight: 1.45,
                      }}
                    >
                      <div style={{ fontWeight: 800, color: '#1B4565', marginBottom: '3px' }}>
                        Texte préparé (conservé pour l’envoi libre dès ouverture des 24 h) :
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{freeText}</div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Erreur d'envoi */}
          {sendError && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '12px',
                backgroundColor: sendError.tone === 'warning' ? '#FFFBEB' : '#FEF2F2',
                border: `1.5px solid ${sendError.tone === 'warning' ? '#FCD34D' : '#FCA5A5'}`,
                color: sendError.tone === 'warning' ? '#92400E' : '#991B1B',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '9px',
              }}
            >
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div style={{ fontSize: '12px', lineHeight: 1.45 }}>
                <div style={{ fontWeight: 900 }}>{sendError.title}</div>
                <div style={{ marginTop: '2px' }}>{sendError.detail}</div>
              </div>
            </div>
          )}

          {/* Confirmation d'envoi avec messageId */}
          {sendSuccess && (
            <div
              style={{
                padding: '13px 15px',
                borderRadius: '12px',
                backgroundColor: '#ECFDF5',
                border: '1.5px solid #34D399',
                color: '#065F46',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 900 }}>
                <CheckCircle2 size={17} color="#059669" />
                <span>
                  {sendSuccess.dryRun
                    ? 'Simulation DRY_RUN réussie (aucun appel Meta envoyé)'
                    : sendSuccess.type === 'text'
                      ? `Message libre envoyé vers +${sendSuccess.to} !`
                      : `Modèle « ${sendSuccess.templateName} » (${sendSuccess.languageCode}) envoyé vers +${sendSuccess.to} !`}
                </span>
              </div>

              {sendSuccess.messageId && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexWrap: 'wrap',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #A7F3D0',
                    borderRadius: '8px',
                    padding: '6px 9px',
                    fontSize: '11px',
                  }}
                >
                  <span style={{ fontFamily: 'monospace', wordBreak: 'break-all', color: '#047857' }}>
                    ID : {sendSuccess.messageId}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(sendSuccess.messageId);
                      setCopiedId(true);
                      window.setTimeout(() => setCopiedId(false), 2000);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      border: 'none',
                      backgroundColor: '#DCFCE7',
                      color: '#065F46',
                      borderRadius: '6px',
                      padding: '3px 8px',
                      fontSize: '11px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {copiedId ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedId ? 'Copié' : 'Copier ID'}</span>
                  </button>
                </div>
              )}

              {sendSuccess.type === 'template' && !windowOpen && (
                <div style={{ fontSize: '11.5px', color: '#047857', lineHeight: 1.45 }}>
                  Dès que le destinataire répond sur WhatsApp, cliquez sur <strong>Statut 24h</strong> pour passer en message libre.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pied de modale : lien secours discret wa.me + boutons d'action */}
        <div
          className="gf-wa-modal-footer"
          style={{
            padding: '13px 20px',
            borderTop: '1px solid #E2EFF7',
            backgroundColor: '#F8FBFD',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <a
            href={fallbackWaUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '11.5px',
              fontWeight: 700,
              color: '#64748B',
              textDecoration: 'none',
            }}
            title="Ouvrir l'application WhatsApp manuellement (secours gratuit)"
          >
            <ExternalLink size={12} />
            <span>Ouvrir dans WhatsApp (wa.me)</span>
          </a>

          <div
            className="gf-wa-modal-footer-actions"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <button
              type="button"
              disabled={sending}
              onClick={onClose}
              style={{
                padding: '9px 14px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                backgroundColor: '#FFFFFF',
                color: '#475569',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: sending ? 'not-allowed' : 'pointer',
              }}
            >
              Fermer
            </button>

            <button
              type="submit"
              disabled={!canSubmit}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '9px 16px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: canSubmit ? '#0E7042' : '#CBD5E1',
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 900,
                cursor: canSubmit ? 'pointer' : 'not-allowed',
                boxShadow: canSubmit ? '0 4px 12px rgba(14, 112, 66, 0.25)' : 'none',
              }}
            >
              {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              <span>
                {sending
                  ? 'Envoi en cours...'
                  : mode === 'text'
                    ? 'Envoyer le message'
                    : 'Envoyer le modèle d’amorce'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
