import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Build, BuildItem, Hero, Item, Phase, ScoreBreakdown } from '../types';
import type { BuildValidation, CoreSet, PlayerCheck } from '../validation/zergggy';
import { CORE_THRESHOLD, ORDER_WEIGHT, OVERLAP_WEIGHT, WIN_WEIGHT } from '../validation/zergggy';
import { WEIGHTS } from '../generator/index';
import { dataUrl } from '../data/load';
import { cap, clock, pct, souls, statLine } from '../format';
import { RichText } from './RichText';

export function Img({ local, remote, alt, size, className }: { local: string; remote?: string | null; alt: string; size: number; className?: string }) {
  const [failed, setFailed] = useState(0);
  const src = failed === 0 ? dataUrl(local) : failed === 1 && remote ? remote : null;
  if (!src) return <span className={`img-missing ${className ?? ''}`} style={{ width: size, height: size }} aria-label={alt} />;
  return <img className={className} src={src} alt={alt} width={size} height={size} loading="lazy" onError={() => setFailed((f) => f + 1)} />;
}

/** Modal bottom sheet. Closes on backdrop tap, the close button, or Escape. */
export function Sheet({ title, onClose, children, tall, className }: { title: string; onClose: () => void; children: ReactNode; tall?: boolean; className?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className={`sheet ${tall ? 'sheet-tall' : ''} ${className ?? ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function HeroPicker({ heroes, current, onPick, onClose }: { heroes: Hero[]; current: number; onPick: (id: number) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const shown = heroes.filter((h) => h.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Sheet title="Choose a hero" onClose={onClose} tall>
      <input className="search" type="search" placeholder="Search heroes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search heroes" />
      <div className="hero-grid">
        {shown.map((h) => (
          <button key={h.id} className={`hero-cell ${h.id === current ? 'is-current' : ''}`} onClick={() => onPick(h.id)} data-hero-id={h.id}>
            <Img local={h.image} remote={h.image_remote} alt="" size={52} />
            <span>{h.name}</span>
          </button>
        ))}
        {!shown.length && <p className="muted">No hero matches “{q}”.</p>}
      </div>
    </Sheet>
  );
}

const PHASE_TITLES: Record<Phase, string> = { early: 'Early Game', mid: 'Mid Game', late: 'Late Game' };
const ROMAN: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };

export function BuyList({
  build,
  itemsById,
  validation,
  player,
  onOpen,
}: {
  build: Build;
  itemsById: Map<number, Item>;
  validation: BuildValidation | null;
  player: string;
  onOpen: (it: BuildItem) => void;
}) {
  return (
    <div className="buy-list">
      {(['early', 'mid', 'late'] as Phase[]).map((phase) => {
        const rows = build.items.filter((it) => it.phase === phase);
        if (!rows.length) return null;
        return (
          <section key={phase} className="phase" data-phase={phase}>
            <header className="phase-head">
              <h3>{PHASE_TITLES[phase]}</h3>
              <span className="phase-sum">
                {rows.length} items · <span className="souls-text">{souls(rows.reduce((s, r) => s + r.paid, 0))}</span> souls
              </span>
            </header>
            <ol className="rows">
              {rows.map((it) => {
                const item = itemsById.get(it.itemId);
                const core = validation ? validation.isCore[it.itemId] : null;
                return (
                  <Fragment key={it.itemId}>
                    <li>
                      <button
                        className={`item-row tile slot-${it.slot}`}
                        onClick={() => onOpen(it)}
                        data-item-id={it.itemId}
                        aria-label={`${it.order}. ${it.name}, tier ${it.tier} ${it.slot}${it.isActive ? ' active' : ''}, details`}
                      >
                        <span className="tile-art">
                          <Img className="item-img" local={item?.image ?? ''} remote={item?.image_remote} alt="" size={84} />
                          <span className="order" aria-hidden="true">{it.order}</span>
                          <span className="tier-corner" aria-hidden="true">
                            <span>{ROMAN[it.tier] ?? it.tier}</span>
                          </span>
                          {it.isActive && <span className="active-band">Active</span>}
                        </span>
                        <span className="tile-label">
                          <span className="item-name">{it.name}</span>
                          <span className="item-cost">
                            <span className="cost">{souls(it.paid)}</span>
                            <span className="running" title="Running soul total">
                              Σ {souls(it.runningTotal)}
                            </span>
                          </span>
                          {(it.upgradesFrom !== null || it.sellLater) && (
                            <span className="tile-tags">{[it.upgradesFrom !== null ? 'Upgrade' : '', it.sellLater ? 'Sell later' : ''].filter(Boolean).join(' · ')}</span>
                          )}
                        </span>
                        {core !== null && (
                          <span className={`badge ${core ? 'badge-core' : 'badge-notcore'}`} data-core={core ? 'yes' : 'no'} title={core ? `In ${player}'s core set` : `Not in ${player}'s core set`}>
                            {core ? '✓ Core' : 'Not core'}
                          </span>
                        )}
                      </button>
                    </li>
                  </Fragment>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

const TERM_NAMES: Record<keyof ScoreBreakdown, string> = {
  winRate: 'Win rate vs tier',
  usage: 'Usage',
  statValue: 'Stats per soul',
  kitSynergy: 'Kit synergy',
  slotFit: 'Build-type fit',
  effects: 'Passive / active',
  threshold: 'Investment bonus',
  phaseFit: 'Game phase',
  pairing: 'Pairing',
};

function StatRows({ item, names, kind }: { item: Item; names: string[]; kind: 'elevated' | 'important' | 'normal' }) {
  const lines = names.map((n) => ({ n, line: statLine(item.properties[n]) })).filter((x) => x.line);
  if (!lines.length) return null;
  return (
    <ul className={`stat-lines stat-${kind}`}>
      {lines.map(({ n, line }) => (
        <li key={n} className={line!.negative ? 'neg' : ''}>
          <span className="stat-value">{line!.value}</span> <span className="stat-label">{line!.label}</span>
        </li>
      ))}
    </ul>
  );
}

export function ItemDetail({
  entry,
  item,
  itemsById,
  coreSet,
  check,
  onClose,
}: {
  entry: BuildItem;
  item: Item;
  itemsById: Map<number, Item>;
  coreSet: CoreSet | null;
  check: PlayerCheck | null;
  onClose: () => void;
}) {
  const core = coreSet ? [...coreSet.core, ...coreSet.experiments].find((c) => c.itemId === item.id) : undefined;
  const cooldown = statLine(item.properties.AbilityCooldown);
  return (
    <Sheet title={item.name} onClose={onClose} className={`sheet-item slot-${item.item_slot_type}`}>
      <div className={`detail slot-${item.item_slot_type}`} data-testid="item-detail" data-item-id={item.id}>
        <div className="detail-top">
          <Img className="detail-img" local={item.image} remote={item.image_remote} alt={item.name} size={84} />
          <dl className="facts">
            <div>
              <dt>Cost</dt>
              <dd data-fact="cost" className="souls-text">{souls(item.cost)} souls</dd>
            </div>
            <div>
              <dt>Tier</dt>
              <dd>
                <span data-fact="tier">{item.item_tier}</span> <span className="muted">({ROMAN[item.item_tier] ?? ''})</span>
              </dd>
            </div>
            <div>
              <dt>Slot</dt>
              <dd data-fact="slot" className="slot-text">
                {cap(item.item_slot_type)}
              </dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{item.is_active_item ? 'Active' : 'Passive'}</dd>
            </div>
          </dl>
        </div>

        {item.component_items.length > 0 && (
          <p className="muted small">
            Built from: {item.component_items.map((cn) => [...itemsById.values()].find((i) => i.class_name === cn)?.name ?? cn).join(', ')}
          </p>
        )}

        <div className="tooltip" data-testid="item-tooltip">
          {item.tooltip_sections.map((s, i) => {
            const type = s.section_type ?? 'innate';
            return (
              <div key={i} className={`tip-section tip-${type}`}>
                {type !== 'innate' && (
                  <div className="tip-head">
                    <span>{cap(type)}</span>
                    {type === 'active' && cooldown && <span>{cooldown.value} cooldown</span>}
                  </div>
                )}
                {(s.section_attributes ?? []).map((a, j) => (
                  <div key={j} className="tip-attr">
                    {a.loc_string && (
                      <p className="tip-text">
                        <RichText html={a.loc_string} />
                      </p>
                    )}
                    <StatRows item={item} names={a.elevated_properties ?? []} kind="elevated" />
                    <StatRows item={item} names={a.important_properties ?? []} kind="important" />
                    {!!a.important_properties_with_icon?.length && (
                      <p className="effect-tags">
                        {a.important_properties_with_icon.map((e) => (
                          <span key={e.name} className="badge">{e.localized_name ?? e.name}</span>
                        ))}
                      </p>
                    )}
                    <StatRows item={item} names={(a.properties ?? []).filter((n) => !(type === 'active' && n === 'AbilityCooldown'))} kind="normal" />
                  </div>
                ))}
              </div>
            );
          })}
          {!item.tooltip_sections.length && item.description && (
            <p className="tip-text">
              <RichText html={item.description} />
            </p>
          )}
        </div>

        <h3 className="sub">Why it is in this build</h3>
        <ul className="notes">
          {entry.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
          <li>
            Aggregate data: {pct(entry.winRate, 1)} win rate, bought around {clock(entry.avgBuyTimeS)}, usage index {pct(entry.usageShare)}.
          </li>
        </ul>
        <div className="bars" aria-label="Score breakdown">
          {(Object.keys(WEIGHTS) as (keyof ScoreBreakdown)[]).map((k) => (
            <div key={k} className="bar-row">
              <span className="bar-label">{TERM_NAMES[k]}</span>
              <span className="bar-track">
                <span className="bar-fill" style={{ width: `${Math.round(entry.breakdown[k] * 100)}%` }} />
              </span>
              <span className="bar-num">×{WEIGHTS[k].toFixed(2)}</span>
            </div>
          ))}
          <p className="muted small">
            Total score {entry.score.toFixed(3)} (each bar is 0–1, multiplied by its weight).
          </p>
        </div>

        {coreSet && check && (
          <>
            <h3 className="sub">{check.player} check</h3>
            <p className="small">
              {core
                ? `${check.player} bought this in ${core.matches} of ${coreSet.sampleSize} sampled ${check.heroName} matches (${pct(core.frequency)} win-weighted), usually around ${clock(core.medianBuyTimeS)}. ${core.frequency >= CORE_THRESHOLD ? `It is part of ${check.player}'s core set.` : 'That is under 30%, so it counts as an experiment, not core.'}`
                : `${check.player} did not buy this in any of ${coreSet.sampleSize} sampled ${check.heroName} matches.`}
            </p>
          </>
        )}
      </div>
    </Sheet>
  );
}

export function AbilityOrder({ hero, build }: { hero: Hero; build: Build }) {
  const plan = build.abilityPlan;
  const nameOf = useMemo(() => new Map(hero.abilities.map((a) => [a.id, a.name])), [hero]);
  const stepCount = plan.steps.length;
  return (
    <div className="abilities" data-testid="ability-order">
      <p className="small">
        <strong>Unlock:</strong> {plan.unlockOrder.map((id) => nameOf.get(id)).join(' → ')}
      </p>
      <p className="small">
        <strong>Max first:</strong> {plan.maxOrder.map((id) => nameOf.get(id)).join(' → ') || '—'}
      </p>
      <div className="apo">
        <h3 className="apo-title">Ability Point Order</h3>
        <div className="apo-row apo-steps" aria-hidden="true">
          <span />
          <div className="apo-track" style={{ gridTemplateColumns: `repeat(${stepCount}, minmax(0, 1fr))` }}>
            {plan.steps.map((s) => (
              <span key={s.step} className="apo-stepno">
                {s.step}
              </span>
            ))}
          </div>
        </div>
        {hero.abilities.map((a) => (
          <div key={a.id} className="apo-row ability" data-ability={a.name}>
            <span className="apo-icon">
              <Img className="ability-img" local={a.image} remote={a.image_remote} alt="" size={36} />
            </span>
            <div className="apo-main">
              <span className="ability-name">{a.name}</span>
              <div className="apo-track" style={{ gridTemplateColumns: `repeat(${stepCount}, minmax(0, 1fr))` }}>
                {plan.steps.map((s) =>
                  s.abilityId === a.id ? (
                    <span key={s.step} className={`apo-chip ${s.kind === 'unlock' ? 'is-unlock' : ''}`} title={`Step ${s.step}: ${s.kind === 'unlock' ? 'unlock' : `tier ${s.tier} (${s.apCost} AP)`}`}>
                      {s.kind === 'unlock' ? (
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-label="unlock">
                          <circle cx="8" cy="8" r="7" fill="#b98cf5" />
                          <path d="M9.2 2.8 4.6 8.9h3l-.8 4.3 4.6-6.1h-3z" fill="#1a1630" />
                        </svg>
                      ) : (
                        <>
                          <i className="apo-diamond" />
                          {s.apCost}
                        </>
                      )}
                    </span>
                  ) : (
                    <span key={s.step} />
                  ),
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="legend small muted">
        <span className="apo-chip is-unlock key">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <circle cx="8" cy="8" r="7" fill="#b98cf5" />
            <path d="M9.2 2.8 4.6 8.9h3l-.8 4.3 4.6-6.1h-3z" fill="#1a1630" />
          </svg>
        </span>{' '}
        unlock
        {[1, 2, 5].map((ap, i) => (
          <Fragment key={ap}>
            <span className="apo-chip key">
              <i className="apo-diamond" />
              {ap}
            </span>{' '}
            tier {i + 1} ({ap} AP)
          </Fragment>
        ))}
      </div>
      <details>
        <summary>Step-by-step list</summary>
        <ol className="steps" data-testid="ability-steps">
          {plan.steps.map((s) => (
            <li key={s.step}>
              {s.kind === 'unlock' ? `Unlock ${s.name}` : `${s.name} — upgrade tier ${s.tier} (${s.apCost} AP)`}
              {s.support !== null && <span className="muted"> · {pct(s.support)} of matching players</span>}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

export interface CheckSummaryRow {
  check: PlayerCheck;
  core: CoreSet;
  rows: { name: string; size: number; v: BuildValidation }[];
}

/** All player checks at a glance; shown on every hero's page. */
export function CheckSummary({ summary, currentHeroId, onPick }: { summary: CheckSummaryRow[]; currentHeroId: number; onPick: (heroId: number) => void }) {
  if (!summary.length) return null;
  return (
    <div className="check-summary" data-testid="check-summary">
      <p className="small">
        How well does the generator do? Its builds are made from aggregate data and compared with what strong players actually buy. Tap a row to open
        that hero.
      </p>
      <ul className="check-rows">
        {summary.map(({ check, core, rows }) => (
          <li key={check.id}>
            <button className={`check-row ${check.heroId === currentHeroId ? 'is-active' : ''}`} onClick={() => onPick(check.heroId)} data-check={check.id}>
              <span className="check-title">
                {check.player}’s {check.heroName}
                <span className={`badge ${check.tuned ? 'badge-notcore' : 'badge-core'}`}>{check.tuned ? 'Tuned on' : 'Not tuned on'}</span>
              </span>
              <span className="check-scores">
                {rows.map((r, i) => (
                  <span key={r.name} className="check-score">
                    <span className="muted small">{r.name}</span>
                    <span className="check-num" data-testid="check-agreement">
                      {pct(r.v.agreement)}
                    </span>
                    <span className="muted small">
                      {r.v.shared.length} of {core.core.length} core · was {pct(check.before[i] ?? 0)}
                    </span>
                  </span>
                ))}
              </span>
              <span className="muted small">
                {core.sampleSize} matches, {core.wins} wins. {check.note}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="small muted">“Was” = the score with the weights used before tuning.</p>
    </div>
  );
}

export function ValidationReport({ builds, validations, coreSet, activeId, check }: { builds: Build[]; validations: BuildValidation[]; coreSet: CoreSet; activeId: string; check: PlayerCheck }) {
  const active = validations.find((v) => v.buildId === activeId) ?? validations[0];
  const activeBuild = builds.find((b) => b.id === active.buildId)!;
  const inBuild = new Set(activeBuild.items.map((i) => i.itemId));
  return (
    <div className="validation" data-testid="validation-report">
      <h3 className="sub">
        {check.player}’s {check.heroName} in detail
      </h3>
      <p className="small">
        {check.note} Before tuning the builds scored {pct(check.before[0])} and {pct(check.before[1])}.
      </p>
      <div className="score-cards">
        {validations.map((v) => {
          const b = builds.find((x) => x.id === v.buildId)!;
          return (
            <div key={v.buildId} className={`score-card ${v.buildId === activeId ? 'is-active' : ''}`} data-build={v.buildId}>
              <span className="score-name">{b.name}</span>
              <span className="score-num" data-testid="agreement">
                {pct(v.agreement)}
              </span>
              <span className="muted small">
                {v.shared.length}/{b.items.length} items core · order {v.orderAgreement === null ? 'n/a' : pct(v.orderAgreement)}
              </span>
            </div>
          );
        })}
      </div>
      <p className="small muted">
        Agreement = {OVERLAP_WEIGHT} × item overlap + {ORDER_WEIGHT} × buy-order agreement. Overlap is the F1 of “share of the build that is core” (
        {pct(active.precision)}) and “share of the core set the build contains” ({pct(active.recall)}). Order agreement is the share of shared-item pairs
        the build lists in the same order the player buys them.
      </p>
      <h3 className="sub">
        {check.player}’s core set ({coreSet.core.length} items, {coreSet.sampleSize} matches, {coreSet.wins} wins)
      </h3>
      <p className="small muted">
        Core = bought in ≥{pct(CORE_THRESHOLD)} of sampled matches, wins weighted ×{WIN_WEIGHT}. The {coreSet.experiments.length} items below that line are
        treated as experiments and ignored.
      </p>
      <ul className="core-list">
        {coreSet.core.map((c) => (
          <li key={c.itemId} className={inBuild.has(c.itemId) ? 'hit' : 'miss'}>
            <span>{inBuild.has(c.itemId) ? '✓' : '✗'}</span>
            <span className="core-name">{c.name}</span>
            <span className="muted">{pct(c.frequency)}</span>
          </li>
        ))}
      </ul>
      <p className="small muted">✓ = recommended in the {activeBuild.name} build, ✗ = the generator missed it.</p>
    </div>
  );
}
