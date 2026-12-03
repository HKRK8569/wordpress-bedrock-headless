import { Fragment } from 'react';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from './ui/pagination';

interface Props {
  page: number;
  totalPages: number;
}

function pageHref(page: number) {
  return page === 1 ? '/' : `/page/${page}/`;
}

export default function PostPagination({ page, totalPages }: Props) {
  const visiblePages = totalPages <= 5
    ? Array.from({ length: totalPages }, (_, index) => index + 1)
    : [...new Set([1, page - 1, page, page + 1, totalPages])]
        .filter((number) => number >= 1 && number <= totalPages)
        .sort((first, second) => first - second);

  return (
    <Pagination aria-label="記事一覧のページ" className="mt-8 border-t border-neutral-200 pt-6">
      <PaginationContent role="list" className="flex-wrap justify-center">
        {page > 1 && (
          <PaginationItem>
            <PaginationPrevious href={pageHref(page - 1)} rel="prev" text="前へ" aria-label="前のページ" />
          </PaginationItem>
        )}
        {visiblePages.map((number, index) => (
          <Fragment key={number}>
            {index > 0 && number - visiblePages[index - 1] > 1 && (
              <PaginationItem>
                <PaginationEllipsis />
              </PaginationItem>
            )}
            <PaginationItem>
              <PaginationLink
                href={pageHref(number)}
                isActive={number === page}
                aria-label={`${number}ページ目`}
              >
                {number}
              </PaginationLink>
            </PaginationItem>
          </Fragment>
        ))}
        {page < totalPages && (
          <PaginationItem>
            <PaginationNext href={pageHref(page + 1)} rel="next" text="次へ" aria-label="次のページ" />
          </PaginationItem>
        )}
      </PaginationContent>
    </Pagination>
  );
}
