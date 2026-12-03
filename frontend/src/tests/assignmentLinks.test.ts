// Patch 0007 (CS repo, slice 5, plan change "own submission and retry after Fail", 2026-12-03): the lesson page
// marks each assignment link (the link rule of patch 0005) that the session user submitted with
// "Submitted: <status>", from one call of get_own_assignment_statuses.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: (...args: unknown[]) => call(...args) }))

import {
	assignmentNameFromHref,
	markAssignmentLinks,
} from '@/utils/assignmentLinks'

describe('assignmentNameFromHref', () => {
	it.each([
		['/lms/assignment-submission/ASG-1/new', 'ASG-1'],
		['https://werkbox.dev/lms/assignment-submission/ASG-1/new', 'ASG-1'],
		['http://other.host/lms/assignment-submission/ASG-1/new', 'ASG-1'],
		['/lms/assignment-submission/ASG-1/new?fromLesson=1', 'ASG-1'],
		['/lms/assignment-submission/ASG-1/new#top', 'ASG-1'],
		['/lms/assignment-submission/a%20b%C3%A4/new', 'a bä'],
	])('reads %s as %s', (href, name) => {
		expect(assignmentNameFromHref(href)).toBe(name)
	})

	it.each([
		'/lms/courses/java1/learn/1-1',
		'/lms/assignment-submission/ASG-1/SUB-1',
		'/lms/assignment-submission/ASG-1/new/extra',
		'/lms/assignment-submission//new',
		'/x/lms/assignment-submission/ASG-1/new',
		'/assignment-submission/ASG-1/new',
		'mailto:a@b.dev',
		'javascript:alert(1)',
		'/lms/assignment-submission/%E0%A4%A/new',
		'',
	])('gives null for %s', (href) => {
		expect(assignmentNameFromHref(href)).toBeNull()
	})
})

const lesson = (html: string): HTMLElement => {
	const root = document.createElement('div')
	root.innerHTML = html
	return root
}

const marks = (root: HTMLElement) =>
	Array.from(root.querySelectorAll<HTMLElement>('[data-assignment-mark]')).map(
		(mark) => [mark.dataset.assignmentMark, mark.textContent]
	)

describe('markAssignmentLinks', () => {
	beforeEach(() => {
		call.mockReset()
	})

	it('puts the status mark right after each submitted link', async () => {
		call.mockResolvedValue({ 'ASG-1': 'Fail', 'ASG-2': 'Pass' })
		const root = lesson(
			'<p><a href="/lms/assignment-submission/ASG-1/new">Level 3</a></p>' +
				'<p><a href="https://werkbox.dev/lms/assignment-submission/ASG-2/new">Level 4</a></p>'
		)

		await markAssignmentLinks(root)

		expect(marks(root)).toEqual([
			['ASG-1', 'Submitted: Fail'],
			['ASG-2', 'Submitted: Pass'],
		])
		const first = root.querySelector('a')!
		expect(
			(first.nextElementSibling as HTMLElement).dataset.assignmentMark
		).toBe('ASG-1')
	})

	it('asks the server once, with each linked name once', async () => {
		call.mockResolvedValue({})
		const root = lesson(
			'<a href="/lms/assignment-submission/ASG-1/new">a</a>' +
				'<a href="/lms/assignment-submission/ASG-1/new?x=1">b</a>' +
				'<a href="/lms/assignment-submission/ASG-2/new">c</a>' +
				'<a href="/lms/courses/java1/learn/1-2">next lesson</a>'
		)

		await markAssignmentLinks(root)

		expect(call).toHaveBeenCalledTimes(1)
		expect(call).toHaveBeenCalledWith(
			'lms.lms.api.get_own_assignment_statuses',
			{
				assignments: ['ASG-1', 'ASG-2'],
			}
		)
	})

	it('marks every link to the same submitted assignment', async () => {
		call.mockResolvedValue({ 'ASG-1': 'Not Graded' })
		const root = lesson(
			'<a href="/lms/assignment-submission/ASG-1/new">a</a>' +
				'<a href="/lms/assignment-submission/ASG-1/new">b</a>'
		)

		await markAssignmentLinks(root)

		expect(marks(root)).toEqual([
			['ASG-1', 'Submitted: Not Graded'],
			['ASG-1', 'Submitted: Not Graded'],
		])
	})

	it('gives the badge colours of the card: Not Graded blue, Pass green, Fail red', async () => {
		call.mockResolvedValue({ A: 'Not Graded', B: 'Pass', C: 'Fail' })
		const root = lesson(
			['A', 'B', 'C']
				.map(
					(name) =>
						`<a href="/lms/assignment-submission/${name}/new">${name}</a>`
				)
				.join('')
		)

		await markAssignmentLinks(root)

		const mark = (name: string) =>
			root.querySelector(`[data-assignment-mark="${name}"]`)!.className
		expect(mark('A')).toContain('text-ink-blue-7')
		expect(mark('B')).toContain('text-ink-green-7')
		expect(mark('C')).toContain('text-ink-red-7')
	})

	it('puts no mark after a link the user did not submit', async () => {
		call.mockResolvedValue({ 'ASG-1': 'Fail' })
		const root = lesson(
			'<a href="/lms/assignment-submission/ASG-1/new">a</a>' +
				'<a href="/lms/assignment-submission/ASG-2/new">b</a>'
		)

		await markAssignmentLinks(root)

		expect(marks(root)).toEqual([['ASG-1', 'Submitted: Fail']])
	})

	it('shows no mark and no error when the call fails', async () => {
		call.mockRejectedValue(new Error('offline'))
		const root = lesson('<a href="/lms/assignment-submission/ASG-1/new">a</a>')

		await expect(markAssignmentLinks(root)).resolves.toBeUndefined()

		expect(marks(root)).toEqual([])
	})

	it('makes no call when the lesson links no assignment', async () => {
		const root = lesson(
			'<a href="/lms/courses/java1/learn/1-2">next</a><p>text</p>'
		)

		await markAssignmentLinks(root)

		expect(call).not.toHaveBeenCalled()
	})

	it('adds no second mark when it runs again', async () => {
		call.mockResolvedValue({ 'ASG-1': 'Fail' })
		const root = lesson('<a href="/lms/assignment-submission/ASG-1/new">a</a>')

		await markAssignmentLinks(root)
		await markAssignmentLinks(root)

		expect(marks(root)).toEqual([['ASG-1', 'Submitted: Fail']])
	})

	it('writes a status as text, never as markup', async () => {
		call.mockResolvedValue({ 'ASG-1': '<img src=x onerror=alert(1)>' })
		const root = lesson('<a href="/lms/assignment-submission/ASG-1/new">a</a>')

		await markAssignmentLinks(root)

		expect(root.querySelector('img')).toBeNull()
	})

	it('asks for at most 50 names', async () => {
		call.mockResolvedValue({})
		const root = lesson(
			Array.from(
				{ length: 60 },
				(_v, i) => `<a href="/lms/assignment-submission/A${i}/new">${i}</a>`
			).join('')
		)

		await markAssignmentLinks(root)

		expect(call.mock.calls[0][1].assignments).toHaveLength(50)
	})
})
