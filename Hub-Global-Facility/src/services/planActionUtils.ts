/**
 * Fonctions utilitaires pures du Plan d'Action Inter-Services (zéro dépendance navigateur / SDK)
 * afin de rester directement testables sous Node (`node --test`).
 */

export const MONDAY_MAX_ITEM_NAME = 240;

export function normStr(val: string): string {
  return (val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Supprime les caractères de contrôle invisibles (ex: copiés depuis Outlook / Word / PDF)
 * susceptibles de déclencher une erreur GraphQL côté Monday.
 */
export function sanitizeMondayText(val: string, preserveNewlines = false): string {
  const cleaned = String(val || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (preserveNewlines) {
    return cleaned.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  }
  return cleaned.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Valide strictement une date YYYY-MM-DD acceptée par l'API Monday (évite les années à 5 chiffres ou 31 février).
 */
export function isValidMondayDate(val: string | null | undefined): boolean {
  const s = String(val || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Monday impose une limite stricte de 255 caractères sur `item_name` (sinon `GraphQL validation error`).
 * Si l'utilisateur saisit ou colle un long paragraphe dans l'intitulé (ex: "Titre : paragraphe explicatif..."),
 * on sépare proprement un titre court lisible et on conserve 100 % du détail dans `avancement` (zéro perte).
 */
export function normalizeActionTitleAndDescription(
  rawTitle: string,
  rawAvancement = ''
): { name: string; avancement: string; wasSplit: boolean } {
  const singleLine = sanitizeMondayText(rawTitle, false);
  const baseAv = sanitizeMondayText(rawAvancement, true);

  if (singleLine.length <= MONDAY_MAX_ITEM_NAME) {
    return { name: singleLine, avancement: baseAv, wasSplit: false };
  }

  // Cas fréquent : "Titre court : explication longue..."
  const colonIdx = singleLine.indexOf(':');
  if (colonIdx >= 8 && colonIdx <= 160) {
    const head = singleLine.slice(0, colonIdx).trim();
    const tail = singleLine.slice(colonIdx + 1).trim();
    const mergedAv = [tail, baseAv].filter(Boolean).join('\n\n');
    return { name: head, avancement: mergedAv, wasSplit: true };
  }

  // Sinon coupe proprement à la fin du dernier mot avant 220 caractères et garde le texte complet en description
  const cutArea = singleLine.slice(0, 220);
  const lastSpace = cutArea.lastIndexOf(' ');
  const head = (lastSpace > 80 ? cutArea.slice(0, lastSpace) : cutArea).trim() + '…';
  const mergedAv = baseAv ? `${singleLine}\n\n${baseAv}` : singleLine;
  return { name: head, avancement: mergedAv, wasSplit: true };
}

export interface ActionMatchLike {
  responsableIds: string[];
  ownerTokens: string[];
  responsableNames: string;
  pilote: string;
  groupTag?: string;
}

export interface PersonMatchLike {
  name: string;
  personIds: string[];
  isGroup?: boolean;
  memberNames?: string[];
}

export function encodeOneOnOnePilote(
  frequence: string,
  memberNames?: string[],
  customEmail?: string
): string {
  const freq = sanitizeMondayText(frequence || 'Hebdomadaire', false) || 'Hebdomadaire';
  const cleanMembers = Array.from(
    new Set((memberNames || []).map((m) => sanitizeMondayText(m, false)).filter(Boolean))
  );
  const rawEmail = sanitizeMondayText(customEmail || '', false).toLowerCase();
  const cleanEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : '';

  const emailSuffix = cleanEmail ? ` | Email: ${cleanEmail}` : '';
  if (cleanMembers.length === 0) {
    return `${freq}${emailSuffix}`.slice(0, 240);
  }
  const membersPart = ` | Membres: ${cleanMembers.join(', ')}`;
  const full = `${freq}${membersPart}${emailSuffix}`;
  if (full.length <= 240) return full;

  // Préserve toujours la fréquence et l'e-mail si la liste des membres dépasse 240 caractères
  const budgetForMembers = Math.max(0, 240 - freq.length - emailSuffix.length);
  return `${freq}${membersPart.slice(0, budgetForMembers)}${emailSuffix}`.slice(0, 240);
}

export function parseOneOnOnePilote(raw: string): {
  frequence: string;
  memberNames: string[];
  customEmail: string;
  isGroup: boolean;
} {
  const clean = sanitizeMondayText(raw || '', false);
  if (!clean) {
    return { frequence: 'Hebdomadaire', memberNames: [], customEmail: '', isGroup: false };
  }

  const segments = clean.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
  let frequence = '';
  let memberNames: string[] = [];
  let customEmail = '';

  for (const seg of segments) {
    const membersMatch = seg.match(/^Membres\s*:\s*(.+)$/i);
    if (membersMatch) {
      memberNames = Array.from(
        new Set(
          membersMatch[1]
            .split(/[,;]+/)
            .map((m) => m.trim())
            .filter(Boolean)
        )
      );
      continue;
    }
    const emailMatch = seg.match(/^Email\s*:\s*(.+)$/i);
    if (emailMatch) {
      const candidate = emailMatch[1].trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) {
        customEmail = candidate;
      }
      continue;
    }
    if (!frequence) {
      frequence = seg;
    }
  }

  return {
    frequence: frequence || 'Hebdomadaire',
    memberNames,
    customEmail,
    isGroup: memberNames.length > 0,
  };
}

export function parseActionDemandeur(raw: string): { demandeur: string; groupTag: string } {
  const clean = sanitizeMondayText(raw || '', false);
  const m = clean.match(/^(.*?)(?:\s*[·\-]\s*)?\[Groupe\s*:\s*([^\]]+)\]\s*$/i);
  if (!m) return { demandeur: clean, groupTag: '' };
  return {
    demandeur: m[1].trim(),
    groupTag: m[2].trim(),
  };
}

export function encodeActionDemandeur(author: string, groupTag?: string): string {
  const baseAuthor = parseActionDemandeur(author || '').demandeur || 'Direction';
  const cleanGroup = sanitizeMondayText(groupTag || '', false);
  if (!cleanGroup) return baseAuthor.slice(0, 240);
  return `${baseAuthor} · [Groupe: ${cleanGroup}]`.slice(0, 240);
}

export function doesActionMatchSingleName(action: ActionMatchLike, targetName: string): boolean {
  const pFull = normStr(targetName);
  if (!pFull || pFull.length < 2) return false;

  const pParts = pFull
    .split(/[\s/,&-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !['service', 'direction', 'autre', 'parc'].includes(t));

  const ownerList =
    action.ownerTokens.length > 0
      ? action.ownerTokens
      : [action.responsableNames, action.pilote].filter(Boolean);

  for (const rawOwner of ownerList) {
    const oNorm = normStr(rawOwner);
    if (!oNorm || oNorm === 'non attribue') continue;
    if (oNorm === pFull) return true;

    const oParts = oNorm
      .split(/[\s/,&-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);

    if (pParts.length >= 2 && oParts.length >= 2) {
      const allMatch =
        pParts.every((pp) => oParts.includes(pp)) || oParts.every((op) => pParts.includes(op));
      if (allMatch) return true;
      continue;
    }

    if (pParts.length >= 2 && oParts.length === 1) {
      const single = oParts[0];
      if (single.length >= 4 && single === pParts[0]) return true;
      if (single.length >= 4 && single !== 'guillou' && pParts.includes(single)) return true;
      continue;
    }

    if (pParts.length === 1 && pFull.length >= 3) {
      if (oParts.includes(pFull)) return true;
    }
  }

  return false;
}

export function doesActionMatchPerson(
  action: ActionMatchLike,
  person: PersonMatchLike,
  opts?: { includeGroupMembers?: boolean }
): boolean {
  if (person.isGroup) {
    const groupNorm = normStr(person.name);
    if (groupNorm && normStr(action.groupTag || '') === groupNorm) return true;
    if (doesActionMatchSingleName(action, person.name)) return true;
    if (opts?.includeGroupMembers && person.memberNames?.length) {
      return person.memberNames.some((member) => doesActionMatchSingleName(action, member));
    }
    return false;
  }

  if (
    person.personIds.length > 0 &&
    action.responsableIds.some((id) => person.personIds.includes(id))
  ) {
    return true;
  }

  return doesActionMatchSingleName(action, person.name);
}

export function formatMondayGraphError(errors: any[], fallback: string): string {
  const first = errors?.[0];
  if (!first) return fallback;
  const msg = String(first.message || fallback).trim();
  const detail = first?.extensions?.error_data;
  if (detail && typeof detail === 'object') {
    const extra = detail.column_name || detail.error_reason || detail.column_id || '';
    if (extra) return `${msg} (${String(extra)})`;
  }
  return msg || fallback;
}
