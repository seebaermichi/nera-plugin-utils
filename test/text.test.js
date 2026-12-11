import { describe, it, expect } from 'vitest'
import { withLineEndingsOf } from '../src/text.js'

describe('withLineEndingsOf', () => {
    it('gives the rendered text CRLF when the source has it', () => {
        expect(withLineEndingsOf('a: 1\r\nb: 2\r\n', 'a: 1\nb: 2\nc: 3\n')).toBe('a: 1\r\nb: 2\r\nc: 3\r\n')
    })

    it('returns the rendered text itself for an LF source', () => {
        const rendered = 'a: 1\nc: 3\n'
        expect(withLineEndingsOf('a: 1\nb: 2\n', rendered)).toBe(rendered)
    })

    it('returns the rendered text itself for a source without a line break', () => {
        expect(withLineEndingsOf('', 'a: 1\n')).toBe('a: 1\n')
        expect(withLineEndingsOf('a: 1', 'a: 1\nb: 2\n')).toBe('a: 1\nb: 2\n')
    })

    it('decides by the first line break of a mixed source', () => {
        expect(withLineEndingsOf('a\r\nb\nc\n', 'x\ny\n')).toBe('x\r\ny\r\n')
        expect(withLineEndingsOf('a\nb\r\nc\r\n', 'x\ny\n')).toBe('x\ny\n')
    })

    it('never doubles a carriage return the rendered text already has', () => {
        expect(withLineEndingsOf('a\r\n', 'x\r\ny\n')).toBe('x\r\ny\r\n')
    })

    it('keeps a rendered text without a final line break as it is', () => {
        expect(withLineEndingsOf('a\r\nb', 'x\ny')).toBe('x\r\ny')
    })
})
