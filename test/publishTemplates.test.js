import { describe, it, expect, beforeEach } from 'vitest'
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tempDir, useSiteCwd, writeFiles } from '@nera-static/test-utils'
import {
    validateNeraProject,
    publishTemplates,
    publishAllTemplates,
    publishAsset,
    resolveViewsDir,
    resolveAssetsDir,
} from '../index.js'

// Each test gets a fresh site as its stubbed `process.cwd()` (the functions
// under test read it and resolve every path from it) and, where it publishes,
// a plugin source directory beside it. `restoreMocks` in the vitest preset
// puts the real cwd back after each test.
let site
let sourceDir

// A path inside the current test's site.
const at = (relative) => join(site, relative)

// An empty directory inside the current test's site.
const dir = (relative) => mkdirSync(at(relative), { recursive: true })

const DUMMY_PACKAGE = JSON.stringify({ name: 'dummy' })

describe('validateNeraProject', () => {
    beforeEach(() => {
        site = useSiteCwd()
    })

    it('returns true for dummy package (test override)', () => {
        writeFiles(site, { 'package.json': DUMMY_PACKAGE })
        expect(validateNeraProject()).toBe(true)
    })

    it('returns true for nera package', () => {
        writeFiles(site, {
            'package.json': JSON.stringify({ name: 'nera-my-site' }),
        })
        expect(validateNeraProject()).toBe(true)
    })

    it('returns false for non-nera package', () => {
        writeFiles(site, {
            'package.json': JSON.stringify({ name: 'some-other-package' }),
        })
        expect(validateNeraProject()).toBe(false)
    })

    it('returns false when package.json does not exist', () => {
        expect(validateNeraProject()).toBe(false)
    })

    it('returns false when package.json is invalid JSON', () => {
        writeFiles(site, { 'package.json': 'invalid json' })
        expect(validateNeraProject()).toBe(false)
    })

    it('accepts a project by shape regardless of its name', () => {
        // Nine plugins ship `expectedPackageName: 'dummy'`, so before the
        // shape check a user whose site is named `my-blog` was refused by
        // all nine while standing in a perfectly valid Nera project.
        writeFiles(site, {
            'package.json': JSON.stringify({ name: 'my-blog' }),
            'config/app.yaml': 'lang: en',
        })
        dir('pages')

        expect(validateNeraProject()).toBe(true)
    })

    it('still rejects an unrelated project that only has one marker', () => {
        writeFiles(site, {
            'package.json': JSON.stringify({ name: 'my-blog' }),
            'config/app.yaml': 'lang: en',
        })
        // no pages/ directory

        expect(validateNeraProject()).toBe(false)
    })
})

describe('publishTemplates', () => {
    beforeEach(() => {
        site = useSiteCwd({ 'package.json': DUMMY_PACKAGE })
        sourceDir = writeFiles(tempDir('plugin-utils-source-'), {
            'template.pug': 'div Template content',
            'nested.pug': 'div Nested template',
        })
    })

    it('publishes single template successfully', () => {
        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: 'template.pug',
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(true)
        expect(existsSync(at('views/vendor/plugin-test/template.pug'))).toBe(
            true,
        )
    })

    it('publishes multiple templates successfully', () => {
        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: ['template.pug', 'nested.pug'],
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(true)
        expect(existsSync(at('views/vendor/plugin-test/template.pug'))).toBe(
            true,
        )
        expect(existsSync(at('views/vendor/plugin-test/nested.pug'))).toBe(
            true,
        )
    })

    it('returns false when not in valid Nera project', () => {
        unlinkSync(at('package.json'))

        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: 'template.pug',
        })

        expect(result).toBe(false)
    })

    it('skips when destination already exists', () => {
        // Create destination first
        dir('views/vendor/plugin-test')

        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: 'template.pug',
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(true)
        expect(existsSync(at('views/vendor/plugin-test/template.pug'))).toBe(
            false,
        )
    })

    it('overwrites an existing destination when force is set', () => {
        writeFiles(site, {
            'views/vendor/plugin-test/template.pug': 'div Customized by the user',
        })

        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: 'template.pug',
            expectedPackageName: 'dummy',
            force: true,
        })

        expect(result).toBe(true)
        expect(
            readFileSync(at('views/vendor/plugin-test/template.pug'), 'utf-8'),
        ).toBe('div Template content')
    })

    it('returns false when a source template is missing', () => {
        // `return false` inside a forEach callback returned from the
        // callback, not the function, so this reported success.
        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: 'does-not-exist.pug',
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(false)
    })

    it('does not leave a partial destination when a source is missing', () => {
        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: ['template.pug', 'does-not-exist.pug'],
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(false)
        // A partial copy would trip the skip-if-exists check on the retry,
        // permanently wedging the publish.
        expect(existsSync(at('views/vendor/plugin-test'))).toBe(false)
    })

    it('publishes into theme/views/vendor when a theme folder exists', () => {
        // A themed site renders from theme/views; publishing to root views/
        // put templates where the layered resolver never looks.
        dir('theme')

        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: 'template.pug',
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(true)
        expect(
            existsSync(at('theme/views/vendor/plugin-test/template.pug')),
        ).toBe(true)
        expect(existsSync(at('views/vendor/plugin-test/template.pug'))).toBe(
            false,
        )
    })

    it('honors an explicit folders.views over the theme probe', () => {
        dir('theme')
        writeFiles(site, {
            'config/app.yaml': 'folders:\n  views: ./custom-views\n',
        })

        const result = publishTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            templateFiles: 'template.pug',
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(true)
        expect(
            existsSync(at('custom-views/vendor/plugin-test/template.pug')),
        ).toBe(true)
        expect(
            existsSync(at('theme/views/vendor/plugin-test/template.pug')),
        ).toBe(false)
    })
})

