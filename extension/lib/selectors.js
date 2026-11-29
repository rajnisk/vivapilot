/* Portal selectors — from the actual VivaFlow viva page source.
   Loaded before extract.js / rubrics.js / content.js (classic scripts). */
(() => {
  "use strict";
  const VP = (globalThis.VivaPilot = globalThis.VivaPilot || {});

  VP.SELECTORS = {
    studentHeading: "h6",
    studentHeadingText: "student details",
    nameLine: "h4.text-purple",
    emailLine: "h5.text-purple",
    detailHeading: ".stud-details-heading",
    profileImg: "img.rounded-circle",
    rubricRoot: "ol.list-group",
    rubricIdNodes: ".rubric-id",
    rubricItem: "li.list-group-item",
    rubricQuestion: (id) => `#rq-${id}`,
    yesRadio: (id) => `#r${id}o1`,
    noRadio: (id) => `#r${id}o2`,
    rubricGroup: (id) => `input[type="radio"][name="r-${id}"]`,
    yesRadios: 'input[type="radio"][id$="o1"]',
    noRadios: 'input[type="radio"][id$="o2"]',
    finalSubmit: "#final-submit",
    expectedCount: 30,
    expectedCounts: [30, 31],
  };

  VP.HOST = /(^|\.)study\.iitm\.ac\.in$|^viva-workflow-[a-z0-9-]+\.a\.run\.app$/i;
})();
