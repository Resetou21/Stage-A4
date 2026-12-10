import React, { useEffect, useRef, useState } from 'react';
import { compressImageForWeb } from '../utils/imageOptimize';
import {
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  FolderOpen,
  ImagePlus,
  Layers,
  Lightbulb,
  Loader2,
  Newspaper,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  BrandingMap,
  BrandingSlotKey,
  CustomHubConfig,
  DEFAULT_ROADMAP_POLES,
  DEFAULT_ROADMAP_TYPES,
  RoadmapPoleConfig,
  RoadmapTypeConfig,
  SubItemOverride,
  getCustomHubs,
  getRoadmapConfig,
  resetBrandingSlot,
  saveBrandingSlot,
  saveCustomHubs,
  saveRoadmapConfig,
  uploadCustomHubCoverImage,
} from '../services/brandingService';

export interface StudioSubItemDefault {
  id: string;
  defaultTitle: string;
  defaultDescription: string;
}

export interface StudioSlotDefault {
  key: BrandingSlotKey;
  label: string;
  defaultTitle: string;
  defaultDescription: string;
  defaultImage: string;
  defaultSubItems?: StudioSubItemDefault[];
}

const ACCENT_PRESETS = [
  { label: 'Bleu Facility', color: '#1B4565', bg: '#EBF6FC' },
  { label: 'Bleu Clair', color: '#3982B3', bg: '#EBF6FC' },
  { label: 'Orange', color: '#D66927', bg: '#FFF4EB' },
  { label: 'Or', color: '#B87414', bg: '#FEF6E7' },
  { label: 'Émeraude', color: '#0E7042', bg: '#E6F9F1' },
  { label: 'Violet', color: '#7C3AED', bg: '#F5F3FF' },
];

interface CommunicationStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  monday: any;
  branding: BrandingMap;
  slots: StudioSlotDefault[];
  initialSlotKey?: string;
  onBrandingUpdated: (next: BrandingMap) => void;
  onOpenNewsPage: () => void;
}

