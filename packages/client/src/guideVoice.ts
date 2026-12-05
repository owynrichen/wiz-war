// The guide's voice for a line (wiz-war-nzy.4, 3e3.4.2.9.3): shared by the tutorial overlay and the guide picker.
import { useEffect, useState } from 'react';
import { speak } from './audio';
import { DEFAULT_GUIDE, loadVisemes, visemeAt, voiceLine } from './audio/voiceLines';
import type { Viseme } from './guide';
import { lang } from './i18n';
import { useSetting } from './settings';
import { talkSeconds } from './tutorialVoice';

/**
 * Speaks a line when the current locale has a voice for it whose caption matches the text shown (audio/voiceLines.ts);
 * returns the mouth shape, whether the guide is talking, whether the line is being heard (`voiced`) and whether this
 * guide has a recording of it (`recorded`; the Audio setting "tutorial voice" off leaves captions and the talk clip). `guide` picks the voice set
 * (the tutor chosen in Settings, wiz-war-3e3.4.2.9.3). Otherwise no audio (never another language's): the
 * captions (the bubble) and the talk clip only.
 */
export function useGuideVoice(
  key: string | null,
  shown: string,
  cue: number,
  guide: string = DEFAULT_GUIDE,
): { viseme: Viseme; talking: boolean; voiced: boolean; recorded: boolean; started: boolean } {
  const [viseme, setViseme] = useState<Viseme>('rest');
  const [talking, setTalking] = useState(false);
  const [voiced, setVoiced] = useState(false);
  const [recorded, setRecorded] = useState(false);
  /** the line's mouth clock is running (its lip sync loaded): for tests to wait on */
  const [started, setStarted] = useState(false);
  const [voiceOn] = useSetting('audio.tutorialVoice');
  useEffect(() => {
    setVoiced(false);
    if (!key) return;
    let alive = true;
    let stop: (() => void) | null = null;
    let raf = 0;
    setTalking(true);
    const entry = voiceOn ? voiceLine(lang(), key, shown, guide) : null;
    // without a voice line: the talk clip for about as long as the bubble takes to read. With one, the line's own
    // clock ends it (a slow load must not end the hello before the mouth has moved; both loads settle on failure)
    let fallback: ReturnType<typeof setTimeout> | null = entry ? null : setTimeout(() => alive && setTalking(false), talkSeconds(shown) * 1000);
    setRecorded(!!entry);
    if (entry)
      void (async () => {
        const [keys, spoken] = await Promise.all([loadVisemes(entry), speak(entry.files)]);
        if (!alive) return spoken?.stop();
        // sound off (muted, automation): the mouth still moves to the line, on the wall clock
        const t0 = performance.now();
        const wall = () => (performance.now() - t0) / 1000;
        // a playing handle whose clock doesn't start (an audio context the browser holds suspended, automation)
        // hands the mouth to the wall clock too, so the lips always follow the line
        let stalled = false;
        const heard = spoken && {
          time: () => {
            const tm = spoken.time();
            if (!stalled && wall() > 0.4 && (tm === null || tm < 0.05)) stalled = true;
            // not started yet (null) is the start of the line, not its end
            return stalled ? wall() : (tm ?? 0);
          },
          duration: entry.duration,
          stop: () => spoken.stop(),
        };
        const line = heard ?? { time: wall, duration: entry.duration, stop: () => {} };
        setStarted(true);
        if (fallback) clearTimeout(fallback);
        fallback = null;
        stop = () => line.stop();
        if (spoken) setVoiced(true);
        const tickMouth = () => {
          const tm = line.time();
          setViseme(visemeAt(keys, tm));
          if (tm === null || tm >= line.duration) setTalking(false);
          else raf = requestAnimationFrame(tickMouth);
        };
        raf = requestAnimationFrame(tickMouth);
      })();
    return () => {
      alive = false;
      if (fallback) clearTimeout(fallback);
      cancelAnimationFrame(raf);
      stop?.();
      setViseme('rest');
      setTalking(false);
      setStarted(false);
    };
  }, [key, shown, cue, guide, voiceOn]);
  return { viseme, talking, voiced, recorded, started };
}
