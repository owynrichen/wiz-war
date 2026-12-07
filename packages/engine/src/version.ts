/**
 * Version of the game rules as the engine implements them. Stored matches and replays record it; bump it when a
 * change makes an existing action log replay differently (a card resolves differently, setup or the RNG changes),
 * and update the restore fixtures in packages/server/test/fixtures/stored (docs/architecture/change-safety.md, G6).
 */
export const RULES_VERSION = 1;
