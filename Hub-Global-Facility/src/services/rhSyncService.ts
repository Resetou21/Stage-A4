const BOARD_BIRTHDAYS_ID = 5108873404;

const BIRTHDAY_COLS = {
  mmdd: 'text_mm9kr257',
  displayFr: 'text_mm9kh8sh',
  status: 'color_mm9kat4',
} as const;

export const BOARD_SALARIES_ID = 5108574616;

export const SALARIES_COLS = {
  telephone: 'text_mm9esavp',
  langue: 'color_mm9enz2j',
  secteur: 'color_mm9essp0',
  chantier: 'text_mm9efgtq',
  statut: 'color_mm9ea1d9',
  derniereMaj: 'date_mm9ekt1k',
} as const;

export interface RhSyncInputEmployee {
  nom: string;
  dob?: string; // YYYY-MM-DD (ou vide)
  isActive: boolean;
}

export interface ConsolidatedRhEmployee {
  key: string;
  nom: string;
  isActive: boolean;
  mmdd: string; // "MM-DD" (sans année — RGPD)
  displayFr: string; // "DD/MM" (sans année — RGPD)
}

export interface RhCascadeSyncResult {
  salariesCreated: number;
  salariesExited: number;
  salariesReactivated: number;
  birthdaysCreated: number;
  birthdaysUpdated: number;
  birthdaysExited: number;
  warnings: string[];
}

/**
 * Clé de correspondance tolérante à l'ordre "NOM Prénom" vs "Prénom NOM", aux accents et tirets.
 * Évite tout doublon entre les exports Silae/BDESE et les fiches saisies manuellement.
 */
export function normalizeEmployeeNameKey(name: string): string {
  const tokens = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .sort();
  return tokens.join(' ');
}

/**
 * Extrait uniquement le jour et le mois (RGPD : jamais l'année de naissance).
 * Accepte YYYY-MM-DD ou DD/MM/YYYY ou DD/MM.
 */
export function extractBirthdayFromDob(raw?: string): { mmdd: string; displayFr: string } {
  const s = String(raw || '').trim();
  if (!s) return { mmdd: '', displayFr: '' };

  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const mm = Number(iso[2]);
    const dd = Number(iso[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const mStr = String(mm).padStart(2, '0');
      const dStr = String(dd).padStart(2, '0');
      return { mmdd: `${mStr}-${dStr}`, displayFr: `${dStr}/${mStr}` };
    }
  }

  const fr = s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?$/);
  if (fr) {
    const dd = Number(fr[1]);
    const mm = Number(fr[2]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const mStr = String(mm).padStart(2, '0');
      const dStr = String(dd).padStart(2, '0');
      return { mmdd: `${mStr}-${dStr}`, displayFr: `${dStr}/${mStr}` };
    }
  }

  return { mmdd: '', displayFr: '' };
}

/**
 * Consolide les lignes d'un export Silae/BDESE par salarié unique :
 * si un même salarié a eu 2 contrats dans l'année (ex. CDD terminé + CDI actif),
 * il reste bien "En poste" tant qu'au moins une ligne est active.
 */
export function consolidateEmployeesForRhSync(
  rows: RhSyncInputEmployee[]
): ConsolidatedRhEmployee[] {
  const map = new Map<string, ConsolidatedRhEmployee>();
  for (const r of rows) {
    const nom = String(r.nom || '').trim();
    const key = normalizeEmployeeNameKey(nom);
    if (!key) continue;
    const bday = extractBirthdayFromDob(r.dob);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        nom,
        isActive: Boolean(r.isActive),
        mmdd: bday.mmdd,
        displayFr: bday.displayFr,
      });
    } else {
      if (r.isActive) existing.isActive = true;
      if (!existing.mmdd && bday.mmdd) {
        existing.mmdd = bday.mmdd;
        existing.displayFr = bday.displayFr;
      }
    }
  }
  return Array.from(map.values());
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

async function fetchAllBoardItems(
  monday: any,
  boardId: number,
  colIds: string[]
): Promise<Array<{ id: string; name: string; cols: Record<string, string> }>> {
  const items: Array<{ id: string; name: string; cols: Record<string, string> }> = [];
  let cursor: string | null = null;
  let guard = 0;

  while (guard < 8) {
    guard++;
    const query = cursor
      ? `query ($cursor: String!) {
          next_items_page(cursor: $cursor, limit: 250) {
            cursor
            items {
              id
              name
              state
              column_values(ids: ${JSON.stringify(colIds)}) { id text }
            }
          }
        }`
      : `query {
          boards(ids: [${boardId}]) {
            items_page(limit: 250) {
              cursor
              items {
                id
                name
                state
                column_values(ids: ${JSON.stringify(colIds)}) { id text }
              }
            }
          }
        }`;

    const res: any = await monday.api(query, cursor ? { variables: { cursor } } : undefined);
    const page = cursor ? res?.data?.next_items_page : res?.data?.boards?.[0]?.items_page;
    const batch: any[] = page?.items || [];
    for (const it of batch) {
      if (it.state && it.state !== 'active') continue;
      const cols: Record<string, string> = {};
      (it.column_values || []).forEach((cv: any) => {
        if (cv?.id) cols[cv.id] = String(cv.text || '').trim();
      });
      items.push({ id: String(it.id), name: String(it.name || '').trim(), cols });
    }
    cursor = page?.cursor || null;
    if (!cursor || batch.length === 0) break;
  }

  return items;
}

