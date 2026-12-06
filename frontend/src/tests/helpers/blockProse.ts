import { expect } from 'vitest'

// Patch 0008: a rich-text area keeps its look inside a lesson block. Every
// embedded block sits in a `not-prose` wrapper, which switches `prose` off, so
// each area also carries the second typography instance `block-prose`, whose
// rules stop only at `not-block-prose`.

/** The marked rich-text area `data-rich-text="<name>"` under root. */
export const richTextArea = (root: ParentNode, name: string): Element => {
	const area = root.querySelector(`[data-rich-text="${name}"]`)
	expect(area, `an element marks data-rich-text="${name}"`).not.toBeNull()
	return area!
}

/**
 * The area has `block-prose` and, for each `prose` class it has (`prose-sm`,
 * `prose-td:p-2`, ...), the same class with `block-` in front.
 */
export const expectBlockProse = (area: Element, also: string[] = []) => {
	const classes = [...area.classList]
	expect(classes).toContain('block-prose')
	const counterparts = classes
		.filter((name) => /^prose(-|$)/.test(name))
		.map((name) => `block-${name}`)
	for (const name of [...counterparts, ...also]) {
		expect(classes, `${name} on data-rich-text="${area.getAttribute('data-rich-text')}"`).toContain(name)
	}
}
