// The main menu tour (wiz-war-hmf, specs/011-menu-tour): the chosen tutor (Settings > Gameplay "Tutorial guide")
// points at each part of the main menu in turn, with the tutorial's guide bubble, highlights and voice. Loaded lazily
// by the main menu (menuTourState.ts decides when); the 3D tutor loads lazily again, and a low-tier device gets a still
// portrait instead. Its lines are voiced only once approved (data/audio/voice-lines.json); until then captions only.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { assetUrl } from '@wizwar/engine/src/art.js';
import script from '../../../data/tutorial/menu-tour.json';
import enTutorial from '../../../data/locales/en.tutorial.json';
import { BubbleToggle, useBubbleCollapse } from './bubbleCollapse';
import { Highlights, type Ring } from './GuideHighlights';
import { guideClip, pointClip, type GuideClip } from './guide';
import { useGuideVoice } from './guideVoice';
import { registerMessages, t } from './i18n';
import { markTourSeen } from './menuTourState';
import { useSetting } from './settings';
import { count, deviceContext, uxEvent } from './telemetry';
import { Loading, Button, useReducedMotion } from './ui';
import { deviceSignals, lowPerfReasons } from './viewHint';
import { usePhone } from './usePhone';
import './tutorial.css';
import './menuTour.css';

registerMessages(enTutorial as Record<string, string>);

const GuideWizard = lazy(() => import('./GuideWizard'));

interface TourStep {
  id: string;
  title: string;
  say: string;
  clip: string;
  target?: string;
}
export const TOUR_STEPS = (script as { steps: TourStep[] }).steps;

/**
 * The menu control a step points at, by its data-tour name only (never by layout or class: the menu may become tabs
 * or an icon row, wiz-war-n7h); the first one shown.
 */
const targetOf = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)).find((el) => el.getClientRects().length) ?? null;

/** A still portrait instead of the 3D tutor: no WebGL, a struggling device, or ?deviceTier=low. */
function lowTier(): boolean {
  const tier = new URLSearchParams(location.search).get('deviceTier');
  if (tier) return tier === 'low';
  return lowPerfReasons(deviceSignals(String(deviceContext()['wizwar.device.class']) === 'phone')).length > 0;
}

