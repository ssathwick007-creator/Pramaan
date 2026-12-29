from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db
from app.schemas.report import TransactionReportResponse
from app.services.auth_service import SessionContext
from app.services.report_service import (
    build_transaction_report,
    render_report_json_bytes,
    render_report_pdf_bytes,
)

router = APIRouter(tags=["reports"])


@router.get(
    "/transactions/{transaction_id}/report",
    response_model=TransactionReportResponse,
    summary="Compile deterministic Payment Evidence Readiness Dossier for a transaction",
)
def get_transaction_report_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> TransactionReportResponse:
    return build_transaction_report(db, ctx, transaction_id)


@router.get(
    "/transactions/{transaction_id}/report/export",
    summary="Download deterministic Payment Evidence Readiness Dossier as PDF or JSON",
)
def export_transaction_report_endpoint(
    transaction_id: str,
    format: Literal["pdf", "json"] = Query(default="pdf"),
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> Response:
    report = build_transaction_report(db, ctx, transaction_id)
    safe_code = "".join(
        ch if ch.isalnum() or ch in {"-", "_"} else "_" for ch in report.transaction_code
    )
    if format == "json":
        payload = render_report_json_bytes(report)
        return Response(
            content=payload,
            media_type="application/json",
            headers={
                "Content-Disposition": f'attachment; filename="PRAMAAN-Dossier-{safe_code}.json"',
                "Cache-Control": "no-store",
            },
        )

    pdf_bytes = render_report_pdf_bytes(report)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="PRAMAAN-Dossier-{safe_code}.pdf"',
            "Cache-Control": "no-store",
        },
    )
