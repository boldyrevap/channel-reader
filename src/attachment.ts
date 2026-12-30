import { Component, input, output, signal } from '@angular/core';

@Component({
  selector: 'app-attachment',
  template: `
    @if (!failed()) {
      <img
        [src]="'/api/messages/' + messageId() + '/image'"
        loading="lazy"
        alt="Shared image"
        (load)="loaded.emit()"
        (error)="failed.set(true)"
      >
    } @else {
      <button class="fallback" title="Retry image" aria-label="Image unavailable. Retry image" (click)="failed.set(false)">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M3 11a9 9 0 1 1 2 7M3 5v6h6" />
        </svg>
        Image unavailable
      </button>
    }
  `,
})
export class Attachment {
  readonly messageId = input.required<number>();
  readonly loaded = output<void>();
  readonly failed = signal(false);
}
