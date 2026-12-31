// ==UserScript==
// @name         HyperSynergism Loader
// @namespace    https://github.com/Ferlieloi
// @version      4.2
// @description  Official loader for HyperSynergism mod
// @match        https://synergism.cc/*
// @match        https://pseudo-corp.github.io/SynergismOfficial/*
// @grant        none
// @run-at       document-start
// @license      MIT
// ==/UserScript==

// Generated from src/loader/shared by npm run build:loaders.
(() => {
  // src/loader/shared/loader-urls.mjs
  var DEV_SERVER_ORIGIN = "http://127.0.0.1:8080";
  function defaultRepo(dev) {
    return dev ? "maenhiir" : "Ferlieloi";
  }
  function repositoryRoot(repo, version) {
    return `https://cdn.jsdelivr.net/gh/${repo}/synergism-hypersynergy@${version}`;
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
  function runBrowserLoader(dev) {
    if (window.HS_LOADER_INITIALIZED) return;
    const root = dev ? DEV_SERVER_ORIGIN : repositoryRoot(window.__HS_REPO || defaultRepo(dev), window.__HS_VERSION || "master");
    const url = `${root}/synergism_modloader/lib/patcher.js?t=${Date.now()}`;
    let xhr;
    try {
      xhr = requestScript(url);
      if (xhr.status !== 200) throw new Error("Shared loader returned HTTP " + xhr.status);
    } catch (error) {
      console.error("[HS-LOADER] Could not start shared loader from", url, error);
      recoverFromDownloadFailure("the shared loader", (...args) => console.warn("[HS-LOADER]", ...args));
      return;
    }
    try {
      const moduleShim = { exports: {} };
      const load = new Function("module", "exports", scriptWithSourceUrl(xhr, url) + "return module.exports;");
      load(moduleShim, moduleShim.exports).startBrowserLoader({ dev });
    } catch (error) {
      console.error("[HS-LOADER] Could not start shared loader from", url, error);
    }
  }

  // src/loader/shared/loader-entry.js
  runBrowserLoader(false);
})();
