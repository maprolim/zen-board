"""Errors the API returns as `{"error": code, "message": text}`; the UI translates the code."""


class InstallerError(Exception):
    """An error with a stable code for the UI and an English message for logs."""

    status = 400

    def __init__(self, code: str, message: str, **details: object) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details

    def as_json(self) -> dict[str, object]:
        return {"error": self.code, "message": self.message, **self.details}
