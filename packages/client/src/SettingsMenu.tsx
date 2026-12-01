// The settings menu (wiz-war-3e3.14.1, specs/007-ui-redesign): a dialog with a tab per area over the settings store
// (settings.ts). Only settings the game already has get controls; the rest arrive with their tasks (3e3.14.2-.4).
import { useEffect, useId, useState, type ReactNode } from 'react';
import { languages, lang, setLocale, t } from './i18n';
import { AUDIO_BUSES, CARD_ARTS, FOCUS_SETTINGS, QUALITIES, SETTINGS_TABS, TABLE_WOOD_SETTINGS, useSettings, type SettingKey, type SettingsTab, type SettingValue } from './settings';
import { Button, Dialog, Tabs } from './ui';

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
      <label className="settings-check">
        <input type="checkbox" checked={muted} onChange={(e) => s.set(`audio.${bus}Muted`, e.target.checked)} />
        {t('settings.audio.mute', { bus: t(`settings.audio.${bus}`) })}
      </label>
    </div>
  );
}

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
          <Select k="graphics.table" label={t('settings.graphics.table')} options={TABLE_WOOD_SETTINGS} note={note('settings.graphics.tableNote')} />
          <Select k="graphics.cardArt" label={t('settings.graphics.cardArt')} options={CARD_ARTS} />
          <Check k="graphics.autoReplay" label={t('camera.autoReplay')} />
        </>
      );
    }
    case 'audio':
      return (
        <>
          {note('settings.audio.soon')}
          {AUDIO_BUSES.map((b) => (
            <Volume key={b} bus={b} />
          ))}
        </>
      );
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

/** The settings button (main menu and in game) and the O key that opens it. */
export function SettingsButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || (el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)))) return;
      if (e.key === 'o' || e.key === 'O') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <button className={`chip settings-link ${open ? 'on' : ''}`} aria-haspopup="dialog" title={t('settings.key')} onClick={() => setOpen(true)}>
        {t('settings.open')}
      </button>
      <SettingsMenu open={open} onClose={() => setOpen(false)} />
    </>
  );
}
