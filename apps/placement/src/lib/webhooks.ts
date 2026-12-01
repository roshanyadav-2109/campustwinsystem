// Package E: how a receiver checks an Eternity Placement webhook (shown on the Developer page).
export const SIGNATURE_HELP = [
  "Each call carries X-Eternity-Timestamp (unix seconds), X-Eternity-Event, X-Eternity-Delivery and X-Eternity-Signature.",
  "Signature: v1= followed by hex HMAC-SHA256 of timestamp + \".\" + the raw body, keyed with your signing secret.",
  "Reject calls whose timestamp is more than 5 minutes old, and compare signatures in constant time.",
  "Answer 2xx within 8 seconds. Failed calls are retried after 1, 5, 15 and 60 minutes, then 3, 6 and 12 hours; after 10 failures in a row the address is switched off.",
];
