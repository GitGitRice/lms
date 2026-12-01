(String.prototype as any).format = function (...args: any[]) {
	return this.replace(/\{(\d+)\}/g, (_: string, i: number) => String(args[i] ?? ""))
}
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"
import Quiz from "@/components/Quiz.vue"

const state = vi.hoisted(() => ({
	quizResponse: null as any,
	attemptsResponse: [] as any[],
}))

vi.mock("frappe-ui", async () => {
	const { reactive } = await import("vue")
	const createResource = (options: any) => {
		const resource: any = reactive({
			auto: options.auto,
			data: null,
			error: null,
			loading: false,
			reload: vi.fn(async () => {
				resource.loading = true
				await Promise.resolve()
				if (options.url === "lms.lms.utils.get_quiz_with_questions") {
					const raw = structuredClone(state.quizResponse)
					const transformed = options.transform?.(raw)
					resource.data = transformed == null ? raw : transformed
					options.onSuccess?.(raw)
				} else if (options.url === "frappe.client.get_list") {
					const raw = structuredClone(state.attemptsResponse)
					options.transform?.(raw)
					resource.data = raw
				}
				resource.loading = false
				return resource.data
			}),
			fetch: vi.fn(),
			submit: vi.fn(),
			reset: vi.fn(() => {
				resource.data = null
			}),
		})
		resource.fetch = resource.reload
		if (options.auto) void resource.reload()
		return resource
	}
	const passthrough = { template: "<div><slot /><slot name=\"prefix\" /></div>" }
	return {
		createResource,
		call: vi.fn(),
		toast: { warning: vi.fn(), error: vi.fn() },
		Badge: {
			props: { theme: String, size: String },
			template: `<span :data-theme="theme"><slot name="prefix" /><slot /></span>`,
		},
		Button: {
			props: { disabled: Boolean, variant: String },
			emits: ["click"],
			template: `<button type="button" :data-variant="variant" :disabled="disabled" @click="$emit(\x27click\x27)"><slot /></button>`,
		},
		Alert: passthrough,
		Dialog: passthrough,
		FormControl: passthrough,
		ListView: passthrough,
		Tooltip: passthrough,
		Skeleton: passthrough,
	}
})

vi.mock("@/router", () => ({
	default: { currentRoute: { value: { query: {} } }, beforeEach: () => () => {} },
}))

const makeQuiz = () => ({
	quiz: {
		name: "q-1",
		title: "JAVA1.1-1 Check",
		passing_percentage: 100,
		max_attempts: 0,
		show_answers: 1,
		show_submission_history: 1,
		questions: [{ name: "row-1", question: "Q-1", marks: 1 }],
	},
	questions_by_name: {
		"Q-1": { name: "Q-1", question: "Prompt", type: "Choices", option_1: "A", option_2: "B" },
	},
})

const mountQuiz = (preview = false) =>
	mount(Quiz, {
		props: { quizName: "q-1", preview },
		global: {
			provide: { $user: { data: { name: "Administrator" } } },
			mocks: {
				__: (s: string) => s,
			},
			stubs: {
				AssessmentCard: { template: "<div><slot /></div>" },
				AssessmentCardHeader: { template: "<div><slot /></div>" },
				QuizStats: true,
				ResponsiveListView: true,
				RichTextEditor: true,
				QuizActivityLog: true,
				ProctoringMonitor: true,
				EmptyStateLayout: true,
				FeedbackBanner: true,
				OptionRow: true,
				Skeleton: true,
			},
		},
	})

describe("Quiz passed green checkmark badge", () => {
	beforeEach(() => {
		state.quizResponse = makeQuiz()
		state.attemptsResponse = []
	})

	it("shows Start Quiz and no passed badge when there are no passing attempts", async () => {
		state.attemptsResponse = [
			{ name: "s1", creation: "2026-12-01 10:00:00", score: 2, score_out_of: 3, percentage: 67, passing_percentage: 100 },
		]
		const wrapper = mountQuiz()
		await flushPromises()
		expect(wrapper.find("[data-testid=\"quiz-passed-badge\"]").exists()).toBe(false)
		expect(wrapper.find("[data-testid=\"quiz-passed-summary\"]").exists()).toBe(false)
		const btn = wrapper.find("button")
		expect(btn.text()).toContain("Start Quiz")
		expect(btn.attributes("data-variant")).toBe("solid")
	})

	it("shows green checkmark Passed badge and Retake Quiz on unlimited-attempt passed quiz", async () => {
		state.attemptsResponse = [
			{ name: "s1", creation: "2026-12-01 10:00:00", score: 3, score_out_of: 3, percentage: 100, passing_percentage: 100 },
		]
		const wrapper = mountQuiz()
		await flushPromises()
		const badge = wrapper.find("[data-testid=\"quiz-passed-badge\"]")
		expect(badge.exists()).toBe(true)
		expect(badge.attributes("data-theme")).toBe("green")
		expect(badge.find(".lucide-circle-check").exists()).toBe(true)
		expect(wrapper.find("[data-testid=\"quiz-passed-summary\"]").text()).toContain("3/3")
		const btn = wrapper.find("button")
		expect(btn.text()).toContain("Retake Quiz")
		expect(btn.attributes("data-variant")).toBe("subtle")
	})

	it("hides passed badge in preview mode", async () => {
		state.attemptsResponse = [
			{ name: "s1", creation: "2026-12-01 10:00:00", score: 3, score_out_of: 3, percentage: 100, passing_percentage: 100 },
		]
		const wrapper = mountQuiz(true)
		await flushPromises()
		expect(wrapper.find("[data-testid=\"quiz-passed-badge\"]").exists()).toBe(false)
	})
})
