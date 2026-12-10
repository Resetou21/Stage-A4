import * as XLSX from 'xlsx';
import type {
  AbsenceMotifEntry,
  BdeseAnnualDetail,
  BdeseAnnualRecord,
  BdeseMonthlyRecord,
  BdeseParseResult,
} from './bdeseParser';

export const BDESE_WORKSPACE_ID = '8524206';
export const BDESE_MONTHLY_BOARD_ID = '5109854819';
export const BDESE_ANNUAL_BOARD_ID = '5109854823';
export const BDESE_ANNUAL_DEFAULT_GROUP = 'group_mm9xk93s';

export const BDESE_MONTHLY_COLS = {
  year: 'numeric_mm9x6px2',
  month: 'numeric_mm9xcf8a',
  effTotal: 'numeric_mm9xcry0',
  effCdi: 'numeric_mm9x8znk',
  effCdd: 'numeric_mm9xb97t',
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
  detailJson: 'long_text_mm9xgsd3',
} as const;

export interface BdeseLoadedData {
  monthly: BdeseMonthlyRecord[];
  annual: BdeseAnnualRecord[];
  monthlyGroupsByYear: Record<number, string>;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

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
  }`;

  const res: any = await monday.api(query);
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de lire les tableaux BDESE.');
  }

  const mBoard = res?.data?.monthlyBoard?.[0];
  const aBoard = res?.data?.annualBoard?.[0];

  const monthlyGroupsByYear: Record<number, string> = {};
  for (const g of mBoard?.groups || []) {
    const m = String(g.title || '').match(/\b(202\d|203\d)\b/);
    if (m) monthlyGroupsByYear[Number(m[1])] = String(g.id);
  }

  const monthly: BdeseMonthlyRecord[] = (mBoard?.items_page?.items || [])
    .map((it: any) => {
      const map = new Map<string, any>();
      (it.column_values || []).forEach((c: any) => map.set(c.id, c));
      let breakdown: AbsenceMotifEntry[] = [];
      const rawJson = parseLongText(map.get(BDESE_MONTHLY_COLS.detailJson));
      if (rawJson) {
        try {
          const p = JSON.parse(rawJson);
          if (Array.isArray(p)) breakdown = p;
        } catch {}
      }
      return {
        itemId: String(it.id),
        name: String(it.name || ''),
        year: parseNum(map.get(BDESE_MONTHLY_COLS.year)),
        month: parseNum(map.get(BDESE_MONTHLY_COLS.month)),
        effTotal: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effTotal)),
        effCdi: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effCdi)),
        effCdd: parseOptionalNum(map.get(BDESE_MONTHLY_COLS.effCdd)),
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
              monthsImported: p.monthsImported,
              sourceYear: p.sourceYear,
              updatedAt: p.updatedAt,
            };
          }
        } catch {}
      }
      return {
        itemId: String(it.id),
        name: String(it.name || ''),
        year: parseNum(map.get(BDESE_ANNUAL_COLS.year)),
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
        detail,
      } as BdeseAnnualRecord;
    })
    .filter((a: BdeseAnnualRecord) => a.year > 2000)
    .sort((a: BdeseAnnualRecord, b: BdeseAnnualRecord) => b.year - a.year);

  return { monthly, annual, monthlyGroupsByYear };
}

async function ensureYearGroup(
  monday: any,
  year: number,
  groupsByYear: Record<number, string>
): Promise<string> {
  if (groupsByYear[year]) return groupsByYear[year];
  const res: any = await monday.api(
    `mutation ($boardId: ID!, $name: String!) {
      create_group(board_id: $boardId, group_name: $name) { id }
    }`,
    { variables: { boardId: BDESE_MONTHLY_BOARD_ID, name: String(year) } }
  );
  const newId = res?.data?.create_group?.id ? String(res.data.create_group.id) : 'topics';
  groupsByYear[year] = newId;
  return newId;
}

export async function upsertBdeseImport(
  monday: any,
  parsed: BdeseParseResult,
  existing: BdeseLoadedData
): Promise<{ monthsUpserted: number; annualUpserted: boolean }> {
  const year = parsed.year;
  const groupsCopy = { ...existing.monthlyGroupsByYear };
  let monthsUpserted = 0;

  // Map des mois existants pour fusion incrémentale (ex: import Absences seul sans écraser Effectifs)
  const existingMonthMap = new Map<string, BdeseMonthlyRecord>();
  existing.monthly.forEach((m) => existingMonthMap.set(`${m.year}-${m.month}`, m));

  const updatedYearMonths = new Map<number, BdeseMonthlyRecord>();
  existing.monthly
    .filter((m) => m.year === year)
    .forEach((m) => updatedYearMonths.set(m.month, m));

  if (parsed.monthly.length > 0) {
    const groupId = await ensureYearGroup(monday, year, groupsCopy);
    for (const rec of parsed.monthly) {
      const prev = existingMonthMap.get(`${rec.year}-${rec.month}`);
      const merged: BdeseMonthlyRecord = {
        ...(prev || {}),
        ...rec,
      };
      // Recalculer automatiquement les taux d'absentéisme si hTheo provient de l'existant ou du nouvel import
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
      if (merged.breakdown && merged.breakdown.length > 0) {
        colVals[BDESE_MONTHLY_COLS.detailJson] = { text: JSON.stringify(merged.breakdown) };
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

  // Mettre à jour la synthèse annuelle (soit import Tableau salariés, soit recalcul mouvements/turnover annuels)
  const existingAnnual = existing.annual.find((a) => a.year === year);
  let annualUpserted = false;

  if (parsed.annual || existingAnnual) {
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

    const baseAnnual = parsed.annual || existingAnnual!;
    const finalAnnual: BdeseAnnualRecord = {
      ...baseAnnual,
      turnoverAnnuel,
      inCdiYear,
      inCddYear,
      outCdiYear,
      outCddYear,
      detail: {
        ...baseAnnual.detail,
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
      [BDESE_ANNUAL_COLS.detailJson]: { text: JSON.stringify(finalAnnual.detail) },
    };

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

  return { monthsUpserted, annualUpserted };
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
    Stagiaires: m.effStage ?? 0,
    'ETP Mensuel': m.etp ?? '',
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
      { Indicateur: 'Taux de Turnover CDI Annuel (%)', Valeur: annual.turnoverAnnuel },
      { Indicateur: 'Total Entrées CDI', Valeur: annual.inCdiYear },
      { Indicateur: 'Total Entrées CDD', Valeur: annual.inCddYear },
      { Indicateur: 'Total Sorties CDI', Valeur: annual.outCdiYear },
      { Indicateur: 'Total Sorties CDD', Valeur: annual.outCddYear },
      { Indicateur: 'Effectif DOETH', Valeur: annual.doeth },
      { Indicateur: 'Effectif Seniors +50 ans (au 31/12)', Valeur: annual.seniors50 },
    ];
    const wsAnnual = XLSX.utils.json_to_sheet(annualRows);
    XLSX.utils.book_append_sheet(wb, wsAnnual, `Synthèse ${year}`);

    if (annual.detail.motifsSortie.length > 0) {
      const wsMotifs = XLSX.utils.json_to_sheet(
        annual.detail.motifsSortie.map((m) => ({ 'Motif de sortie': m.motif, Nombre: m.count }))
      );
      XLSX.utils.book_append_sheet(wb, wsMotifs, 'Motifs de Sortie');
    }

    const eq = annual.detail.egalitePro;
    const wsEq = XLSX.utils.json_to_sheet([
      { Catégorie: 'Effectif Total au 31/12', Hommes: eq.totalH, Femmes: eq.totalF },
      { Catégorie: 'CDI', Hommes: eq.cdiH, Femmes: eq.cdiF },
      { Catégorie: 'CDD', Hommes: eq.cddH, Femmes: eq.cddF },
      { Catégorie: 'Temps Plein', Hommes: eq.tempsPleinH, Femmes: eq.tempsPleinF },
      { Catégorie: 'Temps Partiel', Hommes: eq.tempsPartielH, Femmes: eq.tempsPartielF },
      { Catégorie: 'Ouvriers', Hommes: eq.ouvriersH, Femmes: eq.ouvriersF },
      { Catégorie: 'Employés', Hommes: eq.employesH, Femmes: eq.employesF },
      { Catégorie: 'Agents de Maîtrise', Hommes: eq.maitriseH, Femmes: eq.maitriseF },
      { Catégorie: 'Rémunération Mensuelle Estimée (€)', Hommes: eq.remMensuelleEstH, Femmes: eq.remMensuelleEstF },
    ]);
    XLSX.utils.book_append_sheet(wb, wsEq, 'Égalité Pro H-F');
  }

  XLSX.writeFile(wb, `BDESE_Groupe_Facility_${year}.xlsx`);
}
