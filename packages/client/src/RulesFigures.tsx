// Illustrations for the rules reference (wiz-war-3e3.4.3): example cards drawn from data (zoomable, linking to their
// Library entry), board snippets from a real game (2D tokens in context), and the annotated example card. Loaded
// lazily after the section's text.
import { useMemo, useState } from 'react';
import { applyAction, getEdge, listActions, losSquares, newGame, viewFor, type GameState } from '@wizwar/engine';
import { Board } from './Board';
import { CardFace } from './CardFace';
import { CARD_H, CARD_W, iconUrl } from './cardRender';
import { Dialog } from './ui/Dialog';
import { cardName, formatNumber, t } from './i18n';
import { CALLOUTS, EXAMPLE_CARD, navigate, RULES_FIGURES, type BoardSnippet, type RulesSection } from './rulesData';

export default function RulesFigures({ section }: { section: RulesSection }) {
  if (section === 'cards') return <ExampleCard />;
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

function BoardFigure({ id }: { id: BoardSnippet }) {
  const scene = useMemo(() => boardScene(id), [id]);
  return (
    <figure className="rules-figure rules-board">
      <div role="img" aria-label={t(`rules.fig.board.${id}.alt`)}>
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
