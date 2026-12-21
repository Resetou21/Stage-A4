export const BOARD_BRANDING_ID = 5108738585;

export const BRANDING_COLS = {
  key: 'text_mm9gdms9',
  title: 'text_mm9gj2ec',
  description: 'long_text_mm9ghzj8',
  image: 'file_mm9g9c2q',
  imageUrl: 'text_mm9gnr0z',
} as const;

export type BrandingSlotKey =
  | 'hero'
  | 'secteurs'
  | 'atelier'
  | 'facturation'
  | 'commercial'
  | 'direction'
  | 'finance'
  | 'salaries'
  | 'qhse'
  | 'bdese'
  | '__custom_hubs__'
  | '__roadmap_config__'
  | '__feature_flags__';

export interface HubFeatureFlags {
  commInternePublic: boolean;
}

export interface SubItemOverride {
  title?: string;
  description?: string;
}

export interface CustomHubConfig {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  targetUrl: string;
  openMode?: 'external' | 'iframe';
  accentColor?: string;
  hidden?: boolean;
}

export interface RoadmapPoleConfig {
  id: string;
  label: string;
  color: string;
  bg: string;
  iconKey?: string;
}

export interface RoadmapTypeConfig {
  id: string;
  label: string;
  color: string;
  iconKey?: string;
}

export interface RoadmapDynamicConfig {
  poles: RoadmapPoleConfig[];
  types: RoadmapTypeConfig[];
}

export const DEFAULT_ROADMAP_POLES: RoadmapPoleConfig[] = [
  { id: 'Monday Global', label: 'Monday Global (Intranet)', color: '#0E7042', bg: '#E6F9F1', iconKey: 'globe' },
  { id: 'Communication', label: 'Communication & Actualités', color: '#D66927', bg: '#FFF4EB', iconKey: 'megaphone' },
  { id: 'Animatrices', label: 'R. Secteur & Chantiers', color: '#3989B7', bg: '#EBF6FC', iconKey: 'building' },
  { id: 'Gros Matos', label: 'Matériels & Parc', color: '#39A9DC', bg: '#EBF6FC', iconKey: 'wrench' },
  { id: 'Suivi Vehicules', label: 'Facturation & Véhicules', color: '#1B4565', bg: '#EBF6FC', iconKey: 'truck' },
  { id: 'Enchantement client', label: 'Commercial & Contrats', color: '#B87414', bg: '#FEF6E7', iconKey: 'file' },
  { id: 'QHSE', label: 'QHSE & Sécurité', color: '#7C3AED', bg: '#F5F3FF', iconKey: 'shield' },
  { id: 'Salariés RH', label: 'Salariés / RH', color: '#0284C7', bg: '#F0F9FF', iconKey: 'users' },
  { id: 'Finance Direction', label: 'Finance & Direction', color: '#0F766E', bg: '#F0FDFA', iconKey: 'trending' },
];

export const DEFAULT_ROADMAP_TYPES: RoadmapTypeConfig[] = [
  { id: 'feat', label: 'Nouvelle idée / Fonction', color: '#39A9DC', iconKey: 'sparkles' },
  { id: 'adjust', label: 'Ajustement / Amélioration', color: '#3989B7', iconKey: 'trending' },
  { id: 'remove', label: 'À retirer / Simplifier', color: '#E2445C', iconKey: 'trash' },
  { id: 'bug', label: 'Signalement de bug', color: '#D66927', iconKey: 'alert' },
];

export interface BrandingOverride {
  itemId?: string;
  key: BrandingSlotKey;
  title?: string;
  description?: string;
  imageUrl?: string;
  hidden?: boolean;
  subItems?: Record<string, SubItemOverride>;
  customHubs?: CustomHubConfig[];
  roadmapConfig?: RoadmapDynamicConfig;
  featureFlags?: HubFeatureFlags;
}

export type BrandingMap = Partial<Record<BrandingSlotKey, BrandingOverride>>;

const META_MARKER = '\n<!--FACILITY_META:';
const META_SUFFIX = '-->';

