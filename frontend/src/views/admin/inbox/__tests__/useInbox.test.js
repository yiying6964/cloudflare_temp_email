// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref } from 'vue';
import { useInbox } from '../useInbox';

const { request, parse, release, notices } = vi.hoisted(() => ({
    request: vi.fn(), parse: vi.fn(), release: vi.fn(),
    notices: { error: vi.fn(), warning: vi.fn(), success: vi.fn() },
}));
vi.mock('@/api', () => ({ api: { fetch: request } }));
vi.mock('@/utils/email-parser', () => ({ processItem: parse, releaseAttachments: release }));
vi.mock('@/i18n/app', () => ({ useScopedI18n: () => ({ t: key => key }) }));
vi.mock('naive-ui', () => ({ useMessage: () => notices }));
vi.mock('@/store', () => ({ useGlobalState: () => settings }));

const row = (id, extra = {}) => ({
    id, entry_key: 'key-' + id, subject: 'Subject ' + id, starred: 0, is_unread: 1,
    address: 'inbox@example.com', account_status: 'identified', forwarding_account: 'source@example.org', ...extra,
});
const overview = (results, fields = {}) => ({
    results, count: results.length, counts: { all: results.length }, addresses: [], accounts: [],
    pending: 0, head: results[0]?.entry_key || 'empty', ...fields,
});
const original = id => ({ id, raw: 'original ' + id });
function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}
const queryCalls = () => request.mock.calls.filter(([path]) => path.endsWith('/query'))
    .map(([, options]) => JSON.parse(options.body));
