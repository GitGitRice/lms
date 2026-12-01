<!-- Our copy: JUnit mode. The result list of a JUnit exercise: the three checks
     of the last submit, and each test of the last run as green or red. -->
<template>
	<div class="space-y-4 p-3.5">
		<section v-if="checks" data-testid="junit-checks" class="space-y-2.5">
			<h3 class="text-sm-semibold text-ink-gray-9">
				{{ __('Checks of your last submit') }}
			</h3>
			<ul class="space-y-2.5">
				<li
					v-for="check in checkRows"
					:key="check.key"
					data-testid="junit-check"
					:data-status="check.status"
					class="flex items-start gap-x-2"
				>
					<span
						class="mt-0.5 size-4 shrink-0"
						:class="iconClass(check.status === 'Passed')"
						aria-hidden="true"
					/>
					<div class="min-w-0 space-y-0.5">
						<p class="text-sm-medium text-ink-gray-9">
							{{ check.label }}
							<span class="sr-only">
								{{ check.status === 'Passed' ? __('Passed') : __('Failed') }}
							</span>
						</p>
						<p class="text-sm text-ink-gray-6">{{ check.detail }}</p>
					</div>
				</li>
			</ul>
		</section>

		<section class="space-y-2.5">
			<div class="flex items-center justify-between gap-x-2">
				<h3 class="text-sm-semibold text-ink-gray-9">{{ __('Your tests') }}</h3>
				<Badge
					v-if="tests.length"
					size="sm"
					data-testid="junit-summary"
					:theme="passed === tests.length ? 'green' : 'red'"
				>
					{{ __('{0} of {1} passed').format(passed, tests.length) }}
				</Badge>
				<span role="status" class="sr-only">{{ resultStatus }}</span>
			</div>
			<p
				v-if="emptyMessage"
				data-testid="junit-empty"
				class="text-base text-ink-gray-6"
			>
				{{ emptyMessage }}
			</p>

			<div v-if="tests.length" class="divide-y divide-outline-gray-1">
				<div
					v-for="test in tests"
					:key="test.name"
					data-testid="junit-test-row"
					:data-status="test.status"
					class="space-y-1 py-2.5 first:pt-1 last:pb-0"
				>
					<div class="flex items-center gap-x-2">
						<span
							class="size-4 shrink-0"
							:class="iconClass(test.status === 'passed')"
							aria-hidden="true"
						/>
						<span class="sr-only">
							{{ test.status === 'passed' ? __('Passed') : __('Failed') }}
						</span>
						<span
							class="min-w-0 flex-1 truncate font-mono text-sm text-ink-gray-9"
						>
							{{ test.name }}
						</span>
					</div>
					<p
						v-if="test.message"
						class="ms-6 whitespace-pre-wrap break-words font-mono text-sm text-ink-red-5"
					>
						{{ test.message }}
					</p>
				</div>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Badge } from 'frappe-ui'
import type { JUnitChecks } from '@/pages/ProgrammingExercises/junitMode'
import type {
	JUnitRun,
	JUnitTest,
} from '@/pages/ProgrammingExercises/liveCode'

const props = defineProps<{
	// The last run of the learner's tests; null before the first run.
	run: JUnitRun | null
	// The checks of the last submit; null before the first submit.
	checks: JUnitChecks | null
}>()

const tests = computed<JUnitTest[]>(() => props.run?.tests ?? [])

const passed = computed(
	() => tests.value.filter((test) => test.status === 'passed').length
)

const resultStatus = computed(() =>
	tests.value.length
		? __('{0} of {1} passed').format(passed.value, tests.value.length)
		: ''
)

const emptyMessage = computed<string>(() => {
	if (!props.run)
		return __('Run your tests to see each test as green or red.')
	if (props.run.tests === null)
		return __('Your tests did not run. The console shows why.')
	if (!props.run.tests.length)
		return __('No test found. A test is a method with @Test above it.')
	return ''
})

const iconClass = (ok: boolean) =>
	ok
		? 'lucide-circle-check text-ink-green-5'
		: 'lucide-circle-alert text-ink-red-5'

const checkRows = computed(() => {
	const checks = props.checks
	if (!checks) return []
	const ownOk = checks.own_tests.status === 'Passed'
	const correctOk = checks.code_correct.status === 'Passed'
	const faultOk = checks.finds_fault.status === 'Passed'
	let faultDetail = __('They fail on a faulty version of the code.')
	if (!faultOk)
		faultDetail = checks.finds_fault.ran
			? __(
					'All your tests also pass on a faulty version of the code. Add a test for a case that the faulty version gets wrong.'
			  )
			: __(
					'Your tests did not run on the faulty version of the code. Test only the methods that the task names.'
			  )
	return [
		{
			key: 'own_tests',
			status: checks.own_tests.status,
			label: __('Your tests pass on your code'),
			detail: ownOk
				? __('Each of your tests is green.')
				: __('Make each of your tests green. The list below shows them.'),
		},
		{
			key: 'code_correct',
			status: checks.code_correct.status,
			label: __('Your code is correct'),
			detail: correctOk
				? __('The hidden tests of the lesson author pass.')
				: __(
						'A hidden test of the lesson author fails. Your code gives a wrong result in a case that your tests do not check.'
				  ),
		},
		{
			key: 'finds_fault',
			status: checks.finds_fault.status,
			label: __('Your tests find the fault'),
			detail: faultDetail,
		},
	]
})
</script>
