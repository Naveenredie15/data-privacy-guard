import { type FirebaseApp, getApps, initializeApp } from 'firebase/app';
import { CustomProvider, initializeAppCheck } from 'firebase/app-check';

declare global {
  // Read by the App Check SDK at init time. Set only for dev builds.
  // eslint-disable-next-line no-var
  var FIREBASE_APPCHECK_DEBUG_TOKEN: string | boolean | undefined;
}

function readConfig() {
  const env = import.meta.env;
  const config = {
    apiKey: env.WXT_FIREBASE_API_KEY as string | undefined,
    authDomain: env.WXT_FIREBASE_AUTH_DOMAIN as string | undefined,
    projectId: env.WXT_FIREBASE_PROJECT_ID as string | undefined,
    appId: env.WXT_FIREBASE_APP_ID as string | undefined,
  };
  return config.apiKey && config.projectId && config.appId ? config : null;
}

export const isFirebaseConfigured = (): boolean => readConfig() !== null;

let app: FirebaseApp | null | undefined;

/**
 * Lazily initialises Firebase + App Check. Returns null when the build has no
 * Firebase config (rules-only mode — the extension still works).
 *
 * App Check: MV3 forbids remotely hosted code, so the reCAPTCHA providers
 * (which load a Google script) can't run in an extension page. We use a
 * CustomProvider that has no production attestation yet; development builds
 * set a debug token, which App Check uses instead of the provider.
 */
export function getFirebaseApp(): FirebaseApp | null {
  if (app !== undefined) return app;
  const config = readConfig();
  if (!config) {
    app = null;
    return app;
  }
  // Usage data for Firebase AI monitoring. Off unless a local dev build opts in,
  // so store builds never send it.
  const monitoring = import.meta.env.WXT_FIREBASE_MONITORING === 'true';
  app = getApps()[0] ?? initializeApp(config, { automaticDataCollectionEnabled: monitoring });

  const debugToken = import.meta.env.WXT_APPCHECK_DEBUG_TOKEN as string | undefined;
  if (debugToken) globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;

  initializeAppCheck(app, {
    provider: new CustomProvider({
      getToken: () =>
        Promise.reject(
          new Error('No App Check attestation provider for extensions yet; set a debug token.'),
        ),
    }),
    isTokenAutoRefreshEnabled: false,
  });
  return app;
}
