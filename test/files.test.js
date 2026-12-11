import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs, { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { isInsideReal, walkFiles } from '../src/files.js'

let root
let outside

// Write `files` (paths relative to `root`, `/`-separated) with their folders.
const touch = (...files) => {
    for (const file of files) {
        const full = path.join(root, ...file.split('/'))
        mkdirSync(path.dirname(full), { recursive: true })
        writeFileSync(full, file)
    }
}

// The platform form of `/`-separated relative paths.
const native = (...files) => files.map((file) => path.join(...file.split('/')))

beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'plugin-utils-files-'))
    outside = mkdtempSync(path.join(tmpdir(), 'plugin-utils-outside-'))
})

afterEach(() => {
    rmSync(root, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
})

describe('walkFiles', () => {
    it('lists depth first, the entries of each folder in byte order', () => {
        // `a` sorts before `a.md`, so its files come first; uppercase before
        // lowercase, `_` between them. (No names differing only in case: the
        // default macOS file system would make them one file.)
        touch('b.md', 'a.md', 'a/z.md', 'a/b/c.md', 'C.md', '_x.md', 'é.md', 'e.md')

        expect(walkFiles(root, { relative: true })).toEqual(
            native('C.md', '_x.md', 'a/b/c.md', 'a/z.md', 'a.md', 'b.md', 'e.md', 'é.md'),
        )
    })

    it('skips dotfiles and dot folders by default', () => {
        touch('index.md', '.draft.md', '.hidden/a.md', 'blog/.gitkeep', 'blog/post.md')

        expect(walkFiles(root, { relative: true })).toEqual(native('blog/post.md', 'index.md'))
    })

    it('lists dotfiles and walks dot folders with `dotfiles: true`', () => {
        touch('index.md', '.draft.md', '.hidden/a.md', 'blog/.gitkeep', 'blog/post.md')

        expect(walkFiles(root, { relative: true, dotfiles: true })).toEqual(
            native('.draft.md', '.hidden/a.md', 'blog/.gitkeep', 'blog/post.md', 'index.md'),
        )
    })

    it('returns absolute paths by default', () => {
        touch('a.css', 'img/b.png')

        expect(walkFiles(root)).toEqual([path.join(root, 'a.css'), path.join(root, 'img', 'b.png')])
    })

    it('resolves a relative `dir` against the working directory', () => {
        touch('a.css')
        const relativeRoot = path.relative(process.cwd(), root)

        expect(walkFiles(relativeRoot)).toEqual([path.join(root, 'a.css')])
        expect(walkFiles(relativeRoot, { relative: true })).toEqual(['a.css'])
    })

    it('keeps only the given extension, compared exactly', () => {
        touch('a.md', 'b.MD', 'c.markdown', 'd.txt', 'md', 'sub/e.md')

        expect(walkFiles(root, { relative: true, ext: '.md' })).toEqual(native('a.md', 'sub/e.md'))
        expect(walkFiles(root, { relative: true, ext: ['.md', '.markdown'] })).toEqual(
            native('a.md', 'c.markdown', 'sub/e.md'),
        )
        expect(walkFiles(root, { relative: true, ext: 'md' })).toEqual([])
    })

    it('gives [] for a folder that does not exist or is a file', () => {
        touch('a.md')

        expect(walkFiles(path.join(root, 'missing'))).toEqual([])
        expect(walkFiles(path.join(root, 'a.md'))).toEqual([])
    })

    it('lists nothing for an empty folder', () => {
        mkdirSync(path.join(root, 'empty'))

        expect(walkFiles(root)).toEqual([])
    })

    describe('symbolic links', () => {
        it('lists a linked file under the link name and walks a linked folder', () => {
            touch('target/a.md', 'file.md')
            symlinkSync(path.join(root, 'target'), path.join(root, 'linked'), 'dir')
            symlinkSync(path.join(root, 'file.md'), path.join(root, 'alias.md'))

            expect(walkFiles(root, { relative: true })).toEqual(
                native('alias.md', 'file.md', 'linked/a.md', 'target/a.md'),
            )
        })

        it('walks a folder linked twice under both names', () => {
            touch('target/a.md')
            symlinkSync(path.join(root, 'target'), path.join(root, 'one'), 'dir')
            symlinkSync(path.join(root, 'target'), path.join(root, 'two'), 'dir')

            expect(walkFiles(root, { relative: true })).toEqual(
                native('one/a.md', 'target/a.md', 'two/a.md'),
            )
        })

        it('skips a dangling link', () => {
            touch('a.md')
            symlinkSync(path.join(root, 'gone.md'), path.join(root, 'dangling.md'))
            symlinkSync(path.join(root, 'gone'), path.join(root, 'dangling'), 'dir')

            expect(walkFiles(root, { relative: true })).toEqual(['a.md'])
        })

        it('does not loop on a link back to an ancestor', () => {
            touch('a/b.md')
            symlinkSync(root, path.join(root, 'a', 'up'), 'dir')
            symlinkSync(path.join(root, 'a'), path.join(root, 'a', 'self'), 'dir')

            expect(walkFiles(root, { relative: true })).toEqual(native('a/b.md'))
        })

        it('walks a linked root', () => {
            touch('target/a.md')
            const link = path.join(root, 'link')
            symlinkSync(path.join(root, 'target'), link, 'dir')

            expect(walkFiles(link)).toEqual([path.join(link, 'a.md')])
        })
    })

    describe('`symlinks: false`', () => {
        it('lists the same as the default when there is no link', () => {
            touch('b.md', 'a.md', 'a/z.md', 'a/b/c.md', 'C.md', '.hidden/x.md', 'img/p.png')
            const options = [
                { relative: true },
                { relative: true, dotfiles: true },
                { ext: '.md' },
                {},
            ]

            for (const option of options) {
                expect(walkFiles(root, { ...option, symlinks: false })).toEqual(walkFiles(root, option))
            }
        })

        it('neither enters a linked folder nor lists a linked file', () => {
            touch('target/a.md', 'file.md')
            symlinkSync(path.join(root, 'target'), path.join(root, 'linked'), 'dir')
            symlinkSync(path.join(root, 'file.md'), path.join(root, 'alias.md'))

            expect(walkFiles(root, { relative: true, symlinks: false })).toEqual(
                native('file.md', 'target/a.md'),
            )
        })

        it('never stats or resolves anything below `dir`', () => {
            touch('target/a.md', 'file.md')
            symlinkSync(path.join(root, 'target'), path.join(root, 'linked'), 'dir')
            symlinkSync(path.join(root, 'file.md'), path.join(root, 'alias.md'))
            const stat = vi.spyOn(fs, 'statSync')
            const realpath = vi.spyOn(fs, 'realpathSync')

            try {
                walkFiles(root, { symlinks: false })
                expect(stat.mock.calls.map(([target]) => target)).toEqual([root])
                expect(realpath).not.toHaveBeenCalled()
            } finally {
                stat.mockRestore()
                realpath.mockRestore()
            }
        })

        it('skips a link to a folder outside `dir`', () => {
            writeFileSync(path.join(outside, 'secret.md'), 'secret')
            touch('pages/index.md')
            symlinkSync(outside, path.join(root, 'pages', 'escape'), 'dir')
            symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'pages', 'secret.md'))

            expect(walkFiles(path.join(root, 'pages'), { relative: true, symlinks: false })).toEqual(
                ['index.md'],
            )
        })

        it('skips dangling links and links back to an ancestor', () => {
            touch('a/b.md')
            symlinkSync(path.join(root, 'gone.md'), path.join(root, 'dangling.md'))
            symlinkSync(root, path.join(root, 'a', 'up'), 'dir')

            expect(walkFiles(root, { relative: true, symlinks: false })).toEqual(native('a/b.md'))
        })

        it('still walks a linked root, the folder the caller chose', () => {
            touch('target/a.md')
            const link = path.join(root, 'link')
            symlinkSync(path.join(root, 'target'), link, 'dir')

            expect(walkFiles(link, { symlinks: false })).toEqual([path.join(link, 'a.md')])
        })

        it('gives [] for a folder that does not exist or is a file', () => {
            touch('a.md')

            expect(walkFiles(path.join(root, 'missing'), { symlinks: false })).toEqual([])
            expect(walkFiles(path.join(root, 'a.md'), { symlinks: false })).toEqual([])
        })
    })

    describe('`within`', () => {
        it('lists the same as without it when nothing leaves the folder', () => {
            touch('b.md', 'a/z.md', '.hidden/x.md', 'target/t.md')
            symlinkSync(path.join(root, 'target'), path.join(root, 'linked'), 'dir')
            const options = [{ relative: true }, { dotfiles: true }, { ext: '.md', symlinks: false }]

            for (const option of options) {
                expect(walkFiles(root, { ...option, within: root })).toEqual(walkFiles(root, option))
            }
        })

        it('skips a linked file and a linked folder that leave it', () => {
            writeFileSync(path.join(outside, 'secret.md'), 'secret')
            touch('pages/index.md', 'pages/blog/post.md', 'shared/s.md')
            symlinkSync(outside, path.join(root, 'pages', 'escape'), 'dir')
            symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'pages', 'blog', 'secret.md'))
            symlinkSync(path.join(root, 'shared'), path.join(root, 'pages', 'shared'), 'dir')

            expect(walkFiles(path.join(root, 'pages'), { relative: true, within: root })).toEqual(
                native('blog/post.md', 'index.md', 'shared/s.md'),
            )
        })

        it('lists nothing when `dir` itself leads out of it', () => {
            writeFileSync(path.join(outside, 'secret.md'), 'secret')
            symlinkSync(outside, path.join(root, 'pages'), 'dir')

            expect(walkFiles(path.join(root, 'pages'), { within: root })).toEqual([])
            expect(walkFiles(path.join(root, 'pages'), { within: root, symlinks: false })).toEqual([])
            expect(walkFiles(outside, { within: root })).toEqual([])
        })

        it('takes a `within` that is reached through a link of its own', () => {
            touch('site/pages/a.md')
            const link = path.join(outside, 'site')
            symlinkSync(path.join(root, 'site'), link, 'dir')

            expect(walkFiles(path.join(link, 'pages'), { relative: true, within: link })).toEqual(['a.md'])
        })
    })

    describe('`onSkip`', () => {
        // Walk `dir` within `root` and collect what `onSkip` hears.
        const skips = (dir, options = {}) => {
            const heard = []
            const files = walkFiles(dir, { ...options, within: root, onSkip: (abs) => heard.push(abs) })
            return { files, heard }
        }

        it('hears of a linked file and a linked folder that leave `within`, under their names', () => {
            writeFileSync(path.join(outside, 'secret.md'), 'secret')
            touch('pages/index.md')
            const pages = path.join(root, 'pages')
            symlinkSync(outside, path.join(pages, 'escape'), 'dir')
            symlinkSync(path.join(outside, 'secret.md'), path.join(pages, 'secret.md'))

            const { files, heard } = skips(pages, { relative: true })

            expect(files).toEqual(['index.md'])
            expect(heard).toEqual([path.join(pages, 'escape'), path.join(pages, 'secret.md')])
        })

        it('hears of a link out below an inside folder link, once however often it is reached', () => {
            touch('pages/index.md', 'shared/s.md')
            const pages = path.join(root, 'pages')
            symlinkSync(outside, path.join(root, 'shared', 'out'), 'dir')
            symlinkSync(path.join(root, 'shared'), path.join(pages, 'one'), 'dir')
            symlinkSync(path.join(root, 'shared'), path.join(pages, 'two'), 'dir')

            const { files, heard } = skips(pages, { relative: true })

            expect(files).toEqual(native('index.md', 'one/s.md', 'two/s.md'))
            expect(heard).toEqual([path.join(pages, 'one', 'out')])
        })

        it('hears of a dangling link that points out', () => {
            touch('pages/index.md')
            const link = path.join(root, 'pages', 'gone.md')
            symlinkSync(path.join(outside, 'gone.md'), link)

            expect(skips(path.join(root, 'pages')).heard).toEqual([link])
        })

        it('hears of `dir` itself when it leads out', () => {
            const pages = path.join(root, 'pages')
            symlinkSync(outside, pages, 'dir')

            expect(skips(pages)).toEqual({ files: [], heard: [pages] })
            expect(skips(pages, { symlinks: false })).toEqual({ files: [], heard: [pages] })
            expect(skips(outside)).toEqual({ files: [], heard: [outside] })
        })

        it('does not hear of a dot link that `dotfiles: false` skips anyway', () => {
            touch('pages/index.md')
            const link = path.join(root, 'pages', '.escape')
            symlinkSync(outside, link, 'dir')

            expect(skips(path.join(root, 'pages')).heard).toEqual([])
            expect(skips(path.join(root, 'pages'), { dotfiles: true }).heard).toEqual([link])
        })

        it('does not stat or read the target it reports', () => {
            writeFileSync(path.join(outside, 'secret.md'), 'secret')
            touch('pages/index.md')
            symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'pages', 'secret.md'))
            const stat = vi.spyOn(fs, 'statSync')
            const read = vi.spyOn(fs, 'readFileSync')

            skips(path.join(root, 'pages'))

            const touched = [...stat.mock.calls, ...read.mock.calls].map(([target]) => String(target))
            stat.mockRestore()
            read.mockRestore()
            expect(touched).not.toContain(path.join(root, 'pages', 'secret.md'))
        })

        it('changes nothing without `onSkip`, also with a link out', () => {
            touch('pages/index.md', 'shared/s.md')
            symlinkSync(outside, path.join(root, 'pages', 'escape'), 'dir')
            symlinkSync(path.join(root, 'shared'), path.join(root, 'pages', 'shared'), 'dir')
            const pages = path.join(root, 'pages')

            expect(skips(pages).files).toEqual(walkFiles(pages, { within: root }))
            expect(walkFiles(pages, { within: root })).toEqual([path.join(pages, 'index.md'), path.join(pages, 'shared', 's.md')])
        })
    })
})

