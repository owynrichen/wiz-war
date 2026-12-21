import { cueEnd, type CueLayer } from './dirCues';
import { seamPortals } from './seamPortals';
import { CARD_DEFS, edgeSquares, isColumn, m, type GameView, type Pos, type Target } from '@wizwar/engine';
import { artFor, artUrl } from './gameArt';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

export const CELL = 64;

export { targetId, type BoardTarget } from './interaction';
import { targetId, type BoardTarget } from './interaction';
import { modelUrl } from './Model3D';
import { portalColor } from './portalColors';
import { casterColor, doorAway, doorSwing, lookAt, lookModel, objectModelId, treasureModel, treasureSpots, UPRIGHT_TILT, wallModelId, wallSideGlows, wizardModel } from './pieceModels';
import { useTopDown, type TopDownSpec } from './useTopDown';
import { useDoorPasses } from './doorMotion';
import { CardMarkers2D, Fx2D } from './Fx2D';
import { cardMarkers } from './cardFx';
import { SCHOOL_FX } from './spellFxData';
import { Mist2D, mists } from './MistMarkers';
import { useBoardAnimSpeed } from './boardMotion';
import { columnInSector, edgeInSector, endSpin, inSector, noteSpins, spinCentre, spinMs, spinning, useSpin, type Spin } from './sectorSpin';
import type { ReactNode } from 'react';
import { cardName, msgText, objectName, t, t as tr } from './i18n';
import { creatureLabel } from './creatureLabel';
import { useCreatureGhosts } from './creatureGhosts';
import './play.css';
import { getSetting } from './settings';
import { teamColour } from './teamColours';
import { inkFor, patternFor, patternId, TILE, TILE_PATH, usePatternsOn } from './teamPatterns';

export function colorHex(c: string) {
  return teamColour(c, getSetting('accessibility.teamColours'));
}

/** Lighter tints of the player colours for text on dark panels (WCAG AA contrast >= 4.5:1). */
const COLOR_TEXT: Record<string, string> = {
  red: '#ff8a80',
  blue: '#8ab4ff',
  green: '#69db7c',
  yellow: '#ffe066',
  purple: '#d0a2ff',
};

export function colorText(c: string) {
  return COLOR_TEXT[c] ?? '#ddd';
}

const OBJECT_GLYPH: Record<string, string> = {
  rosebush: '🌹',
  thornbush: '🌿',
  'dust-cloud': '☁️',
  tacks: '✴️',
  trap: '❔',
};

const FORM_GLYPH: Record<string, string> = {
  'big-man-form': '💪',
  'golem-form': '🗿',
  'werewolf-form': '🐺',
  'slime-form': '🟢',
  'gnome-form': '🍄',
  'mist-body': '🌫️',
};

interface Props {
  view: GameView;
  /** highlighted targets, by targetId */
  highlights: Set<string>;
  /** squares to highlight as movement destinations */
  moveSquares: Set<string>;
  onTarget: (t: BoardTarget) => void;
  me: string | null;
  /** direction choices to draw as paths (wiz-war-3e3.15) */
  cues?: CueLayer;
  /** show only this region (in squares), e.g. a few squares in the Library */
  crop?: { x: number; y: number; w: number; h: number };
  /** an explicit view (the game's pan and zoom, Board2DView); the svg then fills its box */
  viewBox?: string;
  /** drawn over everything (the board debug overlay) */
  overlay?: ReactNode;
}

/** A painted 2D token's image (wiz-war-830.7.6), once one is in the art manifest. */
function tokenUrl(id: string): string | null {
  const a = artFor('token', id);
  return a?.image ? artUrl(a.image, a) : null;
}

function edgeLine(key: string) {
  const [t, rest] = key.split(':');
  const [x, y] = rest.split(',').map(Number);
  return t === 'h' ? { x1: x * CELL, y1: y * CELL, x2: (x + 1) * CELL, y2: y * CELL } : { x1: x * CELL, y1: y * CELL, x2: x * CELL, y2: (y + 1) * CELL };
}

/** A piece drawn as its model seen from above (wiz-war-8ew.31), `w` board pixels across centred on (cx, cy),
 * or the fallback shape while there's no model or it's still rendering. */
function ModelImage({ id, spec, cx, cy, w, rotate = 0, fallback }: { id: string | null; spec: TopDownSpec; cx: number; cy: number; w: number; rotate?: number; fallback: ReactNode }) {
  // rendered at about twice its board size (the board is drawn up to ~2x when the window is wide), no bigger
  // than needed: the PNG encode is most of a render's cost
  const src = useTopDown(id, { size: renderSize(w * (spec.priority === EDGE_PRIORITY ? 1.5 : 2)), ...spec });
  // a render that arrives after the stand-in was drawn crossfades over it (wiz-war-8ew.34); one that is ready
  // at once just appears
  const [waited] = useState(() => !src);
  const [faded, setFaded] = useState(false);
  if (!src) return <>{fallback}</>;
  const crossfade = waited && !faded;
  return (
    <>
      {crossfade && (
        <g className="model-fade-out" onAnimationEnd={() => setFaded(true)}>
          {fallback}
        </g>
      )}
      <image href={src} x={cx - w / 2} y={cy - w / 2} width={w} height={w} className={`model-img${waited ? ' model-fade-in' : ''}`} transform={rotate ? `rotate(${rotate} ${cx} ${cy})` : undefined} />
    </>
  );
}

