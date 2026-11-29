/* Course/project profiles, detection, and session migration.
   Profiles: data/course_profiles.json (panel/content fetch) with the same
   defaults inlined so Node tests and first-scan content script work. */
(() => {
  "use strict";
  const VP = (globalThis.VivaPilot = globalThis.VivaPilot || {});

  VP.DEFAULT_COURSE_PROFILES = {
    appdev1: {
      id: "appdev1",
      order: 1,
      label: "AppDev 1",
      banksRoot: "appdev1",
      rubricFingerprint: {
        any: ["exam management", "examination management", "examiner", "student dashboard"],
        none: ["placement portal", "placement drive", "company registration", "trekking"],
      },
      projects: {
        exam_management_v1: {
          id: "exam_management_v1",
          label: "Exam Management Portal V1",
          shortLabel: "Exam Management V1",
          match: "exam management(?: portal)? v1|examination management(?: portal)? v1",
          legacyType: "exam_management",
          orSide: "left",
          questionIds: ["exam_management", "exam_management_v1", "exam_booking", "exam_booking_v1"],
        },
      },
    },
    appdev2: {
      id: "appdev2",
      order: 2,
      label: "AppDev 2",
      banksRoot: "",
      rubricFingerprint: {
        any: ["exam management", "examination management", "trekking management"],
        none: [],
      },
      projects: {
        trekking_v2: {
          id: "trekking_v2",
          label: "Trekking Management App V2",
          shortLabel: "Trekking V2",
          match: "trekking management app v2(?!\\d)",
          legacyType: "trekking",
          orSide: "right",
          questionIds: ["trekking", "trekking_v2"],
        },
        exam_management_v2: {
          id: "exam_management_v2",
          label: "Exam Management V2",
          shortLabel: "Exam Management V2",
          match: "exam management(?: portal)? v2|examination management(?: portal)? v2",
          legacyType: "exam_management",
          orSide: "left",
          questionIds: ["exam_management", "exam_management_v2", "placement", "placement_v2"],
        },
      },
    },
  };

  let profiles = {};

  const compile = (pattern) => {
    if (!pattern) return null;
    if (pattern instanceof RegExp) return pattern;
    return new RegExp(pattern, "i");
  };

  const cloneProfiles = (src) => JSON.parse(JSON.stringify(src || {}));

  const prepare = (raw) => {
    const next = cloneProfiles(raw);
    Object.values(next).forEach((course) => {
      Object.values(course.projects || {}).forEach((project) => {
        project._re = compile(project.match);
      });
    });
    return next;
  };

  const rebuildLegacyProjects = () => {
    const trek = VP.projectById("trekking_v2");
    const exam = VP.projectById("exam_management_v2");
    VP.PROJECTS = {
      trekking: {
        id: "trekking",
        label: trek?.label || "Trekking Management V2",
        match: trek?._re || /trekking management app v2(?!\d)/i,
      },
      exam_management: {
        id: "exam_management",
        label: exam?.label || "Exam Management V2",
        match: exam?._re || /exam management(?: portal)? v2|examination management(?: portal)? v2/i,
      },
    };
  };

  VP.setCourseProfiles = (raw) => {
    profiles = prepare(raw);
    rebuildLegacyProjects();
    return profiles;
  };

  VP.getCourseProfiles = () => profiles;

  VP.courseList = () =>
    Object.values(profiles).sort((a, b) => (a.order || 0) - (b.order || 0));

  VP.courseById = (id) => (id && id !== "unknown" ? profiles[id] || null : null);

  VP.projectsForCourse = (courseId) => {
    const course = VP.courseById(courseId);
    return course ? Object.values(course.projects || {}) : [];
  };

  VP.projectById = (projectId) => {
    if (!projectId || projectId === "unknown") return null;
    for (const course of Object.values(profiles)) {
      const project = course.projects?.[projectId];
      if (project) return { ...project, courseId: course.id, courseLabel: course.label };
    }
    return null;
  };

  VP.findProjectByLegacy = (legacyType) => {
    if (!legacyType || legacyType === "unknown") return null;
    for (const course of VP.courseList()) {
      for (const project of Object.values(course.projects || {})) {
        if (project.legacyType === legacyType) {
          return { ...project, courseId: course.id, courseLabel: course.label };
        }
      }
    }
    return null;
  };

  VP.orSideForProject = (projectTypeOrId) => {
    const byId = VP.projectById(projectTypeOrId);
    if (byId?.orSide) return byId.orSide;
    if (projectTypeOrId === "trekking") return "left";
    if (projectTypeOrId === "placement") return "right";
    const byLegacy = VP.findProjectByLegacy(projectTypeOrId);
    return byLegacy?.orSide || null;
  };

  VP.legacyProjectType = (projectId) => {
    if (!projectId || projectId === "unknown") return "unknown";
    return VP.projectById(projectId)?.legacyType || "unknown";
  };

  VP.projectMatchKeys = (projectId, projectType) => {
    const keys = new Set();
    if (projectId && projectId !== "unknown") keys.add(projectId);
    if (projectType && projectType !== "unknown") keys.add(projectType);
    const rec = VP.projectById(projectId) || VP.findProjectByLegacy(projectType);
    if (rec) {
      keys.add(rec.id);
      (rec.questionIds || []).forEach((k) => keys.add(k));
    }
    return keys;
  };

  const titleBlob = (rubrics) =>
    (rubrics || []).map((r) => `${r.fullTitle || ""} ${r.title || ""}`).join("\n");

  const fingerprintHits = (blob) => {
    const hits = [];
    if (!blob) return hits;
    Object.values(profiles).forEach((course) => {
      const fp = course.rubricFingerprint || {};
      const none = (fp.none || []).some((p) => compile(p).test(blob));
      if (none) return;
      const any = (fp.any || []).length ? (fp.any || []).some((p) => compile(p).test(blob)) : false;
      if (any) hits.push(course.id);
    });
    return hits;
  };

  const projectHits = (raw) => {
    const s = raw || "";
    const hits = [];
    Object.values(profiles).forEach((course) => {
      Object.values(course.projects || {}).forEach((project) => {
        if (project._re?.test(s)) {
          hits.push({
            courseId: course.id,
            courseLabel: course.label,
            projectId: project.id,
            projectLabel: project.label,
            legacyType: project.legacyType || "unknown",
          });
        }
      });
    });
    return hits;
  };

  VP.emptyDetection = () => ({
    courseId: "unknown",
    courseName: "",
    projectId: "unknown",
    projectName: "",
    legacyProjectType: "unknown",
    projectAmbiguous: false,
    conflict: false,
    courseConfidence: "none",
    projectConfidence: "none",
    method: "automatic",
  });

  VP.detectCourseAndProject = (raw, rubrics) => {
    const hits = projectHits(raw);
    const courseIds = [...new Set(hits.map((h) => h.courseId))];
    const rubricCourses = fingerprintHits(titleBlob(rubrics));
    const out = VP.emptyDetection();

    if (hits.length === 1) {
      out.courseId = hits[0].courseId;
      out.courseName = hits[0].courseLabel;
      out.projectId = hits[0].projectId;
      out.projectName = hits[0].projectLabel;
      out.legacyProjectType = hits[0].legacyType;
      out.courseConfidence = "high";
      out.projectConfidence = "high";
    } else if (hits.length > 1 && courseIds.length === 1) {
      out.courseId = courseIds[0];
      out.courseName = hits[0].courseLabel;
      out.projectId = "unknown";
      out.projectName = "";
      out.legacyProjectType = "unknown";
      out.projectAmbiguous = true;
      out.courseConfidence = "high";
      out.projectConfidence = "none";
    } else if (courseIds.length > 1) {
      out.conflict = true;
    }

    if (out.courseId === "unknown" && rubricCourses.length === 1 && hits.length === 0) {
      const course = VP.courseById(rubricCourses[0]);
      out.courseId = rubricCourses[0];
      out.courseName = course?.label || "";
      out.courseConfidence = "high";
      out.projectConfidence = "none";
    }

    if (
      out.courseId !== "unknown"
      && rubricCourses.length === 1
      && rubricCourses[0] !== out.courseId
    ) {
      out.conflict = true;
      out.courseId = "unknown";
      out.courseName = "";
      out.projectId = "unknown";
      out.projectName = "";
      out.legacyProjectType = "unknown";
      out.projectAmbiguous = false;
      out.courseConfidence = "none";
      out.projectConfidence = "none";
    }

    return out;
  };

  VP.detectProject = (raw) => {
    const d = VP.detectCourseAndProject(raw);
    return {
      projectType: d.legacyProjectType,
      ambiguous: d.projectAmbiguous,
      detection: d,
    };
  };

  VP.projectLabel = (projectType, raw = "") => {
    const byId = VP.projectById(projectType);
    if (byId) return byId.label;
    if (projectType === "trekking") {
      return VP.projectById("trekking_v2")?.label || VP.PROJECTS?.trekking?.label || "Trekking Management V2";
    }
    if (projectType === "placement") {
      return VP.projectById("exam_management_v2")?.label || VP.PROJECTS?.exam_management?.label || "Exam Management V2";
    }
    if (projectType === "exam_management") {
      return VP.projectById("exam_management_v2")?.label || "Exam Management V2";
    }
    return raw || "Not selected";
  };

  VP.courseState = (detection, method = "automatic") => {
    const course = VP.courseById(detection?.courseId);
    return {
      id: detection?.courseId || "unknown",
      name: course?.label || detection?.courseName || "",
      detection: method,
      confidence: detection?.courseConfidence || "none",
    };
  };

  VP.projectState = (detection, method = "automatic") => {
    const project = VP.projectById(detection?.projectId);
    return {
      id: detection?.projectId || "unknown",
      name: project?.label || detection?.projectName || "",
      selection: method === "manual" ? "manual" : (detection?.projectId && detection.projectId !== "unknown" ? "automatic" : "none"),
      confidence: detection?.projectConfidence || "none",
    };
  };

  VP.applyDetectionToSession = (session, detection, { method = "automatic", emit = false } = {}) => {
    if (!session || !detection) return session;
    const manualCourse = session.course?.detection === "manual";
    const manualProject = session.project?.selection === "manual";
    if (detection.conflict) session.detectionConflict = true;
    else if (method === "automatic" && !manualCourse) session.detectionConflict = false;

    if (!manualCourse) {
      const prevCourse = session.course?.id;
      session.course = VP.courseState(detection, method);
      if (emit && session.course.id !== "unknown" && session.course.id !== prevCourse) {
        VP.appendEvent(session, "course_detected", {
          courseId: session.course.id,
          courseName: session.course.name,
          confidence: session.course.confidence,
        });
      }
    }
    if (!manualProject) {
      const prevProject = session.project?.id;
      session.project = VP.projectState(detection, method);
      session.projectType = detection.legacyProjectType || "unknown";
      if (emit && session.project.id !== "unknown" && session.project.id !== prevProject) {
        VP.appendEvent(session, "project_detected", {
          projectId: session.project.id,
          projectName: session.project.name,
          confidence: session.project.confidence,
        });
      }
    }
    if (emit && detection.conflict) {
      VP.appendEvent(session, "detection_conflict", {
        raw: session.student?.project || "",
      });
    }
    if (session.course?.id === "unknown") session.course.detection = method === "manual" ? "manual" : "none";
    return session;
  };

  VP.setSessionCourse = (session, courseId, { emit = true } = {}) => {
    const course = VP.courseById(courseId);
    if (!session || !course) return session;
    const from = session.course?.id;
    session.course = {
      id: course.id,
      name: course.label,
      detection: "manual",
      confidence: "high",
    };
    session.detectionConflict = false;
    const projects = VP.projectsForCourse(course.id);
    if (projects.length === 1) {
      VP.setSessionProject(session, projects[0].id, { emit, courseAlreadySet: true });
    } else if (!projects.some((p) => p.id === session.project?.id)) {
      session.project = { id: "unknown", name: "", selection: "manual", confidence: "none" };
      session.projectType = "unknown";
    }
      if (emit) {
        VP.appendEvent(session, "course_selection_changed", {
          from,
          courseId: course.id,
          courseName: course.label,
        });
      }
    if (VP.stampRecordKey) VP.stampRecordKey(session);
    return session;
  };

  VP.setSessionProject = (session, projectId, { emit = true, courseAlreadySet = false } = {}) => {
    if (!session) return session;
    if (!projectId || projectId === "unknown") {
      const from = session.project?.id;
      session.project = { id: "unknown", name: "", selection: "manual", confidence: "none" };
      session.projectType = "unknown";
      if (emit) {
        VP.appendEvent(session, "project_selection_changed", { from, projectId: "unknown" });
        VP.appendEvent(session, "project_selected", { projectType: "unknown" });
      }
      if (VP.stampRecordKey) VP.stampRecordKey(session);
      return session;
    }
    const project = VP.projectById(projectId);
    if (!project) return session;
    if (!courseAlreadySet && session.course?.id !== project.courseId) {
      const course = VP.courseById(project.courseId);
      session.course = {
        id: course.id,
        name: course.label,
        detection: "manual",
        confidence: "high",
      };
    }
    const from = session.project?.id;
    session.project = {
      id: project.id,
      name: project.label,
      selection: "manual",
      confidence: "high",
    };
    session.projectType = project.legacyType || "unknown";
    session.detectionConflict = false;
    if (emit) {
      VP.appendEvent(session, "project_selection_changed", {
        from,
        projectId: project.id,
        projectName: project.label,
      });
      VP.appendEvent(session, "project_selected", { projectType: session.projectType });
    }
    if (VP.stampRecordKey) VP.stampRecordKey(session);
    return session;
  };

  VP.migrateSessionCourse = (session) => {
    if (!session) return session;
    if (session.course?.id) {
      if (!session.project) {
        session.project = { id: "unknown", name: "", selection: "none", confidence: "none" };
      }
      return session;
    }
    const legacy = session.projectType || "unknown";
    if (legacy === "trekking") {
      const project = VP.projectById("trekking_v2");
      session.course = { id: "appdev2", name: VP.courseById("appdev2")?.label || "AppDev 2", detection: "automatic", confidence: "high" };
      session.project = { id: "trekking_v2", name: project?.label || "Trekking Management App V2", selection: "automatic", confidence: "high" };
    } else if (legacy === "placement" || legacy === "exam_management") {
      const project = VP.projectById("exam_management_v2");
      session.course = { id: "appdev2", name: VP.courseById("appdev2")?.label || "AppDev 2", detection: "automatic", confidence: "high" };
      session.project = { id: "exam_management_v2", name: project?.label || "Exam Management V2", selection: "automatic", confidence: "high" };
    } else if (legacy === "exam_booking") {
      const project = VP.projectById("exam_management_v1");
      session.course = { id: "appdev1", name: VP.courseById("appdev1")?.label || "AppDev 1", detection: "automatic", confidence: "high" };
    } else {
      session.course = { id: "appdev2", name: VP.courseById("appdev2")?.label || "AppDev 2", detection: "automatic", confidence: "low" };
      session.project = { id: "unknown", name: "", selection: "none", confidence: "none" };
    }
    return session;
  };

  VP.sessionCourseId = (session) => session?.course?.id || "appdev2";

  VP.loadCourseProfiles = async () => {
    const runtime = globalThis.chrome?.runtime;
    if (runtime?.getURL) {
      try {
        const res = await fetch(runtime.getURL("data/course_profiles.json"));
        if (res.ok) VP.setCourseProfiles(await res.json());
      } catch {
        VP.setCourseProfiles(VP.DEFAULT_COURSE_PROFILES);
      }
    }
    return profiles;
  };

  VP.setCourseProfiles(VP.DEFAULT_COURSE_PROFILES);
})();
