# VivaPilot Technical Handoff

**Audience:** another AI assistant that must understand the current implementation without the repository.

**Rules for this document:** facts from the current source tree only. Planned/spec behavior is labeled as **NOT IMPLEMENTED** when the code does not do it. `README.md` is stale relative to the code; this document describes the code.

**Inspected date:** 2026-08-17  
**Source of truth:** `/extension/` (not `build/`). `build/` is a generated copy of `extension/` produced by `node build.mjs`.  
**Package version:** `0.1.0` (`package.json` and `extension/manifest.json`).  
**Working state (as stated by the owner):** the implementation is currently working.

**Conflicts with other repo files (do not silently pick one):**

| Source | Claim | Actual code |
|---|---|---|
| `README.md` | “currently a Manifest V3 boilerplate”; `panel.html` is an “empty shell”; `data/` is “later” | Side panel is a full cockpit. Question banks exist under `extension/data/`. |
| `extension-spec+prompt.txt` | 30-minute timer, stages, greetings, GitHub checklist UI, feedback builder, keyboard workflow | Session fields `timer` and `currentStage` exist as placeholders. No timer UI, no greetings, no GitHub UI, no feedback system. |
| Popup “Extension enabled” toggle | Implies it gates the extension | Writes `chrome.storage.local.enabled`. No content script or panel reads this key. |

---

## 1. PROJECT OVERVIEW

### What VivaPilot does

VivaPilot is an unofficial Manifest V3 Chrome (and Gecko-tagged) browser extension. It is an **examiner cockpit** for the IIT Madras **VivaFlow / VivaWorkflow** portal hosted on `*.study.iitm.ac.in`.

It:

- Extracts student details and 30 YES/NO rubrics from the live portal DOM.
- Lets the examiner mark YES/NO (single or bulk) on the portal radios from a Chrome side panel.
- Suggests questions for official rubrics **#25–#30** from offline JSON banks.
- Lets the examiner write extra questions and comments that are not part of the official 30.
- Persists each viva as a session in `chrome.storage.local`.
- Exports JSON, CSV, and a ZIP of all saved vivas.
- Can save history and then click the portal `#final-submit` button.

It does **not** auto-score, pass/fail, or fabricate evidence. Ask/Show task is separate from YES/NO. The examiner still clicks Yes/No.

### Who uses it

An examiner running a student viva on the VivaFlow page. Not the student.

### What problem it solves

The portal is a long page of 30 radios plus student metadata. The extension reduces scanning, bulk-marking, and note-taking, and keeps a local record of what was asked.

### Current supported workflow

1. Examiner opens a viva page on `*.study.iitm.ac.in`.
2. Toolbar popup → **Open cockpit** (requires content script ping `VP_PING` to succeed).
3. Side panel scans the tab, creates or resumes an `in_progress` session for that roll number.
4. Recording gate: examiner must click **Yes — recording started** or **No — not started**. This is a local boolean. There is no Meet API.
5. Examiner may pick Trekking or Placement if the portal lists both.
6. Examiner works the 30 rubric cards (Ask / Write my own / Edit / Yes / No).
7. Optional extra questions + per-question comments.
8. Optional overall viva comments.
9. Save (history only) or Submit (history + click portal Submit) or download JSON/CSV/ZIP.

### What is implemented

- MV3 extension: popup, side panel, content script, tiny background service worker.
- Portal DOM extract + rubric scan/mark/observe.
- Session persistence and history tab.
- Question banks for rubrics 25–30.
- Extra questions and overall comments.
- JSON / CSV / ZIP export.
- Portal submit click-through.
- Offline verification script against captured portal HTML.

### What is NOT implemented

- 30-minute countdown timer, pause/reset, automatic stage transitions.
- Greeting / setup scripts.
- GitHub verification UI or GitHub API.
- Feedback templates / feedback builder / ending scripts.
- Auto-marking YES because a question was asked.
- Google Meet recording verification.
- Backend / AI / remote server.
- Using `coding/database.json` for any official rubric.
- Individual rubric CLEAR (only bulk Clear all).
- Keyboard shortcuts / `commands` in the manifest.
- The popup “Extension enabled” toggle actually enabling/disabling the extension.
- PNG toolbar icons (manifest lists `icons/icon-16.png` etc.; repo only has `extension/icons/icon.svg`).

---

## 2. COMPLETE FILE TREE

Relevant project tree (generated `build/` omitted except as noted). `node_modules/` is gitignored and unused.

```
vivapilot/
  package.json
  package-lock.json
  build.mjs
  .gitignore
  .gitattributes
  LICENSE
  README.md                          STALE vs code
  extension-spec+prompt.txt          Product spec / build prompt; not runtime
  complete-sourcecode.html           Captured VivaFlow page (verification)
  vivaflow.study.iitm.ac.in.html     Second captured page (verification)
  scripts/verify-portal.mjs
  .github/workflows/ci.yml
  extension/                         SOURCE — load unpacked from build/ after copy
    manifest.json
    background.js
    popup.html
    popup.js
    panel.html
    panel.js
    panel.css
    content.js
    icons/icon.svg
    lib/
      selectors.js
      extract.js
      rubrics.js
      session.js
      questions.js                   panel only
      export.js                      panel only
      zip.js                         panel only
    data/
      rubric_actions.json
      workflow_questions.json
      theory/backend.json
      theory/frontend.json
      theory/database.json
      theory/others.json
      coding/frontend.json
      coding/backend.json
      coding/database.json           loaded, not mapped to a rubric
  build/                             gitignored copy of extension/
```

There are **no** files named greetings, feedback, ending, or project-rubric banks.

### Important files

**`package.json`**  
Purpose: npm scripts only. No runtime npm dependencies. Scripts: `build`, `check`, `verify`. Version `0.1.0`. `"type": "module"`.

**`build.mjs`**  
Deletes `build/`, copies `extension/` → `build/` recursively. No bundler, no minify, no transform.

**`scripts/verify-portal.mjs`**  
Node checks against captured HTML + in-VM load of lib scripts + question-bank pick/export checks. Not a browser test.

**`.github/workflows/ci.yml`**  
On push/PR: `npm run check`, parse `extension/manifest.json`, `npm run build`. Does **not** run `npm run verify`.

**`complete-sourcecode.html` / `vivaflow.study.iitm.ac.in.html`**  
Frozen portal DOM used as the selector contract. Both contain student `24F2003946 CHANDRA SHANKAR NARAYAN` and 30 rubrics with hidden `.rubric-id` 959–988.

**`extension-spec+prompt.txt`**  
Human product spec. Not imported by the extension.

**`extension/manifest.json`**  
MV3 registration: permissions, content scripts, side panel, popup, background, icons, Gecko id.

**`extension/background.js`**  
Only `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false })`. No message listeners.

**`extension/popup.html` + `popup.js`**  
Toolbar UI. Gates **Open cockpit** on host + `VP_PING`. Stores `cockpitTabId`. Unused `enabled` toggle.

**`extension/panel.html`**  
Side panel shell: Cockpit/History tabs, `#app`, modal. Script load order:

1. `lib/selectors.js`
2. `lib/extract.js`
3. `lib/rubrics.js`
4. `lib/session.js`
5. `lib/questions.js`
6. `lib/zip.js`
7. `lib/export.js`
8. `panel.js`

**`extension/panel.js`**  
Entire cockpit UI and session orchestration. Sends messages to the content script. Listens for `VP_PORTAL_CHANGED` and `VP_SESSION_SAVED`.

**`extension/panel.css`**  
Cockpit styles only.

**`extension/content.js`**  
DOM adapter on the viva page. Handles `VP_PING`, `VP_SCAN`, `VP_MARK`, `VP_MARK_ALL`, `VP_SAVE_HISTORY`, `VP_SUBMIT_PORTAL`. Broadcasts portal changes and auto-save.

**`extension/lib/selectors.js`**  
Creates `globalThis.VivaPilot`. Defines `VP.SELECTORS`, `VP.PROJECTS`, `VP.HOST`.

**`extension/lib/extract.js`**  
Student card + project detection.

**`extension/lib/rubrics.js`**  
Scan, mark, mark-all, observe radios.

**`extension/lib/session.js`**  
Session schema, event log, `chrome.storage.local` load/save/delete.

**`extension/lib/questions.js`**  
Loads JSON banks via `chrome.runtime.getURL` + `fetch`. Pick algorithm for rubrics 25–30.

**`extension/lib/export.js`**  
`sessionToExport`, CSV, download helpers.

**`extension/lib/zip.js`**  
Uncompressed ZIP (STORE) builder. No JSZip.

**`extension/data/*`**  
Question banks. See §9.

---

## 3. MANIFEST

File: `extension/manifest.json` (copied as-is).

