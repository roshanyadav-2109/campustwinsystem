// Bindings and settings of eternity-jobs (wrangler.jsonc).
export interface Env {
  RELAY: DurableObjectNamespace;
  LIVE: DurableObjectNamespace;
  WEBHOOKS: Queue;
  NOTIFY: Queue;
  ALERTS: Queue;
  FILES: Queue;          // eternity-files: marks files to build and write (src/files.ts)
  RESULTS: R2Bucket;      // eternity-results: the marks files (src/files.ts)
  REST_URL: string;       // the data API: https://<db host>/jobs/v1 (the jobs lane) (the test rig: http://127.0.0.1:8301)
  TICK_MS: string;        // how often the relay looks for due work
  LIVE_MS: string;        // how often it looks for live signals
  LIVE_SHARDS: string;    // how many Live objects share the open browsers (changing it moves everyone: they reconnect)
  AUTH_URL: string;       // the sign-in service: https://<db host>/auth/v1
  ANON_KEY: string;       // the public key every browser already has (asks the sign-in service about older tokens)
  BASE_DOMAIN: string;    // pages allowed to open live connections: https://<this> and its subdomains
  SERVICE_KEY: string;    // secret: the service role key (the same one the product Workers use)
  RESEND_API_KEY?: string; // secret, optional: transport alert emails (held in the database until it is set, as before)
  MAIL_FROM?: string;
}
