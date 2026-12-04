import { describe, it, expect, vi, afterEach } from 'vitest'
import {
    toDate,
    formatW3C,
    PUBLISHED_KEYS,
    UPDATED_KEYS,
    pageDate,
    orderDate,
    byDate,
    byOrderDate,
} from '../src/dates.js'

const utc = (...parts) => new Date(Date.UTC(parts[0], parts[1] - 1, ...parts.slice(2)))

describe('toDate', () => {
    it.each([
        ['a date', '2026-10-01', utc(2026, 10, 1)],
        ['a time without offset, as UTC (real bug 6)', '2026-10-01 09:30', utc(2026, 10, 1, 9, 30)],
        ['a T time without offset, as UTC', '2026-10-01T09:30', utc(2026, 10, 1, 9, 30)],
        ['seconds', '2026-10-01T09:30:15', utc(2026, 10, 1, 9, 30, 15)],
        ['a fraction, cut to milliseconds', '2026-10-01T09:30:15.1239Z', utc(2026, 10, 1, 9, 30, 15, 123)],
        ['a short fraction', '2026-10-01T09:30:15.5Z', utc(2026, 10, 1, 9, 30, 15, 500)],
        ['Z', '2026-10-01T09:30:00Z', utc(2026, 10, 1, 9, 30)],
        ['a positive offset', '2026-10-01T09:30:00+02:00', utc(2026, 10, 1, 7, 30)],
        ['a negative offset', '2026-10-01T09:30:00-05:30', utc(2026, 10, 1, 15, 0)],
        ['a space before the offset', '2026-10-01 09:30 +02:00', utc(2026, 10, 1, 7, 30)],
        ['surrounding whitespace', '  2026-10-01  ', utc(2026, 10, 1)],
        ['a leap day', '2028-02-29', utc(2028, 2, 29)],
        ['an offset that crosses the day', '2026-10-01T00:30:00+01:00', utc(2026, 9, 30, 23, 30)],
    ])('reads %s', (_, input, expected) => {
        expect(toDate(input)).toEqual(expected)
    })

    it.each([
        ['an impossible day (real bug 6)', '2026-02-30'],
        ['a non-leap Feb 29', '2026-02-29'],
        ['month 13', '2026-13-01'],
        ['month 0', '2026-00-10'],
        ['day 0', '2026-10-00'],
        ['hour 24', '2026-10-01T24:00'],
        ['minute 60', '2026-10-01T09:60'],
        ['second 60', '2026-10-01T09:30:60'],
        ['an offset hour 24', '2026-10-01T09:30:00+24:00'],
        ['an offset minute 60', '2026-10-01T09:30:00+02:60'],
        ['a German date', '1.10.2026'],
        ['a month only', '2026-10'],
        ['an hour without minutes', '2026-10-01T09'],
        ['an offset without colon', '2026-10-01T09:30:00+0200'],
        ['a lowercase z', '2026-10-01T09:30:00z'],
        ['text', 'yesterday'],
        ['an empty string', ''],
    ])('refuses %s', (_, input) => {
        expect(toDate(input)).toBeNull()
    })

    it.each([
        ['a number', 1790899200000],
        ['null', null],
        ['undefined', undefined],
        ['an object', { date: '2026-10-01' }],
        ['an invalid Date', new Date('nope')],
    ])('refuses %s', (_, input) => {
        expect(toDate(input)).toBeNull()
    })

    it('returns a valid Date as it is', () => {
        const date = utc(2026, 10, 1, 9, 30)
        expect(toDate(date)).toBe(date)
    })

    it('gives a YAML Date and a string of the same instant equal results', () => {
        expect(toDate(utc(2026, 10, 1))).toEqual(toDate('2026-10-01'))
        expect(toDate(utc(2026, 10, 1, 9, 30))).toEqual(toDate('2026-10-01 09:30'))
    })
})