```json
{
  "manifest_version": 3,
  "name": "VivaPilot",
  "version": "0.1.0",
  "description": "Examiner cockpit for the VivaWorkflow portal.",
  "permissions": [
    "storage",
    "scripting",
    "activeTab",
    "sidePanel",
    "tabs"
  ],
  "host_permissions": [
    "*://*.study.iitm.ac.in/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "side_panel": {
    "default_path": "panel.html"
  },
  "content_scripts": [
    {
      "matches": ["*://*.study.iitm.ac.in/*"],
      "js": [
        "lib/selectors.js",
        "lib/extract.js",
        "lib/rubrics.js",
        "lib/session.js",
        "content.js"
      ],
      "run_at": "document_idle"
    }
  ],
  "action": {
    "default_title": "VivaPilot",
    "default_popup": "popup.html",
    "default_icon": {
      "16": "icons/icon-16.png",
      "32": "icons/icon-32.png",
      "48": "icons/icon-48.png",
      "128": "icons/icon-128.png"
    }
  },
  "icons": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "browser_specific_settings": {
    "gecko": {
      "id": "vivapilot@local",
      "strict_min_version": "115.0"
    }
  }
}
```

**Exact facts:**

- Manifest version: **3**
- Permissions: `storage`, `scripting`, `activeTab`, `sidePanel`, `tabs`
- `scripting` is declared. **No code calls `chrome.scripting`.**
- Host permissions: `*://*.study.iitm.ac.in/*`
- Content scripts: listed above. **Does not include** `questions.js`, `export.js`, `zip.js`.
- Side panel: `default_path` = `panel.html`
- Background: service worker `background.js`
- `web_accessible_resources`: **not present**
- `externally_connectable`: **not present**
- `commands`: **not present**
- `content_security_policy`: **not present** (browser default)
- Icons: PNG paths in manifest; **those PNG files are not in the repo**. Only `extension/icons/icon.svg` exists.

---

## 4. ARCHITECTURE

All extension JS (except Node scripts) is classic IIFE attaching to `globalThis.VivaPilot` (`VP`). No modules, no bundler, no framework.

```
VivaFlow page  (*.study.iitm.ac.in)
      │
      │ content scripts inject:
      │   selectors.js → extract.js → rubrics.js → session.js → content.js
      │
      ▼
 content.js  (DOM adapter)
      │  chrome.tabs.sendMessage  /  chrome.runtime.sendMessage
      ▼
 Chrome messaging
      │
      ├── popup.js          VP_PING, then sidePanel.open
      └── panel.js          VP_SCAN / VP_MARK / VP_MARK_ALL /
                            VP_SAVE_HISTORY / VP_SUBMIT_PORTAL
      │
      ▼
 panel.js in-memory `state`
      │  VP.saveSession / VP.loadStore
      ▼
 chrome.storage.local  { sessions, currentSessionId }
      │
      ▼
 export.js + zip.js  →  downloads (JSON / CSV / ZIP)
```

Question banks are fetched **only in the side panel** (`questions.js` → `chrome.runtime.getURL("data/...")` + `fetch`). Content script never loads banks.

### Content script

Runs at `document_idle` on matching hosts. Reads/writes portal DOM. Persists sessions when saving/submitting. Observes rubric radio changes.

### Side panel

`panel.html` is the examiner UI. Holds working `state.session`. Re-renders HTML via `innerHTML` (strings escaped with `esc()`).

### Popup

Toolbar. Does not run the viva. Opens the side panel for the current tab after a successful ping.

### Storage

`chrome.storage.local` for sessions. `chrome.storage.session` (fallback local) for `cockpitTabId`.

### Data loader

`VP.loadQuestionBanks()` in `questions.js`. Cached in module-level `banks`. Called once at panel boot. Failure is `console.warn`; panel still opens.

### Session manager

`session.js`: create, sync rubrics, append events, load/save/delete, find open session by roll.

### Export / ZIP

Panel-only. ZIP is uncompressed STORE format implemented in `zip.js` (CRC32 + local/central/EOCD records).

### Utility modules

- `selectors.js` — selectors + two project regexes
- `extract.js` — student/project
- `rubrics.js` — radios
- `questions.js` — banks + pick
- `export.js` / `zip.js` — downloads

---

## 5. CONTENT SCRIPT ↔ PANEL COMMUNICATION

Transport: `chrome.tabs.sendMessage(tabId, message)` from panel/popup to the content script. Content replies via `sendResponse`. Content → extension pages: `chrome.runtime.sendMessage` (errors swallowed with `void chrome.runtime.lastError`).

**Tab ID:** Popup writes `{ cockpitTabId: tab.id }` to `chrome.storage.session || chrome.storage.local`. Panel `resolveTab()`: stored tab → else active tab in last focused window → else first `*://*.study.iitm.ac.in/*` tab. If none: error `"Open a VivaFlow viva page first."`

**No message from background.** Background has no `onMessage` listener.

---

### VP_PING

- **Sender:** popup (`popup.js`)
- **Receiver:** content script
- **Purpose:** Confirm content script is injected and report rubric count
- **Payload:** `{ type: "VP_PING" }`
- **Response:** `{ ok: true, href, rubricCount, isVivaPage, hasPortalSubmit }`
  - `rubricCount` = `document.querySelectorAll(VP.SELECTORS.rubricIdNodes).length`
- **Side effects:** none
- **If send fails:** popup shows “Reload the viva page to inject the content script”; Open cockpit stays disabled

---

### VP_SCAN

- **Sender:** panel
- **Receiver:** content script
- **Purpose:** Full extract + rubric scan; start observing radios
- **Payload:** `{ type: "VP_SCAN", projectType? }`
- **Response:** `{ ok: true, payload: scan }`
- **Side effects:** `startObserve(scan.projectType)`, `bindPortalSubmit()`
- **Scan object** (payload) is `{ ...extractPortal(), projectType, ...scanRubrics(), hasPortalSubmit }`

---

### VP_MARK

- **Sender:** panel (`mark()` when not bulk)
- **Receiver:** content script
- **Purpose:** Set one rubric radio to yes/no/clear
- **Payload:** `{ type: "VP_MARK", portalId, answer, projectType }`
- **Response:** `{ ok, error?, payload: scan, marked }`
- **Side effects:** `applying = true` for 300ms so observer does not echo the click as a portal-originated change

---

### VP_MARK_ALL

- **Sender:** panel (`mark(..., true)` after bulk confirm modal)
- **Receiver:** content script
- **Purpose:** Mark every discovered rubric
- **Payload:** `{ type: "VP_MARK_ALL", portalId: null, answer: "yes"|"no"|"clear", projectType }`
- **Response:** `{ ok, payload: scan }`
- **Side effects:** same `applying` window

---

### VP_SAVE_HISTORY

- **Sender:** panel Save button
- **Receiver:** content script
- **Purpose:** Persist session as completed in storage (does not click portal Submit)
- **Payload:** `{ type: "VP_SAVE_HISTORY", source: "save", sessionId }`
- **Response (async, `return true`):** `{ ok, skipped?, error?, sessionId?, payload? }`
- **Side effects:** `VP.completeSession(session, source)`, `VP.saveSession`, broadcast `VP_SESSION_SAVED`

---

### VP_SUBMIT_PORTAL

- **Sender:** panel Submit confirm
- **Receiver:** content script
- **Purpose:** Save history as `vivapilot`, then click portal Submit
- **Payload:** `{ type: "VP_SUBMIT_PORTAL", sessionId }`
- **Response (async):** `{ ok, saved, error?, payload, sessionId? }`
- **Side effects:** `skipNextPortalSave = true` then `btn.click()`. If no submit button: error string about `#final-submit`

---

### VP_PORTAL_CHANGED

- **Sender:** content script (`broadcast`)
- **Receiver:** panel (`chrome.runtime.onMessage`)
- **Purpose:** Portal radios or DOM changed
- **Payload:** `{ type: "VP_PORTAL_CHANGED", payload: scan }`
- **Response:** none (fire-and-forget)
- **Side effects in panel:** `applyScan` (logs `rubric_marked` with `source: "portal"` if an answer changed), `persist()`. **Skips `render()` while `state.editing` is set.**

Observer details (`VP.observeRubrics`):

- Root: `ol.list-group` else `#content` else `document.body`
- `change` on root if target matches `input[type="radio"][id$="o1"]` or `[id$="o2"]`
- `MutationObserver` on root `{ childList, subtree }`, debounced 200ms

`applying` in content script suppresses broadcasts during panel-originated marks.

---

### VP_SESSION_SAVED

- **Sender:** content script after `saveHistory`
- **Receiver:** panel
- **Purpose:** Tell cockpit a save completed (including portal-button auto-save)
- **Payload:** `{ type: "VP_SESSION_SAVED", sessionId, payload: scan, source }`
- **Side effects:** panel `applyScan` silent, `refreshStore`, adopt session, notice `"Saved to history."`

