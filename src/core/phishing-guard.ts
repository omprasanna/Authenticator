import { extractHostname, getKnownDomainsForAccount } from './domain-match';
import type { Account } from './types';

export type PhishingRiskReason = 'punycode' | 'lookalike' | 'insecure_http';

export interface DomainSecurityWarning {
  reason: PhishingRiskReason;
  severity: 'high' | 'medium';
  hostname: string;
  resemblesDomain?: string;
  resemblesIssuer?: string;
  title: string;
  detail: string;
}

export interface DomainSecurityAssessment {
  safe: boolean;
  hostname: string | null;
  protocol: string | null;
  warnings: DomainSecurityWarning[];
  highestSeverity: 'none' | 'medium' | 'high';
}

const MULTI_PART_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'gov.uk',
  'ac.uk',
  'com.au',
  'co.jp',
  'co.in',
  'com.br',
  'co.nz',
  'com.sg',
  'com.mx',
  'co.za',
]);

const AUTH_BAIT_RE =
  /(login|signin|verify|secure|security|account|auth|support|update|billing|wallet|recover)/i;

/**
 * Optimal string alignment (Damerau-Levenshtein) distance between two strings.
 * Single adjacent character transpositions (e.g., "gihtub" vs "github") count as 1.
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }

  return dp[m][n];
}

export function getBaseDomain(hostname: string): { baseDomain: string; sld: string } {
  const clean = hostname.toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 1) {
    return { baseDomain: clean, sld: clean };
  }
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (parts.length >= 3 && MULTI_PART_SUFFIXES.has(lastTwo)) {
    const sld = parts[parts.length - 3];
    return { baseDomain: `${sld}.${lastTwo}`, sld };
  }
  const sld = parts[parts.length - 2];
  return { baseDomain: lastTwo, sld };
}

export function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function homoglyphSkeleton(label: string): string {
  return label
    .toLowerCase()
    .replace(/-/g, '')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/i/g, 'l')
    .replace(/5/g, 's')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a');
}

function matchesTrustedDomain(host: string, trusted: string): boolean {
  return host === trusted || host.endsWith(`.${trusted}`);
}

interface LookalikeCandidate {
  rank: number;
  distance: number;
  explicit: boolean;
  warning: DomainSecurityWarning;
}

/**
 * Evaluates the active page URL locally against saved accounts for punycode/IDN homographs,
 * typosquatted/lookalike domains, and unencrypted HTTP logins.
 */
