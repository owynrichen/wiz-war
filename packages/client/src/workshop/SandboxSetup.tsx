// The sandbox's set-ups (specs/016-workshop-improvements WS-1.3): where the player starts against the opponent,
// how much energy they hold, and extra speed. Starting one rebuilds the practice match. Lazy: loaded when opened.
import { useId, useState } from 'react';
import { registerMessages, t } from '../i18n';
import { Button, Dialog } from '../ui';
import { hasLos, newGame, type CustomCard, type GameState, type Pos } from '@wizwar/engine';
import { AI, ENERGY, PLACES, sandboxConfig, type Place, type SandboxSetup } from './sandboxGame';
import enSandbox from '../../../../data/locales/en.sandbox.json';

registerMessages(enSandbox as Record<string, string>);

const dist = (a: Pos, b: Pos) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const key = (p: Pos) => p.y * 1000 + p.x;

/** The square for the player's wizard in a set-up, on this match's board (null: keep the normal start). */
export function placeFor(s: GameState, place: Place): Pos | null {
  if (place === 'start') return null;
  const foe = s.players.find((p) => p.id === AI)!.pos;
  const taken = (p: Pos) => s.players.some((w) => w.pos.x === p.x && w.pos.y === p.y) || s.objects.some((o) => o.pos.x === p.x && o.pos.y === p.y);
  const squares: Pos[] = [];
  for (let y = 0; y < s.board.height; y++) for (let x = 0; x < s.board.width; x++) if (s.board.squares[`${x},${y}`] && !taken({ x, y })) squares.push({ x, y });
  const sees = (p: Pos) => hasLos(s.board, p, foe);
  const pick = (ok: (p: Pos) => boolean, score: (p: Pos) => number) => squares.filter(ok).sort((a, b) => score(a) - score(b) || key(a) - key(b))[0] ?? null;
  switch (place) {
    case 'adjacent':
      return pick(
        (p) => dist(p, foe) === 1 && sees(p),
        () => 0,
      );
    case 'sight':
      return pick(
        (p) => dist(p, foe) >= 3 && sees(p),
        (p) => dist(p, foe),
      );
    case 'far':
      return pick(
        (p) => !sees(p),
        (p) => -dist(p, foe),
      );
    case 'wall':
      return (
        pick(
          (p) => dist(p, foe) === 1 && !sees(p),
          () => 0,
        ) ??
        pick(
          (p) => !sees(p),
          (p) => dist(p, foe),
        )
      );
  }
}

/** The sandbox match for a set-up: the board is the seed's, so the wizard is placed from a first build of it. */
export function setupConfig(card: CustomCard, names: { me: string; ai: string }, seed: string, setup: SandboxSetup) {
  const base = sandboxConfig(card, names, seed, setup);
  return setup.place === 'start' ? base : sandboxConfig(card, names, seed, setup, placeFor(newGame(base), setup.place));
}

export default function SandboxSetupDialog({ value, onStart, onClose }: { value: SandboxSetup; onStart: (s: SandboxSetup) => void; onClose: () => void }) {
  const [v, setV] = useState(value);
  const id = useId();
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('workshop.setup.title')}
      actions={
        <>
          <Button size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" className="primary" onClick={() => onStart(v)}>
            {t('workshop.setup.start')}
          </Button>
        </>
      }
    >
      <div className="sandbox-setup">
        <p className="muted">{t('workshop.setup.help')}</p>
        <label htmlFor={`${id}-place`}>{t('workshop.setup.place')}</label>
        <select id={`${id}-place`} value={v.place} onChange={(e) => setV({ ...v, place: e.target.value as SandboxSetup['place'] })}>
          {PLACES.map((p) => (
            <option key={p} value={p}>
              {t(`workshop.setup.place.${p}`)}
            </option>
          ))}
        </select>
        <label htmlFor={`${id}-energy`}>{t('workshop.setup.energy')}</label>
        <select id={`${id}-energy`} value={v.energy} onChange={(e) => setV({ ...v, energy: e.target.value as SandboxSetup['energy'] })}>
          {ENERGY.map((p) => (
            <option key={p} value={p}>
              {t(`workshop.setup.energy.${p}`)}
            </option>
          ))}
        </select>
        <label className="sandbox-setup-check">
          <input type="checkbox" checked={v.speed} onChange={(e) => setV({ ...v, speed: e.target.checked })} />
          {t('workshop.setup.speed')}
        </label>
        <label className="sandbox-setup-check">
          <input type="checkbox" checked={v.calm} onChange={(e) => setV({ ...v, calm: e.target.checked })} />
          {t('workshop.setup.calm')}
        </label>
      </div>
    </Dialog>
  );
}
