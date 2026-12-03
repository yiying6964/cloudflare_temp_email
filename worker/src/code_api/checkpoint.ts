type Scope = { id: string; hash: string; account: string };
export type Checkpoint = { version: 1; policy: string; account: string; site_origin: string; after_id: number; not_before: string; expires_at: string };
const context = new TextEncoder().encode('aisz-code-api:checkpoint:v1');
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export function siteOrigin(value: unknown): string | undefined {
    if (typeof value !== 'string' || value.length > 500) return undefined;
    try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return undefined;
        return url.origin;
    } catch { return undefined; }
}
async function key(scope: Scope) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('checkpoint-key\0' + scope.hash));
    return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function createCheckpoint(scope: Scope, origin: string, afterId: number, now: number) {
    const value: Checkpoint = { version: 1, policy: scope.id, account: scope.account, site_origin: origin, after_id: afterId,
        not_before: new Date(Math.floor(now / 1000) * 1000 + 2000).toISOString(), expires_at: new Date(now + 300000).toISOString() };
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context }, await key(scope), new TextEncoder().encode(JSON.stringify(value)));
    return { checkpoint: encode(iv) + '.' + encode(new Uint8Array(encrypted)), not_before: value.not_before, expires_at: value.expires_at };
}
export async function openCheckpoint(input: unknown, scope: Scope, origin: string, now: number): Promise<Checkpoint | undefined> {
    if (typeof input !== 'string' || input.length > 2000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(input)) return undefined;
    try {
        const [nonce, body] = input.split('.');
        const iv = decode(nonce);
        if (iv.length !== 12) return undefined;
        const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: context }, await key(scope), decode(body));
        const value: Checkpoint = JSON.parse(new TextDecoder().decode(plaintext));
        if (value.version !== 1 || value.policy !== scope.id || value.account !== scope.account || value.site_origin !== origin
            || !Number.isSafeInteger(value.after_id) || value.after_id < 0 || !Number.isFinite(Date.parse(value.not_before))
            || Date.parse(value.not_before) > now + 5000 || !Number.isFinite(Date.parse(value.expires_at))
            || Date.parse(value.expires_at) <= now || Date.parse(value.expires_at) > now + 305000) return undefined;
        return value;
    } catch { return undefined; }
}
export async function messageIdentity(scope: Scope, id: number, received: string) {
    const signingKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(scope.hash), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = await crypto.subtle.sign('HMAC', signingKey, new TextEncoder().encode(JSON.stringify(['code-message-v1', scope.id, scope.account, id, received])));
    return encode(new Uint8Array(signature));
}
export function matchesSite(mail: { sender: string; text: string; html: string }, origin: string): boolean {
    const host = new URL(origin).hostname.toLowerCase();
    if (mail.sender.trim().toLowerCase().split('@').at(-1) === host) return true;
    // Do not guess parent domains, brands or display names, and never fetch mail links.
    const links = (mail.text + '\n' + mail.html).match(/https:\/\/[^\s<>"']+/gi) || [];
    return links.some(link => {
        try { const url = new URL(link.replace(/&amp;/gi, '&')); return !url.username && !url.password && url.origin === origin; }
        catch { return false; }
    });
}
