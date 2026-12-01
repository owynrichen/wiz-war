import { lazy, Suspense, useState } from 'react';
import type { Api, St } from './App';
import type { MatchSettings } from './net';
import type { ReplaySource } from './Replay';
import { defaultLook } from './wizardLook';
import { formatList, lang, languages, setLocale, t } from './i18n';

const LookPicker = lazy(() => import('./LookPicker'));

export const SCHOOLS = ['Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'];

export function Lobby({ st, api, onReplay }: { st: St; api: Api; onReplay?: (src: ReplaySource) => void }) {
  const [fileError, setFileError] = useState<string | null>(null);
  const finished = st.lobby.filter((m) => m.status === 'finished');
  const openFile = async (file: File | undefined) => {
    if (!file || !onReplay) return;
    try {
      const rec = JSON.parse(await file.text());
      const { isReplayRecord } = await import('@wizwar/engine');
      if (!isReplayRecord(rec)) throw new Error(t('lobby.replays.notReplay'));
      setFileError(null);
      onReplay({ record: rec });
    } catch (e) {
      setFileError((e as Error).message);
    }
  };
  const [name, setName] = useState(st.name);
  const [picking, setPicking] = useState(false);
  const look = st.look ?? (st.guestId ? defaultLook(st.guestId) : null);
  const [settings, setSettings] = useState<Partial<MatchSettings>>({ name: t('lobby.create.defaultName', { name: st.name || t('lobby.wizard.defaultName') }), maxPlayers: 4, side: 'A', aiFill: 'tactical' });
  const open = st.lobby.filter((m) => m.status === 'lobby');
  const playing = st.lobby.filter((m) => m.status === 'playing');

  return (
    <main className="lobby">
      <section className="panel">
        <h2>{t('lobby.wizard.title')}</h2>
        <form
          className="row wrap wizard-form"
          onSubmit={(e) => {
            e.preventDefault();
            api.rename(name.trim() || t('lobby.wizard.defaultName'));
          }}
        >
          <label className="grow">
            {t('lobby.wizard.name')}
            <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit">{t('lobby.wizard.save')}</button>
          <button type="button" aria-expanded={picking} disabled={!look} onClick={() => setPicking((p) => !p)}>
            {t('lobby.wizard.appearance')}
          </button>
        </form>
        <label className="row">
          {t('lang.label')}
          <select
            value={lang()}
            onChange={(e) => {
              // every screen (and cached card images) reads the language when it draws: reload into it
              setLocale(e.target.value);
              api.setLang(e.target.value);
              // give the message a moment to leave before the page goes
              setTimeout(() => location.reload(), 150);
            }}
          >
            {languages().map((l) => (
              <option key={l.tag} value={l.tag}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        {picking && look && (
          <Suspense fallback={<p className="muted small">{t('lobby.wizard.loadingPicker')}</p>}>
            <LookPicker look={look} onChange={api.setLook} onClose={() => setPicking(false)} />
          </Suspense>
        )}
      </section>

      <section className="panel">
        <h2>{t('lobby.create.title')}</h2>
        <form
          className="grid2"
          onSubmit={(e) => {
            e.preventDefault();
            api.create(settings);
          }}
        >
          <label>
            {t('lobby.create.matchName')}
            <input value={settings.name ?? ''} maxLength={40} onChange={(e) => setSettings({ ...settings, name: e.target.value })} />
          </label>
          <label>
            {t('lobby.create.players')}
            <select value={settings.maxPlayers} onChange={(e) => setSettings({ ...settings, maxPlayers: Number(e.target.value) })}>
              {[2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            {t('lobby.create.side')}
            <select value={settings.side} onChange={(e) => setSettings({ ...settings, side: e.target.value as 'A' | 'B' })}>
              <option value="A">{t('lobby.create.sideA')}</option>
              <option value="B">{t('lobby.create.sideB')}</option>
            </select>
          </label>
          <label>
            {t('lobby.create.fill')}
            <select value={settings.aiFill ?? 'none'} onChange={(e) => setSettings({ ...settings, aiFill: e.target.value === 'none' ? null : (e.target.value as any) })}>
              <option value="casual">{t('lobby.create.fillCasual')}</option>
              <option value="tactical">{t('lobby.create.fillTactical')}</option>
              <option value="competitive">{t('lobby.create.fillCompetitive')}</option>
              <option value="none">{t('lobby.create.fillNone')}</option>
            </select>
          </label>
          <div className="span2 row end">
            <button type="submit" className="primary">
              {t('lobby.create.submit')}
            </button>
          </div>
        </form>
      </section>

      <section className="panel span-all">
        <h2>{t('lobby.open.title')}</h2>
        {open.length === 0 && <p className="muted">{t('lobby.open.none')}</p>}
        <ul className="matchlist">
          {open.map((m) => (
            <li key={m.id}>
              <div>
                <strong data-i18n-skip>{m.name}</strong>
                <div className="muted small">
                  {t('lobby.open.seated', { seated: m.seats.filter((s) => s.kind !== 'open').length, seats: m.seats.length, side: m.settings.side })}
                </div>
              </div>
              <button onClick={() => api.join(m.id)}>{t('lobby.open.join')}</button>
            </li>
          ))}
        </ul>
        {playing.length > 0 && (
          <>
            <h3>{t('lobby.playing.title')}</h3>
            <ul className="matchlist">
              {playing.map((m) => (
                <li key={m.id}>
                  <div>
                    <strong data-i18n-skip>{m.name}</strong>
                    <div className="muted small">{formatList(m.seats.map((s) => s.name ?? ''))}</div>
                  </div>
                  <button onClick={() => api.join(m.id)}>{m.seats.some((s) => s.guestId === st.guestId) ? t('lobby.playing.rejoin') : t('lobby.playing.watch')}</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="panel span-all">
        <h2>{t('lobby.replays.title')}</h2>
        {finished.length > 0 ? (
          <ul className="matchlist">
            {finished.map((m) => (
              <li key={m.id}>
                <div>
                  <strong data-i18n-skip>{m.name}</strong>
                  <div className="muted small">
                    {formatList(m.seats.map((s) => s.name ?? ''))}
                    {m.winner && ` · ${t('lobby.replays.won', { name: m.seats.find((s) => s.playerId === m.winner)?.name })}`}
                  </div>
                </div>
                <button onClick={() => onReplay?.({ matchId: m.id })}>{t('lobby.replays.watch')}</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">{t('lobby.replays.none')}</p>
        )}
        <label className="file">
          {t('lobby.replays.open')}
          <input type="file" accept="application/json,.json" onChange={(e) => openFile(e.target.files?.[0])} />
        </label>
        {fileError && <p className="small error-text">{fileError}</p>}
      </section>
    </main>
  );
}
