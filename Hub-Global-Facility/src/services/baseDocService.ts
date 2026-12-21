import { BREVO_BRIDGE_URL } from './brevoCampaignService';
import { bridgeFetch } from './bridgeFetch';

export const BASE_DOC_WORKSPACE_ID = 8630329;
export const BASE_DOC_BOARD_ID = 5110609406;
export const BASE_DOC_BOARD_URL = `https://groupefacility.monday.com/boards/${BASE_DOC_BOARD_ID}`;

export const BASE_DOC_DIRECTORY_BOARD_ID = 5110609410;
export const BASE_DOC_DIRECTORY_BOARD_URL = `https://groupefacility.monday.com/boards/${BASE_DOC_DIRECTORY_BOARD_ID}`;

export const BASE_DOC_COLS = {
  reference: 'text_mma8shxt',
  type: 'color_mma84292',
  service: 'color_mma81ef1',
  numero: 'numeric_mma8mzbd',
  titre: 'text_mma8e0q9',
  dateCreation: 'date_mma85p',
  indice: 'text_mma8xr76',
  fichierPdf: 'file_mma8qgeh',
  creePar: 'text_mma8v75c',
  emailCreateur: 'text_mma8n537',
  servicesDestinataires: 'dropdown_mma8v260',
  dateModification: 'date_mma85gd8',
  modificationApportee: 'long_text_mma8d9zf',
  traductionsPdf: 'file_mma8kd0k',
} as const;

export const BASE_DOC_DIR_COLS = {
  emails: 'long_text_mma8ts8a',
  contacts: 'text_mma815j4',
  description: 'text_mma825qj',
} as const;

export type DocTypeCode = 'PR' | 'FI' | 'FO' | 'CO' | 'FR' | 'QU' | 'CAU';

export interface DocTypeDefinition {
  code: DocTypeCode;
  label: string;
  definition: string;
  color: string;
  bg: string;
  border: string;
}

/**
 * Les 7 types officiels de la Base Documentaire Groupe Facility avec leurs définitions exactes
 * à afficher dans le petit « i » d'information lors de la création.
 */
export const DOC_TYPES: DocTypeDefinition[] = [
  {
    code: 'PR',
    label: 'Procédure',
    definition:
      'Elle explique comment fonctionne un processus du début à la fin : qui fait quoi, dans quel ordre, avec quels outils.',
    color: '#1B4565',
    bg: '#EBF6FC',
    border: '#B8DCF0',
  },
  {
    code: 'FI',
    label: 'Instruction',
    definition:
      'Elle explique comment faire une seule tâche précise, de façon concrète, étape par étape. Elle est courte et souvent destinée à la personne qui fait le geste.',
    color: '#0369A1',
    bg: '#F0F9FF',
    border: '#BAE6FD',
  },
  {
    code: 'FO',
    label: 'Formulaire',
    definition:
      "C'est un document qu'on remplit pour noter, enregistrer ou garder une trace d'une information.",
    color: '#047857',
    bg: '#ECFDF5',
    border: '#A7F3D0',
  },
  {
    code: 'CO',
    label: 'Support de communication',
    definition:
      'Il sert à informer ou à partager une actualité. Il ne dit pas comment travailler.',
    color: '#C2410C',
    bg: '#FFF7ED',
    border: '#FED7AA',
  },
  {
    code: 'FR',
    label: 'Fiche réflexe',
    definition:
      'Elle dit quoi faire tout de suite face à une situation urgente ou inhabituelle. Elle doit se lire en quelques secondes : peu de texte, les bons gestes et les bons numéros.',
    color: '#B91C1C',
    bg: '#FEF2F2',
    border: '#FECACA',
  },
  {
    code: 'QU',
    label: 'Questionnaire',
    definition:
      "C'est une liste de questions posées à des personnes pour recueillir leur avis, leur ressenti ou leurs connaissances. Les réponses sont ensuite analysées pour en tirer des enseignements ou des actions.",
    color: '#6D28D9',
    bg: '#F5F3FF',
    border: '#DDD6FE',
  },
  {
    code: 'CAU',
    label: 'Causerie',
    definition:
      "C'est un support qui sert à animer un court temps d'échange (10 à 15 minutes) avec une équipe, le plus souvent sur la sécurité, la qualité ou les bonnes pratiques. Il donne à l'animateur le thème, les messages clés à faire passer et quelques questions pour faire participer l'équipe.",
    color: '#0F766E',
    bg: '#F0FDFA',
    border: '#99F6E4',
  },
];

export type DocServiceCode =
  | 'QUA'
  | 'SEC'
  | 'HYG'
  | 'ENV'
  | 'COM'
  | 'COMMU'
  | 'EXP'
  | 'MAT'
  | 'IT'
  | 'RH';

export interface DocServiceDefinition {
  code: DocServiceCode;
  label: string;
  color: string;
  bg: string;
  defaultDiffusion: DiffusionServiceName[];
}

/**
 * Les 10 services officiels de codification documentaire (Section 4 du cahier des charges).
 */
