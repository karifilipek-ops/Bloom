// Checks a Supabase access token on this server, without asking Supabase Auth. Used only where Auth can no longer
// vouch for the token: account deletion asks it when GET /auth/v1/user refuses (the account may already be gone).
//   verifyAccessToken(c, token) -> Promise<{ sub } | null>
// Accepts only ES256 / RS256, checked against the project's public signing keys from <url>/auth/v1/.well-known/jwks.json
// (matched by kid; a kid not in the cached keys refetches them, at most once a minute); no secret is needed or held.
// Any other alg ('none', HS256 and the rest) is refused before anything else is looked at: a project still on the legacy
// shared secret gets no local check here (account deletion then relies on Auth's own user_not_found answer).
// aud may be a string or an array; it must contain 'authenticated'.
// Then: exp in the future, nbf (if present) not ahead, aud 'authenticated', iss '<url>/auth/v1', role 'authenticated'
// when present, sub a UUID. Returns null for anything else; the token itself is never logged.
import { createPublicKey, verify as verifySig } from "node:crypto";
import { deps, isUuid } from "./habits.mjs";

const ALGS = { ES256: "ec", RS256: "rsa" };
const SKEW = 30;                                         // seconds of clock skew allowed on nbf and iat only (never on exp)
const JWKS_TTL = 10 * 60 * 1000;
const REFRESH_GAP = 60 * 1000;                           // a forced refetch (unknown kid) at most once a minute
let jwks = { url: "", at: 0, keys: [] };
let forced = { url: "", at: -Infinity };

export function clearJwksCache() { jwks = { url: "", at: 0, keys: [] }; forced = { url: "", at: -Infinity }; }

function part(s) {
  try { return JSON.parse(Buffer.from(s, "base64url").toString("utf8")); } catch { return null; }
}
function b64url(s) { return /^[A-Za-z0-9_-]*$/.test(s); }

async function keysFor(c, force) {
  const url = c.url + "/auth/v1/.well-known/jwks.json";
  const cached = jwks.url === url ? jwks.keys : [];
  if (!force && jwks.url === url && deps.now() - jwks.at < JWKS_TTL) return jwks.keys;
  if (force) {
    if (forced.url === url && deps.now() - forced.at < REFRESH_GAP) return cached;
    forced = { url, at: deps.now() };
  }
  let r;
  try { r = await deps.fetch(url, { headers: { apikey: c.publishable } }); } catch { return []; }
  if (!r || !r.ok) return [];
  const b = await r.json().catch(() => null);
  const keys = b && Array.isArray(b.keys) ? b.keys.filter((k) => k && typeof k === "object") : [];
  jwks = { url, at: deps.now(), keys };
  return keys;
}

function sigOk(alg, input, sig, key) {
  try {
    const pub = createPublicKey({ key, format: "jwk" });
    if (alg === "ES256") {
      if (pub.asymmetricKeyType !== "ec" || (pub.asymmetricKeyDetails || {}).namedCurve !== "prime256v1") return false;
      return verifySig("sha256", Buffer.from(input), { key: pub, dsaEncoding: "ieee-p1363" }, sig);
    }
    if (pub.asymmetricKeyType !== "rsa") return false;
    return verifySig("sha256", Buffer.from(input), pub, sig);
  } catch { return false; }
}

export async function verifyAccessToken(c, token) {
  if (typeof token !== "string" || token.length > 4096) return null;
  const bits = token.split(".");
  if (bits.length !== 3 || !bits.every((x) => x && b64url(x))) return null;
  const head = part(bits[0]), claims = part(bits[1]);
  if (!head || !claims || typeof head !== "object" || typeof claims !== "object") return null;
  const alg = head.alg;
  if (typeof alg !== "string" || !Object.prototype.hasOwnProperty.call(ALGS, alg)) return null;   // 'none' and the rest
  if (head.crit !== undefined) return null;
  const input = bits[0] + "." + bits[1], sig = Buffer.from(bits[2], "base64url");

  const kty = ALGS[alg] === "ec" ? "EC" : "RSA";
  const pick = (keys) => keys.filter((k) => k.kty === kty && (!k.alg || k.alg === alg) && (!k.use || k.use === "sig") && (head.kid === undefined || k.kid === head.kid));
  let found = pick(await keysFor(c, false));
  if (!found.length && head.kid !== undefined) found = pick(await keysFor(c, true));   // a key rotated in since the cache
  const good = found.some((k) => sigOk(alg, input, sig, k));
  if (!good) return null;

  const now = Math.floor(deps.now() / 1000);
  if (typeof claims.exp !== "number" || !(claims.exp > now)) return null;
  if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > now + SKEW)) return null;
  if (claims.iat !== undefined && (typeof claims.iat !== "number" || claims.iat > now + SKEW)) return null;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes("authenticated")) return null;
  if (claims.iss !== c.url + "/auth/v1") return null;
  if (claims.role !== undefined && claims.role !== "authenticated") return null;
  if (!isUuid(claims.sub)) return null;
  return { sub: claims.sub };
}
