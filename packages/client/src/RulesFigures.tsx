// Illustrations for the rules reference (wiz-war-3e3.4.3): example cards drawn from data (zoomable, linking to their
// Library entry), board snippets from a real game (2D tokens in context), and the annotated example card. Loaded
// lazily after the section's text.
import { useMemo, useState } from 'react';
import { applyAction, edgeKeyOf, getEdge, listActions, losSquares, newGame, step, viewFor, type Dir, type GameState, type Pos } from '@wizwar/engine';
import { Board } from './Board';
import { CardFace } from './CardFace';
import { CARD_H, CARD_W, iconUrl } from './cardRender';
import { Dialog } from './ui/Dialog';
import { cardName, formatNumber, label, t } from './i18n';
import { boundKey, keymap } from './keymap';
import { CALLOUTS, CARD_TYPES, EXAMPLE_CARD, glossaryIcon, navigate, RULES_FIGURES, type BoardSnippet, type RulesSection } from './rulesData';
import { CAMERA_CONTROLS, CAMERA_PRESETS, GOAL_STEPS, SCHOOLS, schoolIcon, schoolLabel, TABLE_MARKERS, TURN_STEPS } from './rulesFiguresData';
import TABLE_POINTS from '../../../assets/rules/table.json';

// the 3D table pictures (tools/rules-shots.mjs)
const SHOTS = import.meta.glob<string>('../../../assets/rules/*.webp', { query: '?url', import: 'default', eager: true });
export const shotUrl = (name: string) => SHOTS[`../../../assets/rules/${name}.webp`];

export default function RulesFigures({ section }: { section: RulesSection }) {
  if (section === 'cards') return <ExampleCard />;
  if (section === 'overview') return <OverviewFigures />;
  if (section === 'turn') return <TurnDiagram />;
  if (section === 'board3d') return <TableFigures />;
  const figs = RULES_FIGURES[section];
  if (!figs) return null;
  return (
    <section className="rules-figures" aria-label={t('rules.fig.examples')}>
      {figs.boards.map((b) => (
        <BoardFigure key={b} id={b} />
      ))}
      {figs.cards.map((c) => (
        <CardFigure key={c} defId={c} />
      ))}
    </section>
  );
}

/** A drawn card at a readable size: click or tap to zoom; the zoomed card links to its Library entry. */
function CardFigure({ defId }: { defId: string }) {
  const [open, setOpen] = useState(false);
  const name = cardName(defId);
  const href = `/library/cards/${encodeURIComponent(defId)}`;
  return (
    <figure className="rules-figure rules-card">
      <button className="rules-zoom" aria-label={t('rules.fig.zoom', { name })} onClick={() => setOpen(true)}>
        <CardFace defId={defId} width={180} lazy />
      </button>
      <figcaption className="small">
        <a
          href={href}
          onClick={(ev) => {
            ev.preventDefault();
            navigate(href);
          }}
        >
          {name}
        </a>
        : {t(`rules.fig.card.${defId}`)}
      </figcaption>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={name}
        actions={
          <>
            <a
              className="ui-btn"
              href={href}
              onClick={(ev) => {
                ev.preventDefault();
                navigate(href);
              }}
            >
              {t('rules.fig.openInLibrary', { name })}
            </a>
            <button className="ui-btn" onClick={() => setOpen(false)}>
              {t('rules.fig.close')}
            </button>
          </>
        }
      >
        <CardFace defId={defId} width={400} className="rules-zoomed" />
      </Dialog>
    </figure>
  );
}

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: t('library.player', { n: i + 1 }) }));
const key = (p: { x: number; y: number }) => `${p.x},${p.y}`;

