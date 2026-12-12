// 「關於與授權」：資料來源、地圖出處、免責聲明與軟體授權，全站只有這一個入口。
import { ChangeDetectionStrategy, Component, ElementRef, signal, viewChild } from '@angular/core';
import { version } from '../../package.json';
import { MatButton } from '@angular/material/button';

interface AboutPart {
  text: string;
  href?: string;
}

interface AboutContent {
  intro: string;
  sections: { title: string; items: AboutPart[][] }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isAboutContent(value: unknown): value is AboutContent {
  return isRecord(value) && typeof value['intro'] === 'string'
    && Array.isArray(value['sections']) && value['sections'].length > 0
    && value['sections'].every(section => isRecord(section) && typeof section['title'] === 'string'
      && Array.isArray(section['items']) && section['items'].every(item => Array.isArray(item)
        && item.every(part => isRecord(part) && typeof part['text'] === 'string'
          && (part['href'] === undefined || (typeof part['href'] === 'string' && part['href'].startsWith('https://'))))));
}

@Component({
  selector: 'app-about',
  imports: [MatButton],
  template: `
    <dialog #dialog aria-labelledby="about-title" (click)="backdrop($event)">
      <header>
        <div>
          <h2 id="about-title">關於 ExitPulse</h2>
          <p class="version">版本 {{ version }}</p>
        </div>
        <button type="button" class="close" aria-label="關閉" (click)="close()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </header>
      <div class="body">
        @if (content(); as about) {
          <p class="lead">{{ about.intro }}</p>
          @for (section of about.sections; track $index) {
            <section>
              <h3>{{ section.title }}</h3>
              <ul>
                @for (item of section.items; track $index) {
                  <li>
                    @for (part of item; track $index) {
                      @if (part.href) {<a [href]="part.href" target="_blank" rel="noopener">{{ part.text }}</a>}
                      @else {<ng-container>{{ part.text }}</ng-container>}
                    }
                  </li>
                }
              </ul>
            </section>
          }
        } @else if (loadFailed()) {
          <p class="lead" role="alert">暫時無法載入資料來源與授權。</p>
          <button mat-stroked-button type="button" class="retry" (click)="loadContent()">重試</button>
        } @else {
          <p class="lead" role="status">正在載入資料來源與授權。</p>
        }
      </div>
    </dialog>
  `,
  styleUrl: './about.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class About {
  protected readonly version = version;
  protected readonly content = signal<AboutContent | null>(null);
  protected readonly loadFailed = signal(false);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private requestId = 0;

  open() {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) return;
    dialog.showModal();
    void this.loadContent();
  }

  protected async loadContent() {
    const requestId = ++this.requestId;
    this.content.set(null);
    this.loadFailed.set(false);
    try {
      const response = await fetch('/about.json', { cache: 'no-cache', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await response.json();
      if (!isAboutContent(payload)) throw new Error('Invalid About content');
      if (requestId === this.requestId) this.content.set(payload);
    } catch {
      if (requestId === this.requestId) this.loadFailed.set(true);
    }
  }

  close() { this.dialog().nativeElement.close(); }
  /** 點到對話框以外的遮罩就關閉 */
  backdrop(event: MouseEvent) { if (event.target === this.dialog().nativeElement) this.close(); }
}
