/**
 * Original vector piece set for Nexus Chess, drawn with canvas paths in a
 * 100x100 unit box centred on (0,0). Each piece = stem/body, head, an accent
 * collar band and a plinth, so the set reads clearly from 18px to 120px.
 */
import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK, WHITE } from "./rules";

interface Skin { top: string; bottom: string; line: string; accent: string; shine: string; detail: string }
const SKINS: Skin[] = [
  { top: "#FFFFFF", bottom: "#C3CAEA", line: "#1C2036", accent: "#8A76FF", shine: "rgba(255,255,255,0.9)", detail: "#5A5F86" },
  { top: "#4B5180", bottom: "#141729", line: "#06070D", accent: "#3CCBFF", shine: "rgba(170,185,255,0.45)", detail: "#9AA6E8" },
];

type G = CanvasRenderingContext2D;

function part(g: G, skin: Skin, grad: CanvasGradient, build: (g: G) => void) {
  g.beginPath();
  build(g);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = skin.line;
  g.stroke();
}

function base(g: G, skin: Skin, grad: CanvasGradient, w: number) {
  part(g, skin, grad, (c) => c.roundRect(-w / 2, 26, w, 12, 5));
  // plinth highlight
  g.beginPath(); g.moveTo(-w / 2 + 6, 29.5); g.lineTo(w / 2 - 6, 29.5);
  g.strokeStyle = skin.shine; g.lineWidth = 1.6; g.stroke(); g.lineWidth = 3;
}

function collar(g: G, skin: Skin, y: number, rx: number, ry = 4.5) {
  g.beginPath(); g.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = skin.accent; g.fill();
  g.strokeStyle = skin.line; g.stroke();
}

