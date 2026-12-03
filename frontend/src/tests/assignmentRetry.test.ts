// Patch 0007 (CS repo, slice 5, plan change "own submission and retry after Fail", 2026-12-03): the owner may edit
// and save a submission while it is Not Graded or Fail, never after Pass. After a Fail the card says how to retry.
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive } from 'vue'

const { setValue, stored } = vi.hoisted(() => ({
	setValue: vi.fn(),
	stored: { status: 'Not Graded', owner: 'learner@example.com' },
}))

vi.mock('frappe-ui', () => {
	const passthrough = (tag: string) =>
		defineComponent({
			setup:
				(_p, { slots }) =>
				() =>
					h(tag, slots.default?.()),
		})
	return {
		Alert: passthrough('div'),
		Badge: passthrough('span'),
		Button: defineComponent({
			emits: ['click'],
			setup:
				(_p, { slots, emit }) =>
				() =>
					h('button', { onClick: () => emit('click') }, slots.default?.()),
		}),
		FileUploader: passthrough('div'),
		FormControl: passthrough('div'),
		Skeleton: passthrough('div'),
		Tooltip: passthrough('div'),
		KeyboardShortcut: passthrough('span'),
		ErrorMessage: passthrough('div'),
		call: vi.fn(),
		toast: { error: vi.fn(), success: vi.fn() },
		// Answers after setup, as a real request does; the card then loads its submission.
		createResource: (options: { onSuccess?: (data: unknown) => void }) => {
			const resource = reactive({
				data: { title: 'Break it down', type: 'Text', question: '<p>Q</p>' },
				loading: false,
				reload: vi.fn(),
			})
			queueMicrotask(() => options.onSuccess?.(resource.data))
			return resource
		},
		createDocumentResource: (options: { name: string }) => {
			const resource = reactive({
				doc: null as Record<string, unknown> | null,
				reload: () => {},
				setValue: { submit: setValue },
			})
			resource.reload = () => {
				resource.doc = {
					name: options.name,
					owner: stored.owner,
					status: stored.status,
					answer: '<p>my answer</p>',
					comments: stored.status === 'Not Graded' ? null : '<p>tutor says</p>',
				}
			}
			return resource
		},
	}
})

vi.mock('frappe-ui/experimental', () => ({
	InputLabel: defineComponent({ render: () => h('label') }),
}))
vi.mock('@/router', () => ({
	default: { push: vi.fn(), currentRoute: { value: { query: {} } } },
}))
vi.mock('@/components/RichTextEditor.vue', () => ({
	default: defineComponent({
		props: ['editable', 'content'],
		setup: (props) => () =>
			h('div', {
				'data-testid': 'editor',
				'data-editable': String(props.editable),
			}),
	}),
}))
vi.mock('@/utils', () => ({ validateFile: vi.fn() }))

import Assignment from '@/components/Assignment.vue'

const RETRY_LINE =
	'This submission was graded Fail. Change your answer and save to submit it again.'

const mountCard = async (status: string, embedded = false) => {
	stored.status = status
	const wrapper = mount(Assignment, {
		props: {
			assignmentID: 'ASG-1',
			submissionName: 'SUB-1',
			showTitle: false,
			embedded,
		},
		global: {
			provide: { $user: { data: { name: 'learner@example.com' } } },
			mocks: { __: (message: string) => message },
		},
	})
	await flushPromises()
	return wrapper
}

const hasSave = (wrapper: Awaited<ReturnType<typeof mountCard>>) =>
	wrapper.findAll('button').some((b) => b.text() === 'Save')

const answerEditable = (wrapper: Awaited<ReturnType<typeof mountCard>>) =>
	wrapper.get('[data-testid="editor"]').attributes('data-editable') === 'true'

beforeEach(() => {
	setValue.mockReset()
	stored.owner = 'learner@example.com'
})

describe.each([false, true])("the owner's card (embedded: %s)", (embedded) => {
	it.each([
		['Not Graded', true],
		['Fail', true],
		['Pass', false],
	])(
		'with the status %s shows Save and an editable answer: %s',
		async (status, open) => {
			const wrapper = await mountCard(status, embedded)

			expect(hasSave(wrapper)).toBe(open)
			expect(answerEditable(wrapper)).toBe(open)
		}
	)

	it("after a Fail says how to submit again, and keeps the tutor's comment", async () => {
		const wrapper = await mountCard('Fail', embedded)

		expect(wrapper.text()).toContain(RETRY_LINE)
		expect(wrapper.text()).toContain('Comments by Evaluator')
	})

	it.each(['Not Graded', 'Pass'])(
		'with the status %s has no retry line',
		async (status) => {
			const wrapper = await mountCard(status, embedded)

			expect(wrapper.text()).not.toContain(RETRY_LINE)
		}
	)

	it('saves the changed answer after a Fail', async () => {
		const wrapper = await mountCard('Fail', embedded)

		await wrapper
			.findAll('button')
			.find((b) => b.text() === 'Save')!
			.trigger('click')

		expect(setValue).toHaveBeenCalledTimes(1)
	})
})

describe('a card of another member', () => {
	it('after a Fail shows no Save and no retry line to a non-grader', async () => {
		stored.owner = 'someone@example.com'
		const wrapper = await mountCard('Fail')

		expect(hasSave(wrapper)).toBe(false)
		expect(wrapper.text()).not.toContain(RETRY_LINE)
	})
})
