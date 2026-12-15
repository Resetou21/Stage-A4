export type HubKey =
  | 'secteurs'
  | 'atelier'
  | 'facturation'
  | 'fournisseurs'
  | 'communication'
  | 'direction'
  | 'commercial'
  | 'finance'
  | 'salaries'
  | 'qhse'
  | 'bdese';

export type ViewId =
  | 'home'
  | 'favorites'
  | 'news'
  | 'secteur_global'
  | 'secteur_natacha'
  | 'secteur_ketty'
  | 'secteur_emilie'
  | 'atelier_erp'
  | 'atelier_vehicules'
  | 'atelier_fournisseurs'
  | 'comm_lea'
  | 'comm_alertes'
  | 'comm_studio'
  | 'comm_interne'
  | 'alertes_globales'
  | 'direction_vincent'
  | 'finance_direction'
  | 'commercial_contrats'
  | 'prospection_brevo'
  | 'hub_francois'
  | 'salaries_rh'
  | 'qhse_fiona'
  | 'bdese_rh'
  | 'tournee_sanitaire'
  | 'plan_action';

export const PERMISSIONS_BOARD_ID = 5108553085;
export const PERMISSIONS_BOARD_URL = `https://groupefacility.monday.com/boards/${PERMISSIONS_BOARD_ID}`;

// Feature flag : activé pour afficher l'espace Enchantement Salarié dans le Hub Global
export const ENABLE_SALARIES_RH_HUB = true;
// Aperçu privé uniquement pour le compte Guillaume Daniel (si ENABLE_SALARIES_RH_HUB est false)
export const ENABLE_SALARIES_RH_PREVIEW_GUILLAUME = true;

export const PERMISSIONS_COLUMN_IDS = {
  email: 'text_mm9ec0yk',
  secteurs: 'boolean_mm9e8xy4',
  atelier: 'boolean_mm9e38ch',
  facturation: 'boolean_mm9ewccg',
  fournisseurs: 'boolean_mm9eqwn6',
  communication: 'boolean_mm9ex2fe',
  direction: 'boolean_mm9e4xk6',
  commercial: 'boolean_mm9ex175',
  finance: 'boolean_mm9gahq0',
  salaries: 'boolean_mm9grt24',
  qhse: 'boolean_mm9ms244',
  bdese: 'boolean_mm9x6ntk',
} as const;

