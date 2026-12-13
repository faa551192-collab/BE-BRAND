"""Online payment gateways — Phase F (Paymob).

- Gateway (بوابة دفع): an outside service that takes a customer's
  card/wallet money and confirms it to us. The app talks to gateways
  only through the ``PaymentGateway`` interface below, so Paymob can
  be swapped for another gateway later without touching the rest of
  the code.
- Paymob (Accept): the Egyptian payment gateway the owner chose
  (Dec 9, 2026). Legacy 3-step flow: auth token → order → payment
  key, then the customer pays on Paymob's hosted iframe page. Card
  data never enters our app (PCI scope reduction).
- Webhook: Paymob POSTs a transaction callback to our endpoint when
  a payment settles. The callback is trusted ONLY after its HMAC
  signature verifies — otherwise anyone could forge a "payment
  succeeded" message. HMAC-SHA512 over 20 fields from ``obj``,
  concatenated in alphabetical order (Paymob's spec; the exact list
  is pinned in ``paymob_webhook_hmac`` and in the tests). The
  signature itself arrives as the ``hmac`` QUERY PARAMETER
  (``?hmac=<hex>``) — Paymob does NOT put it in the JSON body
  (official docs: developers.paymob.com, "HMAC" + "Transaction
  Callbacks"). Reading it from the body would reject every real
  Paymob webhook; the router therefore passes the query parameter
  and the body value is only a backwards-compatible fallback.
- Server-to-server verification (Phase 17 Step 4): a webhook is a
  CLAIM from outside the system, so the handler never records money
  on the webhook alone — it re-asks Paymob for the transaction
  (``GET /api/acceptance/transactions/{id}``, auth token in the
  Authorization header, per Paymob's "Transaction Inquiry" docs)
  and only proceeds when Paymob's own records agree with the
  webhook. The same rule covers the customer redirect: there is no
  endpoint that marks a fee paid from a frontend claim, ever.
- Refund (Phase 17 Step 4): ``PaymobGateway.refund_transaction``
  calls Paymob's documented refund endpoint
  (``POST /api/acceptance/void_refund/refund``, auth token in the
  body, full refund when amount_cents is omitted). It is
  implemented against the published docs and tested against a fake
  transport ONLY — it has NEVER run against a live Paymob account,
  so no API endpoint or UI exposes refunds yet; a refund today is
  still a manual reversal row (see docs/PHASE17_STEP4_PAYMOB.md).
- Two gateways ship here:
  - ``LogOnlyGateway`` (the default when Paymob is unconfigured):
    REFUSES checkout (``GatewayMisconfigured`` → HTTP 503) unless
    PAYMENTS_ALLOW_LOG_ONLY=true is explicitly set for a staging
    smoke test. It must never hand a customer a fake payment link
    just because the gateway was never configured.
  - ``PaymobGateway``: the real adapter. Used only when ALL FOUR
    settings are present (api key, integration id, iframe id, HMAC
    secret). All four live in the environment, never in code.
- Manual payments (cash/transfer) are unchanged — the gateway only
  ADDS an online option; it never replaces the manual flow.
"""

import hashlib
import hmac as hmac_lib
import logging
from dataclasses import dataclass

import httpx

from app.config import settings

logger = logging.getLogger("bebrand.payments")

PAYMOB_API_BASE = "https://accept.paymob.com/api"

# The 20 fields Paymob concatenates (alphabetical order) for the
# webhook HMAC. Dotted names are nested lookups (order.id,
# source_data.pan, ...). Booleans render as "true"/"false"
# (lowercase, JSON-style — NOT Python's "True"/"False"); a missing
# value renders as "".
PAYMOB_HMAC_FIELDS = (
    "amount_cents",
    "created_at",
    "currency",
    "error_occured",
    "has_parent_transaction",
    "id",
    "integration_id",
    "is_3d_secure",
    "is_auth",
    "is_capture",
    "is_refunded",
    "is_standalone_payment",
    "is_voided",
    "order.id",
    "owner",
    "pending",
    "source_data.pan",
    "source_data.sub_type",
    "source_data.type",
    "success",
)


class GatewayError(Exception):
    """The gateway refused the request (bad credentials, bad amount,
    network failure, ...). The checkout endpoint reports it as 502."""


class GatewayMisconfigured(GatewayError):
    """No real gateway is configured. The checkout endpoint reports
    it as 503 (honest 'online payment is not available'), never as
    a fake payment link."""


