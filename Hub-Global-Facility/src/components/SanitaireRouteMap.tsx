import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Flag, Shuffle, Smartphone, Sparkles, Wrench } from 'lucide-react';
import { SanitairePassage, SanitaireSite, TourDirection, TourOrderMode } from '../services/sanitaireService';

interface SanitaireRouteMapProps {
  secteur: string;
  sites: SanitaireSite[];
  orderMode: TourOrderMode;
  variant: 'config' | 'live';
  direction?: TourDirection;
  startCode?: string;
  dayLabel?: string;
  isMarketDay?: boolean;
  marketNote?: string;
  // Config callbacks
  onSelectStartCode?: (code: string) => void;
  onToggleDirection?: () => void;
  onMoveSite?: (index: number, delta: -1 | 1) => void;
  reorderingId?: string | null;
  // Live mode data
  passagesByCode?: Map<string, SanitairePassage[]>;
  openAnomaliesByCode?: Map<string, number>;
}

const SVG_W = 640;
const STEP_H = 104;
const STEP_H_MOBILE = 96;
const PAD_Y = 56;
const PAD_Y_MOBILE = 46;
const LEFT_X = 128; // 20%
const RIGHT_X = 512; // 80%

function getNodeX(idx: number): number {
  return idx % 2 === 0 ? LEFT_X : RIGHT_X;
}

function getNodeY(idx: number): number {
  return PAD_Y + idx * STEP_H;
}

function getMobileNodeX(idx: number): number {
  // Légère ondulation sinueuse à gauche (26px <-> 38px) pour garder toute la largeur aux cartes sur téléphone
  return idx % 2 === 0 ? 26 : 38;
}

function getMobileNodeY(idx: number): number {
  return PAD_Y_MOBILE + idx * STEP_H_MOBILE;
}

/**
 * Calcule le point et l'angle tangent au milieu (t = 0.5) d'une courbe de Bézier cubique
 * reliant (x1, y1) à (x2, y2) avec points de contrôle verticaux (x1, midY) et (x2, midY).
 */
function buildSegmentBezier(x1: number, y1: number, x2: number, y2: number) {
  const midY = (y1 + y2) / 2;
  const d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  // À t = 0.5 sur cette S-curve symétrique :
  // B(0.5) = ((x1 + x2)/2, (y1 + y2)/2)
  // B'(0.5) = (1.5 * (x2 - x1), 0.75 * (y2 - y1))
  const mx = (x1 + x2) / 2;
  const my = midY;
  const dx = 1.5 * (x2 - x1);
  const dy = 0.75 * (y2 - y1);
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  return { d, mx, my, angleDeg };
}

