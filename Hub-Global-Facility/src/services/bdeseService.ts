import * as XLSX from 'xlsx';
import type {
  AbsenceMotifEntry,
  BdeseAbsenceRow,
  BdeseAnnualDetail,
  BdeseAnnualRecord,
  BdeseContractRow,
  BdeseEmployeeRow,
  BdeseMonthlyRecord,
  BdeseParseResult,
} from './bdeseParser';
import {
  syncEmployeesToRhAndBirthdays,
  type RhCascadeSyncResult,
} from './rhSyncService';

export const BDESE_WORKSPACE_ID = '8524206';

// Couche 1 : 2 tableaux intermédiaires d'indicateurs (lus en 1 requête par le Hub BDESE)
export const BDESE_MONTHLY_BOARD_ID = '5109854819';
export const BDESE_ANNUAL_BOARD_ID = '5109854823';
export const BDESE_ANNUAL_DEFAULT_GROUP = 'group_mm9xk93s';

// Couche 2 : 4 tableaux détaillés / sources Excel (espace privé 📊 BDESE & RH)
export const BDESE_CONTRACTS_BOARD_ID = '5109931138';
export const BDESE_ABSENCES_BOARD_ID = '5109931143';
export const BDESE_DEMO_BOARD_ID = '5109931146';
export const BDESE_EMPLOYEES_BOARD_ID = '5109931148';

export const BDESE_MONTHLY_COLS = {
  year: 'numeric_mm9x6px2',
  month: 'numeric_mm9xcf8a',
  effTotal: 'numeric_mm9xcry0',
  effCdi: 'numeric_mm9x8znk',
  effCdd: 'numeric_mm9xb97t',
  effCddr: 'numeric_mm9y7fvm',
  effCdds: 'numeric_mm9ym1sr',
  effStage: 'numeric_mm9xy5np',
  etp: 'numeric_mm9xgxxs',
  inCdi: 'numeric_mm9xqhrp',
  outCdi: 'numeric_mm9xgw27',
  inCdd: 'numeric_mm9xby17',
  outCdd: 'numeric_mm9xc5p4',
  turnoverCdi: 'numeric_mm9xjg52',
  hTheo: 'numeric_mm9x59h8',
  absGlobalH: 'numeric_mm9xzjvy',
  tauxGlobal: 'numeric_mm9xjf0',
  absSubiH: 'numeric_mm9xnw5y',
  tauxSubi: 'numeric_mm9xy4nn',
  ageCdi: 'numeric_mm9xhwtw',
  remCdi: 'numeric_mm9xcn38',
  nbBulletins: 'numeric_mm9yqhb',
  heuresComp: 'numeric_mm9y8k2g',
  handicapesCdi: 'numeric_mm9y2m1x',
  tauxOeth: 'numeric_mm9ymdr2',
  detailJson: 'long_text_mm9xz987',
} as const;

export const BDESE_ANNUAL_COLS = {
  year: 'numeric_mm9xsv9',
  eff3112Total: 'numeric_mm9xk3y8',
  eff3112Cdi: 'numeric_mm9xrf2v',
  eff3112Cdd: 'numeric_mm9xqyq0',
  etp3112Total: 'numeric_mm9xdz9k',
  etp3112Cdi: 'numeric_mm9xfs16',
  etp3112Cdd: 'numeric_mm9xma2t',
  effMoyTotal: 'numeric_mm9x8gv7',
  effMoyCdi: 'numeric_mm9xz1qp',
  effMoyCdd: 'numeric_mm9xs0ee',
  effMoyTp: 'numeric_mm9x1shd',
  effMoyPartiel: 'numeric_mm9xx9fb',
  ouvriers: 'numeric_mm9xmkrc',
  employes: 'numeric_mm9xecde',
  agentsMaitrise: 'numeric_mm9xdy87',
  activeTpCount: 'numeric_mm9xw9r6',
  activePartielCount: 'numeric_mm9xg4mm',
  partTempsPartiel: 'numeric_mm9x8g5p',
  dureeMoyPartiel: 'numeric_mm9xm61c',
  partielH: 'numeric_mm9xh4sg',
  partielF: 'numeric_mm9xe45s',
  turnoverAnnuel: 'numeric_mm9x6bvm',
  inCdiYear: 'numeric_mm9xsqdq',
  inCddYear: 'numeric_mm9xrn4r',
  outCdiYear: 'numeric_mm9xs769',
  outCddYear: 'numeric_mm9xq30m',
  doeth: 'numeric_mm9xndmt',
  seniors50: 'numeric_mm9x1d14',
  ageMoyenActifs: 'numeric_mm9y9v88',
  ancienneteMoyenne: 'numeric_mm9y4e7b',
  masseSalarialeBrute: 'numeric_mm9ycrb2',
  nbRqth: 'numeric_mm9ymct8',
  nbEmbauchesContrats: 'numeric_mm9yv6kb',
  nbStc: 'numeric_mm9y98hx',
  detailJson: 'long_text_mm9xgsd3',
} as const;

export const BDESE_CONTRACTS_COLS = {
  year: 'numeric_mm9yew9b',
  month: 'numeric_mm9yw8nf',
  monthLabel: 'text_mm9ybzy8',
  contrat: 'text_mm9y2qh7',
  effM1: 'numeric_mm9yhccb',
  entrees: 'numeric_mm9ycmfb',
  sorties: 'numeric_mm9ynsn3',
  nbBulletins: 'numeric_mm9ynr7j',
  effFin: 'numeric_mm9ydaem',
  etp: 'numeric_mm9yw0cd',
  handicapes: 'numeric_mm9y1sfx',
  tauxMoyen: 'numeric_mm9ye7e6',
  ageMoyen: 'numeric_mm9yq99x',
  hSupp: 'numeric_mm9y55j8',
  hComp: 'numeric_mm9yjg69',
  remMoy: 'numeric_mm9y4dky',
} as const;

export const BDESE_ABSENCES_COLS = {
  year: 'numeric_mm9ybez7',
  month: 'numeric_mm9y633t',
  monthLabel: 'text_mm9y3g13',
  motif: 'text_mm9yvg9q',
  categorie: 'text_mm9ykpn',
  salaries: 'numeric_mm9ytww7',
  nbAbsences: 'numeric_mm9yhwg7',
  lt7: 'numeric_mm9ya0g9',
  lt42: 'numeric_mm9y23cn',
  gt42: 'numeric_mm9yspqs',
  gt6m: 'numeric_mm9y41kj',
  jours: 'numeric_mm9y6y',
  heures: 'numeric_mm9yj3js',
} as const;

export const BDESE_DEMO_GROUPS = {
  age: 'topics',
  seniority: 'group_mm9ynybs',
  qualification: 'group_mm9yrc9d',
  sortie: 'group_mm9ybhy4',
  egalite: 'group_mm9y81zx',
} as const;

export const BDESE_DEMO_COLS = {
  year: 'numeric_mm9ytm3d',
  dimension: 'text_mm9ywkb7',
  total: 'numeric_mm9yqnd1',
  h: 'numeric_mm9y25k2',
  f: 'numeric_mm9ybgmg',
  pct: 'numeric_mm9yzrk6',
  remH: 'numeric_mm9y9fc2',
  remF: 'numeric_mm9ytg18',
  ecartHF: 'numeric_mm9ygjtt',
  detail: 'text_mm9y8y3s',
} as const;

export const BDESE_EMPLOYEES_GROUPS = {
  active: 'topics',
  exited: 'group_mm9yb1hp',
} as const;

export const BDESE_EMPLOYEES_COLS = {
  year: 'numeric_mm9yq11x',
  code: 'text_mm9yqfnx',
  sexe: 'text_mm9yyqp4',
  dob: 'date_mm9ywn3f',
  age: 'numeric_mm9yhzab',
  qualification: 'text_mm9yqmw9',
  statutConv: 'text_mm9ybfnm',
  profil: 'text_mm9yz6z3',
  anciennete: 'numeric_mm9ybsgd',
  nationalite: 'text_mm9yrn0b',
  entree: 'date_mm9yxmvs',
  sortie: 'date_mm9ybyc9',
  motifSortie: 'text_mm9ym1ya',
  contrat: 'text_mm9yvadk',
  duree: 'numeric_mm9y1xq2',
  embauches: 'numeric_mm9ybn8d',
  stc: 'numeric_mm9y5ztn',
  rqth: 'text_mm9y3s5g',
  doeth: 'numeric_mm9yv13v',
  maj50: 'numeric_mm9ykyeg',
  totalDoeth: 'numeric_mm9ytntj',
  moisPres: 'numeric_mm9yw41p',
  moyenne: 'numeric_mm9yn6qs',
  brutAbattu: 'numeric_mm9yxmwc',
  baseCdd: 'numeric_mm9yjpnd',
} as const;

export interface BdeseLoadedData {
  monthly: BdeseMonthlyRecord[];
  annual: BdeseAnnualRecord[];
  monthlyGroupsByYear: Record<number, string>;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;

function parseNum(cv: any): number {
  if (!cv) return 0;
  const raw = String(cv.text || '').trim().replace(/\s+/g, '').replace(',', '.');
  if (!raw) return 0;
  const n = parseFloat(raw);
  return Number.isNaN(n) ? 0 : n;
}

function parseOptionalNum(cv: any): number | undefined {
  if (!cv) return undefined;
  const raw = String(cv.text || '').trim().replace(/\s+/g, '').replace(',', '.');
  if (!raw) return undefined;
  const n = parseFloat(raw);
  return Number.isNaN(n) ? undefined : n;
}

function parseLongText(cv: any): string {
  if (!cv) return '';
  if (cv.text && String(cv.text).trim()) return String(cv.text).trim();
  if (cv.value) {
    try {
      const parsed = JSON.parse(cv.value);
      if (parsed?.text) return String(parsed.text).trim();
    } catch {}
  }
  return '';
}

const EMPTY_DETAIL: BdeseAnnualDetail = {
  motifsSortie: [],
  egalitePro: {
    totalH: 0,
    totalF: 0,
    cdiH: 0,
    cdiF: 0,
    cddH: 0,
    cddF: 0,
    tempsPleinH: 0,
    tempsPleinF: 0,
    tempsPartielH: 0,
    tempsPartielF: 0,
    ouvriersH: 0,
    ouvriersF: 0,
    employesH: 0,
    employesF: 0,
    maitriseH: 0,
    maitriseF: 0,
    remMensuelleEstH: 0,
    remMensuelleEstF: 0,
  },
  agePyramid: [],
  seniorityBuckets: [],
  qualifications: [],
};

export async function fetchBdeseData(monday: any): Promise<BdeseLoadedData> {
  const query = `query {
    monthlyBoard: boards(ids: [${BDESE_MONTHLY_BOARD_ID}]) {
      groups { id title }
      items_page(limit: 200) {
        items {
          id
          name
          column_values { id text value }
        }
      }
    }
    annualBoard: boards(ids: [${BDESE_ANNUAL_BOARD_ID}]) {
      items_page(limit: 50) {
        items {
          id
          name
          column_values { id text value }
        }
      }
    }
    demoBoard: boards(ids: [${BDESE_DEMO_BOARD_ID}]) {
      items_page(limit: 500) {
        cursor
        items {
          id
          name
          group { id title }
          column_values { id text }
        }
      }
    }
    absencesBoard: boards(ids: [${BDESE_ABSENCES_BOARD_ID}]) {
      items_page(limit: 500) {
        cursor
        items {
          id
          name
          column_values { id text }
        }
      }
    }
  }`;

  const res: any = await monday.api(query);
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de lire les tableaux BDESE.');
  }

