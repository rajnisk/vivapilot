/* Session schema, event log, and chrome.storage.local persistence. */
(() => {
  "use strict";
  const VP = (globalThis.VivaPilot = globalThis.VivaPilot || {});

  const pad = (n, w = 2) => String(n).padStart(w, "0");

  VP.nowIso = () => new Date().toISOString();

  VP.normalizeRoll = (rollNo) => String(rollNo || "").replace(/\s+/g, "").toUpperCase();

  VP.makeRecordKey = (courseId, projectId, rollNo) =>
    `${courseId || "unknown"}:${projectId || "unknown"}:${VP.normalizeRoll(rollNo) || "UNKNOWN"}`;

  VP.computedRecordKey = (session) => VP.makeRecordKey(
    session?.course?.id,
    session?.project?.id,
    session?.student?.rollNo
  );

  VP.stampRecordKey = (session) => {
    if (!session) return "";
    session.recordKey = VP.computedRecordKey(session);
    return session.recordKey;
  };

  VP.canonicalStatus = (session) => {
    const s = session?.status;
    if (s === "submitted" || (s === "completed" && session?.submittedVia === "vivapilot")) return "submitted";
    if (s === "saved" || s === "completed") return "saved";
    return "in_progress";
  };

  VP.vivaStatusLabel = (session) => {
    const s = VP.canonicalStatus(session);
    if (s === "submitted") return "Submitted";
    if (s === "saved") return "Saved";
    return "In progress";
  };

  VP.cloneSession = (session) => {
    if (!session) return null;
    try {
      return JSON.parse(JSON.stringify(session));
    } catch {
      return session;
    }
  };

  VP.sessionMatchesScan = (session, scan) => {
    if (!session || !scan?.isVivaPage) return false;
    const a = VP.normalizeRoll(session.student?.rollNo);
    const b = VP.normalizeRoll(scan.student?.rollNo);
    return !!a && !!b && a === b;
  };

  VP.sessionRubricList = (session) =>
    Object.values(session?.rubrics || {}).sort((a, b) => (a.number || 0) - (b.number || 0));

  const statusRank = (session) => {
    const s = VP.canonicalStatus(session);
    return s === "submitted" ? 3 : s === "saved" ? 2 : 1;
  };

  VP.makeSessionId = (rollNo, date = new Date()) => {
    const roll = (rollNo || "UNKNOWN").replace(/[^\w.-]/g, "");
    return `${roll}-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  };

  VP.createSession = ({ student, projectType, href = "", detection = null } = {}) => {
    const startedAt = new Date();
    const sessionId = VP.makeSessionId(student?.rollNo, startedAt);
    const session = {
      sessionId,
      status: "in_progress",
      startedAt: startedAt.toISOString(),
      endedAt: null,
      href,
      student: { ...student },
      projectType: projectType || detection?.legacyProjectType || "unknown",
      course: { id: "unknown", name: "", detection: "none", confidence: "none" },
      project: { id: "unknown", name: "", selection: "none", confidence: "none" },
      detectionConflict: false,
      recording: { confirmed: null, confirmedAt: null },
      timer: { plannedDurationMinutes: 30 },
      currentStage: "setup",
      rubrics: {},
      workflow: { result: null, notes: "" },
      theory: { questions: [] },
      coding: { frontend: [], backend: [] },
      github: { checked: false, repositoryUrl: "", valid: null, notes: "" },
      extraQuestions: [],
      comments: [],
      notes: [],
      events: [{ timestamp: startedAt.toISOString(), type: "session_started", href }],
    };
    if (detection && VP.applyDetectionToSession) {
      VP.applyDetectionToSession(session, detection, { method: "automatic", emit: true });
    } else if (VP.migrateSessionCourse) {
      VP.migrateSessionCourse(session);
    }
    VP.stampRecordKey(session);
    return session;
  };

  VP.ensureSessionLists = (session) => {
    if (!session) return session;
    if (!Array.isArray(session.extraQuestions)) session.extraQuestions = [];
    if (!Array.isArray(session.comments)) session.comments = [];
    if (!Array.isArray(session.notes)) session.notes = [];
    session.extraQuestions.forEach((q) => {
      if (!Array.isArray(q.comments)) q.comments = [];
    });
    if (VP.migrateSessionCourse) VP.migrateSessionCourse(session);
    VP.stampRecordKey(session);
    return session;
  };

  VP.appendEvent = (session, type, extra = {}) => {
    session.events.push({ timestamp: VP.nowIso(), type, ...extra });
    return session;
  };

  VP.syncRubricsIntoSession = (session, rubrics, portalStudent) => {
    if (portalStudent) {
      const sessionRoll = VP.normalizeRoll(session?.student?.rollNo);
      const portalRoll = VP.normalizeRoll(portalStudent.rollNo);
      if (!sessionRoll || !portalRoll || sessionRoll !== portalRoll) return session;
    }
    (rubrics || []).forEach((r) => {
      const prev = session.rubrics[r.portalId] || {};
      session.rubrics[r.portalId] = {
        portalId: r.portalId,
        number: r.number,
        title: r.title,
        fullTitle: r.fullTitle,
        answer: r.answer,
        yesValue: r.yesValue,
        noValue: r.noValue,
        options: r.options || [],
        asked: prev.asked || [],
        currentQuestionId: prev.currentQuestionId || null,
      };
    });
    return session;
  };

  VP.adoptExaminerData = (target, source) => {
    if (!target || !source) return target;
    VP.ensureSessionLists(target);
    VP.ensureSessionLists(source);
    if (Array.isArray(source.extraQuestions)) target.extraQuestions = source.extraQuestions;
    if (Array.isArray(source.comments)) target.comments = source.comments;
    if (Array.isArray(source.notes)) target.notes = source.notes;
    if (Array.isArray(source.events) && source.events.length) {
      target.events = VP.mergeEvents(target.events, source.events);
    }
    if (source.recording) target.recording = source.recording;
    if (source.course) target.course = source.course;
    if (source.project) target.project = source.project;
    if (source.projectType) target.projectType = source.projectType;
    if (source.github) target.github = source.github;
    if (source.workflow) target.workflow = source.workflow;
    Object.keys(source.rubrics || {}).forEach((id) => {
      const src = source.rubrics[id] || {};
      const dst = target.rubrics[id] || {};
      const asked = (src.asked && src.asked.length) ? src.asked : (dst.asked || []);
      target.rubrics[id] = {
        ...dst,
        ...src,
        asked,
        currentQuestionId: src.currentQuestionId || dst.currentQuestionId || null,
        answer: dst.answer != null ? dst.answer : src.answer,
      };
    });
    VP.stampRecordKey(target);
    return target;
  };

  VP.rubricByNumber = (session, number) =>
    Object.values(session?.rubrics || {}).find((r) => r.number === Number(number)) || null;

  VP.rubricSummary = (session) => {
    const rows = Object.values(session.rubrics || {});
    let yes = 0, no = 0, partial = 0, pending = 0;
    rows.forEach((r) => {
      if (r.answer === "yes") yes += 1;
      else if (r.answer === "no") no += 1;
      else {
        const m = String(r.answer || "").match(/^(\d+)\/(\d+)$/);
        if (m) {
          const n = Number(m[1]), d = Number(m[2]);
          if (d > 0 && n === d) yes += 1;
          else if (d > 0 && n === 0) no += 1;
          else partial += 1;
        } else pending += 1;
      }
    });
    if (!rows.length) pending = 0;
    return { total: rows.length, yes, no, partial, pending, completed: yes + no + partial };
  };

  VP.theoryCounts = (session) => {
    const rows = [26, 27, 28].map((n) => VP.rubricByNumber(session, n)).filter(Boolean);
    return {
      asked: rows.reduce((n, r) => n + (r.asked || []).length, 0),
      correct: rows.filter((r) => {
        if (r.answer === "yes") return true;
        const m = String(r.answer || "").match(/^(\d+)\/(\d+)$/);
        return m && Number(m[1]) === Number(m[2]);
      }).length,
      partial: rows.filter((r) => {
        const m = String(r.answer || "").match(/^(\d+)\/(\d+)$/);
        return m && Number(m[1]) > 0 && Number(m[1]) < Number(m[2]);
      }).length,
      wrong: rows.filter((r) => {
        if (r.answer === "no") return true;
        const m = String(r.answer || "").match(/^(\d+)\/(\d+)$/);
        return m && Number(m[1]) === 0;
      }).length,
    };
  };

  let saveChain = Promise.resolve();

  VP.mergeEvents = (a = [], b = []) => {
    const seen = new Set();
    const out = [];
    [...(a || []), ...(b || [])].forEach((e) => {
      if (!e) return;
      const key = `${e.timestamp || ""}|${e.type || ""}|${e.source || ""}|${e.questionId || ""}|${e.portalId || ""}|${e.commentId || ""}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(e);
    });
    out.sort((x, y) => String(x.timestamp || "").localeCompare(String(y.timestamp || "")));
    return out;
  };

  const mergeById = (a = [], b = []) => {
    const out = [];
    const seen = new Set();
    [...(a || []), ...(b || [])].forEach((item) => {
      if (!item) return;
      const id = item.id || JSON.stringify(item);
      if (seen.has(id)) return;
      seen.add(id);
      out.push(item);
    });
    return out;
  };

  VP.mergeVivaRecords = (records) => {
    const list = (records || []).filter(Boolean);
    if (!list.length) return null;
    if (list.length === 1) {
      VP.ensureSessionLists(list[0]);
      VP.stampRecordKey(list[0]);
      return list[0];
    }
    list.sort((a, b) => {
      const rank = statusRank(b) - statusRank(a);
      if (rank) return rank;
      return String(b.endedAt || b.startedAt || "").localeCompare(String(a.endedAt || a.startedAt || ""));
    });
    const winner = list[0];
    const out = JSON.parse(JSON.stringify(winner));
    VP.ensureSessionLists(out);
    out.startedAt = list.map((s) => s.startedAt).filter(Boolean).sort()[0] || out.startedAt;
    if (VP.canonicalStatus(winner) === "submitted") {
      out.status = "submitted";
      out.submittedAt = winner.submittedAt || winner.endedAt || VP.nowIso();
      out.endedAt = out.submittedAt;
      out.submittedVia = winner.submittedVia || "vivapilot";
    }
    list.slice(1).forEach((loser) => {
      out.events = VP.mergeEvents(out.events, loser.events);
      out.extraQuestions = mergeById(out.extraQuestions, loser.extraQuestions);
      out.comments = mergeById(out.comments, loser.comments);
      out.notes = mergeById(out.notes, loser.notes);
      const ids = new Set([
        ...Object.keys(out.rubrics || {}),
        ...Object.keys(loser.rubrics || {}),
      ]);
      ids.forEach((id) => {
        const wr = (out.rubrics || {})[id];
        const lr = (loser.rubrics || {})[id];
        if (!wr) {
          out.rubrics[id] = lr;
          return;
        }
        if (!lr) return;
        const asked = [...(wr.asked || [])];
        const seen = new Set(asked.map((q) => q.id || q.text || ""));
        (lr.asked || []).forEach((q) => {
          const k = q.id || q.text || "";
          if (k && seen.has(k)) return;
          if (k) seen.add(k);
          asked.push(q);
        });
        out.rubrics[id] = { ...wr, asked, answer: wr.answer != null ? wr.answer : lr.answer };
      });
      if (!out.github?.repositoryUrl && loser.github?.repositoryUrl) out.github = { ...out.github, ...loser.github };
    });
    VP.stampRecordKey(out);
    return out;
  };

  VP.findMatchingViva = (sessions, { rollNo, courseId, projectId, sessionId } = {}) => {
    const map = sessions || {};
    const roll = VP.normalizeRoll(rollNo);
    if (sessionId && map[sessionId]) {
      const hit = map[sessionId];
      const hitRoll = VP.normalizeRoll(hit.student?.rollNo);
      if (!roll || hitRoll === roll) return hit;
    }
    if (!roll) return null;
    const list = Object.values(map);
    const keyOf = (s) => s.recordKey || VP.computedRecordKey(s);
    const exact = VP.makeRecordKey(courseId, projectId, roll);
    let hits = list.filter((s) => VP.normalizeRoll(s.student?.rollNo) === roll && keyOf(s) === exact);
    if (!hits.length && projectId && projectId !== "unknown") {
      const unknownKey = VP.makeRecordKey(courseId || "unknown", "unknown", roll);
      hits = list.filter((s) => VP.normalizeRoll(s.student?.rollNo) === roll && keyOf(s) === unknownKey);
    }
    if (!hits.length && (!projectId || projectId === "unknown")) {
      hits = list.filter((s) => {
        if (VP.normalizeRoll(s.student?.rollNo) !== roll) return false;
        const cid = s.course?.id || "unknown";
        return !courseId || courseId === "unknown" || cid === courseId;
      });
      if (courseId && courseId !== "unknown") {
        const specific = hits.filter((s) => s.project?.id && s.project.id !== "unknown");
        if (specific.length === 1 && hits.some((s) => !s.project?.id || s.project.id === "unknown")) {
          hits = specific;
        } else {
          hits = hits.filter((s) => !s.project?.id || s.project.id === "unknown");
        }
      }
    }
    hits.sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")));
    return hits[0] || null;
  };

  VP.getOrCreateSession = ({ student, projectType, href = "", detection = null, sessions = {}, sessionId } = {}) => {
    const courseId = detection?.courseId || "unknown";
    const projectId = detection?.projectId || "unknown";
    const existing = VP.findMatchingViva(sessions, {
      sessionId,
      rollNo: student?.rollNo,
      courseId,
      projectId,
    });
    if (existing) {
      VP.ensureSessionLists(existing);
      if (student) existing.student = { ...existing.student, ...student };
      VP.stampRecordKey(existing);
      return existing;
    }
    const session = VP.createSession({ student, projectType, href, detection });
    VP.stampRecordKey(session);
    return session;
  };

  VP.upsertSessionInto = (store, session) => {
    if (!store.sessions) store.sessions = {};
    VP.ensureSessionLists(session);
    VP.stampRecordKey(session);
    const match = VP.findMatchingViva(store.sessions, {
      sessionId: session.sessionId,
      rollNo: session.student?.rollNo,
      courseId: session.course?.id,
      projectId: session.project?.id,
    });
    if (match && match.sessionId !== session.sessionId) {
      const keepId = match.sessionId;
      const keepStarted = match.startedAt;
      const mergedEvents = VP.mergeEvents(match.events, session.events);
      if (store.sessions[session.sessionId] && session.sessionId !== keepId) {
        delete store.sessions[session.sessionId];
      }
      session.sessionId = keepId;
      session.startedAt = keepStarted || session.startedAt;
      session.events = mergedEvents;
      if (VP.canonicalStatus(match) === "submitted" && VP.canonicalStatus(session) !== "submitted") {
        session.status = "submitted";
        session.submittedVia = match.submittedVia || session.submittedVia;
        session.submittedAt = match.submittedAt || session.submittedAt;
      }
    }
    store.sessions[session.sessionId] = session;
    store.currentSessionId = session.sessionId;
    VP.stampRecordKey(session);
    return session;
  };

  VP.dedupeSessions = (sessions) => {
    const map = { ...(sessions || {}) };
    Object.values(map).forEach((s) => {
      VP.ensureSessionLists(s);
      VP.stampRecordKey(s);
    });
    const groups = {};
    Object.values(map).forEach((s) => {
      const key = s.recordKey || VP.computedRecordKey(s);
      (groups[key] || (groups[key] = [])).push(s);
    });

    Object.keys(groups).forEach((key) => {
      const [courseId, projectId, roll] = key.split(":");
      if (projectId !== "unknown") return;
      const specifics = Object.keys(groups).filter((k) => {
        const parts = k.split(":");
        return parts[0] === courseId && parts[2] === roll && parts[1] !== "unknown";
      });
      if (specifics.length === 1) {
        groups[specifics[0]].push(...groups[key]);
        delete groups[key];
      }
    });

    const next = {};
    let changed = Object.keys(map).length !== Object.keys(groups).length;
    Object.values(groups).forEach((records) => {
      const merged = VP.mergeVivaRecords(records);
      if (records.length > 1) changed = true;
      if (merged) next[merged.sessionId] = merged;
    });
    if (Object.keys(next).length !== Object.keys(map).length) changed = true;
    return { sessions: next, changed };
  };

  VP.loadStore = async () => {
    const v = await chrome.storage.local.get({
      sessions: {},
      currentSessionId: null,
    });
    const raw = v.sessions || {};
    const { sessions, changed } = VP.dedupeSessions(raw);
    let currentSessionId = v.currentSessionId || null;
    if (currentSessionId && !sessions[currentSessionId]) {
      currentSessionId = Object.keys(sessions)[0] || null;
    }
    if (changed) {
      await chrome.storage.local.set({ sessions, currentSessionId });
    }
    return { sessions, currentSessionId };
  };

  VP.saveSession = (session) => {
    saveChain = saveChain.then(async () => {
      const store = await VP.loadStore();
      VP.upsertSessionInto(store, session);
      const { sessions, changed } = VP.dedupeSessions(store.sessions);
      store.sessions = sessions;
      if (changed && session.sessionId && !sessions[session.sessionId]) {
        const match = VP.findMatchingViva(sessions, {
          rollNo: session.student?.rollNo,
          courseId: session.course?.id,
          projectId: session.project?.id,
        });
        if (match) {
          session.sessionId = match.sessionId;
          Object.assign(session, match);
        }
      }
      store.currentSessionId = session.sessionId;
      await chrome.storage.local.set(store);
    });
    return saveChain;
  };

  VP.deleteSession = (sessionId) => {
    saveChain = saveChain.then(async () => {
      const store = await VP.loadStore();
      const target = store.sessions[sessionId];
      if (target) {
        const key = target.recordKey || VP.computedRecordKey(target);
        Object.keys(store.sessions).forEach((id) => {
          const s = store.sessions[id];
          if (id === sessionId || (s.recordKey || VP.computedRecordKey(s)) === key) {
            delete store.sessions[id];
          }
        });
      } else {
        delete store.sessions[sessionId];
      }
      if (store.currentSessionId === sessionId || !store.sessions[store.currentSessionId]) {
        store.currentSessionId = null;
      }
      await chrome.storage.local.set(store);
    });
    return saveChain;
  };

  VP.findOpenSession = (sessions, rollNo) => {
    if (!rollNo) return null;
    return VP.findMatchingViva(sessions, { rollNo }) || null;
  };

  VP.findSessionForStudent = (sessions, rollNo) => VP.findMatchingViva(sessions, { rollNo });

  VP.completeSession = (session, source) => {
    const prev = VP.canonicalStatus(session);
    session.submittedVia = source;
    if (source === "vivapilot" || source === "portal") {
      if (prev !== "submitted") {
        session.status = "submitted";
        session.submittedAt = VP.nowIso();
        session.endedAt = session.submittedAt;
        VP.appendEvent(session, "session_submitted", { source });
      }
    } else if (prev !== "submitted") {
      session.status = "saved";
      session.endedAt = VP.nowIso();
      VP.appendEvent(session, "session_saved", { source });
    }
    VP.stampRecordKey(session);
    return session;
  };

  VP.sessionList = (sessions) =>
    Object.values(sessions || {}).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
})();
