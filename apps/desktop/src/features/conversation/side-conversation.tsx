import { useEffect, useRef, useState, type FormEvent } from "react";

import type { SideConversationView } from "../../../contracts/side-conversation";
import { useTranslation } from "../../i18n";
import { MessageMarkdown } from "./message-markdown";

const OPEN_EVENT = "jarvis:open-side-conversation";

/** Opens a side conversation on a passage of the main conversation (issue #21). */
export function openSideConversation(excerpt: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_EVENT, { detail: excerpt }));
}

/** Puts text into the main conversation's composer, for the user to review and send. */
function insertIntoComposer(text: string): boolean {
  const composer = document.querySelector<HTMLTextAreaElement>('[data-testid="composer"]');
  if (!composer) return false;
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  const current = composer.value.trim();
  setValue?.call(composer, current ? `${current}\n\n${text}` : text);
  composer.dispatchEvent(new Event("input", { bubbles: true }));
  composer.focus();
  return true;
}

function shorten(text: string, max = 80): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/**
 * The side conversation panel (decision D11): a question on a selected passage, answered by a
 * session without tools, beside the main conversation, which it never changes. "Bring back"
 * puts an explicit message into the main composer. A side conversation cannot open another.
 */
export function SideConversationHost() {
  const { t } = useTranslation();
  const [excerpt, setExcerpt] = useState<string | undefined>();
  const [view, setView] = useState<SideConversationView | undefined>();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const input = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const next = (event as CustomEvent<string>).detail;
      setExcerpt(next);
      setView(undefined);
      setQuestion("");
      setError(undefined);
      window.setTimeout(() => input.current?.focus(), 0);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  const close = () => {
    if (view) window.piApp?.closeSideConversation(view.id).catch(() => undefined);
    setExcerpt(undefined);
    setView(undefined);
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy || excerpt === undefined) return;
    setBusy(true);
    setError(undefined);
    setQuestion("");
    try {
      const next = view
        ? await window.piApp?.askSideConversation(view.id, text)
        : await window.piApp?.startSideConversation(excerpt, text);
      if (next) {
        setView(next);
        setError(next.error);
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
          : String(reason),
      );
    } finally {
      setBusy(false);
    }
  };

  const bringBack = () => {
    if (!view || excerpt === undefined) return;
    const exchanges = view.messages
      .map((message) =>
        message.role === "user"
          ? `${t("side.question")} ${message.text}`
          : `${t("side.answer")} ${message.text}`,
      )
      .join("\n\n");
    if (
      insertIntoComposer(
        `${t("side.bringBackHeader", { excerpt: shorten(excerpt) })}\n\n${exchanges}`,
      )
    ) {
      close();
    }
  };

  if (excerpt === undefined) return null;
  const hasAnswer = view?.messages.some((message) => message.role === "assistant") ?? false;
  return (
    <aside
      aria-label={t("side.title")}
      className="side-conversation"
      data-testid="side-conversation"
    >
      <header className="side-conversation__head">
        <h2>{t("side.title")}</h2>
        <button aria-label={t("side.close")} className="icon-button" type="button" onClick={close}>
          ×
        </button>
      </header>
      <blockquote className="side-conversation__excerpt">{shorten(excerpt, 400)}</blockquote>
      <p className="side-conversation__note">{t("side.note")}</p>
      <div className="side-conversation__messages">
        {view?.messages.map((message, index) => (
          <div
            className={`side-conversation__message side-conversation__message--${message.role}`}
            key={index}
          >
            {message.role === "assistant" ? <MessageMarkdown text={message.text} /> : message.text}
          </div>
        ))}
        {busy ? (
          <div className="side-conversation__pending" role="status">
            {t("side.pending")}
          </div>
        ) : null}
        {error ? (
          <div className="side-conversation__error" role="alert">
            {error}
          </div>
        ) : null}
      </div>
      <form
        className="side-conversation__form"
        onSubmit={(event) => {
          send(event).catch(console.error);
        }}
      >
        <textarea
          ref={input}
          aria-label={t("side.input")}
          className="side-conversation__input"
          placeholder={t("side.placeholder")}
          rows={2}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="side-conversation__actions">
          <button
            className="button button--secondary"
            disabled={!hasAnswer || busy}
            type="button"
            onClick={bringBack}
          >
            {t("side.bringBack")}
          </button>
          <button
            className="button button--primary"
            disabled={!question.trim() || busy}
            type="submit"
          >
            {t("side.send")}
          </button>
        </div>
      </form>
    </aside>
  );
}
