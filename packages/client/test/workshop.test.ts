import { describe, expect, it } from 'vitest';
import { ALL_CARDS, applyActionMut, CARD_DEFS, cloneCard, listActions, newGame } from '@wizwar/engine';
import { chooseAction } from '../../ai/src/index.js';
import { deleteDraft, listDrafts, saveDraft } from '../src/workshop/drafts';
import { generatedText, shownText, showCard } from '../src/workshop/customCards';
import { HUMAN, sandboxConfig } from '../src/workshop/sandboxGame';
import { issueText } from '../src/workshop/Workshop';
import { cardName, cardRulesText, t } from '../src/i18n';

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
});
