import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import { authorPrompt, projectNamePrompt } from '@sektek/generator';
import { expect } from 'chai';
import { helper } from '@sektek/generator-test';

import { WorkspaceGenerator } from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const generator = join(__dirname, 'index.js');

// WorkspaceGenerator's compose chain reaches two levels deep: workspace ->
// @sektek/base:workspace -> editorconfig/git/gitconfig/readme/devcontainer, and
// workspace -> eslint -> prettier. The shared test helper has nothing
// registered under any of these namespaces by default, so every namespace
// actually reached anywhere in the chain must be registered by path.
// Resolved via @sektek/generator-base's own package exports (an installed
// npm dependency, not a monorepo sibling directory) rather than a relative
// path, since this package no longer lives next to generator-base on disk.
const generatorBasePath = (name: string) =>
  fileURLToPath(
    import.meta.resolve(`@sektek/generator-base/generators/${name}`),
  );

const run = (options: Record<string, unknown> = { language: 'javascript' }) =>
  helper
    .run(generator)
    .withOptions({ gitInit: false, ...options })
    .withGenerators([
      [generatorBasePath('workspace'), { namespace: '@sektek/base:workspace' }],
      [
        generatorBasePath('editorconfig'),
        { namespace: '@sektek/base:editorconfig' },
      ],
      [generatorBasePath('git'), { namespace: '@sektek/base:git' }],
      [generatorBasePath('gitconfig'), { namespace: '@sektek/base:gitconfig' }],
      [generatorBasePath('github'), { namespace: '@sektek/base:github' }],
      [generatorBasePath('readme'), { namespace: '@sektek/base:readme' }],
      [generatorBasePath('license'), { namespace: '@sektek/base:license' }],
      [generatorBasePath('config'), { namespace: '@sektek/base:config' }],
      [
        generatorBasePath('devcontainer'),
        { namespace: '@sektek/base:devcontainer' },
      ],
      [
        join(__dirname, '../gitconfig/index.js'),
        { namespace: '@sektek/js:gitconfig' },
      ],
      [
        join(__dirname, '../eslint/index.js'),
        { namespace: '@sektek/js:eslint' },
      ],
      [
        join(__dirname, '../prettier/index.js'),
        { namespace: '@sektek/js:prettier' },
      ],
    ]);

