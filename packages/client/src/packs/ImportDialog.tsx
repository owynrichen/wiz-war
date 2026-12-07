// Import cards into the Workshop (specs/012-card-creator US5): from a share code or link, or a saved file; the pack
// is shown first, then its cards are added to this device's drafts as new cards.
import { useEffect, useId, useState } from 'react';
import { newCustomId, validatePack, type CustomCard, type CustomPack } from '@wizwar/engine';
import { registerMessages, t } from '../i18n';
import { Button, Dialog } from '../ui';
import { saveDraft, type Draft } from '../workshop/drafts';
import PackPreview from './PackPreview';
import { getPack, normalizeCode } from './packApi';
import enPacks from '../../../../data/locales/en.packs.json';
import './packs.css';

registerMessages(enPacks as Record<string, string>);

export default function ImportDialog({ initialCode, onAdded, onClose }: { initialCode?: string; onAdded: (d: Draft[]) => void; onClose: () => void }) {
  const [code, setCode] = useState(initialCode ?? '');
  const [pack, setPack] = useState<(CustomPack & { code?: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<number | null>(null);
  const codeId = useId();
  const fileId = useId();
  const open = async (raw = code) => {
    setError(null);
    const c = normalizeCode(raw.includes('cards=') ? (new URL(raw, location.origin).searchParams.get('cards') ?? '') : raw);
    const p = c ? await getPack(c).catch(() => null) : null;
    if (!p) return setError(t('packs.import.notFound'));
    setPack(p);
  };
  useEffect(() => {
    if (initialCode) void open(initialCode);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const fromFile = async (f: File) => {
    try {
      const p = JSON.parse(await f.text()) as CustomPack;
      if (validatePack(p).length) throw new Error('invalid');
      setPack(p);
    } catch {
      setError(t('packs.import.badFile'));
    }
  };
  const add = async () => {
    if (!pack) return;
    // new ids: the imported cards are the player's own copies from now on
    const cards: CustomCard[] = pack.cards.map((c) => ({ ...structuredClone(c), id: newCustomId() }));
    const drafts = await Promise.all(cards.map((c) => saveDraft(c)));
    setAdded(drafts.length);
    onAdded(drafts);
  };
  if (pack)
    return (
      <PackPreview
        pack={pack}
        onClose={onClose}
        actions={
          added === null ? (
            <Button className="primary" onClick={() => void add()}>
              {t('packs.import.add')}
            </Button>
          ) : (
            <p role="status">{t('packs.import.added', { n: added })}</p>
          )
        }
      />
    );
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('packs.import.title')}
      actions={
        <>
          <Button className="primary" onClick={() => void open()} disabled={!code.trim()}>
            {t('packs.import.open')}
          </Button>
          <Button onClick={onClose}>{t('packs.close')}</Button>
        </>
      }
    >
      <div className="pack-share">
        <label htmlFor={codeId}>{t('packs.import.code')}</label>
        <input id={codeId} dir="ltr" value={code} placeholder={t('packs.codePlaceholder')} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void open()} />
        <label htmlFor={fileId}>{t('packs.import.file')}</label>
        <input id={fileId} type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && void fromFile(e.target.files[0])} />
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