---

### Portal Submit click (not a message)

Content binds `#final-submit` (or fallback labeled Submit) with capture-phase click. If the click was **not** from `VP_SUBMIT_PORTAL`, it calls `saveHistory("portal")`. A `MutationObserver` on `document.documentElement` rebinds if the button appears later. Flag `dataset.vpSubmitBound = "1"` prevents double-bind.

### Error handling in messaging

- Panel `send()` throws `"No viva tab"` if `state.tabId` is null.
- Panel boot catch: `"Reload the viva page so VivaPilot can attach, then open the cockpit again."`
- Content `broadcast` ignores `chrome.runtime.lastError` (panel may be closed).
- `VP_SAVE_HISTORY` / `VP_SUBMIT_PORTAL` are async (`return true`).

---

## 6. VIVAFLOW DOM INTEGRATION

Selectors live in `VP.SELECTORS` (`extension/lib/selectors.js`). Extraction in `extract.js`. Captured pages confirm this DOM.

### Student card root

- Query all `h6`.
- Find one whose trimmed lowercase text equals `"student details"`.
- Card = that heading’s `parentElement`.
- **Depends on:** tag `h6` + exact text (case-insensitive). Fragile if heading text or nesting changes.

### Roll number and name

- `card.querySelector("h4.text-purple")` text.
- `VP.parseRollName`:
  1. Regex `/^(\d{2}[A-Za-z]\d{7})\s+(.+)$/` → roll uppercased, rest is name. Matches `24F2003946 CHANDRA SHANKAR NARAYAN`.
  2. Else first space-separated token = roll, remainder = name.
  3. Else whole string = roll, name `""`.
- **Depends on:** class `text-purple` on `h4` + roll pattern. Fragile if class or roll format changes.

### Email

- `card.querySelector("h5.text-purple")` text.
- **Depends on:** `h5.text-purple`.

### CGPA, theory marks, project string

- All `p.stud-details-heading` (selector `.stud-details-heading`) inside the card.
- Clone node, strip `<a>`, read first `<span>` as label (strip trailing `:`), remainder as value.
- Label starts with `"cgpa"` → `cgpa`
- `"theory"` → `theoryMarks`
- `"project"` → `project`
- **Depends on:** class + span label prefix. Links inside the project line are removed before reading the project string.

Captured example project text:

`Trekking Management App V2/Placement Portal App V2`

### Problem statement / presentation / video URLs

- All `a[href]` in the card.
- Match **link text** (not href):
  - `/problem statement/i`
  - `/project presentation/i`
  - `/project video/i`
- Uses `a.href` (absolute).
- **Depends on:** visible link text. Fragile if labels change.

### Profile image

- `card.querySelector("img.rounded-circle")` → `.src`
- **Depends on:** class `rounded-circle`.

### Is this a viva page?

```js
isVivaPage: !!studentCard(doc) || !!doc.querySelector(".rubric-id")
```

### Rubric count / IDs / text / radios

See §7. Hidden nodes `.rubric-id` in captured HTML are `959`…`988`. Rubric **number** is parsed from the question text (`/^(\d+)/`), not from the portal id.

### Fragility summary

| Field | Primary dependency | Fragility |
|---|---|---|
| Student card | `h6` text `"student details"` | High if copy changes |
| Name/roll | `h4.text-purple` + roll regex | High if class/format changes |
| Email | `h5.text-purple` | High |
| CGPA/theory/project | `.stud-details-heading` + span labels | Medium-high |
| Links | Link inner text regex | Medium |
| Photo | `img.rounded-circle` | Medium |
| Rubrics | `.rubric-id` sibling `li` + `#rq-{id}` + `#r{id}o1/o2` | High if portal id scheme changes |
| Submit | `#final-submit` then button text `/^submit$/i` | Medium |

---

## 7. RUBRIC SYSTEM

### Detection (`VP.scanRubrics`)

1. `document.querySelectorAll(".rubric-id")` — captured nodes are hidden divs with numeric text (portal id).
2. For each node, `item = node.nextElementSibling` (expected `li.list-group-item`).
3. Inside item:
   - Question: `#rq-{portalId}` (`VP.SELECTORS.rubricQuestion`)
   - YES: `#r{portalId}o1`
   - NO: `#r{portalId}o2`
4. Title: `<b>` inside the question, else full text, whitespace-collapsed.
5. Display title: `VP.splitOrTitle(fullTitle, projectType)` — if title contains `\s+OR\s+`, trekking uses left part, placement uses right, unknown keeps full title.
6. Number: first digits of question text, else `index + 1`.
7. Answer: `yesEl.checked` → `"yes"`; `noEl.checked` → `"no"`; else `null`.
8. Also stored: `yesValue`, `noValue`, `isMcq` from `dataset.is_mcq === "1"`. **`isMcq` is not used elsewhere.**

**YES/NO suffix selectors are still used.**

- Discovery of radios for observe/bulk-style matching:  
  `input[type="radio"][id$="o1"]` and `input[type="radio"][id$="o2"]`
- Per-rubric mark uses `input[type="radio"][name="r-{portalId}"]` then `id.endsWith("o1"|"o2")`.
- Explicit ids: `#r{id}o1` / `#r{id}o2`.

Captured example:

```html
<div class="rubric-id" hidden="">959</div>
<li class="list-group-item">
  <p id="rq-959" data-is_mcq="1">1. <b>Was the student able to run...</b></p>
  <input type="radio" name="r-959" id="r959o1" value="1">  <!-- YES -->
  <input type="radio" name="r-959" id="r959o2" value="0">  <!-- NO -->
</li>
```

Expected count: `VP.SELECTORS.expectedCount === 30`. If `rubrics.length !== 30`, `unexpected: true` and a warning is shown; bulk modal also shows the warning. Bulk is **not blocked**.

### Internal representation (scan row)

```js
{
  portalId, number, title, fullTitle,
  answer, // "yes" | "no" | null
  yesValue, noValue, isMcq
}
```

Session copy (`VP.syncRubricsIntoSession`) keyed by `portalId`:

```js
{
  portalId, number, title, fullTitle, answer, yesValue,
  asked: [],           // preserved across sync
  currentQuestionId
}
```

### YES

`VP.markRubric(portalId, "yes")`: find radio whose id ends with `"o1"`. If not checked, `target.click()`. If still not checked, set `checked` on that radio only and dispatch `input` + `change`.

### NO

Same with suffix `"o2"`.

### CLEAR

Answer `"clear"`: for each radio in the name group, if `checked`, set `checked = false` and fire `input`/`change`. **Cannot use click()** (comment in `rubrics.js`: a selected radio will not uncheck).

There is **no per-rubric Clear button**. Only **Clear all** (bulk).

### Panel YES/NO

Clicking Yes/No on a card calls `mark(portalId, "yes"|"no")`. If the snapshot already has that answer, it **returns without sending** (cannot toggle off from the panel except via Clear all).

### Portal sync

Observer → `VP_PORTAL_CHANGED` → panel `applyScan` updates session answers and appends `rubric_marked` `{ source: "portal" }` when an answer newly becomes non-null and differs from previous.

### Bulk

Modal confirms. Then `VP_MARK_ALL`. Panel logs a single `rubric_marked` event with `{ answer, bulk: true, count }`.

Buttons: **Yes all**, **No all**, **Clear all**, sticky **Select all NO** (same as No all).

### Progress

From **live scan** (`scan.counts` via `VP.rubricCounts`): yes / no / pending / completed = yes+no / total = discovered length. Shown as `completed / total`. Session `VP.rubricSummary` uses stored `session.rubrics` (used at Submit modal and CSV).

---

## 8. RUBRICS 25–30

Mapping file: `extension/data/rubric_actions.json`. Loaded into `banks.actions`. Looked up by `VP.actionForRubric(number)` using `String(number)`.

Captured portal titles (from `complete-sourcecode.html`):

| # | Portal title | Action |
|---|---|---|
| 25 | Was the student able to explain the application flow, and explain where certain components in code reside? | `type: "workflow"`, source `workflow_questions.json` |
| 26 | Was the student able to answer first theory based question? | `type: "theory"`, `questionNumber: 1` |
| 27 | second theory based question | `type: "theory"`, `questionNumber: 2` |
| 28 | third theory based question | `type: "theory"`, `questionNumber: 3` |
| 29 | small frontend change | `type: "coding"`, `category: "frontend"`, `coding/frontend.json` |
| 30 | small backend change | `type: "coding"`, `category: "backend"`, `coding/backend.json` |

**`coding/database.json` is loaded but is not a 7th rubric and is never selected.**

Ask lives **on the same rubric card** as Yes/No. Ask does not set the radio.

