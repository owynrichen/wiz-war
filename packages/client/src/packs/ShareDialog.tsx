// Share cards from the Workshop (specs/012-card-creator US4): pick drafts, name the pack, publish it for a share
// code and link (or save it as a file); the packs this device shared can be deleted and restored.
import { useId, useState } from 'react';
import { INTERPRETER, LIMITS, PACK_SCHEMA, SCHOOLS, validateCustomCard, type CustomCard, type CustomPack } from '@wizwar/engine';
import { registerMessages, t } from '../i18n';
import { Button, Dialog } from '../ui';
import { ToggleChip } from '../workshop/workshopControls';
import { deletePack, myPacks, packLink, publishPack, rememberPack } from './packApi';
import enPacks from '../../../../data/locales/en.packs.json';
import './packs.css';

registerMessages(enPacks as Record<string, string>);

/** Save a pack as a .wizwar-cards.json file. */
export function exportPack(pack: CustomPack) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${pack.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'cards'}.wizwar-cards.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ShareDialog({ cards, current, onClose }: { cards: CustomCard[]; current: string | null; onClose: () => void }) {
  const ready = cards.filter((c) => validateCustomCard(c).length === 0);
  const [picked, setPicked] = useState<string[]>(() => ready.filter((c) => c.id === current).map((c) => c.id));
  const first = ready.find((c) => picked.includes(c.id));
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [look, setLook] = useState<string>(first?.look.school ?? 'Elemental');
  const [state, setState] = useState<{ kind: 'idle' | 'busy' } | { kind: 'done'; code: string } | { kind: 'error'; text: string; issues?: string[] }>({ kind: 'idle' });
  const [copied, setCopied] = useState(false);
  const [mine, setMine] = useState(myPacks);
  const nameId = useId();
  const descId = useId();
  const lookId = useId();
  const pack = (): CustomPack => ({
    schema: PACK_SCHEMA,
    interpreter: INTERPRETER,
    name: (name.trim() || first?.name || '').slice(0, LIMITS.packName),
    description: description.slice(0, LIMITS.packDescription),
    look,
    cards: ready.filter((c) => picked.includes(c.id)),
  });
  const publish = async () => {
    if (!picked.length) return setState({ kind: 'error', text: t('packs.share.noneValid') });
    setState({ kind: 'busy' });
    const p = pack();
    const r = await publishPack(p).catch(() => null);
    if (r?.ok) {
      rememberPack({ code: r.code, name: p.name });
      setMine(myPacks());
      setState({ kind: 'done', code: r.code });
    } else if (r && !r.ok)
      setState({
        kind: 'error',
        text: r.status === 401 ? t('packs.share.signIn') : r.status === 429 ? t('packs.share.tooMany') : t('packs.share.refused'),
        issues: r.issues?.map((i) => (i.key === 'noLinks' || i.key === 'blockedWords' ? t(`packs.issue.${i.key}`) : t(`workshop.issue.${i.key}`, i.params))),
      });
    else setState({ kind: 'error', text: t('packs.share.failed') });
  };
  const toggle = async (code: string, deleted: boolean) => {
    if (await deletePack(code, deleted)) {
      const p = mine.find((x) => x.code === code)!;
      rememberPack({ code, name: p.name, deleted: !deleted });
      setMine(myPacks());
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      backdropClose={state.kind !== 'busy'}
      title={t('packs.share.title')}
      actions={
        <>
          <Button className="primary" busy={state.kind === 'busy'} onClick={() => void publish()} disabled={!picked.length}>
            {t('packs.share.publish')}
          </Button>
          <Button onClick={() => exportPack(pack())} disabled={!picked.length}>
            {t('packs.share.export')}
          </Button>
          <Button onClick={onClose}>{t('packs.close')}</Button>
        </>
      }
    >
      <div className="pack-share">
        <fieldset>
          <legend>{t('packs.share.pick')}</legend>
          <div className="wr-chips">
            {ready.map((c) => (
              <ToggleChip key={c.id} pressed={picked.includes(c.id)} onChange={(on) => setPicked(on ? [...picked, c.id] : picked.filter((x) => x !== c.id))}>
                <bdi>{c.name}</bdi>
              </ToggleChip>
            ))}
          </div>
        </fieldset>
        <label htmlFor={nameId}>{t('packs.share.name')}</label>
        <input id={nameId} dir="auto" maxLength={LIMITS.packName} value={name} placeholder={first?.name} onChange={(e) => setName(e.target.value)} />
        <label htmlFor={descId}>{t('packs.share.description')}</label>
        <textarea id={descId} dir="auto" rows={2} maxLength={LIMITS.packDescription} value={description} onChange={(e) => setDescription(e.target.value)} />
        <label htmlFor={lookId}>{t('packs.share.look')}</label>
        <select id={lookId} value={look} onChange={(e) => setLook(e.target.value)}>
          {SCHOOLS.map((s) => (
            <option key={s} value={s}>
              {t(`school.${s}`)}
            </option>
          ))}
        </select>
        <div role="status" aria-live="polite">
          {state.kind === 'done' && (
            <div className="pack-done">
              <p>{t('packs.share.done')}</p>
              <p>
                {t('packs.share.code')}: <code dir="ltr">{state.code}</code>
              </p>
              <p>
                {t('packs.share.link')}:{' '}
                <code dir="ltr" className="selectable">
                  {packLink(state.code)}
                </code>{' '}
                <Button size="sm" onClick={() => void navigator.clipboard?.writeText(packLink(state.code)).then(() => setCopied(true))}>
                  {copied ? t('packs.share.copied') : t('packs.share.copy')}
                </Button>
              </p>
            </div>
          )}
          {state.kind === 'error' && (
            <div role="alert">
              <p>{state.text}</p>
              {state.issues && (
                <ul>
                  {state.issues.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        {mine.length > 0 && (
          <section>
            <h3>{t('packs.mine')}</h3>
            <ul className="pack-mine">
              {mine.map((p) => (
                <li key={p.code}>
                  <bdi>{p.name}</bdi> <code dir="ltr">{p.code}</code> {p.deleted && <em>({t('packs.mine.deleted')})</em>}{' '}
                  <Button size="sm" onClick={() => void toggle(p.code, !!p.deleted)}>
                    {t(p.deleted ? 'packs.mine.restore' : 'packs.mine.delete', { code: p.code })}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  );
}
