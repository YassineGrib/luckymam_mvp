# SATIM-IPAY (CIB / Edahabia) integration

Source: certweb.satim.dz → *Tests de certification* → *Principale* (checked 2026-11-27).
Request n° **003898** (EURL luckymam) validated by GIE Monétique on 2026-11-10.

## How a payment works

1. The app calls the callable `createSatimCheckout` with `planTier` (`premium` | `vip`) and `language`.
2. The function prices the plan **server-side** (`PLAN_PRICES_DZD`), registers the order with
   `register.do` and stores `payment_transactions/{orderNumber}` as `pending`.
3. The app opens `formUrl` (SATIM payment page) in the WebView
   (`PaymentCheckoutScreen`).
4. After the card form, SATIM redirects the browser to `satimReturn?o=<orderNumber>`.
5. `satimReturn` calls `acknowledgeTransaction.do`, accepts the payment only if
   `OrderStatus == 2`, `actionCode == 0`, and order number + amount match, then activates the
   subscription for 1 year in one Firestore transaction (idempotent) and redirects to
   `…/#/payment-success` or `…/#/payment-failure`. The WebView closes on those URLs.

There is no webhook: confirmation happens when the customer returns. If the customer closes the
app on the SATIM page, the order stays `pending` (SATIM cancels unconfirmed orders after a delay).

## API reference (test platform)

| Action | URL | Notes |
|---|---|---|
| Register order | `https://test2.satim.dz/payment/rest/register.do` | `userName, password, orderNumber (AN..10, unique), amount (DZD × 100, min 50 DA), currency=012, returnUrl, failUrl, description, language (AR/FR/EN), jsonParams={"force_terminal_id":…,"udf1":…}` |
| Confirm order | `https://test2.satim.dz/payment/rest/public/acknowledgeTransaction.do` | `userName, password, mdOrder, language` → `OrderStatus` 2 = deposited |
| Refund | `https://test2.satim.dz/payment/rest/refund.do` | `userName, password, orderId, language, amount, currency` (not implemented yet) |

POST is recommended over GET. Register errors: 1 duplicate order number, 3 unknown currency,
4 missing field, 5 invalid value / access denied, 7 system error, 14 invalid payment way.

## Configuration

Credentials are shown on the portal's *Principale* page **after the test slot is opened**
(the user stays "désactivé" until then). Never commit them.

```bash
firebase functions:secrets:set SATIM_USERNAME
firebase functions:secrets:set SATIM_PASSWORD
firebase functions:secrets:set SATIM_TERMINAL_ID
firebase deploy --only functions:admin:createSatimCheckout,functions:admin:satimReturn
```

`SATIM_BASE_URL` defaults to the test platform; set it to the production URL SATIM gives at go-live.

SATIM is the only payment provider in the app (Chargily was removed). Until GIE Monétique grants
the Autorisation d'adhésion, only the SATIM test cards work, so real payments cannot succeed.

## Certification test checklist

Use the test cards listed on the *Principale* page (valid card, blocked, lost, stolen, expired,
wrong CVV, insufficient balance, limit exceeded, 3 wrong passwords, …). For each case the app must:

- never activate the subscription unless the card is the valid one,
- show the failure screen and keep `payment_transactions.status = failed` with `failureReason`,
- not create a second activation if the return URL is opened twice.

Then reserve the certification day on the portal (*Réservation*). The free slot lasts 25 days;
extra days cost 5 000 DA.

## Go-live prerequisites (merchant side)

- Autorisation d'adhésion from GIE Monétique after the certification report (PV).
- Bank domiciliation with a member bank (the decision is sent to the acquirer).
- E-commerce registration (CNRC "e-fournisseur" code), per the homologation procedure v3.0.
