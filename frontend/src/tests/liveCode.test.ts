// @vitest-environment node
// Guards a run waiting out the full 20s timeout after the runner dropped it.
// Came with the runner script ignoring a closed socket (seen when Falcon's
// containers could not start). Added on fix-1 with the close listener.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
	runJUnitTests,
	runLiveCode,
} from '@/pages/ProgrammingExercises/liveCode'

type Message = {
	msgtype: string
	file?: string
	data?: string
	tests?: unknown[]
}

// Stands in for the runner script's LiveCodeSession: hands the test the
// session's onMessage and a socket it can close.
const stubSession = () => {
	const socket = new EventTarget()
	let onMessage: (msg: Message) => void = () => {}
	Object.assign(globalThis, {
		LiveCodeSession: vi.fn(function (
			this: unknown,
			options: { onMessage: typeof onMessage }
		) {
			onMessage = options.onMessage
			return { ws: socket }
		}),
	})
	return {
		send: (msg: Message) => onMessage(msg),
		close: () => socket.dispatchEvent(new Event('close')),
	}
}

const run = () =>
	runLiveCode({
		baseUrl: 'https://runner.example',
		runtime: 'python',
		code: 'print(1)',
		stdin: '',
		onStderr: () => {},
	})

// Only the stand-in goes: unstubAllGlobals would also take setup.ts's `__`.
afterEach(() => {
	delete (globalThis as { LiveCodeSession?: unknown }).LiveCodeSession
	vi.useRealTimers()
})

describe('runLiveCode', () => {
	it('fails at once when the runner closes the connection mid-run', async () => {
		vi.useFakeTimers()
		const session = stubSession()
		const result = run()

		session.close()

		await expect(result).rejects.toThrow('closed the connection')
	})

	it('resolves with stdout when the run exits, even if the socket closes after', async () => {
		const session = stubSession()
		const result = run()

		session.send({ msgtype: 'write', file: 'stdout', data: '1\n' })
		session.send({ msgtype: 'exitstatus' })
		session.close()

		await expect(result).resolves.toBe('1')
	})
})

// Our copy: JUnit mode. The runner gets the test file next to the code and
// answers with a "junit" message that holds one result for each test.
describe('runJUnitTests', () => {
	const runTests = () =>
		runJUnitTests({
			baseUrl: 'https://runner.example',
			runtime: 'java',
			code: 'public class Main {}',
			testCode: 'class MainTest {}',
		})

	const red = {
		name: 'threeBottlesCost372',
		status: 'failed',
		message: 'expected: <372> but was: <322>',
	}

	it('sends the test file next to the code', async () => {
		const session = stubSession()
		const result = runTests()
		session.send({ msgtype: 'exitstatus' })
		await result

		const { LiveCodeSession } = globalThis as unknown as {
			LiveCodeSession: ReturnType<typeof vi.fn>
		}
		expect(LiveCodeSession).toHaveBeenCalledWith(
			expect.objectContaining({
				runtime: 'java',
				code: 'public class Main {}',
				files: [{ filename: 'MainTest.java', contents: 'class MainTest {}' }],
			})
		)
	})

	it('resolves with each test and with what the run printed', async () => {
		const session = stubSession()
		const result = runTests()

		session.send({ msgtype: 'write', file: 'stdout', data: 'checking zero\n' })
		session.send({ msgtype: 'junit', tests: [red] })
		session.send({ msgtype: 'exitstatus' })

		await expect(result).resolves.toEqual({
			tests: [red],
			output: 'checking zero\n',
		})
	})

	it('resolves without tests when the run sent no junit message', async () => {
		const session = stubSession()
		const result = runTests()

		session.send({
			msgtype: 'write',
			file: 'stdout',
			data: 'MainTest.java:4: error: cannot find symbol\n',
		})
		session.send({ msgtype: 'exitstatus' })

		await expect(result).resolves.toEqual({
			tests: null,
			output: 'MainTest.java:4: error: cannot find symbol\n',
		})
	})

	it('fails at once when the runner closes the connection mid-run', async () => {
		vi.useFakeTimers()
		const session = stubSession()
		const result = runTests()

		session.close()

		await expect(result).rejects.toThrow('closed the connection')
	})
})
