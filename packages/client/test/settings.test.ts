// Settings store (wiz-war-3e3.14.1): defaults, the move from the old keys, URL overrides, resets and saving.
import { describe, expect, it } from 'vitest';
import { audioFlag, setSettingsSource } from '../src/audio/audioSettings';
import { artifactPlacement, PILE_BUDGET, propsBudget } from '../src/dressingLayout';
import { createSettingsStore, defaults, migrate, overridesFrom, SETTINGS_VERSION, STORAGE_KEY, type Storage } from '../src/settings';

function memory(init: Record<string, string> = {}): Storage & { map: Map<string, string> } {
  const map = new Map(Object.entries(init));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe('settings store', () => {
  it('starts from the defaults', () => {
    const s = createSettingsStore(memory());
    expect(s.get('graphics.quality')).toBe('auto');
    expect(s.get('graphics.focus')).toBe('default');
    expect(s.get('graphics.table')).toBe('oak');
    expect(s.get('graphics.cardArt')).toBe('drawn');
    expect(s.get('privacy.telemetry')).toBe(true);
    expect(s.get('audio.master')).toBe(0.8);
    expect(s.get('audio.sfxMuted')).toBe(false);
    expect(s.get('language.locale')).toBeNull();
  });

  it('Look (wiz-war-8ew.48): Hybrid by default, also for settings saved before it existed; ?paint= overrides for the page', () => {
    expect(createSettingsStore(memory()).get('graphics.paint')).toBe('hybrid');
    const old = memory({ [STORAGE_KEY]: JSON.stringify({ v: 1, values: { 'graphics.table': 'walnut' } }) });
    const s = createSettingsStore(old, '?paint=toon');
    expect(s.get('graphics.table')).toBe('walnut');
    expect(s.get('graphics.paint')).toBe('toon');
    expect(s.saved('graphics.paint')).toBe('hybrid');
    expect(overridesFrom('?paint=nonsense')['graphics.paint']).toBe('off');
    expect(migrate({ v: 1, values: { 'graphics.paint': 'oil' } })['graphics.paint']).toBe('hybrid');
    s.set('graphics.paint', 'paper');
    expect(JSON.parse(old.map.get(STORAGE_KEY)!).values['graphics.paint']).toBe('paper');
  });

  it('ambience default (wiz-war-gvg): lowered, an old default moves with it, a chosen volume is kept', () => {
    expect(defaults()['audio.ambience']).toBe(0.6);
    expect(migrate({ v: 2, values: { 'audio.ambience': 1 } })['audio.ambience']).toBe(0.6);
    expect(migrate({ v: 2, values: { 'audio.ambience': 0.3 } })['audio.ambience']).toBe(0.3);
    expect(migrate({ v: 3, values: { 'audio.ambience': 1 } })['audio.ambience']).toBe(1);
    expect(defaults()['audio.music']).toBe(0.8);
    expect(migrate({ v: 2, values: { 'audio.music': 1 } })['audio.music']).toBe(0.8);
    expect(migrate({ v: 2, values: { 'audio.music': 0.5 } })['audio.music']).toBe(0.5);
  });

  it('tutorial guide (wiz-war-3e3.4.2.9.3): the Star sage by default and after migrating version 1; saved per device; ?guide= for the page', () => {
    expect(createSettingsStore(memory()).get('gameplay.guide')).toBe('guide');
    const old = memory({ [STORAGE_KEY]: JSON.stringify({ v: 1, values: { 'graphics.table': 'walnut' } }) });
    const s = createSettingsStore(old);
    expect(s.get('gameplay.guide')).toBe('guide');
    // written back as the current version at once
    expect(JSON.parse(old.map.get(STORAGE_KEY)!)).toMatchObject({ v: SETTINGS_VERSION, values: { 'gameplay.guide': 'guide', 'graphics.table': 'walnut' } });
    s.set('gameplay.guide', 'guide-moon');
    expect(createSettingsStore(old).get('gameplay.guide')).toBe('guide-moon');
    expect(migrate({ v: 2, values: { 'gameplay.guide': 'nobody' } })['gameplay.guide']).toBe('guide');
    const page = createSettingsStore(old, '?guide=guide');
    expect(page.get('gameplay.guide')).toBe('guide');
    expect(page.saved('gameplay.guide')).toBe('guide-moon');
  });

  it('moves the old keys in once and removes them', () => {
    const st = memory({
      'wizwar.table': 'walnut',
      'wizwar.cards': 'scans',
      'wizwar.autoReplay': '1',
      'wizwar.reduceMotion': '1',
      'wizwar.lang': 'pseudo',
      'wizwar.telemetry': 'off',
      'wizwar.telemetry.sample': '0.5',
      'wizwar.fxVariant.fireball': 'b',
      'wizwar.camera': 'top',
    });
    const s = createSettingsStore(st);
    expect([s.get('graphics.table'), s.get('graphics.cardArt'), s.get('graphics.autoReplay'), s.get('accessibility.reduceMotion')]).toEqual(['walnut', 'scans', true, true]);
    expect([s.get('language.locale'), s.get('privacy.telemetry'), s.get('privacy.telemetrySample')]).toEqual(['pseudo', false, 0.5]);
    expect([...st.map.keys()].sort()).toEqual(['wizwar.camera', STORAGE_KEY]);
    expect(JSON.parse(st.map.get(STORAGE_KEY)!).v).toBe(SETTINGS_VERSION);
    // a later old key is not read again
    st.map.set('wizwar.table', 'inlay');
    expect(createSettingsStore(st).get('graphics.table')).toBe('walnut');
  });

  it('drops bad or unknown saved values', () => {
    const m = migrate({ v: 1, values: { 'graphics.quality': 'ultra', 'audio.music': 7, 'graphics.table': 'inlay', junk: 1 } });
    expect(m['graphics.quality']).toBe('auto');
    expect(m['audio.music']).toBe(1);
    expect(m['graphics.table']).toBe('inlay');
    expect('junk' in m).toBe(false);
    expect(migrate('nonsense')).toEqual(defaults());
  });

  it('URL parameters override for this page and are never saved', () => {
    expect(overridesFrom('?quality=low&focus=spotlight&table=inlay&cards=scans&lang=pseudo-rtl&focusWidth=6&focusCurve=x')).toEqual({
      'graphics.quality': 'low',
      'graphics.focus': 'spotlight',
      'graphics.table': 'inlay',
      'graphics.cardArt': 'scans',
      'language.locale': 'pseudo-rtl',
      'graphics.focusWidth': 6,
    });
    const st = memory();
    const s = createSettingsStore(st, '?quality=low&table=bogus');
    expect(s.get('graphics.quality')).toBe('low');
    expect(s.overridden('graphics.quality')).toBe(true);
    expect(s.saved('graphics.quality')).toBe('auto');
    expect(s.get('graphics.table')).toBe('oak');
    s.set('audio.music', 0.4);
    expect(JSON.parse(st.map.get(STORAGE_KEY)!).values['graphics.quality']).toBe('auto');
    // choosing in the menu replaces the override
    s.set('graphics.quality', 'high');
    expect([s.get('graphics.quality'), s.overridden('graphics.quality'), s.atLoad('graphics.quality')]).toEqual(['high', false, 'low']);
    expect(createSettingsStore(st).get('graphics.quality')).toBe('high');
  });

  it('resets one tab or all, and tells subscribers', () => {
    const s = createSettingsStore(memory());
    let calls = 0;
    s.subscribe(() => calls++);
    s.set('graphics.table', 'walnut');
    s.set('audio.voice', 0.2);
    s.set('graphics.quality', 'nope' as never);
    expect(calls).toBe(2);
    s.reset('graphics');
    expect([s.get('graphics.table'), s.get('audio.voice')]).toEqual(['oak', 0.2]);
    s.reset();
    expect(s.get('audio.voice')).toBe(1);
    expect(calls).toBe(4);
  });

  it('works without storage', () => {
    const s = createSettingsStore(null, '?cards=scans');
    expect(s.get('graphics.cardArt')).toBe('scans');
    s.set('graphics.autoReplay', true);
    expect(s.get('graphics.autoReplay')).toBe(true);
  });
});

describe('graphics settings (wiz-war-3e3.14.2)', () => {
  it('defaults keep today’s look, and settings saved before them get the defaults', () => {
    const d = defaults();
    expect([d['graphics.shadows'], d['graphics.effects'], d['graphics.particles'], d['graphics.tableProps'], d['graphics.fpsCap'], d['graphics.resolution']]).toEqual([
      true,
      'full',
      'normal',
      'normal',
      'unlimited',
      'auto',
    ]);
    expect([d['graphics.board3d'], d['graphics.cameraView'], d['graphics.cameraShake'], d['graphics.lookSensitivity'], d['graphics.invertLook']]).toEqual([true, 'last', true, 1, false]);
    const v1 = migrate({ v: 1, values: { 'graphics.table': 'inlay' } });
    expect([v1['graphics.table'], v1['graphics.fpsCap'], v1['graphics.board3d']]).toEqual(['inlay', 'unlimited', true]);
  });

  it('checks values: unknown choices fall back, sensitivity is clamped', () => {
    const m = migrate({ v: 1, values: { 'graphics.fpsCap': '144', 'graphics.lookSensitivity': 9, 'graphics.resolution': '1.5', 'graphics.cameraView': 'first' } });
    expect([m['graphics.fpsCap'], m['graphics.lookSensitivity'], m['graphics.resolution'], m['graphics.cameraView']]).toEqual(['unlimited', 3, '1.5', 'first']);
  });

  it('table props set the artifact pile budget', () => {
    expect([propsBudget('off'), propsBudget('low'), propsBudget('normal'), propsBudget('high')]).toEqual([0, 24, undefined, Math.round(PILE_BUDGET * 1.6)]);
    expect(artifactPlacement({ width: 18, height: 18 } as never, [], 'seed', { budget: 0 })).toHaveLength(0);
  });
});

describe('audio settings (wiz-war-3e3.14.3)', () => {
  it('defaults: quiet when hidden, ambience and the tutorial voice on, captions always', () => {
    const d = defaults();
    expect([d['audio.muteHidden'], d['audio.ambienceOn'], d['audio.tutorialVoice'], d['audio.captions']]).toEqual([true, true, true, 'always']);
    expect(migrate({ v: 1, values: { 'audio.captions': 'never' } })['audio.captions']).toBe('always');
  });

  it('the mixer reads the flags through its settings source', () => {
    const s = createSettingsStore(memory());
    setSettingsSource({ get: (k) => s.get(k as never), subscribe: s.subscribe });
    expect([audioFlag('muteHidden'), audioFlag('ambienceOn')]).toEqual([true, true]);
    s.set('audio.ambienceOn', false);
    s.set('audio.muteHidden', false);
    expect([audioFlag('muteHidden'), audioFlag('ambienceOn')]).toEqual([false, false]);
    setSettingsSource(null);
    expect(audioFlag('tutorialVoice')).toBe(true);
  });
});
