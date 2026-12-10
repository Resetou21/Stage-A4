import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import {
  CommunicationViaLesAnimatricesBoard,
  TableauCompletChantierBoard,
  VisitesClientsBoard,
  callMondayApi,
  clearBoardCache,
} from '@api/BoardSDK';

const ANIMATEURS = ['Natacha THOMAS', 'Ketty PAULIN', 'Emilie TOBIE', 'Andre LEVESQUE'] as const;
const labelOf = (firstName: string) => ANIMATEURS.find((a) => a.toLowerCase().startsWith(firstName.toLowerCase()));
const BON = 'Globalement bon';
const DAY = 86400000;
const iso = (d: Date | null | undefined) => (d && !Number.isNaN(new Date(d).getTime()) ? new Date(d).toISOString() : null);
const norm = (s: string) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export interface PlanActionItem {
  id: string;
  action: string;
  statut: string | null;
  categorie: string;
}

export interface PlanItem {
  id: string;
  chantier: string;
  action: string;
  statut: string | null;
  categorie: string;
  dateVisite: string | null;
  groupTitle: string;
  groupId: string;
  actions: PlanActionItem[];
}

export interface VisitItem {
  id: string;
  chantier: string;
  date: string | null;
  qualite: string | null;
}

const visitsOverviewCache = new Map<string, { timestamp: number; data: any }>();
const inFlightVisitsOverview = new Map<string, Promise<any>>();

const chantierQualityCache = new Map<string, { timestamp: number; data: any }>();
const inFlightChantierQuality = new Map<string, Promise<any>>();

const visitsPlansCache = new Map<string, { timestamp: number; data: any }>();
const inFlightVisitsPlans = new Map<string, Promise<any>>();

const commsCache = new Map<string, { timestamp: number; data: any }>();
const inFlightComms = new Map<string, Promise<any>>();

export function clearVisitsOverviewCache() {
  visitsOverviewCache.clear();
  chantierQualityCache.clear();
  visitsPlansCache.clear();
  commsCache.clear();
}

/* ---------- 1. Visites clients Overview (Rapide : KPI 279/385, Graphique & Jauges en ~3s) ---------- */
export const getVisitsOverview = createServerFn({ method: 'GET' })
  .validator(z.object({ firstName: z.string().min(1) }))
  .handler(async ({ data }) => {
    const k = data.firstName.toLowerCase();
    const cached = visitsOverviewCache.get(k);
    if (cached && Date.now() - cached.timestamp < 60000) {
      return cached.data;
    }
    const inFlight = inFlightVisitsOverview.get(k);
    if (inFlight) return inFlight;

    const promise = (async () => {
      const empty = {
        year: new Date().getFullYear(),
        monthly: Array(12).fill(0) as number[],
        monthlyVisits: Array.from({ length: 12 }, () => [] as VisitItem[]),
        yearCount: 0,
        satTotal: null as number | null,
        satMonth: null as number | null,
        recent: [] as VisitItem[],
      };
      const label = labelOf(data.firstName);
      if (!label) return empty;

      const target = norm(label);
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth();
      const res = { ...empty, year };
      let bonAll = 0, ratedAll = 0, bonMonth = 0, ratedMonth = 0;

      const from = `${year}-01-01`;
      const to = `${year}-12-31`;
      const today = now.toISOString().slice(0, 10);
      const t0Date = new Date(`${today}T00:00:00.000Z`);
      const dow = (t0Date.getUTCDay() + 6) % 7;
      const lastMonday = new Date(t0Date.getTime() - (dow + 7) * DAY).toISOString().slice(0, 10);
      const recent: VisitItem[] = [];

      const fetchRange = async (rangeFrom: string, rangeTo: string) => {
        let curRange: string | null = null;
        const rangeItems: any[] = [];
        do {
          const qInit = `
            query GetVisitsRange {
              boards(ids: [1977798116]) {
                items_page(limit: 500, query_params: {
                  rules: [
                    { column_id: "date_mkrcgy18", compare_value: ["${rangeFrom}"], operator: greater_than_or_equals },
                    { column_id: "date_mkrcgy18", compare_value: ["${rangeTo}"], operator: lower_than }
                  ]
                }) {
                  cursor
                  items {
                    id
                    name
                    date: column_values(ids: ["date_mkrcgy18"]) { text }
                    anim: column_values(ids: ["lookup_mkvgpaca"]) { ... on MirrorValue { display_value } text }
                    qual: column_values(ids: ["status"]) { ... on StatusValue { label } text }
                    chantier: column_values(ids: ["board_relation_mktd1vha"]) { ... on BoardRelationValue { display_value } text }
                  }
                }
              }
            }
          `;
          const qCursor = `
            query GetVisitsRangeCursor($cursor: String!) {
              next_items_page(limit: 500, cursor: $cursor) {
                cursor
                items {
                  id
                  name
                  date: column_values(ids: ["date_mkrcgy18"]) { text }
                  anim: column_values(ids: ["lookup_mkvgpaca"]) { ... on MirrorValue { display_value } text }
                  qual: column_values(ids: ["status"]) { ... on StatusValue { label } text }
                  chantier: column_values(ids: ["board_relation_mktd1vha"]) { ... on BoardRelationValue { display_value } text }
                }
              }
            }
          `;

          const apiRes: any = curRange
            ? await callMondayApi(qCursor, { variables: { cursor: curRange } })
            : await callMondayApi(qInit);

          const page = curRange
            ? (apiRes?.data?.next_items_page ?? apiRes?.next_items_page)
            : (apiRes?.data?.boards?.[0]?.items_page ?? apiRes?.boards?.[0]?.items_page);
          if (!page) break;
          rangeItems.push(...(page.items || []));
          curRange = page.cursor;
        } while (curRange);
        return rangeItems;
      };

      const ranges = [
        [`${year}-01-01`, `${year}-05-01`],
        [`${year}-05-01`, `${year}-09-01`],
        [`${year}-09-01`, `${year + 1}-01-01`],
      ];

      const parts = await Promise.all(ranges.map(([rf, rt]) => fetchRange(rf, rt)));
      const allItems = parts.flat();

      for (const it of allItems) {
        const animCv = it.anim?.[0];
        const rawDisp = (animCv?.display_value || animCv?.text || '').trim();
        const names = rawDisp ? rawDisp.split(',').map(norm) : [];
        if (!names.includes(target)) continue;

        const dtStr = it.date?.[0]?.text || '';
        const qStr = it.qual?.[0]?.label || it.qual?.[0]?.text || null;
        const chCv = it.chantier?.[0];
        const chantier = (chCv?.display_value || chCv?.text || '').trim() || it.name;

        if (dtStr) {
          if (dtStr >= lastMonday && dtStr <= today) {
            recent.push({ id: it.id, chantier, date: dtStr, qualite: qStr });
          }
          if (dtStr >= from && dtStr <= to) {
            const m = parseInt(dtStr.slice(5, 7), 10) - 1;
            res.monthly[m]! += 1;
            res.monthlyVisits[m]?.push({ id: it.id, chantier, date: dtStr, qualite: qStr });
            res.yearCount++;
            if (qStr) {
              ratedAll++;
              if (qStr === BON) bonAll++;
              if (m === month) {
                ratedMonth++;
                if (qStr === BON) bonMonth++;
              }
            }
          }
        }
      }

      res.recent = recent;
      res.satTotal = ratedAll ? (bonAll / ratedAll) * 100 : null;
      res.satMonth = ratedMonth ? (bonMonth / ratedMonth) * 100 : null;
      visitsOverviewCache.set(k, { timestamp: Date.now(), data: res });
      return res;
    })();

    inFlightVisitsOverview.set(k, promise);
    try {
      return await promise;
    } finally {
      inFlightVisitsOverview.delete(k);
    }
  });

