# npm-compatible update metadata

This is a CLI distribution API, independent of the gateway and Mi Home cloud.
No gateway session, cloud credentials or npm authentication are sent.

## Request

`GET <registry>/@eyaeya%2fxgg-cli/<version>` with `Accept: application/json`.
`<version>` is `latest` or an exact stable `major.minor.patch`. Default sources:

1. `https://registry.npmjs.org`
2. `https://registry.npmmirror.com` after the first source fails

An explicit `--registry` / `XGG_UPDATE_REGISTRY` selects only that registry.
HTTPS URLs may include a base path but cannot include credentials, query or
fragment. Redirects are rejected. Each request, including its response body, has
a 2.5-second default deadline and a 1 MiB decoded-body limit. Failures include
network/HTTP errors, timeout, invalid JSON, and a rejected manifest schema.
Raw exception strings, response bodies, and invalid registry URLs are not emitted.

## Response contract

`packages/core/src/schemas/update.ts` exports `UpdatePackageMetadata`:

| Field | Contract |
| --- | --- |
| `name` | Exactly `@eyaeya/xgg-cli` |
| `version` | Stable `major.minor.patch`; no prerelease, build suffix, leading zero, or unsafe integer component |
| `dependencies.@eyaeya/xgg-core` | Same version, exact or prefixed by `^` or `~`; installer pins the core version |
| `engines.node` | Optional nonempty range string, passed through for the installer compatibility gate |
| `dist.tarball` | HTTPS URL without credentials, query or fragment |
| `dist.integrity` | SHA-512 SRI value |

Unused manifest fields are stripped. An exact-version fetch additionally verifies
the returned version matches the requested version. Version comparisons are
numeric; a lagging source never causes a downgrade. The first valid source wins.
Mirror results explicitly warn that metadata may lag and freshness is unverified;
an offline check throws, never returns a false “up to date” result.

## Evidence and verification

Both manifests were read from the public version endpoints on 2026-10-14. The
fixtures retain only needed public metadata and dependencies; npm signatures,
provenance, publisher details and other unused fields were omitted:

- `fixtures/responses/update/npm-latest.json`
- `fixtures/responses/update/npmmirror-latest.json`

`packages/core/tests/contract/update.test.ts` registers both fixtures and unsafe
manifest rejection cases. CLI unit tests inject fake fetch responses for source
ordering, fallback, lag, exact version checks, URL validation, body limits,
timeouts, numeric versions and sanitized failures. Live reachability is evidence
for the tested network only; neither source is guaranteed on every mainland ISP.

## Installed Agent Skill synchronization (v3.2.1)

This is local filesystem behavior; it adds no gateway/cloud/registry endpoint.
After successful CLI activation, update synchronizes already-installed published
xgg-rule-authoring copies from the full bundled tree. Explicit update adds a
`skills` result with `status` (current/updated/not-installed/partial), `digest`,
`updatedPaths`, `backups` (path/backupPath/customized), and `issues` (path/reason).
A CLI result of updated does not imply all Skill targets succeeded.

Eligible foreground queries perform local repair before registry cooldown checks,
including a 3.2.0 updater handoff. No additional network access is needed. Automatic
output goes to stderr and instructs the Agent to reread changed entrypoints; query
stdout and exit status retain their business meaning. Partial synchronization
reports individual escaped paths and reasons without requiring another network
check to inspect them. --check remains read-only.
Existing automatic exclusions, CI and XGG_AUTO_UPDATE=0 apply to local repair too.

Only recognized existing published copies are managed. Root aliases are preserved,
internal symlinks/unsafe paths rejected, newer Skills never downgraded. Customized
copies are fully backed up then replaced by the official tree; customization is
not automatically merged. Unknown/unmarked copies are retained and reported.
Source digest, staging/readback, serialization and rollback are covered by injected
filesystem tests; real old-updater acceptance must start with an old external Skill.

The legacy explicit 3.2.0 update process has no handoff: synchronization first runs
on the next eligible query or a new-version update call. Help/version smoke remains
free of external writes. See ADR 0019 and the current auto-skill-update design.

Patch 3.2.2 discovery clarification: generic home/XDG children require positive
directory/link evidence for their skills root. Inaccessible unrelated application
configuration is not a failed Skill. Known Agent roots, explicit paths, and errors
after observing a generic skills root remain reportable; no user permissions change.

## Foreground check diagnostics

`xgg update --check` queries the selected registry now, independently of the
foreground timer. It installs nothing, does not synchronize Skills, and does not
write a claim, reset the timer or schedule an update. The existing top-level
`currentVersion`, `latestVersion`, `source` and `freshness` describe this explicit
check. `checkOnly: true` and `automaticCheck` provide additional context.
When a newer version is available on a supported npm global installation, the
hint points to `xgg update` for an immediate upgrade. Keep any explicit registry
override when doing so.

| automaticCheck field | Meaning |
| --- | --- |
| status | `cooldown` after a successful automatic check, `backoff` after an attempt with no newer success, `eligible` if no timer blocks a qualifying read, `disabled` for a suppressed environment, `unsupported` for other installation types, `unknown` for an unreadable record |
| lastAttemptAt | Start of the last automatic attempt for this installation |
| lastSuccessfulCheckAt | Completion of the last successful automatic check, including checks that required no installation |
| lastResult | Outcome of that successful check with `status` (`current` or `updated`), `versionBefore` and `registryVersion`. Null for legacy time-only records or no known result. A previous success remains visible during a later failure backoff. |
| nextEligibleAt | Earliest instant allowed by the timers. Null if already eligible. All dates use ISO 8601 UTC. Timing fields may be absent when the status cannot be determined or automation is disabled. |

A successful check starts a rolling 24-hour cooldown at completion. An unsuccessful
attempt keeps the one-hour backoff from its start. Only a subsequent eligible
foreground command can trigger another lookup, subject to concurrent reservations.
Managed local Skills can still be repaired from the installed package during
cooldown. Neither an npm install exit code nor `succeededAt` alone proves a CLI
upgrade. Check the active binary version, activation result, and Skill separately.
Compare the package publication timestamp with the time of the original lookup
before interpreting an older tarball as a version-selection error.
