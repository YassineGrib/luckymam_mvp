// Pure helpers for the SATIM-IPAY (EPG) integration. No I/O here so they can be
// unit-tested. Field names and rules come from the SATIM "Principale" page on
// certweb.satim.dz (register.do / acknowledgeTransaction.do).
import crypto from "node:crypto";

/** Server-side plan prices in DZD. Keep in sync with lib/features/subscription/models/subscription_models.dart. */
export const PLAN_PRICES_DZD = Object.freeze({ premium: 2490, vip: 9890 });

/** SATIM minimum order amount in DZD. */
export const MIN_AMOUNT_DZD = 50;

const LANGUAGES = new Set(["AR", "FR", "EN"]);

export function normalizeLanguage(value) {
  const upper = String(value ?? "").toUpperCase();
  return LANGUAGES.has(upper) ? upper : "FR";
}

/** DZD -> SATIM amount (multiplied by 100, integer). */
export function toSatimAmount(amountDzd) {
  const n = Number(amountDzd);
  if (!Number.isFinite(n) || n < MIN_AMOUNT_DZD) {
    throw new RangeError(`Amount must be at least ${MIN_AMOUNT_DZD} DZD`);
  }
  return Math.round(n * 100);
}

/** orderNumber is AN..10 and must be unique per transaction. */
export function newOrderNumber(randomBytes = crypto.randomBytes) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  let out = "";
  for (let i = 0; i < 10; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/** Form body for register.do. POST is recommended by SATIM over GET. */
export function buildRegisterBody({
  userName,
  password,
  terminalId,
  orderNumber,
  amountDzd,
  returnUrl,
  failUrl,
  description = "",
  language = "FR",
}) {
  const body = new URLSearchParams();
  body.set("userName", userName);
  body.set("password", password);
  body.set("orderNumber", orderNumber);
  body.set("amount", String(toSatimAmount(amountDzd)));
  body.set("currency", "012");
  body.set("returnUrl", returnUrl);
  body.set("failUrl", failUrl);
  if (description) body.set("description", description.slice(0, 512));
  body.set("language", normalizeLanguage(language));
  body.set(
    "jsonParams",
    JSON.stringify({ force_terminal_id: terminalId, udf1: orderNumber }),
  );
  return body;
}

/** Interprets the register.do JSON response. */
export function parseRegisterResponse(json) {
  const errorCode = String(json?.errorCode ?? json?.ErrorCode ?? "");
  if (errorCode === "0" && json?.orderId && json?.formUrl) {
    return { ok: true, orderId: String(json.orderId), formUrl: String(json.formUrl) };
  }
  return {
    ok: false,
    errorCode: errorCode || "unknown",
    message: String(json?.errorMessage ?? json?.ErrorMessage ?? "Order registration failed"),
  };
}

/** Form body for acknowledgeTransaction.do. */
export function buildAcknowledgeBody({ userName, password, mdOrder, language = "FR" }) {
  const body = new URLSearchParams();
  body.set("userName", userName);
  body.set("password", password);
  body.set("mdOrder", mdOrder);
  body.set("language", normalizeLanguage(language));
  return body;
}

/**
 * Decides the outcome of an order from the acknowledgeTransaction.do response.
 * A payment counts as paid only if the gateway reports success, the order is
 * "deposited" (OrderStatus 2), and order number and amount match what we
 * registered, so a tampered return URL can never grant a subscription.
 */
export function evaluateAcknowledge(ack, expected) {
  const errorCode = String(ack?.ErrorCode ?? ack?.errorCode ?? "");
  const orderStatus = ack?.OrderStatus === undefined ? null : Number(ack.OrderStatus);
  const actionCode = String(ack?.actionCode ?? "");

  if (errorCode !== "0") {
    return { status: "failed", reason: `gateway_error_${errorCode || "unknown"}` };
  }
  if (orderStatus === 0) return { status: "pending", reason: "not_paid_yet" };
  if (orderStatus !== 2) return { status: "failed", reason: `order_status_${orderStatus}` };
  if (actionCode !== "0") return { status: "failed", reason: `action_code_${actionCode}` };
  if (String(ack?.OrderNumber ?? "") !== String(expected.orderNumber)) {
    return { status: "failed", reason: "order_number_mismatch" };
  }
  if (Number(ack?.Amount ?? ack?.depositAmount) !== Number(expected.amountCentimes)) {
    return { status: "failed", reason: "amount_mismatch" };
  }
  return { status: "paid", reason: "ok" };
}

/** Subset of the acknowledge response that is safe to keep (no full PAN). */
export function summarizeAcknowledge(ack) {
  return {
    orderStatus: ack?.OrderStatus ?? null,
    actionCode: ack?.actionCode ?? null,
    actionCodeDescription: ack?.actionCodeDescription ?? null,
    errorCode: ack?.ErrorCode ?? null,
    approvalCode: ack?.approvalCode ?? null,
    pan: ack?.Pan ?? null,
    respCode: ack?.params?.respCode ?? null,
  };
}

/** Subscriptions are annual (see CLAUDE.md). */
export function subscriptionEndDate(now = new Date()) {
  const end = new Date(now);
  end.setFullYear(end.getFullYear() + 1);
  return end;
}
