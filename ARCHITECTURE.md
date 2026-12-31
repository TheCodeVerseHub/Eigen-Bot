# Architecture

Eigen Bot is a Python 3.14 Discord bot built on `discord.py` 2.x. It supports
both prefix (`?`) and slash (`/`) commands. Feature code lives in cogs.

## Runtime entry point

- `bot.py` defines `Fun2OoshBot` (`commands.Bot`) and `main()`.
- `utils/config.py` loads settings with Pydantic Settings from environment
  variables and an optional `.env` file. Placeholder tokens are rejected.
- `setup_hook()` initializes the database and loads cogs:
  - Required cogs: `cogs.misc`, `cogs.admin`, `cogs.tickets`.
  - Feature cogs: tags, fun, starboard, help, community, utility_extra, afk,
    birthday, bump_leaderboard, suggestions, codebuddy_quiz,
    codebuddy_leaderboard, codebuddy_help, counting, tod, daily_quests,
    staff_applications, tts, chowkidar, staff_guide.
- Slash commands are synced per guild when `GUILD_IDS` (or legacy `GUILD_ID`)
  is set, otherwise globally.
- Command errors are handled in `on_command_error` and

  `on_app_command_error`. The owner-only `?health` command requires `OWNER_ID`.

## Data layer

- SQLite is used through `aiosqlite` for async access. Helpers live in
  `utils/database.py` (`data/botdata.db`) and `utils/codebuddy_database.py`
  (same database file, CodeBuddy and counting tables).
- Some cogs keep their own database file under `data/` (for example
  `data/afk.db`). `*.db` files are ignored by git; the Docker volume mounts
  `./data` to `/app/data`.
- Tables are created and migrated in each cog's load hook. Migrations are
  written to be safe for existing deployments (for example the AFK per-guild
  primary key and tickets `guild_id` column).
- Data that belongs to a server is scoped by `guild_id` (AFK, counting,
  tickets, tags, starboard). Tests cover the AFK guild isolation and legacy
  migration.

## Feature modules

- `cogs/counting.py`: counting game and safe arithmetic parser. Settings are
  stored in `counting_config`; stats in `counting_stats`.
- `cogs/tickets.py`: private ticket threads, persistent panel views and
  per-guild role/log settings. Staff role members are added to private
  threads because Discord does not allow adding a role to a private thread.
- `cogs/misc.py`: resources, bug reports, feature requests, feedback and
  utility commands. User text is truncated to Discord embed limits.
- `cogs/tts.py`: per-guild TTS queues using `edge-tts`. TTS names are stored
  in `tts_logins` with async SQLite calls; the alternate-host retry uses a
  lock because `edge_tts` keeps its WebSocket URL in a module global.
- `cogs/afk.py`: AFK state per `(user_id, guild_id)` with auto-return and
  mention replies.
- `cogs/chowkidar.py`: staff tracking and watch logs. Embed fields are
  truncated to 1024 characters.
- `cogs/utility_extra.py`: utility commands including invite parsing for
  `discord.gg` and `discord.com/invite` URLs.

## Automation

- `.github/workflows/ci.yml`: Ruff, Mypy, pytest with coverage, and Node tests
  for the triage script.
- `.github/workflows/issue-triage.yml`: labels new issues, keeps status labels
  in sync and optionally updates a Projects v2 board. See
  `docs/AUTOMATION.md`.
- `.github/workflows/release.yml`: runs checks and builds Docker for tags but
  does not publish or deploy.

## Design constraints

- Do not block the async event loop with synchronous database calls in new
  code.
- Scope user state by guild where the feature is server-specific.
- Check for `ctx.guild` before using guild-only attributes, or use
  `@commands.guild_only()`.
- Keep Discord embed fields at or below 1024 characters and embed
  descriptions at or below 4096 characters.
- Never commit tokens or `.env` files.
