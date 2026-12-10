// `xlsx` (~450 Ko) est chargé dynamiquement uniquement au moment d'importer/télécharger un fichier Excel,
// avec récupération automatique si un nouveau déploiement Monday CDN vient de remplacer le chunk.
async function loadXlsxSafe() {
  try {
    return await import('xlsx');
  } catch (err) {
    try {
      const key = 'facility_chunk_reload_ts';
      const last = Number(sessionStorage.getItem(key) || '0');
      if (Date.now() - last > 30_000) {
        sessionStorage.setItem(key, String(Date.now()));
        const u = new URL(window.location.href);
        u.searchParams.set('_v', String(Date.now()));
        window.location.replace(u.toString());
      }
    } catch {
      // ignore
    }
    throw err;
  }
}
export interface ParsedSpreadsheetRaw {
  fileName: string;
  sheetName: string;
  headers: string[];
  rows: Record<string, string>[];
}

export interface SpreadsheetColumnMapping {
  companyCol: string;
  contactCol: string;
  firstNameCol: string;
  emailCol: string;
  phoneCol: string;
  parcoursCol: string;
  notesCol: string;
}

export interface NormalizedImportContact {
  rowIndex: number;
  company: string;
  contactName: string;
  email: string;
  phone: string;
  parcoursHint: string;
  notes: string;
  validEmail: boolean;
  duplicateInBoard: boolean;
  duplicateInFile: boolean;
}

function normHeader(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function readContactsSpreadsheet(file: File): Promise<ParsedSpreadsheetRaw> {
  const [XLSX, buffer] = await Promise.all([loadXlsxSafe(), file.arrayBuffer()]);
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('Le fichier ne contient aucun onglet exploitable.');
  }
  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' });

  // Trouver la première ligne non vide comme en-tête
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const nonEmpty = (matrix[i] || []).filter((cell) => String(cell ?? '').trim().length > 0).length;
    if (nonEmpty >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  const rawHeaders = (matrix[headerRowIdx] || []).map((h, idx) => {
    const t = String(h ?? '').trim();
    return t || `Colonne ${idx + 1}`;
  });

  // Dédupliquer les noms de colonnes identiques
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = seen.get(h) || 0;
    seen.set(h, count + 1);
    return count === 0 ? h : `${h} (${count + 1})`;
  });

  const rows: Record<string, string>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const arr = matrix[r] || [];
    const obj: Record<string, string> = {};
    let hasValue = false;
    headers.forEach((h, idx) => {
      const v = String(arr[idx] ?? '').trim();
      obj[h] = v;
      if (v) hasValue = true;
    });
    if (hasValue) rows.push(obj);
  }

  return { fileName: file.name, sheetName, headers, rows };
}

export function autoDetectColumnMapping(headers: string[]): SpreadsheetColumnMapping {
  const matchOne = (patterns: RegExp[], exclude?: string[]): string => {
    for (const pat of patterns) {
      for (const h of headers) {
        if (exclude?.includes(h)) continue;
        if (pat.test(normHeader(h))) return h;
      }
    }
    return '';
  };

  const emailCol = matchOne([
    /^e?\s?mail$/,
    /adresse\s*e?\s?mail/,
    /courriel/,
    /mail/,
  ]);

  const companyCol = matchOne(
    [
      /entreprise/,
      /nom\s*(du\s*)?prospect/,
      /societe/,
      /raison\s*sociale/,
      /pharmacie/,
      /etablissement/,
      /organisation/,
      /client/,
      /site/,
      /prospect/,
    ],
    [emailCol]
  );

  const firstNameCol = matchOne(
    [/^prenom$/, /first\s*name/],
    [emailCol, companyCol]
  );

  const contactCol = matchOne(
    [
      /nom\s*(du\s*)?contact/,
      /interlocuteur/,
      /interlocutrice/,
      /contact/,
      /titulaire/,
      /dirigeant/,
      /responsable/,
      /^nom$/,
      /last\s*name/,
    ],
    [emailCol, companyCol, firstNameCol]
  );

  const phoneCol = matchOne(
    [/telephone/, /^tel$/, /portable/, /mobile/, /phone/, /num.*tel/, /^numero$/],
    [emailCol, companyCol, contactCol, firstNameCol]
  );

  const parcoursCol = matchOne(
    [/parcours/, /sequence/, /campagne/, /secteur/, /activite/],
    [emailCol, companyCol, contactCol, firstNameCol, phoneCol]
  );

  const notesCol = matchOne(
    [/note/, /commentaire/, /remarque/, /ville/, /adresse/, /info/],
    [emailCol, companyCol, contactCol, firstNameCol, phoneCol, parcoursCol]
  );

  return {
    companyCol,
    contactCol,
    firstNameCol,
    emailCol,
    phoneCol,
    parcoursCol,
    notesCol,
  };
}

const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

export function buildImportPreviewRows(
  rawRows: Record<string, string>[],
  mapping: SpreadsheetColumnMapping,
  existingEmailsLower: Set<string>
): NormalizedImportContact[] {
  const seenEmailsInFile = new Set<string>();

  return rawRows.map((row, idx) => {
    const company = mapping.companyCol ? String(row[mapping.companyCol] || '').trim() : '';
    const first = mapping.firstNameCol ? String(row[mapping.firstNameCol] || '').trim() : '';
    const contactRaw = mapping.contactCol ? String(row[mapping.contactCol] || '').trim() : '';
    const contactName = [first, contactRaw].filter(Boolean).join(' ').trim();
    const emailRaw = mapping.emailCol ? String(row[mapping.emailCol] || '').trim() : '';
    const emailMatch = emailRaw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const email = emailMatch ? emailMatch[0].trim() : emailRaw;
    const emailLower = email.toLowerCase();
    const validEmail = EMAIL_RE.test(email);

    const duplicateInBoard = validEmail && existingEmailsLower.has(emailLower);
    const duplicateInFile = validEmail && seenEmailsInFile.has(emailLower);
    if (validEmail) seenEmailsInFile.add(emailLower);

    return {
      rowIndex: idx + 1,
      company: company || contactName || email,
      contactName,
      email,
      phone: mapping.phoneCol ? String(row[mapping.phoneCol] || '').trim() : '',
      parcoursHint: mapping.parcoursCol ? String(row[mapping.parcoursCol] || '').trim() : '',
      notes: mapping.notesCol ? String(row[mapping.notesCol] || '').trim() : '',
      validEmail,
      duplicateInBoard,
      duplicateInFile,
    };
  });
}

export async function downloadProspectionExcelTemplate(defaultParcoursName = 'Parcours Pharmacie'): Promise<void> {
  const XLSX = await loadXlsxSafe();
  const sampleRows = [
    {
      'Nom Entreprise / Prospect': 'Pharmacie du Centre',
      'Nom Contact': 'Dr Sophie Martin',
      'Email': 'contact@pharmacie-centre.example',
      'Téléphone': '02 40 12 34 56',
      'Parcours': defaultParcoursName,
      'Notes / Ville': 'Nantes Nord',
    },
    {
      'Nom Entreprise / Prospect': 'Pharmacie de la Loire',
      'Nom Contact': 'M. Thomas Bernard',
      'Email': 't.bernard@pharmacie-loire.example',
      'Téléphone': '06 11 22 33 44',
      'Parcours': defaultParcoursName,
      'Notes / Ville': 'Carquefou',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 22 },
    { wch: 32 },
    { wch: 18 },
    { wch: 22 },
    { wch: 22 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Contacts Prospection');
  XLSX.writeFile(wb, 'Modele-Import-Contacts-Prospection.xlsx');
}
