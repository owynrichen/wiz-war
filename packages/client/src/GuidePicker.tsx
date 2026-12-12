// Choosing your tutor (wiz-war-3e3.4.2.9.3): on the main menu's Tutorial sheet, the two guides side by side, each
// with an animated portrait and a hello to listen to (the welcome line in that guide's voice, lip-synced; captions
// only where the language isn't voiced). The choice is the `gameplay.guide` setting, also in Settings > Gameplay.
// Loaded lazily with the sheet (the portraits pull in three.js, the captions the tutorial text).
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { loadVisemes, voiceLine } from './audio/voiceLines';
import { useGuideVoice } from './guideVoice';
import { lang, t } from './i18n';
import { GUIDES, useSetting, type GuideId } from './settings';
import { Loading, Button } from './ui';
import { captionIn, spokenKeys } from './voiceLibrary';
import './guidePicker.css';

const GuideWizard = lazy(() => import('./GuideWizard'));
/** the line a guide says hello with: the basic tutorial's welcome */
export const HELLO = 'tutorial.basic.welcome.say';

export default function GuidePicker() {
  const [guide, setGuide] = useSetting('gameplay.guide');
  const [playing, setPlaying] = useState<{ guide: GuideId; cue: number } | null>(null);
  const name = useId();
  const params = spokenKeys().find((k) => k.key === HELLO)?.params ?? {};
  const caption = captionIn(lang(), HELLO, params);
  // each guide's hello lip sync fetched with the picker, so a press starts the mouth at once
  useEffect(() => {
    for (const g of GUIDES) {
      const entry = voiceLine(lang(), HELLO, caption, g);
      if (entry) void loadVisemes(entry);
    }
  }, [caption]);
  const voice = useGuideVoice(playing ? HELLO : null, caption, playing?.cue ?? 0, playing?.guide);
  // the hello ends by itself: back to idle
  const started = useRef(false);
  useEffect(() => {
    if (voice.talking) started.current = true;
    else if (started.current) {
      started.current = false;
      setPlaying(null);
    }
  }, [voice.talking]);
  return (
    <fieldset className="guide-picker" data-guide={guide}>
      <legend>{t('lobby.tutorial.guide.legend')}</legend>
      <div className="guide-picker-options">
        {GUIDES.map((g) => {
          const speaking = playing?.guide === g;
          const voiced = !!voiceLine(lang(), HELLO, caption, g);
          const label = t(`settings.option.gameplay.guide.${g}`);
          return (
            <div key={g} className="guide-option" data-guide={g} data-selected={guide === g ? '' : undefined} data-speaking={speaking ? '' : undefined}>
              <label className="guide-option-label">
                <div className="guide-option-portrait" data-viseme={speaking ? voice.viseme : 'rest'} data-line={speaking && voice.started ? 'playing' : undefined}>
                  <Suspense fallback={<Loading variant="inline" />}>
                    <GuideWizard model={g} clip={speaking && voice.talking ? 'talk' : 'idle'} viseme={speaking ? voice.viseme : 'rest'} cue={speaking ? playing.cue : 0} />
                  </Suspense>
                </div>
                <span className="guide-option-name">
                  <input type="radio" name={name} value={g} checked={guide === g} onChange={() => setGuide(g)} /> <strong>{label}</strong>
                </span>
                <span className="small">{t(`lobby.tutorial.guide.desc.${g}`)}</span>
              </label>
              <Button
                size="sm"
                className="guide-hello"
                aria-label={speaking ? t('lobby.tutorial.guide.stop') : t('lobby.tutorial.guide.helloLabel', { name: label })}
                aria-pressed={speaking}
                onClick={() => setPlaying(speaking ? null : { guide: g, cue: Date.now() })}
              >
                {t(speaking ? 'lobby.tutorial.guide.stop' : 'lobby.tutorial.guide.hello')}
              </Button>
              {speaking && (
                <p className="guide-option-say small" aria-live="polite" data-voiced={voiced ? '' : undefined}>
                  {caption}
                  {!voiced && <span className="muted"> {t('lobby.tutorial.guide.captionsOnly')}</span>}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
