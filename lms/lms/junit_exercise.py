"""Our copy: JUnit mode for Java programming exercises.

The learner writes a JUnit test (MainTest.java) and the code (Main.java).
A submission passes only when three checks hold:

1. own_tests: the learner's tests are green on the learner's code.
2. code_correct: the author's test cases pass on the learner's code.
3. finds_fault: the learner's tests go red on the faulty code that the author stores.

A JUnit run is the dict that code_runner.run_junit_tests returns:
`tests` is a list of {"name", "status": "passed" or "failed", "message"}, or None
when the tests did not run (compile error, time limit); `output` is what the run printed."""

PASSED = "Passed"
FAILED = "Failed"


def junit_checks(own: dict, code_correct: bool, faulty: dict) -> dict:
	"""The three checks of a submission. `own` is the run of the learner's tests on
	the learner's code; `faulty` is the run of the same tests on the faulty code."""
	own_tests = own.get("tests")
	faulty_tests = faulty.get("tests")
	own_green = bool(own_tests) and all(test["status"] == "passed" for test in own_tests)
	goes_red = bool(faulty_tests) and any(test["status"] == "failed" for test in faulty_tests)
	return {
		"own_tests": {
			"status": _status(own_green),
			"tests": own_tests,
			"output": own.get("output") or "",
		},
		"code_correct": {"status": _status(code_correct)},
		# Only the verdict is kept: the messages of this run describe the faulty code.
		"finds_fault": {"status": _status(goes_red), "ran": faulty_tests is not None},
	}


def junit_status(checks: dict) -> str:
	return _status(all(check["status"] == PASSED for check in checks.values()))


def _status(ok: bool) -> str:
	return PASSED if ok else FAILED
