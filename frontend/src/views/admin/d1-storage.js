// Display settings only. Selecting a plan does not change Cloudflare billing.
export const storageLimits = Object.freeze({ free: 500 * 1024 ** 2, paid: 10 * 1024 ** 3 });

export function storageStatus(percent) {
    if (percent >= 90) return 'error';
    if (percent >= 75) return 'warning';
    return 'success';
}

export function displayBytes(bytes, unavailable = '—') {
    if (!Number.isSafeInteger(bytes) || bytes < 0) return unavailable;
    if (bytes < 1024) return bytes + ' B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const unit = Math.min(Math.floor(Math.log2(bytes) / 10), units.length - 1);
    const value = bytes / 1024 ** unit;
    return value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2) + ' ' + units[unit];
}
