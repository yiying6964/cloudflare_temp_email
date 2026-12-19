export function isWebLink(value) {
    if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return false;
    try {
        const url = new URL(value);
        return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
        return false;
    }
}
