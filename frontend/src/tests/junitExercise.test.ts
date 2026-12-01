// Our copy: JUnit mode of a Java programming exercise. The learner sees two
// editors (the test and the code). "Run tests" runs the learner's tests on the
// learner's code and shows each test as green or red. "Submit" saves, and the
// server answers with three checks.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'

const { call, routerPush, runJUnitTests, documentCache, saved, toast } =
	vi.hoisted(() => ({
		documentCache: new Map<string, { reload: () => void }>(),
		// What the server stored for the submission, which reload() hands back.
		saved: { doc: {} as Record<string, unknown> },
		toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
		call: vi.fn(),
		routerPush: vi.fn(),
		runJUnitTests: vi.fn(),
	}))

vi.mock('frappe-ui', async (importOriginal) => ({
	...(await importOriginal<object>()),
	call: (...args: unknown[]) => call(...args),
	createDocumentResource: (options: { name: string }) => {
		if (documentCache.has(options.name)) return documentCache.get(options.name)
		const resource = reactive({
			doc: null as Record<string, unknown> | null,
			name: options.name,
			reload: () => {},
		})
		resource.reload = () => {
			resource.doc = {
				name: resource.name,
				owner: 'learner@example.com',
				test_cases: [],
				...saved.doc,
			}
		}
		documentCache.set(options.name, resource)
		return resource
	},
	toast,
	usePageMeta: vi.fn(),
}))

vi.mock('@/router', () => ({
	default: { push: routerPush, currentRoute: { value: { query: {} } } },
}))
// Stands in for the CodeMirror editor: a textarea with the editor's label.
vi.mock('@/components/ProgrammingExercises/ExerciseCodeEditor.vue', () => ({
	default: defineComponent({
		props: ['modelValue', 'label', 'readonly'],
		emits: ['update:modelValue'],
		setup: (props, { emit }) => () =>
			h('textarea', {
				'aria-label': props.label,
				value: props.modelValue,
				onInput: (event: Event) =>
					emit('update:modelValue', (event.target as HTMLTextAreaElement).value),
			}),
	}),
}))
vi.mock('@/components/Layouts/pages/PageHeader.vue', () => ({
	default: defineComponent({ render: () => h('div') }),
}))
vi.mock('@/components/Assessment/AssessmentAuthors.vue', () => ({
	default: defineComponent({ render: () => h('div') }),
}))
vi.mock('@/stores/session', () => ({
	sessionStore: () => ({ brand: { favicon: '' } }),
}))
vi.mock('@/stores/settings', () => ({
	useSettings: () => ({
		settings: {
			data: { livecode_url: 'https://runner.example' },
			promise: Promise.resolve(),
		},
	}),
}))
vi.mock('@/utils', () => ({ openSettings: vi.fn() }))
// The "Start again?" dialog is answered with its first action: Reset.
vi.mock('@/utils/dialogs', () => ({
	createDialog: (options: {
		actions: { onClick: (context: { close: () => void }) => void }[]
	}) => options.actions[0].onClick({ close: () => {} }),
	isDialogOpen: () => false,
}))
vi.mock('@/utils/basePath', () => ({ getLmsRoute: (p: string) => `/lms/${p}` }))
vi.mock('@/utils/markLessonProgress', () => ({ markLessonProgress: vi.fn() }))
// The code runner (Falcon) is outside the page.
vi.mock('@/pages/ProgrammingExercises/liveCode', () => ({
	loadLiveCode: () => Promise.resolve(),
	runLiveCode: vi.fn(),
	runJUnitTests,
}))

import ProgrammingExerciseSubmission from '@/pages/ProgrammingExercises/ProgrammingExerciseSubmission.vue'

const STARTER_TEST = 'class MainTest {\n}\n'
const STARTER_CODE = 'public class Main {\n}\n'

const exercise = {
	name: 'EX-1',
	title: 'Milk with Pfand',
	language: 'Java',
	problem_statement: '<p>Write a test for milkCost, then the method.</p>',
	starter_code: STARTER_CODE,
	junit_mode: 1,
	starter_test: STARTER_TEST,
	test_cases: [
		{ idx: 1, input: 'call: milkCost(3)', hidden: 1, expected_output: null },
	],
}

