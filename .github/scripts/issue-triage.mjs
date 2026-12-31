import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const API_URL = process.env.GITHUB_API_URL || "https://api.github.com";
const GRAPHQL_URL = process.env.GITHUB_GRAPHQL_URL || "https://api.github.com/graphql";
const [OWNER, REPO] = (process.env.GITHUB_REPOSITORY || "").split("/");
const REST_TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
// Projects v2 is not available to the workflow GITHUB_TOKEN; use a dedicated PAT/GitHub App token.
const PROJECT_TOKEN = process.env.PROJECT_TOKEN || "";
const DRY_RUN = ["1", "true", "yes"].includes(String(process.env.DRY_RUN || "").toLowerCase()) || process.argv.includes("--dry-run");
const MAX_ATTEMPTS = 3;

export const STATUS = {
  TRIAGE: "Triage",
  OPEN: "Open",
  IN_PROGRESS: "In Progress",
  IN_REVIEW: "In review",
  READY: "Ready",
  DONE: "Done",
  BLOCKED: "Blocked",
};
const STATUS_KEYS = Object.values(STATUS);
// Board statuses that the workflow expects. Ready is optional.
const EXPECTED_PROJECT_STATUSES = [
  STATUS.TRIAGE,
  STATUS.OPEN,
  STATUS.IN_PROGRESS,
  STATUS.IN_REVIEW,
  STATUS.DONE,
  STATUS.BLOCKED,
];

const TYPE_LABELS = ["bug", "enhancement", "documentation", "question", "feature", "ui update", "ux update", "refactor", "ui"];

export const STATUS_LABEL_BY_STATE = {
  [STATUS.TRIAGE]: "Status: Open",
  [STATUS.READY]: "Status: Open",
  [STATUS.OPEN]: "Status: Open",
  [STATUS.IN_PROGRESS]: "Status: In Progress",
  [STATUS.IN_REVIEW]: "Status: Need Review",
};
export const BLOCKED_LABEL = "Status: Blocked";
export const MANAGED_STATUS_LABELS = [...new Set(Object.values(STATUS_LABEL_BY_STATE))];

const normalize = (value) =>
  String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");

const normLabel = (value) =>
  String(value ?? "").trim().toLowerCase().replace(/\s*:\s*/g, ":").replace(/[\s_-]+/g, " ");

const STATUS_ALIASES = {
  [STATUS.TRIAGE]: ["triage", "new"],
  [STATUS.OPEN]: ["open", "todo", "to do"],
  [STATUS.IN_PROGRESS]: ["in progress", "inprogress", "wip", "doing"],
  [STATUS.IN_REVIEW]: ["in review", "inreview", "review", "needs review", "need review", "reviewing"],
  [STATUS.DONE]: ["done", "closed", "complete", "completed"],
  [STATUS.BLOCKED]: ["blocked", "block", "on hold", "hold"],
  [STATUS.READY]: ["ready", "ready to work"],
};

function labelNames(issue) {
  return (issue.labels || [])
    .map((label) => (typeof label === "string" ? label : label.name))
    .filter(Boolean);
}

function labelList(labels = []) {
  return labels
    .map((label) => (typeof label === "string" ? label : label?.name))
    .filter(Boolean);
}

