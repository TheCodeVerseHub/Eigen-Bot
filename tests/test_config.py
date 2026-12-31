"""Tests for bot configuration parsing (no real environment or services)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from utils.config import Config


def make_config(**kwargs) -> Config:
    return Config(  # type: ignore[call-arg]
        discord_token="ci-test-token-not-a-placeholder", _env_file=None, **kwargs
    )


def test_guild_ids_accept_csv_and_json() -> None:
    assert make_config(guild_ids="1, 2,3").guild_ids == [1, 2, 3]
    assert make_config(guild_ids="[4, 5]").guild_ids == [4, 5]
    assert make_config(guild_ids=6).guild_ids == [6]


def test_legacy_guild_id_becomes_single_item_list() -> None:
    config = make_config(guild_id="123", guild_ids="")
    assert config.guild_ids == [123]


def test_invalid_guild_id_raises() -> None:
    with pytest.raises((ValidationError, ValueError)):
        make_config(guild_ids="not-a-number")


def test_placeholder_discord_token_is_rejected() -> None:
    with pytest.raises(ValidationError):
        Config(discord_token="demo_token", _env_file=None)  # type: ignore[call-arg]
