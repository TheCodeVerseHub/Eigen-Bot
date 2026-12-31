# AI Contribution Policy

Eigen Bot welcomes AI-assisted development when a human contributor reviews,
tests and takes responsibility for the result. This policy applies to all
contributions, including code, tests, documentation and issues.

## Allowed

- Using AI tools to draft code, tests, docs, refactors or issue descriptions.
- AI-assisted analysis to find bugs, after the contributor verifies each
  finding against the current code.
- Using AI to improve wording, comments or documentation.

## Required

- A human contributor must review every line they submit and understand it.
- Run the relevant checks (`ruff`, `mypy`, `pytest`, and Node triage tests for
  automation changes). Report real results.
- Keep AI-generated changes small, focused and consistent with the repository
  style.
- Follow `SECURITY.md` and `AGENTS.md`.
- Disclose substantial AI assistance in the pull request description when
  asked by a maintainer.

## Prohibited

- Unreviewed or untested AI-generated code.
- Spam contributions, mass automated PRs, or low-effort changes that only
  rename comments or reformat files.
- Fabricated test results, logs, screenshots, benchmarks or bug reports.
- Exposing secrets, tokens, personal data or private conversations to AI
  tools or in commits, issues or PRs.
- Using AI tools to write abusive, misleading or plagiarized content.
- AI-generated security reports without a verified reproduction.

## Enforcement

Maintainers may close or revert contributions that violate this policy.
Repeated violations may lead to removal from the contributor community.

## Organization policies

If CodeVerse Hub publishes a stricter organization-wide AI policy, that policy
takes precedence over this file. Report violations to the maintainers
privately.
