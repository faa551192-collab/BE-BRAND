"""Password-recovery delivery providers (Phase 3.5 Batch D).

SOLID seam: the reset endpoint depends on this interface, never on a
concrete sender. Owner decision (Dec 16, 2026): the real provider
(domain + Resend) is deferred to Pilot, so today NO provider is
configured by default and the approved no-mint contract holds —
zero live reset tokens are minted while no delivery channel exists.

The only provider shipped now is a mock outbox for test/break
environments: it captures the message in process memory so an E2E
can read the link the way a mailbox would. It is refused outright
in production, and the token is never logged.
"""

from dataclasses import dataclass, field
from typing import Protocol

from app.config import settings


@dataclass
class RecoveryMessage:
    """One recovery message as the account holder would receive it.

    `destination` is the registered contact the message is addressed
    to (never an attacker-supplied address); `reset_path` carries
    the single-use token and must never reach logs or evidence.
    """

    destination: str
    reset_path: str


class RecoveryDeliveryProvider(Protocol):
    """Deliver one password-recovery message to its account holder."""

    async def send_password_reset(self, message: RecoveryMessage) -> None:
        ...


@dataclass
class MockOutboxProvider:
    """Test-only provider: captures messages in memory (the outbox).

    Enabled only via PASSWORD_RESET_DELIVERY=mock outside
    production. Nothing is printed or logged.
    """

    outbox: list[RecoveryMessage] = field(default_factory=list)

    async def send_password_reset(self, message: RecoveryMessage) -> None:
        self.outbox.append(message)


# Process-wide mock instance so tests/E2E can inspect the outbox of
# the running app. Empty and unreachable unless the mock is enabled.
mock_provider = MockOutboxProvider()


def get_recovery_provider() -> RecoveryDeliveryProvider | None:
    """The configured provider, or None (no-mint contract).

    A real provider (email/WhatsApp) plugs in here at Pilot; until
    then only the explicit non-production mock counts as configured.
    """
    configured = (settings.password_reset_delivery or "").strip().lower()
    if configured == "mock":
        if settings.app_environment == "production":
            # Fail closed: a mock must never swallow real recovery
            # mail in production — treat as unconfigured (no mint).
            return None
        return mock_provider
    return None
