import { describe, expect, it } from 'vitest';
import { ALL_CARDS, applyActionMut, hasLos, CARD_DEFS, cloneCard, listActions, newGame } from '@wizwar/engine';
import { chooseAction } from '../../ai/src/index.js';
import { deleteDraft, listDrafts, saveDraft } from '../src/workshop/drafts';
import { generatedText, shownText, showCard } from '../src/workshop/customCards';
import { AI, HUMAN, PLACES, sandboxConfig } from '../src/workshop/sandboxGame';
import { resultLines } from '../src/workshop/castResult';
import { snapshot } from '../src/workshop/snapshot';
import { setupConfig } from '../src/workshop/SandboxSetup';
import { issueText } from '../src/workshop/Workshop';
import '@wizwar/engine/src/expansions/malefic.js';
import type { CustomCard, GameState } from '@wizwar/engine';
import { cardName, cardRulesText, registerMessages, t } from '../src/i18n';
import enFx from '../../../data/locales/en.fx.json';

// the look-in-play text comes with its picker's chunk (FxPicker.tsx)
registerMessages(enFx as Record<string, string>);

const fireball = () => {
  const c = cloneCard('elemental-fireball', 'u-testf1reb0', 'Firebolt');
  if (c.behavior.kind === 'builtin') c.behavior.params.damage = 3;
  return c;
};

