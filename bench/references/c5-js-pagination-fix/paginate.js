"use strict";

/**
 * One page of a list, for the search results screen.
 *
 * @param {unknown[]} items   the whole list
 * @param {number} page       1-based page number
 * @param {number} pageSize   items per page, at least 1
 * @returns {{ items: unknown[], page: number, pageCount: number, hasNext: boolean, hasPrevious: boolean }}
 *
 * A page past the last returns the last page; a page below 1 returns the first.
 * An empty list has one empty page. A pageSize below 1 throws a RangeError.
 */
function paginate(items, page, pageSize) {
  if (pageSize < 1) throw new RangeError("pageSize must be at least 1");
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(Math.max(page, 1), pageCount);
  const start = (current - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page: current,
    pageCount,
    hasNext: current < pageCount,
    hasPrevious: current > 1,
  };
}

module.exports = { paginate };
