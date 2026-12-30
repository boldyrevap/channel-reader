import assert from 'node:assert/strict';
import test from 'node:test';
import { map, NEVER, of, Subject, throwError, timer } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';
import { poll, type Snapshot } from '../src/poll.ts';

test('a switch clears cached data and cancels in-flight work, including on teardown', () => {
  const selection = new Subject<number>();
  const refresh = new Subject<void>();
  const first = new Subject<string[]>();
  const second = new Subject<string[]>();
  const states: Snapshot<string>[] = [];
  const sub = poll(selection, id => id === 1 ? first : second, refresh)
    .subscribe(state => states.push(state));
  try {
    selection.next(1);
    refresh.next();
    first.next(['old']);
    selection.next(2);
    assert.equal(first.observed, false);
    assert.equal(states.at(-1)?.data, null);
    refresh.next();
    second.next(['new']);
    first.next(['late']);
    assert.deepEqual(states.at(-1)?.data, ['new']);
  } finally {
    sub.unsubscribe();
  }
  assert.equal(second.observed, false);
  assert.equal(refresh.observed, false);
});

test('slow requests do not overlap and failure keeps the last snapshot until recovery', () => {
  const selection = new Subject<number>();
  const refresh = new Subject<void>();
  const requests: Subject<number[]>[] = [];
  const states: Snapshot<number>[] = [];
  const sub = poll(selection, () => {
    const request = new Subject<number[]>();
    requests.push(request);
    return request;
  }, refresh).subscribe(state => states.push(state));
  try {
    selection.next(1);
    refresh.next();
    refresh.next();
    assert.equal(requests.length, 1);
    requests[0]!.next([42]);
    requests[0]!.complete();
    refresh.next();
    requests[1]!.error(new Error('offline'));
    assert.deepEqual(states.at(-1), { data: [42], error: 'temporary' });
    refresh.next();
    requests[2]!.next([]);
    assert.deepEqual(states.at(-1), { data: [], error: null });
  } finally {
    sub.unsubscribe();
  }
});

test('automatic polling starts immediately, skips busy ticks and stops on unsubscribe', () => {
  const scheduler = new TestScheduler(assert.deepEqual);
  const calls: number[] = [];
  scheduler.run(() => {
    const sub = poll(of(1), () => {
      calls.push(scheduler.now());
      return timer(calls.length === 2 ? 6000 : 1).pipe(map(() => [42]));
    }, NEVER).subscribe();
    scheduler.schedule(() => sub.unsubscribe(), 16000);
    scheduler.schedule(() => assert.deepEqual(calls, [0, 5000, 15000]), 25000);
  });
});

test('a rejected ID stops retries until the selection changes', () => {
  const scheduler = new TestScheduler(assert.deepEqual);
  const calls: number[] = [];
  scheduler.run(() => {
    const selection = new Subject<number>();
    const sub = poll(selection, id => {
      calls.push(id);
      return id === 1 ? throwError(() => ({ status: 400 })) : of([id]);
    }, NEVER).subscribe();
    selection.next(1);
    scheduler.schedule(() => selection.next(2), 7000);
    scheduler.schedule(() => sub.unsubscribe(), 13000);
  });
  assert.deepEqual(calls, [1, 2, 2]);
});