function parseDescriptionAndMeta(raw: string): {
  description?: string;
  hidden?: boolean;
  subItems?: Record<string, SubItemOverride>;
} {
  const str = String(raw || '');
  const idx = str.indexOf(META_MARKER);
  if (idx === -1) {
    return { description: str.trim() || undefined };
  }
  const cleanDesc = str.slice(0, idx).trim() || undefined;
  const endIdx = str.indexOf(META_SUFFIX, idx + META_MARKER.length);
  const jsonStr =
    endIdx !== -1
      ? str.slice(idx + META_MARKER.length, endIdx)
      : str.slice(idx + META_MARKER.length);
  try {
    const parsed = JSON.parse(jsonStr);
    return {
      description: cleanDesc,
      hidden: Boolean(parsed?.hidden) || undefined,
      subItems:
        parsed?.subItems && typeof parsed.subItems === 'object'
          ? (parsed.subItems as Record<string, SubItemOverride>)
          : undefined,
    };
  } catch {
    return { description: cleanDesc };
  }
}

function encodeDescriptionAndMeta(
  description: string,
  hidden?: boolean,
  subItems?: Record<string, SubItemOverride>
): string {
  const cleanDesc = description.trim();
  const cleanSubItems: Record<string, SubItemOverride> = {};
  if (subItems) {
    Object.entries(subItems).forEach(([k, v]) => {
      const t = v?.title?.trim();
      const d = v?.description?.trim();
      if (t || d) {
        cleanSubItems[k] = {
          ...(t ? { title: t } : {}),
          ...(d ? { description: d } : {}),
        };
      }
    });
  }
  const hasMeta = Boolean(hidden) || Object.keys(cleanSubItems).length > 0;
  if (!hasMeta) return cleanDesc;
  const meta: Record<string, any> = {};
  if (hidden) meta.hidden = true;
  if (Object.keys(cleanSubItems).length > 0) meta.subItems = cleanSubItems;
  return `${cleanDesc}${META_MARKER}${JSON.stringify(meta)}${META_SUFFIX}`;
}

export function getCustomHubs(branding: BrandingMap): CustomHubConfig[] {
  const list = branding.__custom_hubs__?.customHubs;
  return Array.isArray(list) ? list : [];
}

export function getRoadmapConfig(branding?: BrandingMap): RoadmapDynamicConfig {
  const cfg = branding?.__roadmap_config__?.roadmapConfig;
  const poles = Array.isArray(cfg?.poles) && cfg.poles.length > 0 ? cfg.poles : DEFAULT_ROADMAP_POLES;
  const types = Array.isArray(cfg?.types) && cfg.types.length > 0 ? cfg.types : DEFAULT_ROADMAP_TYPES;
  return { poles, types };
}

export function getFeatureFlags(branding?: BrandingMap): HubFeatureFlags {
  const flags = branding?.__feature_flags__?.featureFlags;
  return {
    commInternePublic: Boolean(flags?.commInternePublic),
  };
}

const BRANDING_CACHE_KEY = 'facility_hub_branding_v1';

export function readCachedBranding(): BrandingMap {
  try {
    const raw = localStorage.getItem(BRANDING_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.data && typeof parsed.data === 'object') {
        return parsed.data as BrandingMap;
      }
    }
  } catch {
    // ignore
  }
  return {};
}

export function writeCachedBranding(map: BrandingMap) {
  try {
    localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: map }));
  } catch {
    // ignore
  }
}