const CREATE = 'lms.lms.api.create_programming_exercise_submission'

// The template's `__`: the string, or a { format } object when it has a {0}.
const translate = (message: string) => {
	if (!/{\d+}/.test(message)) return message
	return {
		format: (...args: unknown[]) =>
			message.replace(/{(\d+)}/g, (match, index) =>
				args[Number(index)] === undefined ? match : String(args[Number(index)])
			),
	}
}

let wrappers: VueWrapper[] = []

const mountPage = async (
	submissionID = 'new',
	served: Record<string, unknown> = exercise
) => {
	call.mockImplementation((method: string) => {
		if (method === 'lms.lms.api.get_programming_exercise')
			return Promise.resolve(served)
		if (method === CREATE) return Promise.resolve('SUB-1')
		return Promise.resolve()
	})
	const wrapper = mount(ProgrammingExerciseSubmission, {
		props: { exerciseID: 'EX-1', submissionID, embedded: true },
		attachTo: document.body,
		global: {
			provide: { $user: { data: { name: 'learner@example.com' } } },
			mocks: { __: translate },
		},
	})
	wrappers.push(wrapper)
	await flushPromises()
	return wrapper
}

const testEditor = (wrapper: VueWrapper) =>
	wrapper.get<HTMLTextAreaElement>('textarea[aria-label="Your Test"]')
const codeEditor = (wrapper: VueWrapper) =>
	wrapper.get<HTMLTextAreaElement>('textarea[aria-label="Your Code"]')

beforeEach(() => {
	documentCache.clear()
	saved.doc = {}
	call.mockReset()
	runJUnitTests.mockReset()
	routerPush.mockReset()
	toast.success.mockClear()
	toast.error.mockClear()
	localStorage.clear()
})

afterEach(() => {
	for (const wrapper of wrappers) wrapper.unmount()
	wrappers = []
	document.body.replaceChildren()
})

const GREEN = { name: 'noBottlesCostNothing', status: 'passed', message: '' }
const RED = {
	name: 'threeBottlesCost372',
	status: 'failed',
	message: 'expected: <372> but was: <322>',
}

const checks = (overrides: Record<string, unknown> = {}) => ({
	own_tests: { status: 'Passed', tests: [GREEN], output: '' },
	code_correct: { status: 'Passed' },
	finds_fault: { status: 'Passed', ran: true },
	...overrides,
})

const type = async (
	editor: ReturnType<typeof testEditor>,
	text: string
): Promise<void> => {
	await editor.setValue(text)
}

const runTests = async (wrapper: VueWrapper) => {
	await wrapper.get('[data-testid="run-code"]').trigger('click')
	await flushPromises()
}

const submit = async (wrapper: VueWrapper) => {
	await wrapper.get('[data-testid="submit-code"]').trigger('click')
	await flushPromises()
}

const testRows = (wrapper: VueWrapper) =>
	wrapper.findAll('[data-testid="junit-test-row"]').map((row) => ({
		status: row.attributes('data-status'),
		text: row.text(),
	}))

const checkStatuses = (wrapper: VueWrapper) =>
	wrapper
		.findAll('[data-testid="junit-check"]')
		.map((row) => row.attributes('data-status'))

const createCalls = () => call.mock.calls.filter(([method]) => method === CREATE)