export const DOC_SERVICES: DocServiceDefinition[] = [
  { code: 'QUA', label: 'Qualité', color: '#1B4565', bg: '#EBF6FC', defaultDiffusion: ['QSE'] },
  { code: 'SEC', label: 'Sécurité', color: '#B91C1C', bg: '#FEF2F2', defaultDiffusion: ['QSE'] },
  { code: 'HYG', label: 'Hygiène', color: '#0369A1', bg: '#F0F9FF', defaultDiffusion: ['QSE', 'Exploitation'] },
  { code: 'ENV', label: 'Environnement', color: '#047857', bg: '#ECFDF5', defaultDiffusion: ['QSE'] },
  { code: 'COM', label: 'Commercial', color: '#B45309', bg: '#FFFBEB', defaultDiffusion: ['Commercial'] },
  { code: 'COMMU', label: 'Communication', color: '#D66927', bg: '#FFF4EB', defaultDiffusion: ['Communication'] },
  { code: 'EXP', label: 'Exploitation', color: '#0F766E', bg: '#F0FDFA', defaultDiffusion: ['Exploitation'] },
  { code: 'MAT', label: 'Matériel / Parc véhicules', color: '#3730A3', bg: '#EEF2FF', defaultDiffusion: ['Matériel / Parc VI'] },
  { code: 'IT', label: 'Informatique', color: '#6D28D9', bg: '#F5F3FF', defaultDiffusion: ['Informatique'] },
  { code: 'RH', label: 'RH', color: '#0E7042', bg: '#E6F9F1', defaultDiffusion: ['RH'] },
];

export type DiffusionServiceName =
  | 'QSE'
  | 'Commercial'
  | 'Communication'
  | 'Exploitation'
  | 'Matériel / Parc VI'
  | 'Informatique'
  | 'Magasin'
  | 'RH';

/**
 * Les 8 services destinataires de diffusion par e-mail (Section 8 du cahier des charges).
 */
export const DIFFUSION_SERVICES: DiffusionServiceName[] = [
  'QSE',
  'Commercial',
  'Communication',
  'Exploitation',
  'Matériel / Parc VI',
  'Informatique',
  'Magasin',
  'RH',
];

export interface TranslationLangOption {
  code: 'en' | 'es' | 'pt' | 'ar' | 'ro' | 'de' | 'it';
  label: string;
  shortTag: string;
  flag: string;
}

export const TRANSLATION_LANGS: TranslationLangOption[] = [
  { code: 'en', label: 'Anglais', shortTag: 'EN', flag: '🇬🇧' },
  { code: 'es', label: 'Espagnol', shortTag: 'ES', flag: '🇪🇸' },
  { code: 'pt', label: 'Portugais', shortTag: 'PT', flag: '🇵🇹' },
  { code: 'ar', label: 'Arabe', shortTag: 'AR', flag: '🇲🇦' },
  { code: 'ro', label: 'Roumain', shortTag: 'RO', flag: '🇷🇴' },
  { code: 'de', label: 'Allemand', shortTag: 'DE', flag: '🇩🇪' },
  { code: 'it', label: 'Italien', shortTag: 'IT', flag: '🇮🇹' },
];

export interface DocAsset {
  id: string;
  name: string;
  url: string;
  extension: string;
  createdAt?: string;
  langTag?: string;
}

export interface DocHistoryUpdate {
  id: string;
  textBody: string;
  createdAt: string;
  creatorName: string;
}

export interface BaseDocumentItem {
  id: string;
  fullName: string; // ex: FR-SEC0001 Agir en cas de piqûres
  reference: string; // ex: FR-SEC0001
  typeCode: DocTypeCode;
  serviceCode: DocServiceCode;
  numero: number;
  titre: string;
  dateCreation: string; // YYYY-MM-DD
  indice: string; // A, B, C...
  creePar: string;
  emailCreateur: string;
  servicesDestinataires: string[];
  dateModification: string; // YYYY-MM-DD
  modificationApportee: string;
  pdfFiles: DocAsset[]; // Triés du plus récent au plus ancien (pdfFiles[0] = PDF actif)
  translationFiles: DocAsset[];
  updates: DocHistoryUpdate[];
  createdAt: string;
  updatedAt: string;
}

export interface DiffusionServiceDirectoryRow {
  itemId: string;
  serviceName: string;
  emails: string[];
  rawEmailsText: string;
  contactsLabel: string;
  description: string;
}

