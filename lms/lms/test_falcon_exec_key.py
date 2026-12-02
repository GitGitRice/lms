# Patch 0006 (CS repo, plan group 5, 2026-12-02): the LMS sends the Falcon key. On the server, the gate lets
# POST /falcon/exec through only with the header X-Falcon-Key equal to the site config key falcon_exec_key.
# The local dev site has no key and no gate: then the LMS sends no such header.
from types import SimpleNamespace
from unittest.mock import patch

import frappe

from lms.lms.code_runner import run_junit_tests, run_test_cases
from lms.lms.test_helpers import BaseTestUtils

KEY = "0123456789abcdef" * 4
DONE = (
	'{"msgtype": "write", "file": "stdout", "data": "hello\\n"}\n{"msgtype": "exitstatus", "exitstatus": 0}'
)
CASES = [SimpleNamespace(input=""), SimpleNamespace(input="1"), SimpleNamespace(input="2")]


class TestFalconExecKey(BaseTestUtils):
	def _sent_headers(self, run, key=None):
		"""The headers of each POST /exec that `run` makes, with `key` as falcon_exec_key (None: no key)."""
		conf = {"falcon_exec_key": key} if key is not None else {}
		with (
			patch.dict(frappe.local.conf, conf),
			patch("lms.lms.code_runner.requests.post") as post,
		):
			if key is None:
				frappe.local.conf.pop("falcon_exec_key", None)
			post.return_value.text = DONE
			run()
		return [call.kwargs.get("headers") or {} for call in post.call_args_list]

	def test_with_the_key_each_test_case_run_sends_it(self):
		sent = self._sent_headers(lambda: run_test_cases("Java", "code", CASES), KEY)

		self.assertEqual(sent, [{"X-Falcon-Key": KEY}] * 3)

	def test_without_the_key_no_run_sends_the_header(self):
		sent = self._sent_headers(lambda: run_test_cases("Java", "code", CASES))

		self.assertEqual(sent, [{}] * 3)

	def test_an_empty_key_sends_no_header(self):
		sent = self._sent_headers(lambda: run_test_cases("Java", "code", CASES), "")

		self.assertEqual(sent, [{}] * 3)

	def test_with_the_key_the_junit_run_sends_it(self):
		junit = '{"msgtype": "junit", "tests": []}\n{"msgtype": "exitstatus", "exitstatus": 0}'
		with (
			patch.dict(frappe.local.conf, {"falcon_exec_key": KEY}),
			patch("lms.lms.code_runner.requests.post") as post,
		):
			post.return_value.text = junit
			run_junit_tests("Java", "code", "test code")

		self.assertEqual(post.call_args.kwargs["headers"], {"X-Falcon-Key": KEY})
