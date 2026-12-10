import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Flame,
  Info,
  Loader2,
  Mail,
  MousePointerClick,
  RefreshCw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import {
  BREVO_BOARD_ID,
  BrevoContactInsight,
  BrevoContactRow,
  BrevoInsightsResult,
  fetchBrevoBoardDataset,
  fetchBrevoInsights,
  formatInteractionFr,
  isHotByOpensOrClicks,
} from '../services/brevoCampaignService';

interface FrancoisHubViewProps {
  monday: any;
}

export default function FrancoisHubView({ monday }: FrancoisHubViewProps) {
  const [rows, setRows] = useState<BrevoContactRow[]>([]);
  const [insights, setInsights] = useState<BrevoInsightsResult>({
    ok: false,
    tags: [],
    lists: [],
    byEmail: {},
  });
  const [loading, setLoading] = useState(true);
  const [syncTime, setSyncTime] = useState('');
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [onlyHot, setOnlyHot] = useState(false);
  const [selectedContact, setSelectedContact] = useState<BrevoContactRow | null>(null);
  const [showTagGuide, setShowTagGuide] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [dataset, ins] = await Promise.all([
        fetchBrevoBoardDataset(monday, BREVO_BOARD_ID),
        fetchBrevoInsights(),
      ]);
      setRows(dataset.rows || []);
      setSyncTime(dataset.syncTime || '');
      setInsights(ins);
    } finally {
      setLoading(false);
    }
  }, [monday]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const enriched = useMemo(() => {
    return rows.map((row) => {
      const emailKey = (row.email || '').trim().toLowerCase();
      const ins: BrevoContactInsight | null = emailKey ? insights.byEmail[emailKey] || null : null;
      const openCount = ins?.openCount || (row.statutTracking.toLowerCase().includes('ouvert') ? 1 : 0);
      const clickCount = Math.max(row.nbClics || 0, ins?.clickCount || 0);
      const isHot = isHotByOpensOrClicks(row, ins);
      const tags = ins?.tags || [];
      return { row, ins, openCount, clickCount, isHot, tags };
    });
  }, [rows, insights]);

  const hotContacts = useMemo(() => enriched.filter((e) => e.isHot), [enriched]);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    insights.tags.forEach((t) => map.set(t, 0));
    enriched.forEach((e) => {
      e.tags.forEach((t) => map.set(t, (map.get(t) || 0) + 1));
    });
    return Array.from(map.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'fr'));
  }, [enriched, insights.tags]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched
      .filter((e) => {
        if (onlyHot && !e.isHot) return false;
        if (selectedTag !== 'ALL' && !e.tags.includes(selectedTag)) return false;
        if (q) {
          const hay = `${e.row.name} ${e.row.interlocuteur} ${e.row.email} ${e.tags.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.isHot) - Number(a.isHot) || b.openCount - a.openCount || b.clickCount - a.clickCount);
  }, [enriched, onlyHot, selectedTag, search]);

  const totalOpens = useMemo(() => enriched.reduce((acc, e) => acc + e.openCount, 0), [enriched]);
  const totalClicks = useMemo(() => enriched.reduce((acc, e) => acc + e.clickCount, 0), [enriched]);

  const openMondayCard = (itemId: string) => {
    try {
      monday.execute('openItemCard', { itemId: Number(itemId) });
    } catch {
      window.open(`https://groupefacility.monday.com/boards/${BREVO_BOARD_ID}/pulses/${itemId}`, '_blank');
    }
  };

  const selectedEnriched = useMemo(() => {
    if (!selectedContact) return null;
    return enriched.find((e) => e.row.id === selectedContact.id) || null;
  }, [selectedContact, enriched]);

  return (
    <div style={{ maxWidth: '1320px', margin: '0 auto', padding: '20px 24px 48px', fontFamily: "'Nunito Sans', sans-serif" }}>
      {/* HEADER */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0B2D48 0%, #1B4565 55%, #059669 100%)',
          borderRadius: '20px',
          padding: '22px 26px',
          color: '#FFFFFF',
          marginBottom: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
          boxShadow: '0 10px 26px rgba(11, 45, 72, 0.16)',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '21px', fontWeight: 900 }}>
              Hub François — Alertes Prospects Chauds
            </h1>
            <span
              style={{
                fontSize: '10.5px',
                fontWeight: 900,
                padding: '3px 9px',
                borderRadius: '999px',
                backgroundColor: 'rgba(255,255,255,0.18)',
                border: '1px solid rgba(255,255,255,0.32)',
              }}
            >
              TEST · CASE VERTE ≥ 2 OUVERTURES
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: '12.5px', opacity: 0.9 }}>
            Détection automatique des contacts chauds, historique complet des lectures e-mails et synthèse des tags par affinité.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setShowTagGuide((v) => !v)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 13px',
              borderRadius: '11px',
              border: '1px solid rgba(255,255,255,0.32)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Info size={14} /> Où gérer les tags Brevo ?
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '11px',
              border: 'none',
              backgroundColor: '#F7AC37',
              color: '#0B2D48',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Actualiser {syncTime ? `(${syncTime})` : ''}
          </button>
        </div>
      </div>

      {/* GUIDE LÉA / BREVO TAGS */}
      {showTagGuide && (
        <div
          style={{
            backgroundColor: '#F0FDF4',
            border: '1.5px solid #86EFAC',
            borderRadius: '16px',
            padding: '14px 18px',
            marginBottom: '16px',
            fontSize: '12.5px',
            color: '#14532D',
            display: 'flex',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div>
            <strong>Où se situent les tags sur Brevo (pour Léa) :</strong>
            <ul style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.55 }}>
              <li>
                <strong>Sur un template e-mail</strong> : Brevo ➔ <em>Transactionnel ➔ Templates ➔ Modifier ➔ Paramètres avancés ➔ Tag</em> (ex : <code>Tertiaire</code>, <code>Industrie</code>, <code>Relance</code>).
              </li>
              <li>
                <strong>Par listes / affinités</strong> : Brevo ➔ <em>Contacts ➔ Listes</em>. Toutes les listes et tags Brevo remontent automatiquement ci-dessous pour filtrer les prospects par affinité !
              </li>
            </ul>
          </div>
          <button
            type="button"
            onClick={() => setShowTagGuide(false)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#14532D', alignSelf: 'flex-start' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* 4 KPIS */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '14px',
          marginBottom: '18px',
        }}
      >
        <div
          onClick={() => setOnlyHot(true)}
          style={{
            backgroundColor: hotContacts.length > 0 ? '#ECFDF5' : '#FFFFFF',
            borderRadius: '16px',
            border: hotContacts.length > 0 ? '2px solid #10B981' : '1.5px solid #D7EAF5',
            padding: '16px 18px',
            cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#047857' }}>CONTACTS CHAUDS (CASE VERTE)</span>
            <Flame size={17} color="#059669" />
          </div>
          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '30px', fontWeight: 900, color: '#065F46', marginTop: '4px' }}>
            {hotContacts.length}
          </div>
          <div style={{ fontSize: '11.5px', color: '#047857', marginTop: '3px', fontWeight: 700 }}>
            ≥ 2 e-mails ouverts ou clics — à rappeler
          </div>
        </div>

        <div
          onClick={() => setOnlyHot(false)}
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            border: '1.5px solid #D7EAF5',
            borderLeft: '4px solid #39A9DC',
            padding: '16px 18px',
            cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#3989B7' }}>OUVERTURES E-MAILS</span>
            <Mail size={16} color="#39A9DC" />
          </div>
          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '30px', fontWeight: 900, color: '#1B4565', marginTop: '4px' }}>
            {totalOpens}
          </div>
          <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '3px' }}>
            Sur {rows.length} contact(s) suivis
          </div>
        </div>

        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            border: '1.5px solid #D7EAF5',
            borderLeft: '4px solid #1B4565',
            padding: '16px 18px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#1B4565' }}>CLICS ENREGISTRÉS</span>
            <MousePointerClick size={16} color="#1B4565" />
          </div>
          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '30px', fontWeight: 900, color: '#1B4565', marginTop: '4px' }}>
            {totalClicks}
          </div>
          <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '3px' }}>
            Interactions liens &amp; CTA
          </div>
        </div>

        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            border: '1.5px solid #D7EAF5',
            borderLeft: '4px solid #F7AC37',
            padding: '16px 18px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#B45309' }}>TAGS / AFFINITÉS BREVO</span>
            <Tag size={16} color="#D97706" />
          </div>
          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '30px', fontWeight: 900, color: '#92400E', marginTop: '4px' }}>
            {tagCounts.length}
          </div>
          <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '3px' }}>
            {insights.lists.length} liste(s) Brevo synchronisées
          </div>
        </div>
      </div>

      {/* SYNTHÈSE DES TAGS / FILTRE PAR AFFINITÉ */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          border: '1.5px solid #D7EAF5',
          padding: '14px 18px',
          marginBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#1B4565', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Tag size={14} color="#39A9DC" /> Synthèse des Tags &amp; Suivi par Affinité
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setOnlyHot((v) => !v)}
              style={{
                padding: '5px 11px',
                borderRadius: '999px',
                border: onlyHot ? '1.5px solid #059669' : '1px solid #CBD5E1',
                backgroundColor: onlyHot ? '#DCFCE7' : '#FFFFFF',
                color: onlyHot ? '#065F46' : '#475569',
                fontSize: '11.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {onlyHot ? '✅ Uniquement contacts chauds' : 'Afficher uniquement les contacts chauds'}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
          <button
            type="button"
            onClick={() => setSelectedTag('ALL')}
            style={{
              padding: '5px 11px',
              borderRadius: '999px',
              border: 'none',
              backgroundColor: selectedTag === 'ALL' ? '#1B4565' : '#F1F5F9',
              color: selectedTag === 'ALL' ? '#FFFFFF' : '#475569',
              fontSize: '11.5px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Tous ({rows.length})
          </button>
          {tagCounts.length === 0 ? (
            <span style={{ fontSize: '12px', color: '#94A3B8', padding: '4px 6px' }}>
              Aucun tag détecté sur Brevo pour le moment (cliquez sur « Où gérer les tags Brevo ? » en haut à droite).
            </span>
          ) : (
            tagCounts.map((tc) => (
              <button
                key={tc.tag}
                type="button"
                onClick={() => setSelectedTag(selectedTag === tc.tag ? 'ALL' : tc.tag)}
                style={{
                  padding: '5px 11px',
                  borderRadius: '999px',
                  border: selectedTag === tc.tag ? '1.5px solid #0097D7' : '1px solid #D7EAF5',
                  backgroundColor: selectedTag === tc.tag ? '#E0F2FE' : '#F8FAFC',
                  color: selectedTag === tc.tag ? '#0369A1' : '#334155',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                #{tc.tag} <span style={{ opacity: 0.7 }}>({tc.count})</span>
              </button>
            ))
          )}
        </div>
      </div>

      {/* BARRE DE RECHERCHE + TABLEAU CONTACTS */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '18px',
          border: '1.5px solid #D7EAF5',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #EBF6FC', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '420px' }}>
            <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un prospect, email, tag..."
              style={{
                width: '100%',
                padding: '8px 12px 8px 32px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                fontSize: '12.5px',
                outline: 'none',
              }}
            />
          </div>
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748B' }}>
            {filtered.length} contact{filtered.length > 1 ? 's' : ''} affiché{filtered.length > 1 ? 's' : ''} — cliquez sur une ligne pour l’historique
          </span>
        </div>

        {loading ? (
          <div style={{ padding: '44px', textAlign: 'center', color: '#64748B', fontSize: '13px' }}>
            <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px', color: '#0097D7' }} />
            Chargement des contacts chauds et lectures Brevo...
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', color: '#94A3B8', fontSize: '13px' }}>
            Aucun contact ne correspond à ce filtre.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
              <thead>
                <tr style={{ backgroundColor: '#F8FBFD', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '11px 16px' }}>Statut / Alerte</th>
                  <th style={{ padding: '11px 14px' }}>Contact &amp; E-mail</th>
                  <th style={{ padding: '11px 14px' }}>Lectures / Clics</th>
                  <th style={{ padding: '11px 14px' }}>Tags / Affinité</th>
                  <th style={{ padding: '11px 14px' }}>Dernière interaction</th>
                  <th style={{ padding: '11px 16px', textAlign: 'right' }}>Détail</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ row, openCount, clickCount, isHot, tags }) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedContact(row)}
                    style={{
                      borderBottom: '1px solid #F1F5F9',
                      backgroundColor: isHot ? '#F0FDF4' : '#FFFFFF',
                      cursor: 'pointer',
                    }}
                  >
                    <td style={{ padding: '11px 16px', whiteSpace: 'nowrap' }}>
                      {isHot ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 10px',
                            borderRadius: '999px',
                            backgroundColor: '#10B981',
                            color: '#FFFFFF',
                            fontSize: '11px',
                            fontWeight: 800,
                          }}
                        >
                          <CheckCircle2 size={12} /> Contact chaud
                        </span>
                      ) : (
                        <span
                          style={{
                            display: 'inline-flex',
                            padding: '4px 10px',
                            borderRadius: '999px',
                            backgroundColor: '#F1F5F9',
                            color: '#64748B',
                            fontSize: '11px',
                            fontWeight: 700,
                          }}
                        >
                          {row.statutTracking || row.statutEnvoi || 'À suivre'}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '11px 14px' }}>
                      <div style={{ fontWeight: 800, color: '#0B2D48' }}>{row.name}</div>
                      <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                        {row.interlocuteur ? `${row.interlocuteur} • ` : ''}{row.email || '—'}
                      </div>
                    </td>
                    <td style={{ padding: '11px 14px', whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          fontWeight: 800,
                          color: openCount >= 2 ? '#059669' : '#1B4565',
                          backgroundColor: openCount >= 2 ? '#DCFCE7' : '#F1F5F9',
                          padding: '3px 8px',
                          borderRadius: '8px',
                          marginRight: '6px',
                          fontSize: '11.5px',
                        }}
                      >
                        {openCount} ouv.
                      </span>
                      <span style={{ fontSize: '11.5px', color: '#475569', fontWeight: 700 }}>
                        {clickCount} clic{clickCount > 1 ? 's' : ''}
                      </span>
                    </td>
                    <td style={{ padding: '11px 14px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {tags.length === 0 ? (
                          <span style={{ color: '#94A3B8', fontSize: '11.5px' }}>—</span>
                        ) : (
                          tags.map((t) => (
                            <span
                              key={t}
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                backgroundColor: '#E0F2FE',
                                color: '#0369A1',
                              }}
                            >
                              #{t}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td style={{ padding: '11px 14px', color: '#475569', whiteSpace: 'nowrap' }}>
                      {formatInteractionFr(row.dateDerniereInteraction || row.dateEnvoi)}
                    </td>
                    <td style={{ padding: '11px 16px', textAlign: 'right' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#0097D7' }}>Voir fiche →</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODALE FICHE CONTACT + HISTORIQUE DES LECTURES */}
      {selectedEnriched && (
        <div
          onClick={() => setSelectedContact(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.45)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '20px',
              width: '100%',
              maxWidth: '620px',
              maxHeight: '86vh',
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(11, 45, 72, 0.25)',
            }}
          >
            <div
              style={{
                padding: '18px 22px',
                backgroundColor: selectedEnriched.isHot ? '#059669' : '#0B2D48',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, opacity: 0.9, textTransform: 'uppercase' }}>
                  {selectedEnriched.isHot ? '✅ ALERTE CONTACT CHAUD (≥ 2 OUVERTURES)' : 'FICHE PROSPECT'}
                </div>
                <h2 style={{ margin: '2px 0 0', fontSize: '18px', fontWeight: 900 }}>{selectedEnriched.row.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedContact(null)}
                style={{ background: 'rgba(255,255,255,0.18)', border: 'none', borderRadius: '10px', padding: '6px', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '12.5px' }}>
                <div style={{ backgroundColor: '#F8FAFC', padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Interlocuteur</div>
                  <div style={{ fontWeight: 800, color: '#0B2D48', marginTop: '2px' }}>{selectedEnriched.row.interlocuteur || '—'}</div>
                </div>
                <div style={{ backgroundColor: '#F8FAFC', padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>E-mail</div>
                  <div style={{ fontWeight: 800, color: '#0B2D48', marginTop: '2px', wordBreak: 'break-all' }}>{selectedEnriched.row.email || '—'}</div>
                </div>
                <div style={{ backgroundColor: '#F0FDF4', padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#047857', textTransform: 'uppercase' }}>Ouvertures / Clics</div>
                  <div style={{ fontWeight: 900, color: '#065F46', marginTop: '2px' }}>
                    {selectedEnriched.openCount} ouverture(s) • {selectedEnriched.clickCount} clic(s)
                  </div>
                </div>
                <div style={{ backgroundColor: '#F8FAFC', padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Tags / Affinités</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                    {selectedEnriched.tags.length === 0 ? (
                      <span style={{ color: '#94A3B8' }}>Aucun tag</span>
                    ) : (
                      selectedEnriched.tags.map((t) => (
                        <span key={t} style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', backgroundColor: '#E0F2FE', color: '#0369A1' }}>
                          #{t}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div>
                <h3 style={{ margin: '0 0 8px', fontSize: '13.5px', fontWeight: 800, color: '#0B2D48' }}>
                  Historique des lectures &amp; interactions e-mails
                </h3>
                {!selectedEnriched.ins || selectedEnriched.ins.history.length === 0 ? (
                  <div style={{ padding: '14px', borderRadius: '12px', backgroundColor: '#F8FAFC', color: '#64748B', fontSize: '12px' }}>
                    Aucun événement détaillé retourné par Brevo pour cette adresse.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {selectedEnriched.ins.history.map((h, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: '9px 12px',
                          borderRadius: '11px',
                          border: '1px solid #E2E8F0',
                          backgroundColor: h.event.toLowerCase().includes('open') ? '#F0FDF4' : '#FFFFFF',
                          fontSize: '12px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: '10px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div>
                          <strong style={{ color: '#0B2D48', textTransform: 'capitalize' }}>{h.event}</strong>
                          {h.subject && <span style={{ color: '#475569' }}> — {h.subject}</span>}
                          {h.tag && (
                            <span style={{ marginLeft: '6px', fontSize: '10.5px', fontWeight: 700, color: '#0369A1' }}>
                              #{h.tag}
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: '11px', color: '#64748B', whiteSpace: 'nowrap' }}>
                          {formatInteractionFr(h.date)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => openMondayCard(selectedEnriched.row.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 14px',
                    borderRadius: '11px',
                    border: 'none',
                    backgroundColor: '#0B2D48',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Ouvrir la fiche Monday <ExternalLink size={13} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
