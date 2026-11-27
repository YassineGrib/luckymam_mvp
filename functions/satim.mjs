import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { defineSecret, defineString } from "firebase-functions/params";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";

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

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

// Credentials come from the SATIM certification portal (certweb.satim.dz,
// "Principale" page). Set them with:
//   firebase functions:secrets:set SATIM_USERNAME
//   firebase functions:secrets:set SATIM_PASSWORD
//   firebase functions:secrets:set SATIM_TERMINAL_ID
const SATIM_USERNAME = defineSecret("SATIM_USERNAME");
const SATIM_PASSWORD = defineSecret("SATIM_PASSWORD");
const SATIM_TERMINAL_ID = defineSecret("SATIM_TERMINAL_ID");

// Test platform by default. Production URL is provided by SATIM at go-live.
const SATIM_BASE_URL = defineString("SATIM_BASE_URL", {
  default: "https://test2.satim.dz/payment/rest",
});

const REGION = "us-central1";
const SECRETS = [SATIM_USERNAME, SATIM_PASSWORD, SATIM_TERMINAL_ID];
const SUCCESS_URL = "https://luckymam-app-dv.web.app/#/payment-success";
const FAILURE_URL = "https://luckymam-app-dv.web.app/#/payment-failure";
const REQUEST_TIMEOUT_MS = 20000;

function returnUrlFor(orderNumber) {
  const project = process.env.GCLOUD_PROJECT || "luckymam-app-dv";
  return `https://${REGION}-${project}.cloudfunctions.net/satimReturn?o=${orderNumber}`;
}

async function postForm(path, body) {
  const base = SATIM_BASE_URL.value().replace(/\/+$/, "");
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`SATIM returned a non-JSON response (HTTP ${response.status})`);
  }
}

/**
 * Callable: registers a subscription order on SATIM and returns the payment
 * page URL. The amount is computed here from the plan, never taken from the
 * client, and the user comes from the authenticated session.
 */
export const createSatimCheckout = onCall(
  { region: REGION, secrets: SECRETS, timeoutSeconds: 40 },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Sign in to pay.");
    }

    const planTier = String(request.data?.planTier ?? "");
    const amountDzd = PLAN_PRICES_DZD[planTier];
    if (!amountDzd) {
      throw new HttpsError("invalid-argument", "Unknown plan.");
    }
    const language = normalizeLanguage(request.data?.language);

    const orderNumber = newOrderNumber();
    const txRef = db.collection("payment_transactions").doc(orderNumber);

    let registered;
    try {
      const json = await postForm(
        "/register.do",
        buildRegisterBody({
          userName: SATIM_USERNAME.value(),
          password: SATIM_PASSWORD.value(),
          terminalId: SATIM_TERMINAL_ID.value(),
          orderNumber,
          amountDzd,
          returnUrl: returnUrlFor(orderNumber),
          failUrl: returnUrlFor(orderNumber),
          description: `Luckymam ${planTier}`,
          language,
        }),
      );
      registered = parseRegisterResponse(json);
    } catch (error) {
      console.error("[createSatimCheckout] gateway unreachable:", error.message);
      throw new HttpsError("unavailable", "Payment gateway unavailable.");
    }

    if (!registered.ok) {
      console.error("[createSatimCheckout] register rejected:", registered.errorCode);
      throw new HttpsError("failed-precondition", "Payment could not be started.", {
        code: registered.errorCode,
      });
    }

    await txRef.create({
      provider: "satim",
      orderNumber,
      orderId: registered.orderId,
      userId: uid,
      type: "subscription",
      planTier,
      amountDzd,
      amountCentimes: toSatimAmount(amountDzd),
      currency: "dzd",
      language,
      status: "pending",
      createdAt: FieldValue.serverTimestamp(),
    });

    return { orderNumber, formUrl: registered.formUrl };
  },
);

function redirectWith(res, base, orderNumber) {
  const suffix = orderNumber ? `?ref=${encodeURIComponent(orderNumber)}` : "";
  res.redirect(302, `${base}${suffix}`);
}

/**
 * Browser return URL (success and failure both land here). Never trusts the
 * query string: it re-confirms the order with SATIM, checks order number and
 * amount, then activates the subscription once (idempotent).
 */
export const satimReturn = onRequest(
  { region: REGION, secrets: SECRETS, timeoutSeconds: 40 },
  async (req, res) => {
    const orderNumber = String(req.query.o ?? "").trim();
    if (!/^[A-Z2-9]{10}$/.test(orderNumber)) {
      redirectWith(res, FAILURE_URL);
      return;
    }

    try {
      const txRef = db.collection("payment_transactions").doc(orderNumber);
      const snap = await txRef.get();
      if (!snap.exists || snap.data().provider !== "satim") {
        redirectWith(res, FAILURE_URL);
        return;
      }
      const tx = snap.data();
      if (tx.status === "paid") {
        redirectWith(res, SUCCESS_URL, orderNumber);
        return;
      }

      const ack = await postForm(
        "/public/acknowledgeTransaction.do",
        buildAcknowledgeBody({
          userName: SATIM_USERNAME.value(),
          password: SATIM_PASSWORD.value(),
          mdOrder: tx.orderId,
          language: tx.language,
        }),
      );
      const verdict = evaluateAcknowledge(ack, {
        orderNumber,
        amountCentimes: tx.amountCentimes,
      });
      const summary = summarizeAcknowledge(ack);

      if (verdict.status !== "paid") {
        await txRef.set(
          {
            status: verdict.status === "pending" ? "pending" : "failed",
            failureReason: verdict.reason,
            ack: summary,
            checkedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        redirectWith(res, FAILURE_URL, orderNumber);
        return;
      }

      const activated = await db.runTransaction(async (t) => {
        const fresh = await t.get(txRef);
        if (fresh.data().status === "paid") return false;
        t.set(
          txRef,
          { status: "paid", ack: summary, paidAt: FieldValue.serverTimestamp() },
          { merge: true },
        );
        t.set(
          db.collection("users").doc(tx.userId),
          {
            subscriptionTier: tx.planTier,
            subscriptionUpdatedAt: FieldValue.serverTimestamp(),
            subscriptionEndDate: Timestamp.fromDate(subscriptionEndDate()),
            lastPaymentCheckoutId: orderNumber,
          },
          { merge: true },
        );
        return true;
      });
      console.log(`[satimReturn] ${orderNumber} paid, activated=${activated}`);
      redirectWith(res, SUCCESS_URL, orderNumber);
    } catch (error) {
      console.error("[satimReturn] error:", error.message);
      redirectWith(res, FAILURE_URL, orderNumber);
    }
  },
);