  const mBoard = res?.data?.monthlyBoard?.[0];
  const aBoard = res?.data?.annualBoard?.[0];
  const dPage = res?.data?.demoBoard?.[0]?.items_page;
  const absPage = res?.data?.absencesBoard?.[0]?.items_page;

  // Pagination transparente multi-années (2026, 2027, 2028+...) pour Démographie & Absentéisme
  const rawDemoItems: any[] = [...(dPage?.items || [])];
  let demoCursor: string | null = dPage?.cursor || null;
  let demoGuard = 0;
  while (demoCursor && demoGuard < 10) {
    demoGuard++;
    const nextRes: any = await monday.api(
      `query ($cursor: String!) {
        next_items_page(limit: 500, cursor: $cursor) {
          cursor
          items { id name group { id title } column_values { id text } }
        }
      }`,
      { variables: { cursor: demoCursor } }
    );
    const nextPage = nextRes?.data?.next_items_page;
    if (nextPage?.items?.length) rawDemoItems.push(...nextPage.items);
    demoCursor = nextPage?.cursor || null;
  }

  const rawAbsenceItems: any[] = [...(absPage?.items || [])];
  let absCursor: string | null = absPage?.cursor || null;
  let absGuard = 0;
  while (absCursor && absGuard < 10) {
    absGuard++;
    const nextRes: any = await monday.api(
      `query ($cursor: String!) {
        next_items_page(limit: 500, cursor: $cursor) {
          cursor
          items { id name column_values { id text } }
        }
      }`,
      { variables: { cursor: absCursor } }
    );
    const nextPage = nextRes?.data?.next_items_page;
    if (nextPage?.items?.length) rawAbsenceItems.push(...nextPage.items);
    absCursor = nextPage?.cursor || null;
  }

  // Indexer les lignes du tableau Absentéisme (Motifs & Durées — 5109931143) par année-mois
  const absByYearMonth = new Map<string, AbsenceMotifEntry[]>();
  const absTotalsByYear = new Map<number, { totalAbsences: number; lt7: number; lt42: number; gt42: number; gt6m: number }>();

  for (const it of rawAbsenceItems) {
    const map = new Map<string, any>();
    (it.column_values || []).forEach((c: any) => map.set(c.id, c));
    const yr = parseNum(map.get(BDESE_ABSENCES_COLS.year));
    const mo = parseNum(map.get(BDESE_ABSENCES_COLS.month));
    const motif = String(map.get(BDESE_ABSENCES_COLS.motif)?.text || '').trim();
    if (yr <= 2000 || mo < 1 || mo > 12 || !motif) continue;

    const categorie = String(map.get(BDESE_ABSENCES_COLS.categorie)?.text || '').trim();
    const salaries = parseNum(map.get(BDESE_ABSENCES_COLS.salaries));
    const nbAbsences = parseNum(map.get(BDESE_ABSENCES_COLS.nbAbsences));
    const lt7 = parseNum(map.get(BDESE_ABSENCES_COLS.lt7));
    const lt42 = parseNum(map.get(BDESE_ABSENCES_COLS.lt42));
    const gt42 = parseNum(map.get(BDESE_ABSENCES_COLS.gt42));
    const gt6m = parseNum(map.get(BDESE_ABSENCES_COLS.gt6m));
    const jours = parseNum(map.get(BDESE_ABSENCES_COLS.jours));
    const heures = parseNum(map.get(BDESE_ABSENCES_COLS.heures));

    const entry: AbsenceMotifEntry = {
      motif,
      heures,
      jours,
      salaries,
      nbAbsences,
      lt7,
      lt42,
      gt42,
      gt6m,
      ...(categorie ? { categorie } : {}),
    };

    const key = `${yr}-${mo}`;
    if (!absByYearMonth.has(key)) absByYearMonth.set(key, []);
    if (heures > 0 || nbAbsences > 0) {
      absByYearMonth.get(key)!.push(entry);
    }

    const up = motif.toUpperCase();
    if (!up.includes('(CP)') && !up.includes('(MOD)')) {
      if (!absTotalsByYear.has(yr)) {
        absTotalsByYear.set(yr, { totalAbsences: 0, lt7: 0, lt42: 0, gt42: 0, gt6m: 0 });
      }
      const tot = absTotalsByYear.get(yr)!;
      tot.totalAbsences += nbAbsences;
      tot.lt7 += lt7;
      tot.lt42 += lt42;
      tot.gt42 += gt42;
      tot.gt6m += gt6m;
    }
  }
  absByYearMonth.forEach((list) => list.sort((a, b) => b.heures - a.heures));

  // Indexer les lignes du tableau Démographie, Qualifications & Sorties (5109931146) par année
  // Évite toute troncature liée à la limite de 2 000 caractères des colonnes long_text Monday !
  const demoByYear = new Map<
    number,
    {
      agePyramid: NonNullable<BdeseAnnualDetail['agePyramid']>;
      seniorityBuckets: NonNullable<BdeseAnnualDetail['seniorityBuckets']>;
      qualifications: NonNullable<BdeseAnnualDetail['qualifications']>;
      motifsSortie: BdeseAnnualDetail['motifsSortie'];
      egaliteRows: Map<string, { h: number; f: number; remH: number; remF: number }>;
    }
  >();

  for (const it of rawDemoItems) {
    const map = new Map<string, any>();
    (it.column_values || []).forEach((c: any) => map.set(c.id, c));
    const yr = parseNum(map.get(BDESE_DEMO_COLS.year));
    if (yr <= 2000) continue;
    if (!demoByYear.has(yr)) {
      demoByYear.set(yr, {
        agePyramid: [],
        seniorityBuckets: [],
        qualifications: [],
        motifsSortie: [],
        egaliteRows: new Map(),
      });
    }
    const bucket = demoByYear.get(yr)!;
    const dim = String(map.get(BDESE_DEMO_COLS.dimension)?.text || '').trim().toLowerCase();
    const grpId = String(it.group?.id || '');
    const name = String(it.name || '').trim();
    const total = parseNum(map.get(BDESE_DEMO_COLS.total));
    const h = parseNum(map.get(BDESE_DEMO_COLS.h));
    const f = parseNum(map.get(BDESE_DEMO_COLS.f));
    const pct = parseNum(map.get(BDESE_DEMO_COLS.pct));
    const remH = parseNum(map.get(BDESE_DEMO_COLS.remH));
    const remF = parseNum(map.get(BDESE_DEMO_COLS.remF));

    if (dim.includes('pyramide') || dim.includes('âge') || dim.includes('age') || grpId === BDESE_DEMO_GROUPS.age) {
      bucket.agePyramid.push({ tranche: name, total, h, f, pct });
    } else if (dim.includes('anciennet') || grpId === BDESE_DEMO_GROUPS.seniority) {
      bucket.seniorityBuckets.push({ tranche: name, total, h, f, pct });
    } else if (dim.includes('qualif') || grpId === BDESE_DEMO_GROUPS.qualification) {
      bucket.qualifications.push({ label: name, total, h, f, pct });
    } else if (dim.includes('sortie') || grpId === BDESE_DEMO_GROUPS.sortie) {
      bucket.motifsSortie.push({ motif: name, count: total });
    } else if (dim.includes('galit') || grpId === BDESE_DEMO_GROUPS.egalite) {
      bucket.egaliteRows.set(name.toLowerCase(), { h, f, remH, remF });
    }
  }

  const monthlyGroupsByYear: Record<number, string> = {};
  for (const g of mBoard?.groups || []) {
    const m = String(g.title || '').match(/\b(202\d|203\d)\b/);
    if (m) monthlyGroupsByYear[Number(m[1])] = String(g.id);
  }

