import json
from unittest.mock import patch

import frappe
import requests
from frappe.client import get as client_get

from lms.lms.api import create_programming_exercise_submission, get_programming_exercise
from lms.lms.code_runner import run_junit_tests
from lms.lms.test_helpers import BaseTestUtils

SUBMISSION = "LMS Programming Exercise Submission"

CODE = "public class Main {\n    static int milkCost(int milkAmount) {\n        return milkAmount * (99 + 25);\n    }\n}\n"
# The fault the lesson author stores: the Pfand is added once, not for each bottle.
FAULTY_CODE = "public class Main {\n    static int milkCost(int milkAmount) {\n        return milkAmount * 99 + 25;\n    }\n}\n"
TEST_CODE = "class MainTest {\n    @Test\n    void threeBottlesCost372() {\n        assertEquals(372, Main.milkCost(3));\n    }\n}\n"

GREEN = {"tests": [{"name": "threeBottlesCost372", "status": "passed", "message": ""}], "output": ""}
RED = {
	"tests": [
		{"name": "threeBottlesCost372", "status": "failed", "message": "expected: <372> but was: <322>"}
	],
	"output": "",
}


# Our copy: JUnit mode. The learner writes a test and the code. A submission passes
# only when three checks hold: (1) the learner's tests are green on the learner's
# code, (2) the author's hidden test cases pass on the learner's code, (3) the
# learner's tests go red on the faulty code that the author stores.
class TestJUnitSubmission(BaseTestUtils):
	def setUp(self):
		super().setUp()
		hash = frappe.generate_hash(length=6)
		self.exercise = frappe.get_doc(
			{
				"doctype": "LMS Programming Exercise",
				"title": f"JUnit {hash}",
				"language": "Java",
				"problem_statement": "<p>Write a test for milkCost, then the method.</p>",
				"junit_mode": 1,
				"faulty_code": FAULTY_CODE,
				"test_cases": [{"input": "call: milkCost(3)", "expected_output": "372", "hidden": 1}],
			}
		).insert()
		instructor = self._create_user(
			f"junit-instr-{hash}@example.com", "Ivy", "Instr", ["Course Creator"]
		).name
		self.student = self._create_user(
			f"junit-stud-{hash}@example.com", "Stu", "Dent", ["LMS Student"]
		).name
		course = self._create_course(f"JUnit Course {hash}", instructor=instructor).name
		self._place_in_lesson(course, "LMS Programming Exercise", self.exercise.name)
		self._create_enrollment(self.student, course)

	def _save(self, own=GREEN, faulty=RED, outputs=("372",), submission="new"):
		"""Save as the learner. The code runner answers `own` for the learner's tests
		on the learner's code, `faulty` for the learner's tests on the faulty code,
		and `outputs` for the author's hidden test cases."""

		def junit(language, code, test_code):
			return faulty if code == FAULTY_CODE else own

		frappe.set_user(self.student)
		try:
			with (
				patch("lms.lms.api.run_junit_tests", side_effect=junit) as junit_runner,
				patch("lms.lms.api.run_test_cases", return_value=list(outputs)),
			):
				name = create_programming_exercise_submission(
					self.exercise.name, submission, CODE, TEST_CODE
				)
		finally:
			frappe.set_user("Administrator")
		self.junit_calls = junit_runner.call_args_list
		return name

	def _stored(self, name):
		return frappe.get_doc(SUBMISSION, name)

	def _checks(self, name):
		return frappe.parse_json(self._stored(name).junit_checks)

	def _verdicts(self, name):
		checks = self._checks(name)
		return {check: checks[check]["status"] for check in ("own_tests", "code_correct", "finds_fault")}

	def test_three_passed_checks_give_a_passed_submission(self):
		name = self._save()

		stored = self._stored(name)
		self.assertEqual(stored.status, "Passed")
		self.assertEqual(stored.code, CODE)
		self.assertEqual(stored.test_code, TEST_CODE)
		self.assertEqual(
			self._verdicts(name),
			{"own_tests": "Passed", "code_correct": "Passed", "finds_fault": "Passed"},
		)

	def test_a_red_test_on_the_learners_code_fails_the_submission(self):
		name = self._save(own=RED)

		self.assertEqual(self._stored(name).status, "Failed")
		self.assertEqual(self._verdicts(name)["own_tests"], "Failed")
		# The page shows each test with its message.
		self.assertEqual(self._checks(name)["own_tests"]["tests"], RED["tests"])

	def test_a_failed_author_test_case_fails_the_submission(self):
		name = self._save(outputs=("322",))

		self.assertEqual(self._stored(name).status, "Failed")
		self.assertEqual(
			self._verdicts(name),
			{"own_tests": "Passed", "code_correct": "Failed", "finds_fault": "Passed"},
		)

	def test_tests_that_stay_green_on_the_faulty_code_fail_the_submission(self):
		name = self._save(faulty=GREEN)

		self.assertEqual(self._stored(name).status, "Failed")
		self.assertEqual(
			self._verdicts(name),
			{"own_tests": "Passed", "code_correct": "Passed", "finds_fault": "Failed"},
		)

	def test_the_faulty_run_uses_the_authors_faulty_code_and_the_learners_test(self):
		self._save()

		ran = [(call.args[1], call.args[2]) for call in self.junit_calls]
		self.assertEqual(ran, [(CODE, TEST_CODE), (FAULTY_CODE, TEST_CODE)])

	def test_tests_that_do_not_compile_are_not_a_pass(self):
		compile_error = {"tests": None, "output": "MainTest.java:4: error: cannot find symbol"}
		name = self._save(own=compile_error, faulty=compile_error)

		self.assertEqual(self._stored(name).status, "Failed")
		self.assertEqual(self._verdicts(name)["own_tests"], "Failed")
		self.assertEqual(self._verdicts(name)["finds_fault"], "Failed")
		# The page shows the compiler message.
		self.assertEqual(self._checks(name)["own_tests"]["output"], compile_error["output"])
		self.assertIsNone(self._checks(name)["own_tests"]["tests"])
		self.assertFalse(self._checks(name)["finds_fault"]["ran"])

	def test_a_test_file_without_tests_is_not_a_pass(self):
		no_tests = {"tests": [], "output": ""}
		name = self._save(own=no_tests, faulty=no_tests)

		self.assertEqual(
			self._verdicts(name),
			{"own_tests": "Failed", "code_correct": "Passed", "finds_fault": "Failed"},
		)

	def test_the_messages_of_the_faulty_run_are_not_stored(self):
		name = self._save()

		self.assertNotIn("322", self._stored(name).junit_checks)

	def test_an_update_stores_the_new_result(self):
		name = self._save()

		returned = self._save(faulty=GREEN, submission=name)

		self.assertEqual(returned, name)
		self.assertEqual(self._stored(name).status, "Failed")
		self.assertEqual(self._verdicts(name)["finds_fault"], "Failed")

	def test_a_submission_without_test_code_is_refused(self):
		frappe.set_user(self.student)
		try:
			with (
				patch("lms.lms.api.run_junit_tests") as junit_runner,
				patch("lms.lms.api.run_test_cases", return_value=["372"]),
			):
				for missing in (None, "", "  \n"):
					with self.subTest(test_code=missing):
						self.assertRaises(
							frappe.ValidationError,
							create_programming_exercise_submission,
							self.exercise.name,
							"new",
							CODE,
							missing,
						)
		finally:
			frappe.set_user("Administrator")

		junit_runner.assert_not_called()
		self.assertEqual(frappe.db.count(SUBMISSION, {"exercise": self.exercise.name}), 0)


