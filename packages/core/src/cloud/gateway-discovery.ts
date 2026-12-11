// SPDX-License-Identifier: GPL-3.0-or-later
// Geek Edition HTML signature cross-checked with ZZX-Cui/zzx-mijia-app-cli (GPL-3.0-or-later).
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { ConfigError, XggError } from '../transport/errors.js';
import type { AppAutomationClient } from './app.js';
import { readCloudGatewayUrl } from './gateway.js';
import type { CloudDeviceSummary } from './resources.js';

function privateIp(ip: string) {
  return isIPv4(ip) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
}
function ipNumber(ip: string) {
  return ip.split('.').reduce((acc, part) => acc * 256 + Number(part), 0);
}
function address(ip: number) {
  return [24, 16, 8, 0].map((shift) => (ip >>> shift) & 255).join('.');
}
function subnet(ip: string, prefix: number) {
  const size = 2 ** (32 - prefix);
  return { start: Math.floor(ipNumber(ip) / size) * size, size };
}

export function directLanHosts(cidr: string, interfaces = networkInterfaces()): string[] {
  const [ip, bits, extra] = cidr.split('/');
  const prefix = Number(bits);
  if (
    !ip ||
    !privateIp(ip) ||
    !Number.isInteger(prefix) ||
    prefix < 24 ||
    prefix > 30 ||
    extra !== undefined
  ) {
    throw new ConfigError(
      'LAN discovery requires one directly connected private IPv4 /24–/30 CIDR',
    );
  }
  const { start, size } = subnet(ip, prefix);
  const interfacesInScope = Object.values(interfaces)
    .flatMap((rows) => rows ?? [])
    .filter((iface) => !iface.internal && iface.cidr && privateIp(iface.address));
  const directlyConnected = interfacesInScope.some((iface) => {
    const ifacePrefix = Number(iface.cidr?.split('/')[1]);
    if (!Number.isInteger(ifacePrefix) || ifacePrefix <= 0 || ifacePrefix > 32) return false;
    const connected = subnet(iface.address, ifacePrefix);
    return start >= connected.start && start + size <= connected.start + connected.size;
  });
  if (!directlyConnected)
    throw new ConfigError('Requested LAN is outside directly connected interfaces');
  const own = new Set(interfacesInScope.map((iface) => iface.address));
  return Array.from({ length: size - 2 }, (_, index) => address(start + index + 1)).filter(
    (host) => !own.has(host),
  );
}

async function isGeekPage(baseUrl: string, fetcher: typeof fetch): Promise<boolean> {
  const url = new URL(baseUrl);
  if (!privateIp(url.hostname)) return false;
  try {
    const response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(1000) });
    if (
      !response.ok ||
      !/^text\/html\b/i.test(response.headers.get('content-type') ?? '') ||
      !response.body
    ) {
      void response.body?.cancel().catch(() => {});
      return false;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = '';
    let remaining = 16_384;
    try {
      while (remaining > 0 && !/<\/head\s*>/i.test(html)) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value.subarray(0, remaining);
        remaining -= chunk.byteLength;
        html += decoder.decode(chunk, { stream: true });
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
    return (
      /<title>\s*米家自动化极客版\s*<\/title>/i.test(html) &&
      (/^\d+(?:\.\d+)+$/.test(response.headers.get('x-mijia-geek-version') ?? '') ||
        /cdn\.cnbj1\.fds\.api\.mi-img\.com\/mijia-tob\//i.test(html))
    );
  } catch {
    return false;
  }
}

function hubCandidate(device: CloudDeviceSummary) {
  return (
    /(?:^|[.:-])(?:hub|central-hub|gateway|router|wifirouter|speaker|smarthome-speaker|network-storage|nas)(?:[.:-]|$)/i.test(
      `${device.model}:${device.spec_type ?? ''}`,
    ) || /中枢|路由|家庭屏|智能存储|音箱/.test(device.name)
  );
}

export interface GatewayDiscoveryEntry {
  source: 'mijia-cloud' | 'lan';
  did?: string;
  name?: string;
  model?: string;
  baseUrl?: string;
  verified: boolean;
  issue?: string;
}
export interface GatewayDiscovery {
  homeId: string;
  state: 'verified' | 'multiple' | 'unverified' | 'not-found';
  candidates: GatewayDiscoveryEntry[];
  limited: boolean;
}

export async function discoverAppGateways(
  api: AppAutomationClient,
  input: { homeId: string; gatewayDid?: string; lanCidr?: string; ports?: number[] },
  fetcher: typeof fetch = fetch,
): Promise<GatewayDiscovery> {
  const devices = await api.devices.listDevices(input.homeId);
  const selected = input.gatewayDid
    ? devices.filter((device) => device.did === input.gatewayDid)
    : devices.filter(hubCandidate);
  if (input.gatewayDid && selected.length !== 1)
    throw new ConfigError('Gateway DID is absent from the selected home');
  const candidates: GatewayDiscoveryEntry[] = await Promise.all(
    selected.slice(0, 16).map(async (device) => {
      const target = {
        source: 'mijia-cloud' as const,
        did: device.did,
        name: device.name,
        model: device.model,
      };
      try {
        const baseUrl = await readCloudGatewayUrl(api.transport, device.did);
        return { ...target, baseUrl, verified: await isGeekPage(baseUrl, fetcher) };
      } catch (error) {
        return {
          ...target,
          verified: false,
          issue: error instanceof XggError ? error.code : 'discovery-failed',
        };
      }
    }),
  );
  if (input.lanCidr) {
    const ports = [...new Set(input.ports ?? [80, 8086])];
    if (
      !ports.length ||
      ports.length > 4 ||
      ports.some((port) => !Number.isInteger(port) || port < 1 || port > 65535)
    ) {
      throw new ConfigError('Specify one to four valid LAN management ports');
    }
    const hosts = directLanHosts(input.lanCidr);
    const known = new Set(candidates.map((entry) => entry.baseUrl));
    const queue = hosts
      .flatMap((ip) => ports.map((port) => new URL(`http://${ip}:${port}`).origin))
      .filter((baseUrl) => !known.has(baseUrl));
    let index = 0;
    await Promise.all(
      Array.from({ length: 16 }, async () => {
        for (let at = index++; at < queue.length; at = index++) {
          const baseUrl = queue[at];
          if (!baseUrl) break;
          if (await isGeekPage(baseUrl, fetcher))
            candidates.push({ baseUrl, source: 'lan', verified: true });
        }
      }),
    );
  }
  const verified = candidates.filter((entry) => entry.verified);
  const state =
    verified.length > 1
      ? 'multiple'
      : verified.length === 1
        ? 'verified'
        : candidates.length || selected.length > 16
          ? 'unverified'
          : 'not-found';
  return {
    homeId: input.homeId,
    state,
    candidates,
    limited: selected.length > 16 || Boolean(input.lanCidr),
  };
}