/* ---------- 2. Plans d'actions des visites (22 chantiers, chargé directement et en parallèle) ---------- */
export const getVisitsPlans = createServerFn({ method: 'GET' })
  .validator(z.object({ firstName: z.string().min(1) }))
  .handler(async ({ data }) => {
    const k = data.firstName.toLowerCase();
    const cached = visitsPlansCache.get(k);
    if (cached && Date.now() - cached.timestamp < 60000) {
      return cached.data;
    }
    const inFlight = inFlightVisitsPlans.get(k);
    if (inFlight) return inFlight;

    const promise = (async () => {
      const empty = { plansOpen: [] as PlanItem[], plansClosedYear: 0 };
      const label = labelOf(data.firstName);
      if (!label) return empty;

    const target = norm(label);
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const monthStart = `${year}-${String(month + 1).padStart(2, '0')}-01`;

    // 1. Récupérer les sous-éléments ouverts (Non fait & non abandonné) avec filtre natif Monday ultra-rapide
    const pOpen = (async () => {
      let cur: string | null = null;
      const openItems: any[] = [];
      do {
        const qInit = `
          query GetOpenSubsInit {
            boards(ids: [1978388826]) {
              items_page(limit: 500, query_params: {
                rules: [
                  { column_id: "color_mkv1tk6f", compare_value: [1, 3], operator: not_any_of }
                ]
              }) {
                cursor
                items {
                  id
                  name
                  parent_item {
                    id
                    name
                    group { id title }
                    column_values(ids: ["lookup_mkvgpaca", "date_mkrcgy18", "board_relation_mktd1vha"]) {
                      id
                      text
                      ... on MirrorValue { display_value }
                      ... on BoardRelationValue { display_value }
                    }
                  }
                  column_values(ids: ["color_mkv1tk6f", "text_mkrhcpzc", "date_mkwrr950", "dropdown_mkv1j4z1"]) {
                    id
                    text
                    ... on StatusValue { label }
                  }
                }
              }
            }
          }
        `;
        const qCursor = `
          query GetOpenSubsCursor($cursor: String!) {
            boards(ids: [1978388826]) {
              items_page(limit: 500, cursor: $cursor) {
                cursor
                items {
                  id
                  name
                  parent_item {
                    id
                    name
                    group { id title }
                    column_values(ids: ["lookup_mkvgpaca", "date_mkrcgy18", "board_relation_mktd1vha"]) {
                      id
                      text
                      ... on MirrorValue { display_value }
                      ... on BoardRelationValue { display_value }
                    }
                  }
                  column_values(ids: ["color_mkv1tk6f", "text_mkrhcpzc", "date_mkwrr950", "dropdown_mkv1j4z1"]) {
                    id
                    text
                    ... on StatusValue { label }
                  }
                }
              }
            }
          }
        `;
        const res: any = cur
          ? await callMondayApi(qCursor, { variables: { cursor: cur } })
          : await callMondayApi(qInit);
        const page = res?.data?.boards?.[0]?.items_page ?? res?.boards?.[0]?.items_page;
        if (!page) break;
        for (const it of page.items || []) {
          const cvSt = it.column_values?.find((c: any) => c.id === 'color_mkv1tk6f');
          const st = (cvSt?.label || cvSt?.text || '').trim().toLowerCase();
          // Exclure Fait, Validé, Sans objet et Abandonné
          if (st && st !== 'fait' && st !== 'validé' && st !== 'valide' && st !== 'sans objet' && !st.includes('abandon')) {
            openItems.push(it);
          }
        }
        cur = page.cursor;
      } while (cur);
      return openItems;
    })();

    // 2. Compter les actions clôturées dans le mois
    const pClosed = (async () => {
      try {
        const qClosed = `
          query GetClosedSubs {
            boards(ids: [1978388826]) {
              items_page(limit: 500, query_params: {
                rules: [
                  { column_id: "date_mkwrr950", compare_value: ["${monthStart}"], operator: greater_than_or_equals }
                ]
              }) {
                items {
                  id
                  parent_item {
                    column_values(ids: ["lookup_mkvgpaca"]) {
                      ... on MirrorValue { display_value }
                      text
                    }
                  }
                  column_values(ids: ["color_mkv1tk6f"]) {
                    text
                    ... on StatusValue { label }
                  }
                }
              }
            }
          }
        `;
        const res: any = await callMondayApi(qClosed);
        const items = res?.data?.boards?.[0]?.items_page?.items || res?.boards?.[0]?.items_page?.items || [];
        let count = 0;
        for (const it of items) {
          const animCv = it.parent_item?.column_values?.find((c: any) => c.id === 'lookup_mkvgpaca');
          const anim = (animCv?.display_value || animCv?.text || '').toLowerCase();
          if (!anim.includes(target)) continue;
          const cvSt = it.column_values?.find((c: any) => c.id === 'color_mkv1tk6f');
          const st = (cvSt?.label || cvSt?.text || '').trim().toLowerCase();
          if (st === 'fait') count++;
        }
        return count;
      } catch (_) {
        return 0;
      }
    })();

    const [rawSubs, closedCount] = await Promise.all([pOpen, pClosed]);

    // Regrouper par visite parente / chantier
    const plansByParent = new Map<string, any>();
    for (const s of rawSubs) {
      const parent = s.parent_item;
      if (!parent) continue;
      const animCv = parent.column_values?.find((c: any) => c.id === 'lookup_mkvgpaca');
      const anim = (animCv?.display_value || animCv?.text || '').toLowerCase();
      if (!anim.includes(target)) continue;

      const pid = String(parent.id);
      const cvAction = s.column_values?.find((c: any) => c.id === 'text_mkrhcpzc');
      const cvStatut = s.column_values?.find((c: any) => c.id === 'color_mkv1tk6f');
      const cvCat = s.column_values?.find((c: any) => c.id === 'dropdown_mkv1j4z1');
      const rawAct = (cvAction?.text || '').trim();
      const rawName = (s.name || '').trim();
      const actText = rawAct && rawAct.toLowerCase() !== 'incoming form answer'
        ? rawAct
        : (rawName && rawName.toLowerCase() !== 'incoming form answer' ? rawName : '—');
      const stText = cvStatut?.label || cvStatut?.text || null;
      const catText = cvCat?.text || '';

      const chCv = parent.column_values?.find((c: any) => c.id === 'board_relation_mktd1vha');
      const chName = (chCv?.display_value || chCv?.text || '').trim() || parent.name;
      const pDate = parent.column_values?.find((c: any) => c.id === 'date_mkrcgy18')?.text || null;

      if (!plansByParent.has(pid)) {
        plansByParent.set(pid, {
          id: pid,
          chantier: chName,
          dateVisite: pDate,
          groupTitle: parent.group?.title || 'Visites clients',
          groupId: parent.group?.id || 'topics',
          actions: [] as PlanActionItem[],
        });
      }

      plansByParent.get(pid).actions.push({
        id: String(s.id),
        action: actText,
        statut: stText,
        categorie: catText,
      });
    }

    const plansOpen: PlanItem[] = [];
    for (const p of plansByParent.values()) {
      plansOpen.push({
        ...p,
        action: p.actions.map((a: PlanActionItem) => a.action).filter(Boolean).join(' • '),
        statut: p.actions.length === 1 ? p.actions[0].statut : p.actions.some((a: PlanActionItem) => a.statut === 'En cours') ? 'En cours' : p.actions[0].statut,
        categorie: Array.from(new Set(p.actions.map((a: PlanActionItem) => a.categorie).filter(Boolean))).join(', '),
      });
    }

    const result = {
      plansOpen,
      plansClosedYear: closedCount,
    };
    visitsPlansCache.set(k, { timestamp: Date.now(), data: result });
    return result;
  })();

  inFlightVisitsPlans.set(k, promise);
  try {
    return await promise;
  } finally {
    inFlightVisitsPlans.delete(k);
  }
});

/* ---------- 3. Visites clients Dashboard (Fonction combinée complète) ---------- */
export const getVisitsDashboard = createServerFn({ method: 'GET' })
  .validator(z.object({ firstName: z.string().min(1) }))
  .handler(async ({ data }) => {
    const [overview, plans] = await Promise.all([
      getVisitsOverview({ data }),
      getVisitsPlans({ data }),
    ]);
    return {
      ...overview,
      plansOpen: plans.plansOpen,
      plansClosedYear: plans.plansClosedYear,
    };
  });

