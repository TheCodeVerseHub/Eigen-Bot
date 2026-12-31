# Automation: issue triage and project board

The triage workflow is `.github/workflows/issue-triage.yml` and the script is
`.github/scripts/issue-triage.mjs`. Tests live in
`.github/scripts/issue-triage.test.mjs`.

## Issue labels

On a new issue the script adds a type label and a `Priority:` label when they
are missing. It only adds labels that exist in the repository. It reads the
issue title and body (including template prefixes like `[Bug]:` and
`[Feature]:`). Existing labels are never overwritten.

Status labels on the issue itself:

| Event | Label change |
| --- | --- |
| Issue opened | Add `Status: Open` |
| Draft PR linked to the issue | Add `Status: In Progress`, remove other status labels |
| Ready-for-review PR linked (not draft) | Add `Status: Need Review`, remove other status labels |
| PR closed or merged, no other open PR | Reset status label (based on assignment/open state) |
| Issue closed | Remove managed status labels |
| `Status: Blocked` is present | Do not change anything |

`Status: Blocked` is manual. An organization member adds it by hand. The bot
never adds, removes or overrides it.

## Project board statuses

The board Status field is matched case-insensitively, with aliases and small
typo tolerance (`In Progress`, `In review`/`In Review`/`Needs Review`, `Done`,
`Blocked`, `Ready`, `Triage`, `Open`). The expected options are:

`Triage` -> `Open` -> `In Progress` -> `In review` -> `Done`, plus `Blocked`
(manual). `Ready` is optional; when missing, the bot falls back to `Open`.

The workflow logs a warning if an expected option is missing. It also skips
updates when the current board status is already `Blocked` (manual override),
and skips no-op writes.

## Configuration

Repository variable:

- `PROJECT_NUMBER` = `7` (already configured).

Optional repository variables: `PROJECT_OWNER`, `PROJECT_TITLE`. Explicit
values are respected; when `PROJECT_OWNER` is set, other owners are not
searched. When `PROJECT_TITLE` is set, only that board is used.

Secrets for Projects v2 sync (the workflow token cannot write projects):

- `APP_CLIENT_ID` and `APP_PRIVATE_KEY` for a GitHub App with Issues write,
  Pull requests read and Organization Projects write, or
- `PROJECT_TOKEN` as a fallback token with the same access.

Without these secrets the workflow still updates labels and prints a warning.

## Behavior details

- Fresh state is fetched before writing, so stale webhook events cannot
  overwrite newer issue/PR state.
- Linked issue discovery reads `closingIssuesReferences` and the PR title/body.
  Cross-repository references are ignored.
- Multiple linked PRs are evaluated together: any open ready PR means
  `In review`; only draft PRs mean `In Progress`.
- An open issue is never moved to `Done` just because a PR was merged. `Done`
  requires the issue to be closed.
- Network errors and HTTP 429/5xx responses are retried up to 3 times with a
  short backoff.
- `workflow_dispatch` accepts `issue_number` and `dry_run`. With `dry_run`
  true, the script logs planned changes and makes no label or board changes.

## Run locally

```bash
node --test .github/scripts/issue-triage.test.mjs
DRY_RUN=true GITHUB_REPOSITORY=TheCodeVerseHub/Eigen-Bot \
  GITHUB_EVENT_NAME=workflow_dispatch \
  GITHUB_EVENT_PATH=event.json node .github/scripts/issue-triage.mjs
```