def paymob_webhook_hmac(obj: dict, secret: str) -> str:
    """Compute Paymob's webhook HMAC-SHA512 for one transaction
    object (``payload['obj']``)."""

    def _lookup(field: str) -> str:
        value: object = obj
        for part in field.split("."):
            if not isinstance(value, dict):
                return ""
            value = value.get(part)
        if value is None:
            return ""
        if isinstance(value, bool):
            return "true" if value else "false"
        return str(value)

    data = "".join(_lookup(field) for field in PAYMOB_HMAC_FIELDS)
    return hmac_lib.new(
        secret.encode(), data.encode(), hashlib.sha512
    ).hexdigest()


@dataclass
class CheckoutResult:
    """What a gateway returns for one checkout: its order id and the
    URL the customer pays at."""

    gateway_order_id: str
    payment_url: str


class PaymentGateway:
    """Interface every gateway must implement."""

    name: str = "base"

    async def create_checkout(
        self,
        *,
        amount_piasters: int,
        currency: str,
        order_ref: str,
        customer_name: str,
        customer_email: str | None,
        customer_phone: str | None,
    ) -> CheckoutResult:
        raise NotImplementedError

    def verify_webhook_signature(
        self, payload: dict, signature: str | None
    ) -> bool:
        """True when the webhook payload is genuinely from this
        gateway. The default (no gateway configured) never trusts
        a webhook."""
        return False

    def parse_webhook(self, payload: dict) -> dict:
        """Normalize a verified webhook payload to:
        ``{"gateway_order_id", "gateway_transaction_id",
        "amount_piasters", "currency", "success", "pending",
        "is_refunded", "is_voided"}``.
        Raises ``GatewayError`` when the payload is malformed."""
        raise NotImplementedError

    async def verify_transaction(
        self, transaction_id: str
    ) -> dict | None:
        """Ask the gateway, server-to-server, what really happened
        to one transaction. Returns the normalized transaction
        (same shape as ``parse_webhook``), or None when the gateway
        has no such transaction. Raises ``GatewayError`` when the
        check itself fails (bad credentials, network failure) — the
        caller must then HOLD the payment (never record it, never
        mark it failed) so a redelivery can retry. The default
        fails closed: a gateway that cannot verify never confirms
        a payment."""
        raise GatewayError(
            "this gateway cannot verify transactions server-side"
        )

    async def refund_transaction(
        self,
        transaction_id: str,
        amount_cents: int | None = None,
    ) -> dict:
        """Ask the gateway to refund a transaction (full refund when
        ``amount_cents`` is None, partial otherwise). Returns the
        normalized refund result. Raises ``GatewayError`` when the
        refund is refused. The default refuses: a gateway that does
        not implement refunds never pretends one happened."""
        raise GatewayError("this gateway does not support refunds")


class LogOnlyGateway(PaymentGateway):
    """Placeholder when Paymob is not configured. ``create_checkout``
    refuses unless PAYMENTS_ALLOW_LOG_ONLY=true (explicit staging
    opt-in) — a fake payment URL must never reach a real customer
    because configuration was forgotten."""

    name = "log_only"

    async def create_checkout(
        self,
        *,
        amount_piasters: int,
        currency: str,
        order_ref: str,
        customer_name: str,
        customer_email: str | None,
        customer_phone: str | None,
    ) -> CheckoutResult:
        if not settings.payments_allow_log_only:
            raise GatewayMisconfigured(
                "Online payment is not configured (Paymob credentials "
                "missing). Refusing to issue a fake payment link."
            )
        logger.info(
            "online checkout (log-only, explicit opt-in)",
            extra={
                "order_ref": order_ref,
                "amount_piasters": amount_piasters,
                "currency": currency,
            },
        )
        return CheckoutResult(
            gateway_order_id=f"log-only-{order_ref}",
            payment_url=f"https://example.invalid/pay/{order_ref}",
        )