class TestJUnitExercise(BaseTestUtils):
	def _exercise(self, **fields):
		return frappe.get_doc(
			{
				"doctype": "LMS Programming Exercise",
				"title": f"JUnit {frappe.generate_hash(length=6)}",
				"language": "Java",
				"problem_statement": "<p>Write a test for milkCost, then the method.</p>",
				"junit_mode": 1,
				"starter_test": "class MainTest {\n}\n",
				"faulty_code": FAULTY_CODE,
				"test_cases": [{"input": "call: milkCost(3)", "expected_output": "372", "hidden": 1}],
				**fields,
			}
		)

	def _as_student(self, exercise, fn):
		hash = frappe.generate_hash(length=6)
		instructor = self._create_user(
			f"junit-instr-{hash}@example.com", "Ivy", "Instr", ["Course Creator"]
		).name
		student = self._create_user(
			f"junit-stud-{hash}@example.com", "Stu", "Dent", ["LMS Student"], user_type="Website User"
		).name
		course = self._create_course(f"JUnit Course {hash}", instructor=instructor).name
		self._place_in_lesson(course, "LMS Programming Exercise", exercise.name)
		self._create_enrollment(student, course)
		frappe.set_user(student)
		try:
			return fn()
		finally:
			frappe.set_user("Administrator")

	def test_the_page_receives_the_mode_and_the_starter_test(self):
		exercise = self._exercise().insert()

		sent = self._as_student(exercise, lambda: get_programming_exercise(exercise.name))

		self.assertEqual(sent["junit_mode"], 1)
		self.assertEqual(sent["starter_test"], "class MainTest {\n}\n")

	def test_a_learner_never_receives_the_faulty_code(self):
		exercise = self._exercise().insert()

		from_page = self._as_student(exercise, lambda: get_programming_exercise(exercise.name))
		from_generic_read = self._as_student(
			exercise, lambda: client_get("LMS Programming Exercise", exercise.name)
		)

		self.assertNotIn("faulty_code", from_page)
		self.assertFalse(from_generic_read.get("faulty_code"))
		self.assertEqual(
			frappe.db.get_value("LMS Programming Exercise", exercise.name, "faulty_code"), FAULTY_CODE
		)

	def test_junit_mode_needs_java(self):
		self.assertRaises(frappe.ValidationError, self._exercise(language="Python").insert)

	def test_junit_mode_needs_faulty_code(self):
		self.assertRaises(frappe.ValidationError, self._exercise(faulty_code="").insert)

	def test_an_exercise_without_junit_mode_needs_neither(self):
		exercise = self._exercise(junit_mode=0, language="Python", faulty_code="").insert()

		self.assertEqual(exercise.junit_mode, 0)


