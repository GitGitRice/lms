# Patch 0007 (CS repo, slice 5, plan change "own submission and retry after Fail", 2026-12-03): retry = edit the
# failed submission. A changed answer saved by its owner reopens a Fail (Not Graded, no notification) and is refused
# on a Pass. get_own_assignment_statuses gives the session user's own statuses.
import json

import frappe

from lms.lms.api import get_own_assignment_statuses
from lms.lms.test_helpers import BaseTestUtils


class TestAssignmentRetry(BaseTestUtils):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.student = cls._create_user("retry.student@example.com", "Retry", "Student", ["LMS Student"])
		cls.other = cls._create_user("retry.other@example.com", "Retry", "Other", ["LMS Student"])
		cls.grader = cls._create_user("retry.grader@example.com", "Retry", "Grader", ["Moderator"])
		instructor = cls._create_user("retry.instructor@example.com", "Retry", "Instructor", ["Course Creator"])
		course = cls._create_course(title="Assignment Retry Course", instructor=instructor.name)
		cls.assignment = cls._create_assignment()
		cls.second = cls._new_assignment("Retry Second Assignment")
		cls.untouched = cls._new_assignment("Retry Untouched Assignment")
		for assignment in (cls.assignment, cls.second, cls.untouched):
			cls._place_in_lesson(course.name, "LMS Assignment", assignment.name)
		cls._create_enrollment(cls.student.name, course.name)
		cls._create_enrollment(cls.other.name, course.name)

	@classmethod
	def _new_assignment(cls, title):
		existing = frappe.db.exists("LMS Assignment", {"title": title})
		if existing:
			return frappe.get_doc("LMS Assignment", existing)
		return frappe.get_doc(
			{"doctype": "LMS Assignment", "title": title, "question": "Answer it.", "type": "Text"}
		).insert()

	def tearDown(self):
		frappe.set_user("Administrator")
		super().tearDown()

	# --- helpers ---

	def _submit(self, member, assignment=None, answer="<p>first answer</p>"):
		frappe.set_user(member)
		doc = frappe.get_doc(
			{
				"doctype": "LMS Assignment Submission",
				"assignment": (assignment or self.assignment).name,
				"member": member,
				"answer": answer,
			}
		).insert()
		frappe.set_user("Administrator")
		return doc.name

	def _grade(self, name, status, comment="<p>tutor comment</p>"):
		frappe.set_user(self.grader.name)
		doc = frappe.get_doc("LMS Assignment Submission", name)
		doc.status = status
		doc.comments = comment
		doc.evaluator = self.grader.name
		doc.save()
		frappe.set_user("Administrator")

	def _save_as_owner(self, name, answer=None):
		frappe.set_user(self.student.name)
		doc = frappe.get_doc("LMS Assignment Submission", name)
		if answer is not None:
			doc.answer = answer
		doc.save()
		frappe.set_user("Administrator")

	def _read(self, name):
		return frappe.db.get_value(
			"LMS Assignment Submission", name, ["status", "comments", "evaluator", "answer"], as_dict=True
		)

	def _notifications(self, name):
		return frappe.db.count(
			"Notification Log",
			{"for_user": self.student.name, "document_type": "LMS Assignment Submission", "document_name": name},
		)

	# --- the retry rule ---

	def test_a_changed_answer_after_a_fail_reopens_the_submission(self):
		name = self._submit(self.student.name)
		self._grade(name, "Fail", "<p>fix the order</p>")

		self._save_as_owner(name, "<p>second answer</p>")

		row = self._read(name)
		self.assertEqual(row.status, "Not Graded")
		self.assertIn("fix the order", row.comments)
		self.assertEqual(row.evaluator, self.grader.name)
		self.assertIn("second answer", row.answer)

	def test_the_reopen_makes_no_notification(self):
		name = self._submit(self.student.name)
		self._grade(name, "Fail")
		before = self._notifications(name)

		self._save_as_owner(name, "<p>second answer</p>")

		self.assertEqual(self._notifications(name), before)

	def test_a_grade_after_the_reopen_still_notifies_once(self):
		name = self._submit(self.student.name)
		self._grade(name, "Fail")
		self._save_as_owner(name, "<p>second answer</p>")
		before = self._notifications(name)

		self._grade(name, "Pass", "<p>now right</p>")

		self.assertEqual(self._read(name).status, "Pass")
		self.assertEqual(self._notifications(name), before + 1)

	def test_an_unchanged_save_after_a_fail_keeps_the_fail(self):
		name = self._submit(self.student.name)
		self._grade(name, "Fail")

		self._save_as_owner(name)

		self.assertEqual(self._read(name).status, "Fail")

	def test_a_changed_answer_after_a_pass_is_refused(self):
		name = self._submit(self.student.name)
		self._grade(name, "Pass")

		with self.assertRaises(frappe.ValidationError) as caught:
			self._save_as_owner(name, "<p>second answer</p>")

		self.assertIn("A passed submission cannot be changed.", str(caught.exception))
		row = self._read(name)
		self.assertEqual(row.status, "Pass")
		self.assertIn("first answer", row.answer)

	def test_an_unchanged_save_after_a_pass_is_allowed(self):
		name = self._submit(self.student.name)
		self._grade(name, "Pass")

		self._save_as_owner(name)

		self.assertEqual(self._read(name).status, "Pass")

	def test_a_changed_answer_while_not_graded_stays_not_graded(self):
		name = self._submit(self.student.name)

		self._save_as_owner(name, "<p>second answer</p>")

		row = self._read(name)
		self.assertEqual(row.status, "Not Graded")
		self.assertIn("second answer", row.answer)

	def test_the_owner_still_cannot_grade_himself(self):
		name = self._submit(self.student.name)
		self._grade(name, "Fail")
		frappe.set_user(self.student.name)
		doc = frappe.get_doc("LMS Assignment Submission", name)
		doc.status = "Pass"
		doc.save()
		frappe.set_user("Administrator")

		self.assertEqual(self._read(name).status, "Fail")

	def test_a_grader_may_set_any_status_on_a_passed_submission(self):
		name = self._submit(self.student.name)
		self._grade(name, "Pass")

		self._grade(name, "Fail", "<p>graded again</p>")

		row = self._read(name)
		self.assertEqual(row.status, "Fail")
		self.assertIn("graded again", row.comments)

	# --- get_own_assignment_statuses ---

	def test_statuses_hold_only_the_session_users_own_rows(self):
		failed = self._submit(self.student.name)
		self._grade(failed, "Fail")
		self._submit(self.student.name, self.second)
		self._submit(self.other.name, self.untouched)

		frappe.set_user(self.student.name)
		statuses = get_own_assignment_statuses(
			[self.assignment.name, self.second.name, self.untouched.name, "no-such-assignment"]
		)

		self.assertEqual(statuses, {self.assignment.name: "Fail", self.second.name: "Not Graded"})

	def test_statuses_read_a_json_string_list(self):
		self._submit(self.student.name)

		frappe.set_user(self.student.name)
		statuses = get_own_assignment_statuses(json.dumps([self.assignment.name]))

		self.assertEqual(statuses, {self.assignment.name: "Not Graded"})

	def test_statuses_of_no_names_are_empty(self):
		frappe.set_user(self.student.name)

		self.assertEqual(get_own_assignment_statuses([]), {})

	def test_statuses_allow_fifty_names(self):
		frappe.set_user(self.student.name)

		self.assertEqual(get_own_assignment_statuses([f"name-{i}" for i in range(50)]), {})

	def test_statuses_refuse_more_than_fifty_names(self):
		frappe.set_user(self.student.name)

		with self.assertRaises(frappe.ValidationError):
			get_own_assignment_statuses([f"name-{i}" for i in range(51)])

	def test_statuses_refuse_a_name_that_is_not_a_string(self):
		frappe.set_user(self.student.name)

		for bad in ([1], [None], [["a"]], [{"name": "a"}]):
			with self.subTest(bad=bad), self.assertRaises(frappe.ValidationError):
				get_own_assignment_statuses(bad)

	def test_statuses_refuse_a_value_that_is_not_a_list(self):
		frappe.set_user(self.student.name)

		for bad in ('{"a": 1}', "not json"):
			with self.subTest(bad=bad), self.assertRaises(frappe.ValidationError):
				get_own_assignment_statuses(bad)
