"""Scrub secrets and personal details from log records before any handler writes them.

Application code already logs fixed messages only. This filter is a second line of defence
for library messages and exception text that could carry a token, address or email.
"""

import logging
import re

PATTERNS = (
    (re.compile(r"(?i)\b(bearer)\s+[A-Za-z0-9._~+/=-]+"), r"\1 [redacted]"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*"), "[redacted-jwt]"),
    (re.compile(r"(?i)\b(password|passwd|token|secret|api[_-]?key|authorization|cookie|code)"
                r"(\"?\s*[:=]\s*\"?)[^\s\"&,;]+"), r"\1\2[redacted]"),
    (re.compile(r"(?i)#token=[^\s\"&]+"), "#token=[redacted]"),
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "[redacted-email]"),
    (re.compile(r"(?i)\b(redis|rediss|postgres(?:ql)?(?:\+\w+)?|smtp)://[^\s@/]*@"), r"\1://[redacted]@"),
    (re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"), "[redacted-ip]"),
    (re.compile(r"(?<![\w-])[A-Za-z0-9_-]{40,}(?![\w-])"), "[redacted-token]"),
)


def scrub(text: str) -> str:
    for pattern, replacement in PATTERNS:
        text = pattern.sub(replacement, text)
    return text


class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except Exception:
            message = str(record.msg)
        record.msg, record.args = scrub(message), None
        if record.exc_info:
            # Keep the exception type for debugging; drop its message and traceback locals.
            record.msg = f"{record.msg} ({record.exc_info[0].__name__})" if record.exc_info[0] else record.msg
            record.exc_info, record.exc_text = None, None
        return True


def install() -> None:
    """Route application logs through a filtered handler and filter uvicorn's own handlers.

    Logger-level filters do not see records from child loggers, so the filter goes on handlers.
    """
    redacting = RedactingFilter()
    root = logging.getLogger()
    if not any(getattr(handler, "medusa_redacting", False) for handler in root.handlers):
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(levelname)s %(name)s: %(message)s"))
        handler.medusa_redacting = True
        # The root level stays at WARNING: INFO would make SQLAlchemy log statements and parameters.
        root.addHandler(handler)
    for name in ("", "uvicorn", "uvicorn.error", "uvicorn.access"):
        for handler in logging.getLogger(name).handlers:
            if redacting.__class__ not in {type(item) for item in handler.filters}:
                handler.addFilter(redacting)
