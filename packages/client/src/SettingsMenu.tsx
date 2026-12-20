// The settings menu (wiz-war-3e3.14.1, specs/007-ui-redesign): a dialog with a tab per area over the settings store
// (settings.ts). Only settings the game really uses get controls (graphics, audio, gameplay, accessibility, controls
// and privacy: wiz-war-3e3.14.2-.4).
import { openReport } from './diagnostics';
import { replayTour } from './menuTourState';
import { createPortal } from 'react-dom';
import { lazy, Suspense, useEffect, useId, useState, type ReactNode } from 'react';
import { audioDebug, audioReady, play } from './audio';
import { bindable, conflicts, KEY_ACTIONS, keymap, keyName, RESERVED_KEYS, rebind, type KeyAction } from './keymap';
import { clearLocalData, forgetGuest } from './net';
import { formatList, formatNumber, languages, lang, registerMessages, setLocale, t } from './i18n';
import enSettings from '../../../data/locales/en.settings.json';
import {
  ANIM_SPEEDS,
  AUDIO_BUSES,
  LEFT_DRAG,
  SR_VERBOSITY,
  TAP_TOLERANCES,
  TEAM_PALETTES,
  TEAM_PATTERNS,
  TEXT_SIZES,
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
import { Button, Dialog, Loading, Tabs } from './ui';
import './settingsMenu.css';

// Settings → Offline play (specs/017-offline-play): its own chunk
const OfflineRows = lazy(() => import('./offline/OfflineSettings'));

// the menu's text comes with its chunk (off the first screen)
registerMessages(enSettings);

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
  void audioReady().then(() => play(bus === 'music' || bus === 'ambience' ? 'turn-start' : 'ui-click-1', bus === 'master' ? undefined : { bus }));
}

/** `?audiodebug=1` (wiz-war-ki2u): a phone-sized panel pinned to the top of the screen, one line per item, with a Copy
 * button: the context, each bus gain, the last slider values the engine got, and each streamed source. */
function debugLines(): string[] {
  const d = audioDebug();
  if (!('gains' in d) || !d.gains) return [JSON.stringify(d)];
  const r = (n: number) => Math.round(n * 100) / 100;
  const out = [`ctx ${d.state} ${d.rate}Hz mutedAll=${d.mutedAll}`];
  for (const [b, g] of Object.entries(d.gains)) out.push(`${b}: gain ${r(g)} / slider ${d.settings ? r(d.settings[b as keyof typeof d.settings]) : '-'}`);
  if (!d.sources.length) out.push('no streamed sources');
  for (const s of d.sources) out.push(`${s.kind} ${s.id}.${s.format} ctx#${s.ctx} ${s.connected ? 'routed' : 'NOT ROUTED'} ${s.paused ? 'paused' : 'playing'} t=${s.t} level=${s.level}`);
  out.push(navigator.userAgent);
  return out;
}

