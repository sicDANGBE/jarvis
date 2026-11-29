import { useState, type KeyboardEvent } from "react";

import { useTranslation } from "../../i18n";

export interface TileOption<T extends string> {
  readonly value: T;
  readonly title: string;
  readonly description: string;
}

/** One choice among a few, each shown as a tile with a short explanation. */
export function ConfigTiles<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly TileOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}) {
  return (
    <div aria-label={label} className="config-tiles" role="radiogroup">
      {options.map((option) => (
        <button
          aria-checked={option.value === value}
          className="config-tile"
          key={option.value}
          role="radio"
          type="button"
          onClick={() => onChange(option.value)}
        >
          <span className="config-tile__title">{option.title}</span>
          <span className="config-tile__description">{option.description}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Several values as removable chips, with an input to add one (Enter or comma) and optional
 * suggestions shown as toggle chips.
 */
export function ConfigChipList({
  label,
  values,
  placeholder,
  suggestions = [],
  onChange,
}: {
  readonly label: string;
  readonly values: readonly string[];
  readonly placeholder: string;
  readonly suggestions?: readonly string[];
  readonly onChange: (values: readonly string[]) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const add = () => {
    const value = draft.trim().replace(/,$/, "");
    if (value && !values.includes(value)) onChange([...values, value]);
    setDraft("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add();
    } else if (event.key === "Backspace" && !draft && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };
  const extra = suggestions.filter((suggestion) => !values.includes(suggestion));
  return (
    <div className="config-chips">
      <div className="config-chips__field">
        {values.map((value) => (
          <span className="config-chip config-chip--selected" key={value}>
            {value}
            <button
              aria-label={t("configForm.removeItem", { value })}
              className="config-chip__remove"
              type="button"
              onClick={() => onChange(values.filter((item) => item !== value))}
            >
              ×
            </button>
          </span>
        ))}
        <input
          aria-label={label}
          className="config-chips__input"
          placeholder={placeholder}
          value={draft}
          onBlur={add}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      {extra.length > 0 ? (
        <div className="config-chips__suggestions">
          {extra.map((suggestion) => (
            <button
              className="config-chip"
              key={suggestion}
              type="button"
              onClick={() => onChange([...values, suggestion])}
            >
              + {suggestion}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A text field that reports `undefined` when emptied, so the key disappears from the file. */
export function ConfigTextField({
  label,
  value,
  placeholder,
  type = "text",
  wide = false,
  onChange,
}: {
  readonly label: string;
  readonly value: string | undefined;
  readonly placeholder?: string;
  readonly type?: "text" | "url" | "number";
  readonly wide?: boolean;
  readonly onChange: (value: string | undefined) => void;
}) {
  return (
    <input
      aria-label={label}
      className={wide ? "settings-text-input config-input--wide" : "settings-text-input"}
      inputMode={type === "number" ? "numeric" : undefined}
      placeholder={placeholder}
      spellCheck={false}
      type={type === "number" ? "text" : type}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value === "" ? undefined : event.target.value)}
    />
  );
}