export async function fetchBranding(monday: any): Promise<BrandingMap> {
  const q = `query {
    boards(ids: [${BOARD_BRANDING_ID}]) {
      items_page(limit: 50) {
        items {
          id
          name
          state
          column_values(ids: [
            "${BRANDING_COLS.key}",
            "${BRANDING_COLS.title}",
            "${BRANDING_COLS.description}",
            "${BRANDING_COLS.image}",
            "${BRANDING_COLS.imageUrl}"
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
      }
    }
  }`;

  const res: any = await monday.api(q);
  const rawItems: any[] = res?.data?.boards?.[0]?.items_page?.items || [];
  const map: BrandingMap = {};

  rawItems
    .filter((it) => !it.state || it.state === 'active')
    .forEach((it) => {
      const byId = new Map<string, any>();
      (it.column_values || []).forEach((cv: any) => {
        if (cv?.id) byId.set(cv.id, cv);
      });

      const rawKey = (byId.get(BRANDING_COLS.key)?.text || it.name || '').trim().toLowerCase() as BrandingSlotKey;
      if (!rawKey) return;

      const title = String(byId.get(BRANDING_COLS.title)?.text || '').trim() || undefined;
      const rawDesc = String(byId.get(BRANDING_COLS.description)?.text || '');

      if (rawKey === '__custom_hubs__') {
        let customHubs: CustomHubConfig[] = [];
        try {
          const parsed = JSON.parse(rawDesc);
          if (Array.isArray(parsed)) customHubs = parsed;
        } catch {
          // ignore
        }
        map[rawKey] = {
          itemId: String(it.id),
          key: rawKey,
          customHubs,
        };
        return;
      }

      if (rawKey === '__roadmap_config__') {
        let roadmapConfig: RoadmapDynamicConfig | undefined;
        try {
          const parsed = JSON.parse(rawDesc);
          if (parsed && typeof parsed === 'object') {
            roadmapConfig = {
              poles: Array.isArray(parsed.poles) && parsed.poles.length > 0 ? parsed.poles : DEFAULT_ROADMAP_POLES,
              types: Array.isArray(parsed.types) && parsed.types.length > 0 ? parsed.types : DEFAULT_ROADMAP_TYPES,
            };
          }
        } catch {
          // ignore
        }
        map[rawKey] = {
          itemId: String(it.id),
          key: rawKey,
          roadmapConfig,
        };
        return;
      }

      if (rawKey === '__feature_flags__') {
        let featureFlags: HubFeatureFlags = { commInternePublic: false };
        try {
          const parsed = JSON.parse(rawDesc);
          if (parsed && typeof parsed === 'object') {
            featureFlags = {
              commInternePublic: Boolean(parsed.commInternePublic),
            };
          }
        } catch {
          // ignore
        }
        map[rawKey] = {
          itemId: String(it.id),
          key: rawKey,
          featureFlags,
        };
        return;
      }

      const { description, hidden, subItems } = parseDescriptionAndMeta(rawDesc);

      // Priorité : fichier uploadé le plus récent dans Monday > URL image manuelle
      let imageUrl = '';
      const fileCv = byId.get(BRANDING_COLS.image);
      if (fileCv?.files && fileCv.files.length > 0) {
        const lastFile = fileCv.files[fileCv.files.length - 1];
        imageUrl = lastFile?.asset?.public_url || lastFile?.asset?.url || '';
      }
      if (!imageUrl) {
        const urlCol = String(byId.get(BRANDING_COLS.imageUrl)?.text || '').trim();
        if (/^(https?:\/\/|\.\/|data:image\/)/i.test(urlCol)) {
          imageUrl = urlCol;
        }
      }

      map[rawKey] = {
        itemId: String(it.id),
        key: rawKey,
        title,
        description,
        imageUrl: imageUrl || undefined,
        hidden,
        subItems,
      };
    });

  writeCachedBranding(map);
  return map;
}

async function uploadBrandingImage(monday: any, itemId: string, file: File): Promise<string | undefined> {
  const mutation = `mutation ($file: File!) {
    add_file_to_column(item_id: ${itemId}, column_id: "${BRANDING_COLS.image}", file: $file) {
      id
      public_url
      url
    }
  }`;

  // 1. Essai via SDK monday.api
  try {
    const res: any = await (monday as any).api(mutation, { variables: { file } });
    const asset = res?.data?.add_file_to_column;
    if (asset?.public_url || asset?.url) {
      return asset.public_url || asset.url;
    }
  } catch (err) {
    console.warn('[Studio Comm] Upload image via monday.api échoué, fallback fetch:', err);
  }

  // 2. Fallback direct via fetch /v2/file
  try {
    let token = '';
    try {
      const sessionRes: any = await (monday as any).get('sessionToken');
      token = sessionRes?.data || '';
    } catch {
      // ignore
    }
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
    const asset = json?.data?.add_file_to_column;
    if (asset?.public_url || asset?.url) {
      return asset.public_url || asset.url;
    }
  } catch (err) {
    console.warn('[Studio Comm] Fallback fetch /v2/file échoué:', err);
  }

  return undefined;
}