/** Image size in pixels for a piece drawn `px` board units across, at this screen's pixel density. */
function renderSize(px: number): number {
  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
  return Math.max(64, Math.min(256, Math.ceil((px * dpr) / 32) * 32));
}

/** Render order for the top-down images: wizards, treasures and objects first, then doors and portals, then
 * walls and columns (wiz-war-8ew.31.8); pieces leave it unset (0). */
const UPRIGHT_PRIORITY = 1;
const EDGE_PRIORITY = 2;

const EDGE_EXTENT = 1.2; // edge pieces are a little longer than a square, to cover the column ends

/** A turning sector's pieces (wiz-war-txh.10): CSS turns them from the old layout to the new about its centre, or
 * fades them in under reduced motion. */
function spinStyle(sp: Spin | null, inside: boolean): { className?: string; style?: CSSProperties } {
  if (!sp || !inside) return {};
  const [cx, cy] = spinCentre(sp);
  return {
    className: sp.fade ? 'sector-fade' : 'sector-spin',
    style: { transformOrigin: `${cx * CELL}px ${cy * CELL}px`, animationDuration: `${spinMs(sp)}ms`, ['--spin-from' as string]: `${-90 * sp.quarters}deg` },
  };
}

export function Board({ view, highlights, moveSquares, onTarget: onTargetProp, me, crop, viewBox, cues, overlay }: Props) {
  const { board } = view;
  // a sector turning (Rotate Sector): its pieces animate to where the state already has them, and clicks wait
  const seen = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  noteSpins(view, seen);
  const sp = useSpin();
  useEffect(() => {
    if (!sp) return;
    const id = setTimeout(() => endSpin(sp.seq), spinMs(sp));
    return () => clearTimeout(id);
  }, [sp]);
  const onTarget: Props['onTarget'] = (...a) => {
    if (!spinning()) onTargetProp(...a);
  };
  const turn = (inside: boolean, extra = '') => {
    const st = spinStyle(sp, inside);
    return { className: [extra, st.className].filter(Boolean).join(' ') || undefined, style: st.style };
  };
  const passes = useDoorPasses(view);
  const W = board.width * CELL;
  const H = board.height * CELL;
  const squares = useMemo(
    () =>
      Object.keys(board.squares).map((k) => {
        const [x, y] = k.split(',').map(Number);
        return { x, y, k };
      }),
    [board.squares],
  );
  const columns = useMemo(() => {
    const out: [number, number][] = [];
    for (let x = 0; x <= board.width; x++) for (let y = 0; y <= board.height; y++) if (isColumn(board, x, y)) out.push([x, y]);
    return out;
  }, [board]);
  const ghosts = useCreatureGhosts(view);
  const colorOf = (pid: string) => view.players.find((p) => p.id === pid)?.color ?? 'gray';
  const formOf = (pid: string) => {
    const p = view.players.find((x) => x.id === pid);
    const e = p?.transformation ? view.effects.find((x) => x.id === p.transformation) : null;
    if (!e) return null;
    const name = CARD_DEFS[e.defId]?.name ?? '';
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  };

  // the board's CSS animations follow the animation speed setting and reduced motion
  const svgRef = useRef<SVGSVGElement>(null);
  useBoardAnimSpeed(svgRef);
  const patterns = usePatternsOn();
  /** the team pattern fill for a player, or null with patterns off */
  const patternOf = (pid: string) => {
    const c = colorOf(pid);
    return patterns && patternFor(c) ? `url(#${patternId(c)})` : null;
  };
  // group wizards per square to offset them
  const bySquare = new Map<string, string[]>();
  for (const p of view.players) {
    if (!p.alive) continue;
    const k = `${p.pos.x},${p.pos.y}`;
    bySquare.set(k, [...(bySquare.get(k) ?? []), p.id]);
  }

  return (
    <svg
      ref={svgRef}
      className="board"
      viewBox={viewBox ?? (crop ? `${crop.x * CELL} ${crop.y * CELL} ${crop.w * CELL} ${crop.h * CELL}` : `-8 -8 ${W + 16} ${H + 16}`)}
      style={viewBox ? undefined : { aspectRatio: crop ? `${crop.w} / ${crop.h}` : `${W + 16} / ${H + 16}` }}
      // a group, not an image: the board holds buttons (wizards, creatures, squares), which an image may not contain
      role="group"
      aria-label={t('board.label')}
      data-spinning={sp ? `${sp.fade ? 'fade' : 'turn'} ${sp.sector} ${sp.quarters}` : undefined}
    >
      {patterns && <TeamPatternDefs colours={view.players.map((p) => p.color)} />}
      <rect x={-8} y={-8} width={W + 16} height={H + 16} fill="#0b0d12" />
      {board.sectors.map((sec, i) => {
        const [color, side] = sec.sectorId.split('-');
        const href = artUrl(artFor('board', sec.sectorId)?.image ?? `assets/boards/${color} ${side === 'A' ? 'front' : 'back'}.png`, artFor('board', sec.sectorId));
        const x = sec.origin.x * CELL;
        const y = sec.origin.y * CELL;
        const size = 5 * CELL;
        return (
          <g key={i} {...turn(!!sp && sp.sector === i)}>
            <image href={href} x={x} y={y} width={size} height={size} preserveAspectRatio="none" transform={`rotate(${sec.rotation * 90} ${x + size / 2} ${y + size / 2})`} />
          </g>
        );
      })}

      {/* home bases */}
      {Object.entries(board.homes).map(([pid, h]) => (
        <rect
          key={pid}
          {...turn(!!sp && inSector(sp, h))}
          x={h.x * CELL + 3}
          y={h.y * CELL + 3}
          width={CELL - 6}
          height={CELL - 6}
          rx={8}
          fill="none"
          stroke={patternOf(pid) ?? colorHex(colorOf(pid))}
          strokeWidth={patternOf(pid) ? 8 : 3}
          opacity={0.9}
        />
      ))}

      {/* walls, doors and other edges, drawn with their models where there are some */}
      {Object.values(board.edges).map((e) => {
        const l = edgeLine(e.key);
        const horizontal = e.key.startsWith('h');
        const mx = (l.x1 + l.x2) / 2;
        const my = (l.y1 + l.y2) / 2;
        const edge = (id: string, spec: Omit<TopDownSpec, 'extent' | 'turn'>, fallback: ReactNode) => (
          <ModelImage
            key={id}
            id={id}
            spec={{ extent: EDGE_EXTENT, turn: horizontal ? 0 : Math.PI / 2, priority: EDGE_PRIORITY, ...spec }}
            cx={mx}
            cy={my}
            w={EDGE_EXTENT * CELL}
            fallback={fallback}
          />
        );
        // doors show their face in a raised view, turned to lie along a vertical edge (see UPRIGHT_TILT)
        const upright = (id: string, spec: Omit<TopDownSpec, 'extent'>, fallback: ReactNode) => (
          <ModelImage
            key={id}
            id={id}
            spec={{ extent: EDGE_EXTENT, tilt: UPRIGHT_TILT, priority: UPRIGHT_PRIORITY, ...spec }}
            cx={mx}
            cy={my}
            w={EDGE_EXTENT * CELL}
            rotate={horizontal ? 0 : -90}
            fallback={fallback}
          />
        );
        const parts = [];
        let modelShowsCracks = false;
        if (!e.createdBy && e.kind === 'wall') {
          // printed wall: its damage model in this spot's look, each face glowing in the colour of the sector it faces
          const damaged = wallModelId(e.cracks, e.maxCracks);
          const id = lookModel(modelUrl(damaged) ? damaged : 'wall', lookAt(mx / CELL, my / CELL), (m) => !!modelUrl(m));
          parts.push(edge(id, { glow: wallSideGlows(board, { center: [mx / CELL, 0, my / CELL], horizontal }) }, null));
          modelShowsCracks = !!modelUrl('wall-cracked');
        }
        if (e.createdBy && e.kind === 'wall') {
          const c = casterColor(view, e.createdBy);
          parts.push(edge('created-wall', { tint: c, glow: c, stage: e.cracks }, <line {...l} stroke="#9aa0a6" strokeWidth={9} strokeLinecap="round" />));
          modelShowsCracks = !!modelUrl('created-wall');
        }
        if (e.kind === 'door') {
          const passing = passes[e.key];
          const away = doorAway(view, e.heldBy, horizontal, [mx / CELL, my / CELL], e.heldBy ? undefined : passing);
          parts.push(upright('door', { swing: doorSwing(!!e.heldBy || !!passing, away), sealed: !!e.sealed }, e.createdBy && <line {...l} stroke="#4fc3f7" strokeWidth={8} strokeLinecap="round" />));
        }
        if (e.sealed && !modelUrl('door')) parts.push(<line key="s" {...l} stroke="#b388ff" strokeWidth={4} strokeDasharray="2 3" />);
        if (e.destroyed && e.kind === 'open') parts.push(edge('rubble', {}, <line {...l} stroke="#c0763a" strokeWidth={7} strokeDasharray="4 6" opacity={0.95} />));
        if (e.overlay === 'fire')
          parts.push(
            tokenUrl('wall-of-fire') ? (
              // the painted band of flames, laid along the border
              <image
                key="f"
                href={tokenUrl('wall-of-fire')!}
                x={mx - CELL * 0.6}
                y={my - CELL * 0.19}
                width={CELL * 1.2}
                height={CELL * 0.38}
                preserveAspectRatio="none"
                transform={horizontal ? undefined : `rotate(90 ${mx} ${my})`}
                className="fire"
              />
            ) : (
              <line key="f" {...l} stroke="#ff6d00" strokeWidth={8} strokeLinecap="round" className="fire" />
            ),
          );
        // Wall of Shadow (Classic Grimoire): a band of violet-black shadow along the border
        if (e.overlay === 'shadow') parts.push(<line key="sh" {...l} strokeWidth={9} strokeLinecap="round" className="shadow-veil" />);
        if (e.heldBy)
          parts.push(
            <line key="h" {...l} stroke="#7cd67c" strokeWidth={6} strokeDasharray="10 6" strokeLinecap="round" opacity={modelUrl('door') ? 0 : 1}>
              <title>{t('board.doorHeld', { name: view.players.find((p) => p.id === e.heldBy)?.name })}</title>
            </line>,
          );
        if (e.cracks > 0 && !modelShowsCracks)
          parts.push(
            tokenUrl('crack') ? (
              // one painted crack marker per crack, in a row along the border
              <g key="c">
                {Array.from({ length: Math.min(e.cracks, 5) }, (_, i) => {
                  const off = (i - (Math.min(e.cracks, 5) - 1) / 2) * 18;
                  return <image key={i} href={tokenUrl('crack')!} x={(horizontal ? mx + off : mx) - 10} y={(horizontal ? my : my + off) - 10} width={20} height={20} />;
                })}
              </g>
            ) : (
              <text key="c" x={mx} y={my + 4} className="crack">
                {'⚡'.repeat(Math.min(e.cracks, 5))}
              </text>
            ),
          );
        return parts.length ? (
          <g key={e.key} {...turn(!!sp && edgeInSector(sp, e.key))}>
            {parts}
          </g>
        ) : null;
      })}

      {/* columns at wall ends and corners, in their spot's look and turned a quarter turn like on the 3D board */}
      {columns.map(([x, y]) => (
        <g key={`col-${x},${y}`} {...turn(!!sp && columnInSector(sp, x, y))}>
          <ModelImage
            id={lookModel('column', lookAt(x, y), (m) => !!modelUrl(m))}
            spec={{ extent: 0.4, turn: ((x * 7 + y * 3) % 4) * (Math.PI / 2), priority: EDGE_PRIORITY }}
            cx={x * CELL}
            cy={y * CELL}
            w={0.4 * CELL}
            fallback={null}
          />
        </g>
      ))}

      {/* seam portals (Classic Grimoire): where the board wraps, dark while closed */}
      {seamPortals(view).map((sp) => {
        const d = { N: [0, -0.5], S: [0, 0.5], E: [0.5, 0], W: [-0.5, 0] }[sp.dir];
        const cx = (sp.pos.x + 0.5 + d[0]) * CELL;
        const cy = (sp.pos.y + 0.5 + d[1]) * CELL;
        return (
          <g key={`seam-${sp.pos.x}-${sp.pos.y}-${sp.dir}`} className={`portal seam ${sp.closed ? 'closed' : ''}`}>
            <title>{t('board.portal.seam', { seam: sp.seam, state: sp.closed ? 'closed' : 'open' })}</title>
            <circle cx={cx} cy={cy} r={9} fill="none" stroke={sp.color} strokeWidth={4} />
            <circle cx={cx} cy={cy} r={3.5} fill={sp.color} />
          </g>
        );
      })}
      {/* portals (3-player layout): matching colours are connected */}
      {(board.portals ?? []).flatMap((pt, i) =>
        [pt.a, pt.b].map((end, j) => {
          const d = { N: [0, -0.5], S: [0, 0.5], E: [0.5, 0], W: [-0.5, 0] }[end.dir];
          const cx = (end.pos.x + 0.5 + d[0]) * CELL;
          const cy = (end.pos.y + 0.5 + d[1]) * CELL;
          return (
            <g key={`portal-${i}-${j}`} className="portal">
              <title>{t('board.portal', { colour: t(`colour.${pt.color}`) })}</title>
              {/* a raised view, like doors, so the archway and its energy (whose colour pairs the portals) show */}
              <ModelImage
                id="portal"
                spec={{ extent: EDGE_EXTENT, tilt: UPRIGHT_TILT, glow: portalColor(pt.color), priority: UPRIGHT_PRIORITY }}
                cx={cx}
                cy={cy}
                w={EDGE_EXTENT * CELL}
                rotate={end.dir === 'N' || end.dir === 'S' ? 0 : -90}
                fallback={
                  <>
                    <circle cx={cx} cy={cy} r={12} fill="none" stroke={portalColor(pt.color)} strokeWidth={5} />
                    <circle cx={cx} cy={cy} r={5} fill={portalColor(pt.color)} />
                  </>
                }
              />
            </g>
          );
        }),
      )}

      {/* square highlights & click targets */}
      {squares.map(({ x, y, k }) => {
        const hl = highlights.has(`sq:${k}`);
        const mv = moveSquares.has(k);
        return (
          <rect
            key={k}
            x={x * CELL + 2}
            y={y * CELL + 2}
            width={CELL - 4}
            height={CELL - 4}
            rx={6}
            className={`sq ${hl ? 'hl' : ''} ${mv ? 'mv' : ''}`}
            data-sq={k}
            onClick={() => onTarget({ kind: 'square', pos: { x, y } })}
          >
            <title>
              {x},{y}
            </title>
          </rect>
        );
      })}

      {/* objects */}
      {view.objects.map((o) => {
        const cx = o.pos.x * CELL + CELL / 2;
        const cy = o.pos.y * CELL + CELL / 2;
        const hl = highlights.has(`ob:${o.id}`);
        const label = objectName(o.kind, o.kind === 'item' && o.cardId ? view.cards[o.cardId]?.defId : undefined);
        return (
          <g key={o.id} {...turn(!!sp && inSector(sp, o.pos), `obj ${hl ? 'hl' : ''}`)} onClick={(ev) => (ev.stopPropagation(), onTarget({ kind: 'object', objectId: o.id }))}>
            <title>{label}</title>
            <ModelImage
              id={o.kind === 'trap' ? 'trap' : objectModelId(view, o, me)}
              spec={
                o.kind === 'trap'
                  ? // a trap token rimmed in its owner's colour; the owner sees their blanks grey
                    { extent: 1, tint: o.ownerId === me && !o.data?.real ? '#8a8a8a' : colorHex(colorOf(o.ownerId ?? '')) }
                  : { extent: 1 }
              }
              cx={cx}
              cy={cy}
              w={CELL}
              fallback={
                o.kind === 'stone-block' ? (
                  <rect x={cx - 24} y={cy - 24} width={48} height={48} rx={4} fill="#6d6d6d" stroke="#333" strokeWidth={3} />
                ) : o.kind === 'dust-cloud' && tokenUrl('dust-cloud') ? (
                  // the painted dust cloud, from the same smoke art as the 3D effect
                  <image href={tokenUrl('dust-cloud')!} x={cx - CELL * 0.48} y={cy - CELL * 0.4} width={CELL * 0.96} height={CELL * 0.8} />
                ) : o.kind === 'item' ? (
                  <circle cx={cx - 16} cy={cy + 16} r={9} fill="#d9b44a" stroke="#5c4310" strokeWidth={2} />
                ) : (
                  <text x={o.kind === 'dust-cloud' ? cx : cx + 16} y={o.kind === 'dust-cloud' ? cy + 12 : cy - 10} className={`glyph ${o.kind}`}>
                    {OBJECT_GLYPH[o.kind] ?? '•'}
                  </text>
                )
              }
            />
            {/* the owner's real trap, ghosted over its token */}
            {o.kind === 'trap' && o.ownerId === me && !!o.data?.real && (
              <g opacity={0.5}>
                <ModelImage id="trap-booby-trap" spec={{ extent: 1, tint: colorHex(colorOf(o.ownerId)) }} cx={cx} cy={cy} w={CELL} fallback={null} />
              </g>
            )}
            {hl && <circle cx={cx} cy={cy} r={28} className="ring" />}
          </g>
        );
      })}

      {/* treasures on the ground */}
      {view.treasures
        .filter((t) => t.pos && !t.carriedBy)
        .map((t, _i, ground) => {
          // on the square's treasure pad, or in its corner while a wizard stands there (same as the 3D board)
          const spot = treasureSpots(view, ground).get(t.id)!;
          const cx = (t.pos!.x + spot.dx) * CELL;
          const cy = (t.pos!.y + spot.dz) * CELL;
          const hl = highlights.has(`tr:${t.id}`);
          return (
            <g
              key={t.id}
              data-treasure={t.id}
              data-chest={treasureModel(view, t.ownerId).parts[0]}
              onClick={(ev) => (ev.stopPropagation(), onTarget({ kind: 'treasure', treasureId: t.id }))}
              {...turn(!!sp && inSector(sp, t.pos!), hl ? 'hl' : '')}
            >
              <title>{tr('board.treasureOf', { colour: tr(`colour.${colorOf(t.ownerId)}`) })}</title>
              <TreasureHalo id={t.id} cx={cx} cy={cy} r={0.42 * CELL} color={colorHex(colorOf(t.ownerId))} />
              <ModelImage
                id="treasure"
                spec={{ extent: 0.6, tint: colorHex(colorOf(t.ownerId)), glow: colorHex(colorOf(t.ownerId)), parts: treasureModel(view, t.ownerId).parts }}
                cx={cx}
                cy={cy}
                w={0.6 * CELL}
                fallback={<rect x={cx - 8} y={cy - 8} width={16} height={16} transform={`rotate(45 ${cx} ${cy})`} fill={colorHex(colorOf(t.ownerId))} stroke="#ffd54f" strokeWidth={2.5} />}
              />
              {patternOf(t.ownerId) && (
                <circle cx={cx + 0.2 * CELL} cy={cy + 0.2 * CELL} r={9} fill={patternOf(t.ownerId)!} stroke="#111" strokeWidth={1.5} aria-hidden="true" pointerEvents="none" className="team-pattern" />
              )}
              {hl && <circle cx={cx} cy={cy} r={14} className="ring" />}
            </g>
          );
        })}

      {/* wizards */}
      {[...bySquare.entries()].flatMap(([k, ids]) =>
        ids.map((pid, i) => {
          const p = view.players.find((x) => x.id === pid)!;
          const [x, y] = k.split(',').map(Number);
          const off = ids.length > 1 ? (i - (ids.length - 1) / 2) * 18 : 0;
          const cx = x * CELL + CELL / 2 + off;
          const cy = y * CELL + CELL / 2 + (ids.length > 1 ? 4 : 0);
          const hl = highlights.has(`wz:${pid}`);
          const f = formOf(pid);
          const wm = wizardModel(view, p);
          const active = view.players[view.turn.active]?.id === pid;
          return (
            <g key={pid} data-player={pid} {...turn(!!sp && inSector(sp, p.pos), `wiz ${hl ? 'hl' : ''}`)} onClick={(ev) => (ev.stopPropagation(), onTarget({ kind: 'wizard', playerId: pid }))}>
              <title>{t('board.wizardLife', { name: p.name, life: p.life })}</title>
              {active && <circle cx={cx} cy={cy} r={22} className="active-ring" />}
              <ModelImage
                id={wm.id}
                spec={{ extent: 1, tint: wm.tint, parts: wm.parts }}
                cx={cx}
                cy={cy}
                w={ids.length > 1 ? CELL * 0.8 : CELL}
                fallback={
                  <>
                    <circle cx={cx} cy={cy} r={16} fill={colorHex(p.color)} stroke={pid === me ? '#fff' : '#111'} strokeWidth={3} />
                    <text x={cx} y={cy + 5} className="wiz-initial" aria-hidden="true">
                      {f ? (FORM_GLYPH[f] ?? '?') : p.name.slice(0, 1).toUpperCase()}
                    </text>
                  </>
                }
              />
              {patternOf(pid) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={ids.length > 1 ? 21 : 26}
                  fill="none"
                  stroke={patternOf(pid)!}
                  strokeWidth={7}
                  opacity={0.95}
                  aria-hidden="true"
                  pointerEvents="none"
                  className="team-pattern"
                />
              )}
              {pid === me && modelUrl(wm.id) && <circle cx={cx} cy={cy} r={ids.length > 1 ? 15 : 19} fill="none" stroke="#fff" strokeWidth={1.5} opacity={0.8} />}
              {p.treasure &&
                (() => {
                  const owner = view.treasures.find((t) => t.id === p.treasure)?.ownerId ?? '';
                  const tm = treasureModel(view, owner, true);
                  // the carried treasure, small, at the wizard's shoulder
                  return (
                    <>
                      <TreasureHalo id={`c-${pid}`} cx={cx + 14} cy={cy - 14} r={CELL * 0.24} color={tm.tint} />
                      <ModelImage
                        id="treasure"
                        spec={{ extent: 0.6, tint: tm.tint, glow: tm.glow, parts: tm.parts }}
                        cx={cx + 14}
                        cy={cy - 14}
                        w={CELL * 0.38}
                        fallback={<rect x={cx + 8} y={cy - 20} width={10} height={10} transform={`rotate(45 ${cx + 13} ${cy - 15})`} fill={tm.tint} stroke="#ffd54f" strokeWidth={2} />}
                      />
                    </>
                  );
                })()}
              {p.stun > 0 &&
                (tokenUrl('stun') ? (
                  <image href={tokenUrl('stun')!} x={cx - 36} y={cy - 40} width={34} height={34} className="stun" />
                ) : (
                  <text x={cx - 18} y={cy - 12} className="stun">
                    💫
                  </text>
                ))}
              {hl && <circle cx={cx} cy={cy} r={21} className="ring" />}
            </g>
          );
        }),
      )}

      {/* creatures that just died (creatureGhosts.ts): a fading, non-interactive copy of the token */}
      {ghosts.map((g) => {
        const cx = g.pos.x * CELL + CELL / 2 + CELL * 0.22;
        const cy = g.pos.y * CELL + CELL / 2 + CELL * 0.22;
        return (
          <g key={`ghost-${g.id}`} data-creature-ghost={g.id} className="creature-ghost" aria-hidden="true" pointerEvents="none" style={{ animationDuration: `${g.ms}ms` }}>
            <rect x={cx - 14} y={cy - 14} width={28} height={28} rx={6} transform={`rotate(45 ${cx} ${cy})`} fill={colorHex(colorOf(g.controller))} className="creature-body" strokeWidth={2.5} />
          </g>
        );
      })}
      {/* creatures (Bestial Forces): a stand-in token until the creature's model is approved, then its top-down render */}
      {(view.creatures ?? []).map((c) => {
        const cx = c.pos.x * CELL + CELL / 2 + CELL * 0.22;
        const cy = c.pos.y * CELL + CELL / 2 + CELL * 0.22;
        const hl = highlights.has(`cr:${c.id}`);
        const acting = view.turn.activation?.creatureId === c.id;
        const owner = view.players.find((p) => p.id === c.controller);
        const label = creatureLabel(view, c);
        const id = `creature-${c.kind}`;
        return (
          <g
            key={c.id}
            data-creature={c.id}
            {...turn(!!sp && inSector(sp, c.pos), `creature ${hl ? 'hl' : ''}`)}
            role="button"
            tabIndex={hl ? 0 : -1}
            aria-label={label}
            onClick={(ev) => (ev.stopPropagation(), onTarget({ kind: 'creature', creatureId: c.id }))}
            onKeyDown={(ev) => {
              if (ev.key !== 'Enter' && ev.key !== ' ') return;
              ev.preventDefault();
              onTarget({ kind: 'creature', creatureId: c.id });
            }}
          >
            <title>{label}</title>
            {acting && <circle cx={cx} cy={cy} r={20} className="active-ring" />}
            <ModelImage
              id={modelUrl(id) ? id : null}
              spec={{ extent: 1 }}
              cx={cx}
              cy={cy}
              w={CELL * 0.6}
              fallback={
                <>
                  <rect
                    x={cx - 14}
                    y={cy - 14}
                    width={28}
                    height={28}
                    rx={6}
                    transform={`rotate(45 ${cx} ${cy})`}
                    fill={colorHex(colorOf(c.controller))}
                    className={`creature-body${c.controller === me ? ' mine' : ''}`}
                    strokeWidth={2.5}
                  />
                  <text x={cx} y={cy + 5} className="wiz-initial" aria-hidden="true">
                    {msgText(m('creature.name', { kind: c.kind })).slice(0, 1)}
                  </text>
                </>
              }
            />
            {owner && patternOf(owner.id) && (
              <circle cx={cx} cy={cy} r={19} fill="none" stroke={patternOf(owner.id)!} strokeWidth={5} aria-hidden="true" pointerEvents="none" className="team-pattern" />
            )}
            <text x={cx + 14} y={cy - 12} className="creature-life" aria-hidden="true">
              {c.life}
            </text>
            {c.stun > 0 && (
              <text x={cx - 22} y={cy - 10} className="stun" aria-hidden="true">
                💫
              </text>
            )}
            {hl && <circle cx={cx} cy={cy} r={18} className="ring" />}
          </g>
        );
      })}

      {/* clickable edges (only when targetable) */}
      {Object.values(board.edges)
        .filter((e) => highlights.has(`ed:${e.key}`))
        .map((e) => {
          const l = edgeLine(e.key);
          return (
            <line key={`hl-${e.key}`} {...l} className="edge-hl" data-edge={e.key} onClick={() => onTarget({ kind: 'edge', key: e.key })}>
              <title>{t(`edge.${e.kind}`)}</title>
            </line>
          );
        })}
      {/* hexes (Malefic Curses): the hex's marker model seen from above, rimmed in its caster's colour; the runic
          ring is the stand-in while it loads */}
      {view.effects
        .filter((e) => e.data?.hex && e.target.kind === 'square')
        .map((e) => {
          const p = (e.target as { pos: Pos }).pos;
          const cx = p.x * CELL + CELL / 2;
          const cy = p.y * CELL + CELL / 2;
          return (
            <g key={e.id} {...turn(!!sp && inSector(sp, p), `hex-marker hex-${e.data.hex}`)} data-hex={e.data.hex} pointerEvents="none">
              <title>{cardName(e.defId)}</title>
              <ModelImage
                id={String(e.data.hex)}
                spec={{ extent: 1, tint: colorHex(colorOf(e.casterId)) }}
                cx={cx}
                cy={cy}
                w={CELL}
                fallback={
                  <>
                    <circle cx={cx} cy={cy} r={CELL * 0.36} />
                    <path d={hexPath(cx, cy, CELL * 0.24)} />
                  </>
                }
              />
            </g>
          );
        })}
      <CardMarkers2D markers={cardMarkers(view, (school) => SCHOOL_FX[school])} cell={CELL} width={W} height={H} />
      <Mist2D view={view} cell={CELL} turn={(p) => turn(!!sp && inSector(sp, p), 'mist-square')} />
      {/* Prismatic Mist's model from above on each of its squares (the rounded squares are its stand-in) */}
      {mists(view).flatMap((e) =>
        (e.data.squares as Pos[]).map((p) => (
          <g key={`${e.id}-${p.x},${p.y}`} pointerEvents="none" {...turn(!!sp && inSector(sp, p))}>
            <ModelImage id="prismatic-mist" spec={{ extent: 1 }} cx={p.x * CELL + CELL / 2} cy={p.y * CELL + CELL / 2} w={CELL} fallback={null} />
          </g>
        )),
      )}
      {cues && cues.cues.length > 0 && <Cues2D layer={cues} />}
      <Fx2D view={view} cell={CELL} targetSquare={(tg) => targetSquare(view, tg)} />
      {/* a player-made global effect (specs/012-card-creator 4.7g): a wash over the whole board in the shade of its
          first rule; the base Fog, Flood and Gravity keep their own visuals */}
      {view.effects
        // an author's own wash replaces it (CardMarkers2D)
        .filter((e) => e.data?.global?.rules?.length && !CARD_DEFS[e.defId]?.fx?.wash)
        .map((e) => (
          <rect key={e.id} className={`board-global board-global-${e.data.global.rules[0].rule}`} x={-8} y={-8} width={W + 16} height={H + 16} pointerEvents="none" />
        ))}
      {overlay}
    </svg>
  );
}

