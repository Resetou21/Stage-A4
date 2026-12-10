import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Pencil,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Wrench,
  Calendar,
  Hash,
  FileText,
  ChevronDown,
  ChevronUp,
  Receipt,
  Copy,
  Activity,
} from 'lucide-react';
import type { Machine } from '../types';
import {
  updateMachineDetails,
  fetchChantiersList,
  fetchVehiculesList,
  fetchMachineBoardLabelOptions,
  findMatchingChantier,
  findMatchingVehicule,
  extractMachineDescriptif,
  MACHINE_TYPE_OPTIONS,
  MACHINE_FREQUENCE_OPTIONS,
  MACHINE_STATUS_OPTIONS,
  DEFAULT_MACHINE_SUPPLIERS,
} from '../services/maintenanceApi';
import { FacilitySelect } from './FacilitySelect';
import { MachineSelect } from './MachineSelect';
import { SiteAffectationPicker } from './SiteAffectationPicker';

interface EditMachineModalProps {
  machines: Machine[];
  initialMachineId?: string | null;
  existingSites: string[];
  getCol: (m: Machine, colId: string) => string;
  onClose: () => void;
  onSuccess: (updatedMachineName: string, supplierFallback?: boolean) => Promise<void> | void;
}

function getRawColText(m: Machine, colId: string): string {
  const col = m.column_values?.find((c) => c.id === colId);
  const val = (col?.text || col?.display_value || '').trim();
  return val === '—' ? '' : val;
}

function isColChecked(m: Machine, colId: string): boolean {
  const col = m.column_values?.find((c) => c.id === colId);
  if (!col) return false;
  if (col.text?.toLowerCase() === 'v' || col.text?.toLowerCase() === 'true') return true;
  if (col.value) {
    try {
      const parsed = JSON.parse(col.value);
      return parsed?.checked === 'true' || parsed?.checked === true;
    } catch {}
  }
  return false;
}

function splitMachineLegend(fullName: string): { num: string; model: string } {
  const trimmed = (fullName || '').trim();
  const match = trimmed.match(/^(\d{1,4})\s*[-–]\s*(.*)$/);
  if (match) {
    return { num: match[1].trim(), model: match[2].trim() };
  }
  return { num: '', model: trimmed };
}

