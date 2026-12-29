from __future__ import annotations

import base64
import json
import logging
import re
import time
from typing import Any

import httpx
from pydantic import ValidationError

from app.core.config import get_settings
from app.schemas.extraction import AIStructuredExtractionPayload
from app.services.document_text_service import PreparedDocumentContent

logger = logging.getLogger(__name__)

_GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

_CATEGORY_GUIDANCE: dict[str, str] = {
    "purchase_order": (
        "This document is a Purchase Order (PO). Focus on po_reference / document_number, "
        "document_date, buyer_name/buyer_gstin, supplier_name/supplier_gstin, payment_terms, "
        "line-item product codes, ordered quantities, units, unit prices, taxes, and grand total."
    ),
    "tax_invoice": (
        "This document is a Tax Invoice. Focus on document_number (invoice number), document_date, "
        "po_reference, supplier_name/supplier_gstin, buyer_name/buyer_gstin, taxable_amount, "
        "cgst_amount, sgst_amount, igst_amount, gst_total, grand_total, and line-item HSN/SAC, "
        "quantities, unit prices, taxable values, and GST rates/amounts."
    ),
    "delivery_challan": (
        "This document is a Delivery Challan / Dispatch Proof. Focus on document_number (challan number), "
        "document_date / delivery_date, po_reference, invoice_reference, vehicle_number, eway_bill_number, "
        "total_delivered_quantity, and line-item delivered_quantity values."
    ),
    "goods_receipt_note": (
        "This document is a Goods Receipt Note (GRN). Focus on document_number (GRN number), "
        "document_date / delivery_date, po_reference, invoice_reference, total_delivered_quantity, "
        "total_received_quantity, and per-line ordered quantity, delivered_quantity, and received_quantity."
    ),
    "other": (
        "This is a supporting trade or logistics document. Extract any matching PO/invoice references, "
        "party details, monetary totals, quantities, and line items present."
    ),
}

_SYSTEM_PROMPT = """You are a meticulous financial document extraction engine for MSME trade evidence.
Extract structured JSON strictly matching the schema below.

CRITICAL RULES:
1. NEVER invent, guess, or fabricate missing values. If a field is absent or illegible, return value: null, confidence: 0.0, source_page: null, source_snippet: null.
2. NEVER coerce missing numbers to 0. Only return numeric amounts/quantities actually printed in the document.
3. Preserve dates in YYYY-MM-DD format when clearly identifiable, otherwise keep the exact printed date string.
4. Preserve currency codes like INR, USD, EUR, GBP (use INR when ₹ / Rs. is shown).
5. Confidence must reflect actual clarity and certainty between 0.0 and 1.0 (e.g., 0.95 for clear digital text, 0.55-0.75 for blurry OCR or ambiguous stamps).
6. For every extracted scalar field and line item, populate source_page (1-indexed integer) and a concise verbatim source_snippet (<= 140 chars) from that page.
7. Return ONLY valid JSON — no markdown code fences or commentary.

JSON SCHEMA:
{
  "document_type_detected": string | null,
  "document_number": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "document_date": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "po_reference": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "invoice_reference": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "buyer_name": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "buyer_gstin": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "buyer_address": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "supplier_name": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "supplier_gstin": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "supplier_address": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "currency": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "taxable_amount": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "cgst_amount": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "sgst_amount": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "igst_amount": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "gst_total": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "grand_total": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "delivery_date": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "vehicle_number": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "eway_bill_number": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "total_delivered_quantity": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "total_received_quantity": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "payment_terms": { "value": string | null, "confidence": number, "source_page": integer | null, "source_snippet": string | null },
  "line_items": [
    {
      "line_number": integer,
      "product_code": string | null,
      "description": string | null,
      "quantity": number | null,
      "unit": string | null,
      "unit_price": number | null,
      "taxable_amount": number | null,
      "gst_rate": number | null,
      "gst_amount": number | null,
      "total_amount": number | null,
      "delivered_quantity": number | null,
      "received_quantity": number | null,
      "confidence": number,
      "source_page": integer | null,
      "source_snippet": string | null
    }
  ],
  "extraction_notes": string | null
}"""


