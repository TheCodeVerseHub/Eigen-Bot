"""Ticket helper tests with fake Discord objects (no network)."""

from __future__ import annotations

import asyncio

import pytest

from cogs.tickets import Tickets


class FakeThread:
    def __init__(self) -> None:
        self.added: list[int] = []
        self.id = 999

    async def add_user(self, member) -> None:
        self.added.append(member.id)


class FakeRole:
    def __init__(self, members) -> None:
        self.members = members


class FakeMember:
    def __init__(self, member_id: int, *, bot: bool = False) -> None:
        self.id = member_id
        self.bot = bot


def test_add_role_members_adds_staff_and_skips_bots_and_creator() -> None:
    async def run() -> None:
        cog = Tickets.__new__(Tickets)
        thread = FakeThread()
        role = FakeRole([FakeMember(1), FakeMember(2, bot=True), FakeMember(3), FakeMember(4)])
        await cog._add_role_members_to_thread(thread, role, exclude={4})
        assert thread.added == [1, 3]

    asyncio.run(run())


def test_add_role_members_continues_after_http_error() -> None:
    class FailingThread(FakeThread):
        async def add_user(self, member) -> None:
            if member.id == 1:
                raise RuntimeError("no access")
            await super().add_user(member)

    async def run() -> None:
        cog = Tickets.__new__(Tickets)
        thread = FailingThread()
        role = FakeRole([FakeMember(1), FakeMember(2)])
        with pytest.raises(RuntimeError):
            await cog._add_role_members_to_thread(thread, role)
        # RuntimeError is not a Discord HTTP error, so it propagates.
        assert thread.added == []

    asyncio.run(run())
