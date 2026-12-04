// The settings menu (wiz-war-3e3.14.1, specs/007-ui-redesign): a dialog with a tab per area over the settings store
// (settings.ts). Only settings the game already has get controls; the rest arrive with their tasks (3e3.14.2-.4).
import { useId, useState, type ReactNode } from 'react';
import { audioReady, play } from './audio';
import { formatNumber, languages, lang, setLocale, t } from './i18n';
import {
  AUDIO_BUSES,
  CAMERA_VIEWS,
  CAPTION_MODES,
  CARD_ARTS,
  DENSITIES,
  EFFECTS_DETAIL,
  FOCUS_SETTINGS,
  GUIDES,
  FPS_CAPS,
  PAINT_LOOKS,
  PROP_DENSITIES,
  QUALITIES,
  RESOLUTIONS,
  SETTINGS_TABS,
  TABLE_WOOD_SETTINGS,
  useSettings,
  type SettingKey,
  type SettingsTab,
  type SettingValue,
} from './settings';
import { Button, Dialog, Tabs } from './ui';
import './settingsMenu.css';

function Select<K extends SettingKey>({ k, label, options, note }: { k: K; label: string; options: readonly string[]; note?: ReactNode }) {
  const s = useSettings();
  const id = useId();
  return (
    <div className="settings-row">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={String(s.get(k))} onChange={(e) => s.set(k, e.target.value as SettingValue<K>)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {t(`settings.option.${k}.${o}`)}
          </option>
        ))}
      </select>
      {s.overridden(k) && <p className="muted small">{t('settings.overridden')}</p>}
      {note}
    </div>
  );
}

function Check({ k, label, note, disabled }: { k: SettingKey; label: string; note?: ReactNode; disabled?: boolean }) {
  const s = useSettings();
  return (
    <div className="settings-row">
      <label className="settings-check">
        <input type="checkbox" checked={!!s.get(k)} disabled={disabled} onChange={(e) => s.set(k, e.target.checked as never)} />
        {label}
      </label>
      {note}
    </div>
  );
}

/** A short sound on one bus (the first click also unlocks audio, so wait for the engine). */
function testSound(bus: (typeof AUDIO_BUSES)[number]) {
  void audioReady().then(() => play(bus === 'music' || bus === 'ambience' ? 'placeholder-low' : 'placeholder-blip', bus === 'master' ? undefined : { bus }));
}

function Volume({ bus }: { bus: (typeof AUDIO_BUSES)[number] }) {
  const s = useSettings();
  const id = useId();
  const v = s.get(`audio.${bus}`);
  const muted = s.get(`audio.${bus}Muted`);
  return (
    <div className="settings-row settings-volume">
      <label htmlFor={id}>{t(`settings.audio.${bus}`)}</label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={5}
        value={Math.round(v * 100)}
        disabled={muted}
        aria-valuetext={t('settings.audio.percent', { n: Math.round(v * 100) })}
        onChange={(e) => s.set(`audio.${bus}`, Number(e.target.value) / 100)}
      />
      <Button size="sm" className="settings-test" onClick={() => testSound(bus)}>
        {t('settings.audio.test', { bus: t(`settings.audio.${bus}`) })}
      </Button>
      <label className="settings-check">
        <input type="checkbox" checked={muted} onChange={(e) => s.set(`audio.${bus}Muted`, e.target.checked)} />
        {t('settings.audio.mute', { bus: t(`settings.audio.${bus}`) })}
      </label>
    </div>
  );
}

function Range({ k, label, min, max, step, format }: { k: SettingKey; label: string; min: number; max: number; step: number; format: (v: number) => string }) {
  const s = useSettings();
  const id = useId();
  const v = Number(s.get(k));
  return (
    <div className="settings-row settings-volume">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={v} aria-valuetext={format(v)} onChange={(e) => s.set(k, Number(e.target.value) as never)} />
      <span className="small" aria-hidden="true">
        {format(v)}
      </span>
    </div>
  );
}

const times = (v: number) => t('settings.times', { n: formatNumber(v) });

const note = (key: string) => <p className="muted small">{t(key)}</p>;

