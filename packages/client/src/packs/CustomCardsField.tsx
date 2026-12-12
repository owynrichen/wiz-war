// The host's custom-cards option in the waiting room (specs/012-card-creator US6, decision 1): a pack by its share
// code, played in place of one school or added to the deck. Everyone sees which pack and can look at its cards.
import { lazy, Suspense, useId, useState } from 'react';
import type { CustomPack } from '@wizwar/engine';
import type { MatchSummary } from '../net';
import { registerMessages, t } from '../i18n';
import { Loading, Button } from '../ui';
import { matchCards, normalizeCode } from './packApi';
import enPacks from '../../../../data/locales/en.packs.json';
import './packs.css';

registerMessages(enPacks as Record<string, string>);

const PackPreview = lazy(() => import('./PackPreview'));
const SCHOOLS = ['Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'];

export default function CustomCardsField({ m, host, set }: { m: MatchSummary; host: boolean; set: (patch: Record<string, unknown>) => void }) {
  const chosen = m.settings.customCards ?? null;
  const [code, setCode] = useState('');
  const [bad, setBad] = useState(false);
  const [preview, setPreview] = useState<(CustomPack & { author?: { name: string }; code?: string }) | null>(null);
  const codeId = useId();
  const modeId = useId();
  const schoolId = useId();
  const schools = m.settings.schools?.length === 3 ? m.settings.schools : SCHOOLS;
  const use = () => {
    const c = normalizeCode(code);
    setBad(!c);
    if (c) set({ customCards: { code: c, mode: chosen?.mode ?? 'replaceSchool', ...(chosen?.replaces ? { replaces: chosen.replaces } : {}) } });
  };
  const view = () => void matchCards(m.id).then((cfg) => cfg && setPreview({ ...cfg.pack, code: chosen?.code }));
  return (
    <fieldset className="custom-cards-field">
      <legend>{t('packs.field.title')}</legend>
      {chosen && m.custom && (
        <>
          <p>
            <span className="custom-badge">{t('packs.badge', { name: m.custom.name, n: m.custom.count })}</span> {t('packs.by', { name: m.custom.author })}
            {m.custom.warnings > 0 && <span> · {t('packs.warnings', { n: m.custom.warnings })}</span>}
          </p>
          <div className="row">
            <span>
              <label htmlFor={modeId}>{t('packs.field.mode')}</label>
              <select id={modeId} disabled={!host} value={chosen.mode} onChange={(e) => set({ customCards: { ...chosen, mode: e.target.value } })}>
                <option value="replaceSchool">{t('packs.field.mode.replace')}</option>
                <option value="addToDeck">{t('packs.field.mode.add')}</option>
              </select>
            </span>
            {chosen.mode === 'replaceSchool' && (
              <span>
                <label htmlFor={schoolId}>{t('packs.field.replaces')}</label>
                <select id={schoolId} disabled={!host} value={chosen.replaces ?? ''} onChange={(e) => set({ customCards: { ...chosen, replaces: e.target.value || undefined } })}>
                  <option value="">{t('packs.field.replaces.last')}</option>
                  {schools.map((s) => (
                    <option key={s} value={s}>
                      {t(`school.${s}`)}
                    </option>
                  ))}
                </select>
              </span>
            )}
            <Button size="sm" onClick={view}>
              {t('packs.view')}
            </Button>
            {host && (
              <Button size="sm" onClick={() => set({ customCards: null })}>
                {t('packs.field.remove')}
              </Button>
            )}
          </div>
        </>
      )}
      {!chosen && host && (
        <div className="row">
          <span>
            <label htmlFor={codeId}>{t('packs.field.code')}</label>
            <input id={codeId} dir="ltr" value={code} placeholder={t('packs.codePlaceholder')} aria-invalid={bad} aria-describedby={`${codeId}-hint`} onChange={(e) => setCode(e.target.value)} />
            <small id={`${codeId}-hint`}>{bad ? t('packs.field.badCode') : t('packs.field.hint')}</small>
          </span>
          <Button size="sm" onClick={use} disabled={!code.trim()}>
            {t('packs.field.use')}
          </Button>
        </div>
      )}
      {!chosen && !host && <p>{t('packs.field.none')}</p>}
      {preview && (
        <Suspense fallback={<Loading variant="overlay" />}>
          <PackPreview pack={preview} mode={chosen ? { mode: chosen.mode, replaces: chosen.replaces } : undefined} onClose={() => setPreview(null)} />
        </Suspense>
      )}
    </fieldset>
  );
}
