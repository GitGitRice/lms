// Exercises on one lesson share a <head>, so the runner script loads once per
// URL. A failed load is forgotten so the next exercise retries.
const loads = new Map<string, Promise<void>>()

const appendScript = (src: string): Promise<void> =>
	new Promise((resolve, reject) => {
		const script = document.createElement('script')
		script.src = src
		script.onload = () => resolve()
		script.onerror = () => {
			script.remove()
			reject(new Error(`Could not load ${src}`))
		}
		document.head.appendChild(script)
	})

export function loadLiveCode(src: string): Promise<void> {
	const pending = loads.get(src)
	if (pending) return pending
	const load = appendScript(src).catch((failure: unknown) => {
		loads.delete(src)
		throw failure
	})
	loads.set(src, load)
	return load
}

// Our copy: JUnit mode. One result for each JUnit test of a run.
export type JUnitTest = {
	name: string
	status: 'passed' | 'failed'
	message: string
}

// `tests` is null when the tests did not run: the output then says why (a
// compile error), or the time limit of the runner stopped the run.
export type JUnitRun = { tests: JUnitTest[] | null; output: string }

type LiveCodeMessage = {
	msgtype: string
	file?: string
	data?: string
	// Only on the "junit" message of the Java runtime.
	tests?: JUnitTest[]
}

type LiveCodeFile = { filename: string; contents: string }

// Defined by the runner script loadLiveCode() appends.
declare const LiveCodeSession: new (options: {
	base_url: string
	runtime: string
	code: string
	files: LiveCodeFile[]
	onMessage: (msg: LiveCodeMessage) => void
}) => { ws?: WebSocket | null }

const RUN_TIMEOUT_MS = 20000

// Runs `code` once with `files` next to it. Hands each message before the exit
// to `onMessage` and resolves when the run exits.
function runSession(options: {
	baseUrl: string
	runtime: string
	code: string
	files: LiveCodeFile[]
	onMessage: (msg: LiveCodeMessage) => void
}): Promise<void> {
	return new Promise((resolve, reject) => {
		let exited = false
		const session = new LiveCodeSession({
			base_url: options.baseUrl,
			runtime: options.runtime,
			code: options.code,
			files: options.files,
			onMessage: (msg) => {
				if (msg.msgtype !== 'exitstatus') {
					options.onMessage(msg)
					return
				}
				exited = true
				resolve()
			},
		})
		// The runner script ignores a closed socket, so a runner that drops the
		// run would otherwise leave this waiting out the full timeout below.
		session.ws?.addEventListener('close', () => {
			if (exited) return
			reject(
				new Error(
					__(
						'The code runner closed the connection before your code finished. Please try again.'
					)
				)
			)
		})
		setTimeout(() => {
			if (exited) return
			reject(
				new Error(
					__(
						'The code runner did not answer within 20 seconds. It may be unreachable.'
					)
				)
			)
		}, RUN_TIMEOUT_MS)
	})
}

// Runs `code` once against `stdin` and resolves with its trimmed stdout.
export async function runLiveCode(options: {
	baseUrl: string
	runtime: string
	code: string
	stdin: string
	onStderr: (text: string) => void
}): Promise<string> {
	const stdout: string[] = []
	await runSession({
		baseUrl: options.baseUrl,
		runtime: options.runtime,
		code: options.code,
		files: [{ filename: 'stdin', contents: options.stdin }],
		onMessage: (msg) => {
			if (msg.msgtype === 'write' && msg.file === 'stdout')
				stdout.push(msg.data ?? '')
			if (msg.msgtype === 'write' && msg.file === 'stderr')
				options.onStderr(msg.data ?? '')
		},
	})
	return stdout.join('').trim()
}

// Keep in sync with JUNIT_TEST_FILENAME in lms/lms/code_runner.py.
export const JUNIT_TEST_FILENAME = 'MainTest.java'

// Our copy: JUnit mode. Runs the JUnit tests in `testCode` on `code`.
export async function runJUnitTests(options: {
	baseUrl: string
	runtime: string
	code: string
	testCode: string
}): Promise<JUnitRun> {
	const output: string[] = []
	let tests: JUnitTest[] | null = null
	await runSession({
		baseUrl: options.baseUrl,
		runtime: options.runtime,
		code: options.code,
		files: [{ filename: JUNIT_TEST_FILENAME, contents: options.testCode }],
		onMessage: (msg) => {
			if (msg.msgtype === 'write') output.push(msg.data ?? '')
			if (msg.msgtype === 'junit') tests = msg.tests ?? []
		},
	})
	return { tests, output: output.join('') }
}