  const monthly: BdeseMonthlyRecord[] = (mBoard?.items_page?.items || [])
    .map((it: any) => {
      const map = new Map<string, any>();
      (it.column_values || []).forEach((c: any) => map.set(c.id, c));
      const yr = parseNum(map.get(BDESE_MONTHLY_COLS.year));
      const mo = parseNum(map.get(BDESE_MONTHLY_COLS.month));

      // Priorité absolue aux vraies colonnes du tableau 🏥 Absentéisme (5109931143) ; repli JSON uniquement si vide
      let breakdown: AbsenceMotifEntry[] = absByYearMonth.get(`${yr}-${mo}`) || [];
      if (breakdown.length === 0) {
        const rawJson = parseLongText(map.get(BDESE_MONTHLY_COLS.detailJson));
        if (rawJson) {
          try {
            const p = JSON.parse(rawJson);
            if (Array.isArray(p)) breakdown = p;
          } catch {}
        }
      }
      return {
        itemId: String(it.id),
        name: String(it.name || ''),
        year: yr,
        month: mo,
        effTotal: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effTotal)),
        effCdi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effCdi)),
        effCdd: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effCdd)),
        effCddr: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effCddr)),
        effCdds: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effCdds)),
        effStage: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effStage)),
        etp: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.etp)),
        inCdi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.inCdi)),
        outCdi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.outCdi)),
        inCdd: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.inCdd)),
        outCdd: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.outCdd)),
        turnoverCdi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.turnoverCdi)),
        hTheo: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.hTheo)),
        absGlobalH: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.absGlobalH)),
        tauxGlobal: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.tauxGlobal)),
        absSubiH: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.absSubiH)),
        tauxSubi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.tauxSubi)),
        ageCdi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.ageCdi)),
        remCdi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.remCdi)),
        nbBulletins: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.nbBulletins)),
        heuresComp: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.heuresComp)),
        handicapesCdi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.handicapesCdi)),
        tauxOeth: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.tauxOeth)),
        breakdown,
      } as BdeseMonthlyRecord;
    })
    .filter((m: BdeseMonthlyRecord) => m.year > 2000 && m.month >= 1 && m.month <= 12)
    .sort((a: BdeseMonthlyRecord, b: BdeseMonthlyRecord) =>
      a.year !== b.year ? b.year - a.year : a.month - b.month
    );

  const annual: BdeseAnnualRecord[] = (aBoard?.items_page?.items || [])
    .map((it: any) => {
      const map = new Map<string, any>();
      (it.column_values || []).forEach((c: any) => map.set(c.id, c));
      let detail: BdeseAnnualDetail = { ...EMPTY_DETAIL };
      const rawJson = parseLongText(map.get(BDESE_ANNUAL_COLS.detailJson));
      if (rawJson) {
        try {
          const p = JSON.parse(rawJson);
          if (p && typeof p === 'object') {
            detail = {
              motifsSortie: Array.isArray(p.motifsSortie) ? p.motifsSortie : [],
              egalitePro: { ...EMPTY_DETAIL.egalitePro, ...(p.egalitePro || {}) },
              agePyramid: Array.isArray(p.agePyramid) ? p.agePyramid : [],
              seniorityBuckets: Array.isArray(p.seniorityBuckets) ? p.seniorityBuckets : [],
              qualifications: Array.isArray(p.qualifications) ? p.qualifications : [],
              absTotals: p.absTotals && typeof p.absTotals === 'object' ? p.absTotals : undefined,
              monthsImported: p.monthsImported,
              sourceYear: p.sourceYear,
              updatedAt: p.updatedAt,
            };
          }
        } catch {}
      }
      const yr = parseNum(map.get(BDESE_ANNUAL_COLS.year));
      const absTot = absTotalsByYear.get(yr);
      if (absTot && absTot.totalAbsences > 0) {
        detail.absTotals = absTot;
      }
      const demo = demoByYear.get(yr);
      if (demo) {
        if (demo.agePyramid.length > 0) detail.agePyramid = demo.agePyramid;
        if (demo.seniorityBuckets.length > 0) detail.seniorityBuckets = demo.seniorityBuckets;
        if (demo.qualifications.length > 0) {
          detail.qualifications = [...demo.qualifications].sort((a, b) => b.total - a.total);
        }
        if (demo.motifsSortie.length > 0) {
          detail.motifsSortie = [...demo.motifsSortie].sort((a, b) => b.count - a.count);
        }
        if (demo.egaliteRows.size > 0) {
          const findEq = (needle: string) => {
            for (const [k, v] of demo.egaliteRows.entries()) {
              if (k.includes(needle)) return v;
            }
            return undefined;
          };
          const totR = findEq('effectif total');
          const cdiR = findEq('contrats cdi');
          const cddR = findEq('contrats cdd');
          const tpR = findEq('temps plein');
          const partR = findEq('temps partiel');
          const ouvR = findEq('ouvriers');
          const empR = findEq('employ');
          const maitR = findEq('maîtrise') || findEq('maitrise');
          detail.egalitePro = {
            ...detail.egalitePro,
            ...(totR ? { totalH: totR.h, totalF: totR.f, remMensuelleEstH: totR.remH || detail.egalitePro.remMensuelleEstH, remMensuelleEstF: totR.remF || detail.egalitePro.remMensuelleEstF } : {}),
            ...(cdiR ? { cdiH: cdiR.h, cdiF: cdiR.f } : {}),
            ...(cddR ? { cddH: cddR.h, cddF: cddR.f } : {}),
            ...(tpR ? { tempsPleinH: tpR.h, tempsPleinF: tpR.f, remTpH: tpR.remH || detail.egalitePro.remTpH, remTpF: tpR.remF || detail.egalitePro.remTpF } : {}),
            ...(partR ? { tempsPartielH: partR.h, tempsPartielF: partR.f, remPartielH: partR.remH || detail.egalitePro.remPartielH, remPartielF: partR.remF || detail.egalitePro.remPartielF } : {}),
            ...(ouvR ? { ouvriersH: ouvR.h, ouvriersF: ouvR.f, remOuvriersH: ouvR.remH || detail.egalitePro.remOuvriersH, remOuvriersF: ouvR.remF || detail.egalitePro.remOuvriersF } : {}),
            ...(empR ? { employesH: empR.h, employesF: empR.f, remEmployesH: empR.remH || detail.egalitePro.remEmployesH, remEmployesF: empR.remF || detail.egalitePro.remEmployesF } : {}),
            ...(maitR ? { maitriseH: maitR.h, maitriseF: maitR.f } : {}),
          };
        }
      }
      return {
        itemId: String(it.id),
        name: String(it.name || ''),
        year: yr,
        eff3112Total: parseNum(map.get(BDESE_ANNUAL_COLS.eff3112Total)),
        eff3112Cdi: parseNum(map.get(BDESE_ANNUAL_COLS.eff3112Cdi)),
        eff3112Cdd: parseNum(map.get(BDESE_ANNUAL_COLS.eff3112Cdd)),
        etp3112Total: parseNum(map.get(BDESE_ANNUAL_COLS.etp3112Total)),
        etp3112Cdi: parseNum(map.get(BDESE_ANNUAL_COLS.etp3112Cdi)),
        etp3112Cdd: parseNum(map.get(BDESE_ANNUAL_COLS.etp3112Cdd)),
        effMoyTotal: parseNum(map.get(BDESE_ANNUAL_COLS.effMoyTotal)),
        effMoyCdi: parseNum(map.get(BDESE_ANNUAL_COLS.effMoyCdi)),
        effMoyCdd: parseNum(map.get(BDESE_ANNUAL_COLS.effMoyCdd)),
        effMoyTp: parseNum(map.get(BDESE_ANNUAL_COLS.effMoyTp)),
        effMoyPartiel: parseNum(map.get(BDESE_ANNUAL_COLS.effMoyPartiel)),
        ouvriers: parseNum(map.get(BDESE_ANNUAL_COLS.ouvriers)),
        employes: parseNum(map.get(BDESE_ANNUAL_COLS.employes)),
        agentsMaitrise: parseNum(map.get(BDESE_ANNUAL_COLS.agentsMaitrise)),
        activeTpCount: parseNum(map.get(BDESE_ANNUAL_COLS.activeTpCount)),
        activePartielCount: parseNum(map.get(BDESE_ANNUAL_COLS.activePartielCount)),
        partTempsPartiel: parseNum(map.get(BDESE_ANNUAL_COLS.partTempsPartiel)),
        dureeMoyPartiel: parseNum(map.get(BDESE_ANNUAL_COLS.dureeMoyPartiel)),
        partielH: parseNum(map.get(BDESE_ANNUAL_COLS.partielH)),
        partielF: parseNum(map.get(BDESE_ANNUAL_COLS.partielF)),
        turnoverAnnuel: parseNum(map.get(BDESE_ANNUAL_COLS.turnoverAnnuel)),
        inCdiYear: parseNum(map.get(BDESE_ANNUAL_COLS.inCdiYear)),
        inCddYear: parseNum(map.get(BDESE_ANNUAL_COLS.inCddYear)),
        outCdiYear: parseNum(map.get(BDESE_ANNUAL_COLS.outCdiYear)),
        outCddYear: parseNum(map.get(BDESE_ANNUAL_COLS.outCddYear)),
        doeth: parseNum(map.get(BDESE_ANNUAL_COLS.doeth)),
        seniors50: parseNum(map.get(BDESE_ANNUAL_COLS.seniors50)),
        ageMoyenActifs: parseOptionalNum(map.get(BDESE_ANNUAL_COLS.ageMoyenActifs)),
        ancienneteMoyenne: parseOptionalNum(map.get(BDESE_ANNUAL_COLS.ancienneteMoyenne)),
        masseSalarialeBrute: parseOptionalNum(map.get(BDESE_ANNUAL_COLS.masseSalarialeBrute)),
        nbRqth: parseOptionalNum(map.get(BDESE_ANNUAL_COLS.nbRqth)),
        nbEmbauchesContrats: parseOptionalNum(map.get(BDESE_ANNUAL_COLS.nbEmbauchesContrats)),
        nbStc: parseOptionalNum(map.get(BDESE_ANNUAL_COLS.nbStc)),
        detail,
      } as BdeseAnnualRecord;
    })
    .filter((a: BdeseAnnualRecord) => a.year > 2000)
    .sort((a: BdeseAnnualRecord, b: BdeseAnnualRecord) => b.year - a.year);

  return { monthly, annual, monthlyGroupsByYear };
}

export interface BdeseEmployeeDrillItem {
  itemId: string;
  year: number;
  code: string;
  nom: string;
  sexe: string;
  dob: string;
  age: number;
  qualification: string;
  statutConv: string;
  anciennete: number;
  entree: string;
  sortie: string;
  isActive: boolean;
  motifSortie: string;
  contrat: string;
  duree: number;
  rqth: string;
  hasRqth: boolean;
  maj50: number;
  totalDoeth: number;
}

export interface BdeseEmployeesDrillResult {
  accessDenied: boolean;
  employees: BdeseEmployeeDrillItem[];
}

/**
 * Lecture à la demande de la Base Salariés RH privée (5109931148).
 * Sécurité RGPD native Monday : si l'utilisateur (ex. élu CSE) n'est pas abonné au tableau privé,
 * Monday retourne boards: [] ou une erreur d'autorisation -> accessDenied = true, aucune donnée exposée.
 * Les colonnes de rémunération brute (brutAbattu / baseCdd) ne sont volontairement pas chargées ici.
 */