# The code runner (Falcon) in JUnit mode: POST /exec with the code and the file
# MainTest.java. The answer has one JSON message per line; the message "junit"
# holds the test results (see runtimes/java/FalconJUnit.java in our Falcon copy).
class TestJUnitRunner(BaseTestUtils):
	def _run(self, *messages):
		body = "\n".join(json.dumps(message) for message in messages)
		with patch("lms.lms.code_runner.requests.post") as post:
			post.return_value.text = body
			result = run_junit_tests("Java", CODE, TEST_CODE)
		self.request = post.call_args.kwargs["json"]
		return result

	def test_the_test_file_is_sent_next_to_the_code(self):
		self._run({"msgtype": "junit", "tests": GREEN["tests"]}, {"msgtype": "exitstatus", "exitstatus": 0})

		self.assertEqual(self.request["runtime"], "java")
		self.assertEqual(self.request["code"], CODE)
		self.assertEqual(self.request["files"], [{"filename": "MainTest.java", "contents": TEST_CODE}])

	def test_it_returns_the_tests_and_what_the_run_printed(self):
		result = self._run(
			{"msgtype": "write", "file": "stdout", "data": "checking zero\n"},
			{"msgtype": "junit", "tests": RED["tests"]},
			{"msgtype": "exitstatus", "exitstatus": 1},
		)

		self.assertEqual(result, {"tests": RED["tests"], "output": "checking zero\n"})

	def test_a_run_without_a_junit_message_has_no_tests(self):
		result = self._run(
			{"msgtype": "write", "file": "stdout", "data": "MainTest.java:4: error: cannot find symbol\n"},
			{"msgtype": "exitstatus", "exitstatus": 1},
		)

		self.assertEqual(
			result, {"tests": None, "output": "MainTest.java:4: error: cannot find symbol\n"}
		)

	def test_a_run_cut_off_before_its_exit_status_is_not_a_result(self):
		self.assertRaises(frappe.ValidationError, self._run, {"msgtype": "junit", "tests": GREEN["tests"]})

	def test_an_unreachable_runner_is_reported(self):
		with patch("lms.lms.code_runner.requests.post", side_effect=requests.ConnectionError):
			self.assertRaises(frappe.ValidationError, run_junit_tests, "Java", CODE, TEST_CODE)
