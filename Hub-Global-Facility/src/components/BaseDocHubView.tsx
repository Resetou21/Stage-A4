import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FilePlus2,
  FileText,
  Globe,
  History,
  Info,
  Languages,
  Loader2,
  Mail,
  Printer,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import FacilitySelect from './FacilitySelect';
import {
  BASE_DOC_BOARD_URL,
  BASE_DOC_DIRECTORY_BOARD_URL,
  BaseDocumentItem,
  DIFFUSION_SERVICES,
  DOC_SERVICES,
  DOC_TYPES,
  DiffusionServiceDirectoryRow,
  DocServiceCode,
  DocTypeCode,
  TRANSLATION_LANGS,
  TranslationLangOption,
  archiveBaseDocument,
  computeNextDocNumber,
  computeNextIndice,
  createBaseDocument,
  exportBaseDocCsv,
  extractPdfTextFromUrlOrFile,
  fetchBaseDocumentaireData,
  formatDocFullName,
  formatDocReference,
  formatFrDate,
  generateTranslatedPdfFile,
  getDocServiceMeta,
  getDocTypeMeta,
  getTodayIso,
  openPrintableTranslatedSheet,
  parseEmailsList,
  sanitizeFileName,
  translateDocumentText,
  updateDiffusionServiceContacts,
  updateExistingBaseDocument,
  uploadDocumentTranslationPdf,
} from '../services/baseDocService';
import { fetchMondayUsers } from '../services/inboxService';
import { prettifyMondayUserName } from '../services/planActionService';
import {
  VisualPdfTranslateResult,
  translatePdfVisuallyInPlace,
} from '../services/pdfVisualTranslator';

interface MondayEmailContact {
  id: string;
  name: string;
  email: string;
}

type MailDeliveryMode = 'normal' | 'silent';

const CHIP_AVATAR_PALETTE = ['#0B2D48', '#0077B6', '#0F766E', '#7E22CE', '#C2410C', '#1D4ED8', '#047857', '#B45309'];

function getChipAvatarColor(label: string): string {
  let hash = 0;
  const s = label || 'A';
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 997;
  return CHIP_AVATAR_PALETTE[hash % CHIP_AVATAR_PALETTE.length];
}

function getChipInitials(label: string): string {
  const parts = (label || '?').replace(/@.*/, '').trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] || '?').slice(0, 2).toUpperCase();
}

