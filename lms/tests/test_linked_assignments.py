# Copyright (c) 2026, Frappe and Contributors
# For license information, please see license.txt

"""Patch 0005: a link to an assignment's submission page places the assignment.

The link places it like an `assignment` block, so an enrolled student may open and
submit it. A link never gates completion, and a grade never completes a lesson
through a link.
"""

import json

import frappe

from lms.lms.doctype.course_lesson.course_lesson import _student_placements, get_assignment_progress
from lms.lms.lesson_assessments import _linked_assignments, embedding_lessons, lesson_assessment_rows
from lms.lms.permissions import can_access_assessment
from lms.lms.test_helpers import BaseTestUtils
from lms.patches.v2_0.backfill_lesson_assessment_placements import execute as backfill


def _editorjs(*blocks):
	return json.dumps({"time": 1765194986690, "blocks": list(blocks), "version": "2.29.0"})


def _paragraph(text):
	return {"type": "paragraph", "data": {"text": text}}


def _link(href):
	return _paragraph(f'A task. <a href="{href}" rel="noopener noreferrer">Open the assignment</a>')


def _names(content):
	return [row["assessment_name"] for row in _linked_assignments(content)]


class TestLinkedAssignments(BaseTestUtils):
	"""_linked_assignments reads the submission links of one Editor.js field."""

	def test_a_relative_link_names_its_assignment(self):
		self.assertEqual(
			_linked_assignments(_editorjs(_link("/lms/assignment-submission/AS-1/new"))),
			[{"assessment_type": "LMS Assignment", "assessment_name": "AS-1"}],
		)

	def test_a_full_url_with_any_host_names_its_assignment(self):
		hosts = ("https://werkbox.dev", "http://lms.localhost:8000", "https://example.org", "//example.org")
		for host in hosts:
			with self.subTest(host=host):
				href = f"{host}/lms/assignment-submission/AS-1/new"
				self.assertEqual(_names(_editorjs(_link(href))), ["AS-1"])

	def test_the_name_is_percent_decoded(self):
		href = "/lms/assignment-submission/AS%20one%C3%A4/new"
		self.assertEqual(_names(_editorjs(_link(href))), ["AS oneä"])

	def test_a_query_or_a_fragment_is_ignored(self):
		self.assertEqual(
			_names(_editorjs(_link("/lms/assignment-submission/AS-1/new?x=1&amp;y=2#top"))),
			["AS-1"],
		)

	def test_single_quotes_and_upper_case_are_read(self):
		content = _editorjs(_paragraph("<a HREF='/lms/assignment-submission/AS-1/new'>go</a>"))
		self.assertEqual(_names(content), ["AS-1"])

	def test_other_links_name_nothing(self):
		hrefs = (
			"/lms/courses/java1-programming-1-java-1/learn/1-1",
			"/lms/assignment-submission/AS-1",
			"/lms/assignment-submission/AS-1/new/more",
			"/lms/assignment-submission//new",
			"/x/lms/assignment-submission/AS-1/new",
			"lms/assignment-submission/AS-1/new",
			"javascript:/lms/assignment-submission/AS-1/new",
			"mailto:/lms/assignment-submission/AS-1/new",
		)
		for href in hrefs:
			with self.subTest(href=href):
				self.assertEqual(_names(_editorjs(_link(href))), [])

	def test_a_data_href_or_plain_text_is_not_a_link(self):
		content = _editorjs(
			_paragraph('<span data-href="/lms/assignment-submission/AS-1/new">x</span>'),
			_paragraph("Open /lms/assignment-submission/AS-2/new by hand."),
		)
		self.assertEqual(_names(content), [])

	def test_links_in_nested_list_items_and_tables_are_read_in_document_order(self):
		content = _editorjs(
			_link("/lms/assignment-submission/AS-1/new"),
			{
				"type": "list",
				"data": {
					"style": "unordered",
					"items": [
						{"content": '<a href="/lms/assignment-submission/AS-2/new">2</a>', "items": []},
						{
							"content": "x",
							"items": [{"content": '<a href="/lms/assignment-submission/AS-3/new">3</a>'}],
						},
					],
				},
			},
			{"type": "table", "data": {"content": [["<a href='/lms/assignment-submission/AS-4/new'>4</a>"]]}},
		)
		self.assertEqual(_names(content), ["AS-1", "AS-2", "AS-3", "AS-4"])

	def test_two_links_in_one_paragraph_keep_their_order(self):
		text = (
			'<a href="/lms/assignment-submission/AS-2/new">b</a> and '
			'<a href="/lms/assignment-submission/AS-1/new">a</a>'
		)
		self.assertEqual(_names(_editorjs(_paragraph(text))), ["AS-2", "AS-1"])

	def test_no_content_or_non_json_content_names_nothing(self):
		for content in (None, "", "not json /lms/assignment-submission/AS-1/new", '{"blocks": "x"}'):
			with self.subTest(content=content):
				self.assertEqual(_linked_assignments(content), [])


