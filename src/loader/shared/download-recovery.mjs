// One download budget across automatic page reloads. No time expiry: the game's
// offline calculation and exposure waits can take a long time.
const DOWNLOAD_RELOAD_KEY = 'hs-loader-download-reloads';
const MAX_DOWNLOAD_RELOADS = 3;
const RELOAD_DELAY_MS = 1500;
let recoveryHandled = false;

export function clearDownloadReloads() {
    try { sessionStorage.removeItem(DOWNLOAD_RELOAD_KEY); } catch { }
}

export function recoverFromDownloadFailure(label, warn) {
    if (recoveryHandled) return;
    recoveryHandled = true;
    let reloads;
    try {
        reloads = Number(sessionStorage.getItem(DOWNLOAD_RELOAD_KEY) || '0');
        if (!Number.isInteger(reloads) || reloads < 0) throw new Error('Invalid download retry count');
        if (reloads < MAX_DOWNLOAD_RELOADS) {
            sessionStorage.setItem(DOWNLOAD_RELOAD_KEY, String(reloads + 1));
            // Never reload if the count cannot persist.
            if (sessionStorage.getItem(DOWNLOAD_RELOAD_KEY) !== String(reloads + 1)) {
                throw new Error('Download retry count did not persist');
            }
        }
    } catch (error) {
        warn('Cannot safely auto-reload after a download failure:', error);
        showLoaderBanner('HyperSynergism: could not download ' + label + '. Refresh to retry.', true);
        return;
    }
    if (reloads >= MAX_DOWNLOAD_RELOADS) {
        // Stop this episode. A subsequent manual refresh starts a new one.
        clearDownloadReloads();
        warn('Download failed after ' + MAX_DOWNLOAD_RELOADS + ' automatic reloads: ' + label);
        showLoaderBanner('HyperSynergism: could not download ' + label + ' after ' + MAX_DOWNLOAD_RELOADS + ' automatic reloads. Refresh to retry.', true);
        return;
    }
    const message = 'Could not download ' + label + '. Reloading… (' + (reloads + 1) + '/' + MAX_DOWNLOAD_RELOADS + ')';
    warn(message);
    showLoaderBanner('HyperSynergism: ' + message, false);
    setTimeout(() => location.reload(), RELOAD_DELAY_MS);
}

export function showLoaderBanner(text, closable) {
    const show = () => {
        const banner = document.createElement('div');
        banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:8px 36px;' +
            'background:#2b2108;color:#ffd27a;border-bottom:2px solid #fa4;font:14px/1.4 sans-serif;text-align:center;';
        banner.textContent = text;
        if (closable) {
            const close = document.createElement('button');
            close.textContent = '✕';
            close.style.cssText = 'position:absolute;top:4px;right:8px;background:none;border:none;color:inherit;font-size:16px;cursor:pointer;';
            close.addEventListener('click', () => banner.remove());
            banner.appendChild(close);
        }
        (document.body || document.documentElement).appendChild(banner);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show, { once: true });
    else show();
}