function invalidateRhAndBirthdayCaches() {
  try {
    sessionStorage.removeItem('facility_salaries_hub_v1');
    localStorage.removeItem('facility_birthdays_v1');
  } catch {
    // ignore
  }
}

/**
 * Synchronisation en cascade RGPD depuis un import BDESE (Tableau des salariés.xlsx) :
 * 1) 👥 Liste des Salariés (5108574616) : ajoute les nouveaux actifs + bascule les sortants, SANS JAMAIS écraser téléphone/langue/secteur/chantier.
 * 2) 🎂 Anniversaires Salariés (5108873404) : extrait uniquement JJ/MM (sans année) + statut En poste / Sorti.
 */
export async function syncEmployeesToRhAndBirthdays(
  monday: any,
  rawEmployees: RhSyncInputEmployee[],
  onProgress?: (msg: string) => void
): Promise<RhCascadeSyncResult> {
  const result: RhCascadeSyncResult = {
    salariesCreated: 0,
    salariesExited: 0,
    salariesReactivated: 0,
    birthdaysCreated: 0,
    birthdaysUpdated: 0,
    birthdaysExited: 0,
    warnings: [],
  };

  const consolidated = consolidateEmployeesForRhSync(rawEmployees);
  if (consolidated.length === 0) return result;
  const todayIso = getTodayIso();

  // 1. Synchronisation 👥 Liste des Salariés (5108574616)
  try {
    onProgress?.(`Synchronisation Annuaire Salariés (${consolidated.length} fiches)…`);
    const existingSalaries = await fetchAllBoardItems(monday, BOARD_SALARIES_ID, [
      SALARIES_COLS.statut,
    ]);
    const byKey = new Map<string, { id: string; statut: string }>();
    existingSalaries.forEach((it) => {
      const k = normalizeEmployeeNameKey(it.name);
      if (k && !byKey.has(k)) {
        byKey.set(k, { id: it.id, statut: (it.cols[SALARIES_COLS.statut] || '').toLowerCase() });
      }
    });

    const ops: Array<() => Promise<void>> = [];
    for (const emp of consolidated) {
      const existing = byKey.get(emp.key);
      if (!existing) {
        if (!emp.isActive) continue; // Ne pas polluer l'annuaire actif avec d'anciens sortants jamais inscrits
        ops.push(async () => {
          const cols = {
            [SALARIES_COLS.langue]: { label: 'Français' },
            [SALARIES_COLS.statut]: { label: 'En poste' },
            [SALARIES_COLS.derniereMaj]: { date: todayIso },
          };
          const res: any = await monday.api(
            `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
              create_item(board_id: $boardId, group_id: "topics", item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
            }`,
            {
              variables: {
                boardId: String(BOARD_SALARIES_ID),
                name: emp.nom.slice(0, 240),
                cols: JSON.stringify(cols),
              },
            }
          );
          if (!res?.errors?.length) result.salariesCreated++;
        });
      } else {
        const isCurrentlySorti = existing.statut.includes('sorti');
        if (!emp.isActive && !isCurrentlySorti) {
          ops.push(async () => {
            const cols = {
              [SALARIES_COLS.statut]: { label: 'Sorti' },
              [SALARIES_COLS.derniereMaj]: { date: todayIso },
            };
            const res: any = await monday.api(
              `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
                change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols, create_labels_if_missing: true) { id }
              }`,
              {
                variables: {
                  boardId: String(BOARD_SALARIES_ID),
                  itemId: existing.id,
                  cols: JSON.stringify(cols),
                },
              }
            );
            if (!res?.errors?.length) result.salariesExited++;
          });
        } else if (emp.isActive && isCurrentlySorti) {
          ops.push(async () => {
            const cols = {
              [SALARIES_COLS.statut]: { label: 'En poste' },
              [SALARIES_COLS.derniereMaj]: { date: todayIso },
            };
            const res: any = await monday.api(
              `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
                change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols, create_labels_if_missing: true) { id }
              }`,
              {
                variables: {
                  boardId: String(BOARD_SALARIES_ID),
                  itemId: existing.id,
                  cols: JSON.stringify(cols),
                },
              }
            );
            if (!res?.errors?.length) result.salariesReactivated++;
          });
        }
      }
    }

    for (let i = 0; i < ops.length; i += 6) {
      await Promise.all(ops.slice(i, i + 6).map((fn) => fn()));
    }
  } catch (err: any) {
    result.warnings.push(`Annuaire Salariés : ${err?.message || 'droits insuffisants'}`);
  }

  // 2. Synchronisation 🎂 Anniversaires Salariés (5108873404 — JJ/MM uniquement, sans année)
  try {
    onProgress?.('Synchronisation Anniversaires Salariés (RGPD sans année)…');
    const existingBirthdays = await fetchAllBoardItems(monday, BOARD_BIRTHDAYS_ID, [
      BIRTHDAY_COLS.mmdd,
      BIRTHDAY_COLS.displayFr,
      BIRTHDAY_COLS.status,
    ]);
    const bByKey = new Map<string, { id: string; mmdd: string; statut: string }>();
    existingBirthdays.forEach((it) => {
      const k = normalizeEmployeeNameKey(it.name);
      if (k && !bByKey.has(k)) {
        bByKey.set(k, {
          id: it.id,
          mmdd: it.cols[BIRTHDAY_COLS.mmdd] || '',
          statut: (it.cols[BIRTHDAY_COLS.status] || '').toLowerCase(),
        });
      }
    });

    const bOps: Array<() => Promise<void>> = [];
    for (const emp of consolidated) {
      const existing = bByKey.get(emp.key);
      if (!existing) {
        if (!emp.isActive || !emp.mmdd) continue;
        bOps.push(async () => {
          const cols = {
            [BIRTHDAY_COLS.mmdd]: emp.mmdd,
            [BIRTHDAY_COLS.displayFr]: emp.displayFr,
            [BIRTHDAY_COLS.status]: { label: 'En poste' },
          };
          const res: any = await monday.api(
            `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
              create_item(board_id: $boardId, group_id: "topics", item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
            }`,
            {
              variables: {
                boardId: String(BOARD_BIRTHDAYS_ID),
                name: emp.nom.slice(0, 240),
                cols: JSON.stringify(cols),
              },
            }
          );
          if (!res?.errors?.length) result.birthdaysCreated++;
        });
      } else {
        const isCurrentlySorti = existing.statut.includes('sorti') || existing.statut.includes('inactif');
        const needsDateUpdate = Boolean(emp.mmdd && emp.mmdd !== existing.mmdd);
        const needsExit = !emp.isActive && !isCurrentlySorti;
        const needsReactivate = emp.isActive && isCurrentlySorti;
        if (needsDateUpdate || needsExit || needsReactivate) {
          bOps.push(async () => {
            const cols: Record<string, any> = {};
            if (needsDateUpdate) {
              cols[BIRTHDAY_COLS.mmdd] = emp.mmdd;
              cols[BIRTHDAY_COLS.displayFr] = emp.displayFr;
            }
            if (needsExit) cols[BIRTHDAY_COLS.status] = { label: 'Sorti' };
            else if (needsReactivate) cols[BIRTHDAY_COLS.status] = { label: 'En poste' };

            const res: any = await monday.api(
              `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
                change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols, create_labels_if_missing: true) { id }
              }`,
              {
                variables: {
                  boardId: String(BOARD_BIRTHDAYS_ID),
                  itemId: existing.id,
                  cols: JSON.stringify(cols),
                },
              }
            );
            if (!res?.errors?.length) {
              if (needsExit) result.birthdaysExited++;
              else result.birthdaysUpdated++;
            }
          });
        }
      }
    }

    for (let i = 0; i < bOps.length; i += 6) {
      await Promise.all(bOps.slice(i, i + 6).map((fn) => fn()));
    }
  } catch (err: any) {
    result.warnings.push(`Anniversaires : ${err?.message || 'droits insuffisants'}`);
  }

  invalidateRhAndBirthdayCaches();
  return result;
}

