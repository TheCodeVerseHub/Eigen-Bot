"""Counting expression parser tests."""

from __future__ import annotations

from cogs.counting import Counting


def make_counting() -> Counting:
    return Counting.__new__(Counting)


def test_safe_eval_arithmetic() -> None:
    counting = make_counting()
    assert counting.safe_eval("2 + 3 * 4") == 14
    assert counting.safe_eval("sqrt(81)") == 9
    assert counting.safe_eval("2^10") == 1024
    assert counting.safe_eval("factorial(5)") == 120


def test_safe_eval_rejects_unsafe_input() -> None:
    counting = make_counting()
    assert counting.safe_eval("__import__('os').system('echo hi')") is None
    assert counting.safe_eval("2**1000") is None
    assert counting.safe_eval("unknown_name + 1") is None
    assert counting.safe_eval("") is None


def test_parse_leading_expression() -> None:
    counting = make_counting()
    assert counting._parse_count_number("42") == 42
    assert counting._parse_count_number("6*7 nice") == 42
    assert counting._parse_count_number("43 is next") == 43
    assert counting._parse_count_number("hello world") is None
    assert counting._parse_count_number("1/2") is None
    assert counting._parse_count_number("`42`") == 42