describe('time zone independence', () => {
    const original = process.env.TZ
    afterEach(() => {
        if (original === undefined) delete process.env.TZ
        else process.env.TZ = original
    })

    const items = [
        { href: '/b.html', date: '2026-10-01 23:30' },
        { href: '/a.html', date: '2026-10-02 00:15' },
        { href: '/c.html', date: utc(2026, 10, 1, 12) },
        { href: '/d.html', date: '2026-10-01' },
    ]

    const run = () => ({
        parsed: toDate('2026-10-01 09:30').getTime(),
        formatted: formatW3C('2026-10-01 09:30'),
        order: [...items].sort(byDate((item) => item.date)).map((item) => item.href),
    })

    it('parses, formats and sorts the same in Los Angeles and Tokyo', () => {
        process.env.TZ = 'America/Los_Angeles'
        const losAngeles = run()
        process.env.TZ = 'Asia/Tokyo'
        const tokyo = run()
        expect(losAngeles).toEqual(tokyo)
        // And both equal what UTC-built dates give, whether or not the TZ
        // change reached this worker.
        expect(tokyo).toEqual({
            parsed: Date.UTC(2026, 9, 1, 9, 30),
            formatted: '2026-10-01T09:30:00Z',
            order: ['/d.html', '/c.html', '/b.html', '/a.html'],
        })
    })
})

describe('formatW3C', () => {
    it.each([
        ['UTC midnight as a day', utc(2026, 10, 1), '2026-10-01'],
        ['a date string as a day', '2026-10-01', '2026-10-01'],
        ['a time without milliseconds', utc(2026, 10, 1, 9, 30, 15, 250), '2026-10-01T09:30:15Z'],
        ['an offset in UTC', '2026-10-01T09:30:00+02:00', '2026-10-01T07:30:00Z'],
        ['an offset-less time as UTC', '2026-10-01 09:30', '2026-10-01T09:30:00Z'],
        ['an offset that lands on UTC midnight as a day', '2026-10-01T02:00:00+02:00', '2026-10-01'],
    ])('writes %s', (_, input, expected) => {
        expect(formatW3C(input)).toBe(expected)
    })

    it.each([
        ['an impossible day', '2026-02-30'],
        ['an invalid Date', new Date('nope')],
        ['null', null],
    ])('returns null for %s', (_, input) => {
        expect(formatW3C(input)).toBeNull()
    })
})

describe('key lists', () => {
    it('are the decided lists, without createdAt', () => {
        expect(PUBLISHED_KEYS).toEqual(['date', 'datePublished', 'published'])
        expect(UPDATED_KEYS).toEqual(['updated', 'updatedAt', 'lastmod', 'dateModified'])
        expect(PUBLISHED_KEYS).not.toContain('createdAt')
        expect(UPDATED_KEYS).not.toContain('createdAt')
    })

    it('are frozen', () => {
        expect(Object.isFrozen(PUBLISHED_KEYS)).toBe(true)
        expect(Object.isFrozen(UPDATED_KEYS)).toBe(true)
    })
})