/** Squares the active wizard can reach this turn, by trying every legal step from every square reached. */
function reach(s: GameState, pid: string): Set<string> {
  const out = new Set<string>();
  let frontier = [s];
  while (frontier.length) {
    const next: GameState[] = [];
    for (const st of frontier)
      for (const a of listActions(st, pid).filter((x) => x.kind === 'move')) {
        const n = applyAction(st, { playerId: pid, action: a.action });
        const k = key(n.players.find((p) => p.id === pid)!.pos);
        if (!out.has(k)) {
          out.add(k);
          next.push(n);
        }
      }
    frontier = next;
  }
  return out;
}

function boardScene(id: BoardSnippet) {
  const s = newGame({ seed: 7, side: 'A', players: players(id === 'portals' ? 3 : 2) });
  const me = s.players[s.turn.active];
  const none = new Set<string>();
  if (id === 'movement') return { view: viewFor(s, null), highlights: none, moves: reach(s, me.id) };
  if (id === 'los') return { view: viewFor(s, null), highlights: new Set(losSquares(s.board, me.pos).map((p) => `sq:${key(p)}`)), moves: none };
  if (id === 'home') {
    // our sector: the home base, its two treasures and our wizard
    const n = 7;
    const at = (v: number, max: number) => Math.max(0, Math.min(max - n, v - 3));
    return { view: viewFor(s, null), highlights: none, moves: none, crop: { x: at(me.pos.x, s.board.width), y: at(me.pos.y, s.board.height), w: n, h: n } };
  }
  if (id === 'hexes') return hexScene(s, me.id);
  if (id === 'teleport') return teleportScene(s, me.pos);
  if (id === 'creatures' || id === 'spirits') return bestialScene(s, me.id, id);
  if (id === 'portals') return { view: viewFor(s, null), highlights: none, moves: none, crop: { x: 3, y: 3, w: 6, h: 6 } };
  // walls: the active wizard's door and, nearby, an inner wall one crack from breaking
  const door = Object.values(s.board.edges).find((e) => e.kind === 'door' && e.homeOf === me.id);
  const [, xy] = (door?.key ?? `v:${key(me.pos)}`).split(':');
  const [dx, dy] = xy.split(',').map(Number);
  const crop = { x: Math.max(0, Math.min(s.board.width - 5, dx - 2)), y: Math.max(0, Math.min(s.board.height - 4, dy - 2)), w: 5, h: 4 };
  const wall = Object.values(s.board.edges).find((e) => {
    if (e.kind !== 'wall' || e.outer) return false;
    const [, c] = e.key.split(':');
    const [x, y] = c.split(',').map(Number);
    return x > crop.x && x < crop.x + crop.w - 1 && y > crop.y && y < crop.y + crop.h - 1;
  });
  if (wall) Object.assign(getEdge(s.board, wall.key)!, { cracks: 2, maxCracks: 3 });
  return { view: viewFor(s, null), highlights: none, moves: none, crop };
}

const HEX_KINDS = ['pain', 'amnesia', 'lethargy', 'teleportation'];

/** Our sector with one of each hex on empty squares near the wizard (never the home base). */
function hexScene(s: GameState, pid: string) {
  const me = s.players.find((p) => p.id === pid)!;
  const n = 7;
  const at = (v: number, max: number) => Math.max(0, Math.min(max - n, v - 3));
  const crop = { x: at(me.pos.x, s.board.width), y: at(me.pos.y, s.board.height), w: n, h: n };
  const taken = new Set([
    key(me.pos),
    ...s.players.map((p) => key(p.pos)),
    ...s.treasures.flatMap((tr) => (tr.pos ? [key(tr.pos)] : [])),
    ...s.objects.map((o) => key(o.pos)),
    ...Object.values(s.board.homes).map(key),
  ]);
  const free: Pos[] = [];
  for (let y = crop.y + 1; y < crop.y + crop.h - 1; y++)
    for (let x = crop.x + 1; x < crop.x + crop.w - 1; x++) {
      const k = key({ x, y });
      if (!taken.has(k) && Math.abs(x - me.pos.x) + Math.abs(y - me.pos.y) >= 2) free.push({ x, y });
    }
  HEX_KINDS.forEach((h, i) => {
    const pos = free[Math.floor(((i + 0.5) * free.length) / HEX_KINDS.length)];
    if (pos)
      s.effects.push({
        id: `rules-hex-${h}`,
        cardId: `rules-hex-${h}`,
        defId: `hexcraft-hex-of-${h}`,
        casterId: pid,
        target: { kind: 'square', pos },
        energy: 0,
        tokens: null,
        maintained: false,
        data: { hex: h },
      });
  });
  return { view: viewFor(s, null), highlights: new Set<string>(), moves: new Set<string>(), crop };
}