describe('isInsideReal', () => {
    it('takes a target inside the root, and the root itself', () => {
        touch('views/layouts/page.pug')

        expect(isInsideReal(root, path.join(root, 'views', 'layouts', 'page.pug'))).toBe(true)
        expect(isInsideReal(root, path.join(root, 'views', '..', 'views', 'layouts'))).toBe(true)
        expect(isInsideReal(root, root)).toBe(true)
        expect(isInsideReal(path.join(root, 'views'), path.join(root, 'views'))).toBe(true)
    })

    it('refuses a `..` escape and an absolute path outside', () => {
        touch('views/page.pug')

        expect(isInsideReal(root, path.join(root, 'views', '..', '..', 'etc', 'passwd'))).toBe(false)
        expect(isInsideReal(path.join(root, 'views'), path.join(root, 'config', 'app.yaml'))).toBe(false)
        expect(isInsideReal(root, path.join(outside, 'x.pug'))).toBe(false)
        expect(isInsideReal(root, path.parse(root).root)).toBe(false)
    })

    it('does not count a sibling whose name starts with the root\'s', () => {
        expect(isInsideReal(path.join(root, 'site'), path.join(root, 'site-other', 'a.md'))).toBe(false)
    })

    it('refuses a linked file and a linked folder that point outside', () => {
        writeFileSync(path.join(outside, 'secret.md'), 'secret')
        touch('views/page.pug')
        symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'views', 'secret.pug'))
        symlinkSync(outside, path.join(root, 'views', 'shared'), 'dir')

        expect(isInsideReal(root, path.join(root, 'views', 'secret.pug'))).toBe(false)
        expect(isInsideReal(root, path.join(root, 'views', 'shared'))).toBe(false)
        expect(isInsideReal(root, path.join(root, 'views', 'shared', 'secret.md'))).toBe(false)
    })

    it('takes a link that stays inside', () => {
        touch('shared/a.pug')
        symlinkSync(path.join(root, 'shared'), path.join(root, 'linked'), 'dir')

        expect(isInsideReal(root, path.join(root, 'linked', 'a.pug'))).toBe(true)
    })

    it('checks a path that does not exist by its nearest existing ancestor', () => {
        touch('views/page.pug')
        symlinkSync(outside, path.join(root, 'views', 'shared'), 'dir')

        expect(isInsideReal(root, path.join(root, 'views', 'missing', 'x.pug'))).toBe(true)
        expect(isInsideReal(root, path.join(root, 'views', 'shared', 'missing', 'x.pug'))).toBe(false)
        expect(isInsideReal(root, path.join(root, 'nothing', '..', '..', 'x'))).toBe(false)
    })

    it('follows a dangling link to where it points', () => {
        touch('views/page.pug')
        symlinkSync(path.join(outside, 'gone.pug'), path.join(root, 'views', 'gone.pug'))
        symlinkSync(path.join(outside, 'gone'), path.join(root, 'views', 'gone'), 'dir')
        symlinkSync(path.join(root, 'views', 'later.pug'), path.join(root, 'views', 'soon.pug'))

        expect(isInsideReal(root, path.join(root, 'views', 'gone.pug'))).toBe(false)
        expect(isInsideReal(root, path.join(root, 'views', 'gone', 'x.pug'))).toBe(false)
        expect(isInsideReal(root, path.join(root, 'views', 'soon.pug'))).toBe(true)
    })

    it('follows a relative dangling link from the folder it is in', () => {
        touch('views/page.pug')
        symlinkSync(path.join('..', '..', path.basename(outside), 'gone'), path.join(root, 'views', 'up'))
        // `outside` and `root` are siblings in the temporary folder.

        expect(isInsideReal(root, path.join(root, 'views', 'up'))).toBe(false)
    })

    it('goes up from a link\'s target, not from the link, on `..`', () => {
        mkdirSync(path.join(outside, 'deep'))
        writeFileSync(path.join(outside, 'secret.md'), 'secret')
        touch('views/page.pug', 'views/secret.md')
        symlinkSync(path.join(outside, 'deep'), path.join(root, 'views', 'link'), 'dir')
        const target = `${path.join(root, 'views', 'link')}${path.sep}..${path.sep}secret.md`

        expect(fs.readFileSync(target, 'utf8')).toBe('secret')
        expect(isInsideReal(root, target)).toBe(false)
    })

    it('refuses a link loop', () => {
        symlinkSync(path.join(root, 'b'), path.join(root, 'a'))
        symlinkSync(path.join(root, 'a'), path.join(root, 'b'))

        expect(isInsideReal(root, path.join(root, 'a'))).toBe(false)
        expect(isInsideReal(root, path.join(root, 'a', 'x'))).toBe(false)
    })

    it('realpaths both sides, so a linked root is no escape', () => {
        touch('site/views/page.pug')
        const link = path.join(outside, 'site')
        symlinkSync(path.join(root, 'site'), link, 'dir')

        expect(isInsideReal(link, path.join(root, 'site', 'views', 'page.pug'))).toBe(true)
        expect(isInsideReal(path.join(root, 'site'), path.join(link, 'views', 'page.pug'))).toBe(true)
        expect(isInsideReal(link, path.join(link, 'views', 'missing.pug'))).toBe(true)
    })

    it('resolves relative paths against the working directory', () => {
        touch('views/page.pug')
        const relativeRoot = path.relative(process.cwd(), root)

        expect(isInsideReal(relativeRoot, path.join(relativeRoot, 'views', 'page.pug'))).toBe(true)
        expect(isInsideReal(relativeRoot, path.join(relativeRoot, '..', 'x'))).toBe(false)
    })
})
