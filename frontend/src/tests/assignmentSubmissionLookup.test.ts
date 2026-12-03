// Patch 0007 (CS repo, slice 5, plan change "own submission and retry after Fail", 2026-12-03): the link page
// /lms/assignment-submission/<name>/new opens the member's own submission when there is one. The card mounts only
// after the lookup answers, so no empty form shows first.
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive } from 'vue'

const { call, routerReplace, currentRoute } = vi.hoisted(() => ({
	call: vi.fn(),
	routerReplace: vi.fn(),
	currentRoute: {
		value: { query: { fromLesson: '1' } as Record<string, string> },
	},
}))

vi.mock('frappe-ui', () => ({
	call: (...args: unknown[]) => call(...args),
	createResource: () =>
		reactive({ data: { title: 'Break it down' }, loading: false }),
	usePageMeta: vi.fn(),
}))
vi.mock('@/router', () => ({
	default: { replace: routerReplace, currentRoute },
}))
vi.mock('@/stores/session', () => ({ sessionStore: () => ({ brand: {} }) }))
vi.mock('@/components/Layouts/pages/PageHeader.vue', () => ({
	default: defineComponent({ render: () => h('header') }),
}))
vi.mock('@/components/Assessment/AssessmentAuthors.vue', () => ({
	default: defineComponent({ render: () => h('span') }),
}))
vi.mock('@/components/Assignment.vue', () => ({
	default: defineComponent({
		props: ['assignmentID', 'submissionName'],
		setup: (props) => () =>
			h('div', {
				'data-testid': 'card',
				'data-submission': props.submissionName,
			}),
	}),
}))
vi.mock('@/composables/useStudentView', () => ({ provideStudentView: vi.fn() }))

import AssignmentSubmission from '@/pages/AssignmentSubmission.vue'

const mountPage = (submissionName?: string) =>
	mount(AssignmentSubmission, {
		props: {
			assignmentID: 'ASG-1',
			...(submissionName ? { submissionName } : {}),
		},
		global: {
			provide: { $user: { data: { name: 'learner@example.com' } } },
			mocks: { __: (message: string) => message },
		},
	})

const card = (wrapper: ReturnType<typeof mountPage>) =>
	wrapper.find('[data-testid="card"]')

beforeEach(() => {
	call.mockReset()
	routerReplace.mockReset()
})

describe('the link page /lms/assignment-submission/<name>/new', () => {
	it("replaces the address with the member's own submission, query kept", async () => {
		call.mockResolvedValue('SUB-9')

		mountPage('new')
		await flushPromises()

		expect(call).toHaveBeenCalledWith(
			'lms.lms.api.get_own_assignment_submission',
			{
				assignment: 'ASG-1',
			}
		)
		expect(routerReplace).toHaveBeenCalledWith({
			name: 'AssignmentSubmission',
			params: { assignmentID: 'ASG-1', submissionName: 'SUB-9' },
			query: { fromLesson: '1' },
		})
	})

	it('shows no card before the lookup answers', async () => {
		let answer: (value: string | null) => void = () => {}
		call.mockReturnValue(new Promise((resolve) => (answer = resolve)))

		const wrapper = mountPage('new')
		await flushPromises()

		expect(card(wrapper).exists()).toBe(false)
		answer(null)
		await flushPromises()
		expect(card(wrapper).attributes('data-submission')).toBe('new')
	})

	it('shows the empty form when the member has no submission', async () => {
		call.mockResolvedValue(null)

		const wrapper = mountPage()
		await flushPromises()

		expect(routerReplace).not.toHaveBeenCalled()
		expect(card(wrapper).attributes('data-submission')).toBe('new')
	})

	it('shows the empty form when the lookup fails', async () => {
		call.mockRejectedValue(new Error('offline'))

		const wrapper = mountPage('new')
		await flushPromises()

		expect(routerReplace).not.toHaveBeenCalled()
		expect(card(wrapper).attributes('data-submission')).toBe('new')
	})

	it('makes no lookup for a named submission and shows it at once', async () => {
		const wrapper = mountPage('SUB-3')
		await flushPromises()

		expect(call).not.toHaveBeenCalled()
		expect(card(wrapper).attributes('data-submission')).toBe('SUB-3')
	})
})
