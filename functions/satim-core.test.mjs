import test from "node:test";
import assert from "node:assert/strict";
import {
  PLAN_PRICES_DZD,
  buildAcknowledgeBody,
  buildRegisterBody,
  evaluateAcknowledge,
  newOrderNumber,
  normalizeLanguage,
  parseRegisterResponse,
  subscriptionEndDate,
  summarizeAcknowledge,
  toSatimAmount,
} from "./satim-core.mjs";

test("amount is multiplied by 100 and respects the 50 DA minimum", () => {
  assert.equal(toSatimAmount(5000), 500000);
  assert.equal(toSatimAmount(806.5), 80650);
  assert.equal(toSatimAmount(50), 5000);
  assert.throws(() => toSatimAmount(49), RangeError);
  assert.throws(() => toSatimAmount("abc"), RangeError);
});

test("plan prices match the app", () => {
  assert.deepEqual({ ...PLAN_PRICES_DZD }, { premium: 2490, vip: 9890 });
});

test("orderNumber is 10 alphanumeric chars and differs between calls", () => {
  const a = newOrderNumber();
  const b = newOrderNumber();
  assert.match(a, /^[A-Z2-9]{10}$/);
  assert.notEqual(a, b);
});

test("language falls back to FR", () => {
  assert.equal(normalizeLanguage("ar"), "AR");
  assert.equal(normalizeLanguage("en"), "EN");
  assert.equal(normalizeLanguage("de"), "FR");
  assert.equal(normalizeLanguage(undefined), "FR");
});

test("register body carries the mandatory SATIM fields", () => {
  const body = buildRegisterBody({
    userName: "u",
    password: "p",
    terminalId: "E010XXXXXX",
    orderNumber: "ABCDEFGHJK",
    amountDzd: 2490,
    returnUrl: "https://example.com/r",
    failUrl: "https://example.com/f",
    description: "Premium",
    language: "ar",
  });
  assert.equal(body.get("amount"), "249000");
  assert.equal(body.get("currency"), "012");
  assert.equal(body.get("language"), "AR");
  assert.deepEqual(JSON.parse(body.get("jsonParams")), {
    force_terminal_id: "E010XXXXXX",
    udf1: "ABCDEFGHJK",
  });
});

test("register response parsing", () => {
  const ok = parseRegisterResponse({ errorCode: 0, orderId: "V721", formUrl: "https://x/pay" });
  assert.deepEqual(ok, { ok: true, orderId: "V721", formUrl: "https://x/pay" });
  const bad = parseRegisterResponse({ errorCode: "1", errorMessage: "duplicate" });
  assert.equal(bad.ok, false);
  assert.equal(bad.errorCode, "1");
  assert.equal(parseRegisterResponse({ errorCode: 0 }).ok, false);
});

test("acknowledge body", () => {
  const body = buildAcknowledgeBody({ userName: "u", password: "p", mdOrder: "V721" });
  assert.equal(body.get("mdOrder"), "V721");
  assert.equal(body.get("language"), "FR");
});

const expected = { orderNumber: "ABCDEFGHJK", amountCentimes: 249000 };
const paidAck = {
  ErrorCode: "0",
  OrderStatus: 2,
  actionCode: 0,
  OrderNumber: "ABCDEFGHJK",
  Amount: 249000,
  Pan: "6280****7215",
  params: { respCode: "00" },
};

test("a deposited order with matching number and amount is paid", () => {
  assert.deepEqual(evaluateAcknowledge(paidAck, expected), { status: "paid", reason: "ok" });
});

test("tampered amount or order number never counts as paid", () => {
  assert.equal(evaluateAcknowledge({ ...paidAck, Amount: 100 }, expected).status, "failed");
  assert.equal(evaluateAcknowledge({ ...paidAck, OrderNumber: "OTHER" }, expected).status, "failed");
});

test("non-success statuses", () => {
  assert.equal(evaluateAcknowledge({ ...paidAck, OrderStatus: 0 }, expected).status, "pending");
  assert.equal(evaluateAcknowledge({ ...paidAck, OrderStatus: 6 }, expected).status, "failed");
  assert.equal(evaluateAcknowledge({ ...paidAck, actionCode: 116 }, expected).status, "failed");
  assert.equal(evaluateAcknowledge({ ErrorCode: "6" }, expected).status, "failed");
  assert.equal(evaluateAcknowledge(null, expected).status, "failed");
});

test("summary never keeps more than the masked PAN", () => {
  const summary = summarizeAcknowledge({ ...paidAck, cardholderName: "X", expiration: "202701" });
  assert.equal(summary.pan, "6280****7215");
  assert.equal("cardholderName" in summary, false);
  assert.equal("expiration" in summary, false);
});

test("subscription lasts one year", () => {
  const end = subscriptionEndDate(new Date("2026-11-27T10:00:00Z"));
  assert.equal(end.getUTCFullYear(), 2027);
  assert.equal(end.getUTCMonth(), 10);
});
