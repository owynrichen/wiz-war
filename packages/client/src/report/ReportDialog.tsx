// The "Report a problem" form (wiz-war-3e3.16): what happened, a category, optional contact, a preview of exactly
// what will be sent (with the screenshot, which can be removed) and consent. Its own chunk and its own React root,
// so any screen (and the crash screen) can open it without carrying it.
import { useId, useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { t } from '../i18n';
import { Dialog } from '../ui';
import { CATEGORIES, collect, screenshot, send, type Category } from './capture';
import './report.css';

let root: Root | null = null;
let host: HTMLElement | null = null;

export function openReportDialog(crash = false) {
  // capture before the dialog covers the board
  const shot = screenshot();
  const ctx = collect();
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  const close = () => root?.render(null);
  root!.render(<ReportDialog key={Date.now()} crash={crash} shot={shot} ctx={ctx} onClose={close} />);
}

function ReportDialog({ crash, shot, ctx, onClose }: { crash: boolean; shot?: string; ctx: ReturnType<typeof collect>; onClose: () => void }) {
  const [category, setCategory] = useState<Category>(crash ? 'other' : 'gameplay');
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [withShot, setWithShot] = useState(!!shot);
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<'edit' | 'sending' | 'sent' | 'failed' | 'limited'>('edit');
  const [id, setId] = useState<string | null>(null);
  const ids = { what: useId(), cat: useId(), contact: useId() };
  const preview = useMemo(() => JSON.stringify({ category, description, ...(contact ? { contact } : {}), ...ctx }, null, 2), [category, description, contact, ctx]);
  const submit = async () => {
    setState('sending');
    const r = await send({ category, description, ...(contact.trim() ? { contact: contact.trim() } : {}), ...(withShot && shot ? { screenshot: shot } : {}) }, ctx);
    setId(r.id ?? null);
    setState(r.ok ? 'sent' : r.status === 429 ? 'limited' : 'failed');
  };
  const canSend = consent && description.trim().length > 0 && state === 'edit';
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('report.title')}
      actions={
        state === 'sent' ? (
          <button onClick={onClose}>{t('common.close')}</button>
        ) : (
          <>
            <button onClick={onClose}>{t('common.cancel')}</button>
            <button className="primary report-send" disabled={!canSend} onClick={() => void submit()}>
              {state === 'sending' ? t('report.sending') : t('report.send')}
            </button>
          </>
        )
      }
    >
      <div className="report-form">
        {state === 'sent' ? (
          <p role="status" className="report-sent">
            {t('report.sent', { id: id ?? '' })}
          </p>
        ) : (
          <>
            {crash && <p>{t('report.afterCrash')}</p>}
            {(state === 'failed' || state === 'limited') && (
              <p role="alert" className="error-text">
                {t(state === 'limited' ? 'report.limited' : 'report.failed')}
              </p>
            )}
            <label htmlFor={ids.what}>{t('report.what')}</label>
            <textarea id={ids.what} className="report-what" rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
            <label htmlFor={ids.cat}>{t('report.category')}</label>
            <select id={ids.cat} className="report-category" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`report.cat.${c}`)}
                </option>
              ))}
            </select>
            <label htmlFor={ids.contact}>{t('report.contact')}</label>
            <input id={ids.contact} className="report-contact" maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} />
            <p className="small muted">{t('report.contactNote')}</p>
            {shot && (
              <div className="report-shot">
                {withShot && <img src={shot} alt={t('report.screenshotAlt')} />}
                <label>
                  <input type="checkbox" checked={withShot} onChange={(e) => setWithShot(e.target.checked)} /> {t('report.includeScreenshot')}
                </label>
              </div>
            )}
            <details className="report-preview">
              <summary>{t('report.preview')}</summary>
              <p className="small muted">{t('report.previewNote')}</p>
              <pre dir="ltr" data-i18n-skip tabIndex={0}>
                {preview}
              </pre>
            </details>
            <label className="report-consent">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> {t('report.consent')}
            </label>
          </>
        )}
      </div>
    </Dialog>
  );
}
