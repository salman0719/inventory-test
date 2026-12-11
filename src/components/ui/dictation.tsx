"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

/**
 * Dictation for a field, opt-in per field.
 *
 * TypeScript's DOM lib does not declare the Web Speech API, so the handful of
 * members this file uses are written here rather than pulled in as a dependency.
 * `webkitSpeechRecognition` is the prefixed name Chrome still exposes.
 */
type SpeechRecognitionResult = {
  isFinal: boolean;
  [index: number]: { transcript: string };
  length: number;
};

type SpeechRecognitionEvent = {
  /** The first result that changed in this event. */
  resultIndex: number;
  results: SpeechRecognitionResult[];
};

type SpeechRecognitionErrorEvent = { error: string };

type SpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionConstructor = new () => SpeechRecognition;

function recognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** One sentence per refusal the browser can report, in the operator's words. */
const SPEECH_ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access was blocked. Allow it in the browser.",
  "service-not-allowed": "The browser will not dictate on this page.",
  "audio-capture": "No microphone was found.",
  network: "Dictation needs a connection to the browser's speech service.",
  "no-speech": "Nothing was heard. Try again.",
  "language-not-supported": "This page's language is not supported here.",
};

type DictationField = HTMLInputElement | HTMLTextAreaElement;

/**
 * The field the button belongs to.
 *
 * The button and its field share the nearest `data-dictation-root` element, and
 * that root holds exactly one control, so no id crosses the client boundary, and
 * the button can live either inside the field or in the field's label row. Every
 * root a screen has was written by this app; `closest` searches ancestors only,
 * never another field's wrapper.
 */
function findField(button: HTMLButtonElement | null): DictationField | null {
  const input = button
    ?.closest("[data-dictation-root]")
    ?.querySelector("input, textarea");
  return input instanceof HTMLInputElement ||
    input instanceof HTMLTextAreaElement
    ? input
    : null;
}

/**
 * Write the spoken words into the field at the caret.
 *
 * The value is set through the prototype's own setter and then announced with an
 * `input` event, which is what React listens for: a controlled field (one that
 * holds its text in state) receives a normal `onChange`, and an uncontrolled one
 * updates as if it had been typed into. Assigning `field.value` directly would be
 * swallowed by React's value tracker and the state would never see it.
 */
function insertTranscript(field: DictationField, transcript: string): void {
  const spoken = transcript.trim();
  if (spoken === "") return;

  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  const before = field.value.slice(0, start);
  const after = field.value.slice(end);
  const spaced = before === "" || /\s$/.test(before) ? before : `${before} `;
  const joined = `${spaced}${spoken}`;
  const kept = field.maxLength >= 0 ? joined.slice(0, field.maxLength) : joined;
  // A field at its character limit keeps the speech and drops what followed the
  // caret; anything else moves that text to the right of what was just said.
  const next = kept.length === joined.length ? `${kept}${after}` : kept;

  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!setter) return;

  setter.call(field, next);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.focus();
  field.setSelectionRange(kept.length, kept.length);
}

type DictationValue = {
  listening: boolean;
  message: string | null;
  disabled: boolean;
  start(button: HTMLButtonElement): void;
  stop(): void;
};

const DictationContext = createContext<DictationValue | null>(null);

/**
 * The state one field's dictation holds: whether it listens, and the sentence that
 * says so or says why it cannot. It renders no element of its own, so the caller
 * decides where the button and the sentence go.
 */
export function DictationProvider({
  disabled = false,
  children,
}: {
  disabled?: boolean;
  children: ReactNode;
}) {
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      recognition?.abort();
    };
  }, []);

  function stop(): void {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognition?.stop();
    setListening(false);
  }

  function start(button: HTMLButtonElement): void {
    const Constructor = recognitionConstructor();
    if (!Constructor) {
      setMessage("This browser cannot dictate. Type the answer instead.");
      return;
    }

    const field = findField(button);
    if (!field || field.disabled || field.readOnly) {
      setMessage("This field cannot take dictation.");
      return;
    }

    setMessage(null);
    const recognition = new Constructor();
    recognition.lang = document.documentElement.lang || navigator.language;
    // `continuous` keeps one session running for a whole sentence; interim results
    // are requested only so the browser reports quickly, and only final words are
    // written into the field.
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      const target = findField(button);
      if (!target) return;
      for (
        let index = event.resultIndex;
        index < event.results.length;
        index++
      ) {
        const result = event.results[index];
        if (result.isFinal) insertTranscript(target, result[0].transcript);
      }
    };

    recognition.onerror = (event) => {
      // `aborted` is what our own stop or unmount reports; it is not a failure.
      if (event.error === "aborted") return;
      setMessage(
        SPEECH_ERRORS[event.error] ??
          "Dictation stopped. Type the answer instead.",
      );
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setListening(false);
    };

    try {
      recognition.start();
    } catch {
      setMessage("Dictation could not start. Type the answer instead.");
      return;
    }

    recognitionRef.current = recognition;
    setListening(true);
  }

  return (
    <DictationContext.Provider
      value={{ listening, message, disabled, start, stop }}
    >
      {children}
    </DictationContext.Provider>
  );
}

/**
 * The microphone. While it listens the same button shows a stop mark, in the
 * microphone's place and size.
 *
 * `className` carries the placement: the field component pins it inside a
 * single-line box, and a `Field` puts it in the label row, where it needs no room
 * in the box at all.
 */
export function DictationButton({ className }: { className?: string }) {
  const dictation = useContext(DictationContext);
  if (!dictation) return null;

  const { listening, disabled, start, stop } = dictation;

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? "Stop dictation" : "Start dictation"}
      title={listening ? "Stop dictation" : "Dictate"}
      onClick={(event) => (listening ? stop() : start(event.currentTarget))}
      className={[
        "dictation-button inline-flex shrink-0 items-center justify-center rounded-full",
        className,
        // While it listens the glyph takes the accent colour and becomes a stop
        // mark, in the microphone's own place and size.
        listening
          ? "text-accent"
          : "text-ink-muted hover:bg-panel hover:text-accent",
        disabled ? "opacity-50" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {listening ? <StopIcon /> : <MicIcon />}
    </button>
  );
}

/**
 * The sentence under a field: what it is doing, or why it could not. It is a
 * sibling of the field rather than part of the button, so a message never moves
 * the button.
 */
export function DictationMessage() {
  const dictation = useContext(DictationContext);
  if (!dictation || (!dictation.listening && !dictation.message)) return null;

  return (
    <span
      role={dictation.listening ? "status" : "alert"}
      aria-live="polite"
      className={`mt-1 block text-[11px] ${
        dictation.message ? "text-danger" : "text-ink-muted"
      }`}
    >
      {dictation.message ?? "Listening. Speak, then press the stop button."}
    </span>
  );
}

/**
 * A stop mark. It takes the microphone's place and size while dictation is on, so
 * the same spot both says what the button is doing and stops it. The square fills
 * most of the glyph box because a small filled shape reads as a dot next to the
 * microphone's outline.
 */
function StopIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden>
      <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" />
    </svg>
  );
}

/**
 * A microphone. Drawn here rather than imported because it is the only glyph the
 * field family needs, and it inherits the button's colour.
 */
function MicIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" />
    </svg>
  );
}
