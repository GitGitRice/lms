<template>
	<PageHeader
		v-if="!fromLesson"
		:breadcrumbs="breadcrumbs"
		:loading="title.loading && !title.data"
	>
		<template #actions>
			<AssessmentAuthors doctype="LMS Assignment" :name="assignmentID" />
		</template>
	</PageHeader>
	<div class="overflow-hidden h-[calc(100vh-3.2rem)]">
		<Assignment
			v-if="lookedUp"
			:key="`${assignmentID}-${submissionName}`"
			:assignmentID="assignmentID"
			:submissionName="submissionName"
			:showTitle="!fromLesson"
		/>
	</div>
</template>
<script setup lang="ts">
import { call, createResource, usePageMeta } from 'frappe-ui'
import router from '@/router'
import PageHeader from '@/components/Layouts/pages/PageHeader.vue'
import { computed, inject, onMounted, ref } from 'vue'
import { sessionStore } from '../stores/session'
import Assignment from '@/components/Assignment.vue'
import AssessmentAuthors from '@/components/Assessment/AssessmentAuthors.vue'
import { provideStudentView } from '@/composables/useStudentView'
import type { UserResource } from '@/composables/useStudentView'

const user = inject<UserResource>('$user')!
const fromLesson = ref(false)
const { brand } = sessionStore()

// Old lesson-iframe links carry Student View in the URL. Honoured so a moderator
// on such a link never sees the Grading panel for their own submission.
const studentView = ref(
	new URLSearchParams(window.location.search).get('studentView') === '1'
)
provideStudentView(user, () => studentView.value)

const props = withDefaults(
	defineProps<{
		assignmentID: string
		submissionName?: string
	}>(),
	{ submissionName: 'new' }
)

// Patch 0007: a link .../<assignment>/new opens the member's own submission when
// there is one. The card waits for the lookup, so no empty form shows first.
const lookedUp = ref(props.submissionName !== 'new')
if (!lookedUp.value) {
	call<string | null>('lms.lms.api.get_own_assignment_submission', {
		assignment: props.assignmentID,
	})
		.then((submission) => {
			if (!submission) return
			// The new route gives this page its submissionName; the card is keyed by it.
			return router.replace({
				name: 'AssignmentSubmission',
				params: {
					assignmentID: props.assignmentID,
					submissionName: submission,
				},
				query: router.currentRoute.value.query,
			})
		})
		.catch(() => {
			// No lookup: the empty form, as before patch 0007.
		})
		.finally(() => {
			lookedUp.value = true
		})
}

const title = createResource<{ title: string }>({
	url: 'frappe.client.get_value',
	params: {
		doctype: 'LMS Assignment',
		fieldname: 'title',
		filters: {
			name: props.assignmentID,
		},
	},
	auto: true,
})

onMounted(() => {
	if (new URLSearchParams(window.location.search).get('fromLesson')) {
		fromLesson.value = true
	}
})

const assignmentTitle = computed<string>(
	() => title.data?.title || __('Assignment')
)

const breadcrumbs = computed(() => {
	const crumbs = [
		{
			label: __('Assignments'),
			route: { name: 'Assignments' },
		},
		{
			label: __('Submissions'),
			route: { name: 'AssignmentSubmissions' },
		},
		{
			label: assignmentTitle.value,
			route: {
				name: 'AssignmentSubmission',
				params: {
					assignmentID: props.assignmentID,
				},
			},
		},
	]
	return crumbs
})

usePageMeta(() => {
	return {
		title: assignmentTitle.value,
		icon: brand.favicon,
	}
})
</script>
