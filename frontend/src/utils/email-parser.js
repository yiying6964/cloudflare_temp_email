function humanFileSize(size) {
    const i = size === 0 ? 0 : Math.floor(Math.log(size) / Math.log(1024));
    return parseFloat((size / Math.pow(1024, i)).toFixed(2)) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][i];
}

export function releaseAttachments(item) {
    for (const file of item?.attachments || []) {
        if (file.url?.startsWith('blob:')) URL.revokeObjectURL(file.url);
    }
}

function attachFiles(item, files) {
    item.attachments = [];
    const inline = new Map();
    for (const [index, file] of (files || []).entries()) {
        const contentId = file.content_id || file.contentId;
        const blob = new Blob([file.content], {
            type: file.content_type || file.mimeType || 'application/octet-stream',
        });
        const url = URL.createObjectURL(blob);
        item.attachments.push({
            id: contentId || `${item.id}-${index}`,
            filename: file.filename || contentId || '',
            size: humanFileSize(blob.size),
            url, blob,
        });
        if (contentId && item.hasHtml) {
            const cid = contentId.replace(/^<|>$/g, '');
            if (cid && !inline.has(cid)) inline.set(cid, url);
        }
    }
    if (inline.size) {
        // Resolve a whole CID once, not every prefix of every other inline file.
        item.message = item.message.replace(/\bcid:([^'"\s<>()]+)/gi, (match, id) => {
            if (inline.has(id)) return inline.get(id);
            try { return inline.get(decodeURIComponent(id)) || match; }
            catch { return match; }
        });
    }
    return item;
}

export async function processItem(item, { preferPostalMime = false } = {}) {
    item.originalSource = item.source;
    if (!preferPostalMime) {
        try {
            const { parse_message } = await import('mail-parser-wasm');
            const parsed = parse_message(item.raw);
            if (parsed.subject && (parsed.body_html || parsed.text)) {
                item.source = parsed.sender || item.source;
                item.subject = parsed.subject;
                item.hasHtml = !!parsed.body_html;
                item.message = parsed.body_html || parsed.text;
                item.text = parsed.text || '';
                return attachFiles(item, parsed.attachments);
            }
        } catch {
            releaseAttachments(item);
            // Keep the fallback below independent of the WASM parser.
        }
    }
    // Fallback to PostalMime
    try {
        const { default: PostalMime } = await import('postal-mime');
        const parsedEmail = await PostalMime.parse(item.raw);
        item.source = parsedEmail.from?.address || item.source;
        if (parsedEmail.from?.address && parsedEmail.from.name) {
            item.source = `${parsedEmail.from.name} <${parsedEmail.from.address}>`;
        }
        item.subject = parsedEmail.subject || (preferPostalMime ? '' : 'No Subject');
        item.hasHtml = !!parsedEmail.html;
        item.message = parsedEmail.html || parsedEmail.text || (preferPostalMime ? '' : item.raw);
        item.text = parsedEmail.text || '';
        return attachFiles(item, parsedEmail.attachments);
    } catch {
        releaseAttachments(item);
        item.attachments = [];
        item.hasHtml = false;
        item.text = item.raw;
        item.subject = preferPostalMime ? '' : 'No Subject';
        item.parseFailed = true;
        item.message = item.raw;
    }
    return item;
}

export function getDownloadEmlUrl(raw) {
    return URL.createObjectURL(
        new Blob([raw], { type: 'text/plain' }
        ))
}

