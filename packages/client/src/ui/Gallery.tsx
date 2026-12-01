// The living style page (specs/007-ui-redesign FR-010): every token and shared component, at several sizes, in the
// current language. Open with ?ui=gallery (add &lang=pseudo or &lang=pseudo-rtl). Not linked from the game.
import { useState, type CSSProperties } from 'react';
import { artFor, artUrl } from '@wizwar/engine';
import { t } from '../i18n';
import { Button, Dialog, FloatingPanel, FloatingPanelGroup, IconButton, Panel, PortraitStrip, Tabs, Title, Toast, ToastRegion, Tooltip } from '.';
import { setReduceMotion, useReducedMotion } from './motion';
import { audioReady, play } from '../audio';
import { BUSES } from '../audio/audioSettings';
import { SOUNDS, variantsOf } from '../sfx';
import './gallery.css';

const COLOURS = ['ink', 'ink-muted', 'ink-heading', 'parchment', 'parchment-2', 'gold', 'gold-light', 'gold-dark', 'emerald', 'emerald-dark', 'emerald-light', 'on-gem', 'danger', 'focus'];
const TYPE = ['xs', 'sm', 'md', 'lg', 'xl', '2xl'];
const SPACE = [1, 2, 3, 4, 5, 6, 7, 8];
const MOTION = ['instant', 'fast', 'panel', 'toast', 'screen'];
const PANEL_SIZES: [number, number][] = [
  [140, 90],
  [260, 170],
  [420, 240],
];

const BOARDS = ['blue-A', 'green-A']
  .map((id) => artFor('board', id))
  .map((a) => (a?.image ? `url('${artUrl(a.image, a)}')` : 'none'))
  .join(', ');

function Section({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <section className="ui-gallery-section" aria-labelledby={`g-${id}`}>
      <h2 id={`g-${id}`} className="ui-heading">
        {t(`ui.gallery.${id}`)}
      </h2>
      {children}
    </section>
  );
}