const originals = () => request.mock.calls.filter(([path]) => path.includes('?key='));
const settle = async () => {
    await nextTick();
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
};
let app, box, settings, fetchList, items, syncBatch;
async function start({ compact = false, auto = false } = {}) {
    settings.autoRefresh.value = auto;
    vi.stubGlobal('matchMedia', () => ({
        matches: compact, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }));
    app = createApp({ setup() {
        box = useInbox();
        return () => h('div');
    } });
    app.mount(document.createElement('div'));
    await settle();
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    settings = { autoRefresh: ref(false), configAutoRefreshInterval: ref(30),
        mailListView: ref(false), openSettings: ref({ enableMailReadStatus: true }) };
    items = [row(3), row(2), row(1)];
    fetchList = () => overview(items);
    syncBatch = () => { throw new Error('Unexpected sync request'); };
    request.mockImplementation(async (path, options) => {
        if (path.endsWith('/query')) return fetchList(JSON.parse(options.body));
        if (path.endsWith('/sync')) return syncBatch(JSON.parse(options.body));
        if (path.endsWith('/actions')) return { changed: JSON.parse(options.body).items.length };
        if (path.includes('?key=')) return original(Number(path.split('/').at(-1).split('?')[0]));
        if (path === '/admin/forwarding_accounts') return { success: true };
        throw new Error('Unexpected request: ' + path);
    });
    parse.mockImplementation(async email => ({ ...email, message: email.raw }));
});
afterEach(() => {
    app?.unmount();
    app = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('private inbox data lifecycle', () => {
    it('opens just one original in split view; a refresh preserves the selected mail without re-parsing it', async () => {
        await start();
        expect(queryCalls()[0].sync).toBe(true);
        expect(originals()).toHaveLength(1);
        expect(box.active.id).toBe(3);
        await box.open(box.rows[1]);
        const detail = box.detail;
        items = [row(4), row(3), row(2, { starred: 1 })];
        await box.refresh();
        expect(box.active).toMatchObject({ id: 2, starred: 1 });
        expect(box.detail).toBe(detail);
        expect(box.position).toBe(3);
        expect(originals()).toHaveLength(2);
        expect(request.mock.calls.some(([path]) => path.endsWith('/actions'))).toBe(false);
    });

    it('does not load any original on a phone until opened, and revokes it when returning', async () => {
        await start({ compact: true });
        expect(box.split).toBe(false);
        expect(originals()).toHaveLength(0);
        await box.open(box.rows[0]);
        expect(box.detail.id).toBe(3);
        box.clearDetail();
        expect(release).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));
        expect(box.active).toBeNull();
    });

    it('aborts obsolete searches and ignores a late success from another source', async () => {
        await start();
        const older = deferred();
        fetchList = input => input.account === 'old@example.org' ? older.promise : overview([row(9)]);
        const old = box.change({ account: 'old@example.org' });
        const firstSignal = request.mock.calls.at(-1)[1].signal;
        await box.change({ account: 'new@example.org', q: '测试' });
        expect(firstSignal.aborted).toBe(true);
        older.resolve(overview([row(8)]));
        await old;
        await settle();
        expect(box.rows.map(item => item.id)).toEqual([9]);
        expect(box.detail.id).toBe(9);
        expect(box.loading).toBe(false);
        expect(queryCalls().at(-1)).toMatchObject({ q: '测试', account: 'new@example.org', page: 1 });
    });

    it('releases attachments created after a selection changed and on unmount', async () => {
        await start();
        const stale = deferred();
        parse.mockImplementationOnce(() => stale.promise);
        const pending = box.open(items[1]);
        await settle();
        await box.open(items[2]);
        stale.resolve({ id: 2, message: 'stale' });
        await pending;
        expect(box.detail.id).toBe(1);
        expect(release).toHaveBeenCalledWith({ id: 2, message: 'stale' });
        app.unmount();
        app = null;
        expect(release).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    });

    it('recovers from failed details and never substitutes an unrelated message', async () => {
        await start({ compact: true });
        request.mockResolvedValueOnce(original(999));
        await box.open(items[0]);
        expect(box.detailFailed).toBe(true);
        expect(box.detail).toBeNull();
        await box.open(items[0]);
        expect(box.detailFailed).toBe(false);
        expect(box.detail.id).toBe(3);
    });

    it('retains the eight-pass fallback with an older server', async () => {
        let remaining = 9;
        fetchList = () => overview(items, { pending: --remaining });
        await start();
        expect(queryCalls()).toHaveLength(8);
        expect(box.overview.pending).toBe(1);
        expect(box.syncing).toBe(false);
        expect(originals()).toHaveLength(1);
        await box.refresh();
        expect(box.overview.pending).toBe(0);
    });

    it('indexes older pages using exclusive cursors without repeatedly downloading the visible page', async () => {
        let pending = 46;
        let before = 200;
        fetchList = () => {
            pending = Math.max(0, pending - 12);
            return overview(items, { pending, before });
        };
        syncBatch = vi.fn(input => {
            expect(input).toEqual({ before });
            pending -= 12;
            before -= 12;
            return { before, inserted: 12 };
        });
        await start();
        expect(syncBatch).toHaveBeenCalledTimes(2);
        expect(queryCalls()).toHaveLength(2);
        expect(box.remaining).toBe(0);
        expect(box.syncing).toBe(false);
        expect(originals()).toHaveLength(1);
    });

    it('pauses backfill, keeps the list usable and ignores an aborted progress response', async () => {
        const slow = deferred();
        fetchList = () => overview(items, { before: 50, pending: 36 });
        syncBatch = () => slow.promise;
        await start({ auto: true });
        expect(box.syncing).toBe(true);
        const options = request.mock.calls.find(([path]) => path.endsWith('/sync'))[1];
        box.pauseSync();
        expect(options.signal.aborted).toBe(true);
        slow.resolve({ before: 38, inserted: 12 });
        await settle();
        expect(box.remaining).toBe(36);
        expect(box.syncing).toBe(false);
        expect(box.detail.id).toBe(3);
        await vi.advanceTimersByTimeAsync(60000);
        expect(queryCalls()).toHaveLength(1);
        await box.change({ folder: 'unread' });
        expect(queryCalls().at(-1).sync).toBe(false);
        fetchList = () => overview(items);
        await box.refresh();
        expect(box.syncPaused).toBe(false);
        expect(box.overview.pending).toBe(0);
        expect(box.loadFailed).toBe(false);
    });

    it('guards against non-advancing cursors and keeps the readable page on a failed sync', async () => {
        fetchList = () => overview(items, { before: 50, pending: 36 });
        syncBatch = () => ({ before: 50, inserted: 12 });
        await start();
        expect(box.loadFailed).toBe(true);
        expect(box.active.id).toBe(3);
        expect(queryCalls()).toHaveLength(1);
    });

    it('keeps the nearest message after a deletion instead of returning to the top', async () => {
        await start();
        await box.open(items[1]);
        const removed = items[1];
        items = [items[0], items[2]];
        await box.runAction('delete', [removed]);
        expect(box.active.id).toBe(1);
        expect(box.position).toBe(2);
    });

    it('preserves a failed batch selection and sends only bounded entry references on retry', async () => {
        await start();
        box.toggleSelection(items[0]);
        box.toggleSelection(items[2]);
        request.mockRejectedValueOnce(new Error('network'));
        await box.runAction('star', box.selection);
        expect(notices.error).toHaveBeenCalledWith('actionFailed');
        expect(box.selection).toHaveLength(2);
        request.mockResolvedValueOnce({ changed: 1 });
        await box.runAction('star', box.selection);
        expect(notices.warning).toHaveBeenCalledWith('changedElsewhere');
        expect(box.selecting).toBe(false);
        const call = request.mock.calls.filter(([path]) => path.endsWith('/actions')).at(-1);
        expect(JSON.parse(call[1].body)).toEqual({ action: 'star',
            items: [{ id: 3, entry_key: 'key-3' }, { id: 1, entry_key: 'key-1' }] });
    });

    it('blocks a second mutation or page switch until the action completes', async () => {
        await start();
        const update = deferred();
        request.mockReturnValueOnce(update.promise);
        const job = box.runAction('read', [items[0]]);
        await box.change({ page: 2 });
        await box.runAction('delete', [items[0]]);
        expect(box.filters.page).toBe(1);
        expect(request.mock.calls.filter(([path]) => path.endsWith('/actions'))).toHaveLength(1);
        update.resolve({ changed: 1 });
        await job;
        expect(box.busy).toBe(false);
    });

    it('supports canceling an export between originals without losing the selection', async () => {
        await start({ compact: true });
        vi.useRealTimers();
        box.selectPage();
        const first = deferred();
        request.mockReturnValueOnce(first.promise);
        const job = box.exportSelection();
        await vi.waitFor(() => expect(originals()).toHaveLength(1));
        box.cancelExport();
        expect(originals()[0][1].signal.aborted).toBe(true);
        first.resolve(original(3));
        await job;
        expect(originals()).toHaveLength(1);
        expect(box.selection).toHaveLength(3);
        expect(box.busy).toBe(false);
        expect(box.download).toBeNull();
        expect(notices.error).not.toHaveBeenCalled();
    });

    it('does not accumulate ZIP object URLs when an export is repeated or dismissed', async () => {
        await start({ compact: true });
        vi.useRealTimers();
        const create = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second');
        const revoke = vi.fn();
        vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
        box.selectPage();
        await box.exportSelection();
        expect(box.exported).toBe(3);
        expect(box.download.url).toBe('blob:first');
        await box.exportSelection();
        expect(revoke.mock.calls.flat()).toEqual(['blob:first']);
        box.releaseDownload();
        expect(revoke.mock.calls.flat()).toEqual(['blob:first', 'blob:second']);
        expect(box.download).toBeNull();
    });

    it('round-trips original UTF-8 and CRLF bytes through the actual ZIP implementation', async () => {
        await start({ compact: true });
        vi.useRealTimers();
        const create = vi.fn().mockReturnValue('blob:test');
        vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: vi.fn() });
        const raw = 'Subject: 测试\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n𠮷\r\n';
        box.toggleSelection(items[0]);
        request.mockResolvedValueOnce({ id: items[0].id, raw });
        await box.exportSelection();
        expect(create).toHaveBeenCalledOnce();
        const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsArrayBuffer(create.mock.calls[0][0]);
        });
        const { default: JSZip } = await import('jszip');
        const zip = await JSZip.loadAsync(data, { checkCRC32: true });
        expect(Object.keys(zip.files)).toEqual(['3.eml']);
        expect(await zip.file('3.eml').async('string')).toBe(raw);
    });

    it('navigates across pages and moves off a last page emptied by removal', async () => {
        items = [row(3), row(2), row(1)];
        fetchList = ({ page, limit }) => overview(items.slice((page - 1) * limit, page * limit), { count: items.length });
        await start();
        await box.change({ limit: 2 });
        await box.open(items[1]);
        await box.navigate(1);
        expect(box.active.id).toBe(1);
        expect(box.position).toBe(3);
        await box.navigate(-1);
        expect(box.active.id).toBe(2);
        await box.navigate(1);
        const target = items.pop();
        await box.runAction('delete', [target]);
        expect(box.filters.page).toBe(1);
        expect(box.rows.map(item => item.id)).toEqual([3, 2]);
        expect(box.overview.count).toBe(2);
    });

    it('saves the exact identified address pair only; unknown mail cannot create a mapping', async () => {
        await start();
        await expect(box.saveLabel(row(5, { account_status: 'unknown' }), 'Bad')).rejects.toThrow();
        await box.saveLabel(items[1], '书店');
        const calls = request.mock.calls.filter(([path]) => path.endsWith('/forwarding_accounts'));
        expect(calls).toHaveLength(1);
        expect(JSON.parse(calls[0][1].body)).toEqual({ address: 'inbox@example.com', source: 'source@example.org', label: '书店' });
    });
});

