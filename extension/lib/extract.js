/* Student + project extraction from the VivaFlow student-details card. */
(() => {
  "use strict";
  const VP = (globalThis.VivaPilot = globalThis.VivaPilot || {});
  const SEL = VP.SELECTORS;

  const text = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();

  const studentCard = (doc) => {
    const heading = [...doc.querySelectorAll(SEL.studentHeading)].find(
      (el) => text(el).toLowerCase() === SEL.studentHeadingText
    );
    return heading?.parentElement || null;
  };

  const headingFields = (card) => {
    const out = { cgpa: "", theoryMarks: "", project: "" };
    if (!card) return out;
    card.querySelectorAll(SEL.detailHeading).forEach((p) => {
      const clone = p.cloneNode(true);
      clone.querySelectorAll("a").forEach((a) => a.remove());
      const span = clone.querySelector("span");
      const label = text(span).replace(/\s*:\s*$/, "").toLowerCase();
      if (span) span.remove();
      const value = text(clone);
      if (label.startsWith("cgpa")) out.cgpa = value;
      else if (label.startsWith("theory")) out.theoryMarks = value;
      else if (label.startsWith("project")) out.project = value;
    });
    return out;
  };

  const hrefByLabel = (card, re) => {
    if (!card) return "";
    const a = [...card.querySelectorAll("a[href]")].find((el) => re.test(text(el)));
    return a?.href || "";
  };

  VP.parseRollName = (raw) => {
    const s = (raw || "").replace(/\s+/g, " ").trim();
    const m = s.match(/^(\d{2}[A-Za-z]\d{7})\s+(.+)$/);
    if (m) return { rollNo: m[1].toUpperCase(), name: m[2].trim() };
    const parts = s.split(" ");
    if (parts.length >= 2) return { rollNo: parts[0], name: parts.slice(1).join(" ") };
    return { rollNo: s || "", name: "" };
  };

  VP.extractStudent = (doc = document) => {
    const card = studentCard(doc);
    const { rollNo, name } = VP.parseRollName(text(card?.querySelector(SEL.nameLine)));
    const fields = headingFields(card);
    return {
      rollNo,
      name,
      email: text(card?.querySelector(SEL.emailLine)),
      cgpa: fields.cgpa,
      theoryMarks: fields.theoryMarks,
      project: fields.project,
      problemStatementUrl: hrefByLabel(card, /problem statement/i),
      presentationUrl: hrefByLabel(card, /project presentation/i),
      videoUrl: hrefByLabel(card, /project video/i),
      photoUrl: card?.querySelector(SEL.profileImg)?.src || "",
    };
  };

  VP.extractPortal = (doc = document) => {
    const student = VP.extractStudent(doc);
    const detected = VP.detectCourseAndProject
      ? VP.detectCourseAndProject(student.project)
      : VP.detectProject(student.project);
    const projectType = detected.legacyProjectType || detected.projectType || "unknown";
    const ambiguous = detected.projectAmbiguous ?? detected.ambiguous ?? false;
    return {
      href: doc.location?.href || "",
      student,
      projectType,
      projectAmbiguous: ambiguous,
      projectLabel: VP.projectLabel(projectType, student.project),
      detection: detected.courseId != null ? detected : (detected.detection || detected),
      isVivaPage: !!studentCard(doc) || !!doc.querySelector(SEL.rubricIdNodes),
    };
  };
})();
