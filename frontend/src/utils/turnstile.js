let pending;

// Pages without a configured challenge should not load an external script.
// Every challenge on a page shares the same in-flight download, not a token.
export function loadTurnstile() {
    if (window.turnstile?.render) return Promise.resolve(window.turnstile);
    if (pending) return pending;
    pending = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        const timeout = setTimeout(() => finish(false), 15000);
        function finish(loaded) {
            clearTimeout(timeout);
            script.onload = script.onerror = null;
            if (loaded && window.turnstile?.render) resolve(window.turnstile);
            else {
                script.remove();
                reject(new Error('Challenge unavailable'));
            }
        }
        script.onload = () => finish(true);
        script.onerror = () => finish(false);
        document.head.append(script);
    }).finally(() => { pending = null; });
    return pending;
}
