// Smoke test for the SATIM test platform. Registers one 50 DA order and prints
// the result. Credentials are read from the environment, never from files:
//
//   $env:SATIM_USERNAME = "..."; $env:SATIM_PASSWORD = "..."; $env:SATIM_TERMINAL_ID = "E010..."
//   node functions/scripts/satim-smoke.mjs
//
// To finish a payment: open the printed formUrl, pay with a SATIM test card, then run
//   node functions/scripts/satim-smoke.mjs <orderId>
// to read the order status with acknowledgeTransaction.do.
import {
  buildAcknowledgeBody,
  buildRegisterBody,
  newOrderNumber,
  parseRegisterResponse,
  summarizeAcknowledge,
} from "../satim-core.mjs";

const base = process.env.SATIM_BASE_URL || "https://test2.satim.dz/payment/rest";
const { SATIM_USERNAME: userName, SATIM_PASSWORD: password, SATIM_TERMINAL_ID: terminalId } =
  process.env;

if (!userName || !password || !terminalId) {
  console.error("Set SATIM_USERNAME, SATIM_PASSWORD and SATIM_TERMINAL_ID first.");
  process.exit(1);
}

async function post(path, body) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON response (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
}

const orderId = process.argv[2];

if (orderId) {
  const ack = await post(
    "/public/acknowledgeTransaction.do",
    buildAcknowledgeBody({ userName, password, mdOrder: orderId }),
  );
  console.log("OrderStatus 2 = paid. Summary:", summarizeAcknowledge(ack));
} else {
  const orderNumber = newOrderNumber();
  const json = await post(
    "/register.do",
    buildRegisterBody({
      userName,
      password,
      terminalId,
      orderNumber,
      amountDzd: 50,
      returnUrl: "https://luckymam-app-dv.web.app/#/payment-success",
      failUrl: "https://luckymam-app-dv.web.app/#/payment-failure",
      description: "Luckymam smoke test",
      language: "FR",
    }),
  );
  const parsed = parseRegisterResponse(json);
  console.log(parsed.ok ? { ok: true, orderNumber, orderId: parsed.orderId, formUrl: parsed.formUrl } : parsed);
  if (!parsed.ok) console.log("Raw response:", JSON.stringify(json));
}
