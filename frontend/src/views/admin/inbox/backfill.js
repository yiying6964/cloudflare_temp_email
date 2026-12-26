// The first request shows a usable page. Up to eleven cursor-only passes
// follow it before the next full page reconciles new arrivals and other tabs.
export const MAX_ROUNDS = 12;
export async function backfill(page, step, stopped, progress) {
    let { before, pending } = page;
    for (let pass = 1; pass < 12 && pending > 12 && before > 1; pass++) {
        if (stopped()) break;
        const result = await step(before);
        if (stopped()) break;
        if (!Number.isSafeInteger(result?.inserted) || result.inserted < 0 || result.inserted > 12
            || (result.before !== null && (!Number.isSafeInteger(result.before)
                || result.before < 1 || result.before >= before))) throw new Error('Invalid sync result');
        if (!result.inserted) break;
        pending -= result.inserted;
        progress(pending);
        before = result.before;
    }
}