### How Ask works (`panel.js` `askQuestion`)

If `actionForRubric` is **null** (rubrics 1–24):

- Pushes `{ text, question, originalText: "Please demonstrate: " + title, edited: false, timestamp, askedAt }`
- Event: `rubric_question_asked`

If action exists:

- `allowRepeat = (row.asked || []).length > 0`  (“Ask another” / “Show another task”)
- `VP.pickQuestion({ rubricNumber, projectType, session, allowRepeat })`
- On error, sets `state.notice` (does not throw)
- On success, appends to `row.asked`, sets `row.currentQuestionId`, event from `VP.eventTypeForAction`:
  - workflow → `workflow_question_asked`
  - theory → `rubric_question_asked`
  - coding → `coding_question_asked`

Button labels (`VP.askLabelFor`):

- coding: `"Show task"` / `"Show another task"`
- else: `"Ask question"` / `"Ask another"`

### Write my own

Pushes a custom asked item with empty text, `custom: true`, `id: custom-{number}-{Date.now()}`, opens editor. Workflow + `projectType === "unknown"` is blocked with a notice.

### Edit

Edits **last** asked item. Event `question_edited`. Empty text rejected.

### YES/NO for 25–30

Same as every other rubric: examiner clicks Yes/No; not tied to question correctness.

### Question history

`session.rubrics[portalId].asked` is an array. UI shows the **last** question; if `asked.length > 1`, “Also asked N earlier question(s) this viva.” Earlier texts are not listed in the UI but remain in the session/export.

### Project-specific (workflow)

Requires `projectType` `trekking` or `placement`. Otherwise pick returns error and UI says “Select Trekking or Placement before asking.”

### Theory categories

All four theory files are pooled. Picker prefers a category not yet used on rubrics 26–28 (`preferNewCategory: true`). Category is the JSON `category` field (`backend`, `frontend`, `database`, `jwt`, `rest`, …).

### Coding categories

Hard-mapped: 29 → `banks.coding.frontend`, 30 → `banks.coding.backend`.

### Follow-ups / expected answers

`followUps` from workflow picks are stored on the asked item. **Not rendered in the UI.**  
`expected` from theory picks is returned by `pickQuestion` but **not copied** onto the asked item in `askQuestion`. **Not shown in the UI.**

---

## 9. DATA FILES / QUESTION BANKS

Load path: `chrome.runtime.getURL("data/" + p)` from the side panel. Files:

### `extension/data/rubric_actions.json`

Object keyed `"25"`…`"30"`. Schema as in file. Example:

```json
"25": { "type": "workflow", "source": "workflow_questions.json" }
```

### `extension/data/workflow_questions.json`

Array. Fields used: `id`, `projectId`, `rubricId`, `text`, `followUps?`, `active`.

Example:

```json
{
  "id": "workflow-trekking-001",
  "projectId": "trekking",
  "rubricId": 25,
  "text": "Starting from a user booking a trek, explain the complete flow...",
  "followUps": ["Show me the exact frontend file/function.", "..."],
  "active": true
}
```

Count: **10** (5 trekking, 5 placement). All `active: true`. Filter: `active !== false`, `projectId` matches, `rubricId == null || rubricId === 25`.

### Theory files (same schema)

`theory/backend.json`, `frontend.json`, `database.json`, `others.json`.

```json
{
  "id": "backend-001",
  "category": "backend",
  "difficulty": "intermediate",
  "question": "What is a Flask Blueprint and why would you use it in this project?",
  "expected": ["Groups related routes", "Keeps app factory / modules organized"],
  "projects": ["trekking", "placement"],
  "active": true
}
```

`difficulty` is **not used** by the picker. `qText` reads `q.text || q.question || q.prompt`.

Counts: backend **7**, frontend **7**, database **7**, others **10**. All active.

Others categories: jwt 3, rest 2, redis 1, celery 2, security 1, architecture 1.

### Coding files

`coding/frontend.json`, `backend.json`, `database.json`.

```json
{
  "id": "frontend-code-001",
  "category": "frontend",
  "prompt": "Add a small label next to an existing record...",
  "projects": ["trekking", "placement"],
  "active": true
}
```

Some entries also have `projectId`. Picker: if `q.projectId` is set, it **must equal** `projectType` (this is checked **before** `projects` array).

Counts: frontend **8**, backend **8**, database **3**. Database bank is loaded and unused by `pickQuestion`.

### Files that do NOT exist

- Greetings
- Project rubric checklists (beyond portal DOM)
- Rubric questions for #1–24 (generated from title)
- Feedback
- Ending

---

## 10. PROJECT CONFIGURATION

Hardcoded in `VP.PROJECTS` (`selectors.js`):

```js
trekking:  { id: "trekking",  label: "Trekking Management V2", match: /trekking management/i }
placement: { id: "placement", label: "Placement Portal V2",    match: /placement portal/i }
```

### Automatic detection

`VP.detectProject(student.project)`:

- Both regexes match → `{ projectType: "unknown", ambiguous: true }`
- Only trekking → `trekking`
- Only placement → `placement`
- Neither → `{ unknown, ambiguous: false }`

Captured pages list **both** names in one string → unknown until the examiner picks.

### Manual override

Cockpit buttons **Trekking** / **Placement** call `setProject`, event `project_selected`, then `VP_SCAN` with that `projectType` so OR-titles split.

If session was `unknown` and scan later has a definite type, `attachSession` / content `saveHistory` copy the detected type in.

### Project-specific rubrics

There is **no separate rubric list per project**. The portal always has 30 radios. Only the **displayed title** of OR-split rubrics changes.

### Project-specific questions

Workflow JSON `projectId`. Theory/coding `projects` array and optional `projectId`.

### Adding a new project (current code)

Would require all of:

1. Entry in `VP.PROJECTS` + match regex
2. UI button in `panel.js` `renderCockpit`
3. Workflow questions with that `projectId`
4. `projects` arrays on theory/coding items
5. `splitOrTitle` only understands `trekking` / `placement` (third project would keep full OR title)
6. Verification tests in `scripts/verify-portal.mjs`

There is no plugin/config file for projects.

---

## 11. SESSION MODEL

Created by `VP.createSession`. Representative structure with actual fields:

```json
{
  "sessionId": "24F2003946-20260817-162353",
  "status": "in_progress",
  "startedAt": "2026-08-17T10:53:53.000Z",
  "endedAt": null,
  "href": "https://vivaflow.study.iitm.ac.in/...",
  "student": {
    "rollNo": "24F2003946",
    "name": "CHANDRA SHANKAR NARAYAN",
    "email": "24f2003946@ds.study.iitm.ac.in",
    "cgpa": "N/A",
    "theoryMarks": "N/A",
    "project": "Trekking Management App V2/Placement Portal App V2",
    "problemStatementUrl": "https://docs.google.com/...",
    "presentationUrl": "https://drive.google.com/...",
    "videoUrl": "https://drive.google.com/...",
    "photoUrl": "https://lh3.googleusercontent.com/..."
  },
  "projectType": "unknown",
  "recording": { "confirmed": null, "confirmedAt": null },
  "timer": { "plannedDurationMinutes": 30 },
  "currentStage": "setup",
  "rubrics": {
    "983": {
      "portalId": "983",
      "number": 25,
      "title": "Was the student able to explain the application flow...",
      "fullTitle": "Was the student able to explain the application flow...",
      "answer": null,
      "yesValue": "1",
      "asked": [],
      "currentQuestionId": null
    }
  },
  "workflow": { "result": null, "notes": "" },
  "theory": { "questions": [] },
  "coding": { "frontend": [], "backend": [] },
  "github": { "checked": false, "repositoryUrl": "", "valid": null, "notes": "" },
  "extraQuestions": [],
  "comments": [],
  "notes": [],
  "events": [
    { "timestamp": "2026-08-17T10:53:53.000Z", "type": "session_started", "href": "..." }
  ]
}
```

After complete: `status: "completed"`, `endedAt` ISO string, `submittedVia`: `"save" | "vivapilot" | "portal"`.

### Field notes (actual usage)

| Field | Written by UI/code? | Meaning |
|---|---|---|
| `sessionId` | `makeSessionId(roll, date)` = `{roll}-{YYYYMMDD}-{HHmmss}` | Unique per create |
| `status` | `in_progress` until Save/Submit/portal save | |
| `timer` | Created only | **Never updated. No timer UI.** |
| `currentStage` | Always `"setup"` at create | **Never updated.** |
| `rubrics` | Synced from scan; `asked` from Ask/Write/Edit | Source of truth for questions + answers |
| `workflow.result` / `workflow.notes` | Not written by panel | Export prefers rubric 25 `answer` |
| `theory.questions` | Not written by panel | Export rebuilds from rubrics 26–28 |
| `coding.frontend` / `backend` | Not written by panel | Export uses rubric 29/30 `asked` |
| `github` | Created only | **No GitHub UI.** Export dumps defaults |
| `extraQuestions` | Add question UI | `{ id, text, askedAt, custom, comments[], editedAt? }` |
| `comments` | Viva comments UI | `{ id, text, addedAt }` overall comments |
| `notes` | Ensured as `[]` | **Never appended by UI.** Distinct from `comments` |
| `events` | `appendEvent` | Append-only |
| `recording.confirmed` | Gate buttons | `null` / `true` / `false` |