export interface BaseDocFetchResult {
  documents: BaseDocumentItem[];
  directory: DiffusionServiceDirectoryRow[];
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatFrDate(iso?: string): string {
  const clean = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean || '—';
  const [y, m, d] = clean.split('-');
  return `${d}/${m}/${y}`;
}

export function getDocTypeMeta(code?: string): DocTypeDefinition {
  return DOC_TYPES.find((t) => t.code === code) || DOC_TYPES[0];
}

export function getDocServiceMeta(code?: string): DocServiceDefinition {
  return DOC_SERVICES.find((s) => s.code === code) || DOC_SERVICES[0];
}

export function formatDocReference(typeCode: DocTypeCode, serviceCode: DocServiceCode, num: number): string {
  const padded = String(Math.max(1, Math.floor(num || 1))).padStart(4, '0');
  return `${typeCode}-${serviceCode}${padded}`;
}

export function formatDocFullName(
  typeCode: DocTypeCode,
  serviceCode: DocServiceCode,
  num: number,
  titre: string
): string {
  const ref = formatDocReference(typeCode, serviceCode, num);
  const cleanTitle = String(titre || '').trim();
  return cleanTitle ? `${ref} ${cleanTitle}` : ref;
}

/**
 * Calcule automatiquement le prochain numéro disponible pour un couple (Type, Service)
 * selon tout l'historique présent dans la bibliothèque Monday.
 * Ex: s'il existe déjà PR-RH0001..0004, propose directement 5 (PR-RH0005).
 */
export function computeNextDocNumber(
  documents: BaseDocumentItem[],
  typeCode: DocTypeCode,
  serviceCode: DocServiceCode
): number {
  let maxNum = 0;
  const prefix = `${typeCode}-${serviceCode}`.toUpperCase();
  for (const doc of documents) {
    if (doc.typeCode === typeCode && doc.serviceCode === serviceCode) {
      if (Number.isFinite(doc.numero) && doc.numero > maxNum) {
        maxNum = doc.numero;
      }
    }
    const refUpper = String(doc.reference || doc.fullName || '').toUpperCase();
    if (refUpper.startsWith(prefix)) {
      const m = refUpper.slice(prefix.length).match(/^(\d+)/);
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
  }
  return maxNum + 1;
}

/**
 * Propose intelligemment l'indice suivant lors d'une modification :
 * - 'A' -> 'B', 'B' -> 'C', ..., 'Z' -> 'AA'
 * - '00' -> '01', '01' -> '02', '1' -> '2'
 * - 'V1' -> 'V2', 'Ind. 1' -> 'Ind. 2'
 */
export function computeNextIndice(current?: string): string {
  const clean = String(current || '').trim();
  if (!clean) return 'A';

  if (/^[A-Z]$/i.test(clean)) {
    const up = clean.toUpperCase();
    if (up === 'Z') return 'AA';
    return String.fromCharCode(up.charCodeAt(0) + 1);
  }
  if (/^[A-Z]{2}$/i.test(clean)) {
    const up = clean.toUpperCase();
    const last = up.charCodeAt(1);
    if (last < 90) return `${up[0]}${String.fromCharCode(last + 1)}`;
    return `${String.fromCharCode(Math.min(90, up.charCodeAt(0) + 1))}A`;
  }

  const numMatch = clean.match(/^(.*?)(\d+)$/);
  if (numMatch) {
    const prefix = numMatch[1];
    const digits = numMatch[2];
    const nextVal = Number(digits) + 1;
    const padded = String(nextVal).padStart(digits.length, '0');
    return `${prefix}${padded}`;
  }

  return `${clean}2`;
}

export function sanitizeFileName(name: string): string {
  return String(name || 'document')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function renamePdfForUpload(file: File, baseTitle: string, suffix?: string): File {
  const origName = file.name || 'document.pdf';
  const extMatch = origName.match(/(\.[a-z0-9]{2,5})$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : '.pdf';
  const cleanBase = sanitizeFileName(baseTitle);
  const cleanSuffix = suffix ? ` ${sanitizeFileName(suffix)}` : '';
  const finalName = `${cleanBase}${cleanSuffix}${ext}`;
  try {
    return new File([file], finalName, { type: file.type || 'application/pdf', lastModified: Date.now() });
  } catch {
    return file;
  }
}

export function parseEmailsList(raw: string): string[] {
  if (!raw) return [];
  const matches = String(raw).match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  return Array.from(new Set(matches.map((e) => e.trim().toLowerCase())));
}

function detectLangTagFromName(name: string): string | undefined {
  const m = String(name || '').match(/\[(EN|ES|PT|AR|RO|DE|IT|PL|RU)\]/i);
  return m ? m[1].toUpperCase() : undefined;
}

function extractColumnFileIds(cv: any): string[] {
  if (!cv?.value) return [];
  try {
    const parsed = JSON.parse(cv.value);
    if (Array.isArray(parsed?.files)) {
      return parsed.files
        .map((f: any) => String(f?.assetId || f?.fileId || '').trim())
        .filter(Boolean);
    }
  } catch {
    // ignore
  }
  return [];
}

function parseDropdownLabels(cv: any): string[] {
  const txt = String(cv?.text || '').trim();
  if (!txt) return [];
  return txt
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function fetchBaseDocumentaireData(monday: any): Promise<BaseDocFetchResult> {
  const docsQuery = `query {
    boards(ids: [${BASE_DOC_BOARD_ID}]) {
      items_page(limit: 500) {
        items {
          id
          name
          created_at
          updated_at
          assets {
            id
            name
            public_url
            url
            file_extension
            created_at
          }
          updates(limit: 25) {
            id
            text_body
            created_at
            creator { name }
          }
          column_values(ids: [
            "${BASE_DOC_COLS.reference}",
            "${BASE_DOC_COLS.type}",
            "${BASE_DOC_COLS.service}",
            "${BASE_DOC_COLS.numero}",
            "${BASE_DOC_COLS.titre}",
            "${BASE_DOC_COLS.dateCreation}",
            "${BASE_DOC_COLS.indice}",
            "${BASE_DOC_COLS.fichierPdf}",
            "${BASE_DOC_COLS.creePar}",
            "${BASE_DOC_COLS.emailCreateur}",
            "${BASE_DOC_COLS.servicesDestinataires}",
            "${BASE_DOC_COLS.dateModification}",
            "${BASE_DOC_COLS.modificationApportee}",
            "${BASE_DOC_COLS.traductionsPdf}"
          ]) {
            id
            text
            value
          }
        }
      }
    }
  }`;

  const dirQuery = `query {
    boards(ids: [${BASE_DOC_DIRECTORY_BOARD_ID}]) {
      items_page(limit: 100) {
        items {
          id
          name
          column_values(ids: [
            "${BASE_DOC_DIR_COLS.emails}",
            "${BASE_DOC_DIR_COLS.contacts}",
            "${BASE_DOC_DIR_COLS.description}"
          ]) {
            id
            text
            value
          }
        }
      }
    }
  }`;

  const [docsRes, dirRes]: [any, any] = await Promise.all([
    monday.api(docsQuery),
    monday.api(dirQuery),
  ]);

  const rawDocs: any[] = docsRes?.data?.boards?.[0]?.items_page?.items || [];
  const rawDir: any[] = dirRes?.data?.boards?.[0]?.items_page?.items || [];

  const documents: BaseDocumentItem[] = rawDocs.map((it) => {
    const byId = new Map<string, any>();
    (it.column_values || []).forEach((cv: any) => {
      if (cv?.id) byId.set(cv.id, cv);
    });

    const allAssetsById = new Map<string, DocAsset>();
    const allAssetsList: DocAsset[] = (it.assets || []).map((a: any) => {
      const asset: DocAsset = {
        id: String(a.id),
        name: String(a.name || 'document.pdf'),
        url: String(a.public_url || a.url || ''),
        extension: String(a.file_extension || '').replace(/^\./, '').toLowerCase(),
        createdAt: String(a.created_at || ''),
        langTag: detectLangTagFromName(String(a.name || '')),
      };
      allAssetsById.set(asset.id, asset);
      return asset;
    });

    const pdfColIds = extractColumnFileIds(byId.get(BASE_DOC_COLS.fichierPdf));
    const transColIds = extractColumnFileIds(byId.get(BASE_DOC_COLS.traductionsPdf));

    const sortNewestFirst = (a: DocAsset, b: DocAsset) => Number(b.id) - Number(a.id);

    const pdfFiles: DocAsset[] =
      pdfColIds.length > 0
        ? pdfColIds
            .map((id) => allAssetsById.get(id))
            .filter((x): x is DocAsset => Boolean(x))
            .sort(sortNewestFirst)
        : allAssetsList.filter((a) => !transColIds.includes(a.id) && !a.langTag).sort(sortNewestFirst);

    const translationFiles: DocAsset[] =
      transColIds.length > 0
        ? transColIds
            .map((id) => allAssetsById.get(id))
            .filter((x): x is DocAsset => Boolean(x))
            .sort(sortNewestFirst)
        : allAssetsList.filter((a) => Boolean(a.langTag)).sort(sortNewestFirst);

    const rawType = String(byId.get(BASE_DOC_COLS.type)?.text || 'PR').trim().toUpperCase();
    const typeCode = (DOC_TYPES.some((t) => t.code === rawType) ? rawType : 'PR') as DocTypeCode;

    const rawService = String(byId.get(BASE_DOC_COLS.service)?.text || 'QUA').trim().toUpperCase();
    const serviceCode = (DOC_SERVICES.some((s) => s.code === rawService) ? rawService : 'QUA') as DocServiceCode;

    const numVal = Number(byId.get(BASE_DOC_COLS.numero)?.text || 0);
    const reference =
      String(byId.get(BASE_DOC_COLS.reference)?.text || '').trim() ||
      formatDocReference(typeCode, serviceCode, numVal || 1);
    const titre = String(byId.get(BASE_DOC_COLS.titre)?.text || '').trim() || String(it.name || '').replace(reference, '').trim();

    const updates: DocHistoryUpdate[] = (it.updates || []).map((u: any) => ({
      id: String(u.id),
      textBody: String(u.text_body || '').trim(),
      createdAt: String(u.created_at || ''),
      creatorName: String(u.creator?.name || 'Système').trim(),
    }));

    return {
      id: String(it.id),
      fullName: String(it.name || '').trim() || formatDocFullName(typeCode, serviceCode, numVal || 1, titre),
      reference,
      typeCode,
      serviceCode,
      numero: Number.isFinite(numVal) && numVal > 0 ? numVal : 1,
      titre,
      dateCreation: String(byId.get(BASE_DOC_COLS.dateCreation)?.text || '').trim().slice(0, 10),
      indice: String(byId.get(BASE_DOC_COLS.indice)?.text || 'A').trim() || 'A',
      creePar: String(byId.get(BASE_DOC_COLS.creePar)?.text || '').trim(),
      emailCreateur: String(byId.get(BASE_DOC_COLS.emailCreateur)?.text || '').trim().toLowerCase(),
      servicesDestinataires: parseDropdownLabels(byId.get(BASE_DOC_COLS.servicesDestinataires)),
      dateModification: String(byId.get(BASE_DOC_COLS.dateModification)?.text || '').trim().slice(0, 10),
      modificationApportee: String(byId.get(BASE_DOC_COLS.modificationApportee)?.text || '').trim(),
      pdfFiles,
      translationFiles,
      updates,
      createdAt: String(it.created_at || ''),
      updatedAt: String(it.updated_at || ''),
    };
  });

  documents.sort((a, b) => {
    const da = a.dateModification || a.dateCreation || a.updatedAt || '';
    const db = b.dateModification || b.dateCreation || b.updatedAt || '';
    return db.localeCompare(da) || a.reference.localeCompare(b.reference);
  });

  const directory: DiffusionServiceDirectoryRow[] = rawDir.map((it) => {
    const byId = new Map<string, any>();
    (it.column_values || []).forEach((cv: any) => {
      if (cv?.id) byId.set(cv.id, cv);
    });
    const rawEmailsText = String(byId.get(BASE_DOC_DIR_COLS.emails)?.text || '').trim();
    return {
      itemId: String(it.id),
      serviceName: String(it.name || '').trim(),
      emails: parseEmailsList(rawEmailsText),
      rawEmailsText,
      contactsLabel: String(byId.get(BASE_DOC_DIR_COLS.contacts)?.text || '').trim(),
      description: String(byId.get(BASE_DOC_DIR_COLS.description)?.text || '').trim(),
    };
  });

  // Tri conforme à l'ordre du cahier des charges (Section 8)
  const orderMap = new Map(DIFFUSION_SERVICES.map((name, idx) => [name.toLowerCase(), idx]));
  directory.sort((a, b) => {
    const ia = orderMap.get(a.serviceName.toLowerCase()) ?? 99;
    const ib = orderMap.get(b.serviceName.toLowerCase()) ?? 99;
    return ia - ib || a.serviceName.localeCompare(b.serviceName, 'fr');
  });

  return { documents, directory };
}

export async function uploadBaseDocFile(
  monday: any,
  itemId: string | number,
  columnId: string,
  file: File
): Promise<DocAsset | null> {
  const mutation = `mutation ($file: File!) {
    add_file_to_column(item_id: ${Number(itemId)}, column_id: "${columnId}", file: $file) {
      id
      name
      public_url
      url
      file_extension
    }
  }`;

  try {
    const res: any = await monday.api(mutation, { variables: { file } });
    const a = res?.data?.add_file_to_column;
    if (a?.id) {
      return {
        id: String(a.id),
        name: String(a.name || file.name),
        url: String(a.public_url || a.url || ''),
        extension: String(a.file_extension || '').replace(/^\./, '').toLowerCase(),
        langTag: detectLangTagFromName(String(a.name || file.name)),
      };
    }
  } catch (err) {
    console.warn('[BaseDoc] Upload via monday.api échoué, fallback /v2/file:', err);
  }

  try {
    let token = '';
    try {
      const sessionRes: any = await monday.get('sessionToken');
      token = sessionRes?.data || '';
    } catch {
      // ignore
    }

    const formData = new FormData();
    formData.append('query', mutation);
    formData.append('variables[file]', file);

    const headers: Record<string, string> = { 'API-Version': '2024-04' };
    if (token) headers['Authorization'] = token;

    const resp = await fetch('https://api.monday.com/v2/file', {
      method: 'POST',
      headers,
      body: formData,
    });
    const json = await resp.json();
    const a = json?.data?.add_file_to_column;
    if (a?.id) {
      return {
        id: String(a.id),
        name: String(a.name || file.name),
        url: String(a.public_url || a.url || ''),
        extension: String(a.file_extension || '').replace(/^\./, '').toLowerCase(),
        langTag: detectLangTagFromName(String(a.name || file.name)),
      };
    }
  } catch (err) {
    console.warn('[BaseDoc] Fallback /v2/file échoué:', err);
  }

  return null;
}

async function postDocHistoryUpdate(monday: any, itemId: string, lines: string[]): Promise<void> {
  const html = lines
    .map((l) =>
      l
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
    )
    .join('<br/>');
  try {
    await monday.api(
      `mutation ($itemId: ID!, $body: String!) {
        create_update(item_id: $itemId, body: $body) { id }
      }`,
      { variables: { itemId: String(itemId), body: `<p>${html}</p>` } }
    );
  } catch {
    // non bloquant
  }
}

export interface NotifyDocResult {
  status: 'sent' | 'bridge_not_deployed' | 'no_recipients' | 'error';
  sentCount: number;
  totalRecipients: number;
  message: string;
}

export async function notifyBaseDocRecipients(payload: {
  action: 'create' | 'update';
  reference: string;
  fullName: string;
  typeCode: string;
  typeLabel: string;
  serviceCode: string;
  serviceLabel: string;
  indice: string;
  previousIndice?: string;
  dateStr: string;
  authorName: string;
  changeSummary?: string;
  targetServices: string[];
  recipients: string[];
  pdfUrl?: string;
  mondayItemId?: string;
}): Promise<NotifyDocResult> {
  const uniqueEmails = Array.from(
    new Set(payload.recipients.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))
  );
  if (uniqueEmails.length === 0) {
    return {
      status: 'no_recipients',
      sentCount: 0,
      totalRecipients: 0,
      message: 'Aucun e-mail destinataire configuré pour les services choisis.',
    };
  }

  try {
    const resp = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/docs/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        recipients: uniqueEmails,
        mondayItemUrl: payload.mondayItemId
          ? `${BASE_DOC_BOARD_URL}/pulses/${payload.mondayItemId}`
          : BASE_DOC_BOARD_URL,
      }),
    });

    if (resp.status === 404) {
      return {
        status: 'bridge_not_deployed',
        sentCount: 0,
        totalRecipients: uniqueEmails.length,
        message: `Document enregistré sur Monday ! (Les alertes e-mail Brevo partiront automatiquement dès la mise en ligne du Bridge.)`,
      };
    }

    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.ok) {
      return {
        status: 'error',
        sentCount: Number(json?.sentCount || 0),
        totalRecipients: uniqueEmails.length,
        message: json?.error || `Échec envoi alerte e-mail (HTTP ${resp.status}).`,
      };
    }