describe('resolveViewsDir / resolveAssetsDir', () => {
    beforeEach(() => {
        site = useSiteCwd({ 'package.json': DUMMY_PACKAGE })
    })

    it('defaults to the deprecated root folders with no theme', () => {
        expect(resolveViewsDir()).toBe(at('views'))
        expect(resolveAssetsDir()).toBe(at('assets'))
    })

    it('resolves to theme/ folders when a theme folder exists', () => {
        dir('theme')

        expect(resolveViewsDir()).toBe(at('theme/views'))
        expect(resolveAssetsDir()).toBe(at('theme/assets'))
    })

    it('honors explicit folders in config/app.yaml', () => {
        writeFiles(site, {
            'config/app.yaml': 'folders:\n  views: ./v\n  assets: ./a\n',
        })

        expect(resolveViewsDir()).toBe(at('v'))
        expect(resolveAssetsDir()).toBe(at('a'))
    })
})

describe('publishAsset', () => {
    beforeEach(() => {
        site = useSiteCwd({ 'package.json': DUMMY_PACKAGE })
        sourceDir = writeFiles(tempDir('plugin-utils-source-'), {
            'client.js': 'console.log("hi")',
        })
    })

    const publish = (extra = {}) =>
        publishAsset({
            sourceFile: join(sourceDir, 'client.js'),
            targetPath: 'js/client.js',
            expectedPackageName: 'dummy',
            ...extra,
        })

    it('copies into root assets with no theme', () => {
        expect(publish()).toBe(true)
        expect(readFileSync(at('assets/js/client.js'), 'utf-8')).toBe(
            'console.log("hi")',
        )
    })

    it('copies into theme/assets when a theme folder exists', () => {
        dir('theme')

        expect(publish()).toBe(true)
        expect(existsSync(at('theme/assets/js/client.js'))).toBe(true)
        expect(existsSync(at('assets/js/client.js'))).toBe(false)
    })

    it('skips an existing file and preserves the user copy', () => {
        writeFiles(site, { 'assets/js/client.js': 'mine' })

        expect(publish()).toBe(true)
        expect(readFileSync(at('assets/js/client.js'), 'utf-8')).toBe('mine')
    })

    it('overwrites an existing file when force is set', () => {
        writeFiles(site, { 'assets/js/client.js': 'mine' })

        expect(publish({ force: true })).toBe(true)
        expect(readFileSync(at('assets/js/client.js'), 'utf-8')).toBe(
            'console.log("hi")',
        )
    })

    it('returns false outside a Nera project', () => {
        unlinkSync(at('package.json'))

        expect(publish()).toBe(false)
    })

    it('returns false when the source asset is missing', () => {
        expect(
            publishAsset({
                sourceFile: join(sourceDir, 'nope.js'),
                targetPath: 'js/nope.js',
                expectedPackageName: 'dummy',
            }),
        ).toBe(false)
    })
})

describe('publishAllTemplates', () => {
    beforeEach(() => {
        site = useSiteCwd({ 'package.json': DUMMY_PACKAGE })
        // Multiple .pug files and one non-pug file
        sourceDir = writeFiles(tempDir('plugin-utils-source-'), {
            'template1.pug': 'div Template 1',
            'template2.pug': 'div Template 2',
            'not-template.txt': 'Not a template',
        })
    })

    it('publishes all .pug templates', () => {
        const result = publishAllTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(true)
        expect(existsSync(at('views/vendor/plugin-test/template1.pug'))).toBe(
            true,
        )
        expect(existsSync(at('views/vendor/plugin-test/template2.pug'))).toBe(
            true,
        )
        expect(
            existsSync(at('views/vendor/plugin-test/not-template.txt')),
        ).toBe(false)
    })

    it('handles directory with no .pug files', () => {
        // Remove .pug files, leave only .txt
        writeFiles(sourceDir, { 'template1.pug': null, 'template2.pug': null })

        const result = publishAllTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(true)
    })

    it('handles non-existent source directory', () => {
        const result = publishAllTemplates({
            pluginName: 'plugin-test',
            sourceDir: at('non-existent-dir'),
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(false)
    })

    it('publishes templates in subdirectories, preserving structure', () => {
        // Mirrors nera-plugin-navigation, whose templates all
        // `include partials/...`. A non-recursive readdir shipped the
        // top-level templates without the partials they depend on, so
        // nothing compiled.
        writeFiles(sourceDir, {
            'partials/x.pug': 'div Partial X',
            'helper/y.pug': 'div Helper Y',
            'partials/notes.txt': 'Not a template',
        })

        const result = publishAllTemplates({
            pluginName: 'plugin-test',
            sourceDir: sourceDir,
            expectedPackageName: 'dummy',
        })

        expect(result).toBe(true)
        expect(existsSync(at('views/vendor/plugin-test/template1.pug'))).toBe(
            true,
        )
        expect(existsSync(at('views/vendor/plugin-test/partials/x.pug'))).toBe(
            true,
        )
        expect(existsSync(at('views/vendor/plugin-test/helper/y.pug'))).toBe(
            true,
        )
        expect(
            existsSync(at('views/vendor/plugin-test/partials/notes.txt')),
        ).toBe(false)
    })
})
