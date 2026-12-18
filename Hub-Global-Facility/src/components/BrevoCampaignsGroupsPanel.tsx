import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  Flame,
  Globe,
  History,
  Loader2,
  Mail,
  MousePointerClick,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import FacilitySelect, { FacilitySelectOption } from './FacilitySelect';
import BrevoContactImporter, { dedupeGroupContacts } from './BrevoContactImporter';
import BrevoEmailPreviewModal from './BrevoEmailPreviewModal';
import BrevoEmailThumbnail from './BrevoEmailThumbnail';
import { BrevoTemplateInfo, fetchBrevoMeta } from '../services/brevoCampaignService';
import {
  BrevoNativeEmailCampaign,
  CampaignByGroupStats,
  CampaignRecipientState,
  CampaignResultsPayload,
  CampaignStatus,
  ContactGroup,
  DYNAMIC_CLIENTS_GROUP_ID,
  GroupContactEntry,
  ProspectionCampaign,
  ProspectionParcours,
  UnsubscribedRecord,
  clearUnsubscribedEmailRemote,
  fetchBrevoNativeCampaignsRemote,
  fetchCampaignResultsRemote,
  fetchContactGroupsRemote,
  fetchProspectionState,
  launchCampaignRemote,
  readCachedBrevoNativeCampaigns,
  readCachedContactGroups,
  readCachedProspectionState,
  saveCampaignsRemote,
  saveContactGroupsRemote,
  saveRecipientCallbackRemote,
} from '../services/prospectionCampaignService';

interface BrevoCampaignsGroupsPanelProps {
  mode: 'campaigns' | 'groups';
  templates?: BrevoTemplateInfo[];
  onNotify: (toast: { type: 'ok' | 'err'; text: string }) => void;
  onOpenContactHistory?: (contact: {
    id: string;
    companyName: string;
    interlocuteur: string;
    email: string;
    optOut: boolean;
    isHot: boolean;
  }) => void;
  onSwitchToCampaigns?: () => void;
  onCampaignsCountChange?: (count: number) => void;
  onGroupsCountChange?: (count: number) => void;
  /** Permet au bouton "Lancer sur un groupe" dans Parcours d'ouvrir directement la modale Campagne pré-remplie */
  initialLaunchParcours?: { id: string; name: string } | null;
  onConsumedLaunchParcours?: () => void;
  /** Permet de sauter directement sur une campagne depuis l'onglet Parcours */
  initialOpenCampaignId?: string | null;
  onConsumedOpenCampaignId?: () => void;
}

function pct(part: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.round((part / total) * 100);
}

function pctStr(part: number, total: number, capAt100 = false): string {
  if (!total || total <= 0 || !part || part <= 0) return '0 %';
  let ratio = (part / total) * 100;
  if (capAt100 && ratio > 100) ratio = 100;
  return `${ratio.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} %`;
}

