import { describe, expect, it } from 'vitest'
import {
    appendNodes, attributesOf, childNodesOf, closestElement, createElement, elementsIn, getAttribute,
    parseFragment, removeAttribute, replaceNode, serializeFragment, setAttribute, textContentOf,
} from '../src/dom.js'

const find = (root, tagName) => elementsIn(root).find((element) => element.tagName === tagName)
const roundTrip = (source) => serializeFragment(parseFragment(source))

describe('parseFragment and serializeFragment', () => {
    it.each([
        '',
        '<p>One</p>\n<p>Two <em>three</em></p>\n',
        '<p title="a &amp; &quot;b&quot; &nbsp;">&amp; &lt; &nbsp;</p>',
        '<!-- note --><img src="a.jpg" alt=""><template><p>x</p></template>',
    ])('give %j back unchanged, without a document around it', (source) => {
        expect(roundTrip(source)).toBe(source)
    })

    it('escape a bare > in an attribute', () => {
        expect(roundTrip('<p title="a > b">x</p>')).toBe('<p title="a &gt; b">x</p>')
    })
})

describe('the options of parseFragment', () => {
    it('sourceCodeLocationInfo gives the offsets in the source', () => {
        const root = parseFragment('a<b>x</b>', { sourceCodeLocationInfo: true })
        expect(find(root, 'b').sourceCodeLocation).toMatchObject({ startOffset: 1, endOffset: 9 })
        expect(find(parseFragment('a<b>x</b>'), 'b').sourceCodeLocation).toBeFalsy()
    })

    it('scriptingEnabled: false reads <noscript> as elements', () => {
        const source = '<noscript><b>x</b></noscript>'
        expect(find(parseFragment(source, { scriptingEnabled: false }), 'b')).toBeDefined()
        expect(find(parseFragment(source), 'b')).toBeUndefined()
    })
})

describe('childNodesOf', () => {
    it('gives the direct children, text and comments included', () => {
        const names = childNodesOf(parseFragment('a<b><i>c</i></b><!--d-->')).map((node) => node.nodeName)
        expect(names).toEqual(['#text', 'b', '#comment'])
    })

    it('gives the content fragment of a template and nothing for a text node', () => {
        const root = parseFragment('<template><p>x</p></template>')
        expect(childNodesOf(find(root, 'template')).map((node) => node.nodeName)).toEqual(['#document-fragment'])
        expect(childNodesOf(childNodesOf(find(root, 'p'))[0])).toEqual([])
    })
})

describe('elementsIn', () => {
    it('lists elements in document order, inside a template too', () => {
        const root = parseFragment('<div><p><b>x</b></p><i></i></div><template><u></u></template><s></s>')
        expect(elementsIn(root).map((element) => element.tagName))
            .toEqual(['div', 'p', 'b', 'i', 'template', 'u', 's'])
    })

    it('stays valid while nodes are replaced', () => {
        const root = parseFragment('<b>1</b><b>2</b><b>3</b>')
        for (const element of elementsIn(root)) {
            replaceNode(element, [createElement('i', {}, [textContentOf(element)])])
        }
        expect(serializeFragment(root)).toBe('<i>1</i><i>2</i><i>3</i>')
    })
})

describe('closestElement', () => {
    const root = parseFragment('<div class="a"><p><b>x</b></p></div>')
    const bold = find(root, 'b')

    it('matches the node itself and a parent', () => {
        expect(closestElement(bold, (element) => element.tagName === 'b')).toBe(bold)
        expect(closestElement(bold, (element) => getAttribute(element, 'class') === 'a')).toBe(find(root, 'div'))
    })

    it('returns null at the top of the fragment', () => {
        expect(closestElement(bold, () => false)).toBeNull()
    })
})

describe('textContentOf', () => {
    it('decodes entities, includes nested elements and skips comments', () => {
        expect(textContentOf(parseFragment('a &lt; <b>b<i>c</i></b><!-- no --> &amp;'))).toBe('a < bc &')
    })
})

