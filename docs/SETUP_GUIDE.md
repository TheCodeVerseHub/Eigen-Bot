# Advanced Setup & Technical Architecture

## Requirements

- Python 3.14+ and FFmpeg (FFmpeg is required for TTS)
- A Discord bot token with the intents used by `bot.py`: server members,
  message content, presences and voice states
- Optional: Docker and Docker Compose

## Local run

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env and set DISCORD_TOKEN (and OWNER_ID for owner commands)
python bot.py
```

Placeholder tokens such as `demo_token` are rejected on startup.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DISCORD_TOKEN` | Yes | Bot token. |
| `OWNER_ID` | No | Discord user ID allowed to run owner-only commands (`?health`). |
| `GUILD_IDS` | No | Comma-separated or JSON list of guild IDs for fast slash sync. |
| `GUILD_ID` | No | Legacy single guild ID. |
| `LOG_LEVEL` | No | Logging level (default `INFO`). |
| `TTS_VOICE` | No | Edge TTS voice name. |
| `TTS_VC_LEAVE_TIMEOUT` | No | Idle seconds before leaving voice (default 240). |
| `QUESTION_CHANNEL_ID` | No | CodeBuddy question channel. |
| `TOPGG_TOKEN`, `TOPGG_WEBHOOK_SECRET`, `REDIS_URL` | No | Optional integrations. |

## Docker deployment

`docker-compose.yml` builds the local `Dockerfile` and runs the service named
`fun2oosh` (the historical bot name). The image uses Python 3.14 and includes
FFmpeg.

```bash
cp .env.example .env  # fill in DISCORD_TOKEN
docker compose up -d --build
docker compose logs -f
```

Data and logs are mounted from `./data` and `./logs`. The container runs as a
non-root user.

## Database management

Eigen Bot uses SQLite through `aiosqlite`.

- `data/botdata.db`: main storage for tickets, CodeBuddy, counting, tags,
  starboard and other cogs that share the database path.
- `data/afk.db`: AFK state, keyed by `(user_id, guild_id)`.
- Other `data/*.db` files may exist for individual cogs.

Tables and lightweight migrations are created when cogs load. Back up the
whole `data/` directory while the bot is stopped. Do not copy only the `.db`
file if WAL files (`*.db-wal`, `*.db-shm`) exist.

## Automation

See `docs/AUTOMATION.md` for issue triage labels, project board statuses,
secrets (`APP_CLIENT_ID`, `APP_PRIVATE_KEY`, `PROJECT_NUMBER`) and dry-run mode.
See `docs/DEVELOPMENT.md` for testing and troubleshooting.

[Back to README](../README.md)