class TestLinkedAssignmentPlacement(BaseTestUtils):
	"""A link places the assignment on save, on the backfill, and for the student's access;
	it never gates completion, and a grade never completes a lesson through it."""

	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.hash = frappe.generate_hash(length=6)
		self.author = self._create_user(
			f"link-author-{self.hash}@example.com", "Link", "Author", ["Course Creator"]
		)
		self.member = self._create_user(
			f"link-member-{self.hash}@example.com", "Link", "Member", ["LMS Student"]
		)
		self.outsider = self._create_user(
			f"link-outsider-{self.hash}@example.com", "Link", "Outsider", ["LMS Student"]
		)
		self.course = self._create_course(f"Link course {self.hash}", self.author.email)
		self.chapter = self._create_chapter(f"Link chapter {self.hash}", self.course.name)
		self.assignment = self._create_assignment(title=f"Link assignment {self.hash}")
		self.other = self._create_assignment(title=f"Link assignment two {self.hash}")
		self.href = f"/lms/assignment-submission/{self.assignment.name}/new"

	def _lesson(self, title, content=None, instructor_content=None, body=None):
		lesson = self._create_lesson(f"{title} {self.hash}", self.chapter.name, self.course.name, content)
		if instructor_content is not None or body is not None:
			lesson.instructor_content = instructor_content
			lesson.body = body
			lesson.save()
		return frappe.get_doc("Course Lesson", lesson.name)

	def _placements(self, lesson):
		return [(row.assessment_type, row.assessment_name, row.instructor_only) for row in lesson.assessments]

	def test_a_link_in_content_places_the_assignment_for_students(self):
		lesson = self._lesson("Link lesson content", content=_editorjs(_link(self.href)))
		self.assertEqual(self._placements(lesson), [("LMS Assignment", self.assignment.name, 0)])

	def test_a_link_in_instructor_content_places_it_instructor_only(self):
		lesson = self._lesson("Link lesson instructor", instructor_content=_editorjs(_link(self.href)))
		self.assertEqual(self._placements(lesson), [("LMS Assignment", self.assignment.name, 1)])

	def test_a_link_in_both_fields_yields_one_student_row(self):
		content = _editorjs(_link(self.href))
		lesson = self._lesson("Link lesson both", content=content, instructor_content=content)
		self.assertEqual(self._placements(lesson), [("LMS Assignment", self.assignment.name, 0)])

	def test_a_block_and_a_link_to_one_assignment_yield_one_row(self):
		block = {"type": "assignment", "data": {"assignment": self.assignment.name}}
		content = _editorjs(block, _link(self.href))
		lesson = self._lesson("Link lesson block and link", content=content)
		self.assertEqual(self._placements(lesson), [("LMS Assignment", self.assignment.name, 0)])

	def test_a_link_to_a_missing_assignment_places_nothing(self):
		content = _editorjs(_link(f"/lms/assignment-submission/missing-{self.hash}/new"))
		lesson = self._lesson("Link lesson missing", content=content)
		self.assertEqual(lesson.assessments, [])

	def test_a_link_only_in_the_markdown_body_places_nothing(self):
		self.assertEqual(lesson_assessment_rows(f"[task]({self.href})", None, None), [])
		self.assertEqual(lesson_assessment_rows(f'<a href="{self.href}">task</a>', None, None), [])

	def test_an_enrolled_member_may_open_a_linked_assignment_and_an_outsider_may_not(self):
		self._lesson("Link lesson access", content=_editorjs(_link(self.href)))
		self._create_enrollment(self.member.name, self.course.name)
		self.assertTrue(can_access_assessment("LMS Assignment", self.assignment.name, user=self.member.name))
		self.assertFalse(
			can_access_assessment("LMS Assignment", self.assignment.name, user=self.outsider.name)
		)

	def test_a_link_never_gates_completion(self):
		lesson = self._lesson("Link lesson gate", content=_editorjs(_link(self.href)))
		self.assertTrue(get_assignment_progress(lesson.name, self.member.name, "Attempted"))
		self.assertTrue(get_assignment_progress(lesson.name, self.member.name, "Pass"))

	def test_a_grade_completes_only_lessons_that_embed_the_assignment(self):
		linking = self._lesson("Link lesson linking", content=_editorjs(_link(self.href)))
		embedding = self._lesson(
			"Link lesson embedding",
			content=_editorjs({"type": "assignment", "data": {"assignment": self.assignment.name}}),
		)
		self.assertEqual(_student_placements("LMS Assignment", self.assignment.name), [embedding.name])
		self.assertNotIn(linking.name, _student_placements("LMS Assignment", self.assignment.name))

	def test_embedding_lessons_reads_blocks_and_body_macros_not_links_and_keeps_the_order(self):
		block = self._lesson(
			"Link lesson block",
			content=_editorjs({"type": "assignment", "data": {"assignment": self.assignment.name}}),
		)
		link = self._lesson("Link lesson link only", content=_editorjs(_link(self.href)))
		other = self._lesson(
			"Link lesson other block",
			content=_editorjs({"type": "assignment", "data": {"assignment": self.other.name}}),
		)
		macro = self._lesson("Link lesson macro", content=_editorjs(_paragraph("x")))
		frappe.db.set_value(
			"Course Lesson",
			macro.name,
			{"content": None, "body": f"{{{{ Assignment('{self.assignment.name}') }}}}"},
		)
		lessons = [macro.name, link.name, other.name, block.name, f"no-such-lesson-{self.hash}"]
		self.assertEqual(
			embedding_lessons(lessons, "LMS Assignment", self.assignment.name), [macro.name, block.name]
		)
		self.assertEqual(embedding_lessons([], "LMS Assignment", self.assignment.name), [])

	def test_a_quiz_keeps_its_lessons_including_the_legacy_quiz_id_lesson(self):
		"""embedding_lessons filters only the placement rows; the legacy quiz_id lesson stays."""
		quiz = self._create_quiz(self._create_quiz_questions(), title=f"Link quiz {self.hash}")
		placed = self._lesson(
			"Link lesson quiz", content=_editorjs({"type": "quiz", "data": {"quiz": quiz.name}})
		)
		legacy = self._lesson("Link lesson legacy quiz", content=_editorjs(_paragraph("x")))
		frappe.db.set_value("Course Lesson", legacy.name, {"content": None, "quiz_id": quiz.name})
		self.assertEqual(
			sorted(_student_placements("LMS Quiz", quiz.name)), sorted([placed.name, legacy.name])
		)

	def test_the_backfill_places_a_link_in_a_lesson_saved_before_the_patch(self):
		lesson = self._lesson("Link lesson backfill", content=_editorjs(_paragraph("x")))
		# The state of a lesson saved before patch 0005: the link in content, no row.
		frappe.db.set_value("Course Lesson", lesson.name, "content", _editorjs(_link(self.href)))
		self.assertEqual(frappe.get_doc("Course Lesson", lesson.name).assessments, [])
		backfill()
		self.assertEqual(
			self._placements(frappe.get_doc("Course Lesson", lesson.name)),
			[("LMS Assignment", self.assignment.name, 0)],
		)
