// Settings → Offline play (specs/017-offline-play): install the app, and download packs for offline play.
import { useEffect, useRef, useState } from 'react';
import { formatMegabytes, formatNumber, t } from '../i18n';
import { Button, Loading } from '../ui';
import { usePhone } from '../usePhone';
import { downloadPack, fetchPackList, packRecords, QuotaError, removePack, requestPersist, sizeOf, storageEstimate, type PackList, type PackRecord } from './packs';
import { promptInstall, swActive, useInstallState } from './pwa';
import './offline.css';

function InstallRows() {
  const install = useInstallState();
  return (
    <div className="settings-row">
      <h3 className="settings-heading">{t('settings.offline.install')}</h3>
      {install === 'installed' && <p className="muted small">{t('settings.offline.installed')}</p>}
      {install === 'prompt' && (
        <>
          <p className="muted small">{t('settings.offline.installNote')}</p>
          <Button onClick={() => void promptInstall()}>{t('settings.offline.installButton')}</Button>
        </>
      )}
      {install === 'ios' && (
        <>
          <p className="muted small">{t('settings.offline.iosHint')}</p>
          <p className="muted small">{t('settings.offline.iosKeep')}</p>
        </>
      )}
      {install === 'none' && <p className="muted small">{t('settings.offline.installUnavailable')}</p>}
    </div>
  );
}

type Progress = Record<string, { done: number; total: number }>;

function PackRows() {
  const phone = usePhone();
  const [list, setList] = useState<PackList | null>(null);
  const [listError, setListError] = useState(false);
  const [records, setRecords] = useState<PackRecord[]>([]);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [progress, setProgress] = useState<Progress>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const refresh = () => {
    void packRecords().then(setRecords);
    void storageEstimate().then(setEstimate);
  };
  useEffect(() => {
    refresh();
    fetchPackList().then(
      (l) => {
        setList(l);
        // phones start with the core pack only, other devices with everything; the player can change either
        setChosen((c) => c ?? new Set(phone ? ['core'] : l.packs.map((p) => p.id)));
      },
      () => setListError(true),
    );
    return () => abort.current?.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (listError) return <p className="muted small">{t(navigator.onLine ? 'settings.offline.listFailed' : 'settings.offline.listOffline')}</p>;
  if (!list || !chosen) return <Loading variant="inline" label={t('settings.offline.listLoading')} />;

  const rec = (id: string) => records.find((r) => r.id === id);
  const state = (id: string) => {
    const r = rec(id);
    if (!r || r.status !== 'complete') return 'none';
    return r.release === list.release ? 'ready' : 'outdated';
  };
  const wanted = list.packs.filter((p) => chosen.has(p.id) && state(p.id) !== 'ready');
  const needed = wanted.reduce((n, p) => n + sizeOf(p), 0);

  const download = async () => {
    setBusy(true);
    setMessage(null);
    abort.current = new AbortController();
    await requestPersist();
    try {
      for (const p of wanted) await downloadPack(p, list.release, (done, total) => setProgress((x) => ({ ...x, [p.id]: { done, total } })), abort.current.signal);
      setMessage(t('settings.offline.done'));
    } catch (e) {
      if (e instanceof QuotaError) setMessage(t('settings.offline.quota', { size: formatMegabytes(e.needed) }));
      else if ((e as DOMException)?.name === 'AbortError') setMessage(t('settings.offline.cancelled'));
      else setMessage(t('settings.offline.failed'));
    } finally {
      setBusy(false);
      setProgress({});
      abort.current = null;
      refresh();
    }
  };

  return (
    <div className="settings-row offline-packs">
      <h3 className="settings-heading">{t('settings.offline.download')}</h3>
      <p className="muted small">{t('settings.offline.downloadNote')}</p>
      <ul className="offline-pack-list">
        {list.packs.map((p) => {
          const st = state(p.id);
          const prog = progress[p.id];
          return (
            <li key={p.id}>
              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={chosen.has(p.id)}
                  disabled={busy || p.id === 'core'}
                  onChange={(e) => setChosen((c) => new Set(e.target.checked ? [...c!, p.id] : [...c!].filter((x) => x !== p.id)))}
                />
                {t(`settings.offline.pack.${p.id}`)} <span className="muted small">{formatMegabytes(sizeOf(p))}</span>
              </label>
              <span className="muted small offline-pack-state">{t(`settings.offline.state.${st}`)}</span>
              {prog && <progress max={prog.total} value={prog.done} aria-label={t('settings.offline.progress', { pack: t(`settings.offline.pack.${p.id}`) })} />}
              {st !== 'none' && !busy && (
                <Button size="sm" onClick={() => void removePack(p.id).then(refresh)}>
                  {t('settings.offline.remove')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {estimate && <p className="muted small">{t('settings.offline.storage', { used: formatMegabytes(estimate.usage), free: formatMegabytes(Math.max(0, estimate.quota - estimate.usage)) })}</p>}
      {busy ? (
        <Button onClick={() => abort.current?.abort()}>{t('settings.offline.cancel')}</Button>
      ) : (
        <Button className="primary" disabled={!wanted.length} onClick={() => void download()}>
          {wanted.length ? t('settings.offline.downloadButton', { size: formatMegabytes(needed), n: formatNumber(wanted.length) }) : t('settings.offline.allReady')}
        </Button>
      )}
      {message && (
        <p className="small" role="status">
          {message}
        </p>
      )}
    </div>
  );
}

export default function OfflineSettings() {
  return (
    <>
      <InstallRows />
      <PackRows />
      <p className="muted small" role="status">
        {t(swActive() ? 'settings.offline.shellReady' : 'settings.offline.shellNotReady')}
      </p>
    </>
  );
}
