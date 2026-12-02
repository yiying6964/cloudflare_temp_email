export function forwardingAccountText(mail, unknown) {
    if (mail?.account_status !== 'identified' || !mail.forwarding_account) return unknown;
    const source = mail.forwarding_account;
    const label = mail.account_label?.trim();
    return label && label.toLowerCase() !== source.toLowerCase()
        ? `${label} · ${source}` : source;
}
