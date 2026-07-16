import {
  Application,
  Container,
  Graphics,
  Particle,
  ParticleContainer,
  Texture,
} from "pixi.js";
import { offsetPose } from "../sim/geometry";
import type { Network, Segment } from "../sim/network";
import type { VehicleStore } from "../sim/VehicleStore";

/**
 * Per vehicle-type visual definition.
 * worldLen/worldW are the rendered size in world metres.
 * texLen/texH are the texture canvas dimensions (higher = crisper at zoom).
 * Front of every texture is at +x (right edge).
 */
interface VehicleDef {
  worldLen: number;
  worldW: number;
  texLen: number;
  texH: number;
}

const VEHICLE_DEFS: VehicleDef[] = [
  { worldLen: 6.2, worldW: 4.2, texLen: 80, texH: 48 }, // 0 = car
  { worldLen: 8.6, worldW: 4.8, texLen: 80, texH: 48 }, // 1 = van
  { worldLen: 15.5, worldW: 5.4, texLen: 128, texH: 48 }, // 2 = lorry
  { worldLen: 6.2, worldW: 4.2, texLen: 80, texH: 48 }, // 3 = learner
];

const VEHICLE_COLORS = [
  0xf3f0e8,
  0x438fc2,
  0xdf6258,
  0xefb83f,
  0x4d9989,
  0xac6076,
  0x9aa19f,
];

/**
 * Top-down renderer for an arbitrary road network.
 *
 * Roads are drawn by sampling each segment's geometry; vehicles are placed by
 * mapping (segment, s, visualLane) through the same geometry. Cars draw through
 * a single instanced ParticleContainer so the draw cost stays flat into the
 * thousands. Read-only consumer of VehicleStore — it interpolates between the
 * last two ticks and snaps across segment transitions.
 */
export class Renderer {
  private app = new Application();
  private world = new Container();
  private terrain = new Graphics();
  private roadShadow = new Graphics();
  private road = new Graphics();
  private signalGfx = new Graphics();
  private cars = new ParticleContainer({
    dynamicProperties: { position: true, rotation: true, scale: true, texture: true },
  });
  private particles: Particle[] = [];
  private vehicleTextures: Texture[] = [];
  private net: Network | null = null;

  async init(container: HTMLElement): Promise<void> {
    await this.app.init({
      preference: "webgl",
      antialias: true,
      resizeTo: container,
      background: 0x527a43,
      autoDensity: true,
      autoStart: false,
      resolution: window.devicePixelRatio || 1,
    });
    this.app.canvas.classList.add("canvas");
    container.appendChild(this.app.canvas);
    if (import.meta.env.DEV) (window as unknown as { __pixiApp?: unknown }).__pixiApp = this.app;

    this.app.stage.addChild(this.world);
    this.world.addChild(this.terrain);
    this.world.addChild(this.roadShadow);
    this.world.addChild(this.road);
    this.world.addChild(this.cars);
    this.world.addChild(this.signalGfx);

    this.vehicleTextures = this.makeAllTextures();

    this.app.renderer.on("resize", () => this.fit());
  }

  // ---------------------------------------------------------------------------
  // Vehicle textures
  // ---------------------------------------------------------------------------

  private makeAllTextures(): Texture[] {
    const textures: Texture[] = [];
    for (let type = 0; type < VEHICLE_DEFS.length; type++) {
      for (const color of VEHICLE_COLORS) {
        if (type === 0) textures.push(this.makeCarTexture(color));
        else if (type === 1) textures.push(this.makeVanTexture(color));
        else if (type === 2) textures.push(this.makeLorryTexture(color));
        else textures.push(this.makeLearnerTexture(color));
      }
    }
    return textures;
  }

