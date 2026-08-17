/* Question banks for official rubrics 25–30, keyed by course. Loaded by the side panel. */
(() => {
  "use strict";
  const VP = (globalThis.VivaPilot = globalThis.VivaPilot || {});

  let banksByCourse = {};
  let banks = null;

  const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const qText = (q) => q.text || q.question || q.prompt || "";

  const matchesProject = (q, keys) => {
    if (q.projectId) return keys.has(q.projectId);
    if (Array.isArray(q.projects) && q.projects.length) {
      if (!keys.size) return q.projects.length > 1;
      return q.projects.some((p) => keys.has(p));
    }
    return true;
  };

  const active = (list) => (list || []).filter((q) => q && q.active !== false);

  const banksFor = (courseId) => {
    const id = courseId && courseId !== "unknown" ? courseId : "appdev2";
    return banksByCourse[id] || banks;
  };

  VP.setQuestionBanks = (next, courseId = "appdev2") => {
    banksByCourse[courseId] = next;
    banks = next;
    return banks;
  };

  VP.getQuestionBanks = (courseId) => (courseId ? banksFor(courseId) : banks);

  VP.actionForRubric = (number, courseId) => {
    const pack = banksFor(courseId);
    const actions = pack?.actions || {};
    return actions[String(number)] || actions[number] || null;
  };

  const loadPack = async (get, root) => {
    const prefix = root ? `${root.replace(/\/$/, "")}/` : "";
    return {
      actions: await get(`${prefix}rubric_actions.json`),
      workflow: await get(`${prefix}workflow_questions.json`),
      theory: {
        backend: await get(`${prefix}theory/backend.json`),
        frontend: await get(`${prefix}theory/frontend.json`),
        database: await get(`${prefix}theory/database.json`),
        others: await get(`${prefix}theory/others.json`),
      },
      coding: {
        frontend: await get(`${prefix}coding/frontend.json`),
        backend: await get(`${prefix}coding/backend.json`),
        database: await get(`${prefix}coding/database.json`),
      },
    };
  };

  VP.loadQuestionBanks = async () => {
    if (Object.keys(banksByCourse).length) return banksByCourse;
    if (VP.loadCourseProfiles) await VP.loadCourseProfiles();
    const url = (p) => chrome.runtime.getURL("data/" + p);
    const get = async (p) => {
      const res = await fetch(url(p));
      if (!res.ok) throw new Error("Could not load " + p);
      return res.json();
    };
    const courses = VP.courseList ? VP.courseList() : [];
    for (const course of courses) {
      banksByCourse[course.id] = await loadPack(get, course.banksRoot || "");
    }
    banks = banksByCourse.appdev2 || banksByCourse[courses[0]?.id] || null;
    return banksByCourse;
  };

  VP.allTheoryQuestions = (courseId) => {
    const t = banksFor(courseId)?.theory || {};
    return [
      ...active(t.backend),
      ...active(t.frontend),
      ...active(t.database),
      ...active(t.others),
    ];
  };

  VP.askedQuestionIds = (session) => {
    const ids = new Set();
    Object.values(session?.rubrics || {}).forEach((r) => {
      (r.asked || []).forEach((q) => { if (q.id) ids.add(q.id); });
    });
    return ids;
  };

  VP.theoryCategoriesUsed = (session) => {
    const cats = new Set();
    Object.values(session?.rubrics || {}).forEach((r) => {
      if (r.number >= 26 && r.number <= 28) {
        (r.asked || []).forEach((q) => { if (q.category) cats.add(q.category); });
      }
    });
    return cats;
  };

  const pickFrom = (pool, { usedIds, usedCategories, allowRepeat, preferNewCategory }) => {
    const unused = pool.filter((q) => !usedIds.has(q.id));
    let candidates = unused;
    if (preferNewCategory && usedCategories?.size) {
      const fresh = unused.filter((q) => !usedCategories.has(q.category));
      if (fresh.length) candidates = fresh;
    }
    if (!candidates.length) {
      if (!allowRepeat || !pool.length) return null;
      candidates = pool;
    }
    return shuffle(candidates)[0] || null;
  };

  VP.pickQuestion = ({ rubricNumber, projectType, session, courseId, allowRepeat = false } = {}) => {
    const cid = courseId || session?.course?.id || "appdev2";
    const pack = banksFor(cid);
    if (!pack) return { error: "Question banks are not loaded." };
    const action = VP.actionForRubric(rubricNumber, cid);
    if (!action) return { error: "no-action" };

    const usedIds = VP.askedQuestionIds(session);
    const projectId = session?.project?.id;
    const project = projectType || session?.projectType || "unknown";
    const keys = VP.projectMatchKeys
      ? VP.projectMatchKeys(projectId, project)
      : new Set([project].filter((p) => p && p !== "unknown"));

    if (action.type === "workflow") {
      if (!keys.size || project === "unknown") {
        const names = (VP.projectsForCourse?.(cid) || []).map((p) => p.shortLabel || p.label).join(" or ");
        return { error: names
          ? `Select ${names} before asking a workflow question.`
          : "Select a project before asking a workflow question." };
      }
      const pool = active(pack.workflow).filter(
        (q) => matchesProject(q, keys) && (q.rubricId == null || q.rubricId === 25)
      );
      const picked = pickFrom(pool, { usedIds, allowRepeat });
      if (!picked) return { error: "No workflow questions available for this project." };
      return {
        ok: true,
        action,
        question: {
          id: picked.id,
          category: "workflow",
          text: qText(picked),
          followUps: picked.followUps || [],
          projectId: picked.projectId || projectId || project,
        },
      };
    }

    if (action.type === "theory") {
      const pool = VP.allTheoryQuestions(cid).filter((q) => matchesProject(q, keys));
      const picked = pickFrom(pool, {
        usedIds,
        usedCategories: VP.theoryCategoriesUsed(session),
        allowRepeat,
        preferNewCategory: true,
      });
      if (!picked) return { error: "No theory questions available." };
      return {
        ok: true,
        action,
        question: {
          id: picked.id,
          category: picked.category || "theory",
          text: qText(picked),
          expected: picked.expected || [],
        },
      };
    }

    if (action.type === "coding") {
      const list = pack.coding?.[action.category] || [];
      const pool = active(list).filter((q) => matchesProject(q, keys));
      const picked = pickFrom(pool, { usedIds, allowRepeat });
      if (!picked) return { error: "No coding tasks available." };
      return {
        ok: true,
        action,
        question: {
          id: picked.id,
          category: action.category,
          text: qText(picked),
        },
      };
    }

    return { error: "Unknown rubric action type." };
  };

  VP.eventTypeForAction = (action) => {
    if (action?.type === "workflow") return "workflow_question_asked";
    if (action?.type === "coding") return "coding_question_asked";
    if (action?.type === "theory") return "rubric_question_asked";
    return "rubric_question_asked";
  };

  VP.askLabelFor = (action, askedCount) => {
    if (!action) return askedCount ? "Ask another" : "Ask question";
    if (action.type === "coding") return askedCount ? "Show another task" : "Show task";
    return askedCount ? "Ask another" : "Ask question";
  };
})();
