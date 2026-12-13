// Shared by the pseudo-locale soaks (pseudo.mjs, tutorial.mjs): English left on screen and clipped text.
/** English left on the page: whole ASCII words of 3+ letters (pseudo accents every word of every message). */
export const scan = (page, where) =>
  page.evaluate((where) => {
    const SKIP = 'code, pre, script, style, .version, [data-i18n-skip]';
    const names = new Set([...document.querySelectorAll('.player strong, .seat span, .players strong')].flatMap((e) => e.textContent.split(/[^\p{L}]+/u)));
    const english = (text) =>
      text
        .split(/[^\p{L}]+/u)
        .filter(
          (w) =>
            w.length >= 3 &&
            /^[A-Za-z]+$/.test(w) &&
            !names.has(w) &&
            !/^(and|or|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|AM|PM|Wiz|War|WebGL|Mordrax|Zephyria|Grimbald|Ostara|Quill|Vesper|Thorne|Ysolde|Wizard|Tom|Jolly)$/.test(w),
        );
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest(SKIP) || !el.checkVisibility?.()) continue;
      const w = english(n.textContent);
      if (w.length) found.push(`text "${n.textContent.trim().slice(0, 80)}" <- ${w.join(' ')}`);
    }
    for (const el of document.querySelectorAll('[title], [aria-label], [placeholder], img[alt]')) {
      if (el.closest(SKIP)) continue;
      for (const a of ['title', 'aria-label', 'placeholder', 'alt']) {
        const v = el.getAttribute(a);
        const w = v ? english(v) : [];
        if (w.length) found.push(`${a} "${v.slice(0, 80)}" <- ${w.join(' ')}`);
      }
    }
    // clipped text: a box narrower than its content that hides the rest
    for (const el of document.querySelectorAll('button, label, .tag, .badge, h1, h2, h3, legend, .menu-item, .chip')) {
      if (!el.checkVisibility?.() || el.closest(SKIP)) continue;
      const cs = getComputedStyle(el);
      // visually hidden on purpose (.sr-only and friends: a 1px box, clipped away), read only by screen readers
      const r = el.getBoundingClientRect();
      if (el.matches('.sr-only, .visually-hidden') || (r.width <= 1 && r.height <= 1) || (cs.clip && cs.clip !== 'auto') || /inset\(50%|rect\(0/.test(cs.clipPath)) continue;
      if ((cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap') && el.scrollWidth > el.clientWidth + 2)
        found.push(`clipped <${el.tagName.toLowerCase()} class="${el.className}">: "${el.textContent.trim().slice(0, 60)}"`);
    }
    // fields squeezed by long labels beside them
    for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), select')) {
      if (el.checkVisibility?.() && el.getBoundingClientRect().width < 80) found.push(`squeezed <${el.tagName.toLowerCase()}> (${Math.round(el.getBoundingClientRect().width)}px wide)`);
    }
    return [...new Set(found)].map((f) => `${where}: ${f}`);
  }, where);
