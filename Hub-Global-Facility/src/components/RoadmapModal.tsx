import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Lightbulb,
  ListChecks,
  Plus,
  PlusCircle,
  ListTodo,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Send,
  Search,
  Sparkles,
  X,
  User,
  Calendar,
  Building2,
  Globe,
  Megaphone,
  Wrench,
  Truck,
  FileSpreadsheet,
  Trash2,
  Check,
  TrendingUp,
  Paperclip,
  ExternalLink,
  UploadCloud,
  FileText,
  Pencil,
  Save,
  MessageSquare,
  MessageCircle,
  CornerDownRight,
  ChevronDown,
  ChevronUp,
  Layers,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { isAdminUser } from '../services/permissionsService';
import { BrandingMap, getRoadmapConfig } from '../services/brandingService';
import {
  MondayDirectoryUser,
  buildMentionHtmlBody,
  fetchMondayUsers,
  notifyMentionedUsers,
} from '../services/inboxService';
import {
  MentionPickerPopover,
  MentionedChipsBar,
  applyMentionToValue,
  getMentionCandidates,
  removeMentionFromValue,
  renderTextWithMentionPills,
} from './MentionPickerPopover';

export interface RoadmapComment {
  id: string;
  text: string;
  authorName: string;
  createdAt: string;
}

export interface RoadmapSubitem {
  id: string;
  name: string;
  done: boolean;
  status: string;
}

export interface RoadmapItem {
  id: string;
  name: string;
  groupTitle: string; // 'Tache à faire' ou 'Tâches effectuées'
  groupId: string;
  priority: '1 (Urgent)' | '2 (Normal)' | '3 (Basse)' | string;
  status: 'En cours' | 'Fait' | 'Bloqué' | string;
  description: string;
  author: string;
  workspace: string; // 'Animatrices', 'Gros Matos', 'Suivi Vehicules', 'Enchantement client'
  date: string;
  doneAt?: string;
  timeline: string;
  fileUrl?: string;
  fileName?: string;
  updatesCount?: number;
  subitems: RoadmapSubitem[];
  assignees?: Array<{ id: string; name: string }>;
}

interface RoadmapModalProps {
  isOpen: boolean;
  onClose: () => void;
  monday: any;
  currentUserName?: string;
  currentUserEmail?: string;
  isAdmin?: boolean;
  isViewerAccount?: boolean;
  branding?: BrandingMap;
  canManageConfig?: boolean;
  onOpenRoadmapConfig?: () => void;
  initialTab?: 'form' | 'list' | 'my_ideas' | 'company_ideas';
}

const BOARD_ROADMAP_ID = 5105479748;
const BOARD_ROADMAP_SUBITEMS_ID = 5105480039;
const SUBITEM_STATUS_COL_ID = 'color_mm7y3ada';
const PEOPLE_COL_ID = 'multiple_person_mm9njpgb';
const GROUP_TODO_ID = 'group_mm7y5mjp'; // Tache à faire
const GROUP_DONE_ID = 'group_mm7y1vv8'; // Tâches effectuées
const ROADMAP_WORKFORM_EMBED_BASE = 'https://forms.monday.com/forms/embed/d7bf2544dbc4eed8edcdfeed4954216c?r=euc1';

const ROADMAP_ICON_MAP: Record<string, any> = {
  globe: Globe,
  megaphone: Megaphone,
  building: Building2,
  wrench: Wrench,
  truck: Truck,
  file: FileSpreadsheet,
  shield: Shield,
  users: Users,
  trending: TrendingUp,
  sparkles: Sparkles,
  trash: Trash2,
  alert: AlertTriangle,
  layers: Layers,
};

function resolveRoadmapIcon(iconKey?: string) {
  return (iconKey && ROADMAP_ICON_MAP[iconKey]) || Layers;
}

// Cache mémoire court (2 min) pour éviter de recharger la Roadmap à chaque ouverture/fermeture de modale
let roadmapCache: { ts: number; data: RoadmapItem[] } | null = null;
const ROADMAP_CACHE_TTL_MS = 2 * 60 * 1000;

const resolveRoadmapTab = (t?: 'form' | 'list' | 'my_ideas' | 'company_ideas'): 'my_ideas' | 'company_ideas' | 'form' => {
  if (t === 'form') return 'form';
  if (t === 'my_ideas') return 'my_ideas';
  return 'company_ideas';
};