/** Our sector with a creature beside the wizard (its reach lit), or three Totem spirits near him (Bestial Forces). */
function bestialScene(s: GameState, pid: string, id: 'creatures' | 'spirits') {
  const me = s.players.find((p) => p.id === pid)!;
  const n = 7;
  const at = (v: number, max: number) => Math.max(0, Math.min(max - n, v - 3));
  const crop = { x: at(me.pos.x, s.board.width), y: at(me.pos.y, s.board.height), w: n, h: n };
  const taken = new Set([
    ...s.players.map((p) => key(p.pos)),
    ...s.treasures.flatMap((tr) => (tr.pos ? [key(tr.pos)] : [])),
    ...s.objects.map((o) => key(o.pos)),
    ...Object.values(s.board.homes).map(key),
  ]);
  const near: Pos[] = [];
  for (let y = crop.y + 1; y < crop.y + crop.h - 1; y++) for (let x = crop.x + 1; x < crop.x + crop.w - 1; x++) if (!taken.has(key({ x, y }))) near.push({ x, y });
  near.sort((a, b) => Math.abs(a.x - me.pos.x) + Math.abs(a.y - me.pos.y) - (Math.abs(b.x - me.pos.x) + Math.abs(b.y - me.pos.y)));
  if (id === 'creatures') {
    const pos = near[0];
    s.creatures = [{ id: 'rules-grendel', kind: 'grendel', controller: pid, summoner: pid, pos, life: 8, stun: 0, effectId: '' }];
    // the squares three steps away, the way a wizard would walk them
    const ghost = { ...s, players: s.players.map((p) => (p.id === pid ? { ...p, pos } : p)) } as GameState;
    return { view: viewFor(s, null), highlights: new Set<string>(), moves: reach({ ...ghost, turn: { ...ghost.turn, movement: 3 } }, pid), crop };
  }
  ['bear', 'owl', 'wolf'].forEach((sp, i) => {
    const pos = near[1 + i * 2];
    if (pos) s.objects.push({ id: `rules-spirit-${sp}`, kind: `spirit-of-the-${sp}`, pos, ownerId: pid, cracks: 0 });
  });
  return { view: viewFor(s, null), highlights: new Set<string>(), moves: new Set<string>(), crop };
}

/** A straight three-square jump that crosses a wall or door: the squares on the way lit, the landing square marked. */
function teleportScene(s: GameState, from: Pos) {
  const dirs: Dir[] = ['E', 'W', 'S', 'N'];
  let best: { path: Pos[]; walls: number } = { path: [], walls: -1 };
  for (const d of dirs) {
    const path: Pos[] = [];
    let at = from;
    let walls = 0;
    for (let i = 0; i < 3; i++) {
      const e = getEdge(s.board, edgeKeyOf(at, d));
      if (e && e.kind !== 'open') walls++;
      const st = step(s.board, at, d);
      if (!st) break;
      at = st.to;
      path.push(at);
    }
    if (path.length === 3 && walls > best.walls) best = { path, walls };
  }
  const all = [from, ...best.path];
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const x0 = Math.max(0, Math.min(...xs) - 1);
  const y0 = Math.max(0, Math.min(...ys) - 1);
  const crop = { x: x0, y: y0, w: Math.min(s.board.width - x0, Math.max(...xs) - x0 + 2), h: Math.min(s.board.height - y0, Math.max(...ys) - y0 + 2) };
  const last = best.path[best.path.length - 1];
  return {
    view: viewFor(s, null),
    highlights: new Set(best.path.slice(0, -1).map((p) => `sq:${key(p)}`)),
    moves: new Set(last ? [key(last)] : []),
    crop,
  };
}

