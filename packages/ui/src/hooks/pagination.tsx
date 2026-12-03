/** `usePagination`: page numbers and controls for a paged list. */
import { useState } from 'react';

const DOTS = 'dots';

export type PaginationItem = number | typeof DOTS;

export type PaginationOptions = {
  /** Total number of pages. */
  total: number;
  /** Controlled active page. Leave out to let the hook own the page. */
  page?: number;
  /** First active page when the hook owns the page. Default 1. */
  initialPage?: number;
  /** Pages shown on each side of the active page. Default 1. */
  siblings?: number;
  /** Pages always shown at the start and the end. Default 1. */
  boundaries?: number;
  /** Called with the new page whenever it changes. */
  onChange?: (page: number) => void;
};

function range(start: number, end: number): number[] {
  return Array.from({ length: Math.max(end - start + 1, 0) }, (_, index) => start + index);
}

export function usePagination({
  total,
  page,
  initialPage = 1,
  siblings = 1,
  boundaries = 1,
  onChange,
}: PaginationOptions) {
  const pageCount = Math.max(Math.trunc(total), 0);
  const [ownPage, setOwnPage] = useState(initialPage);
  const active = page ?? ownPage;

  const setPage = (pageNumber: number) => {
    const next = Math.min(Math.max(pageNumber, 1), pageCount);
    if (page === undefined) setOwnPage(next);
    onChange?.(next);
  };

  const paginationRange = (): PaginationItem[] => {
    const slots = siblings * 2 + 3 + boundaries * 2;
    if (slots >= pageCount) return range(1, pageCount);

    const leftSibling = Math.max(active - siblings, boundaries);
    const rightSibling = Math.min(active + siblings, pageCount - boundaries);
    const showLeftDots = leftSibling > boundaries + 2;
    const showRightDots = rightSibling < pageCount - (boundaries + 1);

    if (!showLeftDots && showRightDots) {
      return [
        ...range(1, siblings * 2 + boundaries + 2),
        DOTS,
        ...range(pageCount - (boundaries - 1), pageCount),
      ];
    }
    if (showLeftDots && !showRightDots) {
      return [
        ...range(1, boundaries),
        DOTS,
        ...range(pageCount - (boundaries + 1 + 2 * siblings), pageCount),
      ];
    }
    return [
      ...range(1, boundaries),
      DOTS,
      ...range(leftSibling, rightSibling),
      DOTS,
      ...range(pageCount - boundaries + 1, pageCount),
    ];
  };

  return {
    range: paginationRange(),
    active,
    setPage,
    next: () => setPage(active + 1),
    previous: () => setPage(active - 1),
    first: () => setPage(1),
    last: () => setPage(pageCount),
  };
}