export const SanitaireRouteMap: React.FC<SanitaireRouteMapProps> = ({
  secteur,
  sites,
  orderMode,
  variant,
  direction = 'normal',
  startCode = '',
  dayLabel = '',
  isMarketDay = false,
  marketNote = '',
  onSelectStartCode,
  onToggleDirection,
  onMoveSite,
  reorderingId = null,
  passagesByCode,
  openAnomaliesByCode,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isCompact, setIsCompact] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 560 : false
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setIsCompact(w < 540);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (sites.length === 0) {
    return (
      <div
        style={{
          background: '#F8FAFC',
          border: '1.5px dashed #CBD5E1',
          borderRadius: '16px',
          padding: '28px 18px',
          textAlign: 'center',
          color: '#64748B',
          fontSize: '13px',
          fontWeight: 700,
        }}
      >
        Aucun sanitaire actif sur <strong>{secteur}</strong> pour cette sélection.
      </div>
    );
  }

  // =========================================================================
  // MODE 1 : PARCOURS LIBRE (Constellation de bulles interactives, sans ordre imposé)
  // =========================================================================
  if (orderMode === 'free') {
    const doneCount =
      variant === 'live' && passagesByCode
        ? sites.filter((s) => s.statut === 'Actif' && (passagesByCode.get(s.code) || []).length > 0).length
        : 0;
    const activeCount = sites.filter((s) => s.statut === 'Actif').length;

    return (
      <div
        ref={containerRef}
        style={{
          position: 'relative',
          background: 'radial-gradient(circle at 18% 12%, #EBF6FC 0%, #F8FAFC 55%, #FFFFFF 100%)',
          border: '1.5px solid #BAE6FD',
          borderRadius: '18px',
          padding: isCompact ? '12px' : '16px',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 11px',
                borderRadius: '999px',
                background: 'linear-gradient(135deg, #1B4565, #39A9DC)',
                color: '#FFFFFF',
                fontSize: '11.5px',
                fontWeight: 900,
              }}
            >
              <Shuffle size={12} /> Parcours libre · {secteur}
            </span>
            {dayLabel && (
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#3989B7' }}>
                {dayLabel}
                {variant === 'live' ? ` · ${doneCount}/${activeCount} faits` : ` · ${sites.length} sanitaires`}
              </span>
            )}
          </div>
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748B' }}>
            Ordre au choix de l’agent sur le terrain
          </span>
        </div>

        {isMarketDay && (
          <div
            style={{
              marginBottom: '12px',
              padding: '8px 12px',
              borderRadius: '11px',
              background: '#FFFBEB',
              border: '1px solid #F59E0B',
              color: '#92400E',
              fontSize: '12px',
              fontWeight: 800,
            }}
          >
            🛍️ Jour de marché ({dayLabel}){marketNote ? ` — ${marketNote}` : ''}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isCompact
              ? 'repeat(auto-fill, minmax(138px, 1fr))'
              : 'repeat(auto-fill, minmax(175px, 1fr))',
            gap: isCompact ? '8px' : '10px',
          }}
        >
          {sites.map((s) => {
            const passes = (passagesByCode && passagesByCode.get(s.code)) || [];
            const reqPasses = Math.max(1, s.passagesJour || 1);
            const isPaused = s.statut !== 'Actif';
            const isDone = variant === 'live' && passes.length >= reqPasses;
            const isPartial = variant === 'live' && passes.length > 0 && passes.length < reqPasses;
            const openAnoms = (openAnomaliesByCode && openAnomaliesByCode.get(s.code)) || 0;
            const lastPass = passes[passes.length - 1];

            const ringColor = isPaused
              ? '#94A3B8'
              : isDone
                ? '#10B981'
                : openAnoms > 0
                  ? '#D66927'
                  : isPartial
                    ? '#F7AC37'
                    : '#39A9DC';

            return (
              <div
                key={s.id}
                style={{
                  background: isDone ? '#F0FDF4' : isPaused ? '#F8FAFC' : '#FFFFFF',
                  border: `1.5px solid ${isDone ? '#86EFAC' : openAnoms > 0 ? '#FDBA74' : '#D9EAF4'}`,
                  borderRadius: '15px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: '6px',
                  opacity: isPaused ? 0.65 : 1,
                  boxShadow: '0 4px 12px rgba(27, 69, 101, 0.05)',
                }}
              >
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '50%',
                    background: isDone
                      ? 'linear-gradient(135deg, #10B981, #059669)'
                      : isPaused
                        ? '#E2E8F0'
                        : `linear-gradient(135deg, #1B4565, ${ringColor})`,
                    color: isPaused ? '#64748B' : '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 900,
                    fontSize: '14px',
                    boxShadow: `0 0 0 4px ${isDone ? 'rgba(16,185,129,0.16)' : 'rgba(57,169,220,0.16)'}`,
                  }}
                >
                  {isPaused ? <Wrench size={17} /> : isDone ? <Check size={20} strokeWidth={3} /> : '🚾'}
                </div>
                <div style={{ fontSize: '13px', fontWeight: 900, color: '#1B4565', lineHeight: 1.25 }}>
                  {s.name}
                </div>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>
                  {s.code} · {s.passagesJourLabel}/j
                </div>
                {variant === 'live' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px', marginTop: '2px' }}>
                    {isDone && lastPass && (
                      <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: '#DCFCE7', color: '#047857' }}>
                        ✓ {lastPass.heure} ({passes.length}/{reqPasses})
                      </span>
                    )}
                    {isPartial && lastPass && (
                      <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: '#FEF3C7', color: '#92400E' }}>
                        ⏳ {passes.length}/{reqPasses} ({lastPass.heure})
                      </span>
                    )}
                    {openAnoms > 0 && (
                      <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: '#FEE2E2', color: '#B91C1C' }}>
                        ⚠️ {openAnoms}
                      </span>
                    )}
                    <a
                      href={s.qrUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        padding: '2px 8px',
                        borderRadius: '999px',
                        background: '#EBF6FC',
                        color: '#1B4565',
                        textDecoration: 'none',
                      }}
                    >
                      <Smartphone size={11} /> QR
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // =========================================================================
  // MODE 2 : PARCOURS GUIDÉ — ROUTE SINUEUSE SVG (S-CURVE) ULTRA VISUELLE
  // (Quinconce gauche/droite sur PC/tablette, onde verticale gauche + cartes pleine largeur sur mobile)
  // =========================================================================
  const totalH = isCompact
    ? PAD_Y_MOBILE * 2 + Math.max(0, sites.length - 1) * STEP_H_MOBILE
    : PAD_Y * 2 + Math.max(0, sites.length - 1) * STEP_H;

  // Trouver le 1er site actif encore à faire en mode live (pour l'anneau pulsant "Prochain")
  const nextLiveCode =
    variant === 'live' && passagesByCode
      ? sites.find(
          (s) => s.statut === 'Actif' && (passagesByCode.get(s.code) || []).length < Math.max(1, s.passagesJour || 1)
        )?.code || null
      : null;

  const isSiteDoneLive = (s: SanitaireSite) => {
    if (variant !== 'live' || !passagesByCode) return false;
    return (passagesByCode.get(s.code) || []).length >= Math.max(1, s.passagesJour || 1);
  };

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        background: 'linear-gradient(180deg, #F4F9FC 0%, #FFFFFF 100%)',
        border: '1.5px solid #B7D8EA',
        borderRadius: '18px',
        padding: isCompact ? '12px' : '16px',
        overflow: 'hidden',
      }}
    >
      <style>{`
        @keyframes gfRouteFlow {
          to { stroke-dashoffset: -32; }
        }
        @keyframes gfNodePulse {
          0% { box-shadow: 0 0 0 0 rgba(57, 169, 220, 0.55); }
          70% { box-shadow: 0 0 0 12px rgba(57, 169, 220, 0); }
          100% { box-shadow: 0 0 0 0 rgba(57, 169, 220, 0); }
        }
        .gf-route-dash {
          animation: gfRouteFlow 1.4s linear infinite;
        }
        .gf-route-node-btn {
          transition: transform 0.16s ease, box-shadow 0.16s ease;
        }
        .gf-route-node-btn:hover {
          transform: translate(-50%, -50%) scale(1.09) !important;
        }
        .gf-node-next-pulse {
          animation: gfNodePulse 1.8s ease-out infinite;
        }
      `}</style>

      {/* En-tête visuel de la carte d'itinéraire */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          marginBottom: '12px',
          paddingBottom: '10px',
          borderBottom: '1px solid #E2E8F0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 11px',
              borderRadius: '999px',
              background: 'linear-gradient(135deg, #1B4565, #39A9DC)',
              color: '#FFFFFF',
              fontSize: '11.5px',
              fontWeight: 900,
            }}
          >
            <Sparkles size={12} /> Parcours guidé · {secteur}
          </span>
          {dayLabel && (
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 800,
                padding: '3px 9px',
                borderRadius: '999px',
                background: direction === 'inverse' ? '#FFFBEB' : '#ECFDF5',
                border: `1px solid ${direction === 'inverse' ? '#FCD34D' : '#A7F3D0'}`,
                color: direction === 'inverse' ? '#92400E' : '#065F46',
              }}
            >
              {dayLabel} · {direction === 'inverse' ? '⬆️ Sens inversé' : '⬇️ Sens normal'}
            </span>
          )}
          {isMarketDay && (
            <span
              style={{
                fontSize: '11px',
                fontWeight: 900,
                padding: '3px 9px',
                borderRadius: '999px',
                background: '#FEF3C7',
                border: '1px solid #F59E0B',
                color: '#92400E',
              }}
            >
              🛍️ Marché
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {variant === 'config' && onToggleDirection && (
            <button
              type="button"
              onClick={onToggleDirection}
              style={{
                padding: '6px 11px',
                borderRadius: '9px',
                border: '1.5px solid #39A9DC',
                background: '#FFFFFF',
                color: '#1B4565',
                fontSize: '11.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              ⇅ Inverser le sens ({dayLabel || 'jour'})
            </button>
          )}
          {variant === 'config' && onSelectStartCode && (
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>
              Cliquez sur un cercle pour définir le 🏁 départ
            </span>
          )}
        </div>
      </div>

      {isMarketDay && marketNote && (
        <div
          style={{
            marginBottom: '10px',
            padding: '7px 11px',
            borderRadius: '10px',
            background: '#FFFBEB',
            border: '1px solid #FDE68A',
            color: '#92400E',
            fontSize: '12px',
            fontWeight: 700,
          }}
        >
          🛍️ <strong>Jour de marché :</strong> {marketNote}
        </div>
      )}

      {/* Canevas de la route sinueuse SVG + Étapes interactives */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '680px',
          height: `${totalH}px`,
          margin: '0 auto',
        }}
      >
        {/* Route courbe SVG en arrière-plan */}
        <svg
          viewBox={isCompact ? `0 0 72 ${totalH}` : `0 0 ${SVG_W} ${totalH}`}
          preserveAspectRatio={isCompact ? 'none' : 'none'}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: isCompact ? '72px' : '100%',
            height: '100%',
            pointerEvents: 'none',
            overflow: 'visible',
          }}
        >
          <defs>
            <linearGradient id="gfRoadGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#39A9DC" />
              <stop offset="50%" stopColor="#3989B7" />
              <stop offset="100%" stopColor="#1B4565" />
            </linearGradient>
            <linearGradient id="gfRoadDoneGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
          </defs>

          {sites.slice(0, -1).map((site, idx) => {
            const x1 = isCompact ? getMobileNodeX(idx) : getNodeX(idx);
            const y1 = isCompact ? getMobileNodeY(idx) : getNodeY(idx);
            const x2 = isCompact ? getMobileNodeX(idx + 1) : getNodeX(idx + 1);
            const y2 = isCompact ? getMobileNodeY(idx + 1) : getNodeY(idx + 1);
            const { d, mx, my, angleDeg } = buildSegmentBezier(x1, y1, x2, y2);
            const segDone = variant === 'live' && isSiteDoneLive(site);

            return (
              <g key={`${site.id}-seg`}>
                {/* Halo large de la route */}
                <path
                  d={d}
                  fill="none"
                  stroke={segDone ? '#A7F3D0' : '#D9EAF4'}
                  strokeWidth={isCompact ? 10 : 14}
                  strokeLinecap="round"
                />
                {/* Ligne intérieure animée qui matérialise le flux de la tournée */}
                <path
                  d={d}
                  fill="none"
                  stroke={segDone ? 'url(#gfRoadDoneGrad)' : 'url(#gfRoadGrad)'}
                  strokeWidth={isCompact ? 3.2 : 4}
                  strokeLinecap="round"
                  strokeDasharray="9 7"
                  className="gf-route-dash"
                />
                {/* Pastille directionnelle au milieu de chaque virage */}
                <g transform={`translate(${mx}, ${my}) rotate(${angleDeg})`}>
                  <circle
                    r={isCompact ? 8 : 10}
                    fill={segDone ? '#10B981' : '#FFFFFF'}
                    stroke={segDone ? '#059669' : '#39A9DC'}
                    strokeWidth={2}
                  />
                  <path
                    d={isCompact ? 'M -2.5 -2.5 L 2.5 0 L -2.5 2.5' : 'M -3.5 -3.5 L 3.5 0 L -3.5 3.5'}
                    fill="none"
                    stroke={segDone ? '#FFFFFF' : '#1B4565'}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              </g>
            );
          })}
        </svg>

        {/* Cercles d'étapes + Cartes infos positionnées en quinconce (PC) ou pleine largeur (mobile) */}
        {sites.map((s, idx) => {
          const isLeft = isCompact ? true : idx % 2 === 0;
          const xPct = (getNodeX(idx) / SVG_W) * 100;
          const mobileX = getMobileNodeX(idx);
          const yPx = isCompact ? getMobileNodeY(idx) : getNodeY(idx);
          const isFirst = idx === 0;
          const isCustomStart = Boolean(startCode) && s.code.toUpperCase() === startCode.toUpperCase();
          const isPaused = s.statut !== 'Actif';
          const passes = (passagesByCode && passagesByCode.get(s.code)) || [];
          const reqPasses = Math.max(1, s.passagesJour || 1);
          const isDone = variant === 'live' && passes.length >= reqPasses;
          const isPartial = variant === 'live' && passes.length > 0 && passes.length < reqPasses;
          const isNext = variant === 'live' && nextLiveCode === s.code;
          const openAnoms = (openAnomaliesByCode && openAnomaliesByCode.get(s.code)) || 0;
          const lastPass = passes[passes.length - 1];

          const circleBg = isPaused
            ? '#E2E8F0'
            : isDone
              ? 'linear-gradient(135deg, #10B981, #059669)'
              : isFirst || isCustomStart
                ? 'linear-gradient(135deg, #F7AC37, #D66927)'
                : isNext
                  ? 'linear-gradient(135deg, #39A9DC, #1B4565)'
                  : openAnoms > 0
                    ? 'linear-gradient(135deg, #F97316, #DC2626)'
                    : 'linear-gradient(135deg, #1B4565, #3989B7)';

          const nodeSize = isCompact ? (isFirst || isNext ? '44px' : '40px') : isFirst || isNext ? '54px' : '48px';

          return (
            <React.Fragment key={s.id}>
              {/* Cercle étape */}
              <button
                type="button"
                className={`gf-route-node-btn${isNext ? ' gf-node-next-pulse' : ''}`}
                disabled={variant !== 'config' || !onSelectStartCode}
                onClick={() => {
                  if (variant === 'config' && onSelectStartCode) {
                    onSelectStartCode(isCustomStart ? '' : s.code);
                  }
                }}
                title={
                  variant === 'config'
                    ? isCustomStart
                      ? 'Départ personnalisé (cliquer pour réinitialiser)'
                      : `Définir « ${s.name} » comme point de départ (${dayLabel || 'jour'})`
                    : `${idx + 1}. ${s.name}`
                }
                style={{
                  position: 'absolute',
                  left: isCompact ? `${mobileX}px` : `${xPct}%`,
                  top: `${yPx}px`,
                  transform: 'translate(-50%, -50%)',
                  width: nodeSize,
                  height: nodeSize,
                  borderRadius: '50%',
                  border: '3px solid #FFFFFF',
                  background: circleBg,
                  color: isPaused ? '#64748B' : '#FFFFFF',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: isCompact ? '13px' : '14px',
                  cursor: variant === 'config' && onSelectStartCode ? 'pointer' : 'default',
                  boxShadow: isFirst
                    ? '0 6px 18px rgba(214, 105, 39, 0.35)'
                    : isDone
                      ? '0 6px 16px rgba(16, 185, 129, 0.30)'
                      : '0 6px 16px rgba(27, 69, 101, 0.24)',
                  zIndex: 3,
                }}
              >
                {isPaused ? (
                  <Wrench size={isCompact ? 15 : 17} />
                ) : isDone ? (
                  <Check size={isCompact ? 18 : 22} strokeWidth={3} />
                ) : isFirst ? (
                  <>
                    <Flag size={12} style={{ marginBottom: '-1px' }} />
                    <span style={{ fontSize: '10.5px', lineHeight: 1.1 }}>1</span>
                  </>
                ) : (
                  <span>{idx + 1}</span>
                )}
              </button>

              {/* Carte sanitaire accolée au cercle */}
              <div
                style={{
                  position: 'absolute',
                  top: `${yPx}px`,
                  transform: 'translateY(-50%)',
                  ...(isCompact
                    ? { left: '66px', right: '0px' }
                    : isLeft
                      ? { left: `calc(${xPct}% + 36px)`, right: '4px' }
                      : { right: `calc(${100 - xPct}% + 36px)`, left: '4px' }),
                  background: isDone ? '#F0FDF4' : isNext ? '#EBF6FC' : '#FFFFFF',
                  border: `1.5px solid ${
                    isDone
                      ? '#86EFAC'
                      : isNext
                        ? '#39A9DC'
                        : isFirst
                          ? '#F7AC37'
                          : openAnoms > 0
                            ? '#FCA5A5'
                            : '#E2E8F0'
                  }`,
                  borderRadius: '13px',
                  padding: isCompact ? '7px 9px' : '8px 11px',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.05)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: isCompact ? '6px' : '8px',
                  opacity: isPaused ? 0.65 : 1,
                  zIndex: 2,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '13px',
                        fontWeight: 900,
                        color: '#1B4565',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {s.name}
                    </span>
                    {isFirst && (
                      <span
                        style={{
                          fontSize: '9.5px',
                          fontWeight: 900,
                          padding: '1px 6px',
                          borderRadius: '999px',
                          background: '#FFF7ED',
                          border: '1px solid #F7AC37',
                          color: '#C2410C',
                        }}
                      >
                        🏁 Départ
                      </span>
                    )}
                    {isNext && (
                      <span
                        style={{
                          fontSize: '9.5px',
                          fontWeight: 900,
                          padding: '1px 6px',
                          borderRadius: '999px',
                          background: '#39A9DC',
                          color: '#FFFFFF',
                        }}
                      >
                        Prochain
                      </span>
                    )}
                    {openAnoms > 0 && (
                      <span
                        style={{
                          fontSize: '9.5px',
                          fontWeight: 900,
                          padding: '1px 6px',
                          borderRadius: '999px',
                          background: '#FEE2E2',
                          color: '#B91C1C',
                        }}
                      >
                        ⚠️ {openAnoms}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px', fontWeight: 600 }}>
                    {s.code} · {s.passagesJourLabel}/j
                    {variant === 'live' && isDone && lastPass ? ` · ✓ ${lastPass.heure} (${lastPass.salarie})` : ''}
                    {variant === 'live' && isPartial && lastPass ? ` · ⏳ ${passes.length}/${reqPasses} (${lastPass.heure})` : ''}
                    {variant === 'config' && s.consigne ? ` · 📌 ${s.consigne.slice(0, 38)}` : ''}
                  </div>
                </div>

                {/* Actions rapides à droite de la carte */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                  {variant === 'live' && (
                    <a
                      href={s.qrUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '5px 8px',
                        borderRadius: '8px',
                        background: isNext ? '#1B4565' : '#EBF6FC',
                        color: isNext ? '#FFFFFF' : '#1B4565',
                        fontSize: '11px',
                        fontWeight: 800,
                        textDecoration: 'none',
                      }}
                    >
                      <Smartphone size={12} /> QR
                    </a>
                  )}
                  {variant === 'config' && onMoveSite && (
                    <>
                      <button
                        type="button"
                        disabled={idx === 0 || reorderingId !== null}
                        onClick={() => onMoveSite(idx, -1)}
                        title="Monter cette étape"
                        style={{
                          padding: '4px 6px',
                          borderRadius: '7px',
                          border: '1px solid #CBD5E1',
                          background: idx === 0 ? '#F1F5F9' : '#FFFFFF',
                          color: idx === 0 ? '#94A3B8' : '#1B4565',
                          cursor: idx === 0 ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sites.length - 1 || reorderingId !== null}
                        onClick={() => onMoveSite(idx, 1)}
                        title="Descendre cette étape"
                        style={{
                          padding: '4px 6px',
                          borderRadius: '7px',
                          border: '1px solid #CBD5E1',
                          background: idx === sites.length - 1 ? '#F1F5F9' : '#FFFFFF',
                          color: idx === sites.length - 1 ? '#94A3B8' : '#1B4565',
                          cursor: idx === sites.length - 1 ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <ArrowDown size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

export default SanitaireRouteMap;
