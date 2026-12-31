# Roadmap

This roadmap is based on the current repository state, not on planned or
promised features. Dates are intentionally omitted.

## Current baseline (verified in this repo)

- Python 3.14 is used by CI, Mypy and Ruff; the Dockerfile now matches.
- Automated checks: `ruff check .`, `mypy .`, `pytest` (15 tests), and
  `node --test .github/scripts/issue-triage.test.mjs` (10 tests).
- Triage automation updates type/priority labels, issue status labels and
  Projects v2 status when credentials are configured.
- Fixed locally: #77 (per-guild AFK), #78 (ticket staff and guild scope),
  #80 (counting save failure), #81 (DM guards), #82 (Chowkidar embed/DM),
  #83 (TTS async DB and host lock), #84 (health owner check), #86 (embed
  limits), #87 (invite URL parsing). #76 was already fixed on `main`.
- #79 was verified invalid against discord.py 2.7.1: `Context.send` accepts
  `ephemeral=True`; it is ignored for prefix messages. PR #88 is not needed.
- Open item: #85 (`?support` still replies "Coming Soon!") needs a real support
  invite or removal.
- Not verified: live project board options, because the local `gh` token
  lacks `read:project`; run `gh auth refresh -s read:project` to check them.
- Not verified: Docker build, because Docker is not installed in this
  environment.

## Near-term engineering work

1. Increase pytest coverage for tickets, counting, CodeBuddy, starboard,
   suggestions and configuration failure paths.
2. Move remaining cogs to a shared async database helper and add explicit
   schema versions/migrations.
3. Replace hardcoded channel/role IDs (for example ticket log channel and
   staff role defaults) with configuration where safe, keeping backwards
   compatibility.
4. Reduce the 150+ `ephemeral=True` calls only if a future discord.py version
   changes `Context.send`; do not change working code now.
5. Add integration-style tests with mocked Discord objects for ticket
   creation, counting message flow and TTS queue behavior.

## GSoC 2027 candidate project ideas

These are candidate scopes, not accepted projects. Mentors, timeline and
acceptance criteria must be confirmed by maintainers before any application.
Each candidate is grounded in real code and open work in this repository.

### 1. Reliability and test infrastructure for bot features

- **Problem:** Most feature cogs have no automated tests. Bugs found in #77,
  #78, #80, #81 and #82 were only found by code review.
- **Scope:** Build fake Discord/SQLite fixtures, add pytest suites for
  counting, tickets, AFK, TTS queue and rule-based helpers, and measure
  coverage in CI.
- **Deliverables:** Test helpers in `tests/`, coverage report in CI, at least
  70% coverage for changed modules, documentation for writing tests.
- **Prerequisites:** Python, pytest, basic `discord.py` knowledge.
- **Difficulty:** Medium.

### 2. Database consolidation and migration framework

- **Problem:** Tables are split between `botdata.db` and per-cog files, with
  migrations written inline in cog load hooks.
- **Scope:** Design a small async database layer with schema versions, safe
  migrations, transaction helpers and guild-scoping tests.
- **Deliverables:** Shared database module, migration tests on temporary
  databases, migration guide, removal of duplicated connection boilerplate.
- **Prerequisites:** SQLite, `aiosqlite`, async Python.
- **Difficulty:** Medium.

### 3. Operations and observability for self-hosted deployments

- **Problem:** `?health` shows loaded cogs, but there is no structured logging,
  startup validation summary or operator runbook. Docker mounts data and logs
  without documented backup/restore steps.
- **Scope:** Structured logging, safe health checks, configuration validation
  messages, backup/restore scripts and deployment documentation.
- **Deliverables:** Health/readiness helpers, logging improvements, tested
  backup/restore procedure, deployment and troubleshooting docs.
- **Prerequisites:** Python logging, Docker basics, SQLite backup behavior.
- **Difficulty:** Easy to Medium.

### 4. Triage and contributor automation hardening

- **Problem:** The triage bot now handles labels, projects and stale events,
  but live board verification and broader workflow tests are incomplete.
- **Scope:** Add mock-server tests for the Node script, validate board options
  in a dry-run report, and document maintainer override workflows.
- **Deliverables:** Node tests with mocked GitHub API, dry-run report output,
  automation docs and a verified board configuration checklist.
- **Prerequisites:** JavaScript/Node, GitHub Actions and Projects v2 basics.
- **Difficulty:** Medium.

## Documentation and community

- Keep issue and PR templates aligned with `CONTRIBUTING.md` and
  `AI_POLICY.md`.
- Add a real support server invite before changing `?support` (#85).
- Review `CODEOWNERS` team slugs when organization teams change.
