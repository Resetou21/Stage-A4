export interface ChantierCommercial {
  id: string;
  name: string;
  groupId: string;
  groupTitle: string;
  codeChantier: string;
  animateur: string;
  ville: string;
  provenance: string;
  activite: string;
  caAnnuel: string;
  heuresMois: number;
  dateDebut: string;
  dateFin: string;
  raisonArret: string;
  sensible: boolean;
  hasHygiene: boolean;
  hygieneProducts: string[];
  qualite: string;
}

export interface RelanceDevisItem {
  id: string;
  name: string;
  groupTitle: string;
  etat: string;
  provenance: string;
  type: string;
  vrp: string;
  activite: string;
  caAnnuel: number;
  date: string;
  codeChantier: string;
  ville: string;
  isSigned: boolean;
}

export interface CommercialDataset {
  items: ChantierCommercial[];
  relances: RelanceDevisItem[];
  syncTime: string;
  ts: number;
}

export const BOARD_CHANTIERS_ID = 1976599627;
export const BOARD_RELANCE_ID = 5093424499;
const CACHE_KEY = 'facility_commercial_hub_v6';
const CACHE_TTL_MS = 15 * 60 * 1000;

export const cleanChantierName = (name: string): string =>
  name.replace(/🆕/g, '').replace(/\s+/g, ' ').trim();

export const normalizeChantierKey = (name: string): string =>
  cleanChantierName(name).toUpperCase();

/**
 * Un chantier est considéré « NEW » si sa date de démarrage (« ➕ chantiers »)
 * est dans les 3 derniers mois calendaires (ou à venir prochainement).
 */
export const isChantierNewUnder3Months = (isoDate: string): boolean => {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return false;
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const now = new Date();
  const cutoff = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
  return start.getTime() >= cutoff.getTime();
};

/**
 * Détecte les chantiers actifs (« Liste des chantiers en cours ») qui ont encore
 * l'emoji « 🆕 » dans leur nom Monday alors que leur date de démarrage dépasse 3 mois.
 */
export const isExpiredNewBadgeChantier = (c: ChantierCommercial): boolean => {
  if (c.groupId !== 'topics') return false;
  if (!c.name.includes('🆕')) return false;
  if (!c.dateDebut || !/^\d{4}-\d{2}-\d{2}/.test(c.dateDebut)) return false;
  return !isChantierNewUnder3Months(c.dateDebut);
};

const isSameChantierEntry = (a: ChantierCommercial, b: ChantierCommercial): boolean => {
  const ka = normalizeChantierKey(a.name);
  const kb = normalizeChantierKey(b.name);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  // Cas renommés légèrement après copie auto (ex: « 🆕 SERBA » vs « SERBA NOUVEAU CHANTIER » même date)
  if (a.dateDebut && b.dateDebut && a.dateDebut === b.dateDebut) {
    if (ka.startsWith(kb) || kb.startsWith(ka)) return true;
  }
  return false;
};

/**
 * Source de vérité unique et dédupliquée pour les Nouveaux Chantiers (Gains) :
 * - Priorité aux groupes dédiés « Liste des nouveaux chantiers » (group_mkx4kd8x)
 *   et « 📜Archives nouveaux chantiers » (group_mkztb435) créés par l'automatisation Monday.
 * - Complète avec les chantiers de « topics » ayant une date ➕ chantiers non encore présents
 *   dans ces 2 groupes (ex: début 2025 avant l'automatisation), sans JAMAIS compter en double.
 */
export const getUniqueNewChantiers = (items: ChantierCommercial[]): ChantierCommercial[] => {
  const dedicated = items.filter(
    (c) => (c.groupId === 'group_mkx4kd8x' || c.groupId === 'group_mkztb435') && Boolean(c.dateDebut)
  );
  const result: ChantierCommercial[] = [];

  for (const c of dedicated) {
    if (!result.some((existing) => isSameChantierEntry(existing, c) && existing.dateDebut === c.dateDebut)) {
      result.push(c);
    }
  }

  for (const c of items) {
    if (c.groupId !== 'topics' || !c.dateDebut) continue;
    const alreadyInDedicated = result.some(
      (existing) => isSameChantierEntry(existing, c) && existing.dateDebut.slice(0, 4) === c.dateDebut.slice(0, 4)
    );
    if (!alreadyInDedicated) {
      result.push(c);
    }
  }

  return result;
};

/**
 * Source de vérité unique et dédupliquée pour les Chantiers Perdus (Pertes) :
 * - Regroupe « Liste des chantiers perdus » (group_mkx4z7nh) et « 📜Archives chantiers perdus » (group_mkzbvaee).
 * - Déduplique les doublons éventuels entre les 2 groupes (ex: OUEST BOISSON, CARREFOUR CITY)
 *   en conservant la fiche la plus complète (dateFin + raisonArret + animateur).
 */
