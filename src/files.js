/**
 * Listing the files under a folder, and telling whether a path stays inside
 * one, shared by every Nera plugin and tool (`@nera-static/plugin-utils/files`).
 *
 * One walker for the two ways `@nera-static/core` lists files: the pages
 * folder (dotfiles skipped, names relative to the folder, as the
 * `fs-readdir-recursive` package did) and an assets folder (dotfiles kept,
 * absolute paths). Both orders are the same: depth first, the entries of each
 * folder sorted by their bytes, as libuv's `readdir` returns them on POSIX.
 */
import fs from 'node:fs'
import path from 'node:path'
import { isInside } from './urls.js'

// How many links one path may pass through before it counts as a loop, the
// limit Linux puts on a path lookup (`MAXSYMLINKS`).
const MAX_LINKS = 40

// The absolute form of `target` without normalising it: `path.resolve` would
// fold `link/..` lexically, while the file system follows `link` first and
// then goes up from where it points.
const absolute = (target) => path.isAbsolute(target) ? target : `${process.cwd()}${path.sep}${target}`

// Where `target` leads on this file system, as the operating system resolves
// it (`realpath(3)`, so `link/..` goes up from the link's target), also when
// it does not exist: a missing path is the real path of its nearest existing
// ancestor plus the rest, and a dangling link is followed to where it points.
// `null` when that cannot be told (a link loop, an unreadable link).
function realTarget(target, links = 0) {
    try {
        return fs.realpathSync.native(target)
    } catch {
        // Missing, dangling, looping or unreadable: resolve it by hand below.
    }
    let stat
    try {
        stat = fs.lstatSync(target, { throwIfNoEntry: false })
    } catch {
        return null
    }
    const parent = path.dirname(target)
    if (stat?.isSymbolicLink()) {
        if (links >= MAX_LINKS) return null
        const folder = parent === target ? target : realTarget(parent, links)
        if (folder === null) return null
        let link
        try {
            link = fs.readlinkSync(target)
        } catch {
            return null
        }
        const next = path.isAbsolute(link) ? link : `${folder}${path.sep}${link}`
        return realTarget(next, links + 1)
    }
    if (parent === target) return target
    const realParent = realTarget(parent, links)
    return realParent === null ? null : path.join(realParent, path.basename(target))
}

/**
 * Whether `target` lies inside the folder `root` (or is `root` itself) once
 * symbolic links are followed on both sides, so a link that points out of
 * `root` is outside, and macOS's `/var` → `/private/var` is no escape. A
 * path that does not exist is checked too, before anything opens it: it is
 * the real path of its nearest existing ancestor plus the rest, and a
 * dangling link counts where it points. `..` segments are followed as the
 * file system follows them, after the link before them. A link loop, or a
 * link that cannot be read, is outside. Relative paths resolve against the
 * working directory.
 *
 * Use it before reading a file named by someone you do not trust (a page's
 * `layout:`, a Pug `include`, a configured folder), so a `..` or a link
 * cannot reach a file outside the site.
 *
 * @param {string} root the folder `target` must stay in
 * @param {string} target the path to check
 * @returns {boolean}
 * @example isInsideReal('/site', '/site/views/../../etc/passwd') // false
 */
export function isInsideReal(root, target) {
    const realRoot = realTarget(absolute(root))
    const real = realTarget(absolute(target))
    return realRoot !== null && real !== null && isInside(realRoot, real)
}

// Byte order of two entry names, the order libuv's `scandir` sorts by
// (`strcmp`), so the result is the same on every file system and platform.
const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))

// The extensions a file may have, from the `ext` option.
const extensionList = (ext) => {
    if (ext === undefined) return null
    return Array.isArray(ext) ? ext : [ext]
}