function tabContent(tab: SettingsTab, s: ReturnType<typeof useSettings>): ReactNode {
  switch (tab) {
    case 'graphics': {
      // fading to the page (vignette-layer, also the default) needs a see-through canvas, made only at load
      const layer = (f: string) => f === 'vignette-layer' || f === 'default';
      const needsReload = layer(s.get('graphics.focus')) !== layer(s.atLoad('graphics.focus'));
      return (
        <>
          <Select k="graphics.quality" label={t('settings.graphics.quality')} options={QUALITIES} />
          <Select k="graphics.focus" label={t('settings.graphics.focus')} options={FOCUS_SETTINGS} note={needsReload ? note('settings.appliesAfterReload') : undefined} />
          <Select k="graphics.paint" label={t('settings.graphics.paint')} options={PAINT_LOOKS} note={note('settings.graphics.paintNote')} />
          <Select k="graphics.table" label={t('settings.graphics.table')} options={TABLE_WOOD_SETTINGS} note={note('settings.graphics.tableNote')} />
          <Select k="graphics.cardArt" label={t('settings.graphics.cardArt')} options={CARD_ARTS} />
          <Check k="graphics.board3d" label={t('settings.graphics.board3d')} note={note('settings.graphics.board3dNote')} />
          <Check k="graphics.shadows" label={t('settings.graphics.shadows')} />
          <Select k="graphics.effects" label={t('settings.graphics.effects')} options={EFFECTS_DETAIL} />
          <Select k="graphics.particles" label={t('settings.graphics.particles')} options={DENSITIES} />
          <Select k="graphics.tableProps" label={t('settings.graphics.tableProps')} options={PROP_DENSITIES} />
          <Select k="graphics.fpsCap" label={t('settings.graphics.fpsCap')} options={FPS_CAPS} />
          <Select k="graphics.resolution" label={t('settings.graphics.resolution')} options={RESOLUTIONS} />
          <h3 className="settings-heading">{t('settings.graphics.camera')}</h3>
          <Select k="graphics.cameraView" label={t('settings.graphics.cameraView')} options={CAMERA_VIEWS} note={note('settings.graphics.cameraViewNote')} />
          <Check k="graphics.autoReplay" label={t('camera.autoReplay')} />
          <Check k="graphics.cameraShake" label={t('settings.graphics.cameraShake')} />
          <Range k="graphics.lookSensitivity" label={t('settings.graphics.lookSensitivity')} min={0.25} max={3} step={0.25} format={times} />
          <Check k="graphics.invertLook" label={t('settings.graphics.invertLook')} />
        </>
      );
    }
    case 'audio':
      return (
        <>
          {AUDIO_BUSES.map((b) => (
            <Volume key={b} bus={b} />
          ))}
          <Check k="audio.ambienceOn" label={t('settings.audio.ambienceOn')} note={note('settings.audio.ambienceOnNote')} />
          <Check k="audio.muteHidden" label={t('settings.audio.muteHidden')} />
          <h3 className="settings-heading">{t('settings.audio.voiceHeading')}</h3>
          <Check k="audio.tutorialVoice" label={t('settings.audio.tutorialVoice')} />
          <Select k="audio.captions" label={t('settings.audio.captions')} options={CAPTION_MODES} />
        </>
      );
    case 'gameplay':
      return <Select k="gameplay.guide" label={t('settings.gameplay.guide')} options={GUIDES} note={note('settings.gameplay.guideNote')} />;
    case 'accessibility':
      return <Check k="accessibility.reduceMotion" label={t('settings.accessibility.reduceMotion')} />;
    case 'language':
      return <LanguagePicker />;
    case 'privacy':
      return <Check k="privacy.telemetry" label={t('settings.privacy.telemetry')} note={note('settings.privacy.telemetryNote')} />;
    default:
      return note('settings.later');
  }
}

function LanguagePicker() {
  const id = useId();
  return (
    <div className="settings-row">
      <label htmlFor={id}>{t('lang.label')}</label>
      <select
        id={id}
        value={lang()}
        onChange={(e) => {
          // every screen (and cached card images) reads the language when it draws: reload into it
          setLocale(e.target.value);
          location.reload();
        }}
      >
        {languages().map((l) => (
          <option key={l.tag} value={l.tag}>
            {l.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function SettingsMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useSettings();
  const [tab, setTab] = useState<SettingsTab>('graphics');
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('settings.title')}
      actions={
        <>
          <Button size="sm" onClick={() => s.reset(tab)}>
            {t('settings.resetTab')}
          </Button>
          <Button size="sm" onClick={() => s.reset()}>
            {t('settings.resetAll')}
          </Button>
          <Button size="sm" onClick={onClose}>
            {t('common.close')}
          </Button>
        </>
      }
    >
      <div className="settings-menu">
        <Tabs
          label={t('settings.title')}
          selected={tab}
          onSelect={(id) => setTab(id as SettingsTab)}
          items={SETTINGS_TABS.map((id) => ({ id, label: t(`settings.tab.${id}`), content: tabContent(id, s) }))}
        />
      </div>
    </Dialog>
  );
}
