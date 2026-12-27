import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { killSurvivors, killTree, npmErrorLines } from '../src/process.js'

const HANG = 'setInterval(() => {}, 1000)'
// Starts a child of its own, prints its pid and hangs like it.
const PARENT = `
    const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(HANG)}])
    child.on('spawn', () => console.log(child.pid))
    ${HANG}
`

// Like PARENT, but exits by itself and leaves its child running.
const LEAVER = `
    const { spawn } = require('node:child_process')
    const child = spawn(process.execPath, ['-e', ${JSON.stringify(HANG)}], { stdio: 'ignore' })
    child.on('spawn', () => {
        console.log(child.pid)
        child.unref()
    })
`

const started = new Set()

// A real node child running `code`; ended after the test whatever happens.
const node = (code, options = {}) => {
    const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'], ...options })
    if (child.pid) started.add(child.pid)
    return child
}

const isAlive = (pid) => {
    try {
        process.kill(pid, 0)
        return true
    } catch {
        return false
    }
}

const gone = (pid) => vi.waitFor(() => expect(isAlive(pid)).toBe(false), { timeout: 3000 })

// The pid of the grandchild, once `PARENT` or `LEAVER` has printed it.
const grandchildOf = async (child) => {
    const [chunk] = await once(child.stdout, 'data')
    const pid = Number(chunk)
    started.add(pid)
    return pid
}

afterEach(() => {
    vi.restoreAllMocks()
    for (const pid of started) {
        if (isAlive(pid)) process.kill(pid, 'SIGKILL')
    }
    started.clear()
})

describe.skipIf(process.platform === 'win32')('killTree on POSIX', () => {
    it('ends a detached child and what it started', async () => {
        const child = node(PARENT, { detached: true })
        const grandchild = await grandchildOf(child)
        expect(isAlive(grandchild)).toBe(true)

        const exited = once(child, 'exit')
        killTree(child)

        expect(await exited).toEqual([null, 'SIGKILL'])
        await gone(grandchild)
    })

    it('sends the signal it is given', async () => {
        const child = node(PARENT, { detached: true })
        const grandchild = await grandchildOf(child)

        const exited = once(child, 'exit')
        killTree(child, { signal: 'SIGTERM' })

        expect(await exited).toEqual([null, 'SIGTERM'])
        await gone(grandchild)
    })

    it('ends a child without a group of its own alone', async () => {
        const child = node(PARENT)
        const grandchild = await grandchildOf(child)

        const exited = once(child, 'exit')
        killTree(child)

        expect(await exited).toEqual([null, 'SIGKILL'])
        expect(isAlive(grandchild)).toBe(true)
    })

    it.each([
        ['exited', '', undefined],
        ['was killed', HANG, 'SIGKILL'],
    ])('signals nothing once the child %s', async (_, code, signal) => {
        const child = node(code, { detached: true })
        const exited = once(child, 'exit')
        if (signal) child.kill(signal)
        await exited

        const kill = vi.spyOn(process, 'kill')
        const killChild = vi.spyOn(child, 'kill')
        killTree(child)

        expect(kill).not.toHaveBeenCalled()
        expect(killChild).not.toHaveBeenCalled()
    })

    it('signals nothing for a child that never started', async () => {
        const child = spawn('/no/such/command', { detached: true })
        const failed = once(child, 'error')
        const kill = vi.spyOn(process, 'kill')
        const killChild = vi.spyOn(child, 'kill')

        killTree(child)

        expect(kill).not.toHaveBeenCalled()
        expect(killChild).not.toHaveBeenCalled()
        const [error] = await failed
        expect(error.code).toBe('ENOENT')
    })
})

