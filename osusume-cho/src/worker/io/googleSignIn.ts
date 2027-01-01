import { profileFrom } from "../domain/google";
import type { GoogleSignInPort } from "../ports/google";
import type { Fetcher, Now } from "../ports/system";
import { toBase64url } from "./base64url";

// OpenID Connect の認可コード + PKCE

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

/**
 * ID トークンの中身。Google のトークンの窓口から TLS で直接受け取ったものだけを渡すので、
 * 署名は確かめない（OpenID Connect Core 3.1.3.7 の 6）。画面や友達から届いたトークンには使わない
 */
function claimsOf(idToken: unknown): Record<string, unknown> | null {
  if (typeof idToken !== "string") return null;
  try {
    const payload = idToken.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/");
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), (ch) => ch.charCodeAt(0)))) as Record<string, unknown> | null;
  } catch {
    return null;
  }
}

export const googleSignIn = ({ clientId, clientSecret, fetcher, now }: { clientId: string; clientSecret: string; fetcher: Fetcher; now: Now }): GoogleSignInPort => ({
  authorizeUrl: async ({ state, nonce, verifier }, redirectUri) => {
    const challenge = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: toBase64url(challenge),
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return `${AUTHORIZE_URL}?${params}`;
  },

  profile: async (code, { nonce, verifier }, redirectUri) => {
    try {
      const res = await fetcher(TOKEN_URL, {
        method: "POST",
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
          code_verifier: verifier,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json()) as { id_token?: unknown; error?: unknown };
      if (!res.ok) {
        console.error("Google がログインを断りました", res.status, body.error);
        return null;
      }
      const claims = claimsOf(body.id_token);
      return claims && profileFrom(claims, { clientId, nonce, now: now() });
    } catch (error) {
      console.error("Google とのやりとりに失敗しました", error);
      return null;
    }
  },
});
