# Agent instructions for Eigen Bot

These rules apply to AI coding agents and automation working in this
repository.

## Before editing

- Read the relevant files and verify that a reported bug still exists in the
  current code. Old reports and issues may be out of date.
- Check for repository instructions and existing tests.
- Do not assume external services, Discord servers, tokens or project boards
  are accessible. If access fails, report the blocker and the exact fix.

## Code rules

- Keep changes small and maintainable. Avoid rewrites and speculative
  improvements.
- Preserve existing behavior, compatibility, licensing and contributor credit.
- Use `aiosqlite` in async handlers; do not block the event loop with
  synchronous database calls.
- Scope guild data by `guild_id`. Check `ctx.guild` or use `guild_only()` before
  guild-only attributes.
- Keep embed field values at or below 1024 characters and descriptions at or
  below 4096 characters.
- Follow `ruff.toml` and `mypy.ini`. Match the Python 3.14 toolchain.

## Testing and checks

Run the smallest checks that cover the change, and report actual results:

```bash
ruff check .
mypy .
pytest -q
node --test .github/scripts/issue-triage.test.mjs
```

Use temporary databases and mocks. Never use production data or real tokens.
Do not claim a check passed unless you ran it and saw it pass.

## Git and releases

- Make small, meaningful local commits when asked.
- Do not push, merge, publish releases or deploy without explicit permission.
- Never commit `.env`, tokens, keys or private data.
- Follow `AI_POLICY.md`: no unreviewed generated code, fabricated results,
  spam or sensitive information in contributions or commits.