class PaymobGateway(PaymentGateway):
    """Paymob (Accept) adapter — legacy auth → order → payment key
    → iframe flow."""

    name = "paymob"

    def __init__(
        self,
        *,
        api_key: str,
        integration_id: str,
        iframe_id: str,
        hmac_secret: str,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._api_key = api_key
        self._integration_id = integration_id
        self._iframe_id = iframe_id
        # The HMAC secret is stored only in memory, never logged.
        self._hmac_secret = hmac_secret
        self._client = client

    async def _post(self, path: str, json: dict, *, token: str | None = None):
        client = self._client or httpx.AsyncClient(timeout=30)
        try:
            headers = (
                {"Authorization": f"Bearer {token}"} if token else {}
            )
            response = await client.post(
                f"{PAYMOB_API_BASE}{path}", json=json, headers=headers
            )
        finally:
            if self._client is None:
                await client.aclose()
        if response.status_code >= 400:
            raise GatewayError(
                f"Paymob {path} refused "
                f"(HTTP {response.status_code}): {response.text[:300]}"
            )
        return response.json()

    async def _get(self, path: str, *, token: str):
        client = self._client or httpx.AsyncClient(timeout=30)
        try:
            response = await client.get(
                f"{PAYMOB_API_BASE}{path}",
                headers={"Authorization": f"Bearer {token}"},
            )
        finally:
            if self._client is None:
                await client.aclose()
        if response.status_code == 404:
            return None
        if response.status_code >= 400:
            raise GatewayError(
                f"Paymob {path} refused "
                f"(HTTP {response.status_code}): {response.text[:300]}"
            )
        return response.json()

    async def _auth_token(self) -> str:
        body = await self._post(
            "/auth/tokens", {"api_key": self._api_key}
        )
        token = body.get("token")
        if not token:
            raise GatewayError("Paymob auth returned no token")
        return token

    async def create_checkout(
        self,
        *,
        amount_piasters: int,
        currency: str,
        order_ref: str,
        customer_name: str,
        customer_email: str | None,
        customer_phone: str | None,
    ) -> CheckoutResult:
        # Paymob amounts are in cents; for EGP, 1 piaster = 1 cent.
        token = await self._auth_token()
        first, _, last = customer_name.partition(" ")
        order = await self._post(
            "/ecommerce/orders",
            {
                "auth_token": token,
                "delivery_needed": False,
                "currency": currency,
                "amount_cents": amount_piasters,
                "merchant_order_id": order_ref,
                "items": [
                    {
                        "name": "Be Brand fee",
                        "amount_cents": amount_piasters,
                        "description": f"Fee payment {order_ref}",
                        "quantity": "1",
                    }
                ],
            },
            token=token,
        )
        order_id = order.get("id")
        if order_id is None:
            raise GatewayError("Paymob order returned no id")
        key = await self._post(
            "/acceptance/payment_keys",
            {
                "auth_token": token,
                "amount_cents": amount_piasters,
                "currency": currency,
                "order_id": order_id,
                "integration_id": int(self._integration_id),
                "billing_data": {
                    "first_name": first or customer_name,
                    "last_name": last or "-",
                    "email": customer_email or "no-email@example.invalid",
                    "phone_number": customer_phone or "",
                    "country": "EG",
                    "city": "Cairo",
                },
            },
            token=token,
        )
        payment_token = key.get("token")
        if not payment_token:
            raise GatewayError("Paymob payment key returned no token")
        return CheckoutResult(
            gateway_order_id=str(order_id),
            payment_url=(
                f"{PAYMOB_API_BASE}/acceptance/iframes/"
                f"{self._iframe_id}?payment_token={payment_token}"
            ),
        )

    def verify_webhook_signature(
        self, payload: dict, signature: str | None
    ) -> bool:
        if not signature:
            return False
        obj = payload.get("obj")
        if not isinstance(obj, dict):
            return False
        # A webhook for a DIFFERENT integration of the same merchant
        # must never settle our intents/invoices (Dec 13 audit). The
        # integration id is inside the HMAC, so this cannot be forged
        # into a match; absent field = let HMAC decide (legacy).
        integration = obj.get("integration_id")
        if integration is not None and str(integration) != str(
            self._integration_id
        ):
            return False
        expected = paymob_webhook_hmac(obj, self._hmac_secret)
        return hmac_lib.compare_digest(
            expected, signature.strip().lower()
        )

    def parse_webhook(self, payload: dict) -> dict:
        obj = payload.get("obj")
        if not isinstance(obj, dict):
            raise GatewayError("webhook payload has no 'obj'")
        order = obj.get("order") or {}
        if isinstance(obj.get("amount_cents"), bool):
            raise GatewayError("webhook obj has no amount_cents")
        try:
            amount = int(obj.get("amount_cents"))
        except (TypeError, ValueError) as exc:
            raise GatewayError("webhook obj has no amount_cents") from exc
        transaction_id = obj.get("id")
        if transaction_id is None:
            raise GatewayError("webhook obj has no transaction id")
        return {
            "gateway_order_id": str(order.get("id", "")),
            "gateway_transaction_id": str(transaction_id),
            "amount_piasters": amount,
            "currency": str(obj.get("currency", "")).upper(),
            "success": bool(obj.get("success")),
            "pending": bool(obj.get("pending")),
            "is_refunded": bool(obj.get("is_refunded")),
            "is_voided": bool(obj.get("is_voided")),
        }

    async def verify_transaction(
        self, transaction_id: str
    ) -> dict | None:
        """Re-ask Paymob for one transaction, server-to-server
        (Paymob docs, "Transaction Inquiry — By Transaction ID":
        GET /api/acceptance/transactions/{id} with the auth token
        in the Authorization header). Returns the normalized
        transaction, or None when Paymob answers 404 (no such
        transaction). Raises GatewayError on any other failure, so
        the caller holds the payment for redelivery instead of
        guessing. The returned shape is the same as parse_webhook's,
        so the handler can compare webhook claim vs gateway truth
        field by field."""
        token = await self._auth_token()
        body = await self._get(
            f"/acceptance/transactions/{transaction_id}", token=token
        )
        if body is None:
            return None
        if isinstance(body.get("amount_cents"), bool):
            raise GatewayError(
                "Paymob inquiry returned no amount_cents"
            )
        try:
            amount = int(body.get("amount_cents"))
        except (TypeError, ValueError) as exc:
            raise GatewayError(
                "Paymob inquiry returned no amount_cents"
            ) from exc
        order = body.get("order") or {}
        return {
            "gateway_order_id": str(order.get("id", "")),
            "gateway_transaction_id": str(body.get("id", "")),
            "amount_piasters": amount,
            "currency": str(body.get("currency", "")).upper(),
            "success": bool(body.get("success")),
            "pending": bool(body.get("pending")),
            "is_refunded": bool(body.get("is_refunded")),
            "is_voided": bool(body.get("is_voided")),
        }

    async def refund_transaction(
        self,
        transaction_id: str,
        amount_cents: int | None = None,
    ) -> dict:
        """Refund a transaction at Paymob (Paymob docs, "Refund":
        POST /api/acceptance/void_refund/refund, auth token in the
        body, transaction_id + amount_cents; amount_cents omitted
        means a FULL refund, present means a PARTIAL refund).
        Implemented against the published docs and tested against
        a fake transport ONLY — never run against a live Paymob
        account. No API endpoint or UI calls this yet."""
        if amount_cents is not None and amount_cents <= 0:
            raise GatewayError("refund amount_cents must be positive")
        token = await self._auth_token()
        body: dict = {
            "auth_token": token,
            "transaction_id": transaction_id,
        }
        if amount_cents is not None:
            body["amount_cents"] = amount_cents
        result = await self._post(
            "/acceptance/void_refund/refund", body, token=token
        )
        try:
            refunded = int(result.get("refunded_amount_cents") or 0)
        except (TypeError, ValueError):
            refunded = 0
        return {
            "gateway_transaction_id": str(result.get("id", "")),
            "success": bool(result.get("success")),
            "is_refunded": bool(result.get("is_refunded")),
            "refunded_amount_cents": refunded,
            "amount_cents": result.get("amount_cents"),
        }


def get_payment_gateway() -> PaymentGateway:
    """Pick the gateway from the environment. Paymob is used only
    when ALL FOUR settings are present; otherwise the log-only
    placeholder is returned, whose checkout refuses (503) unless
    PAYMENTS_ALLOW_LOG_ONLY=true was explicitly set."""
    api_key = (settings.paymob_api_key or "").strip()
    integration_id = (settings.paymob_integration_id or "").strip()
    iframe_id = (settings.paymob_iframe_id or "").strip()
    hmac_secret = (settings.paymob_hmac_secret or "").strip()
    if api_key and integration_id and iframe_id and hmac_secret:
        return PaymobGateway(
            api_key=api_key,
            integration_id=integration_id,
            iframe_id=iframe_id,
            hmac_secret=hmac_secret,
        )
    return LogOnlyGateway()
