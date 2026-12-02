// Stop email processing when storage fails, rather than silently accepting a
// message that cannot be retrieved. Do not include message contents in errors.
export async function persistIncomingMail(
    message: Pick<ForwardableEmailMessage, 'setReject'>,
    store: () => Promise<Pick<D1Result, 'success' | 'meta'>>,
): Promise<number | undefined> {
    try {
        const result = await store();
        if (result.success && Number.isSafeInteger(result.meta?.last_row_id)
            && result.meta.last_row_id > 0) {
            return result.meta.last_row_id;
        }
    } catch {
        // Both rejected writes and exceptions must reject the inbound message.
    }
    message.setReject('Unable to store this message. Please retry later.');
    console.error('Inbound email storage failed; message rejected');
    return undefined;
}