export default function CommunicationStudioModal({
  isOpen,
  onClose,
  monday,
  branding,
  slots,
  initialSlotKey,
  onBrandingUpdated,
  onOpenNewsPage,
}: CommunicationStudioModalProps) {
  const [selectedKey, setSelectedKey] = useState<string>(initialSlotKey || 'hero');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrlText, setImageUrlText] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [clearUploaded, setClearUploaded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [subItemsDraft, setSubItemsDraft] = useState<Record<string, SubItemOverride>>({});
  const [showSubItemsEditor, setShowSubItemsEditor] = useState(false);

  // Custom Hub form state (when selectedKey === '__new_custom__' or starts with 'custom_')
  const [customTitle, setCustomTitle] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customImage, setCustomImage] = useState('');
  const [customImageFile, setCustomImageFile] = useState<File | null>(null);
  const [customImagePreview, setCustomImagePreview] = useState<string | null>(null);
  const [customOpenMode, setCustomOpenMode] = useState<'external' | 'iframe'>('external');
  const [customAccent, setCustomAccent] = useState('#1B4565');
  const [customHidden, setCustomHidden] = useState(false);
  const [confirmDeleteCustomId, setConfirmDeleteCustomId] = useState<string | null>(null);
  const customFileInputRef = useRef<HTMLInputElement>(null);

  // Boîte à Idées dynamic config state (when selectedKey === '__roadmap_config__')
  const [roadmapPoles, setRoadmapPoles] = useState<RoadmapPoleConfig[]>(DEFAULT_ROADMAP_POLES);
  const [roadmapTypes, setRoadmapTypes] = useState<RoadmapTypeConfig[]>(DEFAULT_ROADMAP_TYPES);
  const [newPoleLabel, setNewPoleLabel] = useState('');
  const [newPoleColor, setNewPoleColor] = useState('#3982B3');
  const [newTypeLabel, setNewTypeLabel] = useState('');
  const [newTypeColor, setNewTypeColor] = useState('#39A9DC');

  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const customHubs = getCustomHubs(branding);
  const isCustomMode = selectedKey === '__new_custom__' || selectedKey.startsWith('custom_');
  const isRoadmapConfigMode = selectedKey === '__roadmap_config__';
  const editingCustomHub = selectedKey.startsWith('custom_')
    ? customHubs.find((h) => h.id === selectedKey) || null
    : null;

  const activeSlot = slots.find((s) => s.key === selectedKey) || slots[0];
  const currentOverride = !isCustomMode && !isRoadmapConfigMode ? branding[selectedKey as BrandingSlotKey] : undefined;

  useEffect(() => {
    if (isOpen && initialSlotKey) {
      setSelectedKey(initialSlotKey);
    }
  }, [isOpen, initialSlotKey]);

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setConfirmDeleteCustomId(null);
    if (isRoadmapConfigMode) {
      const cfg = getRoadmapConfig(branding);
      setRoadmapPoles(cfg.poles.map((p) => ({ ...p })));
      setRoadmapTypes(cfg.types.map((t) => ({ ...t })));
      setNewPoleLabel('');
      setNewTypeLabel('');
      return;
    }
    if (isCustomMode) {
      if (customImagePreview) {
        URL.revokeObjectURL(customImagePreview);
        setCustomImagePreview(null);
      }
      setCustomImageFile(null);
      if (customFileInputRef.current) customFileInputRef.current.value = '';
      if (editingCustomHub) {
        setCustomTitle(editingCustomHub.title || '');
        setCustomDesc(editingCustomHub.description || '');
        setCustomUrl(editingCustomHub.targetUrl || '');
        setCustomImage(editingCustomHub.imageUrl || '');
        setCustomOpenMode(editingCustomHub.openMode || 'external');
        setCustomAccent(editingCustomHub.accentColor || '#1B4565');
        setCustomHidden(Boolean(editingCustomHub.hidden));
      } else {
        setCustomTitle('');
        setCustomDesc('');
        setCustomUrl('');
        setCustomImage('');
        setCustomOpenMode('external');
        setCustomAccent('#1B4565');
        setCustomHidden(false);
      }
      return;
    }
    if (!activeSlot) return;
    setTitle(currentOverride?.title || '');
    setDescription(currentOverride?.description || '');
    setHidden(Boolean(currentOverride?.hidden));
    setSubItemsDraft(currentOverride?.subItems ? { ...currentOverride.subItems } : {});
    setShowSubItemsEditor(false);
    setImageUrlText(
      currentOverride?.imageUrl && !currentOverride.imageUrl.includes('monday.com/protected_static')
        ? currentOverride.imageUrl
        : ''
    );
    setImageFile(null);
    setClearUploaded(false);
    if (localPreview) {
      URL.revokeObjectURL(localPreview);
      setLocalPreview(null);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [isOpen, selectedKey, branding]);

  if (!isOpen || !activeSlot) return null;

  const effectivePreviewImage =
    localPreview ||
    (imageUrlText.trim() && /^(https?:\/\/|\.\/|data:image\/)/i.test(imageUrlText.trim())
      ? imageUrlText.trim()
      : !clearUploaded && currentOverride?.imageUrl
      ? currentOverride.imageUrl
      : activeSlot.defaultImage);

  const handleSelectFile = (file: File | null) => {
    if (localPreview) {
      URL.revokeObjectURL(localPreview);
      setLocalPreview(null);
    }
    if (!file) {
      setImageFile(null);
      return;
    }
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'err', text: 'Veuillez choisir un fichier image (JPG, PNG, WebP).' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ type: 'err', text: 'Image trop lourde (max 10 Mo).' });
      return;
    }
    setFeedback(null);
    setClearUploaded(false);
    setImageFile(file);
    setLocalPreview(URL.createObjectURL(file));
  };

  const handleSelectCustomFile = (file: File | null) => {
    if (customImagePreview) {
      URL.revokeObjectURL(customImagePreview);
      setCustomImagePreview(null);
    }
    if (!file) {
      setCustomImageFile(null);
      return;
    }
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'err', text: 'Veuillez choisir un fichier image (JPG, PNG, WebP).' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ type: 'err', text: 'Image trop lourde (max 10 Mo).' });
      return;
    }
    setFeedback(null);
    setCustomImageFile(file);
    setCustomImagePreview(URL.createObjectURL(file));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      if (isRoadmapConfigMode) {
        const cleanPoles = roadmapPoles
          .map((p) => ({
            ...p,
            id: p.id.trim() || p.label.trim(),
            label: p.label.trim(),
          }))
          .filter((p) => p.label);
        const cleanTypes = roadmapTypes
          .map((t) => ({
            ...t,
            id: t.id.trim() || t.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'),
            label: t.label.trim(),
          }))
          .filter((t) => t.label);
        if (cleanPoles.length === 0 || cleanTypes.length === 0) {
          setFeedback({ type: 'err', text: 'Il faut conserver au moins 1 pôle et 1 nature de demande.' });
          setSaving(false);
          return;
        }
        const saved = await saveRoadmapConfig(monday, branding, {
          poles: cleanPoles,
          types: cleanTypes,
        });
        onBrandingUpdated({ ...branding, __roadmap_config__: saved });
        setFeedback({ type: 'ok', text: 'Options de la Boîte à Idées enregistrées et visibles par tous !' });
        setSaving(false);
        return;
      }

      if (isCustomMode) {
        if (!customTitle.trim()) {
          setFeedback({ type: 'err', text: 'Veuillez renseigner un nom pour ce Hub.' });
          setSaving(false);
          return;
        }
        if (!customUrl.trim() || !/^https?:\/\//i.test(customUrl.trim())) {
          setFeedback({ type: 'err', text: 'Veuillez renseigner un lien valide commençant par https://...' });
          setSaving(false);
          return;
        }
        let finalImgUrl = customImage.trim() || undefined;
        let workingMap = branding;
        if (customImageFile) {
          const optFile = await compressImageForWeb(customImageFile, 960, 0.82);
          const uploaded = await uploadCustomHubCoverImage(monday, branding, optFile);
          if (uploaded.imageUrl) {
            finalImgUrl = uploaded.imageUrl;
            setCustomImage(uploaded.imageUrl);
          }
          workingMap = {
            ...branding,
            __custom_hubs__: {
              ...(branding.__custom_hubs__ || { key: '__custom_hubs__', customHubs }),
              itemId: uploaded.itemId,
            },
          };
        }
        const hubId = editingCustomHub ? editingCustomHub.id : `custom_${Date.now()}`;
        const nextHub: CustomHubConfig = {
          id: hubId,
          title: customTitle.trim(),
          description: customDesc.trim(),
          targetUrl: customUrl.trim(),
          imageUrl: finalImgUrl,
          openMode: customOpenMode,
          accentColor: customAccent,
          hidden: customHidden || undefined,
        };
        const nextList = editingCustomHub
          ? customHubs.map((h) => (h.id === hubId ? nextHub : h))
          : [...customHubs, nextHub];
        const saved = await saveCustomHubs(monday, workingMap, nextList);
        onBrandingUpdated({ ...workingMap, __custom_hubs__: saved });
        setCustomImageFile(null);
        setSelectedKey(hubId);
        setFeedback({ type: 'ok', text: `Hub personnalisé « ${nextHub.title} » enregistré et visible par tous !` });
        setSaving(false);
        return;
      }

      let optimizedImageFile = imageFile;
      if (imageFile) {
        optimizedImageFile = await compressImageForWeb(imageFile, isHero ? 1600 : 960, 0.82);
      }

      const saved = await saveBrandingSlot(monday, branding, {
        key: activeSlot.key,
        label: activeSlot.label,
        title,
        description,
        imageUrlText,
        imageFile: optimizedImageFile,
        clearUploadedImage: clearUploaded,
        hidden: isHero ? false : hidden,
        subItems: isHero ? undefined : subItemsDraft,
      });

      const nextOverride = {
        ...saved,
        imageUrl: saved.imageUrl || (imageFile && localPreview ? localPreview : saved.imageUrl),
      };
      const nextMap: BrandingMap = {
        ...branding,
        [activeSlot.key]: nextOverride,
      };
      onBrandingUpdated(nextMap);
      setImageFile(null);
      setClearUploaded(false);
      setFeedback({ type: 'ok', text: `Modifications enregistrées pour « ${activeSlot.label} » et visibles par tous !` });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Impossible d’enregistrer la personnalisation sur Monday.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustomHubById = async (hubId: string, hubTitle: string) => {
    setResetting(true);
    setFeedback(null);
    try {
      const nextList = customHubs.filter((h) => h.id !== hubId);
      const saved = await saveCustomHubs(monday, branding, nextList);
      onBrandingUpdated({ ...branding, __custom_hubs__: saved });
      setConfirmDeleteCustomId(null);
      if (selectedKey === hubId) {
        setSelectedKey('__new_custom__');
      }
      setFeedback({ type: 'ok', text: `Hub « ${hubTitle} » supprimé définitivement !` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Erreur lors de la suppression.' });
    } finally {
      setResetting(false);
    }
  };

  const handleResetRoadmapConfig = async () => {
    setResetting(true);
    setFeedback(null);
    try {
      const saved = await saveRoadmapConfig(monday, branding, {
        poles: DEFAULT_ROADMAP_POLES,
        types: DEFAULT_ROADMAP_TYPES,
      });
      onBrandingUpdated({ ...branding, __roadmap_config__: saved });
      setRoadmapPoles(DEFAULT_ROADMAP_POLES.map((p) => ({ ...p })));
      setRoadmapTypes(DEFAULT_ROADMAP_TYPES.map((t) => ({ ...t })));
      setFeedback({ type: 'ok', text: 'Options de la Boîte à Idées réinitialisées par défaut.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Erreur lors de la réinitialisation.' });
    } finally {
      setResetting(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setFeedback(null);
    try {
      await resetBrandingSlot(monday, branding, activeSlot.key);
      const nextMap: BrandingMap = { ...branding };
      delete nextMap[activeSlot.key];
      onBrandingUpdated(nextMap);
      setTitle('');
      setDescription('');
      setImageUrlText('');
      setImageFile(null);
      setClearUploaded(false);
      if (localPreview) {
        URL.revokeObjectURL(localPreview);
        setLocalPreview(null);
      }
      setFeedback({ type: 'ok', text: `« ${activeSlot.label} » remis aux valeurs par défaut.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Erreur lors de la réinitialisation.' });
    } finally {
      setResetting(false);
    }
  };

  const isHero = activeSlot.key === 'hero';

  return (
    <div
      onClick={onClose}
      className="modal-backdrop-in facility-modal-overlay"
      style={{
        backgroundColor: 'rgba(15, 23, 42, 0.58)',
        backdropFilter: 'blur(6px)',
        zIndex: 270,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-spring-in"
        style={{
          width: '960px',
          maxWidth: '100%',
          maxHeight: '100%',
          backgroundColor: '#FFFFFF',
          borderRadius: '20px',
          border: '1px solid #D7EAF5',
          boxShadow: '0 24px 60px rgba(27, 69, 101, 0.28)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 22px',
            backgroundColor: '#1B4565',
            backgroundImage: 'linear-gradient(135deg, #1B4565 0%, #D66927 100%)',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '11px',
                backgroundColor: 'rgba(255,255,255,0.18)',
                border: '1px solid rgba(255,255,255,0.38)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Palette size={20} color="#F7AC37" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontFamily: "'Ruda', sans-serif", fontSize: '17px', fontWeight: 900, color: '#FFFFFF' }}>
                Studio Communication — Éditer l’Accueil &amp; les Hubs
              </h2>
              <p style={{ margin: '2px 0 0 0', fontSize: '11.5px', color: 'rgba(255,255,255,0.85)' }}>
                Réservé à Léa (Communication) &amp; Admins — Modifiez la bannière, les noms, textes et photos visibles par toute l’entreprise.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenNewsPage();
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.35)',
                backgroundColor: 'rgba(255,255,255,0.16)',
                color: '#FFFFFF',
                fontSize: '11.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Newspaper size={13} />
              <span>Gérer les Actualités</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'rgba(255,255,255,0.16)',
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

        {/* Sélecteur d'élément à personnaliser */}
        <div
          style={{
            padding: '12px 22px',
            backgroundColor: '#F4F9FC',
            borderBottom: '1px solid #D7EAF5',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          {slots.map((slot) => {
            const active = slot.key === selectedKey;
            const ov = branding[slot.key];
            const customized = Boolean(
              ov?.title || ov?.description || ov?.imageUrl || ov?.hidden || (ov?.subItems && Object.keys(ov.subItems).length > 0)
            );
            return (
              <button
                key={slot.key}
                type="button"
                onClick={() => setSelectedKey(slot.key)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 12px',
                  borderRadius: '999px',
                  border: active ? '1.5px solid #1B4565' : '1px solid #CBD5E1',
                  backgroundColor: active ? '#1B4565' : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#1B4565',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  opacity: ov?.hidden && !active ? 0.6 : 1,
                }}
              >
                {slot.key === 'hero' && <Sparkles size={12} color={active ? '#F7AC37' : '#D66927'} />}
                {ov?.hidden && <EyeOff size={11} color={active ? '#F7AC37' : '#94A3B8'} />}
                <span>{slot.label}</span>
                {customized && !ov?.hidden && (
                  <span
                    title="Personnalisé"
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: '50%',
                      backgroundColor: '#00C875',
                    }}
                  />
                )}
              </button>
            );
          })}

          {customHubs.map((ch) => {
            const active = ch.id === selectedKey;
            return (
              <div
                key={ch.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  borderRadius: '999px',
                  border: active ? '1.5px solid #D66927' : '1px solid #FDBA74',
                  backgroundColor: active ? '#D66927' : '#FFF7ED',
                  overflow: 'hidden',
                  opacity: ch.hidden && !active ? 0.65 : 1,
                }}
              >
                <button
                  type="button"
                  onClick={() => setSelectedKey(ch.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 9px 6px 12px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: active ? '#FFFFFF' : '#9A3412',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {ch.hidden ? <EyeOff size={11} /> : <Layers size={11} />}
                  <span>{ch.title}</span>
                </button>
                <button
                  type="button"
                  title={`Supprimer « ${ch.title} »`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedKey(ch.id);
                    setConfirmDeleteCustomId(ch.id);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '6px 8px 6px 4px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: active ? 'rgba(255,255,255,0.85)' : '#DC2626',
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setSelectedKey('__new_custom__')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 12px',
              borderRadius: '999px',
              border: selectedKey === '__new_custom__' ? '1.5px solid #0E7042' : '1.5px dashed #10B981',
              backgroundColor: selectedKey === '__new_custom__' ? '#0E7042' : '#ECFDF5',
              color: selectedKey === '__new_custom__' ? '#FFFFFF' : '#047857',
              fontSize: '11.5px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Plus size={12} />
            <span>Nouveau Hub</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedKey('__roadmap_config__')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 12px',
              borderRadius: '999px',
              border: isRoadmapConfigMode ? '1.5px solid #B87414' : '1px solid #F7AC37',
              backgroundColor: isRoadmapConfigMode ? '#B87414' : '#FEF6E7',
              color: isRoadmapConfigMode ? '#FFFFFF' : '#92400E',
              fontSize: '11.5px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <Lightbulb size={12} />
            <span>Boîte à Idées (Pôles &amp; Natures)</span>
          </button>
        </div>

        {/* Contenu d'édition */}
        <form onSubmit={handleSave} style={{ flex: 1, overflowY: 'auto', padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {isRoadmapConfigMode ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ padding: '12px 14px', borderRadius: '12px', backgroundColor: '#FEF6E7', border: '1px solid #F7AC37', fontSize: '12px', color: '#92400E' }}>
                <strong>Personnalisation de la Boîte à Idées</strong> — Ajoutez, renommez ou supprimez les <strong>Pôles concernés</strong> et les <strong>Natures de demande</strong> proposés lors de la création d’une idée. Les changements s’appliquent immédiatement à toute l’entreprise.
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '16px' }}>
                {/* Colonne 1 : Pôles concernés */}
                <div style={{ borderRadius: '14px', border: '1px solid #D7EAF5', backgroundColor: '#F8FBFE', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565' }}>
                    Pôles concernés ({roadmapPoles.length})
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {roadmapPoles.map((pole, idx) => (
                      <div
                        key={`${pole.id}-${idx}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 8px',
                          borderRadius: '10px',
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #E2E8F0',
                        }}
                      >
                        <span style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: pole.color, flexShrink: 0 }} />
                        <input
                          type="text"
                          value={pole.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRoadmapPoles((prev) => prev.map((p, i) => (i === idx ? { ...p, label: val } : p)));
                          }}
                          style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: '12px', fontWeight: 700, color: '#0F172A' }}
                        />
                        <button
                          type="button"
                          disabled={roadmapPoles.length <= 1}
                          title="Supprimer ce pôle"
                          onClick={() => setRoadmapPoles((prev) => prev.filter((_, i) => i !== idx))}
                          style={{
                            border: 'none',
                            backgroundColor: 'transparent',
                            color: roadmapPoles.length <= 1 ? '#CBD5E1' : '#DC2626',
                            cursor: roadmapPoles.length <= 1 ? 'not-allowed' : 'pointer',
                            padding: '4px',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Ajouter un pôle */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '6px', borderTop: '1px solid #E2E8F0' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        value={newPoleLabel}
                        onChange={(e) => setNewPoleLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const clean = newPoleLabel.trim();
                            if (!clean) return;
                            const preset = ACCENT_PRESETS.find((p) => p.color === newPoleColor) || ACCENT_PRESETS[1];
                            setRoadmapPoles((prev) => [
                              ...prev,
                              { id: clean, label: clean, color: preset.color, bg: preset.bg, iconKey: 'layers' },
                            ]);
                            setNewPoleLabel('');
                          }
                        }}
                        placeholder="+ Nom du nouveau pôle (ex: Logistique, CSE...)"
                        style={{ flex: 1, padding: '7px 10px', borderRadius: '8px', border: '1.5px solid #CBD5E1', fontSize: '12px' }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = newPoleLabel.trim();
                          if (!clean) return;
                          const preset = ACCENT_PRESETS.find((p) => p.color === newPoleColor) || ACCENT_PRESETS[1];
                          setRoadmapPoles((prev) => [
                            ...prev,
                            { id: clean, label: clean, color: preset.color, bg: preset.bg, iconKey: 'layers' },
                          ]);
                          setNewPoleLabel('');
                        }}
                        style={{
                          padding: '7px 12px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: '#1B4565',
                          color: '#FFFFFF',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <Plus size={12} /> Ajouter
                      </button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>Couleur :</span>
                      {ACCENT_PRESETS.map((p) => (
                        <button
                          key={p.color}
                          type="button"
                          onClick={() => setNewPoleColor(p.color)}
                          style={{
                            width: '16px',
                            height: '16px',
                            borderRadius: '50%',
                            backgroundColor: p.color,
                            border: newPoleColor === p.color ? '2px solid #0F172A' : '1px solid #FFFFFF',
                            cursor: 'pointer',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Colonne 2 : Natures de la demande */}
                <div style={{ borderRadius: '14px', border: '1px solid #D7EAF5', backgroundColor: '#F8FBFE', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#1B4565' }}>
                    Natures de la demande ({roadmapTypes.length})
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {roadmapTypes.map((tp, idx) => (
                      <div
                        key={`${tp.id}-${idx}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 8px',
                          borderRadius: '10px',
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #E2E8F0',
                        }}
                      >
                        <span style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: tp.color, flexShrink: 0 }} />
                        <input
                          type="text"
                          value={tp.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRoadmapTypes((prev) => prev.map((t, i) => (i === idx ? { ...t, label: val } : t)));
                          }}
                          style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: '12px', fontWeight: 700, color: '#0F172A' }}
                        />
                        <button
                          type="button"
                          disabled={roadmapTypes.length <= 1}
                          title="Supprimer cette nature"
                          onClick={() => setRoadmapTypes((prev) => prev.filter((_, i) => i !== idx))}
                          style={{
                            border: 'none',
                            backgroundColor: 'transparent',
                            color: roadmapTypes.length <= 1 ? '#CBD5E1' : '#DC2626',
                            cursor: roadmapTypes.length <= 1 ? 'not-allowed' : 'pointer',
                            padding: '4px',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Ajouter une nature */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '6px', borderTop: '1px solid #E2E8F0' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        value={newTypeLabel}
                        onChange={(e) => setNewTypeLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const clean = newTypeLabel.trim();
                            if (!clean) return;
                            const id = `type_${Date.now()}`;
                            setRoadmapTypes((prev) => [
                              ...prev,
                              { id, label: clean, color: newTypeColor, iconKey: 'sparkles' },
                            ]);
                            setNewTypeLabel('');
                          }
                        }}
                        placeholder="+ Nouvelle nature (ex: Demande de formation...)"
                        style={{ flex: 1, padding: '7px 10px', borderRadius: '8px', border: '1.5px solid #CBD5E1', fontSize: '12px' }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = newTypeLabel.trim();
                          if (!clean) return;
                          const id = `type_${Date.now()}`;
                          setRoadmapTypes((prev) => [
                            ...prev,
                            { id, label: clean, color: newTypeColor, iconKey: 'sparkles' },
                          ]);
                          setNewTypeLabel('');
                        }}
                        style={{
                          padding: '7px 12px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: '#1B4565',
                          color: '#FFFFFF',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <Plus size={12} /> Ajouter
                      </button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 700 }}>Couleur :</span>
                      {ACCENT_PRESETS.map((p) => (
                        <button
                          key={p.color}
                          type="button"
                          onClick={() => setNewTypeColor(p.color)}
                          style={{
                            width: '16px',
                            height: '16px',
                            borderRadius: '50%',
                            backgroundColor: p.color,
                            border: newTypeColor === p.color ? '2px solid #0F172A' : '1px solid #FFFFFF',
                            cursor: 'pointer',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : isCustomMode ? (
            <>
              {/* Liste rapide des Hubs personnalisés existants (avec suppression directe en 1 clic) */}
              {customHubs.length > 0 && (
                <div style={{ borderRadius: '12px', border: '1px solid #FED7AA', backgroundColor: '#FFF7ED', padding: '10px 12px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 900, color: '#9A3412', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                    Hubs ajoutés ({customHubs.length}) — Modifier ou Supprimer
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {customHubs.map((ch) => (
                      <div
                        key={ch.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '7px 10px',
                          borderRadius: '10px',
                          backgroundColor: '#FFFFFF',
                          border: ch.id === selectedKey ? '1.5px solid #D66927' : '1px solid #FDBA74',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#1B4565' }}>
                            {ch.title} {ch.hidden && <span style={{ color: '#DC2626', fontSize: '10.5px' }}>(Masqué)</span>}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ch.targetUrl}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={() => setSelectedKey(ch.id)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '8px',
                              border: '1px solid #CBD5E1',
                              backgroundColor: ch.id === selectedKey ? '#1B4565' : '#FFFFFF',
                              color: ch.id === selectedKey ? '#FFFFFF' : '#1B4565',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {ch.id === selectedKey ? 'En cours' : 'Modifier'}
                          </button>
                          {confirmDeleteCustomId === ch.id ? (
                            <>
                              <button
                                type="button"
                                disabled={resetting}
                                onClick={() => void handleDeleteCustomHubById(ch.id, ch.title)}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '8px',
                                  border: 'none',
                                  backgroundColor: '#DC2626',
                                  color: '#FFFFFF',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                {resetting ? 'Suppression…' : 'Confirmer'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCustomId(null)}
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '8px',
                                  border: '1px solid #CBD5E1',
                                  backgroundColor: '#FFFFFF',
                                  color: '#475569',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                Annuler
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCustomId(ch.id)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '5px 10px',
                                borderRadius: '8px',
                                border: '1px solid #FECACA',
                                backgroundColor: '#FEF2F2',
                                color: '#DC2626',
                                fontSize: '11px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              <Trash2 size={12} />
                              <span>Supprimer</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Aperçu Custom Hub */}
              <div
                style={{
                  position: 'relative',
                  borderRadius: '16px',
                  overflow: 'hidden',
                  height: '148px',
                  backgroundImage: `linear-gradient(135deg, rgba(16, 43, 66, 0.85) 0%, rgba(27, 69, 101, 0.72) 55%, rgba(57, 137, 183, 0.68) 100%), url('${customImagePreview || customImage.trim() || './images/hero-banner.jpg'}')`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  padding: '18px 20px',
                  color: '#FFFFFF',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  border: `2px solid ${customAccent}`,
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    top: '10px',
                    left: '12px',
                    padding: '3px 9px',
                    borderRadius: '999px',
                    backgroundColor: customAccent,
                    color: '#FFFFFF',
                    fontSize: '10px',
                    fontWeight: 800,
                  }}
                >
                  {editingCustomHub ? 'HUB PERSONNALISÉ' : 'NOUVEAU HUB'}
                </span>
                {editingCustomHub && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCustomId(editingCustomHub.id)}
                    style={{
                      position: 'absolute',
                      top: '10px',
                      right: '12px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '999px',
                      border: '1px solid rgba(254,202,202,0.8)',
                      backgroundColor: 'rgba(220, 38, 38, 0.9)',
                      color: '#FFFFFF',
                      fontSize: '10.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <Trash2 size={11} />
                    <span>Supprimer ce Hub</span>
                  </button>
                )}
                <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '19px', fontWeight: 900, textShadow: '0 2px 8px rgba(0,0,0,0.35)' }}>
                  {customTitle.trim() || 'Nom du nouveau Hub'}
                </div>
                <div style={{ fontSize: '12.5px', color: 'rgba(255,255,255,0.92)', marginTop: '4px', maxWidth: '680px' }}>
                  {customDesc.trim() || 'Description affichée sur la carte du Hub Global'}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '14px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#1B4565', marginBottom: '4px' }}>
                      Nom du Hub *
                    </label>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="Ex: Formation & Academy, CSE, Qualité..."
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '13px', color: '#0F172A' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#1B4565', marginBottom: '4px' }}>
                      Description
                    </label>
                    <textarea
                      value={customDesc}
                      onChange={(e) => setCustomDesc(e.target.value)}
                      placeholder="Courte description affichée sur la carte"
                      rows={3}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '13px', color: '#0F172A', fontFamily: 'inherit', resize: 'vertical' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#1B4565', marginBottom: '4px' }}>
                      Lien cible (URL) *
                    </label>
                    <input
                      type="url"
                      value={customUrl}
                      onChange={(e) => setCustomUrl(e.target.value)}
                      placeholder="https://..."
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '13px', color: '#0F172A' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#1B4565', marginBottom: '4px' }}>
                      Image de couverture (glisser-déposer ou URL)
                    </label>
                    <input
                      ref={customFileInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => handleSelectCustomFile(e.target.files?.[0] || null)}
                    />
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        value={customImage}
                        onChange={(e) => setCustomImage(e.target.value)}
                        placeholder="https://... ou importer une photo"
                        style={{ flex: 1, padding: '8px 10px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '12.5px', color: '#0F172A' }}
                      />
                      <button
                        type="button"
                        onClick={() => customFileInputRef.current?.click()}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '8px 11px',
                          borderRadius: '10px',
                          border: '1.5px solid #3982B3',
                          backgroundColor: '#EBF6FC',
                          color: '#1B4565',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <ImagePlus size={13} />
                        <span>{customImageFile ? 'Image prête ✓' : 'Photo'}</span>
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => setCustomOpenMode('external')}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: customOpenMode === 'external' ? '1.5px solid #1B4565' : '1px solid #CBD5E1',
                          backgroundColor: customOpenMode === 'external' ? '#EBF6FC' : '#FFFFFF',
                          color: '#1B4565',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <ExternalLink size={11} /> Nouvel onglet
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomOpenMode('iframe')}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: customOpenMode === 'iframe' ? '1.5px solid #1B4565' : '1px solid #CBD5E1',
                          backgroundColor: customOpenMode === 'iframe' ? '#EBF6FC' : '#FFFFFF',
                          color: '#1B4565',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Intégré (iframe)
                      </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      {ACCENT_PRESETS.map((p) => (
                        <button
                          key={p.color}
                          type="button"
                          title={p.label}
                          onClick={() => setCustomAccent(p.color)}
                          style={{
                            width: '20px',
                            height: '20px',
                            borderRadius: '50%',
                            backgroundColor: p.color,
                            border: customAccent === p.color ? '2.5px solid #0F172A' : '1.5px solid #FFFFFF',
                            boxShadow: '0 0 0 1px #CBD5E1',
                            cursor: 'pointer',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', fontWeight: 700, color: '#475569', cursor: 'pointer', marginTop: '2px' }}>
                    <input
                      type="checkbox"
                      checked={customHidden}
                      onChange={(e) => setCustomHidden(e.target.checked)}
                    />
                    <span>Masquer temporairement ce Hub sur l’accueil</span>
                  </label>
                </div>
              </div>
            </>
          ) : (
            <>
          {/* Aperçu visuel en direct */}
          <div
            style={{
              position: 'relative',
              borderRadius: '16px',
              overflow: 'hidden',
              height: isHero ? '160px' : '148px',
              backgroundImage: `linear-gradient(135deg, rgba(16, 43, 66, 0.85) 0%, rgba(27, 69, 101, 0.72) 55%, rgba(57, 137, 183, 0.68) 100%), url('${effectivePreviewImage}')`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              padding: '18px 20px',
              color: '#FFFFFF',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              border: '1.5px solid #D7EAF5',
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '10px',
                left: '12px',
                padding: '3px 9px',
                borderRadius: '999px',
                backgroundColor: 'rgba(15, 23, 42, 0.65)',
                color: '#F7AC37',
                fontSize: '10px',
                fontWeight: 800,
              }}
            >
              APERÇU EN DIRECT
            </span>
            <div style={{ fontFamily: "'Ruda', sans-serif", fontSize: '19px', fontWeight: 900, textShadow: '0 2px 8px rgba(0,0,0,0.35)' }}>
              {isHero
                ? title.trim() || activeSlot.defaultTitle
                : title.trim() || activeSlot.defaultTitle}
            </div>
            <div style={{ fontSize: '12.5px', color: 'rgba(255,255,255,0.92)', marginTop: '4px', maxWidth: '680px' }}>
              {description.trim() || activeSlot.defaultDescription}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '16px' }}>
            {/* Champs texte */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#1B4565', marginBottom: '5px' }}>
                  {isHero ? 'Titre d’accueil (laisser vide = « Bonjour Prénom ☀️ »)' : 'Nom affiché du Hub'}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={activeSlot.defaultTitle}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0F172A',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#1B4565', marginBottom: '5px' }}>
                  {isHero ? 'Texte sous le titre (page d’accueil)' : 'Description de la carte'}
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={activeSlot.defaultDescription}
                  rows={4}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13px',
                    color: '#0F172A',
                    fontFamily: 'inherit',
                    resize: 'vertical',
                    lineHeight: 1.5,
                  }}
                />
              </div>
            </div>

            {/* Image de fond / couverture */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#1B4565' }}>
                {isHero ? 'Photo de fond de la page d’accueil' : 'Image de couverture de la carte'}
              </label>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
              />

              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleSelectFile(f);
                }}
                style={{
                  borderRadius: '12px',
                  border: '2px dashed #B7D8EA',
                  backgroundColor: '#F4F9FC',
                  padding: '16px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <ImagePlus size={22} color="#39A9DC" />
                <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#1B4565' }}>
                  {imageFile ? `Photo prête : ${imageFile.name}` : 'Cliquer ou glisser une photo ici'}
                </div>
                <div style={{ fontSize: '11px', color: '#64748B' }}>
                  JPG, PNG ou WebP (max 10 Mo) — hébergée sur Monday
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>
                  Ou coller une URL d’image directe (optionnel)
                </label>
                <input
                  type="text"
                  value={imageUrlText}
                  onChange={(e) => setImageUrlText(e.target.value)}
                  placeholder="https://..."
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '12px',
                    color: '#0F172A',
                  }}
                />
              </div>

              {(currentOverride?.imageUrl || localPreview) && (
                <button
                  type="button"
                  onClick={() => {
                    handleSelectFile(null);
                    setImageUrlText('');
                    setClearUploaded(true);
                  }}
                  style={{
                    alignSelf: 'flex-start',
                    padding: '5px 10px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#64748B',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Revenir à l’image par défaut
                </button>
              )}
            </div>
          </div>

          {/* Visibilité globale du Hub (masquer / afficher pour tous) */}
          {!isHero && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                padding: '10px 14px',
                borderRadius: '12px',
                backgroundColor: hidden ? '#FEF2F2' : '#F8FAFC',
                border: `1px solid ${hidden ? '#FECACA' : '#E2E8F0'}`,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {hidden ? <EyeOff size={15} color="#DC2626" /> : <Eye size={15} color="#10B981" />}
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: '#1B4565' }}>
                    {hidden ? 'Hub masqué sur l’accueil pour toute l’entreprise' : 'Hub visible sur la page d’accueil'}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748B' }}>
                    Permet de retirer temporairement un pôle sans toucher au code.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHidden((prev) => !prev)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: `1px solid ${hidden ? '#10B981' : '#EF4444'}`,
                  backgroundColor: '#FFFFFF',
                  color: hidden ? '#047857' : '#DC2626',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {hidden ? 'Réafficher ce Hub' : 'Masquer ce Hub'}
              </button>
            </div>
          )}

          {/* Personnalisation des sous-onglets (Détails du Hub) */}
          {!isHero && activeSlot.defaultSubItems && activeSlot.defaultSubItems.length > 0 && (
            <div
              style={{
                borderRadius: '12px',
                border: '1px solid #D7EAF5',
                backgroundColor: '#F8FBFE',
                overflow: 'hidden',
              }}
            >
              <button
                type="button"
                onClick={() => setShowSubItemsEditor((v) => !v)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  backgroundColor: 'transparent',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  color: '#1B4565',
                  fontSize: '12px',
                  fontWeight: 800,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                  <FolderOpen size={14} color="#3982B3" />
                  <span>Modifier les titres &amp; descriptions des sous-onglets ({activeSlot.defaultSubItems.length})</span>
                </span>
                <span style={{ fontSize: '11px', color: '#3982B3' }}>
                  {showSubItemsEditor ? 'Masquer ▲' : 'Déplier ▼'}
                </span>
              </button>

              {showSubItemsEditor && (
                <div style={{ padding: '0 14px 14px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {activeSlot.defaultSubItems.map((sub) => {
                    const draft = subItemsDraft[sub.id] || {};
                    return (
                      <div
                        key={sub.id}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '10px',
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #E2E8F0',
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
                          gap: '8px',
                        }}
                      >
                        <div>
                          <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                            Titre du sous-onglet
                          </label>
                          <input
                            type="text"
                            value={draft.title || ''}
                            onChange={(e) =>
                              setSubItemsDraft((prev) => ({
                                ...prev,
                                [sub.id]: { ...prev[sub.id], title: e.target.value },
                              }))
                            }
                            placeholder={sub.defaultTitle}
                            style={{
                              width: '100%',
                              padding: '7px 10px',
                              borderRadius: '8px',
                              border: '1px solid #CBD5E1',
                              fontSize: '12px',
                              color: '#0F172A',
                            }}
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 800, color: '#475569', marginBottom: '3px' }}>
                            Sous-titre / Description
                          </label>
                          <input
                            type="text"
                            value={draft.description || ''}
                            onChange={(e) =>
                              setSubItemsDraft((prev) => ({
                                ...prev,
                                [sub.id]: { ...prev[sub.id], description: e.target.value },
                              }))
                            }
                            placeholder={sub.defaultDescription}
                            style={{
                              width: '100%',
                              padding: '7px 10px',
                              borderRadius: '8px',
                              border: '1px solid #CBD5E1',
                              fontSize: '12px',
                              color: '#0F172A',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
            </>
          )}

          {feedback && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '10px',
                backgroundColor: feedback.type === 'ok' ? '#E6F9F1' : '#FEF2F2',
                color: feedback.type === 'ok' ? '#0E7042' : '#B91C1C',
                border: `1px solid ${feedback.type === 'ok' ? '#A7F3D0' : '#FECACA'}`,
                fontSize: '12px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              {feedback.type === 'ok' && <Check size={15} />}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Footer actions */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', paddingTop: '8px', borderTop: '1px solid #EBF6FC' }}>
            {isRoadmapConfigMode ? (
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetRoadmapConfig()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 13px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#D66927',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {resetting ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                <span>Réinitialiser par défaut</span>
              </button>
            ) : isCustomMode ? (
              editingCustomHub ? (
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => void handleDeleteCustomHubById(editingCustomHub.id, editingCustomHub.title)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 13px',
                    borderRadius: '10px',
                    border: '1px solid #FECACA',
                    backgroundColor: '#FEF2F2',
                    color: '#DC2626',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {resetting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  <span>Supprimer ce Hub</span>
                </button>
              ) : (
                <div />
              )
            ) : (
              <button
                type="button"
                disabled={resetting || !currentOverride?.itemId}
                onClick={handleReset}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 13px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: currentOverride?.itemId ? '#D66927' : '#94A3B8',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: currentOverride?.itemId ? 'pointer' : 'not-allowed',
                }}
              >
                {resetting ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                <span>Réinitialiser « {activeSlot.label} »</span>
              </button>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: '9px 14px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#475569',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Fermer
              </button>
              <button
                type="submit"
                disabled={saving}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '9px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#1B4565',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: saving ? 'wait' : 'pointer',
                  boxShadow: '0 4px 12px rgba(27,69,101,0.22)',
                }}
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>{saving ? 'Enregistrement…' : 'Enregistrer pour tout le monde'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
