import test from "node:test";
import assert from "node:assert/strict";
import {
  BLOCKED_LABEL,
  desiredStatus,
  inferLabels,
  isBlocked,
  MANAGED_STATUS_LABELS,
  matchStatusOptions,
  parseLinkedIssueNumbers,
  STATUS,
  STATUS_LABEL_BY_STATE,
} from "./issue-triage.mjs";

test("inferLabels adds type and priority only when missing", () => {
  const inferred = inferLabels({ title: "App crashes on submit", body: "Crash after clicking submit", labels: ["bug"] }, [
    "bug",
    "Priority: High",
  ]);
  assert.deepEqual(inferred, ["Priority: High"]);
  assert.deepEqual(
    inferLabels({ title: "Typo in README", body: "Small typo", labels: ["documentation"] }, ["documentation", "Priority: Low"]),
    ["Priority: Low"],
  );
  assert.deepEqual(
    inferLabels({ title: "How do I set up the project?", body: "Need help", labels: [] }, ["question", "Priority: Low"]),
    ["question", "Priority: Low"],
  );
  assert.deepEqual(
    inferLabels({ title: "Crash on load", body: "", labels: ["bug", "Priority: Critical"] }, ["bug", "Priority: High"]),
    [],
  );
});

test("inferLabels respects issue template prefixes", () => {
  assert.deepEqual(
    inferLabels({ title: "[Bug]: prefix command crash", body: "", labels: [] }, ["bug", "Priority: High"]),
    ["bug", "Priority: High"],
  );
  assert.deepEqual(
    inferLabels({ title: "[Feature]: add export command", body: "", labels: [] }, ["Feature", "Priority: Medium"]),
    ["Feature", "Priority: Medium"],
  );
  assert.deepEqual(
    inferLabels({ title: "[Question] how do I configure this?", body: "", labels: [] }, ["question", "Priority: Low"]),
    ["question", "Priority: Low"],
  );
});

test("desiredStatus follows labels, assignment, PR and closed state", () => {
  const blank = { action: "opened", state: "open", labels: [], assignees: [] };
  assert.equal(desiredStatus(blank), STATUS.TRIAGE);
  assert.equal(desiredStatus({ ...blank, labels: ["good first issue"] }), STATUS.READY);
  assert.equal(desiredStatus({ ...blank, labels: ["Status: Open"] }), STATUS.OPEN);
  assert.equal(desiredStatus({ ...blank, labels: ["Status: Open"], assignees: [{ login: "dev" }] }), STATUS.OPEN);
  assert.equal(desiredStatus({ ...blank, assignees: [{ login: "dev" }] }), STATUS.IN_PROGRESS);
  assert.equal(desiredStatus({ ...blank, labels: ["Status: Needs review"] }), STATUS.IN_REVIEW);
  assert.equal(desiredStatus({ ...blank, labels: ["Status: Need Review"] }), STATUS.IN_REVIEW);
  assert.equal(desiredStatus({ ...blank, labels: ["Status: In Progress"] }), STATUS.IN_PROGRESS);
  assert.equal(desiredStatus({ ...blank, labels: ["Status: Blocked"] }), null);
  assert.equal(desiredStatus({ ...blank, labels: ["Status : blocked"] }), null);
  assert.equal(desiredStatus({ ...blank, state: "closed" }), STATUS.DONE);
  assert.equal(
    desiredStatus({ action: "sync", state: "open", labels: [], assignees: [], linkedPr: { state: "OPEN", draft: false } }),
    STATUS.IN_REVIEW,
  );
  assert.equal(
    desiredStatus({ action: "sync", state: "open", labels: [], assignees: [], linkedPr: { state: "OPEN", draft: true } }),
    STATUS.IN_PROGRESS,
  );
});

test("merged PR does not mark an open issue Done", () => {
  assert.equal(
    desiredStatus({ action: "sync", state: "open", labels: ["Status: Open"], assignees: [], linkedPr: { merged: true } }),
    STATUS.OPEN,
  );
  assert.equal(
    desiredStatus({ action: "sync", state: "open", labels: [], assignees: [], linkedPr: { merged: true } }),
    STATUS.TRIAGE,
  );
  assert.equal(
    desiredStatus({ action: "sync", state: "closed", labels: [], assignees: [], linkedPr: { merged: true } }),
    STATUS.DONE,
  );
});

