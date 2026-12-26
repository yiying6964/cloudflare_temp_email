import { h } from 'vue';

// Mirror SQLite lower() for ASCII, preserving offsets for all other scripts.
// Return only text nodes and a mark. Subjects and excerpts are never markup.
const fold = text => text.replace(/[A-Z]/g, char => char.toLowerCase());
export default function InboxMatch({ text, query }) {
    if (!query || !text) return text;
    const start = fold(text).indexOf(fold(query));
    if (start < 0) return text;
    const end = start + query.length;
    // A match near the end of a long excerpt should still be visible.
    let left = Math.max(0, start - 8);
    if (left && /[\udc00-\udfff]/.test(text[left])) left--;
    const prefix = left ? '…' + text.slice(left, start) : text.slice(0, start);
    return [prefix, h('mark', text.slice(start, end)), text.slice(end)];
}