  /**
   * Standard saloon/hatchback. White body (speed-tinted), slightly grey roof
   * panel, dark windshield with glare, dark rear window, corner light housings.
   * Front is at +x (right side of texture).
   */
  private makeCarTexture(body: number): Texture {
    const g = new Graphics();
    const [L, H] = [80, 48];

    g.roundRect(3, 4, L - 5, H - 6, 8).fill({ color: 0x172019, alpha: 0.42 });
    g.roundRect(1, 1, L - 5, H - 6, 7).fill(body);
    g.roundRect(L * 0.24, H * 0.12, L * 0.42, H * 0.70, 5).fill(body);
    g.roundRect(L * 0.56, H * 0.11, L * 0.27, H * 0.78, 5).fill(0x18222e); // windshield
    g.roundRect(L * 0.62, H * 0.15, L * 0.10, H * 0.26, 3).fill(0x304860); // glare
    g.roundRect(L * 0.17, H * 0.14, L * 0.13, H * 0.72, 4).fill(0x1c2636); // rear window
    g.roundRect(L * 0.88, H * 0.08, L * 0.08, H * 0.18, 2).fill(0xffe6a3);
    g.roundRect(L * 0.88, H * 0.68, L * 0.08, H * 0.18, 2).fill(0xffe6a3);
    g.roundRect(L * 0.02, H * 0.08, L * 0.07, H * 0.18, 2).fill(0x9f2727);
    g.roundRect(L * 0.02, H * 0.68, L * 0.07, H * 0.18, 2).fill(0x9f2727);

    return this.bake(g);
  }

  /**
   * Box van (Transit-style). Boxy silhouette, large windshield, no rear window,
   * solid rear panel. Slightly wider and longer than a car.
   */
  private makeVanTexture(body: number): Texture {
    const g = new Graphics();
    const [L, H] = [80, 48];

    g.roundRect(3, 4, L - 5, H - 6, 5).fill({ color: 0x172019, alpha: 0.42 });
    g.roundRect(1, 1, L - 5, H - 6, 4).fill(body);
    g.roundRect(L * 0.52, H * 0.10, L * 0.34, H * 0.80, 5).fill(0x18222e); // large windshield
    g.roundRect(L * 0.58, H * 0.13, L * 0.12, H * 0.28, 3).fill(0x304860); // glare
    g.roundRect(L * 0.32, H * 0.10, L * 0.12, H * 0.26, 3).fill(0x1c2636); // cab side window
    g.roundRect(L * 0.02, H * 0.08, L * 0.16, H * 0.78, 3).fill(body);
    g.roundRect(L * 0.87, H * 0.06, L * 0.11, H * 0.22, 2).fill(0x28343e); // front lights
    g.roundRect(L * 0.87, H * 0.72, L * 0.11, H * 0.22, 2).fill(0x28343e);
    g.roundRect(L * 0.02, H * 0.08, L * 0.07, H * 0.18, 1).fill(0x581818); // rear lights
    g.roundRect(L * 0.02, H * 0.74, L * 0.07, H * 0.18, 1).fill(0x581818);

    return this.bake(g);
  }

  /**
   * Articulated lorry (HGV). Trailer occupies the rear ~70 %, cab the front ~30 %.
   * A dark gap marks the fifth-wheel coupling. Wider texture (128 px) for the
   * longer aspect ratio.
   */
  private makeLorryTexture(body: number): Texture {
    const g = new Graphics();
    const H = 48;

    g.roundRect(3, 6, 124, 40, 4).fill({ color: 0x172019, alpha: 0.42 });
    g.roundRect(0, 3, 92, 40, 3).fill(0xe8e5dc);
    g.roundRect(0, 3, 92, 7, 2).fill(0xd2d0c9);
    // Rear marker lights
    g.roundRect(1, 5, 6, 9, 1).fill(0x7a2020);
    g.roundRect(1, 34, 6, 9, 1).fill(0x7a2020);

    // Fifth-wheel coupling gap
    g.roundRect(90, 0, 6, H, 0).fill(0x282828);

    // Cab (front, right side of texture)
    g.roundRect(94, 1, 32, 43, 5).fill(body);
    g.roundRect(96, 4, 28, 18, 4).fill(body);
    g.roundRect(104, 4, 22, 40, 5).fill(0x18222e); // windshield
    g.roundRect(108, 6, 9, 14, 2).fill(0x304860);  // glare
    g.roundRect(95, 6, 6, 9, 1).fill(0x1c2636);    // cab side window
    g.roundRect(118, 4, 9, 10, 2).fill(0x28343e);  // front lights
    g.roundRect(118, 34, 9, 10, 2).fill(0x28343e);

    return this.bake(g);
  }

