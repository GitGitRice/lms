import { shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import CourseOverview from '@/pages/Courses/CourseOverview.vue'
import CourseOutline from '@/components/CourseOutline.vue'

const chapters = [1, 2, 3, 4].map((idx) => ({
	name: `CH-${idx}`,
	title: `Chapter ${idx}`,
	idx,
	lessons: [{ name: `L-${idx}`, title: `Lesson ${idx}`, number: `${idx}-1` }],
}))

vi.mock('frappe-ui', async (importOriginal) => ({
	...(await importOriginal<object>()),
	createResource: () => ({ data: chapters, loading: false, fetch: vi.fn() }),
}))
vi.mock('@/composables/useFlowChanges', () => ({
	useCourseFlowChanges: vi.fn(),
}))
vi.mock('@/composables/useRecordForm', () => ({
	injectCourseForm: () => undefined,
}))

vi.stubGlobal('__', (s: string) => s)
;(String.prototype as unknown as { format: unknown }).format = function (
	this: string,
	...args: unknown[]
) {
	return this.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)]))
}

const outlineFor = (current_lesson?: string) =>
	shallowMount(CourseOverview, {
		props: {
			course: {
				data: {
					name: 'course-1',
					title: 'Course 1',
					membership: current_lesson ? { name: 'E-1' } : null,
					current_lesson,
				},
			} as never,
		},
		global: {
			mocks: { __: (s: string) => s },
			provide: { $user: { data: { name: 'student@example.com' } } },
		},
	}).getComponent(CourseOutline)

// The overview URL names no lesson, so without this the outline always opened
// its first chapter, however far the learner had come.
describe('CourseOverview outline', () => {
	it('opens at the lesson the learner continues with', () => {
		expect(outlineFor('4-3').props('selectedLessonNumber')).toBe('4-3')
	})

	it('falls back to the first chapter without an enrollment', () => {
		expect(outlineFor().props('selectedLessonNumber')).toBe('')
	})
})
