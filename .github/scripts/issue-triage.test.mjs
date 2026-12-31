import test from "node:test";
import assert from "node:assert/strict";
import { desiredStatus, inferLabels, matchStatusOptions, STATUS } from "./issue-triage.mjs";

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

test("desiredStatus follows labels, assignment, PR and closed state", () => {
  const blank = { action: "opened", state: "open", labels: ["Priority: Medium"], assignees: [] };
  assert.equal(desiredStatus(blank), STATUS.TRIAGE);
  assert.equal(desiredStatus({ ...blank, labels: ["good first issue"] }), STATUS.READY);
  assert.equal(desiredStatus({ ...blank, labels: ["Status : Open"] }), STATUS.OPEN);
  assert.equal(desiredStatus({ ...blank, assignees: [{ login: "dev" }] }), STATUS.IN_PROGRESS);
  assert.equal(
    desiredStatus({ ...blank, labels: ["Status : Open"], assignees: [{ login: "dev" }] }),
    STATUS.IN_PROGRESS,
  );
  assert.equal(desiredStatus({ ...blank, labels: ["Status : Needs review"] }), STATUS.IN_REVIEW);
  assert.equal(desiredStatus({ ...blank, labels: ["Status : Blocked"] }), null);
  assert.equal(desiredStatus({ ...blank, state: "closed" }), STATUS.DONE);
  assert.equal(
    desiredStatus({ action: "sync", state: "open", labels: [], assignees: [], linkedPr: { state: "OPEN", draft: false } }),
    STATUS.IN_REVIEW,
  );
  assert.equal(
    desiredStatus({ action: "sync", state: "open", labels: [], assignees: [], linkedPr: { state: "OPEN", draft: true } }),
    STATUS.IN_PROGRESS,
  );
  assert.equal(
    desiredStatus({ action: "sync", state: "open", labels: [], assignees: [], linkedPr: { merged: true } }),
    STATUS.DONE,
  );
});

test("matchStatusOptions maps board statuses case-insensitively", () => {
  assert.deepEqual(
    matchStatusOptions([
      { id: "a", name: "Triage" },
      { id: "b", name: "In Review" },
      { id: "c", name: "Done" },
    ]),
    { Triage: "a", "In review": "b", Done: "c" },
  );
});