/* ---------- 4. Qualité des chantiers (Tableau complet chantier) ---------- */
export const getChantierQuality = createServerFn({ method: 'GET' })
  .validator(z.object({ firstName: z.string().min(1) }))
  .handler(async ({ data }) => {
    const k = data.firstName.toLowerCase();
    const cached = chantierQualityCache.get(k);
    if (cached && Date.now() - cached.timestamp < 60000) {
      return cached.data;
    }
    const inFlight = inFlightChantierQuality.get(k);
    if (inFlight) return inFlight;

    const promise = (async () => {
      type Q = { id: string; chantier: string; date: string | null; resultat: string | null };
      type Alert = { id: string; texte: string; date: string | null };
      type FinContratAlert = {
        id: string;
        chantier: string;
        dateFin: string;
        daysRemaining: number;
        hasHygiene: boolean;
        cleInfo: string | null;
        machines: string[];
      };
      const out = {
        stars: { s3: 0, s2: 0, s1: 0, s0: 0 },
        insatisfaits: [] as Q[],
        controle2Mois: [] as Q[],
        nonVus11Mois: [] as Q[],
        alerts: [] as Alert[],
        finContratMateriel: [] as FinContratAlert[],
      };
      const label = labelOf(data.firstName);
      if (!label) return out;
      const elevenMonthsAgo = new Date(); elevenMonthsAgo.setMonth(elevenMonthsAgo.getMonth() - 11);
      const todayMidnight = new Date();
      todayMidnight.setHours(0, 0, 0, 0);
      const board = new TableauCompletChantierBoard();
      let cur: string | null | undefined = undefined;
      let itemsFound = 0;

      try {
        do {
          const page = await board
            .items()
            .withColumns([
              'c1', 'c2', 'c3', 'rsultatDernierContrle', 'dernierContrle', 'dernierContrle1',
              'column3', 'column2', 'column1', 'column', 'alerte2', 'alerte3',
              'texteDalerteAnimatrice1', 'datePrvRdvDes2Mois', 'rdv2Mois',
              'dateFinContrat', 'materielRecupereVu', 'elementHygiene', 'cle', 'doubleCle', 'keycafe',
            ])
            .where({ animateur: label, group: 'topics' })
            .orderBy({ column: 'name', direction: 'asc' })
            .withPagination(cur ? { limit: 500, cursor: cur } : { limit: 500 })
            .execute();

          itemsFound += (page.items || []).length;

          for (const it of page.items || []) {
            const texte = (it.texteDalerteAnimatrice1 ?? '').trim();
            if (texte && it.rdv2Mois !== true) {
              const d2 = it.datePrvRdvDes2Mois ? new Date(it.datePrvRdvDes2Mois) : null;
              out.alerts.push({ id: it.id, texte, date: d2 && !Number.isNaN(d2.getTime()) ? d2.toISOString() : null });
            }

            // Alerte récupération matériel & produits : 15 jours avant la date de fin de contrat (avec case Vu + pastilles)
            if (it.dateFinContrat && it.materielRecupereVu !== true) {
              const dFin = new Date(it.dateFinContrat);
              if (!Number.isNaN(dFin.getTime())) {
                dFin.setHours(0, 0, 0, 0);
                const daysRemaining = Math.round((dFin.getTime() - todayMidnight.getTime()) / DAY);
                if (daysRemaining <= 15 && daysRemaining >= -60) {
                  const hasHygiene = norm(String(it.elementHygiene ?? '')) === 'oui';
                  const cleParts = [
                    it.cle ? `Clé ${String(it.cle).trim()}` : '',
                    it.doubleCle ? `Double ${String(it.doubleCle).trim()}` : '',
                    it.keycafe ? `Keycafe ${String(it.keycafe).trim()}` : '',
                  ].filter((p) => p && !/\b(non|aucun|aucune|néant|neant|-)\b/i.test(p));
                  out.finContratMateriel.push({
                    id: it.id,
                    chantier: it.name,
                    dateFin: dFin.toISOString(),
                    daysRemaining,
                    hasHygiene,
                    cleInfo: cleParts.length > 0 ? cleParts.join(' · ') : null,
                    machines: [],
                  });
                }
              }
            }

            const raw = it.dernierContrle ?? it.dernierContrle1 ?? null;
            const d = raw && !Number.isNaN(new Date(raw).getTime()) ? new Date(raw) : null;
            const q: Q = { id: it.id, chantier: it.name, date: iso(d), resultat: it.rsultatDernierContrle ?? it.c1 ?? null };
            const f = [it.column3, it.column2, it.column1, it.column].map((v) => (v === null || v === undefined || String(v).trim() === '' ? null : Number(String(v).replace(',', '.'))));
            if (f.some((v) => v !== null)) {
              if (f[0] === 1) out.stars.s3++;
              if (f[1] === 1) out.stars.s2++;
              if (f[2] === 1) out.stars.s1++;
              if (f[3] === 1) out.stars.s0++;
            } else {
              const c1Bon = it.c1 === BON;
              const c2Bon = it.c2 === BON;
              const c3Bon = it.c3 === BON;

              if (c1Bon && c2Bon && c3Bon) {
                out.stars.s3++;
              } else if (c1Bon && c2Bon) {
                out.stars.s2++;
              } else if (c1Bon) {
                out.stars.s1++;
              } else if (it.c1 === 'Bases non respectées' || it.c1 === "Plan d'action urgent") {
                out.stars.s0++;
              }
            }

            const fnum = (v: unknown) => { const n = Number(String(v ?? "").replace(",", ".")); return v === null || v === undefined || String(v).trim() === "" || !Number.isFinite(n) ? null : n; };
            const a2 = fnum(it.alerte2);
            const a3 = fnum(it.alerte3);
            const twoMonthsAgo = new Date();
            twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);

            const isBad = (c: unknown) => c === 'Bases non respectées' || c === "Plan d'action urgent";
            const has3Bad = isBad(it.c1) && isBad(it.c2) && isBad(it.c3);
            const isClientInsatisfait3 = (a2 !== null && a2 > 0) || has3Bad;

            if (isClientInsatisfait3) out.insatisfaits.push(q);

            const isDernierControleBad = isBad(it.c1) || (Boolean(it.rsultatDernierContrle) && it.rsultatDernierContrle !== BON);
            if (a3 === 1 || (isDernierControleBad && d && d.getTime() <= twoMonthsAgo.getTime())) {
              out.controle2Mois.push(q);
            }
            if (d && d.getTime() <= elevenMonthsAgo.getTime()) out.nonVus11Mois.push(q);
          }
          cur = page.cursor;
        } while (cur);
      } catch (e) {
        console.warn('Erreur lecture TableauCompletChantierBoard:', e);
      }

      // Enrichissement des alertes fin de contrat avec les machines affectées sur site (Tableau 5106585240)
      if (out.finContratMateriel.length > 0) {
        try {
          const mRes: any = await callMondayApi(
            `query GetMachinesForFinContrat {
              boards(ids: [5106585240]) {
                items_page(limit: 500) {
                  items {
                    id
                    name
                    group { title }
                    column_values(ids: ["dropdown_mm8d4vj2", "board_relation_mm8gxh6a", "color_mm8dremb"]) {
                      id
                      text
                      ... on BoardRelationValue { display_value linked_item_ids }
                    }
                  }
                }
              }
            }`
          );
          const mItems = mRes?.data?.boards?.[0]?.items_page?.items || mRes?.boards?.[0]?.items_page?.items || [];
          for (const m of mItems) {
            const gTitle = norm(String(m.group?.title || ''));
            if (gTitle.includes('sortie') || gTitle.includes('rebut') || gTitle.includes('archive') || gTitle.includes('detruit')) continue;
            const cols = m.column_values || [];
            const st = norm(String(cols.find((c: any) => c.id === 'color_mm8dremb')?.text || ''));
            if (st.includes('sortie') || st.includes('hors') || st.includes('rebut') || st.includes('detruit') || st.includes('reform')) continue;

            const siteText = norm(String(cols.find((c: any) => c.id === 'dropdown_mm8d4vj2')?.text || ''));
            const relCol = cols.find((c: any) => c.id === 'board_relation_mm8gxh6a');
            const linkedIds: string[] = (relCol?.linked_item_ids || []).map((x: any) => String(x));
            const relText = norm(String(relCol?.display_value || relCol?.text || ''));

            for (const fc of out.finContratMateriel) {
              const fcNorm = norm(fc.chantier);
              const matched =
                linkedIds.includes(String(fc.id)) ||
                (siteText && fcNorm && (siteText === fcNorm || siteText.includes(fcNorm) || fcNorm.includes(siteText))) ||
                (relText && fcNorm && (relText === fcNorm || relText.includes(fcNorm)));
              if (matched && m.name) {
                fc.machines.push(String(m.name).trim());
              }
            }
          }
        } catch (err) {
          console.warn('Erreur enrichissement machines fin de contrat:', err);
        }
      }

      // Fallback de secours si Tableau complet chantier renvoie 0 items
      if (itemsFound === 0) {
        try {
          const normTarget = norm(label);
          const vBoard = new VisitesClientsBoard();
          const visitsByChantier = new Map<string, Array<{ date: string; qual: string | null }>>();
          let vCur: string | null | undefined = undefined;

          do {
            const vPage: any = await vBoard
              .items()
              .withColumns(['dateVisiteClient', 'qualitDeLaPrestation', 'nomChantier', 'animateur', 'animatriceDirect'])
              .orderBy({ column: 'dateVisiteClient', direction: 'desc' })
              .withPagination(vCur ? { limit: 500, cursor: vCur } : { limit: 500 })
              .execute();

            for (const it of vPage.items || []) {
              const rawDisp = it.animateur?.displayValue ?? '';
              const names = rawDisp ? rawDisp.split(',').map(norm) : [];
              const matchByMirror = names.includes(normTarget);

              let match = false;
              if (rawDisp) {
                match = matchByMirror;
              } else {
                const creatorName = (it.creator?.name || '').toLowerCase();
                const creatorEmail = (it.creator?.email || '').toLowerCase();
                const creatorId = String(it.creator?.id || '');

                const isTargetCreator =
                  (normTarget.includes('emilie') && (creatorId === '87318933' || creatorEmail.includes('etobie') || creatorName.includes('emilie') || creatorName.includes('émilie'))) ||
                  (normTarget.includes('ketty') && (creatorId === '76526955' || creatorEmail.includes('kpaulin') || creatorName.includes('ketty'))) ||
                  (normTarget.includes('natacha') && (creatorId === '87318941' || creatorEmail.includes('nthomas') || creatorName.includes('natacha'))) ||
                  (normTarget.includes('andre') && (creatorName.includes('andre') || creatorName.includes('andré')));

                const colAnim = it.animatriceDirect ? norm(String(it.animatriceDirect)) : '';
                const matchByColAnim = colAnim ? (colAnim.includes(normTarget) || normTarget.includes(colAnim)) : false;

                match = isTargetCreator || matchByColAnim;
              }

              if (!match) continue;

              const cName = it.nomChantier?.linkedItems?.[0]?.name || it.name;
              const d = it.dateVisiteClient ? new Date(it.dateVisiteClient) : null;
              const isoStr = d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '';
              if (!isoStr) continue;

              const arr = visitsByChantier.get(cName) || [];
              arr.push({ date: isoStr, qual: it.qualitDeLaPrestation ?? null });
              visitsByChantier.set(cName, arr);
            }
            vCur = vPage.cursor;
          } while (vCur);

          for (const list of visitsByChantier.values()) {
            list.sort((a, b) => b.date.localeCompare(a.date));
            const c1 = list[0]?.qual;
            const c2 = list[1]?.qual;
            const c3 = list[2]?.qual;

            const c1Bon = c1 === BON;
            const c2Bon = c2 === BON;
            const c3Bon = c3 === BON;

            if (c1Bon && c2Bon && c3Bon) out.stars.s3++;
            else if (c1Bon && c2Bon) out.stars.s2++;
            else if (c1Bon) out.stars.s1++;
            else if (c1 === 'Bases non respectées' || c1 === "Plan d'action urgent") out.stars.s0++;
          }
        } catch (err) {
          console.warn('Erreur fallback qualité chantiers:', err);
        }
      }

      out.alerts.sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'));
      out.finContratMateriel.sort((a, b) => a.dateFin.localeCompare(b.dateFin));
      chantierQualityCache.set(k, { timestamp: Date.now(), data: out });
      return out;
    })();

    inFlightChantierQuality.set(k, promise);
    try {
      return await promise;
    } finally {
      inFlightChantierQuality.delete(k);
    }
  });

