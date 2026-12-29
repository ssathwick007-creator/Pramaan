import { Badge } from "@/components/ui";
import { DOCUMENT_CATEGORY_MAP } from "@/features/documents/documentMeta";
import type { DocumentCategory } from "@/types/api";

export interface DocumentCategoryBadgeProps {
  category: DocumentCategory;
  short?: boolean;
}

export function DocumentCategoryBadge({ category, short = false }: DocumentCategoryBadgeProps) {
  const meta = DOCUMENT_CATEGORY_MAP[category];
  const Icon = meta.icon;
  return (
    <Badge tone={meta.tone}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      <span>{short ? meta.shortLabel : meta.label}</span>
    </Badge>
  );
}
