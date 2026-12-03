// Patch 0007: the "Submitted: <status>" mark next to each assignment link of a lesson (link rule of patch 0005).
import { call } from 'frappe-ui'

const SUBMISSION_PATH = /^\/lms\/assignment-submission\/([^/]+)\/new$/
// A link is relative (no scheme) or a full web URL; any host. Same as _LINK_SCHEMES on the server.
const LINK_SCHEMES = ['http:', 'https:']
const BASE = 'http://lesson.invalid'
// get_own_assignment_statuses refuses more names than this.
const MAX_NAMES = 50

// Written out (not dataset.assignmentMark): the image check of patch 0007 finds this text in the built page.
const MARK_ATTRIBUTE = 'data-assignment-mark'

// The Badge of frappe-ui (size sm, variant subtle) in the colours of the card's status badge.
const MARK_CLASS =
	'ms-1.5 inline-flex h-4 select-none items-center rounded-full px-1.5 align-middle text-xs leading-tighter whitespace-nowrap'
const STATUS_CLASS: Record<string, string> = {
	'Not Graded': 'text-ink-blue-7 bg-surface-blue-2',
	Pass: 'text-ink-green-7 bg-surface-green-2',
	Fail: 'text-ink-red-7 bg-surface-red-2',
}

// The assignment name of a link /lms/assignment-submission/<name>/new (any host, percent-decoded), else null.
export function assignmentNameFromHref(href: string): string | null {
	let url: URL
	try {
		url = new URL(href.trim(), BASE)
	} catch {
		return null
	}
	if (!LINK_SCHEMES.includes(url.protocol)) return null
	const match = SUBMISSION_PATH.exec(url.pathname)
	if (!match) return null
	try {
		return decodeURIComponent(match[1]) || null
	} catch {
		return null
	}
}

// Adds the mark after each assignment link under root that the session user submitted; one server call.
export function markAssignmentLinks(root: HTMLElement): Promise<void> {
	const links = linksByAssignment(root)
	if (!links.size) return Promise.resolve()
	const names = [...links.keys()].slice(0, MAX_NAMES)
	return call<Record<string, string>>(
		'lms.lms.api.get_own_assignment_statuses',
		{
			assignments: names,
		}
	)
		.then((statuses) => {
			for (const name of names) {
				const status = statuses?.[name]
				if (typeof status !== 'string') continue
				for (const link of links.get(name) ?? []) addMark(link, name, status)
			}
		})
		.catch(() => {
			// A failed lookup shows no marks and no error: the links still work.
		})
}

function linksByAssignment(
	root: HTMLElement
): Map<string, HTMLAnchorElement[]> {
	const links = new Map<string, HTMLAnchorElement[]>()
	root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((link) => {
		const name = assignmentNameFromHref(link.getAttribute('href') ?? '')
		if (!name) return
		if (!links.has(name)) links.set(name, [])
		links.get(name)!.push(link)
	})
	return links
}

function addMark(link: HTMLAnchorElement, name: string, status: string): void {
	if (link.nextElementSibling?.getAttribute(MARK_ATTRIBUTE) === name) return
	const mark = document.createElement('span')
	mark.setAttribute(MARK_ATTRIBUTE, name)
	mark.className = `${MARK_CLASS} ${
		STATUS_CLASS[status] ?? 'text-ink-gray-6 bg-surface-gray-2'
	}`
	mark.textContent = `${__('Submitted')}: ${__(status)}`
	link.after(mark)
}
