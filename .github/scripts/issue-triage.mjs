import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const API_URL = process.env.GITHUB_API_URL || "https://api.github.com";
const GRAPHQL_URL = process.env.GITHUB_GRAPHQL_URL || "https://api.github.com/graphql";
const [OWNER, REPO] = (process.env.GITHUB_REPOSITORY || "").split("/");
const REST_TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
// Projects v2 is not available to the workflow GITHUB_TOKEN; use a dedicated PAT/GitHub App token.
const PROJECT_TOKEN = process.env.PROJECT_TOKEN || "";

export const STATUS = {
  TRIAGE: "Triage",
  OPEN: "Open",
  IN_PROGRESS: "In Progress",
  IN_REVIEW: "In review",
  READY: "Ready",
  DONE: "Done",
};
const STATUS_KEYS = Object.values(STATUS);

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

function labelNames(issue) {
  return (issue.labels || [])
    .map((label) => (typeof label === "string" ? label : label.name))
    .filter(Boolean);
}

const normLabel = (value) =>
  String(value ?? "").trim().toLowerCase().replace(/\s*:\s*/g, ":").replace(/[\s_-]+/g, " ");

export function isBlocked(labels = []) {
  return labels.some((label) => normLabel(typeof label === "string" ? label : label.name) === normLabel(BLOCKED_LABEL));
}

