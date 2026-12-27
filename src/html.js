/**
 * Escaping for HTML, XML and regular expressions, and `dropIgnoredElements`
 * for content that leaves the page, shared by every Nera plugin and tool
 * (`@nera-static/plugin-utils/html`).
 *
 * Each escaper takes any value: `null` and `undefined` give `''`, everything
 * else is converted with `String()` first.
 */

const HTML_ENTITIES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;',
}

const XML_ENTITIES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&apos;',
}

// Characters XML 1.0 does not allow anywhere in a document, not even
// escaped: C0 controls other than tab, LF and CR, lone surrogates, and
// U+FFFE/U+FFFF.
const XML_INVALID = new RegExp([
    '[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\uFFFE\\uFFFF]',
    '[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])',
    '(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]',
].join('|'), 'g')

// Every character with a meaning in a JavaScript regular expression.
const REGEXP_SPECIAL = /[.*+?^${}()|[\]\\]/g

// Elements without a close tag.
const VOID_ELEMENTS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
    'source', 'track', 'wbr',
])

// The open tag of an element marked `data-search-ignore`.
const IGNORED_OPEN_TAG = /<([a-zA-Z][\w-]*)\b[^>]*?\sdata-search-ignore\b[^>]*>/g

const asString = (value) => (value === null || value === undefined ? '' : String(value))

/**
 * `value` escaped for HTML: `& < > " '` become entities (`'` as `&#39;`), so
 * the result is safe in a text node and in a double- or single-quoted
 * attribute value. Escapes once: `&amp;` becomes `&amp;amp;`.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
    return asString(value).replace(/[&<>"']/g, (char) => HTML_ENTITIES[char])
}

/**
 * `value` escaped for XML: `& < > " '` become entities (`'` as `&apos;`), and
 * the characters XML 1.0 forbids even escaped (C0 controls but tab, LF and
 * CR; lone surrogates; U+FFFE and U+FFFF) are dropped, so any page text
 * yields a well-formed document.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeXml(value) {
    return asString(value)
        .replace(XML_INVALID, '')
        .replace(/[&<>"']/g, (char) => XML_ENTITIES[char])
}

/**
 * `value` with every regular-expression special character
 * (`. * + ? ^ $ { } ( ) | [ ] \`) escaped, for building a `RegExp` that
 * matches the text literally.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeRegExp(value) {
    return asString(value).replace(REGEXP_SPECIAL, '\\$&')
}

/**
 * `html` without every element marked `data-search-ignore`, its content
 * included.
 *
 * Plugins that add interface text to a page's `content` (a code block's file
 * name and "Copy" button, the hidden hint of a link that opens in a new tab)
 * mark it with the attribute, so that whatever takes the content out of the
 * page (a search index, a feed) can leave those words out. The scan counts
 * nested tags of the same name to find the matching close tag; that is enough
 * for the generated HTML it runs on and needs no HTML parser. An element that
 * is never closed is dropped to the end of `html`. HTML without a marked
 * element comes back unchanged.
 *
 * @param {string} html
 * @returns {string}
 */
export function dropIgnoredElements(html) {
    let result = ''
    let rest = html
    let match

    IGNORED_OPEN_TAG.lastIndex = 0

    while ((match = IGNORED_OPEN_TAG.exec(rest))) {
        const tag = match[1].toLowerCase()
        const start = match.index
        let end = start + match[0].length

        if (!VOID_ELEMENTS.has(tag) && !match[0].endsWith('/>')) {
            const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi')
            let depth = 1

            tags.lastIndex = end

            let next
            while (depth > 0 && (next = tags.exec(rest))) {
                if (next[1]) depth -= 1
                else if (!next[0].endsWith('/>')) depth += 1
                end = next.index + next[0].length
            }

            // Unclosed: drop to the end rather than keep half an element.
            if (depth > 0) end = rest.length
        }

        result += rest.slice(0, start)
        rest = rest.slice(end)
        IGNORED_OPEN_TAG.lastIndex = 0
    }

    return result + rest
}