function AudioDebug() {
  const on = typeof location !== 'undefined' && new URLSearchParams(location.search).has('audiodebug');
  const [, tick] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [on]);
  if (!on) return null;
  const lines = debugLines();
  return createPortal(
    <div className="audio-debug">
      <Button size="sm" onClick={() => void navigator.clipboard?.writeText(lines.join('\n')).then(() => setCopied(true))}>
        {t(copied ? 'settings.audio.debugCopied' : 'settings.audio.debugCopy')}
      </Button>
      {lines.map((l, i) => (
        <div key={i}>{l}</div>
      ))}
    </div>,
    document.body,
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

function tabContent(tab: SettingsTab, s: ReturnType<typeof useSettings>, onClose: () => void): ReactNode {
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
          <AudioDebug />
          <Check k="audio.ambienceOn" label={t('settings.audio.ambienceOn')} note={note('settings.audio.ambienceOnNote')} />
          <Check k="audio.muteHidden" label={t('settings.audio.muteHidden')} />
          <h3 className="settings-heading">{t('settings.audio.voiceHeading')}</h3>
          <Check k="audio.tutorialVoice" label={t('settings.audio.tutorialVoice')} />
          <Select k="audio.captions" label={t('settings.audio.captions')} options={CAPTION_MODES} />
        </>
      );
    case 'gameplay':
      return <GameplayRows onClose={onClose} />;
    case 'accessibility':
      return (
        <>
          <Check k="accessibility.reduceMotion" label={t('settings.accessibility.reduceMotion')} />
          <Check k="accessibility.highContrast" label={t('settings.accessibility.highContrast')} />
          <Check k="accessibility.keepBubble" label={t('settings.accessibility.keepBubble')} />
          <Select k="accessibility.textSize" label={t('settings.accessibility.textSize')} options={TEXT_SIZES} />
          <Select k="accessibility.teamColours" label={t('settings.accessibility.teamColours')} options={TEAM_PALETTES} note={note('settings.accessibility.teamColoursNote')} />
          <Select k="accessibility.teamPatterns" label={t('settings.accessibility.teamPatterns')} options={TEAM_PATTERNS} note={note('settings.accessibility.teamPatternsNote')} />
          <Select k="accessibility.srVerbosity" label={t('settings.accessibility.srVerbosity')} options={SR_VERBOSITY} note={note('settings.accessibility.srVerbosityNote')} />
        </>
      );
    case 'controls':
      return <ControlsRows />;
    case 'language':
      return <LanguagePicker />;
    case 'offline':
      return (
        <Suspense fallback={<Loading variant="inline" />}>
          <OfflineRows />
        </Suspense>
      );
    case 'privacy':
      return (
        <>
          <Check k="privacy.telemetry" label={t('settings.privacy.telemetry')} note={note('settings.privacy.telemetryNote')} />
          <Check k="privacy.analytics" label={t('settings.privacy.analytics')} note={note('settings.privacy.analyticsNote')} />
          <button className="report-link" onClick={() => openReport()}>
            {t('report.open')}
          </button>
          <ConfirmAction label={t('settings.privacy.resetGuest')} body={t('settings.privacy.resetGuestConfirm')} onConfirm={() => (forgetGuest(), location.reload())} />
          <ConfirmAction label={t('settings.privacy.clearData')} body={t('settings.privacy.clearDataConfirm')} onConfirm={() => (clearLocalData(), location.reload())} />
        </>
      );
    default:
      return note('settings.later');
  }
}

/** Settings → Gameplay (wiz-war-3e3.14.4); kept apart from the guide picker's rows. */
function GameplayRows({ onClose }: { onClose: () => void }) {
  const debugOn = useSettings().get('gameplay.debugBoard');
  return (
    <>
      <Select k="gameplay.guide" label={t('settings.gameplay.guide')} options={GUIDES} note={note('settings.gameplay.guideNote')} />
      <Check k="gameplay.confirmEnd" label={t('settings.gameplay.confirmEnd')} />
      <Check k="gameplay.confirmCast" label={t('settings.gameplay.confirmCast')} />
      <Check k="gameplay.showMoves" label={t('settings.gameplay.showMoves')} />
      <Check k="gameplay.hints" label={t('settings.gameplay.hints')} />
      <Select k="gameplay.animSpeed" label={t('settings.gameplay.animSpeed')} options={ANIM_SPEEDS} note={note('settings.gameplay.animSpeedNote')} />
      <Check k="gameplay.timerWarnings" label={t('settings.gameplay.timerWarnings')} />
      {/* developers and testers only: listed while it is on (?debug, or saved on) */}
      {debugOn && <Check k="gameplay.debugBoard" label={t('settings.gameplay.debugBoard')} />}
      <div className="settings-row">
        <Button
          size="sm"
          className="replay-tour"
          aria-describedby="replay-tour-note"
          onClick={() => {
            onClose();
            replayTour();
          }}
        >
          {t('settings.gameplay.replayTour')}
        </Button>
        <p id="replay-tour-note" className="muted small">
          {t('settings.gameplay.replayTourNote')}
        </p>
      </div>
    </>
  );
}