describe('Card Workshop', () => {
  it('drafts are saved, listed newest first and deleted', async () => {
    const a = fireball();
    const b = { ...fireball(), id: 'u-testb0b000' };
    await saveDraft(a, 1);
    await saveDraft(b, 2);
    expect((await listDrafts()).map((d) => d.card.id).slice(0, 2)).toEqual(['u-testb0b000', 'u-testf1reb0']);
    await deleteDraft(b.id);
    expect((await listDrafts()).some((d) => d.card.id === b.id)).toBe(false);
  });

  it('cloning never changes the base card', () => {
    const before = JSON.stringify(CARD_DEFS['elemental-fireball']);
    const c = fireball();
    c.name = 'Changed';
    showCard(c);
    expect(JSON.stringify(CARD_DEFS['elemental-fireball'])).toBe(before);
    expect(ALL_CARDS.some((d) => d.id === c.id)).toBe(false);
  });

  it("'Write it for me' is the original's text with the changed numbers", () => {
    const c = fireball();
    const base = cardRulesText('elemental-fireball');
    expect(base).toMatch(/\b5\b/);
    expect(generatedText(c)).toBe(base.replace(/\b5\b/g, '3'));
    c.text = 'Deal 3 damage to a target in [LOS].';
    expect(shownText(c)).toBe('Deal 3 damage to a target in {icon:los}.');
  });

  it('shows a custom card by its own name and text', () => {
    const c = fireball();
    showCard(c);
    expect(cardName(c.id)).toBe('Firebolt');
    expect(cardRulesText(c.id)).toBe(generatedText(c));
  });

  it('every validation issue has its text', () => {
    for (const key of [
      'nameRequired',
      'between',
      'fx',
      'fxColor',
      'fxNeedsTarget',
      'fxNothingLeft',
      'fxNotGlobal',
      'locked',
      'tooLong',
      'scriptLater',
      'unknownParam',
      'expr',
      'cond',
      'steps',
      'stepTarget',
      'depth',
      'target',
      'counterTarget',
      'itemNeeded',
      'duplicateStat',
      'globalRule',
      'boardOnlyGlobal',
      'globalTemporary',
      'globalTrait',
      'counterNeeded',
      'castNeeded',
      'rangeMatchesTarget',
      'who',
      'object',
      'status',
      'element',
      'step',
    ])
      expect(issueText({ field: 'name', key, params: { min: 1, max: 2, param: 'x' } })).not.toMatch(/workshop\./);
    expect(t('workshop.param.damage')).not.toBe('workshop.param.damage');
  });

  it('the sandbox deals the card, lets the player cast it, and the AI can answer', () => {
    const c = fireball();
    const s = newGame(sandboxConfig(c, { me: 'You', ai: 'AI' }, 'test'));
    const me = s.players.find((p) => p.id === HUMAN)!;
    expect(me.hand.filter((id) => s.cards[id].defId === c.id)).toHaveLength(2);
    expect(s.players[s.turn.active].id).toBe(HUMAN);
    expect(listActions(s, HUMAN).length).toBeGreaterThan(0);
    expect(listActions(s, HUMAN).some((a) => a.action.type === 'cast' && s.cards[a.action.cardId].defId === c.id)).toBe(true);
    // the player ends the turn: the AI then answers with a legal action
    for (let i = 0; i < 10 && s.players[s.turn.active].id === HUMAN; i++) {
      const pid = s.pending[0]?.playerId ?? HUMAN;
      const legal = listActions(s, pid);
      const a = legal.find((x) => x.action.type === 'endMoveCast') ?? legal.find((x) => x.action.type === 'draw') ?? legal[0];
      applyActionMut(s, { playerId: pid, action: a.action });
    }
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    expect(chooseAction(s, pid, { style: 'tactical', seed: 1 })).not.toBeNull();
  });

  // wiz-war-6hqg: the practice opponent plays its turns and hands them back, for every kind of card
  const blocks = (id: string, name: string, behavior: CustomCard['behavior'], type: CustomCard['type'] = 'attack'): CustomCard => ({
    ...fireball(),
    id,
    name,
    type,
    types: [type],
    behavior,
  });
  const cards: [string, () => CustomCard][] = [
    ['a cloned card', fireball],
    [
      'a block card',
      () =>
        blocks('u-testbl0ck1', 'Zap', {
          kind: 'blocks',
          cast: {
            target: { kind: 'wizard', range: 'los' },
            steps: [
              { do: 'damage', amount: 2 },
              { do: 'stun', amount: 1 },
            ],
          },
        } as CustomCard['behavior']),
    ],
    [
      'an expansion card',
      () =>
        blocks(
          'u-testh3x001',
          'Pack Hex',
          { kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createHex', hex: 'hex-of-pain' }] } } as CustomCard['behavior'],
          'neutral',
        ),
    ],
  ];
  for (const [what, make] of cards)
    it(`the turn comes back from the AI three times with ${what}`, () => {
      const c = make();
      const s: GameState = newGame(sandboxConfig(c, { me: 'You', ai: 'AI' }, 'cycles'));
      let backs = 0;
      for (let step = 0; step < 400 && backs < 3 && !s.winner; step++) {
        const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
        const legal = listActions(s, pid);
        let a = pid === AI ? chooseAction(s, AI, { style: 'tactical', seed: step, budgetMs: 100 }) : null;
        if (pid === HUMAN)
          a = (
            legal.find((x) => x.action.type === 'cast' && s.cards[x.action.cardId].defId === c.id) ??
            legal.find((x) => x.action.type === 'endMoveCast') ??
            legal.find((x) => x.action.type === 'draw') ??
            legal[legal.length - 1]
          ).action;
        const wasAi = s.players[s.turn.active].id === AI;
        applyActionMut(s, { playerId: pid, action: a ?? legal[legal.length - 1].action });
        if (wasAi && s.players[s.turn.active].id === HUMAN) backs++;
      }
      expect(s.winner ? 3 : backs).toBe(3);
    });

  // specs/016-workshop-improvements WS-1.3: each set-up puts the wizard where it says
  it('set-ups place the wizard next to, in sight of, far from or behind a wall from the opponent', () => {
    const c = fireball();
    for (const place of PLACES) {
      const s = newGame(setupConfig(c, { me: 'You', ai: 'AI' }, 'setup', { place, energy: 'lots', speed: true, calm: false }));
      const me = s.players.find((p) => p.id === HUMAN)!;
      const foe = s.players.find((p) => p.id === AI)!;
      const d = Math.abs(me.pos.x - foe.pos.x) + Math.abs(me.pos.y - foe.pos.y);
      const sees = hasLos(s.board, me.pos, foe.pos);
      if (place === 'adjacent') expect([d, sees]).toEqual([1, true]);
      if (place === 'sight') expect(sees && d >= 3).toBe(true);
      if (place === 'far' || place === 'wall') expect(sees).toBe(false);
      expect(me.hand.filter((id) => s.cards[id].defId.includes('energy'))).toHaveLength(4);
      expect(me.items.map((id) => s.cards[id].defId)).toContain('alchemy-speedstone');
    }
  });

  // a calm opponent holds only energy, so it has no counter for the first spell (wiz-war-bny1)
  it('a calm set-up leaves the opponent no counters in hand', () => {
    const c = fireball();
    const calm = newGame(setupConfig(c, { me: 'You', ai: 'AI' }, 'calm', { place: 'start', energy: 'some', speed: false, calm: true }));
    const hand = calm.players.find((p) => p.id === AI)!.hand.map((id) => calm.cards[id].defId);
    expect(hand.length).toBeGreaterThan(0);
    expect(hand.every((d) => d.includes('energy'))).toBe(true);
  });

  // WS-1.1: what the card did, from the match before the cast and after
  it('reports the damage a cast dealt', () => {
    const c = fireball();
    const s = newGame(setupConfig(c, { me: 'You', ai: 'AI' }, 'result', { place: 'adjacent', energy: 'some', speed: false, calm: false }));
    const cast = listActions(s, HUMAN).find((a) => a.action.type === 'cast' && s.cards[a.action.cardId].defId === c.id && a.action.target.kind === 'wizard' && a.action.target.playerId === AI)!;
    expect(cast).toBeTruthy();
    const at = snapshot(s, c.id);
    applyActionMut(s, { playerId: HUMAN, action: cast.action });
    // the opponent answers (or not) until the spell resolves
    for (let i = 0; i < 10 && s.pending.length; i++) {
      const pid = s.pending[0].playerId;
      const legal = listActions(s, pid);
      applyActionMut(s, { playerId: pid, action: (legal.find((x) => x.action.type === 'respond' && !x.action.cardId) ?? legal[0]).action });
    }
    const lines = resultLines(at.state, s, (pid) => pid);
    expect(lines.some((l) => l.key === 'workshop.result.damage' && l.params.who === AI)).toBe(true);
  });
});
