# Private inbox

This optional admin view brings together mail from several accounts. It is not a forwarding service. At each provider, forward mail to an existing receiving address and keep the original. The inbox classifies received mail without registering the account or requesting its password.

## Using the inbox

- Open `/admin` for the inbox. Admin settings and statistics use the classic console, also available at `/admin?view=classic`.
- Use **Aa** in the top bar (or the reading toolbar on phones) to choose one of three interface sizes and zoom the message independently from 80% to 160%. **Reset sizes** affects only these two choices. Text and sidebar preferences stay in this browser; they do not change the original message.
- For longer mail, select **Fullscreen** in the toolbar (**More actions** on phones). The centered reader shares its zoom level with the regular view. Select **Exit full screen** or press `Esc` to return.
- On desktop, use the button next to the site name to hide or show the sidebar. In split view, drag the divider or focus it and use the left and right arrow keys. On small screens, open mailbox navigation from the top left.
- On narrow screens the mailbox list shows receiving addresses, exact incoming and outgoing counts, and actions. Switch to **Full table** for dates, sources and sorting without losing selections. Use **Unified inbox** at the top to return.
- Statistics shows totals and fixed activity windows above the charts. The **Daily trends** date range is in UTC and only affects the charts below.
- In the message header, the sender address starts a search. Select the identified **source account** to filter by the forwarding mailbox, or select it again to clear that filter. This changes neither labels nor forwarding rules. Narrow lists may shorten addresses in the middle; the header shows the full address.
- The sidebar lists sources detected in **received messages**. This does not prove that forwarding is still enabled. Missing or conflicting evidence appears as Unknown. Headers are not an authorization mechanism, nor can this view diagnose a rejection before delivery to the Worker.
- Select an account, or combine source, destination, folder and time in the filter menu. Search covers indexed subjects, senders, source and receiving addresses, labels, and the first 280 characters of each preview across pages. It does not search complete bodies or attachments. Percent and underscore are literal characters.
- Combine unread, starred or attachment folders with a source in either order. Select the same source again to clear it. All and Unknown clear the source. Sidebar counts reflect the folder/source intersection; the list total includes other constraints such as dates, text and destination.
- Choose compact or comfortable rows in the toolbar. The preference stays on this device. Results highlight the first literal match in a field. Clicking a sender address runs a general search for that address within the current filters, not an identity check.
- Open D1 storage from the sidebar. Size comes from query metadata. Usage is relative to the selected display limit, with color changes at 75% and 90%. Without a selected plan only size is shown. No automatic deletion or billing changes occur.
- Choose Edit label in a message to add an optional name. Clear it to remove it. Labels apply to past mail for that destination/source pair and never change forwarding or source detection.
- Reading a preview does not mark a message as read. Originals load only for reading and export. The desktop reading pane previews the first mail. When read status is enabled, newly delivered mail is unread and historical null values are displayed as read without rewriting old rows.
- Admin → Reading preferences controls preview lines, time display and refresh interval. Drag the desktop divider to resize it or double-click to reset. On phones, open a message from the list and use the back arrow to return. Press `/` to search, `J` / `K` for next/previous, `S` to toggle a star, and `Esc` to leave selection or return to the list.
- Auto-refresh uses the local preference (30 to 300 seconds). It pauses in hidden tabs, on later pages, during selection, in the single-pane reader and in dialogs. It normally checks the newest entry first, periodically refreshing the full list after five minutes. Manual refresh always rechecks the list. If new mail pushes the current item off page one, a notice replaces the automatic list update, not the open message.
- External images are off by default. Allowing them applies to that preview only. Scripts and forms are still filtered. Check links and attachments before opening them.
- Multi-select applies to the current page. Export up to 100 originals totaling 24 MiB to a local ZIP with numeric filenames. Deleting copies here requires confirmation, is **permanent**, and removes their index entries. No deletion request is sent to the original provider.

## Enabling and rolling back