export async function saveBrandingSlot(
  monday: any,
  existingMap: BrandingMap,
  payload: {
    key: BrandingSlotKey;
    label: string;
    title: string;
    description: string;
    imageUrlText: string;
    imageFile?: File | null;
    clearUploadedImage?: boolean;
    hidden?: boolean;
    subItems?: Record<string, SubItemOverride>;
  }
): Promise<BrandingOverride> {
  const current = existingMap[payload.key];
  let itemId = current?.itemId;

  const encodedDesc = encodeDescriptionAndMeta(
    payload.description,
    payload.hidden,
    payload.subItems
  );

  const colObj: Record<string, any> = {
    [BRANDING_COLS.key]: payload.key,
    [BRANDING_COLS.title]: payload.title.trim(),
    [BRANDING_COLS.description]: { text: encodedDesc },
    [BRANDING_COLS.imageUrl]: payload.imageUrlText.trim(),
  };

  if (payload.clearUploadedImage) {
    colObj[BRANDING_COLS.image] = { clear_all: true };
  }

  if (itemId) {
    const mut = `mutation ($itemId: ID!, $vals: JSON!) {
      change_multiple_column_values(board_id: ${BOARD_BRANDING_ID}, item_id: $itemId, column_values: $vals) {
        id
      }
    }`;
    const res: any = await monday.api(mut, {
      variables: { itemId, vals: JSON.stringify(colObj) },
    });
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e.message).join(' | '));
    }
  } else {
    const mut = `mutation ($name: String!, $vals: JSON!) {
      create_item(board_id: ${BOARD_BRANDING_ID}, item_name: $name, column_values: $vals) {
        id
      }
    }`;
    const res: any = await monday.api(mut, {
      variables: { name: payload.label, vals: JSON.stringify(colObj) },
    });
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e.message).join(' | '));
    }
    itemId = String(res?.data?.create_item?.id || '');
    if (!itemId) {
      throw new Error('Impossible de sauvegarder sur le tableau Studio Communication.');
    }
  }

  let finalImageUrl = payload.clearUploadedImage
    ? payload.imageUrlText.trim() || undefined
    : payload.imageUrlText.trim() || current?.imageUrl;

  if (payload.imageFile && itemId) {
    // Si une nouvelle image est envoyée, on nettoie l'ancienne colonne fichier pour éviter les doublons
    try {
      await monday.api(
        `mutation ($itemId: ID!) {
          change_column_value(board_id: ${BOARD_BRANDING_ID}, item_id: $itemId, column_id: "${BRANDING_COLS.image}", value: "{\\"clear_all\\":true}") { id }
        }`,
        { variables: { itemId } }
      );
    } catch {
      // ignore
    }
    const uploadedUrl = await uploadBrandingImage(monday, itemId, payload.imageFile);
    if (uploadedUrl) {
      finalImageUrl = uploadedUrl;
    }
  }

  return {
    itemId,
    key: payload.key,
    title: payload.title.trim() || undefined,
    description: payload.description.trim() || undefined,
    imageUrl: finalImageUrl || undefined,
    hidden: payload.hidden || undefined,
    subItems: payload.subItems,
  };
}

export async function saveCustomHubs(
  monday: any,
  existingMap: BrandingMap,
  customHubs: CustomHubConfig[]
): Promise<BrandingOverride> {
  const current = existingMap.__custom_hubs__;
  let itemId = current?.itemId;

  const colObj: Record<string, any> = {
    [BRANDING_COLS.key]: '__custom_hubs__',
    [BRANDING_COLS.title]: 'Hubs personnalisés (Studio Comm)',
    [BRANDING_COLS.description]: { text: JSON.stringify(customHubs) },
  };

  if (itemId) {
    const mut = `mutation ($itemId: ID!, $vals: JSON!) {
      change_multiple_column_values(board_id: ${BOARD_BRANDING_ID}, item_id: $itemId, column_values: $vals) {
        id
      }
    }`;
    const res: any = await monday.api(mut, {
      variables: { itemId, vals: JSON.stringify(colObj) },
    });
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e.message).join(' | '));
    }
  } else {
    const mut = `mutation ($name: String!, $vals: JSON!) {
      create_item(board_id: ${BOARD_BRANDING_ID}, item_name: $name, column_values: $vals) {
        id
      }
    }`;
    const res: any = await monday.api(mut, {
      variables: { name: 'Hubs personnalisés', vals: JSON.stringify(colObj) },
    });
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e.message).join(' | '));
    }
    itemId = String(res?.data?.create_item?.id || '');
  }

  return {
    itemId,
    key: '__custom_hubs__',
    customHubs,
  };
}