describe('pageDate', () => {
    it.each(PUBLISHED_KEYS.map((key) => [key]))('reads the published date from %s', (key) => {
        expect(pageDate({ [key]: '2026-10-01' }, 'published', { warn: vi.fn() })).toEqual(utc(2026, 10, 1))
    })

    it.each(UPDATED_KEYS.map((key) => [key]))('reads the updated date from %s', (key) => {
        expect(pageDate({ [key]: '2026-10-01' }, 'updated', { warn: vi.fn() })).toEqual(utc(2026, 10, 1))
    })

    it('takes the first key in list order', () => {
        const meta = { published: '2026-01-01', datePublished: '2026-02-01', date: '2026-03-01' }
        expect(pageDate(meta, 'published')).toEqual(utc(2026, 3, 1))
        const updated = { dateModified: '2026-01-01', lastmod: '2026-02-01', updatedAt: '2026-03-01' }
        expect(pageDate(updated, 'updated')).toEqual(utc(2026, 3, 1))
    })

    it('skips an invalid earlier key, takes a valid later one and warns once with href, key and value', () => {
        const warn = vi.fn()
        const meta = { href: '/post.html', date: '2026-02-30', datePublished: '2026-10-01' }
        expect(pageDate(meta, 'published', { warn })).toEqual(utc(2026, 10, 1))
        expect(warn).toHaveBeenCalledTimes(1)
        expect(warn).toHaveBeenCalledWith(
            '/post.html: ignoring date "2026-02-30", expected a date like 2026-10-01 or 2026-10-01T09:30:00Z',
        )
    })

    it('warns once per invalid value and returns null when none is valid', () => {
        const warn = vi.fn()
        const meta = { href: '/post.html', updated: 'soon', updatedAt: 7, lastmod: new Date('nope') }
        expect(pageDate(meta, 'updated', { warn })).toBeNull()
        expect(warn.mock.calls.map(([message]) => message)).toEqual([
            '/post.html: ignoring updated "soon", expected a date like 2026-10-01 or 2026-10-01T09:30:00Z',
            '/post.html: ignoring updatedAt 7, expected a date like 2026-10-01 or 2026-10-01T09:30:00Z',
            '/post.html: ignoring lastmod an invalid date, expected a date like 2026-10-01 or 2026-10-01T09:30:00Z',
        ])
    })

    it('does not read keys after the first valid one', () => {
        const warn = vi.fn()
        expect(pageDate({ date: '2026-10-01', published: 'nope' }, 'published', { warn })).toEqual(utc(2026, 10, 1))
        expect(warn).not.toHaveBeenCalled()
    })

    it('skips absent, null and blank values silently', () => {
        const warn = vi.fn()
        const meta = { date: null, datePublished: '  ', published: '2026-10-01' }
        expect(pageDate(meta, 'published', { warn })).toEqual(utc(2026, 10, 1))
        expect(pageDate({}, 'published', { warn })).toBeNull()
        expect(pageDate(undefined, 'updated', { warn })).toBeNull()
        expect(warn).not.toHaveBeenCalled()
    })

    // `published: true` / `false` is the draft flag of many sites.
    it.each([[true], [false]])('skips a boolean %s silently and tries the next key', (flag) => {
        const warn = vi.fn()
        expect(pageDate({ href: '/a.html', date: flag, published: '2026-10-01' }, 'published', { warn }))
            .toEqual(utc(2026, 10, 1))
        expect(pageDate({ href: '/a.html', published: flag }, 'published', { warn })).toBeNull()
        expect(pageDate({ href: '/a.html', updated: flag, lastmod: '2026-10-01' }, 'updated', { warn }))
            .toEqual(utc(2026, 10, 1))
        expect(warn).not.toHaveBeenCalled()
    })

    it('still warns about every other value that is no date next to a boolean', () => {
        const warn = vi.fn()
        expect(pageDate({ href: '/a.html', date: 0, datePublished: 'yes', published: true }, 'published', { warn }))
            .toBeNull()
        expect(warn.mock.calls.map(([message]) => message)).toEqual([
            '/a.html: ignoring date 0, expected a date like 2026-10-01 or 2026-10-01T09:30:00Z',
            '/a.html: ignoring datePublished "yes", expected a date like 2026-10-01 or 2026-10-01T09:30:00Z',
        ])
    })

    it('never reads createdAt', () => {
        const warn = vi.fn()
        const read = vi.fn(() => utc(2026, 10, 1))
        const meta = Object.defineProperty({}, 'createdAt', { get: read, enumerable: true })
        expect(pageDate(meta, 'published', { warn })).toBeNull()
        expect(pageDate(meta, 'updated', { warn })).toBeNull()
        expect(read).not.toHaveBeenCalled()
    })

    it('gives a YAML Date and a string of the same instant equal results', () => {
        expect(pageDate({ date: utc(2026, 10, 1) }, 'published'))
            .toEqual(pageDate({ date: '2026-10-01' }, 'published'))
    })

    it('names a page without href in the warning', () => {
        const warn = vi.fn()
        pageDate({ date: 'nope' }, 'published', { warn })
        expect(warn.mock.calls[0][0]).toMatch(/^a page without href: ignoring date "nope"/)
    })

    it('warns through console.warn by default', () => {
        const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        try {
            pageDate({ href: '/x.html', date: 'nope' }, 'published')
            expect(spy).toHaveBeenCalledTimes(1)
        } finally {
            spy.mockRestore()
        }
    })

    it.each([['created'], [undefined], ['toString'], ['constructor']])('throws a TypeError for kind %s', (kind) => {
        expect(() => pageDate({}, kind)).toThrow(TypeError)
        expect(() => pageDate({}, kind)).toThrow(/kind must be 'published' or 'updated'/)
    })
})

