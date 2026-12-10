import { useEffect, useMemo, useState, useRef } from 'react';
import {
  Wrench,
  Send,
  RefreshCw,
  CheckCircle2,
  Clock,
  Inbox,
  ArrowUpRight,
  ArrowDownLeft,
  ShieldCheck,
  Loader2,
  MessageSquare,
  AlertTriangle,
  Eye,
  Archive,
  Camera,
  Paperclip,
  Image as ImageIcon,
  FileText,
  X,
  ExternalLink,
  Maximize2,
  Download,
  Check,
  Search,
  Filter,
  Euro,
  History,
  Calendar,
  ChevronRight,
  Package,
  Timer,
} from 'lucide-react';
import { toast } from 'sonner';
import { monday } from '@api/BoardSDK';
import AlertContextSelect, { type AlertMachineOption } from '@generated/components/AlertContextSelect';
import { Dialog, DialogContent, DialogTitle } from '@components/ui/dialog';
import {
  getAlertContexts,
  getMaintenanceExchanges,
  sendAlertToMaintenance,
  markCommunicationSeen,
  archiveCommunication,
  getChantierMachineRepairs,
  type MaintenanceExchange,
  type MaintenanceFile,
  type MachineRepairItem,
} from '@generated/server/visits';
import { cn } from '@lib/utils';

const REPAIR_STEPS = ['À traiter', 'Devis', 'En réparation', 'Réparée'] as const;

function normMatch(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function formatEur(val: number): string {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: val % 1 === 0 ? 0 : 2,
  }).format(val);
}

function formatDateShort(raw?: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function daysSince(raw?: string): number | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  const diff = Math.floor((Date.now() - d.getTime()) / 86400000);
  return diff >= 0 ? diff : null;
}

interface SelectedFile {
  id: string;
  file: File;
  previewUrl: string | null;
  isImage: boolean;
}

// Helper pour uploader la photo / le fichier sur la colonne file_mm98hfng du tableau Communication
async function uploadAlertFile(itemId: string | number, file: File): Promise<boolean> {
  const mutation = `mutation ($file: File!) {
    add_file_to_column(item_id: ${itemId}, column_id: "file_mm98hfng", file: $file) {
      id
      name
    }
  }`;

  try {
    const res: any = await (monday as any).api(mutation, { variables: { file } });
    if (res?.data?.add_file_to_column?.id) return true;
  } catch (err) {
    console.warn('Tentative SDK échouée, fallback multipart:', err);
  }

  try {
    let token = '';
    try {
      const sessionRes: any = await (monday as any).get('sessionToken');
      token = sessionRes?.data || '';
    } catch {}

    const formData = new FormData();
    formData.append('query', mutation);
    formData.append('variables[file]', file);

    const headers: Record<string, string> = { 'API-Version': '2024-04' };
    if (token) headers['Authorization'] = token;

    const res = await fetch('https://api.monday.com/v2/file', {
      method: 'POST',
      headers,
      body: formData,
    });
    const json = await res.json();
    return !!json?.data?.add_file_to_column?.id;
  } catch (err) {
    console.warn('Erreur fallback fetch:', err);
    return false;
  }
}