Extra question comment: `{ id: "c-{Date.now()}", text, addedAt }`.  
Overall comment: `{ id: "vc-{Date.now()}", text, addedAt }`.

Asked item (bank pick):

```js
{
  id, category, text, question, originalText, edited: false,
  askedAt, timestamp, followUps
}
```

Custom write: `id: custom-{n}-{Date.now()}`, `custom: true`, `edited: true`, empty text until save.

`VP.findSessionForStudent` exists in `session.js` and is **never called**.

---

## 12. STORAGE

### `chrome.storage.local` keys written by this extension

```js
{
  sessions: { [sessionId]: sessionObject, ... },
  currentSessionId: "24F2003946-20260817-162353" | null,
  enabled: true | false   // popup toggle only
}
```

Defaults in `loadStore`: `{ sessions: {}, currentSessionId: null }`. `enabled` is a separate `store.set` from the popup, not part of `loadStore`.

### `chrome.storage.session` (fallback local)

```js
{ cockpitTabId: <number> }
```

### When saved

- `VP.saveSession`: serialize via `saveChain` (Promise chain so writes do not race). Sets `sessions[id] = session` **and** `currentSessionId = session.sessionId`.
- Triggers: `persist()` after scan, mark, ask, edit, extra Q, comments, recording, project, attach; also content `saveHistory`; opening a history item calls `saveSession` (updates `currentSessionId`).

### When loaded

- Panel boot / History tab / after save/submit: `VP.loadStore()`.
- Content `saveHistory`: `loadStore` then find or create.

### Current session identity

- In panel memory: `state.session`.
- In storage: `currentSessionId` (last saved).
- Attach: `findOpenSession(sessions, roll)` = latest `in_progress` with same `student.rollNo`. If none, `createSession`.

### Multiple students

One object key per `sessionId`. Same roll can have many sessions if previous ones are `completed`. If an `in_progress` session exists for that roll, it is **reused** (student fields refreshed).

### Delete

`VP.deleteSession` removes the key; if it was current, `currentSessionId = null`. Panel may `attachSession` again if still on a viva page.

### Refresh / extension reload

- Portal page reload: content script reinjects; observer restarts on next `VP_SCAN`.
- Side panel close/open: new `panel.js`; resolves tab; `scan()` → `attachSession` resumes `in_progress` for that roll.
- Extension reload: storage sessions remain; content script must be re-injected (reload the viva page). Popup tells the user this when `VP_PING` fails.

### Save completes the session

`completeSession` sets `status: "completed"` for **Save**, **Submit**, and portal auto-save. After Save, History shows “Saved”. A later attach for the same roll creates a **new** session because no `in_progress` remains. The still-open cockpit can keep editing the completed object until the panel is reattached.

---

## 13. EVENT LOG

`VP.appendEvent(session, type, extra)` pushes `{ timestamp: ISO now, type, ...extra }`.

- **Append-only** (no edit/delete of past events).
- **Not deduplicated.**
- **Timestamped** with `VP.nowIso()`.
- Stored on `session.events` inside `chrome.storage.local`.

### Implemented event types (from code)

| Event | When | Extra payload |
|---|---|---|
| `session_started` | `createSession` | `{ href }` |
| `recording_confirmed` | Rec Yes | none |
| `recording_not_confirmed` | Rec No | none |
| `project_selected` | Trekking/Placement button | `{ projectType }` |
| `rubric_marked` | Panel mark or portal change | `{ rubricId, portalId, answer }` or bulk `{ answer, bulk, count }` or portal `{ ..., source: "portal" }` |
| `rubric_question_asked` | Ask on 1–24 or theory 26–28 (or write-own for those) | `{ rubricId, portalId, question }` and often `{ questionId, category, custom? }` |
| `workflow_question_asked` | Ask/write rubric 25 | `{ rubricId, portalId, questionId, category, question, custom? }` |
| `coding_question_asked` | Ask/write 29/30 | same shape |
| `question_edited` | Save edit on last asked | `{ rubricId, portalId, questionId, category, from, question }` |
| `extra_question_added` | Add question | `{ questionId }` |
| `extra_question_asked` | First save of extra question text | `{ questionId, from, question }` |
| `extra_question_edited` | Later save of extra question | same |
| `extra_question_comment` | Comment on extra Q | `{ questionId, commentId, comment }` |
| `note_added` | Overall viva comment | `{ commentId, comment }` |
| `session_saved` | `completeSession` when source ≠ `"vivapilot"` | `{ source }` (`save` or `portal`) |
| `session_submitted` | `completeSession` when source === `"vivapilot"` | `{ source: "vivapilot" }` |

Examples from implementation:

```js
{ timestamp, type: "session_started", href }
{ timestamp, type: "rubric_marked", rubricId: 17, portalId: "975", answer: "yes" }
{ timestamp, type: "workflow_question_asked", rubricId: 25, portalId: "983", questionId: "workflow-trekking-002", category: "workflow", question: "..." }
{ timestamp, type: "note_added", commentId: "vc-...", comment: "Overall: weak on JWT." }
```

---

## 14. TIMER / STAGES

**Timer is not implemented.** Session has `timer: { plannedDurationMinutes: 30 }` only. No countdown, pause, reset, or elapsed clock in the UI.

**Stages are not implemented.** `currentStage` is `"setup"` at create and never changes. Spec stages (SETUP/RUN, DEMO+RUBRICS, GITHUB+THEORY+CODING) are not in the panel.

On refresh, those placeholder fields persist as stored; they still do nothing.

Recording gate is the only start gate. Clicking **No — not started** sets `confirmed: false` (not null), so the cockpit **still opens**. Hint about starting Meet only appears on the gate while `confirmed === false`, which after Rec No is immediately left. **Recording: yes/no** button on the project card sets `confirmed` back to `null` to re-show the gate.

---

## 15. QUESTION SELECTION

Implemented in `VP.pickQuestion` (`questions.js`).

Shared helpers:

- `active(list)`: `q.active !== false`
- `matchesProject`: if `q.projectId` → must equal `projectType`; else if `q.projects` nonempty → if project unknown, keep questions whose `projects.length > 1`; else `projects.includes(projectType)`; else true
- `askedQuestionIds(session)`: all `asked[].id` across **all** rubrics
- Fisher–Yates `shuffle`; pick `shuffle(candidates)[0]` (random, not hashed)

`pickFrom(pool, { usedIds, usedCategories, allowRepeat, preferNewCategory })`:

1. unused = pool not in `usedIds`
2. if preferNewCategory and usedCategories nonempty, prefer unused whose `category` not in set; fall back to unused
3. if no candidates: if `allowRepeat` and pool nonempty, use full pool; else `null`

### Greeting

**NOT IMPLEMENTED.** No files, no picker.

### Rubrics 1–24

No bank. Ask inserts `"Please demonstrate: " + title`. No randomization.

### Workflow (#25)

Unknown project → error. Else active workflow questions matching project and rubric 25. `allowRepeat` after first ask. Duplicate ids avoided until pool exhausted.

### Theory (#26–28)

Pool = concat backend + frontend + database + others (active, project match). `preferNewCategory: true` using categories already used on numbers 26–28. Duplicate ids across those asks avoided. `allowRepeat` after that rubric already has an asked item (Ask another). **Does not** require three different files; it prefers unused **category strings**.

### Frontend coding (#29)

`banks.coding.frontend` only.

### Backend coding (#30)

`banks.coding.backend` only.

### Database coding

File loaded. **No rubric maps to it. Never picked.**

### Ask another

`allowRepeat` true when that rubric’s `asked.length > 0`. After unique ids are exhausted, repeats from the full pool.

### Inactive filtering

`active !== false`. All current JSON entries are `active: true`.

---

## 16. FEEDBACK

**NOT IMPLEMENTED.**

No feedback JSON, no categories, no builder, no storage fields named feedback, no export section for feedback. Closest implemented pieces: extra-question comments and overall `session.comments` (event `note_added`).

---

## 17. GITHUB

**No GitHub checking UI and no GitHub API.**

Session placeholder:

```js
github: { checked: false, repositoryUrl: "", valid: null, notes: "" }
```

Export copies this object and CSV columns `github_checked` / `github_valid` (always false / empty unless something else mutated storage). Nothing in `panel.js` or `content.js` writes these fields.

