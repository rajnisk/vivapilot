#!/usr/bin/env node
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fail = (msg) => { console.error("FAIL", msg); process.exitCode = 1; };
const pass = (msg) => console.log("ok  ", msg);

const loadHtml = (name) => readFileSync(join(root, name), "utf8");

const checkSource = (name) => {
  const html = loadHtml(name);
  const ids = html.match(/class="rubric-id"/g) || [];
  const yes = html.match(/id="r\d+o1"/g) || [];
  const no = html.match(/id="r\d+o2"/g) || [];
  if (ids.length !== 30) fail(`${name}: rubric-id count ${ids.length}`);
  else pass(`${name}: 30 rubric-id nodes`);
  if (yes.length !== 30) fail(`${name}: yes radios ${yes.length}`);
  else pass(`${name}: 30 YES radios (o1)`);
  if (no.length !== 30) fail(`${name}: no radios ${no.length}`);
  else pass(`${name}: 30 NO radios (o2)`);

  const h4 = html.match(/<h4 class="text-purple">([^<]+)<\/h4>/);
  const h5 = html.match(/<h5 class="text-purple">([^<]+)<\/h5>/);
  const project = html.match(/<span>Project : <\/span>([^<]+)/);
  if (!h4) fail(`${name}: missing student h4`);
  else pass(`${name}: student line "${h4[1].trim()}"`);
  if (!h5) fail(`${name}: missing email h5`);
  else pass(`${name}: email "${h5[1].trim()}"`);
  if (!project) fail(`${name}: missing project text`);
  else pass(`${name}: project "${project[1].trim()}"`);

  if (!/Problem Statement/.test(html)) fail(`${name}: missing problem statement link`);
  else pass(`${name}: problem statement link present`);
  if (!/Project Presentation/.test(html)) fail(`${name}: missing presentation link`);
  else pass(`${name}: presentation link present`);
  if (!/Project Video/.test(html)) fail(`${name}: missing video link`);
  else pass(`${name}: video link present`);

  if (!/<span>CGPA : <\/span>/.test(html)) fail(`${name}: missing CGPA heading`);
  else pass(`${name}: CGPA heading present`);
  if (!/<span>Theory Marks : <\/span>/.test(html)) fail(`${name}: missing theory marks heading`);
  else pass(`${name}: theory marks heading present`);
  if (!/elem\.checked/.test(html)) fail(`${name}: get_response does not read .checked`);
  else pass(`${name}: portal submit reads input.checked`);
  if (/input\[type=.radio.\][^]*addEventListener\(['"]change/.test(html)) {
    fail(`${name}: unexpected radio change listener`);
  } else pass(`${name}: no radio change listener — click()/checked is sufficient`);
};

checkSource("complete-sourcecode.html");
checkSource("vivaflow.study.iitm.ac.in.html");

const ctx = vm.createContext({
  console,
  TextEncoder,
  Uint8Array,
  Uint32Array,
  DataView,
});
const run = (file) => vm.runInContext(readFileSync(join(root, file), "utf8"), ctx);
run("extension/lib/selectors.js");
run("extension/lib/courses.js");
run("extension/lib/extract.js");
run("extension/lib/rubrics.js");
run("extension/lib/session.js");
run("extension/lib/questions.js");
run("extension/lib/zip.js");
run("extension/lib/export.js");

const VP = ctx.VivaPilot;
if (!VP) fail("VivaPilot global missing after scripts");
else pass("scripts attach VivaPilot");

const parsed = VP.parseRollName("24F2003946 CHANDRA SHANKAR NARAYAN");
if (parsed.rollNo !== "24F2003946" || parsed.name !== "CHANDRA SHANKAR NARAYAN") {
  fail(`parseRollName ${JSON.stringify(parsed)}`);
} else pass("parseRollName");

const both = VP.detectProject("Trekking Management App V2/Placement Portal App V2");
if (both.projectType !== "unknown" || !both.ambiguous) fail(`detect both ${JSON.stringify(both)}`);
else pass("ambiguous project stays unknown");

const trek = VP.detectProject("Trekking Management App V2");
if (trek.projectType !== "trekking" || trek.ambiguous) fail(`detect trek ${JSON.stringify(trek)}`);
else pass("trekking-only project");

const place = VP.detectProject("Placement Portal App V2");
if (place.projectType !== "placement") fail(`detect place ${JSON.stringify(place)}`);
else pass("placement-only project");

const title = "Can a user book a trek and view its status? OR Can a student apply for placement drives?";
if (VP.splitOrTitle(title, "trekking") !== "Can a user book a trek and view its status?") {
  fail("split trekking title");
} else pass("splitOrTitle trekking");
if (VP.splitOrTitle(title, "placement") !== "Can a student apply for placement drives?") {
  fail("split placement title");
} else pass("splitOrTitle placement");

const session = VP.createSession({
  student: { rollNo: parsed.rollNo, name: parsed.name, email: "a@b.c" },
  projectType: "unknown",
});
if (!session.sessionId.startsWith("24F2003946-")) fail(`sessionId ${session.sessionId}`);
else pass(`sessionId ${session.sessionId}`);
if (session.events[0]?.type !== "session_started") fail("session_started event");
else pass("session_started event");

VP.appendEvent(session, "rubric_question_asked", { rubricId: 17, question: "demo" });
if (session.events.at(-1).type !== "rubric_question_asked") fail("append-only events");
else pass("append-only event log");

VP.completeSession(session, "save");
if (session.status !== "saved" || session.submittedVia !== "save") fail("completeSession save");
else pass("completeSession marks saved");
if (session.events.at(-1).type !== "session_saved") fail("session_saved event");
else pass("session_saved event");

const csv = VP.sessionsToCsv([session]);
if (!csv.startsWith("session_id,roll_no,")) fail("csv header");
else pass("csv summary header");

const zip = VP.buildZip([{ name: "a.json", data: "{}" }]);
if (zip[0] !== 0x50 || zip[1] !== 0x4b) fail("zip signature");
else pass(`zip store ${zip.length} bytes`);

const readJson = (p) => JSON.parse(readFileSync(join(root, "extension/data", p), "utf8"));
const banks = {
  actions: readJson("rubric_actions.json"),
  workflow: readJson("workflow_questions.json"),
  theory: {
    backend: readJson("theory/backend.json"),
    frontend: readJson("theory/frontend.json"),
    database: readJson("theory/database.json"),
    others: readJson("theory/others.json"),
  },
  coding: {
    frontend: readJson("coding/frontend.json"),
    backend: readJson("coding/backend.json"),
    database: readJson("coding/database.json"),
  },
};
VP.setQuestionBanks(banks);
if (VP.actionForRubric(25)?.type !== "workflow") fail("rubric 25 action");
else pass("rubric 25 → workflow");
if (VP.actionForRubric(26)?.questionNumber !== 1) fail("rubric 26 action");
else pass("rubric 26 → theory 1");
if (VP.actionForRubric(29)?.category !== "frontend") fail("rubric 29 action");
else pass("rubric 29 → frontend coding");
if (VP.actionForRubric(30)?.category !== "backend") fail("rubric 30 action");
else pass("rubric 30 → backend coding");
if (VP.actionForRubric(1) || VP.actionForRubric(17) || VP.actionForRubric(24)) fail("ask should not map to rubrics 1–24");
else pass("Ask is only mapped for rubrics 25–30");

const qSession = VP.createSession({
  student: { rollNo: "24F2003946", name: "TEST" },
  projectType: "trekking",
});
qSession.rubrics = {
  a: { portalId: "a", number: 25, asked: [] },
  b: { portalId: "b", number: 26, asked: [] },
  c: { portalId: "c", number: 27, asked: [] },
  d: { portalId: "d", number: 28, asked: [] },
  e: { portalId: "e", number: 29, asked: [] },
  f: { portalId: "f", number: 30, asked: [] },
};

const wfUnknown = VP.pickQuestion({ rubricNumber: 25, projectType: "unknown", session: qSession });
if (!wfUnknown.error) fail("workflow should require a project");
else pass("workflow blocked until project selected");

const wf = VP.pickQuestion({ rubricNumber: 25, projectType: "trekking", session: qSession });
if (!wf.ok || wf.question.projectId !== "trekking") fail(`workflow pick ${JSON.stringify(wf)}`);
else pass(`workflow trekking: ${wf.question.id}`);
qSession.rubrics.a.asked.push({ id: wf.question.id, text: wf.question.text, category: "workflow" });

const t1 = VP.pickQuestion({ rubricNumber: 26, projectType: "trekking", session: qSession });
if (!t1.ok) fail(`theory 1 ${t1.error}`);
else pass(`theory #26 ${t1.question.category}: ${t1.question.id}`);
qSession.rubrics.b.asked.push({ id: t1.question.id, category: t1.question.category, text: t1.question.text });

const t2 = VP.pickQuestion({ rubricNumber: 27, projectType: "trekking", session: qSession });
if (!t2.ok || t2.question.id === t1.question.id) fail("theory #27 repeated #26");
else pass(`theory #27 ${t2.question.category}: ${t2.question.id}`);
qSession.rubrics.c.asked.push({ id: t2.question.id, category: t2.question.category, text: t2.question.text });

const t3 = VP.pickQuestion({ rubricNumber: 28, projectType: "trekking", session: qSession });
if (!t3.ok || [t1.question.id, t2.question.id].includes(t3.question.id)) fail("theory #28 repeated");
else pass(`theory #28 ${t3.question.category}: ${t3.question.id}`);

const fe = VP.pickQuestion({ rubricNumber: 29, projectType: "trekking", session: qSession });
if (!fe.ok || fe.question.category !== "frontend") fail(`frontend coding ${JSON.stringify(fe)}`);
else pass(`coding #29 ${fe.question.id}`);

const be = VP.pickQuestion({ rubricNumber: 30, projectType: "trekking", session: qSession });
if (!be.ok || be.question.category !== "backend") fail(`backend coding ${JSON.stringify(be)}`);
else pass(`coding #30 ${be.question.id}`);

const exported = VP.sessionToExport(qSession);
if (!exported.rubrics[25] || !exported.rubrics[26]) fail("export missing numbered rubrics");
else pass("export keys rubrics 25–30 by number");
if (exported.theory.questions.length !== 3) fail("export theory length");
else pass("export theory questions linked to #26–28");

qSession.rubrics.b.asked[0].text = "Edited JWT question";
qSession.rubrics.b.asked[0].originalText = t1.question.text;
qSession.rubrics.b.asked[0].edited = true;
const exportedEdit = VP.sessionToExport(qSession);
if (exportedEdit.rubrics[26].questionsAsked[0].text !== "Edited JWT question") fail("export edited text");
else pass("export keeps edited question text");
if (exportedEdit.rubrics[26].questionsAsked[0].originalText !== t1.question.text) fail("export originalText");
else pass("export keeps original bank text");

const profiles = readJson("course_profiles.json");
VP.setCourseProfiles(profiles);

const ad1 = VP.detectCourseAndProject("Trekking Management App V1");
if (ad1.courseId !== "appdev1" || ad1.projectId !== "trekking_v1" || ad1.courseConfidence !== "high") {
  fail(`appdev1 detect ${JSON.stringify(ad1)}`);
} else pass("AppDev 1 Trekking V1 → appdev1 + trekking_v1");

const ad2both = VP.detectCourseAndProject("Trekking Management App V2/Placement Portal App V2");
if (ad2both.courseId !== "appdev2" || ad2both.projectId !== "unknown" || !ad2both.projectAmbiguous) {
  fail(`appdev2 both ${JSON.stringify(ad2both)}`);
} else pass("AppDev 2 both projects → appdev2 + ambiguous");

const ad2trek = VP.detectCourseAndProject("Trekking Management App V2");
if (ad2trek.courseId !== "appdev2" || ad2trek.projectId !== "trekking_v2") {
  fail(`appdev2 trek ${JSON.stringify(ad2trek)}`);
} else pass("AppDev 2 Trekking V2 → appdev2 + trekking_v2");

const ad2place = VP.detectCourseAndProject("Placement Portal App V2");
if (ad2place.courseId !== "appdev2" || ad2place.projectId !== "placement_v2") {
  fail(`appdev2 place ${JSON.stringify(ad2place)}`);
} else pass("AppDev 2 Placement V2 → appdev2 + placement_v2");

const unknown = VP.detectCourseAndProject("Some Other Project");
if (unknown.courseId !== "unknown" || unknown.projectId !== "unknown") {
  fail(`unknown detect ${JSON.stringify(unknown)}`);
} else pass("unknown project → unknown course/project");

const conflictRubrics = [{ fullTitle: "Can a student apply for placement drives?", title: "" }];
const conflict = VP.detectCourseAndProject("Trekking Management App V1", conflictRubrics);
if (!conflict.conflict || conflict.courseId !== "unknown") {
  fail(`conflict ${JSON.stringify(conflict)}`);
} else pass("project vs rubric fingerprint conflict");

const liveSess = VP.createSession({
  student: { rollNo: "24F2003946", name: "TEST" },
  projectType: ad2both.legacyProjectType,
  detection: ad2both,
});
if (liveSess.course?.id !== "appdev2" || liveSess.project?.id !== "unknown") {
  fail(`session auto ${JSON.stringify(liveSess.course)} ${JSON.stringify(liveSess.project)}`);
} else pass("new session stores automatic AppDev 2 course");
if (!liveSess.events.some((e) => e.type === "course_detected")) fail("course_detected event");
else pass("course_detected event");

VP.setSessionCourse(liveSess, "appdev1");
if (liveSess.course?.id !== "appdev1" || liveSess.course.detection !== "manual" || liveSess.project?.id !== "trekking_v1") {
  fail(`manual override ${JSON.stringify(liveSess.course)} ${JSON.stringify(liveSess.project)}`);
} else pass("manual AppDev 2 → AppDev 1 selects Trekking V1");
if (!liveSess.events.some((e) => e.type === "course_selection_changed")) fail("course_selection_changed event");
else pass("course_selection_changed event");

const oldSess = {
  sessionId: "old",
  projectType: "trekking",
  student: { rollNo: "24F2003946", name: "LEGACY" },
  rubrics: {},
  extraQuestions: [],
  comments: [],
  notes: [],
  events: [],
};
VP.ensureSessionLists(oldSess);
if (oldSess.course?.id !== "appdev2" || oldSess.project?.id !== "trekking_v2") {
  fail(`legacy migrate ${JSON.stringify(oldSess.course)} ${JSON.stringify(oldSess.project)}`);
} else pass("existing AppDev 2 session loads via migration");

const ad1Banks = {
  actions: readJson("appdev1/rubric_actions.json"),
  workflow: readJson("appdev1/workflow_questions.json"),
  theory: {
    backend: readJson("appdev1/theory/backend.json"),
    frontend: readJson("appdev1/theory/frontend.json"),
    database: readJson("appdev1/theory/database.json"),
    others: readJson("appdev1/theory/others.json"),
  },
  coding: {
    frontend: readJson("appdev1/coding/frontend.json"),
    backend: readJson("appdev1/coding/backend.json"),
    database: readJson("appdev1/coding/database.json"),
  },
};
VP.setQuestionBanks(ad1Banks, "appdev1");
VP.setQuestionBanks(banks, "appdev2");

const ad1Sess = VP.createSession({
  student: { rollNo: "24F2003946", name: "AD1" },
  detection: ad1,
});
ad1Sess.rubrics = { a: { portalId: "a", number: 25, asked: [] }, b: { portalId: "b", number: 26, asked: [] } };
const ad1wf = VP.pickQuestion({ rubricNumber: 25, session: ad1Sess });
if (!ad1wf.ok || !String(ad1wf.question.id).startsWith("ad1-")) {
  fail(`appdev1 pick mixed ${JSON.stringify(ad1wf)}`);
} else pass(`AppDev 1 workflow stays in AppDev 1 bank: ${ad1wf.question.id}`);

qSession.course = { id: "appdev2", name: "AppDev 2", detection: "automatic", confidence: "high" };
qSession.project = { id: "trekking_v2", name: "Trekking Management App V2", selection: "automatic", confidence: "high" };
qSession.projectType = "trekking";
const ad2wf = VP.pickQuestion({ rubricNumber: 25, session: qSession });
if (!ad2wf.ok || String(ad2wf.question.id).startsWith("ad1-")) {
  fail(`appdev2 pick mixed ${JSON.stringify(ad2wf)}`);
} else pass(`AppDev 2 workflow stays in AppDev 2 bank: ${ad2wf.question.id}`);

const exportedCourse = VP.sessionToExport(ad1Sess);
if (exportedCourse.course?.id !== "appdev1" || exportedCourse.project?.id !== "trekking_v1") {
  fail(`export course ${JSON.stringify(exportedCourse.course)} ${JSON.stringify(exportedCourse.project)}`);
} else pass("export contains course/project information");

const csv2 = VP.sessionsToCsv([ad1Sess]);
if (!csv2.includes("course_id") || !csv2.includes("appdev1")) fail("csv course columns");
else pass("csv includes course_id appdev1");

const count = (store) => Object.keys(store.sessions).length;
const ids = (store) => Object.keys(store.sessions);

const store1 = { sessions: {} };
const s1 = VP.createSession({
  student: { rollNo: "25f3005850", name: "NEW" },
  detection: ad1,
});
VP.completeSession(s1, "save");
VP.upsertSessionInto(store1, s1);
if (count(store1) !== 1) fail(`test1 count ${count(store1)}`);
else pass("Test 1 — new student Save → 1 record");

VP.completeSession(s1, "save");
VP.upsertSessionInto(store1, s1);
if (count(store1) !== 1 || ids(store1)[0] !== s1.sessionId) fail("test2 duplicate save");
else pass("Test 2 — Save twice → 1 record");

VP.completeSession(s1, "vivapilot");
VP.upsertSessionInto(store1, s1);
if (count(store1) !== 1) fail("test3 save then submit count");
else if (VP.canonicalStatus(store1.sessions[s1.sessionId]) !== "submitted") fail("test3 status");
else pass("Test 3 — Save → Submit → 1 SUBMITTED record");

const store4 = { sessions: {} };
const s4 = VP.createSession({
  student: { rollNo: "25F3005850", name: "ANUJDARAK" },
  detection: ad1,
});
VP.completeSession(s4, "save");
VP.upsertSessionInto(store4, s4);
const reopened = VP.getOrCreateSession({
  student: { rollNo: "25F3005850", name: "ANUJDARAK" },
  detection: ad1,
  sessions: store4.sessions,
});
if (reopened.sessionId !== s4.sessionId) fail(`test4 reopen id ${reopened.sessionId} vs ${s4.sessionId}`);
VP.completeSession(reopened, "vivapilot");
VP.upsertSessionInto(store4, reopened);
if (count(store4) !== 1 || VP.canonicalStatus(reopened) !== "submitted") fail("test4 reopen submit");
else pass("Test 4 — Save → reopen → Submit → 1 record");

VP.completeSession(reopened, "vivapilot");
VP.upsertSessionInto(store4, reopened);
if (count(store4) !== 1) fail("test5 submit twice");
else pass("Test 5 — Submit twice → 1 record");

const store6 = { sessions: {} };
const s6 = VP.createSession({
  student: { rollNo: "25F3005850", name: "ANUJDARAK" },
  detection: ad1,
});
VP.completeSession(s6, "save");
VP.upsertSessionInto(store6, s6);
VP.completeSession(s6, "vivapilot");
VP.upsertSessionInto(store6, s6);
if (count(store6) !== 1 || s6.recordKey !== "appdev1:trekking_v1:25F3005850") {
  fail(`test6 ${s6.recordKey} count ${count(store6)}`);
} else pass("Test 6 — AppDev 1 Save → Submit → 1 record");

const store7 = { sessions: {} };
const s7 = VP.createSession({
  student: { rollNo: "24F2003946", name: "TEST" },
  detection: ad2place,
});
VP.completeSession(s7, "save");
VP.upsertSessionInto(store7, s7);
VP.completeSession(s7, "vivapilot");
VP.upsertSessionInto(store7, s7);
if (count(store7) !== 1 || s7.recordKey !== "appdev2:placement_v2:24F2003946") {
  fail(`test7 ${s7.recordKey}`);
} else pass("Test 7 — AppDev 2 Placement Save → Submit → 1 record");

const store8 = { sessions: {} };
const s8 = VP.createSession({
  student: { rollNo: "24F2003946", name: "TEST" },
  detection: ad2both,
});
const id8 = s8.sessionId;
VP.completeSession(s8, "save");
VP.upsertSessionInto(store8, s8);
if (s8.recordKey !== "appdev2:unknown:24F2003946") fail(`test8 unknown key ${s8.recordKey}`);
VP.setSessionProject(s8, "placement_v2");
VP.completeSession(s8, "vivapilot");
VP.upsertSessionInto(store8, s8);
if (count(store8) !== 1) fail(`test8 count ${count(store8)} keys ${ids(store8)}`);
else if (s8.sessionId !== id8) fail("test8 sessionId changed");
else if (s8.recordKey !== "appdev2:placement_v2:24F2003946") fail(`test8 key ${s8.recordKey}`);
else pass("Test 8 — ambiguous project resolved later → 1 record");

const savedDup = VP.createSession({
  student: { rollNo: "25F3005850", name: "ANUJDARAK" },
  detection: ad1,
});
savedDup.sessionId = "25F3005850-dup-saved";
VP.completeSession(savedDup, "save");
savedDup.rubrics = { x: { portalId: "x", number: 1, answer: "yes", asked: [{ id: "q1", text: "keep me" }] } };
const subDup = VP.createSession({
  student: { rollNo: "25F3005850", name: "ANUJDARAK" },
  detection: ad1,
});
subDup.sessionId = "25F3005850-dup-submitted";
VP.completeSession(subDup, "vivapilot");
subDup.rubrics = { x: { portalId: "x", number: 1, answer: "no", asked: [] } };
const dupMap = { [savedDup.sessionId]: savedDup, [subDup.sessionId]: subDup };
const deduped = VP.dedupeSessions(dupMap);
if (!deduped.changed || Object.keys(deduped.sessions).length !== 1) {
  fail(`test9 ${JSON.stringify(Object.keys(deduped.sessions))}`);
} else {
  const kept = Object.values(deduped.sessions)[0];
  if (VP.canonicalStatus(kept) !== "submitted") fail("test9 not submitted");
  else if (!kept.rubrics.x.asked.some((q) => q.id === "q1")) fail("test9 lost asked");
  else pass("Test 9 — SAVED+SUBMITTED duplicates merge to 1 SUBMITTED");
}

const store10 = { sessions: {} };
const a10 = VP.createSession({ student: { rollNo: "25F3005850", name: "A" }, detection: ad1 });
const b10 = VP.createSession({ student: { rollNo: "24F1000256", name: "B" }, detection: ad1 });
VP.upsertSessionInto(store10, a10);
VP.upsertSessionInto(store10, b10);
if (count(store10) !== 2) fail(`test10 count ${count(store10)}`);
else pass("Test 10 — different students remain 2 records");

const exportList = VP.sessionList(store10.sessions);
const zipNames = {};
exportList.forEach((s) => { zipNames[s.student.rollNo] = (zipNames[s.student.rollNo] || 0) + 1; });
if (exportList.length !== 2 || zipNames["25F3005850"] !== 1 || zipNames["24F1000256"] !== 1) {
  fail(`test11 export ${exportList.length}`);
} else pass("Test 11 — export one record per canonical viva");

if (VP.normalizeRoll("25f3005850") !== "25F3005850") fail("normalize roll");
else pass("roll numbers normalized to uppercase in recordKey");

const keepSess = VP.createSession({
  student: { rollNo: "25F3005850", name: "KEEP" },
  detection: ad1,
});
keepSess.extraQuestions = [{ id: "e1", text: "extra Q", comments: [{ id: "ec1", text: "on extra" }] }];
keepSess.comments = [{ id: "vc1", text: "overall viva" }];
keepSess.rubrics = {
  a: { portalId: "a", number: 25, title: "flow", asked: [{ id: "wf1", text: "walk the flow" }], answer: "yes" },
};
const destSess = VP.createSession({
  student: { rollNo: "25F3005850", name: "KEEP" },
  detection: ad1,
});
VP.adoptExaminerData(destSess, keepSess);
VP.syncRubricsIntoSession(destSess, [
  { portalId: "a", number: 25, title: "flow", fullTitle: "flow", answer: "no", yesValue: "1" },
], destSess.student);
if (destSess.extraQuestions[0]?.text !== "extra Q" || destSess.extraQuestions[0]?.comments[0]?.text !== "on extra") {
  fail("save lost extra questions/comments");
} else if (destSess.comments[0]?.text !== "overall viva") {
  fail("save lost viva comments");
} else if (destSess.rubrics.a.asked[0]?.id !== "wf1") {
  fail("save lost asked question");
} else if (destSess.rubrics.a.answer !== "no") {
  fail("portal YES/NO should still update");
} else pass("Save keeps questions, extra questions, comments, and rubric answers");

const storeKeep = { sessions: {} };
VP.upsertSessionInto(storeKeep, destSess);
const stored = storeKeep.sessions[destSess.sessionId];
if (!stored.extraQuestions.length || !stored.comments.length || !stored.rubrics.a.asked.length) {
  fail("upsert dropped examiner data");
} else pass("Upsert persists questions and comments");

const histA = VP.createSession({
  student: { rollNo: "25F3005850", name: "KEEP" },
  detection: ad1,
});
histA.rubrics = { a: { portalId: "a", number: 1, title: "t", answer: "yes" } };
const otherScan = { isVivaPage: true, student: { rollNo: "24F1000256" } };
const sameScan = { isVivaPage: true, student: { rollNo: "25f3005850" } };
if (VP.sessionMatchesScan(histA, otherScan)) fail("another student's portal should not match");
else if (!VP.sessionMatchesScan(histA, sameScan)) fail("same roll should match");
else pass("History records only follow the same student's portal");

const frozen = VP.cloneSession(histA);
histA.rubrics.a.answer = "no";
if (frozen.rubrics.a.answer !== "yes") fail("clone shared rubric answers");
else if (VP.sessionRubricList(frozen)[0].answer !== "yes") fail("sessionRubricList lost yes");
else pass("History clone keeps saved YES/NO when the live session changes");

const radioSess = VP.createSession({
  student: { rollNo: "25F3005850", name: "KEEP" },
  detection: ad1,
});
radioSess.rubrics = { a: { portalId: "a", number: 1, title: "t", fullTitle: "t", answer: "yes" } };
VP.syncRubricsIntoSession(radioSess, [
  { portalId: "a", number: 1, title: "t", fullTitle: "t", answer: "no" },
], { rollNo: "24F1000256" });
if (radioSess.rubrics.a.answer !== "yes") fail("mismatched roll synced radios");
else pass("Portal radios do not sync when roll numbers differ");
VP.syncRubricsIntoSession(radioSess, [
  { portalId: "a", number: 1, title: "t", fullTitle: "t", answer: "no" },
], { rollNo: "25F3005850" });
if (radioSess.rubrics.a.answer !== "no") fail("matching roll should still sync radios");
else pass("Portal radios sync when roll numbers match");

if (!process.exitCode) console.log("\nAll portal/source checks passed.");
