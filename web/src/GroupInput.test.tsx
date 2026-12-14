import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { GroupInput } from "./GroupInput";

afterEach(cleanup);

function Harness({ groups, start = "", name }: { groups: string[]; start?: string; name?: string }) {
  const [value, setValue] = useState(start);
  return <GroupInput value={value} groups={groups} onChange={setValue} name={name} />;
}

const offered = () =>
  within(screen.getByRole("listbox", { name: "Groups you use" }))
    .getAllByRole("option")
    .map((option) => option.textContent);

describe("the Group field", () => {
  it("offers the groups that start with what you type", async () => {
    const user = userEvent.setup();
    render(<Harness groups={["Care", "Technical"]} />);
    await user.type(screen.getByRole("combobox", { name: "Group" }), "te");
    expect(offered()).toEqual(["Technical"]);
  });

  it("offers every group while the field is empty, and none once it matches one exactly", async () => {
    const user = userEvent.setup();
    render(<Harness groups={["Care", "Technical"]} />);
    const field = screen.getByRole("combobox", { name: "Group" });
    await user.click(field);
    expect(offered()).toEqual(["Care", "Technical"]);
    await user.type(field, "care");
    expect(screen.queryByRole("listbox", { name: "Groups you use" })).toBeNull();
  });

  it("puts a chosen group in the field", async () => {
    const user = userEvent.setup();
    render(<Harness groups={["Care", "Technical"]} />);
    const field = screen.getByRole("combobox", { name: "Group" });
    await user.type(field, "c");
    await user.click(screen.getByRole("option", { name: "Care" }));
    expect((field as HTMLInputElement).value).toBe("Care");
  });

  it("lets the keyboard pick a suggestion, and Escape close the list", async () => {
    const user = userEvent.setup();
    render(<Harness groups={["Care", "Technical"]} />);
    const field = screen.getByRole("combobox", { name: "Group" }) as HTMLInputElement;
    await user.click(field);
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(field.getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { name: "Technical" }).id);
    await user.keyboard("{Enter}");
    expect(field.value).toBe("Technical");
    await user.clear(field);
    expect(screen.getByRole("listbox", { name: "Groups you use" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox", { name: "Groups you use" })).toBeNull();
  });

  it("starts from the last suggestion on ArrowUp and the first on ArrowDown", async () => {
    const user = userEvent.setup();
    render(<Harness groups={["Care", "Kitchen", "Technical"]} />);
    const field = screen.getByRole("combobox", { name: "Group" }) as HTMLInputElement;
    await user.click(field);
    await user.keyboard("{ArrowUp}");
    expect(field.getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { name: "Technical" }).id);
    await user.keyboard("{Escape}");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(field.getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { name: "Care" }).id);
  });

  it("leaves keys alone while an input method is composing", async () => {
    const user = userEvent.setup();
    render(<Harness groups={["技術"]} start="技" />);
    const field = screen.getByRole("combobox", { name: "Group" }) as HTMLInputElement;
    await user.click(field);
    fireEvent.keyDown(field, { key: "ArrowDown", isComposing: true });
    expect(field.getAttribute("aria-activedescendant")).toBeNull();
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(field.value).toBe("技");
  });

  it("stops at 40 characters", () => {
    render(<Harness groups={[]} />);
    expect((screen.getByRole("combobox", { name: "Group" }) as HTMLInputElement).maxLength).toBe(40);
  });
});

describe("the Group field in a plain form", () => {
  it("sends its value under the name it is given", async () => {
    const user = userEvent.setup();
    let sent = "";
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          sent = (event.currentTarget.elements.namedItem("careerGroup") as HTMLInputElement | null)?.value ?? "";
        }}
      >
        <Harness groups={[]} name="careerGroup" />
        <button type="submit">Save</button>
      </form>,
    );
    await user.type(screen.getByRole("combobox", { name: "Group" }), "Technical");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(sent).toBe("Technical");
  });
});