export async function fetchBdeseEmployees(monday: any): Promise<BdeseEmployeesDrillResult> {
  const colIds = [
    BDESE_EMPLOYEES_COLS.year,
    BDESE_EMPLOYEES_COLS.code,
    BDESE_EMPLOYEES_COLS.sexe,
    BDESE_EMPLOYEES_COLS.dob,
    BDESE_EMPLOYEES_COLS.age,
    BDESE_EMPLOYEES_COLS.qualification,
    BDESE_EMPLOYEES_COLS.statutConv,
    BDESE_EMPLOYEES_COLS.anciennete,
    BDESE_EMPLOYEES_COLS.entree,
    BDESE_EMPLOYEES_COLS.sortie,
    BDESE_EMPLOYEES_COLS.motifSortie,
    BDESE_EMPLOYEES_COLS.contrat,
    BDESE_EMPLOYEES_COLS.duree,
    BDESE_EMPLOYEES_COLS.rqth,
    BDESE_EMPLOYEES_COLS.maj50,
    BDESE_EMPLOYEES_COLS.totalDoeth,
  ];
  const idsLiteral = colIds.map((c) => `"${c}"`).join(', ');

  try {
    const res: any = await monday.api(`query {
      boards(ids: [${BDESE_EMPLOYEES_BOARD_ID}]) {
        id
        items_page(limit: 500) {
          cursor
          items {
            id
            name
            group { id title }
            column_values(ids: [${idsLiteral}]) { id text }
          }
        }
      }
    }`);

    if (res?.errors?.length) {
      return { accessDenied: true, employees: [] };
    }
    const board = res?.data?.boards?.[0];
    if (!board) {
      return { accessDenied: true, employees: [] };
    }

    const rawItems: any[] = [...(board.items_page?.items || [])];
    let cursor: string | null = board.items_page?.cursor || null;
    let guard = 0;
    while (cursor && guard < 10) {
      guard++;
      const nextRes: any = await monday.api(
        `query ($cursor: String!) {
          next_items_page(limit: 500, cursor: $cursor) {
            cursor
            items {
              id
              name
              group { id title }
              column_values(ids: [${idsLiteral}]) { id text }
            }
          }
        }`,
        { variables: { cursor } }
      );
      const nextPage = nextRes?.data?.next_items_page;
      if (nextPage?.items?.length) rawItems.push(...nextPage.items);
      cursor = nextPage?.cursor || null;
    }

    const employees: BdeseEmployeeDrillItem[] = rawItems
      .map((it: any) => {
        const map = new Map<string, any>();
        (it.column_values || []).forEach((c: any) => map.set(c.id, c));
        const str = (id: string) => String(map.get(id)?.text || '').trim();
        const year = parseNum(map.get(BDESE_EMPLOYEES_COLS.year));
        const sortie = str(BDESE_EMPLOYEES_COLS.sortie);
        const groupTitle = String(it.group?.title || '').toLowerCase();
        const isActive = !sortie && !groupTitle.includes('sorti');
        const rqth = str(BDESE_EMPLOYEES_COLS.rqth);
        const totalDoeth = parseNum(map.get(BDESE_EMPLOYEES_COLS.totalDoeth));
        const sexeRaw = str(BDESE_EMPLOYEES_COLS.sexe).toUpperCase();
        const sexe = sexeRaw.startsWith('F') ? 'F' : sexeRaw.startsWith('H') || sexeRaw.startsWith('M') ? 'H' : sexeRaw;

        return {
          itemId: String(it.id),
          year,
          code: str(BDESE_EMPLOYEES_COLS.code),
          nom: String(it.name || '').trim(),
          sexe,
          dob: str(BDESE_EMPLOYEES_COLS.dob),
          age: parseNum(map.get(BDESE_EMPLOYEES_COLS.age)),
          qualification: str(BDESE_EMPLOYEES_COLS.qualification),
          statutConv: str(BDESE_EMPLOYEES_COLS.statutConv),
          anciennete: parseNum(map.get(BDESE_EMPLOYEES_COLS.anciennete)),
          entree: str(BDESE_EMPLOYEES_COLS.entree),
          sortie,
          isActive,
          motifSortie: str(BDESE_EMPLOYEES_COLS.motifSortie),
          contrat: str(BDESE_EMPLOYEES_COLS.contrat),
          duree: parseNum(map.get(BDESE_EMPLOYEES_COLS.duree)),
          rqth,
          hasRqth: Boolean(rqth),
          maj50: parseNum(map.get(BDESE_EMPLOYEES_COLS.maj50)),
          totalDoeth,
        };
      })
      .filter((e: BdeseEmployeeDrillItem) => e.year > 2000 && e.nom.length > 0);

    return { accessDenied: false, employees };
  } catch {
    return { accessDenied: true, employees: [] };
  }
}

async function ensureBoardYearGroup(
  monday: any,
  boardId: string,
  year: number,
  groupsByYear: Record<number, string>
): Promise<string> {
  if (groupsByYear[year]) return groupsByYear[year];
  const res: any = await monday.api(
    `mutation ($boardId: ID!, $name: String!) {
      create_group(board_id: $boardId, group_name: $name) { id }
    }`,
    { variables: { boardId, name: String(year) } }
  );
  const newId = res?.data?.create_group?.id ? String(res.data.create_group.id) : 'topics';
  groupsByYear[year] = newId;
  return newId;
}

const gStr = (s: string) => JSON.stringify(String(s ?? ''));
const gJson = (obj: Record<string, any>) => JSON.stringify(JSON.stringify(obj));

async function fetchBoardKeys(
  monday: any,
  boardId: string,
  colIds: string[]
): Promise<{
  groupsByYear: Record<number, string>;
  groupsByTitle: Record<string, string>;
  items: Array<{ id: string; name: string; cols: Record<string, string> }>;
}> {
  const colFilter = colIds.length > 0 ? `(ids: [${colIds.map((c) => `"${c}"`).join(', ')}])` : '';
  const res: any = await monday.api(`query {
    boards(ids: [${boardId}]) {
      groups { id title }
      items_page(limit: 500) {
        cursor
        items {
          id
          name
          column_values${colFilter} { id text }
        }
      }
    }
  }`);
  const board = res?.data?.boards?.[0];
  const groupsByYear: Record<number, string> = {};
  const groupsByTitle: Record<string, string> = {};
  for (const g of board?.groups || []) {
    const title = String(g.title || '').trim();
    groupsByTitle[title.toLowerCase()] = String(g.id);
    const m = title.match(/\b(202\d|203\d)\b/);
    if (m) groupsByYear[Number(m[1])] = String(g.id);
  }

  const rawItems: any[] = [...(board?.items_page?.items || [])];
  let cursor: string | null = board?.items_page?.cursor || null;
  let guard = 0;
  while (cursor && guard < 15) {
    guard++;
    const nextRes: any = await monday.api(
      `query ($cursor: String!) {
        next_items_page(limit: 500, cursor: $cursor) {
          cursor
          items { id name column_values${colFilter} { id text } }
        }
      }`,
      { variables: { cursor } }
    );
    const page = nextRes?.data?.next_items_page;
    if (page?.items?.length) rawItems.push(...page.items);
    cursor = page?.cursor || null;
  }

  const items = rawItems.map((it: any) => {
    const cols: Record<string, string> = {};
    (it.column_values || []).forEach((c: any) => {
      cols[c.id] = String(c.text || '').trim();
    });
    return { id: String(it.id), name: String(it.name || ''), cols };
  });
  return { groupsByYear, groupsByTitle, items };
}

async function ensureNamedGroup(
  monday: any,
  boardId: string,
  groupsByTitle: Record<string, string>,
  targetTitle: string,
  fallbackId: string
): Promise<string> {
  const key = targetTitle.trim().toLowerCase();
  if (groupsByTitle[key]) return groupsByTitle[key];
  const res: any = await monday.api(
    `mutation ($boardId: ID!, $name: String!) {
      create_group(board_id: $boardId, group_name: $name) { id }
    }`,
    { variables: { boardId, name: targetTitle } }
  );
  const newId = res?.data?.create_group?.id ? String(res.data.create_group.id) : fallbackId;
  groupsByTitle[key] = newId;
  return newId;
}

async function runBatchedUpsert(
  monday: any,
  boardId: string,
  rows: Array<{ existingId?: string; groupId: string; name: string; cols: Record<string, any> }>,
  chunkSize = 15
): Promise<number> {
  let count = 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const statements = chunk
      .map((r, j) =>
        r.existingId
          ? `  u${j}: change_multiple_column_values(board_id: ${boardId}, item_id: ${r.existingId}, column_values: ${gJson(r.cols)}) { id }`
          : `  c${j}: create_item(board_id: ${boardId}, group_id: ${gStr(r.groupId)}, item_name: ${gStr(r.name)}, column_values: ${gJson(r.cols)}) { id }`
      )
      .join('\n');
    const res: any = await monday.api(`mutation {\n${statements}\n}`);
    if (res?.errors?.length) {
      throw new Error(res.errors[0]?.message || 'Erreur lors de la synchronisation par lots Monday.');
    }
    count += chunk.length;
  }
  return count;
}

