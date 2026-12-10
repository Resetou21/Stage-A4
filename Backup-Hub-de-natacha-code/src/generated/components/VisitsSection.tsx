import { useEffect, useState, type ReactNode } from 'react';
import { ClipboardList, Frown, Heart, Sun } from 'lucide-react';
import { cn } from '@lib/utils';
import { getChantierQuality, getVisitsOverview, getVisitsPlans } from '@generated/server/visits';
import { Gauge, MonthlyChart } from '@generated/components/VisitsCharts';
import VisitsTable, { PlansTable, type VisitChangePatch } from '@generated/components/VisitsTables';
import InfoTip from '@generated/components/InfoTip';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog';

const MONTHS_FULL = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

type Overview = Awaited<ReturnType<typeof getVisitsOverview>>;
type Plans = Awaited<ReturnType<typeof getVisitsPlans>>;
type Quality = Awaited<ReturnType<typeof getChantierQuality>>;

const Panel = ({ title, children, className = '' }: { title: ReactNode; children: ReactNode; className?: string }) => (
  <div className={`min-w-0 rounded-[var(--radius-md)] border border-border bg-card p-5 ${className}`}>
    <h3 className="mb-4 text-base font-bold">{title}</h3>
    {children}
  </div>
);

function SubHubHeart({ widgetId, label }: { widgetId: string; label: string }) {
  const [fav, setFav] = useState(false);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'FACILITY_FAVORITES_SYNC' && Array.isArray(e.data.favoriteWidgets)) {
        setFav(e.data.favoriteWidgets.includes(widgetId));
      }
    };
    window.addEventListener('message', onMsg);
    try {
      window.parent?.postMessage({ type: 'FACILITY_REQUEST_FAVORITES' }, '*');
    } catch {}
    return () => window.removeEventListener('message', onMsg);
  }, [widgetId]);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setFav((v) => !v);
        try {
          window.parent?.postMessage({ type: 'FACILITY_TOGGLE_FAVORITE_INFO', widgetId }, '*');
        } catch {}
      }}
      title={fav ? `Retirer « ${label} » de Mes informations préférées` : `Ajouter « ${label} » à Mes informations préférées`}
      className={cn(
        'inline-flex items-center justify-center rounded-full border p-1 transition hover:scale-110 cursor-pointer',
        fav
          ? 'border-rose-300 bg-rose-50 text-rose-600'
          : 'border-border bg-background text-muted-foreground hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600'
      )}
    >
      <Heart className="h-3.5 w-3.5" fill={fav ? 'currentColor' : 'none'} />
    </button>
  );
}

