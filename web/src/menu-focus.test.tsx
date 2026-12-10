import { act, cleanup, render } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useFocusFirstItem } from "./menu-focus";

let addNotices: () => void = () => {};

function Bell() {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<string[]>([]);
  addNotices = () => setNotices(["Maria answered your request"]);
  useFocusFirstItem(box, open);
  return (
    <div ref={box}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(true)}>
        Notices
      </button>
      {open ? (
        <div role="menu">
          {notices.map((text) => (
            <button key={text} type="button" role="menuitem">
              {text}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

describe("a menu whose items load after it opens", () => {
  afterEach(cleanup);

  it("focuses the first item when it arrives, if focus is still on the opener", async () => {
    const view = render(<Bell />);
    const bell = view.getByText("Notices");
    bell.focus();
    act(() => bell.click());
    await act(() => new Promise((done) => requestAnimationFrame(() => done(undefined))));
    expect(document.activeElement).toBe(bell);

    act(() => addNotices());
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(view.getByText("Maria answered your request"));
  });

  it("leaves focus alone if the person moved on before the items arrived", async () => {
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    const view = render(<Bell />);
    const bell = view.getByText("Notices");
    bell.focus();
    act(() => bell.click());
    elsewhere.focus();
    act(() => addNotices());
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
});