1. Back up D1 and verify that the core schema matches the project version. Do not initialize the database to fix an absent optional index.
2. Apply `db/aisz-inbox.sql` on the same D1 before enabling `ENABLE_PRIVATE_INBOX=true`. Keep admin checks enabled: `DISABLE_ADMIN_PASSWORD_CHECK=true` disables this view and its endpoints. Set `ENABLE_MAIL_READ_STATUS=true` separately for read status. The manual Aisz workflow validates and installs the optional table and indexes before deployment.
3. Optionally enable `ENABLE_INBOX_ON_RECEIVE=true`. After storage and delivery processing the Worker attempts an asynchronous summary for incoming messages up to 512 KiB. Admin sync can still fill in larger messages, failures and history. Disable this option to return to admin-only indexing.
4. Opening or refreshing indexes recent messages first. Each batch handles up to 12 messages within 512 KiB of stored data; a larger message runs alone. The UI shows the first page, then transfers progress between full checks. At most 12 full rounds run, each with up to 11 additional cursor batches. Older servers without cursors retain the 8-pass limit. Hiding the page, going offline or selecting mail stops catch-up. Pause manually or choose Continue indexing or refresh to resume. Progress is an estimate until the next full check; search and counts exclude pending messages.
5. Compare originals, sources and the existing mailbox API with the classic console. The classic view does not require uninstalling the index. For a full rollback disable the feature or restore the previous frontend and Worker, retaining the tables, labels and index.

`aisz_inbox` stores sender, subject, preview, attachment count, source classification and star status, increasing D1 storage. Treat previews as sensitive mail. No external search service, scheduled task or new delivery dependency is added. The `raw_mails` store and separate [code API](./code-api.md) do not require the index. Explicit read actions update the original read flag; deleting a message removes the stored copy.

## Admin API

All routes require the existing site and admin authentication. Never put passwords in URLs. POST bodies are `application/json`, limited to 16 KiB. A mailbox JWT or scoped code token does not grant admin access.

| Request | Behavior |
| --- | --- |
| `POST /admin/inbox/query` | Reads summaries by default. `sync: true` indexes up to one batch first. Returns `results`, filtered `count`, global `counts`, `accounts`, `addresses`, `pending`, `head`, `storage: { bytes, plan }` and optionally a `before` cursor if more messages are pending. No raw MIME data. |
| `POST /admin/inbox/sync` | Send `{"before":123}` to process one batch below that positive ID. Returns `inserted` and the next `before` cursor without messages. When the cursor is null or nothing was inserted, query again to reconcile concurrent arrivals. |
| `GET /admin/inbox/:id?key=:entry_key` | Returns the original, decompressing gzip if needed. Stale references return 404. |
| `POST /admin/inbox/actions` | Supply `action` and `items`. Actions are `read`, `unread`, `star`, `unstar` and `delete`. Use each row's `id` and `entry_key`, up to 100 distinct entries. If `changed` differs from `requested`, refresh the list. |

Example: query the past seven days of indexed mail with attachments without starting a sync.

```json
{
  "folder": "attachments",
  "days": 7,
  "page": 1,
  "limit": 20,
  "sync": false
}
```

Choose `all`, `starred`, `unread`, `attachments` or `unknown` for `folder`. `account` filters the original account; `address` filters the destination. `q` accepts up to 128 characters. `days` can be 0, 1, 7 or 30. Pages start at 1 and `limit` is 1 to 100. For polling the same first page with `sync: true`, no date filter and no pending mail, pass the last `head` as `if_head`. A response of `unchanged: true` only means that the latest identity has not changed, not that old labels or stars are unchanged. The `entry_key` protects stale tabs from recycled numeric IDs and is not an access credential.

## Local verification

Use `node scripts/preview-inbox.mjs --backlog` for 937 extra pending messages. Run `node scripts/benchmark-inbox.mjs` on an isolated 1,609-message synthetic set to measure calls, full pages, uncompressed JSON bytes and local median refresh, search and filter times. It never connects to production D1.

With locked frontend and worker dependencies installed, run `node scripts/preview-inbox.mjs` from the repository root. For a production build preview run `pnpm --dir frontend build:pages` followed by `node scripts/preview-inbox.mjs --built`. Open `http://127.0.0.1:5197/admin` and use the two demo passwords printed by the terminal. Type `q` and press Enter to stop the preview and discard the synthetic D1 data.

Run `node --test scripts/private-inbox.test.mjs` to cover local email events, D1, existing mailbox APIs and new summaries. Test live provider forwarding and authentication separately.
