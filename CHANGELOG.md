# Changelog

All notable changes to Eigen Bot are recorded here. The project follows
[Keep a Changelog](https://keepachangelog.com/) style. Older entries are in
the historical `CHANGELOG` file.

## [Unreleased]

### Fixed

- AFK state is now stored per `(user_id, guild_id)` with a migration from the
  legacy global table (#77).
- Ticket threads add staff role members to private threads; open-ticket checks
  and ticket records are scoped by guild (#78).
- Counting channel setup reports an error when the database write fails after
  retries, instead of updating the cache and claiming success (#80).
- Counting leaderboards (`?mcl`, `?mrl`, `?scs`) reject direct messages cleanly
  (#81).
- Chowkidar message edit logs truncate fields to 1024 characters and the staff
  check no longer crashes in DMs (#82).
- TTS uses async SQLite calls and serializes the `edge-tts` alternate-host
  retry so guilds cannot race on a shared global URL (#83).
- `?health` is owner-only even when `OWNER_ID` is unset (#84).
- Bug report, feature request and feedback embeds truncate user text to avoid
  Discord field limit errors (#86).
- `?inviteinfo` extracts invite codes from any `discord.gg` or
  `discord.com/invite` URL (#87).
- Verified #79 against discord.py 2.7.1: `Context.send` accepts
  `ephemeral=True`, so no ephemeral handling change was needed.

### Added

- Issue triage automation: type/priority suggestions, status labels
  (`Status: Open`, `Status: In Progress`, `Status: Need Review`, manual
  `Status: Blocked`), Projects v2 sync, fresh-state reads, multi-PR handling,
  cross-repo reference filtering, retries, idempotent writes and dry-run mode.
- Tests for configuration, AFK guild isolation and migration, counting parser,
  ticket staff helper, embed helpers, invite parsing and triage automation.
- CI now runs Node triage tests, Ruff, Mypy and pytest with coverage.
- Release check workflow (builds and tests, publishes nothing).
- Architecture, roadmap, development, automation, security, maintainer, agent
  and AI policy documentation; PR template.

### Changed

- Dockerfile uses Python 3.14 and installs FFmpeg for TTS; README aligned to
  Python 3.14 and correct repository URLs.
- Ruff ignores `S101`/`S106` in tests (asserts and dummy CI token).
- Test workflow runs without requiring real Discord or database services.

### Open

- #85: `?support` still replies "Coming Soon!" until a real invite link is
  available.
- Live project board option names still need verification with a token that
  has `read:project`.
- Docker build was not run locally (Docker is unavailable in this
  environment).