describe('@sektek/js:workspace', function () {
  it('generates using WorkspaceGenerator', async function () {
    const result = await run();
    expect(result.generator).to.be.instanceOf(WorkspaceGenerator);
  });

  it('aggregates prompts from its composed generators without throwing', function () {
    expect(() => WorkspaceGenerator.prompts()).to.not.throw();
    expect(WorkspaceGenerator.prompts()).to.be.an('array');
  });

  it('declares its own prompts ahead of the composed ones', function () {
    const prompts = WorkspaceGenerator.prompts();
    const names = prompts.map(prompt => prompt.name);
    const composed = WorkspaceGenerator.composites().flatMap(
      ({ generatorClass }) =>
        generatorClass.prompts().map(prompt => prompt.name),
    );
    expect(prompts[0]).to.equal(projectNamePrompt);
    expect(names).to.deep.equal([
      'projectName',
      'language',
      'license',
      'private',
      'author',
      ...composed,
    ]);
    expect(prompts).to.include(authorPrompt);
    expect(names).to.include('profile');
  });

  it('declares destinationMode: newProjectDir', function () {
    expect(WorkspaceGenerator.destinationMode()).to.deep.equal({
      kind: 'newProjectDir',
    });
  });

  it('composes @sektek/base:workspace (devcontainer, vscode, readme checklist)', async function () {
    const { fs } = await run();
    expect(fs.exists('.devcontainer/devcontainer.json')).to.be.true;
    expect(fs.read('.devcontainer/devcontainer.json')).to.include(
      'dockerComposeFile',
    );
    expect(fs.exists('.vscode/settings.json')).to.be.true;
    expect(fs.read('README.md')).to.include('## Changes Required');
  });

  it('writes a LICENSE file for --license MIT', async function () {
    const { fs } = await run({ language: 'javascript', license: 'MIT' });
    expect(fs.read('LICENSE')).to.include('MIT License');
    expect(JSON.parse(fs.read('package.json')).license).to.equal('MIT');
  });

  it('writes no LICENSE file for --license UNLICENSED', async function () {
    const { fs } = await run({ language: 'javascript', license: 'UNLICENSED' });
    expect(fs.exists('LICENSE')).to.be.false;
  });

  it('layers JS-specific gitignore rules on top of the base gitignore', async function () {
    const { fs } = await run();
    const gitignore = fs.read('.gitignore');
    expect(gitignore).to.include('END BASE GITIGNORE');
    expect(gitignore).to.include('BEGIN JavaScript');
  });

  it('writes a root package.json and merges scripts/devDependencies from composed generators', async function () {
    const { fs } = await run();
    const pkg = JSON.parse(fs.read('package.json'));
    expect(pkg.workspaces).to.deep.equal(['apps/*', 'libs/*', 'tools/*']);
    expect(pkg.scripts.build).to.equal(
      'npm run build --workspaces --if-present',
    );
    expect(pkg.scripts.lint).to.equal('eslint . --cache');
    expect(pkg.devDependencies).to.have.property('eslint');
    expect(pkg.devDependencies).to.have.property('prettier');
  });

  it('merges JS-specific keys into .vscode/settings.json alongside the base keys', async function () {
    // .vscode/settings.json contains JSONC comments (valid for VS Code), so
    // check textually rather than JSON.parse-ing it.
    const { fs } = await run();
    const settings = fs.read('.vscode/settings.json');
    expect(settings).to.include('sqltools.connections');
    expect(settings).to.include('githubPullRequests.autoRepositoryDetection');
    expect(settings).to.include('"mochaExplorer.esmLoader": true');
  });

  it('generates .mocharc.cjs and .npmrc', async function () {
    const { fs } = await run();
    expect(fs.exists('.mocharc.cjs')).to.be.true;
    expect(fs.exists('.npmrc')).to.be.true;
  });

  it('generates apps/libs/tools placeholder directories', async function () {
    const { fs } = await run();
    expect(fs.exists('apps/.gitkeep')).to.be.true;
    expect(fs.exists('libs/.gitkeep')).to.be.true;
    expect(fs.exists('tools/.gitkeep')).to.be.true;
  });

  describe('with language: typescript', function () {
    it('generates tsconfig.json and tsconfig.build.json', async function () {
      const { fs } = await run({ language: 'typescript' });
      expect(fs.exists('tsconfig.json')).to.be.true;
      expect(fs.exists('tsconfig.build.json')).to.be.true;
    });
  });

  describe('with language: javascript', function () {
    it('does not generate tsconfig files', async function () {
      const { fs } = await run({ language: 'javascript' });
      expect(fs.exists('tsconfig.json')).to.be.false;
    });
  });

  it('sorts merged package.json dependencies/devDependencies alphabetically', async function () {
    const { fs } = await run({ language: 'typescript' });
    const pkg = JSON.parse(fs.read('package.json'));
    const sorted = (obj: Record<string, string>) =>
      [...Object.keys(obj)].sort((a, b) => a.localeCompare(b, 'en'));

    expect(Object.keys(pkg.dependencies ?? {})).to.deep.equal(
      sorted(pkg.dependencies ?? {}),
    );
    expect(Object.keys(pkg.devDependencies)).to.deep.equal(
      sorted(pkg.devDependencies),
    );
    const devDepKeys = Object.keys(pkg.devDependencies);
    expect(devDepKeys.indexOf('@sektek/eslint-plugin')).to.be.lessThan(
      devDepKeys.indexOf('eslint'),
    );
  });
});