/** A hexagon outline around (cx, cy). */
function hexPath(cx: number, cy: number, r: number) {
  return (
    Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i;
      return `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
    }).join('') + 'Z'
  );
}

/** Direction choices: a ghosted path from the piece to where it ends, with the end square and arrowhead to click. */
function Cues2D({ layer }: { layer: CueLayer }) {
  const c = (p: Pos) => [p.x * CELL + CELL / 2, p.y * CELL + CELL / 2];
  // the active cue last, so it draws on top
  const ordered = [...layer.cues].sort((a, b) => Number(a.key === layer.active) - Number(b.key === layer.active));
  return (
    <g className={`cues ${layer.active ? 'has-active' : ''}`} data-testid="cues-2d">
      <defs>
        <marker id="cue-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10Z" className="cue-arrowhead" />
        </marker>
      </defs>
      {ordered.map((cue) => {
        const end = cueEnd(cue);
        const pts = [cue.from, ...cue.path].map((p) => c(p).join(',')).join(' ');
        const label = layer.label(cue);
        const on = cue.key === layer.active;
        const handlers = {
          onClick: (e: { stopPropagation: () => void }) => (e.stopPropagation(), layer.pick(cue)),
          onPointerEnter: () => layer.hover(cue.key),
          onPointerLeave: () => layer.hover(null),
        };
        return (
          <g key={cue.key} className={`cue ${on ? 'on' : ''}`} data-cue={cue.key} data-dir={cue.dir} role="button" aria-label={label} {...handlers}>
            <title>{label}</title>
            {cue.path.slice(0, -1).map((p) => (
              <rect key={`${p.x},${p.y}`} x={p.x * CELL + 8} y={p.y * CELL + 8} width={CELL - 16} height={CELL - 16} rx={8} className="cue-step" />
            ))}
            <polyline points={pts} className="cue-path" markerEnd="url(#cue-arrow)" />
            <rect x={end.x * CELL + 4} y={end.y * CELL + 4} width={CELL - 8} height={CELL - 8} rx={8} className="cue-end" />
          </g>
        );
      })}
    </g>
  );
}

export function targetSquare(view: GameView, t: Target): Pos | null {
  switch (t.kind) {
    case 'square':
      return t.pos;
    case 'wizard':
      return view.players.find((p) => p.id === t.playerId)?.pos ?? null;
    case 'object':
      return view.objects.find((o) => o.id === t.objectId)?.pos ?? null;
    case 'creature':
      return view.creatures?.find((c) => c.id === t.creatureId)?.pos ?? null;
    case 'edge':
      return edgeSquares(t.key)[1];
    default:
      return null;
  }
}

/** A soft glow in the owner's colour behind a treasure, with a gold diamond outline so it reads by shape (not colour
 *  alone) and differs from the round move/target rings. Pulses gently; static under reduced motion (styles.css). */
function TreasureHalo({ id, cx, cy, r, color }: { id: string; cx: number; cy: number; r: number; color: string }) {
  const gid = `tglow-${id}`;
  const d = r * 0.95;
  return (
    <g className="treasure-halo" pointerEvents="none" aria-hidden="true">
      <defs>
        <radialGradient id={gid}>
          <stop offset="0" stopColor={color} stopOpacity={0.85} />
          <stop offset="0.55" stopColor={color} stopOpacity={0.35} />
          <stop offset="1" stopColor={color} stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle cx={cx} cy={cy} r={r} fill={`url(#${gid})`} />
      <path d={`M${cx} ${cy - d}L${cx + d} ${cy}L${cx} ${cy + d}L${cx - d} ${cy}Z`} fill="none" stroke="#ffd54f" strokeWidth={1.5} strokeDasharray="3 3" opacity={0.85} />
    </g>
  );
}

/** The team pattern fills (teamPatterns.ts): the colour with its pattern's ink over it, in board units. */
function TeamPatternDefs({ colours }: { colours: string[] }) {
  const size = 12;
  return (
    <defs>
      {[...new Set(colours)].map((c) => {
        const kind = patternFor(c);
        if (!kind) return null;
        const hex = colorHex(c);
        return (
          <pattern key={c} id={patternId(c)} patternUnits="userSpaceOnUse" width={size} height={size}>
            <rect width={size} height={size} fill={hex} />
            <path d={TILE_PATH[kind]} fill={inkFor(hex)} transform={`scale(${size / TILE})`} />
          </pattern>
        );
      })}
    </defs>
  );
}
