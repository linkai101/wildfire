/**
 * The radio, on screen: a small radio icon and the speaker, their line low in
 * the frame, and "Space Continue" once the line has had time to be read. At
 * choices, the answers in a list by a thin rule, the radio beside it, the
 * picked one on an accent tag (a number key picks it, Space sends it), and
 * the keys in the bottom-left corner.
 * The player's answer going out shows in their color. Each
 * line carries the name shown with it. The
 * icon's light says what the radio is doing, steadily (no flashing): green
 * as a line comes in, amber while an answer waits, red while one goes out.
 * Stage directions in parentheses are set in italics.
 */
import type { Line, RadioActivity, RadioView } from '../story/radio';

export interface SubtitleState {
  view: RadioView;
  /** What the radio is doing (the icon's light). */
  activity: RadioActivity;
}

/** A handheld radio, drawn small next to the speaker's name; its light (.led) takes the activity's color. */
const RADIO_ICON = `<svg class="radio" viewBox="0 0 14 24" aria-hidden="true">
  <rect x="9.2" y="0.5" width="2" height="8" rx="1" fill="currentColor"/>
  <rect x="1.5" y="6.5" width="11" height="17" rx="2.2" fill="currentColor"/>
  <rect x="3.5" y="9" width="7" height="4.2" rx="0.8" fill="#2a1d24" opacity=".55"/>
  <path d="M4 16h6M4 18h6M4 20h6" stroke="#2a1d24" stroke-width="1" stroke-linecap="round" opacity=".55"/>
  <circle class="led" cx="4.4" cy="3.6" r="2.3"/>
</svg>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Escaped text with (stage directions) in italics. */
const spoken = (s: string) => esc(s).replace(/\(([^)]*)\)/g, '<em>($1)</em>');

export class Subtitles {
  private el: HTMLDivElement;
  private body: HTMLDivElement;
  /** "Select reply", in the corner while answers show. */
  private corner: HTMLDivElement;
  private shown = '';
  /** Answers waiting (how many), or 0. */
  private choosing = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'subtitles';
    this.el.innerHTML = `<style>
      .subtitles{position:fixed;left:50%;bottom:15%;transform:translateX(-50%);z-index:16;pointer-events:none;
        width:min(760px,84vw);text-align:center;font-family:var(--font);color:#f6e7cf;letter-spacing:.02em;
        text-shadow:0 1px 6px rgba(20,14,26,.9),0 0 18px rgba(20,14,26,.55);opacity:0;transition:opacity .3s ease}
      .subtitles.on{opacity:1}
      .subtitles .who{font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#f2b46f;margin:0 0 5px;
        display:flex;align-items:center;justify-content:center;gap:8px}
      .subtitles .radio{width:14px;height:24px;margin-top:-4px;color:#cbb79a;flex:none;filter:drop-shadow(0 1px 3px rgba(20,14,26,.8))}
      .subtitles .radio .led{fill:#4a3f3a}
      .subtitles .receiving .led{fill:#7be38a}
      .subtitles .choosing .led{fill:#f2b046}
      .subtitles .sending .led{fill:#ff4d3d}
      .subtitles .who.player{color:#cfe0d8}
      .subtitles .text{font-size:20px;line-height:1.42;margin:0}
      .subtitles .text.player{color:#e4eee9}
      .subtitles em{font-style:italic;opacity:.72}
      .subtitles .reply{display:inline-flex;align-items:center;gap:14px;margin:16px 0 0;text-align:left}
      .subtitles .reply .radio{width:17px;height:29px;margin:0}
      .subtitles .reply .opts{display:flex;flex-direction:column;align-items:flex-start;gap:3px;border-left:2px solid rgba(246,231,207,.85);padding:3px 0}
      .subtitles .opt{font-size:18px;line-height:1.3;padding:3px 30px 4px 12px;opacity:.5;transition:opacity .3s ease}
      .subtitles .reply.ready .opt{opacity:.95}
      .subtitles .opt.on{background:#f2b46f;color:#2a1d24;text-shadow:none;clip-path:polygon(0 0,calc(100% - 14px) 0,100% 50%,calc(100% - 14px) 100%,0 100%)}
      .subtitles .opt.on em{opacity:.8}
      .subtitles .opt .n{font-size:11px;font-weight:700;opacity:.55;margin-right:9px;vertical-align:2px}
      .reply-hint{position:fixed;left:28px;bottom:24px;z-index:16;pointer-events:none;display:flex;align-items:center;gap:10px;
        font-family:var(--font);font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#f6e7cf;
        text-shadow:0 1px 6px rgba(20,14,26,.9);opacity:0;transition:opacity .3s ease}
      .reply-hint.on{opacity:.85}
      .reply-hint kbd{font:inherit;font-size:11px;letter-spacing:.04em;color:#2a1d24;background:#f2b46f;border-radius:2px;text-shadow:none;padding:2px 6px}
      .reply-hint .gap{width:12px}
      .subtitles kbd{font:inherit;font-size:13px;font-weight:700;color:#2a1d24;background:#f2b46f;border-radius:2px;text-shadow:none;
        display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;margin-right:9px}
      .subtitles .choice kbd{background:#cbb79a;transition:background .3s ease}
      .subtitles .choices.ready .choice kbd{background:#f2b46f}
      .subtitles .hint{font-size:13px;margin:12px 0 0;opacity:0;transition:opacity .4s ease}
      .subtitles .hint.ready{opacity:.8}
      .subtitles .hint kbd{margin:0 6px}
    </style><div></div>`;
    this.body = this.el.lastElementChild as HTMLDivElement;
    document.body.appendChild(this.el);
    this.corner = document.createElement('div');
    this.corner.className = 'reply-hint';
    document.body.appendChild(this.corner);
  }

  /** Show the radio's line or choices, or hide on null. */
  show(s: SubtitleState | null): void {
    const html = s ? this.render(s) : '';
    if (html === this.shown) return;
    // Keep the last words up while the box fades out.
    if (html) this.body.innerHTML = html;
    this.shown = html;
    this.el.classList.toggle('on', !!html);
    this.choosing = s?.view.kind === 'choices' && s.view.ready ? s.view.options.length : 0;
    this.renderCorner();
  }

  private renderCorner(): void {
    const html = this.choosing
      ? `${this.choosing > 1 ? `<kbd>1</kbd>–<kbd>${this.choosing}</kbd><span>Choose</span><span class="gap"></span>` : ''}<kbd>Space</kbd><span>Send reply</span>`
      : '';
    if (html && this.corner.innerHTML !== html) this.corner.innerHTML = html;
    this.corner.classList.toggle('on', !!html);
  }

  private render({ view, activity }: SubtitleState): string {
    // The player's own answer, going out, is set in their color.
    const line = (l: Line | null, sent = false) =>
      l
        ? `<p class="who ${sent ? 'player' : ''} ${activity}">${RADIO_ICON}<span>${esc(l.who)}</span></p>` +
          `<p class="text ${sent ? 'player' : ''}">${spoken(l.text)}</p>`
        : '';
    const ready = view.ready ? 'ready' : '';
    if (view.kind === 'line') {
      if (view.auto) return line(view.line, true);
      return `${line(view.line)}<p class="hint ${ready}"><kbd>Space</kbd>Continue</p>`;
    }
    // A lone answer has no number: Space sends it.
    const lone = view.options.length === 1;
    const options = view.options.map((o, i) => `<span class="opt ${i === view.highlight ? 'on' : ''}">${lone ? '' : `<span class="n">${i + 1}</span>`}${spoken(o)}</span>`).join('');
    return `${line(view.line)}<div class="reply ${ready}"><span class="${activity}">${RADIO_ICON}</span><div class="opts">${options}</div></div>`;
  }

  dispose(): void {
    this.el.remove();
    this.corner.remove();
  }
}
