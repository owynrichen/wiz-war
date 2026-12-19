# Localization

Everything a player sees can be shown in another language (specs/005-localization). New features must keep it that
way from the start (constitution III).

## Where text lives

| Text | In code | English source |
|---|---|---|
| Interface (screens, buttons, tooltips, screen-reader labels) | `t('area.key', { name })` (`packages/client/src/i18n.ts`) | `data/locales/en.ui.json` |
| Library entries | `t('library.…')` | `data/locales/en.library.json` (registered by `libraryText.ts`, with the Library chunks, not the first screen) |
| Rules reference | `t('rules.…')` | `data/locales/en.rules.json` (registered by `rulesText.ts` with `rulesData`; `rules.link` and `rules.opening`, shown on the first screen, are in `en.ui.json`); the Overview, Turn and 3D table figures' text in `data/locales/en.rules-figures.json` (registered by `rulesFiguresData.ts`, with the rules chunk) |
| Card Workshop | `t('workshop.…')` | `data/locales/en.workshop.json` (registered by `workshop/Workshop.tsx`, with its chunk) and `en.sandbox.json` (the sandbox's result panel and set-ups, registered by their lazy chunks) and `en.workshopui.json` (the redesigned editor, controls and preview, registered by the editor's lazy chunk, `workshop/Editor.tsx`) and `en.fx.json` (the look-in-play picker and its validation messages, registered by `workshop/FxPicker.tsx`); player-made card names and text are the author's, shown as written with `dir="auto"`; text left to the game is generated in the reader's language (`workshop/customCards.ts`; a building-block card's sentences are engine messages `custom.text.*` in `data/locales/engine/en.custom.json`) |
| Card names, rules text, traits, labels | `cardName(id)`, `cardRulesText(id)`, … | `data/locales/en.json` (generated: `npm run locale:extract`) |
| Engine log lines, action labels, prompts, options, rule errors | `log(s, type, m('log.…', params))`, `fail(m('error.…'))`, `label: m('action.…')` | `data/locales/engine/en.*.json` |
| Server errors | `new RuleError(msg('server.…'))` | `data/locales/engine/en.server.json` |

Engine messages travel as `{ key, params }` next to their English text (`text`, `label`, `prompt`); the client shows
them with `engineText(x)` / `msgText(msg)` in the player's language. `card(defId)`, `list([...])` and
`objectMsg(kind)` are placeholders the client renders itself. Never paste a message into a template string: the
engine throws "Message spliced into text" if one turns up as `[object Object]`.

## Writing messages

- ICU-style: `{name}`, `{n, plural, =0 {none} one {# card} other {# cards}}`, `{kind, select, door {…} other {…}}`.
- Names, numbers and other messages are placeholders, so translators can reorder the sentence. Don't build a
  sentence from pieces in code.
- Numbers, dates and lists: `formatNumber`, `formatDate`, `formatList`.
- Layout: logical CSS (`margin-inline-start`, `inset-inline-end`, `text-align: start`), so right-to-left languages
  mirror; give fields a minimum width so 35% longer labels wrap instead of squeezing them.
- Ids, file paths and other data shown in tools: mark the element `data-i18n-skip`.

## Checking

- `npm test` includes:
  - `rawStrings.test.ts`: no raw English in components;
  - `i18n.test.ts`: the formatter, and the key check (missing, extra, changed placeholders);
  - `messages.test.ts`: every engine log line, action, prompt and option in random games is keyed, and its English
    matches;
  - `pseudoSoak.test.ts`: AI games rendered in `pseudo` and `pseudo-rtl` leave no English (`SOAK_GAMES=40` for a
    longer run).
- `npm run build && npm run soak:i18n`: a real browser walks the lobby, waiting room, a whole match (2D and 3D),
  prompts, the end of the game, the replay and the Library in both test languages. It reports English left on
  screen, clipped text (visually hidden `.sr-only` text is clipped on purpose and skipped), squeezed fields, and a layout that didn't mirror. `OUT=dir` saves screenshots.
- `node tools/e2e-all.mjs workshopPseudo workshopPseudoRtl` (and their phone runs): the Card Workshop's sections, menus and preview in both test languages, failing on English left, clipped text, a page wider than the screen or a wrong direction.
- Try it yourself: `?lang=pseudo` (accented and ~35% longer) or `?lang=pseudo-rtl` (the same, right to left).

## Adding a language

Add `data/locales/<tag>.ui.json`, `<tag>.library.json`, `<tag>.json` (cards) and `engine/<tag>.*.json` with the same
keys, and register the bundle in `i18n.ts` (`BUNDLES`). Missing keys fall back to English and are listed by the key
check. The player's choice is kept in the browser and on their profile.
