import {
  catchError, distinctUntilChanged, exhaustMap, merge, of, scan, startWith,
  switchMap, takeWhile, timer, type Observable,
} from 'rxjs';

export interface Snapshot<T> {
  data: T[] | null;
  error: 'invalid' | 'temporary' | null;
}

export function poll<T>(
  selection: Observable<number | undefined>,
  load: (id: number) => Observable<T[]>,
  refresh: Observable<unknown>,
): Observable<Snapshot<T>> {
  const initial: Snapshot<T> = { data: null, error: null };
  return selection.pipe(
    distinctUntilChanged(),
    switchMap(id => {
      if (id === undefined) return of(initial);
      return merge(timer(0, 5000), refresh).pipe(
        exhaustMap(() => load(id).pipe(
          catchError(error => of(error.status === 400 ? 'invalid' as const : 'temporary' as const)),
        )),
        scan((last, result): Snapshot<T> => Array.isArray(result)
          ? { data: result, error: null }
          : { data: last.data, error: result }, initial),
        takeWhile(state => state.error !== 'invalid', true),
        startWith(initial),
      );
    }),
  );
}