  /**
   * Learner car — identical to the standard car but with a red-on-white L-plate
   * on the bonnet near the front. UK L-plates are white with a red "L".
   */
  private makeLearnerTexture(body: number): Texture {
    const g = new Graphics();
    const [L, H] = [80, 48];

    g.roundRect(3, 4, L - 5, H - 6, 8).fill({ color: 0x172019, alpha: 0.42 });
    g.roundRect(1, 1, L - 5, H - 6, 7).fill(body);
    g.roundRect(L * 0.56, H * 0.11, L * 0.27, H * 0.78, 5).fill(0x18222e);
    g.roundRect(L * 0.62, H * 0.15, L * 0.10, H * 0.26, 3).fill(0x304860);
    g.roundRect(L * 0.17, H * 0.14, L * 0.13, H * 0.72, 4).fill(0x1c2636);
    g.roundRect(L * 0.88, H * 0.08, L * 0.08, H * 0.18, 2).fill(0xffe6a3);
    g.roundRect(L * 0.88, H * 0.68, L * 0.08, H * 0.18, 2).fill(0xffe6a3);

    // L-plate on the bonnet (in front of windshield)
    const px = Math.round(L * 0.82), py = Math.round(H * 0.30);
    const pw = Math.round(L * 0.12), ph = Math.round(H * 0.40);
    g.roundRect(px, py, pw, ph, 1).fill(0xfcfcfc);            // white background
    g.roundRect(px + 3, py + 2, 3, ph - 6, 0).fill(0xcc0000); // L vertical bar
    g.roundRect(px + 3, py + ph - 8, 6, 3, 0).fill(0xcc0000); // L horizontal foot

    return this.bake(g);
  }

  /** Render a Graphics object to a Texture at 2× resolution, then destroy it. */
  private bake(g: Graphics): Texture {
    const tex = this.app.renderer.generateTexture({ target: g, resolution: 2 });
    g.destroy();
    return tex;
  }

  // ---------------------------------------------------------------------------
  // Network / layout
  // ---------------------------------------------------------------------------

  /** Set the network to display; redraws roads and refits the view. */
  configure(net: Network): void {
    this.net = net;
    this.drawEnvironment();
    this.drawRoad();
    this.fit();
  }

  private fit(): void {
    if (!this.net) return;
    const { minX, minY, maxX, maxY } = this.net.bounds;
    const bw = Math.max(maxX - minX, 1);
    const bh = Math.max(maxY - minY, 1);
    const narrow = this.app.screen.width < 700;
    const side = narrow ? 32 : 64;
    const top = narrow ? 150 : 108;
    const bottom = narrow ? 92 : 84;
    const availableW = Math.max(this.app.screen.width - side * 2, 1);
    const availableH = Math.max(this.app.screen.height - top - bottom, 1);
    const scale = Math.min(
      availableW / bw,
      availableH / bh,
      4.2,
    );
    this.world.scale.set(scale);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    this.world.position.set(
      this.app.screen.width / 2 - cx * scale,
      top + availableH / 2 - cy * scale,
    );
  }

