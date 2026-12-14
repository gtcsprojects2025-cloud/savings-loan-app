import crypto from "node:crypto";
import prepareNumbersForSMS from "./formatPhoneNumber.js";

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

/**
 * Builds the payload pushed to n8n when money moves on a member's account.
 *
 * A deposit is a CREDIT and a withdrawal is a DEBIT, so the workflow can route
 * on `direction` (or `template`) and reuse one email/WhatsApp template pair.
 * `message` holds a ready-to-send plain-text alert for WhatsApp/SMS so n8n does
 * not have to rebuild the wording.
 */
export function buildTransactionNotificationPayload({ transaction, member, account }) {
  const tx = transaction ?? {};
  const memberRecord = member ?? {};
  const accountRecord = account ?? {};

  const transactionType = String(tx.transactionType ?? "").toLowerCase();
  const isDeposit = transactionType === "deposit";
  const direction = isDeposit ? "credit" : "debit";

  const amount = Number(tx.savingAmount ?? 0) || 0;
  const loanAmount = Number(tx.loanAmount ?? 0) || 0;
  const balanceAfter = Number(accountRecord.savingAmount ?? 0) || 0;
  const loanBalance = Number(accountRecord.loanAmount ?? 0) || 0;

  const email = memberRecord.email || tx.email || accountRecord.email || "";
  const rawPhoneNo = memberRecord.phoneNo || tx.phoneNo || accountRecord.phoneNo || "";
  const name =
    [memberRecord.title, memberRecord.firstName, memberRecord.lastName]
      .filter(Boolean)
      .join(" ")
      .trim() || email;

  const date = new Date().toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const money = (value) => `NGN ${Number(value).toLocaleString("en-NG")}.00`;
  const message = isDeposit
    ? `Credit Alert!\n${money(amount)} has been credited to your GTCS Saving Account.\nBalance: ${money(balanceAfter)}\nDate: ${date}`
    : `Debit Alert!\n${money(amount)} has been debited from your GTCS Saving Account.\nBalance: ${money(balanceAfter)}\nDate: ${date}`;

  return {
    event: isDeposit ? "transaction.deposit" : "transaction.withdrawal",
    // Transaction _id: stable, so n8n can dedupe a retried delivery.
    eventId: String(tx._id ?? `${transactionType}-${Date.now()}`),
    occurredAt: new Date().toISOString(),
    direction, // "credit" (deposit) | "debit" (withdrawal)
    template: isDeposit ? "credit-alert" : "debit-alert",
    transactionType,
    amount,
    currency: "NGN",
    balanceAfter,
    loanAmount,
    loanBalance,
    comment: tx.comment ?? "",
    message,
    // Flat convenience fields, same shape as the member.registered event.
    name,
    email,
    phone: rawPhoneNo ? prepareNumbersForSMS(rawPhoneNo) : "",
    // BVN is intentionally NOT forwarded - the id fields below are enough to
    // identify the member/transaction inside the automation.
    member: {
      id: memberRecord._id ? String(memberRecord._id) : "",
      title: memberRecord.title ?? "",
      firstName: memberRecord.firstName ?? "",
      lastName: memberRecord.lastName ?? "",
      email,
      phoneNo: rawPhoneNo ? String(rawPhoneNo) : "",
    },
    transaction: {
      id: tx._id ? String(tx._id) : "",
      savingAmount: amount,
      loanAmount,
      transactionType,
      comment: tx.comment ?? "",
      dateCreated: tx.dateCreated ?? new Date().toISOString(),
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
 * Posts a payload to an n8n Webhook node using the shared security headers,
 * timeout and retry policy.
 *
 * Failures are logged and swallowed on purpose: a broken or slow automation
 * must never block, fail, or slow down an API request.
 */
async function postToN8n({ url, payload, label }) {
  const secret = process.env.N8N_WEBHOOK_SECRET ?? "";
  const timeoutMs = Number(process.env.N8N_WEBHOOK_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const maxAttempts = Number(process.env.N8N_WEBHOOK_RETRIES) || DEFAULT_ATTEMPTS;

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
        console.log(`n8n ${label} delivered for ${payload.eventId} (status ${response.status})`);
        return response.status;
      }

      console.error(`n8n ${label} rejected ${payload.eventId} with status ${response.status}`);
      // A 4xx means the n8n workflow/config is wrong - retrying cannot fix that.
      if (response.status < 500) return response.status;
    } catch (error) {
      console.error(`n8n ${label} attempt ${attempt} failed:`, error.message);
    }

    if (attempt < maxAttempts) await sleep(RETRY_DELAY_MS * attempt);
  }

  console.error(`n8n ${label} gave up after ${maxAttempts} attempts for ${payload.eventId}`);
  return null;
}

/**
 * Pushes a "member.registered" event to the n8n Webhook node.
 */
export async function triggerMemberRegisteredWebhook(member) {
  const url = process.env.N8N_MEMBER_WEBHOOK_URL;
  if (!url) {
    console.log("n8n webhook skipped: N8N_MEMBER_WEBHOOK_URL is not set");
    return null;
  }

  return postToN8n({
    url,
    payload: buildMemberRegisteredPayload(member),
    label: "member webhook",
  });
}

/**
 * Pushes a "transaction.deposit" (credit) or "transaction.withdrawal" (debit)
 * event to the n8n Webhook node, which sends the member the matching
 * email / WhatsApp alert.
 *
 * Member registration and transaction alerts normally share one n8n workflow,
 * so this falls back to N8N_MEMBER_WEBHOOK_URL. Set
 * N8N_TRANSACTION_WEBHOOK_URL only when you want to split them.
 *
 * Skips quietly when neither URL is configured, so local development and
 * environments without automations keep working.
 */
export async function triggerTransactionWebhook({ transaction, member, account }) {
  const url = process.env.N8N_TRANSACTION_WEBHOOK_URL || process.env.N8N_MEMBER_WEBHOOK_URL;
  if (!url) {
    console.log(
      "n8n transaction webhook skipped: neither N8N_TRANSACTION_WEBHOOK_URL nor N8N_MEMBER_WEBHOOK_URL is set"
    );
    return null;
  }

  const payload = buildTransactionNotificationPayload({ transaction, member, account });

  return postToN8n({
    url,
    payload,
    label: `${payload.direction} notification webhook`,
  });
}