/**
 * Every file under `dir`, depth first, the entries of each folder in byte
 * order. Symbolic links are followed: a linked file is listed under the link's
 * name, a linked folder is walked, a dangling link is skipped, and a link back
 * to a folder that is already being walked (an ancestor, or the folder
 * itself) is not walked again, so a loop ends. With `symlinks: false` no link
 * below `dir` is followed or even stat'ed through: a linked folder is not
 * entered and a linked file is not listed, which is what a walk over an
 * untrusted checkout needs (`dir` itself is still resolved, as the caller
 * chose it). Only regular files are listed; sockets, FIFOs and devices are
 * not. A `dir` that does not exist or is no folder gives `[]`. With `within`,
 * nothing whose real path leaves that folder is listed or entered (checked
 * with `isInsideReal`), `dir` included: a link out of the folder is skipped
 * like a dangling one. `onSkip` hears of each such skip: once per link (or
 * for `dir` itself), with the absolute path as the walk met it, under the
 * link's name, also when a second inside link leads to it again. Only the
 * path is passed; the target is never stat'ed or read, so a skipped link to
 * a file is reported whatever `ext` asks for.
 *
 * @param {string} dir the folder to walk
 * @param {object} [options]
 * @param {boolean} [options.dotfiles=false] list entries whose name starts
 *     with `.`; when `false`, a dot folder is not entered either
 * @param {string|string[]} [options.ext] keep only files with this extension
 *     (or one of these), compared exactly with `path.extname`: `'.md'`, not
 *     `'md'`, and `'.MD'` is another extension
 * @param {boolean} [options.relative=false] paths relative to `dir` (with the
 *     platform separator) instead of absolute ones
 * @param {boolean} [options.symlinks=true] follow symbolic links; when
 *     `false`, every link below `dir` is skipped (decided by `lstat`, never
 *     by its target)
 * @param {string} [options.within] list and enter only what lies inside
 *     this folder once links are followed; without it nothing is checked
 * @param {(abs: string) => void} [options.onSkip] called with the absolute
 *     path of each entry (or `dir`) skipped because it leaves `within`
 * @returns {string[]}
 * @example walkFiles('pages', { relative: true }) // ['blog/a.md', 'index.md']
 */
export function walkFiles(dir, { dotfiles = false, ext, relative = false, symlinks = true, within, onSkip } = {}) {
    const root = path.resolve(dir)
    const extensions = extensionList(ext)
    const files = []
    const keep = (name) => !extensions || extensions.includes(path.extname(name))
    const add = (full) => files.push(relative ? path.relative(root, full) : full)
    const allowed = (full) => within === undefined || isInsideReal(within, full)
    // Links already reported, by where the link itself lies (its folder's
    // real path plus its name), so a second way to it does not report it again.
    const skipped = new Set()
    const skip = (full, location) => {
        if (!onSkip || skipped.has(location)) return
        skipped.add(location)
        onSkip(full)
    }

    // Without links nothing can loop, and the entry's own type (`lstat`,
    // which the Dirent carries) decides: a link is neither folder nor file.
    const walkPhysical = (folder) => {
        const entries = fs.readdirSync(folder, { withFileTypes: true })
            .sort((a, b) => byBytes(a.name, b.name))
        for (const entry of entries) {
            if (!dotfiles && entry.name.startsWith('.')) continue
            const full = path.join(folder, entry.name)
            if (entry.isDirectory()) {
                walkPhysical(full)
            } else if (entry.isFile() && keep(entry.name)) {
                add(full)
            }
        }
    }

    const walk = (folder, ancestors) => {
        let real
        try {
            real = fs.realpathSync(folder)
        } catch {
            return
        }
        if (ancestors.has(real)) return
        const inside = new Set(ancestors).add(real)

        const names = fs.readdirSync(folder).sort(byBytes)
        for (const name of names) {
            if (!dotfiles && name.startsWith('.')) continue
            const full = path.join(folder, name)
            if (!allowed(full)) {
                skip(full, path.join(real, name))
                continue
            }
            let stat
            try {
                stat = fs.statSync(full)
            } catch {
                continue
            }
            if (stat.isDirectory()) {
                walk(full, inside)
            } else if (stat.isFile() && keep(name)) {
                add(full)
            }
        }
    }

    if (!allowed(root)) {
        skip(root, root)
        return files
    }
    if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) return files
    if (symlinks) walk(root, new Set())
    else walkPhysical(root)
    return files
}