function BoardFigure({ id }: { id: BoardSnippet }) {
  const scene = useMemo(() => boardScene(id), [id]);
  return (
    <figure className="rules-figure rules-board">
      {/* a picture with a text alternative: inert takes the board's own buttons out of it (axe nested-interactive) */}
      <div role="img" aria-label={t(`rules.fig.board.${id}.alt`)} inert>
        <Board view={scene.view} highlights={scene.highlights} moveSquares={scene.moves} onTarget={() => {}} me={null} crop={scene.crop} />
      </div>
      <figcaption className="small">{t(`rules.fig.board.${id}`)}</figcaption>
    </figure>
  );
}

/** "Reading a card": the example card with numbered markers, and what each part means beside its painted icon. */
function ExampleCard() {
  const name = cardName(EXAMPLE_CARD);
  return (
    <section className="rules-example" aria-label={t('rules.cards.example')}>
      <h3>{t('rules.cards.example')}</h3>
      <div className="rules-example-body">
        {/* the card is a picture: its markers sit on it as printed, whatever the reading direction */}
        <figure className="rules-callout-card" dir="ltr" role="img" aria-label={t('rules.cards.exampleAlt', { name })}>
          <CardFace defId={EXAMPLE_CARD} width={300} decorative />
          {CALLOUTS.map((c, i) => (
            <span key={c.id} className="rules-callout" aria-hidden="true" style={{ insetInlineStart: `${(c.x / CARD_W) * 100}%`, insetBlockStart: `${(c.y / CARD_H) * 100}%` }}>
              {formatNumber(i + 1)}
            </span>
          ))}
        </figure>
        <ol className="rules-callouts" aria-label={t('rules.cards.calloutsLabel')}>
          {CALLOUTS.map((c, i) => (
            <li key={c.id}>
              <span className="rules-callout-n" aria-hidden="true">
                {formatNumber(i + 1)}
              </span>
              {c.icon && <img src={iconUrl(c.icon)} alt="" width={28} height={28} loading="lazy" />}
              <span>{t(`rules.cards.callout.${c.id}`)}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Overview: how to win (beside our sector, with its home and treasures), the schools and the card types. */
function OverviewFigures() {
  return (
    <section className="rules-figures rules-overview" aria-label={t('rules.fig.examples')}>
      <BoardFigure id="home" />
      <div className="rules-figure rules-wide">
        <h3>{t('rules.fig.goal.title')}</h3>
        <ol className="rules-goal">
          {GOAL_STEPS.map((g) => (
            <li key={g.id}>
              <span className="rules-points" aria-hidden="true">
                {g.id === 'win' ? formatNumber(g.points) : t('rules.fig.goal.plus', { n: g.points })}
              </span>
              <span>{t(`rules.fig.goal.${g.id}`, { n: g.points })}</span>
            </li>
          ))}
        </ol>
        <h3>{t('rules.fig.schools')}</h3>
        <ul className="rules-traits">
          {SCHOOLS.map((sc) => (
            <li key={sc}>
              <img className="rules-icon" src={iconUrl(schoolIcon(sc))} alt="" width={32} height={32} loading="lazy" />
              {schoolLabel(sc)}
            </li>
          ))}
        </ul>
        <h3>{t('rules.fig.cardTypes')}</h3>
        <ul className="rules-traits">
          {CARD_TYPES.map((k) => (
            <li key={k}>
              <img className="rules-icon" src={iconUrl(glossaryIcon('type', k))} alt="" width={32} height={32} loading="lazy" />
              {label('type', k)}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Turn structure: the steps as a painted timeline, with the counter-spell window running under all of them. */
function TurnDiagram() {
  return (
    <figure className="rules-figure rules-turn">
      <ol className="rules-steps" aria-label={t('rules.fig.turn.title')}>
        {TURN_STEPS.map((id, i) => (
          <li key={id} className={`rules-step rules-step-${id}`}>
            <span className="rules-callout-n" aria-hidden="true">
              {id === 'next' ? '↻' : formatNumber(i + 1)}
            </span>
            <strong>{t(`rules.fig.turn.${id}`)}</strong>
            <span className="small">{t(`rules.fig.turn.${id}.note`)}</span>
          </li>
        ))}
      </ol>
      <p className="rules-counter-band small">
        <img src={iconUrl(glossaryIcon('type', 'counter'))} alt="" width={24} height={24} loading="lazy" />
        {t('rules.fig.turn.counter')}
      </p>
    </figure>
  );
}

/** A key reference, as bound now (players can rebind them in Settings). */
function Keys({ actions }: { actions: Parameters<typeof boundKey>[0][] }) {
  const map = keymap();
  return (
    <>
      {actions.map((a, i) => (
        <span key={a}>
          {i > 0 && ' '}
          <kbd>{boundKey(a, map)}</kbd>
        </span>
      ))}
    </>
  );
}

/** The 3D table: the four camera views, the parts of the table, and the camera controls with their keys. */
function TableFigures() {
  const points = TABLE_POINTS as Record<string, { x: number; y: number }>;
  return (
    <section className="rules-figures rules-table" aria-label={t('rules.fig.examples')}>
      <figure className="rules-figure rules-wide">
        <div className="rules-shot-wrap" dir="ltr" role="img" aria-label={t('rules.fig.table.alt')}>
          <img className="rules-shot" src={shotUrl('table')} alt="" width={960} height={538} loading="lazy" />
          {TABLE_MARKERS.map((m, i) => (
            <span key={m} className="rules-callout" aria-hidden="true" style={{ insetInlineStart: `${points[m].x * 100}%`, insetBlockStart: `${points[m].y * 100}%` }}>
              {formatNumber(i + 1)}
            </span>
          ))}
        </div>
        <figcaption>
          <ol className="rules-callouts" aria-label={t('rules.fig.table.title')}>
            {TABLE_MARKERS.map((m, i) => (
              <li key={m}>
                <span className="rules-callout-n" aria-hidden="true">
                  {formatNumber(i + 1)}
                </span>
                <span>{t(`rules.fig.table.${m}`)}</span>
              </li>
            ))}
          </ol>
        </figcaption>
      </figure>
      {CAMERA_PRESETS.map((p) => (
        <figure key={p.id} className="rules-figure rules-preset">
          <img className="rules-shot" src={shotUrl(`camera-${p.id}`)} alt={t(`rules.fig.camera.${p.id}.alt`)} width={480} height={269} loading="lazy" />
          <figcaption className="small">
            <strong>{t(`camera.${p.id}`)}</strong> <Keys actions={[p.key]} />: {t(`rules.fig.camera.${p.id}`)}
          </figcaption>
        </figure>
      ))}
      <div className="rules-figure rules-wide">
        <h3>{t('rules.fig.controls.title')}</h3>
        <dl className="rules-glossary rules-controls">
          {CAMERA_CONTROLS.map((c) => (
            <div key={c.id}>
              <dt>{t(`rules.fig.controls.${c.id}`)}</dt>
              <dd>
                {t(`rules.fig.controls.${c.id}.how`)} {c.keys.length > 0 && <Keys actions={c.keys} />}
                {c.fixed && <kbd>{c.fixed}</kbd>}
              </dd>
            </div>
          ))}
        </dl>
        <p className="small muted">{t('rules.fig.controls.rebind')}</p>
      </div>
    </section>
  );
}