  private drawEnvironment(): void {
    if (!this.net) return;
    this.terrain.clear();
    const { minX, minY, maxX, maxY } = this.net.bounds;
    const pad = 280;
    const x = minX - pad;
    const y = minY - pad;
    const w = maxX - minX + pad * 2;
    const h = maxY - minY + pad * 2;

    this.terrain.rect(x, y, w, h).fill(0x527a43);

    // Broad, low-contrast ground variation stops the map reading as a flat fill.
    const cell = 110;
    for (let gy = Math.floor(y / cell); gy <= Math.ceil((y + h) / cell); gy++) {
      for (let gx = Math.floor(x / cell); gx <= Math.ceil((x + w) / cell); gx++) {
        const hash = Math.abs((gx * 73856093) ^ (gy * 19349663));
        const px = gx * cell + (hash % 29);
        const py = gy * cell + ((hash >> 5) % 31);
        const color = hash % 2 === 0 ? 0x6b8d53 : 0x416b3e;
        const inset = 7 + (hash % 9);
        this.terrain
          .poly([
            px - cell / 2 + inset, py - cell / 2,
            px + cell / 2, py - cell / 2 + inset * 0.4,
            px + cell / 2 - inset * 0.5, py + cell / 2,
            px - cell / 2, py + cell / 2 - inset,
          ])
          .fill({ color, alpha: 0.075 });

        if (hash % 4 === 0) {
          const lineY = py - cell * 0.18;
          this.terrain
            .moveTo(px - cell * 0.32, lineY)
            .lineTo(px + cell * 0.3, lineY + cell * 0.08)
            .moveTo(px - cell * 0.3, lineY + 10)
            .lineTo(px + cell * 0.32, lineY + 10 + cell * 0.08)
            .stroke({ width: 0.8, color: 0x355f38, alpha: 0.12 });
        }

        if (hash % 3 === 0 && !this.nearRoad(px, py, 28)) {
          this.drawTree(px, py, 4 + (hash % 4));
        }
      }
    }
  }

  private nearRoad(x: number, y: number, clearance: number): boolean {
    if (!this.net) return false;
    for (const seg of this.net.segments) {
      const samples = Math.max(2, Math.ceil(seg.length / 35));
      for (let i = 0; i <= samples; i++) {
        const p = seg.geom.poseAt((seg.length * i) / samples);
        if (Math.hypot(x - p.x, y - p.y) < clearance + seg.laneWidth) return true;
      }
    }
    return false;
  }

  private drawTree(x: number, y: number, size: number): void {
    this.terrain.circle(x + 1.5, y + 2, size + 1).fill({ color: 0x1e3a25, alpha: 0.25 });
    this.terrain.circle(x, y, size).fill(0x315f37);
    this.terrain.circle(x - size * 0.25, y - size * 0.25, size * 0.55).fill(0x4f7d43);
  }

  // ---------------------------------------------------------------------------
  // Road drawing
  // ---------------------------------------------------------------------------

  /** Sample a segment centreline (offset laterally) into a flat [x,y,...] list. */
  private polyline(seg: Segment, lateral: number): number[] {
    const samples = Math.max(2, Math.ceil(seg.length / 8));
    const pts: number[] = [];
    for (let k = 0; k <= samples; k++) {
      const p = seg.geom.poseAt((seg.length * k) / samples);
      const o = offsetPose(p, lateral);
      pts.push(o.x, o.y);
    }
    return pts;
  }

  private strokePolyline(pts: number[], width: number, color: number, alpha = 1): void {
    this.strokeOn(this.road, pts, width, color, alpha);
  }

  private strokeOn(
    graphics: Graphics,
    pts: number[],
    width: number,
    color: number,
    alpha = 1,
  ): void {
    graphics.moveTo(pts[0], pts[1]);
    for (let k = 2; k < pts.length; k += 2) graphics.lineTo(pts[k], pts[k + 1]);
    graphics.stroke({ width, color, alpha, cap: "round", join: "round" });
  }

