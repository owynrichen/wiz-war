// The cards' text and the engine's messages are not on the first screen (wiz-war-pjh.5): the menu has only the
// server's messages until ensureEngineText brings the rest (test/clientEngineText.ts skips this file).
import { describe, expect, it } from 'vitest';
import { cardName, engineTextLoaded, ensureEngineText, hasKey, msgText } from '../src/i18n';

describe('engine text on demand', () => {
  it('has the server messages first and the cards and engine messages once loaded', async () => {
    expect(engineTextLoaded()).toBe(false);
    expect(hasKey('server.update-for-rules')).toBe(true);
    expect(cardName('elemental-fireball')).toBe('elemental-fireball');
    await ensureEngineText();
    expect(engineTextLoaded()).toBe(true);
    expect(cardName('elemental-fireball')).toBe('Fireball');
    expect(msgText({ key: 'card', params: { id: 'elemental-fireball' } })).toBe('Fireball');
  });
});