export const markFinContratVu = createServerFn({ method: 'POST' })
  .validator(z.object({ itemId: z.string().min(1), vu: z.boolean().default(true) }))
  .handler(async ({ data }) => {
    const val = data.vu ? JSON.stringify({ checked: 'true' }) : JSON.stringify({});
    await callMondayApi(
      `mutation ($itemId: ID!, $val: JSON!) {
        change_column_value(board_id: 1976599627, item_id: $itemId, column_id: "boolean_mm1cmkmj", value: $val) { id }
      }`,
      { variables: { itemId: data.itemId, val } }
    );
    clearBoardCache('1976599627');
    chantierQualityCache.clear();
    return { ok: true };
  });

/* ---------- Communication via les animatrices ---------- */
export const getCommunications = createServerFn({ method: 'GET' })
  .validator(z.object({ firstName: z.string().min(1) }))
  .handler(async ({ data }) => {
    const k = data.firstName.toLowerCase();
    const cached = commsCache.get(k);
    if (cached && Date.now() - cached.timestamp < 5000) {
      return cached.data;
    }
    const inFlight = inFlightComms.get(k);
    if (inFlight) return inFlight;

    const promise = (async () => {
      type Msg = { id: string; texte: string; date: string | null; client: string };
      const label = labelOf(data.firstName);
      if (!label || label === 'Andre LEVESQUE') return { messages: [] as Msg[] };
      const board = new CommunicationViaLesAnimatricesBoard();
      const messages: Msg[] = [];
      let cur: string | null | undefined = undefined;
      do {
        const page = await board
          .items()
          .withColumns(['vu', 'date', 'clientConcern', 'personneConcerne'])
          .where({ group: 'group_mkzb19j1', personneConcerne: label, vu: false })
          .orderBy({ column: 'date', direction: 'asc' })
          .withPagination(cur ? { limit: 500, cursor: cur } : { limit: 500 })
          .execute();
        for (const it of page.items) {
          if (it.vu === true) continue;
          messages.push({ id: it.id, texte: it.name, date: iso(it.date), client: it.clientConcern?.linkedItems?.map((l) => l.name).join(', ') ?? '' });
        }
        cur = page.cursor;
      } while (cur);
      const res = { messages };
      commsCache.set(k, { timestamp: Date.now(), data: res });
      return res;
    })();

    inFlightComms.set(k, promise);
    try {
      return await promise;
    } finally {
      inFlightComms.delete(k);
    }
  });

export const markCommunicationSeen = createServerFn({ method: 'POST' })
  .validator(z.object({ itemId: z.string().min(1), vu: z.boolean() }))
  .handler(async ({ data }) => {
    await new CommunicationViaLesAnimatricesBoard().item(data.itemId).update({ vu: data.vu }).execute();
    commsCache.clear();
    clearBoardCache('5044808167');
    return { ok: true };
  });

export const archiveCommunication = createServerFn({ method: 'POST' })
  .validator(z.object({ itemId: z.string().min(1) }))
  .handler(async ({ data }) => {
    await new CommunicationViaLesAnimatricesBoard().item(data.itemId).archive().execute();
    commsCache.clear();
    clearBoardCache('5044808167');
    return { ok: true };
  });

export const updatePlanActionStatus = createServerFn({ method: 'POST' })
  .validator(z.object({
    subitemId: z.string().min(1),
    statut: z.string().min(1),
  }))
  .handler(async ({ data }) => {
    const raw = (data.statut || '').trim().toLowerCase();
    const labelMap: Record<string, string> = {
      'non commencé': 'non commencé',
      'non commence': 'non commencé',
      'en cours': 'En cours',
      'bloqué': 'Bloqué',
      'bloque': 'Bloqué',
      'fait': 'Fait',
      'abandonné': 'Abandonné',
      'abandonne': 'Abandonné',
    };
    const finalLabel = labelMap[raw] || data.statut;

    const columnValues: Record<string, any> = {
      color_mkv1tk6f: { label: finalLabel },
    };

    if (finalLabel === 'Fait') {
      const today = new Date().toISOString().slice(0, 10);
      columnValues.date_mkwrr950 = { date: today };
    }

    const mutation = `mutation UpdateSubitem($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
        id
      }
    }`;

    await callMondayApi(mutation, {
      variables: {
        boardId: '1978388826',
        itemId: data.subitemId,
        columnValues: JSON.stringify(columnValues),
      },
    });

    clearBoardCache();
    visitsPlansCache.clear();
    return { ok: true };
  });

