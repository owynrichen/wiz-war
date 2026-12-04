/** Problems with a dialog's tab row: any tab or visible scroll arrow outside the dialog's painted panel (1 px slack). */
export function tabRowInside(dialog) {
  return dialog.evaluate((d) => {
    const frame = d.querySelector('.ui-panel').getBoundingClientRect();
    const out = [];
    for (const el of d.querySelectorAll('.ui-tabbar, .ui-tabscroll:not([hidden])')) {
      const r = el.getBoundingClientRect();
      if (r.left < frame.left - 1 || r.right > frame.right + 1 || r.top < frame.top - 1)
        out.push(
          `${el.className} at ${Math.round(r.left)}–${Math.round(r.right)}, ${Math.round(r.top)} outside the panel ${Math.round(frame.left)}–${Math.round(frame.right)}, ${Math.round(frame.top)}`,
        );
    }
    return out;
  });
}