describe('attributes', () => {
    it('tell an empty attribute from a missing one', () => {
        const link = find(parseFragment('<a download>x</a>'), 'a')
        expect(getAttribute(link, 'download')).toBe('')
        expect(getAttribute(link, 'href')).toBeUndefined()
    })

    it('keep their place when set, and go last when new', () => {
        const root = parseFragment('<a href="a" class="b">x</a>')
        const link = find(root, 'a')
        setAttribute(link, 'href', 'c')
        setAttribute(link, 'download', true)
        expect(serializeFragment(root)).toBe('<a href="c" class="b" download="true">x</a>')
        expect(attributesOf(link)).toEqual({ href: 'c', class: 'b', download: 'true' })
    })

    it('can be removed, a missing one without effect', () => {
        const root = parseFragment('<a href="a" class="b">x</a>')
        removeAttribute(find(root, 'a'), 'href')
        removeAttribute(find(root, 'a'), 'title')
        expect(serializeFragment(root)).toBe('<a class="b">x</a>')
    })

    it.each([
        ['<svg><a href="new" xlink:href="old">x</a></svg>', '<svg><a href="set" xlink:href="old">x</a></svg>'],
        ['<svg><a xlink:href="old" href="new">x</a></svg>', '<svg><a xlink:href="old" href="set">x</a></svg>'],
    ])('href wins over xlink:href in %s', (source, changed) => {
        const root = parseFragment(source)
        const link = find(root, 'a')
        expect(getAttribute(link, 'href')).toBe('new')
        expect(attributesOf(link)).toEqual({ href: 'new' })
        setAttribute(link, 'href', 'set')
        expect(serializeFragment(root)).toBe(changed)
    })

    it('xlink:href alone is the href', () => {
        const root = parseFragment('<svg><a xlink:href="old">x</a></svg>')
        const link = find(root, 'a')
        expect(getAttribute(link, 'href')).toBe('old')
        expect(attributesOf(link)).toEqual({ href: 'old' })
        setAttribute(link, 'href', 'set')
        expect(serializeFragment(root)).toBe('<svg><a xlink:href="set">x</a></svg>')
    })
})

describe('createElement and appendNodes', () => {
    it('write a string as text, never as markup', () => {
        const root = parseFragment('')
        appendNodes(root, [createElement('p', { title: 'T', tabindex: 0 }, ['<b>x</b>'])])
        expect(serializeFragment(root)).toBe('<p title="T" tabindex="0">&lt;b&gt;x&lt;/b&gt;</p>')
    })

    it('move the whole child list of another element', () => {
        const root = parseFragment('<p>a<i>b</i>c</p><div></div>')
        appendNodes(find(root, 'div'), find(root, 'p').childNodes)
        expect(serializeFragment(root)).toBe('<p></p><div>a<i>b</i>c</div>')
    })
})

describe('replaceNode', () => {
    it('puts the nodes of another fragment in place, in their order', () => {
        const root = parseFragment('<pre>x</pre><p>y</p>')
        replaceNode(find(root, 'pre'), parseFragment('<b>1</b>2<i>3</i>').childNodes)
        expect(serializeFragment(root)).toBe('<b>1</b>2<i>3</i><p>y</p>')
    })

    it('replaces a nested node, also by one of its own children', () => {
        const root = parseFragment('<div>a<p><img src="x"></p>b</div>')
        replaceNode(find(root, 'p'), [find(root, 'img')])
        expect(serializeFragment(root)).toBe('<div>a<img src="x">b</div>')
    })
})

describe('deeply nested documents', () => {
    it('do not overflow the stack', () => {
        const depth = 20_000
        const root = parseFragment(`${'<div>'.repeat(depth)}x`)
        expect(elementsIn(root)).toHaveLength(depth)
        expect(textContentOf(root)).toBe('x')
    })
})
