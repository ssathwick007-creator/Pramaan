from __future__ import annotations

from dataclasses import dataclass
import httpx


@dataclass(frozen=True)
class ClassifiedGeminiError:
    message: str
    code: str
    status_code: int
    retryable: bool


def classify_gemini_http_error(
    response: httpx.Response,
    *,
    feature_label: str = "AI service",
) -> ClassifiedGeminiError:
    """
    Classify Gemini REST HTTP error responses into clear, user-safe errors
    without leaking credentials, keys, or raw internal stack details.
    """
    status = response.status_code
    err_status = ""
    err_msg = ""
    try:
        payload = response.json()
        if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
            err_obj = payload["error"]
            err_status = str(err_obj.get("status") or "").upper()
            err_msg = str(err_obj.get("message") or "")
    except Exception:
        pass

    lowered = err_msg.lower()

    if status == 429:
        if "quota" in lowered or "billing" in lowered or "exceeded your current quota" in lowered:
            return ClassifiedGeminiError(
                message="Gemini API quota exceeded. Check project billing/quota limits or try again later.",
                code="quota_exceeded",
                status_code=503,
                retryable=False,
            )
        return ClassifiedGeminiError(
            message=f"{feature_label} rate limit reached. Please retry shortly.",
            code="rate_limited",
            status_code=503,
            retryable=True,
        )

    if status in {401, 403} or (
        status == 400
        and any(
            token in lowered or token in err_status
            for token in ("api_key_invalid", "api key not valid", "api key expired", "invalid argument" if "key" in lowered else "api_key", "permission_denied", "unauthenticated", "revoked", "expired")
        )
    ):
        if "expired" in lowered:
            msg = "Gemini API key has expired. Generate a new key and update GEMINI_API_KEY in backend/.env."
        elif "revoked" in lowered:
            msg = "Gemini API key was revoked. Update GEMINI_API_KEY in backend/.env with a valid key."
        else:
            msg = "Gemini API key is invalid or rejected by the provider. Verify GEMINI_API_KEY in backend/.env."
        return ClassifiedGeminiError(
            message=msg,
            code="invalid_credentials",
            status_code=502,
            retryable=False,
        )

    if status == 404:
        return ClassifiedGeminiError(
            message="Configured Gemini model is unavailable or unsupported by the provider.",
            code="model_not_found",
            status_code=502,
            retryable=False,
        )

    if status in {500, 502, 503, 504}:
        return ClassifiedGeminiError(
            message=f"{feature_label} temporarily unavailable (HTTP {status}).",
            code="provider_unavailable",
            status_code=503,
            retryable=True,
        )

    return ClassifiedGeminiError(
        message=f"{feature_label} rejected the request (HTTP {status}).",
        code="provider_rejected",
        status_code=502,
        retryable=False,
    )
