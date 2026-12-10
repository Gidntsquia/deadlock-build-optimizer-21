import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BuildItem, HeroAnalytics } from './types';
import { loadCatalog, loadHeroAnalytics, loadJson, type Catalog } from './data/load';
import { generateBuilds, WEIGHTS } from './generator/index';
import { computeCoreSet, validateBuild, VALIDATION_HERO_ID, ZERGGGY_PURCHASES_FILE, type ZergggyPurchases } from './validation/zergggy';
import { computeInsight, USER_HISTORY_FILE, type UserHistory } from './personal/insight';
import { AbilityOrder, BuyList, HeroPicker, Img, InsightCard, ItemDetail, ValidationReport } from './components/parts';
import { pct, souls } from './format';

const DEFAULT_HERO_ID = 1; // Infernus

export default function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [heroId, setHeroId] = useState(DEFAULT_HERO_ID);
  const [analytics, setAnalytics] = useState<HeroAnalytics | null>(null);
  const [zergggy, setZergggy] = useState<ZergggyPurchases | null>(null);
  const [history, setHistory] = useState<UserHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [buildIdx, setBuildIdx] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detail, setDetail] = useState<BuildItem | null>(null);

  useEffect(() => {
    loadCatalog().then(setCatalog, (e) => setError(String(e.message ?? e)));
    // Validation and personal data are optional extras: the builds render without them.
    loadJson<ZergggyPurchases>(ZERGGGY_PURCHASES_FILE).then(setZergggy, () => setZergggy(null));
    loadJson<UserHistory>(USER_HISTORY_FILE).then(setHistory, () => setHistory(null));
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

  // Step 2 (after generation, Infernus only): held-out comparison with Zergggy.
  const coreSet = useMemo(() => (catalog && zergggy && heroId === VALIDATION_HERO_ID ? computeCoreSet(zergggy, catalog.items) : null), [catalog, zergggy, heroId]);
  const validations = useMemo(() => (builds && coreSet ? builds.map((b) => validateBuild(b, coreSet)) : null), [builds, coreSet]);

  const insight = useMemo(() => (history ? computeInsight(history, heroId) : null), [history, heroId]);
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
                  {pct(validation.agreement)} agreement with Zergggy
                </span>
              ) : (
                <span className="chip">Zergggy check: Infernus only</span>
              )}
            </div>
          </section>

          {insight && <InsightCard insight={insight} hero={hero} build={build} />}

          <h2 className="section-title">Buy order</h2>
          <p className="small muted hint">
            Tap an item for its stats and why it was picked.{validation ? ' Green “Core” = in Zergggy’s core set (held-out check).' : ''}
          </p>
          <BuyList build={build} itemsById={itemsById} validation={validation} insight={insight} onOpen={setDetail} />

          <h2 className="section-title">Ability order</h2>
          <section className="card card-blue">
            <AbilityOrder hero={hero} build={build} />
          </section>

          <h2 className="section-title">Validation report</h2>
          <section className="card">
            {validations && coreSet ? (
              <ValidationReport builds={builds} validations={validations} coreSet={coreSet} activeId={build.id} />
            ) : (
              <p className="small muted">
                The held-out comparison with Zergggy only exists for Infernus. {hero.name}'s builds use the same generator, unvalidated.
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
      {detail && detailItem && <ItemDetail entry={detail} item={detailItem} itemsById={itemsById} coreSet={coreSet} onClose={closeDetail} />}
    </main>
  );
}
