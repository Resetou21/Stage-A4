import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Plus,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Wrench,
  Calendar,
  Hash,
  FileText,
  ChevronDown,
  ChevronUp,
  Receipt,
} from 'lucide-react';
import {
  createNewMachine,
  CreateMachineParams,
  fetchChantiersList,
  fetchVehiculesList,
  fetchMachineBoardLabelOptions,
  findMatchingChantier,
  findMatchingVehicule,
  MACHINE_TYPE_OPTIONS,
  MACHINE_FREQUENCE_OPTIONS,
  DEFAULT_MACHINE_SUPPLIERS,
} from '../services/maintenanceApi';
import { FacilitySelect } from './FacilitySelect';
import { SiteAffectationPicker } from './SiteAffectationPicker';

interface CreateMachineModalProps {
  existingMachines: Array<{ id: string | number; name: string }>;
  existingSites: string[];
  onClose: () => void;
  onSuccess: (newMachineName: string, appliedSite?: string, supplierFallback?: boolean) => void;
}

export const CreateMachineModal: React.FC<CreateMachineModalProps> = ({
  existingMachines,
  existingSites,
  onClose,
  onSuccess,
}) => {
  // Calcul automatique du prochain numéro disponible
  const nextNumber = useMemo(() => {
    let maxNum = 0;
    for (const m of existingMachines) {
      const match = m.name.match(/^(\d{1,4})\s*[-–]/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum && num < 1000) maxNum = num;
      }
    }
    return maxNum > 0 ? maxNum + 1 : 108;
  }, [existingMachines]);

  const [machineNumber, setMachineNumber] = useState<string>(String(nextNumber));
  const [modelName, setModelName] = useState<string>('');
  const [serialNumber, setSerialNumber] = useState<string>('');
  const [descriptif, setDescriptif] = useState<string>('');
  const [type, setType] = useState<string>('Autolaveuse');
  // Vide par défaut pour ne JAMAIS appliquer GROUPE FACILITY par erreur !
  const [site, setSite] = useState<string>('');
  const [frequence, setFrequence] = useState<string>('1 fois par trimestre');
  const [maintenancePreventive, setMaintenancePreventive] = useState<boolean>(true);
  const [pastilleConforme, setPastilleConforme] = useState<boolean>(true);

  // Infos achat optionnelles (repliables)
  const [showPurchaseDetails, setShowPurchaseDetails] = useState<boolean>(false);
  const [fournisseur, setFournisseur] = useState<string>('');
  const [customFournisseur, setCustomFournisseur] = useState<string>('');
  const [dateAchat, setDateAchat] = useState<string>('');
  const [prixHt, setPrixHt] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Données Monday chargées en direct (sites complets, fournisseurs, chantiers, véhicules)
  const [chantiersList, setChantiersList] = useState<Array<{ id: string; name: string }>>([]);
  const [vehiculesList, setVehiculesList] = useState<
    Array<{ id: string; name: string; immat: string; number: string }>
  >([]);
  const [boardSites, setBoardSites] = useState<string[]>([]);
  const [suppliersList, setSuppliersList] = useState<string[]>([...DEFAULT_MACHINE_SUPPLIERS]);
  const [supplierMeta, setSupplierMeta] = useState<{ type: 'status' | 'dropdown'; count: number }>({
    type: 'status',
    count: DEFAULT_MACHINE_SUPPLIERS.length,
  });

  useEffect(() => {
    fetchChantiersList().then((list) => {
      if (Array.isArray(list)) setChantiersList(list);
    });
    fetchVehiculesList().then((list) => {
      if (Array.isArray(list)) setVehiculesList(list);
    });
    fetchMachineBoardLabelOptions().then((opts) => {
      if (opts.sites.length > 0) setBoardSites(opts.sites);
      if (opts.fournisseurs.length > 0) setSuppliersList(opts.fournisseurs);
      setSupplierMeta({
        type: opts.supplierColumnType,
        count: opts.counts.fournisseurs,
      });
    });
  }, []);

  // Fusion des sites passés en prop + toutes les étiquettes de dropdown_mm8d4vj2
  const mergedExistingSites = useMemo(() => {
    const set = new Set<string>();
    for (const s of [...boardSites, ...existingSites]) {
      const clean = (s || '').trim();
      if (clean && clean !== '—') set.add(clean);
    }
    return Array.from(set);
  }, [boardSites, existingSites]);

  // Détection d'un numéro Facility déjà utilisé sur le parc actif
  const duplicateNumberMachine = useMemo(() => {
    const num = machineNumber.trim();
    if (!num) return null;
    const regex = new RegExp(`^${num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–]`);
    return existingMachines.find((m) => regex.test(m.name.trim())) || null;
  }, [machineNumber, existingMachines]);

  // Détection automatique du véhicule ou chantier correspondant au site saisi
  const matchedVehicule = useMemo(
    () => findMatchingVehicule(site, vehiculesList),
    [site, vehiculesList]
  );
  const matchedChantier = useMemo(
    () => (matchedVehicule ? null : findMatchingChantier(site, chantiersList)),
    [site, chantiersList, matchedVehicule]
  );

  // Nom complet (légende) généré
  const fullName = useMemo(() => {
    const cleanModel = modelName.trim();
    if (machineNumber.trim()) {
      return `${machineNumber.trim()} - ${cleanModel || 'NOUVELLE MACHINE'}`;
    }
    return cleanModel || 'NOUVELLE MACHINE';
  }, [machineNumber, modelName]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modelName.trim()) {
      setError('Veuillez renseigner le modèle ou la légende de la machine (ex: NILFISK SC 531).');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const parsedPrice = prixHt.trim() ? parseFloat(prixHt.replace(',', '.')) : undefined;

    const effectiveSupplier = fournisseur === '__custom__' ? customFournisseur.trim() : fournisseur.trim();

    const params: CreateMachineParams = {
      name: fullName,
      type,
      serialNumber: serialNumber.trim() || undefined,
      descriptif: descriptif.trim() || undefined,
      site: site.trim() || undefined,
      statut: 'En service',
      frequence,
      maintenancePreventive,
      pastilleConforme,
      fournisseur: effectiveSupplier || undefined,
      dateAchat: dateAchat.trim() || undefined,
      prixHt: parsedPrice !== undefined && !Number.isNaN(parsedPrice) ? parsedPrice : undefined,
      chantierId: matchedChantier?.id,
      vehiculeId: matchedVehicule?.id,
    };

    const res = await createNewMachine(params);
    setIsSubmitting(false);

    if (res.success) {
      onSuccess(fullName, res.appliedSite, res.supplierFallbackToDescriptif);
      onClose();
    } else {
      setError(res.error || 'Erreur lors de la création de la machine sur Monday.');
    }
  };

  return (
    <div
      className="erp-modal-overlay"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(27, 69, 101, 0.55)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10000,
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        className="erp-modal-sheet erp-modal-sheet-flex"
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '600px',
          boxShadow: '0 10px 40px rgba(0, 0, 0, 0.25)',
          border: '1.5px solid #D2E9F6',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          position: 'relative',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header fixe */}
        <div
          style={{
            padding: '14px 18px',
            backgroundColor: '#F8FCFE',
            borderBottom: '1px solid #E2EEF5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <span
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '10px',
                backgroundColor: '#E6F8F0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#00A35E',
                flexShrink: 0,
              }}
            >
              <Plus size={20} strokeWidth={2.5} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: '15.5px',
                  fontWeight: 800,
                  color: '#1B4565',
                  fontFamily: "'Ruda', sans-serif",
                }}
              >
                Ajouter une nouvelle machine
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748B' }}>
                Création directe sur « Liste des machines » (Monday)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: '#F1F5F9',
              border: 'none',
              cursor: 'pointer',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Formulaire avec corps scrollable et pied fixe */}
        <form
          onSubmit={handleSubmit}
          style={{
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '16px 18px',
              overflowY: 'auto',
              WebkitOverflowScrolling: 'touch',
              flex: 1,
              minHeight: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
            {error && (
              <div
                style={{
                  padding: '10px 14px',
                  backgroundColor: '#FDECEE',
                  border: '1px solid #F5C2C7',
                  borderRadius: '10px',
                  color: '#961C2E',
                  fontSize: '12.5px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            {/* Numéro Facility & Légende / Modèle */}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 110px) 1fr', gap: '10px' }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: '#1B4565',
                    marginBottom: '5px',
                    fontFamily: "'Ruda', sans-serif",
                  }}
                >
                  N° Facility
                </label>
                <input
                  type="text"
                  value={machineNumber}
                  onChange={(e) => setMachineNumber(e.target.value)}
                  placeholder="Ex: 108"
                  className="erp-mobile-input"
                  style={{
                    width: '100%',
                    padding: '9px 11px',
                    borderRadius: '10px',
                    border: duplicateNumberMachine ? '1.5px solid #F7AC37' : '1.5px solid #CBD5E1',
                    fontSize: '13.5px',
                    fontWeight: 800,
                    color: '#0369A1',
                    backgroundColor: '#F0F9FF',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: '#1B4565',
                    marginBottom: '5px',
                    fontFamily: "'Ruda', sans-serif",
                  }}
                >
                  Modèle / Légende de la machine *
                </label>
                <input
                  type="text"
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="Ex: NILFISK SC 531"
                  required
                  className="erp-mobile-input"
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1.5px solid #CBD5E1',
                    fontSize: '13.5px',
                    color: '#1B4565',
                    fontWeight: 600,
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
              </div>
            </div>

            {duplicateNumberMachine && (
              <div
                style={{
                  padding: '8px 12px',
                  backgroundColor: '#FFFBEB',
                  border: '1px solid #FCD34D',
                  borderRadius: '9px',
                  color: '#92400E',
                  fontSize: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                <span>
                  Attention : le N° <b>{machineNumber.trim()}</b> est déjà utilisé par{' '}
                  <b>{duplicateNumberMachine.name}</b> (prochain libre conseillé : <b>{nextNumber}</b>).
                </span>
              </div>
            )}

            {/* Aperçu de la légende exacte sur Monday */}
            <div
              style={{
                padding: '8px 12px',
                backgroundColor: '#F8FCFE',
                border: '1px solid #E2EEF5',
                borderRadius: '10px',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: '#3989B7',
              }}
            >
              <Sparkles size={14} color="#39A9DC" style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Légende affichée : <b style={{ color: '#1B4565' }}>{fullName}</b>
              </span>
            </div>

            {/* Numéro de série */}
            <div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  color: '#1B4565',
                  marginBottom: '5px',
                  fontFamily: "'Ruda', sans-serif",
                }}
              >
                <Hash size={13} color="#39A9DC" />
                N° de série (plaque constructeur)
              </label>
              <input
                type="text"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                placeholder="Ex: 351022233004585 (optionnel)"
                className="erp-mobile-input"
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '10px',
                  border: '1.5px solid #CBD5E1',
                  fontSize: '13.5px',
                  color: '#1B4565',
                  fontWeight: 600,
                  boxSizing: 'border-box',
                  outline: 'none',
                }}
              />
            </div>

            {/* Type de machine & Fréquence */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
                gap: '12px',
              }}
            >
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: '#1B4565',
                    marginBottom: '5px',
                    fontFamily: "'Ruda', sans-serif",
                  }}
                >
                  Type de machine
                </label>
                <FacilitySelect
                  value={type}
                  onChange={setType}
                  searchable
                  fullWidth
                  icon={<Wrench size={14} color="#39A9DC" />}
                  options={MACHINE_TYPE_OPTIONS.map((t) => ({ value: t, label: t }))}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '11.5px',
                    fontWeight: 800,
                    color: '#1B4565',
                    marginBottom: '5px',
                    fontFamily: "'Ruda', sans-serif",
                  }}
                >
                  Fréquence maintenance
                </label>
                <FacilitySelect
                  value={frequence}
                  onChange={setFrequence}
                  fullWidth
                  icon={<Calendar size={14} color="#39A9DC" />}
                  options={MACHINE_FREQUENCE_OPTIONS.map((f) => ({ value: f, label: f }))}
                />
              </div>
            </div>

            {/* Site ou Véhicule d'affectation (Combobox direct — zéro perte de saisie !) */}
            <SiteAffectationPicker
              value={site}
              onChange={setSite}
              existingSites={mergedExistingSites}
              chantiersList={chantiersList}
              vehiculesList={vehiculesList}
              placeholder="Taper ou choisir un chantier, véhicule, ou clic rapide ci-dessous..."
            />

            {/* Descriptif / Accessoires / Remarques (Texte long illimité) */}
            <div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  color: '#1B4565',
                  marginBottom: '5px',
                  fontFamily: "'Ruda', sans-serif",
                }}
              >
                <FileText size={13} color="#39A9DC" />
                Descriptif, accessoires &amp; remarques
              </label>
              <textarea
                rows={3}
                value={descriptif}
                onChange={(e) => setDescriptif(e.target.value)}
                placeholder="Ex: Livrée avec 2 brosses, plateau porte-disque, chargeur intégré, batteries gel 24V..."
                className="erp-mobile-input"
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '10px',
                  border: '1.5px solid #CBD5E1',
                  fontSize: '13px',
                  color: '#1B4565',
                  fontFamily: 'inherit',
                  lineHeight: 1.45,
                  boxSizing: 'border-box',
                  outline: 'none',
                }}
              />
            </div>

            {/* Pastille Facility & Maintenance Préventive */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))',
                gap: '10px',
                padding: '11px 14px',
                backgroundColor: '#F8FCFE',
                borderRadius: '10px',
                border: '1px solid #E2EEF5',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#1B4565',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={pastilleConforme}
                  onChange={(e) => setPastilleConforme(e.target.checked)}
                  style={{ width: '17px', height: '17px', cursor: 'pointer', accentColor: '#39A9DC' }}
                />
                Pastille Facility apposée
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#1B4565',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={maintenancePreventive}
                  onChange={(e) => setMaintenancePreventive(e.target.checked)}
                  style={{ width: '17px', height: '17px', cursor: 'pointer', accentColor: '#39A9DC' }}
                />
                Suivi préventif actif
              </label>
            </div>

            {/* Infos achat optionnelles (flexShrink: 0 pour ne jamais être écrasé en mobile/PC) */}
            <div
              style={{
                borderRadius: '10px',
                border: '1px solid #E2EEF5',
                backgroundColor: '#FFFFFF',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setShowPurchaseDetails((v) => !v)}
                style={{
                  width: '100%',
                  padding: '10px 13px',
                  border: 'none',
                  backgroundColor: '#F8FAFC',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  color: '#3989B7',
                  fontSize: '12px',
                  fontWeight: 800,
                  fontFamily: "'Ruda', sans-serif",
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Receipt size={14} />
                  Infos achat (Fournisseur, Date, Prix HT) — optionnel
                </span>
                {showPurchaseDetails ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>

              {showPurchaseDetails && (
                <div
                  style={{
                    padding: '12px',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))',
                    gap: '10px',
                    borderTop: '1px solid #E2EEF5',
                  }}
                >
                  <div>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#475569',
                        marginBottom: '4px',
                      }}
                    >
                      <span>Fournisseur</span>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 800,
                          color:
                            supplierMeta.type === 'status' && supplierMeta.count >= 36
                              ? '#B45309'
                              : '#64748B',
                        }}
                      >
                        {supplierMeta.count}/{supplierMeta.type === 'dropdown' ? '1 000' : '40'}
                      </span>
                    </label>
                    <FacilitySelect
                      value={fournisseur}
                      onChange={(val) => {
                        setFournisseur(val);
                        if (val !== '__custom__') setCustomFournisseur('');
                      }}
                      searchable
                      fullWidth
                      placeholder="Choisir..."
                      options={[
                        { value: '', label: '— Non précisé —' },
                        { value: '__custom__', label: '➕ Saisir un nouveau fournisseur...' },
                        ...suppliersList.map((s) => ({ value: s, label: s })),
                      ]}
                    />
                    {fournisseur === '__custom__' && (
                      <input
                        type="text"
                        value={customFournisseur}
                        onChange={(e) => setCustomFournisseur(e.target.value)}
                        placeholder="Nom du nouveau fournisseur..."
                        className="erp-mobile-input"
                        style={{
                          width: '100%',
                          marginTop: '6px',
                          padding: '8px 10px',
                          borderRadius: '9px',
                          border: '1.5px solid #39A9DC',
                          fontSize: '12.5px',
                          color: '#1B4565',
                          boxSizing: 'border-box',
                          outline: 'none',
                        }}
                      />
                    )}
                    {supplierMeta.type === 'status' && supplierMeta.count >= 36 && (
                      <div
                        style={{
                          marginTop: '5px',
                          fontSize: '10.5px',
                          color: '#92400E',
                          backgroundColor: '#FFFBEB',
                          border: '1px solid #FDE68A',
                          borderRadius: '7px',
                          padding: '5px 8px',
                          lineHeight: 1.35,
                        }}
                      >
                        ⚠️ {supplierMeta.count}/40 étiquettes Statut : au-delà de 40, le fournisseur bascule automatiquement dans le Descriptif sans erreur (ou passez la colonne en Menu déroulant sur Monday).
                      </div>
                    )}
                  </div>
                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#475569',
                        marginBottom: '4px',
                      }}
                    >
                      Date d&apos;achat
                    </label>
                    <input
                      type="date"
                      value={dateAchat}
                      onChange={(e) => setDateAchat(e.target.value)}
                      className="erp-mobile-input"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '9px',
                        border: '1px solid #C8DCE8',
                        fontSize: '12.5px',
                        color: '#1B4565',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#475569',
                        marginBottom: '4px',
                      }}
                    >
                      Prix HT (€)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={prixHt}
                      onChange={(e) => setPrixHt(e.target.value)}
                      placeholder="Ex: 2450"
                      className="erp-mobile-input"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '9px',
                        border: '1px solid #C8DCE8',
                        fontSize: '12.5px',
                        color: '#1B4565',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
            </div>
          </div>

          {/* Footer fixe toujours accessible sur téléphone */}
          <div
            className="erp-modal-footer"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '10px',
              padding: '12px 18px',
              backgroundColor: '#F8FCFE',
              borderTop: '1px solid #E2EEF5',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              style={{
                padding: '10px 16px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                backgroundColor: '#FFFFFF',
                color: '#64748B',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: isSubmitting ? '#94A3B8' : '#00C875',
                color: '#FFFFFF',
                fontSize: '13.5px',
                fontWeight: 800,
                cursor: isSubmitting ? 'wait' : 'pointer',
                boxShadow: '0 2px 8px rgba(0, 200, 117, 0.35)',
                transition: 'all 0.15s ease',
              }}
            >
              <CheckCircle2 size={16} />
              {isSubmitting ? 'Création en cours...' : 'Créer la machine'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
