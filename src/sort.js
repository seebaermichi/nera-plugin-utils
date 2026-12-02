/**
 * Comparators for every sort that shapes build output, shared by every Nera
 * plugin and tool (`@nera-static/plugin-utils/sort`).
 *
 * They compare UTF-16 code units, like `<` on strings, never with
 * `localeCompare`: the order is the same on every machine and in every
 * locale (uppercase before lowercase, ASCII before other letters).
 */

const asString = (value) => (typeof value === 'string' ? value : '')

/**
 * Compares two strings by code unit, for `Array.prototype.sort`. A value
 * that is not a string compares as `''`, so it sorts first.
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {-1 | 0 | 1}
 */
export function byString(a, b) {
    const left = asString(a)
    const right = asString(b)
    return left < right ? -1 : left > right ? 1 : 0
}

const hrefOf = (item) => item?.meta?.href ?? item?.href

/**
 * Compares two pages (`{ meta }`) or two metas by `href`, by code unit (see
 * `byString`); a missing `href` sorts first.
 *
 * @param {{ meta?: { href?: unknown }, href?: unknown } | undefined | null} a
 * @param {{ meta?: { href?: unknown }, href?: unknown } | undefined | null} b
 * @returns {-1 | 0 | 1}
 */
export function byHref(a, b) {
    return byString(hrefOf(a), hrefOf(b))
}

const isMissing = (value) => value === undefined || value === null

/**
 * A comparator by a value of mixed kinds, such as a frontmatter key that
 * holds numbers on some pages and text on others, for
 * `Array.prototype.sort`: `get(item)` returns the item's value.
 *
 * Numbers first, by size: a number and whatever `Number()` reads as one
 * (`'10'`, so 2 comes before 10; `true` as 1; `false` and `''` as 0; a
 * `Date` as its time). Then every other value as text (`String(value)`),
 * by code unit (see `byString`). `descending` reverses both. Items whose
 * value is `undefined` or `null` go last in both directions. The order is
 * total: a number never compares as text, so it does not depend on the
 * order of the input. Equal values compare as `0`, so chain a tie-break
 * (`byValue(get)(a, b) || byHref(a, b)`).
 *
 * @param {(item: any) => unknown} get
 * @param {{ descending?: boolean }} [options]
 * @returns {(a: any, b: any) => number}
 */
export function byValue(get, { descending = false } = {}) {
    if (typeof get !== 'function') {
        throw new TypeError('byValue: get must be a function that returns an item\'s value')
    }
    const direction = descending ? -1 : 1
    return (a, b) => {
        const left = get(a)
        const right = get(b)
        if (isMissing(left) || isMissing(right)) return (isMissing(left) ? 1 : 0) - (isMissing(right) ? 1 : 0)

        const leftNumber = Number(left)
        const rightNumber = Number(right)
        const leftIsText = Number.isNaN(leftNumber)
        const rightIsText = Number.isNaN(rightNumber)
        if (leftIsText !== rightIsText) return direction * (leftIsText ? 1 : -1)
        if (leftIsText) return direction * byString(String(left), String(right))
        return direction * (leftNumber < rightNumber ? -1 : leftNumber > rightNumber ? 1 : 0)
    }
}
