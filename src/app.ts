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
  private followLatest = true;
  private readonly refreshChannels = new Subject<void>();
  private readonly refreshMessages = new Subject<void>();
  private clockOffset?: number;
  readonly now = signal(Date.now());
  readonly userId = signal(1);
  readonly selectedId = signal<number | undefined>(undefined);
  readonly showChannels = signal(false);
  readonly hintFor = signal<number | null>(null);

  private load<T>(url: string) {
    return this.http.get<T[]>(url, { observe: 'response', timeout: 8000 }).pipe(
      map(response => {
        const serverTime = Number(response.headers.get('X-Server-Time'));
        // The fastest response gives the closest lower bound on server time.
        // A slower, older response must never bring expired messages back.
        if (serverTime > 0) {
          const received = Date.now();
          this.clockOffset = Math.max(this.clockOffset ?? -Infinity, serverTime - received);
          this.now.set(received + this.clockOffset);
        }
        return response.body ?? [];
      }),
    );
  }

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
      tap(() => this.onScroll(this.feed().nativeElement)),
    ),
    this.refreshMessages,
  ));
  readonly error = computed(() => this.channels()?.error ?? this.messages()?.error);
  readonly awaitingFeed = computed(() => this.current() ? !this.messages()?.data : !this.channels()?.data);
  readonly status = computed(() => {
    if (this.error() === 'invalid') return 'Invalid request';
    if (this.error()) return 'Reconnecting';
    if (!this.channels()?.data || this.awaitingFeed()) return 'Connecting';
    return 'Live';
  });

  private readonly timeline = computed(() => (this.messages()?.data ?? []).map(timedMessage));
  readonly active = computed(() => activeMessages(this.timeline(), this.now()));
  readonly rows = computed(() => this.list().map(channel => ({
    ...channel,
    count: this.channels()?.data && channel.countEnd > this.now() ? channel.unread_count : null,
    preview: channel.previewEnd > this.now() ? channel.latest : this.previousPreview(channel.id),
  })));
  private readonly deadlines = computed(() => [
    ...this.timeline().map(message => message.end),
    ...this.list().flatMap(channel => [channel.previewEnd, channel.countEnd]),
  ]);
  private readonly stale = computed(() => this.list().some(channel =>
    channel.previewEnd <= this.now() || channel.countEnd <= this.now()));

  private readonly lastId = computed(() => this.active().at(-1)?.id);

  constructor() {
    effect(onCleanup => {
      const now = this.now();
      let next = now + 1000;
      for (const deadline of this.deadlines()) {
        if (deadline > now && deadline < next) next = deadline;
      }
      const offset = this.clockOffset ?? 0;
      const timer = setTimeout(() => this.now.set(Date.now() + offset), next - Date.now() - offset);
      onCleanup(() => clearTimeout(timer));
    });

    // A transition to stale triggers one refresh even if several deadlines coincide.
    effect(() => {
      if (this.stale()) this.refreshChannels.next();
    });

    afterRenderEffect(() => {
      if (this.lastId() !== undefined) this.scrollToLatest();
    });
  }

  scrollToLatest() {
    if (this.showChannels() || !this.followLatest) return;
    const feed = this.feed().nativeElement;
    feed.scrollTop = feed.scrollHeight;
  }

  onScroll(feed: HTMLElement) {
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

  refresh() {
    this.refreshChannels.next();
    this.refreshMessages.next();
  }

  retry() {
    if (this.channels()?.error) this.refreshChannels.next();
    if (this.messages()?.error) this.refreshMessages.next();
  }

  onVisibilityChange() {
    if (document.hidden) return;
    this.now.set(Date.now() + (this.clockOffset ?? 0));
    this.refresh();
  }

  private previousPreview(channelId: number) {
    return channelId === this.current()?.id ? this.active().at(-1) ?? null : null;
  }

  percentLeft(left: number, duration: number) {
    return duration > 0 ? Math.min(100, 100 * left / duration) : 100;
  }

  readonly remainingTime = remainingTime;
}