/** A button that asks before it does something that can't be undone. */
function ConfirmAction({ label, body, onConfirm }: { label: string; body: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="settings-row">
      {asking ? (
        <div className="settings-confirm" role="group" aria-label={label}>
          <p role="alert">{body}</p>
          <Button size="sm" className="danger settings-confirm-ok" onClick={onConfirm}>
            {t('common.confirm')}
          </Button>
          <Button size="sm" autoFocus onClick={() => setAsking(false)}>
            {t('common.cancel')}
          </Button>
        </div>
      ) : (
        <Button size="sm" onClick={() => setAsking(true)}>
          {label}
        </Button>
      )}
    </div>
  );
}

/** Settings → Controls: key bindings with rebinding and conflicts, then the pointer settings. */
function ControlsRows() {
  const s = useSettings();
  const changes = s.get('controls.keys');
  const map = keymap(changes);
  const clash = conflicts(map);
  const [capture, setCapture] = useState<{ action: KeyAction; slot: number } | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    if (!capture) return;
    // capture phase, before the game's and the menu's own keys (O, Escape closing the dialog)
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return setCapture(null);
      if (!bindable(e.key)) {
        if (RESERVED_KEYS.includes(e.key)) setRefused(e.key);
        return;
      }
      s.set('controls.keys', rebind(changes, capture.action, capture.slot, e.key));
      setRefused(null);
      setCapture(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capture, changes, s]);
  return (
    <>
      <h3 className="settings-heading">{t('settings.controls.keys')}</h3>
      {note('settings.controls.keysNote')}
      <table className="settings-keys">
        <tbody>
          {KEY_ACTIONS.map((a) => (
            <tr key={a} data-action={a}>
              <th scope="row">{t(`settings.key.${a}`)}</th>
              <td>
                {[0, 1].map((slot) => {
                  const k = map[a][slot];
                  const listening = capture?.action === a && capture.slot === slot;
                  if (!k && slot > map[a].length) return null;
                  return (
                    <button
                      key={slot}
                      className={`chip settings-keycap ${listening ? 'on' : ''}`}
                      aria-pressed={listening}
                      aria-label={t('settings.controls.rebind', { action: t(`settings.key.${a}`), shortcut: k ? keyName(k) : t('settings.controls.none') })}
                      onClick={() => (setRefused(null), setCapture(listening ? null : { action: a, slot }))}
                    >
                      {listening ? t('settings.controls.press') : k ? keyName(k) : '+'}
                    </button>
                  );
                })}
                {map[a].length > 1 && (
                  <button className="chip" aria-label={t('settings.controls.clear', { action: t(`settings.key.${a}`) })} onClick={() => s.set('controls.keys', rebind(changes, a, 1, null))}>
                    ×
                  </button>
                )}
                {clash[a] && (
                  <p className="settings-conflict small" role="status">
                    {t('settings.controls.conflict', { actions: formatList(clash[a]!.map((b) => t(`settings.key.${b}`))) })}
                  </p>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {refused && (
        <p className="small settings-conflict" role="alert">
          {t('settings.controls.reserved', { shortcut: keyName(refused) })}
        </p>
      )}
      <div className="settings-row">
        <Button size="sm" onClick={() => s.set('controls.keys', {})}>
          {t('settings.controls.resetKeys')}
        </Button>
      </div>
      <h3 className="settings-heading">{t('settings.controls.pointer')}</h3>
      <Select k="controls.tapTolerance" label={t('settings.controls.tapTolerance')} options={TAP_TOLERANCES} note={note('settings.controls.tapToleranceNote')} />
      <Range k="controls.dragSpeed" label={t('settings.controls.dragSpeed')} min={0.5} max={2} step={0.25} format={times} />
      <Select k="controls.leftDrag" label={t('settings.controls.leftDrag')} options={LEFT_DRAG} />
    </>
  );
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
          <Button
            size="sm"
            className="credits-link"
            onClick={() => {
              onClose();
              // App.tsx follows the URL to About & Credits (wiz-war-d05)
              history.pushState(null, '', '/credits');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
          >
            {t('app.credits')}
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
          items={SETTINGS_TABS.map((id) => ({ id, label: t(`settings.tab.${id}`), content: tabContent(id, s, onClose) }))}
        />
      </div>
    </Dialog>
  );
}
