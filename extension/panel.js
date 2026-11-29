/* Side-panel cockpit. Portal DOM work stays in the content script. */
(() => {
  "use strict";
  const VP = globalThis.VivaPilot;
  const app = document.getElementById("app");
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));

  const state = {
    view: "cockpit",
    tabId: null,
    snapshot: null,
    session: null,
    reviewSession: null,
    sessions: {},
    error: "",
    notice: "",
    editing: null,
  };

  const isReview = () => state.view === "review" && !!state.reviewSession;
  const displaySession = () => (isReview() ? state.reviewSession : state.session);

  const sessionStore = chrome.storage.session || chrome.storage.local;

  const send = async (message) => {
    if (!state.tabId) throw new Error("No viva tab");
    return chrome.tabs.sendMessage(state.tabId, message);
  };

  async function resolveTab() {
    const stored = await sessionStore.get("cockpitTabId");
    if (stored.cockpitTabId) {
      try { return await chrome.tabs.get(stored.cockpitTabId); } catch {}
    }
    const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (active?.id) return active;
    const matches = [
      ...(await chrome.tabs.query({ url: "*://*.study.iitm.ac.in/*" })),
      ...(await chrome.tabs.query({ url: "*://viva-workflow-*.run.app/*" })),
    ];
    return matches[0] || null;
  }

  function showModal({ title, body, actions }) {
    const modal = document.getElementById("modal");
    document.getElementById("modal-title").textContent = title;
    document.getElementById("modal-body").innerHTML = body;
    const box = document.getElementById("modal-actions");
    box.innerHTML = "";
    actions.forEach((a) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn " + (a.className || "ghost");
      b.textContent = a.label;
      b.addEventListener("click", async () => {
        modal.hidden = true;
        if (a.onClick) await a.onClick();
      });
      box.appendChild(b);
    });
    modal.hidden = false;
  }

  async function persist() {
    if (isReview()) return;
    if (state.session) await VP.saveSession(state.session);
  }

  async function refreshStore() {
    const store = await VP.loadStore();
    state.sessions = store.sessions;
    if (state.session) state.session = store.sessions[state.session.sessionId] || state.session;
  }

  async function attachSession(scan) {
    await refreshStore();
    const roll = scan.student?.rollNo;
    if (!scan.isVivaPage) {
      state.session = null;
      return;
    }
    const detection = scan.detection || {};
    const sameStudent = VP.sessionMatchesScan(state.session, scan);
    state.session = VP.getOrCreateSession({
      student: scan.student,
      projectType: scan.projectType,
      href: scan.href,
      detection,
      sessions: state.sessions,
      sessionId: sameStudent ? state.session?.sessionId : undefined,
    });
    state.session.student = { ...scan.student };
    VP.ensureSessionLists(state.session);
    const manual = state.session.course?.detection === "manual" || state.session.project?.selection === "manual";
    if (!manual && scan.detection && VP.applyDetectionToSession) {
      VP.applyDetectionToSession(state.session, scan.detection, { method: "automatic", emit: true });
    } else if (!manual && state.session.projectType === "unknown" && scan.projectType !== "unknown") {
      state.session.projectType = scan.projectType;
    }
    if (scan.detection?.conflict && !manual) state.session.detectionConflict = true;
    const keptAnswers = {};
    Object.values(state.session.rubrics || {}).forEach((r) => {
      if (r.answer) keptAnswers[r.portalId] = r.answer;
    });
    VP.syncRubricsIntoSession(state.session, scan.rubrics, scan.student);
    const portalHasAnswers = (scan.rubrics || []).some((r) => r.answer != null);
    if (!portalHasAnswers) {
      Object.entries(keptAnswers).forEach(([id, answer]) => {
        if (state.session.rubrics[id]) state.session.rubrics[id].answer = answer;
      });
    }
    VP.stampRecordKey(state.session);
    await persist();
  }

  function applyScan(scan, meta = {}) {
    state.snapshot = scan;
    if (isReview() || !state.session) return;
    if (!VP.sessionMatchesScan(state.session, scan)) return;
    const before = {};
    Object.values(state.session.rubrics).forEach((r) => { before[r.portalId] = r.answer; });
    VP.syncRubricsIntoSession(state.session, scan.rubrics, scan.student);
    const portalHasAnswers = (scan.rubrics || []).some((r) => r.answer != null);
    if (!portalHasAnswers && !meta.event) {
      Object.entries(before).forEach(([id, answer]) => {
        if (answer && state.session.rubrics[id]) {
          state.session.rubrics[id].answer = answer;
        }
      });
    }
    if (meta.event) {
      VP.appendEvent(state.session, meta.event, meta.extra || {});
    } else if (!meta.silent) {
      scan.rubrics.forEach((r) => {
        if (before[r.portalId] !== r.answer && r.answer != null) {
          VP.appendEvent(state.session, "rubric_marked", {
            rubricId: r.number,
            portalId: r.portalId,
            answer: r.answer,
            source: "portal",
          });
        }
      });
    }
  }

  async function ingestScan(scan, meta = {}) {
    state.snapshot = scan;
    if (isReview()) return;
    if (!scan?.isVivaPage) return;
    if (!state.session || !VP.sessionMatchesScan(state.session, scan)) {
      if (state.session) await persist();
      await attachSession(scan);
      return;
    }
    applyScan(scan, meta);
    await persist();
  }

  async function scan(projectType) {
    const res = await send({
      type: "VP_SCAN",
      projectType: projectType || state.session?.projectType,
    });
    if (!res?.ok) throw new Error(res?.error || "Scan failed");
    await ingestScan(res.payload, { silent: true });
    return res.payload;
  }

  async function mark(portalId, answer, bulk = false) {
    if (isReview()) return;
    if (!bulk) {
      const current = state.snapshot?.rubrics.find((r) => r.portalId === String(portalId));
      if (current && current.answer === answer) return;
    }
    const res = await send({
      type: bulk ? "VP_MARK_ALL" : "VP_MARK",
      portalId,
      answer,
      projectType: state.session?.projectType,
    });
    if (!res?.ok) {
      state.error = res?.error || "Could not update the portal radio.";
      render();
      return;
    }
    const rubric = res.payload.rubrics.find((r) => r.portalId === String(portalId));
    applyScan(res.payload, {
      event: "rubric_marked",
      extra: bulk
        ? { answer, bulk: true, count: res.payload.counts.total }
        : { rubricId: rubric?.number, portalId: String(portalId), answer },
    });
    await persist();
    render();
  }

  function confirmBulk(answer, label) {
    const n = state.snapshot?.counts?.total ?? 0;
    const unexpected = state.snapshot?.unexpected;
    const warn = unexpected ? `<p class="warn">${esc(state.snapshot.warning)}</p>` : "";
    showModal({
      title: label,
      body: `${warn}<p>This will set <b>${n}</b> portal rubric radios to <b>${answer === "clear" ? "cleared" : answer.toUpperCase()}</b>.</p>`,
      actions: [
        { label: "Cancel", className: "ghost" },
        {
          label: label,
          className: answer === "yes" ? "ink" : "danger",
          onClick: () => mark(null, answer, true),
        },
      ],
    });
  }

  function askQuestion(r) {
    const action = VP.actionForRubric(r.number, state.session.course?.id);
    const row = state.session.rubrics[r.portalId];
    if (!row || !action) return;

    const allowRepeat = (row.asked || []).length > 0;
    const picked = VP.pickQuestion({
      rubricNumber: r.number,
      projectType: state.session.projectType,
      session: state.session,
      allowRepeat,
    });
    if (!picked?.ok) {
      state.notice = picked?.error || "No question available.";
      render();
      return;
    }

    const item = {
      id: picked.question.id,
      category: picked.question.category,
      text: picked.question.text,
      question: picked.question.text,
      originalText: picked.question.text,
      edited: false,
      askedAt: VP.nowIso(),
      timestamp: VP.nowIso(),
      followUps: picked.question.followUps || [],
    };
    row.asked = [...(row.asked || []), item];
    row.currentQuestionId = item.id;
    VP.appendEvent(state.session, VP.eventTypeForAction(action), {
      rubricId: r.number,
      portalId: r.portalId,
      questionId: item.id,
      category: item.category,
      question: item.text,
    });
    state.notice = "";
    persist().then(() => startEdit(r.portalId));
  }

  function lastAsked(row) {
    return (row?.asked || []).at(-1) || null;
  }

  function startEdit(portalId) {
    const last = lastAsked(state.session.rubrics[portalId]);
    if (!last) return;
    state.editing = { portalId, text: last.text || last.question || "" };
    render();
    const area = app.querySelector(`textarea[data-act="q-text"]`);
    if (area) {
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    }
  }

  function saveEdit(portalId) {
    const row = state.session.rubrics[portalId];
    const last = lastAsked(row);
    if (!last || !state.editing || state.editing.portalId !== portalId) {
      state.editing = null;
      render();
      return;
    }
    const next = (state.editing.text || "").trim();
    if (!next) {
      state.notice = "Question text cannot be empty.";
      render();
      return;
    }
    const previous = last.text || last.question || "";
    if (!last.originalText && previous) last.originalText = previous;
    last.text = next;
    last.question = next;
    last.edited = !last.originalText || next !== last.originalText;
    last.editedAt = VP.nowIso();
    const r = state.snapshot.rubrics.find((x) => x.portalId === portalId);
    VP.appendEvent(state.session, "question_edited", {
      rubricId: r?.number,
      portalId,
      questionId: last.id,
      category: last.category,
      from: previous,
      question: next,
    });
    state.editing = null;
    state.notice = "Question saved to this viva.";
    persist().then(render);
  }

  function cancelEdit() {
    state.editing = null;
    render();
  }

  function focusEditArea() {
    const area = app.querySelector("textarea[data-act='q-text'], textarea[data-act='edit-text']");
    if (!area) return;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }

  function addExtraQuestion() {
    VP.ensureSessionLists(state.session);
    const id = `extra-${Date.now()}`;
    const now = VP.nowIso();
    state.session.extraQuestions.push({
      id,
      text: "",
      askedAt: now,
      custom: true,
      comments: [],
    });
    VP.appendEvent(state.session, "extra_question_added", { questionId: id });
    state.editing = { kind: "extra-q", id, text: "" };
    persist().then(() => { render(); focusEditArea(); });
  }

  function saveExtraQuestion(id) {
    VP.ensureSessionLists(state.session);
    const q = state.session.extraQuestions.find((x) => x.id === id);
    if (!q || state.editing?.kind !== "extra-q") {
      state.editing = null;
      render();
      return;
    }
    const next = (state.editing.text || "").trim();
    if (!next) {
      state.notice = "Question text cannot be empty.";
      render();
      return;
    }
    const previous = q.text || "";
    q.text = next;
    q.editedAt = VP.nowIso();
    VP.appendEvent(state.session, previous ? "extra_question_edited" : "extra_question_asked", {
      questionId: id,
      from: previous,
      question: next,
    });
    state.editing = null;
    state.notice = "Extra question saved.";
    persist().then(render);
  }

  function startExtraEdit(id) {
    VP.ensureSessionLists(state.session);
    const q = state.session.extraQuestions.find((x) => x.id === id);
    if (!q) return;
    state.editing = { kind: "extra-q", id, text: q.text || "" };
    render();
    focusEditArea();
  }

  function startExtraComment(id) {
    state.editing = { kind: "extra-c", id, text: "" };
    render();
    focusEditArea();
  }

  function saveExtraComment(id) {
    VP.ensureSessionLists(state.session);
    const q = state.session.extraQuestions.find((x) => x.id === id);
    if (!q || state.editing?.kind !== "extra-c") {
      state.editing = null;
      render();
      return;
    }
    const next = (state.editing.text || "").trim();
    if (!next) {
      state.notice = "Comment cannot be empty.";
      render();
      return;
    }
    const comment = { id: `c-${Date.now()}`, text: next, addedAt: VP.nowIso() };
    q.comments.push(comment);
    VP.appendEvent(state.session, "extra_question_comment", {
      questionId: id,
      commentId: comment.id,
      comment: next,
    });
    state.editing = null;
    persist().then(render);
  }

  function startVivaComment() {
    state.editing = { kind: "viva-c", text: "" };
    render();
    focusEditArea();
  }

  function saveVivaComment() {
    VP.ensureSessionLists(state.session);
    if (state.editing?.kind !== "viva-c") {
      state.editing = null;
      render();
      return;
    }
    const next = (state.editing.text || "").trim();
    if (!next) {
      state.notice = "Comment cannot be empty.";
      render();
      return;
    }
    const comment = { id: `vc-${Date.now()}`, text: next, addedAt: VP.nowIso() };
    state.session.comments.push(comment);
    VP.appendEvent(state.session, "note_added", { commentId: comment.id, comment: next });
    state.editing = null;
    persist().then(render);
  }

  function setRecording(confirmed) {
    state.session.recording.confirmed = confirmed;
    state.session.recording.confirmedAt = VP.nowIso();
    VP.appendEvent(
      state.session,
      confirmed ? "recording_confirmed" : "recording_not_confirmed"
    );
    persist().then(render);
  }

  function setCourse(courseId) {
    VP.setSessionCourse(state.session, courseId);
    persist();
    scan(state.session.projectType).then(render).catch((e) => {
      state.error = String(e.message || e);
      render();
    });
  }

  function setProject(projectId) {
    VP.setSessionProject(state.session, projectId);
    scan(state.session.projectType).then(render).catch((e) => {
      state.error = String(e.message || e);
      render();
    });
  }

  function saveNotice(session) {
    const st = VP.canonicalStatus(session);
    if (st === "in_progress") return "";
    const via = st === "submitted"
      ? "Submitted on VivaFlow and saved to history"
      : "Saved to history";
    return `<p class="muted" style="margin-top:8px">${via}${session.endedAt ? ` · ${esc(session.endedAt)}` : ""}</p>`;
  }

  let actionLock = false;

  async function saveToHistory(source) {
    if (actionLock) return;
    actionLock = true;
    try {
    await persist();
    const res = await send({
      type: "VP_SAVE_HISTORY",
      source: source || "save",
      sessionId: state.session?.sessionId,
      session: state.session,
    });
    if (!res?.ok) {
      state.error = res?.error || "Could not save to history.";
      render();
      return;
    }
    if (res.payload) applyScan(res.payload, { silent: true });
    await refreshStore();
    if (res.sessionId && state.sessions[res.sessionId]) {
      state.session = state.sessions[res.sessionId];
    }
    state.error = "";
    state.notice = "Saved to history.";
    render();
    } finally {
      actionLock = false;
    }
  }

  function submitViva() {
    const s = VP.rubricSummary(state.session);
    const st = state.session.student || {};
    const pending = s.pending
      ? `<p class="warn">Portal will reject submit if any rubric is still blank (${s.pending} pending).</p>`
      : "";
    showModal({
      title: "Submit this viva?",
      body: `${pending}<p>Student: ${esc(st.rollNo)}<br>Name: ${esc(st.name)}</p>
        <p>Rubrics:<br>${s.yes} YES<br>${s.no} NO<br>${s.pending} PENDING</p>
        <p>VivaPilot will save results to history, then click the portal Submit button.</p>`,
      actions: [
        { label: "Cancel", className: "ghost" },
        {
          label: "Submit",
          className: "ink",
          onClick: async () => {
            if (actionLock) return;
            actionLock = true;
            try {
            await persist();
            const res = await send({
              type: "VP_SUBMIT_PORTAL",
              sessionId: state.session?.sessionId,
              session: state.session,
            });
            if (res?.payload) applyScan(res.payload, { silent: true });
            await refreshStore();
            if (res?.sessionId && state.sessions[res.sessionId]) {
              state.session = state.sessions[res.sessionId];
            }
            if (!res?.ok) {
              state.error = res?.error || "Saved locally, but portal Submit was not found.";
            } else {
              state.error = "";
              state.notice = "Saved to history. Complete the portal confirmation if it appears.";
            }
            render();
            } finally {
              actionLock = false;
            }
          },
        },
      ],
    });
  }

  function deleteSession(id) {
    const s = state.sessions[id];
    showModal({
      title: "Delete this viva?",
      body: `<p>${esc(s?.student?.rollNo)} ${esc(s?.student?.name)}</p><p>This cannot be undone.</p>`,
      actions: [
        { label: "Cancel", className: "ghost" },
        {
          label: "Delete",
          className: "danger",
          onClick: async () => {
            await VP.deleteSession(id);
            if (state.session?.sessionId === id) state.session = null;
            if (state.reviewSession?.sessionId === id) {
              state.reviewSession = null;
              if (state.view === "review") state.view = "history";
            }
            await refreshStore();
            if (!state.session && state.snapshot?.isVivaPage) await attachSession(state.snapshot);
            render();
          },
        },
      ],
    });
  }

  async function restoreAnswersToPortal(session) {
    const answers = Object.values(session?.rubrics || {})
      .filter((r) => r.portalId && r.answer)
      .map((r) => ({ portalId: r.portalId, answer: r.answer }));
    if (!answers.length) return { ok: true };
    return send({
      type: "VP_RESTORE_ANSWERS",
      answers,
      projectType: session.projectType,
    });
  }

  function openHistoryRecord(id) {
    const stored = state.sessions[id];
    if (!stored) {
      state.error = "That viva is no longer in history.";
      render();
      return;
    }
    state.reviewSession = VP.cloneSession(stored);
    state.view = "review";
    state.editing = null;
    state.notice = "";
    state.error = "";
    render();
  }

  async function editHistoryRecord() {
    const review = state.reviewSession;
    if (!review) return;
    if (!VP.sessionMatchesScan(review, state.snapshot)) {
      state.notice = "Open this student's viva page on VivaFlow, then click Edit.";
      render();
      return;
    }
    await refreshStore();
    const stored = state.sessions[review.sessionId] || review;
    if (state.session && state.session.sessionId !== stored.sessionId) {
      state.reviewSession = null;
      state.view = "cockpit";
      await persist();
    }
    state.reviewSession = null;
    state.view = "cockpit";
    state.session = stored;
    state.editing = null;
    const restored = await restoreAnswersToPortal(stored);
    if (restored?.payload) state.snapshot = restored.payload;
    state.notice = "Editing this saved viva. Click Save or Submit when you are done.";
    await persist();
    render();
  }

  function renderGate() {
    const rec = state.session.recording;
    return `<div class="card gate">
      <h2>Recording check</h2>
      <p>Has the Google Meet recording started?</p>
      <p class="muted">Manual confirmation only. VivaPilot cannot verify Meet.</p>
      <button class="btn ink" data-act="rec-yes">Yes — recording started</button>
      <button class="btn ghost" data-act="rec-no">No — not started</button>
      ${rec.confirmed === false ? `<p class="hint">Please start the Google Meet recording before beginning the viva.</p>` : ""}
    </div>`;
  }

  function renderCockpit() {
    const locked = isReview();
    const scan = state.snapshot;
    if (!locked && !scan?.isVivaPage) {
      return `<p class="empty">Open a VivaFlow student viva page, then reopen the cockpit.</p>`;
    }
    const session = displaySession();
    if (!session) return `<p class="empty">${locked ? "This viva is no longer in history." : "Creating session…"}</p>`;
    if (!locked && session.recording.confirmed == null) return renderGate();

    const st = session.student;
    const counts = locked ? VP.rubricSummary(session) : (scan.counts || VP.rubricSummary(session));
    const rec = session.recording.confirmed;
    const type = session.projectType;
    const courseId = session.course?.id;
    const projectId = session.project?.id;
    const projectName = session.project?.name || VP.projectLabel(type, st.project);
    const courseName = session.course?.name || "";
    VP.ensureSessionLists(session);

    const courseButtons = locked
      ? `<span class="muted">${esc(courseName || "—")}</span>`
      : (VP.courseList?.() || []).map((c) =>
        `<button class="btn sm ${c.id === courseId ? "ink" : ""}" data-act="course" data-id="${esc(c.id)}">${esc(c.label)}</button>`
      ).join("");
    const projectButtons = locked
      ? `<span class="muted">${esc(projectName || "—")}</span>`
      : (VP.projectsForCourse?.(courseId) || []).map((p) =>
        `<button class="btn sm ${p.id === projectId ? "ink" : ""}" data-act="proj" data-id="${esc(p.id)}">${esc(p.shortLabel || p.label)}</button>`
      ).join("");
    const manual = session.course?.detection === "manual" || session.project?.selection === "manual";
    const auto = !manual && session.course?.confidence === "high";
    const detectLine = manual
      ? `<p class="detect-status">↻ Manually selected</p>`
      : auto
        ? `<p class="detect-status">✓ Automatically detected</p>`
        : "";
    const conflict = !locked && (scan.detection?.conflict || session.detectionConflict)
      ? `<p class="warn">⚠ Course/project detection conflict</p>`
      : "";
    const ambiguous = !locked
      && (scan.projectAmbiguous || scan.detection?.projectAmbiguous)
      && (projectId === "unknown" || type === "unknown")
      && courseId === "appdev2"
      ? `<p class="muted">Page lists both projects. Select one — do not guess.</p>`
      : "";

    const extras = (session.extraQuestions || []).map((q, i) => {
      const editingQ = state.editing?.kind === "extra-q" && state.editing.id === q.id;
      const editingC = state.editing?.kind === "extra-c" && state.editing.id === q.id;
      const comments = (q.comments || []).map((c) => `<div class="comment">${esc(c.text)}</div>`).join("");
      return `<div class="extra-q" data-id="${esc(q.id)}">
        <div class="k">Extra question ${i + 1}</div>
        ${editingQ
          ? `<textarea data-act="edit-text" rows="4">${esc(state.editing.text)}</textarea>
             <div class="ask-row" style="margin-top:8px">
               <button class="btn sm ink" data-act="save-extra">Save question</button>
               <button class="btn sm ghost" data-act="cancel-q">Cancel</button>
             </div>`
          : `<div class="q">${q.text ? esc(q.text) : `<span class="muted">Not written yet</span>`}</div>`}
        ${comments ? `<div class="comment-list">${comments}</div>` : ""}
        ${editingC
          ? `<textarea data-act="edit-text" rows="3" placeholder="Comment on this question">${esc(state.editing.text)}</textarea>
             <div class="ask-row" style="margin-top:8px">
               <button class="btn sm ink" data-act="save-extra-c">Save comment</button>
               <button class="btn sm ghost" data-act="cancel-q">Cancel</button>
             </div>`
          : ""}
        ${editingQ || editingC || locked ? "" : `<div class="ask-row" style="margin-top:8px">
          <button class="btn sm ghost" data-act="edit-extra">Edit</button>
          <button class="btn sm ghost" data-act="comment-extra">Comment</button>
        </div>`}
      </div>`;
    }).join("");

    const vivaComments = (session.comments || []).map((c) => `<div class="comment">${esc(c.text)}</div>`).join("");
    const editingViva = state.editing?.kind === "viva-c";

    const extraCard = `<div class="card">
      <h2>Extra questions</h2>
      <p class="muted">Questions beyond the official 30 rubrics.</p>
      ${extras || `<p class="muted">${locked ? "None saved." : "None yet."}</p>`}
      ${locked ? "" : `<div class="row-btns" style="margin-top:10px">
        <button class="btn ink" data-act="add-extra">Add question</button>
      </div>`}
    </div>`;

    const commentsCard = `<div class="card">
      <h2>Viva comments</h2>
      <p class="muted">Overall comments for this viva.</p>
      ${vivaComments ? `<div class="comment-list">${vivaComments}</div>` : `<p class="muted">${locked ? "None saved." : "None yet."}</p>`}
      ${locked ? "" : editingViva
        ? `<textarea data-act="edit-text" rows="4" placeholder="Overall viva comment">${esc(state.editing.text)}</textarea>
           <div class="ask-row" style="margin-top:8px">
             <button class="btn sm ink" data-act="save-viva-c">Save comment</button>
             <button class="btn sm ghost" data-act="cancel-q">Cancel</button>
           </div>`
        : `<div class="row-btns" style="margin-top:10px">
             <button class="btn ghost" data-act="add-viva-c">Add comment</button>
           </div>`}
    </div>`;

    const rubricRows = locked ? VP.sessionRubricList(session) : (scan.rubrics || []);
    const rubrics = rubricRows.map((r) => {
      const row = locked ? r : (session.rubrics[r.portalId] || {});
      const answer = locked ? row.answer : r.answer;
      const asked = row.asked || [];
      const last = asked.at(-1);
      const action = VP.actionForRubric(r.number, session.course?.id);
      const askLabel = VP.askLabelFor(action, asked.length);
      const editing = !locked && state.editing?.portalId === r.portalId;
      const lastText = last?.text || last?.question || "";
      const cat = last?.category ? last.category : "";
      const kind = action?.type === "coding"
        ? (action.category === "frontend" ? "Frontend coding task" : "Backend coding task")
        : action?.type === "workflow"
          ? "Application flow"
          : action?.type === "theory"
            ? `Theory question ${action.questionNumber || ""}`.trim()
            : "Suggested";
      let suggest = "";
      if (editing) {
        suggest = `<div class="suggest">
          <div class="k">${esc(kind)}${cat ? ` · ${esc(cat)}` : ""} · editing</div>
          <textarea data-act="q-text" rows="5">${esc(state.editing.text)}</textarea>
          <div class="ask-row" style="margin-top:8px">
            <button class="btn sm ink" data-act="save-q">Save question</button>
            <button class="btn sm ghost" data-act="cancel-q">Cancel</button>
          </div>
        </div>`;
      } else if (last) {
        suggest = `<div class="suggest">
            <div class="k">${esc(kind)}${cat ? ` · ${esc(cat)}` : ""}${last.edited ? " · edited" : ""}</div>
            <div class="q">${esc(lastText)}</div>
            ${asked.length > 1 ? `<div class="prev">Also asked ${asked.length - 1} earlier question${asked.length === 2 ? "" : "s"} this viva.</div>` : ""}
          </div>`;
      } else if (!locked && action?.type === "workflow" && (type === "unknown" || session.project?.id === "unknown")) {
        const names = (VP.projectsForCourse(session.course?.id) || []).map((p) => p.shortLabel || p.label).join(" or ");
        suggest = `<div class="asked">Select ${esc(names || "a project")} before asking.</div>`;
      }
      const options = r.options || [];
      const hasMultipleOptions = options.length > 2
        || options.some((o) => !/^yes$/i.test(o.label) && !/^no$/i.test(o.label));
      const optionMarks = options.map((o) => {
        const selected = answer === o.label || answer === o.value;
        return locked
          ? `<span class="btn sm ${selected ? "on-yes" : ""}" aria-disabled="true">${esc(o.label)}</span>`
          : `<button class="btn sm ${selected ? "on-yes" : ""}" data-act="option" data-answer="${esc(o.label)}">${esc(o.label)}</button>`;
      }).join("");
      const marks = hasMultipleOptions
        ? `${!locked && action ? `<button class="btn sm ghost" data-act="ask">${esc(askLabel)}</button>` : ""}
           ${!locked && action && last && !editing ? `<button class="btn sm ghost" data-act="edit-q">Edit</button>` : ""}
           ${optionMarks}${answer ? "" : `<span class="muted">Pending</span>`}`
        : locked
          ? `<span class="btn sm ${answer === "yes" ? "on-yes" : ""}" aria-disabled="true">Yes</span>
             <span class="btn sm ${answer === "no" ? "on-no" : ""}" aria-disabled="true">No</span>
             ${answer ? "" : `<span class="muted">Pending</span>`}`
          : `${action ? `<button class="btn sm ghost" data-act="ask">${esc(askLabel)}</button>` : ""}
             ${action && last && !editing ? `<button class="btn sm ghost" data-act="edit-q">Edit</button>` : ""}
             <button class="btn sm ${answer === "yes" ? "on-yes" : ""}" data-act="yes">Yes</button>
             <button class="btn sm ${answer === "no" ? "on-no" : ""}" data-act="no">No</button>`;
      return `<div class="rubric" data-portal="${esc(r.portalId)}">
        <div><span class="num">#${r.number}</span><span class="title">${esc(r.title)}</span></div>
        ${suggest}
        <div class="ask-row" style="margin-top:8px">
          ${marks}
        </div>
      </div>`;
    }).join("");

    const unexpected = !locked && scan.unexpected
      ? `<div class="warn">⚠ ${esc(scan.warning)}</div>` : "";
    const canEdit = locked && VP.sessionMatchesScan(session, scan);
    const frozen = locked ? `<div class="frozen">
      <p>Saved record — ${esc(VP.vivaStatusLabel(session))}. Nothing here changes until you click Edit.</p>
      ${canEdit ? "" : `<p class="muted">Open this student's viva page on VivaFlow to edit.</p>`}
      <div class="row-btns">
        <button class="btn ghost" data-act="back-history">Back to history</button>
        <button class="btn ink" data-act="edit-history">Edit</button>
      </div>
      ${state.notice ? `<p class="muted" style="margin-top:8px">${esc(state.notice)}</p>` : ""}
    </div>` : "";

    return `
      ${frozen}
      ${unexpected}
      <div class="card">
        <div class="student">
          ${st.photoUrl ? `<img src="${esc(st.photoUrl)}" alt="">` : ""}
          <div>
            <div class="who">${esc(st.rollNo)} ${esc(st.name)}</div>
            <div class="mail">${esc(st.email)}</div>
            <div class="meta-row">
              <span>CGPA: ${esc(st.cgpa || "—")}</span>
              <span>Theory: ${esc(st.theoryMarks || "—")}</span>
            </div>
            <div class="links">
              ${st.problemStatementUrl ? `<a href="${esc(st.problemStatementUrl)}" target="_blank" rel="noopener">Problem statement</a>` : ""}
              ${st.presentationUrl ? `<a href="${esc(st.presentationUrl)}" target="_blank" rel="noopener">Presentation</a>` : ""}
              ${st.videoUrl ? `<a href="${esc(st.videoUrl)}" target="_blank" rel="noopener">Video</a>` : ""}
            </div>
          </div>
        </div>
      </div>
      <div class="card">
        <h2>Course / Project</h2>
        ${conflict}
        <div class="course-block">
          <div class="k">Course${courseName ? `: ${esc(courseName)}` : ""}</div>
          <div class="project-pick">${courseButtons}</div>
        </div>
        <div class="course-block">
          <div class="k">Project${projectId && projectId !== "unknown" ? `: ${esc(projectName)}` : ""}</div>
          <div class="project-pick">
            ${projectButtons || `<span class="muted">Select a course first</span>`}
            ${locked ? `<span class="muted">${rec ? "Recording: yes" : "Recording: no"}</span>`
              : `<button class="btn sm ghost" data-act="rec-edit">${rec ? "Recording: yes" : "Recording: no"}</button>`}
          </div>
        </div>
        ${detectLine}
        ${ambiguous}
      </div>
      <div class="card">
        <div class="done">${counts.completed} / ${counts.total} completed</div>
        <div class="progress">
          <div><span class="n">${counts.yes}</span><span class="k">Yes</span></div>
          <div><span class="n">${counts.no}</span><span class="k">No</span></div>
          <div><span class="n">${counts.pending}</span><span class="k">Pending</span></div>
        </div>
        <p class="muted" style="margin:10px 0 8px">Rubrics ${locked ? "saved" : "detected"}: ${counts.total}</p>
        ${locked ? "" : `<div class="row-btns">
          <button class="btn ink" data-act="yes-all">Yes all</button>
          <button class="btn danger" data-act="no-all">No all</button>
          <button class="btn ghost" data-act="clear-all">Clear all</button>
          <button class="btn ghost" data-act="rescan">Re-scan</button>
        </div>`}
      </div>
      <div class="card">
        <h2>Rubrics</h2>
        ${rubrics || `<p class="muted">No rubric radios found.</p>`}
      </div>
      ${locked ? "" : `<div class="sticky">
        <button class="btn danger" data-act="select-all-no">Select all NO</button>
      </div>`}
      ${extraCard}
      ${commentsCard}
      <div class="card">
        <div class="row-btns">
          <button class="btn ghost" data-act="json">Download JSON</button>
          <button class="btn ghost" data-act="csv">Download CSV</button>
          <button class="btn ghost" data-act="zip">Download all vivas</button>
          ${locked ? "" : `<button class="btn ghost" data-act="save">Save</button>
          <button class="btn ink" data-act="submit">Submit</button>`}
        </div>
        ${state.notice ? `<p class="muted" style="margin-top:8px">${esc(state.notice)}</p>` : ""}
        ${saveNotice(session)}
      </div>`;
  }

  function renderHistory() {
    const list = VP.sessionList(state.sessions);
    if (!list.length) return `<p class="empty">No saved vivas yet.</p>`;
    return `<div class="card"><h2>Viva history</h2>${list.map((s) => {
      const sum = VP.rubricSummary(s);
      return `
      <div class="history-item" data-id="${esc(s.sessionId)}">
        <div class="grow">
          <div class="who">${esc(s.student?.rollNo)}</div>
          <div class="mail">${esc(s.student?.name)}</div>
          <div class="muted">${esc(s.project?.name || VP.projectLabel(s.projectType, s.student?.project))}${s.course?.name ? ` · ${esc(s.course.name)}` : ""}</div>
          <div class="muted">${sum.yes} YES · ${sum.no} NO${sum.pending ? ` · ${sum.pending} pending` : ""}</div>
          <span class="tag">${esc(VP.vivaStatusLabel(s))}</span>
        </div>
        <button class="btn sm" data-act="open">View</button>
        <button class="btn sm ghost" data-act="del">Delete</button>
      </div>`;
    }).join("")}</div>`;
  }

  function render() {
    document.getElementById("tab-cockpit").classList.toggle("on", state.view === "cockpit");
    document.getElementById("tab-history").classList.toggle("on", state.view === "history" || state.view === "review");
    const body = state.view === "history" ? renderHistory() : renderCockpit();
    if (state.error) {
      app.innerHTML = `<div class="warn">${esc(state.error)}</div>` + body;
    } else {
      app.innerHTML = body;
    }
  }

  app.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const act = btn.dataset.act;
    const rubric = btn.closest(".rubric");
    const hist = btn.closest(".history-item");
    try {
      if (isReview()) {
        const allowed = new Set(["json", "csv", "zip", "edit-history", "back-history"]);
        if (!allowed.has(act)) return;
      }
      if (act === "rec-yes") setRecording(true);
      else if (act === "rec-no") setRecording(false);
      else if (act === "rec-edit") {
        state.session.recording.confirmed = null;
        await persist();
        render();
      }
      else if (act === "course") setCourse(btn.dataset.id);
      else if (act === "proj") setProject(btn.dataset.id);
      else if (act === "yes") await mark(rubric.dataset.portal, "yes");
      else if (act === "no") await mark(rubric.dataset.portal, "no");
      else if (act === "option") await mark(rubric.dataset.portal, btn.dataset.answer);
      else if (act === "ask") askQuestion(state.snapshot.rubrics.find((x) => x.portalId === rubric.dataset.portal));
      else if (act === "edit-q") startEdit(rubric.dataset.portal);
      else if (act === "save-q") saveEdit(rubric.dataset.portal);
      else if (act === "cancel-q") cancelEdit();
      else if (act === "add-extra") addExtraQuestion();
      else if (act === "edit-extra") startExtraEdit(btn.closest(".extra-q")?.dataset.id);
      else if (act === "save-extra") saveExtraQuestion(btn.closest(".extra-q")?.dataset.id);
      else if (act === "comment-extra") startExtraComment(btn.closest(".extra-q")?.dataset.id);
      else if (act === "save-extra-c") saveExtraComment(btn.closest(".extra-q")?.dataset.id);
      else if (act === "add-viva-c") startVivaComment();
      else if (act === "save-viva-c") saveVivaComment();
      else if (act === "yes-all") confirmBulk("yes", "Yes all");
      else if (act === "no-all") confirmBulk("no", "No all");
      else if (act === "select-all-no") confirmBulk("no", "Select all NO");
      else if (act === "clear-all") confirmBulk("clear", "Clear all");
      else if (act === "rescan") await scan(state.session.projectType).then(render);
      else if (act === "json") VP.downloadJson(displaySession());
      else if (act === "csv") VP.downloadCsv(displaySession());
      else if (act === "zip") {
        await refreshStore();
        VP.downloadAllZip(VP.sessionList(state.sessions));
      }
      else if (act === "save") await saveToHistory("save");
      else if (act === "submit") submitViva();
      else if (act === "open") openHistoryRecord(hist.dataset.id);
      else if (act === "back-history") {
        state.reviewSession = null;
        state.view = "history";
        state.notice = "";
        await refreshStore();
        render();
      }
      else if (act === "edit-history") await editHistoryRecord();
      else if (act === "del") deleteSession(hist.dataset.id);
    } catch (err) {
      state.error = String(err.message || err);
      render();
    }
  });

  app.addEventListener("input", (e) => {
    if (!state.editing) return;
    if (e.target?.dataset?.act !== "q-text" && e.target?.dataset?.act !== "edit-text") return;
    state.editing.text = e.target.value;
  });

  document.getElementById("tab-cockpit").addEventListener("click", async () => {
    state.reviewSession = null;
    state.view = "cockpit";
    state.notice = "";
    if (state.snapshot?.isVivaPage && (!state.session || !VP.sessionMatchesScan(state.session, state.snapshot))) {
      await ingestScan(state.snapshot, { silent: true });
    }
    render();
  });
  document.getElementById("tab-history").addEventListener("click", async () => {
    state.reviewSession = null;
    state.view = "history";
    state.notice = "";
    await refreshStore();
    render();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "VP_SESSION_SAVED") {
      if (!isReview() && msg.payload) applyScan(msg.payload, { silent: true });
      refreshStore().then(() => {
        if (!isReview() && msg.sessionId && state.sessions[msg.sessionId]) {
          state.session = state.sessions[msg.sessionId];
        }
        if (!isReview()) {
          state.notice = "Saved to history.";
          render();
        }
      });
      return;
    }
    if (msg?.type !== "VP_PORTAL_CHANGED") return;
    ingestScan(msg.payload).then(() => {
      if (state.editing) return;
      if (state.view !== "history") render();
    });
  });

  (async () => {
    try {
      const tab = await resolveTab();
      if (!tab?.id) {
        state.error = "Open a VivaFlow viva page first.";
        render();
        return;
      }
      state.tabId = tab.id;
      try { await VP.loadQuestionBanks(); } catch (e) {
        console.warn("[VivaPilot] question banks", e);
      }
      await scan();
      render();
    } catch (e) {
      state.error = "Reload the viva page so VivaPilot can attach, then open the cockpit again.";
      render();
      console.warn("[VivaPilot]", e);
    }
  })();
})();
