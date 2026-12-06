// Bindings and settings of eternity-jobs (wrangler.jsonc).
export interface Env {
  RELAY: DurableObjectNamespace;
  WEBHOOKS: Queue;
  NOTIFY: Queue;
  ALERTS: Queue;
  REST_URL: string;       // the data API: https://<db host>/rest/v1 (the test rig: http://127.0.0.1:8301)
  TICK_MS: string;        // how often the relay looks for due work
  SERVICE_KEY: string;    // secret: the service role key (the same one the product Workers use)
  RESEND_API_KEY?: string; // secret, optional: transport alert emails (held in the database until it is set, as before)
  MAIL_FROM?: string;
}
