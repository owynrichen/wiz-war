// Link previews (wiz-war-op7): index.html carries Open Graph / Twitter tags with absolute URLs, and the share image,
// icons and web app manifest exist at the right sizes.
import { describe, expect, it } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CLIENT = fileURLToPath(new URL('..', import.meta.url));
const html = readFileSync(CLIENT + 'index.html', 'utf8');
const meta = (attr: string, key: string) => html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1];
const pub = (p: string) => CLIENT + 'public/' + p.replace(/^\//, '');

/** Width and height of a PNG (IHDR) or baseline/progressive JPEG (SOFn). */
function size(file: string): [number, number] {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  for (let i = 2; i < b.length;) {
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('no size in ' + file);
}

describe('link previews', () => {
  it('has the Open Graph and Twitter tags with absolute https URLs', () => {
    for (const k of ['og:title', 'og:description', 'og:type', 'og:url', 'og:site_name', 'og:image', 'og:image:alt', 'og:locale']) expect(meta('property', k), k).toBeTruthy();
    for (const k of ['description', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt']) expect(meta('name', k), k).toBeTruthy();
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
    for (const k of ['og:url', 'og:image']) expect(meta('property', k)).toMatch(/^https:\/\/[^/]+\//);
    expect(meta('name', 'twitter:image')).toMatch(/^https:\/\//);
    expect(html).toMatch(/<link rel="canonical" href="https:\/\//);
    expect([meta('property', 'og:image:width'), meta('property', 'og:image:height')]).toEqual(['1200', '630']);
  });

  it('ships a 1200x630 share image under 300 KB and the icons it links', () => {
    const og = pub(new URL(meta('property', 'og:image')!).pathname);
    expect(size(og)).toEqual([1200, 630]);
    expect(statSync(og).size).toBeLessThan(300 * 1024);
    for (const [, href] of html.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="([^"]+)"/g)) expect(statSync(pub(href)).size).toBeGreaterThan(0);
    expect(size(pub('icons/apple-touch-icon.png'))).toEqual([180, 180]);
    const manifest = JSON.parse(readFileSync(pub('site.webmanifest'), 'utf8'));
    expect(manifest).toMatchObject({ name: 'Wiz-War', short_name: 'Wiz-War', display: 'standalone', start_url: '/' });
    for (const icon of manifest.icons) {
      const [w, h] = size(pub(icon.src));
      expect(`${w}x${h}`).toBe(icon.sizes);
      expect(statSync(pub(icon.src)).size).toBeLessThan(200 * 1024);
    }
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  });
});