test("multiple linked PRs: any ready PR wins over a draft PR", () => {
  const openPrs = [
    { number: 1, state: "OPEN", draft: true, merged: false },
    { number: 2, state: "OPEN", draft: false, merged: false },
  ];
  assert.equal(
    desiredStatus({ action: "sync", state: "open", labels: [], assignees: [], linkedPr: openPrs }),
    STATUS.IN_REVIEW,
  );
  assert.equal(
    desiredStatus({
      action: "sync",
      state: "open",
      labels: [],
      assignees: [],
      linkedPr: [{ number: 1, state: "OPEN", draft: true, merged: false }],
    }),
    STATUS.IN_PROGRESS,
  );
});

test("ignoreStatusLabels resets old bot status labels after a PR closes", () => {
  assert.equal(
    desiredStatus({
      action: "sync",
      state: "open",
      labels: ["Status: In Progress", "Priority: Medium"],
      assignees: [],
      ignoreStatusLabels: true,
    }),
    STATUS.OPEN,
  );
});

test("linked issue references ignore other repositories", () => {
  assert.deepEqual(parseLinkedIssueNumbers("Fixes #12, closes: #13", "TheCodeVerseHub/Eigen-Bot"), [12, 13]);
  assert.deepEqual(
    parseLinkedIssueNumbers("Closes TheCodeVerseHub/Eigen-Bot#14 and fixes other/repo#99", "TheCodeVerseHub/Eigen-Bot"),
    [14],
  );
  assert.deepEqual(parseLinkedIssueNumbers("Related to #5 and refs owner/repo#7", "TheCodeVerseHub/Eigen-Bot"), []);
  assert.deepEqual(
    parseLinkedIssueNumbers("Fixes acme/site#3", "TheCodeVerseHub/Eigen-Bot"),
    [],
  );
});

test("status labels and blocked label matching", () => {
  assert.equal(STATUS_LABEL_BY_STATE[STATUS.TRIAGE], "Status: Open");
  assert.equal(STATUS_LABEL_BY_STATE[STATUS.OPEN], "Status: Open");
  assert.equal(STATUS_LABEL_BY_STATE[STATUS.IN_PROGRESS], "Status: In Progress");
  assert.equal(STATUS_LABEL_BY_STATE[STATUS.IN_REVIEW], "Status: Need Review");
  assert.equal(STATUS_LABEL_BY_STATE[STATUS.DONE], undefined);
  assert.equal(MANAGED_STATUS_LABELS.length, 3);
  assert.equal(BLOCKED_LABEL, "Status: Blocked");
  assert.equal(isBlocked(["Status: Blocked"]), true);
  assert.equal(isBlocked(["Status : blocked"]), true);
  assert.equal(isBlocked(["Status: Open"]), false);
});

test("matchStatusOptions handles case, aliases and small typos", () => {
  const options = [
    { id: "t", name: "Triage" },
    { id: "o", name: "open" },
    { id: "p", name: "In Progres" },
    { id: "r", name: "Needs Review" },
    { id: "d", name: "DONE" },
    { id: "b", name: "blocked " },
    { id: "x", name: "Ready" },
  ];
  assert.deepEqual(matchStatusOptions(options), {
    Triage: "t",
    Open: "o",
    "In Progress": "p",
    "In review": "r",
    Done: "d",
    Blocked: "b",
    Ready: "x",
  });
});

test("matchStatusOptions maps standard board names", () => {
  assert.deepEqual(
    matchStatusOptions([
      { id: "a", name: "Triage" },
      { id: "b", name: "In Review" },
      { id: "c", name: "Done" },
    ]),
    { Triage: "a", "In review": "b", Done: "c" },
  );
  assert.deepEqual(matchStatusOptions([{ id: "a", name: "TotallyUnknown" }]), {});
});
