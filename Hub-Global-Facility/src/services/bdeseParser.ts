import * as XLSX from 'xlsx';
import JSZip from 'jszip';

export interface AbsenceMotifEntry {
  motif: string;
  heures: number;
  jours: number;
  salaries: number;
}

export interface BdeseMonthlyRecord {
  itemId?: string;
  year: number;
  month: number; // 1..12
  name: string; // ex: "Janvier 2026"
  effTotal?: number;
  effCdi?: number;
  effCdd?: number;
  effStage?: number;
  etp?: number;
  inCdi?: number;
  outCdi?: number;
  inCdd?: number;
  outCdd?: number;
  turnoverCdi?: number;
  hTheo?: number;
  absGlobalH?: number;
  tauxGlobal?: number;
  absSubiH?: number;
  tauxSubi?: number;
  ageCdi?: number;
  remCdi?: number;
  breakdown?: AbsenceMotifEntry[];
}

export interface MotifSortieEntry {
  motif: string;
  count: number;
}

export interface EgaliteProDetail {
  totalH: number;
  totalF: number;
  cdiH: number;
  cdiF: number;
  cddH: number;
  cddF: number;
  tempsPleinH: number;
  tempsPleinF: number;
  tempsPartielH: number;
  tempsPartielF: number;
  ouvriersH: number;
  ouvriersF: number;
  employesH: number;
  employesF: number;
  maitriseH: number;
  maitriseF: number;
  remMensuelleEstH: number;
  remMensuelleEstF: number;
}

export interface BdeseAnnualDetail {
  motifsSortie: MotifSortieEntry[];
  egalitePro: EgaliteProDetail;
  monthsImported?: number;
  sourceYear?: number;
  updatedAt?: string;
}

export interface BdeseAnnualRecord {
  itemId?: string;
  year: number;
  name: string; // ex: "BDESE 2026"
  eff3112Total: number;
  eff3112Cdi: number;
  eff3112Cdd: number;
  etp3112Total: number;
  etp3112Cdi: number;
  etp3112Cdd: number;
  effMoyTotal: number;
  effMoyCdi: number;
  effMoyCdd: number;
  effMoyTp: number;
  effMoyPartiel: number;
  ouvriers: number;
  employes: number;
  agentsMaitrise: number;
  activeTpCount: number;
  activePartielCount: number;
  partTempsPartiel: number;
  dureeMoyPartiel: number;
  partielH: number;
  partielF: number;
  turnoverAnnuel: number;
  inCdiYear: number;
  inCddYear: number;
  outCdiYear: number;
  outCddYear: number;
  doeth: number;
  seniors50: number;
  detail: BdeseAnnualDetail;
}

export interface BdeseParseResult {
  year: number;
  detectedFiles: Array<{
    fileName: string;
    kind: 'salaries' | 'effectif' | 'absences' | 'unknown';
    month?: number;
    year?: number;
  }>;
  monthly: BdeseMonthlyRecord[];
  annual?: BdeseAnnualRecord;
  warnings: string[];
}

export const FRENCH_MONTHS = [
  { num: 1, name: 'Janvier', short: 'Jan', keys: ['JANVIER', 'JAN'] },
  { num: 2, name: 'Février', short: 'Fév', keys: ['FEVRIER', 'FEV'] },
  { num: 3, name: 'Mars', short: 'Mar', keys: ['MARS', 'MAR'] },
  { num: 4, name: 'Avril', short: 'Avr', keys: ['AVRIL', 'AVR'] },
  { num: 5, name: 'Mai', short: 'Mai', keys: ['MAI'] },
  { num: 6, name: 'Juin', short: 'Juin', keys: ['JUIN'] },
  { num: 7, name: 'Juillet', short: 'Juil', keys: ['JUILLET', 'JUIL'] },
  { num: 8, name: 'Août', short: 'Août', keys: ['AOUT', 'AOU'] },
  { num: 9, name: 'Septembre', short: 'Sep', keys: ['SEPTEMBRE', 'SEPT', 'SEP'] },
  { num: 10, name: 'Octobre', short: 'Oct', keys: ['OCTOBRE', 'OCT'] },
  { num: 11, name: 'Novembre', short: 'Nov', keys: ['NOVEMBRE', 'NOV'] },
  { num: 12, name: 'Décembre', short: 'Déc', keys: ['DECEMBRE', 'DEC'] },
] as const;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;

