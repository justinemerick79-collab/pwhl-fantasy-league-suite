import { useState } from 'react';

/** Table sort state. Starts unsorted (the load order); a second tap on a head flips the direction. */
export function useSort() {
  const [sort, setSort] = useState({ key: null, dir: 'desc' });
  const onSort = (key) => setSort(s => (
    s.key === key
      ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' }
      : { key, dir: key === 'name' ? 'asc' : 'desc' }
  ));
  return [sort, onSort];
}
