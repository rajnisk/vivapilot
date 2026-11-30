# VivaPilot

Examiner cockpit for the VivaWorkflow portal. Unofficial, not affiliated with IIT Madras.

This repo is currently a **Manifest V3 boilerplate** — popup, side panel, content script, and portal selectors — ready to implement the viva workflow.

## Install a release

1. Open the [latest VivaPilot release](https://github.com/rajnisk/vivapilot/releases/latest).
2. Under **Assets**, download the extension ZIP file. Do not download the source-code archive.
3. Extract the ZIP to a folder on your computer. Keep that folder in place while using the extension.
4. In Chrome, open `chrome://extensions` (or in Edge, open `edge://extensions`) and turn on **Developer mode**.
5. Select **Load unpacked** and choose the extracted extension folder containing `manifest.json`.
6. Open a viva page on `*.study.iitm.ac.in` or a Viva Workflow Cloud Run host (`viva-workflow-*.a.run.app`). Select the VivaPilot toolbar icon, then **Open cockpit**. Pin the extension to the toolbar for easier access.

## Load locally

```bash
node build.mjs
```

For development, Chrome: `chrome://extensions` → Developer mode → **Load unpacked** → select `build/`.

For development, Firefox: `about:debugging` → **Load Temporary Add-on** → pick `build/manifest.json`.

Then open a supported viva page and use the toolbar popup → **Open cockpit**.

## Layout

```
extension/
  manifest.json
  background.js          service worker (side panel)
  popup.html / popup.js  toolbar popup
  panel.html             side-panel cockpit (empty shell)
  content.js             portal bridge
  lib/selectors.js       VivaWorkflow radio/rubric selectors
  data/                  question/rubric banks (later)
  icons/
build/                   generated, not committed
```

Portal DOM notes: `vivaflow.study.iitm.ac.in.html`  
Product spec: `extension-spec+prompt.txt`

## License

[MIT](LICENSE)