    const sentCount = Number(json.sentCount || 0);
    return {
      status: 'sent',
      sentCount,
      totalRecipients: uniqueEmails.length,
      message: `Alerte e-mail envoyée automatiquement à ${sentCount}/${uniqueEmails.length} contact(s).`,
    };
  } catch (err: any) {
    return {
      status: 'error',
      sentCount: 0,
      totalRecipients: uniqueEmails.length,
      message: err?.message || 'Service mail momentanément indisponible.',
    };
  }
}

export async function createBaseDocument(
  monday: any,
  input: {
    typeCode: DocTypeCode;
    serviceCode: DocServiceCode;
    numero: number;
    titre: string;
    dateCreation: string;
    indice: string;
    pdfFile: File;
    creePar: string;
    emailCreateur: string;
    servicesDestinataires: string[];
    recipientEmails: string[];
  }
): Promise<{ itemId: string; reference: string; fullName: string; uploadedPdf: DocAsset | null; notify: NotifyDocResult }> {
  const reference = formatDocReference(input.typeCode, input.serviceCode, input.numero);
  const fullName = formatDocFullName(input.typeCode, input.serviceCode, input.numero, input.titre);

  const colVals: Record<string, any> = {
    [BASE_DOC_COLS.reference]: reference,
    [BASE_DOC_COLS.type]: { label: input.typeCode },
    [BASE_DOC_COLS.service]: { label: input.serviceCode },
    [BASE_DOC_COLS.numero]: String(input.numero),
    [BASE_DOC_COLS.titre]: input.titre.trim().slice(0, 240),
    [BASE_DOC_COLS.dateCreation]: input.dateCreation && /^\d{4}-\d{2}-\d{2}$/.test(input.dateCreation) ? { date: input.dateCreation } : {},
    [BASE_DOC_COLS.indice]: (input.indice || 'A').trim().slice(0, 30),
    [BASE_DOC_COLS.creePar]: input.creePar.trim().slice(0, 200),
    [BASE_DOC_COLS.emailCreateur]: input.emailCreateur.trim().toLowerCase().slice(0, 200),
  };
  if (input.servicesDestinataires.length > 0) {
    colVals[BASE_DOC_COLS.servicesDestinataires] = { labels: input.servicesDestinataires };
  }

  const res: any = await monday.api(
    `mutation ($boardId: ID!, $itemName: String!, $colVals: JSON!) {
      create_item(
        board_id: $boardId
        item_name: $itemName
        column_values: $colVals
        create_labels_if_missing: true
      ) {
        id
      }
    }`,
    {
      variables: {
        boardId: String(BASE_DOC_BOARD_ID),
        itemName: fullName.slice(0, 240),
        colVals: JSON.stringify(colVals),
      },
    }
  );

  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de créer le document sur Monday.');
  }

  const itemId = String(res?.data?.create_item?.id || '');
  const renamedFile = renamePdfForUpload(input.pdfFile, fullName);
  const uploadedPdf = itemId ? await uploadBaseDocFile(monday, itemId, BASE_DOC_COLS.fichierPdf, renamedFile) : null;

  if (itemId) {
    await postDocHistoryUpdate(monday, itemId, [
      `📄 Création du document ${fullName} (Indice ${input.indice || 'A'})`,
      `📅 Date : ${formatFrDate(input.dateCreation)} · Par : ${input.creePar || 'Utilisateur'}`,
      `📣 Services destinataires : ${input.servicesDestinataires.join(', ') || 'Aucun'}`,
      ...(uploadedPdf ? [`📎 Fichier officiel : ${uploadedPdf.name}`] : []),
    ]);
  }

  const typeMeta = getDocTypeMeta(input.typeCode);
  const serviceMeta = getDocServiceMeta(input.serviceCode);
  const notify = await notifyBaseDocRecipients({
    action: 'create',
    reference,
    fullName,
    typeCode: input.typeCode,
    typeLabel: typeMeta.label,
    serviceCode: input.serviceCode,
    serviceLabel: serviceMeta.label,
    indice: input.indice || 'A',
    dateStr: input.dateCreation,
    authorName: input.creePar,
    targetServices: input.servicesDestinataires,
    recipients: input.recipientEmails,
    pdfUrl: uploadedPdf?.url,
    mondayItemId: itemId,
  });

  return { itemId, reference, fullName, uploadedPdf, notify };
}

