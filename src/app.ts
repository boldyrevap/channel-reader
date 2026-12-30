import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Subject } from 'rxjs';
import { Attachment } from './attachment';
import { type Channel, type Message, isActive, remainingTime } from './messages';
import { poll } from './poll';

@Component({
  selector: 'app-root',
  imports: [DatePipe, Attachment],
  templateUrl: './app.html',
  host: {
    '(window:online)': 'refresh.next()',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class App {
  private readonly http = inject(HttpClient);
  readonly userId = signal(1);
  readonly selectedId = signal<number | undefined>(undefined);
  readonly showChannels = signal(false);
  readonly refresh = new Subject<void>();

  readonly channels = toSignal(poll(
    toObservable(this.userId),
    id => this.http.get<Channel[]>(`/api/channels?userId=${id}`, { timeout: 8000 }),
    this.refresh,
  ));
  readonly current = computed(() => {
    const list = this.channels()?.data;
    return list?.find(channel => channel.id === this.selectedId()) ?? list?.[0];
  });
  readonly messages = toSignal(poll(
    toObservable(computed(() => this.current()?.id)),
    id => this.http.get<Message[]>(`/api/channels/${id}/messages`, { timeout: 8000 }),
    this.refresh,
  ));
  readonly failed = computed(() => this.channels()?.failed || this.messages()?.failed);
  readonly status = computed(() => {
    if (this.failed()) return 'Reconnecting';
    if (!this.channels()?.data || (this.current() && !this.messages()?.data)) return 'Connecting';
    return 'Live';
  });
  readonly now = signal(Date.now());
  readonly active = computed(() => (this.messages()?.data ?? [])
    .filter(message => message.channel_id === this.current()?.id && isActive(message, this.now())));

  private readonly deadlines = computed(() => {
    const dates = (this.messages()?.data ?? []).map(message => message.expires_at);
    for (const channel of this.channels()?.data ?? []) {
      if (channel.latest) dates.push(channel.latest.expires_at);
      if (channel.next_unread_expiry) dates.push(channel.next_unread_expiry);
    }
    return dates.map(Date.parse);
  });

  constructor() {
    effect(onCleanup => {
      // Refresh countdowns once a second, or sooner if a deadline comes first.
      const now = this.now();
      let next = now + 1000;
      for (const deadline of this.deadlines()) {
        if (deadline > now && deadline < next) next = deadline;
      }
      const timer = setTimeout(() => this.now.set(Date.now()), next - Date.now());
      onCleanup(() => clearTimeout(timer));
    });
  }

  onVisibilityChange() {
    if (document.hidden) return;
    this.now.set(Date.now());
    this.refresh.next();
  }

  icon(name: string): string {
    return ['Announcements', 'Design', 'Support', 'Random'].includes(name) ? name : 'hash';
  }

  preview(channel: Channel): Message | null {
    if (!channel.latest || isActive(channel.latest, this.now())) return channel.latest;
    return channel.id === this.current()?.id ? this.active().at(-1) ?? null : null;
  }

  unread(channel: Channel): number | null {
    if (channel.next_unread_expiry && Date.parse(channel.next_unread_expiry) <= this.now()) {
      return null;
    }
    return channel.unread_count;
  }

  percentLeft(message: Message): number {
    const duration = Date.parse(message.expires_at) - Date.parse(message.created_at);
    return duration > 0 ? Math.min(100, 100 * this.timeLeft(message) / duration) : 100;
  }

  timeLeft(message: Message): number {
    return Date.parse(message.expires_at) - this.now();
  }

  readonly remainingTime = remainingTime;
}
