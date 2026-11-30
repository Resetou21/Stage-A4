export const BOARD_BIRTHDAYS_ID = 5108873404;

export const BIRTHDAY_COLS = {
  mmdd: 'text_mm9kr257',
  displayFr: 'text_mm9kh8sh',
  status: 'color_mm9kat4',
} as const;

export interface BirthdayPerson {
  id: string;
  name: string;
  mmdd: string; // "MM-DD"
  displayFr: string; // "DD/MM"
  active: boolean;
}

const BIRTHDAY_CACHE_KEY = 'facility_birthdays_v1';

export function readCachedBirthdays(): BirthdayPerson[] {
  try {
    const raw = localStorage.getItem(BIRTHDAY_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.ts && Date.now() - parsed.ts < 60 * 60 * 1000 && Array.isArray(parsed.data)) {
        return parsed.data as BirthdayPerson[];
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export async function fetchBirthdays(monday: any, force = false): Promise<BirthdayPerson[]> {
  if (!force) {
    const cached = readCachedBirthdays();
    if (cached.length > 0) return cached;
  }

  const q = `query {
    boards(ids: [${BOARD_BIRTHDAYS_ID}]) {
      items_page(limit: 500) {
        items {
          id
          name
          state
          column_values(ids: ["${BIRTHDAY_COLS.mmdd}", "${BIRTHDAY_COLS.displayFr}", "${BIRTHDAY_COLS.status}"]) {
            id
            text
          }
        }
      }
    }
  }`;

  const res: any = await monday.api(q);
  const rawItems: any[] = res?.data?.boards?.[0]?.items_page?.items || [];

  const list: BirthdayPerson[] = rawItems
    .filter((it) => !it.state || it.state === 'active')
    .map((it) => {
      const byId = new Map<string, string>();
      (it.column_values || []).forEach((cv: any) => {
        if (cv?.id) byId.set(cv.id, String(cv.text || '').trim());
      });
      const st = (byId.get(BIRTHDAY_COLS.status) || 'En poste').toLowerCase();
      const isOut = st.includes('sorti') || st.includes('inactif');
      return {
        id: String(it.id),
        name: String(it.name || '').trim(),
        mmdd: byId.get(BIRTHDAY_COLS.mmdd) || '',
        displayFr: byId.get(BIRTHDAY_COLS.displayFr) || '',
        active: !isOut,
      };
    })
    .filter((p) => p.name && p.mmdd && p.active);

  if (list.length > 0) {
    try {
      localStorage.setItem(BIRTHDAY_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: list }));
    } catch {
      // ignore
    }
  }
  return list;
}

export function getTodaysBirthdays(list: BirthdayPerson[], date: Date = new Date()): BirthdayPerson[] {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const todayKey = `${mm}-${dd}`;
  return list.filter((p) => p.active && p.mmdd === todayKey);
}