export default function RoadmapModal({
  isOpen,
  onClose,
  monday,
  currentUserName = '',
  currentUserEmail = '',
  isAdmin = false,
  isViewerAccount = false,
  branding,
  canManageConfig = false,
  onOpenRoadmapConfig,
  initialTab = 'company_ideas',
}: RoadmapModalProps) {
  const { poles: dynamicPoles, types: dynamicTypes } = useMemo(() => getRoadmapConfig(branding), [branding]);
  const POLE_OPTIONS = useMemo(
    () => dynamicPoles.map((p) => ({ ...p, icon: resolveRoadmapIcon(p.iconKey) })),
    [dynamicPoles]
  );
  const TYPE_OPTIONS = useMemo(
    () => dynamicTypes.map((t) => ({ ...t, icon: resolveRoadmapIcon(t.iconKey) })),
    [dynamicTypes]
  );
  const [activeTab, setActiveTab] = useState<'my_ideas' | 'company_ideas' | 'form'>(() => resolveRoadmapTab(initialTab));
  const [items, setItems] = useState<RoadmapItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [workFormStep, setWorkFormStep] = useState<{
    titre: string;
    desc: string;
    pole: string;
    prio: string;
  } | null>(null);
  const [successSent, setSuccessSent] = useState(false);
  const [successMode, setSuccessMode] = useState<'create' | 'edit'>('create');
  const [editingItem, setEditingItem] = useState<RoadmapItem | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Système de commentaires / retours d'échanges sur les demandes
  const [expandedCommentsItemId, setExpandedCommentsItemId] = useState<string | null>(null);
  const [itemComments, setItemComments] = useState<Record<string, RoadmapComment[]>>({});
  const [loadingCommentsItemId, setLoadingCommentsItemId] = useState<string | null>(null);
  const [newCommentText, setNewCommentText] = useState<Record<string, string>>({});
  const [submittingCommentItemId, setSubmittingCommentItemId] = useState<string | null>(null);
  const [directoryUsers, setDirectoryUsers] = useState<MondayDirectoryUser[]>([]);
  const [titleMentionIdx, setTitleMentionIdx] = useState(0);
  const [descMentionIdx, setDescMentionIdx] = useState(0);
  const [commentMentionIdx, setCommentMentionIdx] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    fetchMondayUsers(monday).then(setDirectoryUsers).catch(() => {});
  }, [isOpen, monday]);

  const handleMentionKeyDown = (
    e: React.KeyboardEvent,
    candidates: MondayDirectoryUser[],
    activeIdx: number,
    setActiveIdx: React.Dispatch<React.SetStateAction<number>>,
    onPick: (u: MondayDirectoryUser) => void
  ): boolean => {
    if (candidates.length === 0) return false;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => (prev + 1) % candidates.length);
      return true;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) => (prev - 1 + candidates.length) % candidates.length);
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const target = candidates[Math.min(activeIdx, candidates.length - 1)];
      if (target) onPick(target);
      setActiveIdx(0);
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      return true;
    }
    return false;
  };

  // Sous-tâches (sous-éléments Monday 5105480039) + barre de progression %
  const [expandedSubitemsIds, setExpandedSubitemsIds] = useState<Record<string, boolean>>({});
  const [newSubitemText, setNewSubitemText] = useState<Record<string, string>>({});
  const [addingSubitemParentId, setAddingSubitemParentId] = useState<string | null>(null);
  const [togglingSubitemId, setTogglingSubitemId] = useState<string | null>(null);

  // Droits d'administration stricts : uniquement Guillaume Daniel & Laurent GUILLOU
  const isManager = useMemo(() => {
    return Boolean(isAdmin) || isAdminUser(currentUserName, currentUserEmail);
  }, [isAdmin, currentUserName, currentUserEmail]);

  // Filtres onglet Roadmap
  const [search, setSearch] = useState('');
  const [selectedPoleFilter, setSelectedPoleFilter] = useState<string>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<'all' | 'todo' | 'done' | 'mine' | 'assigned'>('all');

  // Champs du formulaire (le nom du demandeur est 100% automatique via currentUserName)
  const [typeDemande, setTypeDemande] = useState<string>('adjust');
  const [poleConcerne, setPoleConcerne] = useState<string>('Animatrices');
  const [titre, setTitre] = useState('');
  const [description, setDescription] = useState('');
  const [priorite, setPriorite] = useState<'1 (Urgent)' | '2 (Normal)' | '3 (Basse)'>('2 (Normal)');
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([]);

  const ensureAssigneeId = (id: string) => {
    setSelectedAssigneeIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  // Plage de temps souhaitée pour le diagramme de Gantt
  const todayIso = new Date().toISOString().slice(0, 10);
  const defaultEndIso = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const [dateDebut, setDateDebut] = useState(todayIso);
  const [dateFin, setDateFin] = useState(defaultEndIso);

  // Pièce jointe / Document (PDF, Word, Excel, Images...)
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sous-tâches brouillon dès la création (ou ajoutées pendant la modification d'une idée)
  const [draftSubtasks, setDraftSubtasks] = useState<string[]>([]);
  const [draftSubtaskInput, setDraftSubtaskInput] = useState<string>('');

  const handleAddDraftSubtask = () => {
    const clean = draftSubtaskInput.trim();
    if (!clean) return;
    setDraftSubtasks((prev) => [...prev, clean]);
    setDraftSubtaskInput('');
  };

  // Auto-redimensionnement du champ Précisions + dépliage des descriptions longues
  const descTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [expandedDescIds, setExpandedDescIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const el = descTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 116), 380);
    el.style.height = `${nextHeight}px`;
  }, [description, activeTab, isOpen]);

  // Formate proprement les textes longs (conserve les retours à la ligne + aère les listes numérotées/puces)
  const formatDescriptionLines = (raw: string): string[] => {
    if (!raw) return [];
    let normalized = raw.replace(/\r\n/g, '\n').trim();
    // Si Monday a aplati les retours à la ligne d'un texte structuré, on restaure une lecture aérée
    if (!normalized.includes('\n') && normalized.length > 180) {
      normalized = normalized
        .replace(/\s+(?=\d+\.\s+[A-ZÀ-Ÿ])/g, '\n\n')
        .replace(/\s+-\s+(?=[A-ZÀ-Ÿ0-9~])/g, '\n• ');
    }
    return normalized
      .split('\n')
      .map((l) => l.trimEnd());
  };

  // Upload d'un fichier vers Monday via la colonne file_mm7wtnz1
  const uploadFileToMonday = async (itemId: string | number, file: File): Promise<boolean> => {
    const mutation = `mutation ($file: File!) {
      add_file_to_column(item_id: ${itemId}, column_id: "file_mm7wtnz1", file: $file) {
        id
        name
      }
    }`;

    // 1. Essai via SDK monday.api
    try {
      const res: any = await (monday as any).api(mutation, {
        variables: { file },
      });
      if (res?.data?.add_file_to_column?.id) {
        return true;
      }
    } catch (sdkErr) {
      console.warn('Tentative monday.api échouée pour fichier, fallback fetch:', sdkErr);
    }

    // 2. Fallback direct via fetch https://api.monday.com/v2/file
    try {
      let token = '';
      try {
        const sessionRes: any = await (monday as any).get('sessionToken');
        token = sessionRes?.data || '';
      } catch {}

      const formData = new FormData();
      formData.append('query', mutation);
      formData.append('variables[file]', file);

      const headers: Record<string, string> = {
        'API-Version': '2024-04',
      };
      if (token) {
        headers['Authorization'] = token;
      }

      const res = await fetch('https://api.monday.com/v2/file', {
        method: 'POST',
        headers,
        body: formData,
      });
      const json = await res.json();
      if (json?.data?.add_file_to_column?.id) {
        return true;
      }
    } catch (fetchErr) {
      console.warn('Erreur fallback fetch /v2/file:', fetchErr);
    }

    return false;
  };

  const handlePresetTimeline = (days: number) => {
    const start = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    setDateDebut(start);
    setDateFin(end);
  };

  const resetForm = () => {
    setEditingItem(null);
    setTypeDemande('adjust');
    setPoleConcerne('Animatrices');
    setTitre('');
    setDescription('');
    setPriorite('2 (Normal)');
    setDateDebut(new Date().toISOString().slice(0, 10));
    setDateFin(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    setAttachedFile(null);
    setDraftSubtasks([]);
    setDraftSubtaskInput('');
    setSelectedAssigneeIds([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const startEditItem = (item: RoadmapItem) => {
    // Détecte un éventuel préfixe [Ajustement], [Nouvelle idée], [À retirer], [Signalement de bug]
    let detectedType = 'adjust';
    let cleanTitle = item.name.trim();
    const prefixMatch = cleanTitle.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (prefixMatch) {
      const pText = prefixMatch[1].toLowerCase();
      if (pText.includes('nouvelle') || pText.includes('fonction') || pText.includes('idée') || pText.includes('idee')) {
        detectedType = 'feat';
      } else if (pText.includes('retirer') || pText.includes('simplif')) {
        detectedType = 'remove';
      } else if (pText.includes('bug') || pText.includes('signalement')) {
        detectedType = 'bug';
      } else {
        detectedType = 'adjust';
      }
      cleanTitle = prefixMatch[2].trim() || cleanTitle;
    }

    const matchedPole =
      POLE_OPTIONS.find((p) => item.workspace.toLowerCase().includes(p.id.toLowerCase()))?.id || 'Animatrices';

    const matchedPriority: '1 (Urgent)' | '2 (Normal)' | '3 (Basse)' = item.priority.includes('1')
      ? '1 (Urgent)'
      : item.priority.includes('3')
      ? '3 (Basse)'
      : '2 (Normal)';

    const tlMatch = item.timeline.match(/(\d{4}-\d{2}-\d{2})\s*[-–]\s*(\d{4}-\d{2}-\d{2})/);
    const start = tlMatch ? tlMatch[1] : item.date || new Date().toISOString().slice(0, 10);
    const end = tlMatch ? tlMatch[2] : start;

    setEditingItem(item);
    setTypeDemande(detectedType);
    setPoleConcerne(matchedPole);
    setTitre(cleanTitle);
    setDescription(item.description || '');
    setPriorite(matchedPriority);
    setDateDebut(start);
    setDateFin(end);
    setSelectedAssigneeIds((item.assignees || []).map((a) => a.id).filter(Boolean));
    setAttachedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setSuccessSent(false);
    setActiveTab('form');
  };

  const cancelEdit = () => {
    resetForm();
    setActiveTab('my_ideas');
  };

  // Synchronisation onglet initial
  useEffect(() => {
    if (isOpen) {
      setEditingItem(null);
      setSuccessSent(false);
      setActiveTab(resolveRoadmapTab(initialTab));
      loadRoadmap();
    }
  }, [isOpen, initialTab]);

  // Charger les données du tableau Roadmap Monday (avec cache 2 min sauf si forceRefresh)
  const loadRoadmap = async (forceRefresh = false) => {
    if (!forceRefresh && roadmapCache && Date.now() - roadmapCache.ts < ROADMAP_CACHE_TTL_MS) {
      setItems(roadmapCache.data);
      return;
    }
    setLoading(true);
    try {
      const itemFieldsFragment = `
        cursor
        items {
          id
          name
          group { id title }
          updates(limit: 5) {
            id
            body
            text_body
            created_at
            creator {
              id
              name
            }
          }
          subitems {
            id
            name
            column_values(ids: ["${SUBITEM_STATUS_COL_ID}"]) {
              id
              text
            }
          }
          column_values(ids: [
            "file_mm7wtnz1",
            "dropdown_mm978xpa",
            "short_text2v8w5gvp",
            "color_mm7yntfh",
            "status",
            "multi_selectp70jvoio",
            "date_mm7yphvc",
            "timerange_mm7wqn4x",
            "${PEOPLE_COL_ID}"
          ]) {
            id
            text
            value
            ... on FileValue {
              files {
                ... on FileAssetValue {
                  name
                  asset {
                    url
                    public_url
                  }
                }
              }
            }
          }
        }
      `;

      const firstQuery = `query {
        boards(ids: [${BOARD_ROADMAP_ID}]) {
          items_page(limit: 500) {
            ${itemFieldsFragment}
          }
        }
      }`;

      const firstRes: any = await monday.api(firstQuery);
      const firstPage = firstRes?.data?.boards?.[0]?.items_page;
      const rawItems: any[] = [...(firstPage?.items || [])];
      let cursor: string | null = firstPage?.cursor || null;

      while (cursor) {
        const nextQuery = `query ($cursor: String!) {
          next_items_page(limit: 500, cursor: $cursor) {
            ${itemFieldsFragment}
          }
        }`;
        const nextRes: any = await monday.api(nextQuery, { variables: { cursor } });
        const nextPage = nextRes?.data?.next_items_page;
        if (nextPage?.items?.length) {
          rawItems.push(...nextPage.items);
        }
        cursor = nextPage?.cursor || null;
      }

      const parsed: RoadmapItem[] = rawItems.map((it: any) => {
        const valMap = new Map<string, string>();
        let fileUrl = '';
        let fileName = '';
        let statusChangedAt = '';
        let parsedAssignees: Array<{ id: string; name: string }> = [];

        it.column_values?.forEach((cv: any) => {
          if (cv.id && cv.text) valMap.set(cv.id, cv.text);
          if (cv.id === PEOPLE_COL_ID) {
            const textNames = String(cv.text || '')
              .split(',')
              .map((s: string) => s.trim())
              .filter(Boolean);
            let ids: string[] = [];
            if (cv.value) {
              try {
                const p = JSON.parse(cv.value);
                if (Array.isArray(p?.personsAndTeams)) {
                  ids = p.personsAndTeams
                    .filter((x: any) => !x.kind || x.kind === 'person')
                    .map((x: any) => String(x.id));
                }
              } catch {}
            }
            if (ids.length > 0) {
              parsedAssignees = ids.map((id, idx) => ({
                id,
                name: textNames[idx] || '',
              }));
            } else if (textNames.length > 0) {
              parsedAssignees = textNames.map((name) => ({ id: '', name }));
            }
          }
          if (cv.id === 'status' && cv.value) {
            try {
              const stParsed = JSON.parse(cv.value);
              if (typeof stParsed?.changed_at === 'string' && stParsed.changed_at) {
                const d = new Date(stParsed.changed_at);
                if (!Number.isNaN(d.getTime())) {
                  statusChangedAt = d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
                }
              }
            } catch {}
          }
          if (cv.id === 'file_mm7wtnz1') {
            if (cv.files && cv.files.length > 0) {
              const f = cv.files[0];
              fileName = f.name || '';
              fileUrl = f.asset?.public_url || f.asset?.url || cv.text || '';
            } else if (cv.value) {
              try {
                const parsed = JSON.parse(cv.value);
                if (parsed?.files && parsed.files.length > 0) {
                  fileName = parsed.files[0]?.name || '';
                }
              } catch {}
              fileUrl = cv.text || '';
            } else if (cv.text) {
              fileUrl = cv.text;
              const parts = cv.text.split('/');
              fileName = decodeURIComponent(parts[parts.length - 1] || 'Document joint');
            }
          }
        });

        const authorFromCol = valMap.get('dropdown_mm978xpa') || '';
        const rawDesc = valMap.get('short_text2v8w5gvp') || '';
        let author = authorFromCol;
        let cleanDesc = rawDesc;
        if (!author && rawDesc.startsWith('Demandé par :')) {
          const parts = rawDesc.split('|');
          author = parts[0].replace('Demandé par :', '').trim();
          cleanDesc = parts.slice(1).join('|').trim();
        }

        const updatesList: RoadmapComment[] = (it.updates || []).map((u: any) => ({
          id: u.id,
          text: u.text_body || (u.body ? u.body.replace(/<[^>]+>/g, '').trim() : ''),
          authorName: u.creator?.name || 'Collaborateur',
          createdAt: u.created_at || '',
        }));

        if (updatesList.length > 0) {
          setItemComments((prev) => ({
            ...prev,
            [it.id]: updatesList,
          }));
        }

        const stVal = valMap.get('status') || 'En cours';
        const isDoneItem = /effectu|fait/i.test(it.group?.title || '') || stVal === 'Fait';

        const parsedSubitems: RoadmapSubitem[] = Array.isArray(it.subitems)
          ? it.subitems.map((sub: any) => {
              const subStatus =
                sub.column_values?.find((c: any) => c.id === SUBITEM_STATUS_COL_ID)?.text || 'En cours';
              return {
                id: String(sub.id),
                name: String(sub.name || '').trim(),
                status: subStatus,
                done: /fait|done|termin|livr/i.test(subStatus),
              };
            })
          : [];

        return {
          id: it.id,
          name: it.name || 'Sans titre',
          groupTitle: it.group?.title || 'Tache à faire',
          groupId: it.group?.id || '',
          priority: (valMap.get('color_mm7yntfh') as any) || '2 (Normal)',
          status: stVal,
          description: cleanDesc,
          author: author,
          workspace: valMap.get('multi_selectp70jvoio') || 'Général',
          date: valMap.get('date_mm7yphvc') || '',
          doneAt: isDoneItem ? statusChangedAt : '',
          timeline: valMap.get('timerange_mm7wqn4x') || '',
          fileUrl,
          fileName,
          updatesCount: (it.updates || []).length,
          subitems: parsedSubitems,
          assignees: parsedAssignees,
        };
      });

      roadmapCache = { ts: Date.now(), data: parsed };
      setItems(parsed);
    } catch (err) {
      console.error('Erreur chargement Roadmap:', err);
    } finally {
      setLoading(false);
    }
  };

  // Cocher / décocher une demande (Marquer comme Fait / En cours) - RÉSERVÉ À GUILLAUME
  const handleToggleItemStatus = async (item: RoadmapItem) => {
    if (!isManager) return;
    const isCurrentlyDone = /effectu|fait/i.test(item.groupTitle) || item.status === 'Fait';
    const newStatus = isCurrentlyDone ? 'En cours' : 'Fait';
    const newGroupId = isCurrentlyDone ? GROUP_TODO_ID : GROUP_DONE_ID;
    const newGroupTitle = isCurrentlyDone ? 'Tache à faire' : 'Tâches effectuées';

    setUpdatingId(item.id);

    // Mise à jour optimiste instantanée dans l'UI
    const todayFr = new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    setItems((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              status: newStatus,
              groupId: newGroupId,
              groupTitle: newGroupTitle,
              doneAt: newStatus === 'Fait' ? todayFr : '',
            }
          : it
      )
    );

    // Mise à jour en tâche de fond sur Monday
    try {
      const mutation = `mutation ($itemId: ID!) {
        change_simple_column_value(
          board_id: ${BOARD_ROADMAP_ID},
          item_id: $itemId,
          column_id: "status",
          value: "${newStatus}"
        ) {
          id
        }
        move_item_to_group(
          item_id: $itemId,
          group_id: "${newGroupId}"
        ) {
          id
        }
      }`;

      await monday.api(mutation, { variables: { itemId: item.id } });
      roadmapCache = null;
    } catch (err) {
      console.error('Erreur mise à jour statut Monday:', err);
      // Restaurer les données en cas d'erreur
      await loadRoadmap(true);
    } finally {
      setUpdatingId(null);
    }
  };

  // Supprimer (archiver sur Monday) une idée — strictement réservé à son auteur ou aux Admins
  const handleDeleteItem = async (item: RoadmapItem) => {
    if (!isManager && !isItemMine(item)) return;
    setDeletingId(item.id);
    setConfirmDeleteId(null);
    const prevItems = items;
    setItems((prev) => prev.filter((it) => it.id !== item.id));
    if (editingItem?.id === item.id) {
      setEditingItem(null);
    }

    try {
      const mutation = `mutation ($itemId: ID!) {
        archive_item(item_id: $itemId) {
          id
        }
      }`;
      await monday.api(mutation, { variables: { itemId: item.id } });
      roadmapCache = null;
    } catch (err) {
      console.error('Erreur suppression idée Roadmap:', err);
      setItems(prevItems);
    } finally {
      setDeletingId(null);
    }
  };

  // Sous-tâches : ajouter, cocher Fait/En cours, supprimer
  const handleAddSubitem = async (parentItem: RoadmapItem) => {
    const label = (newSubitemText[parentItem.id] || '').trim();
    if (!label) return;
    if (!isManager && !isItemMine(parentItem)) return;

    setAddingSubitemParentId(parentItem.id);
    try {
      const colVals = JSON.stringify({ [SUBITEM_STATUS_COL_ID]: { label: 'En cours' } });
      const mut = `mutation ($parentId: ID!, $name: String!, $vals: JSON!) {
        create_subitem(parent_item_id: $parentId, item_name: $name, column_values: $vals) {
          id
          name
        }
      }`;
      const res: any = await monday.api(mut, {
        variables: { parentId: parentItem.id, name: label, vals: colVals },
      });
      const created = res?.data?.create_subitem;
      if (created?.id) {
        const newSub: RoadmapSubitem = {
          id: String(created.id),
          name: String(created.name || label),
          status: 'En cours',
          done: false,
        };
        setItems((prev) =>
          prev.map((it) =>
            it.id === parentItem.id ? { ...it, subitems: [...(it.subitems || []), newSub] } : it
          )
        );
        setNewSubitemText((prev) => ({ ...prev, [parentItem.id]: '' }));
        roadmapCache = null;
      }
    } catch (err) {
      console.error('Erreur création sous-tâche Roadmap:', err);
    } finally {
      setAddingSubitemParentId(null);
    }
  };

  const handleToggleSubitem = async (parentItem: RoadmapItem, sub: RoadmapSubitem) => {
    if (!isManager) return;
    const nextDone = !sub.done;
    const nextStatus = nextDone ? 'Fait' : 'En cours';
    setTogglingSubitemId(sub.id);

    setItems((prev) =>
      prev.map((it) =>
        it.id === parentItem.id
          ? {
              ...it,
              subitems: (it.subitems || []).map((s) =>
                s.id === sub.id ? { ...s, done: nextDone, status: nextStatus } : s
              ),
            }
          : it
      )
    );

    try {
      const mut = `mutation ($subId: ID!) {
        change_simple_column_value(
          board_id: ${BOARD_ROADMAP_SUBITEMS_ID},
          item_id: $subId,
          column_id: "${SUBITEM_STATUS_COL_ID}",
          value: "${nextStatus}"
        ) {
          id
        }
      }`;
      await monday.api(mut, { variables: { subId: sub.id } });
      roadmapCache = null;
    } catch (err) {
      console.error('Erreur mise à jour sous-tâche:', err);
      await loadRoadmap(true);
    } finally {
      setTogglingSubitemId(null);
    }
  };

  const handleArchiveSubitem = async (parentItem: RoadmapItem, sub: RoadmapSubitem) => {
    if (!isManager && !isItemMine(parentItem)) return;
    setTogglingSubitemId(sub.id);
    const prevItems = items;
    setItems((prev) =>
      prev.map((it) =>
        it.id === parentItem.id
          ? { ...it, subitems: (it.subitems || []).filter((s) => s.id !== sub.id) }
          : it
      )
    );
    try {
      await monday.api(`mutation ($subId: ID!) { archive_item(item_id: $subId) { id } }`, {
        variables: { subId: sub.id },
      });
      roadmapCache = null;
    } catch (err) {
      console.error('Erreur archivage sous-tâche:', err);
      setItems(prevItems);
    } finally {
      setTogglingSubitemId(null);
    }
  };

  // Charger les commentaires (updates) d'une demande
  const handleLoadItemComments = async (itemId: string) => {
    setLoadingCommentsItemId(itemId);
    try {
      const q = `query {
        items(ids: [${itemId}]) {
          updates(limit: 20) {
            id
            body
            text_body
            created_at
            creator {
              id
              name
            }
          }
        }
      }`;
      const res: any = await monday.api(q);
      const rawUpdates = res?.data?.items?.[0]?.updates || [];
      const parsed: RoadmapComment[] = rawUpdates.map((u: any) => ({
        id: u.id,
        text: u.text_body || (u.body ? u.body.replace(/<[^>]+>/g, '').trim() : ''),
        authorName: u.creator?.name || 'Collaborateur',
        createdAt: u.created_at || '',
      }));
      setItemComments((prev) => ({
        ...prev,
        [itemId]: parsed,
      }));
    } catch (err) {
      console.error('Erreur chargement updates demande:', err);
    } finally {
      setLoadingCommentsItemId(null);
    }
  };

  // Toggle du panneau de discussion d'une demande
  const toggleComments = (itemId: string) => {
    if (expandedCommentsItemId === itemId) {
      setExpandedCommentsItemId(null);
    } else {
      setExpandedCommentsItemId(itemId);
      handleLoadItemComments(itemId);
    }
  };

  // Poster un nouveau commentaire / update sur Monday
  const handleAddComment = async (itemId: string) => {
    const text = (newCommentText[itemId] || '').trim();
    if (!text) return;

    setSubmittingCommentItemId(itemId);
    const author = currentUserName && currentUserName !== 'Utilisateur' ? currentUserName.trim() : 'Collaborateur';
    const optimisticComment: RoadmapComment = {
      id: `temp-${Date.now()}`,
      text: text,
      authorName: author,
      createdAt: new Date().toISOString(),
    };

    // Ajout optimiste
    setItemComments((prev) => ({
      ...prev,
      [itemId]: [...(prev[itemId] || []), optimisticComment],
    }));
    setNewCommentText((prev) => ({ ...prev, [itemId]: '' }));

    // Incrémente le compteur sur la carte
    setItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, updatesCount: (it.updatesCount || 0) + 1 } : it))
    );

    setCommentError(null);
    try {
      const { html, mentioned } = buildMentionHtmlBody(text, directoryUsers);
      const bodyWithAuthor = `<p><strong>${author} :</strong></p>${html}`;
      const mutation = `mutation ($itemId: ID!, $body: String!) {
        create_update(item_id: $itemId, body: $body) {
          id
        }
      }`;
      const res: any = await monday.api(mutation, {
        variables: {
          itemId,
          body: bodyWithAuthor,
        },
      });
      if (res?.errors?.length || !res?.data?.create_update?.id) {
        throw new Error(res?.errors?.[0]?.message || 'Impossible de publier le commentaire (vérifiez vos droits Monday).');
      }
      if (mentioned.length > 0) {
        await notifyMentionedUsers(monday, mentioned, itemId, `${author} vous a mentionné : ${text}`);
      }
      roadmapCache = null;
      // Rechargement frais des commentaires pour obtenir l'id officiel Monday
      await handleLoadItemComments(itemId);
    } catch (err: any) {
      console.error('Erreur ajout commentaire sur Monday:', err);
      // Annuler le commentaire optimiste et informer clairement l'utilisateur
      setItemComments((prev) => ({
        ...prev,
        [itemId]: (prev[itemId] || []).filter((c) => c.id !== optimisticComment.id),
      }));
      setItems((prev) =>
        prev.map((it) => (it.id === itemId ? { ...it, updatesCount: Math.max(0, (it.updatesCount || 1) - 1) } : it))
      );
      setNewCommentText((prev) => ({ ...prev, [itemId]: text }));
      setCommentError(
        isViewerAccount
          ? 'Compte en mode Observateur (lecture seule) : les commentaires directs sont réservés aux comptes Utilisateur sur Monday.'
          : err?.message || 'Impossible de publier ce commentaire sur Monday.'
      );
    } finally {
      setSubmittingCommentItemId(null);
    }
  };

  // Soumission d'une nouvelle demande OU mise à jour d'une demande existante vers Monday
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titre.trim()) return;

    const typeObj = TYPE_OPTIONS.find((t) => t.id === typeDemande);
    const formattedTitle = `[${typeObj?.label.split('/')[0].trim() || 'Demande'}] ${titre.trim()}`;
    const cleanDesc = description.trim();
    const senderName = currentUserName && currentUserName !== 'Utilisateur' ? currentUserName.trim() : '';

    // Compte Observateur : même formulaire Boîte à Idées, puis validation 1 clic dans le WorkForm officiel prérempli (reste 100 % dans le Hub)
    if (isViewerAccount && !editingItem) {
      setSubmitError(null);
      setWorkFormStep({
        titre: formattedTitle,
        desc: senderName
          ? `Proposé par ${senderName}${cleanDesc ? ` : ${cleanDesc}` : ''}`
          : cleanDesc,
        pole: poleConcerne,
        prio: priorite,
      });
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {

      // Fusion des personnes sélectionnées + des @Mentions dans le titre / description
      const { mentioned: inlineMentioned } = buildMentionHtmlBody(`${formattedTitle} ${cleanDesc}`, directoryUsers);
      const mergedAssigneeIdSet = new Set<string>(selectedAssigneeIds.filter(Boolean));
      inlineMentioned.forEach((u) => mergedAssigneeIdSet.add(u.id));
      const finalAssigneeIds = Array.from(mergedAssigneeIdSet);
      const finalAssigneeUsers: MondayDirectoryUser[] = finalAssigneeIds
        .map((id) => directoryUsers.find((u) => u.id === id) || inlineMentioned.find((u) => u.id === id))
        .filter((u): u is MondayDirectoryUser => Boolean(u));

      if (editingItem) {
        // MODE ÉDITION : mise à jour de l'élément existant sur Monday (sans toucher auteur/date/statut)
        const updateColsObj: Record<string, any> = {
          name: formattedTitle,
          short_text2v8w5gvp: cleanDesc,
          color_mm7yntfh: { label: priorite },
          multi_selectp70jvoio: { labels: [poleConcerne] },
          [PEOPLE_COL_ID]: {
            personsAndTeams: finalAssigneeIds
              .map((id) => Number(id))
              .filter((n) => !Number.isNaN(n) && n > 0)
              .map((id) => ({ id, kind: 'person' })),
          },
        };

        if (dateDebut && dateFin) {
          updateColsObj.timerange_mm7wqn4x = {
            from: dateDebut,
            to: dateFin >= dateDebut ? dateFin : dateDebut,
          };
        }

        const colVals = JSON.stringify(updateColsObj);
        const mutation = `mutation ($itemId: ID!, $colVals: JSON!) {
          change_multiple_column_values(
            board_id: ${BOARD_ROADMAP_ID},
            item_id: $itemId,
            column_values: $colVals,
            create_labels_if_missing: true
          ) {
            id
            name
          }
        }`;

        const res: any = await monday.api(mutation, {
          variables: {
            itemId: editingItem.id,
            colVals,
          },
        });

        if (res?.errors?.length) {
          throw new Error(res.errors.map((err: any) => err.message).join(' | '));
        }

        // Pièce jointe supplémentaire éventuelle
        if (attachedFile) {
          try {
            await uploadFileToMonday(editingItem.id, attachedFile);
          } catch (upErr) {
            console.error("Erreur d'upload du document sur Monday :", upErr);
          }
        }

        // Sous-tâches supplémentaires éventuelles ajoutées pendant l'édition
        const extraSubs = [...draftSubtasks, ...(draftSubtaskInput.trim() ? [draftSubtaskInput.trim()] : [])];
        if (extraSubs.length > 0) {
          const subColVals = JSON.stringify({ [SUBITEM_STATUS_COL_ID]: { label: 'En cours' } });
          const subMut = `mutation ($parentId: ID!, $name: String!, $vals: JSON!) {
            create_subitem(parent_item_id: $parentId, item_name: $name, column_values: $vals) { id }
          }`;
          for (const subName of extraSubs) {
            try {
              await monday.api(subMut, {
                variables: { parentId: editingItem.id, name: subName, vals: subColVals },
              });
            } catch (subErr) {
              console.warn('Erreur création sous-tâche (édition):', subErr);
            }
          }
        }

        // Notification directe aux personnes nouvellement assignées / @mentionnées
        const prevAssigneeIds = new Set((editingItem.assignees || []).map((a) => a.id));
        const newlyToNotify = finalAssigneeUsers.filter(
          (u) => !prevAssigneeIds.has(u.id) || inlineMentioned.some((m) => m.id === u.id)
        );
        if (newlyToNotify.length > 0) {
          const authorLabel = currentUserName && currentUserName !== 'Utilisateur' ? currentUserName.trim() : 'Collaborateur';
          await notifyMentionedUsers(
            monday,
            newlyToNotify,
            editingItem.id,
            `${authorLabel} vous a identifié sur la demande « ${formattedTitle} »`
          );
        }

        setSuccessMode('edit');
        setSuccessSent(true);
        resetForm();

        roadmapCache = null;
        await loadRoadmap(true);

        setTimeout(() => {
          setSuccessSent(false);
          setActiveTab('my_ideas');
        }, 1400);
        return;
      }

      // MODE CRÉATION : auteur automatiquement injecté via la colonne dédiée "Personne concerné"
      const authorForCol = senderName || 'Collaborateur';
      const nowIso = new Date().toISOString().slice(0, 10);

      const colValsObj: any = {
        short_text2v8w5gvp: cleanDesc,
        dropdown_mm978xpa: { labels: [authorForCol] },
        color_mm7yntfh: { label: priorite },
        status: { label: 'En cours' },
        date_mm7yphvc: { date: nowIso },
        multi_selectp70jvoio: { labels: [poleConcerne] },
      };

      if (finalAssigneeIds.length > 0) {
        colValsObj[PEOPLE_COL_ID] = {
          personsAndTeams: finalAssigneeIds
            .map((id) => Number(id))
            .filter((n) => !Number.isNaN(n) && n > 0)
            .map((id) => ({ id, kind: 'person' })),
        };
      }

      if (dateDebut && dateFin) {
        colValsObj.timerange_mm7wqn4x = {
          from: dateDebut,
          to: dateFin >= dateDebut ? dateFin : dateDebut,
        };
      }

      const colVals = JSON.stringify(colValsObj);

      const mutation = `mutation ($name: String!, $colVals: JSON!) {
        create_item(
          board_id: ${BOARD_ROADMAP_ID},
          group_id: "${GROUP_TODO_ID}",
          item_name: $name,
          column_values: $colVals,
          create_labels_if_missing: true
        ) {
          id
          name
        }
      }`;

      const res: any = await monday.api(mutation, {
        variables: {
          name: formattedTitle.slice(0, 240),
          colVals,
        },
      });

      const newItemId = res?.data?.create_item?.id;
      if (res?.errors?.length || !newItemId) {
        const rawErr = res?.errors?.map((e: any) => e?.message).filter(Boolean).join(' | ');
        throw new Error(rawErr || 'Monday a refusé la création de la demande (vérifiez vos droits d’écriture).');
      }

      // Si une pièce jointe a été sélectionnée, on l'upload directement vers la colonne file_mm7wtnz1
      if (newItemId && attachedFile) {
        try {
          await uploadFileToMonday(newItemId, attachedFile);
        } catch (upErr) {
          console.error("Erreur d'upload du document sur Monday :", upErr);
        }
      }

      // Création automatique des sous-tâches renseignées dès la création de la demande
      const initialSubs = [...draftSubtasks, ...(draftSubtaskInput.trim() ? [draftSubtaskInput.trim()] : [])];
      if (newItemId && initialSubs.length > 0) {
        const subColVals = JSON.stringify({ [SUBITEM_STATUS_COL_ID]: { label: 'En cours' } });
        const subMut = `mutation ($parentId: ID!, $name: String!, $vals: JSON!) {
          create_subitem(parent_item_id: $parentId, item_name: $name, column_values: $vals) { id }
        }`;
        for (const subName of initialSubs) {
          try {
            await monday.api(subMut, {
              variables: { parentId: newItemId, name: subName.slice(0, 240), vals: subColVals },
            });
          } catch (subErr) {
            console.warn('Erreur création sous-tâche à la soumission:', subErr);
          }
        }
      }

      // Notification directe aux personnes assignées / @mentionnées dans la demande
      if (newItemId && finalAssigneeUsers.length > 0) {
        await notifyMentionedUsers(
          monday,
          finalAssigneeUsers,
          newItemId,
          `${authorForCol} vous a identifié sur une nouvelle demande « ${formattedTitle} »`
        );
      }

      // Notification succès
      setSuccessMode('create');
      setSuccessSent(true);
      resetForm();

      // Recharger la liste (invalidation cache)
      roadmapCache = null;
      await loadRoadmap(true);

      setTimeout(() => {
        setSuccessSent(false);
        setActiveTab('my_ideas');
      }, 1500);
    } catch (err: any) {
      console.error('Erreur enregistrement suggestion:', err);
      const msg = String(err?.message || '');
      const isPermErr =
        isViewerAccount ||
        /unauthoriz|permission|view.?only|forbidden|not allowed/i.test(msg);
      setSubmitError(
        isPermErr
          ? 'Votre compte Monday est en mode Observateur (lecture seule) : utilisez le formulaire officiel intégré ci-dessous pour envoyer votre idée directement dans le tableau.'
          : msg || 'Impossible d’enregistrer la demande sur Monday. Réessayez ou utilisez le formulaire officiel.'
      );
      if (isPermErr && !editingItem) {
        setWorkFormStep({
          titre: formattedTitle,
          desc: senderName
            ? `Proposé par ${senderName}${cleanDesc ? ` : ${cleanDesc}` : ''}`
            : cleanDesc,
          pole: poleConcerne,
          prio: priorite,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Helper d'identification des idées appartenant au collaborateur connecté (colonne Auteur ou préfixe WorkForm "Proposé par ...")
  const isItemMine = (it: RoadmapItem) => {
    const norm = (s: string) =>
      (s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const u = norm(currentUserName);
    let auth = norm(it.author);
    if (!auth && it.description) {
      const m = it.description.match(/propos[ée]\s+par\s+([^\n:–—-]{2,60})/i);
      if (m?.[1]) auth = norm(m[1]);
    }
    if (!u || u === 'utilisateur' || u === 'collaborateur' || !auth) return false;
    if (auth === u) return true;

    // Match uniquement sur mots complets (évite qu'un prénom court comme "lea" matche un autre mot)
    const uTokens = u.split(' ').filter((w) => w.length >= 2);
    const authTokens = auth.split(' ').filter((w) => w.length >= 2);
    if (uTokens.length === 0 || authTokens.length === 0) return false;
    // Si l'utilisateur a un prénom + nom, exiger qu'au moins un mot complet corresponde exactement à l'auteur (si auteur mono-mot) ou 2 mots en commun
    if (authTokens.length === 1) {
      return uTokens.includes(authTokens[0]);
    }
    if (uTokens.length === 1) {
      return authTokens.includes(uTokens[0]);
    }
    const common = uTokens.filter((t) => authTokens.includes(t));
    return common.length >= 2;
  };

  const isItemAssignedToMe = (it: RoadmapItem) => {
    const list = it.assignees || [];
    if (list.length === 0) return false;
    const norm = (s: string) =>
      (s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
    const uNorm = norm(currentUserName);
    const uEmail = (currentUserEmail || '').toLowerCase().trim();
    const matchedUser = directoryUsers.find(
      (du) => (uEmail && du.email.toLowerCase().trim() === uEmail) || (uNorm && norm(du.name) === uNorm)
    );
    return list.some((a) => {
      if (matchedUser && a.id && a.id === matchedUser.id) return true;
      const aNorm = norm(a.name);
      return Boolean(uNorm && aNorm && (aNorm === uNorm || aNorm.includes(uNorm) || uNorm.includes(aNorm)));
    });
  };

  // Statistiques Roadmap (toujours calculées pour Mes idées ET pour Toute l'entreprise)
  const stats = useMemo(() => {
    const myItems = items.filter((i) => isItemMine(i));
    const currentSource = activeTab === 'my_ideas' ? myItems : items;

    const todo = currentSource.filter((i) => !/effectu|fait/i.test(i.groupTitle) && i.status !== 'Fait');
    const done = currentSource.filter((i) => /effectu|fait/i.test(i.groupTitle) || i.status === 'Fait');
    const assignedToMe = items.filter(
      (i) => isItemAssignedToMe(i) && !/effectu|fait/i.test(i.groupTitle) && i.status !== 'Fait'
    );

    const companyTodo = items.filter((i) => !/effectu|fait/i.test(i.groupTitle) && i.status !== 'Fait').length;
    const companyDone = items.filter((i) => /effectu|fait/i.test(i.groupTitle) || i.status === 'Fait').length;

    return {
      total: currentSource.length,
      companyTotal: items.length,
      todoCount: todo.length,
      doneCount: done.length,
      assignedCount: assignedToMe.length,
      companyTodo,
      companyDone,
      myCount: myItems.length,
      pctDone: items.length > 0 ? Math.round((companyDone / items.length) * 100) : 0,
    };
  }, [items, currentUserName, currentUserEmail, directoryUsers, activeTab]);

  // Filtrage + tri chronologique (du plus récent au plus ancien ; en cours d'abord sur "Toutes")
  const filteredItems = useMemo(() => {
    const parseItemSortKey = (it: RoadmapItem, isDone: boolean): string => {
      // Pour une idée livrée, on privilégie sa date de livraison (JJ/MM/AAAA -> YYYY-MM-DD)
      if (isDone && it.doneAt) {
        const m = it.doneAt.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
        if (m) return `${m[3]}-${m[2]}-${m[1]}`;
      }
      if (it.date && /^\d{4}-\d{2}-\d{2}/.test(it.date)) return it.date.slice(0, 10);
      const tl = it.timeline.match(/(\d{4}-\d{2}-\d{2})/);
      if (tl) return tl[1];
      return '0000-00-00';
    };

    return items
      .filter((it) => {
        const isDone = /effectu|fait/i.test(it.groupTitle) || it.status === 'Fait';

        if (activeTab === 'my_ideas' && !isItemMine(it) && selectedStatusFilter !== 'assigned') {
          return false;
        }

        // Filtre statut
        if (selectedStatusFilter === 'todo' && isDone) return false;
        if (selectedStatusFilter === 'done' && !isDone) return false;
        if (selectedStatusFilter === 'mine' && !isItemMine(it)) return false;
        if (selectedStatusFilter === 'assigned' && (!isItemAssignedToMe(it) || isDone)) return false;

        // Filtre pôle
        if (selectedPoleFilter !== 'all') {
          if (!it.workspace.toLowerCase().includes(selectedPoleFilter.toLowerCase())) return false;
        }

        // Filtre recherche
        if (search.trim()) {
          const s = search.toLowerCase();
          const matchName = it.name.toLowerCase().includes(s);
          const matchDesc = it.description.toLowerCase().includes(s);
          const matchWs = it.workspace.toLowerCase().includes(s);
          const matchAuth = it.author.toLowerCase().includes(s);
          const matchAss = (it.assignees || []).some((a) => a.name.toLowerCase().includes(s));
          if (!matchName && !matchDesc && !matchWs && !matchAuth && !matchAss) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const doneA = /effectu|fait/i.test(a.groupTitle) || a.status === 'Fait';
        const doneB = /effectu|fait/i.test(b.groupTitle) || b.status === 'Fait';
        if (doneA !== doneB) return doneA ? 1 : -1;
        const dateA = parseItemSortKey(a, doneA);
        const dateB = parseItemSortKey(b, doneB);
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        return Number(b.id) - Number(a.id);
      });
  }, [items, activeTab, selectedStatusFilter, selectedPoleFilter, search, currentUserName]);

  if (!isOpen) return null;

  return (
    <div
      className="roadmap-modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.7)',
        backdropFilter: 'blur(6px)',
        zIndex: 300,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        animation: 'fadeIn 0.15s ease-out',
      }}
      onClick={onClose}
    >
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: scale(0.98); }
          to { opacity: 1; transform: scale(1); }
        }
        @media (max-width: 640px) {
          .roadmap-modal-overlay { padding: 8px 8px 96px !important; align-items: flex-start !important; }
          .roadmap-modal-container { max-height: calc(100dvh - 104px) !important; border-radius: 14px !important; }
          .roadmap-header { padding: 10px 14px 8px !important; }
          .roadmap-header-icon { width: 28px !important; height: 28px !important; border-radius: 8px !important; }
          .roadmap-header-icon svg { width: 16px !important; height: 16px !important; }
          .roadmap-header-title { font-size: 14px !important; }
          .roadmap-header-live-badge { font-size: 10px !important; padding: 1px 6px !important; }
          .roadmap-close-btn { top: 8px !important; right: 10px !important; width: 28px !important; height: 28px !important; }
          .roadmap-subtitle { display: none !important; }
          .roadmap-header-kpis {
            display: flex !important;
            flex-direction: row !important;
            align-items: center !important;
            gap: 6px !important;
            margin-top: 6px !important;
            flex-wrap: nowrap !important;
            overflow-x: auto !important;
          }
          .roadmap-kpi-chip {
            width: auto !important;
            padding: 3px 8px !important;
            font-size: 10.5px !important;
            border-radius: 6px !important;
            gap: 4px !important;
            white-space: nowrap !important;
            flex-shrink: 0 !important;
          }
          .roadmap-kpi-label-full { display: none !important; }
          .roadmap-tab-bar { padding: 0 10px !important; }
          .roadmap-tab-button { padding: 9px 12px !important; font-size: 12px !important; gap: 6px !important; }
          .roadmap-body-scroll {
            padding: 12px 14px 100px !important;
            -webkit-overflow-scrolling: touch !important;
          }
          .roadmap-card-header { flex-direction: column !important; align-items: flex-start !important; gap: 8px !important; }
          .roadmap-card-badges { width: 100% !important; justify-content: flex-start !important; }
          .roadmap-filter-bar { flex-direction: column !important; align-items: stretch !important; }
          .roadmap-filter-buttons { overflow-x: auto !important; width: 100% !important; padding-bottom: 4px !important; }
          .roadmap-footer { display: none !important; }
        }
      `}</style>

      <div
        className="roadmap-modal-container modal-spring-in"
        style={{
          width: '920px',
          maxWidth: '100%',
          maxHeight: '90vh',
          backgroundColor: '#FFFFFF',
          borderRadius: '20px',
          boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.42)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1px solid #D7EAF5',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ============================================================== */}
        {/* EN-TÊTE ÉPURÉ & PROFESSIONNEL                                  */}
        {/* ============================================================== */}
        <div
          className="roadmap-header"
          style={{
            padding: '22px 28px',
            backgroundColor: '#1B4565',
            backgroundImage: 'linear-gradient(135deg, #1B4565 0%, #3989B7 100%)',
            color: '#FFFFFF',
            position: 'relative',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            className="roadmap-close-btn"
            onClick={onClose}
            style={{
              position: 'absolute',
              top: '18px',
              right: '18px',
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              backgroundColor: 'rgba(255, 255, 255, 0.12)',
              border: 'none',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background-color 0.15s',
            }}
            title="Fermer"
          >
            <X size={18} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '8px' }}>
            <div
              className="roadmap-header-icon"
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                backgroundColor: 'rgba(245, 158, 11, 0.2)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Lightbulb size={22} color="#FBBF24" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h2 className="roadmap-header-title" style={{ margin: 0, fontSize: '19px', fontWeight: 800, letterSpacing: '-0.3px' }}>
                  Boîte à Idées & Suivi des Améliorations
                </h2>
                <span
                  className="roadmap-header-live-badge"
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '20px',
                    backgroundColor: 'rgba(16, 185, 129, 0.25)',
                    color: '#34D399',
                    border: '1px solid rgba(52, 211, 153, 0.4)',
                  }}
                >
                  ● En direct
                </span>
              </div>
              <p className="roadmap-subtitle" style={{ margin: '3px 0 0 0', fontSize: '12px', color: 'rgba(255, 255, 255, 0.85)', lineHeight: 1.4 }}>
                Consultez vos propres demandes, suivez toutes les idées de l’entreprise et échangez en direct avec l’équipe
              </p>
            </div>
          </div>

          {/* Badges KPI Épurés */}
          <div className="roadmap-header-kpis" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '14px', flexWrap: 'wrap' }}>
            <div
              className="roadmap-kpi-chip"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12px',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <Clock size={14} color="#F59E0B" />
              <span>
                <strong>{stats.todoCount}</strong> <span className="roadmap-kpi-label-full">demandes </span>en cours
              </span>
            </div>

            <div
              className="roadmap-kpi-chip"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12px',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <CheckCircle2 size={14} color="#10B981" />
              <span>
                <strong>{stats.doneCount}</strong> <span className="roadmap-kpi-label-full">déjà </span>livrées
              </span>
            </div>

            <div
              className="roadmap-kpi-chip"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12px',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <TrendingUp size={14} color="#60A5FA" />
              <span>
                <span className="roadmap-kpi-label-full">Avancement global : </span><strong>{stats.pctDone}%</strong>
              </span>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* BARRE D'ONGLETS                                                */}
        {/* ============================================================== */}
        <div
          className="roadmap-tab-bar"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            borderBottom: '1px solid #D7EAF5',
            backgroundColor: '#F4F9FC',
            padding: '0 20px',
            flexShrink: 0,
            minHeight: '48px',
            overflowX: 'auto',
            overflowY: 'hidden',
            scrollbarWidth: 'none',
          }}
        >
          <button
            type="button"
            className="roadmap-tab-button"
            onClick={() => {
              if (editingItem) resetForm();
              setSelectedStatusFilter('all');
              setActiveTab('my_ideas');
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '13px 16px',
              fontSize: '13px',
              fontWeight: 700,
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              color: activeTab === 'my_ideas' ? '#39A9DC' : '#64748B',
              borderBottom: activeTab === 'my_ideas' ? '2.5px solid #39A9DC' : '2.5px solid transparent',
              transition: 'all 0.15s ease',
            }}
          >
            <User size={15} />
            <span>Mes idées ({stats.myCount})</span>
          </button>

          <button
            type="button"
            className="roadmap-tab-button"
            onClick={() => {
              if (editingItem) resetForm();
              setSelectedStatusFilter('all');
              setActiveTab('company_ideas');
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '13px 16px',
              fontSize: '13px',
              fontWeight: 700,
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              color: activeTab === 'company_ideas' ? '#39A9DC' : '#64748B',
              borderBottom: activeTab === 'company_ideas' ? '2.5px solid #39A9DC' : '2.5px solid transparent',
              transition: 'all 0.15s ease',
            }}
          >
            <ListTodo size={15} />
            <span>Idées de l’entreprise ({items.length})</span>
          </button>

          <button
            type="button"
            className="roadmap-tab-button"
            onClick={() => setActiveTab('form')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '13px 16px',
              fontSize: '13px',
              fontWeight: 700,
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              color: activeTab === 'form' ? '#D66927' : '#64748B',
              borderBottom: activeTab === 'form' ? '2.5px solid #D66927' : '2.5px solid transparent',
              transition: 'all 0.15s ease',
            }}
          >
            {editingItem ? <Pencil size={15} /> : <PlusCircle size={15} />}
            <span>{editingItem ? 'Modifier la demande' : 'Proposer une idée'}</span>
          </button>
        </div>

        {/* ============================================================== */}
        {/* CONTENU PRINCIPAL DES ONGLETS                                  */}
        {/* ============================================================== */}
        <div className="roadmap-body-scroll" style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', backgroundColor: '#FFFFFF' }}>
          {/* ------------------------------------------------------------ */}
          {/* ONGLET 1 : MÊME FORMULAIRE POUR TOUS (+ VALIDATION WORKFORM PRÉREMPLI POUR OBSERVATEURS) */}
          {/* ------------------------------------------------------------ */}
          {activeTab === 'form' && (
            <div style={{ maxWidth: workFormStep && !editingItem ? '740px' : '680px', margin: '0 auto' }}>
              {workFormStep && !editingItem ? (
                (() => {
                  const prefillParams = new URLSearchParams();
                  if (workFormStep.titre) prefillParams.set('titre', workFormStep.titre);
                  if (workFormStep.desc) prefillParams.set('desc', workFormStep.desc);
                  if (workFormStep.pole) prefillParams.set('pole', workFormStep.pole);
                  if (workFormStep.prio) prefillParams.set('prio', workFormStep.prio);
                  const qs = prefillParams.toString();
                  const embedUrl = qs ? `${ROADMAP_WORKFORM_EMBED_BASE}&${qs}` : ROADMAP_WORKFORM_EMBED_BASE;
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '10px',
                          padding: '12px 14px',
                          borderRadius: '12px',
                          backgroundColor: '#F0F9FF',
                          border: '1px solid #BAE6FD',
                          fontSize: '12px',
                          color: '#0C4A6E',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 260px' }}>
                          <CheckCircle2 size={16} color="#0284C7" style={{ flexShrink: 0 }} />
                          <span>
                            <strong>Dernière étape (1 clic) :</strong> vos infos sont déjà préremplies ci-dessous — cliquez sur <em>Envoyer ma demande</em> pour enregistrer dans la Roadmap.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={() => setWorkFormStep(null)}
                            style={{
                              padding: '6px 11px',
                              borderRadius: '8px',
                              border: '1px solid #CBD5E1',
                              backgroundColor: '#FFFFFF',
                              color: '#334155',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            ← Modifier
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setWorkFormStep(null);
                              resetForm();
                              roadmapCache = null;
                              void loadRoadmap(true);
                              setActiveTab('company_ideas');
                            }}
                            style={{
                              padding: '6px 12px',
                              borderRadius: '8px',
                              border: 'none',
                              backgroundColor: '#1B4565',
                              color: '#FFFFFF',
                              fontSize: '11.5px',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            J’ai envoyé · Voir la liste
                          </button>
                        </div>
                      </div>
                      <iframe
                        src={embedUrl}
                        title="Validation Boîte à Idées — Formulaire officiel Monday"
                        style={{
                          width: '100%',
                          height: '620px',
                          border: '1px solid #E2EEF6',
                          borderRadius: '14px',
                          backgroundColor: '#FFFFFF',
                        }}
                      />
                    </div>
                  );
                })()
              ) : successSent ? (
                <div
                  style={{
                    padding: '40px 20px',
                    textAlign: 'center',
                    borderRadius: '16px',
                    backgroundColor: '#ECFDF5',
                    border: '1.5px solid #A7F3D0',
                  }}
                >
                  <div
                    style={{
                      width: '56px',
                      height: '56px',
                      borderRadius: '50%',
                      backgroundColor: '#10B981',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      margin: '0 auto 14px auto',
                      boxShadow: '0 8px 18px rgba(16, 185, 129, 0.25)',
                    }}
                  >
                    <Check size={28} />
                  </div>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#065F46' }}>
                    {successMode === 'edit' ? 'Modifications enregistrées avec succès !' : 'Demande enregistrée avec succès !'}
                  </h3>
                  <p style={{ margin: '6px 0 0 0', fontSize: '13px', color: '#047857' }}>
                    {successMode === 'edit'
                      ? 'La demande a été mise à jour en direct sur Monday.com.'
                      : 'Elle apparaît dès maintenant dans la liste pour un suivi direct.'}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  {submitError && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: '10px',
                        flexWrap: 'wrap',
                        padding: '12px 14px',
                        borderRadius: '10px',
                        backgroundColor: '#FEF2F2',
                        border: '1px solid #FECACA',
                        color: '#B91C1C',
                        fontSize: '12px',
                        fontWeight: 700,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', flex: '1 1 260px' }}>
                        <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
                        <span>{submitError}</span>
                      </div>
                      {!editingItem && (
                        <button
                          type="button"
                          onClick={() => {
                            const typeObj = TYPE_OPTIONS.find((t) => t.id === typeDemande);
                            const formatted = `[${typeObj?.label.split('/')[0].trim() || 'Demande'}] ${titre.trim()}`;
                            const sender = currentUserName && currentUserName !== 'Utilisateur' ? currentUserName.trim() : '';
                            setSubmitError(null);
                            setWorkFormStep({
                              titre: formatted,
                              desc: sender
                                ? `Proposé par ${sender}${description.trim() ? ` : ${description.trim()}` : ''}`
                                : description.trim(),
                              pole: poleConcerne,
                              prio: priorite,
                            });
                          }}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '7px',
                            border: '1px solid #FCA5A5',
                            backgroundColor: '#FFFFFF',
                            color: '#B91C1C',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          Valider via le formulaire officiel
                        </button>
                      )}
                    </div>
                  )}
                  {/* Bandeau mode édition OU Badge d'identification automatique */}
                  {editingItem ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '10px',
                        padding: '12px 14px',
                        borderRadius: '10px',
                        backgroundColor: '#EBF6FC',
                        border: '1.5px solid #39A9DC',
                        fontSize: '12px',
                        color: '#1B4565',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <div
                          style={{
                            width: '30px',
                            height: '30px',
                            borderRadius: '50%',
                            backgroundColor: '#39A9DC',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Pencil size={14} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: '12.5px' }}>Modification d’une idée existante</div>
                          <div style={{ fontSize: '11px', color: '#3989B7' }}>
                            {editingItem.author ? `Par ${editingItem.author}` : 'Demande existante'}
                            {editingItem.date ? ` • Créée le ${editingItem.date}` : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={cancelEdit}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '7px',
                          border: '1px solid #93C5FD',
                          backgroundColor: '#FFFFFF',
                          color: '#1B4565',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        fontSize: '12px',
                        color: '#475569',
                      }}
                    >
                      <div
                        style={{
                          width: '28px',
                          height: '28px',
                          borderRadius: '50%',
                          backgroundColor: '#E0F2FE',
                          color: '#0284C7',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '11px',
                        }}
                      >
                        <User size={14} />
                      </div>
                      <div>
                        Demandeur identifié : <strong>{currentUserName || 'Collaborateur connecté'}</strong>
                      </div>
                      <span style={{ marginLeft: 'auto', fontSize: '11px', color: '#10B981', fontWeight: 700 }}>
                        ● Pris en compte
                      </span>
                    </div>
                  )}

                  {/* Type d'intervention */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                        Nature de la demande <span style={{ color: '#EF4444' }}>*</span>
                      </label>
                      {canManageConfig && onOpenRoadmapConfig && (
                        <button
                          type="button"
                          onClick={onOpenRoadmapConfig}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 10px',
                            borderRadius: '999px',
                            border: '1px solid #F7AC37',
                            backgroundColor: '#FEF6E7',
                            color: '#92400E',
                            fontSize: '11px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          <Settings size={12} />
                          <span>Gérer les pôles &amp; natures</span>
                        </button>
                      )}
                    </div>
                    <div className="roadmap-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
                      {TYPE_OPTIONS.map((t) => {
                        const Icon = t.icon;
                        const isSelected = typeDemande === t.id;
                        return (
                          <button
                            type="button"
                            key={t.id}
                            onClick={() => setTypeDemande(t.id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '10px 12px',
                              borderRadius: '10px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              border: isSelected ? `2px solid ${t.color}` : '1px solid #E2E8F0',
                              backgroundColor: isSelected ? `${t.color}12` : '#F8FAFC',
                              color: isSelected ? t.color : '#475569',
                              transition: 'all 0.15s ease',
                              textAlign: 'left',
                            }}
                          >
                            <Icon size={16} />
                            <span>{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pôle concerné */}
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                      Pôle concerné <span style={{ color: '#EF4444' }}>*</span>
                    </label>
                    <div className="roadmap-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
                      {POLE_OPTIONS.map((p) => {
                        const Icon = p.icon;
                        const isSelected = poleConcerne === p.id;
                        return (
                          <button
                            type="button"
                            key={p.id}
                            onClick={() => setPoleConcerne(p.id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '10px 12px',
                              borderRadius: '10px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              border: isSelected ? `2px solid ${p.color}` : '1px solid #E2E8F0',
                              backgroundColor: isSelected ? p.bg : '#F8FAFC',
                              color: isSelected ? p.color : '#475569',
                              transition: 'all 0.15s ease',
                              textAlign: 'left',
                            }}
                          >
                            <Icon size={16} />
                            <span>{p.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Titre de la demande avec auto-complétion @Collaborateur */}
                  {(() => {
                    const titleCandidates = getMentionCandidates(titre, directoryUsers);
                    return (
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                          <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                            Objet de la demande <span style={{ color: '#EF4444' }}>*</span>
                          </label>
                          <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 600 }}>
                            Tapez <strong>@</strong> pour mentionner un collègue
                          </span>
                        </div>
                        <div style={{ position: 'relative' }}>
                          <input
                            type="text"
                            required
                            placeholder="Ex : Demander à @Fiona de tester le Hub QHSE..."
                            value={titre}
                            onChange={(e) => {
                              setTitre(e.target.value);
                              setTitleMentionIdx(0);
                            }}
                            onKeyDown={(e) => {
                              handleMentionKeyDown(e, titleCandidates, titleMentionIdx, setTitleMentionIdx, (u) => {
                                setTitre((prev) => applyMentionToValue(prev, u));
                                ensureAssigneeId(u.id);
                              });
                            }}
                            style={{
                              width: '100%',
                              height: '42px',
                              padding: '0 14px',
                              borderRadius: '10px',
                              border: '1.5px solid #CBD5E1',
                              fontSize: '13px',
                              outline: 'none',
                              boxSizing: 'border-box',
                              transition: 'border-color 0.15s, box-shadow 0.15s',
                            }}
                            onFocus={(e) => {
                              e.target.style.borderColor = '#39A9DC';
                              e.target.style.boxShadow = '0 0 0 3px rgba(57, 169, 220, 0.14)';
                            }}
                            onBlur={(e) => {
                              e.target.style.borderColor = '#CBD5E1';
                              e.target.style.boxShadow = 'none';
                            }}
                          />
                          <MentionPickerPopover
                            candidates={titleCandidates}
                            activeIndex={titleMentionIdx}
                            onActiveIndexChange={setTitleMentionIdx}
                            onSelect={(u) => {
                              setTitre((prev) => applyMentionToValue(prev, u));
                              ensureAssigneeId(u.id);
                              setTitleMentionIdx(0);
                            }}
                            placement="bottom"
                            maxWidth="350px"
                          />
                        </div>
                      </div>
                    );
                  })()}

                  {/* Explication / détails avec auto-complétion @Collaborateur */}
                  {(() => {
                    const descCandidates = getMentionCandidates(description, directoryUsers);
                    return (
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                          <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                            Précisions ou contexte du besoin
                          </label>
                          <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 600 }}>
                            {description.length > 0 ? `${description.length} car. • ` : ''}
                            Tapez <strong>@</strong> pour mentionner un collègue
                          </span>
                        </div>
                        <div style={{ position: 'relative' }}>
                          <textarea
                            ref={descTextareaRef}
                            rows={5}
                            placeholder="Décrivez en quelques mots la situation, les étapes ou ce qui vous ferait gagner du temps au quotidien... (Tapez @Nom pour mentionner un collègue)"
                            value={description}
                            onChange={(e) => {
                              setDescription(e.target.value);
                              setDescMentionIdx(0);
                            }}
                            onKeyDown={(e) => {
                              handleMentionKeyDown(e, descCandidates, descMentionIdx, setDescMentionIdx, (u) => {
                                setDescription((prev) => applyMentionToValue(prev, u));
                                ensureAssigneeId(u.id);
                              });
                            }}
                            style={{
                              width: '100%',
                              minHeight: '116px',
                              maxHeight: '380px',
                              padding: '12px 14px',
                              borderRadius: '10px',
                              border: '1.5px solid #CBD5E1',
                              fontSize: '13px',
                              fontFamily: 'inherit',
                              color: '#1E293B',
                              backgroundColor: '#FFFFFF',
                              outline: 'none',
                              resize: 'vertical',
                              overflowY: 'auto',
                              boxSizing: 'border-box',
                              transition: 'border-color 0.15s, box-shadow 0.15s',
                              lineHeight: 1.55,
                            }}
                            onFocus={(e) => {
                              e.target.style.borderColor = '#39A9DC';
                              e.target.style.boxShadow = '0 0 0 3px rgba(57, 169, 220, 0.14)';
                            }}
                            onBlur={(e) => {
                              e.target.style.borderColor = '#CBD5E1';
                              e.target.style.boxShadow = 'none';
                            }}
                          />
                          <MentionPickerPopover
                            candidates={descCandidates}
                            activeIndex={descMentionIdx}
                            onActiveIndexChange={setDescMentionIdx}
                            onSelect={(u) => {
                              setDescription((prev) => applyMentionToValue(prev, u));
                              ensureAssigneeId(u.id);
                              setDescMentionIdx(0);
                            }}
                            placement="bottom"
                            maxWidth="350px"
                          />
                        </div>
                      </div>
                    );
                  })()}

                  {/* Sous-tâches / Étapes (optionnel, créées directement avec la demande) */}
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: '12px',
                      border: '1px solid #D7EAF5',
                      backgroundColor: '#F8FBFE',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: '#1B4565', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                        <ListChecks size={14} color="#39A9DC" />
                        <span>
                          {editingItem ? 'Ajouter de nouvelles sous-tâches' : 'Sous-tâches / Étapes'} (optionnel)
                        </span>
                      </label>
                      {draftSubtasks.length > 0 && (
                        <span style={{ fontSize: '11px', fontWeight: 800, color: '#3989B7', backgroundColor: '#EBF6FC', padding: '2px 8px', borderRadius: '999px' }}>
                          {draftSubtasks.length} sous-tâche{draftSubtasks.length > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        value={draftSubtaskInput}
                        onChange={(e) => setDraftSubtaskInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddDraftSubtask();
                          }
                        }}
                        placeholder="Ex : Étape 1, bouton à ajouter, point à vérifier… (Entrée pour ajouter)"
                        style={{
                          flex: 1,
                          height: '36px',
                          padding: '0 12px',
                          borderRadius: '9px',
                          border: '1px solid #CBD5E1',
                          backgroundColor: '#FFFFFF',
                          fontSize: '12.5px',
                          color: '#1E293B',
                          outline: 'none',
                          minWidth: 0,
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleAddDraftSubtask}
                        disabled={!draftSubtaskInput.trim()}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '0 12px',
                          height: '36px',
                          borderRadius: '9px',
                          border: 'none',
                          backgroundColor: draftSubtaskInput.trim() ? '#1B4565' : '#CBD5E1',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 800,
                          cursor: draftSubtaskInput.trim() ? 'pointer' : 'not-allowed',
                          flexShrink: 0,
                        }}
                      >
                        <Plus size={14} />
                        <span>Ajouter</span>
                      </button>
                    </div>

                    {draftSubtasks.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' }}>
                        {draftSubtasks.map((st, idx) => (
                          <div
                            key={`${st}-${idx}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              padding: '7px 10px',
                              borderRadius: '8px',
                              backgroundColor: '#FFFFFF',
                              border: '1px solid #D7EAF5',
                              fontSize: '12px',
                              color: '#1B4565',
                              fontWeight: 600,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                              <span
                                style={{
                                  width: '20px',
                                  height: '20px',
                                  borderRadius: '999px',
                                  backgroundColor: '#EBF6FC',
                                  color: '#3989B7',
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {idx + 1}
                              </span>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{st}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setDraftSubtasks((prev) => prev.filter((_, i) => i !== idx))}
                              title="Retirer cette sous-tâche"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: '#94A3B8',
                                cursor: 'pointer',
                                padding: '2px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                flexShrink: 0,
                              }}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Niveau de Priorité */}
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                      Degré d'importance souhaité
                    </label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      {(['3 (Basse)', '2 (Normal)', '1 (Urgent)'] as const).map((p) => {
                        const isSelected = priorite === p;
                        const color = p.includes('1') ? '#EF4444' : p.includes('2') ? '#F59E0B' : '#10B981';
                        return (
                          <button
                            type="button"
                            key={p}
                            onClick={() => setPriorite(p)}
                            style={{
                              flex: 1,
                              height: '38px',
                              borderRadius: '8px',
                              border: isSelected ? `2px solid ${color}` : '1px solid #E2E8F0',
                              backgroundColor: isSelected ? `${color}15` : '#FFFFFF',
                              color: isSelected ? color : '#64748B',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              transition: 'all 0.15s',
                            }}
                          >
                            {p.includes('1') ? '🔴 Urgent' : p.includes('2') ? '🟠 Normal' : '🟢 Basse'}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pièce jointe / Document (PDF, Word, Excel, Images...) */}
                  <div>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '11px',
                        fontWeight: 800,
                        color: '#334155',
                        marginBottom: '6px',
                        textTransform: 'uppercase',
                        letterSpacing: '0.4px',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <Paperclip size={13} color="#39A9DC" />
                        Pièce jointe / Document explicatif (optionnel)
                      </span>
                      <span style={{ fontSize: '10px', color: '#64748B', fontWeight: 600, textTransform: 'none' }}>
                        PDF, Word (.docx), Excel, Photos jusqu'à 50 Mo
                      </span>
                    </label>

                    <input
                      ref={fileInputRef}
                      type="file"
                      style={{ display: 'none' }}
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.txt,.csv"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          setAttachedFile(e.target.files[0]);
                        }
                      }}
                    />

                    {editingItem?.fileUrl && !attachedFile && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          padding: '8px 12px',
                          marginBottom: '8px',
                          borderRadius: '9px',
                          backgroundColor: '#F0F9FF',
                          border: '1px solid #BAE6FD',
                          fontSize: '11.5px',
                          color: '#0369A1',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                          <Paperclip size={13} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            Document déjà joint : <strong>{editingItem.fileName || 'Pièce jointe'}</strong>
                          </span>
                        </span>
                        <a
                          href={editingItem.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: '#0284C7', fontWeight: 700, textDecoration: 'none', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                        >
                          Ouvrir <ExternalLink size={11} />
                        </a>
                      </div>
                    )}

                    {!attachedFile ? (
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDragging(false);
                          if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                            setAttachedFile(e.dataTransfer.files[0]);
                          }
                        }}
                        style={{
                          border: isDragging ? '2px dashed #39A9DC' : '1.5px dashed #CBD5E1',
                          backgroundColor: isDragging ? '#EBF6FC' : '#F8FAFC',
                          borderRadius: '12px',
                          padding: '16px 20px',
                          textAlign: 'center',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                      >
                        <div
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '50%',
                            backgroundColor: '#E0F2FE',
                            color: '#0284C7',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <UploadCloud size={20} />
                        </div>
                        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#1E293B' }}>
                          Cliquez pour sélectionner un fichier <span style={{ color: '#64748B', fontWeight: 500 }}>ou glissez-déposez-le ici</span>
                        </div>
                        <div style={{ fontSize: '11px', color: '#94A3B8' }}>
                          Ex : Fichier Word (.docx), PDF de consignes, capture d'écran, devis...
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          borderRadius: '10px',
                          backgroundColor: '#EFF6FF',
                          border: '1.5px solid #BFDBFE',
                          gap: '12px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <div
                            style={{
                              width: '34px',
                              height: '34px',
                              borderRadius: '8px',
                              backgroundColor: '#DBEAFE',
                              color: '#1D4ED8',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <FileText size={18} />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: '13px',
                                fontWeight: 700,
                                color: '#1E3A8A',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={attachedFile.name}
                            >
                              {attachedFile.name}
                            </div>
                            <div style={{ fontSize: '11px', color: '#3B82F6', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span>{(attachedFile.size / 1024).toFixed(1)} Ko</span>
                              <span>•</span>
                              <span style={{ color: '#10B981', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                <Check size={11} strokeWidth={3} /> Prêt à être joint sur Monday
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setAttachedFile(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          style={{
                            padding: '6px 10px',
                            borderRadius: '8px',
                            border: '1px solid #FECACA',
                            backgroundColor: '#FEF2F2',
                            color: '#DC2626',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            flexShrink: 0,
                          }}
                          title="Supprimer ce document"
                        >
                          <Trash2 size={13} />
                          <span>Retirer</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Bouton de validation */}
                  <div style={{ marginTop: '6px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    {editingItem && (
                      <button
                        type="button"
                        onClick={cancelEdit}
                        disabled={submitting}
                        style={{
                          height: '46px',
                          padding: '0 18px',
                          backgroundColor: '#FFFFFF',
                          color: '#475569',
                          border: '1.5px solid #CBD5E1',
                          borderRadius: '12px',
                          fontSize: '13.5px',
                          fontWeight: 700,
                          cursor: submitting ? 'not-allowed' : 'pointer',
                        }}
                      >
                        Annuler
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={submitting || !titre.trim()}
                      style={{
                        flex: 1,
                        minWidth: '200px',
                        height: '46px',
                        backgroundColor: '#39A9DC',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '12px',
                        fontSize: '14px',
                        fontWeight: 700,
                        cursor: submitting || !titre.trim() ? 'not-allowed' : 'pointer',
                        opacity: submitting || !titre.trim() ? 0.6 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        boxShadow: '0 4px 12px rgba(57, 169, 220, 0.25)',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {editingItem ? <Save size={16} /> : <Send size={16} />}
                      <span>
                        {submitting
                          ? 'Enregistrement...'
                          : editingItem
                          ? 'Enregistrer les modifications'
                          : 'Envoyer ma demande'}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* ------------------------------------------------------------ */}
          {/* ONGLET 2 : LISTE DES DEMANDES (MES IDÉES OU ENTREPRISE)       */}
          {/* ------------------------------------------------------------ */}
          {(activeTab === 'my_ideas' || activeTab === 'company_ideas') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {commentError && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 13px',
                    borderRadius: '10px',
                    backgroundColor: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#B91C1C',
                    fontSize: '12px',
                    fontWeight: 700,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <AlertTriangle size={15} />
                    <span>{commentError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCommentError(null)}
                    aria-label="Fermer"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#B91C1C',
                      cursor: 'pointer',
                      padding: '2px',
                      display: 'inline-flex',
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
              {/* Barre de filtres & recherche (sticky en haut au scroll) */}
              <div
                className="roadmap-filter-bar"
                style={{
                  position: 'sticky',
                  top: '-18px',
                  zIndex: 15,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  flexWrap: 'wrap',
                  padding: '10px 14px',
                  borderRadius: '12px',
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #CBD5E1',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
                }}
              >
                {/* Recherche */}
                <div style={{ position: 'relative', flex: 1, minWidth: '180px', display: 'flex', alignItems: 'center' }}>
                  <Search size={14} color="#64748B" style={{ position: 'absolute', left: '10px' }} />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filtrer une demande..."
                    style={{
                      width: '100%',
                      height: '34px',
                      paddingLeft: '32px',
                      paddingRight: '12px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      fontSize: '12px',
                      outline: 'none',
                      backgroundColor: '#FFFFFF',
                      boxSizing: 'border-box',
                    }}
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      style={{
                        position: 'absolute',
                        right: '8px',
                        border: 'none',
                        background: 'none',
                        cursor: 'pointer',
                        color: '#94A3B8',
                      }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* Filtres de statut */}
                <div className="roadmap-filter-buttons" style={{ display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: '#FFFFFF', padding: '3px', borderRadius: '8px', border: '1px solid #CBD5E1', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter('all')}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      backgroundColor: selectedStatusFilter === 'all' ? '#0F172A' : 'transparent',
                      color: selectedStatusFilter === 'all' ? '#FFFFFF' : '#64748B',
                    }}
                  >
                    {activeTab === 'my_ideas' ? `Mes demandes (${stats.total})` : `Toutes (${stats.total})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter('todo')}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      backgroundColor: selectedStatusFilter === 'todo' ? '#F59E0B' : 'transparent',
                      color: selectedStatusFilter === 'todo' ? '#FFFFFF' : '#64748B',
                    }}
                  >
                    En cours ({stats.todoCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter('done')}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      backgroundColor: selectedStatusFilter === 'done' ? '#10B981' : 'transparent',
                      color: selectedStatusFilter === 'done' ? '#FFFFFF' : '#64748B',
                    }}
                  >
                    Livrées ({stats.doneCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter('assigned')}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      backgroundColor: selectedStatusFilter === 'assigned' ? '#1B4565' : stats.assignedCount > 0 ? '#EBF6FC' : 'transparent',
                      color: selectedStatusFilter === 'assigned' ? '#FFFFFF' : stats.assignedCount > 0 ? '#1B4565' : '#64748B',
                    }}
                  >
                    Pour moi ({stats.assignedCount})
                  </button>
                </div>

                {/* Bouton Proposer une idée */}
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('form');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#39A9DC',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(57, 169, 220, 0.2)',
                  }}
                >
                  <PlusCircle size={14} />
                  <span>Ajouter</span>
                </button>
              </div>

              {/* Liste des cartes Roadmap */}
              {loading ? (
                <div style={{ padding: '50px 0', textAlign: 'center', color: '#64748B' }}>
                  <div
                    style={{
                      width: '28px',
                      height: '28px',
                      border: '3px solid #CBD5E1',
                      borderTopColor: '#39A9DC',
                      borderRadius: '50%',
                      animation: 'spin 1s linear infinite',
                      margin: '0 auto 10px auto',
                    }}
                  />
                  <span style={{ fontSize: '13px', fontWeight: 600 }}>Chargement des demandes...</span>
                </div>
              ) : filteredItems.length === 0 ? (
                activeTab === 'my_ideas' && stats.myCount === 0 ? (
                  <div style={{ padding: '36px 20px', textAlign: 'center', backgroundColor: '#F8FAFC', borderRadius: '12px', border: '1px dashed #CBD5E1' }}>
                    <Lightbulb size={32} color="#F59E0B" style={{ margin: '0 auto 10px auto' }} />
                    <h4 style={{ margin: '0 0 6px 0', fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>
                      Vous n'avez pas encore formulé de demande
                    </h4>
                    <p style={{ margin: '0 0 14px 0', fontSize: '12px', color: '#64748B', maxWidth: '380px', marginLeft: 'auto', marginRight: 'auto', lineHeight: 1.4 }}>
                      Exprimez une idée, un ajustement ou un besoin pour votre travail. Vous pourrez suivre ici l'état d'avancement de vos demandes !
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        resetForm();
                        setActiveTab('form');
                      }}
                      style={{
                        padding: '8px 16px',
                        borderRadius: '8px',
                        backgroundColor: '#39A9DC',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        boxShadow: '0 2px 8px rgba(57, 169, 220, 0.25)',
                      }}
                    >
                      + Formuler une demande
                    </button>
                  </div>
                ) : (
                  <div style={{ padding: '40px 0', textAlign: 'center', color: '#94A3B8' }}>
                    <ListTodo size={32} color="#CBD5E1" style={{ margin: '0 auto 8px auto' }} />
                    <p style={{ margin: 0, fontSize: '13px', fontWeight: 600 }}>Aucune demande trouvée avec ces critères.</p>
                  </div>
                )
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '10px' }}>
                  {filteredItems.map((item) => {
                    const isDone = /effectu|fait/i.test(item.groupTitle) || item.status === 'Fait';
                    const priorityColor = item.priority.includes('1')
                      ? '#EF4444'
                      : item.priority.includes('2')
                      ? '#F59E0B'
                      : '#10B981';

                    const isBeingUpdated = updatingId === item.id;
                    const isCommentsOpen = expandedCommentsItemId === item.id;
                    const commentsList = itemComments[item.id] || [];

                    return (
                      <div
                        key={item.id}
                        style={{
                          padding: '14px 16px',
                          borderRadius: '12px',
                          border: isDone ? '1px solid #E2E8F0' : '1px solid #CBD5E1',
                          borderLeft: isDone ? '4px solid #10B981' : `4px solid ${priorityColor}`,
                          backgroundColor: isDone ? '#F8FAFC' : '#FFFFFF',
                          boxShadow: isDone ? 'none' : '0 2px 6px rgba(15, 23, 42, 0.03)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                          transition: 'all 0.15s ease',
                          opacity: isBeingUpdated ? 0.6 : 1,
                        }}
                      >
                        <div className="roadmap-card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                          {/* Checkbox d'action rapide + Titre */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                            {isManager ? (
                              <button
                                type="button"
                                onClick={() => handleToggleItemStatus(item)}
                                title={isDone ? 'Cliquer pour repasser en cours (Action Guillaume)' : 'Cliquer pour marquer comme fait (Action Guillaume)'}
                                style={{
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '50%',
                                  border: isDone ? '2px solid #10B981' : '2px solid #94A3B8',
                                  backgroundColor: isDone ? '#10B981' : '#FFFFFF',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                  padding: 0,
                                  transition: 'all 0.15s ease',
                                }}
                              >
                                {isDone ? (
                                  <Check size={14} color="#FFFFFF" strokeWidth={3} />
                                ) : (
                                  <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'transparent' }} />
                                )}
                              </button>
                            ) : (
                              <div
                                title={isDone ? 'Demande livrée' : 'Demande en cours'}
                                style={{
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '50%',
                                  border: isDone ? '2px solid #10B981' : '2px solid #CBD5E1',
                                  backgroundColor: isDone ? '#10B981' : '#F8FAFC',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {isDone ? (
                                  <Check size={14} color="#FFFFFF" strokeWidth={3} />
                                ) : (
                                  <Clock size={12} color="#F59E0B" />
                                )}
                              </div>
                            )}

                            <h4
                              style={{
                                margin: 0,
                                fontSize: '13.5px',
                                fontWeight: 700,
                                color: isDone ? '#64748B' : '#0F172A',
                                textDecoration: isDone ? 'line-through' : 'none',
                                lineHeight: 1.3,
                                wordBreak: 'break-word',
                              }}
                            >
                              {renderTextWithMentionPills(item.name, directoryUsers)}
                            </h4>
                          </div>

                          {/* Badges statut & priorité + bouton Modifier (si auteur ou admin) */}
                          <div className="roadmap-card-badges" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, flexWrap: 'wrap' }}>
                            {(isManager || isItemMine(item)) && (
                              <button
                                type="button"
                                onClick={() => startEditItem(item)}
                                title="Modifier cette idée"
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  padding: '2px 8px',
                                  borderRadius: '5px',
                                  backgroundColor: '#EBF6FC',
                                  color: '#3989B7',
                                  border: '1px solid #BAE6FD',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  transition: 'all 0.15s ease',
                                }}
                              >
                                <Pencil size={11} />
                                <span>Modifier</span>
                              </button>
                            )}

                            {(isManager || isItemMine(item)) && (confirmDeleteId === item.id ? (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <button
                                  type="button"
                                  disabled={deletingId === item.id}
                                  onClick={() => void handleDeleteItem(item)}
                                  title="Confirmer la suppression (archivage sur Monday)"
                                  style={{
                                    fontSize: '10.5px',
                                    fontWeight: 800,
                                    padding: '2px 8px',
                                    borderRadius: '5px',
                                    backgroundColor: '#E2445C',
                                    color: '#FFFFFF',
                                    border: '1px solid #E2445C',
                                    cursor: deletingId === item.id ? 'wait' : 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '3px',
                                  }}
                                >
                                  <Trash2 size={11} />
                                  <span>{deletingId === item.id ? '...' : 'Confirmer ?'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  title="Annuler"
                                  style={{
                                    fontSize: '10.5px',
                                    fontWeight: 700,
                                    padding: '2px 5px',
                                    borderRadius: '5px',
                                    backgroundColor: '#F1F5F9',
                                    color: '#475569',
                                    border: '1px solid #CBD5E1',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                  }}
                                >
                                  <X size={11} />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => setConfirmDeleteId(item.id)}
                                title="Supprimer cette idée"
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '5px',
                                  backgroundColor: '#FEF2F2',
                                  color: '#DC2626',
                                  border: '1px solid #FECACA',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                }}
                              >
                                <Trash2 size={11} />
                              </button>
                            ))}

                            {item.workspace && (
                              <span
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '5px',
                                  backgroundColor: '#F1F5F9',
                                  color: '#475569',
                                }}
                              >
                                {item.workspace}
                              </span>
                            )}

                            <span
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '5px',
                                backgroundColor: `${priorityColor}15`,
                                color: priorityColor,
                                border: `1px solid ${priorityColor}30`,
                              }}
                            >
                              {item.priority.includes('1') ? 'Urgent' : item.priority.includes('2') ? 'Normal' : 'Basse'}
                            </span>

                            {isManager ? (
                              <button
                                type="button"
                                onClick={() => handleToggleItemStatus(item)}
                                title="Cliquer pour changer le statut (Action Guillaume)"
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: '5px',
                                  backgroundColor: isDone ? '#10B981' : '#F59E0B',
                                  color: '#FFFFFF',
                                  border: 'none',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                {isDone ? 'Livrée' : 'En cours'}
                              </button>
                            ) : (
                              <span
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: '5px',
                                  backgroundColor: isDone ? '#10B981' : '#F59E0B',
                                  color: '#FFFFFF',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  cursor: 'default',
                                }}
                              >
                                {isDone ? 'Livrée' : 'En cours'}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Description / commentaire — mise en forme aérée + Voir plus / Réduire pour longs textes */}
                        {item.description && (() => {
                          const lines = formatDescriptionLines(item.description);
                          const isLongDesc = item.description.length > 220 || lines.length > 3;
                          const isExpanded = Boolean(expandedDescIds[item.id]);
                          const toggleDesc = () =>
                            setExpandedDescIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));

                          if (!isLongDesc) {
                            return (
                              <p
                                style={{
                                  margin: '4px 0 0 34px',
                                  fontSize: '12.5px',
                                  color: '#475569',
                                  lineHeight: 1.5,
                                  whiteSpace: 'pre-line',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {renderTextWithMentionPills(item.description, directoryUsers)}
                              </p>
                            );
                          }

                          return (
                            <div style={{ margin: '6px 0 2px 34px' }}>
                              {!isExpanded ? (
                                <div
                                  onClick={toggleDesc}
                                  title="Cliquer pour lire tout le détail"
                                  style={{
                                    position: 'relative',
                                    backgroundColor: '#F8FAFC',
                                    border: '1px solid #E2E8F0',
                                    borderRadius: '10px',
                                    padding: '9px 12px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <div
                                    style={{
                                      fontSize: '12.5px',
                                      color: '#475569',
                                      lineHeight: 1.5,
                                      display: '-webkit-box',
                                      WebkitLineClamp: 3,
                                      WebkitBoxOrient: 'vertical',
                                      overflow: 'hidden',
                                      whiteSpace: 'pre-line',
                                      wordBreak: 'break-word',
                                    }}
                                  >
                                    {lines.join('\n')}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleDesc();
                                    }}
                                    style={{
                                      marginTop: '6px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      padding: '3px 10px',
                                      borderRadius: '999px',
                                      border: '1px solid #B7D8EA',
                                      backgroundColor: '#EBF6FC',
                                      color: '#1B4565',
                                      fontSize: '11px',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <span>Voir tout le détail</span>
                                    <ChevronDown size={12} />
                                  </button>
                                </div>
                              ) : (
                                <div
                                  style={{
                                    backgroundColor: '#F8FAFC',
                                    border: '1px solid #D7EAF5',
                                    borderLeft: '3px solid #39A9DC',
                                    borderRadius: '10px',
                                    padding: '12px 14px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '5px',
                                  }}
                                >
                                  {lines.map((line, idx) => {
                                    const trimmed = line.trim();
                                    if (!trimmed) {
                                      return <div key={idx} style={{ height: '4px' }} />;
                                    }
                                    const isHeading = /^\d+\.\s+/.test(trimmed);
                                    const isBullet = /^([-•*])\s+/.test(trimmed);
                                    if (isHeading) {
                                      return (
                                        <div
                                          key={idx}
                                          style={{
                                            fontSize: '12.5px',
                                            fontWeight: 800,
                                            color: '#1B4565',
                                            marginTop: idx > 0 ? '4px' : 0,
                                            lineHeight: 1.45,
                                          }}
                                        >
                                          {trimmed}
                                        </div>
                                      );
                                    }
                                    if (isBullet) {
                                      return (
                                        <div
                                          key={idx}
                                          style={{
                                            display: 'flex',
                                            alignItems: 'flex-start',
                                            gap: '7px',
                                            paddingLeft: '6px',
                                            fontSize: '12.5px',
                                            color: '#334155',
                                            lineHeight: 1.5,
                                          }}
                                        >
                                          <span style={{ color: '#39A9DC', fontWeight: 900, lineHeight: 1.4 }}>•</span>
                                          <span style={{ flex: 1, wordBreak: 'break-word' }}>
                                            {trimmed.replace(/^([-•*])\s+/, '')}
                                          </span>
                                        </div>
                                      );
                                    }
                                    return (
                                      <div
                                        key={idx}
                                        style={{
                                          fontSize: '12.5px',
                                          color: '#475569',
                                          lineHeight: 1.55,
                                          wordBreak: 'break-word',
                                        }}
                                      >
                                        {trimmed}
                                      </div>
                                    );
                                  })}
                                  <div style={{ marginTop: '4px' }}>
                                    <button
                                      type="button"
                                      onClick={toggleDesc}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '3px 10px',
                                        borderRadius: '999px',
                                        border: '1px solid #CBD5E1',
                                        backgroundColor: '#FFFFFF',
                                        color: '#475569',
                                        fontSize: '11px',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      <span>Réduire</span>
                                      <ChevronUp size={12} />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Auteur & date */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            margin: '2px 0 0 34px',
                            fontSize: '11px',
                            color: '#94A3B8',
                            flexWrap: 'wrap',
                          }}
                        >
                          {item.author && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#39A9DC', fontWeight: 600 }}>
                              <User size={11} /> {item.author}
                            </span>
                          )}

                          {item.assignees && item.assignees.length > 0 && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 600 }}>→</span>
                              {item.assignees.map((a, idx) => {
                                const resolvedName =
                                  a.name || directoryUsers.find((du) => du.id === a.id)?.name || `User ${a.id}`;
                                const init = resolvedName
                                  .split(/\s+/)
                                  .filter(Boolean)
                                  .slice(0, 2)
                                  .map((w) => w[0]?.toUpperCase())
                                  .join('');
                                return (
                                  <span
                                    key={`${a.id || resolvedName}-${idx}`}
                                    title={`Assigné / notifié : ${resolvedName}`}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      padding: '1px 7px 1px 3px',
                                      borderRadius: '999px',
                                      backgroundColor: '#EFF6FF',
                                      border: '1px solid #BFDBFE',
                                      color: '#1E40AF',
                                      fontSize: '10.5px',
                                      fontWeight: 700,
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: '15px',
                                        height: '15px',
                                        borderRadius: '50%',
                                        backgroundColor: '#1B4565',
                                        color: '#FFFFFF',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '8.5px',
                                        fontWeight: 800,
                                      }}
                                    >
                                      {init || '?'}
                                    </span>
                                    <span>{resolvedName}</span>
                                  </span>
                                );
                              })}
                            </span>
                          )}

                          {item.date && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <Clock size={11} /> Enregistré le {item.date}
                            </span>
                          )}

                          {isDone && item.doneAt && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                color: '#0E7042',
                                backgroundColor: '#E6F9F1',
                                padding: '1px 7px',
                                borderRadius: '999px',
                                fontWeight: 700,
                              }}
                            >
                              <CheckCircle2 size={11} /> Livrée le {item.doneAt}
                            </span>
                          )}

                          {item.timeline && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                color: '#6366F1',
                                backgroundColor: '#EEF2FF',
                                padding: '1px 7px',
                                borderRadius: '6px',
                                fontWeight: 700,
                              }}
                            >
                              <Calendar size={11} /> Gantt : {item.timeline}
                            </span>
                          )}

                          {item.fileUrl && (
                            <a
                              href={item.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                color: '#39A9DC',
                                backgroundColor: '#EBF6FC',
                                border: '1px solid #BFDBFE',
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontWeight: 700,
                                textDecoration: 'none',
                                transition: 'all 0.15s ease',
                              }}
                              title="Ouvrir la pièce jointe associée sur Monday"
                            >
                              <Paperclip size={11} color="#39A9DC" />
                              <span style={{ maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {item.fileName || 'Document joint'}
                              </span>
                              <ExternalLink size={10} color="#39A9DC" />
                            </a>
                          )}

                          {/* Bouton sous-tâches + % avancement */}
                          {((item.subitems?.length || 0) > 0 || isManager || isItemMine(item)) && (() => {
                            const subs = item.subitems || [];
                            const doneSubs = subs.filter((s) => s.done).length;
                            const pctSubs = subs.length > 0 ? Math.round((doneSubs / subs.length) * 100) : 0;
                            const isSubOpen = Boolean(expandedSubitemsIds[item.id]);
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSubitemsIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                                }
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '2px 8px',
                                  borderRadius: '6px',
                                  border: isSubOpen
                                    ? '1px solid #39A9DC'
                                    : subs.length > 0 && pctSubs === 100
                                    ? '1px solid #10B981'
                                    : '1px solid #CBD5E1',
                                  backgroundColor:
                                    subs.length > 0 && pctSubs === 100
                                      ? '#E6F9F1'
                                      : isSubOpen
                                      ? '#EBF6FC'
                                      : '#FFFFFF',
                                  color:
                                    subs.length > 0 && pctSubs === 100
                                      ? '#0E7042'
                                      : isSubOpen
                                      ? '#1B4565'
                                      : '#475569',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                                title="Afficher ou ajouter des sous-tâches"
                              >
                                <ListTodo size={11} />
                                {subs.length > 0 ? (
                                  <span>
                                    Sous-tâches {doneSubs}/{subs.length} ({pctSubs}%)
                                  </span>
                                ) : (
                                  <span>+ Sous-tâches</span>
                                )}
                                {isSubOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                              </button>
                            );
                          })()}

                          {/* Bouton pour ouvrir / fermer la discussion de la demande */}
                          <button
                            type="button"
                            onClick={() => toggleComments(item.id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              border: isCommentsOpen ? '1px solid #39A9DC' : '1px solid #E2E8F0',
                              backgroundColor: isCommentsOpen ? '#EBF6FC' : '#FFFFFF',
                              color: isCommentsOpen ? '#0284C7' : '#64748B',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              transition: 'all 0.15s ease',
                              marginLeft: 'auto',
                            }}
                            title="Voir et ajouter des messages sur cette demande"
                          >
                            <MessageSquare size={12} color={isCommentsOpen ? '#0284C7' : '#64748B'} />
                            <span>
                              {commentsList.length > 0
                                ? `${commentsList.length} message${commentsList.length > 1 ? 's' : ''}`
                                : 'Échanger / Message'}
                            </span>
                            {isCommentsOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                          </button>
                        </div>

                        {/* PANNEAU SOUS-TÂCHES + BARRE DE PROGRESSION % */}
                        {Boolean(expandedSubitemsIds[item.id]) && (() => {
                          const subs = item.subitems || [];
                          const doneSubs = subs.filter((s) => s.done).length;
                          const pctSubs = subs.length > 0 ? Math.round((doneSubs / subs.length) * 100) : 0;
                          const canManageSubs = isManager || isItemMine(item);
                          return (
                            <div
                              style={{
                                margin: '8px 0 4px 34px',
                                padding: '12px 14px',
                                borderRadius: '12px',
                                backgroundColor: '#F4F9FC',
                                border: '1px solid #D7EAF5',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '9px',
                              }}
                            >
                              {/* Barre de progression % */}
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '180px' }}>
                                  <span style={{ fontSize: '11px', fontWeight: 800, color: '#1B4565', whiteSpace: 'nowrap' }}>
                                    Avancement : {pctSubs}%
                                  </span>
                                  <div style={{ flex: 1, height: '7px', borderRadius: '999px', backgroundColor: '#DCEBF5', overflow: 'hidden' }}>
                                    <div
                                      style={{
                                        width: `${pctSubs}%`,
                                        height: '100%',
                                        borderRadius: '999px',
                                        backgroundColor: pctSubs === 100 ? '#10B981' : '#39A9DC',
                                        transition: 'width 0.25s ease',
                                      }}
                                    />
                                  </div>
                                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', whiteSpace: 'nowrap' }}>
                                    {doneSubs}/{subs.length}
                                  </span>
                                </div>
                                {isManager && subs.length > 0 && pctSubs === 100 && !isDone && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleItemStatus(item)}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '5px',
                                      padding: '3px 10px',
                                      borderRadius: '999px',
                                      border: 'none',
                                      backgroundColor: '#10B981',
                                      color: '#FFFFFF',
                                      fontSize: '10.5px',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <Check size={11} strokeWidth={3} />
                                    <span>Tout est fait — Marquer Livrée</span>
                                  </button>
                                )}
                              </div>

                              {/* Liste des sous-points */}
                              {subs.length === 0 ? (
                                <div style={{ fontSize: '11.5px', color: '#64748B', fontStyle: 'italic' }}>
                                  Aucun sous-point pour le moment.
                                </div>
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                  {subs.map((sub) => (
                                    <div
                                      key={sub.id}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '8px',
                                        padding: '6px 9px',
                                        borderRadius: '8px',
                                        backgroundColor: '#FFFFFF',
                                        border: sub.done ? '1px solid #A7F3D0' : '1px solid #E2E8F0',
                                      }}
                                    >
                                      <button
                                        type="button"
                                        disabled={!isManager || togglingSubitemId === sub.id}
                                        onClick={() => handleToggleSubitem(item, sub)}
                                        title={isManager ? 'Cliquer pour cocher / décocher ce sous-point' : sub.status}
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '8px',
                                          flex: 1,
                                          minWidth: 0,
                                          border: 'none',
                                          background: 'none',
                                          padding: 0,
                                          textAlign: 'left',
                                          cursor: isManager ? 'pointer' : 'default',
                                        }}
                                      >
                                        <span
                                          style={{
                                            width: '18px',
                                            height: '18px',
                                            borderRadius: '5px',
                                            border: sub.done ? '1.5px solid #10B981' : '1.5px solid #CBD5E1',
                                            backgroundColor: sub.done ? '#10B981' : '#FFFFFF',
                                            color: '#FFFFFF',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0,
                                          }}
                                        >
                                          {sub.done && <Check size={11} strokeWidth={3} />}
                                        </span>
                                        <span
                                          style={{
                                            fontSize: '12px',
                                            fontWeight: 600,
                                            color: sub.done ? '#64748B' : '#1B4565',
                                            textDecoration: sub.done ? 'line-through' : 'none',
                                            wordBreak: 'break-word',
                                          }}
                                        >
                                          {sub.name}
                                        </span>
                                      </button>
                                      {canManageSubs && (
                                        <button
                                          type="button"
                                          disabled={togglingSubitemId === sub.id}
                                          onClick={() => handleArchiveSubitem(item, sub)}
                                          title="Retirer ce sous-point"
                                          style={{
                                            border: 'none',
                                            background: 'none',
                                            color: '#94A3B8',
                                            cursor: 'pointer',
                                            padding: '2px',
                                            display: 'inline-flex',
                                          }}
                                        >
                                          <Trash2 size={12} />
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Ajout d'un sous-point */}
                              {canManageSubs && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <input
                                    type="text"
                                    value={newSubitemText[item.id] || ''}
                                    onChange={(e) =>
                                      setNewSubitemText((prev) => ({ ...prev, [item.id]: e.target.value }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        void handleAddSubitem(item);
                                      }
                                    }}
                                    placeholder="Ajouter un sous-point / étape…"
                                    style={{
                                      flex: 1,
                                      padding: '6px 10px',
                                      borderRadius: '8px',
                                      border: '1px solid #CBD5E1',
                                      backgroundColor: '#FFFFFF',
                                      fontSize: '12px',
                                      color: '#1B4565',
                                      outline: 'none',
                                    }}
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      addingSubitemParentId === item.id ||
                                      !(newSubitemText[item.id] || '').trim()
                                    }
                                    onClick={() => void handleAddSubitem(item)}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      padding: '6px 11px',
                                      borderRadius: '8px',
                                      border: 'none',
                                      backgroundColor: '#1B4565',
                                      color: '#FFFFFF',
                                      fontSize: '11.5px',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                      opacity: !(newSubitemText[item.id] || '').trim() ? 0.5 : 1,
                                    }}
                                  >
                                    <PlusCircle size={12} />
                                    <span>{addingSubitemParentId === item.id ? '...' : 'Ajouter'}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* SECTION DISCUSSION / COMMENTAIRES DÉPLIANTE */}
                        {isCommentsOpen && (
                          <div
                            style={{
                              margin: '10px 0 0 34px',
                              padding: '12px 14px',
                              backgroundColor: '#F8FAFC',
                              borderRadius: '10px',
                              border: '1px solid #E2E8F0',
                              animation: 'fadeIn 0.2s ease',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 800, color: '#334155' }}>
                                <MessageCircle size={14} color="#39A9DC" />
                                <span>Échanges & Retours sur cette demande</span>
                              </div>
                              {loadingCommentsItemId === item.id && (
                                <span style={{ fontSize: '10.5px', color: '#94A3B8' }}>Actualisation...</span>
                              )}
                            </div>

                            {/* Liste des messages / updates */}
                            {commentsList.length > 0 ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px', maxHeight: '220px', overflowY: 'auto' }}>
                                {commentsList.map((c) => {
                                  const dateFormatted = c.createdAt
                                    ? new Date(c.createdAt).toLocaleDateString('fr-FR', {
                                        day: '2-digit',
                                        month: 'short',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })
                                    : '';
                                  return (
                                    <div
                                      key={c.id}
                                      style={{
                                        backgroundColor: '#FFFFFF',
                                        padding: '8px 12px',
                                        borderRadius: '8px',
                                        border: '1px solid #E2E8F0',
                                        fontSize: '11.5px',
                                        color: '#334155',
                                        boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                                      }}
                                    >
                                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: '#0F172A' }}>
                                          <div style={{ width: '16px', height: '16px', borderRadius: '50%', backgroundColor: '#E0F2FE', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '9px' }}>
                                            <User size={10} />
                                          </div>
                                          <span>{c.authorName}</span>
                                        </div>
                                        {dateFormatted && (
                                          <span style={{ fontSize: '10px', color: '#94A3B8' }}>{dateFormatted}</span>
                                        )}
                                      </div>
                                      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.4, color: '#475569' }}>
                                        {renderTextWithMentionPills(c.text, directoryUsers)}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div style={{ fontSize: '11.5px', color: '#94A3B8', fontStyle: 'italic', marginBottom: '10px' }}>
                                Aucun message ou retour pour le moment. Vous pouvez laisser une précision ou un motif ci-dessous.
                              </div>
                            )}

                            {/* Zone de saisie d'un nouveau commentaire avec auto-complétion @Collaborateur */}
                            {(() => {
                              const currentVal = newCommentText[item.id] || '';
                              const suggestions = getMentionCandidates(currentVal, directoryUsers);
                              return (
                                <div>
                                  <div style={{ position: 'relative' }}>
                                    <MentionPickerPopover
                                      candidates={suggestions}
                                      activeIndex={commentMentionIdx}
                                      onActiveIndexChange={setCommentMentionIdx}
                                      onSelect={(u) => {
                                        setNewCommentText((prev) => ({
                                          ...prev,
                                          [item.id]: applyMentionToValue(prev[item.id] || '', u),
                                        }));
                                        setCommentMentionIdx(0);
                                      }}
                                      placement="top"
                                      maxWidth="340px"
                                    />
                                    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                                      <textarea
                                        value={currentVal}
                                        onChange={(e) => {
                                          setNewCommentText((prev) => ({ ...prev, [item.id]: e.target.value }));
                                          setCommentMentionIdx(0);
                                        }}
                                        placeholder="Ajouter une précision ou taper @Nom pour mentionner un collègue..."
                                        rows={2}
                                        style={{
                                          flex: 1,
                                          padding: '8px 10px',
                                          borderRadius: '8px',
                                          border: '1px solid #CBD5E1',
                                          fontSize: '11.5px',
                                          fontFamily: 'inherit',
                                          resize: 'vertical',
                                          outline: 'none',
                                          backgroundColor: '#FFFFFF',
                                        }}
                                        onKeyDown={(e) => {
                                          if (
                                            handleMentionKeyDown(
                                              e,
                                              suggestions,
                                              commentMentionIdx,
                                              setCommentMentionIdx,
                                              (u) => {
                                                setNewCommentText((prev) => ({
                                                  ...prev,
                                                  [item.id]: applyMentionToValue(prev[item.id] || '', u),
                                                }));
                                              }
                                            )
                                          ) {
                                            return;
                                          }
                                          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                            e.preventDefault();
                                            handleAddComment(item.id);
                                          }
                                        }}
                                      />
                                      <button
                                        type="button"
                                        disabled={submittingCommentItemId === item.id || !currentVal.trim()}
                                        onClick={() => handleAddComment(item.id)}
                                        style={{
                                          padding: '8px 12px',
                                          height: '38px',
                                          borderRadius: '8px',
                                          backgroundColor: '#39A9DC',
                                          color: '#FFFFFF',
                                          border: 'none',
                                          fontSize: '11.5px',
                                          fontWeight: 700,
                                          cursor: submittingCommentItemId === item.id || !currentVal.trim() ? 'not-allowed' : 'pointer',
                                          opacity: submittingCommentItemId === item.id || !currentVal.trim() ? 0.6 : 1,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '5px',
                                          whiteSpace: 'nowrap',
                                          transition: 'all 0.15s ease',
                                        }}
                                      >
                                        <Send size={12} />
                                        <span>{submittingCommentItemId === item.id ? '...' : 'Envoyer'}</span>
                                      </button>
                                    </div>
                                  </div>
                                  <MentionedChipsBar
                                    text={currentVal}
                                    users={directoryUsers}
                                    onRemove={(u) =>
                                      setNewCommentText((prev) => ({
                                        ...prev,
                                        [item.id]: removeMentionFromValue(prev[item.id] || '', u),
                                      }))
                                    }
                                  />
                                </div>
                              );
                            })()}
                            <p style={{ margin: '6px 0 0 0', fontSize: '10.5px', color: '#94A3B8' }}>
                              ℹ️ Tapez <strong>@</strong> pour mentionner un collègue : il recevra automatiquement une notification dans sa Boîte de réception (<strong>@ Mentions</strong>) et sur Monday.
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ============================================================== */}
        {/* PIED DE MODAL ÉPURÉ (SANS TEXTE TECHNIQUE NI ID DE TABLEAU)     */}
        {/* ============================================================== */}
        <div
          className="roadmap-footer"
          style={{
            padding: '12px 24px',
            backgroundColor: '#F4F9FC',
            borderTop: '1px solid #D7EAF5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '12px',
            color: '#64748B',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Sparkles size={13} color="#F59E0B" />
            <span>Feuille de route collaborative Groupe Facility</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '6px 16px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#FFFFFF',
              color: '#334155',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              transition: 'background-color 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F1F5F9')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#FFFFFF')}
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
