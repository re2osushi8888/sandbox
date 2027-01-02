import { t } from "../i18n";
import type { PhotoUrl } from "../lib/api";
import { useEffect, useRef, useState } from "react";
import { IconClose } from "../ui/icons";
import { Sheet, useSheetClose } from "../ui/Sheet";

function Inner({ ids, start, photoUrl, name }: { ids: string[]; start: number; photoUrl: PhotoUrl; name: string }) {
  const close = useSheetClose();
  const scroller = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ left: el.clientWidth * start, behavior: "instant" });
  }, [start]);

  return (
    <div className="viewer">
      <div className="viewer-bar">
        <button type="button" className="icon-btn icon-btn-dark" onClick={close} aria-label={t.close}>
          <IconClose />
        </button>
        <span className="viewer-count" aria-live="polite">
          {index + 1} / {ids.length}
        </span>
      </div>
      <div ref={scroller} className="viewer-scroll" data-no-swipe onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {ids.map((id, i) => (
          <div key={id} className="viewer-slide" role="presentation" onClick={close}>
            <img src={photoUrl(id)} alt={t.detail.photoOf(name, i + 1)} draggable={false} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Viewer(props: { ids: string[]; start: number; photoUrl: PhotoUrl; name: string; onClose: () => void }) {
  return (
    <Sheet variant="full" label={t.photo} onClose={props.onClose} swipeToClose={false} className="viewer-sheet">
      <Inner {...props} />
    </Sheet>
  );
}
