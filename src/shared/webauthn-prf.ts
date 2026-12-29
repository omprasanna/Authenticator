import { randomBytes } from '../core/crypto';
import { PRF_SALT_BYTES } from '../core/passkey-unlock';

interface PrfExtensionResult {
  enabled?: boolean;
  results?: {
    first?: BufferSource;
  };
}

interface ExtensionResultsWithPrf {
  prf?: PrfExtensionResult;
}

interface ClientCapabilitiesLike {
  userVerifyingPlatformAuthenticator?: boolean;
  'extension:prf'?: boolean;
  conditionalGet?: boolean;
}

interface PublicKeyCredentialStaticLike {
  getClientCapabilities?: () => Promise<ClientCapabilitiesLike>;
  isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean>;
}

const PRF_UNSUPPORTED_ERROR =
  'This authenticator or browser does not support WebAuthn PRF key derivation. Try a modern platform biometric or FIDO2 security key.';

function extractPrfFirstBytes(results: unknown): Uint8Array | null {
  const prf = (results as ExtensionResultsWithPrf | undefined)?.prf;
  const first = prf?.results?.first;
  if (!first) return null;
  if (first instanceof ArrayBuffer) {
    return new Uint8Array(first).slice();
  }
  if (ArrayBuffer.isView(first)) {
    return new Uint8Array(first.buffer, first.byteOffset, first.byteLength).slice();
  }
  return null;
}

/**
 * Checks whether native WebAuthn APIs are available in this context without blocking roaming keys.
 */
export async function checkPasskeyPrfAvailability(): Promise<{
  supported: boolean;
  platformAvailable: boolean;
  reason?: string;
}> {
  if (globalThis.isSecureContext === false) {
    return {
      supported: false,
      platformAvailable: false,
      reason: 'WebAuthn requires a secure browser context.',
    };
  }
  if (
    typeof PublicKeyCredential === 'undefined' ||
    !globalThis.navigator?.credentials?.create ||
    !globalThis.navigator?.credentials?.get
  ) {
    return {
      supported: false,
      platformAvailable: false,
      reason: 'WebAuthn is unavailable in this browser.',
    };
  }

  let platformAvailable = false;
  const pkc = PublicKeyCredential as unknown as PublicKeyCredentialStaticLike;
  try {
    if (typeof pkc.getClientCapabilities === 'function') {
      const caps = await pkc.getClientCapabilities();
      if (typeof caps?.userVerifyingPlatformAuthenticator === 'boolean') {
        platformAvailable = caps.userVerifyingPlatformAuthenticator;
      } else if (typeof pkc.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
        platformAvailable = await pkc.isUserVerifyingPlatformAuthenticatorAvailable();
      }
      if (caps?.['extension:prf'] === false) {
        return {
          supported: false,
          platformAvailable,
          reason: 'This browser does not support WebAuthn PRF.',
        };
      }
    } else if (typeof pkc.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      platformAvailable = await pkc.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    platformAvailable = false;
  }

  return { supported: true, platformAvailable };
}

/**
 * Requests a WebAuthn PRF assertion for an enrolled credential ID and salt.
 */
export async function evaluatePrfAssertion(
  credentialId: Uint8Array,
  prfSalt: Uint8Array,
  transports?: string[],
): Promise<Uint8Array> {
  if (!globalThis.navigator?.credentials?.get) {
    throw new Error('WebAuthn is unavailable in this browser.');
  }

  const descriptor: PublicKeyCredentialDescriptor = {
    type: 'public-key',
    id: credentialId as BufferSource,
    ...(transports && transports.length > 0
      ? { transports: transports as AuthenticatorTransport[] }
      : {}),
  };

  const options: CredentialRequestOptions = {
    publicKey: {
      challenge: randomBytes(32) as BufferSource,
      allowCredentials: [descriptor],
      userVerification: 'required',
      timeout: 60_000,
      extensions: {
        prf: {
          eval: {
            first: prfSalt as BufferSource,
          },
        },
      } as unknown as AuthenticationExtensionsClientInputs,
    },
  };

  const assertion = (await navigator.credentials.get(options)) as PublicKeyCredential | null;
  if (!assertion) {
    throw new Error('No passkey assertion was returned.');
  }

  const prfOutput = extractPrfFirstBytes(assertion.getClientExtensionResults());
  if (!prfOutput) {
    throw new Error(PRF_UNSUPPORTED_ERROR);
  }
  return prfOutput;
}

/**
 * Creates a new WebAuthn credential bound to the extension origin and verifies PRF output.
 * Falls back to an immediate assertion if `create()` reports `prf.enabled: true` without `results.first`.
 */
export async function createPrfPasskeyCredential(options?: {
  label?: string;
}): Promise<{
  credentialId: Uint8Array;
  prfSalt: Uint8Array;
  prfOutput: Uint8Array;
  transports: string[];
}> {
  if (!globalThis.navigator?.credentials?.create) {
    throw new Error('WebAuthn is unavailable in this browser.');
  }

  const prfSalt = randomBytes(PRF_SALT_BYTES);
  const displayLabel = options?.label?.trim() || 'Authenticator Vault';

  const creationOptions: CredentialCreationOptions = {
    publicKey: {
      challenge: randomBytes(32) as BufferSource,
      rp: { name: 'Authenticator' },
      user: {
        id: randomBytes(16) as BufferSource,
        name: displayLabel,
        displayName: displayLabel,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -8 },
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
      timeout: 60_000,
      extensions: {
        prf: {
          eval: {
            first: prfSalt as BufferSource,
          },
        },
      } as unknown as AuthenticationExtensionsClientInputs,
    },
  };

  const credential = (await navigator.credentials.create(
    creationOptions,
  )) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error('No passkey credential was created.');
  }

  const credentialId = new Uint8Array(credential.rawId).slice();
  const attestation = credential.response as AuthenticatorAttestationResponse;
  const transports =
    typeof attestation?.getTransports === 'function' ? attestation.getTransports() : [];

  const extResults = credential.getClientExtensionResults() as ExtensionResultsWithPrf;
  const directOutput = extractPrfFirstBytes(extResults);
  if (directOutput) {
    return { credentialId, prfSalt, prfOutput: directOutput, transports };
  }

  if (!extResults?.prf?.enabled) {
    throw new Error(PRF_UNSUPPORTED_ERROR);
  }

  const prfOutput = await evaluatePrfAssertion(credentialId, prfSalt, transports);
  return { credentialId, prfSalt, prfOutput, transports };
}