describe('byDate', () => {
    const items = [
        { href: '/none.html' },
        { href: '/new.html', date: '2026-10-03' },
        { href: '/bad.html', date: '2026-02-30' },
        { href: '/old.html', date: utc(2026, 10, 1) },
        { href: '/mid.html', date: '2026-10-02 09:30' },
    ]
    const get = (item) => item.date
    const hrefs = (list) => list.map((item) => item.href)

    it('sorts oldest first, unusable dates last', () => {
        const sorted = [...items].sort(byDate(get))
        expect(hrefs(sorted).slice(0, 3)).toEqual(['/old.html', '/mid.html', '/new.html'])
        expect(hrefs(sorted).slice(3).sort()).toEqual(['/bad.html', '/none.html'])
    })

    it('sorts newest first with descending, unusable dates still last', () => {
        const sorted = [...items].sort(byDate(get, { descending: true }))
        expect(hrefs(sorted).slice(0, 3)).toEqual(['/new.html', '/mid.html', '/old.html'])
        expect(hrefs(sorted).slice(3).sort()).toEqual(['/bad.html', '/none.html'])
    })

    it('compares equal dates and two unusable dates as 0', () => {
        const compare = byDate(get)
        expect(compare({ date: '2026-10-01' }, { date: utc(2026, 10, 1) })).toBe(0)
        expect(compare({}, { date: 'nope' })).toBe(0)
        expect(byDate(get, { descending: true })({}, {})).toBe(0)
    })

    it('puts an unusable date after a usable one from either side', () => {
        const compare = byDate(get, { descending: true })
        expect(compare({}, { date: '2026-10-01' })).toBeGreaterThan(0)
        expect(compare({ date: '2026-10-01' }, {})).toBeLessThan(0)
    })

    it('throws a TypeError without a getter', () => {
        expect(() => byDate()).toThrow(TypeError)
        expect(() => byDate('date')).toThrow(/get must be a function/)
    })
})

const LIST = [2024, 1, 7]
const HINT = 'expected a date like 2026-10-01 or 2026-10-01T09:30:00Z'

