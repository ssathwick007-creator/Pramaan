from __future__ import annotations

from dataclasses import dataclass
import io
import logging
from pathlib import Path
from typing import Any

import pymupdf
from PIL import Image

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_MIN_DIGITAL_TEXT_CHARS = 40
_MAX_GEMINI_IMAGE_PAGES = 4
_MAX_RAW_TEXT_CHARS = 80_000
_MAX_IMAGE_SIDE_PX = 1600

_ocr_engine_instance: Any = None


@dataclass(frozen=True)
class PreparedDocumentContent:
    """Extracted text, per-page source summaries, and image inputs for AI structuring."""

    extraction_method: str
    page_count: int
    combined_text: str
    page_summaries: list[dict[str, Any]]
    image_parts: list[tuple[str, bytes]]


def _get_ocr_engine() -> Any:
    """Lazily initialize RapidOCR once per process."""
    global _ocr_engine_instance
    if _ocr_engine_instance is None:
        from rapidocr import RapidOCR

        _ocr_engine_instance = RapidOCR()
    return _ocr_engine_instance


def run_ocr_on_image_bytes(image_bytes: bytes) -> str:
    """Run local OCR on PNG/JPEG image bytes and return joined text lines."""
    engine = _get_ocr_engine()
    result = engine(image_bytes)
    lines: list[str] = []

    # RapidOCR v3 returns a RapidOCROutput object with `.txts`; v1/tuple returns `(items, elapse)`.
    txts = getattr(result, "txts", None)
    if txts is not None:
        for item in txts:
            text = str(item).strip()
            if text:
                lines.append(text)
    elif isinstance(result, tuple) and result and result[0]:
        for entry in result[0]:
            if isinstance(entry, (list, tuple)) and len(entry) >= 2 and entry[1]:
                text = str(entry[1]).strip()
                if text:
                    lines.append(text)
    return "\n".join(lines)


def _resize_png_bytes(image: Image.Image) -> bytes:
    """Normalize an image to RGB and resize cleanly for OCR and Gemini vision."""
    rgb = image.convert("RGB")
    if max(rgb.size) > _MAX_IMAGE_SIDE_PX:
        rgb.thumbnail((_MAX_IMAGE_SIDE_PX, _MAX_IMAGE_SIDE_PX), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    rgb.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def extract_document_content(file_path: Path, mime_type: str) -> PreparedDocumentContent:
    """
    Extract text and page references from a PDF (digital via PyMuPDF, scanned via RapidOCR)
    or an image file (JPG/PNG via RapidOCR + vision payload).
    """
    settings = get_settings()
    max_pages = settings.ocr_max_pages

    if mime_type == "application/pdf":
        return _extract_from_pdf(file_path, max_pages=max_pages)

    if mime_type in {"image/jpeg", "image/png"}:
        return _extract_from_image(file_path)

    raise ValueError(f"Unsupported document MIME type for extraction: {mime_type}")


def _extract_from_image(file_path: Path) -> PreparedDocumentContent:
    try:
        with Image.open(file_path) as img:
            normalized_png = _resize_png_bytes(img)
    except Exception as exc:
        raise ValueError("Uploaded image appears corrupted or unreadable.") from exc

    try:
        ocr_text = run_ocr_on_image_bytes(normalized_png).strip()
    except Exception as exc:
        logger.warning("Image OCR decoding failed for %s: %s", file_path.name, exc)
        raise ValueError("Uploaded image could not be decoded for OCR.") from exc
    preview = ocr_text[:240].replace("\n", " ").strip()
    page_summaries = [
        {
            "page": 1,
            "method": "rapidocr_image",
            "char_count": len(ocr_text),
            "preview": preview,
        }
    ]
    combined = f"--- Page 1 (OCR) ---\n{ocr_text}" if ocr_text else "--- Page 1 (Image Only) ---"
    return PreparedDocumentContent(
        extraction_method="rapidocr_image",
        page_count=1,
        combined_text=combined[:_MAX_RAW_TEXT_CHARS],
        page_summaries=page_summaries,
        image_parts=[("image/png", normalized_png)],
    )


def _extract_from_pdf(file_path: Path, *, max_pages: int) -> PreparedDocumentContent:
    page_summaries: list[dict[str, Any]] = []
    text_sections: list[str] = []
    image_parts: list[tuple[str, bytes]] = []
    used_ocr = False
    used_digital = False

    try:
        pdf_ctx = pymupdf.open(file_path)
    except Exception as exc:
        raise ValueError("Uploaded PDF appears corrupted or unreadable.") from exc

    with pdf_ctx as pdf:
        if getattr(pdf, "needs_pass", False):
            raise ValueError(
                "Uploaded PDF is password-protected or encrypted. Please upload an unlocked copy."
            )
        total_pages = len(pdf)
        if total_pages == 0:
            raise ValueError("Uploaded PDF contains no readable pages.")
        pages_to_process = min(total_pages, max_pages)

        for idx in range(pages_to_process):
            page_num = idx + 1
            try:
                page = pdf[idx]
                digital_text = (page.get_text("text") or "").strip()
                alnum_count = sum(1 for ch in digital_text if ch.isalnum())

                if alnum_count >= _MIN_DIGITAL_TEXT_CHARS:
                    used_digital = True
                    page_method = "pymupdf_text"
                    page_text = digital_text
                    # Render first pages at moderate DPI as supplemental visual layout context for tables.
                    if len(image_parts) < _MAX_GEMINI_IMAGE_PAGES:
                        pix = page.get_pixmap(dpi=150, alpha=False)
                        image_parts.append(("image/png", pix.tobytes("png")))
                else:
                    used_ocr = True
                    page_method = "rapidocr_pdf"
                    pix = page.get_pixmap(dpi=200, alpha=False)
                    png_bytes = pix.tobytes("png")
                    page_text = run_ocr_on_image_bytes(png_bytes).strip()
                    if len(image_parts) < _MAX_GEMINI_IMAGE_PAGES:
                        image_parts.append(("image/png", png_bytes))
            except Exception as exc:
                logger.warning("PDF page %s rendering/OCR failed for %s: %s", page_num, file_path.name, exc)
                raise ValueError(
                    f"Uploaded PDF page {page_num} could not be rendered or decoded."
                ) from exc

            preview = page_text[:240].replace("\n", " ").strip()
            page_summaries.append(
                {
                    "page": page_num,
                    "method": page_method,
                    "char_count": len(page_text),
                    "preview": preview,
                }
            )
            label = "OCR" if page_method == "rapidocr_pdf" else "Digital Text"
            text_sections.append(f"--- Page {page_num} ({label}) ---\n{page_text}")

        if total_pages > pages_to_process:
            text_sections.append(
                f"\n[Note: Document has {total_pages} pages; processing capped at first {pages_to_process} pages.]"
            )

    if used_ocr and not used_digital:
        overall_method = "rapidocr_pdf"
    elif used_ocr and used_digital:
        overall_method = "rapidocr_pdf"
    else:
        overall_method = "pymupdf_text"

    combined_text = "\n\n".join(section for section in text_sections if section).strip()
    return PreparedDocumentContent(
        extraction_method=overall_method,
        page_count=total_pages,
        combined_text=combined_text[:_MAX_RAW_TEXT_CHARS],
        page_summaries=page_summaries,
        image_parts=image_parts,
    )