---

## 18. EXPORTS

All in `extension/lib/export.js`, triggered from cockpit buttons. Current student unless ZIP.

### JSON — `Download JSON`

- `VP.downloadJson(session)`
- Filename: `{sessionId}.json`
- Body: `JSON.stringify(VP.sessionToExport(session), null, 2)`
- **Current session only**

`sessionToExport` fields:

- `sessionId`, `status`, `startedAt`, `endedAt`, `student`, `projectType`, `recording`
- `rubricSummary` `{ total, yes, no, pending, completed }`
- `rubrics` keyed by **number** (not portalId): `{ portalId, number, title, answer, questionsAsked[] }`; 29/30 also `codingTask` = last asked or null
- `workflow` `{ result: rubric25.answer ?? session.workflow.result, notes, questionsAsked }`
- `theory.questions` length 3, labels Theory Question 1–3, spread of rubric 26–28 export rows
- `coding` `{ frontend: r29 questionsAsked, backend: r30 questionsAsked, frontendResult, backendResult }`
- `github`, `extraQuestions`, `comments`, `notes`, `events`

`questionsAsked` entries: `id, category, text, originalText, edited, custom, askedAt, editedAt`.

### CSV — `Download CSV`

- Filename: `{sessionId}.csv`
- **One session** as a single data row plus header
- Headers (`VP.CSV_HEADERS`):  
  `session_id, roll_no, student_name, email, project, start_time, end_time, duration_seconds, recording_confirmed, rubrics_yes, rubrics_no, rubrics_pending, workflow_result, theory_correct, theory_partial, theory_wrong, frontend_result, backend_result, github_checked, github_valid, notes_count`
- `project` column is `session.projectType`, not the raw portal project string
- `duration_seconds` from startedAt to endedAt or `Date.now()`
- `theory_partial` is **always 0** (`VP.theoryCounts` hardcodes `partial: 0`)
- `theory_correct` / `theory_wrong` = count of rubrics 26–28 with answer yes/no
- `frontend_result` / `backend_result`: `lastResult(session.coding.frontend|backend)` then fallback rubric 29/30 answer. Because coding arrays are never filled, this is the rubric answer
- `notes_count` = `comments.length` + sum of extra-question comments (**not** `session.notes.length`)

### ZIP — `Download all vivas`

- `VP.downloadAllZip(VP.sessionList(state.sessions))` after `refreshStore`
- Filename: `VivaPilot_{YYYY-MM-DD}.zip`
- **All sessions in storage**
- Per session: `{roll}.json` if unique roll; if duplicate rolls, first `{roll}.json` then `{sessionId}.json`
- Plus `summary.csv` of all sessions
- ZIP method: STORE (no compression), custom `VP.buildZip`

---

## 19. UI

Side panel header: **VivaPilot** | **Cockpit** | **History**

### Cockpit section order (actual)

1. Optional unexpected-count warning  
2. **Recording check** (only while `recording.confirmed == null`) — not shown with the rest  
3. Student card (photo, roll+name, email, CGPA, theory, links)  
4. **Project** (label, Trekking, Placement, Recording yes/no)  
5. Progress (completed/total, Yes/No/Pending counts, Yes all / No all / Clear all / Re-scan)  
6. **Rubrics** (all detected cards)  
7. Sticky **Select all NO**  
8. **Extra questions**  
9. **Viva comments**  
10. Download JSON / CSV / ZIP, **Save**, **Submit**, notices  

There are **no** Timer, Greeting, Theory, Coding, GitHub, Feedback, or End viva sections as separate stages. Theory/coding/workflow are **inside rubric cards 25–30**.

### Rubric card buttons

- Ask question / Ask another / Show task / Show another task  
- Write my own  
- Edit (if something asked and not editing)  
- Yes / No  

### Extra questions

- Add question → textarea → Save question / Cancel  
- Edit, Comment (repeatable)  
- Comments listed; no delete, no edit-existing-comment  

### Viva comments

- Add comment → Save comment  
- Multiple overall comments; no delete  

### History tab

List by `startedAt` desc: roll, name, project label, tag In progress / Submitted (`submittedVia === "vivapilot"`) / Saved, Open, Delete.

Open sets `state.session` to that object, `saveSession` (makes it current), switches to Cockpit. Cockpit still needs a matching viva page snapshot for full UI (`isVivaPage`). Opening history while not on that student’s page shows “Open a VivaFlow student viva page…” if snapshot is not a viva page.

### Modals

Bulk confirm, Submit confirm (warns if pending radios; portal rejects blanks), Delete confirm.

---

## 20. POPUP

`popup.html` width 360px.

- Title VivaPilot + `v` + `manifest.version`
- Row “Extension enabled” + checkbox `data-key="enabled"` default checked  
  - Load/save `chrome.storage.local.enabled`  
  - **Unread by the rest of the extension**
- Status text: checking / wrong host / rubric count / reload page
- Button **Open cockpit** starts **disabled**

Enable path: hostname matches `/(^|\.)study\.iitm\.ac.in$/i` **and** `VP_PING` `{ ok: true }`.

Open click:

1. `sessionStore.set({ cockpitTabId: tab.id })`
2. `chrome.sidePanel.setOptions({ tabId, path: "panel.html", enabled: true })`
3. `chrome.sidePanel.open({ tabId })`
4. `window.close()`

On failure: button text “Couldn't open — reload & retry”.

Wrong host: button text “Open a viva page first”, never enabled.  
Ping fail: “Reload the page first”, stays disabled.

Popup does not talk to the panel except via stored tab id.

---

## 21. ERROR HANDLING

| Situation | Actual behavior |
|---|---|
| Invalid / non-viva page | `isVivaPage` false → cockpit empty: “Open a VivaFlow student viva page…”. Popup may still ping if host matches. |
| Missing student / roll | `saveHistory` returns `{ ok: false, error: "No student viva page to save." }`. `parseRollName` may yield empty roll. Session id becomes `UNKNOWN-...` if roll missing at create. |
| Missing / ambiguous project | Stays `unknown`. Workflow Ask blocked. OR titles unsplit. Banner if `projectAmbiguous && type === "unknown"`. |
| Wrong rubric count | Warning; bulk still allowed after confirm. |
| Malformed question JSON | `loadQuestionBanks` throws; panel catches, `console.warn`, banks stay null. Ask on 25–30: `"Question banks are not loaded."` Rubrics 1–24 Ask still works. |
| Storage errors | Not specially caught beyond Promise rejection → panel `state.error`. `saveChain` serializes writes. |
| Messaging errors | Panel catch → `state.error`. Boot: reload-page message. Popup ping catch → reload UI. Broadcast lastError ignored. |
| Mark radio missing | `{ ok: false, error: "Rubric {id} not found." }` or `"Radio for {answer} not found."` → `state.error` |
| Portal submit missing | Submit reports saved locally but button not found. |
| Export | `downloadBlob` via `<a download>`. No try/catch in export helpers. |
| Empty question/comment save | Notice, stay in editor. |
| `enabled: false` | **No effect.** |

---

## 22. BUILD PROCESS

**Dependencies:** none in `package.json` (`dependencies` / `devDependencies` absent). `package-lock.json` lockfileVersion 3, empty package deps.

Commands:

```bash
npm run check     # node --check every extension/**/*.js
npm run verify    # node scripts/verify-portal.mjs
npm run build     # node build.mjs
node build.mjs    # same: rm build/, cp extension/ → build/
```

Load in Chrome: `chrome://extensions` → Developer mode → Load unpacked → select **`build/`** (not `extension/`). After source edits, rebuild (or copy) and reload the extension.

Firefox (README): `about:debugging` → Load Temporary Add-on → `build/manifest.json`. Gecko id `vivapilot@local`.

CI: checkout, Node 20, `npm run check`, parse manifest JSON, `npm run build`. **Does not run verify.**

---

## 23. DEPENDENCIES

| Kind | Packages |
|---|---|
| npm runtime | **none** |
| npm dev | **none** |
| Third-party JS libraries in extension | **none** |
| ZIP | custom STORE implementation (`zip.js`) |
| Node builtins used by scripts | `fs`, `path`, `url`, `vm` |

Portal page itself uses SweetAlert (`swal`) in captured HTML; that is **not** part of the extension.

---

## 24. CURRENT FEATURES CHECKLIST

### IMPLEMENTED

