import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  afterNextRender, afterRenderEffect, Component, computed, effect, type ElementRef,
  inject, Injector, linkedSignal, signal, viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { map, Subject, tap } from 'rxjs';
import { Attachment } from './attachment';
import { type Channel, type Message, activeMessages, remainingTime, timedMessage } from './messages';
import { poll } from './poll';

const iconColors = new Map([
  ['Announcements', '#ffcb93'], ['Design', '#cebefc'],
  ['Support', '#a4d8ff'], ['Random', '#ffadc5'],
]);

function channelView(channel: Channel) {
  const color = iconColors.get(channel.name);
  return {
    ...channel, color, icon: color ? '#' + channel.name : '#hash',
    previewEnd: channel.latest ? Date.parse(channel.latest.expires_at) : Infinity,
    countEnd: channel.next_unread_expiry ? Date.parse(channel.next_unread_expiry) : Infinity,
  };
}

type ChannelView = ReturnType<typeof channelView>;

@Component({
  selector: 'app-root',
  imports: [DatePipe, Attachment],
  templateUrl: './app.html',
  host: {
    '(window:online)': 'refresh()',
    '(window:resize)': 'onResize()',
    '(document:visibilitychange)': 'onVisibilityChange()',
    '(document:keydown.escape)': 'hintFor.set(null)',
  },
})
export class App {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly feed = viewChild.required<ElementRef<HTMLElement>>('feed');
  private readonly refreshChannels = new Subject<void>();
  private readonly refreshMessages = new Subject<void>();
  private readonly selectedId = signal<number | undefined>(undefined);
  private followLatest = true;
  private clockOffset?: number;

  readonly userId = signal(1);
  readonly showChannels = signal(false);
  readonly hintFor = signal<number | null>(null);
  readonly now = signal(Date.now());
  readonly remainingTime = remainingTime;

  readonly channels = toSignal(poll(
    toObservable(this.userId),
    id => this.load<Channel>(`/api/channels?userId=${id}`),
    this.refreshChannels,
  ));

  // Channel membership is shared. Only unread counts belong to the viewer.
  private readonly list = linkedSignal<Channel[] | null | undefined, ChannelView[]>({
    source: () => this.channels()?.data,
    computation: (list, previous) => list?.map(channelView) ?? previous?.value ?? [],
  });
  readonly current = computed(() =>
    this.list().find(channel => channel.id === this.selectedId()) ?? this.list()[0]);

  readonly messages = toSignal(poll(
    toObservable(computed(() => this.current()?.id)),
    id => this.load<Message>(`/api/channels/${id}/messages`).pipe(
      // Measure before Angular appends rows, even if a scroll event is still pending.
      tap(() => this.onScroll()),
    ),
    this.refreshMessages,
  ));

  private readonly timeline = computed(() => (this.messages()?.data ?? []).map(timedMessage));
  readonly active = computed(() => activeMessages(this.timeline(), this.now()));
  readonly rows = computed(() => this.list().map(channel => ({
    ...channel,
    count: this.channels()?.data && channel.countEnd > this.now() ? channel.unread_count : null,
    preview: this.preview(channel),
  })));

  readonly error = computed(() => this.channels()?.error ?? this.messages()?.error);
  readonly awaitingFeed = computed(() => this.current() ? !this.messages()?.data : !this.channels()?.data);
  readonly status = computed(() => {
    const error = this.error();
    if (error === 'invalid') return 'Invalid request';
    if (error) return 'Reconnecting';
    if (!this.channels()?.data || this.awaitingFeed()) return 'Connecting';
    return 'Live';
  });

  constructor() {
    const summaryDeadlines = computed(() =>
      this.list().flatMap(channel => [channel.previewEnd, channel.countEnd]));
    // Tick once a second, or sooner if a message, preview or count expires.
    effect(onCleanup => {
      const now = this.now();
      let next = now + 1000;
      for (const { end } of this.active()) next = Math.min(next, end);
      for (const end of summaryDeadlines()) {
        if (end > now) next = Math.min(next, end);
      }
      const timer = setTimeout(() => this.now.set(this.serverNow()), next - this.serverNow());
      onCleanup(() => clearTimeout(timer));
    });

    // Refresh once when one or more summaries expire, even if the request fails.
    const stale = computed(() => summaryDeadlines().some(end => end <= this.now()));
    effect(() => {
      if (stale()) this.refreshChannels.next();
    });

    const lastId = computed(() => this.active().at(-1)?.id);
    afterRenderEffect(() => {
      if (lastId() === undefined || this.showChannels() || !this.followLatest) return;
      const feed = this.feed().nativeElement;
      feed.scrollTop = feed.scrollHeight;
    });
  }

  private preview(channel: ChannelView) {
    if (channel.previewEnd > this.now()) return channel.latest;
    if (channel.id !== this.current()?.id) return null;
    return this.active().at(-1) ?? null;
  }

  private load<T>(url: string) {
    return this.http.get<T[]>(url, { observe: 'response', timeout: 8000 }).pipe(
      tap(response => this.syncClock(Number(response.headers.get('X-Server-Time')))),
      map(response => response.body ?? []),
    );
  }

  private syncClock(serverTime: number) {
    if (!Number.isFinite(serverTime) || serverTime <= 0) return;
    // A delayed response must never move the clock back and restore expired messages.
    this.clockOffset = Math.max(this.clockOffset ?? -Infinity, serverTime - Date.now());
    this.now.set(this.serverNow());
  }

  private serverNow() {
    return Date.now() + (this.clockOffset ?? 0);
  }

  onVisibilityChange() {
    if (document.hidden) return;
    this.now.set(this.serverNow());
    this.refresh();
  }

  refresh() {
    this.refreshChannels.next();
    this.refreshMessages.next();
  }

  retry() {
    if (this.channels()?.error) this.refreshChannels.next();
    if (this.messages()?.error) this.refreshMessages.next();
  }

  onScroll(feed = this.feed().nativeElement) {
    if (!feed.clientHeight) return;
    this.followLatest = feed.scrollHeight - feed.clientHeight - feed.scrollTop < 24;
  }

  onResize() {
    // Let CSS decide when both panes are visible again.
    if (this.showChannels() && this.feed().nativeElement.clientHeight) {
      this.showChannels.set(false);
    }
  }

  setMenu(open: boolean, focusTarget: HTMLButtonElement) {
    if (open === this.showChannels()) return;
    this.showChannels.set(open);
    afterNextRender(() => focusTarget.focus(), { injector: this.injector });
  }

  selectChannel(id: number, menu: HTMLButtonElement) {
    if (id !== this.current()?.id) this.followLatest = true;
    this.selectedId.set(id);
    this.setMenu(false, menu);
  }

  percentLeft(left: number, duration: number) {
    return duration > 0 ? Math.min(100, 100 * left / duration) : 100;
  }
}
