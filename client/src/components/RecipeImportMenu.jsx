import { useEffect, useRef, useState } from "react";
import { FilePicker } from "./FilePicker.jsx";
import { Popup } from "./RisoControls.jsx";
import { useFileDrop } from "../hooks/useFileDrop.js";
import { RECIPE_PHOTO_TYPES } from "../lib/photoRecipe.js";
import { t } from "../i18n/index.js";

// What "Open a saved page" offers (the iPhone Files app reads the types too), and its size cap.
const PAGE_ACCEPT = ".html,.htm,.json,text/html,application/json";
const PAGE_MAX_BYTES = 2 * 1024 * 1024;
const PHOTO_ACCEPT = RECIPE_PHOTO_TYPES.join(",");

const ICONS = {
  camera: (
    <>
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  picture: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M4 18l6-6 4 4 2-2 4 4" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1" />
      <path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" />
    </>
  ),
  file: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
    </>
  ),
  pen: <path d="M4 20l1-5L16 4l4 4L9 19z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  check: <path d="M5 13l4 4L19 7" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
};

export function ImportIcon({ name, size = 20, stroke = 2.2 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name]}
    </svg>
  );
}

function OptionWords({ icon, title, note }) {
  return (
    <>
      <span className="rimp-opt-icon">
        <ImportIcon name={icon} />
      </span>
      <span className="rimp-opt-words">
        <b>{title}</b>
        <span>{note}</span>
      </span>
    </>
  );
}

// Pictures pasted while `on` (a screenshot copied on a computer). Text pasted into a field is left alone.
export function usePastedPictures(on, onFiles) {
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(() => {
    if (!on) return undefined;
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
      if (files.length === 0) return;
      e.preventDefault();
      latest.current(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [on]);
}

// Recipes' one "Import" button and the ways in behind it: photos (RecipePhotoImport takes over),
// a link (the search box reads it) and a saved page. A bottom sheet on a phone; on a computer a
// menu under the button, where pictures are dropped, chosen or pasted.
//
//   busy         an import is running: the button says so and waits
//   onPhotos     (files, { camera }) the pictures picked, and whether they came from the camera
//   onPage       the saved page, read as text ({ name, text })
//   onPageError  { code: "tooBig" | "unreadable" }
//   onPasteLink  go to the search box, ready for a link
export function RecipeImportMenu({ isPhone, busy, onPhotos, onPage, onPageError, onPasteLink }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const close = () => setOpen(false);
  const photos = (camera) => (files) => {
    close();
    onPhotos(files, { camera });
  };

  useEffect(() => {
    if (!open || isPhone) return undefined;
    const onDown = (e) => !wrapRef.current?.contains(e.target) && close();
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, isPhone]);
  usePastedPictures(open, photos(false));

  const otherWays = (
    <>
      <button
        type="button"
        className="rimp-opt"
        onClick={() => {
          close();
          onPasteLink();
        }}
      >
        <OptionWords icon="link" title={t("recipes.imp.link")} note={t("recipes.imp.linkNote")} />
      </button>
      <FilePicker
        className="rimp-opt"
        accept={PAGE_ACCEPT}
        maxBytes={PAGE_MAX_BYTES}
        onFile={(file) => {
          close();
          onPage(file);
        }}
        onError={(err) => {
          close();
          onPageError(err);
        }}
        ariaLabel={t("recipes.imp.savedPage")}
      >
        <OptionWords icon="file" title={t("recipes.imp.savedPage")} note={t("recipes.imp.savedPageNote")} />
      </FilePicker>
    </>
  );

  return (
    <div className="rimp-wrap" ref={wrapRef}>
      <button type="button" className="rv2-new rv2-import" disabled={busy} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        {busy ? t("recipes.importing") : t("recipes.imp.button")}
      </button>
      {open && isPhone && (
        <Popup label={t("recipes.imp.title")} onClose={close} isPhone>
          <div className="rimp-menu">
            <ImportHead title={t("recipes.imp.title")} onClose={close} />
            <div>
              <FilePicker className="rimp-opt" accept={PHOTO_ACCEPT} read="file" multiple capture="environment" onFile={photos(true)} ariaLabel={t("recipes.imp.camera")}>
                <OptionWords icon="camera" title={t("recipes.imp.camera")} note={t("recipes.imp.cameraNote")} />
              </FilePicker>
              <FilePicker className="rimp-opt" accept={PHOTO_ACCEPT} read="file" multiple onFile={photos(false)} ariaLabel={t("recipes.imp.pictures")}>
                <OptionWords icon="picture" title={t("recipes.imp.pictures")} note={t("recipes.imp.picturesNote")} />
              </FilePicker>
              {otherWays}
            </div>
          </div>
        </Popup>
      )}
      {open && !isPhone && (
        <div className="rimp-drop" role="dialog" aria-label={t("recipes.imp.title")}>
          <PictureDrop onFiles={photos(false)} />
          <div>{otherWays}</div>
        </div>
      )}
    </div>
  );
}

// The dashed box pictures are dropped on, or chosen from.
function PictureDrop({ onFiles }) {
  const { dragging, dropProps } = useFileDrop(onFiles);
  return (
    <div {...dropProps}>
      <FilePicker className={`rimp-dropzone${dragging ? " dragging" : ""}`} accept={PHOTO_ACCEPT} read="file" multiple onFile={onFiles} ariaLabel={t("recipes.imp.dropTitle")}>
        <ImportIcon name="picture" size={28} />
        <b>{dragging ? t("recipes.imp.dropNow") : t("recipes.imp.dropTitle")}</b>
        <span>{t("recipes.imp.dropNote")}</span>
      </FilePicker>
    </div>
  );
}

// The top of each step: a title, a line under it, and on a phone a round x (a computer's pop-up has its own).
export function ImportHead({ title, note, onClose, titleRef }) {
  return (
    <div className="rimp-head">
      <div>
        <h2 className="rimp-title" ref={titleRef} tabIndex={-1}>
          {title}
        </h2>
        {note && <p className="rimp-note">{note}</p>}
      </div>
      {onClose && (
        <button type="button" className="rimp-x" aria-label={t("common.close")} onClick={onClose}>
          <ImportIcon name="x" size={18} stroke={2.6} />
        </button>
      )}
    </div>
  );
}