- [x] MV3 popup + side panel + content script + service worker
- [x] Host-gated Open cockpit + VP_PING
- [x] Student extraction (roll, name, email, CGPA, theory, project, links, photo)
- [x] Project detect + manual Trekking/Placement
- [x] 30-rubric scan from `.rubric-id` / o1 / o2
- [x] YES / NO per rubric via `click()`
- [x] Bulk YES / NO / CLEAR with confirm modal
- [x] Sticky Select all NO
- [x] Portal radio change observer → session
- [x] Unexpected count warning (expected 30)
- [x] Recording confirmation gate (manual)
- [x] Session create / resume by roll / history / delete
- [x] Event log append-only
- [x] Rubric 25 workflow questions (project-specific)
- [x] Rubrics 26–28 theory pool + category diversity
- [x] Rubric 29 frontend coding tasks
- [x] Rubric 30 backend coding tasks
- [x] Ask another / Show another task (keeps prior asked)
- [x] Write my own + Edit question (originalText / edited)
- [x] Extra questions + comments
- [x] Overall viva comments
- [x] Save to history
- [x] Submit = save + click `#final-submit`
- [x] Auto-save if portal Submit clicked while content script bound
- [x] JSON / CSV / ZIP export
- [x] `scripts/verify-portal.mjs` DOM + picker checks
- [x] `npm run check` / `npm run build`

### PARTIALLY IMPLEMENTED

- [ ] Popup “Extension enabled” (stored, not honored)
- [ ] Session `timer` / `currentStage` (fields only)
- [ ] Session `github` / `workflow` / `theory` / `coding` / `notes` (schema/export only; not driven by UI)
- [ ] Theory `expected` answers and workflow `followUps` (data exists; UI does not show them)
- [ ] `coding/database.json` (loaded, unused)
- [ ] Manifest icons (PNG paths, SVG only on disk)
- [ ] `scripting` permission (unused)
- [ ] README (describes boilerplate, not this cockpit)
- [ ] Recording “No” still enters cockpit
- [ ] History Open of a completed session vs live page attach rules

### NOT IMPLEMENTED

- [ ] Countdown timer / pause / reset / stage auto-advance
- [ ] Greeting / setup scripts
- [ ] GitHub checklist or API
- [ ] Feedback templates / builder / ending scripts
- [ ] Auto YES/NO from answers
- [ ] Meet recording verification
- [ ] Per-rubric Clear
- [ ] Keyboard commands
- [ ] Remote backend / AI
- [ ] Additional project types without code edits
- [ ] `web_accessible_resources` (not needed today because banks load from the panel origin)

---

## 25. KNOWN LIMITATIONS

From the code, not hypothetical:

1. **DOM fragility.** Selectors depend on `h6` “Student Details”, `h4.text-purple`, hidden `.rubric-id` + next sibling, `#r{id}o1/o2`. Portal redesign breaks extract/mark.
2. **VivaFlow-only.** Host permission and `VP.HOST` are `*.study.iitm.ac.in`.
3. **Page reload.** Content script at `document_idle`. After extension reload, viva page must be reloaded for ping/scan.
4. **Side panel tab binding.** Wrong `cockpitTabId` can attach to another IITM tab.
5. **`chrome.storage.local` quota.** All sessions + full event logs + asked text live in one area. No eviction.
6. **Question banks are small and static.** No server update. Database coding unused. Theory `difficulty` unused.
7. **Export CSV is a summary row**, not a full transcript. JSON has the detail.
8. **Ambiguous project** stays unknown until click; workflow Ask blocked.
9. **Save marks session completed**, so the next attach for that roll is a new session.
10. **Portal submit** still runs portal `swal` confirm; VivaPilot only clicks the button.
11. **PNG icons missing** from `extension/icons/` vs manifest.
12. **`enabled` toggle is a no-op.**
13. **No individual Clear**; clicking Yes when already Yes is a no-op.
14. **Opening History** does not rescan a different student page; cockpit empty if snapshot is not a viva page.
15. **CI does not run `verify`.**
16. **`followUps` / `expected` not shown**, so examiners do not see bank-provided prompts/answers in the UI.

---

## 26. SECURITY / PRIVACY

**Stored locally (`chrome.storage.local`):** student PII from the portal (roll, name, email, CGPA, marks, project, URLs, photo URL), rubric answers, asked questions, comments, event log, popup `enabled`.

**Where:** the examiner’s browser profile. Not sent to a VivaPilot server (there is none).

**Network requests made by the extension code:**

- `fetch(chrome.runtime.getURL("data/..."))` — extension package, not the internet.
- Side panel `<img src="{photoUrl}">` and `<a href>` to problem/presentation/video — those URLs come from the portal (Google user content / Drive / Docs in the captured page). The browser will request them if the UI renders them.
- Content script does not call fetch.
- No analytics, no auth to third-party APIs, no GitHub API, no Meet API.

**Permissions:** `storage`, `scripting` (unused), `activeTab`, `sidePanel`, `tabs`, host `*://*.study.iitm.ac.in/*`.

**XSS:** panel uses `innerHTML` with `esc()` on student/question/comment strings.

**Portal click:** Submit clicks the real portal button; the portal then posts its own payload (outside this extension’s code).

---

## 27. TESTING

| Artifact | What it tests |
|---|---|
| `npm run check` | Syntax of all `extension/**/*.js` |
| `scripts/verify-portal.mjs` | Captured HTML: 30 `.rubric-id`, 30 o1, 30 o2, student h4/h5, project string, Problem Statement / Presentation / Video text, CGPA/Theory headings, portal submit reads `.checked`, no radio `change` listener in page source. Then VM-load libs: `parseRollName`, `detectProject`, `splitOrTitle`, session id/events, `completeSession`, CSV header, ZIP signature, rubric_actions mapping, pickQuestion for 25–30, export edited text. |
| `npm run build` | Copy succeeded |
| CI | check + manifest JSON + build. **Not verify.** |
| Browser tests | **None in repo** (no Playwright/Jest) |

Manual: load `build/`, open captured-like viva page, Open cockpit.

---

## 28. ACTUAL CURRENT DATA

Counted from `extension/data/*.json` on 2026-08-17:

| Item | Count |
|---|---|
| Project configurations (`VP.PROJECTS`) | **2** (trekking, placement) |
| Official portal rubrics expected | **30** |
| Rubric action mappings | **6** (25–30) |
| Greetings | **0** (no files) |
| Workflow questions | **10** (5+5) |
| Theory backend | **7** |
| Theory frontend | **7** |
| Theory database | **7** |
| Theory others | **10** |
| Theory total (picker pool) | **31** |
| Coding frontend | **8** |
| Coding backend | **8** |
| Coding database | **3** (unused by picker) |
| Feedback templates | **0** |
| Ending templates | **0** |
| Inactive questions (`active: false`) | **0** |

---

## 29. IMPORTANT CODE SNIPPETS

### Manifest content scripts / side panel

See §3. Exact paths: `lib/selectors.js`, `lib/extract.js`, `lib/rubrics.js`, `lib/session.js`, `content.js`; `side_panel.default_path` = `panel.html`.

### Student extraction

```js
VP.parseRollName = (raw) => {
  const s = (raw || "").replace(/\s+/g, " ").trim();
  const m = s.match(/^(\d{2}[A-Za-z]\d{7})\s+(.+)$/);
  if (m) return { rollNo: m[1].toUpperCase(), name: m[2].trim() };
  // ...
};
```

Card: `h6` text `"student details"` → parent. Name `h4.text-purple`, email `h5.text-purple`.

### Rubric detection + mark

```js
yesRadios: 'input[type="radio"][id$="o1"]',
noRadios: 'input[type="radio"][id$="o2"]',
yesRadio: (id) => `#r${id}o1`,
noRadio: (id) => `#r${id}o2`,
```

YES/NO: `target.click()` then fallback `checked` + `input`/`change`. CLEAR: `checked = false` + events.

### Messaging

Panel: `chrome.tabs.sendMessage(state.tabId, message)`  
Content listener types: `VP_PING`, `VP_SCAN`, `VP_MARK`, `VP_MARK_ALL`, `VP_SAVE_HISTORY`, `VP_SUBMIT_PORTAL`  
Broadcasts: `VP_PORTAL_CHANGED`, `VP_SESSION_SAVED`

### Session create + storage

```js
VP.loadStore = async () => {
  const v = await chrome.storage.local.get({ sessions: {}, currentSessionId: null });
  return { sessions: v.sessions || {}, currentSessionId: v.currentSessionId || null };
};
VP.saveSession = (session) => {
  saveChain = saveChain.then(async () => {
    const store = await VP.loadStore();
    store.sessions[session.sessionId] = session;
    store.currentSessionId = session.sessionId;
    await chrome.storage.local.set(store);
  });
  return saveChain;
};
```

### Question selection (theory)

Pool = all theory files; `preferNewCategory: true`; shuffle first candidate.

### Event logging

```js
VP.appendEvent = (session, type, extra = {}) => {
  session.events.push({ timestamp: VP.nowIso(), type, ...extra });
  return session;
};
```

### ZIP

`VP.buildZip(files)` — signatures `0x04034b50` / `0x02014b50` / `0x06054b50`, method 0 STORE.

---

## 30. DATA FLOW EXAMPLE

Student page: roll `24F2003946`, name `CHANDRA SHANKAR NARAYAN`, project string both apps.

**Greeting selected** — **DOES NOT HAPPEN.** No greeting picker.

**Feedback / End viva as spec stages** — **DO NOT HAPPEN.** Examiner uses Save or Submit.

Realistic path with actual objects/events:

1. **Open cockpit**  
   Popup `VP_PING` → content `{ ok, rubricCount: 30, isVivaPage: true }`.  
   `cockpitTabId` stored. Panel `loadQuestionBanks()`, `VP_SCAN`.  
   `extractPortal` → `projectType: "unknown"`, `projectAmbiguous: true`.  
   `createSession` → `status: "in_progress"`, `events: [session_started]`, `recording.confirmed: null`.  
   Storage `{ sessions[id], currentSessionId }`.

2. **Recording confirmed**  
   Examiner clicks Yes. `recording.confirmed = true`, `recording_confirmed` event. Gate dismissed. Cockpit HTML rendered.

3. **Project Trekking**  
   `projectType = "trekking"`, `project_selected`. Rescan; OR titles split to trekking side.

4. **Rubrics demonstrated (e.g. #17 Yes)**  
   `VP_MARK` portalId of rubric 17, answer yes. Radio `#r{id}o1` clicked. `rubric_marked`. Session `rubrics[id].answer = "yes"`. Snapshot counts increment.