export default function MenuTour({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [guide] = useSetting('gameplay.guide');
  const reduced = useReducedMotion();
  const phone = usePhone();
  const still = useMemo(lowTier, []);
  const step = TOUR_STEPS[index];
  const total = TOUR_STEPS.length;
  const last = index === total - 1;
  const said = t(step.say);
  const title = t(step.title);
  const { viseme, talking, voiced, recorded } = useGuideVoice(step.say, said, index, guide);
  const [captions] = useSetting('audio.captions');
  const { collapsed, fresh, toggle, engage } = useBubbleCollapse(`${index}`, said, talking, voiced);
  const bubbleRef = useRef<HTMLElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Ring[]>([]);
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null);
  const [top, setTop] = useState(false);

  useEffect(() => {
    markTourSeen();
    count('wizwar.client.menu_tour', 1, { 'wizwar.menu_tour.action': 'shown' });
    uxEvent('wizwar.ux.menuTour', { 'wizwar.menuTour.action': 'shown' });
  }, []);
  const close = useCallback(
    (action: 'skip' | 'done') => {
      count('wizwar.client.menu_tour', 1, { 'wizwar.menu_tour.action': action });
      uxEvent('wizwar.ux.menuTour', { 'wizwar.menuTour.action': action, 'wizwar.menuTour.step': TOUR_STEPS[index].id });
      onClose();
    },
    [index, onClose],
  );

  // the highlighted control in view, then measured (again on resize and scroll)
  useLayoutEffect(() => {
    const el = step.target ? targetOf(step.target) : null;
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    const measure = () => {
      const r = el?.getBoundingClientRect();
      const ring = r && r.width ? [{ x: r.left, y: r.top, w: r.width, h: r.height, kind: `menu:${step.target}` }] : [];
      setBoxes(ring);
      // the bubble keeps clear of the control: to the top when the control is low on a narrow screen
      const g = bubbleRef.current?.closest('.menu-tour')?.getBoundingClientRect();
      setTop(!!r && !!g && phone && r.bottom > innerHeight - g.height - 16);
      const s = slotRef.current?.getBoundingClientRect();
      setFrom(s && s.width ? { x: s.left + s.width / 2, y: s.top + s.height / 2 } : null);
    };
    measure();
    const later = setTimeout(measure, reduced ? 0 : 400);
    addEventListener('resize', measure);
    addEventListener('scroll', measure, true);
    return () => {
      clearTimeout(later);
      removeEventListener('resize', measure);
      removeEventListener('scroll', measure, true);
    };
  }, [step, phone, reduced, collapsed]);

  // each step's line is read out and the Next button focused (keyboard and screen readers follow along)
  useEffect(() => {
    bubbleRef.current?.querySelector<HTMLElement>('.menu-tour-next')?.focus({ preventScroll: true });
  }, [index]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close('skip');
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [close]);

  const speaking: GuideClip = step.clip === 'point' ? 'talk' : guideClip(step.clip);
  const clip: GuideClip = talking ? speaking : boxes.length && from ? pointClip(boxes[0].x + boxes[0].w / 2, from.x) : 'idle';
  const captionHidden = captions === 'unvoiced' && voiced;
  return (
    <>
      <Highlights boxes={boxes} sub={null} from={null} />
      <div
        className="guide menu-tour"
        data-place={top ? 'top' : 'home'}
        data-step={step.id}
        data-collapsed={collapsed ? '' : undefined}
        data-guide={guide}
        data-still={still ? '' : undefined}
        data-voiced={voiced ? '' : undefined}
        data-recorded={recorded ? '' : undefined}
        data-reduced-motion={reduced ? '' : undefined}
      >
        <div className="guide-portrait" ref={slotRef}>
          {still ? (
            <img className="menu-tour-still" src={assetUrl(`assets/ui/tutor-${guide}.webp`)} alt="" />
          ) : (
            <Suspense fallback={<Loading variant="inline" />}>
              <GuideWizard model={guide} clip={reduced ? 'idle' : clip} viseme={viseme} cue={index} still={reduced} />
            </Suspense>
          )}
          <BubbleToggle collapsed={collapsed} fresh={fresh} controls="menu-tour-dialog" onToggle={toggle} />
        </div>
        <section
          id="menu-tour-dialog"
          className="guide-bubble"
          ref={bubbleRef}
          hidden={collapsed}
          onPointerDown={engage}
          role="dialog"
          aria-modal="false"
          aria-labelledby="menu-tour-title"
          aria-describedby="menu-tour-say"
        >
          <p className="guide-progress small muted">{t('tutorial.menuTour.step', { n: index + 1, total })}</p>
          <h2 id="menu-tour-title" className="guide-title">
            {title}
          </h2>
          <p id="menu-tour-say" className="guide-say" hidden={captionHidden} tabIndex={0}>
            {said}
          </p>
          <div className="guide-actions">
            <Button size="sm" className="primary menu-tour-next" onClick={() => (last ? close('done') : setIndex(index + 1))}>
              {t(last ? 'tutorial.menuTour.done' : 'tutorial.next')}
            </Button>
            {index > 0 && (
              <Button size="sm" className="menu-tour-back" onClick={() => setIndex(index - 1)}>
                {t('tutorial.menuTour.back')}
              </Button>
            )}
            {!last && (
              <Button size="sm" className="menu-tour-skip" onClick={() => close('skip')}>
                {t('tutorial.menuTour.skip')}
              </Button>
            )}
          </div>
        </section>
        <div className="sr-only" role="status" aria-live="polite">
          {`${t('tutorial.menuTour.step', { n: index + 1, total })}. ${title}. ${said}`}
        </div>
      </div>
    </>
  );
}
