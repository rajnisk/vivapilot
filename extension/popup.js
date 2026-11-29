// Toolbar popup: persist [data-key] toggles, gate the cockpit on a VivaWorkflow tab.
const HOST = /(^|\.)study\.iitm\.ac\.in$|^viva-workflow-[a-z0-9-]+\.a\.run\.app$/i;

const openBtn = document.getElementById("open");
const statusEl = document.getElementById("status");
const mf = chrome.runtime.getManifest();
document.getElementById("ver").textContent = "v" + mf.version;

const activeTab = async () =>
  (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

const toggles = [...document.querySelectorAll("input[type=checkbox][data-key]")];
const store = chrome.storage?.local;

if (store) {
  const defaults = {};
  toggles.forEach((t) => (defaults[t.dataset.key] = t.defaultChecked));
  store.get(defaults, (v) => {
    toggles.forEach((t) => (t.checked = v[t.dataset.key]));
  });
  toggles.forEach((t) =>
    t.addEventListener("change", () => store.set({ [t.dataset.key]: t.checked }))
  );
}

(async () => {
  const tab = await activeTab();
  let host = "";
  try { host = new URL(tab?.url || "").hostname; } catch {}
  if (!HOST.test(host)) {
    statusEl.textContent = "Open a VivaWorkflow page first";
    openBtn.textContent = "Open a viva page first";
    return;
  }

  let ping = null;
  try {
    ping = await chrome.tabs.sendMessage(tab.id, { type: "VP_PING" });
  } catch {
    ping = null;
  }

  if (ping?.ok) {
    statusEl.textContent = ping.rubricCount
      ? `Detected ${ping.rubricCount} rubrics`
      : "Portal tab detected — no rubrics yet";
    openBtn.disabled = false;
  } else {
    statusEl.textContent = "Reload the viva page to inject the content script";
    openBtn.textContent = "Reload the page first";
  }
})();

openBtn.addEventListener("click", async () => {
  const tab = await activeTab();
  if (!tab?.id) return;
  try {
    const sessionStore = chrome.storage.session || chrome.storage.local;
    await sessionStore.set({ cockpitTabId: tab.id });
    await chrome.sidePanel.setOptions({ tabId: tab.id, path: "panel.html", enabled: true });
    await chrome.sidePanel.open({ tabId: tab.id });
    window.close();
  } catch (e) {
    openBtn.textContent = "Couldn't open — reload & retry";
    console.warn("[VivaPilot] side panel failed:", e);
  }
});
