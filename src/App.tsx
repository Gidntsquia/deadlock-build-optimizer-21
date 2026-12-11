import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BuildItem, HeroAnalytics } from './types';
import { loadCatalog, loadHeroAnalytics, loadJson, type Catalog } from './data/load';
import { generateBuilds, WEIGHTS } from './generator/index';
import { CHECKS, computeCoreSet, validateBuild, type ZergggyPurchases } from './validation/zergggy';
import { AbilityOrder, BuyList, CheckSummary, HeroPicker, Img, ItemDetail, ValidationReport } from './components/parts';
import { pct, souls } from './format';

const DEFAULT_HERO_ID = 1; // Infernus

export default function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [heroId, setHeroId] = useState(DEFAULT_HERO_ID);
  const [analytics, setAnalytics] = useState<HeroAnalytics | null>(null);
  const [purchases, setPurchases] = useState<Record<string, ZergggyPurchases>>({});
  const [checkAnalytics, setCheckAnalytics] = useState<Record<number, HeroAnalytics>>({});
  const [error, setError] = useState<string | null>(null);
  const [buildIdx, setBuildIdx] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detail, setDetail] = useState<BuildItem | null>(null);

  useEffect(() => {
    loadCatalog().then(setCatalog, (e) => setError(String(e.message ?? e)));
    // Player-check data is an optional extra: the builds render without it.
    for (const c of CHECKS) {
      loadJson<ZergggyPurchases>(c.file).then((p) => setPurchases((s) => ({ ...s, [c.id]: p })), () => undefined);
      loadHeroAnalytics(c.heroId).then((a) => setCheckAnalytics((s) => ({ ...s, [c.heroId]: a })), () => undefined);
    }
  }, []);

  useEffect(() => {
    let live = true;
    setAnalytics(null);
    loadHeroAnalytics(heroId).then(
      (a) => live && setAnalytics(a),
      (e) => live && setError(String(e.message ?? e)),
    );
    return () => {
      live = false;
    };
  }, [heroId]);

  const hero = catalog?.heroes.find((h) => h.id === heroId) ?? null;
  const itemsById = useMemo(() => new Map((catalog?.items ?? []).map((i) => [i.id, i])), [catalog]);

  // Step 1: generate builds from aggregate data only.
  const builds = useMemo(() => {
    if (!catalog || !hero || !analytics || analytics.hero_id !== hero.id) return null;
    return generateBuilds({ hero, roster: catalog.heroes, items: catalog.items, analytics });
  }, [catalog, hero, analytics]);

  // Step 2 (after generation): comparison with a player's real purchases, for the heroes that have a check.
  const check = CHECKS.find((c) => c.heroId === heroId) ?? null;
  const checkData = check ? purchases[check.id] : undefined;
  const coreSet = useMemo(() => (catalog && checkData ? computeCoreSet(checkData, catalog.items) : null), [catalog, checkData]);
  const validations = useMemo(() => (builds && coreSet ? builds.map((b) => validateBuild(b, coreSet)) : null), [builds, coreSet]);

  // The summary shown on every hero's page: all three checks, each on its own hero's builds.
  const summary = useMemo(() => {
    if (!catalog) return [];
    return CHECKS.flatMap((c) => {
      const data = purchases[c.id];
      const a = checkAnalytics[c.heroId];
      const h = catalog.heroes.find((x) => x.id === c.heroId);
      if (!data || !a || !h) return [];
      const core = computeCoreSet(data, catalog.items);
      const rows = generateBuilds({ hero: h, roster: catalog.heroes, items: catalog.items, analytics: a }).map((b) => ({ name: b.name, size: b.items.length, v: validateBuild(b, core) }));
      return [{ check: c, core, rows }];
    });
  }, [catalog, purchases, checkAnalytics]);

  const closeDetail = useCallback(() => setDetail(null), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);

  if (error) {
    return (
      <main className="app">
        <div className="card error" role="alert">
          <h2>Could not load the data snapshots</h2>
          <p>{error}</p>
        </div>
      </main>
    );
  }
  if (!catalog || !hero) return <main className="app loading">Loading snapshots…</main>;

  const build = builds ? builds[Math.min(buildIdx, builds.length - 1)] : null;
  const validation = build && validations ? validations.find((v) => v.buildId === build.id) ?? null : null;
  const detailItem = detail ? itemsById.get(detail.itemId) : undefined;
  const fetched = new Date(catalog.meta.fetched_at);

  return (
    <main className="app">
      <header className="top">
        <div className="brand">
          <span className="brand-title">Deadlock Build Optimizer</span>
          <span className="brand-sub small">Builds from win-rate and usage data</span>
        </div>
        <button className="hero-btn" onClick={() => setPickerOpen(true)} aria-label={`Hero: ${hero.name}. Change hero`} data-testid="hero-button">
          <Img local={hero.image} remote={hero.image_remote} alt="" size={36} />
          <span className="hero-btn-name" data-testid="hero-name">
            {hero.name}
          </span>
          <span aria-hidden="true">▾</span>
        </button>
      </header>

      {!builds || !build ? (
        <p className="loading">Generating builds…</p>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Builds">
            {builds.map((b, i) => {
              const v = validations?.find((x) => x.buildId === b.id);
              return (
                <button key={b.id} role="tab" aria-selected={b.id === build.id} className={`tab ${b.id === build.id ? 'is-active' : ''}`} onClick={() => setBuildIdx(i)} data-build={b.id}>
                  <span className="tab-name">{b.name}</span>
                  <span className="tab-sub">{v ? `${pct(v.agreement)} agreement` : `${souls(b.totalSouls)} souls`}</span>
                </button>
              );
            })}
          </div>

          <section className="card build-head" data-testid="build" data-build={build.id}>
            <div className="build-bar">
              <h1>
                <span aria-hidden="true">♥ </span>
                {hero.name} - {build.name}
              </h1>
              <span className="build-icons" aria-hidden="true">
                {hero.abilities.map((a) => (
                  <span key={a.id} className="build-icon">
                    <Img local={a.image} remote={a.image_remote} alt="" size={24} />
                  </span>
                ))}
              </span>
            </div>
            <p className="subtitle">{build.subtitle}</p>
            <p className="small muted">{build.description}</p>
            <div className="chips">
              <span className="chip">{build.items.length} purchases</span>
              <span className="chip">{souls(build.totalSouls)} souls total</span>
              {validation ? (
                <span className="chip chip-accent" data-testid="agreement-chip">
                  {pct(validation.agreement)} agreement with {check!.player}
                </span>
              ) : (
                <span className="chip">Player checks: {CHECKS.map((c) => c.heroName).join(', ')}</span>
              )}
            </div>
          </section>

          <h2 className="section-title">Buy order</h2>
          <p className="small muted hint">
            Tap an item for its stats and why it was picked.{validation && check ? ` Green “Core” = in ${check.player}’s core set${check.tuned ? ' (weights tuned to it)' : ''}.` : ''}
          </p>
          <BuyList build={build} itemsById={itemsById} validation={validation} player={check?.player ?? ''} onOpen={setDetail} />

          <h2 className="section-title">Ability order</h2>
          <section className="card card-blue">
            <AbilityOrder hero={hero} build={build} />
          </section>

          <h2 className="section-title">Validation report</h2>
          <section className="card">
            <CheckSummary summary={summary} currentHeroId={heroId} onPick={(id) => { setHeroId(id); setBuildIdx(0); }} />
            {validations && coreSet && check ? (
              <ValidationReport builds={builds} validations={validations} coreSet={coreSet} activeId={build.id} check={check} />
            ) : (
              <p className="small muted" data-testid="no-check">
                There is no player check for {hero.name}. Its builds use the same generator, unchecked.
              </p>
            )}
          </section>

          <h2 className="section-title">How the build was scored</h2>
          <section className="card">
            <ul className="notes">
              {build.kitNotes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
            <details>
              <summary>Score weights</summary>
              <ul className="weights">
                {Object.entries(WEIGHTS).map(([k, w]) => (
                  <li key={k}>
                    <span>{k}</span>
                    <span>{w.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </section>
        </>
      )}

      <footer className="foot small muted">
        Data snapshot: {fetched.toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })} ET ·{' '}
        {catalog.meta.analytics_window} · source deadlock-api.com. Works offline.
      </footer>

      {pickerOpen && (
        <HeroPicker
          heroes={catalog.heroes}
          current={heroId}
          onClose={closePicker}
          onPick={(id) => {
            setHeroId(id);
            setBuildIdx(0);
            setPickerOpen(false);
          }}
        />
      )}
      {detail && detailItem && <ItemDetail entry={detail} item={detailItem} itemsById={itemsById} coreSet={coreSet} check={check} onClose={closeDetail} />}
    </main>
  );
}
