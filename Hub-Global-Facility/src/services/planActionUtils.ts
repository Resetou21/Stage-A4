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
}

export interface PersonMatchLike {
  name: string;
  personIds: string[];
}

export function doesActionMatchPerson(action: ActionMatchLike, person: PersonMatchLike): boolean {
  if (
    person.personIds.length > 0 &&
    action.responsableIds.some((id) => person.personIds.includes(id))
  ) {
    return true;
  }

  const pFull = normStr(person.name);
  if (!pFull || pFull.length < 2) return false;

  const pParts = pFull
    .split(/[\s/,&-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !['service', 'direction', 'autre', 'parc'].includes(t));

  // Comparaison propre token par token pour éviter toute collision d'homonymes (ex: Christine Guillou vs Laurent Guillou)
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
