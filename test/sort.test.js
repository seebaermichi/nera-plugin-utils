import { describe, it, expect } from 'vitest'
import { byString, byHref, byValue } from '../src/sort.js'

describe('byString', () => {
    it('compares by code unit', () => {
        expect(byString('a', 'b')).toBe(-1)
        expect(byString('b', 'a')).toBe(1)
        expect(byString('a', 'a')).toBe(0)
    })

    it('orders mixed case and non-ASCII by code unit, not by locale', () => {
        const words = ['zebra', 'Äpfel', 'apfel', 'Zebra', 'éclair', 'eclair']
        expect([...words].sort(byString)).toEqual(['Zebra', 'apfel', 'eclair', 'zebra', 'Äpfel', 'éclair'])
    })

    it.each([
        ['undefined', undefined],
        ['null', null],
        ['a number', 7],
        ['an object', {}],
    ])('compares %s as an empty string', (_, value) => {
        expect(byString(value, '')).toBe(0)
        expect(byString(value, 'a')).toBe(-1)
        expect(byString('a', value)).toBe(1)
    })
})

describe('byHref', () => {
    it('sorts pages by meta.href', () => {
        const pages = [{ meta: { href: '/b.html' } }, { meta: { href: '/a.html' } }]
        expect(pages.sort(byHref).map((page) => page.meta.href)).toEqual(['/a.html', '/b.html'])
    })

    it('sorts metas by href', () => {
        const metas = [{ href: '/b.html' }, { href: '/a.html' }]
        expect(metas.sort(byHref).map((meta) => meta.href)).toEqual(['/a.html', '/b.html'])
    })

    it('orders mixed-case and non-ASCII hrefs by code unit', () => {
        const metas = ['/über.html', '/Zoo.html', '/apple.html', '/Apple.html'].map((href) => ({ href }))
        expect(metas.sort(byHref).map((meta) => meta.href))
            .toEqual(['/Apple.html', '/Zoo.html', '/apple.html', '/über.html'])
    })

    it('sorts a missing href first', () => {
        const items = [{ meta: { href: '/a.html' } }, { meta: {} }, null]
        expect(items.sort(byHref)[2]).toEqual({ meta: { href: '/a.html' } })
    })

    it('prefers meta.href over a top-level href', () => {
        expect(byHref({ meta: { href: '/a.html' }, href: '/z.html' }, { href: '/b.html' })).toBe(-1)
    })
})

describe('byValue', () => {
    const self = (value) => value
    const permutations = (items) => (items.length < 2
        ? [items]
        : items.flatMap((item, index) => permutations(items.toSpliced(index, 1)).map((rest) => [item, ...rest])))
    // The one order every order of the input gives.
    const sortedAll = (values, options) => {
        const results = permutations(values).map((order) => order.sort(byValue(self, options)))
        expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1)
        return results[0]
    }

    it('orders numbers by size, not as text', () => {
        expect(sortedAll([10, 2, 1, -3, 2.5])).toEqual([-3, 1, 2, 2.5, 10])
    })

    it('reads numeric text as a number', () => {
        expect(sortedAll(['10', 9, '2', 1])).toEqual([1, '2', 9, '10'])
        expect(byValue(self)('10', 10)).toBe(0)
    })

    it('reads true as 1 and false or an empty text as 0, as Number() does', () => {
        expect(byValue(self)(true, 1)).toBe(0)
        expect(byValue(self)(false, 0)).toBe(0)
        expect(byValue(self)('', 0)).toBe(0)
        expect(byValue(self)(true, false)).toBe(1)
    })

    it('orders dates by their time', () => {
        const early = new Date('2024-01-01T00:00:00Z')
        const late = new Date('2024-06-01T00:00:00Z')
        expect([late, early].sort(byValue(self))).toEqual([early, late])
    })

    it('orders text by code unit, not by locale', () => {
        expect(sortedAll(['zebra', 'Äpfel', 'apfel', 'Zebra'])).toEqual(['Zebra', 'apfel', 'zebra', 'Äpfel'])
    })

    it('puts every number before every text, whatever the text starts with', () => {
        expect(sortedAll(['intro', 10, '1a', '9', '-x', 'Zoo'])).toEqual(['9', 10, '-x', '1a', 'Zoo', 'intro'])
    })

    // The comparators this one replaces compared a number with text as
    // text, which gave '9' < '10' < '1a' < '9'.
    it('is transitive where numbers and text mix', () => {
        const compare = byValue(self)
        expect(compare('9', '10')).toBe(-1)
        expect(compare('10', '1a')).toBe(-1)
        expect(compare('9', '1a')).toBe(-1)
    })

    it('puts undefined and null last, equal to each other', () => {
        expect(sortedAll([null, 2, 'a', 1])).toEqual([1, 2, 'a', null])
        expect(byValue(self)(undefined, null)).toBe(0)
        expect(byValue(self)(undefined, 0)).toBe(1)
        expect(byValue(self)('', null)).toBe(-1)
    })

    it('reverses numbers and text with descending, and still puts missing values last', () => {
        expect(sortedAll([null, 2, 'a', 10, 'b', '3'], { descending: true })).toEqual(['b', 'a', 10, '3', 2, null])
        expect(byValue(self, { descending: true })(undefined, 5)).toBe(1)
    })

    it('compares values without a text of their own as equal text', () => {
        expect(byValue(self)({ a: 1 }, { b: 2 })).toBe(0)
        expect(byValue(self)(['b'], ['a'])).toBe(1)
    })

    it('does not give NaN for infinite numbers', () => {
        expect(byValue(self)(Infinity, Infinity)).toBe(0)
        expect(byValue(self)(-Infinity, Infinity)).toBe(-1)
    })

    it('reads the value through get and chains with a tie-break', () => {
        const pages = [
            { meta: { href: '/c.html', rank: 1 } },
            { meta: { href: '/b.html' } },
            { meta: { href: '/a.html', rank: '1' } },
            { meta: { href: '/d.html', rank: 0 } },
        ]
        const byRank = byValue((page) => page.meta.rank)
        expect(pages.sort((a, b) => byRank(a, b) || byHref(a, b)).map((page) => page.meta.href))
            .toEqual(['/d.html', '/a.html', '/c.html', '/b.html'])
    })

    it('throws a TypeError when get is not a function', () => {
        expect(() => byValue('rank')).toThrow(TypeError)
        expect(() => byValue()).toThrow(/get must be a function/)
    })
})
