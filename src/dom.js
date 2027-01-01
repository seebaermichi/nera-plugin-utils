/**
 * Reading and changing rendered HTML with `parse5`, shared by every Nera plugin
 * (`@nera-static/plugin-utils/dom`).
 *
 * The nodes are plain parse5 nodes: `tagName` for elements, `nodeName` `#text`
 * with `value` for text. Only this subpath loads `parse5`.
 */
import { defaultTreeAdapter as tree, html, parseFragment as parse, serialize } from 'parse5'

/**
 * `source` parsed as an HTML fragment: no `<html>`, `<head>` or `<body>` is added
 * around it. Every other helper here works on the result or on a node in it.
 *
 * @param {string} source
 * @param {object} [options] parse5's own, such as `sourceCodeLocationInfo` (every node gets
 *   its offsets in `source`) or `scriptingEnabled: false` (`<noscript>` holds elements)
 * @returns {object} a parse5 document fragment
 */
export function parseFragment(source, options) {
    return parse(source, options)
}

/**
 * The HTML of everything inside `fragment`.
 *
 * @param {object} fragment
 * @returns {string}
 */
export function serializeFragment(fragment) {
    return serialize(fragment)
}

/**
 * The direct children of `node`, text and comments included; for a `<template>`
 * the one fragment that holds its content.
 *
 * @param {object} node
 * @returns {object[]}
 */
export function childNodesOf(node) {
    return node.content ? [node.content] : node.childNodes ?? []
}

// Every node below `node` in document order, without recursion.
function descendantsOf(node) {
    const found = []
    const stack = [...childNodesOf(node)].reverse()
    while (stack.length > 0) {
        const next = stack.pop()
        found.push(next)
        const children = childNodesOf(next)
        for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i])
    }
    return found
}

/**
 * Every element below `node` in document order, the content of `<template>`
 * included. A list, not a live view: the tree may be changed while looping over it.
 *
 * @param {object} node
 * @returns {object[]}
 */
export function elementsIn(node) {
    return descendantsOf(node).filter((child) => child.tagName)
}

/**
 * The first element that passes `test`, from `node` itself upwards, or `null`.
 *
 * @param {object} node
 * @param {(element: object) => boolean} test
 * @returns {object | null}
 */
export function closestElement(node, test) {
    for (let current = node; current?.tagName; current = current.parentNode) {
        if (test(current)) return current
    }
    return null
}

/**
 * The text inside `node`, entities decoded; comments do not count.
 *
 * @param {object} node
 * @returns {string}
 */
export function textContentOf(node) {
    return descendantsOf(node)
        .filter((child) => child.nodeName === '#text')
        .map((child) => child.value)
        .join('')
}

// An SVG link may carry `href` and `xlink:href`; parse5 names both `href`. The
// one without a prefix wins, as in the browser.
const findAttribute = (element, name) => {
    const matches = element.attrs.filter((attr) => attr.name === name)
    return matches.find((attr) => !attr.prefix) ?? matches[0]
}

/**
 * The value of an attribute (`''` when it has none), or `undefined` when
 * `element` does not carry it.
 *
 * @param {object} element
 * @param {string} name
 * @returns {string | undefined}
 */
export function getAttribute(element, name) {
    return findAttribute(element, name)?.value
}

/**
 * Set an attribute: one that exists keeps its place, a new one goes last.
 *
 * @param {object} element
 * @param {string} name
 * @param {unknown} value written with `String()`
 */
export function setAttribute(element, name, value) {
    const attr = findAttribute(element, name)
    if (attr) attr.value = String(value)
    else element.attrs.push({ name, value: String(value) })
}

/**
 * Remove an attribute; nothing happens when `element` does not carry it.
 *
 * @param {object} element
 * @param {string} name
 */
export function removeAttribute(element, name) {
    element.attrs = element.attrs.filter((attr) => attr.name !== name)
}

/**
 * The attributes of `element` as a new object, name to value, in their order.
 *
 * @param {object} element
 * @returns {Record<string, string>}
 */
export function attributesOf(element) {
    return Object.fromEntries(element.attrs.map(({ name }) => [name, getAttribute(element, name)]))
}

/**
 * A new HTML element, not yet part of a tree.
 *
 * @param {string} tagName
 * @param {Record<string, unknown>} [attributes]
 * @param {Array<object | string>} [children] see `appendNodes`
 * @returns {object}
 */
export function createElement(tagName, attributes = {}, children = []) {
    const attrs = Object.entries(attributes).map(([name, value]) => ({ name, value: String(value) }))
    const element = tree.createElement(tagName, html.NS.HTML, attrs)
    appendNodes(element, children)
    return element
}

/**
 * Append nodes to `parent`; a node that is already in a tree moves. A string
 * becomes text, never markup.
 *
 * @param {object} parent
 * @param {Array<object | string>} nodes
 */
export function appendNodes(parent, nodes) {
    // A copy: moving a node out of its old parent changes `childNodes`.
    for (const node of [...nodes]) {
        if (typeof node === 'string') {
            tree.insertText(parent, node)
        } else {
            tree.detachNode(node)
            tree.appendChild(parent, node)
        }
    }
}

/**
 * Put `nodes` in the place of `node`. `node` must have a parent and must not be
 * part of `nodes`.
 *
 * @param {object} node
 * @param {object[]} nodes
 */
export function replaceNode(node, nodes) {
    // A copy: moving a node out of its old parent changes `childNodes`.
    for (const next of [...nodes]) {
        tree.detachNode(next)
        tree.insertBefore(node.parentNode, next, node)
    }
    tree.detachNode(node)
}