export const updatePlanActionText = createServerFn({ method: 'POST' })
  .validator(z.object({
    subitemId: z.string().min(1),
    action: z.string(),
  }))
  .handler(async ({ data }) => {
    const textVal = data.action.trim();
    const columnValues: Record<string, any> = {
      text_mkrhcpzc: textVal,
    };

    const mutation = `mutation UpdateSubitemText($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
        id
      }
    }`;

    await callMondayApi(mutation, {
      variables: {
        boardId: '1978388826',
        itemId: data.subitemId,
        columnValues: JSON.stringify(columnValues),
      },
    });

    if (textVal) {
      try {
        const nameMut = `mutation ($boardId: ID!, $itemId: ID!, $val: String!) {
          change_simple_column_value(board_id: $boardId, item_id: $itemId, column_id: "name", value: $val) {
            id
          }
        }`;
        await callMondayApi(nameMut, {
          variables: {
            boardId: '1978388826',
            itemId: data.subitemId,
            val: textVal.slice(0, 250),
          },
        });
      } catch (_) {}
    }

    clearBoardCache();
    visitsPlansCache.clear();
    return { ok: true };
  });

export const getSinglePlanAction = createServerFn({ method: 'GET' })
  .validator(z.object({ subitemId: z.string().min(1) }))
  .handler(async ({ data }) => {
    const freshQuery = `query GetSubitem_${Date.now()} ($id: [ID!]) {
      items(ids: $id) {
        id
        name
        column_values(ids: ["color_mkv1tk6f", "text_mkrhcpzc"]) {
          id
          text
        }
      }
    }`;
    const res = await callMondayApi(freshQuery, { variables: { id: [data.subitemId] } });
    const item = res?.data?.items?.[0];
    if (!item) return null;
    const statutCv = item.column_values?.find((c: any) => c.id === 'color_mkv1tk6f')?.text || null;
    const actionCv = (item.column_values?.find((c: any) => c.id === 'text_mkrhcpzc')?.text || item.name || '').trim();
    return {
      id: item.id,
      statut: statutCv,
      action: actionCv,
    };
  });

export interface VisitSubitemDetail {
  id: string;
  action: string;
  statut: string | null;
  categorie: string;
  commentaire: string;
  dateRealisation: string | null;
}

export interface VisitDetailData {
  id: string;
  chantier: string;
  date: string | null;
  qualite: string | null;
  commentaireClient: string;
  observeNonRemonte: string;
  infoEmail: string;
  pointsRemontes: string[];
  constatsNonRemontes: string[];
  propreteLocal: string;
  rangementMateriel: string;
  propreteMateriel: string;
  affichageCahierCharges: string;
  cahierLiaisonPresent: string;
  cahierLiaisonComplete: string;
  planningFinition: string;
  actions: VisitSubitemDetail[];
}

export const getVisitDetails = createServerFn({ method: 'GET' })
  .validator(z.object({ visitId: z.string().min(1) }))
  .handler(async ({ data }): Promise<VisitDetailData | null> => {
    const q = `query GetVisitDetails_${Date.now()} ($ids: [ID!]) {
      items(ids: $ids) {
        id
        name
        column_values(ids: [
          "date_mkrcgy18",
          "status",
          "board_relation_mktd1vha",
          "long_text_mkrb17ab",
          "long_text_mkrc50gq",
          "long_text_mkrcyt2g",
          "multi_select9bii2ysf",
          "dropdown_mkrc3jfb",
          "color_mkrcj434",
          "color_mkrcmb2x",
          "color_mkrc5k7g",
          "color_mkrc21mj",
          "color_mkrcps8n",
          "color_mkrcd1h9",
          "color_mks8f4m5"
        ]) {
          id
          text
          ... on StatusValue { label }
          ... on BoardRelationValue { display_value }
        }
        subitems {
          id
          name
          column_values(ids: [
            "text_mkrhcpzc",
            "color_mkv1tk6f",
            "dropdown_mkv1j4z1",
            "text_mkwgzjrh",
            "date_mkwrr950"
          ]) {
            id
            text
            ... on StatusValue { label }
          }
        }
      }
    }`;
    const res: any = await callMondayApi(q, { variables: { ids: [data.visitId] } });
    const item = res?.data?.items?.[0] ?? res?.items?.[0];
    if (!item) return null;

    const cvMap: Record<string, any> = {};
    for (const c of item.column_values || []) cvMap[c.id] = c;

    const splitDropdown = (id: string): string[] =>
      String(cvMap[id]?.text || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    const statusOf = (id: string): string => String(cvMap[id]?.label || cvMap[id]?.text || '').trim();

    const chantier = (
      cvMap['board_relation_mktd1vha']?.display_value ||
      cvMap['board_relation_mktd1vha']?.text ||
      item.name ||
      ''
    ).trim();

    const actions: VisitSubitemDetail[] = (item.subitems || []).map((s: any) => {
      const scv: Record<string, any> = {};
      for (const c of s.column_values || []) scv[c.id] = c;
      const rawAct = (scv['text_mkrhcpzc']?.text || '').trim();
      const rawName = (s.name || '').trim();
      const action =
        rawAct && rawAct.toLowerCase() !== 'incoming form answer'
          ? rawAct
          : rawName && rawName.toLowerCase() !== 'incoming form answer'
            ? rawName
            : '';
      return {
        id: String(s.id),
        action,
        statut: scv['color_mkv1tk6f']?.label || scv['color_mkv1tk6f']?.text || 'En cours',
        categorie: (scv['dropdown_mkv1j4z1']?.text || '').trim(),
        commentaire: (scv['text_mkwgzjrh']?.text || '').trim(),
        dateRealisation: (scv['date_mkwrr950']?.text || '').trim() || null,
      };
    });

    return {
      id: String(item.id),
      chantier,
      date: (cvMap['date_mkrcgy18']?.text || '').trim() || null,
      qualite: cvMap['status']?.label || cvMap['status']?.text || null,
      commentaireClient: (cvMap['long_text_mkrb17ab']?.text || '').trim(),
      observeNonRemonte: (cvMap['long_text_mkrc50gq']?.text || '').trim(),
      infoEmail: (cvMap['long_text_mkrcyt2g']?.text || '').trim(),
      pointsRemontes: splitDropdown('multi_select9bii2ysf'),
      constatsNonRemontes: splitDropdown('dropdown_mkrc3jfb'),
      propreteLocal: statusOf('color_mkrcj434'),
      rangementMateriel: statusOf('color_mkrcmb2x'),
      propreteMateriel: statusOf('color_mkrc5k7g'),
      affichageCahierCharges: statusOf('color_mkrc21mj'),
      cahierLiaisonPresent: statusOf('color_mkrcps8n'),
      cahierLiaisonComplete: statusOf('color_mkrcd1h9'),
      planningFinition: statusOf('color_mks8f4m5'),
      actions,
    };
  });

export const updateVisitDetails = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      visitId: z.string().min(1),
      date: z.string().nullable().optional(),
      qualite: z.string().nullable().optional(),
      commentaireClient: z.string().optional(),
      observeNonRemonte: z.string().optional(),
      infoEmail: z.string().optional(),
      pointsRemontes: z.array(z.string()).optional(),
      constatsNonRemontes: z.array(z.string()).optional(),
      propreteLocal: z.string().optional(),
      rangementMateriel: z.string().optional(),
      propreteMateriel: z.string().optional(),
      affichageCahierCharges: z.string().optional(),
      cahierLiaisonPresent: z.string().optional(),
      cahierLiaisonComplete: z.string().optional(),
      planningFinition: z.string().optional(),
    })
  )
  .handler(async ({ data }) => {
    const cols: Record<string, any> = {};
    if (data.date !== undefined) {
      cols.date_mkrcgy18 = data.date && /^\d{4}-\d{2}-\d{2}/.test(data.date) ? { date: data.date.slice(0, 10) } : {};
    }
    if (data.qualite !== undefined && data.qualite) {
      cols.status = { label: data.qualite };
    }
    if (data.commentaireClient !== undefined) {
      cols.long_text_mkrb17ab = { text: data.commentaireClient };
    }
    if (data.observeNonRemonte !== undefined) {
      cols.long_text_mkrc50gq = { text: data.observeNonRemonte };
    }
    if (data.infoEmail !== undefined) {
      cols.long_text_mkrcyt2g = { text: data.infoEmail };
    }
    if (data.pointsRemontes !== undefined) {
      cols.multi_select9bii2ysf = { labels: data.pointsRemontes };
    }
    if (data.constatsNonRemontes !== undefined) {
      cols.dropdown_mkrc3jfb = { labels: data.constatsNonRemontes };
    }
    const setOptStatus = (colId: string, val?: string) => {
      if (val === undefined) return;
      cols[colId] = val ? { label: val } : {};
    };
    setOptStatus('color_mkrcj434', data.propreteLocal);
    setOptStatus('color_mkrcmb2x', data.rangementMateriel);
    setOptStatus('color_mkrc5k7g', data.propreteMateriel);
    setOptStatus('color_mkrc21mj', data.affichageCahierCharges);
    setOptStatus('color_mkrcps8n', data.cahierLiaisonPresent);
    setOptStatus('color_mkrcd1h9', data.cahierLiaisonComplete);
    setOptStatus('color_mks8f4m5', data.planningFinition);

    if (Object.keys(cols).length === 0) return { ok: true };

    const mutation = `mutation UpdateVisit($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(
        board_id: $boardId,
        item_id: $itemId,
        column_values: $columnValues,
        create_labels_if_missing: true
      ) { id }
    }`;
    await callMondayApi(mutation, {
      variables: {
        boardId: '1977798116',
        itemId: data.visitId,
        columnValues: JSON.stringify(cols),
      },
    });

    clearBoardCache('1977798116');
    visitsOverviewCache.clear();
    return { ok: true };
  });

