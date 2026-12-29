from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from threading import Lock


@dataclass(frozen=True)
class RuntimeBucketSnapshot:
    bucket_label: str
    bucket_start: datetime
    requests: int
    client_errors: int
    server_errors: int
    avg_latency_ms: float | None


@dataclass(frozen=True)
class RuntimeMetricsSnapshot:
    started_at: datetime
    total_requests: int
    client_error_responses: int
    server_error_responses: int
    last_server_error_at: datetime | None
    last_server_error_type: str | None
    avg_latency_ms: float | None
    p95_latency_ms: float | None
    buckets: list[RuntimeBucketSnapshot]


class RuntimeMetricsTracker:
    """Thread-safe in-memory telemetry for non-sensitive API runtime health & latency."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._started_at = datetime.now(timezone.utc)
        self._total_requests = 0
        self._client_error_responses = 0
        self._server_error_responses = 0
        self._last_server_error_at: datetime | None = None
        self._last_server_error_type: str | None = None
        self._total_duration_ms = 0.0
        self._recent_durations_ms: deque[float] = deque(maxlen=500)
        # Rolling minute buckets keyed by YYYY-MM-DDTHH:MM (keeps last 120 minutes)
        self._minute_buckets: dict[str, dict[str, float | int | datetime]] = {}

    def record_response(self, status_code: int, duration_ms: float | None = None) -> None:
        now = datetime.now(timezone.utc)
        bucket_key = now.strftime("%Y-%m-%dT%H:%M")
        bucket_start = now.replace(second=0, microsecond=0)
        with self._lock:
            self._total_requests += 1
            if 400 <= status_code < 500:
                self._client_error_responses += 1
            elif status_code >= 500:
                self._server_error_responses += 1
                self._last_server_error_at = now

            if duration_ms is not None and duration_ms >= 0:
                self._total_duration_ms += duration_ms
                self._recent_durations_ms.append(duration_ms)

            bucket = self._minute_buckets.get(bucket_key)
            if bucket is None:
                bucket = {
                    "start": bucket_start,
                    "requests": 0,
                    "client_errors": 0,
                    "server_errors": 0,
                    "duration_sum": 0.0,
                    "duration_count": 0,
                }
                self._minute_buckets[bucket_key] = bucket
                if len(self._minute_buckets) > 120:
                    oldest_key = min(self._minute_buckets.keys())
                    self._minute_buckets.pop(oldest_key, None)

            bucket["requests"] = int(bucket["requests"]) + 1
            if 400 <= status_code < 500:
                bucket["client_errors"] = int(bucket["client_errors"]) + 1
            elif status_code >= 500:
                bucket["server_errors"] = int(bucket["server_errors"]) + 1
            if duration_ms is not None and duration_ms >= 0:
                bucket["duration_sum"] = float(bucket["duration_sum"]) + duration_ms
                bucket["duration_count"] = int(bucket["duration_count"]) + 1

    def record_exception(self, exc_type: str) -> None:
        with self._lock:
            self._last_server_error_at = datetime.now(timezone.utc)
            self._last_server_error_type = exc_type

    def snapshot(self) -> RuntimeMetricsSnapshot:
        with self._lock:
            avg_latency: float | None = None
            if self._total_requests > 0 and len(self._recent_durations_ms) > 0:
                avg_latency = round(self._total_duration_ms / len(self._recent_durations_ms), 2)
                if self._total_requests > len(self._recent_durations_ms):
                    avg_latency = round(self._total_duration_ms / self._total_requests, 2)

            p95_latency: float | None = None
            if self._recent_durations_ms:
                sorted_durs = sorted(self._recent_durations_ms)
                idx = min(len(sorted_durs) - 1, max(0, int(0.95 * (len(sorted_durs) - 1))))
                p95_latency = round(sorted_durs[idx], 2)

            ordered_buckets: list[RuntimeBucketSnapshot] = []
            for key in sorted(self._minute_buckets.keys()):
                b = self._minute_buckets[key]
                d_cnt = int(b["duration_count"])
                b_avg = round(float(b["duration_sum"]) / d_cnt, 2) if d_cnt > 0 else None
                start_dt = b["start"]
                assert isinstance(start_dt, datetime)
                ordered_buckets.append(
                    RuntimeBucketSnapshot(
                        bucket_label=start_dt.strftime("%H:%M"),
                        bucket_start=start_dt,
                        requests=int(b["requests"]),
                        client_errors=int(b["client_errors"]),
                        server_errors=int(b["server_errors"]),
                        avg_latency_ms=b_avg,
                    )
                )

            return RuntimeMetricsSnapshot(
                started_at=self._started_at,
                total_requests=self._total_requests,
                client_error_responses=self._client_error_responses,
                server_error_responses=self._server_error_responses,
                last_server_error_at=self._last_server_error_at,
                last_server_error_type=self._last_server_error_type,
                avg_latency_ms=avg_latency,
                p95_latency_ms=p95_latency,
                buckets=ordered_buckets,
            )


runtime_metrics = RuntimeMetricsTracker()
