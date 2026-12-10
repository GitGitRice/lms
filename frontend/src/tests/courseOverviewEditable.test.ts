import { mount, shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import CourseOverview from '@/pages/Courses/CourseOverview.vue'
import CourseHeading from '@/components/Courses/CourseHeading.vue'
import CourseEditCard from '@/components/Courses/CourseEditCard.vue'
import CourseCardOverlay from '@/components/CourseCardOverlay.vue'
import { COURSE_FORM } from '@/composables/useRecordForm'
import { useCourseForm, type CourseForm } from '@/composables/useCourseForm'

const { savedDoc } = vi.hoisted(() => ({
	savedDoc: { name: 'course-1', title: 'Course 1' },
}))

vi.mock('frappe-ui', async (importOriginal) => ({
	...(await importOriginal<object>()),
	createResource: () => ({ data: [], loading: false, fetch: vi.fn() }),
	// What frappe-ui does on a browser an author used before: the record comes
	// back from IndexedDB although nothing was fetched.
	createDocumentResource: () => ({
		doc: savedDoc,
		setValue: { loading: false },
		reload: vi.fn(),
	}),
}))
vi.mock('@/composables/useFlowChanges', () => ({
	useCourseFlowChanges: vi.fn(),
}))

vi.stubGlobal('__', (s: string) => s)
;(String.prototype as unknown as { format: unknown }).format = function (
	this: string,
	...args: unknown[]
) {
	return this.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)]))
}

const overview = (canEdit: boolean) =>
	shallowMount(CourseOverview, {
		props: {
			course: { data: { name: 'course-1', title: 'Course 1' } } as never,
		},
		global: {
			mocks: { __: (s: string) => s },
			provide: {
				$user: { data: { name: 'student@example.com' } },
				[COURSE_FORM as symbol]: {
					resource: { doc: savedDoc },
					relatedCourses: ref([]),
					canEdit: computed(() => canEdit),
				},
			},
		},
	})

// A record an author left in the browser gave a learner the editing page, which
// has no "Continue Learning".
describe('CourseOverview editing version', () => {
	it('stays a reading page for a learner when the browser holds the record', () => {
		const wrapper = overview(false)
		expect(wrapper.getComponent(CourseHeading).props('editable')).toBe(false)
		expect(wrapper.findComponent(CourseEditCard).exists()).toBe(false)
		expect(wrapper.findComponent(CourseCardOverlay).exists()).toBe(true)
	})

	it('is editable for an author', () => {
		const wrapper = overview(true)
		expect(wrapper.getComponent(CourseHeading).props('editable')).toBe(true)
		expect(wrapper.findComponent(CourseEditCard).exists()).toBe(true)
	})
})

describe('useCourseForm', () => {
	it('carries whether the viewer may edit, and follows it', () => {
		const admin = ref(false)
		let form!: CourseForm
		mount(
			defineComponent({
				setup() {
					form = useCourseForm(
						'course-1',
						{ data: null } as never,
						() => admin.value
					)
					return () => h('div')
				},
			})
		)
		expect(form.canEdit.value).toBe(false)
		admin.value = true
		expect(form.canEdit.value).toBe(true)
	})
})