export async function updateExistingBaseDocument(
  monday: any,
  input: {
    doc: BaseDocumentItem;
    dateModification: string;
    nouvelIndice: string;
    modificationApportee: string;
    newPdfFile: File;
    authorName: string;
    servicesDestinataires: string[];
    recipientEmails: string[];
  }
): Promise<{ uploadedPdf: DocAsset | null; notify: NotifyDocResult }> {
  const colVals: Record<string, any> = {
    [BASE_DOC_COLS.indice]: input.nouvelIndice.trim().slice(0, 30),
    [BASE_DOC_COLS.dateModification]: input.dateModification && /^\d{4}-\d{2}-\d{2}$/.test(input.dateModification) ? { date: input.dateModification } : {},
    [BASE_DOC_COLS.modificationApportee]: { text: input.modificationApportee.trim().slice(0, 1950) },
  };
  if (input.servicesDestinataires.length > 0) {
    colVals[BASE_DOC_COLS.servicesDestinataires] = { labels: input.servicesDestinataires };
  }

  const res: any = await monday.api(
    `mutation ($boardId: ID!, $itemId: ID!, $colVals: JSON!) {
      change_multiple_column_values(
        board_id: $boardId
        item_id: $itemId
        column_values: $colVals
        create_labels_if_missing: true
      ) {
        id
      }
    }`,
    {
      variables: {
        boardId: String(BASE_DOC_BOARD_ID),
        itemId: String(input.doc.id),
        colVals: JSON.stringify(colVals),
      },
    }
  );

  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de mettre à jour le document.');
  }

  const renamedFile = renamePdfForUpload(input.newPdfFile, input.doc.fullName, `Ind.${input.nouvelIndice.trim()}`);
  const uploadedPdf = await uploadBaseDocFile(monday, input.doc.id, BASE_DOC_COLS.fichierPdf, renamedFile);

  await postDocHistoryUpdate(monday, input.doc.id, [
    `🔄 Révision Indice ${input.doc.indice} → Indice ${input.nouvelIndice.trim()} (${formatFrDate(input.dateModification)})`,
    `👤 Modifié par : ${input.authorName || 'Utilisateur'}`,
    `📝 Modification apportée : ${input.modificationApportee.trim()}`,
    `📣 Services alertés : ${input.servicesDestinataires.join(', ') || 'Aucun'}`,
    ...(uploadedPdf ? [`📎 Nouveau PDF : ${uploadedPdf.name}`] : []),
  ]);

  const typeMeta = getDocTypeMeta(input.doc.typeCode);
  const serviceMeta = getDocServiceMeta(input.doc.serviceCode);
  const notify = await notifyBaseDocRecipients({
    action: 'update',
    reference: input.doc.reference,
    fullName: input.doc.fullName,
    typeCode: input.doc.typeCode,
    typeLabel: typeMeta.label,
    serviceCode: input.doc.serviceCode,
    serviceLabel: serviceMeta.label,
    indice: input.nouvelIndice.trim(),
    previousIndice: input.doc.indice,
    dateStr: input.dateModification,
    authorName: input.authorName,
    changeSummary: input.modificationApportee.trim(),
    targetServices: input.servicesDestinataires,
    recipients: input.recipientEmails,
    pdfUrl: uploadedPdf?.url || input.doc.pdfFiles[0]?.url,
    mondayItemId: input.doc.id,
  });

  return { uploadedPdf, notify };
}

