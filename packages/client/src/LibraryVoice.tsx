// The Library's Tutorial voice detail (wiz-war-nzy.11): the guide speaking a line (talk clip and lip sync from the
// line's viseme keyframes), its caption in a speech bubble with the spoken word marked, the waveform and spectrum,
// and the voice's credits. Stacks vertically, preview first, so it fits a phone's detail pane.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loading } from './ui';
import { SoundPreview } from './audio/viz/SoundPreview';
import { onFrame } from './audio/viz/ticker';
import { loadVisemes, visemeAt, type VisemeKey } from './audio/voiceLines';
import type { Viseme } from './guide';
import { formatNumber, hasKey, t } from './i18n';
import './libraryText';
import { useReducedMotion } from './ui/motion';
import { webglAvailable } from './viewMode';
import { VOICE_TABLE, voiceRows, wordAt, type VoiceRow } from './voiceLibrary';

const GuideWizard = lazy(() => import('./GuideWizard'));

export const fmtDuration = (s: number) => t('library.voice.duration', { s: formatNumber(Math.round(s * 10) / 10) });
export const guideName = (g: string) => (hasKey(`library.voice.guideName.${g}`) ? t(`library.voice.guideName.${g}`) : g);

/** A line's status for the list: its duration, or why it has captions only. */
export function voiceStatusText(r: VoiceRow): string {
  if (r.entry) return fmtDuration(r.entry.duration);
  return t(r.status === 'stale' ? 'library.voice.stale' : 'library.voice.captionsOnly');
}

export function VoicePreview({ lineKey, locale, guide }: { lineKey: string; locale: string; guide: string }) {
  const row = useMemo(() => voiceRows(locale, guide).find((r) => r.key === lineKey) ?? null, [lineKey, locale, guide]);
  const reduced = useReducedMotion();
  const [keys, setKeys] = useState<VisemeKey[]>([]);
  const [position, setPosition] = useState<(() => number | null) | null>(null);
  // the mouth shape and spoken word change every frame: kept out of React state (a re-render per frame), the guide
  // reads the shape inside its canvas frame loop and the stage's data-viseme and the marked word are set on the DOM
  const viseme = useRef<Viseme>('rest');
  const mouth = useCallback(() => viseme.current, []);
  const stage = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLParagraphElement>(null);
  const entry = row?.entry ?? null;

  useEffect(() => {
    setKeys([]);
    if (!entry) return;
    let live = true;
    void loadVisemes(entry).then((k) => live && setKeys(k));
    return () => {
      live = false;
    };
  }, [entry]);

  // SoundPreview reports the playhead; wrap the getter so React stores the function itself
  const onPlayback = useCallback((p: (() => number | null) | null) => setPosition(() => p), []);

  // lip sync and the spoken word, on the visualisers' shared frame loop (a slow timer with reduced motion, where the
  // guide holds a still pose and the mouth stays at rest)
  useEffect(() => {
    let word = -2;
    const show = (v: Viseme, w: number) => {
      viseme.current = v;
      stage.current?.setAttribute('data-viseme', v);
      if (w === word) return;
      word = w;
      bubble.current?.querySelectorAll('span').forEach((s, i) => s.classList.toggle('on', i === w));
    };
    if (!position || !row) return show('rest', -1);
    const tick = () => {
      const at = position();
      show(reduced ? 'rest' : visemeAt(keys, at), wordAt(row.caption, keys, at));
    };
    tick();
    if (reduced) {
      const timer = setInterval(tick, 250);
      return () => clearInterval(timer);
    }
    return onFrame(tick);
  }, [position, keys, reduced, row]);

  if (!row) return <p className="muted small">{t('library.nothing')}</p>;
  const talking = !!position;
  const words = row.caption.split(/\s+/).filter(Boolean);
  const credits = VOICE_TABLE.guides?.[guide];
  const ref = credits?.reference;
  return (
    <div className="library-voice">
      <div
        className="library-stage library-voice-stage"
        role="img"
        aria-label={t('library.voice.stageLabel', { name: guideName(guide) })}
        ref={stage}
        data-viseme="rest"
        data-talking={talking ? '' : undefined}
      >
        {webglAvailable() ? (
          <Suspense fallback={<Loading label={t('library.loading3d')} />}>
            <GuideWizard clip={talking && !reduced ? 'talk' : 'idle'} mouth={mouth} still={reduced} />
          </Suspense>
        ) : (
          <p className="muted small">{t('library.noWebgl')}</p>
        )}
      </div>
      <p ref={bubble} className="library-voice-bubble" lang={locale === 'pseudo' || locale === 'pseudo-rtl' ? undefined : locale}>
        {words.map((w, i) => (
          <span key={i}>{w} </span>
        ))}
      </p>
      {entry ? (
        <SoundPreview key={`${locale}/${guide}/${row.key}`} id={`voice:${entry.hash}`} label={row.caption} voice={entry.files} onPlayback={onPlayback} />
      ) : (
        <p className="muted small">{voiceStatusText(row)}</p>
      )}
      {credits && (
        <>
          <h3>{t('library.voice.credits')}</h3>
          <dl className="library-voice-credits small">
            <dt>{t('library.voice.voice')}</dt>
            <dd data-i18n-skip>{credits.voice}</dd>
            <dt>{t('library.voice.model')}</dt>
            <dd data-i18n-skip>{credits.source}</dd>
            <dt>{t('library.voice.settings')}</dt>
            <dd data-i18n-skip>
              {Object.entries(credits.settings)
                .map(([k, v]) => `${k} ${v}`)
                .join(', ')}
            </dd>
            {ref && (
              <>
                {/* names, titles and chapters are data, the same in every language */}
                <dt>{t('library.voice.reader')}</dt>
                <dd data-i18n-skip>{ref.reader}</dd>
                <dt>{t('library.voice.book')}</dt>
                <dd data-i18n-skip>{ref.work}</dd>
                <dt>{t('library.voice.chapter')}</dt>
                <dd data-i18n-skip>{ref.chapter}</dd>
                <dt>{t('library.voice.excerpt')}</dt>
                <dd>
                  {t('library.voice.excerptText', { start: formatNumber(ref.start), end: formatNumber(ref.end) })}{' '}
                  <a href={ref.url} target="_blank" rel="noreferrer">
                    {t('library.voice.source')}
                  </a>
                </dd>
                <dt>{t('library.voice.licence')}</dt>
                <dd data-i18n-skip>{ref.licence}</dd>
              </>
            )}
          </dl>
        </>
      )}
    </div>
  );
}
