// Thin wrapper around the Web Speech API (SpeechSynthesis) tuned for reading a
// page of manga text blocks aloud, one bubble at a time, with highlight
// callbacks. No API keys, works offline, voices come from the OS/browser.

export interface SpokenBlock {
  id: string;
  text: string;
}

export interface SpeakOptions {
  rate?: number; // 0.5 .. 2
  pitch?: number;
  voice?: SpeechSynthesisVoice | null;
  /** Called when a block starts being spoken (index into the blocks array). */
  onBlockStart?: (index: number) => void;
  /** Called once the whole sequence finishes (not on stop()). */
  onDone?: () => void;
}

export function ttsSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/**
 * Voices load asynchronously in most browsers. Resolve once they're available
 * (or immediately if already loaded).
 */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (!ttsSupported()) return resolve([]);
    const existing = window.speechSynthesis.getVoices();
    if (existing.length) return resolve(existing);
    const handler = () => {
      resolve(window.speechSynthesis.getVoices());
      window.speechSynthesis.removeEventListener("voiceschanged", handler);
    };
    window.speechSynthesis.addEventListener("voiceschanged", handler);
    // Safety: some browsers never fire the event; poll briefly.
    setTimeout(() => resolve(window.speechSynthesis.getVoices()), 1000);
  });
}

export class TtsController {
  private blocks: SpokenBlock[] = [];
  private index = 0;
  private opts: SpeakOptions = {};
  private active = false;

  get isActive(): boolean {
    return this.active;
  }

  /** Begin reading a fresh sequence of blocks aloud. */
  start(blocks: SpokenBlock[], opts: SpeakOptions): void {
    this.stop();
    if (!ttsSupported() || blocks.length === 0) {
      opts.onDone?.();
      return;
    }
    this.blocks = blocks;
    this.opts = opts;
    this.index = 0;
    this.active = true;
    this.speakCurrent();
  }

  private speakCurrent(): void {
    if (!this.active) return;
    if (this.index >= this.blocks.length) {
      this.active = false;
      this.opts.onDone?.();
      return;
    }
    const block = this.blocks[this.index];
    this.opts.onBlockStart?.(this.index);

    const u = new SpeechSynthesisUtterance(block.text);
    u.rate = this.opts.rate ?? 1;
    u.pitch = this.opts.pitch ?? 1;
    if (this.opts.voice) {
      u.voice = this.opts.voice;
      u.lang = this.opts.voice.lang;
    } else {
      u.lang = "en-US";
    }
    u.onend = () => {
      if (!this.active) return;
      this.index += 1;
      this.speakCurrent();
    };
    u.onerror = (e) => {
      // "interrupted"/"canceled" happen on stop(); don't advance in that case.
      if (!this.active || e.error === "interrupted" || e.error === "canceled") {
        return;
      }
      this.index += 1;
      this.speakCurrent();
    };
    window.speechSynthesis.speak(u);
  }

  pause(): void {
    if (ttsSupported() && this.active) window.speechSynthesis.pause();
  }

  resume(): void {
    if (ttsSupported() && this.active) window.speechSynthesis.resume();
  }

  stop(): void {
    this.active = false;
    this.blocks = [];
    this.index = 0;
    if (ttsSupported()) window.speechSynthesis.cancel();
  }
}