/** Draw a piece (type 1-6, colour 0/1) centred at cx,cy with the given square size. */
export function drawPiece(g: G, type: number, color: number, cx: number, cy: number, size: number, alpha = 1, shadow = true) {
  const skin = SKINS[color === WHITE ? 0 : 1];
  g.save();
  g.globalAlpha *= alpha;
  g.translate(cx, cy);
  g.scale(size / 100, size / 100);
  if (shadow) {
    g.beginPath(); g.ellipse(0, 39, 30, 6, 0, 0, Math.PI * 2);
    g.fillStyle = "rgba(4,6,18,0.28)"; g.fill();
  }
  const grad = g.createLinearGradient(-30, -40, 24, 40);
  grad.addColorStop(0, skin.top);
  grad.addColorStop(1, skin.bottom);
  g.lineWidth = 3;
  g.lineJoin = "round";
  g.lineCap = "round";

  switch (type) {
    case PAWN:
      part(g, skin, grad, (c) => { c.moveTo(-17, 28); c.quadraticCurveTo(-13, 8, -7, -3); c.lineTo(7, -3); c.quadraticCurveTo(13, 8, 17, 28); c.closePath(); });
      part(g, skin, grad, (c) => c.arc(0, -16, 12, 0, Math.PI * 2));
      collar(g, skin, -3, 12, 4);
      base(g, skin, grad, 50);
      shineArc(g, skin, 0, -16, 8);
      break;
    case ROOK:
      part(g, skin, grad, (c) => { c.moveTo(-20, 28); c.lineTo(-15, -14); c.lineTo(15, -14); c.lineTo(20, 28); c.closePath(); });
      part(g, skin, grad, (c) => {
        c.moveTo(-22, -16); c.lineTo(-22, -37); c.lineTo(-12, -37); c.lineTo(-12, -29); c.lineTo(-5, -29); c.lineTo(-5, -37);
        c.lineTo(5, -37); c.lineTo(5, -29); c.lineTo(12, -29); c.lineTo(12, -37); c.lineTo(22, -37); c.lineTo(22, -16); c.closePath();
      });
      // masonry grooves
      g.strokeStyle = skin.detail; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-16, 2); g.lineTo(16, 2); g.moveTo(-18, 16); g.lineTo(18, 16); g.moveTo(0, 2); g.lineTo(0, 16); g.stroke();
      g.lineWidth = 3;
      collar(g, skin, -14, 18, 4);
      base(g, skin, grad, 58);
      break;
    case KNIGHT:
      part(g, skin, grad, (c) => {
        c.moveTo(20, 28);
        c.bezierCurveTo(26, 8, 22, -14, 8, -27);   // back of neck
        c.lineTo(6, -39);                         // ear tip
        c.lineTo(-2, -31);                        // between ears
        c.bezierCurveTo(-12, -29, -22, -18, -29, -5); // forehead to muzzle
        c.quadraticCurveTo(-33, 2, -29, 7);       // nose
        c.lineTo(-21, 10);                        // chin
        c.quadraticCurveTo(-14, 4, -6, 5);        // jaw
        c.bezierCurveTo(-10, 13, -16, 20, -17, 28); // chest
        c.closePath();
      });
      // mane ridge
      g.strokeStyle = skin.accent; g.lineWidth = 4;
      g.beginPath(); g.moveTo(15, 18); g.bezierCurveTo(19, 2, 15, -14, 5, -24); g.stroke();
      g.lineWidth = 3;
      // eye + nostril
      g.fillStyle = skin.line;
      g.beginPath(); g.ellipse(-12, -15, 3.2, 2.4, -0.5, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(-26, 1, 1.8, 0, Math.PI * 2); g.fill();
      base(g, skin, grad, 54);
      break;
    case BISHOP:
      part(g, skin, grad, (c) => { c.moveTo(-16, 28); c.quadraticCurveTo(-10, 14, -8, 6); c.lineTo(8, 6); c.quadraticCurveTo(10, 14, 16, 28); c.closePath(); });
      part(g, skin, grad, (c) => { c.moveTo(0, -36); c.bezierCurveTo(17, -24, 19, -4, 10, 4); c.lineTo(-10, 4); c.bezierCurveTo(-19, -4, -17, -24, 0, -36); c.closePath(); });
      g.strokeStyle = skin.accent; g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(6, -24); g.lineTo(-5, -9); g.stroke();
      g.lineWidth = 3;
      part(g, skin, grad, (c) => c.arc(0, -41, 5, 0, Math.PI * 2));
      collar(g, skin, 5, 14, 4);
      base(g, skin, grad, 52);
      break;
    case QUEEN:
      part(g, skin, grad, (c) => { c.moveTo(-20, 28); c.quadraticCurveTo(-12, 4, -12, -8); c.lineTo(12, -8); c.quadraticCurveTo(12, 4, 20, 28); c.closePath(); });
      part(g, skin, grad, (c) => {
        c.moveTo(-15, -10); c.lineTo(-25, -31); c.lineTo(-10, -21); c.lineTo(0, -37);
        c.lineTo(10, -21); c.lineTo(25, -31); c.lineTo(15, -10); c.closePath();
      });
      for (const [x, y] of [[-25, -33], [0, -40], [25, -33]]) {
        g.beginPath(); g.arc(x, y, 4.2, 0, Math.PI * 2);
        g.fillStyle = skin.accent; g.fill(); g.strokeStyle = skin.line; g.stroke();
      }
      collar(g, skin, -9, 15, 4.5);
      base(g, skin, grad, 58);
      break;
    case KING:
      part(g, skin, grad, (c) => { c.moveTo(-20, 28); c.quadraticCurveTo(-12, 2, -13, -9); c.lineTo(13, -9); c.quadraticCurveTo(12, 2, 20, 28); c.closePath(); });
      part(g, skin, grad, (c) => { c.moveTo(-17, -11); c.quadraticCurveTo(-21, -29, -6, -29); c.lineTo(6, -29); c.quadraticCurveTo(21, -29, 17, -11); c.closePath(); });
      part(g, skin, grad, (c) => { c.roundRect(-3.5, -46, 7, 18, 2); });
      part(g, skin, grad, (c) => { c.roundRect(-9, -41, 18, 6.5, 2); });
      g.fillStyle = skin.accent;
      g.fillRect(-2, -39.5, 4, 3.5);
      collar(g, skin, -10, 16, 4.5);
      base(g, skin, grad, 58);
      break;
  }
  g.restore();
}

function shineArc(g: G, skin: Skin, x: number, y: number, r: number) {
  g.beginPath(); g.arc(x, y, r, Math.PI * 1.1, Math.PI * 1.5);
  g.strokeStyle = skin.shine; g.lineWidth = 2.2; g.stroke(); g.lineWidth = 3;
}

export const PIECE_KEYS: Record<string, number> = { q: QUEEN, r: ROOK, b: BISHOP, n: KNIGHT };
