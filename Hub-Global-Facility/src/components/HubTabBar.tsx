import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface HubTabItem {
  id: string;
  label: string;
  shortLabel?: string;
  badge?: string | number;
  badgeBg?: string;
  badgeColor?: string;
  badgeBorder?: string;
}

interface HubTabBarProps {
  tabs: HubTabItem[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel?: string;
  sticky?: boolean;
  rightSlot?: React.ReactNode;
  style?: React.CSSProperties;
}

/**
 * Barre d'onglets unifiée Groupe Facility (style épuré souligné bleu, identique Hub QHSE & Hub R. Secteur).
 * - Desktop : barre horizontale épurée avec filet inférieur et indicateur actif #0097D7.
 * - Mobile / Tablette : défilement horizontal tactile fluide (sans scrollbar visible), chevrons < / > automatiques
 *   et centrage doux de l'onglet actif.
 */
export default function HubTabBar({
  tabs,
  activeId,
  onSelect,
  ariaLabel = 'Navigation du Hub',
  sticky = false,
  rightSlot,
  style,
}: HubTabBarProps) {
  const navRef = useRef<HTMLElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const checkScroll = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 6);
    setCanRight(el.scrollWidth - el.scrollLeft - el.clientWidth > 10);
  }, []);

  useEffect(() => {
    checkScroll();
    const t = window.setTimeout(checkScroll, 180);
    window.addEventListener('resize', checkScroll);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', checkScroll);
    };
  }, [checkScroll, tabs.length]);

  useEffect(() => {
    const activeBtn = btnRefs.current[activeId];
    const nav = navRef.current;
    if (activeBtn && nav && nav.scrollWidth > nav.clientWidth + 4) {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    const t = window.setTimeout(checkScroll, 220);
    return () => window.clearTimeout(t);
  }, [activeId, checkScroll]);

  const scrollBy = (delta: number) => {
    navRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div
      className="hub-unified-tabbar"
      style={{
        position: sticky ? 'sticky' : 'relative',
        top: sticky ? 0 : undefined,
        zIndex: sticky ? 25 : undefined,
        backgroundColor: '#FFFFFF',
        borderBottom: '1px solid #E2E8F0',
        borderRadius: '14px 14px 0 0',
        padding: '0 16px',
        marginBottom: '18px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03)',
        ...style,
      }}
    >
      <div style={{ position: 'relative', flex: 1, minWidth: 0, display: 'flex', alignItems: 'center' }}>
        {canLeft && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              display: 'flex',
              alignItems: 'center',
              paddingRight: '18px',
              background: 'linear-gradient(90deg, #FFFFFF 55%, rgba(255,255,255,0) 100%)',
              zIndex: 4,
              pointerEvents: 'none',
            }}
          >
            <button
              type="button"
              onClick={() => scrollBy(-160)}
              aria-label="Onglets précédents"
              style={{
                pointerEvents: 'auto',
                width: '26px',
                height: '26px',
                borderRadius: '50%',
                border: '1px solid #CFE3F0',
                backgroundColor: '#F0F9FF',
                color: '#1B4565',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronLeft size={14} />
            </button>
          </div>
        )}

        <nav
          ref={navRef}
          onScroll={checkScroll}
          aria-label={ariaLabel}
          className="hub-tabbar-scroll"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '22px',
            overflowX: 'auto',
            flexWrap: 'nowrap',
            minWidth: 0,
            flex: 1,
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {tabs.map((tab) => {
            const active = tab.id === activeId;
            const hasBadge =
              tab.badge !== undefined && tab.badge !== null && String(tab.badge).trim() !== '' && String(tab.badge) !== '0';
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  btnRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelect(tab.id)}
                className="hub-tabbar-btn"
                style={{
                  position: 'relative',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '12px 2px',
                  minHeight: '42px',
                  border: 'none',
                  background: 'transparent',
                  color: active ? '#0097D7' : 'rgba(27, 69, 101, 0.78)',
                  fontSize: '13px',
                  fontWeight: active ? 800 : 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  transition: 'color 0.15s ease',
                  fontFamily: 'inherit',
                }}
              >
                {tab.shortLabel ? (
                  <>
                    <span className="hub-tab-label-full">{tab.label}</span>
                    <span className="hub-tab-label-short">{tab.shortLabel}</span>
                  </>
                ) : (
                  <span>{tab.label}</span>
                )}
                {hasBadge && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minWidth: '18px',
                      height: '18px',
                      padding: '0 6px',
                      borderRadius: '999px',
                      fontSize: '10.5px',
                      fontWeight: 800,
                      backgroundColor: tab.badgeBg || (active ? '#E0F2FE' : '#F1F5F9'),
                      color: tab.badgeColor || (active ? '#0369A1' : '#475569'),
                      border: `1px solid ${tab.badgeBorder || (active ? '#BAE6FD' : '#E2E8F0')}`,
                      lineHeight: 1,
                    }}
                  >
                    {tab.badge}
                  </span>
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: '2.5px',
                      borderRadius: '999px',
                      backgroundColor: '#0097D7',
                    }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {canRight && (
          <div
            style={{
              position: 'absolute',
              right: 0,
              top: 0,
              bottom: 0,
              display: 'flex',
              alignItems: 'center',
              paddingLeft: '18px',
              background: 'linear-gradient(270deg, #FFFFFF 55%, rgba(255,255,255,0) 100%)',
              zIndex: 4,
              pointerEvents: 'none',
            }}
          >
            <button
              type="button"
              onClick={() => scrollBy(160)}
              aria-label="Onglets suivants"
              style={{
                pointerEvents: 'auto',
                width: '26px',
                height: '26px',
                borderRadius: '50%',
                border: '1px solid #CFE3F0',
                backgroundColor: '#F0F9FF',
                color: '#1B4565',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>

      {rightSlot && <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>{rightSlot}</div>}
    </div>
  );
}