describe('quiet refresh', () => {
    it('does not poll while offline and catches up once when the network returns', async () => {
        await start({ auto: true });
        window.dispatchEvent(new Event('offline'));
        await settle();
        expect(box.offline).toBe(true);
        await vi.advanceTimersByTimeAsync(120000);
        expect(queryCalls()).toHaveLength(1);
        window.dispatchEvent(new Event('online'));
        await settle();
        expect(queryCalls()).toHaveLength(2);
        expect(box.offline).toBe(false);
    });
    it('uses a head check on idle first pages, fully refreshes after five minutes and never drops a preview', async () => {
        await start({ auto: true });
        fetchList = input => input.if_head ? { unchanged: true, head: input.if_head } : overview([row(8)]);
        await vi.advanceTimersByTimeAsync(30000);
        expect(queryCalls().at(-1).if_head).toBe('key-3');
        expect(box.loadFailed).toBe(false);
        expect(box.rows).toHaveLength(3);
        await vi.advanceTimersByTimeAsync(270000);
        expect(queryCalls().at(-1).if_head).toBeUndefined();
        expect(box.active.id).toBe(3);
        expect(box.newMail).toBe(true);
        await box.refresh();
        expect(box.active.id).toBe(8);
        expect(box.newMail).toBe(false);
    });

    it('pauses while hidden, in multi-select, or reading on mobile', async () => {
        await start({ auto: true, compact: true });
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        await vi.advanceTimersByTimeAsync(60000);
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
        box.selectPage();
        await vi.advanceTimersByTimeAsync(30000);
        box.clearSelection();
        await box.open(items[1]);
        await vi.advanceTimersByTimeAsync(30000);
        expect(queryCalls()).toHaveLength(1);
        box.clearDetail();
        await vi.advanceTimersByTimeAsync(1000);
        expect(queryCalls()).toHaveLength(2);
    });

    it('discards a background response when the user starts selecting mid-request', async () => {
        await start({ auto: true });
        const refresh = deferred();
        fetchList = () => refresh.promise;
        await vi.advanceTimersByTimeAsync(30000);
        box.selectPage();
        refresh.resolve(overview([row(4), row(3)]));
        await settle();
        expect(box.selection.map(item => item.id)).toEqual([3, 2, 1]);
        expect(box.rows).toHaveLength(3);
    });

    it('does not use head-only polling when the selected time range can age out', async () => {
        await start({ auto: true });
        await box.change({ days: 7 });
        await vi.advanceTimersByTimeAsync(30000);
        expect(queryCalls().at(-1)).toMatchObject({ days: 7, sync: true });
        expect(queryCalls().at(-1).if_head).toBeUndefined();
    });
});
