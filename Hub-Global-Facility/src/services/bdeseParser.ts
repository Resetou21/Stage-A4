import * as XLSX from 'xlsx';
import JSZip from 'jszip';

export interface AbsenceMotifEntry {
  motif: string;
  heures: number;
  jours: number;
  salaries: number;
  nbAbsences?: number;
  lt7?: number;
  lt42?: number;
  gt42?: number;
  gt6m?: number;
  categorie?: string;
}

export interface BdeseContractRow {
  year: number;
  month: number;
  monthLabel: string;
  contrat: string;
  effM1: number;
  entrees: number;
  sorties: number;
  nbBulletins: number;
  effFin: number;
  etp: number;
  handicapes: number;
  tauxMoyen: number;
  ageMoyen: number;
  hSupp: number;
  hComp: number;
  remMoy: number;
}

export interface BdeseAbsenceRow {
  year: number;
  month: number;
  monthLabel: string;
  motif: string;
  categorie: string;
  salaries: number;
  nbAbsences: number;
  lt7: number;
  lt42: number;
  gt42: number;
  gt6m: number;
  jours: number;
  heures: number;
}

export interface BdeseEmployeeRow {
  year: number;
  code: string;
  nom: string;
  sexe: string;
  dob: string;
  age: number;
  qualification: string;
  statutConv: string;
  profil: string;
  anciennete: number;
  nationalite: string;
  entree: string;
  sortie: string;
  isActive: boolean;
  motifSortie: string;
  contrat: string;
  duree: number;
  embauches: number;
  stc: number;
  rqth: string;
  hasRqth: boolean;
  doeth: number;
  maj50: number;
  totalDoeth: number;
  moisPres: number;
  moyenne: number;
  brutAbattu: number;
  baseCdd: number;
}

export interface DemographicBucket {
  tranche: string;
  total: number;
  h: number;
  f: number;
  pct: number;
}

export interface QualificationEntry {
  label: string;
  total: number;
  h: number;
  f: number;
  pct: number;
}

export interface AbsenceDurationTotals {
  totalAbsences: number;
  lt7: number;
  lt42: number;
  gt42: number;
  gt6m: number;
}

export interface BdeseMonthlyRecord {
  itemId?: string;
  year: number;
  month: number; // 1..12
  name: string; // ex: "Janvier 2026"
  effTotal?: number;
  effCdi?: number;
  effCdd?: number;
  effCddr?: number;
  effCdds?: number;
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
  nbBulletins?: number;
  heuresComp?: number;
  handicapesCdi?: number;
  tauxOeth?: number;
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
  remTpH?: number;
  remTpF?: number;
  remPartielH?: number;
  remPartielF?: number;
  remOuvriersH?: number;
  remOuvriersF?: number;
  remEmployesH?: number;
  remEmployesF?: number;
}

export interface BdeseAnnualDetail {
  motifsSortie: MotifSortieEntry[];
  egalitePro: EgaliteProDetail;
  agePyramid?: DemographicBucket[];
  seniorityBuckets?: DemographicBucket[];
  qualifications?: QualificationEntry[];
  absTotals?: AbsenceDurationTotals;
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
  ageMoyenActifs?: number;
  ancienneteMoyenne?: number;
  masseSalarialeBrute?: number;
  nbRqth?: number;
  nbEmbauchesContrats?: number;
  nbStc?: number;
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
  heuresTheoByMonth?: Record<number, number>;
  contracts: BdeseContractRow[];
  absences: BdeseAbsenceRow[];
  employees: BdeseEmployeeRow[];
  warnings: string[];
}

/**
 * Permet de changer l'année cible d'un import avant synchronisation Monday
 * (ex: clôture de l'exercice 2027 importée en janvier 2028 avec un fichier sans année dans le nom).
 */
export function retargetBdeseParseYear(parsed: BdeseParseResult, targetYear: number): BdeseParseResult {
  if (!targetYear || targetYear === parsed.year) return parsed;
  const monthName = (m: number) => `${FRENCH_MONTHS[m - 1]?.name || `Mois ${m}`} ${targetYear}`;
  return {
    ...parsed,
    year: targetYear,
    monthly: parsed.monthly.map((m) => ({
      ...m,
      year: targetYear,
      name: monthName(m.month),
    })),
    annual: parsed.annual
      ? {
          ...parsed.annual,
          year: targetYear,
          name: `BDESE ${targetYear}`,
          detail: {
            ...parsed.annual.detail,
            sourceYear: targetYear,
          },
        }
      : undefined,
    contracts: parsed.contracts.map((c) => ({
      ...c,
      year: targetYear,
      monthLabel: monthName(c.month),
    })),
    absences: parsed.absences.map((a) => ({
      ...a,
      year: targetYear,
      monthLabel: monthName(a.month),
    })),
    employees: parsed.employees.map((e) => ({
      ...e,
      year: targetYear,
    })),
  };
}

