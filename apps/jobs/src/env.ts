// Bindings and settings of eternity-jobs (wrangler.jsonc).
export interface Env {
  RELAY: DurableObjectNamespace;
  LIVE: DurableObjectNamespace;
  EXAM_ROOM: DurableObjectNamespace<import("./exam.ts").ExamRoom>;  // the exam room objects (0845, src/exam.ts)
  EXAM_GATE: DurableObjectNamespace<import("./exam.ts").ExamGate>;  // the start places of room exams
  WEBHOOKS: Queue;
  NOTIFY: Queue;
  ALERTS: Queue;
  FILES: Queue;          // eternity-files: marks files to build and write (src/files.ts)
  RESULTS: R2Bucket;      // eternity-results: the marks files (src/files.ts)
  REST_URL: string;       // the data API: https://<db host>/jobs/v1 (the jobs lane) (the test rig: http://127.0.0.1:8301)
  TICK_MS: string;        // how often the relay looks for due work
  LIVE_MS: string;        // how often it looks for live signals
  LIVE_SHARDS: string;    // how many Live objects share the open browsers (changing it moves everyone: they reconnect)
  EXAM_SHARDS: string;    // how many exam room objects share the calls (by attempt; at most 7, under the jobs lane's 8 connections)
  EXAM_START_SLOTS: string; // room exams starting at the same moment (the rest wait their turn)
  AUTH_URL: string;       // the sign-in service: https://<db host>/auth/v1
  ANON_KEY: string;       // the public key every browser already has (asks the sign-in service about older tokens)
  BASE_DOMAIN: string;    // pages allowed to open live connections: https://<this> and its subdomains
  SERVICE_KEY: string;    // secret: the service role key (the same one the product Workers use)
  RESEND_API_KEY?: string; // secret, optional: transport alert emails (held in the database until it is set, as before)
  MAIL_FROM?: string;
}
