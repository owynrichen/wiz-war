// About & Credits (wiz-war-d05): the original game's designer and publishers, the fan-project statement, and this
// app's art, audio, voice, font and software credits. Lazy: its text and styles load with this chunk.
import { useEffect, useRef } from 'react';
import { formatList, registerMessages, t } from './i18n';
import enCredits from '../../../data/locales/en.credits.json';
import { CREDITS, ORIGINAL_GAME } from './creditsData';
import './credits.css';

registerMessages(enCredits);

const KINDS = ['card', 'illustration', 'model', 'board', 'token', 'fx', 'ui'];

export default function Credits({ onClose }: { onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const made = Object.entries(CREDITS.made);
  const total = made.reduce((n, [, c]) => n + c, 0);
  const kinds = formatList(made.map(([k, n]) => t(KINDS.includes(k) ? `credits.kind.${k}` : 'credits.kind.other', { n })));
  const [e1, e2] = ORIGINAL_GAME.expansions;
  return (
    <main className="credits-screen" aria-labelledby="credits-title">
      <div className="credits-head">
        <h2 id="credits-title" ref={heading} tabIndex={-1}>
          {t('credits.title')}
        </h2>
        <button onClick={onClose}>{t('common.back')}</button>
      </div>
      <section aria-labelledby="credits-game">
        <h3 id="credits-game">{t('credits.game.title')}</h3>
        <p>{t('credits.game.design', { designer: ORIGINAL_GAME.designer })}</p>
        <p>
          {t('credits.game.editions', {
            publisher: ORIGINAL_GAME.publisher,
            year: ORIGINAL_GAME.year,
            expansion1: e1.name,
            year1: e1.year,
            expansion2: e2.name,
            year2: e2.year,
          })}
        </p>
      </section>
      <section aria-labelledby="credits-fan" className="credits-fan">
        <h3 id="credits-fan">{t('credits.fan.title')}</h3>
        <p>{t('credits.fan.body')}</p>
      </section>
      <section aria-labelledby="credits-project">
        <h3 id="credits-project">{t('credits.project.title')}</h3>
        <p>{t('credits.project.made', { n: total, kinds })}</p>
      </section>
      <section aria-labelledby="credits-audio">
        <h3 id="credits-audio">{t('credits.audio.title')}</h3>
        <ul className="credits-list">
          {CREDITS.assets.map((a) => (
            <li key={a.credit} data-ids={a.ids.join(' ')}>
              <bdi>{a.credit}</bdi>
              <div className="credits-ids">{t('credits.audio.used', { ids: formatList(a.ids) })}</div>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="credits-fonts">
        <h3 id="credits-fonts">{t('credits.fonts.title')}</h3>
        <ul className="credits-list">
          {CREDITS.fonts.map((f) => (
            <li key={f.credit}>{t('credits.packages.licence', { name: f.credit, licence: f.licence })}</li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="credits-packages">
        <h3 id="credits-packages">{t('credits.packages.title')}</h3>
        <ul className="credits-list credits-packages">
          {CREDITS.packages.map((p) => (
            <li key={p.name}>{t('credits.packages.licence', { name: p.name, licence: p.licence })}</li>
          ))}
        </ul>
      </section>
    </main>
  );
}
