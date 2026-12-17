import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Eye,
  Loader2,
  Mail,
  Monitor,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import { BrevoTemplatePreview, fetchBrevoTemplatePreview } from '../services/brevoCampaignService';

interface BrevoEmailPreviewModalProps {
  templateId: number | null;
  contextLabel?: string;
  onClose: () => void;
}

/**
 * Remplace les variables Brevo courantes par des valeurs d'exemple réalistes pour l'aperçu visuel
 * et neutralise les liens cliquables (zéro risque d'ouvrir un lien ou de déclencher une désinscription).
 */
function buildPreviewHtml(rawHtml: string): string {
  const base = String(rawHtml || '').trim();
  if (!base) {
    return `<!DOCTYPE html><html lang="fr"><body style="font-family:sans-serif;padding:32px;color:#4E7694;text-align:center;">Ce template ne contient pas encore de contenu HTML dans Brevo.</body></html>`;
  }

  let html = base
    .replace(/\{\{\s*params\.PRENOM\s*\}\}/gi, 'Sophie')
    .replace(/\{\{\s*params\.INTERLOCUTEUR\s*\}\}/gi, 'Sophie Martin')
    .replace(/\{\{\s*params\.SITE\s*\}\}/gi, 'Site Client Exemple')
    .replace(/\{\{\s*params\.ENTREPRISE\s*\}\}/gi, 'Entreprise Exemple')
    .replace(/\{\{\s*params\.ANIMATEUR_NOM\s*\}\}/gi, 'Natacha THOMAS')
    .replace(/\{\{\s*params\.ANIMATEUR_TEL\s*\}\}/gi, '06 00 00 00 00')
    .replace(/\{\{\s*contact\.EMAIL\s*\}\}/gi, 'client@exemple.fr')
    .replace(/\{\{\s*contact\.PRENOM\s*\}\}/gi, 'Sophie')
    .replace(/\{\{\s*contact\.NOM\s*\}\}/gi, 'Martin')
    .replace(/\{\{\s*mirror\s*\}\}/gi, '#preview-mirror')
    .replace(/\{\{\s*unsubscribe\s*\}\}/gi, '#preview-unsubscribe');

  const previewSafetyCss = `<style>a{pointer-events:none !important;cursor:default !important;}</style>`;
  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `${previewSafetyCss}</head>`);
  } else {
    html = `${previewSafetyCss}${html}`;
  }
  return html;
}

