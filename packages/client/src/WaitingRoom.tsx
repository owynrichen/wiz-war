import { lazy, Suspense, useEffect, useState } from 'react';
import { DRAFTS_CODE, OFFLINE_MODE } from './offline/mode';
import type { Api, St } from './App';
import { EXPANSIONS, EXPANSION_IDS, PLAYABLE_EXPANSION_SCHOOLS, selectableSchools } from '@wizwar/engine';
import { SCHOOLS } from './Lobby';
import { describeLook } from './wizardLook';
import { t } from './i18n';
import type { MenuNav } from './Lobby';
import { MenuShell } from './MenuShell';
import { SettingsButton } from './SettingsButton';
import { Loading, Button } from './ui';

const LookPicker = lazy(() => import('./LookPicker'));
const CustomCardsField = lazy(() => import('./packs/CustomCardsField'));

const OPTIONAL_RULES = ['unclutteredMinds', 'deadlyTreasures', 'heavyItems', 'permanentCreations', 'treasureHunters', 'teleportRule', 'refillHand', 'treasuresOnLair', 'reattackAfterCounter'] as const;

/** The "9th edition feel" preset (R-19, specs/018): the 8th edition options the 9th made standard, plus its draw,
 * setup and counter rules. */
export const NINTH_EDITION = ['heavyItems', 'permanentCreations', 'refillHand', 'treasuresOnLair', 'reattackAfterCounter'] as const;

const STYLES = ['casual', 'tactical', 'competitive'] as const;

