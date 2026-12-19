// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadTurnstile } from '../turnstile';

afterEach(() => {
    document.head.replaceChildren();
    delete window.turnstile;
    vi.useRealTimers();
});

describe('on-demand challenge script', () => {
    it('starts with no script and shares one download across concurrent widgets', async () => {
        expect(document.querySelector('script')).toBeNull();
        const first = loadTurnstile();
        const second = loadTurnstile();
        const scripts = document.head.querySelectorAll('script');
        expect(scripts).toHaveLength(1);
        window.turnstile = { render: vi.fn() };
        scripts[0].dispatchEvent(new Event('load'));
        expect(await first).toBe(window.turnstile);
        expect(await second).toBe(window.turnstile);
        expect(await loadTurnstile()).toBe(window.turnstile);
        expect(document.querySelectorAll('script')).toHaveLength(1);
    });
    it('allows a fresh request after failure or timeout', async () => {
        vi.useFakeTimers();
        const first = loadTurnstile();
        document.querySelector('script').dispatchEvent(new Event('error'));
        await expect(first).rejects.toThrow('unavailable');
        expect(document.querySelector('script')).toBeNull();
        const second = expect(loadTurnstile()).rejects.toThrow('unavailable');
        await vi.advanceTimersByTimeAsync(15000);
        await second;
        expect(document.querySelector('script')).toBeNull();
    });
});
