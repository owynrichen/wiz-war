// Key bindings and the other gameplay, accessibility and controls settings (wiz-war-3e3.14.4).
import { afterEach, describe, expect, it } from 'vitest';
import { checkKeys, conflicts, DEFAULT_KEYS, keyAction, keyIs, keymap, keyName, normKey, rebind } from '../src/keymap';
import { createSettingsStore, resetSettingsStore, setSetting } from '../src/settings';
import { confirmReason } from '../src/interaction';
import { colorHex } from '../src/Board';
import { dragThreshold, isDrag } from '../src/pointerGesture';
import type { LegalAction } from '@wizwar/engine';

afterEach(() => resetSettingsStore(null));
const fresh = () => resetSettingsStore(createSettingsStore(null));

describe('keymap', () => {
  it('the defaults have no conflicts and match today’s keys', () => {
    expect(conflicts(DEFAULT_KEYS)).toEqual({});
    fresh();
    expect([keyAction('ArrowUp'), keyAction('W'), keyAction('q'), keyAction('='), keyAction('_'), keyAction('0'), keyAction('O')]).toEqual([
      'moveUp',
      'moveUp',
      'rotateLeft',
      'zoomIn',
      'zoomOut',
      'cameraReset',
      'settings',
    ]);
    expect(keyAction('5')).toBeNull();
  });

  it('rebinds a slot, saves only changes and reports conflicts', () => {
    let changes = rebind({}, 'replay', 0, 'K');
    expect(changes).toEqual({ replay: ['k'] });
    expect(keyAction('k', keymap(changes))).toBe('replay');
    expect(keyAction('p', keymap(changes))).toBeNull();
    changes = rebind(changes, 'replay', 0, 'p');
    expect(changes).toEqual({});
    const clash = rebind({}, 'settings', 0, 'q');
    expect(conflicts(keymap(clash))).toEqual({ settings: ['rotateLeft'], rotateLeft: ['settings'] });
    expect(rebind({}, 'moveUp', 1, null)).toEqual({ moveUp: ['ArrowUp'] });
  });

  it('a rebound key works where the game reads it', () => {
    fresh();
    setSetting('controls.keys', { moveUp: ['i'] });
    expect(keyIs('i', 'moveUp')).toBe(true);
    expect(keyIs('ArrowUp', 'moveUp')).toBe(false);
  });

  it('checks saved bindings: reserved keys, unknown actions and extra slots are dropped', () => {
    expect(checkKeys({ moveUp: ['Enter', 'X', 'y', 'z'], nope: ['a'], replay: 'p' })).toEqual({ moveUp: ['x', 'y'] });
    expect(checkKeys([])).toBeUndefined();
    expect(normKey('=')).toBe('+');
  });

  it('names keys for people', () => {
    expect([keyName('q'), keyName('ArrowLeft'), keyName(' '), keyName('F5')]).toEqual(['Q', '←', 'Space', 'F5']);
  });
});

describe('gameplay, accessibility and controls settings', () => {
  const act = (kind: string) => ({ kind, action: { type: 'move', dir: 'N' }, label: '' }) as unknown as LegalAction;
  it('confirms ending Move and Cast only with moves or plays left, and casting when asked (wiz-war-3e3.2)', () => {
    const end = { type: 'endMoveCast' } as const;
    const on = { confirmEnd: true, confirmCast: true };
    expect(confirmReason(end, [act('move'), act('endPhase')], on)).toBe('end');
    expect(confirmReason(end, [act('endPhase'), act('drop')], on)).toBeNull();
    expect(confirmReason(end, [act('cast')], { ...on, confirmEnd: false })).toBeNull();
    expect(confirmReason({ type: 'cast', cardId: 'c1', target: { kind: 'none' } }, [], on)).toBe('cast');
    expect(confirmReason({ type: 'move', dir: 'N' }, [act('move')], on)).toBeNull();
  });

  it('colour-blind friendly team colours', () => {
    fresh();
    expect(colorHex('red')).toBe('#d33b2c');
    setSetting('accessibility.teamColours', 'colourBlind');
    expect(colorHex('red')).toBe('#d55e00');
    expect(new Set(['red', 'blue', 'green', 'yellow', 'purple'].map(colorHex)).size).toBe(5);
  });

  it('tap tolerance scales the click-versus-drag threshold', () => {
    fresh();
    expect(dragThreshold('mouse')).toBe(6);
    setSetting('controls.tapTolerance', 'large');
    expect([dragThreshold('mouse'), dragThreshold('touch')]).toEqual([12, 24]);
    expect(isDrag(10, 0, 'mouse')).toBe(false);
    expect(dragThreshold('mouse', 'small')).toBe(3);
  });
});
