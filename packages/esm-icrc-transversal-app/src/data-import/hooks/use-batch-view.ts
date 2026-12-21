import { useState } from 'react';
import { BatchStore } from '../lib/store';
import { useDescribe } from '../ui/use-words';

export type Filter = 'all' | 'pending' | 'failed' | 'uploaded';
export const FILTERS: Filter[] = ['all', 'pending', 'failed', 'uploaded'];

const matchesFilter = (filter: Filter, state: string) =>
  filter === 'all' ||
  (filter === 'pending' && (state === 'pending' || state === 'uploading')) ||
  (filter === 'failed' && ['failed', 'blocked', 'missing-original'].includes(state)) ||
  (filter === 'uploaded' && (state === 'done' || state === 'exists'));

/** Which patients are shown: the search, the status filter and the page. */
export function useBatchView(store: BatchStore) {
  const describe = useDescribe();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const needle = query.trim().toLowerCase();
  const filtered = store.groups().filter((group) => {
    if (filter !== 'all' && !group.keys.some((k) => matchesFilter(filter, store.status(k).state))) return false;
    if (!needle || !store.batch) return true;
    return group.keys.some((k) => {
      const item = store.batch?.items.get(k);
      if (!item) return false;
      const { title, subtitle } = describe(item);
      return `${title} ${subtitle} ${item.id}`.toLowerCase().includes(needle);
    });
  });

  return {
    query,
    filter,
    page,
    pageSize,
    filtered,
    visible: filtered.slice((page - 1) * pageSize, page * pageSize),
    search: (text: string) => {
      setQuery(text);
      setPage(1);
    },
    filterBy: (next: Filter) => {
      setFilter(next);
      setPage(1);
    },
    paginate: (nextPage: number, nextSize: number) => {
      setPage(nextPage);
      setPageSize(nextSize);
    },
    reset: () => {
      setQuery('');
      setFilter('all');
      setPage(1);
    },
  };
}

export type BatchView = ReturnType<typeof useBatchView>;
