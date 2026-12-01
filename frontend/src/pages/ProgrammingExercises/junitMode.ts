// Our copy: JUnit mode of a Java programming exercise.
//
// The learner writes a JUnit test (MainTest.java) and the code (Main.java).
// "Run tests" runs the tests on the code in the browser session with the code
// runner. "Submit" lets the server run three checks (lms/lms/junit_exercise.py):
// own_tests, code_correct and finds_fault.
import type { ConsoleLine } from '@/components/ProgrammingExercises/ExerciseConsole.vue'
import type {
	JUnitRun,
	JUnitTest,
} from '@/pages/ProgrammingExercises/liveCode'

export type CheckStatus = 'Passed' | 'Failed'

export type JUnitChecks = {
	// The learner's tests on the learner's code. `tests` is null when they did
	// not run; `output` then holds the compiler message.
	own_tests: { status: CheckStatus; tests: JUnitTest[] | null; output: string }
	// The author's test cases on the learner's code.
	code_correct: { status: CheckStatus }
	// The learner's tests on the author's faulty code. `ran` is false when the
	// tests did not compile with that code.
	finds_fault: { status: CheckStatus; ran: boolean }
}

// A submission stores the checks as JSON text.
export function parseChecks(stored: unknown): JUnitChecks | null {
	if (!stored) return null
	if (typeof stored !== 'string') return stored as JUnitChecks
	try {
		return JSON.parse(stored) as JUnitChecks
	} catch {
		return null
	}
}

// The server's run of the learner's tests on the learner's code (check 1), in
// the form that the result list shows.
export function runOfChecks(checks: JUnitChecks): JUnitRun {
	return { tests: checks.own_tests.tests, output: checks.own_tests.output }
}

// What a run adds to the console. A run without results goes to the error
// stream: the console opens for an error, and it is the only place that says
// why the tests did not run.
export function consoleLinesFor(run: JUnitRun): ConsoleLine[] {
	const ran = run.tests !== null
	const output = run.output.trimEnd()
	if (output) return [{ text: output, stream: ran ? 'stdout' : 'stderr' }]
	if (ran) return []
	return [
		{
			text: __(
				'The tests did not finish. The code runner stops a run after 10 seconds.'
			),
			stream: 'stderr',
		},
	]
}