describe('a JUnit exercise', () => {
	it('shows two editors: the test and the code', async () => {
		const wrapper = await mountPage()

		expect(testEditor(wrapper).element.value).toBe(STARTER_TEST)
		expect(codeEditor(wrapper).element.value).toBe(STARTER_CODE)
		expect(wrapper.text()).toContain('MainTest.java')
		expect(wrapper.text()).toContain('Main.java')
	})

	it('runs the tests in the test editor on the code in the code editor', async () => {
		runJUnitTests.mockResolvedValue({ tests: [GREEN], output: '' })
		const wrapper = await mountPage()
		await type(testEditor(wrapper), 'class MainTest { /* mine */ }')
		await type(codeEditor(wrapper), 'public class Main { /* mine */ }')

		await runTests(wrapper)

		expect(runJUnitTests).toHaveBeenCalledWith({
			baseUrl: 'https://runner.example',
			runtime: 'java',
			code: 'public class Main { /* mine */ }',
			testCode: 'class MainTest { /* mine */ }',
		})
	})

	it('shows each test of a run as green or red with its message', async () => {
		runJUnitTests.mockResolvedValue({ tests: [GREEN, RED], output: '' })
		const wrapper = await mountPage()

		await runTests(wrapper)

		const rows = testRows(wrapper)
		expect(rows.map((row) => row.status)).toEqual(['passed', 'failed'])
		expect(rows[0].text).toContain('noBottlesCostNothing')
		expect(rows[1].text).toContain('threeBottlesCost372')
		expect(rows[1].text).toContain('expected: <372> but was: <322>')
		expect(wrapper.get('[data-testid="junit-summary"]').text()).toBe(
			'1 of 2 passed'
		)
	})

	it('does not save a submission on a run', async () => {
		runJUnitTests.mockResolvedValue({ tests: [GREEN], output: '' })
		const wrapper = await mountPage()

		await runTests(wrapper)

		expect(createCalls()).toEqual([])
	})

	it('shows the compiler message in the console when the tests do not compile', async () => {
		runJUnitTests.mockResolvedValue({
			tests: null,
			output: 'MainTest.java:4: error: cannot find symbol\n',
		})
		const wrapper = await mountPage()

		await runTests(wrapper)

		expect(testRows(wrapper)).toEqual([])
		expect(wrapper.get('[data-testid="junit-empty"]').text()).toContain(
			'did not run'
		)
		const lines = wrapper
			.findAll('[data-testid="console-line"]')
			.map((line) => line.text())
		expect(lines).toContain('MainTest.java:4: error: cannot find symbol')
	})

	it('says so when the test file has no test', async () => {
		runJUnitTests.mockResolvedValue({ tests: [], output: '' })
		const wrapper = await mountPage()

		await runTests(wrapper)

		expect(wrapper.get('[data-testid="junit-empty"]').text()).toContain(
			'No test found'
		)
	})

	it('reports a code runner that cannot be reached', async () => {
		runJUnitTests.mockRejectedValue(new Error('The code runner closed'))
		const wrapper = await mountPage()

		await runTests(wrapper)

		const lines = wrapper
			.findAll('[data-testid="console-line"]')
			.map((line) => line.text())
		expect(lines).toContain('The code runner closed')
	})

	it('submits the code and the test, and the server runs them', async () => {
		saved.doc = { status: 'Passed', junit_checks: JSON.stringify(checks()) }
		const wrapper = await mountPage()
		await type(testEditor(wrapper), 'class MainTest { /* mine */ }')
		await type(codeEditor(wrapper), 'public class Main { /* mine */ }')

		await submit(wrapper)

		expect(createCalls()).toEqual([
			[
				CREATE,
				{
					exercise: 'EX-1',
					submission: 'new',
					code: 'public class Main { /* mine */ }',
					test_code: 'class MainTest { /* mine */ }',
				},
			],
		])
		// Submit does not run the tests in the browser first.
		expect(runJUnitTests).not.toHaveBeenCalled()
	})

	it('shows the three checks of a submit that passed', async () => {
		saved.doc = { status: 'Passed', junit_checks: JSON.stringify(checks()) }
		const wrapper = await mountPage()

		await submit(wrapper)

		expect(checkStatuses(wrapper)).toEqual(['Passed', 'Passed', 'Passed'])
		expect(toast.success).toHaveBeenCalled()
	})

	it('shows which check failed when the tests do not find the fault', async () => {
		saved.doc = {
			status: 'Failed',
			junit_checks: JSON.stringify(
				checks({ finds_fault: { status: 'Failed', ran: true } })
			),
		}
		const wrapper = await mountPage()

		await submit(wrapper)

		expect(checkStatuses(wrapper)).toEqual(['Passed', 'Passed', 'Failed'])
		expect(wrapper.get('[data-testid="junit-checks"]').text()).toContain(
			'also pass on a faulty version'
		)
		expect(toast.success).not.toHaveBeenCalled()
		expect(toast.warning).toHaveBeenCalled()
	})

	// The verdict that counts is the server's run, so it replaces a run that
	// the browser made before.
	it('replaces the tests of an earlier run with the tests that the server ran', async () => {
		runJUnitTests.mockResolvedValue({ tests: [GREEN], output: '' })
		saved.doc = {
			status: 'Failed',
			junit_checks: JSON.stringify(
				checks({ own_tests: { status: 'Failed', tests: [RED], output: '' } })
			),
		}
		const wrapper = await mountPage()
		await runTests(wrapper)
		expect(testRows(wrapper).map((row) => row.status)).toEqual(['passed'])

		await submit(wrapper)

		expect(checkStatuses(wrapper)).toEqual(['Failed', 'Passed', 'Passed'])
		expect(testRows(wrapper).map((row) => row.status)).toEqual(['failed'])
	})

	it('shows no checks before the first submit', async () => {
		const wrapper = await mountPage()

		expect(wrapper.find('[data-testid="junit-checks"]').exists()).toBe(false)
	})

	it('reopens a submission with its test, its code and its checks', async () => {
		saved.doc = {
			status: 'Passed',
			code: 'public class Main { /* stored */ }',
			full_code: 1,
			test_code: 'class MainTest { /* stored */ }',
			junit_checks: JSON.stringify(checks()),
		}

		const wrapper = await mountPage('SUB-9')
		documentCache.get('SUB-9')!.reload()
		await flushPromises()

		expect(testEditor(wrapper).element.value).toBe(
			'class MainTest { /* stored */ }'
		)
		expect(codeEditor(wrapper).element.value).toBe(
			'public class Main { /* stored */ }'
		)
		expect(checkStatuses(wrapper)).toEqual(['Passed', 'Passed', 'Passed'])
		expect(testRows(wrapper).map((row) => row.status)).toEqual(['passed'])
	})

	it('resets both editors and the results to the start', async () => {
		runJUnitTests.mockResolvedValue({ tests: [GREEN], output: '' })
		const wrapper = await mountPage()
		await type(testEditor(wrapper), 'class MainTest { /* mine */ }')
		await type(codeEditor(wrapper), 'public class Main { /* mine */ }')
		await runTests(wrapper)

		await wrapper.get('[data-testid="reset-code"]').trigger('click')
		await flushPromises()

		expect(testEditor(wrapper).element.value).toBe(STARTER_TEST)
		expect(codeEditor(wrapper).element.value).toBe(STARTER_CODE)
		expect(testRows(wrapper)).toEqual([])
	})

	it('keeps an edited test as a draft for the next visit', async () => {
		vi.useFakeTimers()
		const first = await mountPage()
		await type(testEditor(first), 'class MainTest { /* draft */ }')
		await vi.advanceTimersByTimeAsync(1000)
		vi.useRealTimers()
		first.unmount()

		const second = await mountPage()

		expect(testEditor(second).element.value).toBe(
			'class MainTest { /* draft */ }'
		)
		expect(codeEditor(second).element.value).toBe(STARTER_CODE)
	})
})

describe('an exercise without JUnit mode', () => {
	const plain = { ...exercise, junit_mode: 0, starter_test: null }

	it('has one editor and no Submit button', async () => {
		const wrapper = await mountPage('new', plain)

		expect(wrapper.find('textarea[aria-label="Your Test"]').exists()).toBe(false)
		expect(codeEditor(wrapper).element.value).toBe(STARTER_CODE)
		expect(wrapper.find('[data-testid="submit-code"]').exists()).toBe(false)
		expect(wrapper.get('[data-testid="run-code"]').text()).toBe('Run code')
	})
})
