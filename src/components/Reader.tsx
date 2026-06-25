import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chapter, Series } from "../types";
import { PageView } from "./PageView";
import {
  TtsController,
  loadVoices,
  ttsSupported,
  type SpokenBlock,
} from "../tts";

type FitMode = "height" | "width";

interface ReaderProps {
  series: Series;
  chapter: Chapter;
  onExit: () => void;
}

const RATE_KEY = "mr.rate";
const VOICE_KEY = "mr.voiceURI";

export function Reader({ series, chapter, onExit }: ReaderProps) {
  const enPages = chapter.en;
  const jpPages = chapter.jp ?? [];

  const [enIndex, setEnIndex] = useState(0);
  const [jpIndex, setJpIndex] = useState(0);
  const [showJp, setShowJp] = useState(jpPages.length > 0);
  const [fit, setFit] = useState<FitMode>("height");

  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [activeBlock, setActiveBlock] = useState(-1);

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceURI, setVoiceURI] = useState<string>(
    () => localStorage.getItem(VOICE_KEY) ?? "",
  );
  const [rate, setRate] = useState<number>(() =>
    Number(localStorage.getItem(RATE_KEY) ?? "1"),
  );
  const [autoAdvance, setAutoAdvance] = useState(true);

  const tts = useRef(new TtsController());

  // Keep mutable settings in refs so TtsController callbacks read fresh values.
  const rateRef = useRef(rate);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const autoAdvanceRef = useRef(autoAdvance);
  const enIndexRef = useRef(enIndex);
  rateRef.current = rate;
  autoAdvanceRef.current = autoAdvance;
  enIndexRef.current = enIndex;

  const enVoices = useMemo(
    () => voices.filter((v) => v.lang.toLowerCase().startsWith("en")),
    [voices],
  );

  useEffect(() => {
    loadVoices().then(setVoices);
  }, []);

  // Resolve the selected voice object; default to the first English voice.
  useEffect(() => {
    const pick =
      voices.find((v) => v.voiceURI === voiceURI) ?? enVoices[0] ?? null;
    voiceRef.current = pick;
  }, [voices, enVoices, voiceURI]);

  useEffect(() => localStorage.setItem(RATE_KEY, String(rate)), [rate]);
  useEffect(() => {
    if (voiceURI) localStorage.setItem(VOICE_KEY, voiceURI);
  }, [voiceURI]);

  const blocksFor = useCallback(
    (pageIndex: number): SpokenBlock[] => {
      const page = enPages[pageIndex];
      if (!page) return [];
      return [...page.blocks]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((b) => ({ id: b.id, text: b.text }));
    },
    [enPages],
  );

  // Play a page's blocks aloud, starting at `fromBlock`. Chains to the next
  // page when finished if auto-advance is on.
  const playPage = useCallback(
    (pageIndex: number, fromBlock = 0) => {
      setEnIndex(pageIndex);
      const blocks = blocksFor(pageIndex).slice(fromBlock);
      setPlaying(true);
      setPaused(false);
      tts.current.start(blocks, {
        rate: rateRef.current,
        voice: voiceRef.current,
        onBlockStart: (i) => setActiveBlock(fromBlock + i),
        onDone: () => {
          setActiveBlock(-1);
          const next = enIndexRef.current + 1;
          if (autoAdvanceRef.current && next < enPages.length) {
            playPage(next);
          } else {
            setPlaying(false);
          }
        },
      });
    },
    [blocksFor, enPages.length],
  );

  const stop = useCallback(() => {
    tts.current.stop();
    setPlaying(false);
    setPaused(false);
    setActiveBlock(-1);
  }, []);

  const togglePlay = useCallback(() => {
    if (!playing) {
      playPage(enIndex);
    } else if (paused) {
      tts.current.resume();
      setPaused(false);
    } else {
      tts.current.pause();
      setPaused(true);
    }
  }, [playing, paused, enIndex, playPage]);

  const go = useCallback(
    (delta: number) => {
      stop();
      setEnIndex((i) => Math.min(Math.max(i + delta, 0), enPages.length - 1));
      if (jpPages.length) {
        setJpIndex((i) => Math.min(Math.max(i + delta, 0), jpPages.length - 1));
      }
    },
    [stop, enPages.length, jpPages.length],
  );

  // Stop speech when leaving the chapter / unmounting.
  useEffect(() => () => tts.current.stop(), []);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "Escape") onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, togglePlay, onExit]);

  const enPage = enPages[enIndex];
  const jpPage = showJp ? jpPages[jpIndex] : undefined;

  return (
    <div className="reader">
      <div className="toolbar">
        <button className="btn" onClick={onExit} title="Back (Esc)">
          ← Library
        </button>
        <span className="toolbar__title">
          {series.title} · Ch.{chapter.number}
        </span>

        <div className="toolbar__spacer" />

        {!ttsSupported() && (
          <span className="warn">Speech not supported in this browser</span>
        )}

        <button
          className="btn btn--primary"
          onClick={togglePlay}
          disabled={!ttsSupported()}
        >
          {!playing ? "▶ Read aloud" : paused ? "▶ Resume" : "⏸ Pause"}
        </button>
        <button className="btn" onClick={stop} disabled={!playing}>
          ⏹ Stop
        </button>

        <label className="ctl">
          Speed
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
          />
          <span className="ctl__val">{rate.toFixed(1)}×</span>
        </label>

        <label className="ctl">
          Voice
          <select
            value={voiceRef.current?.voiceURI ?? ""}
            onChange={(e) => setVoiceURI(e.target.value)}
          >
            {enVoices.length === 0 && <option>System default</option>}
            {enVoices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </label>

        <label className="ctl ctl--check">
          <input
            type="checkbox"
            checked={autoAdvance}
            onChange={(e) => setAutoAdvance(e.target.checked)}
          />
          Auto-advance
        </label>

        {jpPages.length > 0 && (
          <label className="ctl ctl--check">
            <input
              type="checkbox"
              checked={showJp}
              onChange={(e) => setShowJp(e.target.checked)}
            />
            日本語
          </label>
        )}

        <button
          className="btn"
          onClick={() => setFit((f) => (f === "height" ? "width" : "height"))}
          title="Toggle fit"
        >
          {fit === "height" ? "↔ Fit width" : "↕ Fit height"}
        </button>
      </div>

      <div className={`stage stage--fit-${fit}`}>
        <button
          className="nav-zone nav-zone--left"
          onClick={() => go(-1)}
          aria-label="Previous page"
        />
        <div className="pages">
          {enPage && (
            <PageView
              page={enPage}
              fit={fit}
              activeBlockOrder={playing ? activeBlock : -1}
              onBlockClick={(orderIndex) => playPage(enIndex, orderIndex)}
              label="EN"
            />
          )}
          {jpPage && <PageView page={jpPage} fit={fit} label="JP" />}
        </div>
        <button
          className="nav-zone nav-zone--right"
          onClick={() => go(1)}
          aria-label="Next page"
        />
      </div>

      <div className="statusbar">
        <span>
          EN {enIndex + 1}/{enPages.length}
        </span>
        {showJp && jpPages.length > 0 && (
          <span>
            JP {jpIndex + 1}/{jpPages.length}
          </span>
        )}
        <span className="muted">← → pages · space play/pause · Esc back</span>
      </div>
    </div>
  );
}