function formatDateFr(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatDateTimeFr(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function slugifyFile(name: string): string {
  return (
    String(name || 'campagne')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'campagne'
  );
}

async function exportHubCampaignReportExcel(payload: CampaignResultsPayload): Promise<void> {
  const XLSX = await import('xlsx');
  const st = payload.stats;
  const denom = st.delivered > 0 ? st.delivered : st.sent;
  const softB = st.softBounces ?? 0;
  const hardB = st.hardBounces ?? Math.max(0, st.bounced - softB);
  const totalOpens = st.totalOpens ?? st.opened;
  const appleMpp = st.appleMppOpens ?? 0;
  const totalClicks = st.totalClicks ?? st.clicked;
  const spamC = st.spamComplaints ?? 0;

  const summaryRows = [
    ['RAPPORT DE CAMPAGNE GROUPE FACILITY (BREVO)', ''],
    ['Campagne', payload.campaign.name],
    ['Parcours', payload.parcours?.name || payload.campaign.parcoursId],
    ['Statut', payload.campaign.status || 'draft'],
    ['Exporté le', new Date().toLocaleString('fr-FR')],
    ['', ''],
    ['INDICATEUR', 'VALEUR'],
    ['Audience totale', payload.audienceTotal],
    ['Emails envoyés', st.sent],
    ['Délivrés', st.delivered],
    ['Taux de livraison', pctStr(st.delivered, st.sent)],
    ['Soft bounces', `${softB} (${pctStr(softB, st.sent)})`],
    ['Hard bounces', `${hardB} (${pctStr(hardB, st.sent)})`],
    ['Ouvertures uniques', st.opened],
    ["Taux d'ouverture", pctStr(st.opened, denom)],
    ['Ouvertures totales', totalOpens],
    ['Ouvertures Apple MPP', appleMpp],
    ['Clics uniques', st.clicked],
    ['Click-through rate (CTR)', pctStr(st.clicked, denom)],
    ['Clics totaux', totalClicks],
    ['Click-to-open rate (CTOR)', pctStr(Math.min(st.clicked, st.opened), st.opened, true)],
    ['Désinscriptions', st.unsubscribed],
    ['Taux de désinscription', pctStr(st.unsubscribed, denom)],
    ['Plaintes pour spam', spamC],
    ['Taux de plainte pour spam', pctStr(spamC, denom)],
  ];

  const recipientRows = payload.recipients.map((r) => ({
    'Société / Chantier': r.company || '',
    Interlocuteur: r.name || '',
    'E-mail': r.email,
    Téléphone: r.phone || '',
    Groupe: r.sourceGroupName || '',
    Délivré: r.delivered ? 'Oui' : 'Non',
    Ouvert: r.opened ? 'Oui' : 'Non',
    'Apple MPP': r.appleMppOpened ? 'Oui' : 'Non',
    Cliqué: r.clicked ? 'Oui' : 'Non',
    'Soft bounce': r.softBounced ? 'Oui' : 'Non',
    'Hard bounce': r.hardBounced ? 'Oui' : 'Non',
    Désabonné: r.unsubscribed ? 'Oui' : 'Non',
    'Plainte spam': r.spamComplaint ? 'Oui' : 'Non',
    'Date rappel': r.callbackDate || '',
    Rappelé: r.callbackDone ? 'Oui' : 'Non',
  }));

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 30 }, { wch: 38 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Synthèse Brevo');

  const wsRecipients = XLSX.utils.json_to_sheet(
    recipientRows.length > 0 ? recipientRows : [{ Info: 'Aucun destinataire envoyé pour le moment.' }]
  );
  wsRecipients['!cols'] = [
    { wch: 26 },
    { wch: 22 },
    { wch: 30 },
    { wch: 16 },
    { wch: 24 },
    { wch: 10 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRecipients, 'Destinataires');

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `rapport-campagne-${slugifyFile(payload.campaign.name)}-${dateTag}.xlsx`);
}

async function exportBrevoNativeCampaignReportExcel(camp: BrevoNativeEmailCampaign): Promise<void> {
  const XLSX = await import('xlsx');
  const s = camp.stats;
  const denom = s.delivered > 0 ? s.delivered : s.sent;

  const summaryRows = [
    ['RAPPORT CAMPAGNE BREVO — GROUPE FACILITY', ''],
    ['Campagne', `#${camp.id} · ${camp.name}`],
    ['Objet', camp.subject],
    ['Expéditeur', `${camp.senderName} <${camp.senderEmail}>`],
    ['Date envoi', formatDateTimeFr(camp.sentDate)],
    ['Statut', camp.status],
    ['', ''],
    ['INDICATEUR', 'VALEUR'],
    ['Envoyées', s.sent],
    ['Délivrés', s.delivered],
    ['Taux de livraison', pctStr(s.delivered, s.sent)],
    ['Soft bounces', `${s.softBounces} (${pctStr(s.softBounces, s.sent)})`],
    ['Hard bounces', `${s.hardBounces} (${pctStr(s.hardBounces, s.sent)})`],
    ['Ouvertures uniques', s.uniqueViews],
    ["Taux d'ouverture", pctStr(s.uniqueViews, denom)],
    ['Ouvertures totales', s.viewed],
    ['Ouvertures Apple MPP', s.appleMppOpens],
    ['Clics uniques', s.uniqueClicks],
    ['Click-through rate (CTR)', pctStr(s.uniqueClicks, denom)],
    ['Clics totaux', s.clickers],
    ['Click-to-open rate (CTOR)', pctStr(Math.min(s.uniqueClicks, s.uniqueViews), s.uniqueViews, true)],
    ['Désinscriptions', s.unsubscriptions],
    ['Taux de désinscription', pctStr(s.unsubscriptions, denom)],
    ['Plaintes pour spam', s.complaints],
    ['Taux de plainte pour spam', pctStr(s.complaints, denom)],
  ];

  const listRows = (camp.lists || []).map((l) => {
    const ld = l.delivered > 0 ? l.delivered : l.sent;
    return {
      'Nom de la liste': l.name,
      'ID Liste': `#${l.listId}`,
      Envoyés: l.sent,
      Délivrés: l.delivered,
      'Ouvertures uniques': l.uniqueViews,
      "Taux d'ouverture": pctStr(l.uniqueViews, ld),
      'Ouvertures totales': l.viewed,
      'Clics uniques': l.uniqueClicks,
      'Pourcentage de clics': pctStr(l.uniqueClicks, ld),
      'Clics totaux': l.clickers,
      Désinscriptions: l.unsubscriptions,
    };
  });

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 30 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Synthèse Brevo');

  if (listRows.length > 0) {
    const wsLists = XLSX.utils.json_to_sheet(listRows);
    wsLists['!cols'] = [
      { wch: 26 },
      { wch: 10 },
      { wch: 12 },
      { wch: 12 },
      { wch: 18 },
      { wch: 16 },
      { wch: 18 },
      { wch: 14 },
      { wch: 18 },
      { wch: 14 },
      { wch: 15 },
    ];
    XLSX.utils.book_append_sheet(wb, wsLists, 'Répartition par liste');
  }

  XLSX.writeFile(wb, `rapport-brevo-${camp.id}-${slugifyFile(camp.name)}.xlsx`);
}

type BrevoReportTabId = 'overview' | 'deliverability' | 'opens' | 'clicks' | 'unsubscribes';

interface BrevoReportTabsViewProps {
  reportTab: BrevoReportTabId;
  onChangeTab: (tab: BrevoReportTabId) => void;
  metrics: {
    sent: number;
    delivered: number;
    softBounces: number;
    hardBounces: number;
    uniqueOpens: number;
    totalOpens: number;
    appleMppOpens: number;
    uniqueClicks: number;
    totalClicks: number;
    unsubscribed: number;
    spamComplaints: number;
  };
  breakdowns: Array<{
    name: string;
    subLabel?: string;
    sent: number;
    delivered: number;
    uniqueOpens: number;
    totalOpens: number;
    uniqueClicks: number;
    totalClicks: number;
  }>;
  onShowFilter?: (
    filter: 'delivered' | 'opened' | 'clicked' | 'unsubscribed' | 'soft_bounce' | 'hard_bounce'
  ) => void;
}

function BrevoReportTabsView({
  reportTab,
  onChangeTab,
  metrics,
  breakdowns,
  onShowFilter,
}: BrevoReportTabsViewProps) {
  const denom = metrics.delivered > 0 ? metrics.delivered : metrics.sent;
  const tabs: Array<{ id: BrevoReportTabId; label: string }> = [
    { id: 'overview', label: "Vue d'ensemble" },
    { id: 'deliverability', label: 'Délivrabilité' },
    { id: 'opens', label: 'Ouvertures' },
    { id: 'clicks', label: 'Clics' },
    { id: 'unsubscribes', label: 'Désinscriptions' },
  ];

  const renderShowBtn = (
    filter: 'delivered' | 'opened' | 'clicked' | 'unsubscribed' | 'soft_bounce' | 'hard_bounce',
    count: number
  ) => {
    if (!onShowFilter || count <= 0) return null;
    return (
      <button
        type="button"
        onClick={() => onShowFilter(filter)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          border: 'none',
          backgroundColor: 'transparent',
          color: '#39A9DC',
          fontSize: '12px',
          fontWeight: 800,
          cursor: 'pointer',
          padding: '2px 5px',
          borderRadius: '6px',
        }}
        title="Afficher ces destinataires dans le tableau ci-dessous"
      >
        <Users size={13} /> Afficher
      </button>
    );
  };

  return (
    <div
      style={{
        backgroundColor: '#FFFFFF',
        borderRadius: '16px',
        border: '1.5px solid #D9EAF4',
        overflow: 'hidden',
        boxShadow: '0 2px 10px rgba(27, 69, 101, 0.04)',
      }}
    >
      {/* Barre des 5 onglets identiques à Brevo */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          padding: '0 16px',
          borderBottom: '1px solid #E2EEF6',
          backgroundColor: '#FAFDFE',
          overflowX: 'auto',
        }}
      >
        {tabs.map((t) => {
          const active = reportTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTab(t.id)}
              style={{
                border: 'none',
                borderBottom: active ? '2.5px solid #39A9DC' : '2.5px solid transparent',
                backgroundColor: 'transparent',
                color: active ? '#1B4565' : '#4E7694',
                fontSize: '13px',
                fontWeight: active ? 900 : 700,
                padding: '13px 14px 11px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'color 0.15s ease',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Contenu de l'onglet actif */}
      <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {reportTab === 'overview' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                Performance de campagne
              </div>
              <span style={{ fontSize: '11.5px', color: '#64748B', fontWeight: 600 }}>
                • Ouvertures automatisées et clics inclus
              </span>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
                border: '1px solid #DCEBF5',
                borderRadius: '14px',
                overflow: 'hidden',
                backgroundColor: '#FFFFFF',
              }}
            >
              {[
                {
                  title: 'Délivrés',
                  value: metrics.delivered,
                  subTitle: 'Taux de livraison',
                  subVal: pctStr(metrics.delivered, metrics.sent),
                  color: '#1B4565',
                  filter: 'delivered' as const,
                },
                {
                  title: 'Ouvertures',
                  value: metrics.uniqueOpens,
                  subTitle: "Taux d'ouverture",
                  subVal: pctStr(metrics.uniqueOpens, denom),
                  color: '#047857',
                  filter: 'opened' as const,
                },
                {
                  title: 'Clics',
                  value: metrics.uniqueClicks,
                  subTitle: 'Click-through rate',
                  subVal: pctStr(metrics.uniqueClicks, denom),
                  color: '#D66927',
                  filter: 'clicked' as const,
                },
                {
                  title: 'Désinscriptions',
                  value: metrics.unsubscribed,
                  subTitle: 'Taux de désinscription',
                  subVal: pctStr(metrics.unsubscribed, denom),
                  color: '#B91C1C',
                  filter: 'unsubscribed' as const,
                },
              ].map((cell, idx) => (
                <div
                  key={cell.title}
                  style={{
                    padding: '16px 18px',
                    borderLeft: idx > 0 ? '1px solid #E8F2F8' : 'none',
                    borderTop: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#4E7694' }}>{cell.title}</div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                      <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '26px', fontWeight: 900, color: cell.color }}>
                        {cell.value}
                      </span>
                      {renderShowBtn(cell.filter, cell.value)}
                    </div>
                  </div>
                  <div style={{ paddingTop: '8px', borderTop: '1px dashed #E8F2F8' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>{cell.subTitle}</div>
                    <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#1B4565', marginTop: '2px' }}>
                      {cell.subVal}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {reportTab === 'deliverability' && (
          <>
            <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
              Détails sur la délivrabilité
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                border: '1px solid #DCEBF5',
                borderRadius: '14px',
                overflow: 'hidden',
              }}
            >
              <div style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Envoyées</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#1B4565', marginTop: '4px' }}>
                  {metrics.sent}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Délivrés</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#047857' }}>
                    {metrics.delivered}
                  </span>
                  {renderShowBtn('delivered', metrics.delivered)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Taux de livraison</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#3989B7', marginTop: '4px' }}>
                  {pctStr(metrics.delivered, metrics.sent)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Soft bounces</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#D66927' }}>
                    {metrics.softBounces}
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748B' }}>
                    ({pctStr(metrics.softBounces, metrics.sent)})
                  </span>
                  {renderShowBtn('soft_bounce', metrics.softBounces)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Hard bounces</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#B91C1C' }}>
                    {metrics.hardBounces}
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748B' }}>
                    ({pctStr(metrics.hardBounces, metrics.sent)})
                  </span>
                  {renderShowBtn('hard_bounce', metrics.hardBounces)}
                </div>
              </div>
            </div>
            <div style={{ fontSize: '11.5px', color: '#4E7694', backgroundColor: '#F4F9FC', borderRadius: '10px', padding: '9px 12px', border: '1px solid #DCEBF5' }}>
              <strong>Soft bounce</strong> : rejet temporaire (boîte pleine, connexion FAI ou filtre anti-spam). ·{' '}
              <strong>Hard bounce</strong> : adresse inexistante ou erronée — automatiquement bloquée dans les groupes pour préserver la réputation d’expéditeur Groupe Facility.
            </div>
          </>
        )}

        {reportTab === 'opens' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                Détails des ouvertures
              </div>
              <span style={{ fontSize: '11.5px', color: '#64748B', fontWeight: 600 }}>
                • Ouvertures automatisées incluses
              </span>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                border: '1px solid #DCEBF5',
                borderRadius: '14px',
                overflow: 'hidden',
              }}
            >
              <div style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Ouvertures (uniques)</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#047857' }}>
                    {metrics.uniqueOpens}
                  </span>
                  {renderShowBtn('opened', metrics.uniqueOpens)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Taux d'ouverture</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#1B4565', marginTop: '4px' }}>
                  {pctStr(metrics.uniqueOpens, denom)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Ouvertures totales</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#3989B7', marginTop: '4px' }}>
                  {metrics.totalOpens}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Ouvertures Apple MPP</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#64748B', marginTop: '4px' }}>
                  {metrics.appleMppOpens}
                </div>
                <div style={{ fontSize: '10.5px', color: '#64748B' }}>Protection Apple Mail</div>
              </div>
            </div>

            {breakdowns.length > 0 && (
              <div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#1B4565', marginBottom: '7px' }}>
                  Répartition des ouvertures par groupe / liste
                </div>
                <div style={{ border: '1px solid #DCEBF5', borderRadius: '12px', overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F4F9FC', color: '#4E7694', textAlign: 'left' }}>
                        <th style={{ padding: '9px 14px' }}>Nom du groupe / liste</th>
                        <th style={{ padding: '9px 14px', textAlign: 'right' }}>Taux d'ouverture</th>
                        <th style={{ padding: '9px 14px', textAlign: 'right' }}>Ouvertures totales</th>
                      </tr>
                    </thead>
                    <tbody>
                      {breakdowns.map((b) => {
                        const bd = b.delivered > 0 ? b.delivered : b.sent;
                        return (
                          <tr key={b.name} style={{ borderTop: '1px solid #EEF5FA' }}>
                            <td style={{ padding: '10px 14px' }}>
                              <div style={{ fontWeight: 800, color: '#1B4565' }}>{b.name}</div>
                              <div style={{ fontSize: '11px', color: '#64748B' }}>
                                {b.subLabel ? `${b.subLabel} · ` : ''}
                                {b.sent} contact{b.sent > 1 ? 's' : ''}
                              </div>
                            </td>
                            <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                              <div style={{ fontWeight: 900, color: '#047857' }}>{pctStr(b.uniqueOpens, bd)}</div>
                              <div style={{ fontSize: '11px', color: '#64748B' }}>
                                {b.uniqueOpens} ouverture{b.uniqueOpens > 1 ? 's' : ''}
                              </div>
                            </td>
                            <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                              <div style={{ fontWeight: 800, color: '#1B4565' }}>{pctStr(b.totalOpens, bd)}</div>
                              <div style={{ fontSize: '11px', color: '#64748B' }}>
                                {b.totalOpens} ouverture{b.totalOpens > 1 ? 's' : ''}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {reportTab === 'clicks' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                Détails des clics
              </div>
              <span style={{ fontSize: '11.5px', color: '#64748B', fontWeight: 600 }}>
                • Clics suivis en temps réel par Brevo
              </span>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                border: '1px solid #DCEBF5',
                borderRadius: '14px',
                overflow: 'hidden',
              }}
            >
              <div style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Click-through rate</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#1B4565', marginTop: '4px' }}>
                  {pctStr(metrics.uniqueClicks, denom)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Clics totaux</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#3989B7', marginTop: '4px' }}>
                  {metrics.totalClicks}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Clics (uniques)</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#D66927' }}>
                    {metrics.uniqueClicks}
                  </span>
                  {renderShowBtn('clicked', metrics.uniqueClicks)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Click-to-open rate</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#047857', marginTop: '4px' }}>
                  {pctStr(Math.min(metrics.uniqueClicks, metrics.uniqueOpens), metrics.uniqueOpens, true)}
                </div>
              </div>
            </div>

            {breakdowns.length > 0 && (
              <div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#1B4565', marginBottom: '7px' }}>
                  Répartition des clics par groupe / liste
                </div>
                <div style={{ border: '1px solid #DCEBF5', borderRadius: '12px', overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F4F9FC', color: '#4E7694', textAlign: 'left' }}>
                        <th style={{ padding: '9px 14px' }}>Nom du groupe / liste</th>
                        <th style={{ padding: '9px 14px', textAlign: 'right' }}>Pourcentage de clics</th>
                        <th style={{ padding: '9px 14px', textAlign: 'right' }}>Clics totaux</th>
                      </tr>
                    </thead>
                    <tbody>
                      {breakdowns.map((b) => {
                        const bd = b.delivered > 0 ? b.delivered : b.sent;
                        return (
                          <tr key={b.name} style={{ borderTop: '1px solid #EEF5FA' }}>
                            <td style={{ padding: '10px 14px' }}>
                              <div style={{ fontWeight: 800, color: '#1B4565' }}>{b.name}</div>
                              <div style={{ fontSize: '11px', color: '#64748B' }}>
                                {b.subLabel ? `${b.subLabel} · ` : ''}
                                {b.sent} contact{b.sent > 1 ? 's' : ''}
                              </div>
                            </td>
                            <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                              <div style={{ fontWeight: 900, color: '#D66927' }}>{pctStr(b.uniqueClicks, bd)}</div>
                              <div style={{ fontSize: '11px', color: '#64748B' }}>
                                {b.uniqueClicks} clic{b.uniqueClicks > 1 ? 's' : ''}
                              </div>
                            </td>
                            <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                              <div style={{ fontWeight: 800, color: '#1B4565' }}>{pctStr(b.totalClicks, bd)}</div>
                              <div style={{ fontSize: '11px', color: '#64748B' }}>
                                {b.totalClicks} clic{b.totalClicks > 1 ? 's' : ''}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {reportTab === 'unsubscribes' && (
          <>
            <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
              Détails des désinscriptions
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                border: '1px solid #DCEBF5',
                borderRadius: '14px',
                overflow: 'hidden',
              }}
            >
              <div style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Désinscriptions</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#B91C1C' }}>
                    {metrics.unsubscribed}
                  </span>
                  {renderShowBtn('unsubscribed', metrics.unsubscribed)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Taux de désinscription</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#1B4565', marginTop: '4px' }}>
                  {pctStr(metrics.unsubscribed, denom)}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Plaintes pour spam</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#D66927', marginTop: '4px' }}>
                  {metrics.spamComplaints}
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderLeft: '1px solid #E8F2F8' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>Taux de plainte pour spam</div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: '#64748B', marginTop: '4px' }}>
                  {pctStr(metrics.spamComplaints, denom)}
                </div>
              </div>
            </div>
            <div style={{ fontSize: '11.5px', color: '#991B1B', backgroundColor: '#FEF2F2', borderRadius: '10px', padding: '9px 12px', border: '1px solid #FECACA' }}>
              🔒 Tous les contacts désinscrits sont automatiquement signalés dans <strong>Groupes & Clients Live</strong> et exclus de toutes les campagnes futures.
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function parseManualContactsBlock(raw: string): GroupContactEntry[] {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: GroupContactEntry[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const emailMatch = line.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (!emailMatch) continue;
    const email = emailMatch[0].trim().toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);

    // Supporte "Nom ; Société ; email", "Nom <email>", ou juste "email"
    const parts = line.split(/[;,|\t]+/).map((p) => p.trim()).filter(Boolean);
    let name = '';
    let company = '';
    if (parts.length >= 3) {
      name = parts[0].includes('@') ? '' : parts[0];
      company = parts[1].includes('@') ? '' : parts[1];
    } else if (parts.length === 2) {
      const other = parts[0].includes('@') ? parts[1] : parts[0];
      name = other;
    } else {
      const before = line.replace(emailMatch[0], '').replace(/[<>()]/g, '').trim();
      if (before) name = before;
    }

    out.push({
      id: email,
      email,
      name: name || undefined,
      company: company || undefined,
      addedAt: new Date().toISOString(),
    });
  }
  return out;
}

function dedupeContacts(list: GroupContactEntry[]): { unique: GroupContactEntry[]; duplicatesRemoved: number } {
  const map = new Map<string, GroupContactEntry>();
  let duplicatesRemoved = 0;
  for (const item of list) {
    const email = String(item.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) continue;
    if (map.has(email)) {
      duplicatesRemoved++;
      const prev = map.get(email)!;
      map.set(email, {
        ...prev,
        name: prev.name || item.name,
        company: prev.company || item.company,
        phone: prev.phone || item.phone,
      });
    } else {
      map.set(email, { ...item, email, id: item.id || email });
    }
  }
  return { unique: Array.from(map.values()), duplicatesRemoved };
}

export default function BrevoCampaignsGroupsPanel({
  mode,
  templates,
  onNotify,
  onOpenContactHistory,
  onSwitchToCampaigns,
  onCampaignsCountChange,
  onGroupsCountChange,
  initialLaunchParcours,
  onConsumedLaunchParcours,
  initialOpenCampaignId,
  onConsumedOpenCampaignId,
}: BrevoCampaignsGroupsPanelProps) {
  const initialStateCache = useMemo(() => readCachedProspectionState(), []);
  const initialGroupsCache = useMemo(() => readCachedContactGroups(), []);
  const initialNativeCache = useMemo(() => readCachedBrevoNativeCampaigns(), []);

  const [loading, setLoading] = useState(
    () => !(initialStateCache && (initialStateCache.campaigns.length > 0 || initialStateCache.parcours.length > 0))
  );
  const [refreshing, setRefreshing] = useState(false);

  const [parcoursList, setParcoursList] = useState<ProspectionParcours[]>(() => initialStateCache?.parcours || []);
  const [campaigns, setCampaigns] = useState<ProspectionCampaign[]>(() => initialStateCache?.campaigns || []);
  const [brevoNativeCampaigns, setBrevoNativeCampaigns] = useState<BrevoNativeEmailCampaign[]>(
    () => initialNativeCache || []
  );
  const [groups, setGroups] = useState<ContactGroup[]>(
    () => initialGroupsCache?.groups || initialStateCache?.groups || []
  );
  const [unsubscribedMap, setUnsubscribedMap] = useState<Record<string, UnsubscribedRecord>>(
    () => initialGroupsCache?.unsubscribed || initialStateCache?.unsubscribed || {}
  );
  const [rawChantierCount, setRawChantierCount] = useState(() => initialGroupsCache?.rawChantierCount || 0);

  // Filtres campagnes
  const [campStatusFilter, setCampStatusFilter] = useState<'all' | CampaignStatus>('all');
  const [campSearch, setCampSearch] = useState('');

  // Vue Résultats d'une campagne sélectionnée (façon Brevo — 5 onglets identiques)
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [selectedBrevoCampaignId, setSelectedBrevoCampaignId] = useState<number | null>(null);
  const [reportTab, setReportTab] = useState<BrevoReportTabId>('overview');
  const [exportingReport, setExportingReport] = useState(false);
  const [resultsData, setResultsData] = useState<CampaignResultsPayload | null>(null);
  const [loadingResults, setLoadingResults] = useState(false);
  const [syncingResults, setSyncingResults] = useState(false);
  const resultsCacheRef = useRef<Map<string, CampaignResultsPayload>>(new Map());
  const activeResultsReqRef = useRef(0);
  const [recipientFilter, setRecipientFilter] = useState<
    'all' | 'pending' | 'pre_excluded' | 'clicked' | 'opened' | 'delivered' | 'unsubscribed' | 'soft_bounce' | 'hard_bounce' | 'callback'
  >('all');
  const [recipientSearch, setRecipientSearch] = useState('');

  // Lancement & test 1 mail
  const [testEmailInput, setTestEmailInput] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchProgress, setLaunchProgress] = useState<{ sent: number; target: number; errors: number } | null>(null);
  const [confirmLaunchOpen, setConfirmLaunchOpen] = useState(false);
  const [previewTemplateId, setPreviewTemplateId] = useState<number | null>(null);
  const [previewContextLabel, setPreviewContextLabel] = useState<string | undefined>(undefined);

  // Ajout rapide 1 contact dans campagne existante (ex: M. Durand dans "Nouvel interlocuteur")
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickCompany, setQuickCompany] = useState('');
  const [quickEmail, setQuickEmail] = useState('');
  const [quickSendNow, setQuickSendNow] = useState(true);
  const [quickAdding, setQuickAdding] = useState(false);

  // Création d'une nouvelle campagne ou Envoi unique (1 seul e-mail sans parcours)
  const [internalTemplates, setInternalTemplates] = useState<BrevoTemplateInfo[]>(() => templates || []);
  const [showCreateCampModal, setShowCreateCampModal] = useState(false);
  const [campModalFromParcours, setCampModalFromParcours] = useState(false);
  const [showCampChangeParcours, setShowCampChangeParcours] = useState(false);
  const [newCampMode, setNewCampMode] = useState<'parcours' | 'single_email'>('parcours');
  const [newCampTemplateId, setNewCampTemplateId] = useState<string>('');
  const [newCampAdHocContacts, setNewCampAdHocContacts] = useState<GroupContactEntry[]>([]);
  const [showAdHocPicker, setShowAdHocPicker] = useState(false);
  const [showCampManualBox, setShowCampManualBox] = useState(false);
  const [newCampName, setNewCampName] = useState('');
  const [newCampParcoursId, setNewCampParcoursId] = useState('');
  const [newCampGroupIds, setNewCampGroupIds] = useState<string[]>([]);
  const [newCampManualText, setNewCampManualText] = useState('');
  const [newCampDesc, setNewCampDesc] = useState('');
  const [savingCamp, setSavingCamp] = useState(false);

  // Sélecteur de chantier existant dans "+ Ajouter 1 contact" (changement d'interlocuteur)
  const [quickPickChantierKey, setQuickPickChantierKey] = useState('');

  // Groupes de contacts & Modale 21 contacts bloqués (Désabonnés RGPD + Hard bounces)
  const [showBlockedModal, setShowBlockedModal] = useState(false);
  const [blockedFilter, setBlockedFilter] = useState<'all' | 'unsubscribed' | 'hard_bounce'>('all');
  const [blockedSearch, setBlockedSearch] = useState('');
  const [viewingGroupId, setViewingGroupId] = useState<string | null>(null);
  const [groupMemberSearch, setGroupMemberSearch] = useState('');
  const [groupShowOnlyUnsub, setGroupShowOnlyUnsub] = useState(false);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupStagedContacts, setNewGroupStagedContacts] = useState<GroupContactEntry[]>([]);
  const [savingGroup, setSavingGroup] = useState(false);

  // Suivi commercial François ("Quand je rappelle")
  const [savingCallbackEmail, setSavingCallbackEmail] = useState<string | null>(null);

  const loadAll = useCallback(
    async (force = false) => {
      const hasWarmData =
        campaigns.length > 0 ||
        groups.length > 0 ||
        Boolean(readCachedProspectionState()?.campaigns?.length);
      if (force || hasWarmData) setRefreshing(true);
      else setLoading(true);

      // Chargement progressif non-bloquant :
      // 1) État léger (?light=1, ~150 ms, 0 appel Brevo/Monday) affiche campagnes & parcours immédiatement
      // 2) Groupes (Clients actifs Monday) et Campagnes natives Brevo se mettent à jour en parallèle sans bloquer l'écran
      let hubCampCount = campaigns.length;
      let nativeCampCount = brevoNativeCampaigns.length;

      const statePromise = fetchProspectionState(force, true)
        .then((stateRes) => {
          const pList = stateRes.parcours || [];
          const cList = stateRes.campaigns || [];
          hubCampCount = cList.length;
          setParcoursList(pList);
          setCampaigns(cList);
          if (stateRes.groups && stateRes.groups.length > 0) {
            setGroups((prev) => (prev.length > 0 ? prev : stateRes.groups!));
          }
          if (stateRes.unsubscribed && Object.keys(stateRes.unsubscribed).length > 0) {
            setUnsubscribedMap((prev) => (Object.keys(prev).length > 0 ? prev : stateRes.unsubscribed!));
          }
          onCampaignsCountChange?.(hubCampCount + nativeCampCount);
          if (!newCampParcoursId && pList[0]) {
            setNewCampParcoursId(pList[0].id);
          }
          setLoading(false);
        })
        .catch((err: any) => {
          onNotify({ type: 'err', text: err?.message || 'Erreur lors du chargement des campagnes.' });
          setLoading(false);
        });

      const groupsPromise = fetchContactGroupsRemote(force)
        .then((groupsRes) => {
          setGroups(groupsRes.groups || []);
          setUnsubscribedMap(groupsRes.unsubscribed || {});
          setRawChantierCount(groupsRes.rawChantierCount || 0);
          onGroupsCountChange?.((groupsRes.groups || []).length);
        })
        .catch((err: any) => {
          if (groups.length === 0) {
            onNotify({ type: 'err', text: err?.message || 'Erreur lors du chargement des groupes.' });
          }
        });

      const nativePromise = fetchBrevoNativeCampaignsRemote(force)
        .then((nativeCamps) => {
          nativeCampCount = nativeCamps?.length || 0;
          setBrevoNativeCampaigns(nativeCamps || []);
          onCampaignsCountChange?.(hubCampCount + nativeCampCount);
        })
        .catch(() => undefined);

      await Promise.allSettled([statePromise, groupsPromise, nativePromise]);
      setLoading(false);
      setRefreshing(false);
    },
    [brevoNativeCampaigns.length, campaigns.length, groups.length, newCampParcoursId, onCampaignsCountChange, onGroupsCountChange, onNotify]
  );

  useEffect(() => {
    if (templates && templates.length > 0) {
      setInternalTemplates(templates);
      const firstActive = templates.find((t) => t.isActive);
      if (firstActive && !newCampTemplateId) {
        setNewCampTemplateId(String(firstActive.id));
      }
    }
  }, [templates, newCampTemplateId]);

  useEffect(() => {
    if (!templates || templates.length === 0) {
      void fetchBrevoMeta(false).then((meta) => {
        if (meta?.templates?.length) {
          setInternalTemplates(meta.templates);
          const firstActive = meta.templates.find((t) => t.isActive);
          if (firstActive) {
            setNewCampTemplateId((prev) => prev || String(firstActive.id));
          }
        }
      });
    }
  }, [templates]);

  useEffect(() => {
    void loadAll(false);
  }, []);

  // Ouvrir directement la modale Lancer sur un groupe quand l'utilisateur clique "Lancer sur un groupe" dans Parcours
  useEffect(() => {
    if (initialLaunchParcours && mode === 'campaigns') {
      setSelectedCampaignId(null);
      setSelectedBrevoCampaignId(null);
      setCampModalFromParcours(true);
      setShowCampChangeParcours(false);
      setNewCampMode('parcours');
      setShowAdHocPicker(false);
      setNewCampAdHocContacts([]);
      setShowCampManualBox(false);
      setNewCampParcoursId(initialLaunchParcours.id);
      setNewCampName(initialLaunchParcours.name);
      setNewCampGroupIds([]);
      setNewCampManualText('');
      setNewCampDesc('');
      setShowCreateCampModal(true);
      onConsumedLaunchParcours?.();
    }
  }, [initialLaunchParcours, mode, onConsumedLaunchParcours]);

  // Ouvrir directement une campagne précise depuis un badge cliquable de Parcours
  useEffect(() => {
    if (initialOpenCampaignId && mode === 'campaigns') {
      setSelectedBrevoCampaignId(null);
      setReportTab('overview');
      setSelectedCampaignId(initialOpenCampaignId);
      onConsumedOpenCampaignId?.();
    }
  }, [initialOpenCampaignId, mode, onConsumedOpenCampaignId]);

  const liveClientsMembers = useMemo(
    () => groups.find((g) => g.kind === 'dynamic_clients')?.members || [],
    [groups]
  );

  const activeTemplates = useMemo(
    () => internalTemplates.filter((t) => t.isActive),
    [internalTemplates]
  );

  const templateById = useMemo(
    () => new Map(internalTemplates.map((t) => [t.id, t])),
    [internalTemplates]
  );

  const templateSelectOptions: FacilitySelectOption[] = useMemo(
    () =>
      activeTemplates.map((t) => ({
        value: String(t.id),
        label: `#${t.id} · ${t.name}${t.subject ? ` — ${t.subject}` : ''}`,
        badge: t.tags && t.tags.length > 0 ? t.tags.map((tg) => `#${tg}`).join(' ') : undefined,
      })),
    [activeTemplates]
  );

  const liveClientByEmail = useMemo(() => {
    const map = new Map<string, GroupContactEntry>();
    for (const m of liveClientsMembers) {
      const k = String(m.email || '').trim().toLowerCase();
      if (k && !map.has(k)) map.set(k, m);
    }
    return map;
  }, [liveClientsMembers]);

  const liveChantierOptions: FacilitySelectOption[] = useMemo(() => {
    const seen = new Set<string>();
    const opts: FacilitySelectOption[] = [{ value: '', label: '— Choisir un chantier existant (optionnel) —' }];
    for (const m of liveClientsMembers) {
      const site = (m.company || '').trim();
      if (!site) continue;
      const key = site.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      opts.push({
        value: site,
        label: site,
        badge: m.ville || m.animateur || undefined,
      });
    }
    return opts;
  }, [liveClientsMembers]);

  const blockedSummary = useMemo(() => {
    const all = Object.values(unsubscribedMap || {}).sort((a, b) =>
      String(b.at || '').localeCompare(String(a.at || ''))
    );
    const bounceCount = all.filter((u) => u.reason === 'hard_bounce').length;
    const unsubCount = all.length - bounceCount;
    return { all, unsubCount, bounceCount };
  }, [unsubscribedMap]);

  const loadCampaignResults = useCallback(
    async (campaignId: string, force = false) => {
      const reqId = ++activeResultsReqRef.current;

      const applyResult = (res: CampaignResultsPayload) => {
        if (activeResultsReqRef.current !== reqId) return;
        resultsCacheRef.current.set(campaignId, res);
        setResultsData(res);
        setCampaigns((prev) =>
          prev.map((c) => (c.id === campaignId ? { ...c, ...res.campaign, stats: res.stats } : c))
        );
      };

      // Mode "Actualiser" explicite : on garde les stats affichées et on force la synchro Brevo live
      if (force) {
        setSyncingResults(true);
        try {
          const res = await fetchCampaignResultsRemote(campaignId, true, false);
          applyResult(res);
        } catch (err: any) {
          if (activeResultsReqRef.current === reqId) {
            onNotify({ type: 'err', text: err?.message || 'Impossible de rafraîchir les résultats de la campagne.' });
          }
        } finally {
          if (activeResultsReqRef.current === reqId) {
            setSyncingResults(false);
            setLoadingResults(false);
          }
        }
        return;
      }

      // Phase 1 : Affichage instantané (0 ms si déjà en cache client, sinon ?fast=1 en ~200 ms sans attendre Brevo)
      const cached = resultsCacheRef.current.get(campaignId);
      if (cached) {
        setResultsData(cached);
        setLoadingResults(false);
      } else {
        setResultsData(null);
        setLoadingResults(true);
        try {
          let fastRes: CampaignResultsPayload;
          try {
            fastRes = await fetchCampaignResultsRemote(campaignId, false, true);
          } catch (firstErr: any) {
            if (String(firstErr?.message || '').toLowerCase().includes('introuvable')) {
              await new Promise((r) => setTimeout(r, 250));
              fastRes = await fetchCampaignResultsRemote(campaignId, true, false);
              applyResult(fastRes);
              setLoadingResults(false);
              return;
            }
            throw firstErr;
          }
          applyResult(fastRes);
        } catch (err: any) {
          if (activeResultsReqRef.current === reqId) {
            onNotify({ type: 'err', text: err?.message || 'Impossible de charger les résultats de la campagne.' });
            setLoadingResults(false);
            return;
          }
        } finally {
          if (activeResultsReqRef.current === reqId) {
            setLoadingResults(false);
          }
        }
      }

      // Phase 2 : Réconciliation live Brevo silencieuse en arrière-plan (met à jour ouvertures/clics/délivrés sans bloquer l'écran)
      if (activeResultsReqRef.current !== reqId) return;
      setSyncingResults(true);
      try {
        const liveRes = await fetchCampaignResultsRemote(campaignId, false, false);
        applyResult(liveRes);
      } catch {
        // En cas de micro-coupure pendant la synchro silencieuse, on conserve les stats déjà affichées sans perturber l'écran
      } finally {
        if (activeResultsReqRef.current === reqId) {
          setSyncingResults(false);
        }
      }
    },
    [onNotify]
  );

  useEffect(() => {
    if (selectedCampaignId) {
      void loadCampaignResults(selectedCampaignId, false);
    } else {
      activeResultsReqRef.current++;
      setResultsData(null);
      setLoadingResults(false);
      setSyncingResults(false);
    }
  }, [selectedCampaignId, loadCampaignResults]);

  // Reprise automatique silencieuse après une micro-coupure Wi-Fi (zéro F5 nécessaire)
  useEffect(() => {
    const onOnline = () => {
      if (campaigns.length === 0 && !loading) {
        void loadAll(false);
      } else if (selectedCampaignId) {
        void loadCampaignResults(selectedCampaignId, false);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [campaigns.length, loading, loadAll, selectedCampaignId, loadCampaignResults]);

  const parcoursById = useMemo(() => new Map(parcoursList.map((p) => [p.id, p])), [parcoursList]);
  const groupsById = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);

  const parcoursSelectOptions: FacilitySelectOption[] = useMemo(
    () =>
      parcoursList.map((p) => {
        const readySteps = p.steps.filter((s) => s.active && s.templateId).length;
        return {
          value: p.id,
          label: `${p.name} (${readySteps}/${p.steps.length} mails prêts)`,
          badge: p.folder || p.sectorTag || undefined,
        };
      }),
    [parcoursList]
  );

  // Calcul aperçu destinataires pour la modale Nouvelle Campagne / Envoi unique
  const newCampPreview = useMemo(() => {
    const combined: GroupContactEntry[] = [];
    for (const gid of newCampGroupIds) {
      const grp = groupsById.get(gid);
      if (grp) combined.push(...(grp.members || []));
    }
    if (newCampAdHocContacts.length > 0) {
      combined.push(...newCampAdHocContacts);
    }
    const manualParsed = parseManualContactsBlock(newCampManualText);
    combined.push(...manualParsed);
    const { unique, duplicatesRemoved } = dedupeContacts(combined);
    const unsubCount = unique.filter((u) => Boolean(unsubscribedMap[u.email])).length;
    return {
      totalUnique: unique.length,
      eligible: Math.max(0, unique.length - unsubCount),
      unsubCount,
      duplicatesRemoved,
      manualCount: manualParsed.length + newCampAdHocContacts.length,
    };
  }, [newCampGroupIds, newCampAdHocContacts, newCampManualText, groupsById, unsubscribedMap]);

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const isSingle = newCampMode === 'single_email';
    const chosenTplId = Number(newCampTemplateId);
    const chosenTpl = Number.isFinite(chosenTplId) && chosenTplId > 0 ? templateById.get(chosenTplId) : undefined;
    const effectiveName =
      newCampName.trim() ||
      (isSingle && chosenTpl ? `Envoi unique · ${chosenTpl.name}` : '');

    if (!effectiveName) {
      onNotify({ type: 'err', text: 'Indiquez un nom pour la campagne ou l’envoi (ex : Vœux 2027).' });
      return;
    }
    if (isSingle) {
      if (!Number.isFinite(chosenTplId) || chosenTplId <= 0) {
        onNotify({ type: 'err', text: 'Sélectionnez un template e-mail Brevo à envoyer.' });
        return;
      }
    } else if (!newCampParcoursId) {
      onNotify({ type: 'err', text: 'Sélectionnez un parcours à associer.' });
      return;
    }
    setSavingCamp(true);
    try {
      const manualContacts = dedupeContacts([
        ...newCampAdHocContacts,
        ...parseManualContactsBlock(newCampManualText),
      ]).unique;
      const created: ProspectionCampaign = {
        id: `camp_${Date.now().toString(36)}`,
        name: effectiveName,
        parcoursId: isSingle ? '__direct__' : newCampParcoursId,
        ...(isSingle ? { directTemplateId: chosenTplId } : {}),
        groupIds: newCampGroupIds,
        manualContacts,
        status: 'draft',
        description: newCampDesc.trim(),
        active: true,
        createdAt: new Date().toISOString(),
        recipientCount: newCampPreview.totalUnique,
      };
      const saved = await saveCampaignsRemote([created, ...campaigns]);
      setCampaigns(saved);
      onCampaignsCountChange?.(saved.length);
      setShowCreateCampModal(false);
      setNewCampName('');
      setNewCampManualText('');
      setNewCampAdHocContacts([]);
      setShowAdHocPicker(false);
      setNewCampDesc('');
      setSelectedCampaignId(created.id);
      onNotify({
        type: 'ok',
        text: `${isSingle ? 'Envoi unique' : 'Campagne'} « ${created.name} » prêt(e) (${newCampPreview.eligible} destinataires éligibles). Vous pouvez prévisualiser, tester ou lancer !`,
      });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Erreur création campagne.' });
    } finally {
      setSavingCamp(false);
    }
  };

  const handleDeleteCampaign = async (campId: string) => {
    const target = campaigns.find((c) => c.id === campId);
    if (!target) return;
    try {
      const next = campaigns.filter((c) => c.id !== campId);
      const saved = await saveCampaignsRemote(next);
      setCampaigns(saved);
      onCampaignsCountChange?.(saved.length);
      if (selectedCampaignId === campId) setSelectedCampaignId(null);
      onNotify({ type: 'ok', text: `Campagne « ${target.name} » supprimée.` });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Impossible de supprimer cette campagne.' });
    }
  };

  const handleSendTestEmail = async () => {
    if (!selectedCampaignId) return;
    const clean = testEmailInput.trim();
    if (!clean || !clean.includes('@')) {
      onNotify({ type: 'err', text: 'Saisissez une adresse e-mail valide pour le test.' });
      return;
    }
    setSendingTest(true);
    try {
      await launchCampaignRemote(selectedCampaignId, { testEmail: clean, testName: 'Test Léa / Facility' });
      onNotify({ type: 'ok', text: `E-mail de test envoyé à ${clean} ! Vérifiez votre boîte de réception.` });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Échec de l’envoi de test.' });
    } finally {
      setSendingTest(false);
    }
  };

  const handleLaunchCampaign = async () => {
    if (!selectedCampaignId) return;
    setConfirmLaunchOpen(false);
    setLaunching(true);

    // Envoi fluide en 1 clic façon Brevo : tranches rapides de 50 mails (~2,5 s/tranche) + reprise auto
    // en cas de micro-coupure réseau + garde anti-doublon Brevo côté serveur (zéro clic "Poursuivre" requis).
    const CHUNK_SIZE = 50;
    const MAX_CHUNK_RETRIES = 2;
    const eligibleNow =
      resultsData?.eligibleRemaining !== undefined
        ? resultsData.eligibleRemaining
        : Math.max(0, (resultsData?.audienceTotal || 0) - (resultsData?.stats.sent || 0));
    const totalTarget = Math.max(1, eligibleNow);

    let totalSent = 0;
    let totalErrors = 0;
    let lastSkippedUnsub = 0;
    let lastRemaining = 0;
    setLaunchProgress({ sent: 0, target: totalTarget, errors: 0 });

    try {
      let leftToSend = totalTarget;
      while (leftToSend > 0) {
        const chunkLimit = Math.min(CHUNK_SIZE, leftToSend);

        let res: Awaited<ReturnType<typeof launchCampaignRemote>> | null = null;
        let lastErr: any = null;
        for (let attempt = 0; attempt <= MAX_CHUNK_RETRIES; attempt++) {
          try {
            res = await launchCampaignRemote(selectedCampaignId, { batchLimit: chunkLimit });
            lastErr = null;
            break;
          } catch (err: any) {
            lastErr = err;
            if (attempt < MAX_CHUNK_RETRIES) {
              await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
            }
          }
        }
        if (lastErr || !res) {
          throw lastErr || new Error('Coupure réseau lors de l’envoi.');
        }

        const sentNow = Number(res.sentCount || 0);
        const errNow = Array.isArray(res.errors) ? res.errors.length : 0;
        totalSent += sentNow;
        totalErrors += errNow;
        lastSkippedUnsub = Number(res.skippedUnsubscribed || lastSkippedUnsub);
        lastRemaining = Number(res.remainingInAudience || 0);
        leftToSend -= sentNow + errNow;

        setLaunchProgress({ sent: totalSent, target: totalTarget, errors: totalErrors });

        if (lastRemaining <= 0 || (sentNow === 0 && errNow === 0)) {
          break;
        }
      }

      await loadCampaignResults(selectedCampaignId, true);
      await loadAll(true);
      onNotify({
        type: totalErrors > 0 && totalSent === 0 ? 'err' : 'ok',
        text: `Campagne envoyée : ${totalSent} e-mail(s) parti(s)${
          totalErrors > 0 ? ` · ${totalErrors} erreur(s)` : ''
        }${lastSkippedUnsub > 0 ? ` · ${lastSkippedUnsub} désabonné(s) Brevo exclu(s) automatiquement` : ''}${
          lastRemaining > 0 ? ` · ${lastRemaining} restant(s) dans le groupe` : ''
        }.`,
      });
    } catch (err: any) {
      // Même en cas de coupure réseau prolongée, les tranches déjà parties sont sécurisées sur Brevo & Monday !
      await loadCampaignResults(selectedCampaignId, true).catch(() => null);
      onNotify({
        type: 'err',
        text: `${err?.message || 'Coupure pendant l’envoi.'}${
          totalSent > 0 ? ` (${totalSent} e-mail(s) déjà envoyés — cliquez sur « Poursuivre » sans risque de doublon.)` : ''
        }`,
      });
    } finally {
      setLaunching(false);
      setLaunchProgress(null);
    }
  };

  const handleQuickAddContactToCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaignId || !resultsData) return;
    const email = quickEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      onNotify({ type: 'err', text: 'Adresse e-mail invalide.' });
      return;
    }
    setQuickAdding(true);
    try {
      const newEntry: GroupContactEntry = {
        id: email,
        email,
        name: quickName.trim() || undefined,
        company: quickCompany.trim() || undefined,
        addedAt: new Date().toISOString(),
      };
      // Persiste le contact manuel sur la campagne et la repasse automatiquement "En cours"
      // s'il reste un envoi à effectuer (envoi différé ou parcours multi-étapes)
      const activeStepsCount = (resultsData.parcours?.steps || []).filter((s) => s.active && s.templateId).length;
      const shouldReopenRunning = !quickSendNow || activeStepsCount > 1;
      const updatedCamps = campaigns.map((c) =>
        c.id === selectedCampaignId
          ? {
              ...c,
              manualContacts: dedupeContacts([...(c.manualContacts || []), newEntry]).unique,
              ...(shouldReopenRunning ? { status: 'running' as CampaignStatus, completedAt: undefined } : {}),
            }
          : c
      );
      await saveCampaignsRemote(updatedCamps);
      setCampaigns(updatedCamps);

      if (quickSendNow) {
        const res = await launchCampaignRemote(selectedCampaignId, {
          selectedEmails: [email],
          extraContacts: [newEntry],
        });
        onNotify({
          type: 'ok',
          text:
            res.sentCount && res.sentCount > 0
              ? `Contact ${quickName || email} ajouté et étape 1 envoyée sur « ${resultsData.campaign.name} » !`
              : `Contact ${quickName || email} ajouté (déjà envoyé ou désabonné).`,
        });
      } else {
        onNotify({ type: 'ok', text: `Contact ${quickName || email} ajouté à la campagne.` });
      }
      setQuickName('');
      setQuickCompany('');
      setQuickEmail('');
      setQuickAddOpen(false);
      await loadCampaignResults(selectedCampaignId, true);
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Impossible d’ajouter ce contact.' });
    } finally {
      setQuickAdding(false);
    }
  };

  const handleSaveCallback = async (
    rec: CampaignRecipientState,
    patch: { callbackDate?: string; callbackDone?: boolean; callbackNote?: string }
  ) => {
    if (!selectedCampaignId) return;
    setSavingCallbackEmail(rec.email);
    try {
      const updated = await saveRecipientCallbackRemote(selectedCampaignId, {
        email: rec.email,
        ...patch,
      });
      setResultsData((prev) =>
        prev
          ? {
              ...prev,
              recipients: prev.recipients.map((r) => (r.email === rec.email ? updated : r)),
            }
          : prev
      );
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Impossible de sauvegarder le rappel.' });
    } finally {
      setSavingCallbackEmail(null);
    }
  };

  // Actions Groupes
  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) {
      onNotify({ type: 'err', text: 'Indiquez un nom pour le groupe (ex : Pharmacie Sud-Loire).' });
      return;
    }
    setSavingGroup(true);
    try {
      const { unique, duplicatesRemoved } = dedupeGroupContacts(newGroupStagedContacts);
      const created: ContactGroup = {
        id: `grp_${Date.now().toString(36)}`,
        name: newGroupName.trim(),
        description: newGroupDesc.trim(),
        kind: 'static',
        members: unique,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await saveContactGroupsRemote([...groups, created]);
      await loadAll(true);
      setShowCreateGroupModal(false);
      setNewGroupName('');
      setNewGroupDesc('');
      setNewGroupStagedContacts([]);
      setViewingGroupId(created.id);
      onNotify({
        type: 'ok',
        text: `Groupe « ${created.name} » créé (${unique.length} contacts uniques${
          duplicatesRemoved > 0 ? `, ${duplicatesRemoved} doublon(s) fusionné(s)` : ''
        }).`,
      });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Erreur lors de la création du groupe.' });
    } finally {
      setSavingGroup(false);
    }
  };

  const handleCommitContactsIntoGroup = async (group: ContactGroup, incoming: GroupContactEntry[]) => {
    if (!incoming.length) return;
    const before = group.members.length;
    const { unique, duplicatesRemoved } = dedupeGroupContacts([...group.members, ...incoming]);
    const addedCount = unique.length - before;
    try {
      const nextGroups = groups.map((g) => (g.id === group.id ? { ...g, members: unique } : g));
      await saveContactGroupsRemote(nextGroups);
      setGroups(nextGroups);
      onNotify({
        type: 'ok',
        text: `${addedCount} contact(s) importé(s) dans « ${group.name} »${
          duplicatesRemoved > 0 ? ` (${duplicatesRemoved} doublon(s) ignoré(s))` : ''
        }.`,
      });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Impossible d’ajouter les contacts.' });
    }
  };

  const handleRemoveMemberFromGroup = async (group: ContactGroup, email: string) => {
    const nextGroups = groups.map((g) =>
      g.id === group.id ? { ...g, members: g.members.filter((m) => m.email !== email) } : g
    );
    try {
      await saveContactGroupsRemote(nextGroups);
      setGroups(nextGroups);
      onNotify({ type: 'ok', text: `Contact ${email} retiré du groupe.` });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Erreur retrait contact.' });
    }
  };

  const handleDeleteGroup = async (group: ContactGroup) => {
    if (group.kind === 'dynamic_clients') return;
    try {
      const nextGroups = groups.filter((g) => g.id !== group.id);
      await saveContactGroupsRemote(nextGroups);
      setGroups(nextGroups);
      if (viewingGroupId === group.id) setViewingGroupId(null);
      onGroupsCountChange?.(nextGroups.length);
      onNotify({ type: 'ok', text: `Groupe « ${group.name} » supprimé.` });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Impossible de supprimer ce groupe.' });
    }
  };

  const startCampaignForGroup = (
    groupId: string,
    suggestedName?: string,
    initialMode: 'parcours' | 'single_email' = 'parcours'
  ) => {
    setCampModalFromParcours(false);
    setShowCampChangeParcours(true);
    setNewCampMode(initialMode);
    setShowAdHocPicker(false);
    setNewCampAdHocContacts([]);
    setShowCampManualBox(false);
    setNewCampGroupIds([groupId]);
    setNewCampName(suggestedName || '');
    setNewCampManualText('');
    setNewCampDesc('');
    setShowCreateCampModal(true);
    onSwitchToCampaigns?.();
  };

  const filteredCampaigns = useMemo(() => {
    const q = campSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      const st: CampaignStatus = c.status || 'draft';
      if (campStatusFilter !== 'all' && st !== campStatusFilter) return false;
      if (q) {
        const pName = parcoursById.get(c.parcoursId)?.name || '';
        if (!`${c.name} ${pName} ${c.description || ''}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [campaigns, campStatusFilter, campSearch, parcoursById]);

  // Liste complète de TOUS les contacts de la campagne (envoyés/suivis + encore à envoyer + désabonnés Brevo exclus d'office)
  const allCampaignRows = useMemo(() => {
    if (!resultsData) return [] as Array<CampaignRecipientState & { _pending?: boolean; _preExcluded?: boolean }>;
    const byEmail = new Map<string, CampaignRecipientState & { _pending?: boolean; _preExcluded?: boolean }>();

    for (const r of resultsData.recipients) {
      const k = String(r.email || '').trim().toLowerCase();
      if (!k) continue;
      const hasAnySent = Object.values(r.stepStates || {}).some(
        (st) => st.status === 'sent' || st.status === 'opened' || st.status === 'clicked' || Boolean(st.sentAt)
      );
      const isPreExcluded = !hasAnySent && Boolean(r.unsubscribed || r.hardBounced || unsubscribedMap[k]);
      byEmail.set(k, isPreExcluded ? { ...r, _preExcluded: true } : r);
    }

    const camp = resultsData.campaign;
    const rawMembers: GroupContactEntry[] = [];
    for (const gid of camp.groupIds || []) {
      const grp = groupsById.get(gid);
      if (grp?.members?.length) rawMembers.push(...grp.members);
    }
    if (Array.isArray(camp.manualContacts)) {
      rawMembers.push(...camp.manualContacts);
    }

    for (const m of rawMembers) {
      const k = String(m.email || '').trim().toLowerCase();
      if (!k || byEmail.has(k)) continue;
      const isUnsub = Boolean(unsubscribedMap[k]);
      byEmail.set(k, {
        email: k,
        name: m.name,
        company: m.company,
        phone: m.phone,
        ville: m.ville,
        animateur: m.animateur,
        sourceBoardId: m.sourceBoardId,
        sourceItemId: m.sourceItemId,
        goActive: false,
        stepStates: {},
        unsubscribed: isUnsub,
        _pending: !isUnsub,
        _preExcluded: isUnsub,
      });
    }

    return Array.from(byEmail.values());
  }, [resultsData, groupsById, unsubscribedMap]);

  const pendingCountInRows = useMemo(
    () => allCampaignRows.filter((r) => Boolean(r._pending)).length,
    [allCampaignRows]
  );

  const preExcludedCountInRows = useMemo(
    () => allCampaignRows.filter((r) => Boolean(r._preExcluded)).length,
    [allCampaignRows]
  );

  const unsubCountInRows = useMemo(
    () => allCampaignRows.filter((r) => Boolean(r.unsubscribed && !r._preExcluded)).length,
    [allCampaignRows]
  );

  const filteredRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    return allCampaignRows.filter((r) => {
      if (recipientFilter === 'pending' && !r._pending) return false;
      if (recipientFilter === 'pre_excluded' && !r._preExcluded) return false;
      if (recipientFilter === 'clicked' && !r.clicked) return false;
      if (recipientFilter === 'opened' && !r.opened) return false;
      if (recipientFilter === 'delivered' && !r.delivered) return false;
      if (recipientFilter === 'unsubscribed' && (!r.unsubscribed || r._preExcluded)) return false;
      if (recipientFilter === 'soft_bounce' && !r.softBounced) return false;
      if (recipientFilter === 'hard_bounce' && !r.hardBounced && !(r.bounced && !r.softBounced)) return false;
      if (recipientFilter === 'callback' && (!r.callbackDate || r.callbackDone)) return false;
      if (q) {
        const hay = `${r.name || ''} ${r.company || ''} ${r.email} ${r.ville || ''} ${r.callbackNote || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allCampaignRows, recipientFilter, recipientSearch]);

  const jumpToRecipientsWithFilter = useCallback(
    (filter: 'delivered' | 'opened' | 'clicked' | 'unsubscribed' | 'soft_bounce' | 'hard_bounce') => {
      setRecipientFilter(filter);
      setTimeout(() => {
        document.getElementById('hub-campaign-recipients-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    },
    []
  );

  const selectedBrevoCampaign = useMemo(
    () => (selectedBrevoCampaignId != null ? brevoNativeCampaigns.find((c) => c.id === selectedBrevoCampaignId) || null : null),
    [brevoNativeCampaigns, selectedBrevoCampaignId]
  );

  if (loading) {
    return (
      <div
        style={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #D9EAF4',
          borderRadius: '16px',
          padding: '44px',
          textAlign: 'center',
          color: '#3989B7',
          fontSize: '13px',
          fontWeight: 700,
        }}
      >
        <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 10px', color: '#39A9DC' }} />
        Chargement des campagnes et des clients actifs (Tableau complet chantier)…
      </div>
    );
  }

  // =========================================================================
  // VUE 1 : GROUPES DE CONTACTS (Clients actifs live + Groupes perso)
  // =========================================================================
  if (mode === 'groups') {
    const viewingGroup = viewingGroupId ? groups.find((g) => g.id === viewingGroupId) || null : null;
    const totalUnsubGlobal = Object.keys(unsubscribedMap).length;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {/* Barre supérieure */}
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            border: '1.5px solid #D9EAF4',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
              Groupes de contacts & Clients actifs (Live)
            </div>
            <div style={{ fontSize: '12px', color: '#3989B7', marginTop: '2px' }}>
              Les clients du <strong>Tableau complet chantier</strong> sont synchronisés automatiquement sans import, avec dédoublonnage et suivi des désabonnés.
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {totalUnsubGlobal > 0 && (
              <button
                type="button"
                onClick={() => {
                  setBlockedFilter('all');
                  setBlockedSearch('');
                  setShowBlockedModal(true);
                }}
                title="Cliquer pour voir le détail des contacts bloqués (désabonnés RGPD & hard bounces)"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  padding: '6px 12px',
                  borderRadius: '999px',
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#B91C1C',
                  cursor: 'pointer',
                }}
              >
                <Ban size={13} />
                <span>
                  {totalUnsubGlobal} bloqué{totalUnsubGlobal > 1 ? 's' : ''} ({blockedSummary.unsubCount} désab.
                  {blockedSummary.bounceCount > 0 ? ` · ${blockedSummary.bounceCount} bounce${blockedSummary.bounceCount > 1 ? 's' : ''}` : ''})
                </span>
                <span style={{ textDecoration: 'underline', fontWeight: 900 }}>Voir</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadAll(true)}
              disabled={refreshing}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                borderRadius: '10px',
                border: '1px solid #C6DCEB',
                backgroundColor: '#F4F9FC',
                color: '#1B4565',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Actualiser
            </button>
            <button
              type="button"
              onClick={() => setShowCreateGroupModal(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: '#39A9DC',
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Plus size={14} /> Nouveau groupe
            </button>
          </div>
        </div>

        {/* Cartes des groupes */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '12px' }}>
          {groups.map((grp) => {
            const isDynamic = grp.kind === 'dynamic_clients';
            const blockedInGroup = (grp.members || []).filter((m) => Boolean(unsubscribedMap[m.email]));
            const bouncesInGroup = blockedInGroup.filter((m) => unsubscribedMap[m.email]?.reason === 'hard_bounce').length;
            const realUnsubInGroup = blockedInGroup.length - bouncesInGroup;
            const activeCount = Math.max(0, (grp.members || []).length - blockedInGroup.length);
            const isSelected = viewingGroupId === grp.id;

            return (
              <div
                key={grp.id}
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '16px',
                  border: isSelected ? '2px solid #39A9DC' : isDynamic ? '1.5px solid #39A9DC' : '1px solid #D9EAF4',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  boxShadow: isDynamic ? '0 4px 16px rgba(57, 169, 220, 0.12)' : '0 2px 8px rgba(27, 69, 101, 0.04)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                    <div
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        backgroundColor: isDynamic ? '#E6F4FB' : '#F4F9FC',
                        color: isDynamic ? '#39A9DC' : '#3989B7',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {isDynamic ? <Building2 size={18} /> : <Users size={18} />}
                    </div>
                    <div>
                      <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '14.5px', fontWeight: 900, color: '#1B4565' }}>
                        {grp.name}
                      </div>
                      {isDynamic ? (
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 800,
                            color: '#047857',
                            backgroundColor: '#DCFCE7',
                            padding: '1px 8px',
                            borderRadius: '999px',
                          }}
                        >
                          Live · {rawChantierCount} chantiers en cours · Zéro import
                        </span>
                      ) : (
                        <span style={{ fontSize: '11px', color: '#64748B' }}>
                          Groupe personnalisé · MAJ {formatDateFr(grp.updatedAt)}
                        </span>
                      )}
                    </div>
                  </div>
                  {!isDynamic && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteGroup(grp)}
                      title="Supprimer ce groupe"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#94A3B8',
                        cursor: 'pointer',
                        padding: '4px',
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                {grp.description && (
                  <div style={{ fontSize: '11.5px', color: '#4E7694', lineHeight: 1.4 }}>{grp.description}</div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 900,
                      padding: '4px 10px',
                      borderRadius: '999px',
                      backgroundColor: '#E6F4FB',
                      color: '#1B4565',
                    }}
                  >
                    {activeCount} contact{activeCount > 1 ? 's' : ''} actif{activeCount > 1 ? 's' : ''}
                  </span>
                  {realUnsubInGroup > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewingGroupId(grp.id);
                        setGroupShowOnlyUnsub(true);
                      }}
                      title="Afficher les contacts désabonnés de ce groupe"
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        padding: '4px 9px',
                        borderRadius: '999px',
                        backgroundColor: '#FEF2F2',
                        color: '#B91C1C',
                        border: '1px solid #FECACA',
                        cursor: 'pointer',
                      }}
                    >
                      ⚠️ {realUnsubInGroup} désab.
                    </button>
                  )}
                  {bouncesInGroup > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setBlockedFilter('hard_bounce');
                        setBlockedSearch('');
                        setShowBlockedModal(true);
                      }}
                      title="Voir les adresses invalides (Hard bounces)"
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        padding: '4px 9px',
                        borderRadius: '999px',
                        backgroundColor: '#FFF7ED',
                        color: '#C2410C',
                        border: '1px solid #FED7AA',
                        cursor: 'pointer',
                      }}
                    >
                      ⚡ {bouncesInGroup} bounce{bouncesInGroup > 1 ? 's' : ''}
                    </button>
                  )}
                </div>

                {/* Campagnes & parcours actuellement liés à ce groupe */}
                {(() => {
                  const groupCamps = campaigns.filter((c) => (c.groupIds || []).includes(grp.id));
                  if (groupCamps.length === 0) return null;
                  return (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                      <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748B' }}>Parcours liés :</span>
                      {groupCamps.slice(0, 3).map((gc) => {
                        const pName = parcoursById.get(gc.parcoursId)?.name || 'Parcours';
                        return (
                          <button
                            key={gc.id}
                            type="button"
                            onClick={() => {
                              setSelectedCampaignId(gc.id);
                              setReportTab('overview');
                              onSwitchToCampaigns?.();
                            }}
                            title={`Ouvrir la campagne « ${gc.name} » (${pName})`}
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: '999px',
                              border: '1px solid #A7F3D0',
                              backgroundColor: '#ECFDF5',
                              color: '#047857',
                              cursor: 'pointer',
                            }}
                          >
                            {gc.name} · {pName}
                          </button>
                        );
                      })}
                      {groupCamps.length > 3 && (
                        <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>
                          +{groupCamps.length - 3}
                        </span>
                      )}
                    </div>
                  );
                })()}

                <div style={{ display: 'flex', gap: '8px', marginTop: 'auto', paddingTop: '4px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setViewingGroupId(isSelected ? null : grp.id);
                      setGroupMemberSearch('');
                      setGroupShowOnlyUnsub(false);
                    }}
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      borderRadius: '10px',
                      border: '1px solid #C6DCEB',
                      backgroundColor: isSelected ? '#1B4565' : '#F4F9FC',
                      color: isSelected ? '#FFFFFF' : '#1B4565',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {isSelected ? 'Fermer la liste' : 'Voir les contacts'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      startCampaignForGroup(grp.id, isDynamic ? 'Envoi unique — Clients actifs' : `Envoi ${grp.name}`, 'single_email')
                    }
                    title="Envoyer 1 seul e-mail à ce groupe sans créer de parcours"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '8px 11px',
                      borderRadius: '10px',
                      border: '1px solid #39A9DC',
                      backgroundColor: '#EBF6FC',
                      color: '#1B4565',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Mail size={12} color="#39A9DC" /> 1 mail
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      startCampaignForGroup(grp.id, isDynamic ? 'Vœux 2027 — Tous clients' : `Campagne ${grp.name}`, 'parcours')
                    }
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: 'none',
                      backgroundColor: '#39A9DC',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Play size={12} fill="#FFFFFF" /> Campagne
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Détail des membres du groupe sélectionné */}
        {viewingGroup && (() => {
          const q = groupMemberSearch.trim().toLowerCase();
          const filteredMembers = (viewingGroup.members || []).filter((m) => {
            const isUnsub = Boolean(unsubscribedMap[m.email]);
            if (groupShowOnlyUnsub && !isUnsub) return false;
            if (!q) return true;
            return `${m.name || ''} ${m.company || ''} ${m.email} ${m.ville || ''} ${m.animateur || ''}`
              .toLowerCase()
              .includes(q);
          });

          return (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '16px',
                border: '1.5px solid #B4DDF0',
                padding: '16px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                    {viewingGroup.name} — {filteredMembers.length} affiché(s) / {viewingGroup.members.length} uniques
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={groupMemberSearch}
                      onChange={(e) => setGroupMemberSearch(e.target.value)}
                      placeholder="Rechercher client, e-mail, ville, animatrice…"
                      style={{
                        height: '34px',
                        padding: '0 10px 0 30px',
                        borderRadius: '9px',
                        border: '1px solid #C6DCEB',
                        fontSize: '12px',
                        width: '260px',
                        color: '#1B4565',
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setGroupShowOnlyUnsub((v) => !v)}
                    style={{
                      padding: '7px 11px',
                      borderRadius: '9px',
                      border: `1px solid ${groupShowOnlyUnsub ? '#DC2626' : '#FECACA'}`,
                      backgroundColor: groupShowOnlyUnsub ? '#DC2626' : '#FEF2F2',
                      color: groupShowOnlyUnsub ? '#FFFFFF' : '#B91C1C',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    ⚠️ Désabonnés uniquement
                  </button>
                </div>
              </div>

              {viewingGroup.kind === 'dynamic_clients' && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    padding: '9px 13px',
                    borderRadius: '10px',
                    backgroundColor: '#F0F8FD',
                    border: '1px solid #C6E3F4',
                    fontSize: '12px',
                    color: '#1B4565',
                  }}
                >
                  <span>
                    🔒 <strong>Synchronisation live Monday</strong> : ce groupe reflète en direct le{' '}
                    <strong>Tableau complet chantier</strong> (chantiers en cours). Pour ajouter ou modifier un client, mettez-le à jour sur Monday — pour des contacts externes, utilisez <strong>+ Nouveau groupe</strong>.
                  </span>
                  <a
                    href="https://groupefacility.monday.com/boards/1976599627"
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '5px 10px',
                      borderRadius: '8px',
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #39A9DC',
                      color: '#1B4565',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      textDecoration: 'none',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <ExternalLink size={12} color="#39A9DC" /> Ouvrir sur Monday
                  </a>
                </div>
              )}

              {viewingGroup.kind === 'static' && (
                <BrevoContactImporter
                  key={`inline-${viewingGroup.id}`}
                  mode="inline"
                  groupLabel={viewingGroup.name}
                  liveClients={liveClientsMembers}
                  existingEmails={new Set(viewingGroup.members.map((m) => m.email))}
                  onCommitInline={(incoming) => handleCommitContactsIntoGroup(viewingGroup, incoming)}
                  onNotify={onNotify}
                />
              )}

              <div style={{ maxHeight: '380px', overflowY: 'auto', border: '1px solid #E2EEF6', borderRadius: '12px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'left' }}>
                      <th style={{ padding: '9px 12px' }}>Client / Société</th>
                      <th style={{ padding: '9px 12px' }}>Interlocuteur</th>
                      <th style={{ padding: '9px 12px' }}>E-mail</th>
                      <th style={{ padding: '9px 12px' }}>Ville / Secteur</th>
                      <th style={{ padding: '9px 12px' }}>Statut</th>
                      <th style={{ padding: '9px 12px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMembers.slice(0, 300).map((m) => {
                      const unsub = unsubscribedMap[m.email];
                      return (
                        <tr key={m.email} style={{ borderTop: '1px solid #EEF5FA' }}>
                          <td style={{ padding: '8px 12px', fontWeight: 700, color: '#1B4565' }}>{m.company || '—'}</td>
                          <td style={{ padding: '8px 12px', color: '#334155' }}>{m.name || '—'}</td>
                          <td style={{ padding: '8px 12px', color: '#3989B7', fontWeight: 600 }}>{m.email}</td>
                          <td style={{ padding: '8px 12px', color: '#64748B', fontSize: '11.5px' }}>
                            {[m.ville, m.animateur].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td style={{ padding: '8px 12px' }}>
                            {unsub ? (
                              <span
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  backgroundColor: '#FEF2F2',
                                  color: '#B91C1C',
                                }}
                              >
                                ⚠️ {unsub.reason === 'hard_bounce' ? 'Bounce' : 'Désabonné'}
                              </span>
                            ) : (
                              <span
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  backgroundColor: '#DCFCE7',
                                  color: '#047857',
                                }}
                              >
                                Actif
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '8px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {unsub && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextU = await clearUnsubscribedEmailRemote(m.email);
                                  setUnsubscribedMap(nextU);
                                  onNotify({ type: 'ok', text: `${m.email} ré-autorisé.` });
                                }}
                                style={{
                                  border: '1px solid #C6DCEB',
                                  backgroundColor: '#FFFFFF',
                                  color: '#3989B7',
                                  borderRadius: '7px',
                                  padding: '3px 7px',
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  marginRight: '4px',
                                }}
                              >
                                Ré-autoriser
                              </button>
                            )}
                            {viewingGroup.kind === 'dynamic_clients' && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    padding: '9px 13px',
                    borderRadius: '10px',
                    backgroundColor: '#F0F8FD',
                    border: '1px solid #C6E3F4',
                    fontSize: '12px',
                    color: '#1B4565',
                  }}
                >
                  <span>
                    🔒 <strong>Synchronisation live Monday</strong> : ce groupe reflète en direct le{' '}
                    <strong>Tableau complet chantier</strong> (chantiers en cours). Pour ajouter ou modifier un client, mettez-le à jour sur Monday — pour des contacts externes, utilisez <strong>+ Nouveau groupe</strong>.
                  </span>
                  <a
                    href="https://groupefacility.monday.com/boards/1976599627"
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '5px 10px',
                      borderRadius: '8px',
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #39A9DC',
                      color: '#1B4565',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      textDecoration: 'none',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <ExternalLink size={12} color="#39A9DC" /> Ouvrir sur Monday
                  </a>
                </div>
              )}

              {viewingGroup.kind === 'static' && (
                              <button
                                type="button"
                                onClick={() => void handleRemoveMemberFromGroup(viewingGroup, m.email)}
                                title="Retirer du groupe"
                                style={{ border: 'none', background: 'transparent', color: '#DC2626', cursor: 'pointer' }}
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredMembers.length > 300 && (
                  <div style={{ padding: '8px 12px', fontSize: '11.5px', color: '#64748B', textAlign: 'center' }}>
                    Affichage des 300 premiers contacts sur {filteredMembers.length}. Utilisez la recherche pour filtrer.
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Modale Nouveau Groupe (Import façon Brevo 3 modes) */}
        {showCreateGroupModal && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.52)',
              zIndex: 9990,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
            onClick={() => setShowCreateGroupModal(false)}
          >
            <form
              onSubmit={handleCreateGroup}
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '18px',
                width: '100%',
                maxWidth: '720px',
                maxHeight: '92vh',
                overflowY: 'auto',
                padding: '20px 22px',
                display: 'flex',
                flexDirection: 'column',
                gap: '13px',
                boxShadow: '0 24px 60px rgba(27, 69, 101, 0.28)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 900, color: '#1B4565' }}>
                    Nouveau groupe de contacts
                  </div>
                  <div style={{ fontSize: '12px', color: '#4E7694', marginTop: '2px' }}>
                    Importez un fichier Excel/CSV, piochez dans vos clients Monday ou saisissez manuellement.
                  </div>
                </div>
                <button type="button" onClick={() => setShowCreateGroupModal(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748B' }}>
                  <X size={18} />
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#3989B7', marginBottom: '4px' }}>
                    1. Nom du groupe *
                  </label>
                  <input
                    type="text"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="Ex : Pharmacie Sud-Loire, Clients de Natacha…"
                    style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '10px', border: '1.5px solid #C6DCEB', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#3989B7', marginBottom: '4px' }}>
                    Description (optionnelle)
                  </label>
                  <input
                    type="text"
                    value={newGroupDesc}
                    onChange={(e) => setNewGroupDesc(e.target.value)}
                    placeholder="Ex : Officines ciblées secteur Sud-Loire"
                    style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '10px', border: '1px solid #D9EAF4', fontSize: '12.5px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#3989B7', marginBottom: '6px' }}>
                  2. Importer ou sélectionner les contacts (optionnel — modifiable ensuite à tout moment)
                </label>
                <BrevoContactImporter
                  mode="staging"
                  liveClients={liveClientsMembers}
                  onStagedChange={setNewGroupStagedContacts}
                  onSuggestGroupName={(suggested) => {
                    if (!newGroupName.trim()) setNewGroupName(suggested);
                  }}
                  onNotify={onNotify}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateGroupModal(false);
                    setNewGroupStagedContacts([]);
                  }}
                  style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingGroup}
                  style={{ padding: '9px 18px', borderRadius: '10px', border: 'none', backgroundColor: '#39A9DC', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, cursor: 'pointer' }}
                >
                  {savingGroup
                    ? 'Création…'
                    : newGroupStagedContacts.length > 0
                      ? `Créer le groupe (${newGroupStagedContacts.length} contact${newGroupStagedContacts.length > 1 ? 's' : ''})`
                      : 'Créer le groupe'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Modale Liste complète des contacts bloqués (Désabonnés RGPD + Hard bounces) */}
        {showBlockedModal && (() => {
          const q = blockedSearch.trim().toLowerCase();
          const rows = blockedSummary.all.filter((u) => {
            if (blockedFilter === 'unsubscribed' && u.reason === 'hard_bounce') return false;
            if (blockedFilter === 'hard_bounce' && u.reason !== 'hard_bounce') return false;
            if (!q) return true;
            const cli = liveClientByEmail.get(u.email.toLowerCase());
            return `${u.email} ${cli?.company || ''} ${cli?.name || ''} ${u.campaignId || ''}`
              .toLowerCase()
              .includes(q);
          });

          return (
            <div
              onClick={() => setShowBlockedModal(false)}
              style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(15, 23, 42, 0.56)',
                backdropFilter: 'blur(3px)',
                zIndex: 9995,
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
                  borderRadius: '18px',
                  width: '100%',
                  maxWidth: '760px',
                  maxHeight: '88vh',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  boxShadow: '0 24px 60px rgba(27, 69, 101, 0.28)',
                }}
              >
                <div
                  style={{
                    background: 'linear-gradient(135deg, #1B4565 0%, #3989B7 100%)',
                    padding: '15px 20px',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16.5px', fontWeight: 900 }}>
                      Contacts bloqués automatiquement ({blockedSummary.all.length})
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.88)', marginTop: '2px' }}>
                      Exclus d’office de tous les envois : <strong>{blockedSummary.unsubCount}</strong> désabonné(s) RGPD ·{' '}
                      <strong>{blockedSummary.bounceCount}</strong> hard bounce(s) (adresse inexistante).
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBlockedModal(false)}
                    style={{
                      width: '30px',
                      height: '30px',
                      borderRadius: '999px',
                      border: 'none',
                      backgroundColor: 'rgba(255,255,255,0.18)',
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

                <div style={{ padding: '12px 18px', borderBottom: '1px solid #E2EEF6', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', backgroundColor: '#F8FBFE' }}>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'all', label: `Tous (${blockedSummary.all.length})` },
                        { id: 'unsubscribed', label: `⚠️ Désabonnés (${blockedSummary.unsubCount})` },
                        { id: 'hard_bounce', label: `⚡ Hard bounces (${blockedSummary.bounceCount})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setBlockedFilter(f.id)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '999px',
                          border: `1px solid ${blockedFilter === f.id ? '#1B4565' : '#D9EAF4'}`,
                          backgroundColor: blockedFilter === f.id ? '#1B4565' : '#FFFFFF',
                          color: blockedFilter === f.id ? '#FFFFFF' : '#1B4565',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div style={{ position: 'relative' }}>
                    <Search size={13} color="#64748B" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={blockedSearch}
                      onChange={(e) => setBlockedSearch(e.target.value)}
                      placeholder="Rechercher e-mail ou client…"
                      style={{ height: '32px', padding: '0 10px 0 28px', borderRadius: '9px', border: '1px solid #C6DCEB', fontSize: '12px', width: '220px' }}
                    />
                  </div>
                </div>

                <div style={{ overflowY: 'auto', flex: 1 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                    <thead style={{ position: 'sticky', top: 0, backgroundColor: '#F4F9FC', zIndex: 1 }}>
                      <tr style={{ color: '#1B4565', textAlign: 'left' }}>
                        <th style={{ padding: '9px 14px' }}>E-mail & Client</th>
                        <th style={{ padding: '9px 14px' }}>Motif</th>
                        <th style={{ padding: '9px 14px' }}>Origine / Date</th>
                        <th style={{ padding: '9px 14px', textAlign: 'right' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((u) => {
                        const cli = liveClientByEmail.get(u.email.toLowerCase());
                        const isBounce = u.reason === 'hard_bounce';
                        const campName = u.campaignId ? campaigns.find((c) => c.id === u.campaignId)?.name || u.campaignId : '';
                        return (
                          <tr key={u.email} style={{ borderTop: '1px solid #EEF5FA' }}>
                            <td style={{ padding: '9px 14px' }}>
                              <div style={{ fontWeight: 800, color: '#1B4565' }}>{u.email}</div>
                              <div style={{ fontSize: '11px', color: '#4E7694' }}>
                                {cli ? `${cli.company || ''}${cli.name ? ` · ${cli.name}` : ''}` : 'Hors chantiers en cours (ancien contact ou test)'}
                              </div>
                            </td>
                            <td style={{ padding: '9px 14px' }}>
                              {isBounce ? (
                                <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '3px 8px', borderRadius: '999px', backgroundColor: '#FFF7ED', color: '#C2410C', border: '1px solid #FED7AA' }}>
                                  ⚡ Hard bounce (adresse invalide)
                                </span>
                              ) : (
                                <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '3px 8px', borderRadius: '999px', backgroundColor: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA' }}>
                                  ⚠️ Désabonné RGPD
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '9px 14px', fontSize: '11px', color: '#64748B' }}>
                              {u.at === 'brevo-blacklist'
                                ? 'Liste noire Brevo (historique)'
                                : `${campName ? `${campName} · ` : ''}${formatDateTimeFr(u.at)}`}
                            </td>
                            <td style={{ padding: '9px 14px', textAlign: 'right' }}>
                              {u.at !== 'brevo-blacklist' ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const nextU = await clearUnsubscribedEmailRemote(u.email);
                                    setUnsubscribedMap(nextU);
                                    onNotify({ type: 'ok', text: `${u.email} ré-autorisé côté Hub.` });
                                  }}
                                  style={{
                                    border: '1px solid #C6DCEB',
                                    backgroundColor: '#FFFFFF',
                                    color: '#3989B7',
                                    borderRadius: '7px',
                                    padding: '4px 9px',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Ré-autoriser
                                </button>
                              ) : (
                                <span style={{ fontSize: '10.5px', color: '#94A3B8', fontStyle: 'italic' }}>Géré sur Brevo</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    );
  }

  // =========================================================================
  // VUE 2 : CAMPAGNES & RÉSULTATS FAÇON BREVO (+ SUIVI FRANÇOIS + SYNCHRO BREVO)
  // =========================================================================
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {selectedBrevoCampaign ? (
        // -------------------------------------------------------------------
        // ÉCRAN RÉSULTATS D'UNE CAMPAGNE BREVO NATIVE (Synchro live — 5 onglets)
        // -------------------------------------------------------------------
        (() => {
          const s = selectedBrevoCampaign.stats;
          const isSent = selectedBrevoCampaign.status === 'sent';
          return (
            <>
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '16px',
                  border: '1.5px solid #D9EAF4',
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBrevoCampaignId(null);
                        setReportTab('overview');
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '7px 11px',
                        borderRadius: '9px',
                        border: '1px solid #C6DCEB',
                        backgroundColor: '#F4F9FC',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <ArrowLeft size={13} /> Campagnes
                    </button>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '18px', fontWeight: 900, color: '#1B4565' }}>
                          {selectedBrevoCampaign.name}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '3px 10px',
                            borderRadius: '999px',
                            backgroundColor: isSent ? '#DCFCE7' : '#FEF3DF',
                            color: isSent ? '#047857' : '#9A4312',
                          }}
                        >
                          {isSent ? 'Envoyée (Brevo)' : selectedBrevoCampaign.status === 'draft' ? 'Brouillon Brevo' : selectedBrevoCampaign.status}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                        #{selectedBrevoCampaign.id}
                        {selectedBrevoCampaign.sentDate ? ` · Envoyée le ${formatDateTimeFr(selectedBrevoCampaign.sentDate)}` : ''}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={exportingReport}
                      onClick={async () => {
                        setExportingReport(true);
                        try {
                          await exportBrevoNativeCampaignReportExcel(selectedBrevoCampaign);
                          onNotify({ type: 'ok', text: `Rapport Excel téléchargé pour « ${selectedBrevoCampaign.name} ».` });
                        } catch (err: any) {
                          onNotify({ type: 'err', text: err?.message || 'Erreur lors de l’export Excel.' });
                        } finally {
                          setExportingReport(false);
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 13px',
                        borderRadius: '10px',
                        border: '1px solid #39A9DC',
                        backgroundColor: '#EBF6FC',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: exportingReport ? 'wait' : 'pointer',
                      }}
                    >
                      <Download size={13} color="#39A9DC" /> Exporter le rapport
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadAll(true)}
                      disabled={refreshing}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: '1px solid #C6DCEB',
                        backgroundColor: '#F4F9FC',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Actualiser
                    </button>
                  </div>
                </div>

                {/* En-tête Objet / De / Aperçu comme dans Brevo */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                    gap: '12px',
                    paddingTop: '10px',
                    borderTop: '1px solid #EBF3F9',
                    fontSize: '12.5px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>Objet</div>
                    <div style={{ fontWeight: 800, color: '#1B4565', marginTop: '2px' }}>
                      {selectedBrevoCampaign.subject || '—'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>De</div>
                    <div style={{ fontWeight: 700, color: '#3989B7', marginTop: '2px' }}>
                      {selectedBrevoCampaign.senderName || 'GROUPE FACILITY'}{' '}
                      {selectedBrevoCampaign.senderEmail ? `<${selectedBrevoCampaign.senderEmail}>` : ''}
                    </div>
                  </div>
                  {selectedBrevoCampaign.previewText && (
                    <div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B' }}>Aperçu</div>
                      <div style={{ fontWeight: 600, color: '#475569', marginTop: '2px' }}>
                        {selectedBrevoCampaign.previewText}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <BrevoReportTabsView
                reportTab={reportTab}
                onChangeTab={setReportTab}
                metrics={{
                  sent: s.sent,
                  delivered: s.delivered,
                  softBounces: s.softBounces,
                  hardBounces: s.hardBounces,
                  uniqueOpens: s.uniqueViews,
                  totalOpens: s.viewed,
                  appleMppOpens: s.appleMppOpens,
                  uniqueClicks: s.uniqueClicks,
                  totalClicks: s.clickers,
                  unsubscribed: s.unsubscriptions,
                  spamComplaints: s.complaints,
                }}
                breakdowns={(selectedBrevoCampaign.lists || []).map((l) => ({
                  name: l.name,
                  subLabel: `#${l.listId}`,
                  sent: l.sent,
                  delivered: l.delivered,
                  uniqueOpens: l.uniqueViews,
                  totalOpens: l.viewed,
                  uniqueClicks: l.uniqueClicks,
                  totalClicks: l.clickers,
                }))}
              />
            </>
          );
        })()
      ) : selectedCampaignId && !resultsData ? (
        // Transition instantanée (frame 0) pendant la lecture rapide (~200 ms) des destinataires
        (() => {
          const previewCamp = campaigns.find((c) => c.id === selectedCampaignId);
          const previewStats = previewCamp?.stats;
          const previewParcours = previewCamp
            ? previewCamp.directTemplateId
              ? { name: `E-mail unique (#${previewCamp.directTemplateId})` }
              : parcoursById.get(previewCamp.parcoursId)
            : null;
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '16px',
                  border: '1.5px solid #D9EAF4',
                  padding: '16px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedCampaignId(null)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '7px 11px',
                      borderRadius: '9px',
                      border: '1px solid #C6DCEB',
                      backgroundColor: '#F4F9FC',
                      color: '#1B4565',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <ArrowLeft size={13} /> Campagnes
                  </button>
                  <div>
                    <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '18px', fontWeight: 900, color: '#1B4565' }}>
                      {previewCamp?.name || 'Chargement de la campagne…'}
                    </div>
                    {previewCamp && (
                      <div style={{ fontSize: '12px', color: '#3989B7', marginTop: '2px' }}>
                        Parcours : <strong>{previewParcours?.name || previewCamp.parcoursId}</strong>
                      </div>
                    )}
                  </div>
                </div>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12px',
                    fontWeight: 800,
                    color: '#3989B7',
                    backgroundColor: '#EBF6FC',
                    padding: '6px 12px',
                    borderRadius: '999px',
                  }}
                >
                  <Loader2 size={14} className="animate-spin" /> Ouverture des statistiques…
                </div>
              </div>

              {previewStats && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                    gap: '10px',
                    backgroundColor: '#FFFFFF',
                    borderRadius: '14px',
                    border: '1.5px solid #D9EAF4',
                    padding: '14px 16px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Envoyés</div>
                    <div style={{ fontSize: '22px', fontWeight: 900, color: '#1B4565' }}>{previewStats.sent}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Délivrés</div>
                    <div style={{ fontSize: '22px', fontWeight: 900, color: '#3989B7' }}>{previewStats.delivered}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Ouvertures</div>
                    <div style={{ fontSize: '22px', fontWeight: 900, color: '#047857' }}>{previewStats.opened}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 700 }}>Clics</div>
                    <div style={{ fontSize: '22px', fontWeight: 900, color: '#D66927' }}>{previewStats.clicked}</div>
                  </div>
                </div>
              )}

              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '14px',
                  border: '1.5px solid #D9EAF4',
                  padding: '28px 18px',
                  textAlign: 'center',
                  color: '#3989B7',
                  fontSize: '13px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <Loader2 size={16} className="animate-spin" /> Chargement de la liste des destinataires…
              </div>
            </div>
          );
        })()
      ) : selectedCampaignId && resultsData ? (
        // -------------------------------------------------------------------
        // ÉCRAN RÉSULTATS D'UNE CAMPAGNE (Style Brevo)
        // -------------------------------------------------------------------
        (() => {
          const camp = resultsData.campaign;
          const st = resultsData.stats;
          const parcours = resultsData.parcours;
          const status: CampaignStatus = camp.status || 'draft';
          const audTotal = Math.max(resultsData.audienceTotal, st.total);
          const excludedUnsub = resultsData.excludedUnsubscribedCount ?? st.unsubscribed;
          const remaining =
            resultsData.eligibleRemaining !== undefined
              ? resultsData.eligibleRemaining
              : Math.max(0, audTotal - st.sent - excludedUnsub);
          const eligibleTotal = Math.max(st.sent + remaining, audTotal - excludedUnsub);
          const progressPct = pct(st.sent, eligibleTotal || 1);
          const firstStepTemplateId = parcours?.steps?.find((s) => s.active && s.templateId)?.templateId ?? null;
          const firstStepReady = Boolean(firstStepTemplateId);

          return (
            <>
              {/* En-tête Campagne */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '16px',
                  border: '1.5px solid #D9EAF4',
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedCampaignId(null)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '7px 11px',
                        borderRadius: '9px',
                        border: '1px solid #C6DCEB',
                        backgroundColor: '#F4F9FC',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <ArrowLeft size={13} /> Campagnes
                    </button>
                    {firstStepTemplateId && (
                      <BrevoEmailThumbnail
                        templateId={firstStepTemplateId}
                        variant="mini"
                        onClick={() => {
                          setPreviewContextLabel(`Campagne « ${camp.name} »`);
                          setPreviewTemplateId(firstStepTemplateId);
                        }}
                        title="Cliquer pour agrandir l'aperçu de l'e-mail (Ordinateur / Mobile)"
                      />
                    )}
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '18px', fontWeight: 900, color: '#1B4565' }}>
                          {camp.name}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '3px 10px',
                            borderRadius: '999px',
                            backgroundColor:
                              status === 'completed' ? '#DCFCE7' : status === 'running' ? '#E6F4FB' : '#FEF3DF',
                            color: status === 'completed' ? '#047857' : status === 'running' ? '#1B4565' : '#9A4312',
                          }}
                        >
                          {status === 'completed' ? 'Terminée' : status === 'running' ? 'En cours' : 'Brouillon'}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#3989B7', marginTop: '2px' }}>
                        Parcours : <strong>{parcours?.name || camp.parcoursId}</strong> · Groupes :{' '}
                        <strong>
                          {(camp.groupIds || []).map((id) => groupsById.get(id)?.name || id).join(', ') || 'Ajouts manuels'}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setQuickAddOpen((v) => !v)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: '1px solid #B4DDF0',
                        backgroundColor: '#EBF6FC',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <UserPlus size={13} /> + Ajouter 1 contact
                    </button>
                    <button
                      type="button"
                      disabled={exportingReport}
                      onClick={async () => {
                        setExportingReport(true);
                        try {
                          await exportHubCampaignReportExcel(resultsData);
                          onNotify({ type: 'ok', text: `Rapport Excel téléchargé pour « ${camp.name} ».` });
                        } catch (err: any) {
                          onNotify({ type: 'err', text: err?.message || 'Erreur lors de l’export Excel.' });
                        } finally {
                          setExportingReport(false);
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: '1px solid #39A9DC',
                        backgroundColor: '#EBF6FC',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: exportingReport ? 'wait' : 'pointer',
                      }}
                    >
                      <Download size={13} color="#39A9DC" /> Exporter le rapport
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadCampaignResults(camp.id, true)}
                      disabled={loadingResults || syncingResults}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: '1px solid #C6DCEB',
                        backgroundColor: '#F4F9FC',
                        color: '#1B4565',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: loadingResults || syncingResults ? 'wait' : 'pointer',
                      }}
                    >
                      <RefreshCw size={13} className={loadingResults || syncingResults ? 'animate-spin' : ''} />{' '}
                      {syncingResults ? 'Synchro Brevo…' : 'Stats Brevo'}
                    </button>
                  </div>
                </div>

                {/* Barre de progression audience (ex: 40 / 286 ou 286 / 286 + exclusion RGPD Brevo) */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', fontSize: '12px', fontWeight: 800, color: '#1B4565', marginBottom: '5px' }}>
                    <span>
                      Avancement de l’envoi sur le groupe
                      {excludedUnsub > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRecipientFilter('pre_excluded');
                            setTimeout(() => {
                              document.getElementById('hub-campaign-recipients-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }, 40);
                          }}
                          title="Afficher les contacts déjà désabonnés avant l'envoi (exclus automatiquement RGPD)"
                          style={{
                            marginLeft: '8px',
                            fontSize: '11px',
                            fontWeight: 800,
                            color: '#B91C1C',
                            backgroundColor: '#FEF2F2',
                            padding: '2px 9px',
                            borderRadius: '999px',
                            border: '1px solid #FECACA',
                            cursor: 'pointer',
                          }}
                        >
                          🔒 {excludedUnsub} exclu{excludedUnsub > 1 ? 's' : ''} avant envoi (déjà désabonnés)
                        </button>
                      )}
                    </span>
                    <span>
                      {st.sent} / {eligibleTotal} envoyé{st.sent > 1 ? 's' : ''} ({progressPct} %)
                    </span>
                  </div>
                  <div style={{ height: '9px', backgroundColor: '#E2EEF5', borderRadius: '999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.min(100, progressPct)}%`,
                        background: 'linear-gradient(90deg, #39A9DC, #059669)',
                        borderRadius: '999px',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                  {launchProgress && (
                    <div
                      style={{
                        marginTop: '8px',
                        padding: '9px 12px',
                        borderRadius: '10px',
                        backgroundColor: '#EBF6FC',
                        border: '1px solid #39A9DC',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        fontSize: '12px',
                        fontWeight: 800,
                        color: '#1B4565',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                        <Loader2 size={14} className="animate-spin" color="#39A9DC" />
                        Envoi en cours : {launchProgress.sent} / {launchProgress.target} e-mails envoyés… (ne fermez pas cet onglet)
                      </span>
                      <span style={{ color: '#047857' }}>
                        {pct(launchProgress.sent, launchProgress.target || 1)} %
                      </span>
                    </div>
                  )}
                </div>

                {/* Ajout rapide 1 contact (ex : changement d'interlocuteur sur un chantier existant) */}
                {quickAddOpen && (
                  <form
                    onSubmit={handleQuickAddContactToCampaign}
                    style={{
                      backgroundColor: '#F4F9FC',
                      border: '1px solid #B4DDF0',
                      borderRadius: '12px',
                      padding: '12px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                      <div style={{ flex: '1 1 240px', minWidth: '220px' }}>
                        <FacilitySelect
                          value={quickPickChantierKey}
                          options={liveChantierOptions}
                          onChange={(val) => {
                            setQuickPickChantierKey(val);
                            if (val) setQuickCompany(val);
                          }}
                          searchable
                          icon={<Building2 size={13} color="#39A9DC" />}
                          placeholder="Piocher un chantier existant (optionnel)…"
                          minWidth="100%"
                        />
                      </div>
                      <input
                        type="text"
                        value={quickCompany}
                        onChange={(e) => setQuickCompany(e.target.value)}
                        placeholder="Société / Chantier"
                        style={{ flex: '1 1 160px', height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid #C6DCEB', fontSize: '12px', backgroundColor: '#FFFFFF' }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={quickName}
                        onChange={(e) => setQuickName(e.target.value)}
                        placeholder="Nom du nouvel interlocuteur (ex : M. Durand)"
                        style={{ flex: '1 1 180px', height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid #C6DCEB', fontSize: '12px', backgroundColor: '#FFFFFF' }}
                      />
                      <input
                        type="email"
                        required
                        value={quickEmail}
                        onChange={(e) => setQuickEmail(e.target.value)}
                        placeholder="email@client.fr *"
                        style={{ flex: '1 1 200px', height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid #C6DCEB', fontSize: '12px', backgroundColor: '#FFFFFF' }}
                      />
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 700, color: '#1B4565' }}>
                        <input type="checkbox" checked={quickSendNow} onChange={(e) => setQuickSendNow(e.target.checked)} />
                        Envoyer immédiatement
                      </label>
                      <button
                        type="submit"
                        disabled={quickAdding}
                        style={{
                          padding: '8px 14px',
                          borderRadius: '9px',
                          border: 'none',
                          backgroundColor: '#39A9DC',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {quickAdding ? 'Envoi…' : 'Ajouter'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Barre de TEST 1 mail + LANCEMENT (Tout ou Lot ex: 40/130) */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    paddingTop: '10px',
                    borderTop: '1px solid #EBF3F9',
                  }}
                >
                  {/* Tester sur 1 e-mail */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <input
                      type="email"
                      value={testEmailInput}
                      onChange={(e) => setTestEmailInput(e.target.value)}
                      placeholder="Votre e-mail pour tester 1 envoi…"
                      style={{
                        height: '36px',
                        padding: '0 11px',
                        borderRadius: '9px',
                        border: '1px solid #C6DCEB',
                        fontSize: '12px',
                        width: '230px',
                        color: '#1B4565',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => void handleSendTestEmail()}
                      disabled={sendingTest || !firstStepReady}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        height: '36px',
                        padding: '0 12px',
                        borderRadius: '9px',
                        border: '1px solid #F7AC37',
                        backgroundColor: '#FFF8EB',
                        color: '#9A4312',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: sendingTest || !firstStepReady ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <Sparkles size={13} /> {sendingTest ? 'Envoi…' : 'Tester 1 mail'}
                    </button>
                  </div>

                  {/* Lancement en 1 clic façon Brevo (uniquement s'il reste des contacts à envoyer) */}
                  {(remaining > 0 || launching) && (
                    <button
                      type="button"
                      disabled={launching || remaining <= 0 || !firstStepReady}
                      onClick={() => setConfirmLaunchOpen(true)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        height: '36px',
                        padding: '0 16px',
                        borderRadius: '10px',
                        border: 'none',
                        backgroundColor: remaining > 0 && firstStepReady ? '#059669' : '#CBD5E1',
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 800,
                        cursor: remaining > 0 && firstStepReady ? 'pointer' : 'not-allowed',
                      }}
                    >
                      {launching ? <Loader2 size={14} className="animate-spin" /> : <Play size={13} fill="#FFFFFF" />}
                      {launching
                        ? 'Envoi en cours…'
                        : st.sent > 0
                          ? `Envoyer aux ${remaining} restant${remaining > 1 ? 's' : ''}`
                          : `Lancer la campagne (${remaining})`}
                    </button>
                  )}
                </div>

                {!firstStepReady && (
                  <div style={{ fontSize: '12px', color: '#D66927', backgroundColor: '#FFF7ED', border: '1px solid #F7AC37', borderRadius: '10px', padding: '8px 12px', fontWeight: 700 }}>
                    ⚠️ Associez d’abord au moins un template Brevo sur l’étape 1 du parcours « {parcours?.name} » dans l’onglet Parcours avant de lancer.
                  </div>
                )}
              </div>

              {/* 5 ONGLETS DE RAPPORT IDENTIQUES À BREVO */}
              <BrevoReportTabsView
                reportTab={reportTab}
                onChangeTab={setReportTab}
                metrics={{
                  sent: st.sent,
                  delivered: st.delivered,
                  softBounces: st.softBounces ?? 0,
                  hardBounces: st.hardBounces ?? Math.max(0, st.bounced - (st.softBounces ?? 0)),
                  uniqueOpens: st.opened,
                  totalOpens: st.totalOpens ?? st.opened,
                  appleMppOpens: st.appleMppOpens ?? 0,
                  uniqueClicks: st.clicked,
                  totalClicks: st.totalClicks ?? st.clicked,
                  unsubscribed: st.unsubscribed,
                  spamComplaints: st.spamComplaints ?? 0,
                }}
                breakdowns={(resultsData.byGroup || []).map((g: CampaignByGroupStats) => ({
                  name: g.name,
                  sent: g.sent,
                  delivered: g.delivered,
                  uniqueOpens: g.opened,
                  totalOpens: g.totalOpens,
                  uniqueClicks: g.clicked,
                  totalClicks: g.totalClicks,
                }))}
                onShowFilter={jumpToRecipientsWithFilter}
              />

              {/* TABLEAU DESTINATAIRES + SUIVI COMMERCIAL FRANÇOIS ("Quand je rappelle") */}
              <div
                id="hub-campaign-recipients-table"
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '16px',
                  border: '1px solid #D9EAF4',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'all', label: `Tous (${allCampaignRows.length})` },
                        ...(pendingCountInRows > 0
                          ? [{ id: 'pending' as const, label: `⏳ À envoyer (${pendingCountInRows})` }]
                          : []),
                        { id: 'delivered', label: `Délivrés (${st.delivered})` },
                        { id: 'opened', label: `Ouverts (${st.opened})` },
                        { id: 'clicked', label: `🔥 Cliqués (${st.clicked})` },
                        { id: 'unsubscribed', label: `⚠️ Désabonnés (${Math.max(st.unsubscribed, unsubCountInRows)})` },
                        ...(preExcludedCountInRows > 0
                          ? [{ id: 'pre_excluded' as const, label: `🔒 Exclus avant envoi (${preExcludedCountInRows})` }]
                          : []),
                        ...((st.softBounces ?? 0) > 0
                          ? [{ id: 'soft_bounce' as const, label: `Soft bounces (${st.softBounces})` }]
                          : []),
                        ...((st.hardBounces ?? 0) > 0
                          ? [{ id: 'hard_bounce' as const, label: `Hard bounces (${st.hardBounces})` }]
                          : []),
                        { id: 'callback', label: `📞 À rappeler` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setRecipientFilter(f.id)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '999px',
                          border: `1px solid ${recipientFilter === f.id ? '#39A9DC' : '#D9EAF4'}`,
                          backgroundColor: recipientFilter === f.id ? '#39A9DC' : '#F4F9FC',
                          color: recipientFilter === f.id ? '#FFFFFF' : '#1B4565',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div style={{ position: 'relative' }}>
                    <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={recipientSearch}
                      onChange={(e) => setRecipientSearch(e.target.value)}
                      placeholder="Filtrer un contact…"
                      style={{ height: '32px', padding: '0 10px 0 30px', borderRadius: '9px', border: '1px solid #C6DCEB', fontSize: '12px', width: '210px' }}
                    />
                  </div>
                </div>

                {filteredRecipients.length === 0 ? (
                  <div style={{ padding: '28px', textAlign: 'center', fontSize: '12.5px', color: '#64748B' }}>
                    {allCampaignRows.length === 0
                      ? 'Aucun destinataire associé à cette campagne.'
                      : 'Aucun contact ne correspond à ce filtre.'}
                  </div>
                ) : (
                  <div style={{ maxHeight: '540px', overflowY: 'auto', overflowX: 'auto', border: '1px solid #E2EEF6', borderRadius: '12px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
                        <tr style={{ backgroundColor: '#F4F9FC', color: '#1B4565', textAlign: 'left' }}>
                          <th style={{ padding: '9px 12px' }}>Contact / Société ({filteredRecipients.length})</th>
                          <th style={{ padding: '9px 12px' }}>Statut Brevo</th>
                          <th style={{ padding: '9px 12px' }}>Quand je rappelle (Commercial)</th>
                          <th style={{ padding: '9px 12px', textAlign: 'right' }}>Détail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRecipients.map((r) => {
                          const totalOpens = Object.values(r.stepStates || {}).reduce((s, x) => s + (x.openCount || 0), 0);
                          const totalClicks = Object.values(r.stepStates || {}).reduce((s, x) => s + (x.clickCount || 0), 0);
                          return (
                            <tr key={r.email} style={{ borderTop: '1px solid #EEF5FA', backgroundColor: r._preExcluded ? '#FFFBFB' : '#FFFFFF' }}>
                              <td style={{ padding: '9px 12px' }}>
                                <div style={{ fontWeight: 800, color: '#1B4565' }}>{r.company || r.name || r.email}</div>
                                <div style={{ fontSize: '11px', color: '#3989B7' }}>
                                  {r.name && r.company ? `${r.name} · ` : ''}
                                  {r.email}
                                  {r.phone ? ` · 📞 ${r.phone}` : ''}
                                </div>
                              </td>
                              <td style={{ padding: '9px 12px' }}>
                                {r.spamComplaint ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FEF2F2', color: '#B91C1C' }}>
                                    🚫 Plainte spam
                                  </span>
                                ) : r._preExcluded ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FEF2F2', color: '#B91C1C' }}>
                                    🔒 Désabonné Brevo (exclu)
                                  </span>
                                ) : r.unsubscribed ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FEF2F2', color: '#B91C1C' }}>
                                    ⚠️ Désabonné
                                  </span>
                                ) : r._pending ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FEF3DF', color: '#9A4312' }}>
                                    ⏳ À envoyer
                                  </span>
                                ) : r.hardBounced ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FEF2F2', color: '#991B1B' }}>
                                    Hard bounce
                                  </span>
                                ) : r.softBounced || r.bounced ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FFF7ED', color: '#C2410C' }}>
                                    Soft bounce
                                  </span>
                                ) : r.clicked ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#FFF7ED', color: '#D66927' }}>
                                    🔥 Cliqué ({totalClicks} clic · {Math.max(1, totalOpens)} ouv.)
                                  </span>
                                ) : r.opened ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#DCFCE7', color: '#047857' }}>
                                    👁️ Ouvert ({Math.max(1, totalOpens)}x{r.appleMppOpened ? ' · Apple MPP' : ''})
                                  </span>
                                ) : r.delivered ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#E6F4FB', color: '#1B4565' }}>
                                    ✓ Délivré
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', backgroundColor: '#F1F5F9', color: '#64748B' }}>
                                    Envoyé
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '9px 12px' }}>
                                {r._pending || r._preExcluded ? (
                                  <span style={{ fontSize: '11px', color: '#94A3B8', fontStyle: 'italic' }}>
                                    {r._preExcluded ? 'Exclu automatiquement' : 'Disponible après envoi'}
                                  </span>
                                ) : (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                    <input
                                      type="date"
                                      value={r.callbackDate || ''}
                                      disabled={savingCallbackEmail === r.email}
                                      onChange={(e) => void handleSaveCallback(r, { callbackDate: e.target.value })}
                                      style={{
                                        height: '30px',
                                        padding: '0 7px',
                                        borderRadius: '8px',
                                        border: '1px solid #C6DCEB',
                                        fontSize: '11.5px',
                                        fontWeight: 700,
                                        color: '#1B4565',
                                      }}
                                    />
                                    <button
                                      type="button"
                                      disabled={savingCallbackEmail === r.email}
                                      onClick={() => void handleSaveCallback(r, { callbackDone: !r.callbackDone })}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '4px 9px',
                                        borderRadius: '8px',
                                        border: `1px solid ${r.callbackDone ? '#059669' : '#CBD5E1'}`,
                                        backgroundColor: r.callbackDone ? '#DCFCE7' : '#FFFFFF',
                                        color: r.callbackDone ? '#047857' : '#475569',
                                        fontSize: '11px',
                                        fontWeight: 800,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      {r.callbackDone ? <Check size={12} /> : <Phone size={11} />}
                                      {r.callbackDone ? 'Rappelé' : 'À rappeler'}
                                    </button>
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: '9px 12px', textAlign: 'right' }}>
                                {onOpenContactHistory && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenContactHistory({
                                        id: r.sourceItemId || r.email,
                                        companyName: r.company || r.email,
                                        interlocuteur: r.name || '',
                                        email: r.email,
                                        optOut: Boolean(r.unsubscribed),
                                        isHot: Boolean(r.clicked),
                                      })
                                    }
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      padding: '5px 9px',
                                      borderRadius: '8px',
                                      border: '1px solid #C6DCEB',
                                      backgroundColor: '#F4F9FC',
                                      color: '#1B4565',
                                      fontSize: '11px',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <History size={12} /> Historique
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Modale Confirmation avant envoi réel */}
              {confirmLaunchOpen && (
                <div
                  style={{
                    position: 'fixed',
                    inset: 0,
                    backgroundColor: 'rgba(15, 23, 42, 0.55)',
                    zIndex: 9995,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '16px',
                  }}
                  onClick={() => setConfirmLaunchOpen(false)}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '18px',
                      maxWidth: '460px',
                      width: '100%',
                      padding: '20px 22px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                      boxShadow: '0 24px 60px rgba(27, 69, 101, 0.28)',
                    }}
                  >
                    <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 900, color: '#1B4565' }}>
                      Confirmer le lancement de « {camp.name} » ?
                    </div>
                    {firstStepTemplateId && (
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#3989B7', marginBottom: '5px' }}>
                          Aperçu visuel de l’e-mail qui va partir (cliquez pour agrandir) :
                        </div>
                        <BrevoEmailThumbnail
                          templateId={firstStepTemplateId}
                          variant="confirm"
                          onClick={() => {
                            setPreviewContextLabel(`Vérification avant envoi — « ${camp.name} »`);
                            setPreviewTemplateId(firstStepTemplateId);
                          }}
                        />
                      </div>
                    )}
                    <div style={{ fontSize: '13px', color: '#334155', lineHeight: 1.55 }}>
                      Vous êtes sur le point d’envoyer l’étape 1 du parcours <strong>{parcours?.name}</strong> à{' '}
                      <strong style={{ color: '#047857' }}>
                        {remaining} destinataire(s) éligible(s)
                      </strong>
                      .<br />
                      {excludedUnsub > 0 ? (
                        <>
                          🔒 <strong>{excludedUnsub} contact(s) déjà désabonné(s) ou bouncé(s) sur Brevo</strong> sont automatiquement exclus (RGPD).<br />
                        </>
                      ) : null}
                      Envoi automatique en 1 clic avec protection anti-doublon Brevo.
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
                      {firstStepTemplateId ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewContextLabel(`Vérification avant envoi — « ${camp.name} »`);
                            setPreviewTemplateId(firstStepTemplateId);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '9px 13px',
                            borderRadius: '10px',
                            border: '1px solid #39A9DC',
                            backgroundColor: '#EBF6FC',
                            color: '#1B4565',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          <Eye size={13} color="#39A9DC" /> Aperçu du mail
                        </button>
                      ) : (
                        <span />
                      )}
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setConfirmLaunchOpen(false)}
                          style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleLaunchCampaign()}
                          style={{ padding: '9px 16px', borderRadius: '10px', border: 'none', backgroundColor: '#059669', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 800, cursor: 'pointer' }}
                        >
                          ▶ Confirmer & Envoyer
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          );
        })()
      ) : (
        // -------------------------------------------------------------------
        // LISTE DES CAMPAGNES (En cours · Brouillons · Terminées)
        // -------------------------------------------------------------------
        <>
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '16px',
              border: '1.5px solid #D9EAF4',
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
                Campagnes E-mail (façon Brevo)
              </div>
              <div style={{ fontSize: '12px', color: '#3989B7', marginTop: '2px' }}>
                Associez un <strong>nom de campagne</strong>, un ou plusieurs <strong>groupes de contacts</strong> et un <strong>parcours</strong> — chaque campagne a ses propres statistiques indépendantes.
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => void loadAll(true)}
                disabled={refreshing}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  border: '1px solid #C6DCEB',
                  backgroundColor: '#F4F9FC',
                  color: '#1B4565',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Actualiser
              </button>
              <button
                type="button"
                onClick={() => {
                  setCampModalFromParcours(false);
                  setShowCampChangeParcours(true);
                  setNewCampMode('single_email');
                  setShowAdHocPicker(true);
                  setNewCampAdHocContacts([]);
                  setShowCampManualBox(false);
                  setNewCampGroupIds([]);
                  setNewCampName('');
                  setNewCampManualText('');
                  setShowCreateCampModal(true);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 14px',
                  borderRadius: '10px',
                  border: '1px solid #39A9DC',
                  backgroundColor: '#EBF6FC',
                  color: '#1B4565',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Mail size={14} color="#39A9DC" /> Envoi unique (1 mail)
              </button>
              <button
                type="button"
                onClick={() => {
                  setCampModalFromParcours(false);
                  setShowCampChangeParcours(true);
                  setNewCampMode('parcours');
                  setShowAdHocPicker(false);
                  setNewCampAdHocContacts([]);
                  setShowCampManualBox(false);
                  setNewCampGroupIds([]);
                  setNewCampName('');
                  setNewCampManualText('');
                  setShowCreateCampModal(true);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 15px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#39A9DC',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Plus size={14} /> Nouvelle campagne
              </button>
            </div>
          </div>

          {/* Barre filtres En cours / Brouillons / Terminées */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'all', label: `Toutes (${campaigns.length})` },
                  { id: 'running', label: `En cours (${campaigns.filter((c) => c.status === 'running').length})` },
                  { id: 'draft', label: `Brouillons (${campaigns.filter((c) => !c.status || c.status === 'draft').length})` },
                  { id: 'completed', label: `Terminées (${campaigns.filter((c) => c.status === 'completed').length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCampStatusFilter(f.id)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '999px',
                    border: `1px solid ${campStatusFilter === f.id ? '#1B4565' : '#D9EAF4'}`,
                    backgroundColor: campStatusFilter === f.id ? '#1B4565' : '#FFFFFF',
                    color: campStatusFilter === f.id ? '#FFFFFF' : '#1B4565',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div style={{ position: 'relative' }}>
              <Search size={13} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={campSearch}
                onChange={(e) => setCampSearch(e.target.value)}
                placeholder="Rechercher une campagne…"
                style={{ height: '34px', padding: '0 10px 0 30px', borderRadius: '9px', border: '1px solid #C6DCEB', fontSize: '12px', width: '220px' }}
              />
            </div>
          </div>

          {/* Liste des cartes Campagnes */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filteredCampaigns.length === 0 ? (
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '16px',
                  border: '1px dashed #B4DDF0',
                  padding: '36px',
                  textAlign: 'center',
                  color: '#4E7694',
                  fontSize: '13px',
                }}
              >
                Aucune campagne dans cette vue. Cliquez sur <strong>« + Nouvelle campagne »</strong> pour créer par exemple <em>Vœux 2026</em> sur tous vos clients actifs !
              </div>
            ) : (
              filteredCampaigns.map((c) => {
                const status: CampaignStatus = c.status || 'draft';
                const parcours = parcoursById.get(c.parcoursId);
                const st = c.stats;
                const grpNames = (c.groupIds || []).map((id) => groupsById.get(id)?.name || id);

                return (
                  <div
                    key={c.id}
                    onClick={() => {
                      setReportTab('overview');
                      setSelectedCampaignId(c.id);
                    }}
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '16px',
                      border: '1.5px solid #D9EAF4',
                      padding: '16px 18px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '14px',
                      boxShadow: '0 2px 8px rgba(27, 69, 101, 0.04)',
                    }}
                  >
                    <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15.5px', fontWeight: 900, color: '#1B4565' }}>
                          {c.name}
                        </span>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 800,
                            padding: '2px 9px',
                            borderRadius: '999px',
                            backgroundColor:
                              status === 'completed' ? '#DCFCE7' : status === 'running' ? '#E6F4FB' : '#FEF3DF',
                            color: status === 'completed' ? '#047857' : status === 'running' ? '#1B4565' : '#9A4312',
                          }}
                        >
                          {status === 'completed' ? 'Terminée' : status === 'running' ? 'En cours' : 'Brouillon'}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#3989B7', marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        {c.directTemplateId ? (
                          <span>
                            ✉️ E-mail unique : <strong>#{c.directTemplateId}{templateById.get(c.directTemplateId)?.name ? ` · ${templateById.get(c.directTemplateId)!.name}` : ''}</strong>
                          </span>
                        ) : (
                          <span>Parcours : <strong>{parcours?.name || c.parcoursId}</strong></span>
                        )}
                        {grpNames.length > 0 && <span>· Groupes : <strong>{grpNames.join(', ')}</strong></span>}
                        {grpNames.length === 0 && (c.manualContacts?.length || 0) > 0 && (
                          <span>· Liste dédiée ({c.manualContacts!.length} contact{c.manualContacts!.length > 1 ? 's' : ''})</span>
                        )}
                        <span style={{ color: '#64748B' }}>· Créée le {formatDateFr(c.createdAt)}</span>
                      </div>
                    </div>

                    {/* Mini KPIs Brevo sur la carte */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <div style={{ textAlign: 'center', minWidth: '58px' }}>
                        <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
                          {st?.sent ?? 0}
                        </div>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748B' }}>Envoyés</div>
                      </div>
                      <div style={{ textAlign: 'center', minWidth: '58px' }}>
                        <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#3989B7' }}>
                          {st?.delivered ?? 0}
                        </div>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748B' }}>Reçus</div>
                      </div>
                      <div style={{ textAlign: 'center', minWidth: '58px' }}>
                        <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#047857' }}>
                          {st && st.sent > 0 ? pctStr(st.opened, st.delivered || st.sent) : '—'}
                        </div>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748B' }}>Ouverts</div>
                      </div>
                      <div style={{ textAlign: 'center', minWidth: '58px' }}>
                        <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#D66927' }}>
                          {st && st.sent > 0 ? pctStr(st.clicked, st.delivered || st.sent) : '—'}
                        </div>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748B' }}>Cliqués</div>
                      </div>
                      {st && st.unsubscribed > 0 && (
                        <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', backgroundColor: '#FEF2F2', color: '#B91C1C' }}>
                          ⚠️ {st.unsubscribed} désab.
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteCampaign(c.id);
                        }}
                        title="Supprimer la campagne"
                        style={{ border: 'none', background: 'transparent', color: '#94A3B8', cursor: 'pointer', padding: '4px' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* SECTION HISTORIQUE CAMPAGNES BREVO (Synchro live — Calendrier de l'Avent, Vœux, etc.) */}
          {brevoNativeCampaigns.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '0 2px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Globe size={16} color="#39A9DC" />
                  <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                    Historique Campagnes Brevo (synchro directe)
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 900,
                      padding: '2px 9px',
                      borderRadius: '999px',
                      backgroundColor: '#E6F4FB',
                      color: '#1B4565',
                    }}
                  >
                    {brevoNativeCampaigns.length}
                  </span>
                </div>
                <span style={{ fontSize: '11.5px', color: '#64748B' }}>
                  Cliquez sur une campagne Brevo pour ouvrir le rapport 5 onglets identique à Brevo
                </span>
              </div>

              {brevoNativeCampaigns
                .filter((bc) => {
                  const q = campSearch.trim().toLowerCase();
                  if (!q) return true;
                  return `${bc.name} ${bc.subject} #${bc.id}`.toLowerCase().includes(q);
                })
                .map((bc) => {
                  const s = bc.stats;
                  const denom = s.delivered > 0 ? s.delivered : s.sent;
                  const isSent = bc.status === 'sent';
                  return (
                    <div
                      key={`brevo-${bc.id}`}
                      onClick={() => {
                        setReportTab('overview');
                        setSelectedBrevoCampaignId(bc.id);
                      }}
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: '16px',
                        border: '1.5px solid #DCEBF5',
                        padding: '14px 18px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '14px',
                        boxShadow: '0 2px 8px rgba(27, 69, 101, 0.03)',
                      }}
                    >
                      <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                            {bc.name}
                          </span>
                          <span
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 800,
                              padding: '2px 9px',
                              borderRadius: '999px',
                              backgroundColor: isSent ? '#DCFCE7' : '#FEF3DF',
                              color: isSent ? '#047857' : '#9A4312',
                            }}
                          >
                            {isSent ? 'Envoyée · Brevo' : bc.status === 'draft' ? 'Brouillon · Brevo' : bc.status}
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#3989B7', marginTop: '3px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                          <span>#{bc.id}</span>
                          {bc.subject && <span>· {bc.subject}</span>}
                          {bc.sentDate && <span style={{ color: '#64748B' }}>· {formatDateTimeFr(bc.sentDate)}</span>}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                        <div style={{ textAlign: 'center', minWidth: '58px' }}>
                          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15.5px', fontWeight: 900, color: '#1B4565' }}>
                            {s.delivered}
                          </div>
                          <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748B' }}>
                            Délivrés{s.sent > 0 ? ` (${pctStr(s.delivered, s.sent)})` : ''}
                          </div>
                        </div>
                        <div style={{ textAlign: 'center', minWidth: '62px' }}>
                          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15.5px', fontWeight: 900, color: '#047857' }}>
                            {s.sent > 0 ? pctStr(s.uniqueViews, denom) : '—'}
                          </div>
                          <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748B' }}>
                            Ouvertures ({s.uniqueViews})
                          </div>
                        </div>
                        <div style={{ textAlign: 'center', minWidth: '62px' }}>
                          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15.5px', fontWeight: 900, color: '#D66927' }}>
                            {s.sent > 0 ? pctStr(s.uniqueClicks, denom) : '—'}
                          </div>
                          <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748B' }}>
                            Clics ({s.uniqueClicks})
                          </div>
                        </div>
                        {s.unsubscriptions > 0 && (
                          <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', backgroundColor: '#FEF2F2', color: '#B91C1C' }}>
                            ⚠️ {s.unsubscriptions} désab.
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </>
      )}

      {/* Modale Nouvelle Campagne / Envoi unique 1 mail (avec liste dédiée sans polluer les groupes) */}
      {showCreateCampModal && (() => {
        const isSingle = newCampMode === 'single_email';
        const chosenParcours = parcoursById.get(newCampParcoursId);
        const readyStepsCount = chosenParcours ? chosenParcours.steps.filter((s) => s.active && s.templateId).length : 0;
        const chosenTplId = Number(newCampTemplateId);
        const chosenTpl = Number.isFinite(chosenTplId) && chosenTplId > 0 ? templateById.get(chosenTplId) : undefined;
        const hasContentReady = isSingle ? Boolean(chosenTplId > 0) : Boolean(newCampParcoursId);
        const canSubmit = Boolean((newCampName.trim() || (isSingle && chosenTpl)) && hasContentReady && newCampPreview.eligible > 0);

        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.56)',
              backdropFilter: 'blur(3px)',
              zIndex: 9990,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
            onClick={() => setShowCreateCampModal(false)}
          >
            <form
              onSubmit={handleCreateCampaign}
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '20px',
                width: '100%',
                maxWidth: '720px',
                maxHeight: '92vh',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: '0 28px 70px rgba(27, 69, 101, 0.32)',
              }}
            >
              {/* En-tête dégradé Groupe Facility */}
              <div
                style={{
                  background: 'linear-gradient(135deg, #1B4565 0%, #3989B7 100%)',
                  padding: '18px 22px',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '18px', fontWeight: 900 }}>
                    {campModalFromParcours
                      ? 'Lancer ce parcours sur un groupe'
                      : isSingle
                        ? 'Envoi unique — 1 seul e-mail (sans parcours)'
                        : 'Créer une nouvelle campagne'}
                  </div>
                  {!campModalFromParcours && (
                    <div style={{ display: 'inline-flex', backgroundColor: 'rgba(15,23,42,0.24)', padding: '3px', borderRadius: '10px', gap: '4px', width: 'fit-content' }}>
                      <button
                        type="button"
                        onClick={() => setNewCampMode('single_email')}
                        style={{
                          padding: '5px 11px',
                          borderRadius: '7px',
                          border: 'none',
                          backgroundColor: isSingle ? '#FFFFFF' : 'transparent',
                          color: isSingle ? '#1B4565' : 'rgba(255,255,255,0.9)',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        ✉️ 1 seul e-mail (sans parcours)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewCampMode('parcours')}
                        style={{
                          padding: '5px 11px',
                          borderRadius: '7px',
                          border: 'none',
                          backgroundColor: !isSingle ? '#FFFFFF' : 'transparent',
                          color: !isSingle ? '#1B4565' : 'rgba(255,255,255,0.9)',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        🔁 Parcours multi-étapes
                      </button>
                    </div>
                  )}
                  {campModalFromParcours && chosenParcours && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          padding: '3px 10px',
                          borderRadius: '999px',
                          backgroundColor: 'rgba(255,255,255,0.18)',
                          color: '#FFFFFF',
                        }}
                      >
                        <Mail size={12} /> {chosenParcours.name} · {readyStepsCount}/{chosenParcours.steps.length} mail{chosenParcours.steps.length > 1 ? 's' : ''} prêt{readyStepsCount > 1 ? 's' : ''}
                      </span>
                      {!showCampChangeParcours && (
                        <button
                          type="button"
                          onClick={() => setShowCampChangeParcours(true)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: '#F7AC37',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            textDecoration: 'underline',
                            padding: 0,
                          }}
                        >
                          Changer de parcours
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateCampModal(false)}
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '999px',
                    border: 'none',
                    backgroundColor: 'rgba(255,255,255,0.16)',
                    color: '#FFFFFF',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Corps défilant */}
              <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* En mode 1 seul e-mail : choix direct du template Brevo + Aperçu */}
                {isSingle && (
                  <div style={{ backgroundColor: '#F4F9FC', border: '1px solid #B4DDF0', borderRadius: '14px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <label style={{ fontFamily: "'Ruda', sans-serif", fontSize: '13px', fontWeight: 900, color: '#1B4565' }}>
                      ✉️ Template e-mail Brevo à envoyer *
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ flex: '1 1 260px' }}>
                        <FacilitySelect
                          value={newCampTemplateId}
                          options={templateSelectOptions.length > 0 ? templateSelectOptions : [{ value: '', label: 'Aucun template actif Brevo' }]}
                          onChange={(val) => {
                            setNewCampTemplateId(val);
                            const t = templateById.get(Number(val));
                            if (t && !newCampName.trim()) {
                              setNewCampName(t.name);
                            }
                          }}
                          searchable
                          icon={<Mail size={13} color="#39A9DC" />}
                          placeholder="Choisir un template Brevo…"
                          minWidth="100%"
                        />
                      </div>
                      {chosenTplId > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewContextLabel('Aperçu avant envoi unique');
                            setPreviewTemplateId(chosenTplId);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            height: '36px',
                            padding: '0 13px',
                            borderRadius: '10px',
                            border: '1px solid #39A9DC',
                            backgroundColor: '#FFFFFF',
                            color: '#1B4565',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <Eye size={13} color="#39A9DC" /> Agrandir
                        </button>
                      )}
                    </div>
                    {chosenTplId > 0 && (
                      <BrevoEmailThumbnail
                        templateId={chosenTplId}
                        variant="card"
                        onClick={() => {
                          setPreviewContextLabel('Aperçu avant envoi unique');
                          setPreviewTemplateId(chosenTplId);
                        }}
                      />
                    )}
                  </div>
                )}

                {/* ÉTAPE 1 : CHOIX DIRECT DU OU DES GROUPES (Cartes visuelles cliquables) */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
                    <label style={{ fontFamily: "'Ruda', sans-serif", fontSize: '13.5px', fontWeight: 900, color: '#1B4565' }}>
                      1. À qui envoyer ? (groupe(s) existant(s) et/ou liste dédiée à ce seul mail) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAdHocPicker((v) => !v)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '5px 10px',
                        borderRadius: '999px',
                        border: `1px solid ${showAdHocPicker || newCampAdHocContacts.length > 0 ? '#39A9DC' : '#C6DCEB'}`,
                        backgroundColor: showAdHocPicker || newCampAdHocContacts.length > 0 ? '#EBF6FC' : '#FFFFFF',
                        color: '#1B4565',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <UserPlus size={12} color="#39A9DC" />
                      {newCampAdHocContacts.length > 0
                        ? `Liste ponctuelle (${newCampAdHocContacts.length} contact${newCampAdHocContacts.length > 1 ? 's' : ''})`
                        : showAdHocPicker
                          ? 'Masquer la liste ponctuelle'
                          : '+ Créer une liste uniquement pour ce mail'}
                    </button>
                  </div>

                  {showAdHocPicker && (
                    <div style={{ marginBottom: '12px' }}>
                      <div style={{ fontSize: '11.5px', color: '#3989B7', marginBottom: '6px', fontWeight: 700 }}>
                        ✨ Sélection réservée uniquement à cet envoi (ne crée aucun groupe permanent dans « Groupes & Clients Live ») :
                      </div>
                      <BrevoContactImporter
                        mode="staging"
                        liveClients={liveClientsMembers}
                        onStagedChange={setNewCampAdHocContacts}
                        onNotify={onNotify}
                      />
                    </div>
                  )}

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                      gap: '10px',
                      maxHeight: '220px',
                      overflowY: 'auto',
                      padding: '2px',
                    }}
                  >
                    {groups.map((grp) => {
                      const checked = newCampGroupIds.includes(grp.id);
                      const isDynamic = grp.kind === 'dynamic_clients';
                      const unsubInGrp = (grp.members || []).filter((m) => Boolean(unsubscribedMap[m.email])).length;
                      const eligibleInGrp = Math.max(0, (grp.members || []).length - unsubInGrp);

                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => {
                            setNewCampGroupIds((prev) =>
                              prev.includes(grp.id) ? prev.filter((id) => id !== grp.id) : [...prev, grp.id]
                            );
                          }}
                          style={{
                            textAlign: 'left',
                            padding: '12px 13px',
                            borderRadius: '14px',
                            border: checked ? '2px solid #39A9DC' : '1.5px solid #DCEBF5',
                            backgroundColor: checked ? '#EBF6FC' : '#FFFFFF',
                            boxShadow: checked ? '0 6px 16px rgba(57, 169, 220, 0.16)' : '0 1px 4px rgba(27, 69, 101, 0.04)',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', width: '100%' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                              <div
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '9px',
                                  backgroundColor: checked ? '#39A9DC' : isDynamic ? '#E6F4FB' : '#F4F9FC',
                                  color: checked ? '#FFFFFF' : '#3989B7',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {isDynamic ? <Building2 size={15} /> : <Users size={15} />}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '13px', fontWeight: 900, color: '#1B4565', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {grp.name}
                                </div>
                                {isDynamic ? (
                                  <span style={{ fontSize: '10px', fontWeight: 800, color: '#047857' }}>
                                    Live Monday · Zéro import
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '10px', fontWeight: 600, color: '#64748B' }}>
                                    Groupe personnalisé
                                  </span>
                                )}
                              </div>
                            </div>
                            <span
                              style={{
                                width: '20px',
                                height: '20px',
                                borderRadius: '999px',
                                border: checked ? 'none' : '1.5px solid #B4DDF0',
                                backgroundColor: checked ? '#39A9DC' : '#FFFFFF',
                                color: '#FFFFFF',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {checked && <Check size={12} strokeWidth={3} />}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 900,
                                padding: '2px 8px',
                                borderRadius: '999px',
                                backgroundColor: checked ? '#FFFFFF' : '#F4F9FC',
                                color: '#1B4565',
                              }}
                            >
                              {eligibleInGrp} contact{eligibleInGrp > 1 ? 's' : ''} éligible{eligibleInGrp > 1 ? 's' : ''}
                            </span>
                            {unsubInGrp > 0 && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  backgroundColor: '#FEF2F2',
                                  color: '#B91C1C',
                                }}
                              >
                                🔒 {unsubInGrp} désab. exclu{unsubInGrp > 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* ÉTAPE 2 : NOM DE LA CAMPAGNE (+ sélecteur de parcours si besoin) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontFamily: "'Ruda', sans-serif", fontSize: '13px', fontWeight: 900, color: '#1B4565', marginBottom: '5px' }}>
                      2. Nom de la campagne *
                    </label>
                    <input
                      type="text"
                      value={newCampName}
                      onChange={(e) => setNewCampName(e.target.value)}
                      placeholder="Ex : Vœux 2027 — Clients actifs, Pharmacie Sud-Loire…"
                      style={{
                        width: '100%',
                        height: '40px',
                        padding: '0 13px',
                        borderRadius: '11px',
                        border: '1.5px solid #C6DCEB',
                        fontSize: '13px',
                        color: '#1B4565',
                        fontWeight: 700,
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  {!isSingle && (!campModalFromParcours || showCampChangeParcours) && (
                    <div>
                      <label style={{ display: 'block', fontFamily: "'Ruda', sans-serif", fontSize: '13px', fontWeight: 900, color: '#1B4565', marginBottom: '5px' }}>
                        3. Parcours à envoyer *
                      </label>
                      <FacilitySelect
                        value={newCampParcoursId}
                        options={parcoursSelectOptions}
                        onChange={(v) => setNewCampParcoursId(v)}
                        searchable
                        icon={<Mail size={13} color="#39A9DC" />}
                        placeholder="Choisir un parcours…"
                        minWidth="100%"
                      />
                    </div>
                  )}
                </div>

                {/* Ajout manuel ponctuel repliable (épuré par défaut) */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowCampManualBox((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      border: 'none',
                      background: 'transparent',
                      color: '#3989B7',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    <UserPlus size={13} />
                    {showCampManualBox
                      ? 'Masquer l’ajout manuel ponctuel'
                      : '+ Ajouter des adresses manuellement (optionnel)'}
                  </button>
                  {showCampManualBox && (
                    <textarea
                      rows={3}
                      value={newCampManualText}
                      onChange={(e) => setNewCampManualText(e.target.value)}
                      placeholder="Ex : M. Durand ; Client ABC ; durand@client.fr (1 par ligne, dédoublonné automatiquement)"
                      style={{
                        marginTop: '6px',
                        width: '100%',
                        padding: '9px 11px',
                        borderRadius: '10px',
                        border: '1px solid #C6DCEB',
                        fontSize: '12px',
                        fontFamily: 'inherit',
                        boxSizing: 'border-box',
                      }}
                    />
                  )}
                </div>
              </div>

              {/* Pied de modale récapitulatif & action */}
              <div
                style={{
                  padding: '14px 22px',
                  backgroundColor: '#F4F9FC',
                  borderTop: '1px solid #DCEBF5',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <div style={{ fontSize: '12px', color: '#1B4565', display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                  {newCampPreview.eligible > 0 ? (
                    <span style={{ fontWeight: 900, color: '#047857' }}>
                      🎯 {newCampPreview.eligible} destinataire{newCampPreview.eligible > 1 ? 's' : ''} éligible{newCampPreview.eligible > 1 ? 's' : ''}
                    </span>
                  ) : (
                    <span style={{ fontWeight: 700, color: '#64748B' }}>
                      Sélectionnez au moins 1 groupe ci-dessus
                    </span>
                  )}
                  {newCampPreview.duplicatesRemoved > 0 && (
                    <span style={{ color: '#3989B7', fontWeight: 700 }}>
                      · {newCampPreview.duplicatesRemoved} doublon{newCampPreview.duplicatesRemoved > 1 ? 's' : ''} fusionné{newCampPreview.duplicatesRemoved > 1 ? 's' : ''}
                    </span>
                  )}
                  {newCampPreview.unsubCount > 0 && (
                    <span style={{ color: '#B91C1C', fontWeight: 800 }}>
                      · 🔒 {newCampPreview.unsubCount} désabonné{newCampPreview.unsubCount > 1 ? 's' : ''} exclu{newCampPreview.unsubCount > 1 ? 's' : ''}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowCreateCampModal(false)}
                    style={{
                      padding: '9px 14px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      color: '#475569',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={savingCamp || !canSubmit}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '9px 18px',
                      borderRadius: '10px',
                      border: 'none',
                      backgroundColor: canSubmit ? '#059669' : '#CBD5E1',
                      color: '#FFFFFF',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: savingCamp || !canSubmit ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <Play size={12} fill="#FFFFFF" />
                    {savingCamp ? 'Création…' : 'Créer & Préparer l’envoi'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Modale Aperçu HTML Brevo (Ordinateur / Mobile) */}
      <BrevoEmailPreviewModal
        templateId={previewTemplateId}
        contextLabel={previewContextLabel}
        onClose={() => {
          setPreviewTemplateId(null);
          setPreviewContextLabel(undefined);
        }}
      />
    </div>
  );
}