function editDistance(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp = Array.from({ length: rows }, () => Array(cols).fill(0));
  for (let i = 0; i < rows; i += 1) dp[i][0] = i;
  for (let j = 0; j < cols; j += 1) dp[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

// Match project board single-select options to our canonical names.
// Accepts case changes, spacing/punctuation changes, common aliases and small typos.
export function matchStatusOptions(options) {
  const map = {};
  const used = new Set();
  const entries = (options || []).filter((option) => option && option.id && option.name);

  for (const option of entries) {
    const name = normalize(option.name);
    const exact = STATUS_KEYS.find((status) =>
      STATUS_ALIASES[status].some((alias) => normalize(alias) === name),
    );
    if (exact && !used.has(exact)) {
      map[exact] = option.id;
      used.add(exact);
    }
  }

  for (const option of entries) {
    const name = normalize(option.name);
    if (Object.values(map).includes(option.id)) continue;
    let best = null;
    let bestDistance = Infinity;
    let tie = false;
    for (const status of STATUS_KEYS) {
      if (used.has(status)) continue;
      for (const alias of STATUS_ALIASES[status]) {
        const target = normalize(alias);
        const distance = editDistance(name, target);
        const limit = target.length >= 6 ? 2 : 1;
        if (distance > limit) continue;
        if (distance < bestDistance) {
          best = status;
          bestDistance = distance;
          tie = false;
        } else if (distance === bestDistance) {
          tie = true;
        }
      }
    }
    if (best && !tie && bestDistance <= 2) {
      map[best] = option.id;
      used.add(best);
    }
  }

  return map;
}

export function isBlocked(labels = []) {
  return labelList(labels).some((label) => normLabel(label) === normLabel(BLOCKED_LABEL));
}

export function inferLabels({ title = "", body = "", labels = [] }, availableLabels = null) {
  const existing = new Set(labels.map((label) => label.toLowerCase()));
  const available = availableLabels ? new Set(availableLabels.map((label) => label.toLowerCase())) : null;
  const canAdd = (label) => !existing.has(label.toLowerCase()) && (!available || available.has(label.toLowerCase()));
  const text = `${title}\n${body}`.toLowerCase();
  const toAdd = [];

  const hasType = labels.some((label) => TYPE_LABELS.includes(label.toLowerCase()));
  let inferredType = null;
  if (!hasType) {
    const prefixRules = [
      [/^\[bug(?: report)?\]/i, "bug"],
      [/^\[enhancement\]/i, "enhancement"],
      [/^\[feature(?:\s+request)?\]/i, "Feature"],
      [/^\[docs?\]/i, "documentation"],
      [/^\[question\]/i, "question"],
      [/^\[refactor\]/i, "Refactor"],
      [/^\[ui(?:\s+update)?\]/i, "UI Update"],
      [/^\[ux(?:\s+update)?\]/i, "UX Update"],
    ];
    for (const [pattern, label] of prefixRules) {
      if (pattern.test(title.trim())) {
        inferredType = label;
        break;
      }
    }
    const typeRules = [
      ["documentation", /\b(docs?|documentation|readme|contributing|guide|typo|spelling)\b/],
      ["Refactor", /\b(refactor|cleanup|clean up|restructure|tech debt|code quality)\b/],
      ["bug", /\b(bug|broken|crash|crashes|error|exception|fail|fails|failing|regression|not working|doesn't work|does not work|can't|cannot|wrong|incorrect|500|404)\b/],
      ["UI Update", /\b(ui|layout|css|style|styling|button|contrast|responsive|navbar|menu|design|visual)\b/],
      ["UX Update", /\b(ux|user experience|usability|navigation|accessibility|a11y)\b/],
      ["enhancement", /\b(feature|enhancement|add support|support for|implement|would be nice|improve|improvement|suggest)\b/],
      ["question", /\b(question|how (do|to|can)|why (does|is|do)|what (is|are)|where (is|can)|is there|can i|help|support)\b/],
    ];
    if (!inferredType) {
      for (const [label, pattern] of typeRules) {
        if (pattern.test(text)) {
          inferredType = label;
          break;
        }
      }
    }
    if (!inferredType && /\?\s*$/.test(title.trim())) inferredType = "question";
    if (inferredType && canAdd(inferredType)) {
      toAdd.push(inferredType);
      existing.add(inferredType.toLowerCase());
    }
  }

  const effectiveType = (inferredType || labels.find((label) => TYPE_LABELS.includes(label.toLowerCase())) || "").toLowerCase();
  const hasPriority = labels.some((label) => label.toLowerCase().startsWith("priority:"));
  if (!hasPriority) {
    let priority = null;
    if (/\b(security vulnerability|security issue|data loss|data corruption|exposed (secret|token|key|password)|leaked (secret|token|key|password)|auth(?:entication)? bypass|rce|remote code execution|sql injection|xss|site is down|production (is )?down|outage)\b/.test(text)) {
      priority = "Critical";
    } else if (/\b(crash|crashes|broken|blocking|blocked|regression|500|internal server error|data (loss|lost|missing)|cannot (log ?in|sign ?up|join|apply|submit|access|load)|can't (log ?in|sign ?up|join|apply|submit|access|load)|urgent|asap|severe|major)\b/.test(text)) {
      priority = "High";
    } else if (/\b(typo|spelling|grammar|minor|cosmetic|nit|nitpick|polish|readme|comment)\b/.test(text) || ["documentation", "question"].includes(effectiveType)) {
      priority = "Low";
    } else if (effectiveType) {
      priority = "Medium";
    }
    if (priority && canAdd(`Priority: ${priority}`)) {
      toAdd.push(`Priority: ${priority}`);
    }
  }

  return toAdd;
}

export function desiredStatus({
  action,
  state,
  labels = [],
  assignees = [],
  linkedPr = null,
  ignoreStatusLabels = false,
}) {
  const names = labelList(labels).map(normLabel);
  const has = (target) => names.includes(normLabel(target));

  if (String(state || "open").toUpperCase() === "CLOSED") return STATUS.DONE;
  if (isBlocked(labels)) return null;

  const prs = Array.isArray(linkedPr) ? linkedPr : linkedPr ? [linkedPr] : [];
  const openPrs = prs.filter(
    (pr) => pr && !pr.merged && String(pr.state || "open").toUpperCase() === "OPEN",
  );
  if (openPrs.length > 0) {
    if (openPrs.some((pr) => !pr.draft)) return STATUS.IN_REVIEW;
    return STATUS.IN_PROGRESS;
  }

  // Manual status labels are kept unless the caller is resetting from PR state.
  if (!ignoreStatusLabels) {
    if (has("Status: Needs review") || has("Status: Need Review")) return STATUS.IN_REVIEW;
    if (has("Status: In Progress")) return STATUS.IN_PROGRESS;
    if (has("Status: Open")) return STATUS.OPEN;
  }

  if (has("good first issue") || has("help wanted")) return STATUS.READY;
  if (assignees.length > 0) return STATUS.IN_PROGRESS;
  if (action === "opened") return STATUS.TRIAGE;

  const triaged = names.some((name) => {
    const lower = name.toLowerCase();
    return lower.startsWith("priority:") || TYPE_LABELS.includes(lower);
  });
  return triaged ? STATUS.OPEN : STATUS.TRIAGE;
}

// Keep the issue's status label in sync:
//   open / triage / ready -> Status: Open
//   draft linked PR -> Status: In Progress
//   ready-for-review linked PR -> Status: Need Review
//   closed / merged -> no status label
// Status: Blocked is manual and is never changed by the bot.
export async function syncStatusLabel(issueNumber, labels, status) {
  const names = labelList(labels);
  if (isBlocked(names)) return false;

  const desired = STATUS_LABEL_BY_STATE[status] || null;
  const present = names.filter((name) =>
    MANAGED_STATUS_LABELS.some((managed) => normLabel(managed) === normLabel(name)),
  );
  const toRemove = present.filter((name) =>
    desired && normLabel(name) === normLabel(desired) ? false : true,
  );
  for (const name of toRemove) {
    if (DRY_RUN) {
      console.log(`[dry-run] remove label "${name}" from #${issueNumber}`);
      continue;
    }
    try {
      await rest("DELETE", `/repos/${OWNER}/${REPO}/issues/${issueNumber}/labels/${encodeURIComponent(name)}`);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  if (desired && !present.some((name) => normLabel(name) === normLabel(desired))) {
    if (DRY_RUN) {
      console.log(`[dry-run] add label "${desired}" to #${issueNumber}`);
    } else {
      await rest("POST", `/repos/${OWNER}/${REPO}/issues/${issueNumber}/labels`, { labels: [desired] });
    }
  }
  return true;
}

function warnNoProjectToken() {
  console.log(
    "::warning::No GitHub App token or PROJECT_TOKEN secret is available; skipping Projects v2 update. Add APP_CLIENT_ID and APP_PRIVATE_KEY secrets for a GitHub App with Issues read/write and Organization Projects read/write.",
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(url, options) {
  let lastError;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, options);
      if ((response.status === 429 || response.status >= 500) && attempt < MAX_ATTEMPTS) {
        const header = Number(response.headers.get("retry-after"));
        const delay = Number.isFinite(header) && header > 0 ? Math.min(header * 1000, 10000) : 400 * attempt;
        await response.arrayBuffer().catch(() => {});
        await sleep(delay);
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt >= MAX_ATTEMPTS) throw error;
      await sleep(400 * attempt);
    }
  }
  throw lastError;
}

async function rest(method, path, body) {
  const response = await fetchWithRetry(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${REST_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "codeverse-triage-bot",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const message = data && typeof data === "object" ? data.message || JSON.stringify(data) : text;
    const error = new Error(`GitHub REST ${method} ${path} failed (${response.status}): ${message}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function graphqlFetch(token, query, variables = {}) {
  const response = await fetchWithRetry(GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "codeverse-triage-bot",
    },
    body: JSON.stringify({ query, variables }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`GitHub GraphQL failed (${response.status}): ${JSON.stringify(payload)}`);
  }
  if (payload.errors?.length) {
    const error = new Error(payload.errors.map((item) => item.message).join("; "));
    error.types = payload.errors.map((item) => item.type).filter(Boolean);
    if (error.types.includes("INSUFFICIENT_SCOPES")) {
      error.message = `PROJECT_TOKEN lacks Projects v2 access. Use a classic PAT with "repo" and "project" scopes (or a fine-grained token with Issues read/write and Projects read/write). (${error.message})`;
    }
    throw error;
  }
  return payload.data;
}

const projectGraphQL = (query, variables) => graphqlFetch(PROJECT_TOKEN, query, variables);

const PROJECT_FRAGMENT = `
fragment ProjectData on ProjectV2 {
  id
  number
  title
  url
  fields(first: 50) {
    nodes {
      __typename
      ... on ProjectV2SingleSelectField {
        id
        name
        options { id name }
      }
    }
  }
}`;

async function fetchOwnerProjects(login) {
  const projects = [];
  let cursor = null;
  for (let page = 0; page < 5; page += 1) {
    const data = await projectGraphQL(
      `
      query ($login: String!, $cursor: String) {
        repositoryOwner(login: $login) {
          __typename
          ... on Organization {
            projectsV2(first: 50, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes { ...ProjectData }
            }
          }
          ... on User {
            projectsV2(first: 50, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes { ...ProjectData }
            }
          }
        }
      }
      ${PROJECT_FRAGMENT}`,
      { login, cursor },
    );
    const connection = data.repositoryOwner?.projectsV2;
    if (!connection) return projects;
    projects.push(...(connection.nodes || []));
    if (!connection.pageInfo?.hasNextPage) break;
    cursor = connection.pageInfo.endCursor;
  }
  return projects;
}

async function fetchProjectByNumber(login, number) {
  const data = await projectGraphQL(
    `
    query ($login: String!, $number: Int!) {
      repositoryOwner(login: $login) {
        __typename
        ... on Organization { projectV2(number: $number) { ...ProjectData } }
        ... on User { projectV2(number: $number) { ...ProjectData } }
      }
    }
    ${PROJECT_FRAGMENT}`,
    { login, number },
  );
  return data.repositoryOwner?.projectV2 || null;
}

function withStatusField(project) {
  const fields = project.fields?.nodes || [];
  const statusField = fields.find(
    (field) => field?.__typename === "ProjectV2SingleSelectField" && normalize(field.name) === "status",
  );
  if (!statusField) return null;
  const statusOptions = matchStatusOptions(statusField.options);
  // Report options that matched via alias or typo, so maintainers can fix the board if they want.
  for (const option of statusField.options || []) {
    for (const [canonical, id] of Object.entries(statusOptions)) {
      if (id === option.id && normalize(option.name) !== normalize(canonical)) {
        console.log(`::notice::Matched project status option "${option.name}" to "${canonical}"`);
      }
    }
  }
  return {
    ...project,
    statusFieldId: statusField.id,
    statusOptions,
    matchedCount: Object.keys(statusOptions).length,
    optionNames: Object.fromEntries((statusField.options || []).map((option) => [option.id, option.name])),
  };
}

let cachedProject = null;

async function resolveProject() {
  if (cachedProject) return cachedProject;
  const numberRaw = process.env.PROJECT_NUMBER;
  const number = numberRaw ? Number(numberRaw) : null;
  if (numberRaw && (!Number.isInteger(number) || number <= 0)) {
    throw new Error(`PROJECT_NUMBER must be a positive integer, got "${numberRaw}"`);
  }
  const configuredOwners = (process.env.PROJECT_OWNER || "")
    .split(",")
    .map((owner) => owner.trim())
    .filter(Boolean);
  // Respect explicit owner configuration. Otherwise try the repo owner, then the maintainer.
  const owners = configuredOwners.length ? configuredOwners : [...new Set([OWNER, "youngcoder45"].filter(Boolean))];
  const titleFilter = (process.env.PROJECT_TITLE || "").trim().toLowerCase();
  const errors = [];
  let best = null;

  for (const login of owners) {
    let projects = [];
    try {
      projects = number ? [await fetchProjectByNumber(login, number)].filter(Boolean) : await fetchOwnerProjects(login);
    } catch (error) {
      errors.push(`${login}: ${error.message}`);
      continue;
    }
    for (const raw of projects) {
      if (titleFilter && String(raw.title || "").trim().toLowerCase() !== titleFilter) continue;
      const project = withStatusField(raw);
      if (!project || project.matchedCount === 0) continue;
      if (!best || project.matchedCount > best.matchedCount) {
        best = { ...project, owner: login };
      }
    }
  }

  if (!best) {
    const detail = errors.length ? ` Errors: ${errors.join(" | ")}` : "";
    throw new Error(
      `Could not find a Projects v2 board with a Status field that matches the configuration.${detail} Check PROJECT_OWNER / PROJECT_NUMBER / PROJECT_TITLE.`,
    );
  }
  const missing = EXPECTED_PROJECT_STATUSES.filter((status) => !best.statusOptions[status]);
  if (missing.length > 0) {
    const found = Object.values(best.optionNames || {});
    console.log(
      `::warning::Project "${best.title}" is missing expected Status option(s): ${missing.join(", ")}. Found: ${found.join(", ")}`,
    );
  }
  console.log(`Using project "${best.title}" (#${best.number}) owned by ${best.owner}`);
  cachedProject = best;
  return best;
}

async function syncIssueToProject(issueNumber, status) {
  if (!PROJECT_TOKEN) {
    warnNoProjectToken();
    return;
  }
  if (!status) return;

  const project = await resolveProject();
  const optionId = project.statusOptions[status];
  if (!optionId) {
    // Ready is optional on the board; fall back to Open when the board has no Ready option.
    const fallbackId = status === STATUS.READY ? project.statusOptions[STATUS.OPEN] : null;
    if (!fallbackId) {
      console.log(`::warning::Status "${status}" is not configured on project "${project.title}"; skipping #${issueNumber}.`);
      return;
    }
    return syncIssueToProject(issueNumber, STATUS.OPEN);
  }

  const data = await projectGraphQL(
    `
    query ($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        issue(number: $number) {
          id
          projectItems(first: 50) {
            nodes {
              id
              project { id }
              fieldValueByName(name: "Status") {
                ... on ProjectV2ItemFieldSingleSelectValue { optionId name }
              }
            }
          }
        }
      }
    }`,
    { owner: OWNER, repo: REPO, number: issueNumber },
  );
  const issue = data.repository?.issue;
  if (!issue) {
    console.log(`::warning::Issue #${issueNumber} not found; skipping project update.`);
    return;
  }

  let item = (issue.projectItems?.nodes || []).find((node) => node.project?.id === project.id);
  const currentStatus = item?.fieldValueByName;
  if (currentStatus?.optionId === optionId) {
    return;
  }
  // Preserve a manual Blocked status on the board.
  if (currentStatus?.name && normalize(currentStatus.name) === normalize(STATUS.BLOCKED)) {
    console.log(`#${issueNumber}: project status is Blocked (manual) — leaving it unchanged.`);
    return;
  }
  if (DRY_RUN) {
    console.log(`[dry-run] set project status for #${issueNumber} to "${status}"`);
    return;
  }

  if (!item) {
    const added = await projectGraphQL(
      `mutation ($projectId: ID!, $contentId: ID!) {
        addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
          item { id }
        }
      }`,
      { projectId: project.id, contentId: issue.id },
    );
    item = { id: added.addProjectV2ItemById.item.id };
  }

  await projectGraphQL(
    `mutation ($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $projectId,
        itemId: $itemId,
        fieldId: $fieldId,
        value: { singleSelectOptionId: $optionId }
      }) {
        projectV2Item { id }
      }
    }`,
    { projectId: project.id, itemId: item.id, fieldId: project.statusFieldId, optionId },
  );
  console.log(`Synced issue #${issueNumber} to "${status}"`);
}

async function applyInferredLabels(issueNumber, labels, issue) {
  const repoLabels = await rest("GET", `/repos/${OWNER}/${REPO}/labels?per_page=100`);
  const available = Array.isArray(repoLabels) ? repoLabels.map((label) => label.name) : [];
  const toAdd = inferLabels({ title: issue.title || "", body: issue.body || "", labels }, available);
  if (toAdd.length === 0) return labels;
  if (DRY_RUN) {
    console.log(`[dry-run] add labels to #${issueNumber}: ${toAdd.join(", ")}`);
    return [...labels, ...toAdd];
  }
  try {
    const updated = await rest("POST", `/repos/${OWNER}/${REPO}/issues/${issueNumber}/labels`, { labels: toAdd });
    console.log(`Applied triage labels to #${issueNumber}: ${toAdd.join(", ")}`);
    return Array.isArray(updated) ? labelNames({ labels: updated }) : [...labels, ...toAdd];
  } catch (error) {
    if (error.status === 422) {
      console.log(`::warning::Could not add labels to #${issueNumber}: ${error.message}`);
      return labels;
    }
    throw error;
  }
}

// Parse explicit closing references from PR title/body.
// Cross-repository references are ignored unless they point at this repository.
export function parseLinkedIssueNumbers(text, repoFullName = "") {
  const numbers = new Set();
  const currentRepo = String(repoFullName || `${OWNER || ""}/${REPO || ""}`).toLowerCase();
  const pattern = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s*(?:([\w.-]+)\/([\w.-]+))?#(\d+)\b/gi;
  for (const match of String(text || "").matchAll(pattern)) {
    const [, owner, repo, number] = match;
    if (owner && repo && `${owner}/${repo}`.toLowerCase() !== currentRepo) continue;
    const value = Number(number);
    if (Number.isInteger(value) && value > 0) numbers.add(value);
  }
  return [...numbers];
}

async function fetchFreshIssue(number) {
  return rest("GET", `/repos/${OWNER}/${REPO}/issues/${number}`);
}

async function getOpenLinkedPrs(issueNumber, fallback = []) {
  const fallbackOpen = fallback
    .filter((pr) => pr && pr.state !== "closed" && !pr.merged)
    .map((pr) => ({ number: pr.number, state: "OPEN", draft: Boolean(pr.draft), merged: false }));
  try {
    const data = await graphqlFetch(
      REST_TOKEN,
      `query ($owner: String!, $repo: String!, $number: Int!) {
        repository(owner: $owner, name: $repo) {
          issue(number: $number) {
            closedByPullRequestsReferences(first: 20) {
              nodes { number state isDraft merged }
            }
          }
        }
      }`,
      { owner: OWNER, repo: REPO, number: issueNumber },
    );
    const nodes = data.repository?.issue?.closedByPullRequestsReferences?.nodes || [];
    const result = nodes
      .filter((node) => node && node.state === "OPEN" && !node.merged)
      .map((node) => ({ number: node.number, state: "OPEN", draft: Boolean(node.isDraft), merged: false }));
    for (const pr of fallbackOpen) {
      if (!result.some((item) => item.number === pr.number)) result.push(pr);
    }
    return result;
  } catch (error) {
    console.log(`::warning::Could not list open linked PRs for #${issueNumber}: ${error.message}`);
    return fallbackOpen;
  }
}

async function handleIssueEvent(payload) {
  const { action, issue } = payload;
  if (!issue) return;

  let fresh;
  try {
    fresh = await fetchFreshIssue(issue.number);
  } catch (error) {
    console.log(`::warning::Could not load issue #${issue.number}: ${error.message}`);
    return;
  }

  let labels = labelNames(fresh);
  if (action === "opened") {
    labels = await applyInferredLabels(fresh.number, labels, fresh);
  }

  const openPrs = fresh.state === "open" ? await getOpenLinkedPrs(fresh.number) : [];
  const status = desiredStatus({
    action,
    state: fresh.state,
    labels,
    assignees: fresh.assignees || (fresh.assignee ? [fresh.assignee] : []),
    linkedPr: openPrs,
  });
  if (!status) {
    console.log(`#${fresh.number}: Status: Blocked is set manually — leaving status unchanged.`);
    return;
  }
  await syncStatusLabel(fresh.number, labels, status);
  await syncIssueToProject(fresh.number, status);
}

async function getLinkedIssueNumbers(pullRequest) {
  const numbers = new Set();
  try {
    const data = await graphqlFetch(
      REST_TOKEN,
      `query ($owner: String!, $repo: String!, $number: Int!) {
        repository(owner: $owner, name: $repo) {
          pullRequest(number: $number) {
            closingIssuesReferences(first: 20) { nodes { number } }
          }
        }
      }`,
      { owner: OWNER, repo: REPO, number: pullRequest.number },
    );
    for (const node of data.repository?.pullRequest?.closingIssuesReferences?.nodes || []) {
      numbers.add(node.number);
    }
  } catch (error) {
    console.log(`::warning::Could not read closing issue references for PR #${pullRequest.number}: ${error.message}`);
  }

  const text = `${pullRequest.title || ""}\n${pullRequest.body || ""}`;
  for (const number of parseLinkedIssueNumbers(text, `${OWNER}/${REPO}`)) numbers.add(number);
  return [...numbers].filter((number) => Number.isInteger(number) && number > 0);
}

async function handlePullRequestEvent(payload) {
  const { pull_request: rawPullRequest } = payload;
  if (!rawPullRequest) return;

  // Use fresh PR state so stale events cannot move a linked issue to an old status.
  let pullRequest = rawPullRequest;
  try {
    pullRequest = await rest("GET", `/repos/${OWNER}/${REPO}/pulls/${rawPullRequest.number}`);
  } catch (error) {
    console.log(`::warning::Could not refresh PR #${rawPullRequest.number}: ${error.message}`);
  }
  const isOpen = String(pullRequest.state || "open").toUpperCase() === "OPEN" && !pullRequest.merged;

  const linked = await getLinkedIssueNumbers(pullRequest);
  if (linked.length === 0) return;

  let warnedNoToken = false;
  for (const number of linked) {
    let issue;
    try {
      issue = await fetchFreshIssue(number);
    } catch (error) {
      console.log(`::warning::Could not load linked issue #${number}: ${error.message}`);
      continue;
    }
    if (issue.pull_request) continue;
    const labels = labelNames(issue);
    const closed = String(issue.state || "open").toUpperCase() === "CLOSED";

    let openPrs = [];
    if (!closed) {
      const fallback = isOpen
        ? [{ number: pullRequest.number, state: "OPEN", draft: Boolean(pullRequest.draft), merged: false }]
        : [];
      openPrs = await getOpenLinkedPrs(number, fallback);
    }
    const status = desiredStatus({
      action: "sync",
      state: closed ? "closed" : "open",
      labels,
      assignees: issue.assignees || [],
      linkedPr: openPrs,
      // The bot owns status labels while PRs are linked, so old bot-set labels do not stick.
      ignoreStatusLabels: true,
    });
    if (!status) {
      console.log(`#${number}: Status: Blocked is set manually — leaving status unchanged.`);
      continue;
    }
    await syncStatusLabel(number, labels, status);
    if (!PROJECT_TOKEN) {
      if (!warnedNoToken) {
        warnNoProjectToken();
        warnedNoToken = true;
      }
      continue;
    }
    try {
      await syncIssueToProject(number, status);
    } catch (error) {
      console.log(`::warning::Could not sync project status for #${number}: ${error.message}`);
    }
  }
}

async function handleWorkflowDispatch(payload) {
  const number = Number(payload.inputs?.issue_number);
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error("workflow_dispatch requires a positive issue_number input");
  }
  const issue = await rest("GET", `/repos/${OWNER}/${REPO}/issues/${number}`);
  const labels = labelNames(issue);
  const openPrs = issue.state === "open" ? await getOpenLinkedPrs(number) : [];
  const status = desiredStatus({
    action: "sync",
    state: issue.state,
    labels,
    assignees: issue.assignees || [],
    linkedPr: openPrs,
  });
  if (!status) {
    console.log(`#${number}: Status: Blocked is set manually — leaving status unchanged.`);
    return;
  }
  await syncStatusLabel(number, labels, status);
  await syncIssueToProject(number, status);
}

async function main() {
  if (!OWNER || !REPO) throw new Error("GITHUB_REPOSITORY must be owner/repo");
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new Error("GITHUB_EVENT_PATH is not set");
  const payload = JSON.parse(await readFile(eventPath, "utf8"));
  const eventName = process.env.GITHUB_EVENT_NAME || "";

  if (DRY_RUN) console.log("Running in dry-run mode; no labels or project fields will be changed.");

  if (eventName === "issues") await handleIssueEvent(payload);
  else if (eventName === "pull_request" || eventName === "pull_request_target") await handlePullRequestEvent(payload);
  else if (eventName === "workflow_dispatch") await handleWorkflowDispatch(payload);
  else console.log(`Ignoring event ${eventName}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  });
}