export default function VisitsSection({ firstName }: { firstName: string }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [plans, setPlans] = useState<Plans | null>(null);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedMonthIdx, setSelectedMonthIdx] = useState<number | null>(null);
  const [satisfactionModal, setSatisfactionModal] = useState<'total' | 'month' | null>(null);
  const [satFilter, setSatFilter] = useState<'unsatisfied' | 'all'>('unsatisfied');

  useEffect(() => {
    let active = true;

    // 1. Visites clients (KPI 279, graphique et jauges en mode éclair)
    getVisitsOverview({ data: { firstName } })
      .then((r) => { if (active) setOverview(r ?? null); })
      .catch((e) => { console.error(e); if (active) setError('Impossible de charger les visites clients.'); });

    // 2. Qualité des chantiers (étoiles)
    getChantierQuality({ data: { firstName } })
      .then((r) => { if (active) setQuality(r ?? null); })
      .catch((e) => console.error(e));

    // 3. Plans d'actions (22 chantiers en parallèle)
    getVisitsPlans({ data: { firstName } })
      .then((r) => { if (active) setPlans(r ?? null); })
      .catch((e) => console.error(e));

    return () => { active = false; };
  }, [firstName]);

  const handleVisitChanged = (patch: VisitChangePatch) => {
    if (patch.date !== undefined || patch.qualite !== undefined) {
      setOverview((cur) => {
        if (!cur) return cur;
        const applyPatch = (v: Overview['recent'][number]) =>
          v.id === patch.id
            ? {
                ...v,
                date: patch.date !== undefined ? patch.date : v.date,
                qualite: patch.qualite !== undefined ? patch.qualite : v.qualite,
              }
            : v;
        return {
          ...cur,
          recent: cur.recent.map(applyPatch),
          monthlyVisits: cur.monthlyVisits.map((m) => m.map(applyPatch)),
        };
      });
    }
    if (patch.actionAdded) {
      getVisitsPlans({ data: { firstName } })
        .then((r) => setPlans(r ?? null))
        .catch((e) => console.error(e));
    }
  };

  const sk = <span className="inline-block h-8 w-16 animate-pulse rounded bg-muted align-middle" />;
  const stars = [
    {
      label: 'Client 3',
      icon: 3,
      value: quality?.stars.s3,
      tipLabel: 'Client 3 étoiles',
      tipText: 'Les 3 derniers contrôles consécutifs sont satisfaisants (C1, C2 et C3 = Globalement bon).',
    },
    {
      label: 'Client 2',
      icon: 2,
      value: quality?.stars.s2,
      tipLabel: 'Client 2 étoiles',
      tipText: 'Les 2 derniers contrôles sont satisfaisants (C1 et C2 = Globalement bon).',
    },
    {
      label: 'Client 1',
      icon: 1,
      value: quality?.stars.s1,
      tipLabel: 'Client 1 étoile',
      tipText: 'Le dernier contrôle est satisfaisant (C1 = Globalement bon).',
    },
    {
      label: 'Client',
      icon: 0,
      value: quality?.stars.s0,
      tipLabel: 'Client insatisfait',
      tipText: 'Le dernier contrôle est insatisfaisant (C1 = Bases non respectées ou Plan d\'action urgent).',
    },
  ];

  return (
    <section id="visites" className="scroll-mt-20">
      <h2 className="text-2xl font-extrabold uppercase tracking-tight sm:text-3xl">Suivi des visites clients &amp; plans d'actions</h2>
      <div className="mt-2 h-1 w-16 rounded-full bg-[hsl(var(--brand-orange))]" />
      {error && <p className="mt-4 text-sm text-destructive">{error}</p>}

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title={`Nombre de visites clients par mois — ${overview?.year ?? ''}`} className="lg:col-span-2">
          {overview ? (
            <MonthlyChart
              monthly={overview.monthly}
              onSelectMonth={(idx) => {
                if ((overview.monthly[idx] ?? 0) > 0) setSelectedMonthIdx(idx);
              }}
            />
          ) : (
            <div className="h-64 animate-pulse rounded bg-muted" />
          )}
        </Panel>
        <div className="flex flex-col items-center justify-center rounded-[var(--radius-md)] bg-primary p-6 text-primary-foreground">
          <p className="text-xs font-semibold uppercase tracking-widest opacity-80">Visites clients année</p>
          <p className="mt-2 text-7xl font-extrabold tabular-nums">{overview ? overview.yearCount : '…'}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Panel
          title={
            <div className="flex items-center justify-between gap-2 w-full">
              <span>Satisfaction des visites</span>
              <SubHubHeart widgetId="kpi_satisfaction_globale" label="Satisfaction Visites Clients" />
            </div>
          }
        >
          <div className="grid grid-cols-2 gap-4">
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                if (!overview) return;
                const allRated = (overview.monthlyVisits ?? []).flat().filter((v) => v.qualite);
                const hasBad = allRated.some((v) => v.qualite !== 'Globalement bon');
                setSatFilter(hasBad ? 'unsatisfied' : 'all');
                setSatisfactionModal('total');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (!overview) return;
                  const allRated = (overview.monthlyVisits ?? []).flat().filter((v) => v.qualite);
                  const hasBad = allRated.some((v) => v.qualite !== 'Globalement bon');
                  setSatFilter(hasBad ? 'unsatisfied' : 'all');
                  setSatisfactionModal('total');
                }
              }}
              title="Cliquer pour voir le détail des visites notées sur l'année"
              className="rounded-xl p-1.5 cursor-pointer transition-colors hover:bg-primary/5"
            >
              <Gauge value={overview?.satTotal ?? null} label="Total" />
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                if (!overview) return;
                const curMonth = new Date().getMonth();
                const monthRated = (overview.monthlyVisits?.[curMonth] ?? []).filter((v) => v.qualite);
                const hasBad = monthRated.some((v) => v.qualite !== 'Globalement bon');
                setSatFilter(hasBad ? 'unsatisfied' : 'all');
                setSatisfactionModal('month');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (!overview) return;
                  const curMonth = new Date().getMonth();
                  const monthRated = (overview.monthlyVisits?.[curMonth] ?? []).filter((v) => v.qualite);
                  const hasBad = monthRated.some((v) => v.qualite !== 'Globalement bon');
                  setSatFilter(hasBad ? 'unsatisfied' : 'all');
                  setSatisfactionModal('month');
                }
              }}
              title="Cliquer pour voir le détail des visites notées ce mois-ci"
              className="rounded-xl p-1.5 cursor-pointer transition-colors hover:bg-primary/5"
            >
              <Gauge value={overview?.satMonth ?? null} label="Mois" />
            </div>
          </div>
        </Panel>
        <Panel
          title={
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="flex items-center gap-1.5">
                <span>Niveau des clients (3 derniers contrôles)</span>
                <InfoTip
                  label="Niveau de qualité des chantiers"
                  text="Évaluation de la qualité sur les 3 derniers contrôles réalisés sur les chantiers en cours. Survolez chaque carte pour voir la règle précise."
                />
              </div>
              <SubHubHeart widgetId="card_repartition_etoiles" label="Répartition Qualité C1/C2/C3" />
            </div>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            {stars.map((s) => {
              const starKey = s.icon === 3 ? '3🌟' : s.icon === 2 ? '2🌟' : s.icon === 1 ? '1🌟' : '🙁';
              return (
                <div
                  key={s.label + s.icon}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent('FACILITY_FILTER_STAR', { detail: { star: starKey } }));
                    const target = document.getElementById('chantiers');
                    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      window.dispatchEvent(new CustomEvent('FACILITY_FILTER_STAR', { detail: { star: starKey } }));
                      const target = document.getElementById('chantiers');
                      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                  title={`Voir la liste des clients ${starKey}`}
                  className="rounded-[var(--radius-md)] border border-border p-3 cursor-pointer transition-all hover:border-primary/60 hover:bg-primary/5 hover:shadow-xs group"
                >
                  <div className="flex items-center justify-between">
                    <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                      {s.label}
                      {s.icon > 0 ? Array.from({ length: s.icon }).map((_, i) => <Sun key={i} className="h-3.5 w-3.5 text-[hsl(var(--brand-orange))]" />) : <Frown className="h-3.5 w-3.5 text-destructive" />}
                    </p>
                    <div onClick={(e) => e.stopPropagation()}>
                      <InfoTip label={s.tipLabel} text={s.tipText} />
                    </div>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <p className="text-3xl font-extrabold tabular-nums text-primary">{s.value ?? sk}</p>
                    <span className="text-[10px] font-semibold text-primary/70 opacity-0 group-hover:opacity-100 transition-opacity">
                      Voir la liste →
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="rounded-[var(--radius-md)] border border-border bg-card p-5">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><ClipboardList className="h-4 w-4" /> Plans d'actions en cours</p>
          <div className="flex items-baseline gap-2">
            <p className="mt-1 text-4xl font-extrabold tabular-nums text-[hsl(var(--brand-orange))]">{plans ? plans.plansOpen.length : sk}</p>
            {plans && (
              <span className="text-xs text-muted-foreground font-medium">
                chantiers ({plans.plansOpen.reduce((sum, p) => sum + (p.actions?.length || 1), 0)} actions)
              </span>
            )}
          </div>
        </div>
        <div className="rounded-[var(--radius-md)] border border-border bg-card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Plans d'actions clôturés dans le mois</p>
          <p className="mt-1 text-4xl font-extrabold tabular-nums text-primary">{plans ? plans.plansClosedYear : sk}</p>
        </div>
      </div>

      <div className="mt-4 space-y-4">
        {(!plans || plans.plansOpen.length > 0) && (
          <Panel title="Liste des plans d'actions en cours suite aux visites">
            <PlansTable plans={plans ? plans.plansOpen : null} />
          </Panel>
        )}
        <div className="space-y-4">
          {(!overview || overview.recent.length > 0) && (
            <Panel title="Visites clients des 2 dernières semaines">
              <VisitsTable visits={overview?.recent ?? null} editable onVisitChanged={handleVisitChanged} />
            </Panel>
          )}
          {quality && quality.controle2Mois && quality.controle2Mois.length > 0 && (
            <Panel title="Contrôles insatisfaisants (> 2 mois sans vérification)">
              <VisitsTable
                visits={quality.controle2Mois.map((q) => ({ id: q.id, chantier: q.chantier, date: q.date, qualite: q.resultat }))}
                dateLabel="Dernier contrôle"
                qualLabel="Résultat"
              />
            </Panel>
          )}
        </div>
      </div>

      {/* Modale soft : détail des visites d'un mois cliqué sur le graphique */}
      <Dialog open={selectedMonthIdx !== null} onOpenChange={(o) => { if (!o) setSelectedMonthIdx(null); }}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Visites de {selectedMonthIdx !== null ? MONTHS_FULL[selectedMonthIdx] : ''} {overview?.year ?? ''}
            </DialogTitle>
            <DialogDescription>
              {selectedMonthIdx !== null ? `${overview?.monthlyVisits?.[selectedMonthIdx]?.length ?? 0} visite(s) enregistrée(s) sur ce mois.` : ''}
            </DialogDescription>
          </DialogHeader>
          {selectedMonthIdx !== null && (
            <VisitsTable
              visits={[...(overview?.monthlyVisits?.[selectedMonthIdx] ?? [])].sort((a, b) =>
                (b.date || '').localeCompare(a.date || '')
              )}
              editable
              onVisitChanged={handleVisitChanged}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Modale soft : détail de la satisfaction (Total ou Mois en cours) */}
      <Dialog open={satisfactionModal !== null} onOpenChange={(o) => { if (!o) setSatisfactionModal(null); }}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          {(() => {
            if (!satisfactionModal || !overview) return null;
            const curMonth = new Date().getMonth();
            const rawVisits =
              satisfactionModal === 'total'
                ? (overview.monthlyVisits ?? []).flat()
                : overview.monthlyVisits?.[curMonth] ?? [];
            const rated = rawVisits.filter((v) => v.qualite);
            const goodCount = rated.filter((v) => v.qualite === 'Globalement bon').length;
            const badVisits = rated.filter((v) => v.qualite !== 'Globalement bon');
            const displayed = (satFilter === 'unsatisfied' ? badVisits : rated).sort((a, b) =>
              (b.date || '').localeCompare(a.date || '')
            );
            const titleLabel =
              satisfactionModal === 'total'
                ? `Satisfaction annuelle (${overview.year})`
                : `Satisfaction — ${MONTHS_FULL[curMonth]} ${overview.year}`;

            return (
              <>
                <DialogHeader>
                  <DialogTitle>{titleLabel}</DialogTitle>
                  <DialogDescription>
                    {goodCount} « Globalement bon » · {badVisits.length} non satisfaisante(s) sur {rated.length} visite(s) notée(s).
                  </DialogDescription>
                </DialogHeader>
                <div className="flex items-center gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => setSatFilter('unsatisfied')}
                    className={cn(
                      'rounded-full px-3 py-1 text-xs font-semibold transition-colors border',
                      satFilter === 'unsatisfied'
                        ? 'bg-destructive/15 text-destructive border-destructive/30'
                        : 'bg-muted/50 text-muted-foreground border-border hover:bg-muted'
                    )}
                  >
                    Non satisfaisantes ({badVisits.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSatFilter('all')}
                    className={cn(
                      'rounded-full px-3 py-1 text-xs font-semibold transition-colors border',
                      satFilter === 'all'
                        ? 'bg-primary/15 text-primary border-primary/30'
                        : 'bg-muted/50 text-muted-foreground border-border hover:bg-muted'
                    )}
                  >
                    Toutes ({rated.length})
                  </button>
                </div>
                {displayed.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    Aucune visite non satisfaisante sur cette période.
                  </p>
                ) : (
                  <VisitsTable visits={displayed} editable onVisitChanged={handleVisitChanged} />
                )}
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </section>
  );
}
