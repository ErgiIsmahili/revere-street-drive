/**
 * Backboard aiming for basketball. Kept free of three.js so it can be tested in plain Node.
 */

/** How much speed the ball keeps coming off the glass. The ball physics uses these too. */
export const BOARD_BOUNCE = { normal: 0.62, drag: 0.88, vertical: 0.86 };
/** Gap between the board plane and the ball's center at contact, beyond the ball's radius. */
export const BOARD_CONTACT_GAP = 0.046;

export interface BankShotInput {
  /** Release point relative to the rim center: out from the board, along the board, and up. */
  out: number;
  side: number;
  up: number;
  /** Highest point of the shot above the rim. */
  apex: number;
  /** Horizontal distance from the board plane to the rim center. */
  boardToRim: number;
  ballRadius: number;
  gravity: number;
}

/**
 * Where on the glass to aim so the rebound drops through the middle of the rim.
 * Returns the contact point along the board and above the rim, or null when the shot can't
 * be banked from here (too flat, or it would miss the glass).
 */
export function solveBankShot(s: BankShotInput): { side: number; up: number } | null {
  const contactOut = -(s.boardToRim - s.ballRadius - BOARD_CONTACT_GAP); // behind the rim center
  const travel = -contactOut; // from the glass back out to the rim center
  let side = 0;
  let up = 0.36;
  // The bounce depends on where the ball hits, and that depends on the bounce. A few rounds settle it.
  for (let i = 0; i < 12; i++) {
    const apex = Math.max(s.apex, s.up + 0.45, up + 0.35);
    const rise = Math.sqrt((2 * (apex - s.up)) / s.gravity);
    const fall = Math.sqrt((2 * (apex - up)) / s.gravity);
    const vOut = (contactOut - s.out) / (rise + fall);
    const vSide = (side - s.side) / (rise + fall);
    if (vOut > -0.8) return null;
    const back = -vOut * BOARD_BOUNCE.normal * BOARD_BOUNCE.drag;
    const t = travel / back;
    const vDown = s.gravity * fall * BOARD_BOUNCE.vertical;
    side = -vSide * BOARD_BOUNCE.drag * t;
    up = vDown * t + 0.5 * s.gravity * t * t;
  }
  return Math.abs(side) < 0.8 && up > 0.12 && up < 0.8 ? { side, up } : null;
}
