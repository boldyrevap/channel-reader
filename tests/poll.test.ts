import assert from 'node:assert/strict';
import test from 'node:test';
import { Subject } from 'rxjs';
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
    assert.deepEqual(states.at(-1), { data: [42], failed: true });
    refresh.next();
    requests[2]!.next([]);
    assert.deepEqual(states.at(-1), { data: [], failed: false });
  } finally {
    sub.unsubscribe();
  }
});
