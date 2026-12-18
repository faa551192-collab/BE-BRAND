"""API error type + error envelope (API_SPECIFICATION.md §1).

Every error response is {"error": {"code", "message_key", "message"}} —
generic, no stack traces, no SQL, no internal paths (SEC-API-04).
`message_key` is the stable i18n key the frontend localizes from
(Fix Round 3, BRAIN_SPEC_02 item 08); `message` stays as the English
fallback. `details` is an optional machine-readable payload (e.g.
per-row import validation errors); validation details are normalized
to [{field, code}] — never raw Pydantic {type, loc, msg}.
"""


class ApiError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: object = None,
        message_key: str | None = None,
    ):
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details
        self.message_key = message_key
        super().__init__(message)
