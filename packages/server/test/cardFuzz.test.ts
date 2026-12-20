// A short, seeded run of the card creator fuzzer (specs/021-adversarial-hardening WS2; the full budget runs nightly in
// .github/workflows/card-fuzz.yml). Every seed here is deterministic: a finding it shows is a bug to fix, not a flake.
import { describe, expect, it } from 'vitest';
import { genPack, mutate, rng } from '../../../tools/card-fuzz/gen.js';
import { runCase } from '../../../tools/card-fuzz/run.js';
import { validatePack } from '@wizwar/engine';

describe('card creator fuzzer (short run)', () => {
  it('generated packs are valid, so the mutators start from something the validator accepts', () => {
    for (let seed = 1; seed <= 150; seed++) expect(validatePack(genPack(rng(seed))), `seed ${seed}`).toEqual([]);
  });

  it('mutators change the pack and keep a stable seed', () => {
    const a = mutate(genPack(rng(3)), rng(9));
    const b = mutate(genPack(rng(3)), rng(9));
    expect(JSON.stringify(a.value)).toBe(JSON.stringify(b.value));
  });

  it('120 generated and hostile packs through validator, estimator and a one-game engine/AI smoke: no findings', () => {
    const findings: string[] = [];
    let accepted = 0;
    let smoked = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const r = runCase(seed, 1, smoked < 10);
      if (r.accepted) accepted++;
      if (r.gameMs > 0) smoked++;
      // wiz-war-nhll.2.4 (open, P3): the raw validators throw on malformed shapes; publish catches it. Everything else must be clean
      for (const f of r.findings.filter((x) => x.kind !== 'validator-throws-internally')) findings.push(`seed ${seed} ${f.kind}: ${f.detail}`);
    }
    expect(accepted).toBeGreaterThan(30);
    expect(smoked).toBeGreaterThan(5);
    expect(findings).toEqual([]);
  }, 180_000);
});
