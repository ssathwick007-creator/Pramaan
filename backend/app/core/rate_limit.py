from collections import defaultdict, deque
from threading import Lock
import time


class LoginRateLimiter:
    """Sliding-window in-memory rate limiter for failed login attempts."""

    def __init__(self, max_attempts: int = 5, window_seconds: int = 900) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def _prune(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def _keys(self, client_ip: str, email: str) -> tuple[str, str]:
        return (f"acct:{client_ip}:{email}", f"ip:{client_ip}")

    def check_allowed(self, client_ip: str, email: str) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds) for the given IP and normalized email."""
        now = time.monotonic()
        acct_key, ip_key = self._keys(client_ip, email)
        ip_limit = max(self.max_attempts * 4, 20)

        with self._lock:
            for key, limit in ((acct_key, self.max_attempts), (ip_key, ip_limit)):
                bucket = self._attempts[key]
                self._prune(bucket, now)
                if len(bucket) >= limit:
                    retry_after = max(1, int(bucket[0] + self.window_seconds - now))
                    return False, retry_after
        return True, 0

    def record_failure(self, client_ip: str, email: str) -> None:
        """Record a failed login attempt."""
        now = time.monotonic()
        acct_key, ip_key = self._keys(client_ip, email)
        with self._lock:
            for key in (acct_key, ip_key):
                bucket = self._attempts[key]
                self._prune(bucket, now)
                bucket.append(now)

    def reset_account(self, client_ip: str, email: str) -> None:
        """Clear failed attempts for an IP + email bucket after a successful login."""
        acct_key, _ = self._keys(client_ip, email)
        with self._lock:
            self._attempts.pop(acct_key, None)

    def clear_all(self) -> None:
        """Reset all tracked buckets (used in automated tests)."""
        with self._lock:
            self._attempts.clear()


from app.core.config import get_settings


class AgentRateLimiter:
    """Sliding-window rate limiter per business/user for Evidence Intelligence Agent chat."""

    def __init__(self, max_requests: int = 20, window_seconds: int = 300) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._requests: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def _prune(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def check_and_record(self, business_id: str, user_id: str) -> tuple[bool, int]:
        now = time.monotonic()
        key = f"{business_id}:{user_id}"
        with self._lock:
            bucket = self._requests[key]
            self._prune(bucket, now)
            if len(bucket) >= self.max_requests:
                retry_after = max(1, int(bucket[0] + self.window_seconds - now))
                return False, retry_after
            bucket.append(now)
            return True, 0

    def clear_all(self) -> None:
        with self._lock:
            self._requests.clear()


_settings = get_settings()
login_rate_limiter = LoginRateLimiter(
    max_attempts=_settings.login_rate_limit_max_attempts,
    window_seconds=_settings.login_rate_limit_window_seconds,
)
agent_rate_limiter = AgentRateLimiter(
    max_requests=_settings.agent_rate_limit_max_requests,
    window_seconds=_settings.agent_rate_limit_window_seconds,
)
