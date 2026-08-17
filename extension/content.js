/* Content script — DOM adapter. Session state lives in chrome.storage.local. */
(() => {
  "use strict";
  const VP = globalThis.VivaPilot;
  if (!VP?.SELECTORS) return;

  let stopObserve = null;
  let applying = false;
  let saving = false;
  let skipNextPortalSave = false;
  let projectTypeHint = "";

  const snapshot = (projectType) => {
    const portal = VP.extractPortal();
    const type = projectType || projectTypeHint || portal.projectType;
    const scanned = VP.scanRubrics(document, type);
    const detection = VP.detectCourseAndProject
      ? VP.detectCourseAndProject(portal.student?.project, scanned.rubrics)
      : (portal.detection || { legacyProjectType: type, projectAmbiguous: portal.projectAmbiguous });
    return {
      ...portal,
      projectType: type,
      ...scanned,
      detection,
      projectAmbiguous: detection.projectAmbiguous ?? portal.projectAmbiguous,
      hasPortalSubmit: !!VP.findPortalSubmit(),
    };
  };

  const broadcast = (type, extra = {}) => {
    chrome.runtime.sendMessage({ type, ...extra }, () => {
      void chrome.runtime.lastError;
    });
  };

  const startObserve = (projectType) => {
    projectTypeHint = projectType || projectTypeHint;
    stopObserve?.();
    stopObserve = VP.observeRubrics(() => {
      if (applying) return;
      broadcast("VP_PORTAL_CHANGED", { payload: snapshot(projectTypeHint) });
    });
  };

  VP.findPortalSubmit = (doc = document) => {
    const byId = doc.querySelector(VP.SELECTORS.finalSubmit);
    if (byId) return byId;
    const root = doc.querySelector("#content") || doc;
    return [...root.querySelectorAll("button, input[type=button], input[type=submit], a.btn")].find((el) => {
      const label = (el.textContent || el.value || "").replace(/\s+/g, " ").trim();
      return /^submit$/i.test(label) || /final.?submit/i.test(el.id || "");
    }) || null;
  };

  const saveHistory = async (source, sessionId, panelSession) => {
    if (saving) return { ok: true, skipped: true };
    saving = true;
    try {
      const scan = snapshot(projectTypeHint);
      const roll = scan.student?.rollNo;
      if (!scan.isVivaPage || !roll) {
        return { ok: false, error: "No student viva page to save." };
      }
      const store = await VP.loadStore();
      const session = VP.getOrCreateSession({
        student: scan.student,
        projectType: scan.projectType,
        href: scan.href,
        detection: scan.detection,
        sessions: store.sessions,
        sessionId,
      });
      session.student = { ...scan.student };
      VP.ensureSessionLists(session);
      if (panelSession && VP.adoptExaminerData
        && VP.normalizeRoll(panelSession.student?.rollNo) === VP.normalizeRoll(scan.student?.rollNo)) {
        VP.adoptExaminerData(session, panelSession);
      }
      if (session.course?.detection !== "manual" && session.project?.selection !== "manual") {
        if (session.projectType === "unknown" && scan.projectType !== "unknown") {
          session.projectType = scan.projectType;
        }
        if (scan.detection && VP.applyDetectionToSession) {
          VP.applyDetectionToSession(session, scan.detection, { method: "automatic", emit: false });
        }
      }
      VP.syncRubricsIntoSession(session, scan.rubrics, scan.student);
      VP.stampRecordKey(session);
      VP.completeSession(session, source);
      await VP.saveSession(session);
      broadcast("VP_SESSION_SAVED", { sessionId: session.sessionId, payload: scan, source });
      return { ok: true, sessionId: session.sessionId, payload: scan };
    } finally {
      setTimeout(() => { saving = false; }, 800);
    }
  };

  const bindPortalSubmit = () => {
    const btn = VP.findPortalSubmit();
    if (!btn || btn.dataset.vpSubmitBound) return btn;
    btn.dataset.vpSubmitBound = "1";
    btn.addEventListener("click", () => {
      if (skipNextPortalSave) {
        skipNextPortalSave = false;
        return;
      }
      saveHistory("portal");
    }, true);
    return btn;
  };

  bindPortalSubmit();
  const submitMo = new MutationObserver(() => bindPortalSubmit());
  submitMo.observe(document.documentElement, { childList: true, subtree: true });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg?.type) return;

    if (msg.type === "VP_PING") {
      sendResponse({
        ok: true,
        href: location.href,
        rubricCount: document.querySelectorAll(VP.SELECTORS.rubricIdNodes).length,
        isVivaPage: VP.extractPortal().isVivaPage,
        hasPortalSubmit: !!VP.findPortalSubmit(),
      });
      return;
    }

    if (msg.type === "VP_SCAN") {
      const scan = snapshot(msg.projectType);
      startObserve(scan.projectType);
      bindPortalSubmit();
      sendResponse({ ok: true, payload: scan });
      return;
    }

    if (msg.type === "VP_MARK") {
      applying = true;
      const result = VP.markRubric(String(msg.portalId), msg.answer);
      const scan = snapshot(msg.projectType);
      sendResponse({ ok: result.ok, error: result.error, payload: scan, marked: result });
      setTimeout(() => { applying = false; }, 300);
      return;
    }

    if (msg.type === "VP_MARK_ALL") {
      applying = true;
      const result = VP.markAllRubrics(msg.answer);
      const scan = snapshot(msg.projectType);
      sendResponse({ ok: result.ok, payload: scan });
      setTimeout(() => { applying = false; }, 300);
      return;
    }

    if (msg.type === "VP_RESTORE_ANSWERS") {
      applying = true;
      (msg.answers || []).forEach((row) => {
        if (row?.portalId && (row.answer === "yes" || row.answer === "no" || row.answer === "clear")) {
          VP.markRubric(String(row.portalId), row.answer);
        }
      });
      const scan = snapshot(msg.projectType);
      sendResponse({ ok: true, payload: scan });
      setTimeout(() => { applying = false; }, 300);
      return;
    }

    if (msg.type === "VP_SAVE_HISTORY") {
      saveHistory(msg.source || "save", msg.sessionId, msg.session).then(sendResponse);
      return true;
    }

    if (msg.type === "VP_SUBMIT_PORTAL") {
      saveHistory("vivapilot", msg.sessionId, msg.session).then((saved) => {
        const btn = bindPortalSubmit();
        if (!btn) {
          sendResponse({
            ok: false,
            saved: saved.ok,
            error: "Portal Submit button (#final-submit) was not found. Use Save, then submit on the portal.",
            payload: saved.payload,
          });
          return;
        }
        skipNextPortalSave = true;
        btn.click();
        sendResponse({ ok: true, saved: saved.ok, payload: saved.payload, sessionId: saved.sessionId });
      });
      return true;
    }
  });
})();