export const getUniqueLostChantiers = (items: ChantierCommercial[]): ChantierCommercial[] => {
  const lostRaw = items.filter(
    (c) => c.groupId === 'group_mkx4z7nh' || c.groupId === 'group_mkzbvaee'
  );

  const scoreItem = (c: ChantierCommercial): number =>
    (c.dateFin ? 4 : 0) +
    (c.raisonArret ? 2 : 0) +
    (c.animateur ? 1 : 0) +
    (c.groupId === 'group_mkx4z7nh' ? 1 : 0);

  const byKey = new Map<string, ChantierCommercial>();

  for (const c of lostRaw) {
    const key = normalizeChantierKey(c.name);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, c);
      continue;
    }
    const primary = scoreItem(c) >= scoreItem(existing) ? c : existing;
    const secondary = primary === c ? existing : c;
    byKey.set(key, {
      ...primary,
      dateFin: primary.dateFin || secondary.dateFin,
      dateDebut: primary.dateDebut || secondary.dateDebut,
      raisonArret: primary.raisonArret || secondary.raisonArret,
      animateur: primary.animateur || secondary.animateur,
      caAnnuel: primary.caAnnuel || secondary.caAnnuel,
      activite: primary.activite || secondary.activite,
      ville: primary.ville || secondary.ville,
      provenance: primary.provenance || secondary.provenance,
    });
  }

  return Array.from(byKey.values());
};

export const removeNewBadgeFromChantier = async (
  monday: any,
  itemId: string,
  currentName: string
): Promise<string> => {
  const cleaned = cleanChantierName(currentName);
  if (!cleaned || cleaned === currentName) return cleaned;

  const mutation = `mutation ($boardId: ID!, $itemId: ID!, $val: String!) {
    change_simple_column_value(board_id: $boardId, item_id: $itemId, column_id: "name", value: $val) {
      id
      name
    }
  }`;

  const res: any = await monday.api(mutation, {
    variables: {
      boardId: String(BOARD_CHANTIERS_ID),
      itemId: String(itemId),
      val: cleaned,
    },
  });

  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Erreur lors du renommage sur Monday.');
  }

  // Met à jour le cache mémoire + localStorage immédiatement
  if (memoryCache) {
    memoryCache = {
      ...memoryCache,
      items: memoryCache.items.map((it) => (it.id === itemId ? { ...it, name: cleaned } : it)),
    };
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(memoryCache));
    } catch {
      // ignore
    }
  }

  return cleaned;
};

const HYGIENE_PRODUCT_COLS: Array<{ id: string; label: string }> = [
  { id: 'numeric_mkzcp7r1', label: 'PH 300M' },
  { id: 'numeric_mm85smk7', label: 'PH 60M' },
  { id: 'numeric_mm85hx5m', label: 'PH 22M' },
  { id: 'numeric_mkzc1y', label: 'EM Autocut' },
  { id: 'numeric_mm851r2n', label: 'EM Feuille à feuille' },
  { id: 'numeric_mm855j7j', label: 'EM Bobine textile' },
  { id: 'numeric_mm8578a2', label: 'EM Rouleaux 160m' },
  { id: 'numeric_mm85gr4v', label: 'Savon 400ml' },
  { id: 'numeric_mkzcmbbh', label: 'Savon Mousse 1L' },
  { id: 'numeric_mm85rx90', label: 'Savon Atelier 2L' },
  { id: 'numeric_mm85bzxd', label: 'Savon Klint 2L' },
  { id: 'numeric_mm85ym8r', label: 'Savon 4L' },
  { id: 'numeric_mm85h9x', label: 'Savon Ecolab 5L' },
  { id: 'numeric_mm85p1mz', label: 'Recharge parfum' },
  { id: 'numeric_mm853ahs', label: 'Grilles urinoir' },
  { id: 'numeric_mm85qp87', label: 'Hygiène féminine' },
];

// Requête légère (id + text uniquement, sans les blobs JSON `value` -> 3x plus rapide)
const COMMERCIAL_COL_IDS = [
  'text_mm2kscgb',     // Code Chantier
  'color_mkrbk3jy',    // ANIMATEUR
  'color_mkrb1yqe',    // VILLE
  'color_mm0y5esk',    // Provenance
  'color_mm0v1k6a',    // Activité
  'dropdown_mkx4e64m', // Activité principale
  'color_mkx443a0',    // 💶CA annuel
  'numeric_mkxwwma1',  // H par mois
  'date_mkx4mzcy',     // ➕ chantiers
  'date_mkx4kna3',     // ➖ chantiers
  'dropdown_mkx4bmvr', // Raison arrêt
  'boolean_mm0v3fg',   // Sensible ?
  'color_mm8chjrx',    // 🅰️élément d'Hygienne ?
  'color_mkzcs998',    // 🧻Fournisseur
  'color_mkzyheka',    // 🅰️Résultat dernier contrôle
  ...HYGIENE_PRODUCT_COLS.map((c) => c.id),
];

