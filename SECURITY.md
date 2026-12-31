# Security Policy

## Reporting a vulnerability

Do not open a public issue for security problems. Use GitHub private
vulnerability reporting:

https://github.com/TheCodeVerseHub/Eigen-Bot/security/advisories/new

Include:

- The affected file or command.
- Steps to reproduce, or a proof of concept.
- The impact (for example permission bypass, data exposure or cross-server
  data access).
- Any suggested fix.

Do not include real tokens, personal data or production database contents.

## Supported versions

Security fixes are applied to the `main` branch. Older commits and forks are
not supported.

## Security expectations for contributors

- Never commit `.env`, tokens, webhook URLs, private keys or user data.
- Validate user input before using it in embeds, files, SQL or shell commands.
- Keep permission checks on privileged commands and scope guild data by
  `guild_id`.
- Do not exfiltrate user content to third-party services.
- Treat AI-generated code like any other contribution: review and test it.
  See `AI_POLICY.md`.

## Automation security

- `.github/workflows/issue-triage.yml` uses `pull_request_target` only to read
  PR metadata and update linked issues. It checks out only the default branch
  scripts, never PR code, and grants `contents: read`, `issues: write`,
  `pull-requests: read`.
- Project board tokens are stored as GitHub secrets and are not printed.
- `.github/workflows/release.yml` uses `contents: read` and publishes nothing.

## Dependency updates

Dependencies are listed in `requirements.txt`. Review and update them in small
PRs with a passing CI run. `davey` and `PyNaCl` are required by voice features.