export default function BrevoEmailPreviewModal({
  templateId,
  contextLabel,
  onClose,
}: BrevoEmailPreviewModalProps) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BrevoTemplatePreview | null>(null);

  const loadPreview = async (id: number, force = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchBrevoTemplatePreview(id, force);
      setPreview(data);
    } catch (err: any) {
      setError(err?.message || "Impossible de charger l'aperçu de cet e-mail depuis Brevo.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (templateId == null) {
      setPreview(null);
      setError(null);
      return;
    }
    void loadPreview(templateId, false);
  }, [templateId]);

  useEffect(() => {
    if (templateId == null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [templateId, onClose]);

  const renderedHtml = useMemo(
    () => (preview ? buildPreviewHtml(preview.htmlContent) : ''),
    [preview]
  );

  if (templateId == null) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        backgroundColor: 'rgba(15, 23, 42, 0.62)',
        backdropFilter: 'blur(4px)',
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
          maxWidth: '900px',
          height: '88vh',
          maxHeight: '860px',
          backgroundColor: '#FFFFFF',
          borderRadius: '20px',
          border: '1px solid #C6DCEB',
          boxShadow: '0 28px 70px rgba(27, 69, 101, 0.34)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* En-tête dégradé Groupe Facility */}
        <div
          style={{
            background: 'linear-gradient(135deg, #1B4565 0%, #3989B7 100%)',
            padding: '14px 18px',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255, 255, 255, 0.16)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Eye size={17} color="#FFFFFF" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900 }}>
                  Aperçu de l’e-mail
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 900,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  }}
                >
                  Template #{templateId}
                </span>
                {preview && (
                  <span
                    style={{
                      fontSize: '10.5px',
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      backgroundColor: preview.isActive ? '#DCFCE7' : '#FEF3DF',
                      color: preview.isActive ? '#166534' : '#9A4312',
                    }}
                  >
                    {preview.isActive ? 'Actif sur Brevo' : 'Brouillon'}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '11.5px', color: 'rgba(255, 255, 255, 0.86)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {contextLabel ? `${contextLabel} · ` : ''}
                {preview?.name || 'Chargement depuis Brevo…'}
              </div>
            </div>
          </div>

          {/* Contrôles Ordinateur / Mobile + Actualiser + Fermer */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div
              style={{
                display: 'inline-flex',
                backgroundColor: 'rgba(15, 23, 42, 0.25)',
                padding: '3px',
                borderRadius: '10px',
                gap: '3px',
              }}
            >
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 10px',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: viewport === 'desktop' ? '#FFFFFF' : 'transparent',
                  color: viewport === 'desktop' ? '#1B4565' : 'rgba(255,255,255,0.88)',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Monitor size={13} /> Ordinateur
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 10px',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: viewport === 'mobile' ? '#FFFFFF' : 'transparent',
                  color: viewport === 'mobile' ? '#1B4565' : 'rgba(255,255,255,0.88)',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Smartphone size={13} /> Mobile
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadPreview(templateId, true)}
              disabled={loading}
              title="Recharger la dernière version depuis Brevo"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '9px',
                border: 'none',
                backgroundColor: 'rgba(255, 255, 255, 0.16)',
                color: '#FFFFFF',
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
              title="Fermer (Échap)"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '9px',
                border: 'none',
                backgroundColor: 'rgba(255, 255, 255, 0.2)',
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

        {/* En-tête e-mail (De / Objet) façon boîte de réception */}
        {preview && (
          <div
            style={{
              padding: '11px 18px',
              backgroundColor: '#F8FBFE',
              borderBottom: '1px solid #DCEBF5',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '10px',
              fontSize: '12px',
              flexShrink: 0,
            }}
          >
            <div>
              <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                De
              </span>
              <div style={{ fontWeight: 800, color: '#1B4565', marginTop: '2px' }}>
                {preview.senderName || 'GROUPE FACILITY'}{' '}
                {preview.senderEmail ? (
                  <span style={{ fontWeight: 600, color: '#3989B7' }}>&lt;{preview.senderEmail}&gt;</span>
                ) : null}
              </div>
            </div>
            <div>
              <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Objet affiché au client
              </span>
              <div style={{ fontWeight: 800, color: '#1B4565', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Mail size={13} color="#39A9DC" />
                <span>{preview.subject || '(Sans objet)'}</span>
              </div>
            </div>
          </div>
        )}

        {/* Zone de prévisualisation HTML isolée (iframe sandbox) */}
        <div
          style={{
            flex: 1,
            backgroundColor: '#E9F2F8',
            padding: '16px',
            overflow: 'auto',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'stretch',
          }}
        >
          {loading ? (
            <div style={{ margin: 'auto', textAlign: 'center', color: '#3989B7' }}>
              <Loader2 size={28} className="animate-spin" style={{ margin: '0 auto 10px', color: '#39A9DC' }} />
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#1B4565' }}>
                Chargement du rendu HTML depuis Brevo…
              </div>
            </div>
          ) : error ? (
            <div
              style={{
                margin: 'auto',
                maxWidth: '460px',
                backgroundColor: '#FFFFFF',
                border: '1px solid #FECACA',
                borderRadius: '14px',
                padding: '18px 20px',
                textAlign: 'center',
                color: '#991B1B',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <AlertCircle size={24} color="#DC2626" />
              <div style={{ fontSize: '13.5px', fontWeight: 900 }}>Impossible d’afficher l’aperçu</div>
              <div style={{ fontSize: '12px', color: '#7F1D1D' }}>{error}</div>
              <button
                type="button"
                onClick={() => void loadPreview(templateId, true)}
                style={{
                  marginTop: '4px',
                  padding: '7px 14px',
                  borderRadius: '9px',
                  border: '1px solid #C6DCEB',
                  backgroundColor: '#F4F9FC',
                  color: '#1B4565',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Réessayer
              </button>
            </div>
          ) : (
            <div
              style={{
                width: viewport === 'mobile' ? '390px' : '100%',
                maxWidth: viewport === 'mobile' ? '390px' : '700px',
                height: '100%',
                minHeight: '420px',
                backgroundColor: '#FFFFFF',
                borderRadius: viewport === 'mobile' ? '26px' : '12px',
                border: viewport === 'mobile' ? '8px solid #1B4565' : '1px solid #C6DCEB',
                boxShadow: '0 12px 32px rgba(27, 69, 101, 0.14)',
                overflow: 'hidden',
                transition: 'width 0.2s ease, max-width 0.2s ease, border-radius 0.2s ease',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <iframe
                title={`Aperçu Brevo Template #${templateId}`}
                srcDoc={renderedHtml}
                sandbox="allow-same-origin"
                style={{
                  width: '100%',
                  height: '100%',
                  border: 'none',
                  backgroundColor: '#FFFFFF',
                }}
              />
            </div>
          )}
        </div>

        {/* Pied de modale */}
        <div
          style={{
            padding: '10px 18px',
            backgroundColor: '#FFFFFF',
            borderTop: '1px solid #DCEBF5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: '11.5px', color: '#4E7694' }}>
            Aperçu fidèle au rendu Brevo (variables client illustrées avec un exemple · liens désactivés en prévisualisation).
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <a
              href={`https://app.brevo.com/templates/email/edit/${templateId}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '7px 12px',
                borderRadius: '9px',
                border: '1px solid #B4DDF0',
                backgroundColor: '#F4F9FC',
                color: '#1B4565',
                fontSize: '12px',
                fontWeight: 800,
                textDecoration: 'none',
              }}
            >
              Modifier dans Brevo <ExternalLink size={12} />
            </a>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '7px 16px',
                borderRadius: '9px',
                border: 'none',
                backgroundColor: '#1B4565',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
