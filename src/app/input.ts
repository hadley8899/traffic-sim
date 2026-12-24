/** Mouse, touch and keyboard. */
import type { Pt } from "../model/geometry";
import type { Game } from "./game";

/** Movement, in pixels, before a press counts as a drag. */
const SLOP = 6;

const WHEEL: Record<string, "go" | "stop" | "left" | "right"> = { arrowup: "go", w: "go", arrowdown: "stop", s: "stop", arrowleft: "left", a: "left", arrowright: "right", d: "right" };

export function listen(canvas: HTMLCanvasElement, game: Game): () => void {
  const touches = new Map<number, Pt>();
  let press: { id: number; at: Pt; last: Pt; moved: boolean; pan: boolean; touch: boolean; hold: ReturnType<Game["grab"]>; drew: boolean } | null = null;
  let pinch: { gap: number; mid: Pt } | null = null;
  let space = false;

  const at = (e: { clientX: number; clientY: number }): Pt => {
    const box = canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const world = (p: Pt) => game.toWorld(p.x, p.y);
  const between = () => {
    const [p, q] = [...touches.values()];
    return { gap: Math.hypot(p.x - q.x, p.y - q.y), mid: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } };
  };
  const cursor = () => {
    canvas.style.cursor = press?.pan && press.moved ? "grabbing" : space ? "grab" : game.tool !== "select" ? "crosshair" : game.hover ? "pointer" : "grab";
  };

  const down = (e: PointerEvent) => {
    game.sound.wake();
    const p = at(e);
    (document.activeElement as HTMLElement | null)?.blur?.();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // The pointer has already gone.
    }
    if (e.pointerType === "touch") {
      touches.set(e.pointerId, p);
      if (touches.size === 2) {
        // A second finger means zoom, so forget what the first was doing.
        if (press?.hold && press.moved) press.hold.drop();
        if (press?.drew) game.cancelDraft();
        press = null;
        pinch = between();
        return;
      }
      if (touches.size > 2) return;
    }
    const touch = e.pointerType === "touch";
    const w = world(p);
    const pan = e.button !== 0 || space;
    if (!pan) game.hoverAt(w, touch);
    const hold = pan ? null : game.grab(w, touch);
    let drew = false;
    if (!pan && game.tool === "road" && !game.start) {
      game.placeAt(w, touch);
      drew = true;
    }
    press = { id: e.pointerId, at: p, last: p, moved: false, pan: pan || (game.tool === "select" && !hold) || game.tool === "bulldoze" || game.tool === "line" || ((game.tool === "stamp" || game.tool === "chaos") && !touch), touch, hold, drew };
    cursor();
  };

  const move = (e: PointerEvent) => {
    const p = at(e);
    if (touches.has(e.pointerId)) touches.set(e.pointerId, p);
    if (pinch && touches.size >= 2) {
      const now = between();
      game.pan(now.mid.x - pinch.mid.x, now.mid.y - pinch.mid.y);
      game.zoomAt(now.mid.x, now.mid.y, now.gap / Math.max(1, pinch.gap));
      pinch = now;
      return;
    }
    if (!press || press.id !== e.pointerId) {
      if (e.pointerType !== "touch") game.hoverAt(world(p));
      return cursor();
    }
    if (!press.moved && Math.hypot(p.x - press.at.x, p.y - press.at.y) > SLOP) press.moved = true;
    if (press.moved) {
      if (press.hold) press.hold.move(world(p));
      else if (press.pan) game.pan(p.x - press.last.x, p.y - press.last.y);
      else game.hoverAt(world(p), press.touch);
    }
    press.last = p;
    cursor();
  };

  const up = (e: PointerEvent) => {
    const p = at(e);
    touches.delete(e.pointerId);
    if (pinch) {
      if (touches.size < 2) pinch = null;
      return;
    }
    if (!press || press.id !== e.pointerId) return;
    const was = press;
    press = null;
    const w = world(p);
    if (e.type === "pointercancel") {
      if (was.hold && was.moved) was.hold.drop();
      if (was.drew) game.cancelDraft();
    } else if (was.moved) {
      if (was.hold) was.hold.drop();
      // Dragging out a road works as well as clicking each end.
      else if (!was.pan && game.tool === "stamp") game.stampAt(w);
      else if (!was.pan && game.tool === "road" && game.start) {
        game.placeAt(w, was.touch);
        if (!game.bend) game.cancelDraft();
      }
    } else if (e.button === 2) {
      if (game.start || game.stops.length) game.cancelDraft();
      else if (game.tool !== "select") game.setTool("select");
    } else if (e.button === 0 && !space) {
      if (game.tool === "road") {
        if (!was.drew) game.placeAt(w, was.touch);
      } else {
        if (game.trial || game.ride) return;
        if (game.tool === "stamp") {
          game.stampAt(w);
          if (was.touch) game.hoverAt(null);
          return;
        }
        if (game.tool === "line") {
          game.addStop(w, was.touch);
          if (was.touch) game.hoverAt(null);
          return;
        }
        if (game.tool === "chaos") {
          game.unleash(w);
          if (was.touch) game.hoverAt(null);
          return;
        }
        const hit = game.pickAt(w, was.touch);
        if (game.tool === "bulldoze") game.remove(hit);
        else game.choose(hit);
      }
    }
    if (was.touch) {
      if (game.tool === "stamp") game.hoverAt(null);
      game.hover = null;
      if (!game.start) game.snap = null;
    }
    cursor();
  };

  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = at(e);
    const size = e.deltaMode === 1 ? 30 : 1;
    game.zoomAt(p.x, p.y, Math.exp(-Math.max(-160, Math.min(160, e.deltaY * size)) * (e.ctrlKey ? 0.011 : 0.0022)));
  };

  const leave = () => {
    if (!press) game.hoverAt(null);
  };

  const typing = (e: Event) => {
    const t = e.target as HTMLElement;
    return t.tagName === "TEXTAREA" || t.isContentEditable || (t.tagName === "INPUT" && (t as HTMLInputElement).type === "text");
  };

  const keydown = (e: KeyboardEvent) => {
    if (typing(e) || document.querySelector("dialog[open]")) return;
    const key = e.key.toLowerCase();
    game.sound.wake();
    if (game.ride && !e.metaKey && !e.ctrlKey) {
      if (WHEEL[key]) {
        e.preventDefault();
        if (WHEEL[key] === "go" || WHEEL[key] === "stop") game.pedal(WHEEL[key] === "go" ? 1 : -1);
        else if (!e.repeat) game.signal(WHEEL[key] === "left" ? -1 : 1);
        return;
      }
      if (key === "escape") {
        // Or the same key press would close the summary as it opens.
        e.preventDefault();
        return game.stopRide();
      }
    }
    if (e.metaKey || e.ctrlKey) {
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) game.redo();
        else game.undo();
      } else if (key === "y") {
        e.preventDefault();
        game.redo();
      }
      return;
    }
    if (e.altKey) return;
    const onControl = /^(BUTTON|INPUT|SELECT)$/.test((e.target as HTMLElement).tagName);
    switch (key) {
      case " ":
        if (onControl) return;
        e.preventDefault();
        if (!e.repeat) space = true;
        break;
      case "escape":
        if (game.start || game.stops.length) game.cancelDraft();
        else if (game.tool !== "select") game.setTool("select");
        else game.choose(null);
        break;
      case "delete":
      case "backspace":
        if (!onControl) game.remove(game.chosen);
        break;
      case "x":
        if (!game.rules && !game.boom) game.setTool("chaos");
        break;
      case "v":
        game.setTool("select");
        break;
      case "a":
        game.setTool("stamp");
        break;
      case "[":
        game.turnStamp(-Math.PI / 12);
        break;
      case "]":
        game.turnStamp();
        break;
      case "r":
        game.setTool("road");
        break;
      case "l":
        if (!game.rules) game.setTool("line");
        break;
      case "b":
        game.setTool("bulldoze");
        break;
      case "c":
        game.bend = null;
        game.set({ curved: !game.curved });
        break;
      case "g":
        game.set({ bridge: !game.bridge });
        break;
      case "p":
        game.set({ paused: !game.paused });
        break;
      case "1":
      case "2":
      case "3":
        game.set({ paused: false, speed: [1, 2, 4][Number(key) - 1] });
        break;
      case "j":
        if (game.blame) game.set({ blame: null });
        else if (!game.trial) game.askWhy();
        break;
      case "h":
        game.set({ heat: !game.heat });
        break;
      case "n":
        game.sky({ night: !game.night, days: false });
        break;
      case "f":
        game.fit();
        break;
      case "+":
      case "=":
        game.zoomBy(1.25);
        break;
      case "-":
        game.zoomBy(0.8);
        break;
      default:
        return;
    }
    cursor();
  };
  let dragged = false;
  const keyup = (e: KeyboardEvent) => {
    const pedal = WHEEL[e.key.toLowerCase()];
    if (pedal === "go" || pedal === "stop") game.pedal(0);
    if (e.key !== " " || !space) return;
    space = false;
    // Tapping space pauses. Holding it and dragging moves the map.
    if (!dragged) game.set({ paused: !game.paused });
    dragged = false;
    cursor();
  };
  const spaceDrag = () => {
    if (space && press) dragged = true;
  };
  // The key comes up in another window, so nobody would ever hear of it.
  const away = () => {
    game.pedal(0);
    space = false;
    dragged = false;
  };
  const menu = (e: Event) => e.preventDefault();

  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointermove", spaceDrag);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("contextmenu", menu);
  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("blur", away);
  cursor();
  return () => {
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointermove", spaceDrag);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
    canvas.removeEventListener("pointerleave", leave);
    canvas.removeEventListener("wheel", wheel);
    canvas.removeEventListener("contextmenu", menu);
    window.removeEventListener("keydown", keydown);
    window.removeEventListener("keyup", keyup);
    window.removeEventListener("blur", away);
  };
}
