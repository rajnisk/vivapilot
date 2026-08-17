/* JSON / CSV / ZIP export of viva sessions. */
(() => {
  "use strict";
  const VP = (globalThis.VivaPilot = globalThis.VivaPilot || {});

  const csvEscape = (v) => {
    const s = v == null ? "" : String(v);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const durationSeconds = (session) => {
    if (!session.startedAt) return "";
    const end = session.endedAt ? Date.parse(session.endedAt) : Date.now();
    const start = Date.parse(session.startedAt);
    if (Number.isNaN(start) || Number.isNaN(end)) return "";
    return Math.max(0, Math.round((end - start) / 1000));
  };

  const lastResult = (items) => {
    if (!items?.length) return "";
    return items[items.length - 1]?.result || "";
  };

  VP.sessionToExport = (session) => {
    const summary = VP.rubricSummary(session);
    const byNumber = {};
    Object.values(session.rubrics || {}).forEach((r) => {
      const questionsAsked = (r.asked || []).map((q) => ({
        id: q.id || "",
        category: q.category || "",
        text: q.text || q.question || q.prompt || "",
        originalText: q.originalText || "",
        edited: !!q.edited,
        custom: !!q.custom,
        askedAt: q.askedAt || q.timestamp || "",
        editedAt: q.editedAt || "",
      }));
      const entry = {
        portalId: r.portalId,
        number: r.number,
        title: r.title,
        answer: r.answer,
        questionsAsked,
      };
      if (r.number === 29 || r.number === 30) {
        entry.codingTask = questionsAsked.at(-1) || null;
      }
      byNumber[r.number] = entry;
    });
    const r25 = byNumber[25];
    const r26 = byNumber[26];
    const r27 = byNumber[27];
    const r28 = byNumber[28];
    const r29 = byNumber[29];
    const r30 = byNumber[30];
    return {
      sessionId: session.sessionId,
      status: session.status,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      student: session.student,
      projectType: session.projectType,
      course: session.course || null,
      project: session.project || null,
      detectionConflict: !!session.detectionConflict,
      recording: session.recording,
      rubricSummary: summary,
      rubrics: byNumber,
      workflow: {
        result: r25?.answer ?? session.workflow?.result ?? null,
        notes: session.workflow?.notes || "",
        questionsAsked: r25?.questionsAsked || [],
      },
      theory: {
        questions: [
          { rubricId: 26, label: "Theory Question 1", ...(r26 || {}) },
          { rubricId: 27, label: "Theory Question 2", ...(r27 || {}) },
          { rubricId: 28, label: "Theory Question 3", ...(r28 || {}) },
        ],
      },
      coding: {
        frontend: r29?.questionsAsked || [],
        backend: r30?.questionsAsked || [],
        frontendResult: r29?.answer ?? null,
        backendResult: r30?.answer ?? null,
      },
      github: session.github,
      extraQuestions: session.extraQuestions || [],
      comments: session.comments || [],
      notes: session.notes,
      events: session.events,
    };
  };

  VP.CSV_HEADERS = [
    "session_id",
    "roll_no",
    "student_name",
    "email",
    "project",
    "start_time",
    "end_time",
    "duration_seconds",
    "recording_confirmed",
    "rubrics_yes",
    "rubrics_no",
    "rubrics_pending",
    "workflow_result",
    "theory_correct",
    "theory_partial",
    "theory_wrong",
    "frontend_result",
    "backend_result",
    "github_checked",
    "github_valid",
    "notes_count",
    "course_id",
    "course_name",
    "project_id",
    "project_name",
  ];

  VP.sessionToCsvRow = (session) => {
    const s = VP.rubricSummary(session);
    const t = VP.theoryCounts(session);
    const rec = session.recording?.confirmed;
    return [
      session.sessionId,
      session.student?.rollNo || "",
      session.student?.name || "",
      session.student?.email || "",
      session.projectType || "",
      session.startedAt || "",
      session.endedAt || "",
      durationSeconds(session),
      rec == null ? "" : rec ? "true" : "false",
      s.yes,
      s.no,
      s.pending,
      session.workflow?.result || VP.rubricByNumber(session, 25)?.answer || "",
      t.correct,
      t.partial,
      t.wrong,
      lastResult(session.coding?.frontend) || VP.rubricByNumber(session, 29)?.answer || "",
      lastResult(session.coding?.backend) || VP.rubricByNumber(session, 30)?.answer || "",
      session.github?.checked ? "true" : "false",
      session.github?.valid == null ? "" : String(session.github.valid),
      (session.comments || []).length + (session.extraQuestions || []).reduce((n, q) => n + (q.comments || []).length, 0),
      session.course?.id || "",
      session.course?.name || "",
      session.project?.id || "",
      session.project?.name || "",
    ].map(csvEscape).join(",");
  };

  VP.sessionsToCsv = (sessions) =>
    [VP.CSV_HEADERS.join(","), ...sessions.map(VP.sessionToCsvRow)].join("\n") + "\n";

  VP.downloadBlob = (filename, blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  VP.downloadJson = (session) => {
    const json = JSON.stringify(VP.sessionToExport(session), null, 2);
    VP.downloadBlob(
      `${session.sessionId}.json`,
      new Blob([json], { type: "application/json" })
    );
  };

  VP.downloadCsv = (session) => {
    VP.downloadBlob(
      `${session.sessionId}.csv`,
      new Blob([VP.sessionsToCsv([session])], { type: "text/csv" })
    );
  };

  VP.downloadAllZip = (sessions) => {
    const byRoll = {};
    sessions.forEach((s) => {
      const roll = s.student?.rollNo || s.sessionId;
      byRoll[roll] = (byRoll[roll] || 0) + 1;
    });
    const used = {};
    const files = sessions.map((s) => {
      const roll = s.student?.rollNo || s.sessionId;
      let name = `${roll}.json`;
      if (byRoll[roll] > 1) {
        used[roll] = (used[roll] || 0) + 1;
        name = used[roll] === 1 ? `${roll}.json` : `${s.sessionId}.json`;
      }
      return { name, data: JSON.stringify(VP.sessionToExport(s), null, 2) };
    });
    files.push({ name: "summary.csv", data: VP.sessionsToCsv(sessions) });
    const zip = VP.buildZip(files);
    const day = new Date().toISOString().slice(0, 10);
    VP.downloadBlob(`VivaPilot_${day}.zip`, new Blob([zip], { type: "application/zip" }));
  };
})();