describe('orderDate', () => {
    // The date and the warnings of one read.
    const read = (meta) => {
        const warnings = []
        const date = orderDate({ href: '/a.html', ...meta }, { warn: (message) => warnings.push(message) })
        return { date: date?.toISOString() ?? null, warnings }
    }

    it.each(PUBLISHED_KEYS.map((key) => [key]))('takes the published date under %s before createdAt', (key) => {
        expect(read({ [key]: '2024-01-07', createdAt: '2024-01-02' }))
            .toEqual({ date: '2024-01-07T00:00:00.000Z', warnings: [] })
    })

    it('falls back to createdAt, as text or as a Date', () => {
        expect(read({ createdAt: '2024-01-02' })).toEqual({ date: '2024-01-02T00:00:00.000Z', warnings: [] })
        expect(read({ createdAt: utc(2024, 1, 2, 9, 30) })).toEqual({ date: '2024-01-02T09:30:00.000Z', warnings: [] })
    })

    it('reads a time without an offset as UTC', () => {
        expect(read({ createdAt: '2024-01-02 23:30' }).date).toBe('2024-01-02T23:30:00.000Z')
        expect(read({ date: '2024-01-02T23:30' }).date).toBe('2024-01-02T23:30:00.000Z')
    })

    it('is null without any date, silently', () => {
        expect(read({})).toEqual({ date: null, warnings: [] })
        expect(read({ createdAt: null, date: '' })).toEqual({ date: null, warnings: [] })
        expect(orderDate(undefined, { warn: vi.fn() })).toBeNull()
        expect(orderDate(null, { warn: vi.fn() })).toBeNull()
    })

    it('warns about a published value it cannot read and goes on to createdAt', () => {
        expect(read({ date: '5.1.2024', createdAt: '2024-01-07' })).toEqual({
            date: '2024-01-07T00:00:00.000Z',
            warnings: [`/a.html: ignoring date "5.1.2024", ${HINT}`],
        })
    })

    it.each([
        ['other text', 'not-a-date', '"not-a-date"'],
        ['a day that does not exist', '2024-02-30', '"2024-02-30"'],
        ['a worded date', 'January 15, 2025', '"January 15, 2025"'],
        ['an empty text', '', '""'],
        ['a number', 1704067200000, '1704067200000'],
        ['a boolean', true, 'true'],
        ['an invalid Date', new Date('x'), 'an invalid date'],
    ])('warns about a createdAt that is %s', (_, createdAt, shown) => {
        expect(read({ createdAt })).toEqual({
            date: null,
            warnings: [`/a.html: ignoring createdAt ${shown}, ${HINT}`],
        })
    })

    // Core copies an authored `date` into `createdAt`: one value, one warning.
    it('warns once when createdAt is the unreadable date itself', () => {
        expect(read({ date: 'March 3, 2024', createdAt: 'March 3, 2024' })).toEqual({
            date: null,
            warnings: [`/a.html: ignoring date "March 3, 2024", ${HINT}`],
        })
    })

    // `pageDate` skips a boolean silently, so nothing has named it yet.
    it('warns once, about createdAt, when a boolean date was copied into it', () => {
        expect(read({ date: true, createdAt: true })).toEqual({
            date: null,
            warnings: [`/a.html: ignoring createdAt true, ${HINT}`],
        })
    })

    it('warns about a boolean createdAt next to the draft flag', () => {
        expect(read({ published: false, createdAt: false }).warnings)
            .toEqual([`/a.html: ignoring createdAt false, ${HINT}`])
        expect(read({ date: false, createdAt: false }).warnings)
            .toEqual([`/a.html: ignoring createdAt false, ${HINT}`])
    })

    it.each([
        ['other text', 'not-a-date', '"not-a-date"'],
        ['a number', 20240107, '20240107'],
        ['a list', LIST, '[2024,1,7]'],
    ])('warns once in total when the unreadable date copied into createdAt is %s', (_, value, shown) => {
        expect(read({ date: value, createdAt: value }).warnings)
            .toEqual([`/a.html: ignoring date ${shown}, ${HINT}`])
    })

    it('warns about a blank createdAt even when date is the same blank text', () => {
        expect(read({ date: '', createdAt: '' }).warnings).toEqual([`/a.html: ignoring createdAt "", ${HINT}`])
    })

    it('warns about an unreadable date and an unreadable createdAt of its own, each once', () => {
        expect(read({ date: 'soon', createdAt: 'later' }).warnings).toEqual([
            `/a.html: ignoring date "soon", ${HINT}`,
            `/a.html: ignoring createdAt "later", ${HINT}`,
        ])
    })

    it('does not look at createdAt when a published date is there', () => {
        expect(read({ date: '2024-01-07', createdAt: 'later' }))
            .toEqual({ date: '2024-01-07T00:00:00.000Z', warnings: [] })
    })

    it('skips the draft flag silently', () => {
        expect(read({ published: false, createdAt: '2024-01-02' }))
            .toEqual({ date: '2024-01-02T00:00:00.000Z', warnings: [] })
        expect(read({ published: true })).toEqual({ date: null, warnings: [] })
        expect(read({ published: false })).toEqual({ date: null, warnings: [] })
        expect(read({ date: false, datePublished: true, published: false, createdAt: null }))
            .toEqual({ date: null, warnings: [] })
    })

    it('names a page without href in the createdAt warning', () => {
        const warn = vi.fn()
        orderDate({ createdAt: 'nope' }, { warn })
        expect(warn).toHaveBeenCalledWith(`a page without href: ignoring createdAt "nope", ${HINT}`)
    })

    it('warns through console.warn by default', () => {
        const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        orderDate({ href: '/a.html', createdAt: 'nope' })
        expect(spy).toHaveBeenCalledWith(`/a.html: ignoring createdAt "nope", ${HINT}`)
        spy.mockRestore()
    })
})