5. **#25 Ask**  
   `pickQuestion` workflow trekking. `asked[]` grows. `workflow_question_asked`. Radio unchanged until Yes/No.

6. **#26 Ask**  
   Theory pick, unused category preferred. `rubric_question_asked`.

7. **#27 Ask**  
   Another theory id/category. Same event type.

8. **#28 Ask**  
   Third theory.

9. **#29 Show task**  
   Frontend coding pool. `coding_question_asked`. Label “Show task”.

10. **#30 Show task**  
    Backend coding. Same.

11. **Extra question / viva comment** (optional)  
    `extra_question_added` → `extra_question_asked`; `note_added` for overall comments.

12. **Submit**  
    Modal. `VP_SUBMIT_PORTAL` → `completeSession(..., "vivapilot")` → `session_submitted`, `status: "completed"`, `submittedVia: "vivapilot"`. `skipNextPortalSave`, click `#final-submit`. Portal’s own `getAllResponses` / `swal` runs. Panel notice to finish portal confirm.

13. **JSON export**  
    `{sessionId}.json` from `sessionToExport`: rubrics 1–30 by number, workflow/theory/coding views, extraQuestions, comments, events.

If the examiner clicked portal Submit instead: `saveHistory("portal")` → `session_saved`, `submittedVia: "portal"`, History tag **Saved** not Submitted.

---

## 31. RECOMMENDATIONS FOR NEXT DEVELOPMENT

Do not implement in this handoff. Risks and gaps from the current code:

### HIGH PRIORITY

- Manifest icon PNGs are missing; Chrome may show a generic/broken action icon.
- Popup `enabled` is dead UI; either wire it or remove it to avoid false sense of control.
- README contradicts the working cockpit; next assistant will follow README unless told otherwise.
- Save completes the session; examiners who “save mid-viva” get a new session on reattach. Confirm this is intended.
- Selectors are tightly coupled to current VivaFlow markup; any portal class/id change is a production break. Keep `verify-portal.mjs` in CI (`verify` is not in CI today).
- `scripting` permission unused — extra privilege.

### MEDIUM PRIORITY

- `timer` / `currentStage` / `github` / `notes` / `session.coding` arrays invite later code to assume they work.
- Theory `expected` and workflow `followUps` are collected then hidden.
- `coding/database.json` loaded every panel boot for no feature.
- History Open vs live snapshot mismatch.
- Recording No still proceeds; gate hint is effectively unreachable after the click.
- CSV `notes_count` ignores `session.notes` and extra question **text**, only comment counts.
- No per-rubric clear; cannot uncheck except Clear all.
- Storage grows without retention policy.

### LOW PRIORITY

- `findSessionForStudent` unused.
- `isMcq` / `yesValue` stored unused.
- Duplicate `text` and `question` fields on asked items.
- Classic global `VivaPilot` IIFE vs ES modules; fine at current size, painful if the panel grows.
- Firefox listed in README/manifest; **NOT DETERMINED FROM CURRENT CODE** whether the side panel path is tested on Firefox.

---

## 32. FINAL MACHINE-READABLE SUMMARY

```json
{
  "projectName": "VivaPilot",
  "version": "0.1.0",
  "architecture": "MV3 Chrome extension: content script DOM adapter + side-panel cockpit + chrome.storage.local sessions; no bundler; classic IIFE global VivaPilot",
  "manifestVersion": 3,
  "implementedFeatures": [
    "student_extraction",
    "project_detect_and_manual_select",
    "rubric_scan_mark_observe",
    "bulk_yes_no_clear",
    "recording_gate_manual",
    "session_persistence_history",
    "event_log_append_only",
    "rubric_25_workflow_questions",
    "rubric_26_28_theory_questions",
    "rubric_29_frontend_coding",
    "rubric_30_backend_coding",
    "ask_another",
    "write_own_and_edit_question",
    "extra_questions_and_comments",
    "overall_viva_comments",
    "save_history",
    "submit_clicks_portal",
    "json_csv_zip_export",
    "portal_html_verify_script"
  ],
  "partialFeatures": [
    "popup_enabled_toggle_stored_not_honored",
    "timer_field_only",
    "currentStage_field_only",
    "github_schema_only",
    "workflow_theory_coding_session_arrays_unused",
    "theory_expected_and_workflow_followUps_not_shown",
    "coding_database_bank_loaded_unused",
    "manifest_png_icons_missing_on_disk"
  ],
  "notImplementedFeatures": [
    "countdown_timer",
    "stage_machine",
    "greetings",
    "github_ui_or_api",
    "feedback_builder",
    "ending_scripts",
    "auto_scoring",
    "meet_api",
    "backend_server",
    "keyboard_commands"
  ],
  "entryPoints": [
    "extension/manifest.json",
    "extension/background.js",
    "extension/popup.js",
    "extension/content.js",
    "extension/panel.js"
  ],
  "importantFiles": [
    "extension/manifest.json",
    "extension/content.js",
    "extension/panel.js",
    "extension/lib/selectors.js",
    "extension/lib/extract.js",
    "extension/lib/rubrics.js",
    "extension/lib/session.js",
    "extension/lib/questions.js",
    "extension/lib/export.js",
    "extension/lib/zip.js",
    "extension/data/rubric_actions.json",
    "scripts/verify-portal.mjs",
    "build.mjs"
  ],
  "storage": {
    "chrome.storage.local": {
      "sessions": "map of sessionId to session",
      "currentSessionId": "string or null",
      "enabled": "boolean from popup, unused elsewhere"
    },
    "chrome.storage.session": {
      "cockpitTabId": "number, fallback to local"
    }
  },
  "messageTypes": [
    "VP_PING",
    "VP_SCAN",
    "VP_MARK",
    "VP_MARK_ALL",
    "VP_SAVE_HISTORY",
    "VP_SUBMIT_PORTAL",
    "VP_PORTAL_CHANGED",
    "VP_SESSION_SAVED"
  ],
  "dataFiles": [
    "extension/data/rubric_actions.json",
    "extension/data/workflow_questions.json",
    "extension/data/theory/backend.json",
    "extension/data/theory/frontend.json",
    "extension/data/theory/database.json",
    "extension/data/theory/others.json",
    "extension/data/coding/frontend.json",
    "extension/data/coding/backend.json",
    "extension/data/coding/database.json"
  ],
  "projectTypes": ["trekking", "placement", "unknown"],
  "rubricCount": 30,
  "questionBankCounts": {
    "workflow": 10,
    "theoryBackend": 7,
    "theoryFrontend": 7,
    "theoryDatabase": 7,
    "theoryOthers": 10,
    "codingFrontend": 8,
    "codingBackend": 8,
    "codingDatabase": 3,
    "greetings": 0,
    "feedback": 0,
    "ending": 0
  },
  "specialRubrics": {
    "25": "workflow",
    "26": "theory_1",
    "27": "theory_2",
    "28": "theory_3",
    "29": "frontend_coding",
    "30": "backend_coding"
  },
  "yesSelector": "input[type=\"radio\"][id$=\"o1\"]",
  "noSelector": "input[type=\"radio\"][id$=\"o2\"]",
  "hostPermission": "*://*.study.iitm.ac.in/*"
}
```

---

*End of handoff. Prefer this file over `README.md` and `extension-spec+prompt.txt` for describing what the code does today.*
