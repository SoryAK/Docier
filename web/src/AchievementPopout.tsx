import { useEffect, useRef } from "react";
import type { WorkMapRole } from "@core/work-map";
import { X } from "lucide-react";
import { AchievementDetail } from "./AchievementDetail";
import { confirmDiscardStory } from "./StoryEditor";

/**
 * An achievement opened from the role's History, in a window over the page,
 * so the role stays where it was. Closes with ×, Escape, or a click outside.
 */
export function AchievementPopout({
  role,
  roles,
  achievementId,
  onClose,
  onSaved,
  openStory = false,
}: {
  role: WorkMapRole;
  roles?: WorkMapRole[];
  achievementId: string;
  onClose: () => void;
  onSaved: () => void;
  /** Opens with the achievement's story editor showing. */
  openStory?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const unsaved = useRef(false);
  // Escape, a click outside and × all close it, so each asks first when a story is unsaved.
  const close = () => {
    if (unsaved.current && !confirmDiscardStory()) return;
    onClose();
  };

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="achievement-popout"
      aria-label="Achievement"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="achievement-popout-body">
        <button type="button" className="role-view-round achievement-popout-close" aria-label="Close" onClick={close}>
          <X size={16} aria-hidden="true" />
        </button>
        <AchievementDetail
          role={role}
          roles={roles}
          achievementId={achievementId}
          onBack={close}
          onSaved={onSaved}
          backLabel={null}
          openStory={openStory}
          onUnsavedChange={(dirty) => {
            unsaved.current = dirty;
          }}
        />
      </div>
    </dialog>
  );
}