export default function AtelierCommunicationSpace({ firstName }: { firstName: string }) {
  // Formulaire d'envoi
  const [contextVal, setContextVal] = useState('');
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<SelectedFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Visionneuse plein écran instantanée (Lightbox sans téléchargement)
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);

  // Données contextuelles (Chantiers & Machines)
  const [ctxLoading, setCtxLoading] = useState(false);
  const [chantiers, setChantiers] = useState<string[]>([]);
  const [machines, setMachines] = useState<AlertMachineOption[]>([]);

  // Échanges / Historique des alertes
  const [exchanges, setExchanges] = useState<MaintenanceExchange[]>([]);
  const [loadingExchanges, setLoadingExchanges] = useState(true);
  const [filterDirection, setFilterDirection] = useState<'all' | 'from_atelier' | 'to_atelier'>('all');

  // Suivi direct des réparations de machines (Tableau Monday 5106693291)
  const [repairs, setRepairs] = useState<MachineRepairItem[]>([]);
  const [loadingRepairs, setLoadingRepairs] = useState(true);
  const [repairStatusFilter, setRepairStatusFilter] = useState<'all' | 'active' | 'repaired'>('all');
  const [repairSearch, setRepairSearch] = useState('');
  const [selectedRepairId, setSelectedRepairId] = useState<string | null>(null);
  const repairFilterInitialized = useRef(false);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const newSelected: SelectedFile[] = Array.from(fileList).map((f) => {
      const isImg = f.type.startsWith('image/');
      return {
        id: `${f.name}-${f.size}-${Date.now()}-${Math.random()}`,
        file: f,
        previewUrl: isImg ? URL.createObjectURL(f) : null,
        isImage: isImg,
      };
    });
    setAttachedFiles((prev) => [...prev, ...newSelected]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemoveFile = (id: string) => {
    setAttachedFiles((prev) => {
      const toRemove = prev.find((f) => f.id === id);
      if (toRemove?.previewUrl) URL.revokeObjectURL(toRemove.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const loadContexts = async () => {
    setCtxLoading(true);
    try {
      const res = await getAlertContexts({ data: { firstName } });
      setChantiers(res?.chantiers ?? []);
      setMachines(res?.machines ?? []);
    } catch (err) {
      console.warn('Erreur chargement contextes:', err);
    } finally {
      setCtxLoading(false);
    }
  };

  const loadExchanges = async () => {
    setLoadingExchanges(true);
    try {
      const res = await getMaintenanceExchanges({ data: { firstName } });
      setExchanges(res?.exchanges ?? []);
    } catch (err) {
      console.warn('Erreur chargement échanges:', err);
    } finally {
      setLoadingExchanges(false);
    }
  };

  const loadRepairs = async (currentChantiers: string[]) => {
    setLoadingRepairs(true);
    try {
      const res = await getChantierMachineRepairs({ data: { chantiers: currentChantiers, firstName } });
      const list = res?.repairs ?? [];
      setRepairs(list);
      if (!repairFilterInitialized.current && list.length > 0) {
        repairFilterInitialized.current = true;
        const hasActive = list.some((r) => !r.isRepaired);
        setRepairStatusFilter(hasActive ? 'active' : 'all');
      }
    } catch (err) {
      console.warn('Erreur chargement réparations:', err);
    } finally {
      setLoadingRepairs(false);
    }
  };

  useEffect(() => {
    loadContexts();
    loadExchanges();
    loadRepairs(chantiers);
  }, [firstName]);

  // Recharger les réparations dès que les chantiers sont connus
  useEffect(() => {
    if (chantiers.length > 0) {
      loadRepairs(chantiers);
    }
  }, [chantiers]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = messageText.trim();
    if (!msg) {
      toast.error('Veuillez saisir votre message pour Christophe.');
      return;
    }

    const optimisticId = `optimistic-${Date.now()}`;
    const todayIso = new Date().toISOString().split('T')[0];
    const savedFiles = [...attachedFiles];
    const savedContext = contextVal;

    // 1. Mise à jour optimiste instantanée : affichage immédiat à droite sans attendre l'API
    const optimisticExchange: MaintenanceExchange = {
      id: optimisticId,
      title: msg,
      date: todayIso,
      seen: false,
      direction: 'to_atelier',
      sender: firstName,
      recipient: 'Christophe (Atelier)',
      context: savedContext || undefined,
      message: msg,
      files: savedFiles.map((f) => ({
        url: f.previewUrl || '',
        name: f.file.name,
        isImage: f.isImage,
      })),
      fileUrl: savedFiles[0]?.previewUrl || undefined,
      fileName: savedFiles[0]?.file.name,
      isImage: savedFiles[0]?.isImage,
    };

    setExchanges((prev) => [optimisticExchange, ...prev.filter((x) => !x.id.startsWith('optimistic-'))]);
    if (filterDirection === 'from_atelier') {
      setFilterDirection('all');
    }

    // Réinitialisation instantanée du formulaire pour fluidité
    setMessageText('');
    setContextVal('');
    setAttachedFiles([]);
    if (fileInputRef.current) fileInputRef.current.value = '';

    setSending(true);
    try {
      const res = await sendAlertToMaintenance({
        data: {
          senderName: firstName,
          context: savedContext || undefined,
          message: msg,
        },
      });

      // Si des photos ou fichiers ont été joints, les uploader sur la colonne file_mm98hfng
      if (res?.id && savedFiles.length > 0) {
        for (const item of savedFiles) {
          try {
            await uploadAlertFile(res.id, item.file);
          } catch (fErr) {
            console.warn("Erreur d'upload du fichier pour l'alerte:", fErr);
          }
        }
      }

      savedFiles.forEach((f) => {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      });

      toast.success('Alerte transmise à Christophe !', {
        description: savedFiles.length > 0
          ? `${savedFiles.length} photo(s)/document(s) joint(s) avec succès.`
          : 'Votre message a été envoyé vers le tableau de maintenance et le Hub de Christophe.',
      });

      // Rafraîchir les échanges depuis Monday pour synchroniser les IDs officiels
      await loadExchanges();
    } catch (err) {
      console.error(err);
      // En cas d'erreur réseau, retirer le message optimiste
      setExchanges((prev) => prev.filter((x) => x.id !== optimisticId));
      toast.error("Erreur lors de l'envoi de l'alerte.");
    } finally {
      setSending(false);
    }
  };

  const handleToggleSeen = async (item: MaintenanceExchange) => {
    try {
      await markCommunicationSeen({ data: { itemId: item.id, vu: !item.seen } });
      setExchanges((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, seen: !item.seen } : x))
      );
      toast.success(item.seen ? 'Marqué comme non lu' : 'Alerte marquée comme lue');
    } catch (err) {
      console.error(err);
      toast.error('Erreur mise à jour');
    }
  };

  const handleArchive = async (item: MaintenanceExchange) => {
    try {
      await archiveCommunication({ data: { itemId: item.id } });
      setExchanges((prev) => prev.filter((x) => x.id !== item.id));
      toast.success('Alerte archivée avec succès');
    } catch (err) {
      console.error(err);
      toast.error("Erreur lors de l'archivage");
    }
  };

  const filteredExchanges = exchanges.filter((e) => {
    if (filterDirection === 'from_atelier') return e.direction === 'from_atelier';
    if (filterDirection === 'to_atelier') return e.direction === 'to_atelier';
    return true;
  });

  const filteredRepairs = repairs.filter((r) => {
    if (repairStatusFilter === 'active' && r.isRepaired) return false;
    if (repairStatusFilter === 'repaired' && !r.isRepaired) return false;
    if (repairSearch.trim()) {
      const q = repairSearch.toLowerCase().trim();
      const match =
        r.machineName.toLowerCase().includes(q) ||
        r.site.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q) ||
        r.actionText.toLowerCase().includes(q) ||
        r.fournisseur.toLowerCase().includes(q) ||
        (r.bonNumber || '').toLowerCase().includes(q) ||
        (r.partsReplaced || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  const activeRepairsCount = repairs.filter((r) => !r.isRepaired).length;
  const repairedCount = repairs.filter((r) => r.isRepaired).length;
  const warrantyCount = filteredRepairs.filter((r) => r.underWarranty).length;
  const costedFiltered = filteredRepairs.filter((r) => typeof r.cost === 'number' && r.cost > 0);
  const totalFilteredCost = costedFiltered.reduce((sum, r) => sum + (r.cost || 0), 0);
  const unreadCount = exchanges.filter((e) => !e.seen && e.direction === 'from_atelier').length;

  // Trouver une réparation liée à un signalement animatrice (traçabilité demande -> réparation)
  const findLinkedRepair = (ex: MaintenanceExchange): MachineRepairItem | null => {
    const ctxNorm = normMatch(ex.context || '');
    const msgNorm = normMatch(ex.message || '');
    if (!ctxNorm && !msgNorm) return null;
    const tokens = ctxNorm.split(' ').filter((t) => t.length >= 3 || /^\d+$/.test(t));
    for (const r of repairs) {
      const rHay = normMatch(`${r.machineName} ${r.site} ${r.name}`);
      if (ctxNorm.length >= 4 && (rHay.includes(ctxNorm) || ctxNorm.includes(normMatch(r.machineName)))) {
        return r;
      }
      if (tokens.length >= 2 && tokens.filter((t) => rHay.includes(t)).length >= 2) {
        return r;
      }
    }
    return null;
  };

  const selectedRepair = useMemo(
    () => repairs.find((r) => r.id === selectedRepairId) || null,
    [repairs, selectedRepairId]
  );

  // Historique complet des réparations sur la même machine que la réparation sélectionnée
  const sameMachineHistory = useMemo(() => {
    if (!selectedRepair) return [];
    const targetNameNorm = normMatch(selectedRepair.machineName);
    return repairs.filter((r) => {
      if (selectedRepair.machineId && r.machineId) {
        return r.machineId === selectedRepair.machineId;
      }
      return targetNameNorm.length >= 4 && normMatch(r.machineName) === targetNameNorm;
    });
  }, [repairs, selectedRepair]);

  const sameMachineTotalCost = useMemo(
    () => sameMachineHistory.reduce((sum, r) => sum + (r.cost || 0), 0),
    [sameMachineHistory]
  );

  // Demandes animatrices liées à cette réparation
  const linkedExchangesForRepair = useMemo(() => {
    if (!selectedRepair) return [];
    const mNorm = normMatch(selectedRepair.machineName);
    const sNorm = normMatch(selectedRepair.site);
    const numMatch = selectedRepair.machineName.match(/^\d+/);
    const numPrefix = numMatch ? numMatch[0] : '';
    return exchanges.filter((ex) => {
      const hay = normMatch(`${ex.context || ''} ${ex.message || ''}`);
      if (!hay) return false;
      if (mNorm.length >= 5 && hay.includes(mNorm)) return true;
      if (numPrefix && hay.split(' ').includes(numPrefix) && mNorm.split(' ').some((w) => w.length >= 4 && hay.includes(w))) {
        return true;
      }
      if (sNorm.length >= 4 && !sNorm.includes('atelier') && !sNorm.includes('non prec') && hay.includes(sNorm)) {
        return true;
      }
      return false;
    });
  }, [exchanges, selectedRepair]);

  return (
    <div className="rounded-[var(--radius-xl)] border border-border bg-card p-6 shadow-xs sm:p-8">
      {/* En-tête de section */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-6">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/20">
            <Wrench className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-[family-name:var(--font-heading)] text-xl font-extrabold text-foreground tracking-tight sm:text-2xl">
              Échanges Atelier &amp; Parc Matériel (Christophe)
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Signalements de pannes, suivi des réparations et communication bidirectionnelle en direct.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-600 border border-amber-500/20">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
              </span>
              {unreadCount} message{unreadCount > 1 ? 's' : ''} de Christophe
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              void loadExchanges();
              void loadRepairs(chantiers);
            }}
            disabled={loadingExchanges || loadingRepairs}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
            title="Rafraîchir les échanges et les réparations"
          >
            <RefreshCw className={cn('h-3.5 w-3.5 text-primary', (loadingExchanges || loadingRepairs) && 'animate-spin')} />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {/* Grille 2 colonnes : Formulaire d'envoi à gauche + Fil des messages à droite */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Colonne Gauche : Formulaire de signalement */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-border bg-muted/20 p-5 sm:p-6">
          <div>
            <div className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
              <Send className="h-4 w-4 text-primary" />
              <span>Transmettre un signalement à l'Atelier</span>
            </div>

            <form onSubmit={handleSend} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
                  Machine ou chantier concerné
                </label>
                <AlertContextSelect
                  chantiers={chantiers}
                  machines={machines}
                  loading={ctxLoading}
                  value={contextVal}
                  onChange={setContextVal}
                  placeholder="Rechercher une machine ou un chantier…"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
                  Description du problème / Message <span className="text-destructive">*</span>
                </label>
                <textarea
                  rows={3}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="Ex: Bavettes suceur déchirées sur autolaveuse, faire devis réparation ou changement..."
                  className="w-full rounded-xl border border-input bg-card p-3 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors resize-none shadow-xs"
                />
              </div>

              {/* Pièces jointes / Photos du problème (multiples) */}
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.doc,.docx"
                  className="hidden"
                  onChange={handleFilesSelected}
                />

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl border border-dashed border-[#CBD5E1] bg-card/60 px-3 py-2.5 text-xs font-semibold text-[#1B4565] hover:bg-card hover:border-[#39A9DC] transition cursor-pointer w-full justify-center shadow-2xs"
                  >
                    <Camera className="h-4 w-4 text-[#39A9DC]" />
                    <span>
                      {attachedFiles.length > 0
                        ? `📷 Ajouter d'autres photos/fichiers (${attachedFiles.length} sélectionné${attachedFiles.length > 1 ? 's' : ''})`
                        : '📷 Prendre une photo / joindre des fichiers'}
                    </span>
                  </button>

                  {attachedFiles.length > 0 && (
                    <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                      {attachedFiles.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 p-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {item.isImage && item.previewUrl ? (
                              <img
                                src={item.previewUrl}
                                alt="Aperçu"
                                className="h-9 w-9 rounded-lg object-cover border border-blue-300 shadow-2xs shrink-0"
                              />
                            ) : (
                              <FileText className="h-6 w-6 text-blue-600 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-blue-900 truncate text-[11.5px]">{item.file.name}</p>
                              <p className="text-[10px] text-blue-600">
                                {(item.file.size / 1024).toFixed(1)} Ko • Prêt
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(item.id)}
                            className="rounded-lg p-1 text-red-500 hover:bg-red-100 transition cursor-pointer shrink-0 ml-2"
                            title="Retirer ce fichier"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={sending || !messageText.trim()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground shadow-md transition hover:brightness-95 disabled:opacity-50 cursor-pointer"
              >
                {sending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Transmission en cours…
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Alerter Christophe (Atelier)
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Colonne Droite : Fil des échanges récents */}
        <div className="lg:col-span-7 flex flex-col rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-primary" />
              <h4 className="text-sm font-bold text-foreground">Historique des échanges</h4>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                {filteredExchanges.length}
              </span>
            </div>

            {/* Filtres de direction */}
            <div className="inline-flex rounded-lg bg-muted p-1 text-xs">
              <button
                type="button"
                onClick={() => setFilterDirection('all')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-semibold transition',
                  filterDirection === 'all'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                Tous
              </button>
              <button
                type="button"
                onClick={() => setFilterDirection('from_atelier')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-semibold transition',
                  filterDirection === 'from_atelier'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                De Christophe
              </button>
              <button
                type="button"
                onClick={() => setFilterDirection('to_atelier')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-semibold transition',
                  filterDirection === 'to_atelier'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                Envoyés
              </button>
            </div>
          </div>

          {/* Liste des messages */}
          <div className="mt-4 flex-1 overflow-y-auto space-y-3 max-h-[380px] pr-1">
            {loadingExchanges && filteredExchanges.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 gap-3">
                <Loader2 className="h-7 w-7 animate-spin text-primary" />
                <p className="text-xs text-muted-foreground">Chargement des échanges…</p>
              </div>
            ) : filteredExchanges.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
                <Inbox className="h-10 w-10 stroke-[1.5] mb-2 text-muted-foreground/60" />
                <p className="text-sm font-semibold">Aucun échange pour le moment</p>
                <p className="text-xs mt-0.5">
                  Les alertes échangées avec l'Atelier apparaîtront ici automatiquement.
                </p>
              </div>
            ) : (
              filteredExchanges.map((item) => {
                const isFromAtelier = item.direction === 'from_atelier';
                const isOptimistic = item.id.startsWith('optimistic-');
                return (
                  <div
                    key={item.id}
                    className={cn(
                      'group relative rounded-xl border p-4 transition-all',
                      isOptimistic
                        ? 'border-amber-500/40 bg-amber-500/5 ring-1 ring-amber-500/20'
                        : isFromAtelier
                        ? item.seen
                          ? 'border-border bg-muted/20'
                          : 'border-primary/40 bg-primary/5 ring-1 ring-primary/20'
                        : 'border-border bg-background'
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {isFromAtelier ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-600 border border-blue-500/20">
                            <ArrowDownLeft className="h-3 w-3" /> De Christophe (Atelier)
                          </span>
                        ) : isOptimistic ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-600 border border-amber-500/20">
                            <Loader2 className="h-2.5 w-2.5 animate-spin" /> Transmission à l'Atelier...
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 border border-emerald-500/20">
                            <ArrowUpRight className="h-3 w-3" /> Envoyé à Christophe
                          </span>
                        )}

                        {item.context && (
                          <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground truncate max-w-[200px]">
                            {item.context}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Clock className="h-3 w-3" />
                        <span>{item.date || 'Récemment'}</span>
                      </div>
                    </div>

                    <p className="mt-2.5 text-xs text-foreground font-medium whitespace-pre-wrap leading-relaxed">
                      {item.message}
                    </p>

                    {/* Photos ou pièces jointes attachées (multiples) */}
                    {(() => {
                      const allFiles: MaintenanceFile[] =
                        item.files && item.files.length > 0
                          ? item.files
                          : item.fileUrl
                          ? [
                              {
                                url: item.fileUrl,
                                name: item.fileName || 'Photo jointe',
                                isImage: Boolean(item.isImage),
                              },
                            ]
                          : [];

                      if (allFiles.length === 0) return null;

                      return (
                        <div className="mt-3 flex flex-wrap gap-2.5">
                          {allFiles.map((file, fIdx) =>
                            file.isImage ? (
                              <button
                                key={fIdx}
                                type="button"
                                onClick={() => setLightboxImage({ url: file.url, name: file.name })}
                                className="group relative flex items-center gap-2.5 rounded-xl border border-border bg-card/80 p-1.5 pr-3 text-left shadow-2xs hover:border-primary hover:bg-card transition cursor-pointer max-w-full"
                                title="Cliquer pour afficher la photo en grand sans télécharger"
                              >
                                <img
                                  src={file.url}
                                  alt={file.name}
                                  className="h-12 w-12 rounded-lg object-cover border border-border group-hover:scale-105 transition-transform shrink-0"
                                />
                                <div className="min-w-0 pr-1">
                                  <p className="text-[11.5px] font-bold text-foreground truncate max-w-[140px] sm:max-w-[200px]">
                                    {file.name}
                                  </p>
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary">
                                    <Maximize2 className="h-2.5 w-2.5" /> Agrandir
                                  </span>
                                </div>
                              </button>
                            ) : (
                              <a
                                key={fIdx}
                                href={file.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-muted transition"
                                title="Télécharger / ouvrir le document"
                              >
                                <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                                <span className="truncate max-w-[200px]">{file.name}</span>
                                <ExternalLink className="h-3 w-3 text-muted-foreground" />
                              </a>
                            )
                          )}
                        </div>
                      );
                    })()}

                    <div className="mt-3 flex items-center justify-between gap-2 flex-wrap border-t border-border/50 pt-2 text-[11px]">
                      <div className="flex items-center gap-2 flex-wrap text-muted-foreground">
                        {isFromAtelier ? (
                          item.seen ? (
                            <span className="text-emerald-600 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Lu
                            </span>
                          ) : (
                            <span className="text-amber-600 font-bold inline-flex items-center gap-1">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Non lu
                            </span>
                          )
                        ) : item.seen ? (
                          <span className="text-emerald-600 font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Pris en compte par l&apos;Atelier ({item.sender})
                          </span>
                        ) : (
                          <span className="text-amber-600 font-semibold inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> Demandé par {item.sender} • En attente atelier
                          </span>
                        )}

                        {(() => {
                          const linked = findLinkedRepair(item);
                          if (!linked) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => setSelectedRepairId(linked.id)}
                              className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10.5px] font-bold text-primary hover:bg-primary hover:text-primary-foreground transition cursor-pointer"
                              title="Ouvrir la trame et le coût de cette réparation"
                            >
                              <Wrench className="h-2.5 w-2.5" />
                              <span>
                                {linked.status}
                                {linked.cost ? ` · ${formatEur(linked.cost)}` : linked.underWarranty ? ' · Garantie' : ''}
                              </span>
                            </button>
                          );
                        })()}
                      </div>

                      <div className="flex items-center gap-2">
                        {isFromAtelier && (
                          <button
                            type="button"
                            onClick={() => handleToggleSeen(item)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            {item.seen ? 'Marquer non lu' : 'Marquer comme lu'}
                          </button>
                        )}

                        {!isOptimistic && (
                          <button
                            type="button"
                            onClick={() => handleArchive(item)}
                            className="text-muted-foreground hover:text-destructive transition p-1 cursor-pointer"
                            title="Archiver cette alerte"
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. SUIVI, COÛTS & TRAME HISTORIQUE DES RÉPARATIONS PARC MATÉRIEL          */}
      {/* ========================================================================= */}
      <div className="mt-8 pt-8 border-t border-border">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-orange-500/10 text-orange-600 font-bold text-xs">
                <Wrench className="h-3.5 w-3.5" />
              </span>
              <h4 className="font-bold text-foreground text-base tracking-tight">
                Suivi, coûts &amp; historique des réparations (Parc Matériel)
              </h4>
              {activeRepairsCount > 0 && (
                <span className="rounded-full bg-orange-500/15 text-orange-700 dark:text-orange-400 px-2.5 py-0.5 text-xs font-bold border border-orange-500/25">
                  {activeRepairsCount} en cours
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cliquez sur une machine pour voir sa trame d&apos;avancement, les pièces remplacées, le coût et tout son historique.
            </p>
          </div>

          {/* Filtres de statut et recherche */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative min-w-[180px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                value={repairSearch}
                onChange={(e) => setRepairSearch(e.target.value)}
                placeholder="Machine, site, prestataire…"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="inline-flex rounded-lg bg-muted p-1 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setRepairStatusFilter('active')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-semibold transition cursor-pointer',
                  repairStatusFilter === 'active'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                En cours ({activeRepairsCount})
              </button>
              <button
                type="button"
                onClick={() => setRepairStatusFilter('repaired')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-semibold transition cursor-pointer',
                  repairStatusFilter === 'repaired'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                Réparées ({repairedCount})
              </button>
              <button
                type="button"
                onClick={() => setRepairStatusFilter('all')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-semibold transition cursor-pointer',
                  repairStatusFilter === 'all'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                Toutes ({repairs.length})
              </button>
            </div>
          </div>
        </div>

        {/* Bandeau KPI synthétique : En cours, Réparées, Coût total, Sous garantie */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <div className="rounded-xl border border-border bg-muted/20 p-3.5 flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-orange-500/15 text-orange-600 flex items-center justify-center shrink-0">
              <Wrench className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-muted-foreground">En réparation</div>
              <div className="text-lg font-extrabold text-foreground tabular-nums leading-tight">{activeRepairsCount}</div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/20 p-3.5 flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-muted-foreground">Réparées (historique)</div>
              <div className="text-lg font-extrabold text-foreground tabular-nums leading-tight">{repairedCount}</div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/20 p-3.5 flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Euro className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-muted-foreground">Coût affiché HT</div>
              <div className="text-lg font-extrabold text-primary tabular-nums leading-tight">
                {formatEur(totalFilteredCost)}
              </div>
              <div className="text-[10px] text-muted-foreground">{costedFiltered.length} fiche{costedFiltered.length > 1 ? 's' : ''} chiffrée{costedFiltered.length > 1 ? 's' : ''}</div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/20 p-3.5 flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-muted-foreground">Sous garantie</div>
              <div className="text-lg font-extrabold text-foreground tabular-nums leading-tight">{warrantyCount}</div>
            </div>
          </div>
        </div>

        {/* Grille / Liste des cartes de réparation */}
        {loadingRepairs && repairs.length === 0 ? (
          <div className="flex items-center justify-center py-8 gap-3 text-xs text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Chargement de l&apos;état et des coûts des machines…</span>
          </div>
        ) : filteredRepairs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground bg-muted/10">
            <CheckCircle2 className="h-7 w-7 text-emerald-500 mx-auto mb-1.5 opacity-80" />
            <p className="font-semibold text-foreground">
              {repairStatusFilter === 'active'
                ? 'Aucune machine en panne ou en cours de réparation actuellement'
                : 'Aucune réparation trouvée avec ces critères'}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {repairStatusFilter === 'active' && repairedCount > 0
                ? 'Cliquez sur « Toutes » ou « Réparées » pour consulter l’historique et les coûts.'
                : 'Toutes les machines rattachées fonctionnent correctement ou sont déjà réparées.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredRepairs.map((r) => {
              const isDone = r.isRepaired;
              const isWaiting = r.status.toLowerCase().includes('attente') || r.status.toLowerCase().includes('devis');
              const isTodo = r.status.toLowerCase().includes('traiter');
              const elapsed = !isDone ? daysSince(r.date || r.createdAt) : null;

              let badgeColor = 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20';
              if (isDone) {
                badgeColor = 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20';
              } else if (isWaiting) {
                badgeColor = 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20';
              } else if (isTodo) {
                badgeColor = 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/20';
              }

              return (
                <div
                  key={r.id}
                  onClick={() => setSelectedRepairId(r.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedRepairId(r.id);
                    }
                  }}
                  className={cn(
                    'group flex flex-col justify-between rounded-xl border p-3.5 transition-all text-xs bg-card shadow-2xs cursor-pointer hover:border-primary/60 hover:shadow-sm',
                    isDone ? 'border-border/70' : 'border-orange-400/40 ring-1 ring-orange-400/15'
                  )}
                >
                  <div>
                    {/* Entête de carte : Nom machine & Statut */}
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <h5 className="font-bold text-foreground text-xs truncate group-hover:text-primary transition-colors" title={r.machineName}>
                          {r.machineName}
                        </h5>
                        <p className="text-[11px] text-muted-foreground truncate font-medium mt-0.5" title={r.site}>
                          📍 {r.site}
                        </p>
                      </div>

                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold border', badgeColor)}>
                        {r.status}
                      </span>
                    </div>

                    {/* Trame visuelle 4 étapes : À traiter -> Devis -> En réparation -> Réparée */}
                    <div className="mb-2.5">
                      <div className="grid grid-cols-4 gap-1">
                        {REPAIR_STEPS.map((label, idx) => {
                          const reached = idx <= r.stepIndex;
                          return (
                            <div key={label} className="space-y-0.5" title={label}>
                              <div
                                className={cn(
                                  'h-1.5 rounded-full transition-colors',
                                  reached
                                    ? isDone
                                      ? 'bg-emerald-500'
                                      : idx === r.stepIndex
                                        ? 'bg-orange-500'
                                        : 'bg-primary'
                                    : 'bg-muted'
                                )}
                              />
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground mt-1">
                        <span>Étape {r.stepIndex + 1}/4 · {REPAIR_STEPS[r.stepIndex]}</span>
                        {elapsed !== null && (
                          <span className="font-bold text-orange-600 dark:text-orange-400">
                            Depuis {elapsed} j
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Badges Coût / Garantie / Durée */}
                    <div className="flex items-center gap-1.5 flex-wrap mb-2">
                      {r.cost !== null && r.cost > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 text-primary px-2 py-0.5 text-[10.5px] font-extrabold border border-primary/20">
                          <Euro className="h-3 w-3" />
                          {formatEur(r.cost)} HT
                        </span>
                      ) : r.underWarranty ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-300 px-2 py-0.5 text-[10.5px] font-bold border border-blue-500/20">
                          <ShieldCheck className="h-3 w-3" />
                          Sous garantie (0 €)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          Coût non chiffré
                        </span>
                      )}

                      {r.durationHours !== null && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          <Timer className="h-2.5 w-2.5" />
                          {r.durationHours} h
                        </span>
                      )}
                    </div>

                    {/* Description panne / Action Christophe */}
                    {r.actionText && (
                      <p className="text-[11px] text-foreground/80 line-clamp-2 bg-muted/40 p-2 rounded-lg border border-border/40 mb-2 leading-relaxed">
                        {r.actionText.replace(/^[☑✅☐•\-]\s*/gm, '• ')}
                      </p>
                    )}
                  </div>

                  {/* Pied de carte : Date, Prestataire & Ouverture trame */}
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground border-t border-border/50 pt-2 mt-1">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Calendar className="h-3 w-3 shrink-0" />
                      <span>{r.date ? formatDateShort(r.date) : formatDateShort(r.createdAt)}</span>
                      {r.fournisseur && <span className="text-foreground/70 font-semibold">· {r.fournisseur}</span>}
                    </span>

                    <span className="inline-flex items-center gap-0.5 text-primary font-bold shrink-0">
                      <span>Trame</span>
                      <ChevronRight className="h-3 w-3" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 3. MODALE TRAME, COÛTS & HISTORIQUE COMPLET DE LA MACHINE                 */}
      {/* ========================================================================= */}
      <Dialog open={!!selectedRepair} onOpenChange={(open) => !open && setSelectedRepairId(null)}>
        <DialogContent className="max-w-2xl w-full p-0 overflow-hidden flex flex-col max-h-[88vh]">
          {selectedRepair && (
            <>
              <div className="p-4 sm:p-5 border-b border-border bg-card flex items-start justify-between gap-3 pr-12 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={cn(
                      'h-11 w-11 rounded-xl flex items-center justify-center shrink-0',
                      selectedRepair.isRepaired
                        ? 'bg-emerald-500/15 text-emerald-600'
                        : 'bg-orange-500/15 text-orange-600'
                    )}
                  >
                    <Wrench className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <DialogTitle className="font-extrabold text-base sm:text-lg text-foreground truncate">
                      {selectedRepair.machineName}
                    </DialogTitle>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">
                      📍 {selectedRepair.site}
                      {selectedRepair.fournisseur ? ` · Prestataire : ${selectedRepair.fournisseur}` : ''}
                      {selectedRepair.bonNumber ? ` · Bon #${selectedRepair.bonNumber}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto space-y-5 text-xs flex-1">
                {/* 1. Trame visuelle d'avancement en 4 étapes */}
                <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Trame d&apos;avancement de la réparation
                    </span>
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-[11px] font-bold border',
                        selectedRepair.isRepaired
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                          : 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/25'
                      )}
                    >
                      {selectedRepair.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {REPAIR_STEPS.map((label, idx) => {
                      const done = idx < selectedRepair.stepIndex || (idx === 3 && selectedRepair.isRepaired);
                      const current = idx === selectedRepair.stepIndex && !selectedRepair.isRepaired;
                      return (
                        <div
                          key={label}
                          className={cn(
                            'rounded-lg border p-2.5 text-center transition-colors',
                            done
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                              : current
                                ? 'border-orange-500/50 bg-orange-500/10 text-orange-800 dark:text-orange-300 ring-1 ring-orange-400/20'
                                : 'border-border bg-card text-muted-foreground opacity-70'
                          )}
                        >
                          <div className="text-[10px] font-extrabold uppercase">Étape {idx + 1}</div>
                          <div className="font-bold text-xs mt-0.5">{label}</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Dates & Coûts clés */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-border/60">
                    <div className="rounded-lg bg-card border border-border p-2.5">
                      <div className="text-[10px] text-muted-foreground font-semibold">Coût HT</div>
                      <div className="font-extrabold text-sm text-primary mt-0.5">
                        {selectedRepair.cost !== null && selectedRepair.cost > 0
                          ? formatEur(selectedRepair.cost)
                          : selectedRepair.underWarranty
                            ? 'Garantie (0 €)'
                            : 'Non chiffré'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-card border border-border p-2.5">
                      <div className="text-[10px] text-muted-foreground font-semibold">Date intervention</div>
                      <div className="font-bold text-foreground mt-0.5">
                        {formatDateShort(selectedRepair.date || selectedRepair.createdAt)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-card border border-border p-2.5">
                      <div className="text-[10px] text-muted-foreground font-semibold">Temps passé</div>
                      <div className="font-bold text-foreground mt-0.5">
                        {selectedRepair.durationHours !== null ? `${selectedRepair.durationHours} h` : '—'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-card border border-border p-2.5">
                      <div className="text-[10px] text-muted-foreground font-semibold">Dernière MAJ</div>
                      <div className="font-bold text-foreground mt-0.5">
                        {formatDateShort(selectedRepair.updatedAt)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Description de la panne / Actions */}
                {selectedRepair.actionText && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Description panne &amp; actions réalisées
                    </div>
                    <div className="rounded-xl border border-border bg-card p-3.5 whitespace-pre-wrap leading-relaxed text-foreground">
                      {selectedRepair.actionText}
                    </div>
                  </div>
                )}

                {/* 3. Pièces remplacées */}
                {selectedRepair.partsReplaced && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-primary" />
                      <span>Pièces remplacées</span>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/25 p-3.5 whitespace-pre-wrap leading-relaxed text-foreground font-mono text-[11px]">
                      {selectedRepair.partsReplaced}
                    </div>
                  </div>
                )}

                {/* 4. Photos panne */}
                {selectedRepair.photos && selectedRepair.photos.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Photos jointes ({selectedRepair.photos.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedRepair.photos.map((photo, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setLightboxImage({ url: photo.url, name: photo.name })}
                          className="flex items-center gap-2 rounded-xl border border-border bg-card p-1.5 pr-3 hover:border-primary transition cursor-pointer"
                        >
                          <img src={photo.url} alt={photo.name} className="h-10 w-10 rounded-lg object-cover border border-border" />
                          <span className="font-semibold text-foreground truncate max-w-[160px]">{photo.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 5. Journal chronologique (Mises à jour Atelier + Demandes animatrices liées) */}
                {((selectedRepair.updates && selectedRepair.updates.length > 0) || linkedExchangesForRepair.length > 0) && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <MessageSquare className="h-3.5 w-3.5 text-primary" />
                      <span>Journal des échanges &amp; suivi Atelier</span>
                    </div>
                    <div className="space-y-2">
                      {selectedRepair.updates?.map((u) => (
                        <div key={u.id} className="rounded-xl border border-border bg-card p-3">
                          <div className="flex items-center justify-between text-[10.5px] text-muted-foreground mb-1">
                            <span className="font-bold text-foreground">{u.author}</span>
                            <span>{formatDateShort(u.date)}</span>
                          </div>
                          <p className="text-foreground/90 whitespace-pre-wrap leading-relaxed">{u.text}</p>
                        </div>
                      ))}
                      {linkedExchangesForRepair.map((ex) => (
                        <div key={ex.id} className="rounded-xl border border-primary/25 bg-primary/5 p-3">
                          <div className="flex items-center justify-between text-[10.5px] text-muted-foreground mb-1">
                            <span className="font-bold text-primary">
                              Demande animatrice ({ex.sender})
                            </span>
                            <span>{ex.date}</span>
                          </div>
                          <p className="text-foreground whitespace-pre-wrap leading-relaxed">{ex.message}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 6. Historique complet de cette machine & Coût cumulé */}
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <History className="h-3.5 w-3.5 text-primary" />
                      <span>Historique de cette machine ({sameMachineHistory.length} intervention{sameMachineHistory.length > 1 ? 's' : ''})</span>
                    </span>
                    <span className="rounded-full bg-primary/10 text-primary border border-primary/20 px-2.5 py-0.5 text-[11px] font-extrabold">
                      Coût cumulé machine : {formatEur(sameMachineTotalCost)}
                    </span>
                  </div>

                  <div className="divide-y divide-border/70 rounded-xl border border-border bg-card overflow-hidden">
                    {sameMachineHistory.map((h) => {
                      const isCurrent = h.id === selectedRepair.id;
                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => setSelectedRepairId(h.id)}
                          className={cn(
                            'w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition cursor-pointer',
                            isCurrent ? 'bg-primary/10' : 'hover:bg-muted/40'
                          )}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-foreground truncate">
                              {formatDateShort(h.date || h.createdAt)} · {h.fournisseur || 'Atelier'}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {h.actionText || h.name}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-extrabold text-primary tabular-nums">
                              {h.cost !== null && h.cost > 0 ? formatEur(h.cost) : h.underWarranty ? 'Garantie' : '—'}
                            </span>
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold border',
                                h.isRepaired
                                  ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25'
                                  : 'bg-orange-500/10 text-orange-700 border-orange-500/25'
                              )}
                            >
                              {h.status}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="p-3.5 border-t border-border bg-card flex items-center justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedRepairId(null)}
                  className="rounded-xl border border-border bg-muted/60 hover:bg-muted px-4 py-2 text-xs font-bold text-foreground transition cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {/* Modal Visionneuse Photo Plein Écran (Lightbox in-app sans téléchargement) */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[999999] flex flex-col items-center justify-center bg-black/90 p-3 sm:p-6 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => setLightboxImage(null)}
        >
          {/* Barre supérieure : Titre & Actions */}
          <div
            className="w-full max-w-4xl flex items-center justify-between pb-3 text-white px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 truncate pr-4">
              <ImageIcon className="h-5 w-5 text-primary shrink-0" />
              <span className="text-sm font-bold truncate">{lightboxImage.name}</span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <a
                href={lightboxImage.url}
                target="_blank"
                rel="noopener noreferrer"
                download={lightboxImage.name}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                title="Télécharger l'image"
              >
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Télécharger</span>
              </a>

              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="inline-flex items-center justify-center h-8 w-8 rounded-full bg-white/10 hover:bg-white/25 text-white transition cursor-pointer"
                title="Fermer (ou cliquer n'importe où)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Image plein écran responsive */}
          <div
            className="relative max-h-[85vh] max-w-[95vw] flex items-center justify-center overflow-hidden rounded-2xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              className="max-h-[82vh] max-w-[92vw] object-contain rounded-xl select-none"
            />
          </div>

          <p className="mt-3 text-[11px] text-white/60">
            Tapez n'importe où pour fermer et revenir au Hub
          </p>
        </div>
      )}
    </div>
  );
}
