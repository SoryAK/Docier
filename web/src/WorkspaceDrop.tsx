import type { DragEvent } from "react";

/**
 * A place a dragged panel can land, laid over the workspace only while a drag is on.
 * The one under the pointer gets the gold outline and says where the panel goes.
 */
export function DropZone({
  zone,
  label,
  className,
  over,
  onOver,
  onDrop,
}: {
  /** Names the zone: "tab:<group>", "before:<group>", "after:<group>", "col:<index>" or "bottom". */
  zone: string;
  label: string;
  className: string;
  over: boolean;
  onOver: (zone: string) => void;
  onDrop: () => void;
}) {
  const take = (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    if (!over) onOver(zone);
  };
  return (
    <div
      className={`home-ws-drop ${className}${over ? " is-over" : ""}`}
      data-drop={zone}
      onDragEnter={take}
      onDragOver={take}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
    >
      {over ? <span className="home-ws-drop-label">{label}</span> : null}
    </div>
  );
}
