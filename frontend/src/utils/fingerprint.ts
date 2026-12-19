import { useGlobalState } from '../store';

const { browserFingerprint } = useGlobalState();
let pending: Promise<string> | undefined;

/**
 * Get browser fingerprint
 * Uses cached value from global state if available to avoid unnecessary computation
 * @returns Fingerprint visitor ID, or 'ERROR' if failed
 */
export const getFingerprint = async (): Promise<string> => {
    // Return cached fingerprint if available
    if (browserFingerprint.value) {
        return browserFingerprint.value;
    }

    pending ??= import('@fingerprintjs/fingerprintjs')
        .then(({ default: engine }) => engine.load({ monitoring: false }))
        .then(agent => agent.get())
        .then(result => result.visitorId)
        .catch(() => 'ERROR')
        .finally(() => { pending = undefined; });
    browserFingerprint.value = await pending;
    return browserFingerprint.value;
};

