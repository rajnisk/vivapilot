/* Rubric discovery + radio control. Portal submit reads input.checked only;
   click() is used so the native radio group and any listeners stay in sync.
   Clear cannot use click() (a selected radio will not uncheck), so we set
   checked = false and dispatch input/change. */
(() => {
  "use strict";
  const VP = (globalThis.VivaPilot = globalThis.VivaPilot || {});
  const SEL = VP.SELECTORS;

  const fire = (el) => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const group = (doc, portalId) =>
    [...doc.querySelectorAll(SEL.rubricGroup(portalId))];

  const answerOf = (yesEl, noEl) => {
    if (yesEl?.checked) return "yes";
    if (noEl?.checked) return "no";
    return null;
  };

  VP.splitOrTitle = (title, projectType) => {
    const parts = (title || "").split(/\s+OR\s+/);
    if (parts.length < 2) return title || "";
    const side = VP.orSideForProject ? VP.orSideForProject(projectType) : null;
    if (side === "left") return parts[0].trim();
    if (side === "right") return parts[1].trim();
    if (projectType === "trekking") return parts[0].trim();
    if (projectType === "placement") return parts[1].trim();
    return title;
  };

  VP.rubricCounts = (rubrics) => {
    let yes = 0, no = 0, pending = 0;
    rubrics.forEach((r) => {
      if (r.answer === "yes") yes += 1;
      else if (r.answer === "no") no += 1;
      else pending += 1;
    });
    return { total: rubrics.length, yes, no, pending, completed: yes + no };
  };

  VP.scanRubrics = (doc = document, projectType = "unknown") => {
    const nodes = [...doc.querySelectorAll(SEL.rubricIdNodes)];
    const rubrics = nodes.map((node, index) => {
      const portalId = (node.textContent || "").trim();
      const item = node.nextElementSibling;
      const q = item?.querySelector(SEL.rubricQuestion(portalId));
      const yesEl = item?.querySelector(SEL.yesRadio(portalId));
      const noEl = item?.querySelector(SEL.noRadio(portalId));
      const fullTitle = (q?.querySelector("b")?.textContent || q?.textContent || "").replace(/\s+/g, " ").trim();
      const numMatch = (q?.textContent || "").trim().match(/^(\d+)/);
      const number = numMatch ? Number(numMatch[1]) : index + 1;
      return {
        portalId,
        number,
        title: VP.splitOrTitle(fullTitle, projectType),
        fullTitle,
        answer: answerOf(yesEl, noEl),
        yesValue: yesEl?.value ?? "",
        noValue: noEl?.value ?? "",
        isMcq: q?.dataset?.is_mcq === "1",
      };
    });
    const counts = VP.rubricCounts(rubrics);
    const unexpected = counts.total !== SEL.expectedCount;
    return {
      rubrics,
      counts,
      expectedCount: SEL.expectedCount,
      unexpected,
      warning: unexpected
        ? `Expected ${SEL.expectedCount} rubrics but detected ${counts.total}. Please verify the portal before using bulk actions.`
        : "",
    };
  };

  VP.markRubric = (portalId, answer, doc = document) => {
    const radios = group(doc, portalId);
    if (!radios.length) return { ok: false, error: `Rubric ${portalId} not found.` };

    if (answer === "clear") {
      radios.forEach((el) => {
        if (el.checked) {
          el.checked = false;
          fire(el);
        }
      });
    } else {
      const suffix = answer === "yes" ? "o1" : "o2";
      const target = radios.find((el) => el.id.endsWith(suffix));
      if (!target) return { ok: false, error: `Radio for ${answer} not found.` };
      if (!target.checked) target.click();
      if (!target.checked) {
        radios.forEach((el) => { el.checked = el === target; });
        fire(target);
      }
    }

    const yesEl = radios.find((el) => el.id.endsWith("o1"));
    const noEl = radios.find((el) => el.id.endsWith("o2"));
    return { ok: true, portalId, answer: answerOf(yesEl, noEl) };
  };

  VP.markAllRubrics = (answer, doc = document) => {
    const ids = [...doc.querySelectorAll(SEL.rubricIdNodes)].map((n) => n.textContent.trim());
    const results = ids.map((id) => VP.markRubric(id, answer, doc));
    return { ok: results.every((r) => r.ok), results };
  };

  VP.observeRubrics = (onChange, doc = document) => {
    const root = doc.querySelector(SEL.rubricRoot) || doc.getElementById("content") || doc.body;
    if (!root) return () => {};

    const notify = () => onChange(VP.scanRubrics(doc));
    const onDom = (e) => {
      if (e.target?.matches?.(SEL.yesRadios) || e.target?.matches?.(SEL.noRadios)) notify();
    };
    root.addEventListener("change", onDom);

    let t = 0;
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(notify, 200);
    });
    mo.observe(root, { childList: true, subtree: true });

    return () => {
      root.removeEventListener("change", onDom);
      mo.disconnect();
      clearTimeout(t);
    };
  };
})();
