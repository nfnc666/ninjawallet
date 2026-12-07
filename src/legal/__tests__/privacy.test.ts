import fs from 'fs';
import path from 'path';

import { PRIVACY_LINKS, PRIVACY_SERVICES } from '../privacy';

/**
 * The privacy policy names every service the app talks to. This reads the
 * default endpoints out of the source, so adding a service without
 * disclosing it fails here rather than in an App Store review — or worse,
 * not at all.
 */
const SOURCE_DIRS = ['src/wallet', 'app'].map((dir) => path.join(__dirname, '..', '..', '..', dir));

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

function hostsInSource(): Set<string> {
  const hosts = new Set<string>();
  for (const file of SOURCE_DIRS.flatMap(sourceFiles)) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/https:\/\/([a-z0-9.-]+)/gi)) {
      hosts.add((match[1] as string).toLowerCase());
    }
  }
  return hosts;
}

describe('privacy policy', () => {
  const disclosed = [...PRIVACY_SERVICES, ...PRIVACY_LINKS].map((service) => service.host);

  it('names every service the code reaches by default', () => {
    // Help-screen reading links to public guides are not services the app uses.
    const reading = ['ethereum.org'];
    const undisclosed = [...hostsInSource()].filter(
      (host) =>
        !disclosed.some((name) => host === name || host.endsWith(`.${name}`)) &&
        !reading.some((name) => host === name || host.endsWith(`.${name}`)),
    );
    expect(undisclosed).toEqual([]);
  });

  it('keeps the in-app text and the published copy in step', () => {
    const published = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'docs', 'privacy-policy.md'),
      'utf8',
    );
    for (const host of disclosed) expect(published).toContain(host);
  });
});
