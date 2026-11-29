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

  const answerOf = (yesEl, noEl, radios = []) => {
    const selected = radios.find((el) => el.checked)
      || (yesEl?.checked ? yesEl : (noEl?.checked ? noEl : null));
    if (!selected) return null;
    const label = selected.closest(".form-check")?.querySelector("label")?.textContent?.replace(/\s+/g, " ").trim() || "";
    if (/^yes$/i.test(label)) return "yes";
    if (/^no$/i.test(label)) return "no";
    if (label) return label;
    const value = String(selected.value ?? "").trim();
    return value || null;
  };

  const optionLabel = (el) =>
    el.closest(".form-check")?.querySelector("label")?.textContent?.replace(/\s+/g, " ").trim()
    || String(el.value ?? "").trim();

  const radioOptions = (radios) => radios.map((el) => ({
    value: String(el.value ?? "").trim(),
    label: optionLabel(el),
    id: el.id,
  }));

  const findAnswerRadio = (radios, answer) => {
    if (!answer) return null;
    if (answer === "yes") {
      const yes = radios.find((el) => /^yes$/i.test(optionLabel(el)));
      if (yes) return yes;
      const scored = radios.map((el, index) => {
        const m = optionLabel(el).match(/^(\d+)\/(\d+)$/);
        return m ? { el, numerator: Number(m[1]), denominator: Number(m[2]), index } : null;
      }).filter(Boolean);
      if (scored.length) return scored.sort((a, b) => b.numerator - a.numerator)[0].el;
      return radios.find((el) => String(el.value ?? "").trim() === "1") || radios.at(-1) || null;
    }
    if (answer === "no") {
      const no = radios.find((el) => /^no$/i.test(optionLabel(el)));
      if (no) return no;
      const scored = radios.map((el) => {
        const m = optionLabel(el).match(/^(\d+)\/(\d+)$/);
        return m ? { el, numerator: Number(m[1]) } : null;
      }).filter(Boolean);
      if (scored.length) return scored.sort((a, b) => a.numerator - b.numerator)[0].el;
      return radios.find((el) => String(el.value ?? "").trim() === "0") || radios[0] || null;
    }
    return radios.find((el) =>
      optionLabel(el) === answer
      || String(el.value ?? "").trim() === String(answer)
      || el.id === answer
    ) || null;
  };

  const selectedAnswer = (radios) => {
    const selected = radios.find((el) => el.checked);
    if (!selected) return null;
    const label = optionLabel(selected);
    if (/^yes$/i.test(label)) return "yes";
    if (/^no$/i.test(label)) return "no";
    return label || String(selected.value ?? "").trim() || null;
  };

  const classifyRadios = (radios) => {
    const yes = radios.find((el) => {
      if (String(el.value ?? "").trim() === "1") return true;
      const label = el.closest(".form-check")?.querySelector("label")?.textContent || "";
      return /^yes$/i.test(label.trim());
    });
    const no = radios.find((el) => {
      if (String(el.value ?? "").trim() === "0") return true;
      const label = el.closest(".form-check")?.querySelector("label")?.textContent || "";
      return /^no$/i.test(label.trim());
    });
    return {
      yes: yes || radios.find((el) => el.id.endsWith("o2")),
      no: no || radios.find((el) => el.id.endsWith("o1")),
    };
  };

  VP.splitOrTitle = (title, projectType) => {
    const parts = (title || "").split(/\s+OR\s+/);
    if (parts.length < 2) return title || "";
    const side = VP.orSideForProject ? VP.orSideForProject(projectType) : null;
    if (side === "left") return parts[0].trim();
    if (side === "right") return parts[1].trim();
    if (projectType === "trekking") return parts[0].trim();
    if (projectType === "placement") return parts[1].trim();
    if (projectType === "exam_management") return parts[0].trim();
    return title;
  };

  VP.rubricCounts = (rubrics) => {
    let yes = 0, no = 0, partial = 0, pending = 0;
    rubrics.forEach((r) => {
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
    return { total: rubrics.length, yes, no, partial, pending, completed: yes + no + partial };
  };

  VP.scanRubrics = (doc = document, projectType = "unknown") => {
    const nodes = [...doc.querySelectorAll(SEL.rubricIdNodes)];
    const rubrics = nodes.map((node, index) => {
      const portalId = (node.textContent || "").trim();
      const item = node.nextElementSibling;
      const q = item?.querySelector(SEL.rubricQuestion(portalId));
      const radios = group(doc, portalId);
      const { yes: yesEl, no: noEl } = classifyRadios(radios);
      const fullTitle = (q?.querySelector("b")?.textContent || q?.textContent || "").replace(/\s+/g, " ").trim();
      const numMatch = (q?.textContent || "").trim().match(/^(\d+)/);
      const number = numMatch ? Number(numMatch[1]) : index + 1;
      return {
        portalId,
        number,
        title: VP.splitOrTitle(fullTitle, projectType),
        fullTitle,
        answer: selectedAnswer(radios),
        options: radioOptions(radios),
        yesValue: yesEl?.value ?? "",
        noValue: noEl?.value ?? "",
        isMcq: q?.dataset?.is_mcq === "1",
      };
    });
    const counts = VP.rubricCounts(rubrics);
    const expectedCounts = SEL.expectedCounts || [SEL.expectedCount];
    const unexpected = !expectedCounts.includes(counts.total);
    const expectedLabel = expectedCounts.join(" or ");
    return {
      rubrics,
      counts,
      expectedCount: SEL.expectedCount,
      unexpected,
      warning: unexpected
        ? `Expected ${expectedLabel} rubrics but detected ${counts.total}. Please verify the portal before using bulk actions.`
        : "",
    };
  };

  VP.markRubric = (portalId, answer, doc = document) => {
    const radios = group(doc, portalId);
    if (!radios.length) return { ok: false, error: `Rubric ${portalId} not found.` };
    const { yes: yesEl, no: noEl } = classifyRadios(radios);

    if (answer === "clear") {
      radios.forEach((el) => {
        if (el.checked) {
          el.checked = false;
          fire(el);
        }
      });
    } else {
      const target = findAnswerRadio(radios, answer);
      if (!target) return { ok: false, error: `Radio for ${answer} not found.` };
      if (!target.checked) target.click();
      if (!target.checked) {
        radios.forEach((el) => { el.checked = el === target; });
        fire(target);
      }
    }

    return { ok: true, portalId, answer: selectedAnswer(radios) };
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