export async function uploadDocumentTranslationPdf(
  monday: any,
  doc: BaseDocumentItem,
  langTag: string,
  file: File,
  authorName: string
): Promise<DocAsset | null> {
  const cleanTag = langTag.toUpperCase().trim();
  const renamed = renamePdfForUpload(file, doc.fullName, `[${cleanTag}]`);
  const asset = await uploadBaseDocFile(monday, doc.id, BASE_DOC_COLS.traductionsPdf, renamed);
  if (asset) {
    await postDocHistoryUpdate(monday, doc.id, [
      `🌐 Traduction [${cleanTag}] ajoutée par ${authorName || 'Utilisateur'}`,
      `📎 Fichier : ${asset.name}`,
    ]);
  }
  return asset;
}

export async function updateDiffusionServiceContacts(
  monday: any,
  itemId: string,
  emailsRaw: string,
  contactsLabel: string
): Promise<void> {
  const cleanEmails = parseEmailsList(emailsRaw).join('\n');
  const colVals = {
    [BASE_DOC_DIR_COLS.emails]: { text: cleanEmails },
    [BASE_DOC_DIR_COLS.contacts]: contactsLabel.trim(),
  };

  const res: any = await monday.api(
    `mutation ($boardId: ID!, $itemId: ID!, $colVals: JSON!) {
      change_multiple_column_values(
        board_id: $boardId
        item_id: $itemId
        column_values: $colVals
      ) {
        id
      }
    }`,
    {
      variables: {
        boardId: String(BASE_DOC_DIRECTORY_BOARD_ID),
        itemId: String(itemId),
        colVals: JSON.stringify(colVals),
      },
    }
  );
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de mettre à jour les contacts du service.');
  }
}