class AIExtractionProviderError(Exception):
    """Typed exception raised when the AI provider is unconfigured, times out, or returns invalid data."""

    def __init__(self, message: str, *, code: str = "provider_error", status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    fence_match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


def _extract_candidate_text(response_json: dict[str, Any]) -> str:
    candidates = response_json.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        raise AIExtractionProviderError(
            "AI provider returned no extraction candidates.",
            code="malformed_response",
            status_code=502,
        )
    content = candidates[0].get("content", {})
    parts = content.get("parts")
    if not isinstance(parts, list):
        raise AIExtractionProviderError(
            "AI provider response lacked structured parts.",
            code="malformed_response",
            status_code=502,
        )
    text_chunks = [str(part.get("text")) for part in parts if isinstance(part, dict) and part.get("text")]
    combined = "\n".join(text_chunks).strip()
    if not combined:
        raise AIExtractionProviderError(
            "AI provider returned an empty extraction response.",
            code="malformed_response",
            status_code=502,
        )
    return combined


def _http_post(
    client: httpx.Client,
    url: str,
    *,
    headers: dict[str, str],
    body: dict[str, Any],
) -> httpx.Response:
    return client.post(url, headers=headers, json=body)


def extract_structured_fields_with_gemini(
    prepared: PreparedDocumentContent,
    *,
    category: str,
    original_filename: str,
) -> tuple[AIStructuredExtractionPayload, dict[str, Any], int]:
    """
    Send extracted text and optional rendered page images to Gemini REST API,
    validate strictly with Pydantic, and return `(payload, raw_dict, attempt_count)`.
    """
    settings = get_settings()
    if not settings.has_gemini_api_key:
        raise AIExtractionProviderError(
            "Gemini API key is not configured. Set GEMINI_API_KEY in backend/.env to enable AI document extraction.",
            code="not_configured",
            status_code=503,
        )

    guidance = _CATEGORY_GUIDANCE.get(category, _CATEGORY_GUIDANCE["other"])
    user_prompt = (
        f"Uploaded filename: {original_filename}\n"
        f"Declared document category: {category}\n"
        f"Page count: {prepared.page_count}\n"
        f"Guidance: {guidance}\n\n"
        f"Extracted document text:\n{prepared.combined_text}"
    )

    parts: list[dict[str, Any]] = [{"text": user_prompt}]
    for mime_type, img_bytes in prepared.image_parts:
        parts.append(
            {
                "inline_data": {
                    "mime_type": mime_type,
                    "data": base64.b64encode(img_bytes).decode("ascii"),
                }
            }
        )

    request_body = {
        "system_instruction": {"parts": [{"text": _SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    url = f"{_GEMINI_API_BASE}/{settings.gemini_model}:generateContent"
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": settings.gemini_api_key.strip(),
    }

    max_attempts = 1 + settings.extraction_max_retries
    last_error: AIExtractionProviderError | None = None

    with httpx.Client(timeout=float(settings.ai_extraction_timeout_seconds)) as client:
        for attempt in range(1, max_attempts + 1):
            try:
                response = _http_post(client, url, headers=headers, body=request_body)
            except httpx.TimeoutException as exc:
                last_error = AIExtractionProviderError(
                    "AI extraction request timed out before completion.",
                    code="timeout",
                    status_code=504,
                )
                logger.warning("Gemini timeout on attempt %s/%s: %s", attempt, max_attempts, exc)
                if attempt < max_attempts:
                    time.sleep(0.5 * attempt)
                continue
            except httpx.RequestError as exc:
                last_error = AIExtractionProviderError(
                    "Unable to reach AI extraction service.",
                    code="provider_unreachable",
                    status_code=502,
                )
                logger.warning("Gemini network error on attempt %s/%s: %s", attempt, max_attempts, exc.__class__.__name__)
                if attempt < max_attempts:
                    time.sleep(0.5 * attempt)
                continue

            if response.status_code == 429:
                last_error = AIExtractionProviderError(
                    "AI extraction rate limit reached. Please retry shortly.",
                    code="rate_limited",
                    status_code=503,
                )
                if attempt < max_attempts:
                    time.sleep(min(4.0, 0.75 * attempt))
                continue

            if response.status_code in {500, 502, 503, 504}:
                last_error = AIExtractionProviderError(
                    f"AI extraction service temporarily unavailable (HTTP {response.status_code}).",
                    code="provider_unavailable",
                    status_code=503,
                )
                if attempt < max_attempts:
                    time.sleep(0.5 * attempt)
                continue

            if response.status_code >= 400:
                raise AIExtractionProviderError(
                    f"AI extraction provider rejected the request (HTTP {response.status_code}).",
                    code="provider_rejected",
                    status_code=502,
                )

            try:
                raw_api_json = response.json()
                candidate_text = _extract_candidate_text(raw_api_json)
                parsed_json = json.loads(_strip_json_fences(candidate_text))
                if not isinstance(parsed_json, dict):
                    raise ValueError("Top-level extraction JSON must be an object.")
                validated = AIStructuredExtractionPayload.model_validate(parsed_json)
                return validated, parsed_json, attempt
            except (ValueError, ValidationError, json.JSONDecodeError) as exc:
                raise AIExtractionProviderError(
                    "AI provider returned malformed or schema-invalid extraction output.",
                    code="malformed_response",
                    status_code=502,
                ) from exc

    assert last_error is not None
    raise last_error