export async function uploadCustomHubCoverImage(
  monday: any,
  existingMap: BrandingMap,
  file: File
): Promise<{ itemId: string; imageUrl?: string }> {
  let itemId = existingMap.__custom_hubs__?.itemId;
  if (!itemId) {
    const saved = await saveCustomHubs(monday, existingMap, getCustomHubs(existingMap));
    itemId = saved.itemId;
  }
  if (!itemId) {
    throw new Error('Impossible d’initialiser le support image pour les Hubs personnalisés.');
  }
  const uploadedUrl = await uploadBrandingImage(monday, itemId, file);
  return { itemId, imageUrl: uploadedUrl };
}

export async function saveRoadmapConfig(
  monday: any,
  existingMap: BrandingMap,
  config: RoadmapDynamicConfig
): Promise<BrandingOverride> {
  const current = existingMap.__roadmap_config__;
  let itemId = current?.itemId;

  const colObj: Record<string, any> = {
    [BRANDING_COLS.key]: '__roadmap_config__',
    [BRANDING_COLS.title]: 'Configuration Boîte à Idées (Pôles & Natures)',
    [BRANDING_COLS.description]: { text: JSON.stringify(config) },
  };

  if (itemId) {
    const mut = `mutation ($itemId: ID!, $vals: JSON!) {
      change_multiple_column_values(board_id: ${BOARD_BRANDING_ID}, item_id: $itemId, column_values: $vals) {
        id
      }
    }`;
    const res: any = await monday.api(mut, {
      variables: { itemId, vals: JSON.stringify(colObj) },
    });
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e.message).join(' | '));
    }
  } else {
    const mut = `mutation ($name: String!, $vals: JSON!) {
      create_item(board_id: ${BOARD_BRANDING_ID}, item_name: $name, column_values: $vals) {
        id
      }
    }`;
    const res: any = await monday.api(mut, {
      variables: { name: 'Configuration Boîte à Idées', vals: JSON.stringify(colObj) },
    });
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e.message).join(' | '));
    }
    itemId = String(res?.data?.create_item?.id || '');
  }

  return {
    itemId,
    key: '__roadmap_config__',
    roadmapConfig: config,
  };
}

export async function saveFeatureFlags(
  monday: any,
  existingMap: BrandingMap,
  flags: HubFeatureFlags
): Promise<BrandingOverride> {
  const current = existingMap.__feature_flags__;
  let itemId = current?.itemId;

  const colObj: Record<string, any> = {
    [BRANDING_COLS.key]: '__feature_flags__',
    [BRANDING_COLS.title]: 'Visibilité des modules Hub Global (Direction)',
    [BRANDING_COLS.description]: { text: JSON.stringify(flags) },
  };

  if (itemId) {
    const mut = `mutation ($itemId: ID!, $vals: JSON!) {
      change_multiple_column_values(board_id: ${BOARD_BRANDING_ID}, item_id: $itemId, column_values: $vals) {
        id
      }
    }`;
    const res: any = await monday.api(mut, {
      variables: { itemId, vals: JSON.stringify(colObj) },
    });
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e.message).join(' | '));
    }
  } else {
    const mut = `mutation ($name: String!, $vals: JSON!) {
      create_item(board_id: ${BOARD_BRANDING_ID}, item_name: $name, column_values: $vals) {
        id
      }
    }`;
    const res: any = await monday.api(mut, {
      variables: { name: 'Visibilité modules Hub Global', vals: JSON.stringify(colObj) },
    });
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e.message).join(' | '));
    }
    itemId = String(res?.data?.create_item?.id || '');
  }

  return {
    itemId,
    key: '__feature_flags__',
    featureFlags: flags,
  };
}

export async function resetBrandingSlot(
  monday: any,
  existingMap: BrandingMap,
  key: BrandingSlotKey
): Promise<void> {
  const itemId = existingMap[key]?.itemId;
  if (!itemId) return;
  const mut = `mutation ($itemId: ID!) {
    archive_item(item_id: $itemId) { id }
  }`;
  await monday.api(mut, { variables: { itemId } });
}
