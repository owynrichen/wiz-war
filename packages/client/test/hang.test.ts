import { afterEach, describe, expect, it } from 'vitest';
import { checkReply, HANG_EVERY_MS, HANG_MAX, noteAnswered, noteAwaiting, noteFrame, noteHang, onHang, REPLY_MS, resetHang } from '../src/diagnostics';

// wiz-war-4fo: offer "Report a problem" after a hang, rarely

describe('hang detection', () => {
  afterEach(() => resetHang());

  it('a message with no reply in 15 s is a hang; a reply in time is not', () => {
    const seen: string[] = [];
    onHang((k) => seen.push(k));
    noteAwaiting(0);
    noteAnswered();
    checkReply(REPLY_MS + 1);
    expect(seen).toEqual([]);
    noteAwaiting(1000);
    noteAwaiting(5000); // the oldest counts
    checkReply(REPLY_MS + 999);
    expect(seen).toEqual([]);
    checkReply(REPLY_MS + 1000);
    expect(seen).toEqual(['no_reply']);
  });

  it('a run of very long frames is a freeze', () => {
    const seen: string[] = [];
    onHang((k) => seen.push(k));
    for (let i = 0; i < 8; i++) noteFrame(400, 1_000_000 + i * 500);
    expect(seen).toEqual(['frozen']);
  });

  it('is offered at most once every 10 minutes and twice a page', () => {
    const seen: string[] = [];
    onHang((k) => seen.push(k));
    expect(noteHang('frozen', 0)).toBe(true);
    expect(noteHang('frozen', HANG_EVERY_MS - 1)).toBe(false);
    expect(noteHang('no_reply', HANG_EVERY_MS)).toBe(true);
    expect(noteHang('no_reply', 10 * HANG_EVERY_MS)).toBe(false);
    expect(seen).toHaveLength(HANG_MAX);
  });

  it('nothing is counted without a listener', () => {
    expect(noteHang('frozen', 0)).toBe(false);
  });
});
