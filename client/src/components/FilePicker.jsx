import { useRef } from "react";
import { createPortal } from "react-dom";

// The one "pick a file from this computer or phone" button (docs/components.md, File picker).
// It opens the system picker (the Files app on an iPhone), checks the size, reads the file
// in the browser and hands it on; nothing is uploaded here, the page decides what to send.
//
//   accept    what the picker offers: extensions and types, e.g. ".html,.json,text/html"
//   read      "text" (default) gives { name, type, size, text }; "dataUrl" gives { ..., dataUrl }
//             for photos and other binary files; "file" hands on the File itself, unread
//   multiple  several files at once: onFile gets an array (with read="file")
//   capture   "environment" opens the phone's camera instead of its files (a computer ignores it)
//   maxBytes  bigger files are refused with onError({ code: "tooBig", maxBytes })
//   onFile    called with the read file
//   onError   { code: "tooBig" | "unreadable" }
//
// Used by: Recipes' Import (components/RecipeImportMenu.jsx): photos, and a saved page
// (.html/.htm/.json). Word files are meant to plug in here with their own `accept` and `read`.
export function FilePicker({ accept, read = "text", multiple = false, capture, maxBytes, onFile, onError, disabled, className, children, ariaLabel }) {
  const inputRef = useRef(null);

  function handleChange(e) {
    const files = [...(e.target.files || [])];
    const file = files[0];
    // Cleared at once so picking the same file again still fires a change.
    e.target.value = "";
    if (!file) return;
    if (maxBytes && file.size > maxBytes) {
      onError?.({ code: "tooBig", maxBytes, name: file.name });
      return;
    }
    if (read === "file") {
      onFile(multiple ? files : file);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base = { name: file.name, type: file.type, size: file.size };
      onFile(read === "dataUrl" ? { ...base, dataUrl: reader.result } : { ...base, text: reader.result });
    };
    reader.onerror = () => onError?.({ code: "unreadable", name: file.name });
    if (read === "dataUrl") reader.readAsDataURL(file);
    else reader.readAsText(file);
  }

  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => inputRef.current?.click()}>
        {children}
      </button>
      {/* The hidden input lives at the end of the page, not inside the bar or form the button
          sits in: it is never submitted with that form, and never counted as one of its fields. */}
      {createPortal(<input ref={inputRef} type="file" accept={accept} multiple={multiple} capture={capture} hidden aria-label={ariaLabel} onChange={handleChange} />, document.body)}
    </>
  );
}