export const createVisitPlanAction = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      visitId: z.string().min(1),
      action: z.string().min(2),
      categorie: z.string().optional(),
      statut: z.string().optional(),
      commentaire: z.string().optional(),
    })
  )
  .handler(async ({ data }): Promise<VisitSubitemDetail> => {
    const cleanAction = data.action.trim();
    const rawSt = (data.statut || 'En cours').trim().toLowerCase();
    const statutLabel = rawSt.includes('non') ? 'non commencé' : rawSt === 'fait' ? 'Fait' : 'En cours';
    const cleanCat = (data.categorie || '').trim();
    const cleanComm = (data.commentaire || '').trim();

    const cols: Record<string, any> = {
      text_mkrhcpzc: cleanAction,
      color_mkv1tk6f: { label: statutLabel },
    };
    if (cleanCat) {
      cols.dropdown_mkv1j4z1 = { labels: [cleanCat] };
    }
    if (cleanComm) {
      cols.text_mkwgzjrh = cleanComm;
    }

    const mutation = `mutation CreateVisitAction($parentId: ID!, $name: String!, $columnValues: JSON!) {
      create_subitem(
        parent_item_id: $parentId,
        item_name: $name,
        column_values: $columnValues,
        create_labels_if_missing: true
      ) {
        id
        name
      }
    }`;

    const res: any = await callMondayApi(mutation, {
      variables: {
        parentId: data.visitId,
        name: cleanAction.slice(0, 240),
        columnValues: JSON.stringify(cols),
      },
    });
    const created = res?.data?.create_subitem ?? res?.create_subitem;
    const newId = created?.id ? String(created.id) : String(Date.now());

    clearBoardCache();
    visitsPlansCache.clear();

    return {
      id: newId,
      action: cleanAction,
      statut: statutLabel,
      categorie: cleanCat,
      commentaire: cleanComm,
      dateRealisation: null,
    };
  });

export const sendAlertToMaintenance = createServerFn({ method: 'POST' })
  .validator(z.object({
    senderName: z.string().min(1),
    context: z.string().optional(),
    message: z.string().min(2),
  }))
  .handler(async ({ data }) => {
    const todayIso = new Date().toISOString().split('T')[0];
    const cleanContext = data.context?.trim();
    const itemTitle = `[Atelier / Christophe] ${data.senderName}${cleanContext ? ` (${cleanContext})` : ''} — ${data.message.trim()}`.slice(0, 240);

    const colValues: Record<string, any> = {
      date_mkwrkqy5: { date: todayIso },
      color_mkzat86a: { label: 'Christophe (Atelier)' },
    };

    const mutation = `mutation CreateAtelierAlert($boardId: ID!, $groupId: String, $itemName: String!, $columnValues: JSON!) {
      create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName, column_values: $columnValues, create_labels_if_missing: true) {
        id
      }
    }`;

    try {
      const res = await callMondayApi(mutation, {
        variables: {
          boardId: '5044808167',
          groupId: 'group_mkzb19j1',
          itemName: itemTitle,
          columnValues: JSON.stringify(colValues),
        },
      });
      clearBoardCache('5044808167');
      commsCache.clear();
      return { ok: true, id: res?.data?.create_item?.id ? String(res.data.create_item.id) : undefined };
    } catch {
      const fallbackRes = await callMondayApi(mutation, {
        variables: {
          boardId: '5044808167',
          groupId: 'group_mkzb19j1',
          itemName: itemTitle,
          columnValues: JSON.stringify({ date_mkwrkqy5: { date: todayIso } }),
        },
      });
      clearBoardCache('5044808167');
      commsCache.clear();
      return { ok: true, id: fallbackRes?.data?.create_item?.id ? String(fallbackRes.data.create_item.id) : undefined };
    }
  });

const alertContextsCache = new Map<string, { timestamp: number; data: { chantiers: string[]; machines: Array<{ id: string; name: string; type: string; site: string }> } }>();

export const getAlertContexts = createServerFn({ method: 'GET' })
  .validator(z.object({ firstName: z.string().min(1) }))
  .handler(async ({ data }) => {
    const k = data.firstName.toLowerCase();
    const cached = alertContextsCache.get(k);
    if (cached && Date.now() - cached.timestamp < 300_000) {
      return cached.data;
    }

    const label = labelOf(data.firstName);
    const chantiersSet = new Set<string>();
    const machines: Array<{ id: string; name: string; type: string; site: string }> = [];

    const readChantiers = async () => {
      if (!label) return;
      try {
        const page = await new TableauCompletChantierBoard()
          .items()
          .withColumns(['animateur'])
          .where({ animateur: label, group: 'topics' })
          .orderBy({ column: 'name', direction: 'asc' })
          .withPagination({ limit: 500 })
          .execute();
        for (const it of page.items || []) {
          const n = (it.name || '').trim();
          if (n) chantiersSet.add(n);
        }
      } catch (err) {
        console.warn('getAlertContexts chantiers error:', err);
      }
    };

    const readMachines = async () => {
      try {
        const res = await callMondayApi(
          `query GetAlertMachines {
            boards(ids: [5106585240]) {
              items_page(limit: 500) {
                items {
                  id
                  name
                  group {
                    id
                    title
                  }
                  column_values(ids: ["color_mm8t2mn5", "dropdown_mm8d4vj2", "color_mm8dremb"]) {
                    id
                    text
                  }
                }
              }
            }
          }`
        );
        const items = res?.data?.boards?.[0]?.items_page?.items || res?.boards?.[0]?.items_page?.items || [];
        const excludedTypes = ['batterie', 'chargeur', 'charge', 'accu', 'cable', 'flexible', 'accessoire', 'suceur', 'lamelle', 'bavette', 'disque'];
        for (const it of items) {
          const name = String(it.name || '').trim();
          if (!name) continue;

          // Exclure les groupes d'archivage ou de mise au rebut
          const groupTitle = norm(String(it.group?.title || ''));
          if (groupTitle.includes('sortie') || groupTitle.includes('rebut') || groupTitle.includes('archive') || groupTitle.includes('detruit')) {
            continue;
          }

          const cols = it.column_values || [];
          const type = String(cols.find((c: any) => c.id === 'color_mm8t2mn5')?.text || '').trim();
          const site = String(cols.find((c: any) => c.id === 'dropdown_mm8d4vj2')?.text || '').trim();
          const status = norm(String(cols.find((c: any) => c.id === 'color_mm8dremb')?.text || ''));

          // Exclure les machines qui ne sont plus sur le parc (sorties, détruites, réformées, hors parc)
          if (status.includes('sortie') || status.includes('hors') || status.includes('rebut') || status.includes('detruit') || status.includes('reform')) {
            continue;
          }

          const typeLow = norm(type);
          const nameLow = norm(name);
          if (excludedTypes.some((kw) => typeLow.includes(kw))) continue;
          if ((nameLow.includes('batterie') || nameLow.includes('chargeur')) && !/\b(a|avec|sur|sans)\s+batteries?\b/.test(nameLow)) continue;
          machines.push({ id: String(it.id), name, type: type || 'Général', site });
          if (site && site !== '—' && site.toLowerCase() !== 'non attribué') {
            chantiersSet.add(site);
          }
        }
        machines.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' }));
      } catch (err) {
        console.warn('getAlertContexts machines error:', err);
      }
    };

    await Promise.all([readChantiers(), readMachines()]);

    const payload = {
      chantiers: Array.from(chantiersSet).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })),
      machines,
    };
    alertContextsCache.set(k, { timestamp: Date.now(), data: payload });
    return payload;
  });

