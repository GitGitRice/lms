"""Rules for comparing a program's output with the expected output.

Pure tests (no Frappe site needed): python3 -m unittest lms/lms/test_output_compare.py
"""
import unittest

from lms.lms.output_compare import outputs_match


class TestOutputsMatch(unittest.TestCase):
	def test_same_text_matches(self):
		self.assertTrue(outputs_match("372", "372"))

	def test_different_value_fails(self):
		self.assertFalse(outputs_match("322", "372"))

	def test_extra_spaces_and_blank_lines_are_ignored(self):
		self.assertTrue(outputs_match("  1   2\n\n3  \n", "1 2\n3"))

	def test_line_breaks_count_as_spaces(self):
		self.assertTrue(outputs_match("1\n2\n3", "1 2 3"))

	def test_windows_line_endings_are_ignored(self):
		self.assertTrue(outputs_match("a\r\nb\r\n", "a\nb"))

	def test_case_is_ignored(self):
		self.assertTrue(outputs_match("TRUE", "true"))

	def test_whole_number_written_as_decimal_matches(self):
		self.assertTrue(outputs_match("372.0", "372"))

	def test_close_decimals_match(self):
		self.assertTrue(outputs_match("0.30000000000000004", "0.3"))

	def test_decimals_that_differ_fail(self):
		self.assertFalse(outputs_match("0.31", "0.3"))

	def test_missing_token_fails(self):
		self.assertFalse(outputs_match("1 2", "1 2 3"))

	def test_extra_word_fails(self):
		self.assertFalse(outputs_match("Total: 372", "372"))

	def test_empty_matches_empty(self):
		self.assertTrue(outputs_match("", "  \n"))

	def test_none_is_treated_as_empty(self):
		self.assertTrue(outputs_match(None, ""))

	def test_number_does_not_match_word(self):
		self.assertFalse(outputs_match("nan", "1"))


if __name__ == "__main__":
	unittest.main()
