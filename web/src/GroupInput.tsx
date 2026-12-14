import { useId, useState } from "react";
import { CAREER_GROUP_MAX, careerGroupKey } from "@core/career-groups";
import "./group-input.css";

/**
 * A role's Group: a plain field that offers the groups already in use, and takes a new one as typed.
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
  const typed = careerGroupKey(value);
  const offered = open
    ? groups.filter((group) => {
        const key = careerGroupKey(group);
        return key.startsWith(typed) && key !== typed;
      })
    : [];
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
          aria-expanded={offered.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-describedby={inRow ? undefined : `${id}-note`}
          placeholder="e.g. Technical"
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(event) => {
            setOpen(true);
            onChange(event.target.value);
          }}
        />
        {offered.length > 0 ? (
          <ul id={`${id}-list`} className="group-input-list" role="listbox" aria-label="Groups you use">
            {offered.map((group) => (
              <li key={group} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onChange(group);
                    setOpen(false);
                  }}
                >
                  {group}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {inRow ? null : (
        <p id={`${id}-note`} className="group-input-note">
          Roles in the same group share a lane on Home.
        </p>
      )}
    </div>
  );
}
