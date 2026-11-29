# VivaPilot

Examiner cockpit for the VivaWorkflow portal. Unofficial, not affiliated with IIT Madras.

This repo is currently a **Manifest V3 boilerplate** — popup, side panel, content script, and portal selectors — ready to implement the viva workflow.

## Load locally

```bash
node build.mjs
```

Chrome: `chrome://extensions` → Developer mode → Load unpacked → select `build/`.

Firefox: `about:debugging` → Load Temporary Add-on → pick `build/manifest.json`.

Open a viva page on `*.study.iitm.ac.in` or a Viva Workflow Cloud Run host
(`viva-workflow-*.a.run.app`), then use the toolbar popup → **Open cockpit**.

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