/**
 * Ajout au fil de l'eau (hebdomadaire) depuis l'Annuaire Salariés :
 * crée le salarié dans 👥 Liste des Salariés ET synchronise automatiquement son anniversaire (JJ/MM) si renseigné.
 */
export async function createSingleEmployeeWithBirthday(
  monday: any,
  input: {
    name: string;
    telephone?: string;
    langue?: string;
    secteur?: string;
    chantier?: string;
    birthdayInput?: string; // DD/MM ou YYYY-MM-DD (sans jamais stocker l'année)
  }
): Promise<{ salaryId: string; birthdaySynced: boolean }> {
  const cleanName = input.name.trim().slice(0, 240);
  if (!cleanName) throw new Error('Le nom du salarié est obligatoire.');

  const cols: Record<string, any> = {
    [SALARIES_COLS.langue]: { label: input.langue || 'Français' },
    [SALARIES_COLS.statut]: { label: 'En poste' },
    [SALARIES_COLS.derniereMaj]: { date: getTodayIso() },
  };
  if (input.telephone?.trim()) cols[SALARIES_COLS.telephone] = input.telephone.trim().slice(0, 60);
  if (input.secteur?.trim()) cols[SALARIES_COLS.secteur] = { label: input.secteur.trim() };
  if (input.chantier?.trim()) cols[SALARIES_COLS.chantier] = input.chantier.trim().slice(0, 180);

  const res: any = await monday.api(
    `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
      create_item(board_id: $boardId, group_id: "topics", item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
    }`,
    {
      variables: {
        boardId: String(BOARD_SALARIES_ID),
        name: cleanName,
        cols: JSON.stringify(cols),
      },
    }
  );
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de créer le salarié sur Monday.');
  }
  const salaryId = String(res?.data?.create_item?.id || '');

  let birthdaySynced = false;
  const bday = extractBirthdayFromDob(input.birthdayInput);
  if (bday.mmdd) {
    try {
      const existingBirthdays = await fetchAllBoardItems(monday, BOARD_BIRTHDAYS_ID, [BIRTHDAY_COLS.mmdd]);
      const key = normalizeEmployeeNameKey(cleanName);
      const match = existingBirthdays.find((it) => normalizeEmployeeNameKey(it.name) === key);
      const bCols = {
        [BIRTHDAY_COLS.mmdd]: bday.mmdd,
        [BIRTHDAY_COLS.displayFr]: bday.displayFr,
        [BIRTHDAY_COLS.status]: { label: 'En poste' },
      };
      if (match) {
        await monday.api(
          `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
            change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols, create_labels_if_missing: true) { id }
          }`,
          {
            variables: {
              boardId: String(BOARD_BIRTHDAYS_ID),
              itemId: match.id,
              cols: JSON.stringify(bCols),
            },
          }
        );
      } else {
        await monday.api(
          `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
            create_item(board_id: $boardId, group_id: "topics", item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
          }`,
          {
            variables: {
              boardId: String(BOARD_BIRTHDAYS_ID),
              name: cleanName,
              cols: JSON.stringify(bCols),
            },
          }
        );
      }
      birthdaySynced = true;
    } catch {
      // non bloquant si l'utilisateur n'a pas les droits sur le tableau Anniversaires
    }
  }

  invalidateRhAndBirthdayCaches();
  return { salaryId, birthdaySynced };
}