export type MaintenanceFile = {
  url: string;
  name: string;
  isImage: boolean;
};

export type MaintenanceExchange = {
  id: string;
  title: string;
  date: string;
  seen: boolean;
  direction: 'to_atelier' | 'from_atelier';
  sender: string;
  recipient: string;
  context?: string;
  message: string;
  files?: MaintenanceFile[];
  fileUrl?: string;
  fileName?: string;
  isImage?: boolean;
};

export const getMaintenanceExchanges = createServerFn({ method: 'GET' })
  .validator(z.object({ firstName: z.string().min(1) }))
  .handler(async ({ data }): Promise<{ exchanges: MaintenanceExchange[] }> => {
    clearBoardCache('5044808167');
    const label = labelOf(data.firstName);
    const firstNameNorm = norm(data.firstName);
    const labelNorm = norm(label || '');
    const isAdminUser =
      firstNameNorm.includes('admin') ||
      firstNameNorm.includes('guillaume') ||
      firstNameNorm.includes('laurent');

    const query = `
      query GetMaintenanceExchanges {
        boards(ids: [5044808167]) {
          items_page(limit: 150) {
            items {
              id
              name
              created_at
              column_values(ids: ["color_mkzat86a", "board_relation_mkwrnhwg", "date_mkwrkqy5", "boolean_mkwrnzkb", "file_mm98hfng"]) {
                id
                text
                value
                ... on FileValue {
                  files {
                    ... on FileAssetValue {
                      name
                      asset {
                        url
                        public_url
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    `;

    try {
      const res = await callMondayApi(query, { bypassCache: true });
      const items = res?.data?.boards?.[0]?.items_page?.items || [];

      const exchanges: MaintenanceExchange[] = [];

      for (const it of items) {
        const getCol = (id: string) => it.column_values?.find((c: any) => c.id === id)?.text || '';
        const vuCol = it.column_values?.find((c: any) => c.id === 'boolean_mkwrnzkb');
        let seen = false;
        if (vuCol?.value) {
          try {
            seen = JSON.parse(vuCol.value)?.checked === true;
          } catch {}
        }
        if (!seen && vuCol?.text === 'v') seen = true;

        const person = getCol('color_mkzat86a');
        const clientOrMachine = getCol('board_relation_mkwrnhwg');
        const dateStr = getCol('date_mkwrkqy5') || it.created_at?.split('T')[0] || '';
        const rawTitle = String(it.name || '');
        const titleNorm = norm(rawTitle);
        const personNorm = norm(person);

        // Récupération de l'ensemble des pièces jointes / photos (colonne file_mm98hfng)
        const attachedFiles: MaintenanceFile[] = [];
        const fileCol = it.column_values?.find((c: any) => c.id === 'file_mm98hfng');
        if (fileCol) {
          if (fileCol.files && Array.isArray(fileCol.files)) {
            for (const f of fileCol.files) {
              const fName = f.name || '';
              const fUrl = f.asset?.public_url || f.asset?.url || '';
              if (fUrl) {
                const lowerF = (fName || fUrl).toLowerCase();
                const isImg =
                  lowerF.endsWith('.png') ||
                  lowerF.endsWith('.jpg') ||
                  lowerF.endsWith('.jpeg') ||
                  lowerF.endsWith('.webp') ||
                  lowerF.endsWith('.gif');
                attachedFiles.push({ url: fUrl, name: fName || 'Photo jointe', isImage: isImg });
              }
            }
          }
          if (attachedFiles.length === 0 && fileCol.value) {
            try {
              const parsed = JSON.parse(fileCol.value);
              if (parsed?.files && Array.isArray(parsed.files)) {
                for (const f of parsed.files) {
                  const fName = f.name || '';
                  const fUrl = f.url || (fileCol.text || '');
                  if (fUrl) {
                    const lowerF = (fName || fUrl).toLowerCase();
                    const isImg =
                      lowerF.endsWith('.png') ||
                      lowerF.endsWith('.jpg') ||
                      lowerF.endsWith('.jpeg') ||
                      lowerF.endsWith('.webp') ||
                      lowerF.endsWith('.gif');
                    attachedFiles.push({ url: fUrl, name: fName || 'Photo jointe', isImage: isImg });
                  }
                }
              }
            } catch {}
          }
          if (attachedFiles.length === 0 && fileCol.text) {
            const fUrl = fileCol.text;
            const parts = fUrl.split('/');
            const fName = decodeURIComponent(parts[parts.length - 1] || 'Fichier joint');
            const lowerF = (fName || fUrl).toLowerCase();
            const isImg =
              lowerF.endsWith('.png') ||
              lowerF.endsWith('.jpg') ||
              lowerF.endsWith('.jpeg') ||
              lowerF.endsWith('.webp') ||
              lowerF.endsWith('.gif');
            attachedFiles.push({ url: fUrl, name: fName, isImage: isImg });
          }
        }

        const firstFile = attachedFiles[0];
        const fileUrl = firstFile?.url || undefined;
        const fileName = firstFile?.name || undefined;
        const isImage = Boolean(firstFile?.isImage);

        // Est-ce que cette alerte concerne cette animatrice (ou mode superviseur admin) ?
        const isRelatedToAnimatrice =
          isAdminUser ||
          personNorm.includes(firstNameNorm) ||
          (labelNorm && personNorm.includes(labelNorm)) ||
          titleNorm.includes(firstNameNorm) ||
          (titleNorm.includes('[atelier / christophe]') &&
            !personNorm.includes('emilie') &&
            !personNorm.includes('ketty') &&
            !personNorm.includes('natacha'));

        if (!isRelatedToAnimatrice) continue;

        let direction: 'to_atelier' | 'from_atelier' = 'to_atelier';
        if (
          titleNorm.startsWith('[parc machines') ||
          titleNorm.startsWith('[maintenance') ||
          (labelNorm && personNorm.includes(labelNorm))
        ) {
          direction = 'from_atelier';
        } else {
          direction = 'to_atelier';
        }

        // Nettoyage du message et du contexte
        let cleanMsg = rawTitle;
        let ctx = clientOrMachine;
        let senderName = data.firstName;
        const matchAtelier = rawTitle.match(/\[Atelier \/ Christophe\]\s*(.*?)\s*—\s*(.*)/i);
        if (matchAtelier) {
          const senderAndCtx = matchAtelier[1];
          cleanMsg = matchAtelier[2];
          const ctxMatch = senderAndCtx.match(/\((.*?)\)/);
          if (ctxMatch && !ctx) ctx = ctxMatch[1];
          const extractedSender = senderAndCtx.replace(/\(.*?\)/, '').trim();
          if (extractedSender) senderName = extractedSender;
        }

        exchanges.push({
          id: String(it.id),
          title: rawTitle,
          date: dateStr,
          seen,
          direction,
          sender: direction === 'to_atelier' ? senderName : 'Christophe (Atelier)',
          recipient: direction === 'to_atelier' ? 'Christophe (Atelier)' : (person || data.firstName),
          context: ctx,
          message: cleanMsg,
          files: attachedFiles.length > 0 ? attachedFiles : undefined,
          fileUrl,
          fileName,
          isImage,
        });
      }

      exchanges.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      return { exchanges };
    } catch (err) {
      console.warn('Erreur chargement échanges atelier:', err);
      return { exchanges: [] };
    }
  });

export interface MachineRepairUpdate {
  id: string;
  date: string;
  author: string;
  text: string;
}

export interface MachineRepairItem {
  id: string;
  name: string;
  machineId?: string;
  machineName: string;
  site: string;
  date: string;
  createdAt?: string;
  updatedAt?: string;
  status: 'À traiter' | 'En attente de devis' | 'En cours de réparation' | 'Réparée' | string;
  stepIndex: 0 | 1 | 2 | 3;
  isRepaired: boolean;
  actionText: string;
  underWarranty: boolean;
  fournisseur: string;
  intervenant?: string;
  interventionType?: string;
  cost: number | null;
  durationHours: number | null;
  bonNumber?: string;
  partsReplaced?: string;
  photos?: MaintenanceFile[];
  updates?: MachineRepairUpdate[];
}

