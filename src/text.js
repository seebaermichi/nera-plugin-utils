/**
 * Text helpers for tools that rewrite a file a user owns, shared by every
 * Nera plugin and tool (`@nera-static/plugin-utils/text`).
 */

const LINE_BREAK = /\r?\n/
const LINE_BREAKS = /\r?\n/g
const CRLF = '\r\n'

/**
 * `rendered` in the line endings of `source`, the text it was rendered
 * from: CRLF when the first line break of `source` is one, so a file from a
 * Windows checkout stays as it is; otherwise `rendered` itself, also for a
 * `source` without a line break. A `rendered` that already has CRLF keeps
 * it (never `\r\r\n`).
 *
 * @param {string} source the text as the file had it
 * @param {string} rendered the new text, as a serializer wrote it (LF)
 * @returns {string}
 */
export function withLineEndingsOf(source, rendered) {
    return LINE_BREAK.exec(source)?.[0] === CRLF ? rendered.replace(LINE_BREAKS, CRLF) : rendered
}