/**
 * Bascule au fil de l'eau (En poste <-> Sorti) sur 👥 Liste des Salariés
 * ET répercute immédiatement le même statut dans 🎂 Anniversaires Salariés.
 */
export async function toggleEmployeeStatusWithBirthday(
  monday: any,
  salaryItemId: string,
  employeeName: string,
  nextActive: boolean
): Promise<{ birthdaySynced: boolean }> {
  const nextLabel = nextActive ? 'En poste' : 'Sorti';
  const res: any = await monday.api(
    `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols, create_labels_if_missing: true) { id }
    }`,
    {
      variables: {
        boardId: String(BOARD_SALARIES_ID),
        itemId: String(salaryItemId),
        cols: JSON.stringify({
          [SALARIES_COLS.statut]: { label: nextLabel },
          [SALARIES_COLS.derniereMaj]: { date: getTodayIso() },
        }),
      },
    }
  );
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de mettre à jour le statut RH.');
  }

  let birthdaySynced = false;
  try {
    const existingBirthdays = await fetchAllBoardItems(monday, BOARD_BIRTHDAYS_ID, [BIRTHDAY_COLS.status]);
    const key = normalizeEmployeeNameKey(employeeName);
    const match = existingBirthdays.find((it) => normalizeEmployeeNameKey(it.name) === key);
    if (match) {
      await monday.api(
        `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
          change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols, create_labels_if_missing: true) { id }
        }`,
        {
          variables: {
            boardId: String(BOARD_BIRTHDAYS_ID),
            itemId: match.id,
            cols: JSON.stringify({ [BIRTHDAY_COLS.status]: { label: nextLabel } }),
          },
        }
      );
      birthdaySynced = true;
    }
  } catch {
    // non bloquant
  }

  invalidateRhAndBirthdayCaches();
  return { birthdaySynced };
}
