import { useEffect, useRef, useState } from "react";

const hasFiles = (e) => e.dataTransfer?.types?.includes("Files");

// The one drop zone for files (the receipt box, Recipes' Import). Spread `dropProps` on the zone;
// `dragging` is true while a file is held over it, and `onFiles` gets the dropped files. While
// the zone is on screen, a file dropped anywhere else is ignored instead of the browser opening it
// in place of the app.
export function useFileDrop(onFiles, { disabled = false } = {}) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    const stop = (e) => {
      if (hasFiles(e)) e.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);
  const dropProps = {
    onDragEnter: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current += 1;
      setDragging(true);
    },
    onDragOver: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = disabled ? "none" : "copy";
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    },
    onDrop: (e) => {
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      const files = [...(e.dataTransfer.files || [])];
      if (!disabled && files.length > 0) onFiles(files);
    },
  };
  return { dragging, dropProps };
}
