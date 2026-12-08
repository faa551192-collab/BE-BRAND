"""API error type + error envelope (API_SPECIFICATION.md §1).

Every error response is {"error": {"code": ..., "message": ...}} — generic,
no stack traces, no SQL, no internal paths (SEC-API-04).
"""


class ApiError(Exception):
    def __init__(self, status_code: int, code: str, message: str):
        self.status_code = status_code
        self.code = code
        self.message = message
        super().__init__(message)
