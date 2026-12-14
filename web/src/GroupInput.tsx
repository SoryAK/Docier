import { useId, useState } from "react";
import { CAREER_GROUP_MAX, careerGroupKey } from "@core/career-groups";
import "./group-input.css";

/**
 * A role's Group: a plain field that offers the groups already in use, and takes a new one as typed.
 * Arrow keys move through the offered groups, Enter takes one, Escape closes the list.
 * In a settings row, whose title already says Group, `inRow` hides the label and the note.
 */
export function GroupInput({
  value,
  groups,
  onChange,
  inRow = false,
  name,
}: {
  value: string;
  groups: string[];
  onChange: (value: string) => void;
  inRow?: boolean;
  /** For a plain form read with FormData. */
  name?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = careerGroupKey(value);
  const offered = open
    ? groups.filter((group) => {
        const key = careerGroupKey(group);
        return key.startsWith(typed) && key !== typed;
      })
    : [];
  const shown = offered.length > 0;
  const activeIndex = active < offered.length ? active : -1;
  const optionId = (index: number) => `${id}-option-${index}`;

  const choose = (group: string) => {
    onChange(group);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className={inRow ? "group-input is-in-row" : "group-input"}>
      <label htmlFor={id} className={inRow ? "group-input-hidden" : undefined}>
        Group
      </label>
      <div className="group-input-field">
        <input
          id={id}
          name={name}
          value={value}
          maxLength={CAREER_GROUP_MAX}
          autoComplete="off"
          role="combobox"
          aria-expanded={shown}
          aria-controls={shown ? `${id}-list` : undefined}
          aria-activedescendant={shown && activeIndex >= 0 ? optionId(activeIndex) : undefined}
          aria-autocomplete="list"
          aria-describedby={inRow ? undefined : `${id}-note`}
          placeholder="e.g. Technical"
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
          onChange={(event) => {
            setOpen(true);
            setActive(-1);
            onChange(event.target.value);
          }}
          onKeyDown={(event) => {
            // An input method's keys (choosing a character, confirming it) are its own.
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (!open) {
                setOpen(true);
                event.preventDefault();
                return;
              }
              if (!shown) return;
              event.preventDefault();
              const down = event.key === "ArrowDown";
              setActive((current) =>
                current < 0 ? (down ? 0 : offered.length - 1) : (current + (down ? 1 : -1) + offered.length) % offered.length,
              );
            } else if (event.key === "Enter" && shown && activeIndex >= 0) {
              // Takes the highlighted group instead of submitting the form.
              event.preventDefault();
              choose(offered[activeIndex]!);
            } else if (event.key === "Escape" && shown) {
              // Closes the list, not the dialog around it.
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              setActive(-1);
            }
          }}
        />
        {shown ? (
          <ul id={`${id}-list`} className="group-input-list" role="listbox" aria-label="Groups you use">
            {offered.map((group, index) => (
              <li
                key={group}
                id={optionId(index)}
                role="option"
                aria-selected={index === activeIndex}
                className={index === activeIndex ? "is-active" : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(group)}
              >
                {group}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {inRow ? null : (
        <p id={`${id}-note`} className="group-input-note">
          An optional name that gathers related roles, such as Technical or Care.
        </p>
      )}
    </div>
  );
}
