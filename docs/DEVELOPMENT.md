# Development Guide

## Requirements

- Python 3.14+
- Node.js 20+ (only for triage automation tests)
- FFmpeg (for TTS)
- Git

## Local setup

```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt pytest-cov ruff mypy
cp .env.example .env
```

Set a real `DISCORD_TOKEN` in `.env`. The configuration validator rejects
placeholder tokens such as `demo_token`.

## Testing

```bash
ruff check .
mypy .
pytest -q
pytest --cov=. --cov-report=term-missing
node --test .github/scripts/issue-triage.test.mjs
```

Tests use temporary SQLite files and fake Discord objects. They must not need
a Discord token, network access or production data. CI sets a dummy
`DISCORD_TOKEN` only so configuration imports do not fail.

## Configuration

Settings are defined in `utils/config.py` using Pydantic Settings:

| Variable | Purpose |
| --- | --- |
| `DISCORD_TOKEN` | Required bot token. |
| `OWNER_ID` | Discord user ID allowed to run `?health` and owner commands. |
| `GUILD_IDS` | Comma-separated or JSON list of guild IDs for fast slash sync. |
| `GUILD_ID` | Legacy single guild ID. |
| `LOG_LEVEL` | Python logging level (default `INFO`). |
| `TTS_VOICE` | Edge TTS voice name. |
| `TTS_VC_LEAVE_TIMEOUT` | Seconds before the TTS worker leaves voice (default 240). |
| `QUESTION_CHANNEL_ID` | Optional CodeBuddy channel ID. |
| `TOPGG_TOKEN`, `TOPGG_WEBHOOK_SECRET`, `REDIS_URL` | Optional integrations. |

See `.env.example` for the template. Never commit `.env`.

## Database architecture

- `utils/database.py` defines `data/botdata.db` and creates the `data/`
  directory. A legacy root `botdata.db` is copied on first use.
- `utils/codebuddy_database.py` uses the same file (`DB_PATH`) and creates
  CodeBuddy, daily quest, counting and related tables with lightweight column
  migrations.
- Some cogs (for example `cogs/afk.py`) use their own `data/*.db` files and
  run migrations in their load hooks.
- `*.db`, `*.db-wal` and `*.db-shm` are ignored by git. The Docker volume
  maps `./data` to `/app/data`.

When adding a table or column, write a migration that is safe for existing
databases and add a test that opens an old schema and loads the cog helper.

## Deployment

### Docker Compose

```bash
cp .env.example .env  # edit DISCORD_TOKEN
docker compose up -d --build
docker compose logs -f
```

`docker-compose.yml` mounts `./data` and `./logs` and restarts unless stopped.
The image uses `python:3.14-slim` with FFmpeg installed and runs as a non-root
user.

### Releases

Push a `vX.Y.Z` tag or run the `Release checks` workflow manually. It runs
tests and `docker build` without publishing. Publishing and deployment are
manual maintainer steps.

## Troubleshooting

- **`DISCORD_TOKEN is set to a placeholder value`**: set a real token in
  `.env`.
- **Slash commands missing**: check `GUILD_IDS` and bot permissions, then
  restart or run the sync command as an administrator.
- **TTS fails with 403**: ensure `edge-tts>=7.4.2` is installed; the cog retries
  on an alternate host under a lock.
- **Counting channel not saved**: check file permissions on `data/` and that
  no other process holds a long write lock.
- **Tickets invisible to staff**: ensure the support/report/partner role is
  set and the bot can manage threads; the bot adds role members to private
  threads.
- **Health command returns nothing**: only `OWNER_ID` can run `?health`; it is
  denied when `OWNER_ID` is unset.
- **Triage bot skips the project board**: add `APP_CLIENT_ID` and
  `APP_PRIVATE_KEY` (or `PROJECT_TOKEN`) secrets; see `docs/AUTOMATION.md`.