let memoryCache: CommercialDataset | null = null;
let inflightPromise: Promise<CommercialDataset> | null = null;

export const getCachedCommercialData = (): CommercialDataset | null => {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.items) && parsed.items.length > 0 && Array.isArray(parsed?.relances)) {
        memoryCache = {
          items: parsed.items,
          relances: parsed.relances,
          syncTime: parsed.syncTime || '',
          ts: parsed.ts || 0,
        };
        return memoryCache;
      }
    }
  } catch {
    // ignore
  }
  return null;
};

export const isCommercialCacheFresh = (data: CommercialDataset | null): boolean => {
  if (!data || !data.ts) return false;
  return Date.now() - data.ts < CACHE_TTL_MS;
};

const parseCheckboxText = (txt: string): boolean => {
  const t = txt.trim().toLowerCase();
  return t === 'v' || t === 'true' || t === 'oui' || t === '1';
};

export const fetchCommercialDataset = async (
  monday: any,
  force = false
): Promise<CommercialDataset> => {
  const cached = getCachedCommercialData();
  if (!force && cached && isCommercialCacheFresh(cached)) {
    return cached;
  }

  // Mutualise les requêtes simultanées (ex: prefetch accueil + clic utilisateur)
  if (!force && inflightPromise) {
    return inflightPromise;
  }

  const run = (async (): Promise<CommercialDataset> => {
    const fetchChantiers = async (): Promise<any[]> => {
      const colIdsStr = COMMERCIAL_COL_IDS.map((id) => `"${id}"`).join(', ');
      let cursor: string | null = null;
      const allRaw: any[] = [];
      let pages = 0;

      do {
        pages++;
        const query = cursor
          ? `query ($c: String!) {
              next_items_page(limit: 500, cursor: $c) {
                cursor
                items {
                  id
                  name
                  group { id title }
                  column_values(ids: [${colIdsStr}]) { id text }
                }
              }
            }`
          : `query {
              boards(ids: [${BOARD_CHANTIERS_ID}]) {
                items_page(limit: 500) {
                  cursor
                  items {
                    id
                    name
                    group { id title }
                    column_values(ids: [${colIdsStr}]) { id text }
                  }
                }
              }
            }`;

        const res: any = cursor
          ? await monday.api(query, { variables: { c: cursor } })
          : await monday.api(query);

        const page = cursor ? res?.data?.next_items_page : res?.data?.boards?.[0]?.items_page;
        if (page?.items?.length) {
          allRaw.push(...page.items);
        }
        cursor = page?.cursor || null;
      } while (cursor && pages < 10);

      return allRaw;
    };

    const fetchRelances = async (): Promise<RelanceDevisItem[]> => {
      try {
        const relCols = [
          'color_mm14trnz', // Etat
          'color_mm14a45m', // Provenance
          'color_mm14sr82', // Type
          'color_mm14vhcd', // VRP
          'color_mm145rws', // Activité
          'numeric_mm161x56', // CA annuel
          'date_mm14cdg2', // Date
          'text_mm3jhm16', // Code chantier
          'text_mm14bt8p', // Ville chantier
        ];
        const relColsStr = relCols.map((id) => `"${id}"`).join(', ');
        let cursor: string | null = null;
        const rawRel: any[] = [];
        let pages = 0;

        do {
          pages++;
          const query = cursor
            ? `query ($c: String!) {
                next_items_page(limit: 500, cursor: $c) {
                  cursor
                  items {
                    id
                    name
                    group { title }
                    column_values(ids: [${relColsStr}]) { id text }
                  }
                }
              }`
            : `query {
                boards(ids: [${BOARD_RELANCE_ID}]) {
                  items_page(limit: 500) {
                    cursor
                    items {
                      id
                      name
                      group { title }
                      column_values(ids: [${relColsStr}]) { id text }
                    }
                  }
                }
              }`;
          const res: any = cursor
            ? await monday.api(query, { variables: { c: cursor } })
            : await monday.api(query);
          const page = cursor ? res?.data?.next_items_page : res?.data?.boards?.[0]?.items_page;
          if (page?.items?.length) rawRel.push(...page.items);
          cursor = page?.cursor || null;
        } while (cursor && pages < 6);

        return rawRel.map((it) => {
          const byId = new Map<string, string>();
          (it.column_values || []).forEach((cv: any) => {
            if (cv?.id) byId.set(cv.id, String(cv.text || '').trim());
          });
          const g = (id: string) => byId.get(id) || '';
          const etat = g('color_mm14trnz');
          const etatUp = etat.toUpperCase();
          const caNum = parseFloat(g('numeric_mm161x56').replace(',', '.'));
          return {
            id: String(it.id),
            name: String(it.name || '').trim(),
            groupTitle: String(it.group?.title || ''),
            etat,
            provenance: g('color_mm14a45m'),
            type: g('color_mm14sr82'),
            vrp: g('color_mm14vhcd'),
            activite: g('color_mm145rws'),
            caAnnuel: Number.isFinite(caNum) ? caNum : 0,
            date: g('date_mm14cdg2'),
            codeChantier: g('text_mm3jhm16'),
            ville: g('text_mm14bt8p'),
            isSigned: etatUp === 'VALIDE' || etatUp === 'VALIDÉ' || etatUp === 'CONTRAT',
          };
        });
      } catch (err) {
        console.warn('[CommercialService] Tableau Relance indisponible:', err);
        return [];
      }
    };

    const [allRaw, relances] = await Promise.all([fetchChantiers(), fetchRelances()]);

    const mapped: ChantierCommercial[] = allRaw.map((it) => {
      const byId = new Map<string, string>();
      (it.column_values || []).forEach((cv: any) => {
        if (cv?.id) byId.set(cv.id, String(cv.text || '').trim());
      });
      const getTxt = (id: string) => byId.get(id) || '';
      const hoursRaw = parseFloat(getTxt('numeric_mkxwwma1').replace(',', '.'));
      const hygieneProducts: string[] = [];
      for (const col of HYGIENE_PRODUCT_COLS) {
        const val = parseFloat(getTxt(col.id).replace(',', '.'));
        if (Number.isFinite(val) && val > 0) {
          hygieneProducts.push(`${col.label} (${val})`);
        }
      }
      // Match exact 100 % avec Inventaires Consommables : au moins 1 quantité produit 🧻 > 0
      const hasHygiene = hygieneProducts.length > 0;

      return {
        id: String(it.id),
        name: String(it.name || '').trim(),
        groupId: String(it.group?.id || ''),
        groupTitle: String(it.group?.title || ''),
        codeChantier: getTxt('text_mm2kscgb'),
        animateur: getTxt('color_mkrbk3jy'),
        ville: getTxt('color_mkrb1yqe'),
        provenance: getTxt('color_mm0y5esk'),
        activite: getTxt('color_mm0v1k6a'),
        caAnnuel: getTxt('color_mkx443a0'),
        heuresMois: Number.isFinite(hoursRaw) ? hoursRaw : 0,
        dateDebut: getTxt('date_mkx4mzcy'),
        dateFin: getTxt('date_mkx4kna3'),
        raisonArret: getTxt('dropdown_mkx4bmvr'),
        sensible: parseCheckboxText(getTxt('boolean_mm0v3fg')),
        hasHygiene,
        hygieneProducts,
        qualite: getTxt('color_mkzyheka'),
      };
    });

    // Enrichit les copies créées par automatisation (Nouveaux / Perdus / Archives)
    // avec les champs renseignés ensuite sur la fiche principale (« Liste des chantiers en cours »)
    const topicsByKey = new Map<string, ChantierCommercial>();
    for (const item of mapped) {
      if (item.groupId === 'topics') {
        const key = normalizeChantierKey(item.name);
        if (key && !topicsByKey.has(key)) {
          topicsByKey.set(key, item);
        }
      }
    }

    const enriched: ChantierCommercial[] = mapped.map((item) => {
      if (item.groupId === 'topics') return item;
      const key = normalizeChantierKey(item.name);
      let twin = topicsByKey.get(key);
      if (!twin && item.dateDebut) {
        for (const cand of topicsByKey.values()) {
          if (cand.dateDebut === item.dateDebut) {
            const ck = normalizeChantierKey(cand.name);
            if (ck.startsWith(key) || key.startsWith(ck)) {
              twin = cand;
              break;
            }
          }
        }
      }
      if (!twin) return item;
      return {
        ...item,
        codeChantier: item.codeChantier || twin.codeChantier,
        animateur: item.animateur || twin.animateur,
        ville: item.ville || twin.ville,
        provenance: item.provenance || twin.provenance,
        activite: item.activite || twin.activite,
        caAnnuel: item.caAnnuel || twin.caAnnuel,
      };
    });

    const dataset: CommercialDataset = {
      items: enriched,
      relances,
      syncTime: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      ts: Date.now(),
    };

    memoryCache = dataset;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(dataset));
    } catch {
      // ignore quota error
    }
    return dataset;
  })();

  inflightPromise = run;
  try {
    return await run;
  } finally {
    if (inflightPromise === run) {
      inflightPromise = null;
    }
  }
};

export const prefetchCommercialData = (monday: any) => {
  const cached = getCachedCommercialData();
  if (cached && isCommercialCacheFresh(cached)) return;
  void fetchCommercialDataset(monday, false).catch(() => {
    // silencieux en arrière-plan
  });
};
