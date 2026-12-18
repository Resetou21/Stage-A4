import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Loader2, Mail } from 'lucide-react';
import {
  BrevoTemplatePreview,
  fetchBrevoTemplatePreview,
  getCachedBrevoTemplatePreview,
} from '../services/brevoCampaignService';

interface BrevoEmailThumbnailProps {
  templateId: number | null;
  variant?: 'mini' | 'card' | 'confirm';
  onClick?: () => void;
  title?: string;
}

const VIRTUAL_WIDTH = 640;

const VARIANT_HEIGHT: Record<'mini' | 'card' | 'confirm', number> = {
  mini: 68,
  card: 152,
  confirm: 190,
};

function buildThumbnailHtml(rawHtml: string): string {
  const base = String(rawHtml || '').trim();
  if (!base) return '';
  let html = base
    .replace(/\{\{\s*params\.PRENOM\s*\}\}/gi, 'Sophie')
    .replace(/\{\{\s*params\.INTERLOCUTEUR\s*\}\}/gi, 'Sophie Martin')
    .replace(/\{\{\s*params\.SITE\s*\}\}/gi, 'Site Client')
    .replace(/\{\{\s*params\.ENTREPRISE\s*\}\}/gi, 'Entreprise Client')
    .replace(/\{\{\s*contact\.EMAIL\s*\}\}/gi, 'client@exemple.fr')
    .replace(/\{\{\s*mirror\s*\}\}/gi, '#')
    .replace(/\{\{\s*unsubscribe\s*\}\}/gi, '#');

  const css = `<style>html,body{margin:0 !important;padding:0 !important;overflow:hidden !important;pointer-events:none !important;user-select:none !important;}</style>`;
  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `${css}</head>`);
  } else {
    html = `${css}${html}`;
  }
  return html;
}

export default function BrevoEmailThumbnail({
  templateId,
  variant = 'card',
  onClick,
  title,
}: BrevoEmailThumbnailProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState<number>(variant === 'mini' ? 108 : 260);
  const [hovered, setHovered] = useState(false);
  const [preview, setPreview] = useState<BrevoTemplatePreview | null>(() =>
    templateId ? getCachedBrevoTemplatePreview(templateId) : null
  );
  const [loading, setLoading] = useState<boolean>(() =>
    Boolean(templateId && !getCachedBrevoTemplatePreview(templateId))
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setBoxWidth(w);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(measure);
      obs.observe(el);
      return () => obs.disconnect();
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (!templateId || templateId <= 0) {
      setPreview(null);
      setLoading(false);
      return;
    }
    const cached = getCachedBrevoTemplatePreview(templateId);
    if (cached) {
      setPreview(cached);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchBrevoTemplatePreview(templateId, false)
      .then((data) => {
        if (active) setPreview(data);
      })
      .catch(() => {
        if (active) setPreview(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [templateId]);

  const renderedHtml = useMemo(
    () => (preview?.htmlContent ? buildThumbnailHtml(preview.htmlContent) : ''),
    [preview]
  );

  if (!templateId || templateId <= 0) return null;

  const height = VARIANT_HEIGHT[variant];
  const scale = Math.max(0.14, Math.min(1, boxWidth / VIRTUAL_WIDTH));
  const virtualHeight = Math.ceil(height / scale);

  return (
    <div
      ref={containerRef}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      title={title || 'Cliquer pour agrandir l’aperçu (Ordinateur / Mobile)'}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: 'relative',
        width: variant === 'mini' ? '108px' : '100%',
        height: `${height}px`,
        borderRadius: variant === 'mini' ? '10px' : '11px',
        border: hovered && onClick ? '1.5px solid #39A9DC' : '1px solid #CFE3F0',
        backgroundColor: '#F4F9FC',
        overflow: 'hidden',
        cursor: onClick ? 'pointer' : 'default',
        flexShrink: 0,
        boxShadow:
          hovered && onClick
            ? '0 6px 16px rgba(57, 169, 220, 0.22)'
            : '0 1px 4px rgba(27, 69, 101, 0.06)',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
      }}
    >
      {loading ? (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '5px',
            color: '#3989B7',
            fontSize: '11px',
            fontWeight: 700,
          }}
        >
          <Loader2 size={variant === 'mini' ? 14 : 18} className="animate-spin" color="#39A9DC" />
          {variant !== 'mini' && <span>Aperçu visuel…</span>}
        </div>
      ) : renderedHtml ? (
        <>
          <iframe
            title={`Miniature template #${templateId}`}
            srcDoc={renderedHtml}
            sandbox="allow-same-origin"
            scrolling="no"
            tabIndex={-1}
            style={{
              width: `${VIRTUAL_WIDTH}px`,
              height: `${virtualHeight}px`,
              border: 'none',
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              pointerEvents: 'none',
              backgroundColor: '#FFFFFF',
              display: 'block',
            }}
          />
          {/* Dégradé discret en bas pour un rendu galerie façon Brevo */}
          <div
            style={{
              position: 'absolute',
              inset: 'auto 0 0 0',
              height: variant === 'mini' ? '20px' : '32px',
              background: 'linear-gradient(to top, rgba(255,255,255,0.92), rgba(255,255,255,0))',
              pointerEvents: 'none',
            }}
          />
        </>
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px',
            color: '#64748B',
            fontSize: '11px',
            fontWeight: 700,
          }}
        >
          <Mail size={variant === 'mini' ? 14 : 18} color="#94A3B8" />
          {variant !== 'mini' && <span>Aucun contenu HTML</span>}
        </div>
      )}

      {/* Badge d'agrandissement au survol */}
      {onClick && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: hovered ? 'rgba(27, 69, 101, 0.28)' : 'transparent',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'background-color 0.15s ease',
            pointerEvents: 'none',
          }}
        >
          {hovered && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: variant === 'mini' ? '3px 7px' : '6px 12px',
                borderRadius: '999px',
                backgroundColor: '#1B4565',
                color: '#FFFFFF',
                fontSize: variant === 'mini' ? '10px' : '11.5px',
                fontWeight: 800,
                boxShadow: '0 4px 12px rgba(15, 23, 42, 0.28)',
              }}
            >
              <Eye size={variant === 'mini' ? 10 : 12} />
              {variant === 'mini' ? 'Voir' : 'Agrandir l’aperçu'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
