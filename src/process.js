/**
 * Helpers for tools that run child processes, npm above all, shared by every
 * Nera plugin and tool (`@nera-static/plugin-utils/process`).
 */

import { spawn as nodeSpawn } from 'node:child_process'
import path from 'node:path'

// By its absolute path: Windows looks for a bare command name in the working
// directory before PATH, so a `taskkill.exe` there would run instead.
const TASKKILL = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')

const LINE_BREAK = /\r?\n/

// The prefix of npm's own error lines, today's and that of older versions. An
// empty line has nothing after it.
const NPM_ERROR_PREFIX = /^npm (?:error|ERR!)(?:\s+|$)/

// What npm ends an error with: where its debug log is, or why there is none.
const NPM_LOG_POINTER = /^(?:A complete log of this run|Log files were not written)/

function killWindowsTree(child, signal, spawn) {
    const killChild = () => child.kill(signal)
    try {
        spawn(TASKKILL, ['/pid', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
            shell: false,
            windowsHide: true,
        }).on('error', killChild)
    } catch {
        killChild()
    }
}

/**
 * Sends `signal` to a child process and everything it started. On POSIX that
 * is the child's process group, so spawn it with `detached: true`; a child
 * that leads no group is signalled alone. On Windows `taskkill /T /F` ends
 * the process tree, always by force, whatever `signal` says; when `taskkill`
 * cannot start, the child alone is ended.
 *
 * Does nothing for a child that never started or whose exit Node has already
 * reported: its pid may belong to another process by then. What such a child
 * left behind keeps running, and holds back `close` while it has the child's
 * piped output. It does not wait either, so listen for the child's `exit` or
 * `close`.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @param {object} [options]
 * @param {NodeJS.Signals} [options.signal]
 * @param {NodeJS.Platform} [options.platform] injected in tests
 * @param {typeof nodeSpawn} [options.spawn] starts `taskkill`; injected in tests
 * @returns {void}
 */
export function killTree(child, { signal = 'SIGKILL', platform = process.platform, spawn = nodeSpawn } = {}) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
    if (platform === 'win32') {
        killWindowsTree(child, signal, spawn)
        return
    }
    try {
        process.kill(-child.pid, signal)
    } catch {
        // No group of that id: the child was not spawned `detached`.
        child.kill(signal)
    }
}

/**
 * What npm itself says went wrong: its `npm error` lines (`npm ERR!` in older
 * versions) without that prefix, trimmed and without the empty ones. They end
 * before the pointer to npm's debug log, whose path helps nobody who reads the
 * message elsewhere. The first line is often `code E404` or the like.
 *
 * @param {unknown} output npm's stderr, or its stdout and stderr together; a
 *     string or a Buffer, `null` and `undefined` are empty
 * @returns {string[]} `[]` when npm printed no error line
 */
export function npmErrorLines(output) {
    const lines = String(output ?? '').split(LINE_BREAK)
        .filter((line) => NPM_ERROR_PREFIX.test(line))
        .map((line) => line.replace(NPM_ERROR_PREFIX, '').trim())
        .filter(Boolean)
    const pointer = lines.findIndex((line) => NPM_LOG_POINTER.test(line))
    return pointer === -1 ? lines : lines.slice(0, pointer)
}
