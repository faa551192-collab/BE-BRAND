"""API error type + error envelope (API_SPECIFICATION.md §1).

Every error response is {"error": {"code": ..., "message": ...}} — generic,
no stack traces, no SQL, no internal paths (SEC-API-04). `details` is an
optional machine-readable payload (e.g. per-row import validation errors);
it is included in the envelope only when present.
"""


class ApiError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: object = None,
    ):
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details
        super().__init__(message)
