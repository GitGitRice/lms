"""Compare a program's output with the expected output, tolerant of format.

Added in our LMS copy (Java exercises). A correct program should not fail
because of spacing, line breaks, letter case or how a number is written.

Rules:
- The output is split into words at any whitespace, line breaks included.
- Two words match when they are equal ignoring case,
  or when both are numbers that are close (372.0 = 372, 0.30000000000000004 = 0.3).
- Both outputs must have the same number of words. Extra words still fail
  ("Total: 372" is not "372").
"""
import math

ABS_TOLERANCE = 1e-6
REL_TOLERANCE = 1e-9


def outputs_match(produced: str | None, expected: str | None) -> bool:
	produced_words = (produced or "").split()
	expected_words = (expected or "").split()
	if len(produced_words) != len(expected_words):
		return False
	return all(_words_match(p, e) for p, e in zip(produced_words, expected_words, strict=True))


def _words_match(produced: str, expected: str) -> bool:
	if produced.casefold() == expected.casefold():
		return True
	produced_number = _as_number(produced)
	expected_number = _as_number(expected)
	if produced_number is None or expected_number is None:
		return False
	return math.isclose(produced_number, expected_number, rel_tol=REL_TOLERANCE, abs_tol=ABS_TOLERANCE)


def _as_number(word: str) -> float | None:
	try:
		number = float(word)
	except ValueError:
		return None
	return number if math.isfinite(number) else None
