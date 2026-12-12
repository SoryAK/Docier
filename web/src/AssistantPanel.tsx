import type { AssistantAction } from "@core/assistant-panel";
import { Maximize2, Minus, PanelRight, PictureInPicture2, X } from "lucide-react";
import { Icon } from "./HomeNav";
import "./assistant-panel.css";

/** The top bar's assistant panel button. Chat opens from inside the panel. */
export function AssistantToggle({
  open,
  onAssist,
}: {
  open: boolean;
  onAssist: (action: AssistantAction) => void;
}) {
  const label = open ? "Close the assistant panel" : "Open the assistant panel";
  return (
    <button
      type="button"
      className={open ? "home-notice-btn home-proforna-toggle is-current" : "home-notice-btn home-proforna-toggle"}
      aria-label={label}
      title={label}
      aria-pressed={open}
      onClick={() => onAssist("togglePanel")}
    >
      <Icon name={open ? "panel" : "panelOff"} />
    </button>
  );
}

/**
 * The top of the assistant panel: a History | Chat switch, a pop-out button while
 * chat is showing, and a button that closes the panel.
 */
export function AssistantPanelHead({
  tab,
  historyLabel,
  chatPopped,
  onAssist,
}: {
  tab: "history" | "chat";
  /** "History" beside a role, "Updates" beside the story. */
  historyLabel: string;
  chatPopped: boolean;
  onAssist: (action: AssistantAction) => void;
}) {
  return (
    <div className="assistant-head">
      <span className="assistant-switch" role="group" aria-label="Assistant panel">
        <button type="button" aria-pressed={tab === "history"} onClick={() => onAssist("showHistory")}>
          {historyLabel}
        </button>
        <button
          type="button"
          aria-pressed={tab === "chat"}
          title={chatPopped ? "Bring chat back here" : undefined}
          onClick={() => onAssist("dock")}
        >
          Chat
        </button>
      </span>
      <span className="assistant-head-icons">
        {chatPopped ? <span className="assistant-hint">Chat is popped out</span> : null}
        {tab === "chat" ? (
          <button type="button" className="assistant-icon" title="Pop out chat" aria-label="Pop out chat" onClick={() => onAssist("popOut")}>
            <PictureInPicture2 size={16} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className="assistant-icon"
          title="Close the assistant panel"
          aria-label="Close the assistant panel"
          onClick={() => onAssist("closePanel")}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}

/**
 * The popped-out chat's own top: its name, then minimize (or restore), dock, and
 * close. Minimized, the chat is just this bar, and clicking it brings chat back.
 */
export function FloatingChatHead({
  minimized,
  onAssist,
  onGrab,
}: {
  minimized: boolean;
  onAssist: (action: AssistantAction) => void;
  onGrab: (event: React.PointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className="assistant-float-head"
      onPointerDown={minimized ? undefined : onGrab}
      onClick={(event) => {
        if (minimized && !(event.target as HTMLElement).closest("button")) onAssist("restore");
      }}
    >
      <span className="assistant-float-title">
        <span className="assistant-float-dot" aria-hidden="true" />
        Chat
      </span>
      <span className="assistant-head-icons">
        {minimized ? (
          <button type="button" className="assistant-icon" title="Restore chat" aria-label="Restore chat" onClick={() => onAssist("restore")}>
            <Maximize2 size={15} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className="assistant-icon" title="Minimize chat" aria-label="Minimize chat" onClick={() => onAssist("minimize")}>
            <Minus size={16} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="assistant-icon" title="Dock in the assistant panel" aria-label="Dock in the assistant panel" onClick={() => onAssist("dock")}>
          <PanelRight size={16} aria-hidden="true" />
        </button>
        <button type="button" className="assistant-icon" title="Close chat" aria-label="Close chat" onClick={() => onAssist("closeChat")}>
          <X size={16} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