const toNum = (v: unknown): number => {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  if (typeof v === 'string') {
    const clean = v.replace(/\s+/g, '').replace(',', '.');
    const n = parseFloat(clean);
    return Number.isNaN(n) ? 0 : n;
  }
  return 0;
};

const normUp = (s: string) =>
  (s || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

function pickDataSheet(wb: XLSX.WorkBook): XLSX.WorkSheet {
  const nonMonday = wb.SheetNames.find((s) => !s.toLowerCase().includes('monday'));
  return wb.Sheets[nonMonday || wb.SheetNames[0]];
}

function detectYear(text: string): number | undefined {
  const m = (text || '').match(/\b(202\d|203\d)\b/);
  return m ? Number(m[1]) : undefined;
}

function detectMonth(text: string): number | undefined {
  const up = normUp(text);
  for (const mo of FRENCH_MONTHS) {
    if (mo.keys.some((k) => new RegExp(`(^|[^A-Z])${k}([^A-Z]|$)`).test(up) || up.includes(mo.name.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')))) {
      return mo.num;
    }
  }
  return undefined;
}

function detectWorkbookKind(rows: unknown[][]): 'salaries' | 'effectif' | 'absences' | 'unknown' {
  const header = (rows[0] || []).map((c) => normUp(String(c || ''))).join(' | ');
  if (header.includes('MOTIF ABSENCE') || header.includes('NB HEURES ABS')) return 'absences';
  if (header.includes('TYPE CONTRAT') && (header.includes('EFFECTIF M-1') || header.includes('EFFECTIC FIN MOIS') || header.includes('EFFECTIF FIN MOIS'))) {
    return 'effectif';
  }
  if (header.includes('STATUT CONV') || header.includes('NOM DU SALARIE') || header.includes('DOETH')) {
    return 'salaries';
  }
  return 'unknown';
}

export async function parseBdeseFiles(files: File[]): Promise<BdeseParseResult> {
  const extractedEntries: Array<{ fileName: string; buffer: ArrayBuffer }> = [];
  const warnings: string[] = [];

  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      try {
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        const entries = Object.values(zip.files);
        for (const entry of entries) {
          if (entry.dir) continue;
          const cleanName = entry.name.split('/').pop() || entry.name;
          if (cleanName.startsWith('._') || cleanName.startsWith('~$') || entry.name.includes('__MACOSX')) continue;
          if (cleanName.toLowerCase().endsWith('.xlsx') || cleanName.toLowerCase().endsWith('.xls')) {
            const buf = await entry.async('arraybuffer');
            extractedEntries.push({ fileName: cleanName, buffer: buf });
          }
        }
      } catch (err: any) {
        warnings.push(`Archive ZIP « ${file.name} » illisible : ${err?.message || 'erreur inconnue'}`);
      }
    } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      extractedEntries.push({ fileName: file.name, buffer: await file.arrayBuffer() });
    }
  }

  const detectedFiles: BdeseParseResult['detectedFiles'] = [];
  const heuresTheoByMonth = new Map<number, number>();
  const effByMonth = new Map<number, Partial<BdeseMonthlyRecord>>();
  const absByMonth = new Map<number, Partial<BdeseMonthlyRecord>>();
  let detectedYear: number | undefined;
  let employeesRows: unknown[][] | null = null;

  for (const item of extractedEntries) {
    try {
      const wb = XLSX.read(item.buffer, { type: 'array', cellDates: false });
      const ws = pickDataSheet(wb);
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      const kind = detectWorkbookKind(rows);
      const fileYear = detectYear(item.fileName) || detectYear((rows[0] || []).map(String).join(' '));
      if (fileYear && !detectedYear) detectedYear = fileYear;
      const month = detectMonth(item.fileName);

      detectedFiles.push({ fileName: item.fileName, kind, month, year: fileYear });

      if (kind === 'salaries') {
        employeesRows = rows
          .slice(1)
          .filter((r) => String(r[0] || '').trim() !== '' && String(r[1] || '').trim() !== '');

        // Heures théoriques mensuelles (colonnes U=20 .. AF=31, Durée = N=13)
        for (let m = 1; m <= 12; m++) {
          const colIdx = 19 + m;
          let sum = 0;
          for (const r of employeesRows) {
            const v = r[colIdx];
            if (typeof v === 'number' && !Number.isNaN(v) && v > 0) {
              sum += toNum(r[13]);
            }
          }
          if (sum > 0) {
            heuresTheoByMonth.set(m, round2(sum));
          }
        }
      } else if (kind === 'effectif') {
        if (!month) {
          warnings.push(`Mois non reconnu dans le nom du fichier « ${item.fileName} ».`);
          continue;
        }
        let cdiM1 = 0;
        let cdiFin = 0;
        let cdiIn = 0;
        let cdiOut = 0;
        let cdiAge = 0;
        let cdiRem = 0;
        let cddFin = 0;
        let cddIn = 0;
        let cddOut = 0;
        let stageFin = 0;
        let totalFin = 0;
        let totalEtp = 0;

        for (const r of rows.slice(1)) {
          const label = normUp(String(r[0] || ''));
          if (!label) continue;
          if (label.startsWith('TOTAL')) {
            totalFin = toNum(r[5]);
            totalEtp = toNum(r[6]);
          } else if (label.startsWith('01')) {
            cdiM1 += toNum(r[1]);
            cdiIn += toNum(r[2]);
            cdiOut += toNum(r[3]);
            cdiFin += toNum(r[5]);
            cdiAge = toNum(r[9]);
            cdiRem = toNum(r[12]);
          } else if (label.startsWith('02')) {
            cddIn += toNum(r[2]);
            cddOut += toNum(r[3]);
            cddFin += toNum(r[5]);
          } else if (label.includes('STAGE')) {
            stageFin += toNum(r[5]);
          }
        }
        if (!totalFin) totalFin = cdiFin + cddFin + stageFin;
        const avgCdi = (cdiM1 + cdiFin) / 2;
        const turnoverCdi = avgCdi > 0 ? round2((((cdiIn + cdiOut) / 2) / avgCdi) * 100) : 0;

        effByMonth.set(month, {
          effTotal: round2(totalFin),
          effCdi: round2(cdiFin),
          effCdd: round2(cddFin),
          effStage: round2(stageFin),
          etp: round2(totalEtp),
          inCdi: round2(cdiIn),
          outCdi: round2(cdiOut),
          inCdd: round2(cddIn),
          outCdd: round2(cddOut),
          turnoverCdi,
          ageCdi: round1(cdiAge),
          remCdi: round2(cdiRem),
        });
      } else if (kind === 'absences') {
        if (!month) {
          warnings.push(`Mois non reconnu dans le nom du fichier « ${item.fileName} ».`);
          continue;
        }
        let totalAllH = 0;
        let cpH = 0;
        let modH = 0;
        let subiH = 0;
        const breakdown: AbsenceMotifEntry[] = [];

        for (const r of rows.slice(1)) {
          const motif = String(r[0] || '').trim();
          if (!motif) continue;
          const up = normUp(motif);
          if (up === 'SOMME' || up.startsWith('TOTAL')) continue;
          const h = toNum(r[8]);
          const j = toNum(r[7]);
          const nbSal = toNum(r[1]);
          totalAllH += h;
          if (up.includes('(CP)')) cpH += h;
          if (up.includes('(MOD)')) modH += h;
          if (up.includes('(MAL)') || up.includes('(AT)') || up.includes('(INJ)') || up.includes('NON JUSTIFI')) {
            subiH += h;
          }
          if (h > 0) {
            breakdown.push({ motif, heures: round2(h), jours: round2(j), salaries: nbSal });
          }
        }

        const absGlobalH = round2(Math.max(0, totalAllH - cpH - modH));
        const absSubiH = round2(subiH);
        absByMonth.set(month, {
          absGlobalH,
          absSubiH,
          breakdown: breakdown.sort((a, b) => b.heures - a.heures),
        });
      } else {
        warnings.push(`Format non reconnu pour « ${item.fileName} » (ignoré).`);
      }
    } catch (err: any) {
      warnings.push(`Erreur lecture « ${item.fileName} » : ${err?.message || 'inconnue'}`);
    }
  }

  const year = detectedYear || new Date().getFullYear();

  // Fusionner les mois détectés
  const allMonths = new Set<number>([
    ...Array.from(effByMonth.keys()),
    ...Array.from(absByMonth.keys()),
  ]);
  const monthly: BdeseMonthlyRecord[] = Array.from(allMonths)
    .sort((a, b) => a - b)
    .map((m) => {
      const mo = FRENCH_MONTHS[m - 1];
      const e = effByMonth.get(m) || {};
      const a = absByMonth.get(m) || {};
      const hTheo = heuresTheoByMonth.get(m);
      const tauxGlobal =
        hTheo && hTheo > 0 && a.absGlobalH !== undefined ? round2((a.absGlobalH / hTheo) * 100) : undefined;
      const tauxSubi =
        hTheo && hTheo > 0 && a.absSubiH !== undefined ? round2((a.absSubiH / hTheo) * 100) : undefined;
      return {
        year,
        month: m,
        name: `${mo.name} ${year}`,
        ...e,
        ...a,
        ...(hTheo !== undefined ? { hTheo } : {}),
        ...(tauxGlobal !== undefined ? { tauxGlobal } : {}),
        ...(tauxSubi !== undefined ? { tauxSubi } : {}),
      };
    });

  // Calcul synthèse annuelle si Tableau des salariés fourni
  let annual: BdeseAnnualRecord | undefined;
  if (employeesRows && employeesRows.length > 0) {
    const active = employeesRows.filter((r) => String(r[10] || '').trim() === '');
    const exited = employeesRows.filter((r) => String(r[10] || '').trim() !== '');
    const isCdi = (r: unknown[]) => normUp(String(r[12] || '')).startsWith('01');
    const isCdd = (r: unknown[]) => normUp(String(r[12] || '')).startsWith('02');
    const etpOf = (r: unknown[]) => Math.min(1, toNum(r[13]) / 151.67);
    const empAvgYear = (r: unknown[]) => {
      let cnt = 0;
      for (let c = 20; c <= 31; c++) {
        if (typeof r[c] === 'number' && !Number.isNaN(r[c]) && (r[c] as number) > 0) cnt++;
      }
      return cnt / 12;
    };

    const eff3112Total = active.length;
    const eff3112Cdi = active.filter(isCdi).length;
    const eff3112Cdd = active.filter(isCdd).length;
    const etp3112Total = round2(active.reduce((s, r) => s + etpOf(r), 0));
    const etp3112Cdi = round2(active.filter(isCdi).reduce((s, r) => s + etpOf(r), 0));
    const etp3112Cdd = round2(active.filter(isCdd).reduce((s, r) => s + etpOf(r), 0));

    const effMoyTotal = round2(employeesRows.reduce((s, r) => s + empAvgYear(r), 0));
    const effMoyCdi = round2(employeesRows.filter(isCdi).reduce((s, r) => s + toNum(r[32]), 0));
    const effMoyCdd = round2(employeesRows.filter(isCdd).reduce((s, r) => s + toNum(r[32]), 0));
    const effMoyTp = round2(employeesRows.filter((r) => toNum(r[13]) >= 151.6).reduce((s, r) => s + toNum(r[32]), 0));
    const effMoyPartiel = round2(employeesRows.filter((r) => toNum(r[13]) < 151.6).reduce((s, r) => s + toNum(r[32]), 0));

    const ouvriers = active.filter((r) => String(r[5] || '').trim().startsWith('07')).length;
    const employes = active.filter((r) => String(r[5] || '').trim().startsWith('06')).length;
    const agentsMaitrise = active.filter((r) => String(r[5] || '').trim().startsWith('05')).length;

    const activeTp = active.filter((r) => toNum(r[13]) >= 151.6);
    const activePartiel = active.filter((r) => toNum(r[13]) < 151.6);
    const partTempsPartiel = eff3112Total > 0 ? round2((activePartiel.length / eff3112Total) * 100) : 0;
    const dureeMoyPartiel =
      activePartiel.length > 0
        ? round1((activePartiel.reduce((s, r) => s + toNum(r[13]), 0) / activePartiel.length) * (12 / 52))
        : 0;
    const partielH = activePartiel.filter((r) => normUp(String(r[2] || '')) === 'H').length;
    const partielF = activePartiel.filter((r) => normUp(String(r[2] || '')) === 'F').length;

    const monthsWithTurnover = monthly.filter((m) => m.turnoverCdi !== undefined);
    const turnoverAnnuel =
      monthsWithTurnover.length > 0
        ? round2(monthsWithTurnover.reduce((s, x) => s + (x.turnoverCdi || 0), 0) / monthsWithTurnover.length)
        : 0;
    const inCdiYear = monthly.reduce((s, x) => s + (x.inCdi || 0), 0);
    const inCddYear = monthly.reduce((s, x) => s + (x.inCdd || 0), 0);
    const outCdiYear = monthly.reduce((s, x) => s + (x.outCdi || 0), 0);
    const outCddYear = monthly.reduce((s, x) => s + (x.outCdd || 0), 0);
    const doeth = round2(employeesRows.reduce((s, r) => s + toNum(r[19]), 0));
    const seniors50 = active.filter((r) => toNum(r[18]) === 1.5).length;

    const motifMap: Record<string, number> = {};
    for (const r of exited) {
      const m = String(r[11] || '').trim() || 'Non renseigné';
      motifMap[m] = (motifMap[m] || 0) + 1;
    }
    const motifsSortie = Object.entries(motifMap)
      .map(([motif, count]) => ({ motif, count }))
      .sort((a, b) => b.count - a.count);

    const activeH = active.filter((r) => normUp(String(r[2] || '')) === 'H');
    const activeF = active.filter((r) => normUp(String(r[2] || '')) === 'F');
    const avgPay = (arr: unknown[][]) => {
      const valid = arr.filter((r) => toNum(r[33]) > 0 && toNum(r[32]) > 0);
      if (!valid.length) return 0;
      return round2(
        valid.reduce((s, r) => s + toNum(r[33]) / Math.max(1, toNum(r[32]) * 12), 0) / valid.length
      );
    };

    const egalitePro: EgaliteProDetail = {
      totalH: activeH.length,
      totalF: activeF.length,
      cdiH: activeH.filter(isCdi).length,
      cdiF: activeF.filter(isCdi).length,
      cddH: activeH.filter(isCdd).length,
      cddF: activeF.filter(isCdd).length,
      tempsPleinH: activeH.filter((r) => toNum(r[13]) >= 151.6).length,
      tempsPleinF: activeF.filter((r) => toNum(r[13]) >= 151.6).length,
      tempsPartielH: partielH,
      tempsPartielF: partielF,
      ouvriersH: activeH.filter((r) => String(r[5] || '').startsWith('07')).length,
      ouvriersF: activeF.filter((r) => String(r[5] || '').startsWith('07')).length,
      employesH: activeH.filter((r) => String(r[5] || '').startsWith('06')).length,
      employesF: activeF.filter((r) => String(r[5] || '').startsWith('06')).length,
      maitriseH: activeH.filter((r) => String(r[5] || '').startsWith('05')).length,
      maitriseF: activeF.filter((r) => String(r[5] || '').startsWith('05')).length,
      remMensuelleEstH: avgPay(activeH),
      remMensuelleEstF: avgPay(activeF),
    };

    annual = {
      year,
      name: `BDESE ${year}`,
      eff3112Total,
      eff3112Cdi,
      eff3112Cdd,
      etp3112Total,
      etp3112Cdi,
      etp3112Cdd,
      effMoyTotal,
      effMoyCdi,
      effMoyCdd,
      effMoyTp,
      effMoyPartiel,
      ouvriers,
      employes,
      agentsMaitrise,
      activeTpCount: activeTp.length,
      activePartielCount: activePartiel.length,
      partTempsPartiel,
      dureeMoyPartiel,
      partielH,
      partielF,
      turnoverAnnuel,
      inCdiYear,
      inCddYear,
      outCdiYear,
      outCddYear,
      doeth,
      seniors50,
      detail: {
        motifsSortie,
        egalitePro,
        monthsImported: monthly.length,
        sourceYear: year,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  return {
    year,
    detectedFiles,
    monthly,
    annual,
    warnings,
  };
}
