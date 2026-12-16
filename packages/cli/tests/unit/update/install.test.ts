import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  type AutomaticDependencies,
  automaticCheckInfo,
  maybeAutomaticUpdate,
} from '../../../src/update/automatic.js';
import {
  type InstallFileSystem,
  type InstallOptions,
  type InstallRunner,
  UpdateInstallError,
  detectInstall,
  installUpdate,
} from '../../../src/update/install.js';
import { type UpdateRelease, findUpdate } from '../../../src/update/registry.js';
import { type UpdateDependencies, runUpdate } from '../../../src/update/service.js';

const MODULES = '/prefix/lib/node_modules';
const ROOT = `${MODULES}/@eyaeya/xgg-cli`;
const BACKUP = `${MODULES}/@eyaeya/.xgg-cli-previous`;
const LOCK = `${MODULES}/@eyaeya/.xgg-cli-update.lock`;
const NPM = '/tools/npm-cli.js';
const RELEASE = {
  version: '3.1.0',
  registry: 'https://registry.npmjs.org',
  tarball: 'https://registry.npmjs.org/@eyaeya/xgg-cli/-/xgg-cli-3.1.0.tgz',
  integrity: `sha512-${'A'.repeat(86)}==`,
};

function coded(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

class MemoryFs implements InstallFileSystem {
  readonly files = new Map<string, string | null>();
  readonly links = new Map<string, string>();
  readonly renames: [string, string][] = [];
  failRename?: (from: string, to: string) => boolean;
  failRemove?: (path: string) => boolean;
  serial = 0;
  add(path: string, value: string | null = null): void {
    this.files.set(path, value);
    if (path !== '/') this.add(dirname(path));
  }
  async readFile(path: string): Promise<string> {
    const value = this.files.get(path);
    if (typeof value !== 'string') throw coded('ENOENT');
    return value;
  }
  async writeFile(path: string, value: string): Promise<void> {
    this.add(path, value);
  }
  async realpath(path: string): Promise<string> {
    if (this.links.has(path)) return this.links.get(path) as string;
    if (!this.files.has(path)) throw coded('ENOENT');
    return path;
  }
  async isSymbolicLink(path: string): Promise<boolean> {
    return this.links.has(path);
  }
  async exists(path: string): Promise<boolean> {
    return this.files.has(path) || this.links.has(path);
  }
  async mkdir(path: string): Promise<void> {
    if (await this.exists(path)) throw coded('EEXIST');
    this.add(path);
  }
  async mkdtemp(prefix: string): Promise<string> {
    const path = `${prefix}${++this.serial}`;
    this.add(path);
    return path;
  }
  async rename(from: string, to: string): Promise<void> {
    this.renames.push([from, to]);
    if (this.failRename?.(from, to)) throw coded('EACCES');
    if (!this.files.has(from)) throw coded('ENOENT');
    if (this.files.has(to)) throw coded('EEXIST');
    for (const [path, value] of [...this.files]) {
      if (path === from || path.startsWith(`${from}/`)) {
        this.files.delete(path);
        this.files.set(`${to}${path.slice(from.length)}`, value);
      }
    }
  }
  async remove(path: string): Promise<void> {
    if (this.failRemove?.(path)) throw coded('EACCES');
    for (const key of this.files.keys()) {
      if (key === path || key.startsWith(`${path}/`)) this.files.delete(key);
    }
  }
  package(root: string, version: string, name = '@eyaeya/xgg-cli'): void {
    this.add(
      join(root, 'package.json'),
      JSON.stringify({ name, version, bin: { xgg: './dist/cli.js' } }),
    );
    this.add(join(root, 'dist/cli.js'), 'test binary');
    this.add(
      join(root, 'node_modules/@eyaeya/xgg-core/package.json'),
      JSON.stringify({ name: '@eyaeya/xgg-core', version }),
    );
  }
  version(root = ROOT): string {
    return JSON.parse(String(this.files.get(join(root, 'package.json')))).version as string;
  }
}

function harness() {
  const io = new MemoryFs();
  io.package(ROOT, '3.0.1');
  io.add(NPM, 'npm JavaScript');
  const calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const controls: {
    installError?: Error;
    badIntegrity?: boolean;
    release?: UpdateRelease;
    cliVersion?: string;
    coreVersion?: string;
    failActiveSmoke?: boolean;
    beforeInstall?: () => Promise<void>;
  } = {};
  const run: InstallRunner = async (file, args, options) => {
    calls.push({ file, args, env: options.env });
    if (args[1] === 'root') return { stdout: `${MODULES}\n` };
    if (args[1] === 'install') {
      await controls.beforeInstall?.();
      if (controls.installError) throw controls.installError;
      const stage = args[args.indexOf('--prefix') + 1] as string;
      const stagedRoot = join(stage, 'node_modules/@eyaeya/xgg-cli');
      const release = controls.release ?? RELEASE;
      io.package(stagedRoot, controls.cliVersion ?? release.version);
      if (controls.coreVersion) {
        io.add(
          join(stagedRoot, 'node_modules/@eyaeya/xgg-core/package.json'),
          JSON.stringify({ name: '@eyaeya/xgg-core', version: controls.coreVersion }),
        );
      }
      io.add(
        join(stage, 'package-lock.json'),
        JSON.stringify({
          packages: {
            'node_modules/@eyaeya/xgg-cli': {
              version: release.version,
              integrity: controls.badIntegrity ? 'sha512-wrong' : release.integrity,
              resolved: release.tarball,
            },
          },
        }),
      );
      return { stdout: '' };
    }
    const binary = args[0] as string;
    const root = dirname(dirname(binary));
    if (
      controls.failActiveSmoke &&
      root === ROOT &&
      io.version() === (controls.release ?? RELEASE).version
    ) {
      throw new Error('simulated activation failure');
    }
    if (args[1] === '--version') return { stdout: `${io.version(root)}\n` };
    return { stdout: 'Usage: xgg [options] [command]\n' };
  };
  const options: InstallOptions = {
    fs: io,
    run,
    npmCliPath: NPM,
    execPath: '/tools/node',
    packageRoot: ROOT,
    env: {},
    pid: 42,
    isProcessAlive: (pid) => pid === 42,
  };
  return { io, calls, controls, options };
}

describe('staged global npm installer', () => {
  it('detects only the active npm global package without treating cwd as an install target', async () => {
    const { io, options } = harness();
    expect(await detectInstall(ROOT, options)).toMatchObject({
      supported: true,
      packageRoot: ROOT,
    });
    io.package('/project/node_modules/@eyaeya/xgg-cli', '3.0.1');
    expect(await detectInstall('/project/node_modules/@eyaeya/xgg-cli', options)).toMatchObject({
      supported: false,
    });
    io.package('/project/packages/cli', '0.0.0', '@xgg/cli');
    expect(await detectInstall('/project/packages/cli', options)).toMatchObject({
      supported: false,
    });
  });

  it('rejects linked, npx, pnpm store and missing npm installations', async () => {
    const { io, options } = harness();
    io.links.set(ROOT, '/source/cli');
    expect(await detectInstall(ROOT, options)).toMatchObject({ supported: false });
    io.links.delete(ROOT);
    for (const path of ['/cache/_npx/entry/node_modules/@eyaeya/xgg-cli', '/store/.pnpm/xgg-cli']) {
      io.package(path, '3.0.1');
      expect(await detectInstall(path, options)).toMatchObject({ supported: false });
    }
    await io.remove(NPM);
    expect(await detectInstall(ROOT, options)).toMatchObject({ supported: false });
  });

  it('pins the selected tarball, integrity and matching core with no scripts or shell, then smoke checks both locations', async () => {
    const { io, options, calls } = harness();
    expect(await installUpdate(RELEASE, options)).toEqual({
      version: '3.1.0',
      previousVersion: '3.0.1',
      packageRoot: ROOT,
    });
    expect(io.version()).toBe('3.1.0');
    const install = calls.find((call) => call.args[1] === 'install');
    expect(install?.file).toBe('/tools/node');
    expect(install?.args).toEqual(
      expect.arrayContaining([
        NPM,
        '--ignore-scripts',
        '--engine-strict',
        '--force=false',
        '--install-strategy=nested',
        '--@eyaeya:registry=https://registry.npmjs.org',
        RELEASE.tarball,
      ]),
    );
    const smokes = calls.filter((call) => call.args[1]?.startsWith('--'));
    expect(smokes.map((call) => call.args[1])).toEqual([
      '--version',
      '--help',
      '--version',
      '--help',
    ]);
    expect(calls.every((call) => call.env.XGG_AUTO_UPDATE === '0')).toBe(true);
    expect(await io.exists(BACKUP)).toBe(false);
    expect(await io.exists(LOCK)).toBe(false);
  });

  it('overrides force config and removes inherited target Node versions for engine checks', async () => {
    const { options, calls } = harness();
    await installUpdate(RELEASE, {
      ...options,
      env: {
        npm_config_force: 'true',
        NPM_CONFIG_NODE_VERSION: '99.0.0',
        'npm_config_node-version': '99.0.0',
      },
    });
    const install = calls.find((call) => call.args[1] === 'install');
    expect(install?.args).toContain('--force=false');
    expect(install?.env.NPM_CONFIG_NODE_VERSION).toBeUndefined();
    expect(install?.env['npm_config_node-version']).toBeUndefined();
  });

  it('rejects an integrity mismatch before executing downloaded code or renaming the installed package', async () => {
    const { io, controls, options, calls } = harness();
    controls.badIntegrity = true;
    await expect(installUpdate(RELEASE, options)).rejects.toMatchObject({
      retrySafe: true,
      recoveryNeeded: false,
    });
    expect(io.version()).toBe('3.0.1');
    expect(io.renames).toEqual([]);
    expect(calls.some((call) => call.args[1] === '--version')).toBe(false);
  });

  it('rejects a mismatched nested core before executing it', async () => {
    const { io, controls, options, calls } = harness();
    controls.coreVersion = '3.2.0';
    await expect(installUpdate(RELEASE, options)).rejects.toThrow('CLI/core identity');
    expect(io.version()).toBe('3.0.1');
    expect(calls.some((call) => call.args[1] === '--version')).toBe(false);
  });

  it('leaves the original package intact on npm failure and permits registry fallback', async () => {
    const { io, controls, options } = harness();
    controls.installError = new Error('simulated npm timeout');
    await expect(installUpdate(RELEASE, options)).rejects.toMatchObject({ retrySafe: true });
    expect(io.version()).toBe('3.0.1');
    expect(io.renames).toEqual([]);
    expect(await io.exists(LOCK)).toBe(false);
  });

  it('restores the previous package when the second rename fails', async () => {
    const { io, options } = harness();
    io.failRename = (from, to) => from.includes('.xgg-cli-stage-') && to === ROOT;
    await expect(installUpdate(RELEASE, options)).rejects.toMatchObject({ retrySafe: true });
    expect(io.version()).toBe('3.0.1');
    expect(await io.exists(BACKUP)).toBe(false);
  });

  it('restores the previous package when post-activation smoke fails', async () => {
    const { io, options, controls } = harness();
    controls.failActiveSmoke = true;
    await expect(installUpdate(RELEASE, options)).rejects.toMatchObject({ retrySafe: true });
    expect(io.version()).toBe('3.0.1');
    expect(io.renames.at(-1)).toEqual([BACKUP, ROOT]);
  });

  it('preserves the recovery copy and disallows fallback when rollback fails', async () => {
    const { io, options, controls } = harness();
    controls.failActiveSmoke = true;
    io.failRename = (from) => from === BACKUP;
    await expect(installUpdate(RELEASE, options)).rejects.toMatchObject({
      retrySafe: false,
      recoveryNeeded: true,
    });
    expect(io.version(BACKUP)).toBe('3.0.1');
  });

  it('does not roll back a verified installation when backup cleanup fails', async () => {
    const { io, options } = harness();
    io.failRemove = (path) => path === BACKUP;
    await expect(installUpdate(RELEASE, options)).resolves.toMatchObject({ version: '3.1.0' });
    expect(io.version()).toBe('3.1.0');
    expect(io.version(BACKUP)).toBe('3.0.1');
  });

  it('refuses equal or older releases without downloading', async () => {
    const { options, calls } = harness();
    await expect(installUpdate({ ...RELEASE, version: '3.0.1' }, options)).rejects.toThrow(
      'equal or older',
    );
    await expect(installUpdate({ ...RELEASE, version: '2.9.0' }, options)).rejects.toThrow(
      'equal or older',
    );
    expect(calls.some((call) => call.args[1] === 'install')).toBe(false);
  });

  it('serializes concurrent update attempts and never steals a live owner', async () => {
    const { options, controls, io } = harness();
    let started: () => void = () => undefined;
    let finish: () => void = () => undefined;
    const ready = new Promise<void>((done) => {
      started = done;
    });
    const pending = new Promise<void>((done) => {
      finish = done;
    });
    controls.beforeInstall = async () => {
      started();
      await pending;
    };
    const first = installUpdate(RELEASE, options);
    await ready;
    await expect(installUpdate(RELEASE, { ...options, pid: 43 })).rejects.toMatchObject({
      retrySafe: false,
    });
    expect(JSON.parse(await io.readFile(join(LOCK, 'owner.json'))).pid).toBe(42);
    finish();
    await first;
  });

  it('reclaims a dead owner but refuses an incomplete owner record', async () => {
    const { io, options } = harness();
    io.add(join(LOCK, 'owner.json'), JSON.stringify({ pid: 99, token: 'dead-owner' }));
    await expect(installUpdate(RELEASE, options)).resolves.toMatchObject({ version: '3.1.0' });
    io.add(LOCK);
    await expect(installUpdate({ ...RELEASE, version: '3.2.0' }, options)).rejects.toMatchObject({
      retrySafe: false,
    });
  });

  it('recovers a process interruption between renames from the preserved CLI', async () => {
    const { io, options } = harness();
    await io.rename(ROOT, BACKUP);
    io.add(join(LOCK, 'owner.json'), JSON.stringify({ pid: 99, token: 'dead-owner' }));
    expect(await detectInstall(BACKUP, options)).toMatchObject({
      supported: true,
      packageRoot: ROOT,
    });
    await expect(
      installUpdate(RELEASE, { ...options, packageRoot: BACKUP }),
    ).resolves.toMatchObject({ version: '3.1.0' });
    expect(io.version()).toBe('3.1.0');
  });

  it('recovers a malformed activated manifest by explicitly invoking the preserved CLI', async () => {
    const { io, options } = harness();
    io.package(BACKUP, '3.0.1');
    io.add(join(ROOT, 'package.json'), 'not json');
    expect(await detectInstall(BACKUP, options)).toMatchObject({
      supported: true,
      packageRoot: ROOT,
    });
    await expect(
      installUpdate(RELEASE, { ...options, packageRoot: BACKUP }),
    ).resolves.toMatchObject({ version: '3.1.0' });
  });

  it('does not overwrite the current tree with a partially removed recovery package', async () => {
    const { io, options, controls } = harness();
    io.package(ROOT, '3.1.0');
    io.package(BACKUP, '3.0.1');
    await io.remove(join(BACKUP, 'node_modules'));
    controls.failActiveSmoke = true;
    await expect(installUpdate({ ...RELEASE, version: '3.2.0' }, options)).rejects.toMatchObject({
      retrySafe: false,
      recoveryNeeded: true,
    });
    expect(io.version()).toBe('3.1.0');
    expect(io.version(BACKUP)).toBe('3.0.1');
    expect(io.renames).toEqual([]);
  });

  it('rejects insecure metadata without starting npm', async () => {
    const { options, calls } = harness();
    await expect(
      installUpdate({ ...RELEASE, registry: 'http://registry.example' }, options),
    ).rejects.toThrow('HTTPS');
    await expect(
      installUpdate(
        { ...RELEASE, tarball: 'https://name:secret@registry.example/file.tgz' },
        options,
      ),
    ).rejects.toThrow('HTTPS');
    expect(calls).toEqual([]);
    expect(new UpdateInstallError('test', false).name).toBe('UpdateInstallError');
  });
});

// Exercise the real registry, service, both smoke checks and activation across launches.
// Only the clock, network, npm subprocess, disk and external Skill copy are simulated.
const attempt = Date.parse('2026-12-16T11:10:13.845+08:00');
const completed = Date.parse('2026-12-16T11:10:26.123+08:00');
const published = Date.parse('2026-12-16T12:32:11.448+08:00');
const manual = Date.parse('2026-12-16T13:29:00+08:00');
const next = completed + 24 * 3600 * 1000;
function timeline(initial = '3.5.3') {
  const { io, controls, options, calls } = harness();
  io.package(ROOT, initial);
  let now = attempt;
  let skill = initial;
  const registry = 'https://registry.example.test';
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const version = now < published ? '3.5.4' : '3.6.0';
    // Clock advances to the completion time of the initial transaction.
    if (now === attempt) now = completed;
    return Response.json({
      name: '@eyaeya/xgg-cli',
      version,
      dependencies: { '@eyaeya/xgg-core': `^${version}` },
      dist: {
        tarball: `${registry}/@eyaeya/xgg-cli/-/xgg-cli-${version}.tgz`,
        integrity: RELEASE.integrity,
      },
    });
  });
  const deps: UpdateDependencies = {
    detect: () => detectInstall(ROOT, options),
    find: (v, o) => findUpdate(v, { ...o, fetch }),
    fetchRelease: vi.fn(),
    install: (release, opts) => {
      expect(opts?.packageRoot).toBe(ROOT);
      controls.release = release;
      return installUpdate(release, options);
    },
    syncSkills: vi.fn(async ({ packageRoot }) => {
      skill = io.version(packageRoot);
      return {
        status: 'current' as const,
        updatedPaths: [],
        issues: [],
        backups: [],
        digest: 'demo',
      };
    }),
  };
  const fs = {
    mkdir: async () => {},
    writeFile: async (file: string, data: string, opts: { flag?: string }) => {
      if (opts.flag === 'wx' && io.files.has(file)) throw coded('EEXIST');
      io.add(file, data);
    },
    readFile: io.readFile.bind(io),
    // State writes replace the previous JSON atomically. The install harness
    // otherwise models renames of non-empty directories, which cannot replace one another.
    rename: async (from: string, to: string) => {
      const content = await io.readFile(from);
      io.files.set(to, content);
      io.files.delete(from);
    },
    readdir: async () => [],
    unlink: io.remove.bind(io),
  } as unknown as AutomaticDependencies['fs'];
  const automatic: AutomaticDependencies = {
    fs,
    now: () => now,
    stateRoot: '/state',
    packageRoot: ROOT,
    detect: deps.detect,
    run: (v, o) => runUpdate(v, o, deps),
    syncSkills: deps.syncSkills,
    notify: vi.fn(),
  };
  return {
    controls,
    fetch,
    deps,
    io,
    skill: () => skill,
    stale: () => {
      skill = '3.5.3';
    },
    installed: () => [io.version(), io.version(join(ROOT, 'node_modules/@eyaeya/xgg-core'))],
    tarballs: () => calls.filter((c) => c.args[1] === 'install').map((c) => c.args.at(-1)),
    read: (at: number) => {
      now = at;
      return maybeAutomaticUpdate(
        io.version(),
        ['cloud', 'home', 'list'],
        { XGG_UPDATE_REGISTRY: registry },
        automatic,
      );
    },
    explicit: (at: number, check: boolean) => {
      now = at;
      return runUpdate(io.version(), { registry, check }, deps);
    },
    info: () => automaticCheckInfo(true, {}, automatic),
  };
}
describe('release timing and automatic installation', () => {
  it('selects the release available at check time and waits for the next eligible foreground read', async () => {
    const h = timeline();
    expect(await h.read(attempt)).toBe(true);
    expect(h.installed()).toEqual(['3.5.4', '3.5.4']);
    expect(h.tarballs()).toEqual([
      'https://registry.example.test/@eyaeya/xgg-cli/-/xgg-cli-3.5.4.tgz',
    ]);
    expect(h.skill()).toBe('3.5.4');
    expect(h.fetch).toHaveBeenCalledWith(
      'https://registry.example.test/@eyaeya%2fxgg-cli/latest',
      expect.anything(),
    );
    const state = await h.info();
    expect(state).toMatchObject({
      status: 'cooldown',
      lastAttemptAt: new Date(attempt).toISOString(),
      lastSuccessfulCheckAt: new Date(completed).toISOString(),
      nextEligibleAt: new Date(next).toISOString(),
      lastResult: { status: 'updated', versionBefore: '3.5.3', registryVersion: '3.5.4' },
    });
    h.stale();
    const files = new Map(h.io.files);
    expect(await h.explicit(manual, true)).toMatchObject({
      status: 'available',
      currentVersion: '3.5.4',
      latestVersion: '3.6.0',
    });
    expect(h.io.files).toEqual(files);
    expect(await h.info()).toEqual(state);
    expect(h.skill()).toBe('3.5.3');
    expect(await h.read(manual)).toBe(false);
    expect(h.skill()).toBe('3.5.4');
    expect(await h.read(next - 1)).toBe(false);
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(h.tarballs()).toHaveLength(1);
    expect(await h.read(next)).toBe(true);
    expect(h.fetch).toHaveBeenCalledTimes(3);
    expect(h.tarballs().at(-1)).toBe(
      'https://registry.example.test/@eyaeya/xgg-cli/-/xgg-cli-3.6.0.tgz',
    );
    expect(h.installed()).toEqual(['3.6.0', '3.6.0']);
    expect(h.skill()).toBe('3.6.0');
  });
  it('records a current check without reinstalling and lets explicit update bypass the cooldown', async () => {
    const h = timeline('3.5.4');
    expect(await h.read(attempt)).toBe(false);
    expect(h.tarballs()).toEqual([]);
    expect(await h.info()).toMatchObject({
      lastResult: { status: 'current' },
      lastSuccessfulCheckAt: new Date(completed).toISOString(),
    });
    expect(await h.explicit(manual, false)).toMatchObject({
      status: 'updated',
      installedVersion: '3.6.0',
    });
    expect(h.skill()).toBe('3.6.0');
    expect(await h.info()).toMatchObject({ lastResult: { status: 'current' } });
  });
  it('picks an already published version on the first eligible read', async () => {
    const h = timeline('3.5.4');
    expect(await h.read(manual)).toBe(true);
    expect(h.controls.release?.version).toBe('3.6.0');
    expect(h.tarballs()).toEqual([
      'https://registry.example.test/@eyaeya/xgg-cli/-/xgg-cli-3.6.0.tgz',
    ]);
    expect(h.installed()).toEqual(['3.6.0', '3.6.0']);
    expect(h.skill()).toBe('3.6.0');
  });
  it.each(['npm', 'cli', 'core', 'integrity', 'activation'])(
    'does not advance success or replace the previous Skill after %s failure',
    async (cause) => {
      const h = timeline('3.5.4');
      await h.read(attempt);
      if (cause === 'npm') h.controls.installError = Error('offline');
      if (cause === 'cli') h.controls.cliVersion = '3.5.4';
      if (cause === 'core') h.controls.coreVersion = '3.5.4';
      if (cause === 'integrity') h.controls.badIntegrity = true;
      if (cause === 'activation') h.controls.failActiveSmoke = true;
      expect(await h.read(next)).toBe(false);
      expect(h.installed()).toEqual(['3.5.4', '3.5.4']);
      expect(h.skill()).toBe('3.5.4');
      expect(await h.info()).toMatchObject({
        status: 'backoff',
        lastAttemptAt: new Date(next).toISOString(),
        lastSuccessfulCheckAt: new Date(completed).toISOString(),
        lastResult: { status: 'current' },
        nextEligibleAt: new Date(next + 3600000).toISOString(),
      });
      expect(await h.read(next + 3599999)).toBe(false);
      expect(h.fetch).toHaveBeenCalledTimes(2);
      await h.read(next + 3600000);
      expect(h.fetch).toHaveBeenCalledTimes(3);
    },
  );
});