export const FRENCH_MONTHS = [
  { num: 1, name: 'Janvier', short: 'Jan', keys: ['JANVIER', 'JANV', 'JAN'] },
  { num: 2, name: 'Février', short: 'Fév', keys: ['FEVRIER', 'FEVR', 'FEV'] },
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

const excelDateToIso = (v: unknown): string => {
  if (v === '' || v === null || v === undefined) return '';
  if (typeof v === 'number' && v > 1000 && v < 80000) {
    return new Date(Math.round((v - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return '';
};

/**
 * Résout une colonne par intitulé d'en-tête normalisé (insensible aux accents/casse),
 * avec repli sécurisé sur l'index historique Silae / export paie.
 */
function findCol(headers: string[], predicates: Array<(h: string) => boolean>, fallbackIdx: number): number {
  for (const pred of predicates) {
    const idx = headers.findIndex((h) => h !== '' && pred(h));
    if (idx !== -1) return idx;
  }
  return fallbackIdx;
}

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
    if (
      mo.keys.some((k) => new RegExp(`(^|[^A-Z])${k}([^A-Z]|$)`).test(up)) ||
      up.includes(mo.name.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    ) {
      return mo.num;
    }
  }
  return undefined;
}

function detectWorkbookKind(rows: unknown[][]): 'salaries' | 'effectif' | 'absences' | 'unknown' {
  const header = (rows[0] || []).map((c) => normUp(String(c || ''))).join(' | ');
  if (header.includes('MOTIF ABSENCE') || header.includes('NB HEURES ABS')) return 'absences';
  if (
    header.includes('TYPE CONTRAT') &&
    (header.includes('EFFECTIF M-1') || header.includes('EFFECTIC FIN MOIS') || header.includes('EFFECTIF FIN MOIS'))
  ) {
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
  const contracts: BdeseContractRow[] = [];
  const absences: BdeseAbsenceRow[] = [];
  const absTotals: AbsenceDurationTotals = { totalAbsences: 0, lt7: 0, lt42: 0, gt42: 0, gt6m: 0 };

  let detectedYear: number | undefined;
  let salariesHeader: string[] = [];
  let employeesRawRows: unknown[][] | null = null;

  // Pré-détecter l'année prioritaire sur tous les fichiers
  for (const item of extractedEntries) {
    const fy = detectYear(item.fileName);
    if (fy && !detectedYear) detectedYear = fy;
  }

  for (const item of extractedEntries) {
    try {
      const wb = XLSX.read(item.buffer, { type: 'array', cellDates: false });
      const ws = pickDataSheet(wb);
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      const header = (rows[0] || []).map((c) => normUp(String(c || '')));
      const kind = detectWorkbookKind(rows);
      const fileYear = detectYear(item.fileName) || detectYear(header.join(' '));
      if (fileYear && !detectedYear) detectedYear = fileYear;
      const effYear = fileYear || detectedYear || new Date().getFullYear();
      const month = detectMonth(item.fileName);

      detectedFiles.push({ fileName: item.fileName, kind, month, year: fileYear });

      if (kind === 'salaries') {
        salariesHeader = header;
        const cCode = findCol(header, [(h) => h.includes('CODE') || h.includes('MATRICULE')], 0);
        const cNom = findCol(header, [(h) => h.includes('NOM')], 1);
        const cDuree = findCol(header, [(h) => h.includes('DUREE')], 13);

        employeesRawRows = rows
          .slice(1)
          .filter((r) => String(r[cCode] || '').trim() !== '' && String(r[cNom] || '').trim() !== '');

        // Heures théoriques mensuelles (colonnes mois Janv→Déc détectées par intitulé ou repli col. U=20..AF=31)
        for (let m = 1; m <= 12; m++) {
          const mo = FRENCH_MONTHS[m - 1];
          const colIdx = findCol(
            header,
            [
              (h) =>
                mo.keys.some((k) => new RegExp(`(^|[^A-Z])${k}([^A-Z]|$)`).test(h)) &&
                !h.includes('ENTREE') &&
                !h.includes('SORTIE'),
            ],
            19 + m
          );
          let sum = 0;
          for (const r of employeesRawRows) {
            const v = r[colIdx];
            if (typeof v === 'number' && !Number.isNaN(v) && v > 0) {
              sum += toNum(r[cDuree]);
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
        const moName = FRENCH_MONTHS[month - 1].name;
        const cContrat = findCol(header, [(h) => h.includes('TYPE CONTRAT') || h.includes('CONTRAT')], 0);
        const cM1 = findCol(header, [(h) => h.includes('M-1') || h.includes('M - 1')], 1);
        const cEnt = findCol(header, [(h) => h.includes('ENTREE')], 2);
        const cSor = findCol(header, [(h) => h.includes('SORTIE')], 3);
        const cBul = findCol(header, [(h) => h.includes('BULLETIN')], 4);
        const cFin = findCol(header, [(h) => h.includes('FIN MOIS') || h.includes('EFFECTIC')], 5);
        const cEtp = findCol(header, [(h) => h.includes('EQUIV') || h.includes('ETP') || h.includes('TEMPS PLEIN')], 6);
        const cHand = findCol(header, [(h) => h.includes('HANDICAP')], 7);
        const cTaux = findCol(header, [(h) => h.includes('TAUX')], 8);
        const cAge = findCol(header, [(h) => h.includes('AGE')], 9);
        const cHSupp = findCol(header, [(h) => h.includes('SUPP')], 10);
        const cHComp = findCol(header, [(h) => h.includes('COMP')], 11);
        const cRem = findCol(header, [(h) => h.includes('REMUNER') || h.includes('SALAIRE')], 12);

        let cdiM1 = 0;
        let cdiFin = 0;
        let cdiIn = 0;
        let cdiOut = 0;
        let cdiAge = 0;
        let cdiRem = 0;
        let cdiHand = 0;
        let cdiTauxOeth = 0;
        let cddFin = 0;
        let cddrFin = 0;
        let cddsFin = 0;
        let cddIn = 0;
        let cddOut = 0;
        let stageFin = 0;
        let totalFin = 0;
        let totalEtp = 0;
        let totalBulletins = 0;
        let totalHComp = 0;

        for (const r of rows.slice(1)) {
          const rawLabel = String(r[cContrat] || '').trim();
          const label = normUp(rawLabel);
          if (!label) continue;
          if (label.startsWith('TOTAL')) {
            totalFin = toNum(r[cFin]);
            totalEtp = toNum(r[cEtp]);
            totalBulletins = toNum(r[cBul]);
            continue;
          }

          const rowObj: BdeseContractRow = {
            year: effYear,
            month,
            monthLabel: `${moName} ${effYear}`,
            contrat: rawLabel,
            effM1: round2(toNum(r[cM1])),
            entrees: round2(toNum(r[cEnt])),
            sorties: round2(toNum(r[cSor])),
            nbBulletins: round2(toNum(r[cBul])),
            effFin: round2(toNum(r[cFin])),
            etp: round2(toNum(r[cEtp])),
            handicapes: round2(toNum(r[cHand])),
            tauxMoyen: round2(toNum(r[cTaux])),
            ageMoyen: round1(toNum(r[cAge])),
            hSupp: round2(toNum(r[cHSupp])),
            hComp: round2(toNum(r[cHComp])),
            remMoy: round2(toNum(r[cRem])),
          };
          contracts.push(rowObj);
          totalHComp += rowObj.hComp;

          if (label.startsWith('01')) {
            cdiM1 += rowObj.effM1;
            cdiIn += rowObj.entrees;
            cdiOut += rowObj.sorties;
            cdiFin += rowObj.effFin;
            cdiAge = rowObj.ageMoyen;
            cdiRem = rowObj.remMoy;
            cdiHand = rowObj.handicapes;
            cdiTauxOeth = rowObj.tauxMoyen;
          } else if (label.startsWith('02')) {
            cddIn += rowObj.entrees;
            cddOut += rowObj.sorties;
            cddFin += rowObj.effFin;
            if (label.includes('CDDR')) cddrFin += rowObj.effFin;
            else if (label.includes('CDDS')) cddsFin += rowObj.effFin;
          } else if (label.includes('STAGE')) {
            stageFin += rowObj.effFin;
          }
        }
        if (!totalFin) totalFin = cdiFin + cddFin + stageFin;
        if (!totalBulletins) {
          totalBulletins = contracts
            .filter((c) => c.month === month && c.year === effYear)
            .reduce((s, c) => s + c.nbBulletins, 0);
        }
        const avgCdi = (cdiM1 + cdiFin) / 2;
        const turnoverCdi = avgCdi > 0 ? round2((((cdiIn + cdiOut) / 2) / avgCdi) * 100) : 0;

        effByMonth.set(month, {
          effTotal: round2(totalFin),
          effCdi: round2(cdiFin),
          effCdd: round2(cddFin),
          effCddr: round2(cddrFin),
          effCdds: round2(cddsFin),
          effStage: round2(stageFin),
          etp: round2(totalEtp),
          inCdi: round2(cdiIn),
          outCdi: round2(cdiOut),
          inCdd: round2(cddIn),
          outCdd: round2(cddOut),
          turnoverCdi,
          nbBulletins: round2(totalBulletins),
          heuresComp: round2(totalHComp),
          handicapesCdi: round2(cdiHand),
          tauxOeth: round2(cdiTauxOeth),
          ageCdi: round1(cdiAge),
          remCdi: round2(cdiRem),
        });
      } else if (kind === 'absences') {
        if (!month) {
          warnings.push(`Mois non reconnu dans le nom du fichier « ${item.fileName} ».`);
          continue;
        }
        const moName = FRENCH_MONTHS[month - 1].name;
        const cMotif = findCol(header, [(h) => h.includes('MOTIF')], 0);
        const cSal = findCol(header, [(h) => h.includes('SALARIE')], 1);
        const cNbAbs = findCol(header, [(h) => h.includes('NB ABS') || h.includes('NOMBRE')], 2);
        const cLt7 = findCol(header, [(h) => h.includes('< 7') || h.includes('<7') || h.includes('7 J')], 3);
        const cLt42 = findCol(header, [(h) => h.includes('< 42') || h.includes('<42') || h.includes('42')], 4);
        const cGt42 = findCol(header, [(h) => h.includes('LONGUE') || h.includes('> 42') || h.includes('>42')], 5);
        const cGt6m = findCol(header, [(h) => h.includes('6 MOIS') || h.includes('6M')], 6);
        const cJours = findCol(header, [(h) => h.includes('JOUR') && !h.includes('7') && !h.includes('42')], 7);
        const cHeures = findCol(header, [(h) => h.includes('HEURE')], 8);

        let totalAllH = 0;
        let cpH = 0;
        let modH = 0;
        let subiH = 0;
        const breakdown: AbsenceMotifEntry[] = [];

        for (const r of rows.slice(1)) {
          const motif = String(r[cMotif] || '').trim();
          if (!motif) continue;
          const up = normUp(motif);
          if (up === 'SOMME' || up.startsWith('TOTAL')) continue;

          const isExclu = up.includes('(CP)') || up.includes('(MOD)');
          const isSubi = up.includes('(MAL)') || up.includes('(AT)') || up.includes('(INJ)') || up.includes('NON JUSTIFI');
          const categorie = isExclu ? 'Exclu (CP/MOD)' : isSubi ? 'Subi (MAL/AT/INJ)' : 'Global (autres)';

          const h = round2(toNum(r[cHeures]));
          const j = round2(toNum(r[cJours]));
          const nbSal = toNum(r[cSal]);
          const nbAbsences = toNum(r[cNbAbs]);
          const lt7 = toNum(r[cLt7]);
          const lt42 = toNum(r[cLt42]);
          const gt42 = toNum(r[cGt42]);
          const gt6m = toNum(r[cGt6m]);

          absences.push({
            year: effYear,
            month,
            monthLabel: `${moName} ${effYear}`,
            motif,
            categorie,
            salaries: nbSal,
            nbAbsences,
            lt7,
            lt42,
            gt42,
            gt6m,
            jours: j,
            heures: h,
          });

          totalAllH += h;
          if (up.includes('(CP)')) cpH += h;
          if (up.includes('(MOD)')) modH += h;
          if (isSubi) subiH += h;
          if (!isExclu) {
            absTotals.totalAbsences += nbAbsences;
            absTotals.lt7 += lt7;
            absTotals.lt42 += lt42;
            absTotals.gt42 += gt42;
            absTotals.gt6m += gt6m;
          }
          if (h > 0) {
            breakdown.push({
              motif,
              heures: h,
              jours: j,
              salaries: nbSal,
              nbAbsences,
              lt7,
              lt42,
              gt42,
              gt6m,
              categorie,
            });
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

  // Si aucune année dans le nom de fichier (ex: "Tableau des salariés.xlsx" seul), déduire depuis les dates de sortie
  if (!detectedYear && employeesRawRows && employeesRawRows.length > 0) {
    const cSor = findCol(salariesHeader, [(x) => x.includes('SORTIE') && !x.includes('MOTIF')], 10);
    const yearCounts = new Map<number, number>();
    for (const r of employeesRawRows) {
      const iso = excelDateToIso(r[cSor]);
      if (iso && iso.length >= 4) {
        const y = Number(iso.slice(0, 4));
        if (y >= 2024 && y <= 2039) yearCounts.set(y, (yearCounts.get(y) || 0) + 1);
      }
    }
    const topYr = Array.from(yearCounts.entries()).sort((a, b) => b[1] - a[1])[0];
    if (topYr) detectedYear = topYr[0];
  }

  const year = detectedYear || new Date().getFullYear();

  // Normaliser l'année sur contracts / absences au cas où certains noms de fichiers n'avaient pas l'année
  contracts.forEach((c) => {
    c.year = year;
    c.monthLabel = `${FRENCH_MONTHS[c.month - 1].name} ${year}`;
  });
  absences.forEach((a) => {
    a.year = year;
    a.monthLabel = `${FRENCH_MONTHS[a.month - 1].name} ${year}`;
  });

  // Fusionner les mois détectés
  const allMonths = new Set<number>([...Array.from(effByMonth.keys()), ...Array.from(absByMonth.keys())]);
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

  // Calcul synthèse annuelle + base salariés structurée si Tableau des salariés fourni
  let annual: BdeseAnnualRecord | undefined;
  const employees: BdeseEmployeeRow[] = [];

  if (employeesRawRows && employeesRawRows.length > 0) {
    const h = salariesHeader;
    const cCode = findCol(h, [(x) => x.includes('CODE') || x.includes('MATRICULE')], 0);
    const cNom = findCol(h, [(x) => x.includes('NOM')], 1);
    const cSexe = findCol(h, [(x) => x.includes('SEXE') || x.includes('GENRE')], 2);
    const cDob = findCol(h, [(x) => x.includes('NAISSANCE')], 3);
    const cQual = findCol(h, [(x) => x.includes('QUALIF')], 4);
    const cStatut = findCol(h, [(x) => x.includes('STATUT')], 5);
    const cProfil = findCol(h, [(x) => x.includes('PROFIL')], 6);
    const cAnc = findCol(h, [(x) => x.includes('ANCIENNETE')], 7);
    const cNat = findCol(h, [(x) => x.includes('NATIONALIT')], 8);
    const cEnt = findCol(h, [(x) => x.includes('ENTREE')], 9);
    const cSor = findCol(h, [(x) => x.includes('SORTIE') && !x.includes('MOTIF')], 10);
    const cMotif = findCol(h, [(x) => x.includes('MOTIF') && x.includes('SORTIE')], 11);
    const cContrat = findCol(h, [(x) => x.includes('CONTRAT') && !x.includes('BASE')], 12);
    const cDuree = findCol(h, [(x) => x.includes('DUREE')], 13);
    const cEmb = findCol(h, [(x) => x.includes('EMBAUCHE')], 14);
    const cStc = findCol(h, [(x) => x.includes('STC')], 15);
    const cRqth = findCol(h, [(x) => x.includes('RQTH') || x.includes('RECONNAIS')], 16);
    const cDoeth = findCol(h, [(x) => x.includes('DOETH') && !x.includes('TOTAL')], 17);
    const cMaj50 = findCol(h, [(x) => x.includes('MAJ') || x.includes('50')], 18);
    const cTotDoeth = findCol(h, [(x) => x.includes('TOTAL') && x.includes('DOETH')], 19);
    const cMoy = findCol(h, [(x) => x.includes('MOYENNE') || x.includes('ETP')], 32);
    const cBrut = findCol(h, [(x) => x.includes('BRUT')], 33);
    const cBaseCdd = findCol(h, [(x) => x.includes('BASE') && x.includes('CDD')], 34);

    const monthColIdxs: number[] = [];
    for (let m = 1; m <= 12; m++) {
      const mo = FRENCH_MONTHS[m - 1];
      monthColIdxs.push(
        findCol(
          h,
          [
            (x) =>
              mo.keys.some((k) => new RegExp(`(^|[^A-Z])${k}([^A-Z]|$)`).test(x)) &&
              !x.includes('ENTREE') &&
              !x.includes('SORTIE'),
          ],
          19 + m
        )
      );
    }

    const refDate = new Date(`${year}-12-31T00:00:00Z`).getTime();

    for (const r of employeesRawRows) {
      const dob = excelDateToIso(r[cDob]);
      const entree = excelDateToIso(r[cEnt]);
      const sortie = excelDateToIso(r[cSor]);
      const rqthDate = excelDateToIso(r[cRqth]);
      const age = dob ? Math.max(0, round1((refDate - new Date(`${dob}T00:00:00Z`).getTime()) / (365.25 * 86400000))) : 0;
      const endForAnc = sortie ? new Date(`${sortie}T00:00:00Z`).getTime() : refDate;
      const ancYears = entree
        ? Math.max(0, round1((endForAnc - new Date(`${entree}T00:00:00Z`).getTime()) / (365.25 * 86400000)))
        : parseInt(String(r[cAnc] || '0'), 10) || 0;
      let moisPres = 0;
      for (const mc of monthColIdxs) {
        const val = r[mc];
        if (typeof val === 'number' && !Number.isNaN(val) && val > 0) moisPres++;
      }
      employees.push({
        year,
        code: String(r[cCode] || '').trim(),
        nom: String(r[cNom] || '').trim(),
        sexe: normUp(String(r[cSexe] || '')),
        dob,
        age,
        qualification: String(r[cQual] || '').trim(),
        statutConv: String(r[cStatut] || '').trim(),
        profil: String(r[cProfil] || '').trim(),
        anciennete: ancYears,
        nationalite: String(r[cNat] || '').trim(),
        entree,
        sortie,
        isActive: !sortie,
        motifSortie: String(r[cMotif] || '').trim(),
        contrat: String(r[cContrat] || '').trim(),
        duree: round2(toNum(r[cDuree])),
        embauches: toNum(r[cEmb]),
        stc: toNum(r[cStc]),
        rqth: rqthDate ? `Oui (${rqthDate})` : '',
        hasRqth: Boolean(rqthDate),
        doeth: round2(toNum(r[cDoeth])),
        maj50: round2(toNum(r[cMaj50])),
        totalDoeth: round2(toNum(r[cTotDoeth])),
        moisPres,
        moyenne: round2(toNum(r[cMoy])),
        brutAbattu: round2(toNum(r[cBrut])),
        baseCdd: round2(toNum(r[cBaseCdd])),
      });
    }

    const active = employees.filter((e) => e.isActive);
    const exited = employees.filter((e) => !e.isActive);
    const isCdi = (e: BdeseEmployeeRow) => normUp(e.contrat).startsWith('01');
    const isCdd = (e: BdeseEmployeeRow) => normUp(e.contrat).startsWith('02');
    const isTp = (e: BdeseEmployeeRow) => e.duree >= 151.6;
    const isOuv = (e: BdeseEmployeeRow) => e.statutConv.startsWith('07');
    const isEmp = (e: BdeseEmployeeRow) => e.statutConv.startsWith('06');
    const isMait = (e: BdeseEmployeeRow) => e.statutConv.startsWith('05');
    const etpOf = (e: BdeseEmployeeRow) => Math.min(1, e.duree / 151.67);
    const pct = (n: number, denom: number) => (denom > 0 ? round1((n / denom) * 100) : 0);

    const eff3112Total = active.length;
    const eff3112Cdi = active.filter(isCdi).length;
    const eff3112Cdd = active.filter(isCdd).length;
    const etp3112Total = round2(active.reduce((s, e) => s + etpOf(e), 0));
    const etp3112Cdi = round2(active.filter(isCdi).reduce((s, e) => s + etpOf(e), 0));
    const etp3112Cdd = round2(active.filter(isCdd).reduce((s, e) => s + etpOf(e), 0));

    const effMoyTotal = round2(employees.reduce((s, e) => s + e.moisPres / 12, 0));
    const effMoyCdi = round2(employees.filter(isCdi).reduce((s, e) => s + e.moyenne, 0));
    const effMoyCdd = round2(employees.filter(isCdd).reduce((s, e) => s + e.moyenne, 0));
    const effMoyTp = round2(employees.filter(isTp).reduce((s, e) => s + e.moyenne, 0));
    const effMoyPartiel = round2(employees.filter((e) => !isTp(e)).reduce((s, e) => s + e.moyenne, 0));

    const ouvriers = active.filter(isOuv).length;
    const employes = active.filter(isEmp).length;
    const agentsMaitrise = active.filter(isMait).length;

    const activeTp = active.filter(isTp);
    const activePartiel = active.filter((e) => !isTp(e));
    const partTempsPartiel = eff3112Total > 0 ? round2((activePartiel.length / eff3112Total) * 100) : 0;
    const dureeMoyPartiel =
      activePartiel.length > 0
        ? round1((activePartiel.reduce((s, e) => s + e.duree, 0) / activePartiel.length) * (12 / 52))
        : 0;
    const partielH = activePartiel.filter((e) => e.sexe === 'H').length;
    const partielF = activePartiel.filter((e) => e.sexe === 'F').length;

    const monthsWithTurnover = monthly.filter((m) => m.turnoverCdi !== undefined);
    const turnoverAnnuel =
      monthsWithTurnover.length > 0
        ? round2(monthsWithTurnover.reduce((s, x) => s + (x.turnoverCdi || 0), 0) / monthsWithTurnover.length)
        : 0;
    const inCdiYear = monthly.reduce((s, x) => s + (x.inCdi || 0), 0);
    const inCddYear = monthly.reduce((s, x) => s + (x.inCdd || 0), 0);
    const outCdiYear = monthly.reduce((s, x) => s + (x.outCdi || 0), 0);
    const outCddYear = monthly.reduce((s, x) => s + (x.outCdd || 0), 0);
    const doeth = round2(employees.reduce((s, e) => s + e.totalDoeth, 0));
    const seniors50 = active.filter((e) => e.maj50 === 1.5 || e.age >= 50).length;

    const motifMap: Record<string, number> = {};
    for (const e of exited) {
      const m = e.motifSortie || 'Non renseigné';
      motifMap[m] = (motifMap[m] || 0) + 1;
    }
    const motifsSortie = Object.entries(motifMap)
      .map(([motif, count]) => ({ motif, count }))
      .sort((a, b) => b.count - a.count);

    // Pyramide des âges, ancienneté, qualifications
    const ageBins = [
      { label: 'Moins de 25 ans', test: (a: number) => a > 0 && a < 25 },
      { label: '25 – 34 ans', test: (a: number) => a >= 25 && a < 35 },
      { label: '35 – 44 ans', test: (a: number) => a >= 35 && a < 45 },
      { label: '45 – 54 ans', test: (a: number) => a >= 45 && a < 55 },
      { label: '55 ans et plus', test: (a: number) => a >= 55 },
    ];
    const agePyramid: DemographicBucket[] = ageBins.map((b) => {
      const sub = active.filter((e) => b.test(e.age));
      const hCount = sub.filter((e) => e.sexe === 'H').length;
      const fCount = sub.filter((e) => e.sexe === 'F').length;
      return { tranche: b.label, total: sub.length, h: hCount, f: fCount, pct: pct(sub.length, active.length) };
    });

    const ancBins = [
      { label: 'Moins d’1 an', test: (a: number) => a < 1 },
      { label: '1 – 3 ans', test: (a: number) => a >= 1 && a < 3 },
      { label: '3 – 5 ans', test: (a: number) => a >= 3 && a < 5 },
      { label: '5 – 10 ans', test: (a: number) => a >= 5 && a < 10 },
      { label: '10 ans et plus', test: (a: number) => a >= 10 },
    ];
    const seniorityBuckets: DemographicBucket[] = ancBins.map((b) => {
      const sub = active.filter((e) => b.test(e.anciennete));
      const hCount = sub.filter((e) => e.sexe === 'H').length;
      const fCount = sub.filter((e) => e.sexe === 'F').length;
      return { tranche: b.label, total: sub.length, h: hCount, f: fCount, pct: pct(sub.length, active.length) };
    });

    const qualAcc: Record<string, { label: string; total: number; h: number; f: number }> = {};
    for (const e of active) {
      const k = e.qualification || 'Non renseignée';
      if (!qualAcc[k]) qualAcc[k] = { label: k, total: 0, h: 0, f: 0 };
      qualAcc[k].total++;
      if (e.sexe === 'H') qualAcc[k].h++;
      else if (e.sexe === 'F') qualAcc[k].f++;
    }
    const qualifications: QualificationEntry[] = Object.values(qualAcc)
      .map((q) => ({ ...q, pct: pct(q.total, active.length) }))
      .sort((a, b) => b.total - a.total);

    const activeH = active.filter((e) => e.sexe === 'H');
    const activeF = active.filter((e) => e.sexe === 'F');
    const avgPay = (arr: BdeseEmployeeRow[]) => {
      const valid = arr.filter((e) => e.brutAbattu > 0 && e.moyenne > 0);
      if (!valid.length) return 0;
      return round2(valid.reduce((s, e) => s + e.brutAbattu / Math.max(1, e.moyenne * 12), 0) / valid.length);
    };

    const egalitePro: EgaliteProDetail = {
      totalH: activeH.length,
      totalF: activeF.length,
      cdiH: activeH.filter(isCdi).length,
      cdiF: activeF.filter(isCdi).length,
      cddH: activeH.filter(isCdd).length,
      cddF: activeF.filter(isCdd).length,
      tempsPleinH: activeH.filter(isTp).length,
      tempsPleinF: activeF.filter(isTp).length,
      tempsPartielH: partielH,
      tempsPartielF: partielF,
      ouvriersH: activeH.filter(isOuv).length,
      ouvriersF: activeF.filter(isOuv).length,
      employesH: activeH.filter(isEmp).length,
      employesF: activeF.filter(isEmp).length,
      maitriseH: activeH.filter(isMait).length,
      maitriseF: activeF.filter(isMait).length,
      remMensuelleEstH: avgPay(activeH),
      remMensuelleEstF: avgPay(activeF),
      remTpH: avgPay(activeH.filter(isTp)),
      remTpF: avgPay(activeF.filter(isTp)),
      remPartielH: avgPay(activeH.filter((e) => !isTp(e))),
      remPartielF: avgPay(activeF.filter((e) => !isTp(e))),
      remOuvriersH: avgPay(activeH.filter(isOuv)),
      remOuvriersF: avgPay(activeF.filter(isOuv)),
      remEmployesH: avgPay(activeH.filter(isEmp)),
      remEmployesF: avgPay(activeF.filter(isEmp)),
    };

    const activeWithAge = active.filter((e) => e.age > 0);
    const ageMoyenActifs = activeWithAge.length
      ? round1(activeWithAge.reduce((s, e) => s + e.age, 0) / activeWithAge.length)
      : 0;
    const ancienneteMoyenne = active.length
      ? round1(active.reduce((s, e) => s + e.anciennete, 0) / active.length)
      : 0;
    const masseSalarialeBrute = round2(employees.reduce((s, e) => s + e.brutAbattu, 0));
    const nbRqth = employees.filter((e) => e.hasRqth).length;
    const nbEmbauchesContrats = employees.reduce((s, e) => s + e.embauches, 0);
    const nbStc = employees.reduce((s, e) => s + e.stc, 0);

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
      ageMoyenActifs,
      ancienneteMoyenne,
      masseSalarialeBrute,
      nbRqth,
      nbEmbauchesContrats,
      nbStc,
      detail: {
        motifsSortie,
        egalitePro,
        agePyramid,
        seniorityBuckets,
        qualifications,
        ...(absTotals.totalAbsences > 0 ? { absTotals } : {}),
        monthsImported: monthly.length,
        sourceYear: year,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  const heuresTheoObj: Record<number, number> = {};
  heuresTheoByMonth.forEach((val, mo) => {
    heuresTheoObj[mo] = val;
  });

  return {
    year,
    detectedFiles,
    monthly,
    annual,
    ...(Object.keys(heuresTheoObj).length > 0 ? { heuresTheoByMonth: heuresTheoObj } : {}),
    contracts,
    absences,
    employees,
    warnings,
  };
}