export function matchStatusOptions(options) {
  const map = {};
  for (const option of options || []) {
    const canonical = STATUS_KEYS.find((status) => normalize(status) === normalize(option.name));
    if (canonical) map[canonical] = option.id;
  }
  return map;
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
    const typeRules = [
      ["documentation", /\b(docs?|documentation|readme|contributing|guide|typo|spelling)\b/],
      ["Refactor", /\b(refactor|cleanup|clean up|restructure|tech debt|code quality)\b/],
      ["bug", /\b(bug|broken|crash|crashes|error|exception|fail|fails|failing|regression|not working|doesn't work|does not work|can't|cannot|wrong|incorrect|500|404)\b/],
      ["UI Update", /\b(ui|layout|css|style|styling|button|contrast|responsive|navbar|menu|design|visual)\b/],
      ["UX Update", /\b(ux|user experience|usability|navigation|accessibility|a11y)\b/],
      ["enhancement", /\b(feature|enhancement|add support|support for|implement|would be nice|improve|improvement|suggest)\b/],
      ["question", /\b(question|how (do|to|can)|why (does|is|do)|what (is|are)|where (is|can)|is there|can i|help|support)\b/],
    ];
    for (const [label, pattern] of typeRules) {
      if (pattern.test(text)) {
        inferredType = label;
        break;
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

export function desiredStatus({ action, state, labels = [], assignees = [], linkedPr = null }) {
  const normalizeLabel = (value) =>
    String(value ?? "").trim().toLowerCase().replace(/\s*:\s*/g, ":").replace(/[\s_-]+/g, " ");
  const names = labels
    .map((label) => (typeof label === "string" ? label : label.name))
    .filter(Boolean)
    .map(normalizeLabel);
  const has = (target) => names.includes(normalizeLabel(target));

  if (String(state || "open").toUpperCase() === "CLOSED") return STATUS.DONE;

  if (linkedPr) {
    if (linkedPr.merged) return STATUS.DONE;
    if (String(linkedPr.state || "open").toUpperCase() === "OPEN") {
      return linkedPr.draft ? STATUS.IN_PROGRESS : STATUS.IN_REVIEW;
    }
  }

  if (has("Status: Needs review") || has("Status: Need Review")) return STATUS.IN_REVIEW;
  if (has("Status: In Progress")) return STATUS.IN_PROGRESS;
  if (has("Status: Blocked")) return null;
  if (assignees.length > 0) return STATUS.IN_PROGRESS;
  if (has("Status: Open")) return STATUS.OPEN;
  if (has("good first issue") || has("help wanted")) return STATUS.READY;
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
  const names = labels.map((label) => (typeof label === "string" ? label : label.name)).filter(Boolean);
  if (isBlocked(names)) return;

  const desired = STATUS_LABEL_BY_STATE[status] || null;
  const present = names.filter((name) =>
    MANAGED_STATUS_LABELS.some((managed) => normLabel(managed) === normLabel(name)),
  );
  const toRemove = present.filter((name) => desired && normLabel(name) === normLabel(desired) ? false : true);
  for (const name of toRemove) {
    await rest("DELETE", `/repos/${OWNER}/${REPO}/issues/${issueNumber}/labels/${encodeURIComponent(name)}`);
  }
  if (desired && !present.some((name) => normLabel(name) === normLabel(desired))) {
    await rest("POST", `/repos/${OWNER}/${REPO}/issues/${issueNumber}/labels`, { labels: [desired] });
  }
}

function warnNoProjectToken() {
  console.log(
    "::warning::No GitHub App token or PROJECT_TOKEN secret is available; skipping Projects v2 update. Add APP_CLIENT_ID and APP_PRIVATE_KEY secrets for a GitHub App with Issues read/write and Organization Projects read/write.",
  );
}

async function rest(method, path, body) {
  const response = await fetch(`${API_URL}${path}`, {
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
    throw new Error(`GitHub REST ${method} ${path} failed (${response.status}): ${message}`);
  }
  return data;
}

async function graphqlFetch(token, query, variables = {}) {
  const response = await fetch(GRAPHQL_URL, {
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
  return {
    ...project,
    statusFieldId: statusField.id,
    statusOptions,
    matchedCount: Object.keys(statusOptions).length,
  };
}

let cachedProject = null;

async function resolveProject() {
  if (cachedProject) return cachedProject;
  const number = process.env.PROJECT_NUMBER ? Number(process.env.PROJECT_NUMBER) : null;
  const configuredOwners = (process.env.PROJECT_OWNER || "")
    .split(",")
    .map((owner) => owner.trim())
    .filter(Boolean);
  // Default to the repo owner, falling back to the maintainer's personal projects.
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
      if (titleFilter && String(raw.title || "").toLowerCase() !== titleFilter) continue;
      const project = withStatusField(raw);
      if (!project || project.matchedCount === 0) continue;
      if (!best || project.matchedCount > best.matchedCount) {
        best = { ...project, owner: login };
      }
    }
  }

  if (!best) {
    throw new Error(
      `Could not find a Projects v2 board with a Status field.${errors.length ? ` Errors: ${errors.join(" | ")}` : ""} Set PROJECT_OWNER / PROJECT_NUMBER repository variables if needed.`,
    );
  }
  if (best.matchedCount < STATUS_KEYS.length) {
    const found = Object.keys(best.statusOptions);
    console.log(`::warning::Project "${best.title}" has only ${best.matchedCount}/${STATUS_KEYS.length} expected Status options: ${found.join(", ")}`);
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
    console.log(`::warning::Status "${status}" is not configured on project "${project.title}"; skipping #${issueNumber}.`);
    return;
  }

  const data = await projectGraphQL(
    `
    query ($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        issue(number: $number) {
          id
          projectItems(first: 50) {
            nodes { id project { id } }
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

async function handleIssueEvent(payload) {
  const { action, issue } = payload;
  if (!issue) return;

  let labels = labelNames(issue);
  if (action === "opened") {
    const repoLabels = await rest("GET", `/repos/${OWNER}/${REPO}/labels?per_page=100`);
    const available = Array.isArray(repoLabels) ? repoLabels.map((label) => label.name) : [];
    const toAdd = inferLabels(
      { title: issue.title || "", body: issue.body || "", labels },
      available,
    );
    if (toAdd.length > 0) {
      const updated = await rest("POST", `/repos/${OWNER}/${REPO}/issues/${issue.number}/labels`, {
        labels: toAdd,
      });
      labels = Array.isArray(updated) ? labelNames({ labels: updated }) : [...labels, ...toAdd];
      console.log(`Applied triage labels to #${issue.number}: ${toAdd.join(", ")}`);
    }
  }

  const status = desiredStatus({
    action,
    state: issue.state,
    labels,
    assignees: issue.assignees || (issue.assignee ? [issue.assignee] : []),
  });
  if (!status) {
    console.log(`#${issue.number}: Status: Blocked is set manually — leaving status unchanged.`);
    return;
  }
  await syncStatusLabel(issue.number, labels, status);
  await syncIssueToProject(issue.number, status);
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
  const pattern = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s*(?:[\w.-]+\/[\w.-]+)?#(\d+)\b/gi;
  for (const match of text.matchAll(pattern)) numbers.add(Number(match[1]));
  return [...numbers].filter((number) => Number.isInteger(number) && number > 0);
}

async function handlePullRequestEvent(payload) {
  const { action, pull_request: pullRequest } = payload;
  if (!pullRequest) return;

  const linked = await getLinkedIssueNumbers(pullRequest);
  if (linked.length === 0) return;

  let warnedNoToken = false;
  for (const number of linked) {
    let issue;
    try {
      issue = await rest("GET", `/repos/${OWNER}/${REPO}/issues/${number}`);
    } catch (error) {
      console.log(`::warning::Could not load linked issue #${number}: ${error.message}`);
      continue;
    }
    if (issue.pull_request) continue;
    const labels = labelNames(issue);
    const closed = issue.state === "closed";

    // Draft PR -> In Progress. Ready-for-review PR -> Need Review. Merged -> no label.
    let labelStatus;
    if (action === "closed") {
      labelStatus = pullRequest.merged || closed ? STATUS.DONE : STATUS.OPEN;
    } else {
      labelStatus = closed ? STATUS.DONE : pullRequest.draft ? STATUS.IN_PROGRESS : STATUS.IN_REVIEW;
    }
    await syncStatusLabel(number, labels, labelStatus);

    if (!PROJECT_TOKEN) {
      if (!warnedNoToken) {
        warnNoProjectToken();
        warnedNoToken = true;
      }
      continue;
    }

    let status;
    if (action === "closed") {
      status = pullRequest.merged
        ? STATUS.DONE
        : desiredStatus({
            action: "sync",
            state: issue.state,
            labels,
            assignees: issue.assignees || [],
          });
    } else if (action === "converted_to_draft") {
      status = closed ? STATUS.DONE : STATUS.IN_PROGRESS;
    } else if (action === "opened" || action === "reopened" || action === "ready_for_review") {
      status = closed ? STATUS.DONE : pullRequest.draft ? STATUS.IN_PROGRESS : STATUS.IN_REVIEW;
    } else {
      status = desiredStatus({
        action: "sync",
        state: issue.state,
        labels,
        assignees: issue.assignees || [],
        linkedPr: { state: "OPEN", draft: pullRequest.draft, merged: false },
      });
    }
    if (status) await syncIssueToProject(number, status);
  }
}

async function handleWorkflowDispatch(payload) {
  const number = Number(payload.inputs?.issue_number);
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error("workflow_dispatch requires a positive issue_number input");
  }
  const issue = await rest("GET", `/repos/${OWNER}/${REPO}/issues/${number}`);
  const labels = labelNames(issue);
  const status = desiredStatus({
    action: "sync",
    state: issue.state,
    labels,
    assignees: issue.assignees || [],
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
