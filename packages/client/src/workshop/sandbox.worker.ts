// The sandbox's AI opponent, off the main thread (specs/012-card-creator US3): rebuilds the match from its config and
// actions (the engine is deterministic) and answers with the AI's action.
import { applyActionMut, matchSchools, newGame, packUsesExpansions, type Action, type MatchConfig } from '@wizwar/engine';
import { chooseAction } from '@wizwar/ai';

// each expansion school's code, once, for the schools this match uses (wiz-war-pjh.5)
const SCHOOLS: Record<string, () => Promise<unknown>> = {
  Hexcraft: () => import('@wizwar/engine/src/expansions/schools/hexcraft.js'),
  Chaos: () => import('@wizwar/engine/src/expansions/schools/chaos.js'),
  Necromancy: () => import('@wizwar/engine/src/expansions/schools/necromancy.js'),
  Mythology: () => import('@wizwar/engine/src/expansions/schools/mythology.js'),
  Totem: () => import('@wizwar/engine/src/expansions/schools/totem.js'),
  Draconic: () => import('@wizwar/engine/src/expansions/schools/draconic.js'),
  Grimoire: () => import('@wizwar/engine/src/expansions/schools/grimoire.js'),
};
// the schools a player-made card's expansion steps need (as packSchools in ../expansions.ts)
const PACK_SCHOOLS: Record<string, string[]> = { 'malefic-curses': ['Hexcraft'], 'bestial-forces': ['Mythology', 'Draconic'], 'classic-grimoire': ['Grimoire'] };
const loaded = new Map<string, Promise<unknown>>();
const load = (x: string) => (loaded.get(x) ?? loaded.set(x, SCHOOLS[x]()).get(x))!;

self.onmessage = async (e: MessageEvent<{ id: number; config: MatchConfig; actions: { playerId: string; action: Action }[]; playerId: string; seed: number }>) => {
  const { id, config, actions, playerId, seed } = e.data;
  try {
    // a card using an expansion's mechanics: its code loads here too, once (wiz-war-pjh.5)
    const schools = [...(config.expansions?.length ? matchSchools(config) : []), ...packUsesExpansions(config.customCards?.pack).flatMap((x) => PACK_SCHOOLS[x] ?? [])];
    await Promise.all(schools.filter((x) => x in SCHOOLS).map(load));
    const s = newGame(config);
    for (const a of actions) applyActionMut(s, a);
    const action = chooseAction(s, playerId, { style: 'tactical', seed, budgetMs: 400 });
    self.postMessage({ id, action });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message });
  }
};