function RecipientChipsPicker({
  emails,
  mondayUsers,
  onAddEmail,
  onRemoveEmail,
  accentColor = '#39A9DC',
  placeholder = '+ Ajouter…',
}: {
  emails: string[];
  mondayUsers: MondayEmailContact[];
  onAddEmail: (email: string, name?: string) => void;
  onRemoveEmail: (email: string) => void;
  accentColor?: string;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const userByEmail = useMemo(() => {
    const map = new Map<string, MondayEmailContact>();
    mondayUsers.forEach((u) => map.set(u.email.toLowerCase(), u));
    return map;
  }, [mondayUsers]);

  const selectedSet = useMemo(() => new Set(emails.map((e) => e.toLowerCase())), [emails]);

  const availableUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mondayUsers.filter((u) => {
      if (selectedSet.has(u.email.toLowerCase())) return false;
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  }, [mondayUsers, selectedSet, query]);

  const typedClean = query.trim().toLowerCase();
  const canAddCustomEmail =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedClean) && !selectedSet.has(typedClean);

  const handleSelectUser = (u: MondayEmailContact) => {
    onAddEmail(u.email, u.name);
    setQuery('');
  };

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <div
        onClick={() => setOpen(true)}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '6px',
          padding: '6px 10px',
          borderRadius: '10px',
          border: `1.5px solid ${open ? accentColor : '#CBD5E1'}`,
          backgroundColor: '#FFFFFF',
          minHeight: '40px',
          cursor: 'text',
          transition: 'border-color 0.15s ease',
        }}
      >
        {emails.map((em) => {
          const low = em.toLowerCase();
          const matched = userByEmail.get(low);
          const displayLabel = matched ? matched.name : em;
          const avatarBg = getChipAvatarColor(displayLabel);
          return (
            <span
              key={low}
              title={em}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '3px 9px 3px 4px',
                borderRadius: '999px',
                backgroundColor: '#EBF6FC',
                border: '1px solid #BAE6FD',
                color: '#0B2D48',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              <span
                style={{
                  width: '20px',
                  height: '20px',
                  borderRadius: '50%',
                  backgroundColor: avatarBg,
                  color: '#FFFFFF',
                  fontSize: '9.5px',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {getChipInitials(displayLabel)}
              </span>
              <span>{displayLabel}</span>
              <button
                type="button"
                title={`Retirer ${displayLabel}`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onRemoveEmail(low);
                }}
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
                <X size={13} />
              </button>
            </span>
          );
        })}

        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.trim()) {
              e.preventDefault();
              if (availableUsers.length > 0 && !canAddCustomEmail) {
                handleSelectUser(availableUsers[0]);
              } else if (canAddCustomEmail) {
                onAddEmail(typedClean);
                setQuery('');
              }
            } else if (e.key === 'Backspace' && !query && emails.length > 0) {
              onRemoveEmail(emails[emails.length - 1]);
            }
          }}
          placeholder={emails.length > 0 ? placeholder : 'Choisir un collaborateur Monday ou saisir un e-mail…'}
          style={{
            flex: '1 1 130px',
            minWidth: '110px',
            border: 'none',
            outline: 'none',
            fontSize: '12.5px',
            color: '#0B2D48',
            backgroundColor: 'transparent',
            padding: '2px 0',
          }}
        />
      </div>

      {open && (
        <div
          style={{
            marginTop: '4px',
            borderRadius: '11px',
            border: `1px solid ${accentColor}`,
            backgroundColor: '#FFFFFF',
            boxShadow: '0 10px 26px rgba(11, 45, 72, 0.14)',
            maxHeight: '195px',
            overflowY: 'auto',
            padding: '5px',
            zIndex: 30,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 8px 6px', fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>
            <span>Collaborateurs Monday ({availableUsers.length})</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{ border: 'none', background: 'transparent', color: accentColor, fontWeight: 800, fontSize: '11px', cursor: 'pointer', padding: 0 }}
            >
              Fermer
            </button>
          </div>
          {availableUsers.length === 0 && !canAddCustomEmail ? (
            <div style={{ padding: '10px 8px', fontSize: '11.5px', color: '#94A3B8', textAlign: 'center' }}>
              {query.trim()
                ? 'Aucun compte Monday trouvé — tapez une adresse e-mail complète + Entrée.'
                : 'Tous les collaborateurs Monday sont déjà sélectionnés.'}
            </div>
          ) : (
            availableUsers.slice(0, 18).map((u) => (
              <button
                key={u.email}
                type="button"
                onClick={() => handleSelectUser(u)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 700, color: '#0B2D48', minWidth: 0 }}>
                  <span
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      backgroundColor: getChipAvatarColor(u.name),
                      color: '#FFFFFF',
                      fontSize: '10px',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {getChipInitials(u.name)}
                  </span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name}</span>
                </span>
                <span style={{ fontSize: '11px', color: '#64748B', flexShrink: 0 }}>{u.email}</span>
              </button>
            ))
          )}
          {canAddCustomEmail && (
            <button
              type="button"
              onClick={() => {
                onAddEmail(typedClean);
                setQuery('');
              }}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '7px 9px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#F0F9FF',
                color: '#0369A1',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                marginTop: '3px',
              }}
            >
              + Ajouter « {typedClean} » (e-mail externe)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface BaseDocHubViewProps {
  monday: any;
  userName?: string;
  userEmail?: string;
  isAdmin?: boolean;
  isViewerAccount?: boolean;
}

type LibraryTab = 'all' | 'mine' | 'recipient' | 'directory';

export default function BaseDocHubView({
  monday,
  userName = '',
  userEmail = '',
  isAdmin = false,
  isViewerAccount = false,
}: BaseDocHubViewProps) {
  const [documents, setDocuments] = useState<BaseDocumentItem[]>([]);
  const [directory, setDirectory] = useState<DiffusionServiceDirectoryRow[]>([]);
  const [mondayUsers, setMondayUsers] = useState<MondayEmailContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Onglets & filtres bibliothèque
  const [activeTab, setActiveTab] = useState<LibraryTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [filterService, setFilterService] = useState<string>('ALL');
  const [manualRecipientService, setManualRecipientService] = useState<string>('');

  // Modal Création (8 étapes)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createDate, setCreateDate] = useState(getTodayIso());
  const createIndice = 'A';
  const [createType, setCreateType] = useState<DocTypeCode>('PR');
  const [infoTooltipType, setInfoTooltipType] = useState<DocTypeCode | null>(null);
  const [createService, setCreateService] = useState<DocServiceCode>('QUA');
  const [createTitre, setCreateTitre] = useState('');
  const [createPdfFile, setCreatePdfFile] = useState<File | null>(null);
  const [createTargetServices, setCreateTargetServices] = useState<string[]>(['QSE']);
  const [createSelectedMondayEmails, setCreateSelectedMondayEmails] = useState<string[]>([]);
  const [createExcludedEmails, setCreateExcludedEmails] = useState<string[]>([]);
  const [createMailMode, setCreateMailMode] = useState<MailDeliveryMode>('normal');
  const [createTranslateLangs, setCreateTranslateLangs] = useState<Array<TranslationLangOption['code']>>([]);
  const [createSubmitStatus, setCreateSubmitStatus] = useState<string>('');
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Modal Modification (révision)
  const [showEditModal, setShowEditModal] = useState(false);
  const [editChoosingDoc, setEditChoosingDoc] = useState(false);
  const [editDocSearch, setEditDocSearch] = useState('');
  const [selectedEditDocId, setSelectedEditDocId] = useState<string>('');
  const [editDate, setEditDate] = useState(getTodayIso());
  const [editIndice, setEditIndice] = useState('B');
  const [editChangeSummary, setEditChangeSummary] = useState('');
  const [editPdfFile, setEditPdfFile] = useState<File | null>(null);
  const [editTargetServices, setEditTargetServices] = useState<string[]>([]);
  const [editSelectedMondayEmails, setEditSelectedMondayEmails] = useState<string[]>([]);
  const [editExcludedEmails, setEditExcludedEmails] = useState<string[]>([]);
  const [editMailMode, setEditMailMode] = useState<MailDeliveryMode>('normal');
  const [editTranslateLangs, setEditTranslateLangs] = useState<Array<TranslationLangOption['code']>>([]);
  const [editSubmitStatus, setEditSubmitStatus] = useState<string>('');
  const [submittingEdit, setSubmittingEdit] = useState(false);

  // Modal Détail / Historique / Traductions (Section 10)
  const [detailDocId, setDetailDocId] = useState<string | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<'history' | 'translations'>('history');
  const [transMode, setTransMode] = useState<'visual' | 'text' | 'upload'>('visual');
  const [transLang, setTransLang] = useState<TranslationLangOption['code']>('en');
  const [transUploadFile, setTransUploadFile] = useState<File | null>(null);
  const [uploadingTrans, setUploadingTrans] = useState(false);
  const [visualTranslating, setVisualTranslating] = useState(false);
  const [visualProgress, setVisualProgress] = useState<{ label: string; pct: number } | null>(null);
  const [visualResult, setVisualResult] = useState<VisualPdfTranslateResult | null>(null);
  const [savingVisualPdf, setSavingVisualPdf] = useState(false);
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [extractPdfInfo, setExtractPdfInfo] = useState<string>('');
  const [transSourceText, setTransSourceText] = useState('');
  const [transResultTitle, setTransResultTitle] = useState('');
  const [transResultText, setTransResultText] = useState('');
  const [translating, setTranslating] = useState(false);
  const [savingGeneratedPdf, setSavingGeneratedPdf] = useState(false);
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);
  const [archivingDocId, setArchivingDocId] = useState<string | null>(null);

  // Édition Annuaire Services
  const [editingDirId, setEditingDirId] = useState<string | null>(null);
  const [dirEmailsDraft, setDirEmailsDraft] = useState('');
  const [dirContactsDraft, setDirContactsDraft] = useState('');
  const [savingDir, setSavingDir] = useState(false);

  const createFileInputRef = useRef<HTMLInputElement | null>(null);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);
  const transFileInputRef = useRef<HTMLInputElement | null>(null);
  const transLocalPdfExtractRef = useRef<HTMLInputElement | null>(null);
  const transLocalVisualPdfRef = useRef<HTMLInputElement | null>(null);

  const clearVisualPreview = useCallback(() => {
    setVisualResult((prev) => {
      if (prev?.previewUrl) {
        try {
          URL.revokeObjectURL(prev.previewUrl);
        } catch {
          // ignore
        }
      }
      return null;
    });
    setVisualProgress(null);
  }, []);

  useEffect(() => {
    return () => {
      if (visualResult?.previewUrl) {
        try {
          URL.revokeObjectURL(visualResult.previewUrl);
        } catch {
          // ignore
        }
      }
    };
  }, [visualResult]);

  const notify = useCallback((type: 'ok' | 'warn' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 6500);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, rawUsers] = await Promise.all([
        fetchBaseDocumentaireData(monday),
        fetchMondayUsers(monday).catch(() => []),
      ]);
      setDocuments(res.documents);
      setDirectory(res.directory);

      const seen = new Set<string>();
      const cleanUsers: MondayEmailContact[] = [];
      for (const u of rawUsers || []) {
        const email = String(u?.email || '').trim().toLowerCase();
        if (!email || !email.includes('@') || email.startsWith('contact@') || email.includes('ai-agent+')) continue;
        if (seen.has(email)) continue;
        seen.add(email);
        cleanUsers.push({
          id: String(u.id),
          name: prettifyMondayUserName(String(u.name || '').trim(), email) || email,
          email,
        });
      }
      cleanUsers.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      setMondayUsers(cleanUsers);
    } catch (err: any) {
      setError(err?.message || 'Impossible de charger la Base Documentaire.');
    } finally {
      setLoading(false);
    }
  }, [monday]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Services auxquels l'utilisateur connecté appartient (détecté via son e-mail exact ou nom complet)
  const myDiffusionServices = useMemo(() => {
    const emailNorm = (userEmail || '').trim().toLowerCase();
    const nameNorm = (userName || '').trim().toLowerCase();
    const matched: string[] = [];
    for (const row of directory) {
      const hasEmail = Boolean(emailNorm && row.emails.includes(emailNorm));
      const hasFullName = Boolean(
        nameNorm.length >= 5 &&
          row.contactsLabel
            .split(/[,;\n]+/)
            .some((part) => part.trim().toLowerCase() === nameNorm)
      );
      if (hasEmail || hasFullName) {
        matched.push(row.serviceName);
      }
    }
    return matched;
  }, [directory, userEmail, userName]);

  const effectiveRecipientServices = useMemo(() => {
    if (manualRecipientService) return [manualRecipientService];
    return myDiffusionServices;
  }, [manualRecipientService, myDiffusionServices]);

  // Compteurs KPI & onglets
  const myCreatedDocs = useMemo(() => {
    const emailNorm = (userEmail || '').trim().toLowerCase();
    const nameNorm = (userName || '').trim().toLowerCase();
    return documents.filter((d) => {
      if (emailNorm && d.emailCreateur && d.emailCreateur === emailNorm) return true;
      if (nameNorm && d.creePar && d.creePar.toLowerCase().includes(nameNorm)) return true;
      return false;
    });
  }, [documents, userEmail, userName]);

  const myRecipientDocs = useMemo(() => {
    if (effectiveRecipientServices.length === 0) return [];
    const set = new Set(effectiveRecipientServices.map((s) => s.toLowerCase()));
    return documents.filter((d) => d.servicesDestinataires.some((s) => set.has(s.toLowerCase())));
  }, [documents, effectiveRecipientServices]);

  const totalTranslationsCount = useMemo(
    () => documents.reduce((acc, d) => acc + d.translationFiles.length, 0),
    [documents]
  );

  // Documents affichés selon onglet + filtres
  const displayedDocs = useMemo(() => {
    const base =
      activeTab === 'mine'
        ? myCreatedDocs
        : activeTab === 'recipient'
          ? myRecipientDocs
          : documents;

    const q = searchQuery.trim().toLowerCase();
    return base.filter((d) => {
      if (filterType !== 'ALL' && d.typeCode !== filterType) return false;
      if (filterService !== 'ALL' && d.serviceCode !== filterService) return false;
      if (q) {
        const hay = [
          d.fullName,
          d.reference,
          d.titre,
          d.typeCode,
          getDocTypeMeta(d.typeCode).label,
          d.serviceCode,
          getDocServiceMeta(d.serviceCode).label,
          d.creePar,
          d.indice,
          d.modificationApportee,
          d.servicesDestinataires.join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeTab, documents, myCreatedDocs, myRecipientDocs, filterType, filterService, searchQuery]);

  // Calcul auto du prochain numéro & aperçu renommage pour la création
  const nextAutoNumber = useMemo(
    () => computeNextDocNumber(documents, createType, createService),
    [documents, createType, createService]
  );
  const previewReference = useMemo(
    () => formatDocReference(createType, createService, nextAutoNumber),
    [createType, createService, nextAutoNumber]
  );
  const previewFullName = useMemo(
    () => formatDocFullName(createType, createService, nextAutoNumber, createTitre),
    [createType, createService, nextAutoNumber, createTitre]
  );

  const resolveRecipientEmailsForServices = useCallback(
    (
      selectedServices: string[],
      extraEmails: string[] = [],
      excludedEmails: string[] = []
    ): string[] => {
      const excluded = new Set(excludedEmails.map((e) => e.trim().toLowerCase()));
      const set = new Set<string>();
      const wanted = new Set(selectedServices.map((s) => s.toLowerCase()));
      for (const row of directory) {
        if (wanted.has(row.serviceName.toLowerCase())) {
          row.emails.forEach((e) => {
            const low = e.trim().toLowerCase();
            if (low.includes('@') && !excluded.has(low)) set.add(low);
          });
        }
      }
      extraEmails.forEach((e) => {
        const c = e.trim().toLowerCase();
        if (c.includes('@') && !excluded.has(c)) set.add(c);
      });
      return Array.from(set);
    },
    [directory]
  );

  const normalizedSelfEmail = (userEmail || '').trim().toLowerCase();

  const createRecipientEmails = useMemo(() => {
    if (createMailMode === 'silent') return [];
    return resolveRecipientEmailsForServices(
      createTargetServices,
      createSelectedMondayEmails,
      createExcludedEmails
    );
  }, [
    createMailMode,
    resolveRecipientEmailsForServices,
    createTargetServices,
    createSelectedMondayEmails,
    createExcludedEmails,
  ]);

  const selectedEditDoc = useMemo(
    () => documents.find((d) => d.id === selectedEditDocId) || null,
    [documents, selectedEditDocId]
  );

  const editRecipientEmails = useMemo(() => {
    if (editMailMode === 'silent') return [];
    return resolveRecipientEmailsForServices(
      editTargetServices,
      editSelectedMondayEmails,
      editExcludedEmails
    );
  }, [
    editMailMode,
    resolveRecipientEmailsForServices,
    editTargetServices,
    editSelectedMondayEmails,
    editExcludedEmails,
  ]);

  const handleToggleServiceWithExclusions = (
    currentServices: string[],
    setServices: React.Dispatch<React.SetStateAction<string[]>>,
    setExcluded: React.Dispatch<React.SetStateAction<string[]>>,
    serviceName: string
  ) => {
    const isRemoving = currentServices.includes(serviceName);
    setServices(
      isRemoving
        ? currentServices.filter((s) => s !== serviceName)
        : [...currentServices, serviceName]
    );
    if (!isRemoving) {
      const row = directory.find((r) => r.serviceName.toLowerCase() === serviceName.toLowerCase());
      if (row) {
        const rowSet = new Set(row.emails.map((e) => e.toLowerCase()));
        setExcluded((prev) => prev.filter((e) => !rowSet.has(e.toLowerCase())));
      }
    }
  };

  const handleAddDirectoryEmail = (email: string, name?: string) => {
    const cleanEm = email.trim().toLowerCase();
    if (!cleanEm) return;
    const currentEmails = parseEmailsList(dirEmailsDraft);
    if (!currentEmails.includes(cleanEm)) {
      setDirEmailsDraft([...currentEmails, cleanEm].join('\n'));
    }
    if (name) {
      const currentNames = dirContactsDraft
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!currentNames.some((n) => n.toLowerCase() === name.toLowerCase())) {
        setDirContactsDraft([...currentNames, name].join(', '));
      }
    }
  };

  const handleRemoveDirectoryEmail = (email: string) => {
    const cleanEm = email.trim().toLowerCase();
    const matched = mondayUsers.find((u) => u.email.toLowerCase() === cleanEm);
    const nextEmails = parseEmailsList(dirEmailsDraft).filter((e) => e !== cleanEm);
    setDirEmailsDraft(nextEmails.join('\n'));
    if (matched) {
      const nextNames = dirContactsDraft
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter((n) => n && n.toLowerCase() !== matched.name.toLowerCase());
      setDirContactsDraft(nextNames.join(', '));
    }
  };

  const detailDoc = useMemo(
    () => (detailDocId ? documents.find((d) => d.id === detailDocId) || null : null),
    [documents, detailDocId]
  );

  // Ouvrir Création réinitialisée
  const openCreateModal = () => {
    setCreateDate(getTodayIso());
    setCreateType('PR');
    setInfoTooltipType(null);
    setCreateService('QUA');
    setCreateTitre('');
    setCreatePdfFile(null);
    setCreateTargetServices(['QSE']);
    setCreateSelectedMondayEmails([]);
    setCreateExcludedEmails([]);
    setCreateMailMode('normal');
    setCreateTranslateLangs([]);
    setCreateSubmitStatus('');
    setShowCreateModal(true);
  };

  const handleSelectCreateService = (code: DocServiceCode) => {
    setCreateService(code);
    const meta = getDocServiceMeta(code);
    if (meta.defaultDiffusion.length > 0) {
      setCreateTargetServices(meta.defaultDiffusion);
      setCreateExcludedEmails([]);
    }
  };

  const handleRemoveEmailAndSyncServices = (
    emailToRemove: string,
    targetServices: string[],
    setTargetServices: React.Dispatch<React.SetStateAction<string[]>>,
    setSelectedEmails: React.Dispatch<React.SetStateAction<string[]>>,
    currentExcluded: string[],
    setExcludedEmails: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    const low = emailToRemove.toLowerCase();
    setSelectedEmails((prev) => prev.filter((x) => x !== low));
    const nextExcluded = currentExcluded.includes(low) ? currentExcluded : [...currentExcluded, low];
    setExcludedEmails(nextExcluded);

    // Si tous les membres d'un service coché viennent d'être retirés manuellement,
    // on décoche automatiquement ce service pour ne pas l'enregistrer par erreur sur Monday.
    const excludedSet = new Set(nextExcluded.map((e) => e.toLowerCase()));
    const servicesToDrop: string[] = [];
    for (const sv of targetServices) {
      const row = directory.find((r) => r.serviceName.toLowerCase() === sv.toLowerCase());
      if (row && row.emails.length > 0) {
        const anyLeft = row.emails.some((e) => !excludedSet.has(e.trim().toLowerCase()));
        if (!anyLeft) servicesToDrop.push(sv);
      }
    }
    if (servicesToDrop.length > 0) {
      const dropSet = new Set(servicesToDrop.map((s) => s.toLowerCase()));
      setTargetServices((prev) => prev.filter((s) => !dropSet.has(s.toLowerCase())));
    }
  };

  // Ouvrir Modification (éventuellement pré-remplie sur un document)
  const openEditModal = (preselected?: BaseDocumentItem) => {
    setEditDocSearch('');
    setEditDate(getTodayIso());
    setEditChangeSummary('');
    setEditPdfFile(null);
    setEditSelectedMondayEmails([]);
    setEditExcludedEmails([]);
    setEditMailMode('normal');
    setEditTranslateLangs([]);
    setEditSubmitStatus('');
    if (preselected) {
      setSelectedEditDocId(preselected.id);
      setEditChoosingDoc(false);
      setEditIndice(computeNextIndice(preselected.indice));
      setEditTargetServices([...preselected.servicesDestinataires]);
    } else {
      setSelectedEditDocId('');
      setEditChoosingDoc(true);
      setEditIndice('B');
      setEditTargetServices([]);
    }
    setShowEditModal(true);
  };

  const handleSelectDocForEdit = (doc: BaseDocumentItem) => {
    setSelectedEditDocId(doc.id);
    setEditChoosingDoc(false);
    setEditIndice(computeNextIndice(doc.indice));
    setEditTargetServices([...doc.servicesDestinataires]);
  };

  // Soumission Création (Étape 1 -> 8)
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTitre.trim()) {
      notify('err', 'Veuillez renseigner le titre du document (Étape 5).');
      return;
    }
    if (!createPdfFile) {
      notify('err', 'Veuillez joindre le fichier PDF support (Étape 6).');
      return;
    }
    if (
      createMailMode === 'normal' &&
      createTargetServices.length === 0 &&
      createRecipientEmails.length === 0
    ) {
      notify('err', 'Sélectionnez au moins un service ou un destinataire (ou choisissez « Sans mail » à l’Étape 8).');
      return;
    }

    setSubmittingCreate(true);
    setCreateSubmitStatus('Création du document sur Monday…');
    try {
      // Recalcule frais juste avant écriture pour sécuriser le numéro unique
      const freshNum = computeNextDocNumber(documents, createType, createService);
      const res = await createBaseDocument(monday, {
        typeCode: createType,
        serviceCode: createService,
        numero: freshNum,
        titre: createTitre.trim(),
        dateCreation: createDate,
        indice: createIndice.trim() || 'A',
        pdfFile: createPdfFile,
        creePar: userName || userEmail || 'Collaborateur Facility',
        emailCreateur: userEmail || '',
        servicesDestinataires: createTargetServices,
        recipientEmails: createRecipientEmails,
      });

      // Traductions PDF visuelles automatiques dès la création si cochées (utilise createPdfFile local -> 0 €)
      const translatedTagsOk: string[] = [];
      if (createTranslateLangs.length > 0 && res.itemId) {
        const tempDoc: BaseDocumentItem = {
          id: res.itemId,
          fullName: res.fullName,
          reference: res.reference,
          typeCode: createType,
          serviceCode: createService,
          numero: freshNum,
          titre: createTitre.trim(),
          dateCreation: createDate,
          indice: createIndice.trim() || 'A',
          creePar: userName || userEmail || 'Collaborateur Facility',
          emailCreateur: userEmail || '',
          servicesDestinataires: createTargetServices,
          dateModification: '',
          modificationApportee: '',
          pdfFiles: res.uploadedPdf ? [res.uploadedPdf] : [],
          translationFiles: [],
          updates: [],
          createdAt: '',
          updatedAt: '',
        };
        for (let i = 0; i < createTranslateLangs.length; i++) {
          const code = createTranslateLangs[i];
          const langMeta = TRANSLATION_LANGS.find((l) => l.code === code);
          if (!langMeta) continue;
          setCreateSubmitStatus(
            `Traduction PDF ${langMeta.flag} ${langMeta.shortTag} (${i + 1}/${createTranslateLangs.length})…`
          );
          try {
            const tr = await translatePdfVisuallyInPlace({
              doc: tempDoc,
              lang: langMeta,
              localFile: createPdfFile,
            });
            if (tr.previewUrl) {
              try {
                URL.revokeObjectURL(tr.previewUrl);
              } catch {
                // ignore
              }
            }
            if (tr.file && !tr.isScannedEmpty) {
              const up = await uploadDocumentTranslationPdf(
                monday,
                tempDoc,
                langMeta.shortTag,
                tr.file,
                userName || userEmail || 'Collaborateur Facility'
              );
              if (up) translatedTagsOk.push(langMeta.shortTag);
            }
          } catch (trErr) {
            console.warn(`[BaseDoc] Échec traduction auto [${langMeta.shortTag}] à la création:`, trErr);
          }
        }
      }

      const transSuffix =
        translatedTagsOk.length > 0
          ? ` · 🌐 PDF traduits joints : ${translatedTagsOk.map((t) => `[${t}]`).join(', ')}`
          : '';

      setShowCreateModal(false);
      await loadData();
      if (res.notify.status === 'sent') {
        notify('ok', `Document « ${res.fullName} » créé ! ${res.notify.message}${transSuffix}`);
      } else if (res.notify.status === 'bridge_not_deployed') {
        notify('warn', `Document « ${res.fullName} » créé et renommé sur Monday ! ${res.notify.message}${transSuffix}`);
      } else {
        notify('ok', `Document « ${res.fullName} » créé sur Monday (${res.notify.message})${transSuffix}`);
      }
    } catch (err: any) {
      notify('err', err?.message || 'Erreur lors de la création du document.');
    } finally {
      setSubmittingCreate(false);
      setCreateSubmitStatus('');
    }
  };

  // Soumission Modification (Étape 1 -> 5)
  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEditDoc) {
      notify('err', 'Veuillez sélectionner le document à modifier (Étape 2).');
      return;
    }
    if (!editIndice.trim()) {
      notify('err', 'Veuillez renseigner le nouvel indice (Étape 3).');
      return;
    }
    if (!editChangeSummary.trim()) {
      notify('err', 'Veuillez décrire la modification apportée (Étape 3).');
      return;
    }
    if (!editPdfFile) {
      notify('err', 'Veuillez joindre le nouveau fichier PDF (Étape 4).');
      return;
    }

    setSubmittingEdit(true);
    setEditSubmitStatus('Enregistrement de la révision sur Monday…');
    try {
      const res = await updateExistingBaseDocument(monday, {
        doc: selectedEditDoc,
        dateModification: editDate,
        nouvelIndice: editIndice.trim(),
        modificationApportee: editChangeSummary.trim(),
        newPdfFile: editPdfFile,
        authorName: userName || userEmail || 'Collaborateur Facility',
        servicesDestinataires: editTargetServices,
        recipientEmails: editRecipientEmails,
      });

      const translatedTagsOk: string[] = [];
      if (editTranslateLangs.length > 0) {
        const updatedDoc: BaseDocumentItem = {
          ...selectedEditDoc,
          indice: editIndice.trim(),
        };
        for (let i = 0; i < editTranslateLangs.length; i++) {
          const code = editTranslateLangs[i];
          const langMeta = TRANSLATION_LANGS.find((l) => l.code === code);
          if (!langMeta) continue;
          setEditSubmitStatus(
            `Traduction PDF ${langMeta.flag} ${langMeta.shortTag} (${i + 1}/${editTranslateLangs.length})…`
          );
          try {
            const tr = await translatePdfVisuallyInPlace({
              doc: updatedDoc,
              lang: langMeta,
              localFile: editPdfFile,
            });
            if (tr.previewUrl) {
              try {
                URL.revokeObjectURL(tr.previewUrl);
              } catch {
                // ignore
              }
            }
            if (tr.file && !tr.isScannedEmpty) {
              const up = await uploadDocumentTranslationPdf(
                monday,
                updatedDoc,
                langMeta.shortTag,
                tr.file,
                userName || userEmail || 'Collaborateur Facility'
              );
              if (up) translatedTagsOk.push(langMeta.shortTag);
            }
          } catch (trErr) {
            console.warn(`[BaseDoc] Échec traduction auto [${langMeta.shortTag}] à la révision:`, trErr);
          }
        }
      }

      const transSuffix =
        translatedTagsOk.length > 0
          ? ` · 🌐 Traductions mises à jour : ${translatedTagsOk.map((t) => `[${t}]`).join(', ')}`
          : '';

      setShowEditModal(false);
      await loadData();
      if (res.notify.status === 'sent') {
        notify('ok', `${selectedEditDoc.reference} mis à jour (Indice ${editIndice.trim()}) ! ${res.notify.message}${transSuffix}`);
      } else if (res.notify.status === 'bridge_not_deployed') {
        notify('warn', `${selectedEditDoc.reference} mis à jour (Indice ${editIndice.trim()}) sur Monday ! ${res.notify.message}${transSuffix}`);
      } else {
        notify('ok', `${selectedEditDoc.reference} mis à jour (Indice ${editIndice.trim()}).${transSuffix}`);
      }
    } catch (err: any) {
      notify('err', err?.message || 'Erreur lors de la mise à jour du document.');
    } finally {
      setSubmittingEdit(false);
      setEditSubmitStatus('');
    }
  };

  // Upload PDF traduit (Section 10)
  const handleUploadTranslation = async () => {
    if (!detailDoc || !transUploadFile) return;
    const langMeta = TRANSLATION_LANGS.find((l) => l.code === transLang) || TRANSLATION_LANGS[0];
    setUploadingTrans(true);
    try {
      const uploaded = await uploadDocumentTranslationPdf(
        monday,
        detailDoc,
        langMeta.shortTag,
        transUploadFile,
        userName || userEmail || 'Utilisateur'
      );
      if (!uploaded) throw new Error('Échec du téléversement du PDF traduit.');
      setTransUploadFile(null);
      await loadData();
      notify('ok', `Traduction [${langMeta.shortTag}] enregistrée : ${uploaded.name}`);
    } catch (err: any) {
      notify('err', err?.message || "Impossible d'ajouter cette traduction.");
    } finally {
      setUploadingTrans(false);
    }
  };

  // Extraction automatique du texte du PDF (depuis Monday ou fichier local)
  const handleExtractPdfText = useCallback(
    async (doc: BaseDocumentItem, localFile?: File) => {
      const activePdfUrl = doc.pdfFiles[0]?.url;
      if (!localFile && !activePdfUrl) {
        setExtractPdfInfo('Aucun PDF attaché à ce document : collez votre texte français ci-dessous.');
        return;
      }
      setExtractingPdf(true);
      setExtractPdfInfo('Lecture du PDF en cours…');
      try {
        const res = await extractPdfTextFromUrlOrFile(
          localFile ? { localFile } : { pdfUrl: activePdfUrl }
        );
        if (res.isScannedEmpty || !res.text.trim()) {
          setExtractPdfInfo(
            'Ce PDF semble être une image scannée (sans texte sélectionnable). Collez le texte ci-dessous ou déposez votre PDF déjà traduit.'
          );
        } else {
          setTransSourceText(res.text);
          setExtractPdfInfo(
            `✅ Texte extrait automatiquement (${res.totalPages} page${res.totalPages > 1 ? 's' : ''}, ${res.text.length} caractères).`
          );
        }
      } catch (err: any) {
        setExtractPdfInfo(
          err?.message ||
            'Lecture directe du PDF impossible : utilisez « Lire un PDF local » ou collez le texte français.'
        );
      } finally {
        setExtractingPdf(false);
      }
    },
    []
  );

  // Traduction automatique + génération PDF directe dans Monday (Section 10)
  const handleRunAutoTranslate = async () => {
    if (!detailDoc) return;
    const src = transSourceText.trim();
    if (!src && !detailDoc.titre) {
      notify('err', 'Extrayez le texte du PDF ou collez le contenu français à traduire.');
      return;
    }
    setTranslating(true);
    try {
      const res = await translateDocumentText(detailDoc.titre, src, transLang);
      setTransResultTitle(res.translatedTitle || detailDoc.titre);
      setTransResultText(res.translatedContent || '');
      notify(
        'ok',
        'Traduction prête ! Relisez si besoin puis cliquez sur « Générer le PDF & enregistrer dans Monday ».'
      );
    } catch (err: any) {
      notify('err', err?.message || 'Traduction indisponible pour le moment.');
    } finally {
      setTranslating(false);
    }
  };

  // Traduction visuelle 100 % gratuite directement sur le vrai PDF d'origine (logos, photos, tableaux conservés)
  const handleRunVisualPdfTranslate = async (localFile?: File) => {
    if (!detailDoc || visualTranslating) return;
    if (!localFile && !detailDoc.pdfFiles[0]?.url) {
      notify('err', 'Aucun fichier PDF attaché à ce document : choisissez un PDF local depuis votre PC.');
      return;
    }
    const langMeta = TRANSLATION_LANGS.find((l) => l.code === transLang) || TRANSLATION_LANGS[0];
    clearVisualPreview();
    setVisualTranslating(true);
    setVisualProgress({ label: '1/4 · Démarrage de la traduction visuelle…', pct: 6 });
    try {
      const res = await translatePdfVisuallyInPlace({
        doc: detailDoc,
        lang: langMeta,
        localFile,
        onProgress: (label, pct) => setVisualProgress({ label, pct }),
      });
      setVisualResult(res);
      if (res.isScannedEmpty || !res.file) {
        notify('warn', res.warningMessage || 'Ce PDF semble être une image scannée sans texte sélectionnable.');
      } else {
        notify(
          'ok',
          `PDF traduit en ${langMeta.label} (${res.pageCount} page${res.pageCount > 1 ? 's' : ''}, ${res.blocksTranslated} zones) ! Vérifiez l’aperçu puis enregistrez dans Monday.`
        );
      }
    } catch (err: any) {
      setVisualProgress(null);
      notify('err', err?.message || 'Impossible de traduire visuellement ce PDF.');
    } finally {
      setVisualTranslating(false);
    }
  };

  const handleSaveVisualTranslationToMonday = async () => {
    if (!detailDoc || !visualResult?.file || savingVisualPdf) return;
    const langMeta = TRANSLATION_LANGS.find((l) => l.code === transLang) || TRANSLATION_LANGS[0];
    setSavingVisualPdf(true);
    try {
      const uploaded = await uploadDocumentTranslationPdf(
        monday,
        detailDoc,
        langMeta.shortTag,
        visualResult.file,
        userName || userEmail || 'Utilisateur'
      );
      if (!uploaded) throw new Error('Échec du téléversement du PDF traduit sur Monday.');
      await loadData();
      notify('ok', `PDF traduit [${langMeta.shortTag}] enregistré dans Monday pour toute l’entreprise : ${uploaded.name}`);
    } catch (err: any) {
      notify('err', err?.message || 'Impossible d’enregistrer ce PDF traduit sur Monday.');
    } finally {
      setSavingVisualPdf(false);
    }
  };

  const handleSaveGeneratedTranslationPdf = async () => {
    if (!detailDoc || savingGeneratedPdf) return;
    const langMeta = TRANSLATION_LANGS.find((l) => l.code === transLang) || TRANSLATION_LANGS[0];
    setSavingGeneratedPdf(true);
    try {
      const built = await generateTranslatedPdfFile({
        doc: detailDoc,
        lang: langMeta,
        translatedTitle: transResultTitle || detailDoc.titre,
        translatedContent: transResultText || '',
      });
      if (built.requiresPrintFallback || !built.file) {
        openPrintableTranslatedSheet({
          doc: detailDoc,
          lang: langMeta,
          translatedTitle: transResultTitle || detailDoc.titre,
          translatedContent: transResultText || '',
        });
        notify(
          'warn',
          'Pour l’arabe (sens droite → gauche), la fiche imprimable a été ouverte : enregistrez-la en PDF puis déposez-la via l’onglet « Déposer un PDF déjà traduit ».'
        );
        return;
      }
      const uploaded = await uploadDocumentTranslationPdf(
        monday,
        detailDoc,
        langMeta.shortTag,
        built.file,
        userName || userEmail || 'Utilisateur'
      );
      if (!uploaded) throw new Error('Échec du téléversement du PDF traduit sur Monday.');
      await loadData();
      notify('ok', `PDF traduit [${langMeta.shortTag}] généré et attaché dans Monday : ${uploaded.name}`);
    } catch (err: any) {
      notify('err', err?.message || 'Impossible de générer ou enregistrer le PDF traduit.');
    } finally {
      setSavingGeneratedPdf(false);
    }
  };

  const handleArchiveDoc = async (doc: BaseDocumentItem) => {
    setArchivingDocId(doc.id);
    try {
      await archiveBaseDocument(monday, doc.id);
      setConfirmArchiveId(null);
      if (detailDocId === doc.id) setDetailDocId(null);
      await loadData();
      notify('ok', `Document « ${doc.reference} » archivé (récupérable dans les archives Monday).`);
    } catch (err: any) {
      notify('err', err?.message || 'Impossible d’archiver ce document.');
    } finally {
      setArchivingDocId(null);
    }
  };

  // Sauvegarde Contacts Annuaire
  const handleSaveDirectoryRow = async (row: DiffusionServiceDirectoryRow) => {
    setSavingDir(true);
    try {
      await updateDiffusionServiceContacts(monday, row.itemId, dirEmailsDraft, dirContactsDraft);
      setEditingDirId(null);
      await loadData();
      notify('ok', `Contacts de diffusion mis à jour pour « ${row.serviceName} ».`);
    } catch (err: any) {
      notify('err', err?.message || 'Impossible de sauvegarder ce service.');
    } finally {
      setSavingDir(false);
    }
  };

  const filteredEditCandidates = useMemo(() => {
    const q = editDocSearch.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter((d) =>
      `${d.fullName} ${d.reference} ${d.titre} ${d.typeCode} ${d.serviceCode} ${d.indice}`
        .toLowerCase()
        .includes(q)
    );
  }, [documents, editDocSearch]);

  const openDetailModal = (doc: BaseDocumentItem, tab: 'history' | 'translations' = 'history') => {
    setDetailDocId(doc.id);
    setDetailSubTab(tab);
    setTransMode('visual');
    setTransUploadFile(null);
    clearVisualPreview();
    setTransSourceText('');
    setExtractPdfInfo('');
    setTransResultTitle('');
    setTransResultText('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontFamily: "'Plus Jakarta Sans', sans-serif", color: '#1B4565' }}>
      {/* Bannière toast */}
      {toast && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '13px',
            fontWeight: 700,
            backgroundColor: toast.type === 'ok' ? '#ECFDF5' : toast.type === 'warn' ? '#FFFBEB' : '#FEF2F2',
            border: `1.5px solid ${toast.type === 'ok' ? '#6EE7B7' : toast.type === 'warn' ? '#FCD34D' : '#FECACA'}`,
            color: toast.type === 'ok' ? '#047857' : toast.type === 'warn' ? '#B45309' : '#B91C1C',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {toast.type === 'ok' ? <CheckCircle2 size={17} /> : <AlertCircle size={17} />}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* En-tête principal charté Groupe Facility */}
      <div
        style={{
          background: 'linear-gradient(135deg, #1B4565 0%, #3989B7 68%, #39A9DC 100%)',
          borderRadius: '18px',
          padding: '22px 24px',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          boxShadow: '0 10px 28px rgba(27, 69, 101, 0.14)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: '260px' }}>
          <div
            style={{
              width: '50px',
              height: '50px',
              borderRadius: '14px',
              backgroundColor: 'rgba(255,255,255,0.16)',
              border: '1px solid rgba(255,255,255,0.28)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <BookOpen size={25} color="#F7AC37" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '21px', fontWeight: 900, color: '#FFFFFF' }}>
                Base Documentaire
              </h2>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(247, 172, 55, 0.22)',
                  color: '#FDE68A',
                  border: '1px solid rgba(247, 172, 55, 0.45)',
                }}
              >
                Référencement auto · PDF · Diffusion
              </span>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: 'rgba(255,255,255,0.88)' }}>
              Créez, référencez (TYPE-SERVICE0001), mettez à jour avec suivi d’indices et diffusez automatiquement vos documents par service.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {!isViewerAccount && (
            <>
              <button
                type="button"
                onClick={openCreateModal}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 16px',
                  borderRadius: '11px',
                  border: 'none',
                  backgroundColor: '#F7AC37',
                  color: '#1B4565',
                  fontFamily: "'Ruda', sans-serif",
                  fontSize: '13.5px',
                  fontWeight: 900,
                  cursor: 'pointer',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.16)',
                }}
              >
                <FilePlus2 size={16} />
                Créer un nouveau document
              </button>

              <button
                type="button"
                onClick={() => openEditModal()}
                disabled={documents.length === 0}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 15px',
                  borderRadius: '11px',
                  border: '1.5px solid rgba(255,255,255,0.45)',
                  backgroundColor: 'rgba(255,255,255,0.14)',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 800,
                  cursor: documents.length === 0 ? 'not-allowed' : 'pointer',
                  opacity: documents.length === 0 ? 0.55 : 1,
                }}
              >
                <Edit3 size={15} />
                Modifier un document
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => exportBaseDocCsv(displayedDocs)}
            disabled={displayedDocs.length === 0}
            title="Exporter le registre documentaire (CSV / Excel)"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 12px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.32)',
              backgroundColor: 'rgba(255,255,255,0.1)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: displayedDocs.length === 0 ? 'not-allowed' : 'pointer',
            }}
          >
            <Download size={14} />
            Registre CSV
          </button>

          <button
            type="button"
            onClick={() => void loadData()}
            title="Actualiser depuis Monday"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.32)',
              backgroundColor: 'rgba(255,255,255,0.1)',
              color: '#FFFFFF',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>

          <a
            href={BASE_DOC_BOARD_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="Ouvrir le tableau Monday Base Documentaire"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '9px 11px',
              borderRadius: '10px',
              border: '1px solid rgba(255,255,255,0.32)',
              backgroundColor: 'rgba(255,255,255,0.1)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            <ExternalLink size={14} />
            Monday
          </a>
        </div>
      </div>

      {/* Bandeau KPI rapide */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '12px' }}>
        {[
          {
            label: 'Documents actifs',
            value: documents.length,
            sub: 'Dans la bibliothèque',
            color: '#1B4565',
            bg: '#EBF6FC',
            onClick: () => setActiveTab('all'),
          },
          {
            label: "Ce que j'ai créé",
            value: myCreatedDocs.length,
            sub: userName || 'Mon compte',
            color: '#3989B7',
            bg: '#F0F9FF',
            onClick: () => setActiveTab('mine'),
          },
          {
            label: 'Reçus (destinataire)',
            value: myRecipientDocs.length,
            sub: myDiffusionServices.length > 0 ? myDiffusionServices.join(', ') : 'Sélectionner mon service',
            color: '#D66927',
            bg: '#FFF4EB',
            onClick: () => setActiveTab('recipient'),
          },
          {
            label: 'Versions traduites',
            value: totalTranslationsCount,
            sub: 'EN · ES · PT · …',
            color: '#047857',
            bg: '#ECFDF5',
            onClick: () => setActiveTab('all'),
          },
        ].map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={k.onClick}
            style={{
              textAlign: 'left',
              backgroundColor: '#FFFFFF',
              border: '1.5px solid #DCEBF5',
              borderRadius: '14px',
              padding: '13px 16px',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#4E7694' }}>{k.label}</span>
            <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '24px', fontWeight: 900, color: k.color }}>
              {k.value}
            </span>
            <span style={{ fontSize: '11px', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {k.sub}
            </span>
          </button>
        ))}
      </div>

      {/* Onglets d'accès (Section 7 : Général / Ce que j'ai créé / Destinataire + Annuaire Diffusion) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          backgroundColor: '#FFFFFF',
          border: '1.5px solid #DCEBF5',
          borderRadius: '14px',
          padding: '8px 12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {(
            [
              { id: 'all', label: 'Général / Tout', count: documents.length, icon: BookOpen },
              { id: 'mine', label: "Ce que j'ai créé", count: myCreatedDocs.length, icon: FileText },
              { id: 'recipient', label: 'En tant que destinataire', count: myRecipientDocs.length, icon: Mail },
              { id: 'directory', label: 'Services & Contacts (Diffusion)', count: directory.length, icon: Users },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '8px 13px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: active ? '#1B4565' : 'transparent',
                  color: active ? '#FFFFFF' : '#3989B7',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Icon size={14} />
                <span>{t.label}</span>
                <span
                  style={{
                    fontSize: '11px',
                    padding: '1px 7px',
                    borderRadius: '999px',
                    backgroundColor: active ? 'rgba(255,255,255,0.2)' : '#EBF6FC',
                    color: active ? '#FFFFFF' : '#1B4565',
                    fontWeight: 800,
                  }}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {activeTab !== 'directory' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher réf, titre, auteur..."
                style={{
                  padding: '7px 10px 7px 30px',
                  borderRadius: '9px',
                  border: '1px solid #CFE3F0',
                  fontSize: '12.5px',
                  width: '210px',
                  color: '#1B4565',
                  outline: 'none',
                }}
              />
            </div>

            <FacilitySelect
              compact
              minWidth="175px"
              value={filterType}
              onChange={(val) => setFilterType(val)}
              options={[
                { value: 'ALL', label: `Tous types (${DOC_TYPES.length})` },
                ...DOC_TYPES.map((dt) => ({
                  value: dt.code,
                  label: `${dt.code} — ${dt.label}`,
                })),
              ]}
            />

            <FacilitySelect
              compact
              searchable
              minWidth="195px"
              value={filterService}
              onChange={(val) => setFilterService(val)}
              options={[
                { value: 'ALL', label: `Tous services (${DOC_SERVICES.length})` },
                ...DOC_SERVICES.map((ds) => ({
                  value: ds.code,
                  label: `${ds.code} — ${ds.label}`,
                })),
              ]}
            />

            {(searchQuery.trim() || filterType !== 'ALL' || filterService !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFilterType('ALL');
                  setFilterService('ALL');
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '6px 10px',
                  borderRadius: '9px',
                  border: '1px solid #FECACA',
                  backgroundColor: '#FEF2F2',
                  color: '#B91C1C',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <X size={12} /> Réinitialiser
              </button>
            )}
          </div>
        )}
      </div>

      {/* Erreur chargement */}
      {error && (
        <div
          style={{
            padding: '14px 18px',
            borderRadius: '12px',
            backgroundColor: '#FEF2F2',
            border: '1.5px solid #FECACA',
            color: '#B91C1C',
            fontSize: '13px',
            fontWeight: 700,
          }}
        >
          {error}
        </div>
      )}

      {/* Bandeau sélecteur service sur l'onglet "En tant que destinataire" */}
      {activeTab === 'recipient' && (
        <div
          style={{
            backgroundColor: '#F4F9FC',
            border: '1px solid #CFE3F0',
            borderRadius: '12px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            fontSize: '12.5px',
          }}
        >
          <div>
            <strong>Vos services détectés :</strong>{' '}
            {myDiffusionServices.length > 0 ? (
              myDiffusionServices.join(', ')
            ) : (
              <span style={{ color: '#64748B' }}>
                Aucun service encore rattaché à « {userEmail || userName} » (ajoutez votre e-mail dans l’onglet Services & Contacts ou filtrez ci-contre).
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '12px', color: '#4E7694', fontWeight: 700 }}>Voir comme :</span>
            <FacilitySelect
              compact
              minWidth="210px"
              value={manualRecipientService}
              onChange={(val) => setManualRecipientService(val)}
              options={[
                { value: '', label: 'Mes services automatiques' },
                ...DIFFUSION_SERVICES.map((s) => ({ value: s, label: s })),
              ]}
            />
          </div>
        </div>
      )}

      {/* ONGLET 4 : ANNUAIRE DES SERVICES DESTINATAIRES */}
      {activeTab === 'directory' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div
            style={{
              backgroundColor: '#EBF6FC',
              border: '1px solid #B8DCF0',
              borderRadius: '12px',
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              fontSize: '12.5px',
              color: '#1B4565',
            }}
          >
            <div>
              <strong>Annuaire de diffusion automatique :</strong> lorsqu’un document est créé ou modifié, chaque adresse e-mail rattachée aux services sélectionnés reçoit automatiquement une alerte mail.
            </div>
            <a
              href={BASE_DOC_DIRECTORY_BOARD_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: '#3989B7', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '5px', textDecoration: 'none' }}
            >
              Ouvrir sur Monday <ExternalLink size={13} />
            </a>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: '12px' }}>
            {directory.map((row) => {
              const isEditing = editingDirId === row.itemId;
              return (
                <div
                  key={row.itemId}
                  style={{
                    backgroundColor: '#FFFFFF',
                    border: '1.5px solid #DCEBF5',
                    borderRadius: '14px',
                    padding: '15px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                    <div>
                      <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                        {row.serviceName}
                      </div>
                      {row.description && (
                        <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>{row.description}</div>
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: '999px',
                        backgroundColor: '#EBF6FC',
                        color: '#1B4565',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row.emails.length} e-mail{row.emails.length > 1 ? 's' : ''}
                    </span>
                  </div>

                  {isEditing ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                      <div>
                        <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#3989B7', marginBottom: '5px' }}>
                          Personne(s) concernée(s) ({parseEmailsList(dirEmailsDraft).length})
                        </div>
                        <RecipientChipsPicker
                          emails={parseEmailsList(dirEmailsDraft)}
                          mondayUsers={mondayUsers}
                          onAddEmail={handleAddDirectoryEmail}
                          onRemoveEmail={handleRemoveDirectoryEmail}
                          accentColor="#39A9DC"
                          placeholder="+ Ajouter…"
                        />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setEditingDirId(null)}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            backgroundColor: '#FFFFFF',
                            color: '#475569',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          disabled={savingDir}
                          onClick={() => void handleSaveDirectoryRow(row)}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: '#39A9DC',
                            color: '#FFFFFF',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {savingDir ? 'Enregistrement...' : 'Enregistrer'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {row.emails.length > 0 ? (
                          row.emails.map((em) => {
                            const matchedUser = mondayUsers.find((u) => u.email.toLowerCase() === em.toLowerCase());
                            const label = matchedUser ? matchedUser.name : em;
                            return (
                              <span
                                key={em}
                                title={em}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  padding: '3.5px 9px 3.5px 4px',
                                  borderRadius: '999px',
                                  backgroundColor: '#EBF6FC',
                                  border: '1px solid #BAE6FD',
                                  color: '#0B2D48',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                }}
                              >
                                <span
                                  style={{
                                    width: '20px',
                                    height: '20px',
                                    borderRadius: '50%',
                                    backgroundColor: getChipAvatarColor(label),
                                    color: '#FFFFFF',
                                    fontSize: '9px',
                                    fontWeight: 800,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                  }}
                                >
                                  {getChipInitials(label)}
                                </span>
                                <span>{label}</span>
                              </span>
                            );
                          })
                        ) : (
                          <span style={{ fontSize: '11.5px', color: '#94A3B8', fontStyle: 'italic' }}>
                            Aucun destinataire configuré
                          </span>
                        )}
                      </div>
                      {(!isViewerAccount || isAdmin) && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto', paddingTop: '4px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDirId(row.itemId);
                              setDirEmailsDraft(row.rawEmailsText);
                              setDirContactsDraft(row.contactsLabel);
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '5px 10px',
                              borderRadius: '8px',
                              border: '1px solid #CFE3F0',
                              backgroundColor: '#F8FBFE',
                              color: '#1B4565',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <Edit3 size={12} /> Modifier les contacts
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* BIBLIOTHÈQUE DOCUMENTAIRE (Général / Mes créations / Destinataire) */
        <div
          style={{
            backgroundColor: '#FFFFFF',
            border: '1.5px solid #DCEBF5',
            borderRadius: '16px',
            overflow: 'hidden',
          }}
        >
          {loading && documents.length === 0 ? (
            <div style={{ padding: '44px 20px', textAlign: 'center', color: '#4E7694', fontSize: '13.5px', fontWeight: 700 }}>
              Chargement de la bibliothèque documentaire...
            </div>
          ) : displayedDocs.length === 0 ? (
            <div style={{ padding: '48px 24px', textAlign: 'center' }}>
              <BookOpen size={36} color="#93C5DF" style={{ margin: '0 auto 10px auto' }} />
              <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
                {documents.length === 0
                  ? 'La bibliothèque documentaire est prête !'
                  : 'Aucun document ne correspond à ces filtres'}
              </div>
              <p style={{ fontSize: '13px', color: '#64748B', maxWidth: '460px', margin: '6px auto 16px auto' }}>
                {documents.length === 0
                  ? 'Cliquez sur « Créer un nouveau document » pour référencer automatiquement votre premier document (ex : FO-QUA0001 Registre documentaire).'
                  : 'Essayez de réinitialiser la recherche ou de changer d’onglet.'}
              </p>
              {documents.length === 0 && !isViewerAccount && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '10px 18px',
                    borderRadius: '10px',
                    border: 'none',
                    backgroundColor: '#39A9DC',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <FilePlus2 size={15} /> Créer mon premier document
                </button>
              )}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#F4F9FC', color: '#4E7694', textAlign: 'left', borderBottom: '1.5px solid #DCEBF5' }}>
                    <th style={{ padding: '11px 14px', fontWeight: 800 }}>Référence & Titre</th>
                    <th style={{ padding: '11px 10px', fontWeight: 800 }}>Type / Service</th>
                    <th style={{ padding: '11px 10px', fontWeight: 800, textAlign: 'center' }}>Indice</th>
                    <th style={{ padding: '11px 10px', fontWeight: 800 }}>Dates & Modification</th>
                    <th style={{ padding: '11px 10px', fontWeight: 800 }}>Créé par</th>
                    <th style={{ padding: '11px 10px', fontWeight: 800 }}>Services destinataires</th>
                    <th style={{ padding: '11px 14px', fontWeight: 800, textAlign: 'right' }}>PDF & Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedDocs.map((doc) => {
                    const tMeta = getDocTypeMeta(doc.typeCode);
                    const sMeta = getDocServiceMeta(doc.serviceCode);
                    const activePdf = doc.pdfFiles[0];
                    return (
                      <tr key={doc.id} style={{ borderBottom: '1px solid #EEF5FA' }}>
                        <td style={{ padding: '12px 14px', minWidth: '240px' }}>
                          <div
                            onClick={() => openDetailModal(doc, 'history')}
                            title="Cliquer pour ouvrir la fiche, l’historique et les traductions"
                            style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', cursor: 'pointer' }}
                          >
                            <span
                              style={{
                                fontFamily: "'Ruda', sans-serif",
                                fontSize: '12px',
                                fontWeight: 900,
                                padding: '2px 8px',
                                borderRadius: '6px',
                                backgroundColor: '#EBF6FC',
                                color: '#1B4565',
                                border: '1px solid #B8DCF0',
                              }}
                            >
                              {doc.reference}
                            </span>
                            <span style={{ fontWeight: 800, color: '#1B4565', fontSize: '13px' }}>{doc.titre}</span>
                          </div>
                          {doc.translationFiles.length > 0 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '5px', flexWrap: 'wrap' }}>
                              <Globe size={12} color="#047857" />
                              {doc.translationFiles.map((tf) => (
                                <a
                                  key={tf.id}
                                  href={tf.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    fontSize: '10.5px',
                                    fontWeight: 800,
                                    padding: '1px 6px',
                                    borderRadius: '5px',
                                    backgroundColor: '#ECFDF5',
                                    color: '#047857',
                                    border: '1px solid #A7F3D0',
                                    textDecoration: 'none',
                                  }}
                                >
                                  {tf.langTag || 'TRAD'}
                                </a>
                              ))}
                            </div>
                          )}
                        </td>

                        <td style={{ padding: '12px 10px', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                width: 'fit-content',
                                fontSize: '11px',
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: '999px',
                                backgroundColor: tMeta.bg,
                                color: tMeta.color,
                                border: `1px solid ${tMeta.border}`,
                              }}
                            >
                              {tMeta.code} · {tMeta.label}
                            </span>
                            <span style={{ fontSize: '11.5px', fontWeight: 700, color: sMeta.color }}>
                              {sMeta.code} — {sMeta.label}
                            </span>
                          </div>
                        </td>

                        <td style={{ padding: '12px 10px', textAlign: 'center' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              fontFamily: "'Ruda', sans-serif",
                              fontSize: '12.5px',
                              fontWeight: 900,
                              padding: '3px 10px',
                              borderRadius: '999px',
                              backgroundColor: doc.dateModification ? '#FFF4EB' : '#F1F5F9',
                              color: doc.dateModification ? '#D66927' : '#1B4565',
                              border: `1px solid ${doc.dateModification ? '#FED7AA' : '#CBD5E1'}`,
                            }}
                          >
                            {doc.indice}
                          </span>
                        </td>

                        <td style={{ padding: '12px 10px', minWidth: '175px' }}>
                          <div style={{ fontSize: '11.5px', color: '#4E7694' }}>
                            Créé : <strong style={{ color: '#1B4565' }}>{formatFrDate(doc.dateCreation)}</strong>
                          </div>
                          {doc.dateModification && (
                            <div style={{ fontSize: '11.5px', color: '#D66927', fontWeight: 700, marginTop: '2px' }}>
                              Modifié : {formatFrDate(doc.dateModification)}
                            </div>
                          )}
                          {doc.modificationApportee && (
                            <div
                              title={doc.modificationApportee}
                              style={{
                                fontSize: '11px',
                                color: '#64748B',
                                marginTop: '3px',
                                maxWidth: '220px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {doc.modificationApportee}
                            </div>
                          )}
                        </td>

                        <td style={{ padding: '12px 10px', whiteSpace: 'nowrap', color: '#3989B7', fontWeight: 700 }}>
                          {doc.creePar || '—'}
                        </td>

                        <td style={{ padding: '12px 10px', maxWidth: '200px' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {doc.servicesDestinataires.length > 0 ? (
                              doc.servicesDestinataires.map((sv) => (
                                <span
                                  key={sv}
                                  style={{
                                    fontSize: '10.5px',
                                    fontWeight: 700,
                                    padding: '2px 7px',
                                    borderRadius: '6px',
                                    backgroundColor: '#F4F9FC',
                                    border: '1px solid #DCEBF5',
                                    color: '#1B4565',
                                  }}
                                >
                                  {sv}
                                </span>
                              ))
                            ) : (
                              <span style={{ color: '#94A3B8' }}>—</span>
                            )}
                          </div>
                        </td>

                        <td style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            {activePdf?.url ? (
                              <a
                                href={activePdf.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '6px 10px',
                                  borderRadius: '8px',
                                  backgroundColor: '#39A9DC',
                                  color: '#FFFFFF',
                                  fontSize: '11.5px',
                                  fontWeight: 800,
                                  textDecoration: 'none',
                                }}
                              >
                                <FileText size={13} /> PDF
                              </a>
                            ) : (
                              <span style={{ fontSize: '11px', color: '#94A3B8', padding: '0 6px' }}>Sans PDF</span>
                            )}

                            {!isViewerAccount && (
                              <button
                                type="button"
                                onClick={() => openEditModal(doc)}
                                title="Modifier ce document (nouvel indice + nouveau PDF + alerte mail)"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '6px 9px',
                                  borderRadius: '8px',
                                  border: '1px solid #FED7AA',
                                  backgroundColor: '#FFF7ED',
                                  color: '#C2410C',
                                  fontSize: '11.5px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                <Edit3 size={12} /> Modifier
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => openDetailModal(doc, 'translations')}
                              title="Traduire automatiquement ce PDF ou attacher une version traduite (EN, ES, PT...)"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '6px 9px',
                                borderRadius: '8px',
                                border: '1px solid #A7F3D0',
                                backgroundColor: '#ECFDF5',
                                color: '#047857',
                                fontSize: '11.5px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              <Languages size={13} />
                              <span>Traduire{doc.translationFiles.length > 0 ? ` (${doc.translationFiles.length})` : ''}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openDetailModal(doc, 'history')}
                              title="Historique des révisions et anciennes versions PDF"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '30px',
                                height: '30px',
                                borderRadius: '8px',
                                border: '1px solid #CFE3F0',
                                backgroundColor: '#F8FBFE',
                                color: '#1B4565',
                                cursor: 'pointer',
                              }}
                            >
                              <History size={14} />
                            </button>

                            {!isViewerAccount &&
                              (isAdmin ||
                                (normalizedSelfEmail && doc.emailCreateur === normalizedSelfEmail)) &&
                              (confirmArchiveId === doc.id ? (
                                <button
                                  type="button"
                                  disabled={archivingDocId === doc.id}
                                  onClick={() => void handleArchiveDoc(doc)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '6px 9px',
                                    borderRadius: '8px',
                                    border: 'none',
                                    backgroundColor: '#DC2626',
                                    color: '#FFFFFF',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {archivingDocId === doc.id ? 'Archivage…' : 'Confirmer'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmArchiveId(doc.id)}
                                  title="Archiver ce document (récupérable sur Monday)"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    width: '30px',
                                    height: '30px',
                                    borderRadius: '8px',
                                    border: '1px solid #FECACA',
                                    backgroundColor: '#FEF2F2',
                                    color: '#B91C1C',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Archive size={13} />
                                </button>
                              ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODALE CRÉATION D'UN NOUVEAU DOCUMENT (8 ÉTAPES DU CAHIER DES CHARGES) */}
      {/* ===================================================================== */}
      {showCreateModal && (
        <div
          onClick={() => !submittingCreate && setShowCreateModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(3px)',
            zIndex: 400,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <form
            onSubmit={handleCreateSubmit}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '780px',
              maxHeight: '90vh',
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              boxShadow: '0 24px 64px rgba(15, 23, 42, 0.28)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {/* Header modale */}
            <div style={{ padding: '16px 22px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 900 }}>
                  Créer un nouveau document
                </div>
                <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.82)', marginTop: '2px' }}>
                  Numérotation, renommage officiel et diffusion automatique par e-mail
                </div>
              </div>
              <button
                type="button"
                disabled={submittingCreate}
                onClick={() => setShowCreateModal(false)}
                style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Aperçu permanent Étape 7 : Renommage automatique */}
            <div
              style={{
                padding: '10px 22px',
                backgroundColor: '#EBF6FC',
                borderBottom: '1px solid #B8DCF0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#3989B7', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Aperçu en direct · Renommage automatique (Étape 7)
                </div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565', marginTop: '1px' }}>
                  {previewFullName}
                </div>
              </div>
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: 800,
                  padding: '4px 10px',
                  borderRadius: '999px',
                  backgroundColor: '#FFFFFF',
                  color: '#1B4565',
                  border: '1px solid #B8DCF0',
                }}
              >
                Indice {createIndice || 'A'} · N° {String(nextAutoNumber).padStart(4, '0')}
              </span>
            </div>

            {/* Corps scrollable */}
            <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* Étape 2 : Date et indice */}
              <section>
                <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                  Étape 2 · Date de création & Indice
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>
                    Date de création
                    <input
                      type="date"
                      required
                      value={createDate}
                      onChange={(e) => setCreateDate(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        marginTop: '4px',
                        padding: '8px 10px',
                        borderRadius: '9px',
                        border: '1.5px solid #CFE3F0',
                        fontSize: '13px',
                        color: '#1B4565',
                      }}
                    />
                  </label>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>
                    Indice initial (automatique)
                    <div
                      title="Indice attribué automatiquement à la création"
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        marginTop: '4px',
                        padding: '8px 10px',
                        borderRadius: '9px',
                        border: '1.5px solid #CFE3F0',
                        backgroundColor: '#F1F8FD',
                        fontSize: '13px',
                        fontWeight: 900,
                        color: '#1B4565',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        userSelect: 'none',
                      }}
                    >
                      <span>Indice {createIndice}</span>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#3989B7' }}>🔒 Auto</span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Étape 3 : Type de document + petit "i" d'information */}
              <section>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565' }}>
                    Étape 3 · Type de document <span style={{ fontWeight: 600, color: '#64748B' }}>(cliquez sur « i » pour la définition)</span>
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: '8px' }}>
                  {DOC_TYPES.map((dt) => {
                    const selected = createType === dt.code;
                    return (
                      <div
                        key={dt.code}
                        onClick={() => setCreateType(dt.code)}
                        style={{
                          padding: '9px 11px',
                          borderRadius: '11px',
                          border: `2px solid ${selected ? '#39A9DC' : '#DCEBF5'}`,
                          backgroundColor: selected ? '#EBF6FC' : '#FFFFFF',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                        }}
                      >
                        <div>
                          <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '13px', fontWeight: 900, color: dt.color }}>
                            {dt.code}
                          </div>
                          <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#1B4565' }}>{dt.label}</div>
                        </div>
                        <button
                          type="button"
                          title={dt.definition}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setInfoTooltipType(infoTooltipType === dt.code ? null : dt.code);
                          }}
                          style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '999px',
                            border: '1px solid #B8DCF0',
                            backgroundColor: infoTooltipType === dt.code ? '#39A9DC' : '#F4F9FC',
                            color: infoTooltipType === dt.code ? '#FFFFFF' : '#3989B7',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          <Info size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                {infoTooltipType && (
                  <div
                    style={{
                      marginTop: '8px',
                      padding: '10px 13px',
                      borderRadius: '10px',
                      backgroundColor: '#F0F9FF',
                      border: '1px solid #7DD3FC',
                      fontSize: '12.5px',
                      lineHeight: 1.5,
                      color: '#1B4565',
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <strong>
                        {getDocTypeMeta(infoTooltipType).code} — {getDocTypeMeta(infoTooltipType).label} :
                      </strong>{' '}
                      {getDocTypeMeta(infoTooltipType).definition}
                    </div>
                    <button
                      type="button"
                      onClick={() => setInfoTooltipType(null)}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#3989B7' }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
              </section>

              {/* Étape 4 : Service concerné */}
              <section>
                <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                  Étape 4 · Service concerné (codification)
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                  {DOC_SERVICES.map((ds) => {
                    const selected = createService === ds.code;
                    return (
                      <button
                        key={ds.code}
                        type="button"
                        onClick={() => handleSelectCreateService(ds.code)}
                        style={{
                          padding: '7px 11px',
                          borderRadius: '9px',
                          border: `1.5px solid ${selected ? '#39A9DC' : '#DCEBF5'}`,
                          backgroundColor: selected ? '#1B4565' : '#FFFFFF',
                          color: selected ? '#FFFFFF' : '#1B4565',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ color: selected ? '#F7AC37' : ds.color }}>{ds.code}</span> · {ds.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Étape 5 : Numéro auto + Titre */}
              <section>
                <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                  Étape 5 · Numéro automatique & Titre du document
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '175px 1fr', gap: '12px' }}>
                  <div>
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#4E7694', marginBottom: '4px' }}>
                      Référence attribuée
                    </div>
                    <div
                      style={{
                        padding: '9px 12px',
                        borderRadius: '9px',
                        backgroundColor: '#F4F9FC',
                        border: '1.5px solid #B8DCF0',
                        fontFamily: "'Ruda', sans-serif",
                        fontSize: '14px',
                        fontWeight: 900,
                        color: '#1B4565',
                        textAlign: 'center',
                      }}
                    >
                      {previewReference}
                    </div>
                  </div>
                  <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#4E7694' }}>
                    Titre du document *
                    <input
                      type="text"
                      required
                      value={createTitre}
                      onChange={(e) => setCreateTitre(e.target.value)}
                      placeholder="Ex : Registre documentaire, Agir en cas de piqûres..."
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        marginTop: '4px',
                        padding: '9px 12px',
                        borderRadius: '9px',
                        border: '1.5px solid #CFE3F0',
                        fontSize: '13.5px',
                        fontWeight: 700,
                        color: '#1B4565',
                      }}
                    />
                  </label>
                </div>
              </section>

              {/* Étape 6 : Fichier PDF */}
              <section>
                <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                  Étape 6 · Fichier PDF support *
                </div>
                <input
                  ref={createFileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    if (f) setCreatePdfFile(f);
                  }}
                />
                <div
                  onClick={() => createFileInputRef.current?.click()}
                  style={{
                    border: `2px dashed ${createPdfFile ? '#10B981' : '#93C5DF'}`,
                    backgroundColor: createPdfFile ? '#ECFDF5' : '#F8FBFE',
                    borderRadius: '12px',
                    padding: '14px 16px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Upload size={19} color={createPdfFile ? '#047857' : '#39A9DC'} />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 800, color: '#1B4565' }}>
                        {createPdfFile ? createPdfFile.name : 'Cliquez pour sélectionner votre fichier PDF'}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#4E7694', marginTop: '2px' }}>
                        {createPdfFile
                          ? `Sera automatiquement renommé en : ${sanitizeFileName(previewFullName)}.pdf`
                          : 'Format PDF — renommage automatique selon la référence officielle'}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #CFE3F0',
                      fontSize: '12px',
                      fontWeight: 800,
                      color: '#1B4565',
                    }}
                  >
                    {createPdfFile ? 'Changer' : 'Parcourir'}
                  </span>
                </div>

                {/* Traductions automatiques dès la création (optionnel · 0 € · mise en page conservée) */}
                {createPdfFile && (
                  <div
                    style={{
                      marginTop: '10px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      backgroundColor: '#F8FBFE',
                      border: '1px solid #DCEBF5',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#1B4565', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <Languages size={13} color="#047857" />
                        <span>Traduire automatiquement ce PDF dès la création (optionnel · 0 €)</span>
                      </span>
                      {createTranslateLangs.length > 0 && (
                        <span style={{ fontSize: '11px', fontWeight: 800, color: '#047857' }}>
                          {createTranslateLangs.length} langue{createTranslateLangs.length > 1 ? 's' : ''} cochée{createTranslateLangs.length > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {TRANSLATION_LANGS.map((l) => {
                        const checked = createTranslateLangs.includes(l.code);
                        return (
                          <button
                            key={l.code}
                            type="button"
                            onClick={() =>
                              setCreateTranslateLangs((prev) =>
                                checked ? prev.filter((c) => c !== l.code) : [...prev, l.code]
                              )
                            }
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '4px 9px',
                              borderRadius: '8px',
                              border: `1.5px solid ${checked ? '#047857' : '#DCEBF5'}`,
                              backgroundColor: checked ? '#ECFDF5' : '#FFFFFF',
                              color: checked ? '#065F46' : '#475569',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {checked && <Check size={11} color="#047857" strokeWidth={3} />}
                            <span>{l.flag} {l.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Étape 8 : Diffusion par services destinataires */}
              <section>
                <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                  Étape 8 · Services destinataires (alerte mail automatique)
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                  {DIFFUSION_SERVICES.map((sv) => {
                    const checked = createTargetServices.includes(sv);
                    const dirRow = directory.find((r) => r.serviceName.toLowerCase() === sv.toLowerCase());
                    return (
                      <button
                        key={sv}
                        type="button"
                        onClick={() =>
                          handleToggleServiceWithExclusions(
                            createTargetServices,
                            setCreateTargetServices,
                            setCreateExcludedEmails,
                            sv
                          )
                        }
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '7px 11px',
                          borderRadius: '9px',
                          border: `1.5px solid ${checked ? '#39A9DC' : '#DCEBF5'}`,
                          backgroundColor: checked ? '#EBF6FC' : '#FFFFFF',
                          color: '#1B4565',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        <span
                          style={{
                            width: '15px',
                            height: '15px',
                            borderRadius: '4px',
                            backgroundColor: checked ? '#39A9DC' : '#FFFFFF',
                            border: `1.5px solid ${checked ? '#39A9DC' : '#94A3B8'}`,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {checked && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                        </span>
                        <span>{sv}</span>
                        {dirRow && (
                          <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 600 }}>
                            ({dirRow.emails.length})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Personne(s) alertée(s) par mail : champ à puces propre (ajout / suppression 1 clic) */}
                <div style={{ marginTop: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <Mail size={13} color="#39A9DC" />
                      <span>
                        Destinataires alertés par mail ({createRecipientEmails.length})
                      </span>
                    </span>
                    <div style={{ display: 'inline-flex', gap: '3px', padding: '2px', borderRadius: '8px', backgroundColor: '#F1F5F9' }}>
                      {(
                        [
                          { id: 'normal' as MailDeliveryMode, label: 'Normal' },
                          { id: 'silent' as MailDeliveryMode, label: '🔕 Sans mail' },
                        ]
                      ).map((mode) => {
                        const active = createMailMode === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setCreateMailMode(mode.id)}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '6px',
                              border: 'none',
                              backgroundColor: active ? '#FFFFFF' : 'transparent',
                              color: active ? '#0B2D48' : '#64748B',
                              fontSize: '11px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              boxShadow: active ? '0 1px 2px rgba(11,45,72,0.08)' : 'none',
                            }}
                          >
                            {mode.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {createMailMode === 'normal' ? (
                    <RecipientChipsPicker
                      emails={createRecipientEmails}
                      mondayUsers={mondayUsers}
                      accentColor="#39A9DC"
                      placeholder="+ Ajouter…"
                      onAddEmail={(em) => {
                        const low = em.toLowerCase();
                        setCreateExcludedEmails((prev) => prev.filter((x) => x !== low));
                        setCreateSelectedMondayEmails((prev) => (prev.includes(low) ? prev : [...prev, low]));
                      }}
                      onRemoveEmail={(em) =>
                        handleRemoveEmailAndSyncServices(
                          em,
                          createTargetServices,
                          setCreateTargetServices,
                          setCreateSelectedMondayEmails,
                          createExcludedEmails,
                          setCreateExcludedEmails
                        )
                      }
                    />
                  ) : (
                    <div style={{ padding: '9px 12px', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600, color: '#64748B' }}>
                      🔕 Aucun e-mail ne sera envoyé — le document sera uniquement créé et renommé sur Monday.
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* Footer modale */}
            <div
              style={{
                padding: '14px 22px',
                borderTop: '1px solid #E2EEF6',
                backgroundColor: '#F8FBFE',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: '10px',
              }}
            >
              <button
                type="button"
                disabled={submittingCreate}
                onClick={() => setShowCreateModal(false)}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#475569',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={submittingCreate}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 20px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#39A9DC',
                  color: '#FFFFFF',
                  fontFamily: "'Ruda', sans-serif",
                  fontSize: '13.5px',
                  fontWeight: 900,
                  cursor: submittingCreate ? 'wait' : 'pointer',
                }}
              >
                <Send size={15} />
                {submittingCreate
                  ? createSubmitStatus || 'Création & envoi en cours...'
                  : 'Créer, renommer & diffuser'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODALE MODIFICATION D'UN DOCUMENT EXISTANT (5 ÉTAPES SECTION 8)       */}
      {/* ===================================================================== */}
      {showEditModal && (
        <div
          onClick={() => !submittingEdit && setShowEditModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(3px)',
            zIndex: 400,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <form
            onSubmit={handleEditSubmit}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '720px',
              maxHeight: '90vh',
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              boxShadow: '0 24px 64px rgba(15, 23, 42, 0.28)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '16px 22px', backgroundColor: '#D66927', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 900 }}>
                  Modifier un document existant
                </div>
                <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.88)', marginTop: '2px' }}>
                  Nouvel indice automatique, archivage de l’historique et alerte mail aux destinataires
                </div>
              </div>
              <button
                type="button"
                disabled={submittingEdit}
                onClick={() => setShowEditModal(false)}
                style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '18px 22px 34px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Bandeau du document sélectionné (ou sélecteur si aucun doc pré-choisi / "Changer") */}
              {selectedEditDoc && !editChoosingDoc ? (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    backgroundColor: '#FFF7ED',
                    border: '1.5px solid #FED7AA',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '11px', fontWeight: 800, color: '#C2410C', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Document sélectionné
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '3px' }}>
                      <span style={{ fontFamily: "'Ruda', sans-serif", fontSize: '15px', fontWeight: 900, color: '#1B4565' }}>
                        {selectedEditDoc.reference}
                      </span>
                      <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#1B4565' }}>
                        {selectedEditDoc.titre}
                      </span>
                      <span style={{ fontSize: '11px', fontWeight: 900, padding: '2px 8px', borderRadius: '999px', backgroundColor: '#D66927', color: '#FFFFFF' }}>
                        Ind. {selectedEditDoc.indice} → {editIndice}
                      </span>
                    </div>
                  </div>
                  {documents.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setEditChoosingDoc(true)}
                      style={{
                        padding: '6px 11px',
                        borderRadius: '8px',
                        border: '1px solid #FDBA74',
                        backgroundColor: '#FFFFFF',
                        color: '#C2410C',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      Changer de document
                    </button>
                  )}
                </div>
              ) : (
                <section>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565' }}>
                      Choisir le document à modifier *
                    </span>
                    {selectedEditDoc && (
                      <button
                        type="button"
                        onClick={() => setEditChoosingDoc(false)}
                        style={{ border: 'none', background: 'transparent', color: '#D66927', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                      >
                        Annuler
                      </button>
                    )}
                  </div>
                  <div style={{ position: 'relative', marginBottom: '8px' }}>
                    <Search size={14} color="#64748B" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={editDocSearch}
                      onChange={(e) => setEditDocSearch(e.target.value)}
                      placeholder="Rechercher par référence (ex: FR-SEC0001) ou titre..."
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '8px 12px 8px 32px',
                        borderRadius: '9px',
                        border: '1.5px solid #CFE3F0',
                        fontSize: '13px',
                        color: '#1B4565',
                      }}
                    />
                  </div>
                  <div
                    style={{
                      maxHeight: '165px',
                      overflowY: 'auto',
                      border: '1px solid #DCEBF5',
                      borderRadius: '10px',
                      backgroundColor: '#FAFDFF',
                    }}
                  >
                    {filteredEditCandidates.map((d) => {
                      const selected = d.id === selectedEditDocId;
                      return (
                        <div
                          key={d.id}
                          onClick={() => handleSelectDocForEdit(d)}
                          style={{
                            padding: '9px 12px',
                            cursor: 'pointer',
                            borderBottom: '1px solid #EEF5FA',
                            backgroundColor: selected ? '#FFF4EB' : 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                          }}
                        >
                          <div>
                            <span style={{ fontFamily: "'Ruda', sans-serif", fontWeight: 900, color: '#1B4565', marginRight: '8px' }}>
                              {d.reference}
                            </span>
                            <span style={{ fontWeight: 700, color: '#1B4565', fontSize: '12.5px' }}>{d.titre}</span>
                          </div>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: '999px',
                              backgroundColor: selected ? '#D66927' : '#EBF6FC',
                              color: selected ? '#FFFFFF' : '#1B4565',
                            }}
                          >
                            Ind. {d.indice}
                          </span>
                        </div>
                      );
                    })}
                    {filteredEditCandidates.length === 0 && (
                      <div style={{ padding: '14px', textAlign: 'center', fontSize: '12px', color: '#64748B' }}>
                        Aucun document trouvé.
                      </div>
                    )}
                  </div>
                </section>
              )}

              {selectedEditDoc && (
                <>
                  {/* 1. Détails de la révision */}
                  <section>
                    <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                      1 · Détails de la révision
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '10px' }}>
                      <label style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>
                        Date de modification
                        <input
                          type="date"
                          required
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            marginTop: '4px',
                            padding: '8px 10px',
                            borderRadius: '9px',
                            border: '1.5px solid #CFE3F0',
                            fontSize: '13px',
                            color: '#1B4565',
                          }}
                        />
                      </label>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>
                        Nouvel indice automatique (actuel : {selectedEditDoc.indice})
                        <div
                          title="Indice incrémenté automatiquement à chaque révision"
                          style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            marginTop: '4px',
                            padding: '8px 10px',
                            borderRadius: '9px',
                            border: '1.5px solid #FED7AA',
                            backgroundColor: '#FFFBF7',
                            fontSize: '13px',
                            fontWeight: 900,
                            color: '#D66927',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            userSelect: 'none',
                          }}
                        >
                          <span>
                            {selectedEditDoc.indice} → Indice {editIndice}
                          </span>
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#C2410C' }}>🔒 Auto</span>
                        </div>
                      </div>
                    </div>
                    <label style={{ fontSize: '12px', fontWeight: 700, color: '#4E7694' }}>
                      Modification apportée * (sera indiquée dans l’e-mail d’alerte et l’historique)
                      <textarea
                        rows={3}
                        required
                        value={editChangeSummary}
                        onChange={(e) => setEditChangeSummary(e.target.value)}
                        placeholder="Ex : Mise à jour des numéros d'urgence et ajout du paragraphe EPI..."
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          marginTop: '4px',
                          padding: '9px 11px',
                          borderRadius: '9px',
                          border: '1.5px solid #CFE3F0',
                          fontSize: '13px',
                          color: '#1B4565',
                          fontFamily: 'inherit',
                        }}
                      />
                    </label>
                  </section>

                  {/* 2. Nouveau fichier PDF */}
                  <section>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
                      <span style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565' }}>
                        2 · Nouveau fichier PDF *
                      </span>
                      {selectedEditDoc.pdfFiles[0]?.url && (
                        <a
                          href={selectedEditDoc.pdfFiles[0].url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            color: '#3989B7',
                            textDecoration: 'none',
                          }}
                        >
                          <FileText size={12} /> Voir la version actuelle ({selectedEditDoc.indice}) <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                    <input
                      ref={editFileInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        if (f) setEditPdfFile(f);
                      }}
                    />
                    <div
                      onClick={() => editFileInputRef.current?.click()}
                      style={{
                        border: `2px dashed ${editPdfFile ? '#10B981' : '#FDBA74'}`,
                        backgroundColor: editPdfFile ? '#ECFDF5' : '#FFFBF7',
                        borderRadius: '12px',
                        padding: '13px 15px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Upload size={18} color={editPdfFile ? '#047857' : '#D66927'} />
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: '#1B4565' }}>
                            {editPdfFile ? editPdfFile.name : 'Sélectionner le nouveau PDF révisé'}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#4E7694', marginTop: '2px' }}>
                            Sera renommé : {sanitizeFileName(selectedEditDoc.fullName)} Ind.{editIndice || 'B'}.pdf (l’ancienne version reste archivée)
                          </div>
                        </div>
                      </div>
                      <span style={{ padding: '5px 11px', borderRadius: '8px', backgroundColor: '#FFFFFF', border: '1px solid #CFE3F0', fontSize: '12px', fontWeight: 800 }}>
                        {editPdfFile ? 'Changer' : 'Parcourir'}
                      </span>
                    </div>

                    {editPdfFile && (
                      <div
                        style={{
                          marginTop: '9px',
                          padding: '9px 11px',
                          borderRadius: '10px',
                          backgroundColor: '#F8FBFE',
                          border: '1px solid #DCEBF5',
                        }}
                      >
                        <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#1B4565', marginBottom: '6px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          <Languages size={13} color="#047857" />
                          <span>Générer aussi les traductions PDF de ce nouvel indice (optionnel · 0 €)</span>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                          {TRANSLATION_LANGS.map((l) => {
                            const checked = editTranslateLangs.includes(l.code);
                            return (
                              <button
                                key={l.code}
                                type="button"
                                onClick={() =>
                                  setEditTranslateLangs((prev) =>
                                    checked ? prev.filter((c) => c !== l.code) : [...prev, l.code]
                                  )
                                }
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '4px 9px',
                                  borderRadius: '8px',
                                  border: `1.5px solid ${checked ? '#047857' : '#DCEBF5'}`,
                                  backgroundColor: checked ? '#ECFDF5' : '#FFFFFF',
                                  color: checked ? '#065F46' : '#475569',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                {checked && <Check size={11} color="#047857" strokeWidth={3} />}
                                <span>{l.flag} {l.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </section>

                  {/* 3. Diffusion & alerte mail */}
                  <section>
                    <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '7px' }}>
                      3 · Services destinataires (alerte mail de mise à jour)
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                      {DIFFUSION_SERVICES.map((sv) => {
                        const checked = editTargetServices.includes(sv);
                        const dirRow = directory.find((r) => r.serviceName.toLowerCase() === sv.toLowerCase());
                        return (
                          <button
                            key={sv}
                            type="button"
                            onClick={() =>
                              handleToggleServiceWithExclusions(
                                editTargetServices,
                                setEditTargetServices,
                                setEditExcludedEmails,
                                sv
                              )
                            }
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '7px 11px',
                              borderRadius: '9px',
                              border: `1.5px solid ${checked ? '#D66927' : '#DCEBF5'}`,
                              backgroundColor: checked ? '#FFF4EB' : '#FFFFFF',
                              color: '#1B4565',
                              fontSize: '12px',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            <span
                              style={{
                                width: '15px',
                                height: '15px',
                                borderRadius: '4px',
                                backgroundColor: checked ? '#D66927' : '#FFFFFF',
                                border: `1.5px solid ${checked ? '#D66927' : '#94A3B8'}`,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {checked && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                            </span>
                            <span>{sv}</span>
                            {dirRow && (
                              <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 600 }}>
                                ({dirRow.emails.length})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div style={{ marginTop: '11px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                        <span style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          <Mail size={13} color="#D66927" />
                          <span>Destinataires alertés par mail ({editRecipientEmails.length})</span>
                        </span>
                        <div style={{ display: 'inline-flex', gap: '3px', padding: '2px', borderRadius: '8px', backgroundColor: '#F1F5F9' }}>
                          {(
                            [
                              { id: 'normal' as MailDeliveryMode, label: 'Normal' },
                              { id: 'silent' as MailDeliveryMode, label: '🔕 Sans mail' },
                            ]
                          ).map((mode) => {
                            const active = editMailMode === mode.id;
                            return (
                              <button
                                key={mode.id}
                                type="button"
                                onClick={() => setEditMailMode(mode.id)}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '6px',
                                  border: 'none',
                                  backgroundColor: active ? '#FFFFFF' : 'transparent',
                                  color: active ? '#0B2D48' : '#64748B',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                  boxShadow: active ? '0 1px 2px rgba(11,45,72,0.08)' : 'none',
                                }}
                              >
                                {mode.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {editMailMode === 'normal' ? (
                        <RecipientChipsPicker
                          emails={editRecipientEmails}
                          mondayUsers={mondayUsers}
                          accentColor="#D66927"
                          placeholder="+ Ajouter…"
                          onAddEmail={(em) => {
                            const low = em.toLowerCase();
                            setEditExcludedEmails((prev) => prev.filter((x) => x !== low));
                            setEditSelectedMondayEmails((prev) => (prev.includes(low) ? prev : [...prev, low]));
                          }}
                          onRemoveEmail={(em) =>
                            handleRemoveEmailAndSyncServices(
                              em,
                              editTargetServices,
                              setEditTargetServices,
                              setEditSelectedMondayEmails,
                              editExcludedEmails,
                              setEditExcludedEmails
                            )
                          }
                        />
                      ) : (
                        <div style={{ padding: '9px 12px', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600, color: '#64748B' }}>
                          🔕 Aucun e-mail ne sera envoyé.
                        </div>
                      )}
                    </div>
                  </section>
                </>
              )}
            </div>

            <div style={{ padding: '14px 22px', borderTop: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                disabled={submittingEdit}
                onClick={() => setShowEditModal(false)}
                style={{ padding: '9px 16px', borderRadius: '10px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={submittingEdit || !selectedEditDoc}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 20px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#D66927',
                  color: '#FFFFFF',
                  fontFamily: "'Ruda', sans-serif",
                  fontSize: '13.5px',
                  fontWeight: 900,
                  cursor: submittingEdit || !selectedEditDoc ? 'not-allowed' : 'pointer',
                  opacity: !selectedEditDoc ? 0.5 : 1,
                }}
              >
                <Send size={15} />
                {submittingEdit
                  ? editSubmitStatus || 'Mise à jour & alerte...'
                  : 'Enregistrer la révision & alerter'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODALE DÉTAIL : HISTORIQUE DES RÉVISIONS & TRADUCTIONS (SECTION 10)   */}
      {/* ===================================================================== */}
      {detailDoc && (
        <div
          onClick={() => setDetailDocId(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(3px)',
            zIndex: 400,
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
              maxWidth: '760px',
              maxHeight: '88vh',
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              boxShadow: '0 24px 64px rgba(15, 23, 42, 0.28)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '16px 22px', backgroundColor: '#1B4565', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '16.5px', fontWeight: 900 }}>
                  {detailDoc.fullName}
                </div>
                <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.84)', marginTop: '2px' }}>
                  Indice actif : <strong>{detailDoc.indice}</strong> · {getDocTypeMeta(detailDoc.typeCode).label} · {getDocServiceMeta(detailDoc.serviceCode).label}
                </div>
              </div>
              <button type="button" onClick={() => setDetailDocId(null)} style={{ border: 'none', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '10px 22px', borderBottom: '1px solid #E2EEF6', backgroundColor: '#F8FBFE', display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setDetailSubTab('history')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '9px',
                  border: 'none',
                  backgroundColor: detailSubTab === 'history' ? '#1B4565' : '#EBF6FC',
                  color: detailSubTab === 'history' ? '#FFFFFF' : '#1B4565',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <History size={14} /> Historique & Versions PDF ({detailDoc.pdfFiles.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailSubTab('translations');
                  if (transMode === 'text' && !transSourceText.trim() && detailDoc.pdfFiles[0]?.url && !extractingPdf) {
                    void handleExtractPdfText(detailDoc);
                  }
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '9px',
                  border: 'none',
                  backgroundColor: detailSubTab === 'translations' ? '#047857' : '#ECFDF5',
                  color: detailSubTab === 'translations' ? '#FFFFFF' : '#047857',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Languages size={14} /> Traductions ({detailDoc.translationFiles.length})
              </button>
            </div>

            <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {detailSubTab === 'history' ? (
                <>
                  <div>
                    <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                      Fichiers PDF (version active + archives)
                    </div>
                    {detailDoc.pdfFiles.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: '#64748B' }}>Aucun fichier PDF attaché.</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                        {detailDoc.pdfFiles.map((f, idx) => (
                          <div
                            key={f.id}
                            style={{
                              padding: '10px 13px',
                              borderRadius: '10px',
                              border: `1.5px solid ${idx === 0 ? '#39A9DC' : '#E2EEF6'}`,
                              backgroundColor: idx === 0 ? '#EBF6FC' : '#F8FBFE',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                            }}
                          >
                            <div>
                              <span
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  backgroundColor: idx === 0 ? '#39A9DC' : '#CBD5E1',
                                  color: idx === 0 ? '#FFFFFF' : '#334155',
                                  marginRight: '8px',
                                }}
                              >
                                {idx === 0 ? `ACTIF · Ind. ${detailDoc.indice}` : 'ARCHIVE'}
                              </span>
                              <strong style={{ fontSize: '12.5px', color: '#1B4565' }}>{f.name}</strong>
                            </div>
                            {f.url && (
                              <a
                                href={f.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ fontSize: '12px', fontWeight: 800, color: '#3989B7', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                              >
                                Ouvrir <ExternalLink size={12} />
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                      Journal complet des créations & modifications
                    </div>
                    {detailDoc.updates.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: '#64748B' }}>Aucune entrée d’historique enregistrée.</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {detailDoc.updates.map((u) => (
                          <div
                            key={u.id}
                            style={{
                              padding: '10px 13px',
                              borderRadius: '10px',
                              border: '1px solid #DCEBF5',
                              backgroundColor: '#FFFFFF',
                              fontSize: '12.5px',
                              lineHeight: 1.55,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: '#64748B', marginBottom: '4px' }}>
                              <strong style={{ color: '#3989B7' }}>{u.creatorName}</strong>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <Clock size={11} /> {formatFrDate(u.createdAt)}
                              </span>
                            </div>
                            <div style={{ whiteSpace: 'pre-wrap', color: '#1B4565' }}>{u.textBody}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* SECTION 10 : TRADUCTIONS MULTILINGUES */
                <>
                  <div>
                    <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565', marginBottom: '8px' }}>
                      Versions PDF traduites déjà disponibles
                    </div>
                    {detailDoc.translationFiles.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: '#64748B', padding: '10px 12px', backgroundColor: '#F8FBFE', borderRadius: '9px', border: '1px solid #E2EEF6' }}>
                        Aucune version traduite déposée pour l’instant.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                        {detailDoc.translationFiles.map((tf) => (
                          <div
                            key={tf.id}
                            style={{
                              padding: '9px 13px',
                              borderRadius: '10px',
                              border: '1px solid #A7F3D0',
                              backgroundColor: '#ECFDF5',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '11px', fontWeight: 900, padding: '2px 7px', borderRadius: '6px', backgroundColor: '#047857', color: '#FFFFFF' }}>
                                {tf.langTag || 'TRAD'}
                              </span>
                              <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#1B4565' }}>{tf.name}</span>
                            </div>
                            {tf.url && (
                              <a
                                href={tf.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ fontSize: '12px', fontWeight: 800, color: '#047857', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                              >
                                Ouvrir PDF <ExternalLink size={12} />
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Choix langue cible + mode clair */}
                  {(() => {
                    const selectedLangMeta =
                      TRANSLATION_LANGS.find((l) => l.code === transLang) || TRANSLATION_LANGS[0];
                    const cachedForLang = detailDoc.translationFiles.find(
                      (tf) => tf.langTag?.toUpperCase() === selectedLangMeta.shortTag.toUpperCase()
                    );
                    return (
                      <div style={{ padding: '15px 16px', borderRadius: '13px', backgroundColor: '#F8FBFE', border: '1.5px solid #DCEBF5', display: 'flex', flexDirection: 'column', gap: '13px' }}>
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 900, color: '#1B4565', marginBottom: '7px' }}>
                            1. Choisissez la langue cible
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {TRANSLATION_LANGS.map((l) => {
                              const act = transLang === l.code;
                              const isCached = detailDoc.translationFiles.some(
                                (tf) => tf.langTag?.toUpperCase() === l.shortTag.toUpperCase()
                              );
                              return (
                                <button
                                  key={l.code}
                                  type="button"
                                  onClick={() => {
                                    setTransLang(l.code);
                                    clearVisualPreview();
                                    setTransResultTitle('');
                                    setTransResultText('');
                                  }}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '6px 11px',
                                    borderRadius: '9px',
                                    border: `1.5px solid ${act ? '#047857' : isCached ? '#A7F3D0' : '#DCEBF5'}`,
                                    backgroundColor: act ? '#ECFDF5' : '#FFFFFF',
                                    color: act ? '#065F46' : '#1B4565',
                                    fontSize: '12px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <span>{l.flag} {l.label}</span>
                                  {isCached && (
                                    <span
                                      title="Déjà enregistré dans Monday"
                                      style={{ fontSize: '10px', fontWeight: 900, color: '#047857' }}
                                    >
                                      ✓
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Switcher propre : Traduction visuelle PDF (défaut) vs Mode texte vs Upload manuel */}
                        <div style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '4px', padding: '3px', borderRadius: '10px', backgroundColor: '#E2EEF6', width: 'fit-content' }}>
                          <button
                            type="button"
                            onClick={() => setTransMode('visual')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              border: 'none',
                              backgroundColor: transMode === 'visual' ? '#FFFFFF' : 'transparent',
                              color: transMode === 'visual' ? '#1B4565' : '#4E7694',
                              fontSize: '12px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              boxShadow: transMode === 'visual' ? '0 1px 3px rgba(11,45,72,0.1)' : 'none',
                            }}
                          >
                            <Sparkles size={13} color="#39A9DC" />
                            Traduire le PDF (mise en page conservée)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTransMode('text');
                              if (!transSourceText && detailDoc.pdfFiles[0]?.url && !extractingPdf) {
                                void handleExtractPdfText(detailDoc);
                              }
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              border: 'none',
                              backgroundColor: transMode === 'text' ? '#FFFFFF' : 'transparent',
                              color: transMode === 'text' ? '#1B4565' : '#4E7694',
                              fontSize: '12px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              boxShadow: transMode === 'text' ? '0 1px 3px rgba(11,45,72,0.1)' : 'none',
                            }}
                          >
                            <FileText size={13} color="#3989B7" />
                            Mode texte modifiable
                          </button>
                          {!isViewerAccount && (
                            <button
                              type="button"
                              onClick={() => setTransMode('upload')}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '6px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                backgroundColor: transMode === 'upload' ? '#FFFFFF' : 'transparent',
                                color: transMode === 'upload' ? '#1B4565' : '#4E7694',
                                fontSize: '12px',
                                fontWeight: 800,
                                cursor: 'pointer',
                                boxShadow: transMode === 'upload' ? '0 1px 3px rgba(11,45,72,0.1)' : 'none',
                              }}
                            >
                              <Upload size={13} color="#047857" />
                              Importer un PDF déjà traduit
                            </button>
                          )}
                        </div>

                        {transMode === 'visual' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
                            {/* Cache instantané si la langue existe déjà dans Monday */}
                            {cachedForLang && cachedForLang.url && (
                              <div
                                style={{
                                  padding: '10px 13px',
                                  borderRadius: '10px',
                                  backgroundColor: '#ECFDF5',
                                  border: '1.5px solid #6EE7B7',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '10px',
                                  flexWrap: 'wrap',
                                }}
                              >
                                <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#065F46' }}>
                                  ✅ Version {selectedLangMeta.flag} {selectedLangMeta.label} [{selectedLangMeta.shortTag}] déjà disponible dans Monday
                                </div>
                                <a
                                  href={cachedForLang.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '6px 12px',
                                    borderRadius: '8px',
                                    backgroundColor: '#047857',
                                    color: '#FFFFFF',
                                    fontSize: '12px',
                                    fontWeight: 800,
                                    textDecoration: 'none',
                                  }}
                                >
                                  Ouvrir le PDF [{selectedLangMeta.shortTag}] <ExternalLink size={12} />
                                </a>
                              </div>
                            )}

                            <div style={{ fontSize: '12px', color: '#475569', lineHeight: 1.5 }}>
                              Traduit directement le <strong>vrai PDF d’origine</strong> en gardant logos, photos, pictogrammes, tableaux et couleurs (<strong>100 % gratuit</strong> — inclut l’arabe, le roumain, le polonais, l’ukrainien…).
                            </div>

                            <input
                              ref={transLocalVisualPdfRef}
                              type="file"
                              accept="application/pdf,.pdf"
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleRunVisualPdfTranslate(f);
                                e.target.value = '';
                              }}
                            />

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                disabled={visualTranslating}
                                onClick={() => void handleRunVisualPdfTranslate()}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '7px',
                                  padding: '10px 16px',
                                  borderRadius: '10px',
                                  border: 'none',
                                  backgroundColor: '#39A9DC',
                                  color: '#FFFFFF',
                                  fontSize: '13px',
                                  fontWeight: 800,
                                  cursor: visualTranslating ? 'wait' : 'pointer',
                                  boxShadow: '0 2px 8px rgba(57,169,220,0.28)',
                                }}
                              >
                                {visualTranslating ? (
                                  <Loader2 size={15} className="animate-spin" />
                                ) : (
                                  <Languages size={15} />
                                )}
                                {visualTranslating
                                  ? 'Traduction visuelle en cours…'
                                  : cachedForLang
                                    ? `↻ Regénérer le PDF en ${selectedLangMeta.label}`
                                    : `✨ Traduire le PDF en ${selectedLangMeta.label}`}
                              </button>

                              <button
                                type="button"
                                disabled={visualTranslating}
                                onClick={() => transLocalVisualPdfRef.current?.click()}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '9px 12px',
                                  borderRadius: '10px',
                                  border: '1px solid #CBD5E1',
                                  backgroundColor: '#FFFFFF',
                                  color: '#475569',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  cursor: visualTranslating ? 'wait' : 'pointer',
                                }}
                              >
                                <Upload size={13} /> Depuis un PDF sur mon PC
                              </button>
                            </div>

                            {/* Barre de progression en direct */}
                            {visualProgress && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', padding: '9px 12px', borderRadius: '9px', backgroundColor: '#FFFFFF', border: '1px solid #CFE3F0' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', fontWeight: 700, color: '#1B4565' }}>
                                  <span>{visualProgress.label}</span>
                                  <span>{visualProgress.pct} %</span>
                                </div>
                                <div style={{ height: '6px', borderRadius: '999px', backgroundColor: '#E2EEF6', overflow: 'hidden' }}>
                                  <div
                                    style={{
                                      width: `${Math.min(100, Math.max(5, visualProgress.pct))}%`,
                                      height: '100%',
                                      backgroundColor: visualProgress.pct >= 100 ? '#047857' : '#39A9DC',
                                      transition: 'width 0.25s ease',
                                    }}
                                  />
                                </div>
                              </div>
                            )}

                            {/* Avertissement PDF scanné */}
                            {visualResult?.isScannedEmpty && (
                              <div style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: '#FFFBEB', border: '1px solid #FCD34D', fontSize: '12px', fontWeight: 700, color: '#92400E' }}>
                                ⚠️ {visualResult.warningMessage}
                              </div>
                            )}

                            {/* Aperçu direct du vrai PDF traduit + Enregistrement 1 clic Monday */}
                            {visualResult?.file && visualResult.previewUrl && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px', borderRadius: '12px', backgroundColor: '#FFFFFF', border: '1.5px solid #6EE7B7' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                                  <div>
                                    <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#065F46' }}>
                                      📄 Aperçu du PDF traduit ({selectedLangMeta.flag} {selectedLangMeta.label})
                                    </div>
                                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>
                                      {visualResult.pageCount} page{visualResult.pageCount > 1 ? 's' : ''} · {visualResult.blocksTranslated} zones traduites · {visualResult.file.name}
                                    </div>
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                                    {!isViewerAccount && (
                                      <button
                                        type="button"
                                        disabled={savingVisualPdf}
                                        onClick={() => void handleSaveVisualTranslationToMonday()}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '6px',
                                          padding: '8px 14px',
                                          borderRadius: '9px',
                                          border: 'none',
                                          backgroundColor: '#047857',
                                          color: '#FFFFFF',
                                          fontSize: '12px',
                                          fontWeight: 800,
                                          cursor: savingVisualPdf ? 'wait' : 'pointer',
                                        }}
                                      >
                                        {savingVisualPdf ? (
                                          <Loader2 size={13} className="animate-spin" />
                                        ) : (
                                          <CheckCircle2 size={13} />
                                        )}
                                        {savingVisualPdf
                                          ? 'Enregistrement…'
                                          : `Enregistrer dans Monday [${selectedLangMeta.shortTag}]`}
                                      </button>
                                    )}
                                    <a
                                      href={visualResult.previewUrl}
                                      download={visualResult.file.name}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                        padding: '7px 11px',
                                        borderRadius: '9px',
                                        border: '1px solid #CBD5E1',
                                        backgroundColor: '#FFFFFF',
                                        color: '#1B4565',
                                        fontSize: '12px',
                                        fontWeight: 700,
                                        textDecoration: 'none',
                                      }}
                                    >
                                      <Download size={13} /> Télécharger
                                    </a>
                                    <a
                                      href={visualResult.previewUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                        padding: '7px 11px',
                                        borderRadius: '9px',
                                        border: '1px solid #CBD5E1',
                                        backgroundColor: '#FFFFFF',
                                        color: '#1B4565',
                                        fontSize: '12px',
                                        fontWeight: 700,
                                        textDecoration: 'none',
                                      }}
                                    >
                                      <ExternalLink size={13} /> Plein écran
                                    </a>
                                  </div>
                                </div>

                                {visualResult.warningMessage && (
                                  <div style={{ fontSize: '11.5px', color: '#B45309', fontWeight: 600 }}>
                                    ℹ️ {visualResult.warningMessage}
                                  </div>
                                )}

                                <iframe
                                  src={visualResult.previewUrl}
                                  title={`Aperçu PDF traduit ${selectedLangMeta.shortTag}`}
                                  style={{
                                    width: '100%',
                                    height: '460px',
                                    borderRadius: '9px',
                                    border: '1px solid #DCEBF5',
                                    backgroundColor: '#F1F5F9',
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        ) : transMode === 'upload' && !isViewerAccount ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                        <div style={{ fontSize: '12px', color: '#475569' }}>
                          Importez un PDF déjà traduit (ex. depuis Canva ou Word) — il sera automatiquement renommé avec la mention{' '}
                          <strong>[{TRANSLATION_LANGS.find((l) => l.code === transLang)?.shortTag}]</strong> et ajouté au document.
                        </div>
                        <input
                          ref={transFileInputRef}
                          type="file"
                          accept="application/pdf,.pdf"
                          style={{ display: 'none' }}
                          onChange={(e) => setTransUploadFile(e.target.files?.[0] || null)}
                        />
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => transFileInputRef.current?.click()}
                            style={{ padding: '8px 13px', borderRadius: '9px', border: '1.5px solid #CFE3F0', backgroundColor: '#FFFFFF', color: '#1B4565', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                          >
                            {transUploadFile ? transUploadFile.name : 'Choisir un PDF traduit…'}
                          </button>
                          <button
                            type="button"
                            disabled={!transUploadFile || uploadingTrans}
                            onClick={() => void handleUploadTranslation()}
                            style={{
                              padding: '8px 15px',
                              borderRadius: '9px',
                              border: 'none',
                              backgroundColor: '#047857',
                              color: '#FFFFFF',
                              fontSize: '12px',
                              fontWeight: 800,
                              cursor: !transUploadFile || uploadingTrans ? 'not-allowed' : 'pointer',
                              opacity: !transUploadFile ? 0.5 : 1,
                            }}
                          >
                            {uploadingTrans ? 'Envoi sur Monday…' : 'Attacher au document'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {/* Extraction automatique du texte du PDF */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565' }}>
                            2. Texte français du document ({transSourceText.length.toLocaleString('fr-FR')} car.)
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <input
                              ref={transLocalPdfExtractRef}
                              type="file"
                              accept="application/pdf,.pdf"
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f && detailDoc) void handleExtractPdfText(detailDoc, f);
                                e.target.value = '';
                              }}
                            />
                            {detailDoc.pdfFiles[0]?.url && (
                              <button
                                type="button"
                                disabled={extractingPdf}
                                onClick={() => void handleExtractPdfText(detailDoc)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 10px',
                                  borderRadius: '8px',
                                  border: '1px solid #B8DCF0',
                                  backgroundColor: '#FFFFFF',
                                  color: '#1B4565',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  cursor: extractingPdf ? 'wait' : 'pointer',
                                }}
                              >
                                {extractingPdf ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} color="#39A9DC" />}
                                Relire le PDF Monday
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={extractingPdf}
                              onClick={() => transLocalPdfExtractRef.current?.click()}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '5px 10px',
                                borderRadius: '8px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
                                color: '#475569',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <Upload size={12} /> Lire un PDF depuis mon PC
                            </button>
                          </div>
                        </div>

                        {extractPdfInfo && (
                          <div
                            style={{
                              fontSize: '11.5px',
                              fontWeight: 700,
                              padding: '7px 10px',
                              borderRadius: '8px',
                              backgroundColor: extractPdfInfo.startsWith('✅') ? '#ECFDF5' : '#FFFBEB',
                              border: `1px solid ${extractPdfInfo.startsWith('✅') ? '#A7F3D0' : '#FDE68A'}`,
                              color: extractPdfInfo.startsWith('✅') ? '#047857' : '#92400E',
                            }}
                          >
                            {extractPdfInfo}
                          </div>
                        )}

                        <textarea
                          rows={5}
                          value={transSourceText}
                          onChange={(e) => setTransSourceText(e.target.value)}
                          placeholder="Le texte du PDF s’affiche ici automatiquement (ou collez votre texte français)…"
                          style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            padding: '9px 11px',
                            borderRadius: '9px',
                            border: '1.5px solid #CFE3F0',
                            backgroundColor: '#FFFFFF',
                            fontSize: '12.5px',
                            fontFamily: 'inherit',
                            color: '#1B4565',
                            lineHeight: 1.5,
                          }}
                        />

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <button
                            type="button"
                            disabled={translating || extractingPdf}
                            onClick={() => void handleRunAutoTranslate()}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '9px 15px',
                              borderRadius: '9px',
                              border: 'none',
                              backgroundColor: '#39A9DC',
                              color: '#FFFFFF',
                              fontSize: '12.5px',
                              fontWeight: 800,
                              cursor: translating ? 'wait' : 'pointer',
                            }}
                          >
                            {translating ? <Loader2 size={14} className="animate-spin" /> : <Languages size={14} />}
                            {translating
                              ? 'Traduction en cours…'
                              : `Traduire en ${TRANSLATION_LANGS.find((l) => l.code === transLang)?.label}`}
                          </button>

                          {(transResultTitle || transResultText) && !isViewerAccount && (
                            <button
                              type="button"
                              disabled={savingGeneratedPdf}
                              onClick={() => void handleSaveGeneratedTranslationPdf()}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '9px 15px',
                                borderRadius: '9px',
                                border: 'none',
                                backgroundColor: '#047857',
                                color: '#FFFFFF',
                                fontSize: '12.5px',
                                fontWeight: 800,
                                cursor: savingGeneratedPdf ? 'wait' : 'pointer',
                              }}
                            >
                              {savingGeneratedPdf ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                              {savingGeneratedPdf
                                ? 'Génération & envoi PDF…'
                                : `Générer le PDF [${TRANSLATION_LANGS.find((l) => l.code === transLang)?.shortTag}] & enregistrer dans Monday`}
                            </button>
                          )}

                          {(transResultTitle || transResultText) && (
                            <button
                              type="button"
                              onClick={() =>
                                openPrintableTranslatedSheet({
                                  doc: detailDoc,
                                  lang: TRANSLATION_LANGS.find((l) => l.code === transLang) || TRANSLATION_LANGS[0],
                                  translatedTitle: transResultTitle,
                                  translatedContent: transResultText,
                                })
                              }
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '8px 12px',
                                borderRadius: '9px',
                                border: '1px solid #CBD5E1',
                                backgroundColor: '#FFFFFF',
                                color: '#1B4565',
                                fontSize: '12px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <Printer size={13} /> Aperçu / Imprimer
                            </button>
                          )}
                        </div>

                        {(transResultTitle || transResultText) && (
                          <div style={{ padding: '12px 13px', borderRadius: '10px', backgroundColor: '#FFFFFF', border: '1.5px solid #A7F3D0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ fontSize: '11px', fontWeight: 800, color: '#047857', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                              Résultat traduit (modifiable avant génération du PDF)
                            </div>
                            <input
                              type="text"
                              value={transResultTitle}
                              onChange={(e) => setTransResultTitle(e.target.value)}
                              style={{
                                width: '100%',
                                boxSizing: 'border-box',
                                padding: '6px 9px',
                                borderRadius: '7px',
                                border: '1px solid #D1FAE5',
                                fontSize: '13px',
                                fontWeight: 800,
                                color: '#065F46',
                              }}
                            />
                            <textarea
                              rows={5}
                              value={transResultText}
                              onChange={(e) => setTransResultText(e.target.value)}
                              style={{
                                width: '100%',
                                boxSizing: 'border-box',
                                padding: '7px 9px',
                                borderRadius: '7px',
                                border: '1px solid #E2EEF6',
                                fontSize: '12.5px',
                                color: '#1B4565',
                                fontFamily: 'inherit',
                                lineHeight: 1.55,
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                      </div>
                    );
                  })()}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
