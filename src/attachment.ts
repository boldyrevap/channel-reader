import { Component, input, linkedSignal } from '@angular/core';
import { imageSource } from './messages';

@Component({
  selector: 'app-attachment',
  template: `
    @if (source(); as url) {
      <img [src]="url" alt="Shared image" (error)="source.set(null)">
    } @else {
      <span class="fallback">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M3 3l18 18M8 3h10a3 3 0 0 1 3 3v10M3 8v10a3 3 0 0 0 3 3h10M4 17l5-5 3 3"/>
        </svg>
        Image unavailable
      </span>
    }
  `,
})
export class Attachment {
  readonly content = input.required<string>();
  readonly source = linkedSignal(() => imageSource(this.content()));
}
