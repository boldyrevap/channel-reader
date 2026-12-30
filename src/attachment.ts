import { Component, input, signal } from '@angular/core';

@Component({
  selector: 'app-attachment',
  template: `
    @defer (on viewport({scrollMargin: '240px 0px'})) {
      @if (failed()) {
        <button class="fallback" title="Retry image" aria-label="Image unavailable. Retry image" (click)="failed.set(false)">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M3 11a9 9 0 1 1 2 7M3 5v6h6" />
          </svg>
          Image unavailable
        </button>
      } @else {
        <img [src]="'/api/messages/' + messageId() + '/image'" alt="Shared image" (error)="failed.set(true)">
      }
    } @placeholder {
      <span aria-hidden="true"></span>
    }
  `,
})
export class Attachment {
  readonly messageId = input.required<number>();
  readonly failed = signal(false);
}