  /**
   * Multi-pass road draw:
   *  0. Central islands (green fill, drawn before road so kerb overlaps edge).
   *  1. Kerb — dark band visible against green grass.
   *  2. Asphalt — medium grey like real UK tarmac.
   *  3. Lane dividers — white dashed (UK standard).
   *  4. Edge lines — solid white at outer road boundary.
   *  5. Junction markings — give-way double lines and stop lines.
   */
  private drawRoad(): void {
    if (!this.net) return;
    this.road.clear();
    this.roadShadow.clear();

    const CURB = 1.8;
    const EDGE_W = 0.55;
    const DIV_W = 0.38;

    // Road shadow gives the network a slight raised edge without making it toy-like.
    for (const seg of this.net.segments) {
      if (seg.kind === "lane" && seg.laneIndex !== 0) continue;
      const totalW = seg.kind === "lane" ? seg.laneCount * seg.laneWidth : seg.laneWidth;
      const pts = this.polyline(seg, 0);
      const shadowPts = pts.map((v, i) => v + (i % 2 === 0 ? 2.2 : 3.2));
      this.strokeOn(this.roadShadow, shadowPts, totalW + 6, 0x1f3526, 0.38);
    }

    // Central islands use a stone kerb and layered planting.
    if (this.net.islands) {
      for (const island of this.net.islands) {
        if (island.kind === "polygon") {
          const flat = island.points.flatMap((point) => [point.x, point.y]);
          const shadow = island.points.flatMap((point) => [point.x + 1.5, point.y + 2]);
          const cx = island.points.reduce((sum, point) => sum + point.x, 0) / island.points.length;
          const cy = island.points.reduce((sum, point) => sum + point.y, 0) / island.points.length;
          const inner = island.points.flatMap((point) => [
            cx + (point.x - cx) * 0.78,
            cy + (point.y - cy) * 0.78,
          ]);
          this.road.poly(shadow).fill({ color: 0x203326, alpha: 0.35 });
          this.road.poly(flat).fill(0xb6b4a8);
          this.road.poly(inner).fill(0x607f48);
          continue;
        }
        this.road.circle(island.cx + 1.5, island.cy + 2, island.r + 2).fill({ color: 0x203326, alpha: 0.35 });
        this.road.circle(island.cx, island.cy, island.r + 1.4).fill(0xb6b4a8);
        this.road.circle(island.cx, island.cy, island.r - 1.3).fill(0x547c43);
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
          const radius = island.r * 0.48;
          this.drawIslandShrub(
            island.cx + Math.cos(a) * radius,
            island.cy + Math.sin(a) * radius,
            Math.max(3, island.r * 0.055),
          );
        }
      }
    }

    // Kerb outer edge.
    for (const seg of this.net.segments) {
      if (seg.kind === "lane" && seg.laneIndex !== 0) continue;
      const totalW = seg.kind === "lane" ? seg.laneCount * seg.laneWidth : seg.laneWidth;
      this.strokePolyline(this.polyline(seg, 0), totalW + CURB * 2, 0xb5b3aa);
      this.strokePolyline(this.polyline(seg, 0), totalW + 1.8, 0x5d5d58);
    }

    // Asphalt has a subtle inner pass to avoid a single flat grey ribbon.
    for (const seg of this.net.segments) {
      if (seg.kind === "lane" && seg.laneIndex !== 0) continue;
      const totalW = seg.kind === "lane" ? seg.laneCount * seg.laneWidth : seg.laneWidth;
      const color = seg.kind === "conn" ? 0x555a5b : 0x4b5052;
      this.strokePolyline(this.polyline(seg, 0), totalW, color);
      this.strokePolyline(this.polyline(seg, 0), Math.max(1, totalW - 1.2), 0x525759, 0.72);
    }

    // Lane dividers.
    for (const seg of this.net.segments) {
      if (seg.kind !== "lane" || seg.laneIndex >= seg.laneCount - 1) continue;
      const lateral = (seg.laneIndex - (seg.laneCount - 1) / 2) * seg.laneWidth;
      this.strokeDashed(this.polyline(seg, lateral + seg.laneWidth / 2), DIV_W, 0xe8e8e0, 0.6, 6, 8);
    }

    // Soft edge lines keep roads readable at low zoom.
    for (const seg of this.net.segments) {
      if (seg.kind !== "lane") continue;
      if (seg.laneIndex === 0) {
        this.strokePolyline(this.polyline(seg, -(seg.laneCount / 2) * seg.laneWidth), EDGE_W, 0xdcdcd4, 0.78);
      }
      if (seg.laneIndex === seg.laneCount - 1) {
        this.strokePolyline(this.polyline(seg, (seg.laneCount / 2) * seg.laneWidth), EDGE_W, 0xdcdcd4, 0.78);
      }
    }

