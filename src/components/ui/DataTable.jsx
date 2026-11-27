import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp } from 'lucide-react'
import { cn } from '@/utils/cn'
import { Button } from './Button'
import { EmptyState, ErrorState, TableSkeleton } from './Feedback'
import { useIsPhone } from '@/hooks/useIsPhone'

export function Pagination({ page, pageCount, total, pageSize, onChange }) {
  if (total === 0) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-border px-4 py-3 sm:flex-row">
      <p className="text-body-sm text-text-secondary">
        Showing <span className="font-medium text-text-primary">{from}–{to}</span> of <span className="font-medium text-text-primary">{total}</span>
      </p>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page" />
        <span className="px-2 text-body-sm text-text-secondary">Page {page} of {pageCount}</span>
        <Button variant="secondary" size="sm" icon={ChevronRight} disabled={page >= pageCount} onClick={() => onChange(page + 1)} aria-label="Next page" />
      </div>
    </div>
  )
}

/**
 * One row as a card. Column `mobile` role: 'title' (heading, default: first column), 'aside' (top right),
 * 'wide' (full-width field), 'actions' (button row, default for a column with an empty header); otherwise a field.
 */
function RowCard({ row, columns, onClick }) {
  const cell = (c) => (c.render ? c.render(row) : row[c.key])
  const roleOf = (c) => c.mobile || (c.header === '' ? 'actions' : 'field')
  const title = columns.find((c) => c.mobile === 'title') || columns[0]
  const rest = columns.filter((c) => c !== title)
  const aside = rest.filter((c) => roleOf(c) === 'aside')
  const fields = rest.filter((c) => ['field', 'wide'].includes(roleOf(c)))
  const actions = rest.filter((c) => roleOf(c) === 'actions')
  return (
    <li onClick={onClick} className={cn('px-4 py-3', onClick && 'cursor-pointer active:bg-background')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 break-words text-body font-medium text-text-primary">{cell(title)}</div>
        {aside.length > 0 && <div className="flex shrink-0 flex-col items-end gap-1 text-right text-body tabular-nums">{aside.map((c) => <div key={c.key}>{cell(c)}</div>)}</div>}
      </div>
      {fields.length > 0 && (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
          {fields.map((c) => (
            <div key={c.key} className={cn('min-w-0 break-words', roleOf(c) === 'wide' && 'col-span-2')}>
              <dt className="text-caption text-text-tertiary">{c.header}</dt>
              <dd className="text-body-sm text-text-primary">{cell(c) ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}
      {actions.map((c) => <div key={c.key} className="mt-2 flex justify-end empty:hidden [&>div]:flex-wrap">{cell(c)}</div>)}
    </li>
  )
}

/**
 * columns: [{key, header, render?(row), sortable?, sortValue?(row), align?, className?, width?, mobile?}]
 * A table from the sm breakpoint up, a list of cards on phones. Client-side sort + pagination.
 */
export function DataTable({
  columns, rows, loading, error, onRetry, pageSize = 10, empty, onRowClick, initialSort, paginate = true, className, dense,
  rowKey = (r) => r.id, minWidth = 720,
}) {
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState(initialSort || null)
  const phone = useIsPhone()

  useEffect(() => setPage(1), [rows?.length])

  const sorted = useMemo(() => {
    if (!sort || !rows) return rows || []
    const col = columns.find((c) => c.key === sort.key)
    const val = (r) => (col?.sortValue ? col.sortValue(r) : r[sort.key])
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b)
      const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''))
      return sort.dir === 'asc' ? cmp : -cmp
    })
  }, [rows, sort, columns])

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize))
  const visible = paginate ? sorted.slice((page - 1) * pageSize, page * pageSize) : sorted

  const toggleSort = (key) => setSort((s) => (s?.key === key ? (s.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'asc' }))
  const pad = dense ? 'px-4 py-2.5' : 'px-4 py-3'

  return (
    <div className={cn('overflow-hidden rounded-lg border border-border bg-surface shadow-card', className)}>
      {error ? (
        <ErrorState onRetry={onRetry} />
      ) : loading ? (
        <TableSkeleton cols={Math.min(columns.length, 6)} />
      ) : sorted.length === 0 ? (
        empty || <EmptyState title="No records found" description="Try changing your search or filters." />
      ) : (
        <>
          {phone ? (
            <>
              {columns.some((c) => c.sortable) && sorted.length > 1 && (
                <label className="flex items-center justify-end gap-2 border-b border-border bg-background px-4 py-2 text-body-sm text-text-secondary">
                  Sort by
                  <select
                    value={sort ? `${sort.key}:${sort.dir}` : ''}
                    onChange={(e) => { const [key, dir] = e.target.value.split(':'); setSort(key ? { key, dir } : null) }}
                    className="h-9 min-w-0 rounded-md border border-border-heavy bg-surface px-2 text-text-primary"
                  >
                    <option value="">Default</option>
                    {columns.filter((c) => c.sortable).flatMap((c) => [
                      <option key={`${c.key}a`} value={`${c.key}:asc`}>{c.header} ↑</option>,
                      <option key={`${c.key}d`} value={`${c.key}:desc`}>{c.header} ↓</option>,
                    ])}
                  </select>
                </label>
              )}
              <ul className="divide-y divide-border">
                {visible.map((row) => <RowCard key={rowKey(row)} row={row} columns={columns} onClick={onRowClick ? () => onRowClick(row) : undefined} />)}
              </ul>
            </>
          ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left" style={{ minWidth }}>
              <thead>
                <tr className="bg-background">
                  {columns.map((c) => {
                    const active = sort?.key === c.key
                    return (
                      <th
                        key={c.key}
                        scope="col"
                        style={{ width: c.width }}
                        aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                        className={cn('border-b border-border px-4 py-3 text-caption font-medium uppercase tracking-wide text-text-secondary', c.align === 'right' && 'text-right', c.className)}
                      >
                        {c.sortable ? (
                          <button type="button" onClick={() => toggleSort(c.key)} className={cn('inline-flex items-center gap-1 uppercase hover:text-text-primary', active && 'text-text-primary')}>
                            {c.header}
                            {active ? (sort.dir === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />) : <ChevronsUpDown size={14} className="text-text-tertiary" />}
                          </button>
                        ) : (
                          c.header
                        )}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={rowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn('transition-colors hover:bg-background', onRowClick && 'cursor-pointer')}
                  >
                    {columns.map((c) => (
                      <td key={c.key} className={cn('whitespace-nowrap border-b border-border-light text-body text-text-primary', pad, c.align === 'right' && 'text-right tabular-nums', c.className)}>
                        {c.render ? c.render(row) : row[c.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          {paginate && sorted.length > pageSize && <Pagination page={page} pageCount={pageCount} total={sorted.length} pageSize={pageSize} onChange={setPage} />}
        </>
      )}
    </div>
  )
}