export default function Gallery() {
  const [dialog, setDialog] = useState(false);
  const [tab, setTab] = useState('spells');
  const [toasts, setToasts] = useState<number[]>([]);
  const [pressed, setPressed] = useState(false);
  const reduced = useReducedMotion();
  const wizards = [
    { id: 'a', name: 'Mordrax', life: 15, colour: 'var(--ui-emerald)', active: true },
    { id: 'b', name: 'Zephyria', life: 9, colour: 'var(--ui-danger)' },
    { id: 'c', name: 'Grimbald', life: 3, colour: 'var(--ui-focus)' },
    { id: 'd', name: 'Ostara', life: 0, colour: 'var(--ui-gold-dark)', out: true },
  ];
  const tabs = ['spells', 'items', 'energy'].map((id) => ({ id, label: t(`ui.gallery.tab.${id}`), content: <p>{t('ui.gallery.sample.long')}</p> }));
  return (
    <main className="ui-root ui-gallery">
      <header className="ui-gallery-head">
        <Title />
        <p>{t('ui.gallery.intro')}</p>
        <nav aria-label={t('ui.gallery.languages')} className="ui-gallery-row">
          {['en', 'pseudo', 'pseudo-rtl'].map((tag) => (
            <a key={tag} href={`?ui=gallery&lang=${tag}`}>
              {t(`ui.gallery.lang.${tag}`)}
            </a>
          ))}
          <label>
            <input type="checkbox" checked={reduced} onChange={(e) => setReduceMotion(e.target.checked)} /> {t('ui.gallery.reduceMotion')}
          </label>
        </nav>
      </header>

      <Section id="tokens">
        <ul className="ui-gallery-swatches">
          {COLOURS.map((c) => (
            <li key={c}>
              <span className="ui-gallery-swatch" style={{ background: `var(--ui-${c})` }} aria-hidden="true" />
              <code>{`--ui-${c}`}</code>
            </li>
          ))}
        </ul>
        {TYPE.map((s) => (
          <p key={s} style={{ fontSize: `var(--ui-text-${s})`, margin: 0 }}>
            <code>{`--ui-text-${s}`}</code> {t('ui.gallery.sample.body')}
          </p>
        ))}
        <p className="ui-display" style={{ fontSize: 'var(--ui-text-2xl)' }}>
          {t('ui.gallery.sample.display')}
        </p>
        <h3 className="ui-heading">{t('ui.gallery.sample.heading')}</h3>
        <div className="ui-gallery-row">
          {SPACE.map((n) => (
            <span key={n} className="ui-gallery-spacer">
              <span className="ui-gallery-space" style={{ inlineSize: `var(--ui-space-${n})` }} aria-hidden="true" />
              <code>{n}</code>
            </span>
          ))}
        </div>
        <ul className="ui-gallery-row">
          {MOTION.map((m) => (
            <li key={m}>
              <code>{`--ui-dur-${m}`}</code>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="title">
        <Title level={2} />
      </Section>

      <Section id="panels">
        <div className="ui-gallery-row ui-gallery-panels">
          {PANEL_SIZES.map(([w, h], i) => (
            <Panel key={w} clasp={i > 0} style={{ inlineSize: w, minBlockSize: h }}>
              {t('ui.gallery.sample.panel', { w, h })}
            </Panel>
          ))}
          <Panel clasp style={{ inlineSize: 300 }}>
            <h3 className="ui-heading">{t('ui.gallery.sample.heading')}</h3>
            <p>{t('ui.gallery.sample.long')}</p>
          </Panel>
        </div>
      </Section>

      <Section id="buttons">
        {(['sm', 'md', 'lg'] as const).map((size) => (
          <div key={size} className="ui-gallery-row ui-gallery-buttons">
            <Button size={size}>{t('ui.gallery.sample.play')}</Button>
            <Button size={size} preview="hover">
              {t('ui.gallery.state.hover')}
            </Button>
            <Button size={size} preview="pressed">
              {t('ui.gallery.state.pressed')}
            </Button>
            <Button size={size} disabled>
              {t('ui.gallery.state.disabled')}
            </Button>
            <Button size={size} busy>
              {t('ui.gallery.state.busy')}
            </Button>
            <Button size={size} pressed={pressed} onClick={() => setPressed(!pressed)}>
              {t('ui.gallery.state.toggle')}
            </Button>
          </div>
        ))}
        <div className="ui-gallery-row ui-gallery-buttons">
          <Button>{t('ui.gallery.sample.long')}</Button>
        </div>
      </Section>

      <Section id="iconButtons">
        <div className="ui-gallery-row">
          <IconButton label={t('ui.gallery.icon.settings')} icon="⚙" />
          <IconButton label={t('ui.gallery.icon.camera')} icon="◎" size="lg" />
          <IconButton label={t('ui.gallery.icon.pin')} icon="★" pressed />
          <IconButton label={t('ui.gallery.icon.disabled')} icon="✕" disabled />
          <Tooltip text={t('ui.gallery.sample.tooltip')}>
            <Button size="sm">{t('ui.gallery.tooltip')}</Button>
          </Tooltip>
        </div>
      </Section>

      <Section id="tabs">
        <div style={{ maxInlineSize: 520 }}>
          <Tabs label={t('ui.gallery.tabs')} items={tabs} selected={tab} onSelect={setTab} />
        </div>
      </Section>

      <Section id="floating">
        {/* the real board under the floating panels: their glass frames must read over it */}
        <div className="ui-gallery-board" style={{ '--ui-floating-top': 'var(--ui-space-8)', backgroundImage: BOARDS } as CSSProperties}>
          <FloatingPanelGroup storageKey="gallery">
            <FloatingPanel id="gallery-wizards" title={t('ui.gallery.panel.wizards')} edge="start">
              <PortraitStrip label={t('ui.gallery.panel.wizards')} wizards={wizards} size="sm" orientation="horizontal" />
            </FloatingPanel>
            <FloatingPanel id="gallery-chronicle" title={t('ui.gallery.panel.chronicle')} edge="end">
              <h3 className="ui-heading">{t('ui.gallery.panel.chronicle')}</h3>
              <p>{t('ui.gallery.sample.long')}</p>
            </FloatingPanel>
            <FloatingPanel id="gallery-camera" title={t('ui.gallery.panel.camera')} edge="end" top="var(--ui-floating-low)">
              <p>{t('ui.gallery.sample.body')}</p>
            </FloatingPanel>
          </FloatingPanelGroup>
        </div>
      </Section>

      <Section id="dialog">
        <Button onClick={() => setDialog(true)}>{t('ui.gallery.dialog.open')}</Button>
        <Dialog
          open={dialog}
          onClose={() => setDialog(false)}
          title={t('ui.gallery.dialog.title')}
          actions={
            <>
              <Button size="sm" onClick={() => setDialog(false)}>
                {t('ui.gallery.dialog.cancel')}
              </Button>
              <Button size="sm" onClick={() => setDialog(false)}>
                {t('ui.gallery.dialog.ok')}
              </Button>
            </>
          }
        >
          <p>{t('ui.gallery.sample.long')}</p>
        </Dialog>
      </Section>

      <Section id="toasts">
        <div className="ui-gallery-row">
          <Button onClick={() => setToasts((x) => [...x, Date.now()])}>{t('ui.gallery.toast.show')}</Button>
        </div>
        <ToastRegion inline>
          <Toast>{t('ui.gallery.toast.info')}</Toast>
          <Toast tone="error" onDismiss={() => {}}>
            {t('ui.gallery.toast.error')}
          </Toast>
        </ToastRegion>
        <ToastRegion>
          {toasts.map((id) => (
            <Toast key={id} timeout={4000} onDismiss={() => setToasts((x) => x.filter((y) => y !== id))}>
              {t('ui.gallery.toast.info')}
            </Toast>
          ))}
        </ToastRegion>
      </Section>

      <Section id="portraits">
        <div className="ui-gallery-row">
          {(['sm', 'md', 'lg'] as const).map((s) => (
            <PortraitStrip key={s} label={t('ui.gallery.panel.wizards')} wizards={wizards} size={s} onSelect={() => {}} />
          ))}
        </div>
      </Section>

      <Section id="sounds">
        <p>{t('ui.gallery.sounds.note')}</p>
        {[...new Set(SOUNDS.map((x) => x.group))].map((g) => (
          <div key={g}>
            <h3 className="ui-heading">{t(`library.soundGroup.${g}`)}</h3>
            <div className="ui-gallery-row ui-gallery-buttons">
              {SOUNDS.filter((x) => x.group === g).flatMap((x) =>
                variantsOf(x.id).map((id, i, all) => (
                  <button key={id} type="button" className="ui-gallery-sound" onClick={() => void audioReady().then(() => play(id))}>
                    ▶ {all.length > 1 ? t('ui.gallery.sounds.variation', { name: t(`library.sound.${x.id}`), n: i + 1 }) : t(`library.sound.${x.id}`)}
                  </button>
                )),
              )}
            </div>
          </div>
        ))}
      </Section>

      {import.meta.env.DEV && (
        <Section id="audio">
          <p>{t('ui.gallery.audio.note')}</p>
          <div className="ui-gallery-row ui-gallery-buttons">
            {BUSES.filter((b) => b !== 'master').map((bus) => (
              <Button key={bus} size="sm" onClick={() => void play(bus === 'music' || bus === 'ambience' ? 'placeholder-low' : 'placeholder-blip', { bus })}>
                {t('ui.gallery.audio.play', { bus })}
              </Button>
            ))}
          </div>
        </Section>
      )}
    </main>
  );
}