export async function upsertBdeseImport(
  monday: any,
  parsed: BdeseParseResult,
  existing: BdeseLoadedData,
  options?: { syncDetailBoards?: boolean; syncRhAndBirthdays?: boolean; onProgress?: (step: string) => void }
): Promise<{
  monthsUpserted: number;
  annualUpserted: boolean;
  detailRowsSynced: number;
  detailWarnings: string[];
  rhCascade?: RhCascadeSyncResult;
}> {
  const year = parsed.year;
  const groupsCopy = { ...existing.monthlyGroupsByYear };
  let monthsUpserted = 0;
  let detailRowsSynced = 0;
  const detailWarnings: string[] = [];
  const syncDetailBoards = options?.syncDetailBoards !== false;
  const syncRhAndBirthdays = options?.syncRhAndBirthdays !== false;

  const existingMonthMap = new Map<string, BdeseMonthlyRecord>();
  existing.monthly.forEach((m) => existingMonthMap.set(`${m.year}-${m.month}`, m));

  const updatedYearMonths = new Map<number, BdeseMonthlyRecord>();
  existing.monthly
    .filter((m) => m.year === year)
    .forEach((m) => updatedYearMonths.set(m.month, m));

  // 1. Tableau intermédiaire Mensuel (5109854819)
  // Fusionne aussi les heures théoriques (Tableau des salariés) sur les mois déjà importés pour cette année !
  const monthsToUpsertMap = new Map<number, BdeseMonthlyRecord>();
  for (const rec of parsed.monthly) {
    monthsToUpsertMap.set(rec.month, rec);
  }
  if (parsed.heuresTheoByMonth) {
    for (const [mStr, hTheoVal] of Object.entries(parsed.heuresTheoByMonth)) {
      const mNum = Number(mStr);
      if (!monthsToUpsertMap.has(mNum) && hTheoVal > 0) {
        const existingRec = existingMonthMap.get(`${year}-${mNum}`);
        if (existingRec) {
          monthsToUpsertMap.set(mNum, {
            year,
            month: mNum,
            name: existingRec.name,
            hTheo: hTheoVal,
          });
        }
      }
    }
  }
  const monthsToUpsert = Array.from(monthsToUpsertMap.values()).sort((a, b) => a.month - b.month);

  if (monthsToUpsert.length > 0) {
    options?.onProgress?.(`Mise à jour du suivi mensuel (${monthsToUpsert.length} mois)…`);
    const groupId = await ensureBoardYearGroup(monday, BDESE_MONTHLY_BOARD_ID, year, groupsCopy);
    for (const rec of monthsToUpsert) {
      const prev = existingMonthMap.get(`${rec.year}-${rec.month}`);
      const merged: BdeseMonthlyRecord = {
        ...(prev || {}),
        ...rec,
      };
      if (merged.hTheo && merged.hTheo > 0) {
        if (merged.absGlobalH !== undefined) {
          merged.tauxGlobal = round2((merged.absGlobalH / merged.hTheo) * 100);
        }
        if (merged.absSubiH !== undefined) {
          merged.tauxSubi = round2((merged.absSubiH / merged.hTheo) * 100);
        }
      }

      const colVals: Record<string, any> = {
        [BDESE_MONTHLY_COLS.year]: String(merged.year),
        [BDESE_MONTHLY_COLS.month]: String(merged.month),
      };
      const putNum = (colId: string, val?: number) => {
        if (val !== undefined && !Number.isNaN(val)) colVals[colId] = String(val);
      };
      putNum(BDESE_MONTHLY_COLS.effTotal, merged.effTotal);
      putNum(BDESE_MONTHLY_COLS.effCdi, merged.effCdi);
      putNum(BDESE_MONTHLY_COLS.effCdd, merged.effCdd);
      putNum(BDESE_MONTHLY_COLS.effCddr, merged.effCddr);
      putNum(BDESE_MONTHLY_COLS.effCdds, merged.effCdds);
      putNum(BDESE_MONTHLY_COLS.effStage, merged.effStage);
      putNum(BDESE_MONTHLY_COLS.etp, merged.etp);
      putNum(BDESE_MONTHLY_COLS.inCdi, merged.inCdi);
      putNum(BDESE_MONTHLY_COLS.outCdi, merged.outCdi);
      putNum(BDESE_MONTHLY_COLS.inCdd, merged.inCdd);
      putNum(BDESE_MONTHLY_COLS.outCdd, merged.outCdd);
      putNum(BDESE_MONTHLY_COLS.turnoverCdi, merged.turnoverCdi);
      putNum(BDESE_MONTHLY_COLS.hTheo, merged.hTheo);
      putNum(BDESE_MONTHLY_COLS.absGlobalH, merged.absGlobalH);
      putNum(BDESE_MONTHLY_COLS.tauxGlobal, merged.tauxGlobal);
      putNum(BDESE_MONTHLY_COLS.absSubiH, merged.absSubiH);
      putNum(BDESE_MONTHLY_COLS.tauxSubi, merged.tauxSubi);
      putNum(BDESE_MONTHLY_COLS.ageCdi, merged.ageCdi);
      putNum(BDESE_MONTHLY_COLS.remCdi, merged.remCdi);
      putNum(BDESE_MONTHLY_COLS.nbBulletins, merged.nbBulletins);
      putNum(BDESE_MONTHLY_COLS.heuresComp, merged.heuresComp);
      putNum(BDESE_MONTHLY_COLS.handicapesCdi, merged.handicapesCdi);
      putNum(BDESE_MONTHLY_COLS.tauxOeth, merged.tauxOeth);
      if (merged.breakdown && merged.breakdown.length > 0) {
        // Compacter le JSON mensuel (omettre les champs nuls/vides) pour rester largement sous la limite Monday de 2 000 car.
        const compactBreakdown = merged.breakdown.map((b) => {
          const obj: Record<string, any> = {
            motif: b.motif,
            heures: b.heures,
            jours: b.jours,
            salaries: b.salaries,
          };
          if (b.nbAbsences) obj.nbAbsences = b.nbAbsences;
          if (b.lt7) obj.lt7 = b.lt7;
          if (b.lt42) obj.lt42 = b.lt42;
          if (b.gt42) obj.gt42 = b.gt42;
          if (b.gt6m) obj.gt6m = b.gt6m;
          return obj;
        });
        let raw = JSON.stringify(compactBreakdown);
        if (raw.length > 1950) {
          raw = JSON.stringify(
            compactBreakdown.map(({ motif, heures, jours, salaries, nbAbsences, lt7, gt42 }) => ({
              motif,
              heures,
              jours,
              salaries,
              ...(nbAbsences ? { nbAbsences } : {}),
              ...(lt7 ? { lt7 } : {}),
              ...(gt42 ? { gt42 } : {}),
            }))
          );
        }
        colVals[BDESE_MONTHLY_COLS.detailJson] = { text: raw.slice(0, 1990) };
      }

      if (prev?.itemId) {
        await monday.api(
          `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
            change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols) { id }
          }`,
          { variables: { boardId: BDESE_MONTHLY_BOARD_ID, itemId: prev.itemId, cols: JSON.stringify(colVals) } }
        );
      } else {
        await monday.api(
          `mutation ($boardId: ID!, $groupId: String!, $name: String!, $cols: JSON!) {
            create_item(board_id: $boardId, group_id: $groupId, item_name: $name, column_values: $cols) { id }
          }`,
          {
            variables: {
              boardId: BDESE_MONTHLY_BOARD_ID,
              groupId,
              name: merged.name,
              cols: JSON.stringify(colVals),
            },
          }
        );
      }

      updatedYearMonths.set(merged.month, merged);
      monthsUpserted++;
    }
  }

  // 2. Tableau intermédiaire Synthèse Annuelle (5109854823)
  const existingAnnual = existing.annual.find((a) => a.year === year);
  let annualUpserted = false;
  let finalAnnual: BdeseAnnualRecord | undefined;

  if (parsed.annual || existingAnnual) {
    options?.onProgress?.(`Mise à jour de la synthèse annuelle ${year}…`);
    const yearMonthsArr = Array.from(updatedYearMonths.values());
    const turnMonths = yearMonthsArr.filter((m) => m.turnoverCdi !== undefined);
    const turnoverAnnuel =
      turnMonths.length > 0
        ? round2(turnMonths.reduce((s, x) => s + (x.turnoverCdi || 0), 0) / turnMonths.length)
        : parsed.annual?.turnoverAnnuel ?? existingAnnual?.turnoverAnnuel ?? 0;
    const inCdiYear = yearMonthsArr.reduce((s, x) => s + (x.inCdi || 0), 0);
    const inCddYear = yearMonthsArr.reduce((s, x) => s + (x.inCdd || 0), 0);
    const outCdiYear = yearMonthsArr.reduce((s, x) => s + (x.outCdi || 0), 0);
    const outCddYear = yearMonthsArr.reduce((s, x) => s + (x.outCdd || 0), 0);

    // Recalculer absTotals sur tous les mois connus (hors CP/MOD)
    const computedAbsTotals = { totalAbsences: 0, lt7: 0, lt42: 0, gt42: 0, gt6m: 0 };
    for (const m of yearMonthsArr) {
      for (const b of m.breakdown || []) {
        const up = (b.motif || '').toUpperCase();
        if (up.includes('(CP)') || up.includes('(MOD)')) continue;
        computedAbsTotals.totalAbsences += b.nbAbsences || 0;
        computedAbsTotals.lt7 += b.lt7 || 0;
        computedAbsTotals.lt42 += b.lt42 || 0;
        computedAbsTotals.gt42 += b.gt42 || 0;
        computedAbsTotals.gt6m += b.gt6m || 0;
      }
    }

    const baseAnnual = parsed.annual || existingAnnual!;
    finalAnnual = {
      ...baseAnnual,
      turnoverAnnuel,
      inCdiYear,
      inCddYear,
      outCdiYear,
      outCddYear,
      detail: {
        ...baseAnnual.detail,
        ...(computedAbsTotals.totalAbsences > 0 ? { absTotals: computedAbsTotals } : {}),
        monthsImported: yearMonthsArr.length,
        sourceYear: year,
        updatedAt: new Date().toISOString(),
      },
    };

    const colVals: Record<string, any> = {
      [BDESE_ANNUAL_COLS.year]: String(finalAnnual.year),
      [BDESE_ANNUAL_COLS.eff3112Total]: String(finalAnnual.eff3112Total),
      [BDESE_ANNUAL_COLS.eff3112Cdi]: String(finalAnnual.eff3112Cdi),
      [BDESE_ANNUAL_COLS.eff3112Cdd]: String(finalAnnual.eff3112Cdd),
      [BDESE_ANNUAL_COLS.etp3112Total]: String(finalAnnual.etp3112Total),
      [BDESE_ANNUAL_COLS.etp3112Cdi]: String(finalAnnual.etp3112Cdi),
      [BDESE_ANNUAL_COLS.etp3112Cdd]: String(finalAnnual.etp3112Cdd),
      [BDESE_ANNUAL_COLS.effMoyTotal]: String(finalAnnual.effMoyTotal),
      [BDESE_ANNUAL_COLS.effMoyCdi]: String(finalAnnual.effMoyCdi),
      [BDESE_ANNUAL_COLS.effMoyCdd]: String(finalAnnual.effMoyCdd),
      [BDESE_ANNUAL_COLS.effMoyTp]: String(finalAnnual.effMoyTp),
      [BDESE_ANNUAL_COLS.effMoyPartiel]: String(finalAnnual.effMoyPartiel),
      [BDESE_ANNUAL_COLS.ouvriers]: String(finalAnnual.ouvriers),
      [BDESE_ANNUAL_COLS.employes]: String(finalAnnual.employes),
      [BDESE_ANNUAL_COLS.agentsMaitrise]: String(finalAnnual.agentsMaitrise),
      [BDESE_ANNUAL_COLS.activeTpCount]: String(finalAnnual.activeTpCount),
      [BDESE_ANNUAL_COLS.activePartielCount]: String(finalAnnual.activePartielCount),
      [BDESE_ANNUAL_COLS.partTempsPartiel]: String(finalAnnual.partTempsPartiel),
      [BDESE_ANNUAL_COLS.dureeMoyPartiel]: String(finalAnnual.dureeMoyPartiel),
      [BDESE_ANNUAL_COLS.partielH]: String(finalAnnual.partielH),
      [BDESE_ANNUAL_COLS.partielF]: String(finalAnnual.partielF),
      [BDESE_ANNUAL_COLS.turnoverAnnuel]: String(finalAnnual.turnoverAnnuel),
      [BDESE_ANNUAL_COLS.inCdiYear]: String(finalAnnual.inCdiYear),
      [BDESE_ANNUAL_COLS.inCddYear]: String(finalAnnual.inCddYear),
      [BDESE_ANNUAL_COLS.outCdiYear]: String(finalAnnual.outCdiYear),
      [BDESE_ANNUAL_COLS.outCddYear]: String(finalAnnual.outCddYear),
      [BDESE_ANNUAL_COLS.doeth]: String(finalAnnual.doeth),
      [BDESE_ANNUAL_COLS.seniors50]: String(finalAnnual.seniors50),
      // Conserver detailJson compact (< 1 200 car., limite Monday long_text = 2 000 car.)
      // Pyramide des âges, ancienneté et qualifications sont lus directement depuis le tableau dédié 5109931146.
      [BDESE_ANNUAL_COLS.detailJson]: {
        text: JSON.stringify({
          motifsSortie: finalAnnual.detail.motifsSortie,
          egalitePro: finalAnnual.detail.egalitePro,
          ...(finalAnnual.detail.absTotals ? { absTotals: finalAnnual.detail.absTotals } : {}),
          monthsImported: finalAnnual.detail.monthsImported,
          sourceYear: finalAnnual.detail.sourceYear,
          updatedAt: finalAnnual.detail.updatedAt,
        }),
      },
    };
    if (finalAnnual.ageMoyenActifs !== undefined) colVals[BDESE_ANNUAL_COLS.ageMoyenActifs] = String(finalAnnual.ageMoyenActifs);
    if (finalAnnual.ancienneteMoyenne !== undefined) colVals[BDESE_ANNUAL_COLS.ancienneteMoyenne] = String(finalAnnual.ancienneteMoyenne);
    if (finalAnnual.masseSalarialeBrute !== undefined) colVals[BDESE_ANNUAL_COLS.masseSalarialeBrute] = String(finalAnnual.masseSalarialeBrute);
    if (finalAnnual.nbRqth !== undefined) colVals[BDESE_ANNUAL_COLS.nbRqth] = String(finalAnnual.nbRqth);
    if (finalAnnual.nbEmbauchesContrats !== undefined) colVals[BDESE_ANNUAL_COLS.nbEmbauchesContrats] = String(finalAnnual.nbEmbauchesContrats);
    if (finalAnnual.nbStc !== undefined) colVals[BDESE_ANNUAL_COLS.nbStc] = String(finalAnnual.nbStc);

    if (existingAnnual?.itemId) {
      await monday.api(
        `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
          change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols) { id }
        }`,
        {
          variables: {
            boardId: BDESE_ANNUAL_BOARD_ID,
            itemId: existingAnnual.itemId,
            cols: JSON.stringify(colVals),
          },
        }
      );
    } else {
      await monday.api(
        `mutation ($boardId: ID!, $groupId: String!, $name: String!, $cols: JSON!) {
          create_item(board_id: $boardId, group_id: $groupId, item_name: $name, column_values: $cols) { id }
        }`,
        {
          variables: {
            boardId: BDESE_ANNUAL_BOARD_ID,
            groupId: BDESE_ANNUAL_DEFAULT_GROUP,
            name: `BDESE ${year}`,
            cols: JSON.stringify(colVals),
          },
        }
      );
    }
    annualUpserted = true;
  }

  // 3. Synchronisation des tableaux structurés natifs lus par le Hub (TOUJOURS synchronisés, sans doublon)
  // 3a. Absentéisme Motifs & Durées (5109931143)
  if (parsed.absences.length > 0) {
    try {
      options?.onProgress?.(`Synchronisation détail Absentéisme (${parsed.absences.length} lignes)…`);
      const snap = await fetchBoardKeys(monday, BDESE_ABSENCES_BOARD_ID, []);
      const existingByName = new Map(snap.items.map((it) => [it.name.trim().toUpperCase(), it.id]));
      const grp = await ensureBoardYearGroup(monday, BDESE_ABSENCES_BOARD_ID, year, snap.groupsByYear);
      const rows = parsed.absences.map((a: BdeseAbsenceRow) => {
        const itemName = `${a.monthLabel} — ${a.motif}`;
        return {
          existingId: existingByName.get(itemName.trim().toUpperCase()),
          groupId: grp,
          name: itemName,
          cols: {
            [BDESE_ABSENCES_COLS.year]: String(a.year),
            [BDESE_ABSENCES_COLS.month]: String(a.month),
            [BDESE_ABSENCES_COLS.monthLabel]: a.monthLabel,
            [BDESE_ABSENCES_COLS.motif]: a.motif,
            [BDESE_ABSENCES_COLS.categorie]: a.categorie,
            [BDESE_ABSENCES_COLS.salaries]: String(a.salaries),
            [BDESE_ABSENCES_COLS.nbAbsences]: String(a.nbAbsences),
            [BDESE_ABSENCES_COLS.lt7]: String(a.lt7),
            [BDESE_ABSENCES_COLS.lt42]: String(a.lt42),
            [BDESE_ABSENCES_COLS.gt42]: String(a.gt42),
            [BDESE_ABSENCES_COLS.gt6m]: String(a.gt6m),
            [BDESE_ABSENCES_COLS.jours]: String(a.jours),
            [BDESE_ABSENCES_COLS.heures]: String(a.heures),
          },
        };
      });
      detailRowsSynced += await runBatchedUpsert(monday, BDESE_ABSENCES_BOARD_ID, rows, 15);
    } catch (err: any) {
      detailWarnings.push(`Tableau Absentéisme : ${err?.message || 'non mis à jour'}`);
    }
  }

  // 3b. Démographie, Qualifications & Sorties (5109931146)
  if (parsed.annual && finalAnnual) {
    try {
      options?.onProgress?.('Synchronisation Démographie, Qualifications & Égalité H/F…');
      const snap = await fetchBoardKeys(monday, BDESE_DEMO_BOARD_ID, [BDESE_DEMO_COLS.year, BDESE_DEMO_COLS.dimension]);
      const existingKeyMap = new Map(
        snap.items.map((it) => [
          `${it.cols[BDESE_DEMO_COLS.year] || ''}|${(it.cols[BDESE_DEMO_COLS.dimension] || '').toUpperCase()}|${it.name.trim().toUpperCase()}`,
          it.id,
        ])
      );

      const eq = finalAnnual.detail.egalitePro;
      const pct = (n: number, d: number) => (d > 0 ? round1((n / d) * 100) : 0);
      const ecart = (rH?: number, rF?: number) => (rH && rF && rH > 0 ? round1(((rF - rH) / rH) * 100) : 0);
      const totalSorties = finalAnnual.detail.motifsSortie.reduce((s, m) => s + m.count, 0) || 1;

      const demoRows: Array<{ existingId?: string; groupId: string; name: string; cols: Record<string, any> }> = [];
      const pushDemo = (groupId: string, dimension: string, name: string, cols: Record<string, any>) => {
        const key = `${year}|${dimension.toUpperCase()}|${name.trim().toUpperCase()}`;
        demoRows.push({
          existingId: existingKeyMap.get(key),
          groupId,
          name,
          cols: {
            [BDESE_DEMO_COLS.year]: String(year),
            [BDESE_DEMO_COLS.dimension]: dimension,
            ...cols,
          },
        });
      };

      for (const x of finalAnnual.detail.agePyramid || []) {
        pushDemo(BDESE_DEMO_GROUPS.age, 'Pyramide des âges', x.tranche, {
          [BDESE_DEMO_COLS.total]: String(x.total),
          [BDESE_DEMO_COLS.h]: String(x.h),
          [BDESE_DEMO_COLS.f]: String(x.f),
          [BDESE_DEMO_COLS.pct]: String(x.pct),
          [BDESE_DEMO_COLS.detail]: `${x.h} H · ${x.f} F`,
        });
      }
      for (const x of finalAnnual.detail.seniorityBuckets || []) {
        pushDemo(BDESE_DEMO_GROUPS.seniority, 'Ancienneté', x.tranche, {
          [BDESE_DEMO_COLS.total]: String(x.total),
          [BDESE_DEMO_COLS.h]: String(x.h),
          [BDESE_DEMO_COLS.f]: String(x.f),
          [BDESE_DEMO_COLS.pct]: String(x.pct),
          [BDESE_DEMO_COLS.detail]: `${x.h} H · ${x.f} F`,
        });
      }
      for (const x of finalAnnual.detail.qualifications || []) {
        pushDemo(BDESE_DEMO_GROUPS.qualification, 'Qualification', x.label, {
          [BDESE_DEMO_COLS.total]: String(x.total),
          [BDESE_DEMO_COLS.h]: String(x.h),
          [BDESE_DEMO_COLS.f]: String(x.f),
          [BDESE_DEMO_COLS.pct]: String(x.pct),
          [BDESE_DEMO_COLS.detail]: `${x.h} H · ${x.f} F`,
        });
      }
      for (const x of finalAnnual.detail.motifsSortie || []) {
        pushDemo(BDESE_DEMO_GROUPS.sortie, 'Motif de sortie', x.motif, {
          [BDESE_DEMO_COLS.total]: String(x.count),
          [BDESE_DEMO_COLS.pct]: String(pct(x.count, totalSorties)),
          [BDESE_DEMO_COLS.detail]: 'Salariés sortis',
        });
      }
      const eqEntries = [
        { label: 'Effectif Total au 31/12', h: eq.totalH, f: eq.totalF, rH: eq.remMensuelleEstH, rF: eq.remMensuelleEstF },
        { label: 'Contrats CDI', h: eq.cdiH, f: eq.cdiF },
        { label: 'Contrats CDD', h: eq.cddH, f: eq.cddF },
        { label: 'Temps Plein (≥ 151,6 h)', h: eq.tempsPleinH, f: eq.tempsPleinF, rH: eq.remTpH, rF: eq.remTpF },
        { label: 'Temps Partiel (< 151,6 h)', h: eq.tempsPartielH, f: eq.tempsPartielF, rH: eq.remPartielH, rF: eq.remPartielF },
        { label: 'Ouvriers (07)', h: eq.ouvriersH, f: eq.ouvriersF, rH: eq.remOuvriersH, rF: eq.remOuvriersF },
        { label: 'Employés (06)', h: eq.employesH, f: eq.employesF, rH: eq.remEmployesH, rF: eq.remEmployesF },
        { label: 'Agents de Maîtrise (05)', h: eq.maitriseH, f: eq.maitriseF },
      ];
      for (const row of eqEntries) {
        const sum = row.h + row.f;
        const pctF = pct(row.f, sum);
        const cols: Record<string, any> = {
          [BDESE_DEMO_COLS.total]: String(sum),
          [BDESE_DEMO_COLS.h]: String(row.h),
          [BDESE_DEMO_COLS.f]: String(row.f),
          [BDESE_DEMO_COLS.pct]: String(pctF),
          [BDESE_DEMO_COLS.detail]: `${pctF} % Femmes`,
        };
        if (row.rH) cols[BDESE_DEMO_COLS.remH] = String(row.rH);
        if (row.rF) cols[BDESE_DEMO_COLS.remF] = String(row.rF);
        if (row.rH && row.rF) cols[BDESE_DEMO_COLS.ecartHF] = String(ecart(row.rH, row.rF));
        pushDemo(BDESE_DEMO_GROUPS.egalite, 'Égalité Pro H/F', row.label, cols);
      }

      detailRowsSynced += await runBatchedUpsert(monday, BDESE_DEMO_BOARD_ID, demoRows, 15);
    } catch (err: any) {
      detailWarnings.push(`Tableau Démographie : ${err?.message || 'non mis à jour'}`);
    }
  }

  // 4. Archives détaillées optionnelles (Contrats par mois & Base Salariés RH — cochées par défaut)
  if (syncDetailBoards) {
    // 4a. Effectifs & Paie par Contrat (5109931138)
    if (parsed.contracts.length > 0) {
      try {
        options?.onProgress?.(`Synchronisation détail Contrats & Paie (${parsed.contracts.length} lignes)…`);
        const snap = await fetchBoardKeys(monday, BDESE_CONTRACTS_BOARD_ID, []);
        const existingByName = new Map(snap.items.map((it) => [it.name.trim().toUpperCase(), it.id]));
        const grp = await ensureBoardYearGroup(monday, BDESE_CONTRACTS_BOARD_ID, year, snap.groupsByYear);
        const rows = parsed.contracts.map((c: BdeseContractRow) => {
          const itemName = `${c.monthLabel} — ${c.contrat}`;
          return {
            existingId: existingByName.get(itemName.trim().toUpperCase()),
            groupId: grp,
            name: itemName,
            cols: {
              [BDESE_CONTRACTS_COLS.year]: String(c.year),
              [BDESE_CONTRACTS_COLS.month]: String(c.month),
              [BDESE_CONTRACTS_COLS.monthLabel]: c.monthLabel,
              [BDESE_CONTRACTS_COLS.contrat]: c.contrat,
              [BDESE_CONTRACTS_COLS.effM1]: String(c.effM1),
              [BDESE_CONTRACTS_COLS.entrees]: String(c.entrees),
              [BDESE_CONTRACTS_COLS.sorties]: String(c.sorties),
              [BDESE_CONTRACTS_COLS.nbBulletins]: String(c.nbBulletins),
              [BDESE_CONTRACTS_COLS.effFin]: String(c.effFin),
              [BDESE_CONTRACTS_COLS.etp]: String(c.etp),
              [BDESE_CONTRACTS_COLS.handicapes]: String(c.handicapes),
              [BDESE_CONTRACTS_COLS.tauxMoyen]: String(c.tauxMoyen),
              [BDESE_CONTRACTS_COLS.ageMoyen]: String(c.ageMoyen),
              [BDESE_CONTRACTS_COLS.hSupp]: String(c.hSupp),
              [BDESE_CONTRACTS_COLS.hComp]: String(c.hComp),
              [BDESE_CONTRACTS_COLS.remMoy]: String(c.remMoy),
            },
          };
        });
        detailRowsSynced += await runBatchedUpsert(monday, BDESE_CONTRACTS_BOARD_ID, rows, 15);
      } catch (err: any) {
        detailWarnings.push(`Tableau Contrats : ${err?.message || 'non mis à jour'}`);
      }
    }

    // 4b. Base Salariés Source RH (5109931148)
    if (parsed.employees.length > 0) {
      try {
        options?.onProgress?.(`Synchronisation Base Salariés RH (${parsed.employees.length} fiches)…`);
        const snap = await fetchBoardKeys(monday, BDESE_EMPLOYEES_BOARD_ID, [
          BDESE_EMPLOYEES_COLS.year,
          BDESE_EMPLOYEES_COLS.code,
        ]);
        const existingEmpMap = new Map(
          snap.items.map((it) => [
            `${it.cols[BDESE_EMPLOYEES_COLS.year] || ''}|${(it.cols[BDESE_EMPLOYEES_COLS.code] || '').toUpperCase()}`,
            it.id,
          ])
        );
        // Créer automatiquement des groupes dédiés par exercice (ex: "Salariés Actifs (2027)" / "Salariés Sortis (2027)")
        const activeGroupId =
          year === 2026
            ? BDESE_EMPLOYEES_GROUPS.active
            : await ensureNamedGroup(
                monday,
                BDESE_EMPLOYEES_BOARD_ID,
                snap.groupsByTitle,
                `Salariés Actifs (${year})`,
                BDESE_EMPLOYEES_GROUPS.active
              );
        const exitedGroupId =
          year === 2026
            ? BDESE_EMPLOYEES_GROUPS.exited
            : await ensureNamedGroup(
                monday,
                BDESE_EMPLOYEES_BOARD_ID,
                snap.groupsByTitle,
                `Salariés Sortis (${year})`,
                BDESE_EMPLOYEES_GROUPS.exited
              );

        const empRows = parsed.employees.map((e: BdeseEmployeeRow) => {
          const cols: Record<string, any> = {
            [BDESE_EMPLOYEES_COLS.year]: String(e.year),
            [BDESE_EMPLOYEES_COLS.code]: e.code,
            [BDESE_EMPLOYEES_COLS.sexe]: e.sexe,
            [BDESE_EMPLOYEES_COLS.age]: String(e.age),
            [BDESE_EMPLOYEES_COLS.qualification]: e.qualification,
            [BDESE_EMPLOYEES_COLS.statutConv]: e.statutConv,
            [BDESE_EMPLOYEES_COLS.profil]: e.profil,
            [BDESE_EMPLOYEES_COLS.anciennete]: String(e.anciennete),
            [BDESE_EMPLOYEES_COLS.nationalite]: e.nationalite,
            [BDESE_EMPLOYEES_COLS.motifSortie]: e.motifSortie,
            [BDESE_EMPLOYEES_COLS.contrat]: e.contrat,
            [BDESE_EMPLOYEES_COLS.duree]: String(e.duree),
            [BDESE_EMPLOYEES_COLS.embauches]: String(e.embauches),
            [BDESE_EMPLOYEES_COLS.stc]: String(e.stc),
            [BDESE_EMPLOYEES_COLS.rqth]: e.rqth,
            [BDESE_EMPLOYEES_COLS.doeth]: String(e.doeth),
            [BDESE_EMPLOYEES_COLS.maj50]: String(e.maj50),
            [BDESE_EMPLOYEES_COLS.totalDoeth]: String(e.totalDoeth),
            [BDESE_EMPLOYEES_COLS.moisPres]: String(e.moisPres),
            [BDESE_EMPLOYEES_COLS.moyenne]: String(e.moyenne),
            [BDESE_EMPLOYEES_COLS.brutAbattu]: String(e.brutAbattu),
            [BDESE_EMPLOYEES_COLS.baseCdd]: String(e.baseCdd),
          };
          if (e.dob) cols[BDESE_EMPLOYEES_COLS.dob] = { date: e.dob };
          if (e.entree) cols[BDESE_EMPLOYEES_COLS.entree] = { date: e.entree };
          if (e.sortie) cols[BDESE_EMPLOYEES_COLS.sortie] = { date: e.sortie };
          return {
            existingId: existingEmpMap.get(`${e.year}|${e.code.toUpperCase()}`),
            groupId: e.isActive ? activeGroupId : exitedGroupId,
            name: e.nom,
            cols,
          };
        });
        detailRowsSynced += await runBatchedUpsert(monday, BDESE_EMPLOYEES_BOARD_ID, empRows, 20);
      } catch (err: any) {
        detailWarnings.push(`Base Salariés RH : ${err?.message || 'non mise à jour'}`);
      }
    }
  }

  // 5. Synchronisation en cascade RGPD -> 👥 Liste des Salariés (5108574616) + 🎂 Anniversaires (5108873404)
  let rhCascade: RhCascadeSyncResult | undefined;
  if (syncRhAndBirthdays && parsed.employees.length > 0) {
    rhCascade = await syncEmployeesToRhAndBirthdays(
      monday,
      parsed.employees.map((e) => ({ nom: e.nom, dob: e.dob, isActive: e.isActive })),
      options?.onProgress
    );
    if (rhCascade.warnings.length > 0) {
      detailWarnings.push(...rhCascade.warnings);
    }
  }

  return { monthsUpserted, annualUpserted, detailRowsSynced, detailWarnings, rhCascade };
}

