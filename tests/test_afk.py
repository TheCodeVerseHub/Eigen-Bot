"""AFK storage tests: verify per-guild isolation and legacy migration."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import aiosqlite

from cogs.afk import AFKSystem


async def _make_afk(path: Path) -> AFKSystem:
    afk = AFKSystem(bot=None)  # type: ignore[arg-type]
    afk.database_path = path
    await afk.init_database()
    await afk.load_afk_cache()
    return afk


def _info(afk: AFKSystem, user_id: int, guild_id: int) -> dict:
    info = afk.get_afk_info(user_id, guild_id)
    assert info is not None
    return info


def test_afk_is_isolated_per_guild(tmp_path: Path) -> None:
    async def run() -> None:
        afk = await _make_afk(tmp_path / "afk.db")

        await afk.set_afk(user_id=10, guild_id=1, reason="lunch")
        await afk.set_afk(user_id=10, guild_id=2, reason="meeting")

        assert afk.is_afk(10, 1)
        assert afk.is_afk(10, 2)
        assert _info(afk, 10, 1)["reason"] == "lunch"
        assert _info(afk, 10, 2)["reason"] == "meeting"

        await afk.remove_afk(10, 1)
        assert not afk.is_afk(10, 1)
        assert afk.is_afk(10, 2)

        # Reload from the database to confirm persistence.
        reloaded = await _make_afk(tmp_path / "afk.db")
        assert not reloaded.is_afk(10, 1)
        assert _info(reloaded, 10, 2)["reason"] == "meeting"

    asyncio.run(run())


def test_legacy_afk_table_is_migrated(tmp_path: Path) -> None:
    async def run() -> None:
        path = tmp_path / "legacy.db"
        async with aiosqlite.connect(path) as db:
            await db.execute(
                """
                CREATE TABLE afk_users (
                    user_id INTEGER PRIMARY KEY,
                    guild_id INTEGER NOT NULL,
                    reason TEXT,
                    set_time TEXT NOT NULL,
                    mention_count INTEGER DEFAULT 0
                )
                """
            )
            await db.execute(
                "INSERT INTO afk_users VALUES (10, 1, 'old', '2024-01-01T00:00:00+00:00', 0)"
            )
            await db.commit()

        afk = await _make_afk(path)
        assert _info(afk, 10, 1)["reason"] == "old"

        # The legacy primary key only allowed one row per user. After migration,
        # the same user can be AFK in another guild without overwriting guild 1.
        await afk.set_afk(user_id=10, guild_id=2, reason="other")
        assert _info(afk, 10, 1)["reason"] == "old"
        assert _info(afk, 10, 2)["reason"] == "other"

    asyncio.run(run())


def test_mention_count_is_per_guild(tmp_path: Path) -> None:
    async def run() -> None:
        afk = await _make_afk(tmp_path / "afk.db")
        await afk.set_afk(10, 1, "a")
        await afk.set_afk(10, 2, "b")
        await afk.increment_mention_count(10, 1)
        assert _info(afk, 10, 1)["mention_count"] == 1
        assert _info(afk, 10, 2)["mention_count"] == 0

    asyncio.run(run())


def test_afk_list_sorts_by_real_duration_not_text(tmp_path: Path) -> None:
    async def run() -> None:
        afk = await _make_afk(tmp_path / "afk.db")
        afk.ready.set()
        now = datetime.now(timezone.utc)
        entries = [
            (1, "user_9m", timedelta(minutes=9)),
            (2, "user_1h", timedelta(hours=1)),
            (3, "user_10m", timedelta(minutes=10)),
            (4, "user_2h", timedelta(hours=2)),
        ]
        members = {}
        for uid, name, age in entries:
            afk.afk_cache[(uid, 99)] = {
                "reason": "afk",
                "set_time": (now - age).isoformat(),
                "mention_count": 0,
            }
            members[uid] = SimpleNamespace(display_name=name)

        sent = []

        async def send(*, embed=None, ephemeral=False):
            sent.append(embed)

        ctx = SimpleNamespace(
            guild=SimpleNamespace(id=99, name="TestGuild", get_member=members.get),
            send=send,
        )
        await afk.afk_list_command.callback(afk, ctx)

        assert len(sent) == 1
        assert [f.name for f in sent[0].fields] == [
            "user_2h",
            "user_1h",
            "user_10m",
            "user_9m",
        ]

    asyncio.run(run())
