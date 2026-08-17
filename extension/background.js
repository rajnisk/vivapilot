/* Service worker — side panel behavior. Keep this file tiny. */
chrome.sidePanel
  ?.setPanelBehavior({ openPanelOnActionClick: false })
  .catch(() => {});
