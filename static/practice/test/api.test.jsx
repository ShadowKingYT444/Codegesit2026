// Polling backoff for a practice turn: 1 s, 2 s, then 4 s; reset when the turn changes; paused while the tab is hidden.
// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { waitForTurn, POLL } from '../src/api.js';

const seq = (list) => { let i = 0; const calls = []; return { calls, get: async (id) => { calls.push(id); return { turn: { status: list[Math.min(i++, list.length - 1)] } }; } }; };
let vis = 'visible';
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis });
afterEach(() => { vis = 'visible'; });

describe('waitForTurn', () => {
  it('backs off 1 s, 2 s, 4 s (cap) and resets to 1 s when the status changes', async () => {
    const s = seq(['pending', 'pending', 'pending', 'pending', 'replied', 'replied', 'done']);
    const delays = [];
    const r = await waitForTurn('u1', { grade: true, get: s.get, wait: async (ms) => { delays.push(ms); } });
    expect(r.turn.status).toBe('done');
    expect(delays).toEqual([1000, 2000, 4000, 4000, 1000, 2000]);
    expect(POLL).toEqual({ base: 1000, cap: 4000 });
  });

  it('returns at the reply when the grade is not wanted', async () => {
    const s = seq(['pending', 'replied']);
    const delays = [];
    const r = await waitForTurn('u1', { get: s.get, wait: async (ms) => { delays.push(ms); } });
    expect(r.turn.status).toBe('replied');
    expect(delays).toEqual([1000]);
  });

  it('makes no call while the tab is hidden and goes on when it is visible again', async () => {
    vis = 'hidden';
    const s = seq(['done']);
    const p = waitForTurn('u1', { get: s.get, wait: async () => {} });
    await new Promise((r) => setTimeout(r, 20));
    expect(s.calls.length).toBe(0);
    vis = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect((await p).turn.status).toBe('done');
    expect(s.calls).toEqual(['u1']);
  });

  it('gives up after max', async () => {
    const s = seq(['pending']);
    await expect(waitForTurn('u1', { max: 2500, get: s.get, wait: async () => {} })).rejects.toThrow(/taking too long/);
  });
});