export const HUB_DEFINITIONS: Array<{
  key: HubKey;
  label: string;
  shortLabel: string;
  columnId: string;
  image: string;
  accentColor: string;
  bgLight: string;
  description: string;
  defaultView: ViewId;
}> = [
  {
    key: 'secteurs',
    label: 'R. Secteur',
    shortLabel: 'R. Secteur',
    columnId: PERMISSIONS_COLUMN_IDS.secteurs,
    image: './images/hub-secteurs.jpg',
    accentColor: '#3989B7',
    bgLight: '#EBF6FC',
    description: 'Pilotage des chantiers, contrôles qualité et tournées responsables de secteur',
    defaultView: 'secteur_global',
  },
  {
    key: 'atelier',
    label: 'Matériels',
    shortLabel: 'Matériels',
    columnId: PERMISSIONS_COLUMN_IDS.atelier,
    image: './images/hub-atelier.jpg',
    accentColor: '#39A9DC',
    bgLight: '#EBF6FC',
    description: 'Parc matériels, fiches de contrôle technique et réparations curatives',
    defaultView: 'atelier_erp',
  },
  {
    key: 'facturation',
    label: 'Facturation & Énergie (Christine)',
    shortLabel: 'Facturation',
    columnId: PERMISSIONS_COLUMN_IDS.facturation,
    image: './images/hub-facturation.jpg',
    accentColor: '#1B4565',
    bgLight: '#EBF6FC',
    description: 'Saisie factures véhicules, TotalEnergies, Chargemap & Bornes Wellborne',
    defaultView: 'atelier_vehicules',
  },
  {
    key: 'fournisseurs',
    label: 'Fournisseurs & SAV',
    shortLabel: 'Fournisseurs',
    columnId: PERMISSIONS_COLUMN_IDS.fournisseurs,
    image: './images/hub-commercial.jpg',
    accentColor: '#3989B7',
    bgLight: '#EBF6FC',
    description: 'Répertoire partenaires consommables, constructeurs et pièces SAV',
    defaultView: 'atelier_fournisseurs',
  },
  {
    key: 'communication',
    label: 'Communication & Contacts (Léa)',
    shortLabel: 'Contacts',
    columnId: PERMISSIONS_COLUMN_IDS.communication,
    image: './images/hub-communication.jpg',
    accentColor: '#D66927',
    bgLight: '#FFF4EB',
    description: 'Annuaire clients et exports contacts chantiers',
    defaultView: 'comm_lea',
  },
  {
    key: 'direction',
    label: 'Hub Véhicules & Flotte',
    shortLabel: 'Véhicules',
    columnId: PERMISSIONS_COLUMN_IDS.direction,
    image: './images/hub-vehicules.jpg',
    accentColor: '#1B4565',
    bgLight: '#EBF6FC',
    description: 'Parc véhicules, coûts carburant/bornes, géolocalisation GPS & pointages',
    defaultView: 'direction_vincent',
  },
  {
    key: 'commercial',
    label: 'Commercial & Portefeuille',
    shortLabel: 'Commercial',
    columnId: PERMISSIONS_COLUMN_IDS.commercial,
    image: './images/hub-commercial.jpg',
    accentColor: '#B87414',
    bgLight: '#FEF6E7',
    description: 'Indicateurs commerciaux, portefeuille chantiers, gains/pertes, CA & provenance',
    defaultView: 'commercial_contrats',
  },
  {
    key: 'finance',
    label: 'Zone Finance & Direction',
    shortLabel: 'Finance',
    columnId: PERMISSIONS_COLUMN_IDS.finance,
    image: './images/hub-direction.jpg',
    accentColor: '#1B4565',
    bgLight: '#EBF6FC',
    description: 'Coût de non-qualité, gains financiers, CA / Résultat vs Budget & réunion d’associés',
    defaultView: 'finance_direction',
  },
  {
    key: 'salaries',
    label: 'Enchantement Salarié',
    shortLabel: 'Salariés',
    columnId: PERMISSIONS_COLUMN_IDS.salaries,
    image: './images/hub-salaries.jpg',
    accentColor: '#0E7042',
    bgLight: '#E6F9F1',
    description: 'Annuaire centralisé Enchantement salarié, dossiers d’accompagnement et groupes WhatsApp',
    defaultView: 'salaries_rh',
  },
  {
    key: 'qhse',
    label: 'Hub QHSE',
    shortLabel: 'QHSE',
    columnId: PERMISSIONS_COLUMN_IDS.qhse,
    image: './images/hub-atelier.jpg',
    accentColor: '#0E7042',
    bgLight: '#E6F9F1',
    description: 'Suivi AT/MP, jours sans accident, PA QSE, Plans de Prévention & Trousses QR Codes',
    defaultView: 'qhse_fiona',
  },
  {
    key: 'bdese',
    label: 'Hub BDESE & Indicateurs Sociaux',
    shortLabel: 'BDESE',
    columnId: PERMISSIONS_COLUMN_IDS.bdese,
    image: './images/hub-salaries.jpg',
    accentColor: '#0F766E',
    bgLight: '#F0FDFA',
    description: 'Base de Données Économiques, Sociales et Environnementales : Effectifs, Turnover, Absentéisme, DOETH & Égalité Pro',
    defaultView: 'bdese_rh',
  },
];

export const ALL_HUB_KEYS: HubKey[] = HUB_DEFINITIONS.map((h) => h.key);

export const VIEW_TO_HUB_KEY: Record<ViewId, HubKey | null> = {
  home: null,
  favorites: null,
  news: null,
  secteur_global: 'secteurs',
  secteur_natacha: 'secteurs',
  secteur_ketty: 'secteurs',
  secteur_emilie: 'secteurs',
  atelier_erp: 'atelier',
  atelier_vehicules: 'facturation',
  atelier_fournisseurs: 'fournisseurs',
  comm_lea: 'communication',
  comm_alertes: 'communication',
  comm_studio: null,
  comm_interne: null,
  alertes_globales: null,
  direction_vincent: 'direction',
  finance_direction: 'finance',
  commercial_contrats: 'commercial',
  prospection_brevo: 'communication',
  hub_francois: 'commercial',
  salaries_rh: 'salaries',
  qhse_fiona: 'qhse',
  bdese_rh: 'bdese',
  tournee_sanitaire: null,
  plan_action: null,
};
