// The "Report a problem" form (wiz-war-3e3.16): what happened, a category, optional contact, a preview of exactly
// what will be sent (with the screenshot of the page, which can be removed, and up to two pictures the player attaches)
// and consent. Its own chunk and its own React root,
// so any screen (and the crash screen) can open it without carrying it.
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { t } from '../i18n';
import { Dialog } from '../ui';
import { CATEGORIES, HIDE_ATTR, collect, screenshot, send, type Category } from './capture';
import { MAX_ATTACHMENTS, prepareAttachment } from './images';
import './report.css';

let root: Root | null = null;
let host: HTMLElement | null = null;

export function openReportDialog(crash = false) {
  // started before the dialog opens: the canvases are copied now, and the form's own root is left out of the picture
  const shot = screenshot();
  const ctx = collect();
  if (!host) {
    host = document.createElement('div');
    host.setAttribute(HIDE_ATTR, '');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  const close = () => root?.render(null);
  root!.render(<ReportDialog key={Date.now()} crash={crash} shot={shot} ctx={ctx} onClose={close} />);
}

function ReportDialog({ crash, shot: shooting, ctx, onClose }: { crash: boolean; shot: Promise<string | undefined>; ctx: ReturnType<typeof collect>; onClose: () => void }) {
  const [shot, setShot] = useState<string | undefined | null>(null);
  // the picture is of the window: its shape, for the room it takes while it's being taken
  const [shotAspect] = useState(() => innerWidth / Math.max(1, innerHeight));
  useEffect(() => {
    let live = true;
    void shooting.then((s) => live && (setShot(s), setWithShot(!!s)));
    return () => {
      live = false;
    };
  }, [shooting]);
  const [attached, setAttached] = useState<string[]>([]);
  const [attachFailed, setAttachFailed] = useState(false);
  const attach = async (files: FileList | null) => {
    setAttachFailed(false);
    const picked = [...(files ?? [])].slice(0, MAX_ATTACHMENTS - attached.length);
    const ready = await Promise.all(picked.map(prepareAttachment));
    if (ready.some((r) => !r)) setAttachFailed(true);
    setAttached((a) => [...a, ...ready.filter((r): r is string => !!r)].slice(0, MAX_ATTACHMENTS));
  };
  const [category, setCategory] = useState<Category>(crash ? 'other' : 'gameplay');
  const [description, setDescription] = useState('');
  // iOS may hold the last words in an uncommitted composition (predictive text, autocorrect) that onChange hasn't
  // reported: the text sent is read from the field itself, and a finished composition updates the state (wiz-war-f7v)
  const whatRef = useRef<HTMLTextAreaElement>(null);
  // grow the description with its text where field-sizing isn't supported (older Safari); CSS caps the height
  useEffect(() => {
    const el = whatRef.current;
    if (!el || CSS.supports?.('field-sizing', 'content')) return;
    el.style.blockSize = 'auto';
    el.style.blockSize = `${el.scrollHeight + 2}px`;
  }, [description]);
  const [contact, setContact] = useState('');
  const [withShot, setWithShot] = useState(false);
  const [consent, setConsent] = useState(false);
  const [publish, setPublish] = useState<'summary' | 'full'>('summary');
  const [state, setState] = useState<'edit' | 'sending' | 'sent' | 'queued' | 'failed' | 'limited'>('edit');
  const [id, setId] = useState<string | null>(null);
  const ids = { what: useId(), cat: useId(), contact: useId(), attach: useId(), attachNote: useId() };
  const preview = useMemo(() => JSON.stringify({ category, description, ...(contact ? { contact } : {}), publish, ...ctx }, null, 2), [category, description, contact, publish, ctx]);
  const submit = async () => {
    const text = whatRef.current?.value ?? description;
    if (text !== description) setDescription(text);
    setState('sending');
    const r = await send(
      {
        category,
        description: text,
        ...(contact.trim() ? { contact: contact.trim() } : {}),
        ...(withShot && shot ? { screenshot: shot } : {}),
        ...(attached.length ? { attachments: attached } : {}),
        publish,
      },
      ctx,
    );
    setId(r.id ?? null);
    setState(r.queued ? 'queued' : r.ok ? 'sent' : r.status === 429 ? 'limited' : 'failed');
  };
  const canSend = consent && description.trim().length > 0 && state === 'edit';
  return (
    <Dialog
      open
      onClose={onClose}
      backdropClose={state === 'sent' || state === 'queued' || (!description.trim() && !contact.trim() && !attached.length)}
      title={t('report.title')}
      actions={
        state === 'sent' || state === 'queued' ? (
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
        {state === 'sent' || state === 'queued' ? (
          <p role="status" className="report-sent">
            {state === 'queued' ? t('report.queued') : t('report.sent', { id: id ?? '' })}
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
            <textarea
              id={ids.what}
              className="report-what"
              rows={6}
              maxLength={2000}
              ref={whatRef}
              // uncontrolled: a render while iOS holds a composition (predictive text) must not write the older
              // state back over the words in the field (wiz-war-10t)
              defaultValue=""
              onChange={(e) => setDescription(e.target.value)}
              onCompositionEnd={(e) => setDescription(e.currentTarget.value)}
              onBlur={(e) => setDescription(e.currentTarget.value)}
            />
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
            {/* the picture's place is kept while it is taken: the form below it no longer jumps down when it
                arrives, under a tap on the consent box (wiz-war-ino2) */}
            {shot !== undefined && (
              <div className="report-shot" style={{ '--shot-aspect': shotAspect } as CSSProperties}>
                {shot === null ? (
                  <p className="report-shot-wait small muted" role="status">
                    {t('report.capturing')}
                  </p>
                ) : (
                  withShot && <img src={shot} alt={t('report.screenshotAlt')} />
                )}
                <label>
                  <input type="checkbox" checked={withShot} disabled={shot === null} onChange={(e) => setWithShot(e.target.checked)} /> {t('report.includeScreenshot')}
                </label>
                <p className="small muted">{t('report.screenshotNote')}</p>
              </div>
            )}
            <div className="report-attach">
              <label htmlFor={ids.attach}>{t('report.attach')}</label>
              <input
                id={ids.attach}
                className="report-attach-input"
                type="file"
                accept="image/*"
                multiple
                aria-describedby={ids.attachNote}
                disabled={attached.length >= MAX_ATTACHMENTS}
                onChange={(e) => {
                  void attach(e.target.files);
                  e.target.value = '';
                }}
              />
              <p id={ids.attachNote} className="small muted">
                {t('report.attachNote', { n: MAX_ATTACHMENTS })}
              </p>
              {attachFailed && (
                <p role="alert" className="error-text">
                  {t('report.attachFailed')}
                </p>
              )}
              {attached.map((a, i) => (
                <div key={a.slice(-32)} className="report-shot report-attached">
                  <img src={a} alt={t('report.attachmentAlt', { n: i + 1 })} />
                  <button onClick={() => setAttached((x) => x.filter((_, j) => j !== i))}>{t('report.removeAttachment', { n: i + 1 })}</button>
                </div>
              ))}
            </div>
            <fieldset className="report-publish">
              <legend>{t('report.publish')}</legend>
              <p className="small muted">{t('report.publishNote')}</p>
              {(['summary', 'full'] as const).map((p) => (
                <label key={p}>
                  <input type="radio" name="report-publish" value={p} checked={publish === p} onChange={() => setPublish(p)} /> {t(p === 'full' ? 'report.publishFull' : 'report.publishSummary')}
                </label>
              ))}
            </fieldset>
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
