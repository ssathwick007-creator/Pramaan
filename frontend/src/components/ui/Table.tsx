import type { ReactNode } from "react";

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  caption: string;
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  emptyState: ReactNode;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  emptyState,
}: DataTableProps<T>) {
  if (rows.length === 0) {
    return <div>{emptyState}</div>;
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={caption}
      className="pramaan-table-region overflow-x-auto rounded-xl border border-[#E2EAF3] bg-white"
    >
      <table className="w-full border-collapse text-left text-sm">
        <caption className="visually-hidden">{caption}</caption>
        <thead className="sticky top-0 z-10 bg-[#EDF5FC] text-xs font-medium uppercase tracking-wider text-[#64748B]">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={`border-b border-[#E2EAF3] px-4 py-3 whitespace-nowrap ${
                  col.align === "right" ? "text-right" : "text-left"
                }`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E2EAF3] bg-white">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="transition-colors duration-150 hover:bg-[#F5F9FE]">
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={`px-4 py-3.5 text-[#172B4D] ${
                    col.align === "right" ? "text-right tabular-nums" : "text-left"
                  }`}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
