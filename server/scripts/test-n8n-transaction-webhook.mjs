/**
 * Sends a sample credit (deposit) and debit (withdrawal) event to the n8n
 * transaction workflow so you can confirm the automation receives it and sends
 * the member the email / WhatsApp alert.
 *
 * Usage (from the server folder):
 *   npm run test:transaction-webhook
 *   npm run test:transaction-webhook -- --email you@example.com --phone +2348012345678
 *   npm run test:transaction-webhook -- --url http://127.0.0.1:5678/webhook/member-transaction
 *
 * The URL comes from N8N_TRANSACTION_WEBHOOK_URL unless --url is passed.
 * Requests are signed with N8N_WEBHOOK_SECRET exactly like production traffic.
 */
import "dotenv/config";
import {
  buildTransactionNotificationPayload,
  triggerTransactionWebhook,
  signWebhookBody,
} from "../controllers/webhook.js";

const args = process.argv.slice(2);
const argValue = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};

const url = argValue("--url") || process.env.N8N_TRANSACTION_WEBHOOK_URL;
const email = argValue("--email") || "rolandmario2@gmail.com";
const phone = argValue("--phone") || "07011871220";

if (!url) {
  console.error(
    [
      "N8N_TRANSACTION_WEBHOOK_URL is not set.",
      "",
      "Add it to server/.env (and to your hosting env vars), for example:",
      "  N8N_TRANSACTION_WEBHOOK_URL=https://<n8n-host>/webhook/member-transaction",
      "",
      "or pass it for a one-off run:",
      "  npm run test:transaction-webhook -- --url https://<n8n-host>/webhook/member-transaction",
    ].join("\n")
  );
  process.exit(1);
}

const member = {
  _id: "68c93e1d6978ac95e8c5dd8f",
  title: "Mr",
  firstName: "Webhook",
  lastName: "Test",
  email,
  phoneNo: phone,
};

const scenarios = [
  { label: "credit (deposit)", transactionType: "deposit", savingAmount: 5000, balanceAfter: 55000 },
  { label: "debit (withdrawal)", transactionType: "withdraw", savingAmount: 2000, balanceAfter: 45000 },
];

console.log(`Testing n8n transaction webhook: ${url}`);
console.log(`Test recipient -> email: ${email} | phone: ${member.phoneNo}\n`);

let failures = 0;

for (const scenario of scenarios) {
  const transaction = {
    _id: `test-${scenario.transactionType}-${Date.now()}`,
    BVN: 12345678901,
    savingAmount: scenario.savingAmount,
    loanAmount: 0,
    transactionType: scenario.transactionType,
    comment: "GTCS webhook delivery test",
    dateCreated: new Date(),
  };
  const account = { savingAmount: scenario.balanceAfter, loanAmount: 0 };

  const payload = buildTransactionNotificationPayload({ transaction, member, account });
  const signature =
    process.env.N8N_WEBHOOK_SECRET && signWebhookBody(JSON.stringify(payload), process.env.N8N_WEBHOOK_SECRET);

  const status = await triggerTransactionWebhook({ transaction, member, account });
  const accepted = typeof status === "number" && status >= 200 && status < 300;

  if (!accepted) failures += 1;

  console.log(`${accepted ? "PASS" : "FAIL"} - ${scenario.label}`);
  console.log(`  event:     ${payload.event}`);
  console.log(`  direction: ${payload.direction} | template: ${payload.template}`);
  console.log(`  amount:    NGN ${payload.amount.toLocaleString()} (balance after: NGN ${payload.balanceAfter.toLocaleString()})`);
  console.log(`  signed:    ${signature ? "yes (x-gtcs-signature)" : "no (N8N_WEBHOOK_SECRET not set)"}`);
  console.log(`  http:      ${status ?? "no response"}\n`);
}

console.log(
  failures === 0
    ? "RESULT: n8n accepted both credit and debit events - check the member's email/WhatsApp (and the n8n execution log)."
    : `RESULT: ${failures} event(s) were not accepted by n8n - check the URL, workflow activation and N8N_WEBHOOK_SECRET.`
);
process.exit(failures === 0 ? 0 : 1);