export function assessActivePageSecurity(
  activeUrl: string | undefined | null,
  accounts: Account[],
): DomainSecurityAssessment {
  if (!activeUrl) {
    return { safe: true, hostname: null, protocol: null, warnings: [], highestSeverity: 'none' };
  }

  let parsed: URL;
  try {
    parsed = new URL(activeUrl);
  } catch {
    return { safe: true, hostname: null, protocol: null, warnings: [], highestSeverity: 'none' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: true, hostname: null, protocol: null, warnings: [], highestSeverity: 'none' };
  }

  const rawHostname = parsed.hostname.toLowerCase();
  const hostname = rawHostname.replace(/^www\./, '');
  if (!hostname) {
    return { safe: true, hostname: null, protocol: null, warnings: [], highestSeverity: 'none' };
  }

  const explicitDomains = new Set<string>();
  const trustedMap = new Map<string, { issuer: string; explicit: boolean }>();
  const trustedBaseDomains = new Set<string>();

  for (const acc of accounts) {
    for (const raw of acc.domains ?? []) {
      const clean = extractHostname(raw);
      if (clean) {
        explicitDomains.add(clean);
        trustedMap.set(clean, { issuer: acc.issuer, explicit: true });
        trustedBaseDomains.add(getBaseDomain(clean).baseDomain);
      }
    }
    for (const domain of getKnownDomainsForAccount(acc)) {
      if (!trustedMap.has(domain)) {
        trustedMap.set(domain, { issuer: acc.issuer, explicit: false });
      }
      trustedBaseDomains.add(getBaseDomain(domain).baseDomain);
    }
  }

  const warnings: DomainSecurityWarning[] = [];

  // 1. Punycode / IDN homograph check
  const hasPunycode = rawHostname.split('.').some((label) => label.startsWith('xn--'));
  const isExplicitlySaved = Array.from(explicitDomains).some((d) =>
    matchesTrustedDomain(hostname, d),
  );
  if (hasPunycode && !isExplicitlySaved) {
    warnings.push({
      reason: 'punycode',
      severity: 'high',
      hostname,
      title: 'Possible homograph domain (punycode)',
      detail: `${hostname} uses internationalized punycode characters (xn--) and is not explicitly saved in your vault.`,
    });
  }

  // 2. Lookalike / typosquat domain check
  const isTrusted = Array.from(trustedMap.keys()).some((d) => matchesTrustedDomain(hostname, d));
  if (!isTrusted && trustedMap.size > 0) {
    const { baseDomain: activeBase, sld: activeSld } = getBaseDomain(hostname);
    const activeSkeleton = homoglyphSkeleton(activeSld);
    let best: LookalikeCandidate | null = null;

    const consider = (candidate: LookalikeCandidate) => {
      if (!best) {
        best = candidate;
        return;
      }
      if (candidate.rank !== best.rank) {
        if (candidate.rank < best.rank) best = candidate;
        return;
      }
      if (candidate.explicit !== best.explicit) {
        if (candidate.explicit) best = candidate;
        return;
      }
      if (candidate.distance < best.distance) {
        best = candidate;
      }
    };

    for (const [trustedDomain, meta] of trustedMap.entries()) {
      const { baseDomain: trustedBase, sld: trustedSld } = getBaseDomain(trustedDomain);
      if (activeBase === trustedBase) continue;

      // Subdomain/prefix spoofing: e.g. github.com.evil.net, login.github.com-verify.net
      const embedsTrustedBase =
        hostname.startsWith(`${trustedBase}.`) ||
        hostname.includes(`.${trustedBase}.`) ||
        hostname.startsWith(`${trustedBase}-`) ||
        hostname.includes(`.${trustedBase}-`);
      if (embedsTrustedBase) {
        consider({
          rank: 1,
          distance: 0,
          explicit: meta.explicit,
          warning: {
            reason: 'lookalike',
            severity: 'high',
            hostname,
            resemblesDomain: trustedBase,
            resemblesIssuer: meta.issuer,
            title: `Lookalike of ${trustedBase}`,
            detail: `${hostname} embeds your saved domain ${trustedBase} (${meta.issuer}) inside a different site.`,
          },
        });
        continue;
      }

      // Homoglyph skeleton match: e.g. githuh/rnicrosoft/paypa1
      if (
        activeSld !== trustedSld &&
        activeSld.length >= 4 &&
        trustedSld.length >= 4 &&
        activeSkeleton === homoglyphSkeleton(trustedSld)
      ) {
        consider({
          rank: 1,
          distance: 0,
          explicit: meta.explicit,
          warning: {
            reason: 'lookalike',
            severity: 'high',
            hostname,
            resemblesDomain: trustedBase,
            resemblesIssuer: meta.issuer,
            title: `Lookalike of ${trustedBase}`,
            detail: `${hostname} visually mimics ${trustedBase} (${meta.issuer}) using lookalike characters.`,
          },
        });
        continue;
      }

      // Edit-distance typosquatting (Damerau-Levenshtein)
      const dist = damerauLevenshtein(activeSld, trustedSld);
      const isCloseTypo =
        (trustedSld.length >= 5 && dist === 1) ||
        (trustedSld.length >= 8 && dist === 2);
      if (isCloseTypo) {
        consider({
          rank: 2,
          distance: dist,
          explicit: meta.explicit,
          warning: {
            reason: 'lookalike',
            severity: 'high',
            hostname,
            resemblesDomain: trustedBase,
            resemblesIssuer: meta.issuer,
            title: `Possible typosquat of ${trustedBase}`,
            detail: `${hostname} closely resembles your saved domain ${trustedBase} (${meta.issuer}). Verify the address before entering a code.`,
          },
        });
        continue;
      }

      // Brand + auth-keyword bait: e.g. github-login.net
      if (
        trustedSld.length >= 5 &&
        activeSld !== trustedSld &&
        activeSld.includes(trustedSld) &&
        AUTH_BAIT_RE.test(activeSld)
      ) {
        consider({
          rank: 3,
          distance: Math.abs(activeSld.length - trustedSld.length),
          explicit: meta.explicit,
          warning: {
            reason: 'lookalike',
            severity: 'high',
            hostname,
            resemblesDomain: trustedBase,
            resemblesIssuer: meta.issuer,
            title: `Suspicious lookalike of ${trustedBase}`,
            detail: `${hostname} combines ${trustedSld} (${meta.issuer}) with sign-in keywords on an untrusted domain.`,
          },
        });
        continue;
      }

      // Same SLD with a different TLD: e.g. github.co instead of github.com
      if (
        trustedSld.length >= 5 &&
        activeSld === trustedSld &&
        !trustedBaseDomains.has(activeBase)
      ) {
        consider({
          rank: 4,
          distance: 1,
          explicit: meta.explicit,
          warning: {
            reason: 'lookalike',
            severity: 'high',
            hostname,
            resemblesDomain: trustedBase,
            resemblesIssuer: meta.issuer,
            title: `Different TLD than ${trustedBase}`,
            detail: `${hostname} uses the same name as ${trustedBase} (${meta.issuer}) with a different domain ending.`,
          },
        });
      }
    }

    if (best) {
      warnings.push((best as LookalikeCandidate).warning);
    }
  }

  // 3. Unencrypted HTTP check (skip localhost / LAN)
  if (parsed.protocol === 'http:' && !isLocalOrPrivateHost(hostname)) {
    warnings.push({
      reason: 'insecure_http',
      severity: 'medium',
      hostname,
      title: 'Unencrypted HTTP connection',
      detail: `${hostname} is not using HTTPS. Entering a 2FA code over plain HTTP exposes it on your network.`,
    });
  }

  let highestSeverity: DomainSecurityAssessment['highestSeverity'] = 'none';
  for (const w of warnings) {
    if (w.severity === 'high') {
      highestSeverity = 'high';
      break;
    }
    if (w.severity === 'medium') {
      highestSeverity = 'medium';
    }
  }

  return {
    safe: warnings.length === 0,
    hostname,
    protocol: parsed.protocol,
    warnings,
    highestSeverity,
  };
}
