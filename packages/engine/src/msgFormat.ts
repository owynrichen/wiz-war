// The ICU-lite message formatter (msg.ts), on its own so the client's first screen can format messages without
// the engine's message catalogue and card data (wiz-war-pjh.5).
type Node = string | { arg: string; kind?: 'plural' | 'select'; cases?: Record<string, Node[]> };

function parse(msg: string): Node[] {
  let i = 0;
  const nodes = (): Node[] => {
    const out: Node[] = [];
    let text = '';
    while (i < msg.length && msg[i] !== '}') {
      if (msg[i] === '{') {
        if (text) out.push(text);
        text = '';
        i++;
        out.push(argument());
      } else text += msg[i++];
    }
    if (text) out.push(text);
    return out;
  };
  const argument = (): Node => {
    const head = msg.slice(i).match(/^\s*([\w.]+)\s*(?:,\s*(plural|select)\s*,)?/)!;
    i += head[0].length;
    if (!head[2]) {
      i = msg.indexOf('}', i) + 1;
      return { arg: head[1] };
    }
    const cases: Record<string, Node[]> = {};
    for (;;) {
      const mm = msg.slice(i).match(/^\s*(=?[\w-]+)\s*\{/);
      if (!mm) break;
      i += mm[0].length;
      cases[mm[1]] = nodes();
      i++; // the case's }
    }
    i = msg.indexOf('}', i) + 1;
    return { arg: head[1], kind: head[2] as 'plural' | 'select', cases };
  };
  return nodes();
}

const parsed = new Map<string, Node[]>();
const plurals = new Map<string, Intl.PluralRules>();

/** Format an ICU-style message: {arg}, {n, plural, =0 {...} one {# x} other {# xs}}, {x, select, a {...} other {...}}. */
export function formatMessage(msg: string, params: Record<string, unknown>, tag: string, num: (n: number) => string, lit: (text: string) => string = (x) => x): string {
  let ast = parsed.get(msg);
  if (!ast) parsed.set(msg, (ast = parse(msg)));
  let rules = plurals.get(tag);
  if (!rules) plurals.set(tag, (rules = new Intl.PluralRules(tag)));
  const render = (ns: Node[], hash?: string): string =>
    ns
      .map((n) => {
        if (typeof n === 'string') return hash !== undefined ? lit(n).replace(/#/g, hash) : lit(n);
        const v = params[n.arg];
        if (!n.kind) return v === undefined ? `{${n.arg}}` : typeof v === 'number' ? num(v) : String(v);
        const cases = n.cases ?? {};
        if (n.kind === 'plural') {
          const x = Number(v);
          return render(cases[`=${x}`] ?? cases[rules!.select(x)] ?? cases.other ?? [], num(x));
        }
        return render(cases[String(v)] ?? cases.other ?? [], hash);
      })
      .join('');
  return render(ast);
}
