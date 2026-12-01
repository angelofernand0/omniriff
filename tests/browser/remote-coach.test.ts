import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coachConfig, RemoteCoach, saveCoachConfig } from '../../dashboard/browser/coach/remote-coach';

describe('public hosted coach connection', () => {
  let saved: Map<string, string>;
  beforeEach(() => {
    saved = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    });
    vi.stubEnv('VITE_COACH_SERVER', 'wss://configured.example/coach');
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('uses the environment server without asking for or returning credentials', () => {
    expect(coachConfig(new URLSearchParams())).toEqual({ url: 'wss://configured.example/coach' });
    saveCoachConfig(' wss://custom.example/coach ');
    expect(coachConfig(new URLSearchParams())).toEqual({ url: 'wss://custom.example/coach' });
  });

  it('removes old saved passcodes and cleans legacy links without retaining their key', () => {
    saved.set('omniriff.coachKey', 'old-passcode');
    saved.set('omniriff.devDemoKey', 'old-passcode');
    vi.stubGlobal('location', { href: 'https://omniriff.vercel.app/?coachkey=old-passcode&source=live' });
    const replaceState = vi.fn();
    vi.stubGlobal('history', { replaceState });
    expect(coachConfig(new URLSearchParams('coachkey=old-passcode&source=live')))
      .toEqual({ url: 'wss://configured.example/coach' });
    expect(saved.has('omniriff.coachKey')).toBe(false);
    expect(saved.has('omniriff.devDemoKey')).toBe(false);
    const clean = replaceState.mock.calls[0][2] as URL;
    expect(clean.searchParams.has('coachkey')).toBe(false);
    expect(clean.searchParams.get('source')).toBe('live');
  });

  it('migrates only the retired paid coach service to the configured default', () => {
    const retired = 'wss://coach-production-73284aee.up.railway.app/coach';
    saved.set('omniriff.coachServer', retired);
    expect(coachConfig(new URLSearchParams())).toEqual({ url: 'wss://configured.example/coach' });
    expect(saved.has('omniriff.coachServer')).toBe(false);
    expect(coachConfig(new URLSearchParams({ coachserver: retired })))
      .toEqual({ url: 'wss://configured.example/coach' });
    expect(coachConfig(new URLSearchParams({ coachserver: 'wss://custom.example/coach' })))
      .toEqual({ url: 'wss://custom.example/coach' });
  });

  it('sends only a credential-free protocol hello', () => {
    const events = new Map<string, () => void>();
    const send = vi.fn();
    vi.stubGlobal('WebSocket', class {
      send = send;
      addEventListener(type: string, cb: () => void) { events.set(type, cb); }
    });
    vi.stubGlobal('window', { addEventListener: vi.fn(), clearInterval: vi.fn(), setInterval: vi.fn() });
    const adapter = () => ({ audio: { onTake: vi.fn() }, tracker: {} });
    const manager = { onState: vi.fn(), onHand: vi.fn(), live: adapter(), simulator: adapter() };
    new RemoteCoach({ url: 'wss://configured.example/coach' }, manager as any).socket();
    events.get('open')!();
    expect(send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ type: 'omniriff.hello' }));
  });
});
