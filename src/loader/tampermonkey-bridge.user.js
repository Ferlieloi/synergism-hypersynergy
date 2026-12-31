// ==UserScript==
// @name         HyperSynergism Bridge Loader
// @namespace    https://github.com/Ferlieloi
// @version      1.4
// @description  Bridge to the official HyperSynergism mod
// @author       Ferlieloi
// @match        https://synergism.cc/*
// @match        https://pseudo-corp.github.io/SynergismOfficial/*
// @grant        none
// @run-at       document-start
// @updateURL    https://cdn.jsdelivr.net/gh/Ferlieloi/synergism-hypersynergy@master/src/loader/tampermonkey-bridge.user.js
// @downloadURL  https://cdn.jsdelivr.net/gh/Ferlieloi/synergism-hypersynergy@master/src/loader/tampermonkey-bridge.user.js
// ==/UserScript==

// Generated from src/loader/shared by npm run build:loaders.
(() => {
  'use strict';

  // Which HyperSynergism to load:
  //   'Ferlieloi' = Live: stable (default)
  //   'maenhiir'  = Dev: new features first
  const repo = 'Ferlieloi';

  // 'master' = always the latest. A version tag such as 'v2.14.8' stays on that version.
  const version = 'master';

  // ---- Nothing to edit below this line ----

  // src/loader/shared/loader-urls.mjs
  var DEV_SERVER_ORIGIN = "http://127.0.0.1:8080";
  function repositoryRoot(repo2, version2) {
    return `https://cdn.jsdelivr.net/gh/${repo2}/synergism-hypersynergy@${version2}`;
  }

  // src/loader/shared/download-recovery.mjs
  var DOWNLOAD_RELOAD_KEY = "hs-loader-download-reloads";
  var MAX_DOWNLOAD_RELOADS = 3;
  var RELOAD_DELAY_MS = 1500;
  var recoveryHandled = false;
  function clearDownloadReloads() {
    try {
      sessionStorage.removeItem(DOWNLOAD_RELOAD_KEY);
    } catch {
    }
  }
  function recoverFromDownloadFailure(label, warn) {
    if (recoveryHandled) return;
    recoveryHandled = true;
    let reloads;
    try {
      reloads = Number(sessionStorage.getItem(DOWNLOAD_RELOAD_KEY) || "0");
      if (!Number.isInteger(reloads) || reloads < 0) throw new Error("Invalid download retry count");
      if (reloads < MAX_DOWNLOAD_RELOADS) {
        sessionStorage.setItem(DOWNLOAD_RELOAD_KEY, String(reloads + 1));
        if (sessionStorage.getItem(DOWNLOAD_RELOAD_KEY) !== String(reloads + 1)) {
          throw new Error("Download retry count did not persist");
        }
      }
    } catch (error) {
      warn("Cannot safely auto-reload after a download failure:", error);
      showLoaderBanner("HyperSynergism: could not download " + label + ". Refresh to retry.", true);
      return;
    }
    if (reloads >= MAX_DOWNLOAD_RELOADS) {
      clearDownloadReloads();
      warn("Download failed after " + MAX_DOWNLOAD_RELOADS + " automatic reloads: " + label);
      showLoaderBanner("HyperSynergism: could not download " + label + " after " + MAX_DOWNLOAD_RELOADS + " automatic reloads. Refresh to retry.", true);
      return;
    }
    const message = "Could not download " + label + ". Reloading… (" + (reloads + 1) + "/" + MAX_DOWNLOAD_RELOADS + ")";
    warn(message);
    showLoaderBanner("HyperSynergism: " + message, false);
    setTimeout(() => location.reload(), RELOAD_DELAY_MS);
  }
  function showLoaderBanner(text, closable) {
    const show = () => {
      const banner = document.createElement("div");
      banner.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:8px 36px;background:#2b2108;color:#ffd27a;border-bottom:2px solid #fa4;font:14px/1.4 sans-serif;text-align:center;";
      banner.textContent = text;
      if (closable) {
        const close = document.createElement("button");
        close.textContent = "✕";
        close.style.cssText = "position:absolute;top:4px;right:8px;background:none;border:none;color:inherit;font-size:16px;cursor:pointer;";
        close.addEventListener("click", () => banner.remove());
        banner.appendChild(close);
      }
      (document.body || document.documentElement).appendChild(banner);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show, { once: true });
    else show();
  }

  // src/loader/shared/userscript-entry.mjs
  function requestScript(url) {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", url, false);
    xhr.send();
    return xhr;
  }
  function scriptWithSourceUrl(xhr, url) {
    return xhr.responseText + "\n//# sourceURL=" + url + "\n";
  }
  function runBridge(dev, repo2, version2) {
    const baseUrl = dev ? `${DEV_SERVER_ORIGIN}/src/loader/hypersynergism.dev.js` : `${repositoryRoot(repo2, version2)}/src/loader/hypersynergism.user.js`;
    const url = `${baseUrl}?t=${Date.now()}`;
    window.__HS_REPO = repo2;
    window.__HS_VERSION = version2;
    let xhr;
    try {
      xhr = requestScript(url);
    } catch (error) {
      console.error(`%c[HS-BRIDGE] Loader error: ${error}`, "color:#b02");
      recoverFromDownloadFailure("the loader script", (...args) => console.warn("[HS-BRIDGE]", ...args));
      return;
    }
    try {
      if (xhr.status === 200) {
        new Function(scriptWithSourceUrl(xhr, url))();
        console.log(`%c[HS-BRIDGE] HS loader loaded fresh from ${url}`, "color:#4af");
      } else {
        const message = dev ? "Dev server returned" : "Failed to fetch loader:";
        const hint = dev ? " — is it running?" : "";
        console.error(`%c[HS-BRIDGE] ${message} ${xhr.status} — ${xhr.statusText} — ${url}${hint}`, "color:#b02");
        recoverFromDownloadFailure("the loader script", (...args) => console.warn("[HS-BRIDGE]", ...args));
      }
    } catch (error) {
      console.error(`%c[HS-BRIDGE] Loader error: ${error}`, "color:#b02");
    }
  }

  // src/loader/shared/bridge-entry.js
  runBridge(false, repo, version);
})();
