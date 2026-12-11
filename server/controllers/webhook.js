import crypto from "node:crypto";

const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_ATTEMPTS = 2;
const RETRY_DELAY_MS = 400;

/**
 * Builds the payload pushed to n8n when a member registers.
 * Password, NIN and BVN are intentionally excluded - a welcome message
 * never needs them, and they should not travel through an automation.
 */
export function buildMemberRegisteredPayload(member) {
  return {
    event: "member.registered",
    eventId: String(member._id), // stable id so n8n can dedupe retries
    occurredAt: new Date().toISOString(),
    // Flat convenience fields: the n8n workflow validates a top-level name/email,
    // so they are duplicated here (the nested `member` object stays canonical).
    name: [member.firstName, member.lastName].filter(Boolean).join(" ").trim(),
    email: member.email ?? "",
    member: {
      id: String(member._id),
      title: member.title ?? "",
      firstName: member.firstName ?? "",
      lastName: member.lastName ?? "",
      otherNames: member.otherNames ?? "",
      email: member.email ?? "",
      phoneNo: member.phoneNo ?? "",
      nextOfKin: member.nextOfKin ?? "",
      nextOfKinPhone: member.nextOfKinPhone ?? "",
      // registerSchema has no timestamps, so derive the signup time from the ObjectId
      createdAt: member._id?.getTimestamp?.() ?? new Date(),
    },
  };
}

// HMAC of the exact raw body, so n8n can verify the call really came from us
// (verify against the Webhook node's "Raw Body" option, not a re-stringified body).
export function signWebhookBody(rawBody, secret) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Pushes a "member.registered" event to the n8n Webhook node.
 *
 * Failures are logged and swallowed on purpose: a broken or slow automation
 * must never block, fail, or slow down member registration.
 */
export async function triggerMemberRegisteredWebhook(member) {
  const url = process.env.N8N_MEMBER_WEBHOOK_URL;
  if (!url) {
    console.log("n8n webhook skipped: N8N_MEMBER_WEBHOOK_URL is not set");
    return null;
  }

  const secret = process.env.N8N_WEBHOOK_SECRET ?? "";
  const timeoutMs = Number(process.env.N8N_WEBHOOK_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const maxAttempts = Number(process.env.N8N_WEBHOOK_RETRIES) || DEFAULT_ATTEMPTS;

  const payload = buildMemberRegisteredPayload(member);
  const body = JSON.stringify(payload);

  const headers = {
    "Content-Type": "application/json",
    "x-gtcs-event": payload.event,
    "x-gtcs-delivery": payload.eventId,
  };

  if (secret) {
    headers["x-webhook-secret"] = secret; // simple shared secret
    headers["x-gtcs-signature"] = `sha256=${signWebhookBody(body, secret)}`; // HMAC of the raw body
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) {
        console.log(`n8n webhook delivered for member ${payload.eventId} (status ${response.status})`);
        return response.status;
      }

      console.error(`n8n webhook rejected member ${payload.eventId} with status ${response.status}`);
      // A 4xx means the n8n workflow/config is wrong - retrying cannot fix that.
      if (response.status < 500) return response.status;
    } catch (error) {
      console.error(`n8n webhook attempt ${attempt} failed:`, error.message);
    }

    if (attempt < maxAttempts) await sleep(RETRY_DELAY_MS * attempt);
  }

  console.error(`n8n webhook gave up after ${maxAttempts} attempts for member ${payload.eventId}`);
  return null;
}
