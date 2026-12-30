import {
  catchError, distinctUntilChanged, exhaustMap, merge, of, scan, startWith,
  switchMap, timer, type Observable,
} from 'rxjs';

export interface Snapshot<T> {
  data: T[] | null;
  failed: boolean;
}

export function poll<T>(
  selection: Observable<number | undefined>,
  load: (id: number) => Observable<T[]>,
  refresh: Observable<unknown>,
): Observable<Snapshot<T>> {
  const initial: Snapshot<T> = { data: null, failed: false };
  return selection.pipe(
    distinctUntilChanged(),
    switchMap(id => {
      if (id === undefined) return of(initial);
      return merge(timer(0, 5000), refresh).pipe(
        exhaustMap(() => load(id).pipe(catchError(() => of(null)))),
        scan((last, data) => ({ data: data ?? last.data, failed: data === null }), initial),
        startWith(initial),
      );
    }),
  );
}