describe('killTree on Windows', () => {
    const running = (over = {}) => ({ pid: 4321, exitCode: null, signalCode: null, kill: vi.fn(), ...over })

    it('ends the tree with taskkill by its absolute path, without a shell or a group', () => {
        const kill = vi.spyOn(process, 'kill')
        const run = vi.fn(() => new EventEmitter())
        const child = running()

        killTree(child, { platform: 'win32', spawn: run })

        expect(run).toHaveBeenCalledExactlyOnceWith(
            expect.stringMatching(/^[A-Z]:\\.+\\System32\\taskkill\.exe$/i),
            ['/pid', '4321', '/T', '/F'],
            { stdio: 'ignore', shell: false, windowsHide: true },
        )
        expect(kill).not.toHaveBeenCalled()
        expect(child.kill).not.toHaveBeenCalled()
    })

    it('ends the child alone when taskkill cannot start', () => {
        const taskkill = new EventEmitter()
        const child = running()
        killTree(child, { platform: 'win32', spawn: () => taskkill })
        taskkill.emit('error', new Error('spawn taskkill ENOENT'))
        expect(child.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL')

        const other = running()
        killTree(other, { platform: 'win32', spawn: () => { throw new Error('spawn EPERM') } })
        expect(other.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL')
    })

    it.each([
        ['exited', { exitCode: 0 }],
        ['was killed', { signalCode: 'SIGKILL' }],
        ['never started', { pid: undefined }],
    ])('starts no taskkill for a child that %s', (_, state) => {
        const run = vi.fn()
        killTree(running(state), { platform: 'win32', spawn: run })
        expect(run).not.toHaveBeenCalled()
    })
})

describe.skipIf(process.platform === 'win32')('killSurvivors on POSIX', () => {
    it('ends what an exited child left behind and says when nothing is left', async () => {
        const child = node(LEAVER, { detached: true })
        const exited = once(child, 'exit')
        const grandchild = await grandchildOf(child)
        expect(await exited).toEqual([0, null])
        expect(isAlive(grandchild)).toBe(true)

        expect(killSurvivors(child)).toBe(true)

        await gone(grandchild)
        expect(killSurvivors(child)).toBe(false)
    })

    it('sends SIGKILL to the group of the child and nothing else', () => {
        const kill = vi.spyOn(process, 'kill').mockReturnValue(true)
        expect(killSurvivors({ pid: 4321, exitCode: 0, signalCode: null })).toBe(true)
        expect(kill).toHaveBeenCalledExactlyOnceWith(-4321, 'SIGKILL')
    })

    it('is false for a child that left nothing behind', async () => {
        const child = node('', { detached: true })
        await once(child, 'exit')
        expect(killSurvivors(child)).toBe(false)
    })

    it('signals nothing for a child that never started', async () => {
        const child = spawn('/no/such/command', { detached: true })
        await once(child, 'error')
        const kill = vi.spyOn(process, 'kill')

        expect(killSurvivors(child)).toBe(false)
        expect(kill).not.toHaveBeenCalled()
    })
})

describe('killSurvivors on Windows', () => {
    it('signals nothing', () => {
        const kill = vi.spyOn(process, 'kill')
        expect(killSurvivors({ pid: 4321, exitCode: 0, signalCode: null }, { platform: 'win32' })).toBe(false)
        expect(kill).not.toHaveBeenCalled()
    })
})

describe('npmErrorLines', () => {
    it('gives npm\'s error lines without prefix, blanks and other output', () => {
        expect(npmErrorLines([
            'npm warn deprecated old@1.0.0: use new',
            'npm error code E404',
            'npm error 404 Not Found - GET https://registry.npmjs.org/nope',
            'npm error',
            'npm error ',
            'npm error   404  \'nope@*\' is not in this registry.  ',
            'added 3 packages',
            '',
        ].join('\n'))).toEqual([
            'code E404',
            '404 Not Found - GET https://registry.npmjs.org/nope',
            '404  \'nope@*\' is not in this registry.',
        ])
    })

    it('reads the prefix of older npm versions', () => {
        expect(npmErrorLines('npm ERR! code ENOTFOUND\nnpm ERR!\nnpm ERR! network down\n'))
            .toEqual(['code ENOTFOUND', 'network down'])
    })

    it('ends before the pointer to the debug log, also when its path follows on a line of its own', () => {
        expect(npmErrorLines('npm error network down\nnpm error A complete log of this run can be found in: /home/me/x.log\n'))
            .toEqual(['network down'])
        expect(npmErrorLines([
            'npm ERR! network down',
            '',
            'npm ERR! A complete log of this run can be found in:',
            'npm ERR!     /home/me/.npm/_logs/x-debug-0.log',
        ].join('\n'))).toEqual(['network down'])
    })

    it('ends before npm\'s note that it could not write a debug log', () => {
        expect(npmErrorLines([
            'npm error network down',
            'npm error Log files were not written due to an error writing to the directory: /home/me/.npm/_logs',
            'npm error You can rerun the command with `--loglevel=verbose` to see the logs in your terminal',
        ].join('\n'))).toEqual(['network down'])
    })

    it('reads CRLF output and a Buffer', () => {
        expect(npmErrorLines('npm error code E500\r\nnpm error\r\nnpm error down\r\n')).toEqual(['code E500', 'down'])
        expect(npmErrorLines(Buffer.from('npm error down\n'))).toEqual(['down'])
    })

    it('takes only lines that start with the whole prefix', () => {
        expect(npmErrorLines('  npm error indented\nnpm errors: 3\nsaid npm error x\n')).toEqual([])
    })

    it.each([undefined, null, '', 'all good\n'])('is empty for %j', (output) => {
        expect(npmErrorLines(output)).toEqual([])
    })
})