export async function translateDocumentText(
  title: string,
  content: string,
  targetLang: TranslationLangOption['code']
): Promise<{ translatedTitle: string; translatedContent: string }> {
  // 1. Priorité au Bridge Groupe Facility si déployé
  try {
    const resp = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/docs/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, content, targetLang }),
    });
    if (resp.ok) {
      const json = await resp.json();
      if (json?.ok) {
        return {
          translatedTitle: String(json.translatedTitle || ''),
          translatedContent: String(json.translatedContent || ''),
        };
      }
    }
  } catch {
    // fallback direct ci-dessous
  }

  // 2. Fallback direct MyMemory public (fonctionne immédiatement même avant redéploiement du Bridge)
  const translateOne = async (q: string): Promise<string> => {
    const r = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${encodeURIComponent(`fr|${targetLang}`)}`
    );
    if (!r.ok) throw new Error(`Service de traduction indisponible (HTTP ${r.status})`);
    const j = await r.json();
    return String(j?.responseData?.translatedText || q);
  };

  const translatedTitle = title.trim() ? await translateOne(title.trim()) : '';
  const outLines: string[] = [];
  if (content.trim()) {
    const lines = content.split(/\r?\n/);
    let buf = '';
    const flush = async () => {
      if (!buf.trim()) return;
      outLines.push(await translateOne(buf));
      buf = '';
    };
    for (const line of lines) {
      const c = line.trim();
      if (!c) {
        await flush();
        outLines.push('');
        continue;
      }
      if ((buf + '\n' + c).length > 420) {
        await flush();
      }
      buf = buf ? `${buf}\n${c}` : c;
    }
    await flush();
  }

  return { translatedTitle, translatedContent: outLines.join('\n') };
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function openPrintableTranslatedSheet(input: {
  doc: BaseDocumentItem;
  lang: TranslationLangOption;
  translatedTitle: string;
  translatedContent: string;
}): void {
  const html = `<!doctype html>
<html lang="${input.lang.code}"${input.lang.code === 'ar' ? ' dir="rtl"' : ''}>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(input.doc.reference)} [${input.lang.shortTag}] ${escapeHtml(input.translatedTitle || input.doc.titre)}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    body { font-family: 'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif; color: #1B4565; margin: 0; padding: 20px; background: #fff; }
    .bar { display: flex; justify-content: flex-end; gap: 10px; margin-bottom: 14px; }
    .btn { background: #39A9DC; color: #fff; border: none; border-radius: 8px; padding: 9px 16px; font-weight: 700; cursor: pointer; font-size: 13px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #39A9DC; padding-bottom: 12px; margin-bottom: 18px; }
    .brand { font-size: 12px; font-weight: 800; color: #39A9DC; letter-spacing: 0.06em; text-transform: uppercase; }
    .ref-pill { display: inline-block; background: #EBF6FC; color: #1B4565; border: 1px solid #B8DCF0; border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 800; margin-top: 6px; }
    .lang-pill { display: inline-block; background: #FEF3C7; color: #92400E; border: 1px solid #FCD34D; border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 800; margin-left: 6px; }
    h1 { margin: 10px 0 4px 0; font-size: 22px; color: #1B4565; }
    .meta { font-size: 12px; color: #4E7694; }
    .body-box { margin-top: 18px; font-size: 14px; line-height: 1.7; white-space: pre-wrap; color: #1E293B; background: #F8FBFE; border: 1px solid #DCEBF5; border-radius: 12px; padding: 18px 20px; }
    .footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #E2EEF6; font-size: 11px; color: #64748B; display: flex; justify-content: space-between; }
    @media print { .bar { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="bar">
    <button class="btn" onclick="window.print()">🖨️ Enregistrer en PDF / Imprimer</button>
  </div>
  <div class="header">
    <div>
      <div class="brand">GROUPE FACILITY · BASE DOCUMENTAIRE</div>
      <div>
        <span class="ref-pill">${escapeHtml(input.doc.reference)} · Indice ${escapeHtml(input.doc.indice)}</span>
        <span class="lang-pill">${input.lang.flag} ${escapeHtml(input.lang.label)} (${input.lang.shortTag})</span>
      </div>
      <h1>${escapeHtml(input.translatedTitle || input.doc.titre)}</h1>
      <div class="meta">Version originale : ${escapeHtml(input.doc.fullName)} · Date : ${escapeHtml(formatFrDate(input.doc.dateModification || input.doc.dateCreation))}</div>
    </div>
  </div>
  <div class="body-box">${escapeHtml(input.translatedContent)}</div>
  <div class="footer">
    <span>${escapeHtml(input.doc.reference)} [${input.lang.shortTag}]</span>
    <span>Groupe Facility — Document traduit depuis la Base Documentaire</span>
  </div>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=900,height=760');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}

export function exportBaseDocCsv(documents: BaseDocumentItem[]): void {
  const headers = [
    'Référence',
    'Nom complet',
    'Type',
    'Service',
    'Numéro',
    'Titre',
    'Date de création',
    'Indice',
    'Créé par',
    'Services destinataires',
    'Date de dernière modification',
    'Modification apportée',
    'Fichier PDF',
    'Traductions',
  ];
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const lines = [
    headers.map(esc).join(';'),
    ...documents.map((d) =>
      [
        d.reference,
        d.fullName,
        `${d.typeCode} - ${getDocTypeMeta(d.typeCode).label}`,
        `${d.serviceCode} - ${getDocServiceMeta(d.serviceCode).label}`,
        String(d.numero).padStart(4, '0'),
        d.titre,
        formatFrDate(d.dateCreation),
        d.indice,
        d.creePar,
        d.servicesDestinataires.join(', '),
        formatFrDate(d.dateModification),
        d.modificationApportee,
        d.pdfFiles[0]?.name || '',
        d.translationFiles.map((t) => t.langTag || t.name).join(', '),
      ]
        .map(esc)
        .join(';')
    ),
  ];
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `registre-documentaire-facility-${getTodayIso()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
