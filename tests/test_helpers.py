"""Small formatting helpers and invite URL parsing."""

from __future__ import annotations

from cogs.chowkidar import _truncate_field
from cogs.misc import _truncate_embed_field
from cogs.utility_extra import extract_invite_code


def test_truncate_field_limits_length() -> None:
    long_text = "x" * 2000
    result = _truncate_field(long_text)
    assert len(result) == 1024
    assert result.endswith("...")
    assert _truncate_field(None) == "None"
    assert _truncate_field("short") == "short"


def test_truncate_embed_field_limits_length() -> None:
    long_text = "y" * 1500
    result = _truncate_embed_field(long_text)
    assert len(result) == 1000
    assert result.endswith("...")
    assert _truncate_embed_field("ok") == "ok"


def test_extract_invite_code() -> None:
    assert extract_invite_code("discord.gg/abc123") == "abc123"
    assert extract_invite_code("https://discord.gg/abc123") == "abc123"
    assert extract_invite_code("https://discord.com/invite/My-Invite1") == "My-Invite1"
    assert extract_invite_code("https://discordapp.com/invite/xyz") == "xyz"
    assert extract_invite_code("plaincode") == "plaincode"
    assert extract_invite_code("  https://discord.gg/code  ") == "code"