export function exportBdeseToExcel(
  year: number,
  monthly: BdeseMonthlyRecord[],
  annual?: BdeseAnnualRecord
) {
  const wb = XLSX.utils.book_new();

  // Feuille 1 : Suivi Mensuel
  const monthlyRows = monthly.map((m) => ({
    Mois: m.name,
    'Effectif Total': m.effTotal ?? '',
    'Effectif CDI': m.effCdi ?? '',
    'Effectif CDD': m.effCdd ?? '',
    'Dont CDDR (Rempl.)': m.effCddr ?? '',
    'Dont CDDS (Surcroît)': m.effCdds ?? '',
    Stagiaires: m.effStage ?? 0,
    'Nb Bulletins Paie': m.nbBulletins ?? '',
    'ETP Mensuel': m.etp ?? '',
    'Heures Comp.': m.heuresComp ?? '',
    'Entrées CDI': m.inCdi ?? 0,
    'Sorties CDI': m.outCdi ?? 0,
    'Entrées CDD': m.inCdd ?? 0,
    'Sorties CDD': m.outCdd ?? 0,
    'Turnover CDI (%)': m.turnoverCdi ?? '',
    'Heures Théoriques': m.hTheo ?? '',
    'Heures Abs. Globales': m.absGlobalH ?? '',
    'Taux Abs. Global (%)': m.tauxGlobal ?? '',
    'Heures Abs. Subies': m.absSubiH ?? '',
    'Taux Abs. Subi (%)': m.tauxSubi ?? '',
    'Handicapés CDI': m.handicapesCdi ?? '',
    'Taux OETH (%)': m.tauxOeth ?? '',
    'Âge Moyen CDI': m.ageCdi ?? '',
    'Rémunération Moy. CDI (€)': m.remCdi ?? '',
  }));
  const wsMonthly = XLSX.utils.json_to_sheet(monthlyRows);
  XLSX.utils.book_append_sheet(wb, wsMonthly, `Suivi Mensuel ${year}`);

  // Feuille 2 : Synthèse Annuelle
  if (annual) {
    const annualRows = [
      { Indicateur: 'Effectif Total au 31/12', Valeur: annual.eff3112Total },
      { Indicateur: 'Effectif CDI au 31/12', Valeur: annual.eff3112Cdi },
      { Indicateur: 'Effectif CDD au 31/12', Valeur: annual.eff3112Cdd },
      { Indicateur: 'ETP Total au 31/12', Valeur: annual.etp3112Total },
      { Indicateur: 'ETP CDI au 31/12', Valeur: annual.etp3112Cdi },
      { Indicateur: 'ETP CDD au 31/12', Valeur: annual.etp3112Cdd },
      { Indicateur: 'Effectif Moyen Annuel Total', Valeur: annual.effMoyTotal },
      { Indicateur: 'Effectif Moyen Annuel CDI', Valeur: annual.effMoyCdi },
      { Indicateur: 'Effectif Moyen Annuel CDD', Valeur: annual.effMoyCdd },
      { Indicateur: 'Effectif Moyen Temps Plein', Valeur: annual.effMoyTp },
      { Indicateur: 'Effectif Moyen Temps Partiel', Valeur: annual.effMoyPartiel },
      { Indicateur: 'Ouvriers (au 31/12)', Valeur: annual.ouvriers },
      { Indicateur: 'Employés (au 31/12)', Valeur: annual.employes },
      { Indicateur: 'Agents de Maîtrise (au 31/12)', Valeur: annual.agentsMaitrise },
      { Indicateur: 'Effectif Temps Plein (au 31/12)', Valeur: annual.activeTpCount },
      { Indicateur: 'Effectif Temps Partiel (au 31/12)', Valeur: annual.activePartielCount },
      { Indicateur: 'Part du Temps Partiel (%)', Valeur: annual.partTempsPartiel },
      { Indicateur: 'Durée Moyenne Temps Partiel (h/sem)', Valeur: annual.dureeMoyPartiel },
      { Indicateur: 'Temps Partiel Hommes', Valeur: annual.partielH },
      { Indicateur: 'Temps Partiel Femmes', Valeur: annual.partielF },
      { Indicateur: 'Âge Moyen Actifs (ans)', Valeur: annual.ageMoyenActifs ?? '' },
      { Indicateur: 'Ancienneté Moyenne Actifs (ans)', Valeur: annual.ancienneteMoyenne ?? '' },
      { Indicateur: 'Masse Salariale Brute Abattue (€)', Valeur: annual.masseSalarialeBrute ?? '' },
      { Indicateur: 'Taux de Turnover CDI Annuel (%)', Valeur: annual.turnoverAnnuel },
      { Indicateur: 'Total Entrées CDI', Valeur: annual.inCdiYear },
      { Indicateur: 'Total Entrées CDD', Valeur: annual.inCddYear },
      { Indicateur: 'Total Sorties CDI', Valeur: annual.outCdiYear },
      { Indicateur: 'Total Sorties CDD', Valeur: annual.outCddYear },
      { Indicateur: 'Contrats Embauches (Année)', Valeur: annual.nbEmbauchesContrats ?? '' },
      { Indicateur: 'Soldes de Tout Compte (STC)', Valeur: annual.nbStc ?? '' },
      { Indicateur: 'Effectif DOETH (Unités)', Valeur: annual.doeth },
      { Indicateur: 'Nb Salariés RQTH', Valeur: annual.nbRqth ?? '' },
      { Indicateur: 'Effectif Seniors +50 ans (au 31/12)', Valeur: annual.seniors50 },
    ];
    const wsAnnual = XLSX.utils.json_to_sheet(annualRows);
    XLSX.utils.book_append_sheet(wb, wsAnnual, `Synthèse ${year}`);

    // Feuille 3 : Pyramide des âges & Ancienneté
    if ((annual.detail.agePyramid?.length || 0) > 0 || (annual.detail.seniorityBuckets?.length || 0) > 0) {
      const demoSheetRows = [
        ...(annual.detail.agePyramid || []).map((x) => ({
          Dimension: 'Pyramide des âges',
          Tranche: x.tranche,
          Total: x.total,
          Hommes: x.h,
          Femmes: x.f,
          'Part (%)': x.pct,
        })),
        ...(annual.detail.seniorityBuckets || []).map((x) => ({
          Dimension: 'Ancienneté',
          Tranche: x.tranche,
          Total: x.total,
          Hommes: x.h,
          Femmes: x.f,
          'Part (%)': x.pct,
        })),
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(demoSheetRows), 'Pyramide & Ancienneté');
    }

    // Feuille 4 : Qualifications
    if ((annual.detail.qualifications?.length || 0) > 0) {
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          (annual.detail.qualifications || []).map((q) => ({
            Qualification: q.label,
            Total: q.total,
            Hommes: q.h,
            Femmes: q.f,
            'Part (%)': q.pct,
          }))
        ),
        'Qualifications'
      );
    }

    // Feuille 5 : Motifs de Sortie
    if (annual.detail.motifsSortie.length > 0) {
      const wsMotifs = XLSX.utils.json_to_sheet(
        annual.detail.motifsSortie.map((m) => ({ 'Motif de sortie': m.motif, Nombre: m.count }))
      );
      XLSX.utils.book_append_sheet(wb, wsMotifs, 'Motifs de Sortie');
    }

    // Feuille 6 : Égalité Pro H-F
    const eq = annual.detail.egalitePro;
    const diffPct = (rH?: number, rF?: number) =>
      rH && rF && rH > 0 ? round1(((rF - rH) / rH) * 100) : '';
    const wsEq = XLSX.utils.json_to_sheet([
      {
        Catégorie: 'Effectif Total au 31/12',
        Hommes: eq.totalH,
        Femmes: eq.totalF,
        'Rém. Est. H (€)': eq.remMensuelleEstH,
        'Rém. Est. F (€)': eq.remMensuelleEstF,
        'Écart F vs H (%)': diffPct(eq.remMensuelleEstH, eq.remMensuelleEstF),
      },
      { Catégorie: 'CDI', Hommes: eq.cdiH, Femmes: eq.cdiF },
      { Catégorie: 'CDD', Hommes: eq.cddH, Femmes: eq.cddF },
      {
        Catégorie: 'Temps Plein (≥ 151,6 h)',
        Hommes: eq.tempsPleinH,
        Femmes: eq.tempsPleinF,
        'Rém. Est. H (€)': eq.remTpH ?? '',
        'Rém. Est. F (€)': eq.remTpF ?? '',
        'Écart F vs H (%)': diffPct(eq.remTpH, eq.remTpF),
      },
      {
        Catégorie: 'Temps Partiel (< 151,6 h)',
        Hommes: eq.tempsPartielH,
        Femmes: eq.tempsPartielF,
        'Rém. Est. H (€)': eq.remPartielH ?? '',
        'Rém. Est. F (€)': eq.remPartielF ?? '',
        'Écart F vs H (%)': diffPct(eq.remPartielH, eq.remPartielF),
      },
      {
        Catégorie: 'Ouvriers (07)',
        Hommes: eq.ouvriersH,
        Femmes: eq.ouvriersF,
        'Rém. Est. H (€)': eq.remOuvriersH ?? '',
        'Rém. Est. F (€)': eq.remOuvriersF ?? '',
        'Écart F vs H (%)': diffPct(eq.remOuvriersH, eq.remOuvriersF),
      },
      {
        Catégorie: 'Employés (06)',
        Hommes: eq.employesH,
        Femmes: eq.employesF,
        'Rém. Est. H (€)': eq.remEmployesH ?? '',
        'Rém. Est. F (€)': eq.remEmployesF ?? '',
        'Écart F vs H (%)': diffPct(eq.remEmployesH, eq.remEmployesF),
      },
      { Catégorie: 'Agents de Maîtrise (05)', Hommes: eq.maitriseH, Femmes: eq.maitriseF },
    ]);
    XLSX.utils.book_append_sheet(wb, wsEq, 'Égalité Pro H-F');
  }

  // Feuille 7 : Absentéisme (Motifs & Durées cumulées)
  const absAcc = new Map<string, { motif: string; heures: number; jours: number; nbAbsences: number; lt7: number; lt42: number; gt42: number; gt6m: number }>();
  for (const m of monthly) {
    for (const b of m.breakdown || []) {
      const cur = absAcc.get(b.motif);
      if (cur) {
        cur.heures = round2(cur.heures + b.heures);
        cur.jours = round2(cur.jours + b.jours);
        cur.nbAbsences += b.nbAbsences || 0;
        cur.lt7 += b.lt7 || 0;
        cur.lt42 += b.lt42 || 0;
        cur.gt42 += b.gt42 || 0;
        cur.gt6m += b.gt6m || 0;
      } else {
        absAcc.set(b.motif, {
          motif: b.motif,
          heures: b.heures,
          jours: b.jours,
          nbAbsences: b.nbAbsences || 0,
          lt7: b.lt7 || 0,
          lt42: b.lt42 || 0,
          gt42: b.gt42 || 0,
          gt6m: b.gt6m || 0,
        });
      }
    }
  }
  if (absAcc.size > 0) {
    const absRows = Array.from(absAcc.values())
      .sort((a, b) => b.heures - a.heures)
      .map((x) => ({
        Motif: x.motif,
        'Nb Absences': x.nbAbsences,
        '< 7 jours': x.lt7,
        '< 42 jours': x.lt42,
        'Longue durée (> 42 j)': x.gt42,
        '> 6 mois': x.gt6m,
        Jours: x.jours,
        Heures: x.heures,
      }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(absRows), 'Absentéisme Durées');
  }

  XLSX.writeFile(wb, `BDESE_Groupe_Facility_${year}.xlsx`);
}
