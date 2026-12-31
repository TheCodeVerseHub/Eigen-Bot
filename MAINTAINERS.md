# Maintainers

## Ownership

`CODEOWNERS` lists the current review groups. Verify team slugs in the
organization before assuming access:

- `@TheCodeVerseHub/eigen-maintainers` — repository administration and
  releases.
- `@TheCodeVerseHub/eigen-contributors` — feature code under `cogs/`.
- `@TheCodeVerseHub/documentation` — documentation under `docs/`.
- `@TheCodeVerseHub/security` — security reports (verify this team exists in
  the organization; update `CODEOWNERS` if it is renamed).

## Maintainer responsibilities

- Triage new issues: check type and priority labels. The automation adds them
  when missing; correct mistakes by hand.
- Manage the project board Status field: `Triage`, `Open`, `In Progress`,
  `In review`, `Done` and `Blocked`.
- `Status: Blocked` is manual. Add the `Status: Blocked` label when work is
  blocked. The bot will not change labels or board status while it is present.
- Review PRs for correctness, tests and security. Do not merge unreviewed
  AI-generated code.
- Keep `SECURITY.md` and `AI_POLICY.md` up to date.
- Do not push directly to `main` for feature changes; use PRs with CI passing.

## Issue board automation

See `docs/AUTOMATION.md`. Repository variable `PROJECT_NUMBER=7` is configured.
Projects v2 sync needs `APP_CLIENT_ID` + `APP_PRIVATE_KEY` secrets (or
`PROJECT_TOKEN`). To verify board option names, a maintainer can run:

```bash
gh auth refresh -s read:project
gh project field-list 7 --owner TheCodeVerseHub --format json
```

## Release process

1. Ensure `main` is green in CI.
2. Update `CHANGELOG.md`.
3. Create a tag `vX.Y.Z` and push it. The `Release checks` workflow runs Ruff,
   Mypy, pytest, Node tests and a Docker build, and publishes nothing.
4. A maintainer reviews the results and publishes the release manually.
   Do not publish or deploy without explicit approval.

## Adding a maintainer

Ask an organization owner to update the relevant team and `CODEOWNERS`. Update
`MAINTAINERS.md` in the same PR.
