import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('first-visit quick start', () => {
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); });

  it('shows once and remembers the visit across page loads', async () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key), setItem: (key: string, value: string) => saved.set(key, value) });
    const first = await import('../../dashboard/browser/onboarding');
    expect(first.shouldShowQuickStart()).toBe(true);
    first.rememberQuickStart();
    expect(first.shouldShowQuickStart()).toBe(false);
    vi.resetModules();
    const returning = await import('../../dashboard/browser/onboarding');
    expect(returning.shouldShowQuickStart()).toBe(false);
  });

  it('keeps the guide optional if storage is blocked', async () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    const guide = await import('../../dashboard/browser/onboarding');
    expect(guide.shouldShowQuickStart()).toBe(true);
    expect(() => guide.rememberQuickStart()).not.toThrow();
    expect(guide.shouldShowQuickStart()).toBe(false);
  });
});
