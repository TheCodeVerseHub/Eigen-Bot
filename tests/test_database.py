"""Tests for SQLite database path handling and legacy database copy (no real data/ folder)."""

from __future__ import annotations

import os

import pytest

import utils.database as database


@pytest.fixture
def paths(tmp_path, monkeypatch):
    """Redirect the module-level paths into tmp_path so no real data/ is touched."""
    data_dir = tmp_path / "data"
    new_db = data_dir / "botdata.db"
    legacy_db = tmp_path / "botdata.db"
    monkeypatch.setattr(database, "DATA_DIRECTORY", data_dir)
    monkeypatch.setattr(database, "DATABASE_NAME", str(new_db))
    monkeypatch.setattr(database, "LEGACY_DATABASE_NAME", str(legacy_db))
    return data_dir, new_db, legacy_db


def test_ensure_database_directory_creates_data_directory(paths):
    data_dir, new_db, legacy_db = paths
    database.ensure_database_directory()
    assert data_dir.is_dir()
    assert not new_db.exists()
    assert not legacy_db.exists()


def test_get_database_path_returns_an_absolute_path(paths):
    _, new_db, _ = paths
    result = database.get_database_path()
    assert os.path.isabs(result)
    assert result == os.path.abspath(str(new_db))
    assert new_db.parent.is_dir()


def test_legacy_database_is_copied_only_when_new_database_is_missing(paths):
    _, new_db, legacy_db = paths
    legacy_db.write_bytes(b"legacy-sqlite-bytes")
    database.ensure_database_directory()
    assert new_db.read_bytes() == b"legacy-sqlite-bytes"
    assert legacy_db.read_bytes() == b"legacy-sqlite-bytes"


def test_existing_new_database_is_not_overwritten(paths):
    _, new_db, legacy_db = paths
    new_db.parent.mkdir()
    new_db.write_bytes(b"current-sqlite-bytes")
    legacy_db.write_bytes(b"legacy-sqlite-bytes")
    database.ensure_database_directory()
    assert new_db.read_bytes() == b"current-sqlite-bytes"
