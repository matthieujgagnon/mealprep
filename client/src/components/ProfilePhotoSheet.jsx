import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { t } from "../i18n/index.js";
import { Popup } from "./RisoControls.jsx";
import { FaceInside, firstLetter } from "./ProfileFace.jsx";

// Account menu › Add a photo / Change photo (design: the "Cookbook | Profile Pictures" canvas).
// Take a photo (the phone's camera) or Choose a photo, fit it in the circle (drag, the Zoom
// slider, or the arrow keys), Save photo. The browser cuts the square inside the circle and sends
// it; the server shrinks it again and drops everything hidden in the file (lib/profilePhoto.js).
// Remove photo deletes it for good. Who sees it is said under the button.

const BOX = 260; // the crop circle, in px on screen
const OUT = 512; // the square the browser sends
const ZOOM_MAX = 3;
const STEP = 12; // px per arrow key

function clampOffset(offset, dims, zoom) {
  if (!dims) return offset;
  const base = BOX / Math.min(dims.w, dims.h);
  const maxX = Math.max(0, (dims.w * base * zoom - BOX) / 2);
  const maxY = Math.max(0, (dims.h * base * zoom - BOX) / 2);
  return { x: Math.min(maxX, Math.max(-maxX, offset.x)), y: Math.min(maxY, Math.max(-maxY, offset.y)) };
}

export function ProfilePhotoSheet({ name, photoUrl, isPhone, onClose, onSaved, onToast }) {
  const [src, setSrc] = useState(null);
  const [dims, setDims] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const imgRef = useRef(null);
  const drag = useRef(null);
  const takeRef = useRef(null);
  const chooseRef = useRef(null);

  useEffect(() => () => src && URL.revokeObjectURL(src), [src]);

  function pick(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setDims(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setSrc(URL.createObjectURL(file));
  }

  function moveTo(next, z = zoom) {
    setOffset(clampOffset(next, dims, z));
  }

  function onPointerDown(e) {
    if (!dims) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: offset };
  }
  function onPointerMove(e) {
    if (!drag.current) return;
    moveTo({ x: drag.current.start.x + e.clientX - drag.current.x, y: drag.current.start.y + e.clientY - drag.current.y });
  }
  function onPointerUp() {
    drag.current = null;
  }
  function onKeyDown(e) {
    const d = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
    if (!d) return;
    e.preventDefault();
    moveTo({ x: offset.x + d[0], y: offset.y + d[1] });
  }
  function onZoom(e) {
    const z = Number(e.target.value);
    setZoom(z);
    setOffset((o) => clampOffset(o, dims, z));
  }

  async function save() {
    if (!dims || !imgRef.current) return;
    setBusy(true);
    setError("");
    try {
      const base = BOX / Math.min(dims.w, dims.h);
      const w = dims.w * base * zoom;
      const h = dims.h * base * zoom;
      const k = OUT / BOX;
      const canvas = document.createElement("canvas");
      canvas.width = OUT;
      canvas.height = OUT;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, OUT, OUT);
      ctx.drawImage(imgRef.current, ((BOX - w) / 2 + offset.x) * k, ((BOX - h) / 2 + offset.y) * k, w * k, h * k);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) throw new Error("no blob");
      const res = await api.saveProfilePhoto(blob);
      onSaved(res.photoUrl);
      onToast?.(t("profilePhoto.saved"));
      onClose();
    } catch {
      setError(t("profilePhoto.failed"));
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.removeProfilePhoto();
      onSaved(null);
      onToast?.(t("profilePhoto.removed"));
      onClose();
    } catch {
      setError(t("profilePhoto.failed"));
      setBusy(false);
    }
  }

  const base = dims ? BOX / Math.min(dims.w, dims.h) : 1;
  const imgStyle = dims
    ? {
        width: dims.w * base * zoom,
        height: dims.h * base * zoom,
        transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
      }
    : { visibility: "hidden" };

  return (
    <Popup label={t("profilePhoto.title")} onClose={onClose} isPhone={isPhone} narrow>
      <div className="pp-sheet">
        <h2 className="pp-title">{t("profilePhoto.title")}</h2>

        <input ref={takeRef} type="file" accept="image/*" capture="user" hidden onChange={pick} />
        <input ref={chooseRef} type="file" accept="image/*" hidden onChange={pick} />

        {src ? (
          <div
            className="pp-crop"
            style={{ width: BOX, height: BOX }}
            tabIndex={0}
            role="img"
            aria-label={t("profilePhoto.cropLabel")}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          >
            <img
              ref={imgRef}
              src={src}
              alt=""
              draggable="false"
              style={imgStyle}
              onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onError={() => {
                setSrc(null);
                setError(t("profilePhoto.cantOpen"));
              }}
            />
            <span className="pp-drag">{t("profilePhoto.drag")}</span>
          </div>
        ) : (
          <span className="pp-current share-friend-initial" aria-hidden="true">
            <FaceInside photoUrl={photoUrl} letter={firstLetter(name)} />
          </span>
        )}

        {src && (
          <label className="pp-zoom">
            <span>{t("profilePhoto.zoom")}</span>
            <input type="range" min="1" max={ZOOM_MAX} step="0.05" value={zoom} onChange={onZoom} disabled={!dims} />
          </label>
        )}

        <div className="pp-pick">
          <button type="button" className="share-send quiet" onClick={() => takeRef.current?.click()} disabled={busy}>
            {t("profilePhoto.take")}
          </button>
          <button type="button" className="share-send quiet" onClick={() => chooseRef.current?.click()} disabled={busy}>
            {src ? t("profilePhoto.another") : t("profilePhoto.choose")}
          </button>
        </div>

        {error && (
          <p className="pp-error" role="alert">
            {error}
          </p>
        )}

        {src && (
          <button type="button" className="share-send pp-save" onClick={save} disabled={busy || !dims}>
            {busy ? t("profilePhoto.saving") : t("profilePhoto.save")}
          </button>
        )}
        {!src && photoUrl && (
          <button type="button" className="pp-remove" onClick={remove} disabled={busy}>
            {t("profilePhoto.remove")}
          </button>
        )}
        <p className="pp-privacy">{t("profilePhoto.privacy")}</p>
      </div>
    </Popup>
  );
}
