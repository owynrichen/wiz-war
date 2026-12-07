// A card pack shown before it is used (specs/012-card-creator US5, US7, US8): its name, author, cards in the painted
// style, power warnings, and Report. Used by the lobby (View cards), the waiting room and the Workshop's import.
import { useId, useMemo, useState, type ReactNode } from 'react';
import { powerWarning, type CustomPack } from '@wizwar/engine';
import { CardFace } from '../CardFace';
import { cardName, registerMessages, t } from '../i18n';
import { Button, Dialog } from '../ui';
import { showCard } from '../workshop/customCards';
import { reportPack } from './packApi';
import enPacks from '../../../../data/locales/en.packs.json';
import './packs.css';

registerMessages(enPacks as Record<string, string>);

export interface PackPreviewProps {
  pack: CustomPack & { code?: string; author?: { name: string } };
  /** how the host plays it ('replaceSchool' / 'addToDeck' and the school), when shown for a match */
  mode?: { mode: 'replaceSchool' | 'addToDeck'; replaces?: string };
  onClose: () => void;
  actions?: ReactNode;
}

export default function PackPreview({ pack, mode, onClose, actions }: PackPreviewProps) {
  useMemo(() => pack.cards.forEach(showCard), [pack]);
  const strong = pack.cards.filter((c) => c.behavior.kind === 'blocks' && powerWarning(c.behavior)?.level === 'strong');
  const [reporting, setReporting] = useState(false);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('packs.preview.title', { name: pack.name })}
      actions={
        <>
          {actions}
          {pack.code && !reporting && <Button onClick={() => setReporting(true)}>{t('packs.report')}</Button>}
          <Button onClick={onClose}>{t('packs.close')}</Button>
        </>
      }
    >
      <div className="pack-preview">
        <p>
          {pack.author && <span>{t('packs.by', { name: pack.author.name })} · </span>}
          {t('packs.count', { n: pack.cards.length })}
          {pack.code && (
            <>
              {' · '}
              <code dir="ltr">{pack.code}</code>
            </>
          )}
        </p>
        {mode && <p>{mode.mode === 'addToDeck' ? t('packs.mode.add') : mode.replaces ? t('packs.mode.replace', { school: t(`school.${mode.replaces}`) }) : t('packs.mode.replaceLast')}</p>}
        {pack.description && (
          <p dir="auto" className="pack-description">
            {pack.description}
          </p>
        )}
        {strong.length > 0 && (
          <p className="pack-warning" role="note">
            {t('packs.strong', { cards: strong.map((c) => cardName(c.id)).join(', ') })}
          </p>
        )}
        <ul className="pack-cards">
          {pack.cards.map((c) => (
            <li key={c.id}>
              <CardFace defId={c.id} width={150} lazy />
              <span className="pack-copies">{t('packs.copies', { n: c.copies })}</span>
            </li>
          ))}
        </ul>
        {reporting && pack.code && <ReportForm code={pack.code} onDone={() => setReporting(false)} />}
      </div>
    </Dialog>
  );
}

function ReportForm({ code, onDone }: { code: string; onDone: () => void }) {
  const [reason, setReason] = useState('offensive');
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const rid = useId();
  const cid = useId();
  if (state === 'sent')
    return (
      <p role="status">
        {t('packs.report.thanks')} <Button onClick={onDone}>{t('packs.close')}</Button>
      </p>
    );
  return (
    <form
      className="pack-report"
      onSubmit={(e) => {
        e.preventDefault();
        setState('sending');
        void reportPack(code, reason, comment).then((ok) => setState(ok ? 'sent' : 'failed'));
      }}
    >
      <label htmlFor={rid}>{t('packs.report.reason')}</label>
      <select id={rid} value={reason} onChange={(e) => setReason(e.target.value)}>
        {['offensive', 'spam', 'broken', 'other'].map((r) => (
          <option key={r} value={r}>
            {t(`packs.report.reason.${r}`)}
          </option>
        ))}
      </select>
      <label htmlFor={cid}>{t('packs.report.comment')}</label>
      <textarea id={cid} maxLength={500} rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
      {state === 'failed' && <p role="alert">{t('packs.report.failed')}</p>}
      <Button type="submit" busy={state === 'sending'}>
        {t('packs.report.send')}
      </Button>
    </form>
  );
}
