from __future__ import annotations

from dataclasses import dataclass
import hashlib
import logging
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import uuid

from fastapi import HTTPException, UploadFile, status

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_CHUNK_SIZE = 64 * 1024  # 64 KB
_SAFE_UUID_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_CONTROL_AND_UNSAFE_RE = re.compile(r"[\x00-\x1f\x7f<>:\"/\\|?*]+")

_EXTENSION_RULES: dict[str, dict[str, object]] = {
    ".pdf": {
        "canonical_ext": ".pdf",
        "expected_mime": "application/pdf",
        "accepted_client_mimes": {"application/pdf", "application/x-pdf"},
    },
    ".png": {
        "canonical_ext": ".png",
        "expected_mime": "image/png",
        "accepted_client_mimes": {"image/png"},
    },
    ".jpg": {
        "canonical_ext": ".jpg",
        "expected_mime": "image/jpeg",
        "accepted_client_mimes": {"image/jpeg", "image/pjpeg"},
    },
    ".jpeg": {
        "canonical_ext": ".jpg",
        "expected_mime": "image/jpeg",
        "accepted_client_mimes": {"image/jpeg", "image/pjpeg"},
    },
}


@dataclass(frozen=True)
class StoredFileResult:
    """Validated file metadata and opaque storage key produced on upload."""

    storage_key: str
    original_filename: str
    detected_mime_type: str
    file_size_bytes: int
    sha256_hash: str
    canonical_extension: str


def sanitize_original_filename(raw_filename: str | None) -> str:
    """Extract a safe display filename without directory components or control characters."""
    if not raw_filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must include a filename.",
        )

    # Strip both POSIX and Windows path prefixes safely.
    basename = PureWindowsPath(PurePosixPath(raw_filename).name).name
    cleaned = _CONTROL_AND_UNSAFE_RE.sub("_", basename).strip().strip(".")
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded filename is invalid.",
        )
    if len(cleaned) > 255:
        stem = Path(cleaned).stem[:240]
        suffix = Path(cleaned).suffix[:15]
        cleaned = f"{stem}{suffix}"
    return cleaned


def _detect_magic_mime(header: bytes) -> str | None:
    """Identify supported document types strictly by file signature bytes."""
    if header.startswith(b"%PDF-"):
        return "application/pdf"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if header.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    return None


def _assert_safe_segment(value: str, field_name: str) -> str:
    if not _SAFE_UUID_SEGMENT_RE.match(value):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {field_name} identifier for storage path.",
        )
    return value


def resolve_storage_path(storage_key: str, storage_root: Path | None = None) -> Path:
    """Resolve an opaque storage key inside the private storage directory without traversal."""
    root = (storage_root or get_settings().resolved_document_storage_dir).resolve()
    normalized = storage_key.replace("\\", "/").strip()
    if not normalized or normalized.startswith("/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid document storage reference.",
        )
    candidate = Path(normalized)
    if candidate.is_absolute() or ".." in candidate.parts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid document storage reference.",
        )
    resolved = (root / candidate).resolve()
    if not resolved.is_relative_to(root):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid document storage reference.",
        )
    return resolved


def delete_storage_file(storage_key: str, storage_root: Path | None = None) -> None:
    """Delete a stored document file if it exists inside the private vault."""
    try:
        target = resolve_storage_path(storage_key, storage_root=storage_root)
    except HTTPException:
        return
    try:
        if target.exists() and target.is_file():
            target.unlink()
    except OSError as exc:
        logger.warning("Failed to clean up stored file %s: %s", storage_key, exc)


def save_uploaded_file(
    upload: UploadFile,
    *,
    business_id: str,
    transaction_id: str,
    storage_root: Path | None = None,
    max_bytes: int | None = None,
) -> StoredFileResult:
    """
    Validate extension, client MIME, magic bytes, and size while streaming to private storage.
    Never trusts the client-provided Content-Type alone or stores using the user filename.
    """
    settings = get_settings()
    root = (storage_root or settings.resolved_document_storage_dir).resolve()
    size_limit = max_bytes if max_bytes is not None else settings.max_document_size_bytes

    safe_business = _assert_safe_segment(business_id, "business")
    safe_txn = _assert_safe_segment(transaction_id, "transaction")
    clean_name = sanitize_original_filename(upload.filename)
    ext = Path(clean_name).suffix.lower()

    rule = _EXTENSION_RULES.get(ext)
    if rule is None:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported file format. Upload PDF, JPG, or PNG files only.",
        )

    expected_mime = str(rule["expected_mime"])
    canonical_ext = str(rule["canonical_ext"])
    accepted_client_mimes = rule["accepted_client_mimes"]
    client_mime = (upload.content_type or "").split(";")[0].strip().lower()

    if client_mime and client_mime != "application/octet-stream":
        if client_mime not in accepted_client_mimes:  # type: ignore[operator]
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="Declared file MIME type does not match the file extension.",
            )

    storage_key = f"{safe_business}/{safe_txn}/{uuid.uuid4()}{canonical_ext}"
    dest_path = resolve_storage_path(storage_key, storage_root=root)

    try:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        logger.exception("Unable to prepare storage directory for business %s: %s", safe_business, exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Document storage is temporarily unavailable.",
        ) from exc

    hasher = hashlib.sha256()
    total_bytes = 0
    header_bytes = bytearray()

    try:
        upload.file.seek(0)
        with dest_path.open("wb") as out:
            while True:
                chunk = upload.file.read(_CHUNK_SIZE)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > size_limit:
                    raise HTTPException(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        detail=f"File exceeds the maximum allowed size of {size_limit // (1024 * 1024)} MB.",
                    )
                if len(header_bytes) < 16:
                    needed = 16 - len(header_bytes)
                    header_bytes.extend(chunk[:needed])
                hasher.update(chunk)
                out.write(chunk)
    except HTTPException:
        delete_storage_file(storage_key, storage_root=root)
        raise
    except OSError as exc:
        delete_storage_file(storage_key, storage_root=root)
        logger.exception("Failed while writing uploaded file %s: %s", storage_key, exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to store uploaded file safely.",
        ) from exc

    if total_bytes == 0:
        delete_storage_file(storage_key, storage_root=root)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )

    detected_mime = _detect_magic_mime(bytes(header_bytes))
    if detected_mime is None or detected_mime != expected_mime:
        delete_storage_file(storage_key, storage_root=root)
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="File contents do not match an authentic PDF, JPG, or PNG document.",
        )

    return StoredFileResult(
        storage_key=storage_key,
        original_filename=clean_name,
        detected_mime_type=detected_mime,
        file_size_bytes=total_bytes,
        sha256_hash=hasher.hexdigest(),
        canonical_extension=canonical_ext,
    )
