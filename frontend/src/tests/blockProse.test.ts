// Guards rich text losing its look inside a lesson block (patch 0008). Every
// embedded block is wrapped in `not-prose`, and Tailwind Typography writes each
// `prose` rule as `:not(:where([class~="not-prose"] *))`, so a brief, an answer
// or a problem inside a block lost its list numbers, indents and headings.
// The fix is a second typography instance, `block-prose`, that only
// `not-block-prose` switches off.
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import RichTextEditor from '@/components/RichTextEditor.vue'
import { expectBlockProse, richTextArea } from './helpers/blockProse'

// The real preset imports `tailwindcss/plugin` without a file extension, which
// vitest's ESM resolver rejects (see safeAreaUtilities.test.ts). This stand-in
// keeps the part that matters here: the preset's own typography instance.
vi.mock('frappe-ui/tailwind', async () => {
	const typography = (await import('@tailwindcss/typography')).default
	return { default: { plugins: [typography] }, content: [] }
})

vi.mock('@/stores/settings', () => ({
	useSettings: () => ({ isSettingsOpen: false }),
}))

const compile = async (markup: string) => {
	const config = (await import('../../tailwind.config.js')).default
	const result = await postcss([
		tailwindcss({ ...config, content: [{ raw: markup, extension: 'html' }] }),
	]).process('@tailwind components; @tailwind utilities;', { from: undefined })
	const selectors: string[] = []
	result.root.walkRules((rule) => {
		selectors.push(rule.selector)
	})
	return selectors
}

const MARKUP =
	'<div class="not-prose"><div class="prose prose-sm block-prose block-prose-sm block-prose-td:p-2"></div></div>'

describe('the block-prose typography instance in tailwind.config.js', () => {
	it('writes list, heading and quote rules that only not-block-prose switches off', async () => {
		const selectors = await compile(MARKUP)

		for (const element of ['ol', 'ul', 'h3', 'blockquote']) {
			const rule = selectors.find((s) =>
				s.startsWith(`.block-prose :where(${element}):not(`)
			)
			expect(rule, `a .block-prose rule for ${element}`).toBeDefined()
			expect(rule).toContain('[class~="not-block-prose"]')
			expect(rule).not.toContain('[class~="not-prose"]')
		}
	})

	it('keeps the preset prose rules, still guarded by not-prose', async () => {
		const selectors = await compile(MARKUP)

		const rule = selectors.find((s) => s.startsWith('.prose :where(ol):not('))
		expect(rule).toContain('[class~="not-prose"]')
	})

	it('has the size modifiers and element variants of prose', async () => {
		const selectors = await compile(MARKUP)

		expect(selectors.some((s) => s.startsWith('.block-prose-sm :where(p)'))).toBe(true)
		const variant = selectors.find((s) => s.startsWith('.block-prose-td\\:p-2 '))
		expect(variant).toContain('[class~="not-block-prose"]')
	})
})

// The answer box is a RichTextEditor: its classes reach the content element
// (frappe-ui's EditorContent, which ProseMirror owns) through editorClass, and
// data-rich-text falls through to the editor's outer box.
describe('a RichTextEditor marked as a rich-text area', () => {
	it('puts the block-prose classes on the content element, the first element with a prose class', () => {
		document.elementFromPoint ??= () => null
		const wrapper = mount(RichTextEditor, {
			props: {
				content: '<ol><li>one</li></ol>',
				editorClass: 'prose-sm block-prose block-prose-sm',
			},
			attrs: { 'data-rich-text': 'answer' },
			attachTo: document.body,
		})

		const marked = richTextArea(wrapper.element.parentElement!, 'answer')
		const first = [...marked.querySelectorAll('*')].find((el) =>
			[...el.classList].some((c) => c === 'prose' || c.endsWith('-prose'))
		)
		expect(first?.getAttribute('role')).toBe('textbox')
		expectBlockProse(first!, ['block-prose-sm'])
		wrapper.unmount()
	})
})