    this.drawJunctionMarkings();
    this.drawDirectionArrows();
  }

  private drawIslandShrub(x: number, y: number, r: number): void {
    this.road.circle(x + 0.8, y + 1, r + 0.5).fill({ color: 0x203326, alpha: 0.3 });
    this.road.circle(x, y, r).fill(0x2f5d35);
    this.road.circle(x - r * 0.25, y - r * 0.25, r * 0.52).fill(0x628c4d);
  }

  private drawDirectionArrows(): void {
    if (!this.net) return;
    for (const seg of this.net.segments) {
      if (seg.kind !== "lane" || seg.length < 80) continue;
      const count = Math.max(1, Math.floor(seg.length / 180));
      for (let k = 1; k <= count; k++) {
        const pose = seg.geom.poseAt((seg.length * k) / (count + 1));
        const lateral = (seg.laneIndex - (seg.laneCount - 1) / 2) * seg.laneWidth;
        const p = offsetPose(pose, lateral);
        const dx = Math.cos(pose.heading);
        const dy = Math.sin(pose.heading);
        const nx = -dy;
        const ny = dx;
        const backX = p.x - dx * 3.5;
        const backY = p.y - dy * 3.5;
        this.road
          .moveTo(backX, backY)
          .lineTo(p.x + dx * 3.5, p.y + dy * 3.5)
          .lineTo(p.x + dx * 0.4 + nx * 2.1, p.y + dy * 0.4 + ny * 2.1)
          .moveTo(p.x + dx * 3.5, p.y + dy * 3.5)
          .lineTo(p.x + dx * 0.4 - nx * 2.1, p.y + dy * 0.4 - ny * 2.1)
          .stroke({ width: 0.65, color: 0xe7e5dc, alpha: 0.48, cap: "round", join: "round" });
      }
    }
  }

  private drawJunctionMarkings(): void {
    if (!this.net) return;
    for (const seg of this.net.segments) {
      if (seg.kind !== "conn" || seg.control === "none") continue;
      const p = seg.geom.poseAt(0);
      const hw = (seg.laneCount * seg.laneWidth) / 2;
      if (seg.control === "yield") {
        this.transverseLine(p, hw, 0.50, 0xf0f0e8, 0.88);
        this.transverseLine(this.stepBack(p, 0.7), hw, 0.50, 0xf0f0e8, 0.88);
      } else if (seg.control === "signal") {
        this.transverseLine(p, hw, 0.65, 0xf0f0e8, 0.92);
      }
    }
  }

  private transverseLine(
    p: { x: number; y: number; heading: number },
    halfWidth: number,
    strokeW: number,
    color: number,
    alpha: number,
  ): void {
    const left  = offsetPose(p, -halfWidth);
    const right = offsetPose(p,  halfWidth);
    this.road.moveTo(left.x, left.y).lineTo(right.x, right.y);
    this.road.stroke({ width: strokeW, color, alpha, cap: "square", join: "round" });
  }

  private stepBack(
    p: { x: number; y: number; heading: number },
    dist: number,
  ): { x: number; y: number; heading: number } {
    return { x: p.x - Math.cos(p.heading) * dist, y: p.y - Math.sin(p.heading) * dist, heading: p.heading };
  }

  private strokeDashed(
    pts: number[], width: number, color: number, alpha: number,
    dashLen: number, gapLen: number,
  ): void {
    let drawing = true;
    let remaining = dashLen;
    for (let i = 2; i < pts.length; i += 2) {
      const x0 = pts[i - 2], y0 = pts[i - 1], x1 = pts[i], y1 = pts[i + 1];
      const segLen = Math.hypot(x1 - x0, y1 - y0);
      if (segLen < 0.001) continue;
      const dx = (x1 - x0) / segLen, dy = (y1 - y0) / segLen;
      let t = 0;
      while (t < segLen) {
        const step = Math.min(remaining, segLen - t);
        if (drawing) {
          this.road.moveTo(x0 + dx * t, y0 + dy * t).lineTo(x0 + dx * (t + step), y0 + dy * (t + step));
          this.road.stroke({ width, color, alpha, cap: "round", join: "round" });
        }
        t += step;
        remaining -= step;
        if (remaining <= 0.001) { drawing = !drawing; remaining = drawing ? dashLen : gapLen; }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Per-frame rendering
  // ---------------------------------------------------------------------------

  render(store: VehicleStore, alpha: number): void {
    if (!this.net) return;
    const n = store.count;
    this.resizePool(n);

    for (let i = 0; i < n; i++) {
      const p   = this.particles[i];
      const seg = this.net.segments[store.seg[i]];

      // Interpolate s; snap across a segment transition.
      let s: number;
      if (store.prevSeg[i] === store.seg[i]) {
        let prev = store.prevS[i];
        let cur  = store.s[i];
        if (seg.loop) {
          if (cur - prev >  seg.length / 2) prev += seg.length;
          if (prev - cur >  seg.length / 2) cur  += seg.length;
        }
        s = prev + (cur - prev) * alpha;
        if (seg.loop) s %= seg.length;
      } else {
        s = store.s[i];
      }

      const pose    = seg.geom.poseAt(Math.max(0, Math.min(s, seg.length)));
      const lateral = (store.visualLane[i] - (seg.laneCount - 1) / 2) * seg.laneWidth;
      const o       = offsetPose(pose, lateral);

      const vtype = store.vehicleType[i];
      const def   = VEHICLE_DEFS[vtype];
      const colorSeed = Math.floor(store.desiredSpeed[i] * 97 + store.entryTime[i] * 13 + vtype * 19);
      const variant = Math.abs(colorSeed) % VEHICLE_COLORS.length;

      // VehicleStore.s is the front-bumper position used by IDM gap math.
      // Particle anchors are centred, so move the body back by half its
      // rendered length to keep the nose at the physical stop line.
      p.x       = o.x - Math.cos(pose.heading) * def.worldLen * 0.5;
      p.y       = o.y - Math.sin(pose.heading) * def.worldLen * 0.5;
      p.rotation = pose.heading;
      p.texture = this.vehicleTextures[vtype * VEHICLE_COLORS.length + variant];
      p.scaleX  = def.worldLen / def.texLen;
      p.scaleY  = def.worldW   / def.texH;
    }

    this.drawSignals();
    this.app.render();
  }

  private drawSignals(): void {
    const signal = this.net?.signal;
    this.signalGfx.clear();
    if (!signal) return;
    for (const seg of this.net!.segments) {
      if (seg.control !== "signal") continue;
      const stop = seg.geom.poseAt(0);
      const p = offsetPose(stop, -(seg.laneWidth / 2 + 3.2));
      const green = signal.group === seg.signalGroup;
      this.signalGfx
        .moveTo(p.x + 1.1, p.y + 1.1)
        .lineTo(p.x + 1.1, p.y + 5.5)
        .stroke({ width: 1.1, color: 0x1b2720, alpha: 0.38, cap: "round" });
      this.signalGfx
        .moveTo(p.x, p.y)
        .lineTo(p.x, p.y + 4.5)
        .stroke({ width: 0.9, color: 0xc4c5bd, cap: "round" });
      this.signalGfx.circle(p.x, p.y, 3.3).fill(0x202629);
      this.signalGfx.circle(p.x, p.y, 2.1).fill(green ? 0x42db75 : 0xf05b55);
      this.signalGfx.circle(p.x - 0.5, p.y - 0.6, 0.55).fill({ color: 0xffffff, alpha: 0.55 });
    }
  }

  private resizePool(n: number): void {
    while (this.particles.length < n) {
      const def = VEHICLE_DEFS[0];
      const p   = new Particle({
        texture:  this.vehicleTextures[0],
        anchorX:  0.5,
        anchorY:  0.5,
        scaleX:   def.worldLen / def.texLen,
        scaleY:   def.worldW   / def.texH,
      });
      this.cars.addParticle(p);
      this.particles.push(p);
    }
    while (this.particles.length > n) {
      const p = this.particles.pop()!;
      this.cars.removeParticle(p);
    }
  }

  destroy(): void {
    this.app.destroy(true, { children: true, texture: true });
  }
}