export const getChantierMachineRepairs = createServerFn({ method: 'GET' })
  .validator((data: { chantiers?: string[]; firstName?: string }) => data)
  .handler(async ({ data }) => {
    try {
      const q = `query GetMachineRepairs {
        boards(ids: [5106693291]) {
          items_page(limit: 250) {
            items {
              id
              name
              created_at
              updated_at
              group {
                id
                title
              }
              updates(limit: 8) {
                id
                created_at
                text_body
                creator {
                  name
                }
              }
              column_values(ids: [
                "color_mm8vp2nd",
                "color_mm8g8tmh",
                "text_mm91y2sn",
                "board_relation_mm8gc4mh",
                "date_mm8g4vq6",
                "text_mm8vhwst",
                "boolean_mm91achg",
                "text_mm91mkdz",
                "numeric_mm8g9d6m",
                "numeric_mm8gkvfh",
                "color_mm8gmacw",
                "color_mm8gs7c7",
                "text_mm9196c1",
                "long_text_mm91bkgc",
                "file_mm95gtnd"
              ]) {
                id
                text
                value
                ... on BoardRelationValue {
                  display_value
                  linked_item_ids
                }
                ... on FileValue {
                  files {
                    ... on FileAssetValue {
                      name
                      asset {
                        url
                        public_url
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }`;

      const res: any = await callMondayApi(q, { bypassCache: true });
      const items: any[] = res?.data?.boards?.[0]?.items_page?.items || [];
      const userChantiers = (data.chantiers || []).map((c) => norm(c)).filter(Boolean);

      const parsed: MachineRepairItem[] = [];

      for (const it of items) {
        const cols = it.column_values || [];
        const getColObj = (id: string) => cols.find((c: any) => c.id === id);
        const getCol = (id: string) => {
          const c = getColObj(id);
          return String(c?.display_value || c?.text || '').trim();
        };

        const name = String(it.name || '').trim();
        const siteCol = getCol('text_mm91y2sn') || getCol('color_mm8g8tmh') || '';
        const machineCol = getColObj('board_relation_mm8gc4mh');
        const machineRel = String(machineCol?.display_value || machineCol?.text || '').trim();
        const machineId = Array.isArray(machineCol?.linked_item_ids) && machineCol.linked_item_ids[0]
          ? String(machineCol.linked_item_ids[0])
          : undefined;
        const statusRaw = getCol('color_mm8vp2nd') || '';
        const groupTitle = String(it.group?.title || '');
        const dateStr = getCol('date_mm8g4vq6') || '';
        const actionText = getCol('text_mm8vhwst') || '';
        const warrantyCol = getColObj('boolean_mm91achg');
        const underWarranty = Boolean(
          warrantyCol?.text === 'v' || String(warrantyCol?.value || '').includes('true')
        );
        const intervenant = getCol('color_mm8gmacw') || '';
        const fournisseur = getCol('text_mm91mkdz') || intervenant || '';
        const interventionType = getCol('color_mm8gs7c7') || 'Curative';
        const bonNumber = getCol('text_mm9196c1') || '';
        const partsReplaced = getCol('long_text_mm91bkgc') || '';

        // Coût (€ HT) & Durée (heures)
        const rawCost = getCol('numeric_mm8g9d6m').replace(',', '.').replace(/[^\d.-]/g, '');
        const parsedCost = rawCost !== '' ? Number(rawCost) : Number.NaN;
        const cost = Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : null;

        const rawDur = getCol('numeric_mm8gkvfh').replace(',', '.').replace(/[^\d.-]/g, '');
        const parsedDur = rawDur !== '' ? Number(rawDur) : Number.NaN;
        const durationHours = Number.isFinite(parsedDur) && parsedDur > 0 ? parsedDur : null;

        // Photos panne (colonne file_mm95gtnd)
        const photos: MaintenanceFile[] = [];
        const photoCol = getColObj('file_mm95gtnd');
        if (photoCol?.files && Array.isArray(photoCol.files)) {
          for (const f of photoCol.files) {
            const fUrl = f?.asset?.public_url || f?.asset?.url || '';
            const fName = f?.name || 'Photo panne';
            if (fUrl) {
              const lowerF = (fName || fUrl).toLowerCase();
              const isImg = /\.(png|jpe?g|webp|gif)(\?|$)/i.test(lowerF);
              photos.push({ url: fUrl, name: fName, isImage: isImg });
            }
          }
        }

        // Trame des mises à jour Monday (fil d'activité)
        const updates: MachineRepairUpdate[] = (it.updates || [])
          .map((u: any) => ({
            id: String(u.id || ''),
            date: String(u.created_at || ''),
            author: String(u.creator?.name || 'Atelier'),
            text: String(u.text_body || '').trim(),
          }))
          .filter((u: MachineRepairUpdate) => u.text.length > 0);

        // Détection statut réparé
        const statusNorm = norm(statusRaw);
        const groupNorm = norm(groupTitle);
        const isRepaired =
          statusNorm.includes('repare') ||
          statusNorm === 'fait' ||
          (groupNorm.includes('repare') && !groupNorm.includes('en reparation'));

        // Normalisation statut lisible + index d'étape de la trame (0..3)
        let displayStatus = 'En cours de réparation';
        let stepIndex: 0 | 1 | 2 | 3 = 2;
        if (isRepaired) {
          displayStatus = 'Réparée';
          stepIndex = 3;
        } else if (statusNorm.includes('devis') || statusNorm.includes('attente')) {
          displayStatus = 'En attente de devis';
          stepIndex = 1;
        } else if (statusNorm.includes('traiter') || statusNorm.includes('bloque')) {
          displayStatus = statusRaw || 'À traiter';
          stepIndex = 0;
        } else if (statusRaw) {
          displayStatus = statusRaw;
          stepIndex = 2;
        }

        // Nom de la machine nettoyé
        let machineName = machineRel || name;
        if (machineName.startsWith('Réparation Curative - ')) {
          machineName = machineName.replace('Réparation Curative - ', '');
        } else if (machineName.startsWith('Réparation - ')) {
          machineName = machineName.replace('Réparation - ', '');
        }
        // Supprimer la date en suffixe si présente ex: " - 2026-11-13"
        machineName = machineName.replace(/\s*-\s*\d{4}-\d{2}-\d{2}$/, '').trim();

        // Site / Chantier rattaché
        let finalSite = siteCol;
        if (!finalSite) {
          const siteMatch = actionText.match(/Site\s*:\s*([^·\n]+)/i);
          if (siteMatch) finalSite = siteMatch[1].trim();
        }

        const isSerialNumberSite = /^n[°o]?\s*\d+/i.test(finalSite.trim());

        if (userChantiers.length > 0 && finalSite && !isSerialNumberSite) {
          const sNorm = norm(finalSite);
          const match = userChantiers.some((uc) => sNorm.includes(uc) || uc.includes(sNorm));
          if (!match) {
            const textNorm = norm(name + ' ' + actionText);
            const textMatch = userChantiers.some((uc) => textNorm.includes(uc));
            const isCommonSite = sNorm.includes('facility') || sNorm.includes('atelier') || sNorm.includes('depot') || sNorm.includes('non prec');
            if (!textMatch && !isCommonSite) {
              // On conserve la visibilité pour ne masquer aucune réparation liée au parc commun
            }
          }
        }

        parsed.push({
          id: String(it.id),
          name,
          machineId,
          machineName: machineName || 'Machine sans nom',
          site: finalSite || 'Site atelier / Non précisé',
          date: dateStr,
          createdAt: it.created_at || undefined,
          updatedAt: it.updated_at || undefined,
          status: displayStatus,
          stepIndex,
          isRepaired,
          actionText,
          underWarranty,
          fournisseur,
          intervenant: intervenant || undefined,
          interventionType,
          cost,
          durationHours,
          bonNumber: bonNumber || undefined,
          partsReplaced: partsReplaced || undefined,
          photos: photos.length > 0 ? photos : undefined,
          updates: updates.length > 0 ? updates : undefined,
        });
      }

      // Trier : En cours / À traiter en premier, puis les plus récentes
      parsed.sort((a, b) => {
        if (a.isRepaired !== b.isRepaired) {
          return a.isRepaired ? 1 : -1;
        }
        const da = a.date || (a.createdAt ? a.createdAt.slice(0, 10) : '');
        const db = b.date || (b.createdAt ? b.createdAt.slice(0, 10) : '');
        return db.localeCompare(da);
      });

      return { repairs: parsed };
    } catch (err) {
      console.warn('Erreur chargement réparations machines:', err);
      return { repairs: [] };
    }
  });