describe('byOrderDate', () => {
    // A pagesData item (named apart from test-utils' `page`, which reads built HTML).
    const entry = (name, meta = {}) => ({ meta: { href: `/${name}.html`, ...meta } })
    const hrefs = (items) => items.map((item) => (item.meta ?? item).href)
    // Every order of the input gives the same result.
    const permutations = (items) => (items.length < 2
        ? [items]
        : items.flatMap((item, index) => permutations(items.toSpliced(index, 1)).map((rest) => [item, ...rest])))
    const sortedAll = (items, options) => {
        const results = permutations(items)
            .map((order) => hrefs(order.sort(byOrderDate({ warn: vi.fn(), ...options }))))
        expect(new Set(results.map((result) => result.join())).size).toBe(1)
        return results[0]
    }

    const pages = [
        entry('created', { createdAt: '2024-03-01' }),
        entry('dated', { date: '2024-01-01', createdAt: '2024-12-01' }),
        entry('published', { datePublished: '2024-02-01T10:00:00+02:00' }),
        entry('none-b'),
        entry('none-a', { createdAt: 'nope' }),
    ]

    it('orders oldest first, pages without a date last, by href', () => {
        expect(sortedAll(pages)).toEqual(
            ['/dated.html', '/published.html', '/created.html', '/none-a.html', '/none-b.html'],
        )
    })

    it('orders newest first with descending, pages without a date still last, by href ascending', () => {
        expect(sortedAll(pages, { descending: true })).toEqual(
            ['/created.html', '/published.html', '/dated.html', '/none-a.html', '/none-b.html'],
        )
    })

    it('orders pages of the same moment by href, in both directions', () => {
        const same = [
            entry('c', { date: '2024-01-01' }),
            entry('a', { createdAt: '2024-01-01T00:00:00Z' }),
            entry('b', { published: utc(2024, 1, 1) }),
        ]
        expect(sortedAll(same)).toEqual(['/a.html', '/b.html', '/c.html'])
        expect(sortedAll(same, { descending: true })).toEqual(['/a.html', '/b.html', '/c.html'])
    })

    it('takes metas as well as pages', () => {
        const metas = [{ href: '/b.html', date: '2024-01-02' }, { href: '/a.html', date: '2024-01-03' }, { href: '/c.html' }]
        expect(sortedAll(metas)).toEqual(['/b.html', '/a.html', '/c.html'])
    })

    it('reads a page once, however often it is compared and in however many lists', () => {
        const warn = vi.fn()
        const compare = byOrderDate({ warn })
        const many = ['e', 'c', 'a', 'd', 'b'].map((name) => entry(name, { date: 'soon', createdAt: 'later' }))
        many.toSorted(compare)
        many.toReversed().sort(compare)
        expect(warn).toHaveBeenCalledTimes(10)
        expect(new Set(warn.mock.calls.map(([message]) => message)).size).toBe(10)
    })

    it('reads no date while an earlier comparator decides', () => {
        const warn = vi.fn()
        const byDateThenHref = byOrderDate({ warn })
        const byRank = (a, b) => a.meta.rank - b.meta.rank
        const ranked = [entry('b', { rank: 2, date: 'soon' }), entry('a', { rank: 1, date: 'soon' })]
        expect(hrefs(ranked.sort((a, b) => byRank(a, b) || byDateThenHref(a, b)))).toEqual(['/a.html', '/b.html'])
        expect(warn).not.toHaveBeenCalled()
    })

    it('does not throw for items that are no pages', () => {
        expect(() => [null, entry('a'), undefined, {}, 'text'].sort(byOrderDate({ warn: vi.fn() }))).not.toThrow()
    })

    it('warns through console.warn by default', () => {
        const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        ;[entry('a', { createdAt: 'nope' }), entry('b', { createdAt: '2024-01-01' })].sort(byOrderDate())
        expect(spy).toHaveBeenCalledWith(`/a.html: ignoring createdAt "nope", ${HINT}`)
        spy.mockRestore()
    })
})