export const EditMachineModal: React.FC<EditMachineModalProps> = ({
  machines,
  initialMachineId,
  existingSites,
  getCol,
  onClose,
  onSuccess,
}) => {
  const [selectedMachineId, setSelectedMachineId] = useState<string>(initialMachineId || '');

  // Champs éditables
  const [machineNumber, setMachineNumber] = useState<string>('');
  const [modelName, setModelName] = useState<string>('');
  const [serialNumber, setSerialNumber] = useState<string>('');
  const [descriptif, setDescriptif] = useState<string>('');
  const [existingExitLine, setExistingExitLine] = useState<string>('');
  const [legacyAccessoires, setLegacyAccessoires] = useState<string>('');
  const [legacyObservations, setLegacyObservations] = useState<string>('');
  const [type, setType] = useState<string>('Autolaveuse');
  const [site, setSite] = useState<string>('');
  const [previousSite, setPreviousSite] = useState<string>('');
  const [statut, setStatut] = useState<string>('En service');
  const [frequence, setFrequence] = useState<string>('1 fois par trimestre');
  const [maintenancePreventive, setMaintenancePreventive] = useState<boolean>(true);
  const [pastilleConforme, setPastilleConforme] = useState<boolean>(true);
  const [pastilleTouched, setPastilleTouched] = useState<boolean>(false);
  const [previousSerialNumber, setPreviousSerialNumber] = useState<string>('');
  const [previousDescriptif, setPreviousDescriptif] = useState<string>('');
  const [previousFournisseur, setPreviousFournisseur] = useState<string>('');
  const [previousDateAchat, setPreviousDateAchat] = useState<string>('');
  const [previousPrixHt, setPreviousPrixHt] = useState<string>('');

  // Infos achat (ouvert par défaut en modification pour voir Fournisseur / Date / Prix immédiatement)
  const [showPurchaseDetails, setShowPurchaseDetails] = useState<boolean>(true);
  const [fournisseur, setFournisseur] = useState<string>('');
  const [customFournisseur, setCustomFournisseur] = useState<string>('');
  const [dateAchat, setDateAchat] = useState<string>('');
  const [prixHt, setPrixHt] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Référentiels live Monday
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

  const selectedMachine = useMemo(
    () => machines.find((m) => String(m.id) === String(selectedMachineId)) || null,
    [machines, selectedMachineId]
  );

  // Pré-remplissage complet dès qu'une machine est sélectionnée
  useEffect(() => {
    if (!selectedMachine) return;
    setError(null);
    const { num, model } = splitMachineLegend(selectedMachine.name);
    setMachineNumber(num);
    setModelName(model);
    const rawSerial = getRawColText(selectedMachine, 'dropdown_mm8dt337');
    setSerialNumber(rawSerial);
    setPreviousSerialNumber(rawSerial);

    const descInfo = extractMachineDescriptif(selectedMachine);
    setDescriptif(descInfo.descriptif);
    setPreviousDescriptif(descInfo.descriptif);
    setExistingExitLine(descInfo.exitLine);
    setLegacyAccessoires(descInfo.legacyAccessoires);
    setLegacyObservations(descInfo.legacyObservations);

    const rawType = getRawColText(selectedMachine, 'color_mm8t2mn5');
    setType(rawType || 'Autolaveuse');

    const rawSite = getRawColText(selectedMachine, 'dropdown_mm8d4vj2');
    setSite(rawSite);
    setPreviousSite(rawSite);

    const rawStatut = getRawColText(selectedMachine, 'color_mm8dremb');
    setStatut(rawStatut || 'En service');

    const rawFreq = getRawColText(selectedMachine, 'color_mm8t3v6z');
    setFrequence(rawFreq || '1 fois par trimestre');

    setMaintenancePreventive(isColChecked(selectedMachine, 'boolean_mm8tv8zy'));

    const rawPastille = getRawColText(selectedMachine, 'color_mm91vxtj').toLowerCase();
    setPastilleConforme(
      rawPastille ? !rawPastille.includes('non conforme') && !rawPastille.includes('bloqu') : false
    );
    setPastilleTouched(false);

    const rawSupplier = getRawColText(selectedMachine, 'color_mm8db6k2');
    const rawDateAchat = getRawColText(selectedMachine, 'date_mm8dgqfj');
    const rawPrix = getRawColText(selectedMachine, 'numeric_mm8dwtc0');
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDateAchat) ? rawDateAchat : '';
    setFournisseur(rawSupplier);
    setCustomFournisseur('');
    setPreviousFournisseur(rawSupplier);
    setDateAchat(cleanDate);
    setPreviousDateAchat(cleanDate);
    setPrixHt(rawPrix);
    setPreviousPrixHt(rawPrix);
    setShowPurchaseDetails(true);
  }, [selectedMachine]);

  const mergedExistingSites = useMemo(() => {
    const set = new Set<string>();
    for (const s of [...boardSites, ...existingSites]) {
      const clean = (s || '').trim();
      if (clean && clean !== '—') set.add(clean);
    }
    return Array.from(set);
  }, [boardSites, existingSites]);

  const matchedVehicule = useMemo(
    () => findMatchingVehicule(site, vehiculesList),
    [site, vehiculesList]
  );
  const matchedChantier = useMemo(
    () => (matchedVehicule ? null : findMatchingChantier(site, chantiersList)),
    [site, chantiersList, matchedVehicule]
  );

  const fullName = useMemo(() => {
    const cleanModel = modelName.trim();
    if (machineNumber.trim()) {
      return `${machineNumber.trim()} - ${cleanModel}`;
    }
    return cleanModel;
  }, [machineNumber, modelName]);

  const handleCopyLegacyIntoDescriptif = () => {
    const parts: string[] = [];
    if (descriptif.trim()) parts.push(descriptif.trim());
    if (legacyAccessoires && !descriptif.toLowerCase().includes(legacyAccessoires.toLowerCase())) {
      parts.push(`Accessoires : ${legacyAccessoires}`);
    }
    if (legacyObservations && !descriptif.toLowerCase().includes(legacyObservations.toLowerCase())) {
      parts.push(`Observations : ${legacyObservations}`);
    }
    setDescriptif(parts.join('\n'));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMachine) {
      setError('Veuillez d’abord sélectionner la machine à modifier.');
      return;
    }
    if (!modelName.trim()) {
      setError('La légende / le modèle de la machine ne peut pas être vide.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const parsedPrice = prixHt.trim() ? parseFloat(prixHt.replace(',', '.')) : null;
    const effectiveSupplier = fournisseur === '__custom__' ? customFournisseur.trim() : fournisseur.trim();

    const res = await updateMachineDetails({
      machineId: String(selectedMachine.id),
      previousName: selectedMachine.name,
      name: fullName,
      type,
      serialNumber,
      previousSerialNumber,
      descriptif,
      previousDescriptif,
      existingExitLine,
      site,
      previousSite,
      statut,
      frequence,
      maintenancePreventive,
      pastilleConforme,
      pastilleChanged: pastilleTouched,
      fournisseur: effectiveSupplier,
      previousFournisseur,
      dateAchat,
      previousDateAchat,
      prixHt: parsedPrice !== null && !Number.isNaN(parsedPrice) ? parsedPrice : null,
      previousPrixHt,
      chantierId: matchedChantier?.id ?? null,
      vehiculeId: matchedVehicule?.id ?? null,
    });

    setIsSubmitting(false);

    if (res.success) {
      await onSuccess(fullName, res.supplierFallbackToDescriptif);
      onClose();
    } else {
      setError(res.error || 'Erreur lors de la mise à jour de la machine sur Monday.');
    }
  };

  const allTypeOptions = useMemo(() => {
    const set = new Set<string>(MACHINE_TYPE_OPTIONS);
    if (type && !set.has(type)) set.add(type);
    return Array.from(set).map((t) => ({ value: t, label: t }));
  }, [type]);

  const allSupplierOptions = useMemo(() => {
    const set = new Set<string>(suppliersList);
    if (fournisseur && fournisseur !== '__custom__' && !set.has(fournisseur)) set.add(fournisseur);
    return [
      { value: '', label: '— Non précisé —' },
      { value: '__custom__', label: '➕ Saisir un nouveau fournisseur...' },
      ...Array.from(set)
        .sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
        .map((s) => ({ value: s, label: s })),
    ];
  }, [suppliersList, fournisseur]);

  return (
    <div
      className="erp-modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(27, 69, 101, 0.58)',
        backdropFilter: 'blur(4px)',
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
          maxWidth: '640px',
          boxShadow: '0 14px 44px rgba(0, 0, 0, 0.28)',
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
                backgroundColor: '#EBF6FC',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#39A9DC',
                flexShrink: 0,
              }}
            >
              <Pencil size={18} strokeWidth={2.5} />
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
                Modifier la fiche machine
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748B' }}>
                Légende, N° de série, descriptif, affectation &amp; statut (sync direct Monday)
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
          {/* Corps scrollable (conteneur bloc + flex interne pour ne jamais écraser les enfants overflow:hidden) */}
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

            {/* Étape 1 : Choix de la machine à modifier */}
            <div
              style={{
                padding: '12px',
                borderRadius: '12px',
                backgroundColor: '#F8FCFE',
                border: '1px solid #D2E9F6',
              }}
            >
              <MachineSelect
                machines={machines}
                selectedMachineId={selectedMachineId}
                onSelectMachine={(id) => setSelectedMachineId(id)}
                getCol={getCol}
              />
            </div>

            {selectedMachine ? (
              <>
                {/* Légende (N° Facility + Modèle) */}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(86px, 108px) 1fr', gap: '10px' }}>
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
                      placeholder="Ex: 17"
                      className="erp-mobile-input"
                      style={{
                        width: '100%',
                        padding: '9px 11px',
                        borderRadius: '10px',
                        border: '1.5px solid #CBD5E1',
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
                      Légende / Modèle de la machine *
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
                        fontWeight: 700,
                        color: '#1B4565',
                        boxSizing: 'border-box',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                {/* Aperçu en direct si la légende change */}
                <div
                  style={{
                    padding: '8px 12px',
                    backgroundColor: fullName !== selectedMachine.name ? '#FFFBEB' : '#F8FCFE',
                    border: fullName !== selectedMachine.name ? '1px solid #FCD34D' : '1px solid #E2EEF5',
                    borderRadius: '10px',
                    fontSize: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    color: fullName !== selectedMachine.name ? '#92400E' : '#3989B7',
                  }}
                >
                  <Sparkles size={14} color={fullName !== selectedMachine.name ? '#D97706' : '#39A9DC'} style={{ flexShrink: 0 }} />
                  <span>
                    Légende sur Monday : <b style={{ color: '#1B4565' }}>{fullName || '—'}</b>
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
                    placeholder="Ex: 351022233004585"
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

                {/* Site ou Véhicule d'affectation */}
                <SiteAffectationPicker
                  value={site}
                  onChange={setSite}
                  existingSites={mergedExistingSites}
                  chantiersList={chantiersList}
                  vehiculesList={vehiculesList}
                />

                {/* Type, Statut & Fréquence */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 175px), 1fr))',
                    gap: '10px',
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
                      options={allTypeOptions}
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
                      Statut
                    </label>
                    <FacilitySelect
                      value={statut}
                      onChange={setStatut}
                      fullWidth
                      icon={<Activity size={14} color="#39A9DC" />}
                      options={MACHINE_STATUS_OPTIONS.map((st) => ({
                        value: st,
                        label: st,
                        dotColor:
                          st === 'En service'
                            ? '#00C875'
                            : st === 'À vérifier'
                            ? '#F7AC37'
                            : st === 'En réparation'
                            ? '#E2445C'
                            : '#64748B',
                      }))}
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
                      Fréquence préventive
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

                {/* Descriptif / Accessoires / Remarques */}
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
                    Descriptif, accessoires &amp; remarques (texte libre)
                  </label>
                  <textarea
                    rows={3}
                    value={descriptif}
                    onChange={(e) => setDescriptif(e.target.value)}
                    placeholder="Accessoires fournis, type de batterie, spécificités, remarques terrain..."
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

                  {(legacyAccessoires || legacyObservations) && (
                    <div
                      style={{
                        marginTop: '6px',
                        padding: '8px 11px',
                        borderRadius: '9px',
                        backgroundColor: '#F8FAFC',
                        border: '1px dashed #CBD5E1',
                        fontSize: '11.5px',
                        color: '#475569',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, color: '#334155' }}>
                          Anciens champs d&apos;origine sur Monday :
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyLegacyIntoDescriptif}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            border: '1px solid #BAE6FD',
                            backgroundColor: '#F0F9FF',
                            color: '#0369A1',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Copy size={11} /> Copier dans le descriptif
                        </button>
                      </div>
                      {legacyAccessoires && (
                        <div>
                          <b>Accessoires :</b> {legacyAccessoires}
                        </div>
                      )}
                      {legacyObservations && (
                        <div>
                          <b>Observations :</b> {legacyObservations}
                        </div>
                      )}
                    </div>
                  )}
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
                      onChange={(e) => {
                        setPastilleConforme(e.target.checked);
                        setPastilleTouched(true);
                      }}
                      style={{ width: '17px', height: '17px', cursor: 'pointer', accentColor: '#39A9DC' }}
                    />
                    Pastille Facility conforme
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

                {/* Infos achat (flexShrink: 0 pour ne jamais être écrasé) */}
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
                      Infos achat (Fournisseur, Date, Prix HT)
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
                          options={allSupplierOptions}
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
                            ⚠️ {supplierMeta.count}/40 étiquettes Statut : au-delà de 40, le fournisseur bascule automatiquement dans le Descriptif sans erreur.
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
              </>
            ) : (
              <div
                style={{
                  padding: '28px 16px',
                  textAlign: 'center',
                  color: '#64748B',
                  fontSize: '13px',
                  backgroundColor: '#F8FAFC',
                  borderRadius: '12px',
                  border: '1px dashed #CBD5E1',
                }}
              >
                Sélectionnez une machine ci-dessus pour modifier sa légende, son numéro de série, son site ou son descriptif.
              </div>
            )}
            </div>
          </div>

          {/* Footer fixe */}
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
              disabled={!selectedMachine || isSubmitting}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: !selectedMachine || isSubmitting ? '#94A3B8' : '#39A9DC',
                color: '#FFFFFF',
                fontSize: '13.5px',
                fontWeight: 800,
                cursor: !selectedMachine || isSubmitting ? 'not-allowed' : 'pointer',
                boxShadow: !selectedMachine || isSubmitting ? 'none' : '0 2px 10px rgba(57, 169, 220, 0.35)',
                transition: 'all 0.15s ease',
              }}
            >
              <CheckCircle2 size={16} />
              {isSubmitting ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