export function WaitingRoom({ st, api, nav }: { st: St; api: Api; nav?: MenuNav }) {
  const m = st.match!;
  const host = m.hostId === st.guestId;
  const s = m.settings;
  const set = (patch: Record<string, unknown>) => api.configure(m.id, { settings: patch });
  const link = `${location.origin}/?join=${m.id}`;
  const [picked, setPicked] = useState<string[]>(s.schools ?? []);
  const [picking, setPicking] = useState(false);
  const mySeat = m.seats.findIndex((x) => x.kind === 'human' && x.guestId === st.guestId);
  useEffect(() => setPicked(s.schools ?? []), [s.schools?.join()]);
  const choosable = selectableSchools(s.expansions);
  // expansions with at least one playable school (the others are not offered yet)
  const offered = EXPANSION_IDS.filter((e) => EXPANSIONS[e].some((x) => PLAYABLE_EXPANSION_SCHOOLS.includes(x)));

  const buttons = (
    <>
      {host ? (
        <Button className="primary" onClick={() => api.start(m.id)}>
          {t('wait.start')}
        </Button>
      ) : (
        <p className="menu-status" role="status">
          {t('wait.waiting')}
        </p>
      )}
      <Button onClick={api.leave}>{t('wait.leave')}</Button>
      {nav && (
        <Button className="rules-link" onClick={nav.openRules}>
          {t('rules.link')}
        </Button>
      )}
      <SettingsButton gem />
    </>
  );
  return (
    <MenuShell label={t('wait.menu')} greeting={<strong data-i18n-skip>{s.name}</strong>} buttons={buttons} footer={nav?.footer} sheetLabel={t('wait.seats')}>
      <section className="panel span-all">
        {/* offline (specs/017-offline-play): no one else can join, and card packs need the server */}
        {OFFLINE_MODE ? (
          <p className="muted small">{t('offline.unavailable.invite')}</p>
        ) : (
          <p className="muted small">
            {t('wait.invite')} <code className="selectable">{link}</code>
          </p>
        )}
        <h3>{t('wait.seats')}</h3>
        <ul className="seats">
          {m.seats.map((seat, i) => (
            <li key={i} className={`seat ${seat.kind}`}>
              <span className="seatno">{i + 1}</span>
              {seat.kind === 'human' && (
                <span>
                  {seat.name} {seat.guestId === m.hostId && <em className="muted">{t('wait.host')}</em>} {seat.guestId === st.guestId && <em className="muted">{t('wait.you')}</em>}
                  {seat.look && <span className="muted small"> · {describeLook(seat.look)}</span>}
                  {seat.guestId === st.guestId && (
                    <button type="button" className="small" aria-expanded={picking} onClick={() => setPicking((p) => !p)}>
                      {t('wait.changeLook')}
                    </button>
                  )}
                </span>
              )}
              {seat.kind !== 'human' && host && (
                <select
                  aria-label={t('wait.seatLabel', { n: i + 1 })}
                  value={seat.kind === 'ai' ? seat.style : 'open'}
                  onChange={(e) => api.configure(m.id, { seats: [{ index: i, seat: e.target.value }] })}
                >
                  <option value="open">{t('wait.seatOpenHuman')}</option>
                  {STYLES.map((v) => (
                    <option key={v} value={v}>
                      {t(`ai.${v}`)}
                    </option>
                  ))}
                </select>
              )}
              {seat.kind === 'ai' && !host && <span>{t('wait.aiSeat', { name: seat.name, style: seat.style })}</span>}
              {seat.kind === 'open' && !host && <span className="muted">{t('wait.open')}</span>}
            </li>
          ))}
        </ul>
        {picking && mySeat >= 0 && st.look && (
          <Suspense fallback={<Loading label={t('lobby.wizard.loadingPicker')} />}>
            <LookPicker look={m.seats[mySeat].look ?? st.look} onChange={api.setLook} onClose={() => setPicking(false)} />
          </Suspense>
        )}

        <h3>{t('wait.rules')}</h3>
        <div className="grid2">
          <label>
            {t('lobby.create.players')}
            <select disabled={!host} value={s.maxPlayers} onChange={(e) => set({ maxPlayers: Number(e.target.value) })}>
              {[2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            {t('lobby.create.side')}
            <select disabled={!host} value={s.side} onChange={(e) => set({ side: e.target.value })}>
              <option value="A">{t('lobby.create.sideA')}</option>
              <option value="B">{t('lobby.create.sideB')}</option>
            </select>
          </label>
          <label>
            {t('wait.victoryPoints')}
            <select disabled={!host} value={s.victoryPoints} onChange={(e) => set({ victoryPoints: Number(e.target.value) })}>
              {[2, 3, 4].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            {t('wait.emptySeats')}
            <select disabled={!host} value={s.aiFill ?? 'none'} onChange={(e) => set({ aiFill: e.target.value === 'none' ? null : e.target.value })}>
              {STYLES.map((v) => (
                <option key={v} value={v}>
                  {t('wait.fillWith', { style: t(`ai.${v}`) })}
                </option>
              ))}
              <option value="none">{t('wait.leaveEmpty')}</option>
            </select>
          </label>
          <label>
            {t('wait.turnLimit')}
            <select disabled={!host} value={s.turnSeconds} onChange={(e) => set({ turnSeconds: Number(e.target.value) })}>
              <option value={0}>{t('wait.noLimit')}</option>
              {[60, 90, 120, 180, 300].map((n) => (
                <option key={n} value={n}>
                  {n / 60 >= 1 && n % 60 === 0 ? t('wait.minutes', { n: n / 60 }) : t('wait.seconds', { n })}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('wait.disconnect')}
            <select disabled={!host} value={s.disconnectPolicy} onChange={(e) => set({ disconnectPolicy: e.target.value })}>
              <option value="ai">{t('wait.disconnectAi')}</option>
              <option value="forfeit">{t('wait.disconnectForfeit')}</option>
            </select>
          </label>
          <label>
            {t('wait.reconnect')}
            <input disabled={!host} type="number" min={5} max={600} value={s.reconnectSeconds} onChange={(e) => set({ reconnectSeconds: Number(e.target.value) })} />
          </label>
        </div>
        {offered.length > 0 && (
          <fieldset className="schools" disabled={!host || !!s.deck}>
            <legend>{t('wait.expansions')}</legend>
            {s.deck && <p className="muted small">{t('wait.deck.noExpansions')}</p>}
            {offered.map((e) => (
              <label key={e} className="check">
                <input
                  type="checkbox"
                  checked={!!s.expansions?.includes(e)}
                  onChange={(ev) => set({ expansions: ev.target.checked ? [...(s.expansions ?? []), e] : (s.expansions ?? []).filter((x) => x !== e) })}
                />{' '}
                {t(`expansion.${e}`)}
                <span className="muted small"> — {t(`expansion.${e}.help`)}</span>
              </label>
            ))}
          </fieldset>
        )}
        {!s.deck && <SpellbookField m={m} host={host} mySeat={mySeat} set={set} draft={(school) => api.draft(m.id, school)} />}
        {!s.spellbook && (
          <fieldset className="schools" disabled={!host}>
            <legend>{t('wait.schools')}</legend>
            <label className="check">
              <input type="radio" checked={!s.schools && !s.deck} onChange={() => set({ schools: null, deck: null })} /> {t('wait.schoolsRandom')}
            </label>
            <label className="check">
              <input type="radio" checked={!s.deck && !!s.schools && s.schools.length === 3} onChange={() => set({ schools: ['Alchemy', 'Elemental', 'Mentalism'], deck: null })} />{' '}
              {t('wait.schoolsChoose')}
            </label>
            <label className="check" title={t('wait.schoolsAllTitle')}>
              <input
                type="radio"
                checked={!s.deck && !!s.schools && s.schools.length === SCHOOLS.length && s.schools.every((x) => SCHOOLS.includes(x))}
                onChange={() => set({ schools: SCHOOLS, deck: null })}
              />{' '}
              {t('wait.schoolsAll')}
            </label>
            <label className="check" title={t('wait.deck.ninth.help')}>
              <input type="radio" checked={!!s.deck} onChange={() => set({ deck: 'ninth-edition', schools: null, spellbook: null })} /> {t('wait.deck.ninth')}
              <span className="muted small"> — {t('wait.deck.ninth.help')}</span>
            </label>
            {s.deck && !NINTH_EDITION.every((k) => s.optionalRules?.[k]) && <p className="muted small">{t('wait.deck.ninthPresetHint')}</p>}
            {s.schools &&
              s.schools.length === 3 &&
              choosable.map((sc) => (
                <label key={sc} className="check">
                  <input
                    type="checkbox"
                    checked={picked.includes(sc)}
                    onChange={(e) => {
                      const next = e.target.checked ? [...picked, sc] : picked.filter((x) => x !== sc);
                      if (next.length > 3) return;
                      setPicked(next);
                      if (next.length === 3) set({ schools: next });
                    }}
                  />{' '}
                  {t(`school.${sc}`)}
                </label>
              ))}
            {s.schools && s.schools.length === 3 && picked.length !== 3 && <span className="muted small">{t('wait.pick3')}</span>}
          </fieldset>
        )}
        {OFFLINE_MODE ? (
          <OfflineDrafts m={m} host={host} set={set} />
        ) : (
          <Suspense fallback={<Loading variant="inline" />}>
            <CustomCardsField m={m} host={host} set={set} />
          </Suspense>
        )}
        <fieldset className="schools" disabled={!host}>
          <legend>{t('wait.optional')}</legend>
          <label className="check" title={t('rule.ninthEdition.help')}>
            <input
              type="checkbox"
              data-preset="ninthEdition"
              checked={NINTH_EDITION.every((k) => s.optionalRules?.[k])}
              onChange={(e) => set({ optionalRules: { ...s.optionalRules, ...Object.fromEntries(NINTH_EDITION.map((k) => [k, e.target.checked])) } })}
            />{' '}
            {t('rule.ninthEdition')}
            <span className="muted small"> — {t('rule.ninthEdition.help')}</span>
          </label>
          {OPTIONAL_RULES.map((key) => (
            <label key={key} className="check" title={t(`rule.${key}.help`)}>
              <input type="checkbox" checked={!!s.optionalRules?.[key]} onChange={(e) => set({ optionalRules: { ...s.optionalRules, [key]: e.target.checked } })} /> {t(`rule.${key}`)}
              <span className="muted small"> — {t(`rule.${key}.help`)}</span>
            </label>
          ))}
          {s.expansions?.includes('bestial-forces') && (
            <label className="check" title={t('rule.minotaurCharge.help')}>
              {t('rule.minotaurCharge')}{' '}
              <select
                value={s.optionalRules?.minotaurCharge ?? 'ask'}
                onChange={(e) => set({ optionalRules: { ...s.optionalRules, minotaurCharge: e.target.value === 'ask' ? undefined : e.target.value } })}
              >
                {(['always', 'ask', 'never'] as const).map((v) => (
                  <option key={v} value={v}>
                    {t(`rule.minotaurCharge.${v}`)}
                  </option>
                ))}
              </select>
              <span className="muted small"> — {t('rule.minotaurCharge.help')}</span>
            </label>
          )}
        </fieldset>
      </section>
    </MenuShell>
  );
}

/** Custom Spellbook (base rulebook p.17, specs/015): the host turns it on and splits the seats into two groups; the
 * groups then take turns choosing schools (three each) for their own deck. */
function SpellbookField({ m, host, mySeat, set, draft }: { m: St['match'] & object; host: boolean; mySeat: number; set: (p: Record<string, unknown>) => void; draft: (school: string) => void }) {
  const s = m.settings;
  const sb = s.spellbook;
  const turn = sb && sb.picks.length < 6 ? ((sb.picks.length % 2) as 0 | 1) : null;
  const taken = new Set(sb?.picks.map((p) => p.school) ?? []);
  const free = selectableSchools(s.expansions).filter((x) => !taken.has(x));
  const myGroup = sb && mySeat >= 0 ? sb.groups[mySeat] : undefined;
  return (
    <fieldset className="schools">
      <legend>{t('wait.spellbook')}</legend>
      <label className="check" title={t('wait.spellbook.help')}>
        <input type="checkbox" disabled={!host} checked={!!sb} onChange={(e) => set({ spellbook: e.target.checked ? { groups: [] } : null })} /> {t('wait.spellbook.on')}
        <span className="muted small"> — {t('wait.spellbook.help')}</span>
      </label>
      {sb &&
        ([0, 1] as const).map((g) => (
          <div key={g} className="small" data-testid={`spellbook-group-${g}`}>
            <strong>{t(g === 0 ? 'wait.spellbook.white' : 'wait.spellbook.black')}</strong>{' '}
            {m.seats.map((seat, i) =>
              (sb.groups[i] ?? i % 2) === g ? (
                <span key={i} className="muted">
                  {seat.kind === 'open' ? t('wait.spellbook.openSeat', { n: i + 1 }) : seat.name}{' '}
                  {host && (
                    <button className="small" onClick={() => set({ spellbook: { groups: m.seats.map((_, j) => (j === i ? 1 - g : (sb.groups[j] ?? j % 2))) } })}>
                      {t('wait.spellbook.move')}
                    </button>
                  )}{' '}
                </span>
              ) : null,
            )}
            <div>
              {t('wait.spellbook.picks', {
                list:
                  sb.picks
                    .filter((p) => p.group === g)
                    .map((p) => t(`school.${p.school}`))
                    .join(', ') || t('wait.spellbook.none'),
              })}
            </div>
          </div>
        ))}
      {sb && turn !== null && myGroup === turn && (
        <div className="small" role="group" aria-label={t('wait.spellbook.yourPick')}>
          {t('wait.spellbook.yourPick')}{' '}
          {free.map((x) => (
            <button key={x} className="small" onClick={() => draft(x)}>
              {t(`school.${x}`)}
            </button>
          ))}
        </div>
      )}
      {sb && turn !== null && myGroup !== turn && <p className="muted small">{t('wait.spellbook.waiting', { group: t(turn === 0 ? 'wait.spellbook.whiteName' : 'wait.spellbook.blackName') })}</p>}
    </fieldset>
  );
}

/**
 * Offline (specs/017-offline-play, decision 7): published packs need the server, but the Card Workshop's drafts can
 * join the deck of a match against the AI here.
 */
function OfflineDrafts({ m, host, set }: { m: NonNullable<St['match']>; host: boolean; set: (patch: Record<string, unknown>) => void }) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    void import('./workshop/drafts')
      .then((d) => d.listDrafts())
      .then(
        (l) => setCount(l.length),
        () => setCount(0),
      );
  }, []);
  const on = m.settings.customCards?.code === DRAFTS_CODE;
  if (count === null) return <Loading variant="inline" />;
  if (!count) return <p className="muted small">{t('offline.unavailable.packs')}</p>;
  return (
    <label className="check">
      <input type="checkbox" checked={on} disabled={!host} onChange={(e) => set({ customCards: e.target.checked ? { code: DRAFTS_CODE, mode: 'addToDeck' } : null })} />{' '}
      {t('offline.drafts.use', { n: count })}
      {on && m.custom && <span className="muted small"> {t('offline.drafts.inDeck', { n: m.custom.count })}</span>}
    </label>
  );
}
